// Auto-sorting the order page, for the back office preview. The same rules as
// server/lib/orderSort.js (which decides what customers see); keep them in step.

export const SORT_CHOICES = [
  { value: 'manual', label: 'By hand (drag to arrange)' },
  { value: 'mostOrdered', label: 'Most ordered' },
  { value: 'rating', label: 'Customer rating' },
  { value: 'name', label: 'Name A–Z' }
];
export const WINDOW_CHOICES = [
  { value: 30, label: 'Last 30 days' },
  { value: 90, label: 'Last 90 days' },
  { value: 365, label: 'Last year' },
  { value: 0, label: 'All time' }
];
export const MIN_RATINGS = 3;

export function sortKeys(keys, settings, stats, nameOf = (key) => key) {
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

export function arrange(keys, settings = {}, stats = {}, nameOf) {
  if (!settings.sort || settings.sort === 'manual') return keys;
  const pinned = new Set((settings.pinned || []).filter((key) => keys.includes(key)));
  const loose = sortKeys(keys.filter((key) => !pinned.has(key)), settings, stats, nameOf);
  let next = 0;
  return keys.map((key) => (pinned.has(key) ? key : loose[next++]));
}
