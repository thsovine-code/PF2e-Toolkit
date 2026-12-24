/* The overhead strip (strip/strip-core.js): what each person sees of the turn order, how big its panel is, and when the panel
 * opens, changes and closes, against a stand-in Owlbear. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const OB = require('../../player/src/owlbear');
const ST = require('../strip-core');

const B = OB.BUBBLES, L = OB.LINK, T = OB.TARGET, I = OB.INIT, TURN = OB.TURN;
const token = (id, name, metadata, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, position: { x: 0, y: 0 }, metadata: metadata || {}, image: { url: 'https://images.example/' + id + '.webp' } }, extra || {});
const init = (count, active) => ({ count: String(count), active: !!active });
const hp = (now, max, more) => Object.assign({ health: now, 'max health': max }, more || {});
const foe = (more) => Object.assign({ v: 1, stance: 'enemy', ac: 15, conditions: [] }, more || {});
const room = () => [
  token('kim', 'Kim', { [L]: { key: 'pc:k' }, [B]: hp(51, 60, { 'temporary health': 5 }), [I]: init(24), [TURN]: { v: 1, round: 2 } }),
  token('ogre', 'Ogre', { [L]: { key: 'c:o' }, [B]: hp(20, 50, { hide: true }), [T]: foe(), [I]: init(21, true) }),
  token('wolf', 'Wolf', { [L]: { key: 'c:w' }, [B]: hp(20, 31), [T]: foe({ stance: 'ally' }), [I]: init(15) }),
  token('spy', 'Spy', { [L]: { key: 'c:s' }, [B]: hp(9, 9), [T]: foe(), [I]: init(12) }, { visible: false }),
  token('gob', 'Goblin', { [L]: { key: 'c:g' }, [B]: hp(0, 6, { hide: true }), [T]: foe({ conditions: [{ key: 'dead', value: null }] }), [I]: init(11) }),
  token('hand', 'Bandit', { [I]: init(5) }, { text: { plainText: 'The Red Bandit' } }),
  token('idle', 'Barrel', {}),
  Object.assign(token('map', 'Map', { [I]: init(30) }), { layer: 'MAP' })
];

test('strip: the turn order as a player sees it, with nothing the GM hides', () => {
  const v = ST.view(room(), false);
  assert.deepStrictEqual(v.tiles.map((t) => [t.name, t.init, t.side, t.active, t.acted]), [
    ['Kim', 24, 'pc', false, true], ['Ogre', 21, 'enemy', true, false], ['Wolf', 15, 'ally', false, false], ['The Red Bandit', 5, 'other', false, false]]);
  assert.strictEqual(v.round, 2);
  assert.deepStrictEqual(v.defeated, ['Goblin']);
  assert.deepStrictEqual(v.tiles[0].hp, { now: 51, max: 60, temp: 5 });
  assert.strictEqual(v.tiles[0].hurt, 15);
  // The Ogre's numbers are hidden: neither they nor how hurt it is are handed on, in any shape.
  assert.deepStrictEqual([v.tiles[1].hp, v.tiles[1].hurt, v.tiles[1].down], [null, null, false]);
  assert.ok(!JSON.stringify(v).includes('Spy') && !JSON.stringify(v).includes('50'));
  assert.strictEqual(v.tiles[3].hp, null, 'a token with no Stat Bubbles has no health');
});

test('strip: a GM sees hidden tokens, marked, and every number', () => {
  const v = ST.view(room(), true);
  assert.deepStrictEqual(v.tiles.map((t) => [t.name, t.hidden, t.hurt]), [['Kim', false, 15], ['Ogre', false, 60], ['Wolf', false, 35], ['Spy', true, 0], ['The Red Bandit', false, null]]);
});

test('strip: down, dead, and the dead one whose turn it is', () => {
  const down = ST.view([token('a', 'Kim', { [L]: { key: 'pc:k' }, [B]: hp(-3, 60), [I]: init(9) })], false).tiles[0];
  assert.deepStrictEqual([down.down, down.dead, down.hurt], [true, false, 100]);
  const cover = Object.assign(token('c', 'Dead'), { type: 'PATH', metadata: { 'com.pf2e-gm-aid/mark': { token: 'a', kind: 'dead' } } });
  assert.deepStrictEqual(ST.view([token('a', 'Kim', { [L]: { key: 'pc:k' }, [I]: init(9) }), cover], false).defeated, ['Kim'], 'the GM Aid\'s cover says so for a PC');
  const active = ST.view([token('a', 'Ogre', { [L]: { key: 'c:k' }, [T]: foe({ conditions: [{ key: 'dead' }] }), [I]: init(9, true) })], false);
  assert.deepStrictEqual([active.tiles.length, active.defeated.length, active.tiles[0].dead], [1, 0, true]);
});

test('strip: with no GM Aid it still has the order; before the first turn nobody has acted; odd data does no harm', () => {
  const plain = ST.view([token('a', 'A', { [I]: init(3) }), token('b', 'B', { [I]: init(17), [B]: hp(4, 8) })], false);
  assert.deepStrictEqual(plain.tiles.map((t) => [t.name, t.side, t.acted, t.hurt]), [['B', 'other', false, 50], ['A', 'other', false, null]]);
  assert.strictEqual(plain.round, null);
  const odd = ST.view([null, {}, token('x', '', { [I]: { count: 'soon' }, [B]: 'no', [L]: 5, [T]: [] }, { image: { url: 'javascript:alert(1)' }, text: null }), token('y', 'Y', { [I]: init(2), [B]: hp('7', 0) })].filter(Boolean), false);
  assert.deepStrictEqual(odd.tiles.map((t) => [t.name, t.init, t.url === null, t.hp]), [['Y', 2, false, null], ['Unnamed', null, true, null]]);
  assert.deepStrictEqual(ST.view(undefined, false), { round: null, tiles: [], defeated: [] });
});

test('strip: settings are put right, whatever was saved', () => {
  assert.deepStrictEqual(ST.prefsOf(null), { v: 2, on: true, size: 64, top: 0, health: 'fill', names: true, mapNames: true, keys: true, folded: false, asPlayer: false });
  assert.deepStrictEqual(ST.prefsOf({ on: false, size: 9999, top: -5, health: 'both', folded: 'yes', asPlayer: true }), { v: 2, on: false, size: 110, top: 0, health: 'fill', names: true, mapNames: true, keys: true, folded: false, asPlayer: true });
  assert.strictEqual(ST.prefsOf({ health: 'bar' }).health, 'bar');
  assert.deepStrictEqual([ST.prefsOf({ names: false }).names, ST.prefsOf({ mapNames: false }).mapNames, ST.prefsOf({ keys: false }).keys], [false, false, false]);
  // The first version saved where it began (56) along with anything else that was set: that is no choice.
  assert.deepStrictEqual([ST.prefsOf({ size: 80, top: 56 }).top, ST.prefsOf({ top: 100 }).top, ST.prefsOf({ v: 2, top: 56 }).top], [0, 100, 56]);
});

test('strip: every side the GM Aid tells has its symbol and colour, for the folded strip', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), html = read('strip.html'), css = read('strip.css'), js = read('strip.js');
  const named = Object.keys(new Function('return ' + /const SIDES = (\{[^}]*\})/.exec(js)[1])());
  const sides = ['enemy', 'ally', 'neutral'].map((stance) => token('a', 'A', { [L]: { key: 'c:a' }, [T]: foe({ stance }), [I]: init(1) })).concat(token('a', 'A', { [L]: { key: 'pc:a' }, [I]: init(1) })).map((i) => ST.view([i], true).tiles[0].side);
  assert.deepStrictEqual(sides.slice().sort(), named.sort());
  for (const s of sides) assert.ok(html.includes('<symbol id="side-' + s + '"') && css.includes('.s-' + s + ' {'), s);
});

test('strip: the panel is as wide as its portraits, which shrink before the row scrolls', () => {
  const many = (n) => ({ tiles: Array.from({ length: n }, (_, i) => ({ active: i === 0 })), defeated: [], round: 1 });
  const p = ST.prefsOf(null), few = ST.layout(many(4), p, 1600), lots = ST.layout(many(18), p, 1600), crowd = ST.layout(many(50), p, 1600);
  assert.strictEqual(few.tile, 64);
  assert.ok(few.width < 500 && few.height < 150, JSON.stringify(few));
  assert.ok(lots.tile < 64 && lots.tile > 34 && lots.width <= 1280);
  assert.deepStrictEqual([crowd.tile, crowd.width], [34, 1280], 'small as they go, and the row scrolls');
  // With no round to say there is no empty patch that takes the map's clicks; one portrait still has room for its name.
  assert.strictEqual(few.width - ST.layout(Object.assign(many(4), { round: null }), p, 1600).width, 52);
  assert.strictEqual(ST.layout(Object.assign(many(1), { round: null }), p, 1600).width, 200);
  const folded = ST.layout(many(18), ST.prefsOf({ folded: true }), 1600);
  assert.ok(folded.width <= 240 && folded.height <= 32);
  assert.ok(ST.layout(many(4), p, 0).width > 0, 'a width Owlbear never told');
});

test('strip: names under the portraits have room for two lines, and the number at the end is kept apart', () => {
  const many = (n) => ({ tiles: Array.from({ length: n }, (_, i) => ({ active: i === 0 })), defeated: [], round: 1 });
  const on = ST.prefsOf(null), off = ST.prefsOf({ names: false }), high = (n, p) => ST.layout(many(n), p, 1600).height;
  // Usual portraits have the room already, beside the foot of the one whose turn it is. Small ones get a little more.
  assert.strictEqual(high(4, on), high(4, off));
  assert.ok(high(50, on) > high(50, off) && high(50, on) - high(50, off) < 12);
  assert.strictEqual(ST.layout(many(50), on, 1600).width, ST.layout(many(50), off, 1600).width);
  for (const size of [40, 64, 110]) {
    const l = ST.layout(many(2), ST.prefsOf({ size }), 1600), font = Math.min(13, Math.max(10, l.tile * 0.17));
    const foot = 8 + l.tile * 1.17 + 2 + font * 1.15 * 2 + 1;
    assert.ok(foot <= l.height - 25, size + ': over the name and Hit Points at the foot');
  }
  // A name makes way for the box at the foot only during its token's turn: strip.js doesn't take the mark off afterwards.
  const css = fs.readFileSync(path.join(__dirname, '../strip.css'), 'utf8');
  assert.deepStrictEqual(css.match(/^.*\.aside \{/gm), ['.active .cap.aside {']);
  const tails = (...names) => ST.view(names.map((n, i) => token('t' + i, n, { [I]: init(20 - i) })), true).tiles.map((t) => t.tail);
  assert.deepStrictEqual(tails('Goblin Warrior 2', 'Skeleton Guard 12', 'Guard B', 'Ogre #3', 'Kim', 'Tamsin Underhill', '7'), ['2', '12', 'B', '#3', '', '', '']);
});

/* A stand-in Owlbear for the background page of one person's strip. people: everybody in the room (table), who see the same tokens
 * and hear each other's broadcasts, with the sender's connection as Owlbear gives it. */
