// Storage for communication preferences, SMS suppressions, the message queue/log
// and the orders the worker reads. Uses MongoDB when connected; otherwise an
// local store so the queue can be exercised as a dry run. Local email preferences
// are saved with the back office. The SMS suppression list and queue are transient,
// so communications.enabled() never allows live sending from this store.
const crypto = require('crypto');
const mongoose = require('mongoose');
const { Preference, Suppression, Message } = require('../models/Communication');
const Order = require('../models/Order');
const inMemoryOrders = require('./inMemoryOrders');
const { VERSION } = require('./communicationSecurity');

const duplicate = () => Object.assign(new Error('duplicate key'), { code: 11000 });
const due = now => ({ status: 'queued', $or: [{ sendAfter: null }, { sendAfter: { $lte: now } }] });

const mongo = {
  name: 'mongodb',
  prefs: {
    get: email => Preference.findOne({ email }),
    create: doc => Preference.create(doc),
    record: (email, changes, source) => Preference.findOneAndUpdate({ email }, {
      $set: changes, $push: { history: { at: new Date(), source, version: VERSION, changes } }
    }, { returnDocument: 'after' }),
    updateByPhone: (phone, changes, source) => Preference.updateMany({ phone }, {
      $set: changes, $push: { history: { at: new Date(), source, version: VERSION, changes } }
    }),
    smsMarketingAudience: () => Preference.find({ marketingSms: true, phone: { $nin: [null, ''] } }).lean()
  },
  suppressions: {
    get: phone => Suppression.findOne({ phone }),
    set: (phone, blocked, source) => Suppression.updateOne({ phone }, {
      $set: { blocked }, $push: { history: { at: new Date(), source, blocked } }
    }, { upsert: true }),
    blockedPhones: async () => (await Suppression.find({ blocked: true }, { phone: 1 }).lean()).map(s => s.phone)
  },
  messages: {
    async queue(data) {
      try { return await Message.findOneAndUpdate({ key: data.key }, { $setOnInsert: data }, { upsert: true, returnDocument: 'after' }); }
      catch (error) { if (error.code !== 11000) throw error; return Message.findOne({ key: data.key }); }
    },
    // Atomic claim prevents duplicate sends across processes.
    claimDue: now => Message.findOneAndUpdate(due(now), { $set: { status: 'sending' } }, { returnDocument: 'after', sort: { createdAt: 1 } }),
    update: (id, set) => Message.updateOne({ _id: id }, { $set: set }),
    list: (filter = {}, limit = 100) => Message.find(filter).sort({ createdAt: -1 }).limit(limit).lean()
  },
  orders: {
    get: id => Order.findById(id),
    unqueued: () => Order.find({ paymentStatus: 'succeeded', communicationsQueued: { $ne: true }, communicationConsent: { $exists: true } }).sort({ createdAt: 1 }).limit(20),
    markQueued: id => Order.updateOne({ _id: id }, { $set: { communicationsQueued: true } })
  }
};

const memoryData = { prefs: new Map(), suppressions: new Map(), messages: [] };
const clone = value => (value == null ? value : structuredClone(value));
const matches = (doc, filter) => Object.entries(filter).every(([k, v]) => doc[k] === v);

