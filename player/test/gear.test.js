/* The gear a character carries: what the import gives (character.js gearOf) and the player's changes over it (gear.js). */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const { getLibs, character, ROOT } = require('./helpers');
const priv = require('../../shared/test/private');

const item = (v, name) => v.items.find((i) => i.name === name);
const group = (v, key) => v.groups.find((g) => g.key === key);
const fresh = () => ({ ch: character('swashbuckler'), tr: O.freshTracker(character('swashbuckler')) });
const keyOf = (ch, name) => ch.gear.items.find((i) => i.name === name).key;
/** A character with this gear and nothing else. */
const plain = (items, more) => Object.assign({ sheet: { abilityMods: { str: 0 } }, options: [], passives: [], gear: Object.assign({ from: 'json', bags: [], coins: { pp: 0, gp: 0, sp: 0, cp: 0 },
  items: items.map((i, n) => Object.assign({ key: 'g:' + n, name: 'Item ' + n, n: 1, place: 'carried', known: true, kind: 'equipment', traits: [] }, i)) }, more) });

test('gear: a JSON gives items, counts, the bag they are in and coins; the two Bola entries are one', () => {
  const g = character('swashbuckler').gear;
  assert.equal(g.from, 'json');
  assert.deepEqual(g.coins, { pp: 0, gp: 30, sp: 0, cp: 0 });
  assert.deepEqual(g.bags, [{ id: 'g:backpack', name: 'Backpack', item: true }]);
  const by = (n) => g.items.find((i) => i.name === n);
  assert.equal(by('Torch').place, 'in:g:backpack');
  assert.equal(by('Torch').n, 5);
  assert.equal(by('+1 Striking Bola').n, 3);
  assert.equal(by('+1 Striking Flail').card, 'strike:s0', 'tied to its Strike, as the hands know it');
  assert.equal(by('Buckler').card, 'shield:0');
  assert.ok(!g.items.some((i) => /fist/i.test(i.name)));
});

test('gear: "Invested" on every item of a JSON says nothing: what can be invested, and is worn, counts', () => {
  const v = G.view(character('swashbuckler'), O.freshTracker());
  assert.deepEqual(v.items.filter((i) => i.invested).map((i) => i.name), ['+1 Studded Leather', "Tactician's Helm"]);
  assert.equal(item(v, 'Torch').invested, false);
});

test('gear: older names find their item, and a name the list lacks is told apart', () => {
  const g = character('bard').gear, by = (n) => g.items.find((i) => i.name === n);
  assert.ok(by('Basic Prosthesis').known);
  const b = JSON.parse(JSON.stringify(require(path.join(ROOT, 'player/data/examples/bard.json'))));
  (b.build || b).equipment = [['Wand of Reaching (3rd-rank Spell)', 1, 'Invested'], ['Elemental Ammunition - Fire (Lesser)', 4, 'Invested'], ['Whistle Ball', 1, 'Invested']];
  const ch = C.buildCharacter(b, getLibs()), n = (x) => ch.gear.items.find((i) => i.name === x);
  assert.equal(n('Wand of Reaching (3rd-rank Spell)').known, true);
  assert.equal(n('Elemental Ammunition - Fire (Lesser)').known, true);
  assert.equal(n('Whistle Ball').known, undefined);
  assert.deepEqual(G.view(ch, O.freshTracker(ch)).bulk.unknown, ['Whistle Ball']);
});

test('gear: Bulk counts ten light items as 1, arrows by the ten, and drops what is left over', () => {
  const total = (items, more) => G.view(plain(items, more), {}).bulk.total;
  assert.equal(total([{ bulk: 0.1, n: 9 }]), 0);
  assert.equal(total([{ bulk: 0.1, n: 10 }]), 1);
  assert.equal(total([{ bulk: 0.1, n: 7 }, { bulk: 0.1, n: 3 }]), 1, 'added up exactly');
  assert.equal(total([{ bulk: 0.1, n: 100, per: 10 }]), 1);
  assert.equal(total([{ bulk: 1, kind: 'armor', place: 'worn' }]), 1);
  assert.equal(total([{ bulk: 1, kind: 'armor' }]), 2, 'carried armor is 1 more');
  assert.equal(total([{ bulk: 0.1, kind: 'armor' }]), 1);
  assert.equal(total([], { coins: { pp: 0, gp: 1500, sp: 500, cp: 0 } }), 2);
  assert.equal(G.view(plain([], { coins: { pp: 0, gp: 2000, sp: 0, cp: 0 } }), {}, { coinBulk: false }).bulk.total, 0);
});

