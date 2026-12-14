// Packed-container photos in assets/containers, looked up by flavor name:
// "Peaches and Cream" -> containers/peaches_and_cream.png.
const containerImages = Object.fromEntries(
  Object.entries(import.meta.glob('../assets/containers/*.png', { eager: true, import: 'default' }))
    .map(([path, url]) => [path.split('/').pop().replace(/\.png$/i, ''), url])
);

export function getContainerImage(flavorName) {
  const key = String(flavorName || '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  return containerImages[key];
}
