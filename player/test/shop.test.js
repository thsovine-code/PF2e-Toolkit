/* The shop the GM opens in the GM Aid: which items its list means (shop.js), buying, and the companion between them. */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const OB = require('../src/owlbear');
const S = require('../src/shop');
const SV = require('../src/staves');
const CC = require('../owlbear/companion-core');
const PS = require('../../shared/src/pc-sync');
const { getLibs, character } = require('./helpers');
const PAGES = require('../../shared/data/reference/archives.json');

const LIST = [
  ['Bravery Baldric (Fleet)', 5, 15000, 'Equipment 2309'], ['Charm of Resistance (Cold)', 6, 24500, 'Equipment 3065'], ['Quotidian Staff (Greater)', 6, 21500, 'Equipment 5167'],
  ['Scroll of Ice Storm', 7, 7000, 'Spells 2001'], ['Scroll of Lively Flight', 5, 3000, 'Spells 2757'], ["Slayer's Stone", 6, 4000, 'Equipment 3894'], ['Spellstrike Ammunition (Type III)', 7, 7000, 'Equipment 2927'],
  ['Scroll of Fear', 5, 3000, ''], ['Magic Wand of Fear', 3, 6000, ''], ['Arrows', 0, 10, ''], ['The Baker\'s Best Pie (Warm)', 1, 50, ''], ['Healing Potion (Grand)', 30, 5, '']
].map(([name, level, cp, page], i) => Object.assign({ id: 'i' + i, name, level, cp, left: i < 3 ? 1 : null }, page ? { page } : null));
const shop = { v: 1, id: 's1', name: 'The Gilded Hound', items: LIST };
const state = PS.shopState(shop), known = S.resolve(state.items, getLibs(), PAGES), is = (name) => known[LIST.find((x) => x.name === name).id];
const rich = (ch, gp) => { let tr = O.freshTracker(ch); for (const k of G.COINS) tr = G.setCoin(tr, ch, k, k === 'gp' ? gp : 0); return tr; };
const coins = (ch, tr) => G.worth(G.view(ch, tr).coins);

test('a shop\'s list: each name leads to its item, with the grade the name says', () => {
  for (const n of ['Bravery Baldric (Fleet)', 'Quotidian Staff (Greater)', "Slayer's Stone", 'Spellstrike Ammunition (Type III)']) assert.deepEqual([is(n).name, is(n).rec.name], [n, n]);
  assert.deepEqual([is('Charm of Resistance (Cold)').name, is('Charm of Resistance (Cold)').rec.name, is('Charm of Resistance (Cold)').rec.level], ['Charm of Resistance (Cold)', 'Charm of Resistance', 6]);
  assert.equal(is('The Baker\'s Best Pie (Warm)').rec, null, 'one nobody knows is its name');
  assert.equal(is('Healing Potion (Grand)').rec, null, 'and never another item that is like it');
  assert.equal(is('Arrows').per, 10);
});

test('a shop\'s list: a scroll or wand is its spell\'s, at the rank its level says', () => {
  assert.deepEqual([is('Scroll of Ice Storm').rec.name, is('Scroll of Ice Storm').rank, is('Scroll of Ice Storm').spell.name], ['Scroll of 4th-rank Spell', 4, 'Ice Storm']);
  assert.deepEqual([is('Scroll of Fear').name, is('Scroll of Fear').rank], ['Scroll of Fear (Rank 3)', 3]);
  assert.deepEqual([is('Magic Wand of Fear').name, is('Magic Wand of Fear').rec.name], ['Wand of Fear', 'Magic Wand (1st-Rank Spell)']);
  assert.doesNotMatch(S.spellText(is('Scroll of Ice Storm')), /@item|floor/);
  assert.match(S.spellText(is('Scroll of Ice Storm')), /takes \(?2\)? cold/);
  // and the name alone gives the same record again, as the gear book asks for it
  assert.equal(C.bookEntry('Scroll of Fear (Rank 3)', getLibs()).rec.name, is('Scroll of Fear').rec.name);
});

test('a page of the Archives tells which item a strange name is, by its level', () => {
  const odd = S.resolve([{ id: 'a', name: 'Charm vs. Frost', level: 6, cp: 24500, page: 'Equipment 3065' }, { id: 'b', name: 'Charm vs. Frost', level: 7, cp: 1, page: 'Equipment 3065' }], getLibs(), PAGES);
  assert.deepEqual([odd.a.name, odd.a.rec.level], ['Charm of Resistance', 6]);
  assert.equal(odd.b.rec, null, 'no grade of that level there');
  assert.equal(S.resolve([{ id: 'a', name: 'Charm vs. Frost', level: 6, cp: 24500, page: 'Equipment 3065' }], getLibs(), null).a.rec, null, 'without the pages, by name');
  assert.equal(S.urlOf(LIST[0]), 'https://2e.aonprd.com/Equipment.aspx?ID=2309');
  assert.equal(S.urlOf({ page: 'x.evil/ 3' }), '');
});

