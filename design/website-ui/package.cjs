// Package only the verified website captures and their explicitly listed assets.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const directory = __dirname;
const archivePath = path.resolve(directory, '../ANHS-Actual-Website-UI.zip');
const frames = JSON.parse(fs.readFileSync(path.join(directory, 'screens.json'), 'utf8'));
const validation = JSON.parse(fs.readFileSync(path.join(directory, 'validation.json'), 'utf8'));
if (frames.length !== 20 || validation.comparisons.length !== 20 || validation.sourceErrors.length || validation.unmatchedAPIRequests.length) throw new Error('Incomplete website export.');
const mismatches = validation.comparisons.filter(item => !item.sameSize || item.changedPercent > 0.1 || item.scripts !== 0 || !item.images);
if (mismatches.length) throw new Error('Resolve rendering differences before packaging: ' + mismatches.map(item => item.slug).join(', '));
const sources = JSON.parse(fs.readFileSync(path.join(directory, 'source-files.json'), 'utf8'));
for (const source of sources) {
 const original = path.resolve(directory, '../..', source.path);
 const hash = crypto.createHash('sha256').update(fs.readFileSync(original)).digest('hex');
 if (hash !== source.sha256) throw new Error('Frontend changed after capture: ' + source.path);
}
const files = ['README.md', 'preview.html', 'screens.json', 'validation.json', 'source-files.json'];
for (const frame of frames) files.push(frame.html, frame.reference);
function addFolder(relative) {
 for (const entry of fs.readdirSync(path.join(directory, relative), { withFileTypes: true })) {
  const name = relative + '/' + entry.name;
  if (entry.isDirectory()) addFolder(name); else files.push(name);
 }
}
addFolder('assets');
addFolder('source');
for (const relative of files) if (!fs.statSync(path.join(directory, relative)).isFile()) throw new Error('Missing ' + relative);
const packageManifest = { package: path.basename(archivePath), target: 'https://www.figma.com/design/J3NhUhWs1zObjBWjOB2yjg/anhsvotingsystem', interface: 'Actual website React DOM and original CSS', screenCount: frames.length, remoteFigmaUpload: 'not_performed', entries: files };
fs.writeFileSync(path.join(directory, 'package-manifest.json'), JSON.stringify(packageManifest, null, 2) + '\n');
files.push('package-manifest.json');
const psQuote = value => "'" + value.replaceAll("'", "''") + "'";
const script = `
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$captureDirectory=${psQuote(directory)}
$archiveFile=${psQuote(archivePath)}
$relativeFiles=@(${files.map(psQuote).join(',')})
$archiveStream=[System.IO.File]::Open($archiveFile,[System.IO.FileMode]::Create)
$archive=[System.IO.Compression.ZipArchive]::new($archiveStream,[System.IO.Compression.ZipArchiveMode]::Create)
try { foreach ($entry in $relativeFiles) { [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,(Join-Path $captureDirectory $entry),$entry,[System.IO.Compression.CompressionLevel]::Optimal) | Out-Null } }
finally { $archive.Dispose(); $archiveStream.Dispose() }
$check=[System.IO.Compression.ZipFile]::OpenRead($archiveFile)
try { if ($check.Entries.Count -ne $relativeFiles.Count) { throw 'Incorrect ZIP inventory.' }; Write-Output $check.Entries.Count }
finally { $check.Dispose() }
`;
const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, encoding: 'utf8', timeout: 60000 });
if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'ZIP packaging failed.');
console.log(JSON.stringify({ archive: archivePath, files: files.length, screens: frames.length, sizeMB: Number((fs.statSync(archivePath).size / 1024 / 1024).toFixed(2)), sha256: crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex') }));
