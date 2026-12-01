// Optional syntax verification. Dependencies live outside this repository.
// node source/validate-mermaid.mjs <directory containing node_modules/mermaid and jsdom>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const dependencyRoot = path.resolve(process.argv[2]);
const requireExternal = createRequire(path.join(dependencyRoot, 'package.json'));
const { JSDOM } = requireExternal('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>');
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.SVGElement = dom.window.SVGElement;
const { default: mermaid } = await import(pathToFileURL(path.join(dependencyRoot, 'node_modules/mermaid/dist/mermaid.esm.mjs')));
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict' });
const output = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const diagramDirectory = path.join(output, 'diagrams');
const files = fs.readdirSync(diagramDirectory).filter(f => f.endsWith('.mmd')).sort();
const results = [];
for (const file of files) {
  const result = await mermaid.parse(fs.readFileSync(path.join(diagramDirectory, file), 'utf8'));
  results.push({ file, diagramType: result.diagramType, parsed: true });
}
const version = JSON.parse(fs.readFileSync(path.join(dependencyRoot, 'node_modules/mermaid/package.json'), 'utf8')).version;
const verification = { mermaidVersion: version, diagramsParsed: results.length, results };
fs.writeFileSync(path.join(output, 'mermaid-validation.json'), JSON.stringify(verification, null, 2) + '\n');
console.log(JSON.stringify(verification, null, 2));
dom.window.close();
