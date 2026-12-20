const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

// Simple saved collections for the back office (staff users, customers, mailing
// list, chats, tasks, messages). They use MongoDB when it is connected, and
// otherwise a JSON file per collection in server/data (not committed), so nothing
// is lost when the server restarts. Under `node --test` they stay in memory unless
// DATA_DIR is set, so tests never touch real data.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const FILES_ENABLED = Boolean(process.env.DATA_DIR) || !process.env.NODE_TEST_CONTEXT;

const models = {};
const cache = {};

function mongoReady() {
  return mongoose.connection.readyState === 1;
}

function model(name) {
  if (!models[name]) {
    const schema = new mongoose.Schema({ _id: String }, { strict: false, versionKey: false, collection: `office_${name}` });
    models[name] = mongoose.models[`Office_${name}`] || mongoose.model(`Office_${name}`, schema);
  }
  return models[name];
}

function filePath(name) {
  return path.join(DATA_DIR, `${name}.json`);
}

const loadedAt = {};

function fileTime(name) {
  try {
    return fs.statSync(filePath(name)).mtimeMs;
  } catch {
    return 0;
  }
}

// Re-reads a file when something else (like a setup script) has changed it.
function load(name) {
  if (!FILES_ENABLED) {
    cache[name] = cache[name] || [];
    return cache[name];
  }
  const changed = fileTime(name);
  if (!cache[name] || changed !== loadedAt[name]) {
    try {
      cache[name] = JSON.parse(fs.readFileSync(filePath(name), 'utf8'));
    } catch {
      cache[name] = cache[name] || [];
    }
    loadedAt[name] = changed;
  }
  return cache[name];
}

function persist(name) {
  if (!FILES_ENABLED) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${filePath(name)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cache[name], null, 1));
  fs.renameSync(tmp, filePath(name));
  loadedAt[name] = fileTime(name);
}

function getPath(doc, key) {
  return key.split('.').reduce((value, part) => (value == null ? undefined : value[part]), doc);
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, value]) => getPath(doc, key) === value);
}

const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));

function collection(name) {
  return {
    async list(query = {}) {
      if (mongoReady()) return model(name).find(query).lean();
      return load(name).filter((doc) => matches(doc, query)).map(clone);
    },

    async get(id) {
      if (!id) return null;
      if (mongoReady()) return model(name).findById(String(id)).lean();
      return clone(load(name).find((doc) => doc._id === String(id)) || null);
    },

    async findOne(query) {
      if (mongoReady()) return model(name).findOne(query).lean();
      return clone(load(name).find((doc) => matches(doc, query)) || null);
    },

    async insert(doc) {
      const now = new Date().toISOString();
      const record = { ...doc, _id: doc._id ? String(doc._id) : crypto.randomUUID(), createdAt: doc.createdAt || now, updatedAt: now };
      if (mongoReady()) {
        await model(name).create(record);
        return record;
      }
      load(name).push(clone(record));
      persist(name);
      return clone(record);
    },

    async update(id, changes) {
      const patch = { ...changes, updatedAt: new Date().toISOString() };
      delete patch._id;
      if (mongoReady()) return model(name).findByIdAndUpdate(String(id), { $set: patch }, { returnDocument: 'after' }).lean();
      const doc = load(name).find((entry) => entry._id === String(id));
      if (!doc) return null;
      Object.assign(doc, clone(patch));
      persist(name);
      return clone(doc);
    },

    async remove(id) {
      if (mongoReady()) {
        await model(name).findByIdAndDelete(String(id));
        return;
      }
      const list = load(name);
      const index = list.findIndex((entry) => entry._id === String(id));
      if (index >= 0) {
        list.splice(index, 1);
        persist(name);
      }
    }
  };
}

// Tests only: forget everything held in memory.
function resetForTests() {
  Object.keys(cache).forEach((key) => delete cache[key]);
}

module.exports = { collection, resetForTests, DATA_DIR, FILES_ENABLED };
