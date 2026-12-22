// Rewards: plans staff build in the back office (Marketing → Rewards). Several
// plans can run at once; each customer has a separate balance in each.
//
// A plan says who is in it, how points (or stamps) are earned, and what they turn
// into. Points are added when an order is completed and taken back if it's
// cancelled. A reward is store credit, or a one-use discount code set aside for the
// customer (so % off, $ off or a free item), which checkout already understands.
//
// Customers are keyed like store credit: their email, or "phone:<10 digits>".

const crypto = require('crypto');
const store = require('./store');
const auth = require('./auth');
const storeCredit = require('./storeCredit');
const discounts = require('./discounts');

const plans = store.collection('reward_plans');
const entries = store.collection('reward_entries');
const issued = store.collection('reward_issued');

const EARN_TYPES = {
  spend: 'Points for every $1 spent',
  order: 'Points for every order',
  item: 'Points for each item bought',
  'first-order': 'Bonus on their first order',
  rating: 'Points for each product they rate',
  referral: 'Points for bringing in a friend'
};
// What an order itself earns (a referral can pay a multiple of it).
const PURCHASE_TYPES = ['spend', 'order', 'item'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const tz = () => process.env.BUSINESS_TIMEZONE || 'America/Denver';

const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });
const newId = () => crypto.randomBytes(5).toString('hex');
const num = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
const round2 = (value) => Math.round(value * 100) / 100;
const text = (value, max = 200) => String(value ?? '').trim().slice(0, max);
const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));

// ---- Customers ----
function keyFor({ email, phone } = {}) {
  const mail = auth.normalizeEmail(email || '');
  if (mail && auth.looksLikeEmail(mail)) return mail;
  const digits = discounts.phoneDigits(phone);
  return digits ? `phone:${digits}` : '';
}
const orderKey = (order) => keyFor({ email: order?.customer?.email, phone: order?.customer?.phone });
// Every key a signed-in customer's points may be under.
function keysForCustomer(customer) {
  if (!customer) return [];
  const keys = [];
  if (customer.email) keys.push(auth.normalizeEmail(customer.email));
  const phone = discounts.phoneDigits(customer.verifiedPhone || '');
  if (phone) keys.push(`phone:${phone}`);
  return [...new Set(keys.filter(Boolean))];
}
const contactOf = (key) => (key.startsWith('phone:') ? { allowedPhones: [key.slice(6)] } : { allowedEmails: [key] });

// ---- Plans ----
function cleanBenefit(input = {}) {
  const benefit = { target: input.target, type: input.type, value: num(input.value) };
  if (input.category) benefit.category = input.category;
  if (input.productId) benefit.productId = input.productId;
  if (input.size) benefit.size = text(input.size, 40);
  if (input.flavor) benefit.flavor = text(input.flavor, 60);
  // Let the discount code rules check it.
  discounts.validateDefinition({ code: 'CHECK', benefits: [benefit] });
  return benefit;
}

function cleanReward(input = {}) {
  if (input.kind === 'credit') {
    const amount = round2(num(input.amount));
    if (amount <= 0 || amount > 500) throw fail('Store credit rewards are $0.01 to $500.');
    return { kind: 'credit', amount };
  }
  if (input.kind === 'code') {
    const expiresDays = input.expiresDays === '' || input.expiresDays == null ? 0 : Math.round(num(input.expiresDays));
    if (expiresDays < 0 || expiresDays > 730) throw fail('Reward codes can last up to 730 days.');
    try {
      return { kind: 'code', benefit: cleanBenefit(input.benefit), expiresDays };
    } catch (error) {
      throw fail(error.message);
    }
  }
  throw fail('Choose what each reward gives.');
}

