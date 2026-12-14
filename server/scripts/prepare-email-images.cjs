// Run on macOS after changing product photos. The API deploys separately from
// the Vite site, so it ships small, self-contained, email-sized PNGs.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const assets = path.resolve(__dirname, '../../client/src/assets');
const output = path.resolve(__dirname, '../email/images');
fs.mkdirSync(output, { recursive: true });
const pictures = new Map();
for (const [directory, suffix] of [['scoops', '_scoop'], ['containers', '']]) {
  for (const file of fs.readdirSync(path.join(assets, directory)).sort()) {
    if (!file.endsWith(suffix + '.png')) continue;
    const flavor = file.slice(0, -(suffix.length + 4));
    if (!pictures.has(flavor)) pictures.set(flavor, { directory, file });
  }
}
for (const [flavor, { directory, file }] of pictures) {
  const target = path.join(output, flavor + (directory === 'scoops' ? '-scoop.png' : '-container.png'));
  execFileSync('sips', ['-Z', '192', path.join(assets, directory, file), '--out', target]);
}
console.log('Prepared %d flavor thumbnails.', pictures.size);