test('gear: the first 2 Bulk in a worn backpack are free, once; none in one off your back', () => {
  const pack = (key) => ({ key, name: 'Backpack', place: 'worn', holds: 4, free: 2, stowed: 0.1 });
  const bag = (id) => ({ id, name: 'Backpack', item: true });
  const one = plain([pack('a'), { bulk: 3, place: 'in:a' }], { bags: [bag('a')] });
  assert.equal(G.view(one, {}).bulk.total, 1);
  assert.equal(G.view(one, G.move({}, one, 'a', 'carried')).bulk.total, 3);
  const two = plain([pack('a'), pack('b'), { bulk: 2, place: 'in:a' }, { bulk: 2, place: 'in:b' }], { bags: [bag('a'), bag('b')] });
  assert.equal(G.view(two, {}).bulk.total, 2);
  const full = plain([pack('a'), { bulk: 5, place: 'in:a' }], { bags: [bag('a')] });
  assert.equal(group(G.view(full, {}), 'in:a').over, true);
  const sack = plain([{ key: 's', name: 'Spacious Pouch (Type I)', bulk: 1, holds: 25, free: 25 }, { bulk: 20, place: 'in:s' }], { bags: [bag('s')] });
  assert.equal(G.view(sack, {}).bulk.total, 1, 'an extradimensional bag weighs what it weighs');
});

test('gear: encumbered over 5 + Strength, and at most 10 + Strength, with what raises them', () => {
  const ch = plain([{ bulk: 1, n: 5 }]), v = G.view(ch, {});
  assert.deepEqual([v.bulk.limit, v.bulk.max, v.bulk.encumbered], [5, 10, false]);
  assert.equal(G.view(ch, G.setCount({}, ch, 'g:0', 6)).bulk.encumbered, true);
  assert.equal(G.view(ch, G.setCount({}, ch, 'g:0', 11)).bulk.tooMuch, true);
  ch.passives = [{ name: 'Hefty Hauler' }];
  assert.deepEqual([G.view(ch, {}).bulk.limit, G.view(ch, {}).bulk.from], [7, ['Hefty Hauler']]);
});

test('gear: changes are a layer in the tracker; the character and the old tracker stay as they were', () => {
  const { ch, tr } = fresh(), before = JSON.stringify([ch.gear, tr]), k = keyOf(ch, 'Healing Potion (Lesser)');
  const t = G.setCount(tr, ch, k, 1);
  assert.equal(JSON.stringify([ch.gear, tr]), before);
  const i = item(G.view(ch, t), 'Healing Potion (Lesser)');
  assert.deepEqual([i.n, i.imported.n, i.changed], [1, 2, true]);
  assert.deepEqual(t.gear.items[k], { was: { n: 2, place: 'carried', invested: false }, n: 1 });
  assert.deepEqual(G.setCount(t, ch, k, 2).gear.items, {}, 'back at the import\'s count, nothing is kept');
  assert.deepEqual(G.reset(t, k).gear.items, {});
  assert.equal(item(G.view(ch, G.setCount(tr, ch, k, -4)), 'Healing Potion (Lesser)').n, 0);
  assert.equal(G.setCount(tr, ch, 'g:nothing', 3), tr);
});

test('gear: importing again keeps the changes, and what you did not touch follows the file', () => {
  const { ch, tr } = fresh(), t = G.setCount(tr, ch, keyOf(ch, 'Healing Potion (Lesser)'), 1);
  const b = JSON.parse(JSON.stringify(require(path.join(ROOT, 'player/data/examples/swashbuckler.json'))));
  for (const e of (b.build || b).equipment) { if (e[0] === 'Torch') e[1] = 9; if (e[0] === 'Healing Potion (Lesser)') e[1] = 6; }
  const v = G.view(C.buildCharacter(b, getLibs()), t);
  assert.equal(item(v, 'Torch').n, 9);
  assert.equal(item(v, 'Healing Potion (Lesser)').n, 1);
  assert.equal(item(v, 'Healing Potion (Lesser)').imported.n, 6);
  assert.equal(t.gear.items['g:healing-potion-lesser'].was.n, 2, 'what it said when you changed it');
});

