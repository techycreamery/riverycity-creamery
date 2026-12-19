// Short lines describing a cart or order item, as the website's cart shows them.
export function itemTitle(item) {
  if (item.id === 'take-home' || item.name === 'Prepacked') return item.flavor || item.name;
  return item.name;
}

export function itemDetails(item) {
  const lines = [];
  const prepacked = item.customizations?.prepacked;
  if (item.id === 'take-home' || item.name === 'Prepacked') {
    lines.push(item.size);
    if (prepacked?.vegan) lines.push('Vegan');
    if (prepacked?.glutenFree) lines.push('Gluten-free');
    return lines.filter(Boolean);
  }
  const cake = item.cakeBuild;
  if (cake) {
    lines.push([cake.shape, item.size].filter(Boolean).join(' · '));
    lines.push(`Top: ${cake.topLayer} · Bottom: ${cake.bottomLayer}`);
    const middles = [cake.middle, ...(cake.additionalMiddleLayers || [])].filter(Boolean);
    if (middles.length) lines.push(`Middle: ${middles.join(', ')}`);
    if (cake.sauces?.length) lines.push(`Sauces: ${cake.sauces.join(', ')}`);
    if (cake.message) lines.push(`Writing: “${cake.message}”`);
    return lines;
  }
  const box = item.customizations?.partyBox;
  if (box) {
    lines.push(item.size);
    if (box.flavors?.length) lines.push(`Flavors: ${box.flavors.join(', ')}`);
    if (box.sauces?.length) lines.push(`Sauces: ${box.sauces.join(', ')}`);
    if (box.toppings?.length) lines.push(`Toppings: ${box.toppings.join(', ')}`);
    if (box.note) lines.push(`Note: ${box.note}`);
    return lines;
  }
  return [item.flavor, item.size].filter(Boolean);
}
