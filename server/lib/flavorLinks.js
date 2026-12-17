// Ties the flavor names orders carry (what the website calls them) to recipes.
// A recipe is linked to a website flavor by its own name, or by the names in its
// "Sold on the website as" list (siteFlavors). Order lines are read through these
// links, so a flavor renamed on the website, or spelled differently, still lands
// on the right recipe in Production and in the Products counts.
const plain = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, ' ').trim();

function cleanSiteFlavors(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : String(list || '').split(','))
    .map((name) => String(name || '').trim().slice(0, 80))
    .filter((name) => name && !seen.has(plain(name)) && seen.add(plain(name)))
    .slice(0, 20);
}

// flavor name -> the recipe's name (or the flavor as it was, when nothing links it).
function resolver(items) {
  const recipes = (items || []).filter((item) => item.type === 'product');
  const byName = new Map();
  // Explicit links win over a recipe that merely shares the name.
  for (const recipe of recipes) byName.set(plain(recipe.name), recipe);
  for (const recipe of recipes) for (const name of recipe.siteFlavors || []) byName.set(plain(name), recipe);
  const resolve = (flavor) => byName.get(plain(flavor))?.name || flavor;
  resolve.recipeFor = (flavor) => byName.get(plain(flavor)) || null;
  return resolve;
}

// Orders with each line's flavor read through the links.
function linkOrders(orders, items) {
  const resolve = resolver(items);
  return (orders || []).map((order) => ({
    ...order,
    items: (order.items || []).map((item) => (item.flavor ? { ...item, flavor: resolve(item.flavor) } : item))
  }));
}

// Another recipe already sold as one of these names?
function linkClash(siteFlavors, items, selfId) {
  for (const name of siteFlavors) {
    const other = (items || []).find((item) => item.type === 'product' && item._id !== selfId && (plain(item.name) === plain(name) || (item.siteFlavors || []).some((linked) => plain(linked) === plain(name))));
    if (other) return { name, other };
  }
  return null;
}

module.exports = { plain, cleanSiteFlavors, resolver, linkOrders, linkClash };