function fakeRoom(items, role, who) {
  const calls = [];
  const r = { calls, who: Object.assign({ id: 'me', connectionId: 'c-me', role, name: 'Alex' }, who), heard: {}, out: [], items, ready: true, width: 1600, refuse: '', changed: null, readied: null, room: {}, can: ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY'], writes: [], went: null, local: [], buttons: new Map(), notices: [] };
  const note = (what) => async (...a) => { if (r.refuse) throw new Error(r.refuse); calls.push([what, ...a]); };
  r.obr = {
    player: { getRole: async () => { if (!role) throw new Error('late'); return role; }, getId: async () => r.who.id, onChange: (fn) => { r.picks = (selection) => fn(Object.assign({ selection }, r.who)); } },
    local: { getAll: async () => r.local, add: async (list) => { r.local = r.local.concat(list); }, remove: async (ids) => { r.local = r.local.filter((i) => !ids.includes(i.id)); } },
    broadcast: { on: (channel, fn) => { r.heard[channel] = fn; }, send: async (channel, data, to) => { if (r.refuse) throw new Error(r.refuse); r.out.push([channel, data, to]); if (to === 'LOCAL') { if (r.app) r.app(channel, data); return; } for (const o of r.people) if (o !== r && o.heard[channel]) o.heard[channel]({ data: JSON.parse(JSON.stringify(data)), connectionId: r.who.connectionId }); } },
    party: { getPlayers: async () => r.people.filter((o) => o !== r).map((o) => o.who) },
    room: { getMetadata: async () => r.room, setMetadata: async (u) => { if (r.refuse) throw new Error(r.refuse); r.room = Object.assign({}, r.room, u); r.roomed(r.room); }, onMetadataChange: (fn) => { r.roomed = fn; },
      getPermissions: async () => r.can, onPermissionsChange: (fn) => { r.canned = fn; } },
    items: { getAll: async () => r.items, get: async (ids) => r.items.filter((i) => ids.includes(i.id)), getBounds: async () => ({ min: { x: 100, y: 200 }, max: { x: 300, y: 400 } }), onChange: (fn) => { r.changed = fn; },
      update: async (updates) => { if (r.refuse) throw new Error(r.refuse); r.writes.push(updates); r.set(r.items.map((i) => Object.assign({}, i, updates.find((u) => u.id === i.id)))); } },
    scene: { isReady: async () => r.ready, onReadyChange: (fn) => { r.readied = fn; } },
    popover: { open: note('open'), close: note('close') },
    tool: { createAction: async (a) => { if (r.refuse || r.noKeys) throw new Error(r.refuse || r.noKeys); r.buttons.set(a.id, a); }, removeAction: async (id) => { r.buttons.delete(id); }, onAction: (fn) => { r.press = fn; } },
    notify: async (text) => { r.notices.push(text); },
    viewport: { getWidth: async () => r.width, getHeight: async () => 900, getScale: async () => 0.5, animateTo: async (t) => { r.went = t; } }
  };
  r.people = [r];
  r.set = (list) => { for (const o of r.people) { o.items = list; if (o.changed) o.changed(list); } };
  r.take = () => calls.splice(0).map((c) => c[0]);
  return r;
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms || 5));
/* t: the test, which stops the strip when it ends: a failed one must not leave its timers running. */
function run(t, r, prefs, more) {
  const sent = [], said = [], p = prefs || {};
  const s = ST.start(Object.assign({ obr: r.obr, url: 'https://x.example/strip.html', asksUrl: 'https://x.example/asks.html', readPrefs: () => p, send: (m) => sent.push(m), say: (m) => said.push(m.text), resizeMs: 10, retryMs: 10, askMs: 30, stepMs: 30, heldMs: 0 }, more));
  t.after(() => s.stop());
  return { s, sent, said, p, last: () => sent[sent.length - 1] };
}