const memory = {
  name: 'memory',
  prefs: {
    get: async email => clone(memoryData.prefs.get(email)) || null,
    async create(doc) {
      if (memoryData.prefs.has(doc.email)) throw duplicate();
      const now = new Date();
      const profile = { orderEmail: true, orderSms: false, marketingEmail: false, marketingSms: false, marketingPending: false, emailBlocked: false, marketingBlocked: false, history: [], ...doc, _id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      memoryData.prefs.set(doc.email, profile);
      return clone(profile);
    },
    async record(email, changes, source) {
      const profile = memoryData.prefs.get(email);
      if (!profile) return null;
      Object.assign(profile, changes, { updatedAt: new Date() });
      profile.history.push({ at: new Date(), source, version: VERSION, changes });
      return clone(profile);
    },
    async updateByPhone(phone, changes, source) {
      for (const profile of memoryData.prefs.values()) if (profile.phone === phone) {
        Object.assign(profile, changes, { updatedAt: new Date() });
        profile.history.push({ at: new Date(), source, version: VERSION, changes });
      }
    },
    smsMarketingAudience: async () => [...memoryData.prefs.values()].filter(p => p.marketingSms && p.phone).map(clone)
  },
  suppressions: {
    get: async phone => clone(memoryData.suppressions.get(phone)) || null,
    async set(phone, blocked, source) {
      const entry = memoryData.suppressions.get(phone) || { phone, history: [] };
      entry.blocked = blocked;
      entry.history.push({ at: new Date(), source, blocked });
      memoryData.suppressions.set(phone, entry);
    },
    blockedPhones: async () => [...memoryData.suppressions.values()].filter(s => s.blocked).map(s => s.phone)
  },
  messages: {
    async queue(data) {
      const existing = memoryData.messages.find(m => m.key === data.key);
      if (existing) return clone(existing);
      const now = new Date();
      const message = { status: 'queued', ...data, _id: crypto.randomUUID(), createdAt: now, updatedAt: now };
      memoryData.messages.push(message);
      return clone(message);
    },
    async claimDue(now) {
      const message = memoryData.messages.find(m => m.status === 'queued' && (!m.sendAfter || m.sendAfter <= now));
      if (!message) return null;
      message.status = 'sending';
      return clone(message);
    },
    async update(id, set) {
      const message = memoryData.messages.find(m => m._id === id);
      if (message) Object.assign(message, set, { updatedAt: new Date() });
    },
    list: async (filter = {}, limit = 100) => memoryData.messages.filter(m => matches(m, filter)).slice(-limit).reverse().map(clone)
  },
  orders: {
    get: async id => inMemoryOrders.getOrderById(String(id)),
    unqueued: async () => inMemoryOrders.listOrders().reverse()
      .filter(o => o.paymentStatus === 'succeeded' && !o.communicationsQueued && o.communicationConsent).slice(0, 20),
    markQueued: async id => inMemoryOrders.updateOrder(String(id), { communicationsQueued: true })
  }
};

// Use the same local persistence as customers and orders when running without
// MongoDB. Never fall back to another preference database during a Mongo outage.
const profiles = require('./store').collection('communication_preferences');
const local = {
  ...memory,
  name: 'local',
  prefs: {
    get: email => profiles.findOne({ email }),
    async create(doc) {
      if (await this.get(doc.email)) throw duplicate();
      return profiles.insert({ orderEmail: true, orderSms: false, marketingEmail: false, marketingSms: false,
        marketingPending: false, emailBlocked: false, marketingBlocked: false, history: [], ...doc });
    },
    async record(email, changes, source) {
      const profile = await this.get(email);
      if (!profile) return null;
      const history = [...profile.history, { at: new Date(), source, version: VERSION, changes }];
      return profiles.update(profile._id, { ...changes, history });
    },
    async updateByPhone(phone, changes, source) {
      for (const p of await profiles.list({ phone })) await this.record(p.email, changes, source);
    },
    smsMarketingAudience: () => profiles.list({ marketingSms: true })
  }
};

let forced = null;
function current() {
  if (forced) return forced;
  if (mongoose.connection.readyState === 1) return mongo;
  return process.env.MONGODB_URI || process.env.NODE_TEST_CONTEXT ? memory : local;
}
// For tests: pin a backend regardless of the database connection.
function useBackend(name) { forced = name === 'mongodb' ? mongo : name === 'memory' ? memory : null; }
function resetMemory() { memoryData.prefs.clear(); memoryData.suppressions.clear(); memoryData.messages.length = 0; }

module.exports = { current, useBackend, resetMemory };
