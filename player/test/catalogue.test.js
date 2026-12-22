/* Adding items from the catalogue (gear.js) and their cards (character.js withGear). */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const { getLibs, character } = require('./helpers');

const GEAR = require('../../shared/data/reference/gear.json');
const rec = (name) => { const r = GEAR.find((x) => x.name === name); assert.ok(r, name); return r; };
const book = {};
/** The character as the app has it for this tracker. */
const now = (base, tr) => { const added = (tr.gear && tr.gear.added) || []; for (const a of added) book[a.name] = book[a.name] || C.bookEntry(a.name, getLibs()); return C.withGear(base, added, book); };
const start = () => { const ch = character('ranger'); return { ch, tr: O.freshTracker(ch) }; };
const find = (ch, tr, name) => G.view(ch, tr).items.find((i) => i.name === name);

test('catalogue: an added item is in the gear, with its own card, and the character it came from is untouched', () => {
  const { ch, tr } = start(), n = ch.gear.items.length, cards = ch.options.length;
  const r = G.add(tr, ch, rec('Elixir of Life (Minor)'), 2), full = now(ch, r.tracker), i = find(full, r.tracker, 'Elixir of Life (Minor)');
  assert.deepEqual([i.n, i.place, i.added, i.changed, i.known], [2, 'carried', true, false, true]);
  const o = full.options.find((x) => x.id === 'use:' + r.key);
  assert.equal(o.ability.heal, '1d6');
  // drawn and drunk like any other
  const t = O.draw(Object.assign({}, r.tracker, { held: [] }), full, 'gear:' + r.key).tracker, used = O.use(t, o, 1, { character: full });
  assert.equal(find(full, used, i.name).n, 1);
  assert.deepEqual([ch.gear.items.length, ch.options.length, tr.gear], [n, cards, undefined]);
});

test('catalogue: more of what you have joins it; a rune-bearing weapon is not the plain one', () => {
  const { ch, tr } = start(), one = G.add(tr, ch, rec('Torch'), 1).tracker, full = now(ch, one), two = G.add(one, full, rec('Torch'), 3);
  assert.equal(two.tracker.gear.added.length, 1);
  assert.equal(find(full, two.tracker, 'Torch').n, 4);
  const fancy = Object.assign({}, ch, { gear: Object.assign({}, ch.gear, { items: [{ key: 'g:x', name: '+1 Striking Dagger', of: 'Dagger', kind: 'weapon', n: 1, place: 'carried' }] }) });
  assert.equal(G.sameAs(fancy, tr, rec('Dagger')), null);
});

test('catalogue: a bag holds things, and what was in it is carried once it is removed', () => {
  const { ch, tr } = start(), bag = rec('Sack'), a = G.add(tr, ch, bag, 1), full = now(ch, a.tracker);
  assert.ok(G.view(full, a.tracker).places.some((p) => p.key === 'in:' + a.key));
  const first = ch.gear.items[0], put = G.move(a.tracker, full, first.key, 'in:' + a.key), gone = G.remove(put, full, a.key);
  assert.equal(gone.gear.added, undefined);
  const i = G.itemsOf(now(ch, gone), gone).find((x) => x.key === first.key);
  assert.equal(i.place, 'carried');
  assert.ok(!G.itemsOf(now(ch, gone), gone).some((x) => x.key === a.key));
});

test('catalogue: a bomb gets its Strike, a weapon only its place', () => {
  const { ch, tr } = start(), a = G.add(tr, ch, rec('Acid Flask (Lesser)'), 1), b = G.add(a.tracker, now(ch, a.tracker), rec('Longsword'), 1), full = now(ch, b.tracker);
  assert.ok(full.options.find((o) => o.id === 'strike:' + a.key).strike.bomb);
  assert.ok(!full.options.some((o) => o.id === 'strike:' + b.key));
  assert.ok(O.draw(Object.assign({}, b.tracker, { held: [] }), full, 'gear:' + b.key).tracker, 'it can still be held');
});

test('catalogue: before its record is here an item is its name, and keeps its count', () => {
  const { ch, tr } = start(), a = G.add(tr, ch, rec('Torch'), 5), bare = C.withGear(ch, a.tracker.gear.added, {}), i = find(bare, a.tracker, 'Torch');
  assert.deepEqual([i.n, i.known], [5, undefined]);
});

test('prices: what they say, batches, and every one is read', () => {
  assert.deepEqual(G.priceOf(rec('Arrows')), { cp: 10, per: 10 });
  assert.equal(G.costOf(rec('Arrows'), 11), 20);
  assert.equal(G.moneyText(1234), '12 gp 3 sp 4 cp');
  for (const r of GEAR) if (r.price && !/^0 /.test(r.price)) assert.ok(G.priceOf(r), r.name + ': ' + r.price);
});

test('paying: exact coins first, change from a bigger one, never more or less than the price', () => {
  assert.deepEqual(G.pay({ pp: 0, gp: 5, sp: 3, cp: 0 }, 230), { pp: 0, gp: 3, sp: 0, cp: 0 });
  assert.deepEqual(G.pay({ pp: 1, gp: 0, sp: 0, cp: 0 }, 5), { pp: 0, gp: 9, sp: 9, cp: 5 });
  assert.equal(G.pay({ gp: 1 }, 101), null);
  for (let n = 0; n < 400; n++) {
    const coins = { pp: n % 3, gp: (n * 7) % 12, sp: (n * 5) % 23, cp: (n * 11) % 37 }, cost = (n * 137) % (G.worth(coins) + 1), left = G.pay(coins, cost);
    assert.equal(G.worth(left), G.worth(coins) - cost);
    assert.ok(Object.values(left).every((x) => x >= 0));
  }
});

test('buying takes the coins, and says so when there are too few', () => {
  const { ch, tr } = start(), rich = G.setCoin(G.setCoin(G.setCoin(G.setCoin(tr, ch, 'pp', 0), ch, 'gp', 10), ch, 'sp', 0), ch, 'cp', 0), r = G.buy(rich, ch, rec('Arrows'), 20);
  assert.equal(r.cost, 20);
  assert.equal(G.worth(G.view(now(ch, r.tracker), r.tracker).coins), 980);
  assert.match(G.buy(rich, ch, rec('Spacious Pouch (Type I)'), 1).error, /too little/);
});

test('searching: the best name first, by kind, level and rarity', () => {
  const names = (f) => G.browse(GEAR, f).map((r) => r.name);
  assert.equal(names({ search: 'rope' })[0], 'Rope');
  assert.ok(names({ search: 'healing potion' }).slice(0, 5).every((n) => /^Healing Potion/.test(n)));
  const few = G.browse(GEAR, { search: 'bomb', kind: 'weapon', level: 1, common: true });
  assert.ok(few.length && few.every((r) => r.kind === 'weapon' && (r.level || 0) <= 1 && !r.rarity));
  assert.equal(names({ search: '' }).length, GEAR.length);
});
