#!/usr/bin/env node
// Licence check for the whole dependency tree. Policy: docs/adr/001-build-and-distribution-strategy.md
//
//   node scripts/check-licenses.mjs                  check the installed tree (pnpm licenses list)
//   node scripts/check-licenses.mjs --input a.json   check a saved `pnpm licenses list --json`

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Permissive licences allowed for any package. */
export const ALLOWED = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  '0BSD',
  'MIT-0',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'Unlicense',
  'Python-2.0',
  'PSF-2.0',
]);

/** Data-only packages allowed under a licence that is not in ALLOWED. Each entry is reviewed. */
export const DATA_ONLY_EXCEPTIONS = {
  'caniuse-lite': 'CC-BY-4.0',
};

/**
 * Build-time tools allowed under MPL-2.0, including their per-platform binary packages
 * (`<name>-<platform>`). Nothing listed here may be bundled into the apps.
 *
 * - lightningcss: CSS transformer used by Vite, which Vitest runs on. Build and test time only.
 */
export const BUILD_TIME_EXCEPTIONS = ['lightningcss'];

/**
 * Build-time tools allowed under another permissive licence, named one by one with it. Nothing
 * listed here may be bundled into the apps.
 *
 * - truncate-utf8-bytes (WTFPL): used by electron-builder to shorten file names while it packs the
 *   installer. Build time only; not inside the installer.
 */
export const PERMISSIVE_BUILD_TIME_EXCEPTIONS = {
  'truncate-utf8-bytes': 'WTFPL',
};

/** Packages of this repository; they are not third-party dependencies. */
const OWN_SCOPE = '@jade/';

function tokenize(expression) {
  return expression.match(/\(|\)|[^\s()]+/g) ?? [];
}

/**
 * Decides whether an SPDX licence expression is acceptable.
 * `A OR B` passes when one side passes; `A AND B` needs both; `A WITH exception` is judged as A.
 * Anything that is not a plain SPDX expression (free text, "SEE LICENSE IN ...") fails.
 */
export function isExpressionAllowed(expression, allowed = ALLOWED) {
  const tokens = tokenize(String(expression ?? '').trim());
  if (tokens.length === 0) return false;
  let position = 0;

  const parsePrimary = () => {
    const token = tokens[position];
    if (token === undefined) throw new Error('unexpected end');
    position += 1;
    if (token === '(') {
      const value = parseOr();
      if (tokens[position] !== ')') throw new Error('missing )');
      position += 1;
      return value;
    }
    if (token === ')' || token === 'AND' || token === 'OR' || token === 'WITH') {
      throw new Error(`unexpected ${token}`);
    }
    if (tokens[position] === 'WITH') {
      position += 2;
    }
    return allowed.has(token);
  };
  const parseAnd = () => {
    let value = parsePrimary();
    while (tokens[position] === 'AND') {
      position += 1;
      const right = parsePrimary();
      value = value && right;
    }
    return value;
  };
  const parseOr = () => {
    let value = parseAnd();
    while (tokens[position] === 'OR') {
      position += 1;
      const right = parseAnd();
      value = value || right;
    }
    return value;
  };

  try {
    const value = parseOr();
    return position === tokens.length ? value : false;
  } catch {
    return false;
  }
}

/** Returns true when one package under one licence expression is acceptable. */
export function isPackageAllowed(name, license) {
  if (name.startsWith(OWN_SCOPE)) return true;
  if (isExpressionAllowed(license)) return true;
  if (DATA_ONLY_EXCEPTIONS[name] === license) return true;
  if (PERMISSIVE_BUILD_TIME_EXCEPTIONS[name] === license) return true;
  if (
    license === 'MPL-2.0' &&
    BUILD_TIME_EXCEPTIONS.some((tool) => name === tool || name.startsWith(`${tool}-`))
  ) {
    return true;
  }
  return false;
}

/**
 * Checks the JSON printed by `pnpm licenses list --json` (licence -> list of packages).
 * Returns the packages that break the policy.
 */
export function findViolations(listing) {
  const violations = [];
  for (const [license, packages] of Object.entries(listing)) {
    for (const entry of packages) {
      if (!isPackageAllowed(entry.name, license)) {
        violations.push({ name: entry.name, versions: entry.versions ?? [], license });
      }
    }
  }
  return violations.sort((a, b) => a.name.localeCompare(b.name));
}

function readListing(argv) {
  const inputIndex = argv.indexOf('--input');
  if (inputIndex !== -1) {
    const path = argv[inputIndex + 1];
    if (!path) throw new Error('--input needs a file path');
    return JSON.parse(readFileSync(path, 'utf8'));
  }
  const output = execFileSync('pnpm', ['licenses', 'list', '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    shell: process.platform === 'win32',
  });
  return JSON.parse(output);
}

function main(argv) {
  const listing = readListing(argv);
  const total = Object.values(listing).reduce((count, packages) => count + packages.length, 0);
  const violations = findViolations(listing);
  if (violations.length === 0) {
    console.log(
      `Licence check passed: ${total} packages, ${Object.keys(listing).length} licences.`,
    );
    return 0;
  }
  console.error(
    `Licence check failed: ${violations.length} of ${total} packages break the policy.`,
  );
  for (const { name, versions, license } of violations) {
    console.error(`  ${name}@${versions.join(', ')}: ${license}`);
  }
  console.error('Policy and exception lists: docs/adr/001-build-and-distribution-strategy.md');
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
