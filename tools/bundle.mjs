// Builds dist/tollbound.html: the whole game in one self-contained file (no network, no build
// dependencies). Each module becomes a function scope; imports become lookups on its exports.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const entry = resolve(root, 'src/main.js');
const mods = new Map();         // absolute path -> { id, code, deps }
const order = [];
const loading = [];             // the chain of modules being loaded, to catch import cycles

// A cycle works in the browser when the value is only used later, but here each module's imports are
// read the moment it runs, so one half of the cycle would read the other before it exists: refuse it.
async function load(file) {
  if (loading.includes(file)) throw new Error('import cycle: ' + [...loading.slice(loading.indexOf(file)), file].map((f) => relative(root, f)).join(' -> '));
  if (mods.has(file)) return;
  const m = { id: 'm' + mods.size, deps: [] };
  mods.set(file, m);
  loading.push(file);
  let src = await readFile(file, 'utf8');
  if (file === resolve(root, 'src/gen/art.js')) src = await inlineArt(src);
  const imports = [];
  src = src.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?[ \t]*$/gm, (all, names, spec) => {
    const dep = resolve(dirname(file), spec);
    // `a as b` becomes the destructuring `a: b`
    imports.push({ names: names.replace(/\s+/g, ' ').trim().replace(/([\w$]+) as ([\w$]+)/g, '$1: $2'), dep });
    return '';
  });
  // a namespace import is the module's whole export object
  src = src.replace(/^import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s+from\s*'([^']+)';?[ \t]*$/gm, (all, name, spec) => {
    imports.push({ ns: name, dep: resolve(dirname(file), spec) });
    return '';
  });
  if (/^import\s/m.test(src)) throw new Error('unsupported import form in ' + file);
  for (const im of imports) { await load(im.dep); m.deps.push(im.dep); }
  const names = [];
  src = src.replace(/^export\s+(async\s+function|function|class|const|let)\s+([A-Za-z_$][\w$]*)/gm, (all, kind, name) => { names.push(name); return `${kind} ${name}`; });
  if (/^export\s/m.test(src)) throw new Error('unsupported export form in ' + file);
  const head = imports.map((im) => im.ns ? `const ${im.ns} = ${mods.get(im.dep).id};` : `const { ${im.names} } = ${mods.get(im.dep).id};`).join('\n');
  m.code = `// ---- ${relative(root, file)}\nconst ${m.id} = (() => {\n${head}\n${src.trim()}\nreturn { ${names.join(', ')} };\n})();\n`;
  order.push(m);
  loading.pop();
}

// The generated art goes into the page as data URIs, so the file still needs no network.
async function inlineArt(src) {
  const keys = [...src.matchAll(/^  '([^']+)',$/gm)].map((m) => m[1]);
  const parts = [];
  for (const k of keys) {
    const b64 = (await readFile(resolve(root, 'assets/art', k + '.webp'))).toString('base64');
    parts.push(`  '${k}': 'data:image/webp;base64,${b64}',`);
  }
  return src.replace('export const ART_INLINE = null;', `export const ART_INLINE = {\n${parts.join('\n')}\n};`);
}

await load(entry);
const js = '"use strict";\n' + order.map((m) => m.code).join('\n');
let html = await readFile(resolve(root, 'index.html'), 'utf8');
html = html.replace('<script type="module" src="src/main.js"></script>', () => `<script>\n${js.replace(/<\/script/g, '<\\/script')}\n</script>`);
await mkdir(resolve(root, 'dist'), { recursive: true });
await writeFile(resolve(root, 'dist/tollbound.html'), html);
console.log(`dist/tollbound.html  ${(html.length / 1024).toFixed(0)} KB  (${order.length} modules)`);
