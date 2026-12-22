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
  const tr = play(a, O.freshTracker(a)), ch = full(b, tr), rows = G.differences(ch, tr, a);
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
