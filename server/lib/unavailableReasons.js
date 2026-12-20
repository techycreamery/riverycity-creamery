// Why a product can't be bought right now (Out of stock, Seasonal, Coming
// soon...), as owners and managers list them in Back office > Products. A
// product that's unavailable picks one, and the website shows it on its card.

const store = require('./store');

const reasons = store.collection('unavailable_reasons');

const DEFAULTS = ['Out of stock', 'Seasonal', 'Coming soon'];
const MAX_NAME = 40;
const MAX_REASONS = 30;

function userError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const cleanName = (value) => String(value || '').replace(/\s+/g, ' ').trim();

async function list() {
  const all = await reasons.list();
  return all
    .map(({ _id, name, position }) => ({ _id, name, position: Number(position) || 0 }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

function checkName(name, existing, selfId) {
  if (!name) throw userError('Give the reason a name.');
  if (name.length > MAX_NAME) throw userError(`Reasons can be up to ${MAX_NAME} characters.`);
  const clash = existing.find((entry) => entry._id !== selfId && entry.name.toLowerCase() === name.toLowerCase());
  if (clash) throw userError(`"${clash.name}" is already a reason.`);
}

async function create({ name } = {}) {
  const existing = await list();
  if (existing.length >= MAX_REASONS) throw userError(`Up to ${MAX_REASONS} reasons.`);
  const clean = cleanName(name);
  checkName(clean, existing);
  const position = existing.reduce((max, entry) => Math.max(max, entry.position), 0) + 1;
  return reasons.insert({ name: clean, position });
}

async function rename(id, name) {
  const existing = await list();
  if (!existing.some((entry) => entry._id === id)) throw userError('That reason no longer exists.', 404);
  const clean = cleanName(name);
  checkName(clean, existing, id);
  return reasons.update(id, { name: clean });
}

async function remove(id) {
  await reasons.remove(id);
}

async function reorder(ids = []) {
  const existing = await list();
  const order = [...ids.filter((id) => existing.some((entry) => entry._id === id)), ...existing.map((entry) => entry._id).filter((id) => !ids.includes(id))];
  for (const [index, id] of order.entries()) await reasons.update(id, { position: index + 1 });
  return list();
}

// Adds the usual reasons when there are none yet.
async function seed() {
  if ((await list()).length) return [];
  const added = [];
  for (const name of DEFAULTS) added.push(await create({ name }));
  return added;
}

module.exports = { DEFAULTS, list, create, rename, remove, reorder, seed };
