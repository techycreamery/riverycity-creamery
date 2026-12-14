// Tags staff put on orders and customers, like "VIP", "Wholesale" or "Nut allergy".
// Trimmed, at most 30 characters each and 20 per record, no duplicates (ignoring case).
function cleanTags(input) {
  const list = Array.isArray(input) ? input : String(input || '').split(',');
  const seen = new Set();
  const tags = [];
  for (const raw of list) {
    const tag = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 20) break;
  }
  return tags;
}

module.exports = { cleanTags };
