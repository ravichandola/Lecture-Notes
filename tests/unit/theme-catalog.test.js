import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../../src/shared/theme-catalog.json' with {type: 'json'};
import {THEME_SKINS, SKIN_IDS, SKIN_APPEARANCE, themeSkinsFor} from '../../src/extension/ui/common/theme-skins.ts';

const FRANCHISE_IDS = ['gotham-noir', 'web-verse', 'leviathan-frost', 'dark-prism'];
const NON_FRANCHISE_IDS = catalog.map(s => s.id).filter(id => !FRANCHISE_IDS.includes(id));
const PROTECTED_NAMES = [
  'Batman',
  'Spider',
  'Harry Potter',
  'Star Wars',
  'Jon Snow',
  'Demon Slayer',
  'Jujutsu',
  'Ghibli',
  'PS5',
  'PlayStation',
  'DualSense',
  'Elden Ring',
  'God of War',
  'GTA',
  'Vice City',
  'Pink Floyd',
  'Metallica',
  'Gotham',
  'Winterfell',
  'Leviathan',
  'Erdtree',
  'Nichirin',
  'Edgerunner',
];

test('exactly the four undecided or franchise-linked skins are flagged', () => {
  assert.deepEqual(
    catalog
      .filter(s => s.franchise)
      .map(s => s.id)
      .sort(),
    [...FRANCHISE_IDS].sort(),
  );
});

test('skins without the franchise flag use no protected name', () => {
  const open = catalog.filter(s => !s.franchise);
  assert.equal(open.length, 16);
  for (const skin of open) {
    for (const word of PROTECTED_NAMES) {
      assert.ok(
        !`${skin.name} ${skin.category} ${skin.description}`.toLowerCase().includes(word.toLowerCase()),
        `${skin.id} mentions ${word}`,
      );
    }
  }
});

test('theme catalog lists 20 unique skins with franchise flags', () => {
  assert.equal(catalog.length, 20);
  assert.equal(new Set(catalog.map(s => s.id)).size, 20);
  assert.deepEqual(
    catalog
      .filter(s => s.franchise)
      .map(s => s.id)
      .sort(),
    [...FRANCHISE_IDS].sort(),
  );
  assert.deepEqual(
    catalog
      .filter(s => !s.franchise)
      .map(s => s.id)
      .sort(),
    [...NON_FRANCHISE_IDS].sort(),
  );
  for (const skin of catalog) assert.equal(typeof skin.franchise, 'boolean', skin.id);
});

test('SKIN_IDS matches the JSON catalog ids in the same order', () => {
  assert.deepEqual(
    [...SKIN_IDS],
    catalog.map(s => s.id),
  );
});

test('every skin with appearance metadata exists in the catalog and runtime skins mirror it', () => {
  const ids = new Set(catalog.map(s => s.id));
  for (const id of Object.keys(SKIN_APPEARANCE)) assert.ok(ids.has(id), `${id} missing from catalog`);
  assert.deepEqual(
    THEME_SKINS.map(s => s.id),
    catalog.map(s => s.id),
  );
  assert.ok(THEME_SKINS.every(s => typeof s.franchise === 'boolean'));
});

test('themeSkinsFor hides franchise skins only when franchise is false', () => {
  assert.equal(themeSkinsFor().length, 20);
  assert.equal(themeSkinsFor({franchise: true}).length, 20);
  const classic = themeSkinsFor({franchise: false});
  assert.deepEqual(classic.map(s => s.id).sort(), [...NON_FRANCHISE_IDS].sort());
  assert.ok(classic.every(s => !s.franchise));
});