test('strip: the panel opens in the middle of the top once there is a turn order, and closes when it is over', async (t) => {
  const r = fakeRoom([token('idle', 'Barrel')], 'PLAYER'), { s, last } = run(t, r);
  await s.started;
  assert.deepStrictEqual(r.take(), [], 'nobody in the order: no panel');
  r.set(room());
  await wait();
  const o = r.calls[0][1];
  assert.deepStrictEqual(r.take(), ['open']);
  assert.deepStrictEqual([o.id, o.anchorPosition, o.disableClickAway, o.hidePaper, o.width], [ST.POPOVER, { left: 800, top: 0 }, true, true, last().look.width]);
  assert.strictEqual(last().gm, false);
  r.set(room().map((i) => { const m = Object.assign({}, i.metadata); delete m[I]; return Object.assign({}, i, { metadata: m }); }));
  await wait();
  assert.deepStrictEqual(r.take(), ['close']);
  await s.stop();
});

test('strip: a token only moved, or the next turn, leaves the panel where it is; more in the order makes it wider', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, sent } = run(t, r);
  await s.started;
  r.take();
  const n = sent.length;
  r.set(room().map((i) => Object.assign({}, i, { position: { x: 500, y: 90 } })));
  await wait();
  assert.deepStrictEqual([r.take(), sent.length], [[], n]);
  const wide = sent[n - 1].look.width;
  r.set(room().map((i) => (i.metadata[I] ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: init(i.metadata[I].count, i.id === 'wolf') }) }) : i)));
  await wait();
  assert.deepStrictEqual([r.take(), sent.length], [[], n + 1]);
  r.set(room().concat(token('late', 'Latecomer', { [I]: init(1) })));
  await wait();
  assert.ok(r.calls[0][1].width > wide && r.calls[0][1].anchorPosition.left === 800);
  assert.deepStrictEqual([r.take(), sent.length], [['open'], n + 2]);
  await s.stop();
  assert.deepStrictEqual(r.take(), ['close']);
});

test('strip: settings, a resized window, and a map closed and opened', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, p, last } = run(t, r);
  await s.started;
  assert.ok(last().gm && last().view.tiles.some((t) => t.name === 'Spy'));
  r.take();
  p.asPlayer = true; await s.settings();
  assert.ok(!last().gm && !JSON.stringify(last()).includes('Spy'), 'a GM can look at it as the players do');
  r.take();
  p.top = 120; await s.settings();
  assert.deepStrictEqual(r.calls[0][1].anchorPosition, { left: 800, top: 120 });
  assert.deepStrictEqual(r.take(), ['open']);
  p.folded = true; await s.settings();
  assert.deepStrictEqual([r.calls[0][1].height, r.take()], [32, ['open']]);
  p.on = false; await s.settings();
  assert.deepStrictEqual(r.take(), ['close']);
  p.on = true; await s.settings(); r.take();
  r.width = 1000; await wait(40);
  assert.strictEqual(r.calls[0][1].anchorPosition.left, 500);
  r.take();
  r.readied(false); await wait();
  assert.deepStrictEqual([r.take(), last().view.tiles.length], [['close'], 0]);
  r.readied(true); await wait();
  assert.deepStrictEqual(r.take(), ['open']);
  await s.stop();
});

test('strip: a token picked on the map lights up its portrait, if it has one', async (t) => {
  const r = fakeRoom(room(), 'PLAYER'), { s, sent, last } = run(t, r);
  await s.started;
  assert.deepStrictEqual(last().picked, []);
  r.take();
  r.picks(['wolf']);
  assert.deepStrictEqual(last().picked, ['wolf']);
  const n = sent.length;
  r.picks(['wolf']);
  assert.strictEqual(sent.length, n, 'said once');
  r.picks(['spy', 'nobody', 'ogre']);
  assert.deepStrictEqual(last().picked, ['ogre'], 'a player isn\'t told of a hidden one');
  r.picks(undefined);
  assert.deepStrictEqual(last().picked, []);
  await wait();
  assert.deepStrictEqual(r.take(), [], 'the panel stays as it is');
});

test('strip: the portraits\' names are under their tokens on this screen, never one a player can\'t see', async (t) => {
  const words = (r) => r.local.filter((i) => i.type === 'TEXT').map((i) => i.text.plainText).sort(), all = (r) => JSON.stringify(r.local);
  const gm = fakeRoom(room(), 'GM'), g = run(t, gm), alex = fakeRoom(room(), 'PLAYER'), a = run(t, alex);
  await g.s.started; await a.s.started; await wait();
  assert.deepStrictEqual([words(gm), words(alex)], [['Kim', 'Ogre', 'Spy', 'Wolf'], ['Kim', 'Ogre', 'Wolf']], 'the bandit has a label of its own');
  assert.ok(!all(alex).includes('Spy') && !all(alex).includes('spy'));
  assert.deepStrictEqual([gm.writes, alex.writes], [[], []], 'nothing on the shared map');
  g.p.asPlayer = true; await g.s.settings(); await wait();
  assert.ok(!all(gm).includes('Spy'));
  g.p.folded = true; await g.s.settings(); await wait();
  assert.strictEqual(words(gm).length, 3, 'folded away, the map keeps them');
  for (const off of [{ mapNames: false }, { mapNames: true, on: false }]) { Object.assign(g.p, off); await g.s.settings(); await wait(); assert.deepStrictEqual(words(gm), []); g.p.on = true; g.p.mapNames = true; await g.s.settings(); await wait(); }
  assert.strictEqual(words(gm).length, 3);
  await g.s.stop();
  assert.deepStrictEqual(gm.local, []);
});

test('strip: Owlbear refusing is said, and tried again; not knowing the role shows a player\'s view', async (t) => {
  const r = fakeRoom(room(), null);
  r.refuse = 'Too many requests';
  const { s, last } = run(t, r);
  await s.started;
  assert.strictEqual(last().error, 'Too many requests');
  assert.strictEqual(last().gm, false);
  r.refuse = '';
  await wait(40);
  assert.deepStrictEqual([r.take(), last().error], [['open'], '']);
  await s.stop();
});

