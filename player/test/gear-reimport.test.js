/* Importing a file again: where the gear here and the new file differ, and settling it (gear.js differences, settle). */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const { getLibs } = require('./helpers');

const GEAR = require('../../shared/data/reference/gear.json');
const rec = (name) => GEAR.find((x) => x.name === name);
/** The demo ranger with this equipment and gold. */
function from(equipment, gp) {
  const j = JSON.parse(JSON.stringify(require('../data/examples/ranger.json')));
  j.build.equipment = equipment;
  j.build.money = { pp: 0, gp, sp: 0, cp: 0 };
  return C.buildCharacter(j, getLibs());
}
const book = {}, full = (ch, tr) => { const a = (tr.gear && tr.gear.added) || []; for (const x of a) book[x.name] = C.bookEntry(x.name, getLibs()); return C.withGear(ch, a, book); };
/** Imported as a, changed by play(ch, tracker), then imported as b. */
function again(a, play, b) {
  const tr = G.carry(play(a, O.freshTracker(a)), a, b), ch = full(b, tr), rows = G.differences(ch, tr, a);
  const end = (picks) => { const t = G.settle(tr, ch, rows, picks), now = full(b, t); return { t, now, of: (name) => G.view(now, t).items.filter((i) => i.name === name).map((i) => i.n + ' ' + i.place).join('; ') }; };
  return { tr, rows, end };
}
const count = (n) => (ch, tr) => G.setCount(tr, ch, 'g:torch', n);

test('re-import: a change of yours is kept, and the file\'s can be picked', () => {
  const r = again(from([['Torch', 5]], 10), count(3), from([['Torch', 8]], 10));
  assert.deepEqual(r.rows.map((x) => [x.name, x.mine, x.file, x.fileChanged]), [['Torch', '3, carried', '8, carried', true]]);
  assert.equal(r.end().of('Torch'), '3 carried');
  assert.equal(r.end({ 'g:torch': 'file' }).of('Torch'), '8 carried');
  assert.deepEqual(r.end({ 'g:torch': 'file' }).t.gear.items, {});
  assert.equal(r.end().t.gear.items['g:torch'].was.n, 8, 'from now on a change to the new file');
  assert.equal(r.tr.gear.items['g:torch'].n, 3, 'the tracker it was given is untouched');
});

test('re-import: the same file shows your changes as only yours; one that agrees with you shows nothing', () => {
  assert.deepEqual(again(from([['Torch', 5]], 10), count(3), from([['Torch', 5]], 10)).rows.map((x) => x.fileChanged), [false]);
  const r = again(from([['Torch', 5]], 10), count(3), from([['Torch', 3]], 10));
  assert.deepEqual(r.rows, []);
  assert.deepEqual(r.end().t.gear.items, {});
});

test('re-import: something added here that the file has now is one item: yours, the file\'s, or both', () => {
  const r = again(from([], 10), (ch, tr) => { const a = G.add(tr, ch, rec('Torch'), 2); return Object.assign(a.tracker, { held: [{ id: 'gear:a:torch', hands: 1 }] }); }, from([['Torch', 5]], 10));
  assert.equal(r.rows[0].kind, 'both');
  assert.equal(r.end().of('Torch'), '2 carried');
  assert.deepEqual(r.end().t.held.map((h) => h.id), ['gear:g:torch'], 'and it stays in hand');
  assert.equal(r.end({ 'a:torch': 'file' }).of('Torch'), '5 carried');
  assert.equal(r.end({ 'a:torch': 'sum' }).of('Torch'), '7 carried');
  assert.equal(r.end().t.gear.added, undefined);
});

test('re-import: a bag of yours the file has now keeps what is in it', () => {
  const r = again(from([['Torch', 5]], 10), (ch, tr) => { const a = G.add(tr, ch, rec('Sack'), 1).tracker; return G.move(a, full(ch, a), 'g:torch', 'in:a:sack'); }, from([['Torch', 5], ['Sack', 1]], 10));
  for (const p of ['mine', 'file']) assert.equal(r.end({ 'a:sack': p }).of('Torch'), '5 in:g:sack', p);
});

test('re-import: what the file no longer has stays if you had changed its count, unless none is left', () => {
  const r = again(from([['Torch', 5]], 10), count(3), from([], 10));
  assert.deepEqual(r.rows.map((x) => [x.kind, x.name, x.mine]), [['gone', 'Torch', '3 left']]);
  assert.equal(r.end().of('Torch'), '3 carried');
  assert.equal(r.end({ 'g:torch': 'file' }).of('Torch'), '');
  assert.deepEqual(again(from([['Torch', 5]], 10), count(0), from([], 10)).rows, []);
});

test('re-import: coins, and a file that gives none', () => {
  const spend = (ch, tr) => G.setCoin(tr, ch, 'gp', 4), r = again(from([], 10), spend, from([], 25)), gp = (e) => G.view(e.now, e.t).coins.gp;
  assert.deepEqual([r.rows[0].mine, r.rows[0].file], ['4 gp', '25 gp']);
  assert.equal(gp(r.end()), 4);
  assert.equal(gp(r.end({ coins: 'file' })), 25);
  const pdf = from([], 0);
  pdf.gear = Object.assign({}, pdf.gear, { coins: null });
  assert.equal(gp(again(from([], 10), spend, pdf).end()), 4);
});

