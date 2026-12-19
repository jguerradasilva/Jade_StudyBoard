// Writes the licence texts of the third-party packages inside the desktop app (ADR 001): the
// runtime dependencies of core and of the desktop app, and React for the window. The Electron
// runtime brings its own LICENSE and LICENSES.chromium.html. Usage:
//   node scripts/third-party-notices.mjs <output file>
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';

import { dirname, join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const STARTS = [join(ROOT, 'packages/core/package.json'), join(ROOT, 'apps/desktop/package.json')];
const EXTRA = ['react', 'react-dom'];

/** The folder of a package as `from` would load it, or null when it is not installed. */
function packageDir(name, from) {
  let dir = dirname(from);
  for (;;) {
    const candidate = join(dir, 'node_modules', name, 'package.json');
    // The real folder, so the search for its own dependencies starts where Node's would.
    if (existsSync(candidate)) return realpathSync(dirname(candidate));
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function runtimeDeps(manifest) {
  return Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies });
}

const seen = new Map();
const queue = [];
for (const start of STARTS) {
  const manifest = JSON.parse(readFileSync(start, 'utf8'));
  for (const name of runtimeDeps(manifest)) {
    if (!name.startsWith('@jade/')) queue.push([name, start]);
  }
}
for (const name of EXTRA) queue.push([name, STARTS[1]]);

while (queue.length > 0) {
  const [name, from] = queue.shift();
  const dir = packageDir(name, from);
  if (dir === null || seen.has(dir)) continue;
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  seen.set(dir, manifest);
  for (const dep of runtimeDeps(manifest)) queue.push([dep, join(dir, 'package.json')]);
}

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.[a-z]+)?$/i;
const sections = [...seen]
  .sort(([, a], [, b]) => a.name.localeCompare(b.name))
  .map(([dir, manifest]) => {
    const files = readdirSync(dir)
      .filter((file) => LICENSE_FILE.test(file))
      .sort();
    const texts = files.map((file) => readFileSync(join(dir, file), 'utf8').trim());
    const license = typeof manifest.license === 'string' ? manifest.license : 'see text';
    const body = texts.length > 0 ? texts.join('\n\n') : `Licensed under ${license}.`;
    return `${manifest.name} ${manifest.version} (${license})\n${'-'.repeat(72)}\n${body}\n`;
  });

const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/third-party-notices.mjs <output file>');
mkdirSync(dirname(output), { recursive: true });
writeFileSync(
  output,
  `Jade Flashcards includes the following third-party software.\n\n${sections.join('\n')}`,
);
console.log(`Wrote ${String(sections.length)} notices to ${output}`);
