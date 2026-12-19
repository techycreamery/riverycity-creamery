// Auto-sorting the order page. A quick filter (or All) can sort itself by how
// much each product is ordered, by customer rating, or by name. Products staff
// pin keep their exact spot; the rest fill the other spots in sorted order.
//
// A filter saves: sort ('manual' | 'mostOrdered' | 'rating' | 'name'),
// window (days of orders to count for mostOrdered; 0 = all time) and pinned
// (product keys). A pinned product's spot is its place in the filter's list.
//
// The same rules are in client/src/components/admin/orderSort.js for the back
// office preview; keep them in step.

const SORTS = ['manual', 'mostOrdered', 'rating', 'name'];
const WINDOWS = [30, 90, 365, 0];
// Fewer ratings than this and a product sorts after the rated ones.
const MIN_RATINGS = 3;

// Sorts keys by the rule; ties keep the order they came in.
function sortKeys(keys, settings, stats, nameOf = (key) => key) {
  const index = new Map(keys.map((key, i) => [key, i]));
  const ordered = stats?.ordered?.[String(settings.window ?? 0)] || {};
  const allTime = stats?.ordered?.['0'] || {};
  const rated = stats?.ratings || {};
  const byIndex = (a, b) => index.get(a) - index.get(b);
  const compare = {
    mostOrdered: (a, b) => (ordered[b] || 0) - (ordered[a] || 0) || byIndex(a, b),
    rating: (a, b) => {
      const ra = rated[a]?.count >= MIN_RATINGS ? rated[a] : null;
      const rb = rated[b]?.count >= MIN_RATINGS ? rated[b] : null;
      if (ra && rb) return rb.average - ra.average || rb.count - ra.count || byIndex(a, b);
      if (ra || rb) return ra ? -1 : 1;
      return (allTime[b] || 0) - (allTime[a] || 0) || byIndex(a, b);
    },
    name: (a, b) => String(nameOf(a)).localeCompare(String(nameOf(b)), 'en', { sensitivity: 'base' }) || byIndex(a, b)
  }[settings.sort];
  return compare ? [...keys].sort(compare) : keys;
}

// The list as customers see it: pinned products at their spots, the rest sorted around them.
function arrange(keys, settings = {}, stats = {}, nameOf) {
  if (!settings.sort || settings.sort === 'manual') return keys;
  const pinned = new Set((settings.pinned || []).filter((key) => keys.includes(key)));
  const loose = sortKeys(keys.filter((key) => !pinned.has(key)), settings, stats, nameOf);
  let next = 0;
  return keys.map((key) => (pinned.has(key) ? key : loose[next++]));
}

module.exports = { SORTS, WINDOWS, MIN_RATINGS, sortKeys, arrange };
