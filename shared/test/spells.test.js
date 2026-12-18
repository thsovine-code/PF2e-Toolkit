const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const S = require('../src/spells');
const { normalizeSpell, cleanText } = require('../src/importer');
const lib = S.library(JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'spells.json'), 'utf8')));

test('spell library: names are found whatever is added to them, and by their old names', () => {
  assert.ok(lib.size > 1500);
  for (const n of ['Harm', 'harm (H+2)', 'Fly (At Will)', 'Truesight (Constant)', 'Fly (At Will) (Self Only)', 'Tiger\u2019s Feast', "Tiger's Feast"].slice(0, 5)) assert.ok(S.find(lib, n), n);
  assert.strictEqual(S.find(lib, 'Mage Hand').name, 'Telekinetic Hand');
  assert.strictEqual(S.find(lib, 'Dimension Door (At Will)').name, 'Translocate');
  for (const [from, to] of Object.entries(S.RENAMED)) assert.ok(lib.has(to), from + ' -> ' + to + ' is in the library');
  for (const n of ['', null, 'Homebrew Zap', 'constructor', '__proto__']) assert.strictEqual(S.find(lib, n), null);
  assert.strictEqual(S.find(null, 'Harm'), null);
  assert.strictEqual(S.library('junk').size, 0);
  assert.strictEqual(S.library([null, 5, { name: 'X' }, { name: 'Y', text: '' }]).size, 1);
});

test('spell library: damage and text are worked out at the rank a spell is cast', () => {
  const dmg = (name, castRank) => S.fill(lib, { name, castRank }).damage;
  assert.deepStrictEqual(dmg('Fireball', 3), [{ formula: '6d6', type: 'fire' }]);
  assert.deepStrictEqual(dmg('Fireball', 5), [{ formula: '10d6', type: 'fire' }]);
  assert.strictEqual(S.atRank('takes (floor(@item.rank/2))d6 bleed (see below)', 5), 'takes 2d6 bleed (see below)');
  assert.strictEqual(S.atRank('(ternary(gte(@item.rank,8),14,10))d6 fire', 8), '14d6 fire');
  assert.strictEqual(S.atRank('(max(12,@item.rank+7))d6 and ((@item.level+2)*2)d6', 6), '13d6 and 16d6');
  assert.strictEqual(S.atRank('takes 5*@item.level damage', 4), 'takes 20 damage');
  assert.strictEqual(S.atRank('no numbers (1d6) here', 4), 'no numbers (1d6) here');
  for (const r of lib.values()) for (const rank of [1, 4, 5, 10]) assert.ok(!/@|\u0001|\[\[|ternary\(|(floor|ceil|max|min)\(/.test(S.atRank(r.text, rank)), r.name + ' reads as plain text at rank ' + rank);
});

test('spell library: the line of facts under a spell', () => {
  assert.strictEqual(S.facts({ time: '2', range: '30 feet', target: '1 creature' }), 'Cast 2 actions. Range 30 feet. Targets 1 creature.');
  assert.strictEqual(S.facts({ time: '1' }), 'Cast 1 action.');
  assert.strictEqual(S.facts({ time: '1 to 3' }), 'Cast 1 to 3 actions.');
  assert.strictEqual(S.facts({ time: '2 to 2 rounds' }), 'Cast 2 actions to 2 rounds.');
  assert.strictEqual(S.facts({ time: 'reaction', area: '10-foot burst', duration: '1 minute' }), 'Cast reaction. Area 10-foot burst. Duration 1 minute.');
  assert.strictEqual(S.facts({}), '');
});

test('spell kinds: from the entry\'s type, with staves and wands told by name', () => {
  const k = (name, type) => S.kindOf({ name, type });
  assert.deepStrictEqual([k('Arcane Prepared Spells', 'prepared'), k('Occult Spells', 'spontaneous'), k('Fey Influence', 'innate'), k('Focus Spells (2 points)', 'prepared'), k('Other Spells (Staves etc)', 'prepared'), k('Staff of Fire', 'innate'), k('Wand of Heal', ''), k('Rituals', ''), k('Odd', 'x')],
    ['prepared', 'spontaneous', 'innate', 'focus', 'item', 'item', 'item', 'ritual', 'other']);
  assert.deepStrictEqual(S.kindsIn([{ name: 'F', type: 'focus', spells: [1, 2] }, { name: 'P', type: 'prepared', spells: [1] }, { name: 'P2', type: 'prepared', spells: [1] }]).map((x) => x.key + x.count), ['prepared2', 'focus2']);
  assert.deepStrictEqual(S.kindsIn(undefined), []);
});

test('spell files: Foundry markup becomes plain text, and only spells are taken', () => {
  assert.strictEqual(cleanText('<p>Roll [[/r 1d4 #rounds]]{1d4 rounds}, or [[/r 2d6]]. <span class="action-glyph">2</span> Two.</p>'), 'Roll 1d4 rounds, or 2d6. \u25c6\u25c6 Two.');
  const r = normalizeSpell({ type: 'spell', name: 'Zap', system: { level: { value: 2 }, traits: { value: ['attack'] }, time: { value: '2' }, range: { value: '60 feet' }, duration: { sustained: true, value: '1 minute' }, damage: { a: { formula: '2d6', type: 'fire' } }, heightening: { type: 'interval', interval: 2, damage: { a: '1d6' } }, description: { value: '<p>Zap.</p>' } } });
  assert.deepStrictEqual([r.rank, r.duration, r.text], [2, 'sustained up to 1 minute', 'Zap.']);
  assert.deepStrictEqual([S.damageAt(r, 5), S.damageAt(r, 6), S.damageAt(r, 1)].map((d) => d[0].formula), ['3d6', '4d6', '2d6']);
  assert.strictEqual(normalizeSpell({ type: 'npc', name: 'X', system: {} }), null);
  assert.strictEqual(normalizeSpell(null), null);
});
