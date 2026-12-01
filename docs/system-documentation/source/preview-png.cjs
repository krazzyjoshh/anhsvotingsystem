const fs = require('node:fs');
const path = require('node:path');
const {createRequire} = require('node:module');
const external = createRequire(path.join(process.argv[2], 'package.json'));
const {Resvg} = external('@resvg/resvg-js');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'png-work/png-manifest.json')));
const output = path.join(__dirname, 'png-work/previews');
fs.mkdirSync(output, {recursive:true});
const results = [];
for (const entry of manifest.images) {
  const input = fs.readFileSync(path.join(root, 'png', entry.file));
  if (input.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error(entry.file+' signature');
  const width = input.readUInt32BE(16), height = input.readUInt32BE(20);
  let physical;
  for (let offset=8; offset<input.length;) {
    const length = input.readUInt32BE(offset), kind=input.toString('ascii', offset+4, offset+8);
    if (kind==='pHYs') physical=[input.readUInt32BE(offset+8), input.readUInt32BE(offset+12), input[offset+16]];
    offset += length+12;
  }
  if (width<=height || width!==entry.width || height!==entry.height) throw Error(entry.file+' dimensions');
  if (String(physical)!=='11811,11811,1') throw Error(entry.file+' DPI metadata');
  if (entry.minimumFontPt<14 || entry.geometryIssues!==0) throw Error(entry.file+' geometry');
  const previewPath=path.join(output, entry.file), originalPath=path.join(root, 'png', entry.file);
  if (!fs.existsSync(previewPath) || fs.statSync(previewPath).mtimeMs < fs.statSync(originalPath).mtimeMs) {
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image width="${width}" height="${height}" href="data:image/png;base64,${input.toString('base64')}"/></svg>`;
    const preview=new Resvg(svg, {fitTo:{mode:'width', value:1800}}).render().asPng();
    fs.writeFileSync(previewPath, preview);
  }
  results.push({file:entry.file, width, height, dpi:300, bytes:input.length});
}
fs.writeFileSync(path.join(__dirname, 'png-work/png-validation.json'), JSON.stringify({validated:results.length, files:results}, null, 2));
console.log(JSON.stringify({validated:results.length, bytes:results.reduce((s,e)=>s+e.bytes,0), previews:output}));
