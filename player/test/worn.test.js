/* What worn and invested items add to your numbers (recalc.js outfit). */
const nodeTest = require('node:test');
const test = require('../../shared/test/private');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const RC = require('../src/recalc');
const { ROOT, getLibs, character, opt } = require('./helpers');

const rec = (n) => getLibs().gear.find((r) => r.name === n);
function now(base, tr, auto) {
  const added = (tr.gear && tr.gear.added) || [], book = Object.fromEntries(added.map((a) => [a.name, C.bookEntry(a.name, getLibs())])), layer = tr.gear || {};
  const ch = C.withGear(base, added, book, { layer, auto }), items = G.itemsOf(ch, { gear: layer });
  return RC.outfit(RC.dress(RC.reforge(ch, items, layer, auto), items, layer, auto), items, layer, auto);
}
/** Adds an item, worn and invested: { tr, ch, key }. */
function put(base, name, tr0) {
  const a = G.add(tr0 || O.freshTracker(base), base, rec(name), 1);
  let tr = G.move(a.tracker, now(base, a.tracker), a.key, 'worn');
  if ((rec(name).traits || []).includes('invested')) tr = G.invest(tr, now(base, tr), a.key, true).tracker;
  return { tr, ch: now(base, tr), key: a.key };
}
const MASK = 'g:demon-mask';

nodeTest('the file\'s own item: not invested, its bonus goes, and comes back the very same', () => {
  const base = character('rogue'), tr = O.freshTracker(base), off = G.invest(tr, base, MASK, false).tracker, ch = now(base, off);      // Demon Mask, +1 Intimidation
  assert.equal(now(base, tr), base);
  assert.equal(ch.sheet.skills.intimidation, base.sheet.skills.intimidation - 1);
  assert.equal(ch.itemBonuses.skills.intimidation, 0);
  assert.deepEqual(ch.worn.stats.intimidation.lost, ['Demon Mask']);
  assert.equal(base.itemBonuses.skills.intimidation, 1, 'the file\'s stays');
  assert.equal(now(base, G.invest(off, ch, MASK, true).tracker), base);
  assert.equal(now(base, G.setCount(tr, base, MASK, 0)).sheet.skills.intimidation, base.sheet.skills.intimidation - 1);
  const told = now(base, off, false);
  assert.deepEqual([told.sheet, told.worn.off, told.worn.stats.intimidation.gain], [base.sheet, true, -1]);
});

nodeTest('added items: only the best item bonus counts, once worn and invested', () => {
  const base = character('rogue'), was = base.sheet.skills, a = put(base, 'Demon Mask (Greater)');       // +2 over the +1 there
  assert.equal(a.ch.sheet.skills.intimidation, was.intimidation + 1);
  assert.deepEqual(a.ch.worn.stats.intimidation.from, ['Demon Mask (Greater)']);
  assert.equal(now(base, G.invest(a.tr, a.ch, MASK, false).tracker).sheet.skills.intimidation, was.intimidation + 1, 'the lesser one off changes nothing');
  assert.equal(now(base, G.invest(a.tr, a.ch, a.key, false).tracker).worn, undefined);
  const b = put(base, 'Cloak of Elvenkind'), c = put(base, 'Boots of Elvenkind', b.tr);
  assert.deepEqual([c.ch.sheet.skills.stealth, c.ch.sheet.skills.acrobatics], [was.stealth + 1, was.acrobatics + 1]);
  const roll = O.rollFor(opt(c.ch, 'Hide'), O.contextOf(c.tr, c.ch));
  assert.equal(roll.base, was.stealth + 1);
});

nodeTest('a skill you aren\'t trained in, Speed, and a bonus that grows with your level', () => {
  const base = character('rogue'), a = put(base, 'Mage\'s Hat');
  assert.equal(base.sheet.skills.arcana, undefined);
  assert.equal(C.skillBonus(a.ch, 'arcana'), C.skillBonus(base, 'arcana') + 1);
  assert.equal(a.ch.sheet.skills.arcana, undefined, 'still untrained');
  const b = put(base, 'Boots of Bounding'), land = (ch) => ch.sheet.speeds.find((s) => s.type === 'land').value;
  assert.equal(land(b.ch), land(base) + 5);
  const f = 'ternary(gte(@actor.level,20),4,ternary(gte(@actor.level,14),3, ternary(gte(@actor.level,8),2,1)))';
  assert.deepEqual([1, 8, 14, 20].map((l) => RC.valueAt(f, l)), [1, 2, 3, 4]);
  assert.equal(RC.valueAt('@actor.flags.x', 5), null);
  for (const r of getLibs().gear) for (const x of r.bonuses || []) assert.notEqual(RC.valueAt(x.value, 10), null, r.name);
});