test('gear: a bag that is gone spills onto you; a bag never goes in a bag', () => {
  const { ch, tr } = fresh(), t = G.setCount(tr, ch, 'g:backpack', 0), v = G.view(ch, t);
  assert.equal(item(v, 'Torch').place, 'carried');
  assert.ok(!v.places.some((p) => p.key === 'in:g:backpack'));
  assert.equal(item(G.view(ch, G.move(tr, ch, 'g:backpack', 'in:g:backpack')), 'Backpack').place, 'carried');
});

test('gear: ten invested at most, only what can be, and nothing in a bag', () => {
  const list = Array.from({ length: 11 }, () => ({ investable: true, place: 'worn', invested: true }));
  list[10].invested = false;
  const ch = plain(list.concat({ investable: true, place: 'in:b', invested: false }, {}), { bags: [{ id: 'b', name: 'Bag' }] });
  assert.match(G.invest({}, ch, 'g:10', true).error, /10 items/);
  const t = G.invest({}, ch, 'g:0', false).tracker;
  assert.equal(G.view(ch, G.invest(t, ch, 'g:10', true).tracker).invested.n, 10);
  assert.match(G.invest(t, ch, 'g:11', true).error, /bag/);
  assert.ok(G.invest(t, ch, 'g:12', true).error);
  assert.equal(G.view(ch, G.move({}, ch, 'g:0', 'in:b')).invested.n, 9);
});

test('gear: in hand is what the Hands panel holds, and is listed once', () => {
  const { ch, tr } = fresh(), v = G.view(ch, tr, { held: tr.held.map((h) => h.id) });
  assert.deepEqual(group(v, 'held').items.map((i) => i.name), ['Buckler', '+1 Striking Flail']);
  assert.ok(!group(v, 'carried').items.some((i) => i.held));
  assert.equal(v.groups.reduce((n, g) => n + g.items.length, 0), v.items.length);
});

test('gear: coins, and an unknown item\'s Bulk typed in', () => {
  const { ch, tr } = fresh(), t = G.setCoin(tr, ch, 'gp', '12');
  assert.equal(G.view(ch, t).coins.gp, 12);
  assert.equal(G.setCoin(t, ch, 'gp', 30).gear.coins, undefined);
  assert.equal(G.view(ch, G.setCoin(tr, ch, 'sp', -5)).coins.sp, 0);
  const odd = plain([{ known: undefined }]);
  assert.deepEqual(G.view(odd, {}).bulk.unknown, ['Item 0']);
  const set = G.setBulk({}, odd, 'g:0', 2);
  assert.deepEqual([G.view(odd, set).bulk.total, G.view(odd, set).bulk.unknown], [2, []]);
  assert.deepEqual(G.setBulk(set, odd, 'g:0', null).gear.items, {});
});

test('gear: a character or tracker saved before this has no gear, and nothing breaks', () => {
  assert.equal(G.view({ sheet: {}, options: [] }, {}), null);
  assert.ok(G.view(character('bard'), { held: [] }));
});

priv('gear: a PDF gives items and counts, but no coins or bags; the stand-in armor of a JSON is left out', () => {
  const PT = require('../../shared/src/pdf-text'), fs = require('fs'), fix = path.join(ROOT, 'shared', 'test', 'fixtures');
  const ch = C.characterFromPdf(PT.extractLines(fs.readFileSync(path.join(fix, 'gunslinger5-pathbuilder2e.pdf'))), getLibs()), g = ch.gear;
  assert.deepEqual([g.from, g.coins], ['pdf', null]);
  const by = (n) => g.items.find((i) => i.name === n);
  assert.equal(by('Healing Potion (Lesser)').n, 4);
  assert.equal(by('Cantrip Deck (5-Pack)').n, 4);
  assert.equal(by('Buckler').card, 'shield:0');
  assert.equal(by('+1 Leather').place, 'worn');
  assert.equal(G.view(ch, {}).coinsKnown, false);
  assert.equal(character('fighter').gear.items.filter((i) => i.kind === 'armor').length, 1);
});
