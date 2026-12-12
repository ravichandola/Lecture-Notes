import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SEARCH_MAX, cleanQuery, createSearch, resultLabel} from '../../src/shared/design-system/search.js';

test('queries are cleaned and capped the same way everywhere', () => {
  assert.equal(cleanQuery('  binary   search \n'), 'binary search');
  assert.equal(cleanQuery('   '), '');
  assert.equal(cleanQuery('a'.repeat(SEARCH_MAX + 50)).length, SEARCH_MAX);
});

test('result counts read naturally', () => {
  assert.equal(resultLabel(0, 'lecture', 'x'), 'No lectures found');
  assert.equal(resultLabel(1, 'line', 'x'), '1 line found');
  assert.equal(resultLabel(1200, 'workspace'), '1,200 workspaces');
});

test('typing runs once after the pause, and only the newest answer counts', async () => {
  const runs = [];
  const search = createSearch((query, isLatest) => runs.push({query, isLatest}), 5);
  search.type('b');
  search.type('bi ');
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.deepEqual(
    runs.map(run => run.query),
    ['bi'],
  );
  search.now('binary');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(
    runs.map(run => run.isLatest()),
    [false, true],
  );
});