/* ---------- Runes changed on both sides ---------- */
/** The demo ranger with these weapons ([name, potency, striking]) and nothing else changed. */
function armed(...weapons) {
  const j = JSON.parse(JSON.stringify(require('../data/examples/ranger.json')));
  const one = j.build.weapons[0], pretty = (n, p, s) => [p ? '+' + p : '', ['', 'Striking', 'Greater Striking', 'Major Striking'][s], n].filter(Boolean).join(' ');
  j.build.weapons = weapons.map(([name, pot, str]) => Object.assign({}, one, { name, qty: 1, display: pretty(name, pot, str), pot, str: ['', 'striking', 'greaterStriking', 'majorStriking'][str], runes: [] }));
  return C.buildCharacter(j, getLibs());
}
const keyOf = (ch, name) => ch.gear.items.find((i) => (i.of || i.name) === name).key;
const etch = (name, runes) => (ch, tr) => G.setRunes(tr, ch, keyOf(ch, name), Object.assign({ property: [] }, runes)).tracker;
const longs = (e) => G.view(e.now, e.t).items.filter((i) => i.plain === 'Longsword').map((i) => i.n + ' ' + i.name);

test('re-import: your runes are kept when the item was upgraded in Pathbuilder too', () => {
  const r = again(armed(['Longsword', 1, 0]), etch('Longsword', { potency: 2, striking: 1 }), armed(['Longsword', 1, 1]));
  assert.notEqual(keyOf(armed(['Longsword', 1, 0]), 'Longsword'), keyOf(armed(['Longsword', 1, 1]), 'Longsword'));
  assert.deepEqual(r.rows.map((x) => [x.kind, x.fileChanged]), [['item', true]]);
  assert.match(r.rows[0].mine, /\+2 Striking$/);
  assert.match(r.rows[0].file, /\+1 Striking$/);
  assert.deepEqual(longs(r.end()), ['1 +2 Striking Longsword']);
  assert.deepEqual(longs(r.end({ [r.rows[0].id]: 'file' })), ['1 +1 Striking Longsword']);
  // the same upgrade on both sides is no difference
  const s = again(armed(['Longsword', 1, 0]), etch('Longsword', { potency: 1, striking: 1 }), armed(['Longsword', 1, 1]));
  assert.deepEqual([s.rows, s.end().t.gear.items], [[], {}]);
});

test('re-import: two of the same weapon are told apart by their runes, and the right one stays in hand', () => {
  const a = armed(['Longsword', 1, 1], ['Dagger', 0, 0], ['Longsword', 0, 0]), b = armed(['Dagger', 0, 0], ['Longsword', 0, 0], ['Longsword', 2, 1]);
  const strong = a.gear.items.find((i) => i.name === '+1 Striking Longsword'), to = b.gear.items.find((i) => i.name === '+2 Striking Longsword');
  assert.notEqual(strong.card, to.card);
  const r = again(a, (ch, tr) => Object.assign({}, G.setRunes(tr, ch, strong.key, { potency: 1, striking: 1, property: ['Flaming'] }).tracker, { held: [{ id: strong.card, hands: 1 }] }), b);
  assert.deepEqual(longs(r.end()).sort(), ['1 +1 Striking Flaming Longsword', '1 Longsword']);
  assert.deepEqual(r.end().t.held.map((h) => h.id), [to.card]);
});

test('re-import: a rune you bought on something the file no longer has isn\'t dropped without a word', () => {
  const r = again(armed(['Longsword', 1, 0], ['Dagger', 0, 0]), etch('Longsword', { potency: 1, striking: 1 }), armed(['Dagger', 0, 0]));
  assert.deepEqual(r.rows.map((x) => [x.kind, x.name, x.mine]), [['gone', '+1 Striking Longsword', '1 left']]);
  assert.deepEqual(longs(r.end()), ['1 +1 Striking Longsword']);
  assert.deepEqual(longs(r.end({ [r.rows[0].id]: 'file' })), []);
});

test('re-import: a weapon added here with runes meets the file\'s new one; one you had already stays another', () => {
  const add = (ch, tr) => { const a = G.add(tr, ch, rec('Longsword'), 1); return G.setRunes(a.tracker, full(ch, a.tracker), a.key, { potency: 1, striking: 1, property: [] }).tracker; };
  const r = again(armed(['Dagger', 0, 0]), add, armed(['Dagger', 0, 0], ['Longsword', 1, 0]));
  assert.deepEqual(r.rows.map((x) => x.kind), ['both']);
  assert.deepEqual(longs(r.end()), ['1 +1 Striking Longsword']);
  assert.deepEqual(longs(r.end({ [r.rows[0].id]: 'file' })), ['1 +1 Longsword']);
  assert.deepEqual(longs(r.end({ [r.rows[0].id]: 'sum' })).sort(), ['1 +1 Longsword', '1 +1 Striking Longsword']);
  const s = again(armed(['Longsword', 2, 0]), add, armed(['Longsword', 2, 0]));
  assert.deepEqual([s.rows, longs(s.end()).length], [[], 2]);
});

test('re-import: the same item in two places keeps each change where it was', () => {
  const j = JSON.parse(JSON.stringify(require('../data/examples/ranger.json'))), of = (equipment) => { j.build.equipment = equipment; j.build.equipmentContainers = { x: { containerName: 'Chest', bagOfHolding: false } }; return C.buildCharacter(j, getLibs()); };
  const a = of([['Torch', 5], ['Torch', 2, 'x', 'Invested'], ['Rope', 1, 'x', 'Invested']]), b = of([['Torch', 2, 'x', 'Invested'], ['Rope', 1, 'x', 'Invested']]);
  assert.equal(a.gear.items.filter((i) => i.name === 'Torch').length, 2);
  const r = again(a, (ch, tr) => G.setCount(G.setCount(tr, ch, 'g:torch', 4), ch, 'g:torch:2', 1), b);
  assert.deepEqual(r.rows.map((x) => [x.kind, x.mine]).sort(), [['gone', '4 left'], ['item', '1, in Chest']]);
  assert.deepEqual(r.end().of('Torch').split('; ').sort(), ['1 in:c:x', '4 carried']);
});
