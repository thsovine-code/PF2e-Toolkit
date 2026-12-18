const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../src/search');

const creatures = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'creatures.json'), 'utf8'));
const index = S.buildIndex(creatures);
const names = (q) => (S.search(index, q) || []).map((c) => c.name);

test('normalizing: case, accents, punctuation and spacing', () => {
  assert.strictEqual(S.normalize('  Ghoul  '), 'ghoul');
  assert.strictEqual(S.normalize('Animated Blade (PFS 3-99)'), 'animated blade pfs 3 99');
  assert.strictEqual(S.normalize('Dracolisk \u00c9lite'), 'dracolisk elite');
  assert.strictEqual(S.normalize(null), '');
});

test('typing a name finds it, and finds it first', () => {
  const r = names('ghoul');
  assert.ok(r.length > 0);
  assert.strictEqual(r[0], 'Ghoul');
  assert.deepStrictEqual(names('GHOUL')[0], 'Ghoul', 'case does not matter');
  assert.deepStrictEqual(names('  ghoul  ')[0], 'Ghoul', 'spaces around it do not matter');
});

test('searching really narrows the list', () => {
  const all = creatures.length;
  assert.ok(names('dragon').length > 0 && names('dragon').length < all);
  assert.ok(names('zzzzzz').length === 0);
  assert.strictEqual(S.search(index, ''), null, 'an empty search means no filter');
  assert.strictEqual(S.search(index, '   '), null);
  assert.strictEqual(S.search(index, '!!!'), null, 'only punctuation has no words');
});

test('a partial word works as you type', () => {
  const r = names('ghou');
  assert.ok(r.includes('Ghoul'));
  assert.ok(names('adam').includes('Adamantine Golem'));
});

test('several words must all match, in any order', () => {
  assert.ok(names('golem adamantine').includes('Adamantine Golem'));
  assert.ok(names('adamantine golem').includes('Adamantine Golem'));
  assert.ok(!names('adamantine ghoul').includes('Adamantine Golem'));
});

test('ranking: name starts with it, then words in the name, then traits, then abilities', () => {
  const list = [
    { id: 1, name: 'Green Hag', traits: ['hag'], abilities: [{ name: 'Dread' }], spellcasting: [] },
    { id: 2, name: 'Hag Queen', traits: ['fey'], abilities: [], spellcasting: [] },
    { id: 3, name: 'Night Hag', traits: ['fiend'], abilities: [], spellcasting: [] },
    { id: 4, name: 'Rock Troll', traits: ['giant'], abilities: [{ name: 'Hagbite' }], spellcasting: [] },
    { id: 5, name: 'Wolf', traits: ['beast'], abilities: [], spellcasting: [{ spells: [{ name: 'Hagstone' }] }] },
    { id: 6, name: 'Shaghai', traits: [], abilities: [], spellcasting: [] }
  ];
  const idx = S.buildIndex(list);
  assert.deepStrictEqual(S.search(idx, 'hag').map((c) => c.id), [2, 1, 3, 6, 4, 5]);
  // 2: name starts with it. 1 and 3: a word in the name starts with it. 6: only contained inside a word.
  // 4 and 5 only mention it in an ability or spell name.
  assert.deepStrictEqual(S.search(idx, 'hag beast').map((c) => c.id), [5], 'words may match in different places (a spell name and a trait)');
  assert.deepStrictEqual(S.search(idx, 'hag unicorn').map((c) => c.id), [], 'but every word has to match somewhere');
  assert.deepStrictEqual(S.search(idx, 'wolf hagstone').map((c) => c.id), [5], 'words may come from the name and a spell');
});

test('traits and ability names are searchable too', () => {
  assert.ok(names('undead').length > 0);
  assert.ok(names('undead').every((n) => creatures.find((c) => c.name === n)));
  const withAbility = creatures.find((c) => c.abilities.length);
  const abilityWord = S.normalize(withAbility.abilities[0].name).split(' ')[0];
  assert.ok(names(abilityWord).includes(withAbility.name), 'found by an ability name: ' + abilityWord);
});

test('a big list is searched quickly', () => {
  const big = [];
  for (let i = 0; i < 6000; i++) big.push(Object.assign({}, creatures[i % creatures.length], { name: creatures[i % creatures.length].name + ' ' + i }));
  const t0 = Date.now();
  const idx = S.buildIndex(big);
  const built = Date.now() - t0;
  const t1 = Date.now();
  for (let i = 0; i < 20; i++) S.search(idx, 'dragon');
  const perSearch = (Date.now() - t1) / 20;
  assert.ok(built < 3000, 'index built in ' + built + ' ms');
  assert.ok(perSearch < 100, 'a search took ' + perSearch + ' ms');
});
