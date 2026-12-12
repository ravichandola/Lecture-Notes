import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {dirname, join, normalize, relative} from 'node:path';

// The layering rules from docs/architecture/system-overview.md, checked on every `npm test`.
const specifier = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"](\.{1,2}\/[^'"]*)['"]/g;

function importsOf(dir) {
  const found = [];
  for (const entry of readdirSync(dir, {recursive: true, withFileTypes: true})) {
    if (!entry.isFile() || !/\.(ts|tsx|js|mjs)$/.test(entry.name)) continue;
    const file = join(entry.parentPath, entry.name);
    for (const match of readFileSync(file, 'utf8').matchAll(specifier)) {
      found.push({file, target: relative('.', normalize(join(dirname(file), match[1])))});
    }
  }
  return found;
}

const offenders = (dir, forbidden) =>
  importsOf(dir)
    .filter(({target}) => forbidden.some(prefix => target.startsWith(prefix)))
    .map(({file, target}) => `${file} -> ${target}`);

test('extension backend never imports extension ui', () => {
  assert.deepEqual(offenders('src/extension/backend', ['src/extension/ui/']), []);
});

test('the extension and the admin console never import each other', () => {
  assert.deepEqual(offenders('src/extension', ['src/admin-console/']), []);
  assert.deepEqual(offenders('src/admin-console', ['src/extension/']), []);
});

test('shared code depends on neither application', () => {
  assert.deepEqual(offenders('src/shared', ['src/extension/', 'src/admin-console/']), []);
});

test('domain stays pure: no platform, database, worker or ui imports', () => {
  assert.deepEqual(
    offenders('src/extension/backend/domain', [
      'src/extension/backend/platform/',
      'src/extension/backend/database/',
      'src/extension/backend/worker/',
      'src/extension/backend/study/',
      'src/extension/ui/',
    ]),
    [],
  );
});