/* ----- changing things ----- */
const bub = (r) => { const b = r.update.metadata[B]; return [b.health, b['max health'], b['temporary health']]; };
const kim = (hpNow, extra) => token('kim', 'Kim', { [L]: { key: 'pc:k' }, [B]: Object.assign({ 'armor class': 22, group: 1 }, hpNow), other: 7 }, extra);

test('strip: Hit Points as they are typed', () => {
  assert.deepStrictEqual(['-7', ' + 5', '30', '=30', 't5', '5 temp', '20/60', '\u22127'].map(ST.parseHp), [{ kind: 'damage', n: 7 }, { kind: 'heal', n: 5 }, { kind: 'set', n: 30 }, { kind: 'set', n: 30 },
    { kind: 'temp', n: 5 }, { kind: 'temp', n: 5 }, { kind: 'both', n: 20, max: 60 }, { kind: 'damage', n: 7 }]);
  assert.deepStrictEqual(['', 'x', '5-3', '--2', '1.5', '20/0', null, '999999'].map(ST.parseHp), Array(8).fill(null));
  const k = () => kim(hp(40, 60, { 'temporary health': 5 }));
  assert.deepStrictEqual(['-7', '-3', '-99', '+5', '+50', '30', '90', 't9', 't0', '20/80'].map((x) => bub(ST.changeHp(k(), x)).join()),
    ['38,60,0', '40,60,2', '0,60,0', '45,60,5', '60,60,5', '30,60,5', '60,60,5', '40,60,9', '40,60,0', '20,80,5']);
  assert.deepStrictEqual([ST.changeHp(k(), 't3'), ST.changeHp(k(), '40')], [{}, {}], 'nothing to change');
  const m = ST.changeHp(k(), '-7').update;
  assert.deepStrictEqual([m.id, m.type, m.metadata.other, m.metadata[L], m.metadata[B]['armor class'], m.metadata[B].group], ['kim', 'IMAGE', 7, { key: 'pc:k' }, 22, 1], 'the rest of the token is kept');
  assert.ok(ST.changeHp(k(), 'ten').error);
  // A token with none yet
  const bare = token('b', 'Bandit');
  assert.deepStrictEqual([bub(ST.changeHp(bare, '30')), bub(ST.changeHp(bare, '20/60'))], [[30, 30, 0], [20, 60, 0]]);
  assert.match(ST.changeHp(bare, '-5').error, /maximum first/);
});

test('strip: a new name goes on the label, and on the token itself but for a labelled PC', () => {
  const label = (text) => ({ text: { plainText: text, richText: [], type: 'PLAIN', style: { fontSize: 24 } } });
  assert.deepStrictEqual(ST.changeName(token('a', 'Ogre'), '  Big   Ogre ').update, { id: 'a', type: 'IMAGE', name: 'Big Ogre' });
  const both = ST.changeName(token('a', 'ogre-3.png', { [L]: { key: 'c:o' } }, label('Ogre')), 'Big Ogre').update;
  assert.deepStrictEqual([both.name, both.text.plainText, both.text.style.fontSize, both.text.richText[0].children[0].text], ['Big Ogre', 'Big Ogre', 24, 'Big Ogre']);
  const pc = ST.changeName(token('a', 'Kim', { [L]: { key: 'pc:k' } }, label('Kim')), 'Kim the Bold').update;
  assert.deepStrictEqual([pc.name, pc.text.plainText], [undefined, 'Kim the Bold']);
  assert.deepStrictEqual(ST.changeName(token('a', 'Ogre'), 'Ogre'), {});
  assert.ok(ST.changeName(token('a', 'Ogre'), '   ').error);
});

test('strip: initiative set and taken away; the turn goes on to the next one', () => {
  const list = room(), ogre = list.find((i) => i.id === 'ogre'), wolf = list.find((i) => i.id === 'wolf');
  assert.deepStrictEqual(ST.changeInit(ogre, ' 9,5 ').update.metadata[I], { count: '9.5', active: true });
  assert.deepStrictEqual(ST.changeInit(wolf, '-2').update.metadata[I], { count: '-2', active: false });
  assert.deepStrictEqual(ST.changeInit(wolf, '15'), {});
  assert.ok(ST.changeInit(wolf, 'soon').error && ST.changeInit(wolf, '').error);
  const gone = ST.dropInit(list, ogre).updates;
  assert.deepStrictEqual([gone.length, gone[0].id, I in gone[0].metadata, gone[0].metadata[L].key, gone[1].id, gone[1].metadata[I]], [2, 'ogre', false, 'c:o', 'wolf', { count: '15', active: true }]);
  assert.strictEqual(ST.dropInit(list, wolf).updates.length, 1, 'not its turn: only itself');
});

