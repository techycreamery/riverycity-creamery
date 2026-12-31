// The tree of places the back office is organised by:
//
//   company                      the whole business ("All of Steel Barrel")
//     group:<id>                 a grouping of stores, any depth (e.g. Region → Territory)
//       store:<id>               one shop
//
// Groups are the territories (lib/territories.js, collection `territories`): each
// can sit inside another group (parentId) and has a level name ("Territory",
// "Region"…). A store belongs to at most one group (territory.storeIds); a store
// in no group, and a group with no parent, sit directly under the company.
//
// People hold roles at places (lib/access.js). Anything recorded before stores
// were tracked (an order, chat or task with no store) counts as the first store's.
const store = require('./store');

const groups = store.collection('territories');
const COMPANY = 'company';

const storeKey = (id) => `store:${id}`;
const groupKey = (id) => `group:${id}`;
const fail = (message, status = 400) => Object.assign(new Error(message), { status, statusCode: status });

function parseKey(key) {
  const text = String(key || '');
  if (text === COMPANY) return { kind: 'company', id: '' };
  const match = /^(store|group):([\w-]{1,64})$/.exec(text);
  return match ? { kind: match[1], id: match[2] } : null;
}

const COMPANY_NAME = 'All of Steel Barrel';
async function companyName() {
  return COMPANY_NAME;
}

// Everything at once: nodes keyed by place key, with parent and children.
// Cached briefly; call changed() after editing stores or groups.
let cached = null;
let cachedAt = 0;
function changed() {
  cached = null;
}

async function load() {
  if (cached && Date.now() - cachedAt < 5000) return cached;
  const [storeList, groupList, name] = await Promise.all([require('./stores').list(), groups.list(), companyName()]);
  const nodes = new Map();
  nodes.set(COMPANY, { key: COMPANY, kind: 'company', id: '', name, level: 'Company', parent: null, children: [] });
  const groupIds = new Set(groupList.map((entry) => entry._id));
  for (const entry of groupList) {
    nodes.set(groupKey(entry._id), { key: groupKey(entry._id), kind: 'group', id: entry._id, name: entry.name, level: entry.level || 'Territory', parent: null, rawParent: entry.parentId && groupIds.has(entry.parentId) ? groupKey(entry.parentId) : COMPANY, storeIds: entry.storeIds || [], children: [] });
  }
  // Guard against a loop in saved parents: a group whose chain comes back round hangs off the company.
  for (const node of nodes.values()) {
    if (node.kind !== 'group') continue;
    const seen = new Set([node.key]);
    let parent = node.rawParent;
    let loop = false;
    while (parent && parent !== COMPANY) {
      if (seen.has(parent)) {
        loop = true;
        break;
      }
      seen.add(parent);
      parent = nodes.get(parent)?.rawParent;
    }
    node.parent = loop ? COMPANY : node.rawParent;
  }
  for (const node of nodes.values()) delete node.rawParent;
  const storeGroup = new Map();
  for (const entry of groupList) for (const id of entry.storeIds || []) if (!storeGroup.has(id)) storeGroup.set(id, groupKey(entry._id));
  for (const entry of storeList) {
    nodes.set(storeKey(entry._id), { key: storeKey(entry._id), kind: 'store', id: entry._id, name: entry.name, level: 'Store', parent: storeGroup.get(entry._id) || COMPANY, active: entry.active !== false, children: [] });
  }
  for (const node of nodes.values()) if (node.parent) nodes.get(node.parent)?.children.push(node.key);
  // The home store (lib/storeStock.js pins it), else the first store: older
  // records without a store belong to it.
  const pinned = (await store.collection('store_stock_settings').get('home'))?.storeId;
  const defaultStoreId = (pinned && storeList.some((entry) => entry._id === pinned) ? pinned : storeList[0]?._id) || '';
  cached = { nodes, defaultStoreId, storeList };
  cachedAt = Date.now();
  return cached;
}

function ancestorsIn(nodes, key) {
  const out = [];
  let parent = nodes.get(key)?.parent;
  while (parent) {
    out.push(parent);
    parent = nodes.get(parent)?.parent;
  }
  return out;
}

// True when `outer` is `inner` or one of its ancestors.
function coversIn(nodes, outer, inner) {
  return outer === inner || ancestorsIn(nodes, inner).includes(outer);
}

function storesUnderIn(nodes, key) {
  const node = nodes.get(key);
  if (!node) return [];
  if (node.kind === 'store') return [node.id];
  return node.children.flatMap((child) => storesUnderIn(nodes, child));
}

function subtreeIn(nodes, key) {
  const node = nodes.get(key);
  if (!node) return [];
  return [key, ...node.children.flatMap((child) => subtreeIn(nodes, child))];
}

// The store a record belongs to: its own, or the first store for older records.
function storeOfRecord(record, defaultStoreId) {
  return String(record?.storeId || '') || defaultStoreId;
}

async function tree() {
  const { nodes } = await load();
  return nodes;
}
async function ancestors(key) {
  return ancestorsIn((await load()).nodes, key);
}
async function covers(outer, inner) {
  return coversIn((await load()).nodes, outer, inner);
}
async function storesUnder(key) {
  return storesUnderIn((await load()).nodes, key);
}
async function defaultStoreId() {
  return (await load()).defaultStoreId;
}
async function name(key) {
  return (await load()).nodes.get(key)?.name || '';
}

// A plain list for the back office: [{ key, kind, name, level, parent, depth, storeCount }].
function flatten(nodes, keys) {
  const out = [];
  const walk = (key, depth) => {
    const node = nodes.get(key);
    if (!node) return;
    if (!keys || keys.has(key)) out.push({ key, kind: node.kind, id: node.id, name: node.name, level: node.level, parent: node.parent, depth, storeCount: storesUnderIn(nodes, key).length, active: node.active !== false });
    const children = [...node.children].sort((a, b) => {
      const left = nodes.get(a);
      const right = nodes.get(b);
      return (left.kind === 'group' ? 0 : 1) - (right.kind === 'group' ? 0 : 1) || left.name.localeCompare(right.name);
    });
    for (const child of children) walk(child, depth + 1);
  };
  walk(COMPANY, 0);
  return out;
}

async function list() {
  const { nodes } = await load();
  return flatten(nodes);
}

// Checks a new parent for a group: it must exist and not be the group itself or inside it.
async function checkParent(groupId, parentId) {
  if (!parentId) return '';
  const { nodes } = await load();
  const parent = nodes.get(groupKey(parentId));
  if (!parent) throw fail('That parent group no longer exists.');
  if (groupId && coversIn(nodes, groupKey(groupId), groupKey(parentId))) throw fail('A group can’t sit inside itself or one of its own groups.');
  return String(parentId);
}

module.exports = {
  COMPANY, storeKey, groupKey, parseKey, load, changed, tree, ancestors, covers, storesUnder, defaultStoreId, name, list,
  flatten, ancestorsIn, coversIn, storesUnderIn, subtreeIn, storeOfRecord, checkParent
};
