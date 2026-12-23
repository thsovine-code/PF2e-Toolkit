/* The shops and loot containers the GM opens in the GM Aid: which items their lists mean (shop.js), buying, rolling and taking, and the companion between them. */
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

test('loot: an item goes in your gear for free, a wand with its spell, and coins with your coins', () => {
  const ch = character('ranger'), tr = rich(ch, 7), got = S.resolve([{ id: 'a', name: 'Healing Potion (Minor)', level: 1, cp: 400 }, { id: 'b', name: 'Rusty key', level: null, cp: null }, { id: 'c', name: '1,250 gp 5 sp', level: null, cp: null }, { id: 'd', name: 'Arrows', level: 0, cp: 10 }], getLibs(), PAGES);
  let r = S.take(tr, ch, got.a);
  assert.deepEqual([r.tracker.gear.added.map((a) => a.name).includes('Healing Potion (Minor)') || r.key !== null, coins(ch, r.tracker)], [true, 700], 'nothing paid');
  r = S.take(r.tracker, ch, got.b);
  assert.ok(r.key && r.tracker.gear.added.some((a) => a.name === 'Rusty key'));
  r = S.take(r.tracker, ch, got.c);
  assert.deepEqual([r.key, coins(ch, r.tracker), G.view(ch, r.tracker).coins.gp], [null, 700 + 125050, 1257]);
  const before = (G.view(ch, r.tracker).items.find((i) => i.name === 'Arrows') || { n: 0 }).n, key = S.take(r.tracker, ch, got.d);
  assert.equal((key.tracker.gear.items[key.key] || {}).n - before, 10, 'arrows come by ten');
  assert.deepEqual(['50 gp', 'Torch', '5', 'Gp'].map(S.coinsIn), [5000, 0, 0, 0]);
  assert.ok(S.take(tr, Object.assign({}, ch, { gear: null }), got.a).error);
});

test('loot: any dice, the slots they reach, and what is yours to decide', () => {
  let dice = {};
  for (const d of [4, 4, 4, 6, 6, 7]) dice = S.addDie(dice, d, 1);
  assert.deepEqual([S.diceOf(dice), S.diceOf(S.addDie(S.addDie(dice, 6, -1), 6, -1)).text, S.diceOf({}).text], [{ text: '3d4+2d6', lo: 5, hi: 24 }, '3d4', '']);
  const box = { id: 'l', name: 'Chest', each: 1, slots: [0, 0, 0].concat(Array(17).fill(1)), finds: [], rolled: [] };
  let v = S.lootView(box, 'pc:me', { 4: 3 });
  assert.deepEqual([v.full, v.cells.filter((c) => c.hit).map((c) => c.n).join(), v.hits, v.left, v.find], [17, '3,4,5,6,7,8,9,10,11,12', 9, 1, null]);
  box.slots[7] = { name: 'Torch', level: null, cp: 1 };
  Object.assign(box, { finds: [{ id: 'r', key: 'pc:me', slot: 8, dice: '3d4', total: 8 }], rolled: [{ key: 'pc:me', n: 1 }] });
  v = S.lootView(box, 'pc:me', {});
  assert.deepEqual([v.find.x.name, v.left, v.cells[7].x.name, v.cells[8].x], ['Torch', 0, 'Torch', null]);
  assert.deepEqual([S.lootView(box, 'pc:other', {}).find, S.lootView(box, 'pc:other', {}).left, S.lootView(Object.assign({}, box, { each: null }), 'pc:me', {}).left], [null, 1, null]);
});

test('the room: one PC\'s token holds the shops and loot for everybody, and what isn\'t one is nothing', () => {
  const token = (id, key, s) => ({ id, type: 'IMAGE', layer: 'CHARACTER', name: id, visible: true, metadata: Object.assign({ [OB.LINK]: { key } }, s ? { [PS.SHOP]: s } : null) });
  const items = [token('a', 'pc:a'), token('b', 'pc:b', shop)];
  assert.deepEqual(OB.shopsOf(OB.roomTokens(items)).map((s) => s.name), ['The Gilded Hound'], 'as a GM Aid from before bridge 28 has it');
  assert.deepEqual(OB.shopsOf(OB.roomTokens([token('b', 'pc:b', Object.assign({ more: [{ id: 's2', name: 'Stall', items: LIST.slice(3, 5) }] }, shop))])).map((s) => [s.name, s.items.length]), [['The Gilded Hound', 12], ['Stall', 2]]);
  assert.deepEqual(OB.shopsOf(OB.roomTokens([token('a', 'pc:a'), token('c', 'c:1', shop)])), [], 'never off a creature');
  assert.deepEqual(OB.shopsOf(OB.roomTokens([token('b', 'pc:b', { v: 1, id: 's', items: 'x' })])), []);
  const loot = { v: 1, boxes: [{ id: 'l1', name: 'Chest', each: 1, slots: [0, 1], finds: [], rolled: [] }] }, gifts = { v: 1, items: [{ id: 'g1', from: 'Chest', name: 'Torch', level: 0, cp: 1 }] };
  const room = OB.roomTokens([token('a', 'pc:a'), Object.assign(token('b', 'pc:b'), { metadata: { [OB.LINK]: { key: 'pc:b' }, [PS.LOOT]: loot, [PS.GIFTS]: gifts } })]);
  assert.deepEqual([OB.lootOf(room), OB.giftsOf(room[1]), OB.giftsOf(room[0]), OB.giftsOf(null), OB.lootOf([])], [loot.boxes, gifts.items, [], [], []]);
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
  buy('b4', { shop: 's9' });
  await settle();
  assert.deepEqual([sent.length, said('b4')], [1, ['refused']], 'a shop that isn\'t open');
  // a loot container's business: the same, but gifts that arrived are always told
  const loot = (id, more) => deliver(Object.assign({ type: 'looting', id, tokenId: 'me', box: 'l1', from: 'Val' }, more)), last = () => sent[sent.length - 1];
  loot('l1', { kind: 'roll', dice: '3d4', total: 8 });
  await settle();
  assert.deepEqual([sent.length, said('l1')], [1, ['refused']], 'none is out');
  items = [Object.assign(token('me', 'pc:me'), { metadata: { [OB.LINK]: { key: 'pc:me' }, [PS.LOOT]: { v: 1, boxes: [{ id: 'l1', slots: [1] }] } } })];
  loot('l2', { kind: 'roll', dice: '3d4', total: 8, key: 'pc:other' });
  await settle();
  assert.deepEqual([last().channel, last().data.key, last().data.player, last().data.total, said('l2')], [PS.LOOTING, 'pc:me', 'Kim', 8, ['sent']]);
  loot('l3', { kind: 'roll', dice: 'all of it', total: 8 });
  items = [token('me', 'pc:me')];
  loot('l4', { kind: 'got', gifts: ['g1'], box: undefined });
  buy('b5');
  await settle();
  assert.deepEqual([said('l3'), said('l4'), last().data.gifts, said('b5')], [['refused'], ['sent'], ['g1'], ['refused']]);
  c.stop();
});