test('strip: who may change what', () => {
  const list = room(), by = (id) => list.find((i) => i.id === id), open = { id: 'me', can: ['CHARACTER_UPDATE'] }, owner = { id: 'me', can: ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY'] };
  const may = (who, ids) => (ids || ['kim', 'ogre', 'wolf', 'hand']).map((id) => ST.mayEdit(by(id), who));
  assert.deepStrictEqual(may({ gm: true }), [true, true, true, true]);
  assert.deepStrictEqual(may(open), [true, false, false, true], 'a player: no GM Aid creature');
  assert.deepStrictEqual(may(owner), [false, false, false, false]);
  assert.deepStrictEqual(may({ id: 'me', can: [] }), [false, false, false, false]);
  by('kim').createdUserId = 'me'; by('wolf').createdUserId = 'me';
  assert.deepStrictEqual(may(owner), [true, false, true, false], 'their own, a creature too');
  by('hand').metadata[B] = hp(3, 9, { hide: true });
  assert.strictEqual(ST.mayEdit(by('hand'), open), false, 'hidden Hit Points');
  assert.deepStrictEqual(ST.view(list, false, { who: owner }).tiles.map((t) => t.edit), [true, false, true, false]);
  assert.deepStrictEqual(ST.view(list, true).tiles.map((t) => t.edit), Array(5).fill(false), 'nobody said who: nothing');
});

test('strip: a health bar without numbers, where the GM hides them', () => {
  const list = room(), look = (gm, bars) => { const t = ST.view(list, gm, { bars }).tiles.find((x) => x.id === 'ogre'); return [t.hp, t.hurt]; };
  assert.deepStrictEqual(look(false, false), [null, null]);
  assert.deepStrictEqual(look(false, true), [null, 60]);
  assert.deepStrictEqual(look(true, true), [{ now: 20, max: 50, temp: 0 }, 60]);
  const rough = (now, max) => { list.find((i) => i.id === 'ogre').metadata[B] = hp(now, max, { hide: true }); return ST.view(list, false, { bars: true }).tiles.find((x) => x.id === 'ogre').hurt; };
  assert.deepStrictEqual([rough(50, 50), rough(49, 50), rough(33, 50), rough(1, 50), rough(0, 50)], [0, 5, 35, 95, 100], 'about how much, so the total can\'t be worked out');
  assert.deepStrictEqual([ST.roomOf(null), ST.roomOf({ [ST.ROOM]: { bars: true } }), ST.roomOf({ [ST.ROOM]: 'x' })], [{ bars: false }, { bars: true }, { bars: false }]);
});

test('strip: changes from the panel are written; going to a token puts it in the middle', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, said, last } = run(t, r);
  await s.started;
  assert.deepStrictEqual(await s.act({ act: 'hp', id: 'kim', value: '-10' }), { ok: true });
  assert.deepStrictEqual(last().view.tiles[0].hp, { now: 46, max: 60, temp: 0 });
  await s.act({ act: 'name', id: 'hand', value: 'Blue Bandit' });
  await s.act({ act: 'init', id: 'hand', value: '30' });
  await wait();
  assert.deepStrictEqual([last().view.tiles[0].name, last().view.tiles[0].init], ['Blue Bandit', 30]);
  await s.act({ act: 'drop', id: 'ogre' });
  await wait();
  assert.deepStrictEqual(last().view.tiles.map((x) => [x.name, x.active]), [['Blue Bandit', false], ['Kim', false], ['Wolf', true], ['Spy', false]]);
  assert.strictEqual(r.writes.length, 4);
  await s.act({ act: 'go', id: 'kim' });
  assert.deepStrictEqual(r.went, { scale: 0.5, position: { x: 700, y: 300 } });
  assert.deepStrictEqual(said, []);
  await s.act({ act: 'hp', id: 'kim', value: 'lots' });
  await s.act({ act: 'hp', id: 'nobody', value: '3' });
  r.refuse = 'Not allowed';
  await s.act({ act: 'hp', id: 'kim', value: '3' });
  assert.deepStrictEqual([said.length, /Type -7/.test(said[0]), /any more/.test(said[1]), /Not allowed/.test(said[2]), r.writes.length], [3, true, true, true, 4]);
});

test('strip: a player asks only for what they may, whatever a page asks, and writes nothing', async (t) => {
  const list = room();
  list[0].createdUserId = 'me';
  const r = fakeRoom(list, 'PLAYER'), { s, said, last } = run(t, r);
  await s.started;
  assert.deepStrictEqual(last().view.tiles.map((x) => x.edit), [true, false, false, false]);
  assert.strictEqual((await s.act({ act: 'hp', id: 'kim', value: '-1' })).ok, true);
  assert.strictEqual((await s.act({ act: 'hp', id: 'ogre', value: '0' })).ok, false);
  assert.strictEqual((await s.act({ act: 'go', id: 'spy' })).ok, false, 'a token they can\'t see');
  assert.strictEqual((await s.act({ act: 'hp', id: 'kim', value: 'lots' })).ok, false);
  assert.strictEqual((await s.act({ act: 'explode', id: 'kim', value: '1' })).ok, false);
  assert.deepStrictEqual([r.writes.length, r.went, said.length, r.out.map((o) => [o[0], o[1].act, o[1].token, o[1].value, o[2]])], [0, null, 4, [[ST.ASK, 'hp', 'kim', '-1', 'REMOTE']]]);
  assert.deepStrictEqual(await s.decide({ id: r.out[0][1].id, yes: true }), { ok: false }, 'nor say yes to it themselves');
  assert.deepStrictEqual(await s.table({ bars: true }), { ok: false });
  r.canned(['CHARACTER_UPDATE']); await wait();
  assert.deepStrictEqual(last().view.tiles.map((x) => x.edit), [true, false, false, true]);
});

test('strip: the GM Aid putting something back is said; anybody else\'s change, or a token that isn\'t its, is not', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, said } = run(t, r), before = r.items;
  await s.started;
  await s.act({ act: 'init', id: 'kim', value: '3' });
  r.set(r.items.map((i) => Object.assign({}, i, { position: { x: 9, y: 9 } })));
  assert.deepStrictEqual(said, []);
  r.set(before);
  assert.deepStrictEqual(said, ['The GM Aid put its initiative back. Change it there.']);
  r.set(before);
  await s.act({ act: 'hp', id: 'kim', value: '20/90' });
  r.set(r.items.map((i) => (i.id === 'kim' ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [B]: hp(20, 60, { 'temporary health': 5 }) }) }) : i)));
  assert.strictEqual(said[1], 'The GM Aid put its maximum Hit Points back. Change it there.');
  await s.act({ act: 'init', id: 'hand', value: '3' });
  r.set(before);
  assert.strictEqual(said.length, 2);
});

/* ----- a player asks, the GM answers ----- */
/* Several people in one room, each with a strip: people is { name: [role, player id] }. Kim is Alex's token, Wolf is Sam's. */
async function atTable(t, people, prefs) {
  const items = room(), out = {}, rooms = [];
  items[0].createdUserId = 'alex'; items[2].createdUserId = 'sam';
  for (const [name, [role, id]] of Object.entries(people)) { const r = fakeRoom(items, role, { id, connectionId: 'c-' + name, name }); rooms.push(r); out[name] = r; }
  for (const r of rooms) r.people = rooms;
  for (const [name, r] of Object.entries(out)) { Object.assign(r, run(t, r, name === 'gm' ? prefs : {})); await r.s.started; }
  await wait();
  for (const r of rooms) { r.out.length = 0; r.take(); }
  out.hpOf = (id) => { const b = rooms[0].items.find((i) => i.id === id).metadata[B]; return [b.health, b['max health'], b['temporary health'] || 0].join(); };
  return out;
}
const GM = ['GM', 'gm-1'], ALEX = ['PLAYER', 'alex'], SAM = ['PLAYER', 'sam'];

