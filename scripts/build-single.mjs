// Zero-dependency Node.js bundler for E2 Kart Rally -> single offline HTML file.
// Bundles src/main.js + all imported src/*.js + vendored Three.js & addons + src/styles.css + MIT LICENSEs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const THREE_MAIN = path.join(ROOT, 'vendor/three/build/three.module.js');
const THREE_ADDONS = path.join(ROOT, 'vendor/three/examples/jsm');

function resolveSpec(spec, fromFile) {
  if (spec === 'three') return THREE_MAIN;
  if (spec.startsWith('three/addons/')) {
    return path.join(THREE_ADDONS, spec.slice('three/addons/'.length));
  }
  if (spec.startsWith('./') || spec.startsWith('../')) {
    return path.resolve(path.dirname(fromFile), spec);
  }
  throw new Error(`Unsupported import specifier "${spec}" in ${fromFile}`);
}

// Convert ES module export/import syntax into a CommonJS-like module factory body.
function transformModule(code, filePath, depsOut) {
  let out = code;
  const exportsList = []; // [exportedName, localExpr]

  // Strip import statements (supports single-line and multi-line named/namespace/default imports)
  out = out.replace(/^[ \t]*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];?/gm, (full, clause, spec) => {
    const target = resolveSpec(spec, filePath);
    depsOut.add(target);
    const id = JSON.stringify(relId(target));
    const c = clause.trim();
    if (c.startsWith('* as ')) {
      const name = c.slice(5).trim();
      return `const ${name} = __req(${id});`;
    }
    if (c.startsWith('{')) {
      const inner = c.slice(1, -1).replace(/\s+as\s+/g, ': ');
      return `const { ${inner} } = __req(${id});`;
    }
    // default import or default + named
    if (c.includes('{')) {
      const [def, rest] = c.split(',');
      const inner = rest.trim().slice(1, -1).replace(/\s+as\s+/g, ': ');
      return `const ${def.trim()} = __req(${id}).default; const { ${inner} } = __req(${id});`;
    }
    return `const ${c} = __req(${id}).default;`;
  });

  // Side-effect imports
  out = out.replace(/^[ \t]*import\s+['"]([^'"]+)['"];?/gm, (_, spec) => {
    const target = resolveSpec(spec, filePath);
    depsOut.add(target);
    return `__req(${JSON.stringify(relId(target))});`;
  });

  // export default class/function/expression
  out = out.replace(/^[ \t]*export\s+default\s+/gm, 'exports.default = ');

  // export async function name / export function name
  out = out.replace(/^[ \t]*export\s+(async\s+)?function\s+([A-Za-z0-9_$]+)/gm, (_, asyncKw, name) => {
    exportsList.push([name, name]);
    return `${asyncKw || ''}function ${name}`;
  });

  // export class name
  out = out.replace(/^[ \t]*export\s+class\s+([A-Za-z0-9_$]+)/gm, (_, name) => {
    exportsList.push([name, name]);
    return `class ${name}`;
  });

  // export const/let/var name
  out = out.replace(/^[ \t]*export\s+(const|let|var)\s+([A-Za-z0-9_$]+)/gm, (_, kw, name) => {
    exportsList.push([name, name]);
    return `${kw} ${name}`;
  });

  // export { a, b as c } (handles multi-line export blocks like three.module.js!)
  out = out.replace(/^[ \t]*export\s*\{([\s\S]*?)\};?/gm, (_, body) => {
    const items = body.split(',').map((s) => s.trim()).filter(Boolean);
    const assigns = [];
    for (const item of items) {
      const m = item.match(/^([A-Za-z0-9_$]+)(?:\s+as\s+([A-Za-z0-9_$]+))?$/);
      if (m) {
        const local = m[1], exp = m[2] || m[1];
        // Define getter if large? Direct assignment after all declarations works cleanly for Three.js & src
        assigns.push(`${JSON.stringify(exp)}: ${local}`);
      }
    }
    return `Object.assign(exports, { ${assigns.join(', ')} });`;
  });

  if (exportsList.length) {
    const tail = exportsList.map(([e, l]) => `exports[${JSON.stringify(e)}] = ${l};`).join(' ');
    out += `\n${tail}\n`;
  }
  return out;
}

function relId(absPath) {
  return path.relative(ROOT, absPath).replace(/\\/g, '/');
}

// Walk dependency graph starting from src/main.js
const modules = new Map(); // id -> transformed body
const order = [];
const visiting = new Set();

function collect(filePath) {
  const norm = path.resolve(filePath);
  const id = relId(norm);
  if (modules.has(id) || visiting.has(id)) return;
  visiting.add(id);
  const raw = fs.readFileSync(norm, 'utf8');
  const deps = new Set();
  const body = transformModule(raw, norm, deps);
  for (const d of deps) collect(d);
  modules.set(id, body);
  order.push(id);
  visiting.delete(id);
}

const entry = path.join(ROOT, 'src/main.js');
collect(entry);

console.log(`Bundled ${order.length} modules:`);
order.forEach((id) => console.log('  -', id));

const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8');
const gameLicense = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8').trim();
const threeLicense = fs.readFileSync(path.join(ROOT, 'vendor/three/LICENSE'), 'utf8').trim();

// Assemble pure offline IIFE bundle
const parts = [];
parts.push('(function(){');
parts.push('"use strict";');
parts.push('const __factories = Object.create(null);');
parts.push('const __cache = Object.create(null);');
parts.push('function __req(id) {');
parts.push('  if (__cache[id]) return __cache[id].exports;');
parts.push('  const fn = __factories[id];');
parts.push('  if (!fn) throw new Error("Missing bundled module: " + id);');
parts.push('  const mod = { exports: {} };');
parts.push('  __cache[id] = mod;');
parts.push('  fn(mod.exports, __req);');
parts.push('  return mod.exports;');
parts.push('}');
for (const id of order) {
  parts.push(`__factories[${JSON.stringify(id)}] = function(exports, __req) {\n${modules.get(id)}\n};`);
}
parts.push(`__req(${JSON.stringify(relId(entry))});`);
parts.push('})();');

const bundleJs = parts.join('\n').replace(/<\/script>/gi, '<\\/script>');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />
  <title>E2 Kart Rally</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link href="https://fonts.googleapis.com/css2?family=Lilita+One&family=Nunito:wght@700;900&display=swap" rel="stylesheet" />
  <link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>🏁</text></svg>" />
  <style>
${css}
  </style>
</head>
<body>
<!--
E2 Kart Rally — Single-file offline bundle
Based on Turbo Kart Rally (MIT) © 2026 BridgeMind

${gameLicense}

---
Three.js License:

${threeLicense}
-->
  <div id="game-root">
    <canvas id="game-canvas"></canvas>
    <div id="ui-root"></div>
  </div>
  <script>
${bundleJs}
  </script>
</body>
</html>
`;

const outPath = path.join(ROOT, 'e2-kart-rally-all-in-one.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`\nWrote ${outPath} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