test('buying: the shop\'s price goes off your coins and the item is in your gear', () => {
  const ch = character('ranger'), tr = rich(ch, 200), book = {};
  const full = (t) => { for (const a of t.gear.added || []) book[a.name] = book[a.name] || C.bookEntry(a.name, getLibs()); return C.withGear(ch, t.gear.added || [], book); };
  const has = (t, name) => (G.view(full(t), t).items.find((i) => i.name === name) || {}).n;
  let r = S.buy(tr, ch, is('Scroll of Ice Storm'), 1, 7000);
  assert.deepEqual([has(r.tracker, 'Scroll of Ice Storm'), coins(ch, r.tracker)], [1, 13000]);
  // two spells' scrolls of one rank stay apart; more of the same joins it
  r = S.buy(r.tracker, full(r.tracker), is('Scroll of Lively Flight'), 1, 3000);
  r = S.buy(r.tracker, full(r.tracker), is('Scroll of Lively Flight'), 2, 3000);
  assert.deepEqual([has(r.tracker, 'Scroll of Ice Storm'), has(r.tracker, 'Scroll of Lively Flight'), coins(ch, r.tracker)], [1, 3, 4000]);
  assert.match(S.buy(r.tracker, full(r.tracker), is('Scroll of Ice Storm'), 1, 7000).error, /too little/);
  r = S.buy(r.tracker, full(r.tracker), is('The Baker\'s Best Pie (Warm)'), 2, 50);
  assert.deepEqual([has(r.tracker, 'The Baker\'s Best Pie (Warm)'), coins(ch, r.tracker)], [2, 3900]);
  const before = has(r.tracker, 'Arrows') || 0, more = S.buy(r.tracker, full(r.tracker), is('Arrows'), 2, 10).tracker;
  assert.equal(has(more, 'Arrows') - before, 20, 'sold by ten');
});

test('buying a wand: its spell is in it', () => {
  const ch = character('ranger'), w = is('Magic Wand of Fear'), r = S.buy(rich(ch, 100), ch, w, 1, 6000), tr = SV.setWand(r.tracker, r.key, w.spell.name, w.rank);
  const book = { [w.name]: C.bookEntry(w.name, getLibs()), 'spell:Fear': C.bookEntry('spell:Fear', getLibs()) };
  assert.equal(tr.wands[r.key].spell, 'Fear');
  const full = C.withWands ? C.withWands(C.withGear(ch, tr.gear.added, book), tr, book) : null;
  if (full) assert.ok(full.options.some((o) => o.wand && o.name.includes('Fear')), 'and can be cast');
});

test('the room: one PC\'s token holds the shop for everybody, and what isn\'t a shop is nothing', () => {
  const token = (id, key, s) => ({ id, type: 'IMAGE', layer: 'CHARACTER', name: id, visible: true, metadata: Object.assign({ [OB.LINK]: { key } }, s ? { [PS.SHOP]: s } : null) });
  const items = [token('a', 'pc:a'), token('b', 'pc:b', shop)];
  assert.equal(OB.shopOf(OB.roomTokens(items)).name, 'The Gilded Hound');
  assert.equal(OB.shopOf(OB.roomTokens([token('a', 'pc:a'), token('c', 'c:1', shop)])), null, 'never off a creature');
  assert.equal(OB.shopOf(OB.roomTokens([token('b', 'pc:b', { v: 1, id: 's', items: 'x' })])), null);
});

test('companion: a purchase goes to the GM Aid from your own PC, only while a shop is open', async () => {
  const token = (id, key, s) => ({ id, type: 'IMAGE', layer: 'CHARACTER', name: id, visible: true, metadata: Object.assign({}, key ? { [OB.LINK]: { key } } : null, s ? { [PS.SHOP]: s } : null) });
  let items = [token('me', 'pc:me'), token('other', 'pc:other', shop), token('ogre', 'c:1')], deliver, answer;
  const sent = [], out = [];
  const obr = { player: { getId: async () => 'u', getName: async () => 'Kim', getRole: async () => 'PLAYER', getConnectionId: async () => 'c1' }, scene: { isReady: async () => true, onReadyChange() {} },
    items: { getAll: async () => items, get: async (ids) => items.filter((i) => ids.includes(i.id)), update: async () => {}, onChange() {} },
    broadcast: { send: async (channel, data) => { sent.push({ channel, data }); }, on: (ch, cb) => { if (ch === CC.DAMAGE_RESULT) answer = cb; return () => {}; } } };
  const c = CC.start({ obr, relay: 'x', code: 'y', connect: (o) => { deliver = o.onMessage; return { send: (m) => { out.push(m); return true; }, close() {} }; }, debounceMs: 0 });
  const settle = () => new Promise((r) => setTimeout(r, 10)), buy = (id, more) => deliver(Object.assign({ type: 'buy', id, tokenId: 'me', shop: 's1', item: 'i0', n: 1, cp: 15000, from: 'Val' }, more));
  await settle();
  buy('b1', { key: 'pc:other', player: 'Not me' });
  buy('b2', { tokenId: 'ogre' });
  buy('b3', { n: 0 });
  await settle();
  assert.deepEqual(sent.map((x) => [x.channel, x.data.id, x.data.key, x.data.player, x.data.item, x.data.cp]), [[PS.BUY, 'b1', 'pc:me', 'Kim', 'i0', 15000]]);
  const said = (id) => out.filter((m) => m.type === 'damage-result' && m.id === id).map((m) => m.status);
  assert.deepEqual([said('b1'), said('b2'), said('b3')], [['sent'], ['refused'], ['refused']]);
  answer({ data: { id: 'b1', ok: true, status: 'applied', message: '' }, connectionId: 'gm' });
  await settle();
  assert.deepEqual(said('b1'), ['sent', 'applied'], 'and the GM Aid\'s answer comes back');
  items = [token('me', 'pc:me')];
  buy('b4');
  await settle();
  assert.deepEqual([sent.length, said('b4')], [1, ['refused']]);
  c.stop();
});
