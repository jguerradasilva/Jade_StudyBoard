import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { findViolations, isExpressionAllowed, isPackageAllowed } from './check-licenses.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const script = fileURLToPath(new URL('./check-licenses.mjs', import.meta.url));

test('permissive licences pass', () => {
  for (const license of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', '0BSD', 'BlueOak-1.0.0']) {
    assert.equal(isExpressionAllowed(license), true, license);
  }
});

test('copyleft and unknown licences fail', () => {
  for (const license of [
    'GPL-3.0-only',
    'GPL-2.0',
    'AGPL-3.0-or-later',
    'LGPL-2.1',
    'SSPL-1.0',
    'MPL-2.0',
    'CC-BY-4.0',
    'UNLICENSED',
    'Unknown',
    'SEE LICENSE IN LICENSE.txt',
    '',
  ]) {
    assert.equal(isExpressionAllowed(license), false, license);
  }
});

test('OR passes when one side is allowed; AND needs both', () => {
  assert.equal(isExpressionAllowed('(BSD-3-Clause OR GPL-2.0)'), true);
  assert.equal(isExpressionAllowed('GPL-2.0 OR MIT'), true);
  assert.equal(isExpressionAllowed('(MIT AND BSD-3-Clause)'), true);
  assert.equal(isExpressionAllowed('MIT AND GPL-3.0-only'), false);
  assert.equal(isExpressionAllowed('(GPL-2.0 OR LGPL-2.1)'), false);
  assert.equal(isExpressionAllowed('Apache-2.0 WITH LLVM-exception'), true);
  assert.equal(isExpressionAllowed('GPL-2.0 WITH Classpath-exception-2.0'), false);
  assert.equal(isExpressionAllowed('(MIT OR'), false);
});

test('named exceptions apply only to the named package and licence', () => {
  assert.equal(isPackageAllowed('caniuse-lite', 'CC-BY-4.0'), true);
  assert.equal(isPackageAllowed('some-other-data', 'CC-BY-4.0'), false);
  assert.equal(isPackageAllowed('caniuse-lite', 'GPL-3.0-only'), false);
  assert.equal(isPackageAllowed('lightningcss', 'MPL-2.0'), true);
  assert.equal(isPackageAllowed('lightningcss-win32-x64-msvc', 'MPL-2.0'), true);
  assert.equal(isPackageAllowed('lightningcss', 'GPL-3.0-only'), false);
  assert.equal(isPackageAllowed('some-mpl-library', 'MPL-2.0'), false);
});

test('a tree with a GPL package is reported', () => {
  const listing = JSON.parse(readFileSync(fixture('licenses-gpl.json'), 'utf8'));
  assert.deepEqual(findViolations(listing), [
    { name: 'some-copyleft-lib', versions: ['2.0.0'], license: 'GPL-3.0-only' },
  ]);
});

test('the command exits with 1 for the GPL fixture and 0 for the clean one', () => {
  const bad = spawnSync(process.execPath, [script, '--input', fixture('licenses-gpl.json')], {
    encoding: 'utf8',
  });
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /some-copyleft-lib@2\.0\.0: GPL-3\.0-only/);

  const good = spawnSync(process.execPath, [script, '--input', fixture('licenses-ok.json')], {
    encoding: 'utf8',
  });
  assert.equal(good.status, 0, good.stderr);
});