function cleanEarn(input = {}) {
  const type = input.type;
  if (!EARN_TYPES[type]) throw fail('Choose how each way of earning works.');
  const amount = round2(num(input.amount));
  if (amount <= 0 || amount > 10000) throw fail('Each way of earning needs an amount above 0.');
  const rule = { id: input.id || newId(), type, amount };
  if (['order', 'spend', 'referral'].includes(type)) rule.minSubtotal = Math.max(0, round2(num(input.minSubtotal)));
  if (type === 'item') {
    if (input.category && !discounts.CATEGORIES[input.category]) throw fail('Choose which items earn.');
    if (input.productId && !discounts.PRODUCTS[input.productId]) throw fail('Choose which items earn.');
    if (!input.category && !input.productId) throw fail('Choose which items earn points.');
    if (input.category) rule.category = input.category;
    else rule.productId = input.productId;
    if (input.size) rule.size = text(input.size, 40);
  }
  if (type === 'rating') rule.maxPerOrder = Math.max(0, Math.round(num(input.maxPerOrder)));
  if (type === 'referral') {
    // times: so many times what the friend's order earns in this plan; flat: a set number.
    rule.basis = input.basis === 'flat' ? 'flat' : 'times';
    if (rule.basis === 'times' && amount > 20) throw fail('A referral can earn up to 20× the friend’s order.');
    rule.firstOrderOnly = input.firstOrderOnly !== false;
    rule.friend = null;
    if (input.friend?.type) {
      const value = round2(num(input.friend.value));
      const percent = input.friend.type === 'percent';
      if (value <= 0 || (percent && value > 100)) throw fail('Say how much the friend gets off (up to 100%).');
      rule.friend = { type: percent ? 'percent' : 'amount', value };
    }
  }
  return rule;
}

function cleanPlan(input = {}) {
  const name = text(input.name, 80);
  if (!name) throw fail('Give the plan a name.');
  const startsAt = isDate(input.startsAt) ? input.startsAt : '';
  const endsAt = isDate(input.endsAt) ? input.endsAt : '';
  if (startsAt && endsAt && endsAt < startsAt) throw fail('The end date must be after the start date.');
  const earn = (Array.isArray(input.earn) ? input.earn : []).map(cleanEarn);
  if (!earn.length) throw fail('Add at least one way to earn.');
  const referral = earn.filter((rule) => rule.type === 'referral');
  if (referral.length > 1) throw fail('A plan can have one way to earn for bringing in a friend.');
  if (referral[0]?.basis === 'times' && !earn.some((rule) => PURCHASE_TYPES.includes(rule.type))) {
    throw fail('“Times what the friend’s order earns” needs a way to earn on orders in this plan, like points for every $1 spent. Add one, or give a set number.');
  }
  const levels = (Array.isArray(input.levels) ? input.levels : []).map((level = {}) => {
    const cost = Math.round(num(level.cost));
    if (cost < 1) throw fail('Each reward needs a number of points of at least 1.');
    return { id: level.id || newId(), cost, label: text(level.label, 80), auto: level.auto !== false, reward: cleanReward(level.reward) };
  }).sort((a, b) => a.cost - b.cost);
  if (!levels.length) throw fail('Add at least one reward.');
  const multipliers = (Array.isArray(input.multipliers) ? input.multipliers : []).map((entry = {}) => {
    const days = [...new Set((entry.days || []).map(Number).filter((day) => day >= 0 && day <= 6))].sort();
    const factor = round2(num(entry.factor, 1));
    if (!days.length) throw fail('Pick the days for each bonus multiplier.');
    if (factor <= 1 || factor > 10) throw fail('Multipliers are more than 1× and up to 10×.');
    return { id: entry.id || newId(), days, factor };
  });
  const unit = text(input.unit, 20).toLowerCase() || 'points';
  return {
    name,
    description: text(input.description, 300),
    active: input.active !== false,
    startsAt,
    endsAt,
    unit,
    audience: input.audience === 'tagged' ? 'tagged' : 'everyone',
    tags: input.audience === 'tagged' ? [...new Set((input.tags || []).map((tag) => text(tag, 40)).filter(Boolean))] : [],
    storeIds: [...new Set((input.storeIds || []).map(String).filter(Boolean))],
    earn,
    multipliers,
    levels,
    expireAfterDays: Math.max(0, Math.round(num(input.expireAfterDays)))
  };
}