test('strip: a player\'s change is asked of the GM and counts once applied; the GM\'s own counts at once', async (t) => {
  const { gm, alex, sam, hpOf } = await atTable(t, { gm: GM, alex: ALEX, sam: SAM });
  await gm.s.act({ act: 'hp', id: 'wolf', value: '-5' });
  assert.deepStrictEqual([hpOf('wolf'), gm.out, gm.last().asks], ['15,31,0', [], []], 'nobody is asked');
  assert.deepStrictEqual(await alex.s.act({ act: 'hp', id: 'kim', value: ' - 10' }), { ok: true });
  await wait();
  assert.strictEqual(hpOf('kim'), '51,60,5', 'nothing is changed yet');
  assert.deepStrictEqual(gm.last().asks.map((a) => [a.by, a.name, a.text, a.error]), [['alex', 'Kim', 'Hit Points 51/60 +5 \u2192 46/60 (-10)', '']]);
  assert.deepStrictEqual([alex.last().waiting, alex.last().asks, alex.said], [{ kim: '-10' }, [], ['Asked the GM: -10 for Kim.']]);
  assert.deepStrictEqual([sam.last().waiting, sam.last().asks, sam.said], [{}, [], []], 'the others hear nothing of it');
  // Its panel is under the strip.
  const [, box] = gm.calls[0], strip = gm.last().look;
  assert.deepStrictEqual([box.id, box.url, box.anchorPosition, box.height], [ST.ASKS, 'https://x.example/asks.html', { left: 800, top: strip.height + 6 }, ST.asksLayout(1, 1600).height]);
  assert.deepStrictEqual([gm.take(), alex.take()], [['open'], []]);
  // The GM heals Kim first: what was asked for counts from there.
  await gm.s.act({ act: 'hp', id: 'kim', value: '60' });
  await wait();
  assert.strictEqual(gm.last().asks[0].text, 'Hit Points 60/60 +5 \u2192 55/60 (-10)');
  assert.deepStrictEqual(await gm.s.decide({ id: gm.last().asks[0].id, yes: true }), { ok: true });
  await wait();
  assert.deepStrictEqual([hpOf('kim'), gm.last().asks, alex.last().waiting, alex.said[1]], ['55,60,0', [], {}, 'The GM applied it: -10 for Kim.']);
  assert.deepStrictEqual([gm.take(), alex.writes.length], [['close'], 0]);
});

test('strip: the GM says no; damage adds up, a second initiative takes the first one\'s place', async (t) => {
  const { gm, alex, hpOf } = await atTable(t, { gm: GM, alex: ALEX });
  for (const [act, value] of [['hp', '-3'], ['init', '30'], ['hp', '-4'], ['init', '12'], ['name', 'Kim  the Bold'], ['drop']]) await alex.s.act({ act, id: 'kim', value });
  await wait();
  assert.deepStrictEqual(gm.last().asks.map((a) => a.text), ['Hit Points 51/60 +5 \u2192 51/60 +2 (-3)', 'Hit Points 51/60 +5 \u2192 51/60 +1 (-4)', 'initiative 24 \u2192 12', 'the name "Kim the Bold"', 'out of initiative (now 24)']);
  assert.strictEqual(alex.last().waiting.kim, '-3, -4, initiative 12, the name "Kim the Bold", out of initiative');
  const [a, b, c, d, e] = gm.last().asks.map((x) => x.id);
  assert.deepStrictEqual([(await gm.s.decide({ id: a, yes: false })).ok, (await gm.s.decide({ id: a, yes: true })).ok, (await gm.s.decide({ id: b })).ok], [false, false, false]);
  await wait();
  assert.deepStrictEqual([hpOf('kim'), gm.writes.length, alex.said.slice(-2)], ['51,60,5', 0, ['The GM said no: -3 for Kim.', 'The GM said no: -4 for Kim.']]);
  await gm.s.decide({ id: c, yes: true }); await gm.s.decide({ id: d, yes: true });
  await wait();
  assert.deepStrictEqual(alex.last().view.tiles.filter((x) => x.id === 'kim').map((x) => [x.name, x.init]), [['Kim the Bold', 12]]);
  await gm.s.decide({ id: e, yes: true });
  await wait();
  assert.ok(!alex.last().view.tiles.some((x) => x.id === 'kim') && !gm.last().asks.length);
});

test('strip: with no GM\'s strip there, the player is told and nothing waits', async (t) => {
  const { alex, hpOf } = await atTable(t, { alex: ALEX, sam: SAM });
  await alex.s.act({ act: 'hp', id: 'kim', value: '-10' });
  assert.deepStrictEqual(alex.last().waiting, { kim: '-10' });
  await wait(60);
  assert.deepStrictEqual([alex.last().waiting, alex.said, hpOf('kim')], [{}, ['No GM with the strip is here to ask, so nothing was changed.'], '51,60,5']);
  alex.refuse = 'Too many requests';
  assert.strictEqual((await alex.s.act({ act: 'hp', id: 'kim', value: '-10' })).ok, false);
  assert.match(alex.said[1], /Too many requests/);
  assert.deepStrictEqual(alex.last().waiting, {});
});

test('strip: who asks and who answers is what Owlbear says, not the message', async (t) => {
  const { gm, alex, sam, hpOf } = await atTable(t, { gm: GM, alex: ALEX, sam: SAM });
  const ask = (more) => Object.assign({ v: 1, id: 'x1', act: 'hp', token: 'kim', value: '-50' }, more);
  // Sam asks for Alex's token, for one with hidden numbers, for one they can't see, and for the map's own.
  for (const token of ['kim', 'ogre', 'spy', 'map', 'nobody']) await sam.obr.broadcast.send(ST.ASK, ask({ token, player: 'alex', role: 'GM' }));
  gm.heard[ST.ASK]({ data: ask(), connectionId: 'c-stranger' });
  for (const odd of [null, 'x', {}, ask({ v: 2 }), ask({ act: 'go' }), ask({ id: 7 }), ask({ id: 'x'.repeat(200) })]) await alex.obr.broadcast.send(ST.ASK, odd);
  await alex.obr.broadcast.send(ST.ASK, ask({ value: { toString: 1 } }));
  await wait();
  assert.deepStrictEqual([gm.last().asks, gm.out.filter((o) => o[1].ok === false).length, gm.out.some((o) => o[1].got)], [[], 6, false]);
  // Alex asks for Kim. Sam can't say yes for the GM.
  await alex.s.act({ act: 'hp', id: 'kim', value: '-10' });
  await wait();
  const id = gm.last().asks[0].id;
  await sam.obr.broadcast.send(ST.ANSWER, { v: 1, id, ok: true });
  await wait();
  assert.deepStrictEqual([alex.last().waiting, gm.last().asks.length, hpOf('kim')], [{ kim: '-10' }, 1, '51,60,5']);
  // Nor take a request's place with one of their own of the same id.
  gm.out.length = 0;
  await sam.obr.broadcast.send(ST.ASK, ask({ id, token: 'wolf', value: '0' }));
  await wait();
  assert.deepStrictEqual([gm.last().asks.map((a) => [a.by, a.name]), gm.out], [[['alex', 'Kim']], []]);
});

test('strip: a GM who reloads gets what was asked again, once; Owlbear refusing keeps it', async (t) => {
  const { gm, alex, hpOf } = await atTable(t, { gm: GM, alex: ALEX });
  await alex.s.act({ act: 'hp', id: 'kim', value: '-10' });
  await wait();
  await gm.s.stop();
  const anew = run(t, gm, { on: false });
  await anew.s.started;
  await wait();
  assert.deepStrictEqual([anew.last().asks.length, alex.said.length], [1, 1]);
  await gm.obr.broadcast.send(ST.ANSWER, { v: 1, hello: true });
  await wait();
  assert.strictEqual(anew.last().asks.length, 1);
  // With the strip switched off what is asked is still shown, at the top.
  assert.deepStrictEqual([gm.calls.filter((c) => c[0] === 'open').pop()[1].id, gm.calls.filter((c) => c[0] === 'open').pop()[1].anchorPosition.top], [ST.ASKS, 0]);
  gm.refuse = 'Too many requests';
  assert.strictEqual((await anew.s.decide({ id: anew.last().asks[0].id, yes: true })).ok, false);
  assert.match(anew.last().asks[0].error, /Too many requests/);
  assert.deepStrictEqual(alex.last().waiting, { kim: '-10' });
  gm.refuse = '';
  await anew.s.decide({ id: anew.last().asks[0].id, yes: true });
  await wait();
  assert.deepStrictEqual([hpOf('kim'), alex.last().waiting], ['46,60,0', {}]);
});

