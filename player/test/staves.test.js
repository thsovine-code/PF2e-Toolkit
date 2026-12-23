/* Spells from staves and wands (staves.js), with their cards (character.js) and what casting spends (options.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT, getLibs } = require('./helpers.js');
const C = require('../src/character.js');
const O = require('../src/options.js');
const G = require('../src/gear.js');
const SV = require('../src/staves.js');

const dir = path.join(ROOT, 'player', 'data', 'examples');
const bard = C.buildCharacter(JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /bard/i.test(f))), 'utf8')), getLibs());
const STAFF = 'g:staff-of-healing';
const staffItem = bard.gear.items.find((i) => i.key === STAFF);
const inHand = (...ids) => Object.assign(O.freshTracker(bard), { held: ids.map((id) => ({ id, hands: 1 })) });
const card = (ch, id) => ch.options.find((o) => o.id === id);
const cast = (ch, tr, o, more) => O.use(tr, o, 2, Object.assign({ character: ch }, more));
const see = (ch, tr, o) => O.assess(o, O.contextOf(tr, ch));
const held = () => inHand(G.idOf(staffItem));
const heal = card(bard, 'staff:' + STAFF + ':1:heal');

/* A bard with wands from the item list. */
function withWand(name, spell, rank, n) {
  const libs = getLibs(), key = 'a:wand', added = [{ key, name, place: 'carried' }], book = { [name]: C.bookEntry(name, libs) };
  if (spell) book['spell:' + spell] = C.bookEntry('spell:' + spell, libs);
  let tr = Object.assign(O.freshTracker(bard), { gear: { items: { [key]: { n: n || 1, was: { n: 0 } } }, added }, held: [{ id: 'gear:' + key, hands: 1 }] });
  if (spell) tr = SV.setWand(tr, key, spell, rank);
  const ch = C.withGear(bard, added, book, { layer: tr.gear });
  return { key, tr, ch: C.withWands(ch, tr, book), base: ch };
}

test('staff: its list is read from its text, with commas or without', () => {
  const known = ['Heal', 'Clear Mind', 'Sound Body', 'Daze'], find = (n) => { const x = known.find((k) => k.toLowerCase() === n.toLowerCase()); return x ? { name: x } : null; };
  const text = 'You expend a number of charges from the staff to cast a spell from its list.\n• Cantrip Daze\n\n• 1st Heal\n• 2nd Clear Mind Heal Sound Body, Unknown Thing\n\nCraft Requirements Supply one casting.';
  assert.deepEqual(SV.readStaff({ text }, find), [{ rank: 0, name: 'Daze' }, { rank: 1, name: 'Heal' }, { rank: 2, name: 'Clear Mind' }, { rank: 2, name: 'Heal' }, { rank: 2, name: 'Sound Body' }]);
  assert.deepEqual(SV.readStaff({ text: 'A stout staff.\n• 1st Heal' }, find), []);
});

test('staff: a card for each of its spells, with your own DC', () => {
  assert.ok(heal);
  assert.equal(heal.spell.dc, bard.sheet.spellcasting[0].dc);
  assert.equal(heal.spell.cantrip, false);
  assert.ok(card(bard, 'staff:' + STAFF + ':0:stabilize').spell.cantrip);
});

test('staff: as many charges as your highest slot; casting costs the spell\'s rank; a night brings them back', () => {
  let tr = held();
  assert.equal(SV.staves(bard, tr).pool.max, 3);
  assert.equal(see(bard, tr, heal).status, 'ready');
  tr = cast(bard, tr, heal);
  assert.equal(SV.staves(bard, tr).pool.used, 1);
  tr = cast(bard, cast(bard, tr, heal), heal);
  assert.match(see(bard, O.newTurn(tr, bard).tracker, heal).reasons.join(), /Needs 1 charge; 0 left/);
  assert.equal(SV.staves(bard, O.newDay(tr)).pool.used, 0);
  assert.equal(SV.staves(bard, cast(bard, held(), heal, { keepSlots: true })).pool.used, 0, 'counted by hand');
});

