// Download only the public font used by the existing web/index.html.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const folder = path.join(__dirname, 'assets/fonts');
fs.mkdirSync(folder, { recursive: true });
(async () => {
 const stylesheet = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap';
 const response = await fetch(stylesheet, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' }, signal: AbortSignal.timeout(25000) });
 if (!response.ok) throw new Error('Font stylesheet HTTP ' + response.status);
 let css = await response.text();
 const urls = [...new Set([...css.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)].map(match => match[1]))];
 for (const url of urls) {
  const fontResponse = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!fontResponse.ok) throw new Error('Font HTTP ' + fontResponse.status);
  const buffer = Buffer.from(await fontResponse.arrayBuffer());
  const name = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16) + '.woff2';
  fs.writeFileSync(path.join(folder, name), buffer);
  css = css.replaceAll(url, 'data:font/woff2;base64,' + buffer.toString('base64'));
 }
 fs.writeFileSync(path.join(folder, 'plus-jakarta-sans.css'), css);
 const license = await fetch('https://raw.githubusercontent.com/google/fonts/main/ofl/plusjakartasans/OFL.txt', { signal: AbortSignal.timeout(25000) });
 if (!license.ok) throw new Error('Font license HTTP ' + license.status);
 fs.writeFileSync(path.join(folder, 'OFL.txt'), await license.text());
 fs.writeFileSync(path.join(folder, 'SOURCE.txt'), 'Font: Plus Jakarta Sans\nStylesheet: '+stylesheet+'\nPublic font binaries downloaded from fonts.gstatic.com.\n');
 console.log(JSON.stringify({ family:'Plus Jakarta Sans', publicFontFiles:urls.length, folder }));
})().catch(error => { console.error(error.message); process.exitCode=1; });
