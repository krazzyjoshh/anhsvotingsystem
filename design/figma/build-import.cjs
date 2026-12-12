// Assemble the existing SVG screens at their original sizes for one Figma drop.
const fs = require('node:fs');
const path = require('node:path');
const dir = __dirname;
const screens = JSON.parse(fs.readFileSync(path.join(dir, 'screens.json'), 'utf8'));
const escapeXml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const columns = 4;
const gutter = 120;
const margin = 120;
const cellWidth = Math.max(...screens.map(s => s.w)) + gutter;
const cellHeight = Math.max(...screens.map(s => s.h)) + 120;
const width = columns * cellWidth + margin * 2 - gutter;
const height = Math.ceil(screens.length / columns) * cellHeight + 320;
const parts = [
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
  '<title>ANHS Vote - All 20 screens at original size</title>',
  '<desc>Prepared for the anhsvotingsystem Figma file. All student names, codes, dates, and election numbers are fictional design samples.</desc>',
  `<rect width="${width}" height="${height}" fill="#E9EEF7"/>`,
  '<text x="120" y="100" font-family="Arial, sans-serif" font-size="48" font-weight="700" fill="#14213D">ANHS Vote / Your school. Your voice.</text>',
  '<text x="120" y="154" font-family="Arial, sans-serif" font-size="22" fill="#64748B">20 screens at original dimensions / Desktop 1440 px / Mobile 390 px / Print / Design system</text>',
];
for (const [index, screen] of screens.entries()) {
  const x = margin + (index % columns) * cellWidth;
  const y = 240 + Math.floor(index / columns) * cellHeight;
  const svg = fs.readFileSync(path.join(dir, 'screens', screen.slug + '.svg'), 'utf8');
  const body = svg.replace(/^<svg\b[^>]*>/, '').replace(/<\/svg>\s*$/, '')
    .replace(/\bid="([^"]+)"/g, (_, id) => `id="${screen.slug}-${id}"`);
  parts.push(`<g id="${escapeXml(screen.slug)}">`);
  parts.push(`<text x="${x}" y="${y}" font-family="Arial, sans-serif" font-size="24" font-weight="700" fill="#14213D">${escapeXml(screen.title)}</text>`);
  parts.push(`<g id="${escapeXml(screen.slug)}-artwork" transform="translate(${x} ${y + 32})">${body}</g></g>`);
}
parts.push('</svg>');
const file = path.join(dir, 'ANHS-Vote-Figma-import.svg');
fs.writeFileSync(file, parts.join('\n'));
fs.writeFileSync(path.join(dir, 'figma-destination.json'), JSON.stringify({
  fileKey: 'J3NhUhWs1zObjBWjOB2yjg',
  fileName: 'anhsvotingsystem',
  pageNodeId: '0:1',
  url: 'https://www.figma.com/design/J3NhUhWs1zObjBWjOB2yjg/anhsvotingsystem?node-id=0-1',
  importAsset: 'ANHS-Vote-Figma-import.svg',
  screens: screens.length,
  originalSizes: true,
  uploadStatus: 'not_uploaded',
  note: 'Local import asset prepared. No Figma editing tool is available in this session; the remote document has not been changed.'
}, null, 2) + '\n');
console.log(JSON.stringify({ file, screens: screens.length, width, height, bytes: fs.statSync(file).size }));
