// Territories: groups of stores, usually run by one owner. A group can sit inside
// another (a region of territories). Reports roll up through them, people given a
// role at one work at every store in it, and pricing formulas can name them. They
// are the middle of the tree of places (lib/places.js).
//
// { name, level ("Territory", "Region"…), parentId ('' = under the company), storeIds }
//
// Every store belongs to one territory, and through it to every group around it.
// The first store came before territories, so it can be without one until someone
// who manages territories next saves it.
const store = require('./store');

const territories = store.collection('territories');

const fail = (message, status = 400) => Object.assign(new Error(message), { status, userFacing: true });
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const holds = (territory, storeId) => (territory.storeIds || []).includes(storeId);

async function list() {
  return (await territories.list()).sort((a, b) => a.name.localeCompare(b.name));
}

async function check(input, current) {
  const name = clean(input.name, 60);
  if (!name) throw fail('Give the territory a name.');
  const all = await list();
  if (all.some((entry) => entry._id !== current?._id && entry.name.toLowerCase() === name.toLowerCase())) throw fail(`There's already a territory called "${name}".`);
  const storeIds = [...new Set((Array.isArray(input.storeIds) ? input.storeIds : []).map(String))];
  const storeList = await require('./stores').list();
  for (const id of storeIds) if (!storeList.some((entry) => entry._id === id)) throw fail('One of those stores no longer exists.');
  const left = storeList.find((entry) => current && holds(current, entry._id) && !storeIds.includes(entry._id));
  if (left) throw fail(`${left.name} needs a territory. Open the store to move it to a different one.`);
  const parentId = await require('./places').checkParent(current?._id, String(input.parentId || ''));
  return { name, storeIds, parentId, level: clean(input.level, 30) || 'Territory' };
}

// A store is in one territory: joining one takes it out of any other.
async function takeFromOthers(storeIds, keepId) {
  for (const other of await territories.list()) {
    if (other._id !== keepId && storeIds.some((id) => holds(other, id))) await territories.update(other._id, { storeIds: other.storeIds.filter((id) => !storeIds.includes(id)) });
  }
}

async function create(input = {}) {
  const next = await check(input);
  await takeFromOthers(next.storeIds, '');
  const saved = await territories.insert(next);
  require('./places').changed();
  return saved;
}

async function update(id, input = {}) {
  const current = await territories.get(id);
  if (!current) throw fail('That territory no longer exists.', 404);
  const next = await check({ ...current, ...input }, current);
  await takeFromOthers(next.storeIds, id);
  const saved = await territories.update(id, next);
  require('./places').changed();
  await require('./pricingEngine').placeRenamed('territory', current.name, saved.name);
  return saved;
}

// Its stores, the groups inside it and its people move to the group around it. One
// that sits right under the company has to be empty first: its people would
// otherwise get their role at every store.
async function remove(id) {
  const current = await territories.get(id);
  if (!current) return;
  const all = await territories.list();
  const parent = all.find((entry) => entry._id === current.parentId);
  const storeIds = (await require('./stores').list()).map((entry) => entry._id).filter((storeId) => holds(current, storeId));
  if (!parent) {
    if (storeIds.length) throw fail(`Move the stores in ${current.name} to another territory first.`);
    await require('./staffUsers').checkNobodyAt(`group:${id}`, current.name);
  }
  for (const child of all.filter((entry) => entry.parentId === id)) await territories.update(child._id, { parentId: parent?._id || '' });
  await territories.remove(id);
  if (parent && storeIds.length) await territories.update(parent._id, { storeIds: [...new Set([...(parent.storeIds || []), ...storeIds])] });
  require('./places').changed();
  if (parent) await require('./staffUsers').movePlace(`group:${id}`, `group:${parent._id}`);
  await require('./pricingEngine').territoryRemoved(id);
}

const get = (id) => territories.get(id);
const ofStore = async (storeId) => (await territories.list()).find((entry) => holds(entry, storeId)) || null;

// The territory chosen on a store's page: one that exists, or a new one by name.
// Checked before the store is saved; the function it gives back puts the store in it.
async function choose({ territoryId, newTerritory } = {}) {
  if (newTerritory) {
    await check({ name: newTerritory });
    return (storeId) => create({ name: newTerritory, storeIds: [storeId] });
  }
  const id = String(territoryId || '');
  if (!id) throw fail('Choose the territory this store is in.');
  if (!(await territories.get(id))) throw fail('That territory no longer exists. Choose another.');
  return async (storeId) => {
    await takeFromOthers([storeId], id);
    const territory = await territories.get(id);
    if (!holds(territory, storeId)) await territories.update(id, { storeIds: [...(territory.storeIds || []), storeId] });
    require('./places').changed();
  };
}

// A deleted store leaves its territory.
const storeRemoved = (storeId) => takeFromOthers([storeId], '');

module.exports = { list, get, create, update, remove, ofStore, choose, storeRemoved };