test('staff: in hand, and the one prepared; a cantrip costs nothing', () => {
  assert.match(see(bard, inHand(), heal).reasons.join(), /isn't in hand/);
  const other = Object.assign({}, bard, { gear: Object.assign({}, bard.gear, { items: bard.gear.items.concat(Object.assign({}, staffItem, { key: 'g:two', name: 'Second Staff', card: undefined })) }),
    options: bard.options.concat(Object.assign({}, heal, { id: 'staff:g:two:1:heal', staff: { key: 'g:two' } })) });
  const tr = SV.prepare(cast(other, held(), heal), 'g:two');
  assert.match(see(other, tr, heal).reasons.join(), /Not the staff you prepared/);
  assert.equal(SV.staves(other, tr).pool.used, 0);
  assert.equal(SV.staves(bard, cast(bard, held(), card(bard, 'staff:' + STAFF + ':0:stabilize'))).pool.used, 0);
});

test('staff: a spontaneous caster may pay 1 charge and a slot of the rank', () => {
  const o = Object.assign({}, heal, { spell: Object.assign({}, heal.spell, { rank: 3, castRank: 3 }) });
  const tr = cast(bard, SV.paySlot(held(), true), o), slot = O.spellUse(bard, tr.spells).tracked[0].pools.find((p) => p.rank === 3);
  assert.equal(SV.staves(bard, tr).pool.used, 1);
  assert.equal(slot.used, 1);
  const none = cast(bard, O.newTurn(tr, bard).tracker, o);
  assert.match(see(bard, O.newTurn(none, bard).tracker, o).reasons.join(), /No rank 3 slot left/);
});

test('staff: its spells are not offered to a Spellstrike, and the plan counts their charges', () => {
  const strike = { id: 'x', name: 'Spellstrike', cost: 2, traits: [], text: '', requirements: null };
  assert.ok(O.carriedSpells(strike, bard, {}).every((x) => !x.o.staff));
  const step = (key) => ({ key, id: heal.id, actions: 1 }), plan = O.planTurn(held(), bard, [step('a'), step('b')], {});
  assert.equal(SV.staves(bard, plan.end).pool.used, 2);
});

test('wand: the rank in its name, and a card once its spell is picked', () => {
  assert.equal(SV.wandRank({ name: 'Magic Wand (2nd-Rank Spell)' }), 2);
  assert.equal(SV.wandRank({ name: 'Arboreal Wand (Rank 3)' }), 3);
  assert.equal(SV.wandRank({ name: 'Wand Cane' }), null);
  assert.equal(withWand('Magic Wand (2nd-Rank Spell)').ch.options.some((o) => o.wand), false);
  const w = withWand('Magic Wand (2nd-Rank Spell)', 'Fear', 2), o = w.ch.options.find((x) => x.wand);
  assert.equal(o.spell.castRank, 2);
  assert.equal(o.name, 'Fear');
});

test('wand: once a day, then an overcharge that owes a flat check, then no more', () => {
  const w = withWand('Magic Wand (2nd-Rank Spell)', 'Fear', 2), o = w.ch.options.find((x) => x.wand), at = (t) => SV.wands(w.ch, t)[0];
  let tr = cast(w.ch, w.tr, o);
  assert.equal(at(tr).used, 1);
  assert.equal(at(tr).over, false);
  assert.equal(see(w.ch, O.newTurn(tr, bard).tracker, o).status, 'check');
  tr = cast(w.ch, O.newTurn(tr, bard).tracker, o);
  assert.equal(at(tr).over, true);
  assert.match(see(w.ch, O.newTurn(tr, bard).tracker, o).reasons.join(), /Overcharged today/);
  const broke = SV.overcharged(tr, w.ch, w.key, 10).tracker;
  assert.match(see(w.ch, O.newDay(broke), o).reasons.join(), /broken/);
  assert.equal(see(w.ch, O.newDay(SV.mendWand(broke, w.key)), o).status, 'ready');
  const gone = SV.overcharged(tr, w.ch, w.key, 9);
  assert.equal(gone.broken, false);
  assert.deepEqual(gone.tracker.wands, {});
});
