// Product categories, as staff manage them in Back office > Products: Ice cream,
// Drinks, Merchandise, Cakes... Each one says how its products work:
//   made    Made here: filled from a recipe and sold in sizes (pints, quarts...),
//           priced per size. The website's flavors are these.
//   bought  Bought in: what one costs, a supplier, stock on hand, one price.
// A product keeps a "kind" too, set from its category ('ice-cream' when made
// here, 'other' when bought in), which the rest of the server already reads.

const store = require('./store');

const categories = store.collection('product_categories');

const MODES = ['made', 'bought'];
const MAX_NAME = 40;
const MAX_CATEGORIES = 40;

function userError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

const cleanName = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const kindFor = (category) => (category?.mode === 'made' ? 'ice-cream' : 'other');

async function list() {
  const all = await categories.list();
  return all
    .map(({ _id, name, mode, position }) => ({ _id, name, mode: MODES.includes(mode) ? mode : 'bought', position: Number(position) || 0 }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

function checkName(name, existing, selfId) {
  if (!name) throw userError('Give the category a name.');
  if (name.length > MAX_NAME) throw userError(`Category names can be up to ${MAX_NAME} characters.`);
  const clash = existing.find((entry) => entry._id !== selfId && entry.name.toLowerCase() === name.toLowerCase());
  if (clash) throw userError(`There's already a category called "${clash.name}".`);
}

function checkMode(mode) {
  if (!MODES.includes(mode)) throw userError('Choose whether its products are made here or bought in.');
}

async function create({ name, mode } = {}) {
  const existing = await list();
  if (existing.length >= MAX_CATEGORIES) throw userError(`Up to ${MAX_CATEGORIES} categories.`);
  const clean = cleanName(name);
  checkName(clean, existing);
  checkMode(mode);
  const position = existing.reduce((max, entry) => Math.max(max, entry.position), 0) + 1;
  return categories.insert({ name: clean, mode, position });
}

async function update(id, { name, mode } = {}) {
  const existing = await list();
  const current = existing.find((entry) => entry._id === id);
  if (!current) throw userError('That category no longer exists.', 404);
  const changes = {};
  if (name !== undefined) {
    changes.name = cleanName(name);
    checkName(changes.name, existing, id);
  }
  if (mode !== undefined) {
    checkMode(mode);
    changes.mode = mode;
  }
  return categories.update(id, changes);
}

async function remove(id) {
  await categories.remove(id);
}

// Puts the categories in the order given (any left out keep their place after).
async function reorder(ids = []) {
  const existing = await list();
  const order = [...ids.filter((id) => existing.some((entry) => entry._id === id)), ...existing.map((entry) => entry._id).filter((id) => !ids.includes(id))];
  for (const [index, id] of order.entries()) await categories.update(id, { position: index + 1 });
  return list();
}

// Product tags: short labels like Sorbet or Pet treats, any number per product.
const MAX_TAGS = 12;
const MAX_TAG = 40;
function cleanTags(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw userError('Tags must be a list.');
  const seen = new Set();
  const tags = [];
  for (const raw of input) {
    const tag = cleanName(raw).slice(0, MAX_TAG);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
  }
  if (tags.length > MAX_TAGS) throw userError(`A product can have up to ${MAX_TAGS} tags.`);
  return tags;
}

// A product's tags with one renamed (merging into a tag it already has) or removed.
function renameTag(tags = [], from, to) {
  const key = cleanName(from).toLowerCase();
  const next = cleanName(to);
  const out = [];
  for (const tag of tags) {
    const value = tag.toLowerCase() === key ? next : tag;
    if (value && !out.some((entry) => entry.toLowerCase() === value.toLowerCase())) out.push(value);
  }
  return out;
}

module.exports = { MODES, list, create, update, remove, reorder, kindFor, cleanTags, renameTag };