test('strip: two GMs: one answers and it goes from the other\'s screen; a token that leaves, or a map that closes, takes its requests along', async (t) => {
  const { gm, co, alex } = await atTable(t, { gm: GM, co: ['GM', 'gm-2'], alex: ALEX });
  await alex.s.act({ act: 'drop', id: 'kim' });
  await wait();
  assert.deepStrictEqual([gm.last().asks.length, co.last().asks.length], [1, 1]);
  await gm.s.decide({ id: gm.last().asks[0].id, yes: true });
  await wait();
  assert.deepStrictEqual([gm.last().asks, co.last().asks, alex.said], [[], [], ['Asked the GM: out of initiative for Kim.', 'The GM applied it: out of initiative for Kim.']]);
  await gm.set(room().map((i) => Object.assign(i, i.id === 'kim' ? { createdUserId: 'alex' } : {})));
  await alex.s.act({ act: 'hp', id: 'kim', value: '-1' });
  await wait();
  gm.set(gm.items.filter((i) => i.id !== 'kim'));
  await wait();
  assert.deepStrictEqual([gm.last().asks, alex.last().waiting, alex.said[3]], [[], {}, 'The GM said no: -1 for Kim. It isn\'t in the turn order any more.']);
  gm.set(room().map((i) => Object.assign(i, i.id === 'kim' ? { createdUserId: 'alex' } : {})));
  await alex.s.act({ act: 'hp', id: 'kim', value: '-1' });
  await wait();
  for (const r of [gm, co, alex]) r.readied(false);
  await wait();
  assert.deepStrictEqual([gm.last().asks, alex.last().waiting], [[], {}]);
  for (const r of [gm, co, alex]) r.readied(true);
  await wait();
  assert.deepStrictEqual([gm.last().view.tiles.length, gm.last().asks, alex.last().waiting], [5, [], {}], 'nor are they back with the map');
});

/* ----- the turn keys ----- */
const plainRoom = () => [token('a', 'Ann', { [I]: init(20, true) }), token('b', 'Bob', { [I]: init(15) }, { visible: false }), token('c', 'Cat', { [I]: init(10) }), token('x', 'Barrel', { other: 1 })];
const turnIs = (items) => items.filter((i) => (i.metadata[I] || {}).active).map((i) => i.id).join();
const [BACK, ON] = ST.KEYS.map((k) => k.id);

test('strip: the turn on and back: hidden ones have theirs, the dead are passed over, and round the end', () => {
  const after = (items, dir) => { const r = ST.stepTurn(items, dir); return r.error || turnIs(items.map((i) => Object.assign({}, i, (r.updates || []).find((u) => u.id === i.id)))); };
  // Kim, Ogre (its turn), Wolf, Spy (hidden), the dead Goblin, the Bandit.
  const at = (id) => room().map((i) => (i.metadata[I] && i.id !== 'map' ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: Object.assign({ more: 1 }, i.metadata[I], { active: i.id === id }) }) }) : i));
  assert.deepStrictEqual(['ogre', 'wolf', 'spy', 'hand', 'kim'].map((id) => [after(at(id), 1), after(at(id), -1)]), [['wolf', 'kim'], ['spy', 'ogre'], ['hand', 'wolf'], ['kim', 'spy'], ['ogre', 'hand']]);
  assert.deepStrictEqual([after(at('gob'), 1), after(at('gob'), -1)], ['hand', 'spy'], 'one that died on its own turn still ends it');
  assert.deepStrictEqual([after(at('nobody'), 1), after(at('nobody'), -1)], ['kim', 'hand'], 'not begun yet: the top, or the end');
  const u = ST.stepTurn(at('ogre'), 1).updates;
  assert.deepStrictEqual(u.map((x) => [x.id, x.metadata[I]]), [['ogre', { count: '21', active: false, more: 1 }], ['wolf', { count: '15', active: true, more: 1 }]], 'those two alone, with all else they had');
  assert.deepStrictEqual(u[0].metadata[L], { key: 'c:o' });
  const cover = Object.assign(token('m', 'Dead'), { type: 'PATH', metadata: { 'com.pf2e-gm-aid/mark': { token: 'wolf', kind: 'dead' } } });
  assert.strictEqual(after(at('ogre').concat(cover), 1), 'spy', 'the GM Aid\'s cover says it of a PC');
  assert.strictEqual(after([token('a', 'A', { [I]: init(3, true) }), token('b', 'B', { [I]: init(2, true) })], 1), 'b', 'two at once, as an older tracker may leave it: one again');
  assert.deepStrictEqual([ST.stepTurn([token('a', 'A', { [I]: init(3, true) })], 1).updates, ST.stepTurn([], 1).error, ST.stepTurn(undefined, 1).error], [[], 'Nobody in the turn order can take a turn.', 'Nobody in the turn order can take a turn.']);
});

test('strip: a GM has the turn keys while there is a turn order, a player never', async (t) => {
  const r = fakeRoom([token('idle', 'Barrel')], 'GM'), { s, p } = run(t, r);
  await s.started;
  assert.strictEqual(r.buttons.size, 0, 'nobody in the order');
  r.set(plainRoom());
  await wait();
  assert.deepStrictEqual([...r.buttons.values()].map((b) => [b.shortcut, b.icons[0].label, b.icons[0].filter]), [['BracketLeft', 'Turn before'], ['BracketRight', 'Next turn']].map((x) => [...x, { activeTools: ['rodeo.owlbear.tool/move', 'rodeo.owlbear.tool/select'], roles: ['GM'] }]));
  for (const b of r.buttons.values()) assert.ok(fs.existsSync(path.join(__dirname, '..', b.icons[0].icon)), b.icons[0].icon);
  p.keys = false; s.settings(); await wait();
  assert.strictEqual(r.buttons.size, 0, 'switched off');
  assert.deepStrictEqual([await s.step(1), r.writes.length], [{ ok: false }, 0], 'and off for the strip\'s own pages');
  p.keys = true; p.on = false; s.settings(); await wait();
  assert.strictEqual(r.buttons.size, 2, 'the strip itself may be off');
  r.set([token('idle', 'Barrel')]); await wait();
  assert.strictEqual(r.buttons.size, 0);
  r.set(plainRoom()); await wait();
  await s.stop();
  assert.strictEqual(r.buttons.size, 0);

  const q = fakeRoom(plainRoom(), 'PLAYER'), player = run(t, q);
  await player.s.started; await wait();
  assert.strictEqual(q.buttons.size, 0);
  q.press(ON); await wait(); await player.s.step(1);
  assert.deepStrictEqual([q.writes.length, turnIs(q.items)], [0, 'a'], 'whatever a page of theirs asks');
});

