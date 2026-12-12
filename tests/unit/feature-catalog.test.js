// The console grants features from the Postgres catalog; the extension gates its UI with the same keys.
// This keeps both sides on one list so a renamed or new feature cannot drift silently.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';

const root = new URL('../..', import.meta.url).pathname;
const read = path => readFile(join(root, path), 'utf8');

async function catalogKeys() {
  const sql = await read('src/admin-console/backend/database/supabase/migrations/202612100001_notestream.sql');
  const seed = sql.match(/insert into notestream\.features[^;]*;/)?.[0];
  assert.ok(seed, 'feature catalog seed not found');
  return [...seed.matchAll(/^\s*\('([a-z-]+)',/gm)].map(match => match[1]);
}

async function extensionKeys() {
  const source = await read('src/extension/backend/platform/cloud/workspace.ts');
  const union = source.match(/export type ProductFeature =\s*([^;]+);/)?.[1];
  assert.ok(union, 'ProductFeature type not found');
  return [...union.matchAll(/'([a-z-]+)'/g)].map(match => match[1]);
}

async function sourceFiles(dir) {
  const entries = await readdir(join(root, dir), {withFileTypes: true});
  const nested = await Promise.all(
    entries.map(entry => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return /\.tsx?$/.test(entry.name) ? [path] : [];
    }),
  );
  return nested.flat();
}

test('extension feature keys match the account catalog', async () => {
  assert.deepEqual([...(await extensionKeys())].sort(), [...(await catalogKeys())].sort());
});

test('the signed-out feature set matches the Free plan', async () => {
  const sql = await read('src/admin-console/backend/database/supabase/migrations/202612100001_notestream.sql');
  const free = [...sql.matchAll(/^\s*\('([a-z-]+)',.*, true\)[,;]$/gm)].map(match => match[1]);
  const source = await read('src/extension/backend/platform/cloud/workspace.ts');
  const list = source.match(/const FREE_FEATURES[^=]*= \[([^\]]+)\]/)?.[1];
  assert.ok(list, 'FREE_FEATURES not found');
  assert.deepEqual([...list.matchAll(/'([a-z-]+)'/g)].map(match => match[1]).sort(), free.sort());
});

test('every gated entry point uses a catalog feature', async () => {
  const known = new Set(await catalogKeys());
  const used = new Set();
  for (const file of await sourceFiles('src')) {
    const text = await read(file);
    for (const match of text.matchAll(/hasProductAccess\('([^']+)'\)|feature="([^"]+)"/g))
      used.add(match[1] || match[2]);
  }
  assert.ok(used.size > 0, 'no gated entry points found');
  assert.deepEqual(
    [...used].filter(key => !known.has(key)),
    [],
  );
});

test('every feature another one needs is in the catalog', async () => {
  const sql = await read('src/admin-console/backend/database/supabase/migrations/202612150001_feature_requires.sql');
  const known = new Set(await catalogKeys());
  const needed = [...sql.matchAll(/set requires = '([a-z-]+)'/g)].map(match => match[1]);
  assert.ok(needed.length > 0, 'no requirements found');
  assert.deepEqual(
    needed.filter(key => !known.has(key)),
    [],
  );
});