nodeTest('AC and saves: an item\'s bonus doesn\'t add to the armor\'s, and counts without any', () => {
  const base = character('rogue'), a = put(base, 'Bands of Force');         // +1 AC and saves; leather gives +1
  assert.equal(a.ch.sheet.ac, base.sheet.ac);
  assert.equal(a.ch.sheet.saves.will, base.sheet.saves.will + 1);
  assert.equal(a.ch.itemBonuses.will, 1);
  const bare = now(base, G.move(a.tr, a.ch, 'g:leather', 'carried'));
  assert.equal(bare.sheet.ac, base.sheet.ac, '-1 for the armor, +1 for the bands');
  // a resilient rune is an item bonus as well
  const r = G.setRunes(a.tr, a.ch, 'g:leather', { potency: 1, resilient: 1, property: [] }).tracker, both = now(base, G.invest(r, now(base, r), 'g:leather', true).tracker);
  assert.deepEqual([both.sheet.saves.will, both.sheet.ac], [base.sheet.saves.will + 1, base.sheet.ac + 1]);
});

nodeTest('Automatic Bonus Progression: rolls and DCs get nothing from items, Speed does', () => {
  const base = character('swashbuckler'), a = put(base, 'Cloak of Elvenkind');
  assert.equal(a.ch.sheet, now(base, a.tr).sheet);
  assert.equal(a.ch.sheet.skills.stealth, base.sheet.skills.stealth);
  const i = G.itemsOf(a.ch, a.tr).find((x) => x.key === a.key);
  assert.deepEqual(RC.bonusesOn(a.ch, i, true).map((b) => b.state), ['abp']);
  assert.equal(put(base, 'Boots of Bounding').ch.sheet.speeds[0].value, base.sheet.speeds[0].value + 5);
});

nodeTest('what only counts sometimes, or in hand, is left to the player', () => {
  const base = character('rogue'), a = put(base, 'Cloak of the Bat'), i = G.itemsOf(a.ch, a.tr).find((x) => x.key === a.key);
  assert.deepEqual(RC.bonusesOn(a.ch, i, false).map((b) => [b.to[0], b.state]).sort(), [['acrobatics', 'when'], ['stealth', 'on']]);
  assert.equal(a.ch.sheet.skills.acrobatics, base.sheet.skills.acrobatics);
  const h = put(base, 'Marvelous Medicines'), hi = G.itemsOf(h.ch, h.tr).find((x) => x.key === h.key);
  assert.deepEqual(RC.bonusesOn(h.ch, hi, false).map((b) => b.state), ['hand']);
  assert.equal(h.ch.sheet.skills.medicine, base.sheet.skills.medicine);
});

nodeTest('an effect\'s item bonus is measured against the new gear', () => {
  const base = character('rogue'), a = put(base, 'Demon Mask (Greater)'), fx = [{ id: 'x', label: 'Elixir', mods: [{ type: 'item', value: 2, targets: ['skill:intimidation'] }] }];
  assert.equal(O.statWith(0, { kind: 'skill', key: 'intimidation' }, { character: a.ch, conditions: [], effects: fx }).delta, 0);
  assert.equal(O.statWith(0, { kind: 'skill', key: 'intimidation' }, { character: base, conditions: [], effects: fx }).delta, 1);
});

test('a PDF: a number that can be read two ways is left alone, and says so', () => {
  const D = path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep, PDF = require('../../shared/src/pdf-text');
  const base = fs.readdirSync(D).filter((f) => /\.pdf$/.test(f)).map((f) => C.characterFromPdf(PDF.extractLines(fs.readFileSync(D + f)), getLibs())).find((c) => c.className === 'Ranger');
  const off = RC.setAbp(O.freshTracker(base), base, false), a = put(base, 'Cloak of Elvenkind (Greater)', off);
  assert.ok(base.itemBonuses.unsure.includes('stealth'));
  assert.equal(a.ch.sheet.skills.stealth, base.sheet.skills.stealth);
  assert.match(a.ch.worn.notes.join(), /stealth: your PDF/);
  assert.equal(now(base, O.freshTracker(base)), base);
});