test('strip: with no GM Aid the keys pass the turn themselves; Owlbear refusing them is said, and the strip goes on', async (t) => {
  const r = fakeRoom(plainRoom(), 'GM'), { s, said, last } = run(t, r);
  await s.started; await wait();
  const took = [];
  for (const id of [ON, ON, ON, BACK, 'someone-else/next']) { r.press(id); await wait(); took.push(turnIs(r.items)); }
  assert.deepStrictEqual([took, r.out.filter((m) => m[0] === ST.STEP).length, said, r.notices], [['b', 'c', 'a', 'c', 'c'], 0, [], []]);
  assert.strictEqual(r.items[3].metadata.other, 1);
  r.refuse = 'Too busy';
  await s.step(1);
  assert.match(said.pop(), /^Owlbear didn't take that: Too busy/);

  const q = fakeRoom(plainRoom(), 'GM');
  q.noKeys = 'No such thing';
  const second = run(t, q);
  await second.s.started; await wait();
  assert.deepStrictEqual([second.last().unkeyed, q.take(), last().unkeyed], ['No such thing', ['open'], '']);
  await second.s.step(1);
  assert.strictEqual(turnIs(q.items), 'b', 'the strip\'s own pages still have them');
});

test('strip: with the GM Aid running the fight, it passes the turn', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, said, p } = run(t, r);
  await s.started; await wait();
  let reply = { status: 'applied' };
  const asked = [];
  r.app = (channel, m) => { asked.push([channel, m.v, m.dir]); setTimeout(() => { r.heard[ST.STEP]({ data: { v: 1, id: 'another', status: 'refused' } }); r.heard[ST.STEP]({ data: Object.assign({ v: 1, id: m.id }, reply) }); }, 2); };
  assert.deepStrictEqual([await s.step(1), await s.step(-1)], [{ ok: true }, { ok: true }]);
  assert.deepStrictEqual([asked, r.writes.length], [[[ST.STEP, 1, 1], [ST.STEP, 1, -1]], 0], 'it writes the tokens itself');
  assert.ok(r.out.filter((m) => m[0] === ST.STEP).every((m) => m[2] === 'LOCAL'), 'nobody else in the room is asked');
  // It can't: said under the one whose turn it is, or in Owlbear's own words where the strip isn't there to say it.
  reply = { status: 'refused', message: 'Nobody is able to take a turn.' };
  await s.step(1);
  assert.deepStrictEqual([said.splice(0), r.notices, r.writes.length], [['Nobody is able to take a turn.'], [], 0]);
  p.folded = true; s.settings(); await wait();
  await s.step(1);
  p.folded = false; p.on = false; s.settings(); await wait();
  await s.step(1);
  assert.deepStrictEqual([said, r.notices], [[], Array(2).fill('Nobody is able to take a turn.')]);
  // It leaves Owlbear's tracker to the GM (its setting): then so do the keys.
  reply = { status: 'left' };
  await s.step(1);
  assert.deepStrictEqual([turnIs(r.items.filter((i) => i.id !== 'map')), r.writes.length], ['wolf', 1]);
});

test('strip: the GM Aid silent: the keys pass the turn, don\'t wait for it each time, and say so when it is put back', async (t) => {
  const r = fakeRoom(room(), 'GM'), { s, said } = run(t, r);
  await s.started; await wait();
  let n = 0;
  r.app = () => { n++; };
  await s.step(1);
  assert.deepStrictEqual([turnIs(r.items), n], ['wolf', 1]);
  await s.step(1);
  assert.deepStrictEqual([turnIs(r.items), n, said], ['spy', 1, []], 'it was not asked again right away');
  const back = (id) => r.set(r.items.map((i) => (i.metadata[I] ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: Object.assign({}, i.metadata[I], { active: i.id === id }) }) }) : i)));
  back('wolf'); await wait();
  assert.match(said.shift(), /^The GM Aid put the turn back\./);
  // So it is there: asked again. Slow this time: it has passed the turn and only its answer is missing.
  r.app = () => { n++; back('spy'); };
  const writes = r.writes.length;
  await s.step(1);
  assert.deepStrictEqual([turnIs(r.items), n, r.writes.length - writes, said], ['spy', 2, 0, []], 'not passed twice');
});

test('strip: two quick presses are two turns; a key held down is one', async (t) => {
  const r = fakeRoom(plainRoom(), 'GM'), { s } = run(t, r);
  await s.started; await wait();
  await Promise.all([s.step(1), s.step(1), s.step(1), s.step(1)]);
  assert.strictEqual(turnIs(r.items), 'c', 'no more than one waits');
  const q = fakeRoom(plainRoom(), 'GM'), held = run(t, q, {}, { heldMs: 500 });
  await held.s.started; await wait();
  for (let i = 0; i < 10; i++) { q.press(ON); await wait(3); }
  assert.deepStrictEqual([turnIs(q.items), q.writes.length], ['b', 1]);
});

test('strip: the GM\'s choice of bars is the room\'s', async (t) => {
  const r = fakeRoom(room(), 'GM'), gm = run(t, r);
  await gm.s.started;
  assert.deepStrictEqual(await gm.s.table({ bars: true }), { ok: true });
  assert.deepStrictEqual([r.room[ST.ROOM], gm.last().room], [{ v: 1, bars: true }, { bars: true }]);
  const p = fakeRoom(room(), 'PLAYER'), player = run(t, p);
  p.room = { [ST.ROOM]: { v: 1, bars: true } };
  await player.s.started;
  assert.deepStrictEqual([player.last().view.tiles[1].hurt, player.last().view.tiles[1].hp], [60, null]);
  p.roomed({}); await wait();
  assert.strictEqual(player.last().view.tiles[1].hurt, null);
});

test('Owlbear takes both extensions: it refuses a description of more than 128 characters', () => {
  for (const f of ['../manifest.json', '../../player/owlbear/manifest.json']) {
    const n = JSON.parse(fs.readFileSync(path.join(__dirname, f), 'utf8')).description.length;
    assert.ok(n > 0 && n <= 128, f + ' has ' + n);
  }
});

test('strip: the manifest\'s paths are whole paths from the site root, to files that exist', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
  assert.ok(['strip.html', 'asks.html'].every((f) => fs.existsSync(path.join(__dirname, '..', f))), 'the panels, which the manifest doesn\'t name');
  for (const p of [m.icon, m.background_url, m.action.icon, m.action.popover]) {
    assert.match(p, /^\/PF2e-Toolkit\/strip\/[\w.-]+$/, p);
    assert.ok(fs.existsSync(path.join(__dirname, '..', path.basename(p))), p);
  }
});