// "pint", "honeycomb pint", "ice cream cake": a size stands in for the product name.
function itemName({ productId, size, flavor } = {}) {
  const base = size || discounts.PRODUCTS[productId] || 'item';
  return [flavor, base].filter(Boolean).join(' ').toLowerCase();
}

function rewardLabel(level, unit = 'points') {
  if (level.label) return level.label;
  const reward = level.reward || {};
  if (reward.kind === 'credit') return `$${round2(reward.amount).toFixed(2).replace(/\.00$/, '')} store credit`;
  if (reward.kind === 'code') {
    const benefit = reward.benefit || {};
    if (benefit.target === 'item' && benefit.type === 'percent' && benefit.value >= 100) {
      return `Free ${itemName(benefit)}`;
    }
    return discounts.benefitLabel(benefit);
  }
  return `Reward at ${level.cost} ${unit}`;
}

function describe(plan) {
  return {
    ...plan,
    levels: (plan.levels || []).map((level) => ({ ...level, title: rewardLabel(level, plan.unit) }))
  };
}

const listPlans = async () => (await plans.list()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map(describe);
async function getPlan(id) {
  const plan = await plans.get(id);
  return plan ? describe(plan) : null;
}
async function savePlan(id, input, by) {
  const clean = cleanPlan(input);
  const now = new Date().toISOString();
  if (id) {
    if (!(await plans.get(id))) throw fail('That plan was not found.', 404);
    return describe(await plans.update(id, { ...clean, updatedAt: now, updatedBy: by }));
  }
  return describe(await plans.insert({ ...clean, createdAt: now, createdBy: by, updatedAt: now }));
}
async function removePlan(id) {
  const plan = await plans.get(id);
  if (!plan) throw fail('That plan was not found.', 404);
  if ((await entries.list({ planId: id })).length) {
    // Keep history; just stop it.
    await plans.update(id, { active: false, updatedAt: new Date().toISOString() });
    return { archived: true };
  }
  await plans.remove(id);
  return { removed: true };
}

// ---- Which plans apply ----
function shopDate(at = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short' }).formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, day: DAYS.indexOf(parts.weekday) };
}
function runningOn(plan, date) {
  if (!plan.active) return false;
  if (plan.startsAt && date < plan.startsAt) return false;
  if (plan.endsAt && date > plan.endsAt) return false;
  return true;
}
async function customerTags(key) {
  if (!key || key.startsWith('phone:')) {
    const customer = key ? await require('./customers').findByPhoneOnly(key.slice(6)) : null;
    return customer?.tags || [];
  }
  return (await require('./customers').findByEmail(key))?.tags || [];
}
async function inPlan(plan, key, { storeId = '' } = {}) {
  if (plan.storeIds?.length && storeId && !plan.storeIds.includes(String(storeId))) return false;
  if (plan.audience !== 'tagged') return true;
  const tags = (await customerTags(key)).map((tag) => String(tag).toLowerCase());
  return (plan.tags || []).some((tag) => tags.includes(tag.toLowerCase()));
}

// ---- Balances ----
async function entriesFor(planId, keys) {
  const wanted = new Set(keys);
  return (await entries.list({ planId })).filter((entry) => wanted.has(entry.customerKey));
}
const sum = (list) => round2(list.reduce((total, entry) => total + num(entry.points), 0));

// Points lapse after so many days with nothing earned (if the plan says so).
async function expireIfIdle(plan, keys, now = new Date()) {
  if (!plan.expireAfterDays) return;
  for (const key of keys) {
    const list = await entriesFor(plan._id, [key]);
    const balance = sum(list);
    if (balance <= 0) continue;
    const lastEarn = list.filter((entry) => entry.points > 0).map((entry) => entry.at).sort().pop();
    if (!lastEarn) continue;
    if (now.getTime() - Date.parse(lastEarn) < plan.expireAfterDays * 86400000) continue;
    await entries.insert({ planId: plan._id, customerKey: key, points: -balance, kind: 'expire', reason: `Expired after ${plan.expireAfterDays} days without earning`, by: 'Rewards', at: now.toISOString() });
  }
}

async function balance(planId, keys) {
  return sum(await entriesFor(planId, keys));
}

async function record(plan, key, points, { kind, reason, ref = '', orderId = '', by = 'Rewards' }) {
  if (!points) return null;
  if (ref && (await entries.findOne({ ref }))) return null;
  return entries.insert({ planId: plan._id, customerKey: key, points: round2(points), kind, reason: text(reason), ref, orderId: String(orderId || ''), by, at: new Date().toISOString() });
}

// ---- Giving out a reward ----
async function issue(plan, key, level, { by = 'Rewards', orderId = '' } = {}) {
  const title = rewardLabel(level, plan.unit);
  const reward = level.reward;
  const result = { planId: plan._id, customerKey: key, levelId: level.id, title, kind: reward.kind, at: new Date().toISOString(), by, orderId: String(orderId || '') };
  if (reward.kind === 'credit') {
    await storeCredit.add(key, { amountCents: Math.round(reward.amount * 100), reason: `${plan.name}: ${title}`, by });
    result.amountCents = Math.round(reward.amount * 100);
  } else {
    let code = '';
    for (let tries = 0; tries < 5 && !code; tries += 1) {
      const candidate = `RW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      if (!(await discounts.findCode(candidate))) code = candidate;
    }
    const endsAt = reward.expiresDays ? new Date(Date.now() + reward.expiresDays * 86400000).toISOString() : undefined;
    await discounts.createCode({ code, description: `${plan.name}: ${title}`, benefits: [reward.benefit], maxUses: 1, endsAt, ...contactOf(key) });
    result.code = code;
    result.expiresAt = endsAt || '';
  }
  await record(plan, key, -level.cost, { kind: 'redeem', reason: title, by });
  return issued.insert(result);
}

// Hands out automatic rewards while the balance covers one (the biggest it covers first).
async function autoIssue(plan, key, context = {}) {
  const auto = (plan.levels || []).filter((level) => level.auto).sort((a, b) => b.cost - a.cost);
  if (!auto.length) return [];
  const given = [];
  for (let guard = 0; guard < 20; guard += 1) {
    const have = await balance(plan._id, [key]);
    const level = auto.find((entry) => entry.cost <= have);
    if (!level) break;
    given.push(await issue(plan, key, level, context));
  }
  return given;
}

// ---- Telling the customer (Message builder → Points available, New reward available) ----
const pickable = (plan) => (plan.levels || []).filter((level) => !level.auto);
// `before`: their balance before earning. Never fails the points or reward.
async function announce(plan, key, before, ref, given = []) {
  try {
    const now = await balance(plan._id, [key]);
    const levelIds = pickable(plan).filter((level) => level.cost > before && level.cost <= now).map((level) => level.id);
    await require('./messageTemplates').onRewards({ planId: plan._id, customerKey: key, ref, levelIds, issued: given });
  } catch (error) {
    console.error('Could not queue a rewards message:', error.message);
  }
}

async function customersWithRewards() {
  return [...new Set([...(await entries.list()), ...(await issued.list())].map((entry) => entry.customerKey).filter(Boolean))];
}
async function issuedByIds(ids) {
  const wanted = new Set(ids.map(String));
  return wanted.size ? (await issued.list()).filter((entry) => wanted.has(String(entry._id))) : [];
}

// When the balance last rose to `cost` and stayed there.
function reachedAt(list, cost) {
  let total = 0;
  let at = '';
  for (const entry of [...list].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const before = total;
    total = round2(total + num(entry.points));
    if (before < cost && total >= cost) at = entry.at;
  }
  return at;
}

// What a customer hasn't used yet: points, rewards they can claim now, and codes
// they were given. `since` is when the newest of it arrived (or points last moved);
// `claimableSince` counts only rewards ready to claim or use.
async function unclaimedFor(customerKey, now = new Date()) {
  const customer = customerKey.startsWith('phone:') ? null : await require('./customers').findByEmail(customerKey);
  const keys = [...new Set([customerKey, ...keysForCustomer(customer)])];
  const { date } = shopDate(now);
  const found = { plans: [], codes: [], since: '', claimableSince: '' };
  const moved = [];
  const ready = [];
  for (const plan of await listPlans()) {
    if (!runningOn(plan, date) || !(await inPlan(plan, keys[0]))) continue;
    await expireIfIdle(plan, keys, now);
    const mine = await entriesFor(plan._id, keys);
    const have = sum(mine);
    if (have <= 0) continue;
    const claimable = pickable(plan).filter((level) => level.cost <= have);
    const next = (plan.levels || []).find((level) => level.cost > have);
    found.plans.push({
      planId: plan._id, name: plan.name, unit: plan.unit, balance: have,
      claimable: claimable.map((level) => ({ id: level.id, title: level.title || rewardLabel(level, plan.unit) })),
      next: next ? { title: next.title || rewardLabel(next, plan.unit), toGo: round2(next.cost - have) } : null
    });
    moved.push(...mine.map((entry) => entry.at));
    ready.push(...claimable.map((level) => reachedAt(mine, level.cost)));
  }
  for (const entry of await issuedFor(keys)) {
    if (!entry.code || (entry.expiresAt && new Date(entry.expiresAt) <= now)) continue;
    const code = await discounts.findCode(entry.code);
    if (!code || code.active === false || (code.maxUses && (code.timesUsed || 0) >= code.maxUses)) continue;
    found.codes.push({ planId: entry.planId, title: entry.title, code: entry.code });
    ready.push(entry.at);
  }
  const newest = (list) => list.filter(Boolean).sort().pop() || '';
  found.claimableSince = newest(ready);
  found.since = newest([...moved, ...ready]);
  return found;
}

// A customer choosing a reward from their account.
async function redeem(planId, levelId, customer) {
  const plan = await getPlan(planId);
  if (!plan || !plan.active) throw fail('That rewards plan has ended.');
  const level = (plan.levels || []).find((entry) => entry.id === levelId);
  if (!level) throw fail('That reward is not available.');
  const keys = keysForCustomer(customer);
  if (!keys.length) throw fail('Sign in to use your rewards.', 401);
  await expireIfIdle(plan, keys);
  if ((await balance(plan._id, keys)) < level.cost) throw fail(`You need ${level.cost} ${plan.unit} for that reward.`);
  return issue(plan, keys[0], level, { by: 'Customer' });
}

// ---- Earning ----
const qualifies = (rule, item) => {
  if (rule.category) {
    if (discounts.categoryOf(item.productId) !== rule.category) return false;
  } else if (rule.productId !== item.productId && !(rule.productId === 'take-home' && item.productId === 'prepackaged')) return false;
  if (rule.size && String(item.size || '').split(' · ').pop().trim().toLowerCase() !== rule.size.toLowerCase()) return false;
  return true;
};

// What one order earns in one plan, line by line (before saving).
async function earningsFor(plan, order, key) {
  const lines = [];
  const items = order.items || [];
  const subtotal = Math.max(0, num(order.subtotal, items.reduce((total, item) => total + num(item.price) * num(item.quantity, 1), 0)) - num(order.discountTotal));
  const { day } = shopDate(order.createdAt || new Date());
  const factor = Math.max(1, ...(plan.multipliers || []).filter((entry) => entry.days.includes(day)).map((entry) => entry.factor));
  const boost = factor > 1 ? ` (${factor}× ${DAYS[day]})` : '';
  for (const rule of plan.earn || []) {
    let points = 0;
    let reason = '';
    if (rule.type === 'spend' && subtotal >= num(rule.minSubtotal)) {
      points = Math.floor(subtotal) * rule.amount;
      reason = `$${Math.floor(subtotal)} spent`;
    } else if (rule.type === 'order' && subtotal >= num(rule.minSubtotal)) {
      points = rule.amount;
      reason = 'Order completed';
    } else if (rule.type === 'item') {
      const count = items.filter((item) => qualifies(rule, item)).reduce((total, item) => total + Math.max(1, Math.round(num(item.quantity, 1))), 0);
      points = count * rule.amount;
      reason = `${count} × ${rule.category ? discounts.CATEGORIES[rule.category]?.label.toLowerCase() : itemName(rule)}`;
    } else if (rule.type === 'first-order') {
      const earlier = (await entries.list({ planId: plan._id, customerKey: key })).some((entry) => entry.kind === 'earn' && entry.orderId && entry.orderId !== String(order._id));
      if (!earlier) {
        points = rule.amount;
        reason = 'First order bonus';
      }
      lines.push({ rule, points, reason, ref: `first:${plan._id}:${key}` });
      continue;
    }
    if (points > 0 && rule.type !== 'first-order' && factor > 1) points *= factor;
    if (points > 0) lines.push({ rule, points: round2(points), reason: reason + boost, ref: `order:${order._id}:${plan._id}:${rule.id}` });
  }
  return lines.filter((line) => line.points > 0);
}

async function earnForOrder(order) {
  const key = orderKey(order);
  if (!key) return [];
  const { date } = shopDate(order.completedAt || new Date());
  const results = [];
  for (const plan of await listPlans()) {
    if (!runningOn(plan, date) || !(await inPlan(plan, key, { storeId: order.storeId }))) continue;
    await expireIfIdle(plan, [key]);
    const before = await balance(plan._id, [key]);
    let earned = 0;
    for (const line of await earningsFor(plan, order, key)) {
      if (await record(plan, key, line.points, { kind: 'earn', reason: `${line.reason} · order #${String(order._id).slice(-6).toUpperCase()}`, ref: line.ref, orderId: order._id })) earned += line.points;
    }
    if (!earned) continue;
    const given = await autoIssue(plan, key, { orderId: order._id });
    results.push({ planId: plan._id, earned, rewards: given });
    await announce(plan, key, before, `order:${order._id}`, given);
  }
  return results;
}

// The customer whose referral code was used on this order earns too, once.
async function earnForReferrer(order) {
  const found = await require('./referrals').forOrder(order);
  if (!found) return;
  const key = found.referrerKey;
  for (const { plan, rule } of found.offers) {
    let points = rule.amount;
    if (rule.basis === 'times') {
      const lines = (await earningsFor(plan, order, orderKey(order))).filter((line) => PURCHASE_TYPES.includes(line.rule.type));
      points = round2(lines.reduce((total, line) => total + line.points, 0) * rule.amount);
    }
    if (points <= 0) continue;
    await expireIfIdle(plan, [key]);
    const before = await balance(plan._id, [key]);
    // No order number: it's the friend's order, not theirs to look up.
    const saved = await record(plan, key, points, { kind: 'referral', reason: 'A friend used your code', ref: `referral:${order._id}:${plan._id}`, orderId: order._id });
    if (!saved) continue;
    const given = await autoIssue(plan, key, { orderId: order._id });
    await announce(plan, key, before, `referral:${order._id}`, given);
  }
}

// A cancelled order gives back what it earned (rewards already handed out stay).
async function reverseOrder(order, by = 'Order cancelled', kinds = ['earn', 'referral']) {
  const earned = (await entries.list({ orderId: String(order._id) })).filter((entry) => kinds.includes(entry.kind) && entry.points > 0);
  for (const entry of earned) {
    const plan = { _id: entry.planId };
    await record(plan, entry.customerKey, -entry.points, { kind: 'reverse', reason: entry.kind === 'referral' ? 'A friend’s order was cancelled or refunded' : `Order #${String(order._id).slice(-6).toUpperCase()} cancelled`, ref: `reverse:${entry._id}`, orderId: order._id, by });
  }
}

async function onOrderStatus(order, previousStatus) {
  try {
    if (order.status === 'Completed' && previousStatus !== 'Completed') {
      const earned = await earnForOrder(order);
      await earnForReferrer(order);
      return earned;
    }
    if (order.status === 'Cancelled' && previousStatus !== 'Cancelled') return await reverseOrder(order);
  } catch (error) {
    console.error('Rewards could not be updated for an order:', error.message);
  }
  return [];
}

// Refunded in full: whoever referred the friend gives back what it earned them.
async function onOrderRefunded(order) {
  try {
    if (order?.referral?.code && order.refundStatus === 'refunded') await reverseOrder(order, 'Order refunded', ['referral']);
  } catch (error) {
    console.error('Referral rewards could not be taken back for a refund:', error.message);
  }
}

// How many friends' orders have counted for this customer.
async function referredCount(keys) {
  const wanted = new Set(keys);
  const list = (await entries.list()).filter((entry) => wanted.has(entry.customerKey));
  const reversed = new Set(list.filter((entry) => entry.kind === 'reverse').map((entry) => entry.ref));
  return new Set(list.filter((entry) => entry.kind === 'referral' && !reversed.has(`reverse:${entry._id}`)).map((entry) => entry.orderId)).size;
}

// A first rating of a product in an order.
async function onRating(order, productKey) {
  const key = orderKey(order);
  if (!key) return 0;
  const { date } = shopDate();
  let total = 0;
  try {
    for (const plan of await listPlans()) {
      if (!runningOn(plan, date) || !(await inPlan(plan, key, { storeId: order.storeId }))) continue;
      const before = await balance(plan._id, [key]);
      let earned = 0;
      for (const rule of (plan.earn || []).filter((entry) => entry.type === 'rating')) {
        if (rule.maxPerOrder) {
          const already = (await entries.list({ planId: plan._id, orderId: String(order._id) })).filter((entry) => String(entry.ref).startsWith(`rating:${order._id}:`) && String(entry.ref).endsWith(`:${rule.id}`)).length;
          if (already >= rule.maxPerOrder) continue;
        }
        const saved = await record(plan, key, rule.amount, { kind: 'earn', reason: `Rated ${require('./ratings').labelOf(productKey)}`, ref: `rating:${order._id}:${productKey}:${plan._id}:${rule.id}`, orderId: order._id });
        if (saved) earned += rule.amount;
      }
      if (earned) {
        total += earned;
        const given = await autoIssue(plan, key, { orderId: order._id });
        await announce(plan, key, before, `rating:${order._id}:${productKey}`, given);
      }
    }
  } catch (error) {
    console.error('Rewards could not be added for a rating:', error.message);
  }
  return total;
}

// What rating an order would earn, for "Rate it and earn 10 points" lines.
async function ratingOffer(order) {
  const key = orderKey(order);
  const { date } = shopDate();
  const offers = [];
  for (const plan of await listPlans()) {
    if (!runningOn(plan, date) || !(await inPlan(plan, key, { storeId: order.storeId }))) continue;
    for (const rule of (plan.earn || []).filter((entry) => entry.type === 'rating')) offers.push({ plan: plan.name, unit: plan.unit, each: rule.amount, max: rule.maxPerOrder || 0 });
  }
  return offers;
}

// ---- Staff ----
async function adjust(planId, key, points, reason, by) {
  const plan = await getPlan(planId);
  if (!plan) throw fail('That plan was not found.', 404);
  const change = round2(num(points));
  if (!change) throw fail('Enter how many to add or take away.');
  if (!text(reason)) throw fail('Say why.');
  const before = await balance(plan._id, [key]);
  const saved = await record(plan, key, change, { kind: 'adjust', reason, by });
  const given = await autoIssue(plan, key);
  if (change > 0) await announce(plan, key, before, `adjust:${saved._id}`, given);
  return saved;
}

async function issuedFor(keys) {
  const wanted = new Set(keys);
  return (await issued.list()).filter((entry) => wanted.has(entry.customerKey)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

// Everything about one customer's rewards, for their account and the back office.
async function summaryFor(keys, { staff = false } = {}) {
  if (!keys.length) return [];
  const { date } = shopDate();
  const list = [];
  const given = await issuedFor(keys);
  for (const plan of await listPlans()) {
    const mine = await entriesFor(plan._id, keys);
    const running = runningOn(plan, date) && (await inPlan(plan, keys[0]));
    if (!running && !mine.length && !staff) continue;
    if (running) await expireIfIdle(plan, keys);
    const fresh = running ? await entriesFor(plan._id, keys) : mine;
    const have = sum(fresh);
    const next = (plan.levels || []).find((level) => level.cost > have) || null;
    list.push({
      planId: plan._id,
      name: plan.name,
      description: plan.description,
      unit: plan.unit,
      running,
      balance: have,
      levels: plan.levels.map((level) => ({ id: level.id, cost: level.cost, title: level.title, auto: level.auto, canRedeem: running && !level.auto && have >= level.cost })),
      next: next ? { title: next.title, cost: next.cost, toGo: round2(next.cost - have) } : null,
      ways: plan.earn.map((rule) => earnLabel(rule, plan.unit)),
      multipliers: (plan.multipliers || []).map((entry) => `${entry.factor}× ${plan.unit} on ${entry.days.map((day) => DAYS[day]).join(', ')}`),
      history: fresh.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, staff ? 50 : 10).map((entry) => ({ at: entry.at, points: entry.points, reason: entry.reason, kind: entry.kind, ...(staff ? { by: entry.by, customerKey: entry.customerKey } : {}) })),
      rewards: given.filter((entry) => entry.planId === plan._id).slice(0, 10).map((entry) => ({ title: entry.title, at: entry.at, code: entry.code || '', expiresAt: entry.expiresAt || '', kind: entry.kind }))
    });
  }
  return list;
}

// "3× the points a friend’s first order earns", "50 points for a friend’s first order"
function referralEarns(rule, unit = 'points') {
  const order = rule.firstOrderOnly ? 'a friend’s first order' : 'each order a friend places';
  return rule.basis === 'flat'
    ? `${rule.amount} ${rule.amount === 1 ? unit.replace(/s$/, '') : unit} for ${order}`
    : `${rule.amount}× the ${unit} ${order} earns`;
}

function earnLabel(rule, unit = 'points') {
  const amount = `${rule.amount} ${rule.amount === 1 ? unit.replace(/s$/, '') : unit}`;
  if (rule.type === 'spend') return `${amount} for every $1 spent${rule.minSubtotal ? ` on orders of $${rule.minSubtotal}+` : ''}`;
  if (rule.type === 'order') return `${amount} for every order${rule.minSubtotal ? ` of $${rule.minSubtotal}+` : ''}`;
  if (rule.type === 'item') return rule.category ? `${amount} for each item from ${discounts.CATEGORIES[rule.category]?.label.toLowerCase()}` : `${amount} for each ${itemName(rule)}`;
  if (rule.type === 'first-order') return `${amount} bonus on your first order`;
  if (rule.type === 'referral') return `${referralEarns(rule, unit)} with your code${rule.minSubtotal ? ` on an order of $${rule.minSubtotal}+` : ''}`;
  if (rule.type === 'rating') return `${amount} for each product you rate${rule.maxPerOrder ? ` (up to ${rule.maxPerOrder} per order)` : ''}`;
  return amount;
}

// Plan totals for the back office list.
async function planStats() {
  const stats = {};
  for (const entry of await entries.list()) {
    const row = (stats[entry.planId] ||= { members: new Set(), outstanding: 0, earned: 0 });
    row.members.add(entry.customerKey);
    row.outstanding += num(entry.points);
    if (['earn', 'referral'].includes(entry.kind)) row.earned += num(entry.points);
  }
  const rewardsGiven = {};
  for (const entry of await issued.list()) rewardsGiven[entry.planId] = (rewardsGiven[entry.planId] || 0) + 1;
  return Object.fromEntries(Object.entries(stats).map(([id, row]) => [id, { members: row.members.size, outstanding: round2(row.outstanding), earned: round2(row.earned), rewards: rewardsGiven[id] || 0 }]));
}

function options() {
  return {
    earnTypes: Object.entries(EARN_TYPES).map(([id, label]) => ({ id, label })),
    days: DAYS,
    ...discounts.discountOptions()
  };
}

module.exports = {
  EARN_TYPES, keyFor, orderKey, keysForCustomer, cleanPlan, rewardLabel, earnLabel,
  listPlans, getPlan, savePlan, removePlan, planStats, options,
  balance, summaryFor, unclaimedFor, customersWithRewards, issuedByIds, redeem, adjust, issue, autoIssue,
  runningOn, inPlan, referralEarns, referredCount,
  earnForOrder, reverseOrder, onOrderStatus, onOrderRefunded, onRating, ratingOffer, earningsFor, shopDate
};
