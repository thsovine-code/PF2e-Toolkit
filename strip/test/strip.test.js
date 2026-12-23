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
  assert.deepStrictEqual(ST.prefsOf(null), { on: true, size: 64, top: 56, folded: false, asPlayer: false });
  assert.deepStrictEqual(ST.prefsOf({ on: false, size: 9999, top: -5, folded: 'yes', asPlayer: true }), { on: false, size: 110, top: 0, folded: false, asPlayer: true });
});

test('strip: the panel is as wide as its portraits, which shrink before the row scrolls', () => {
  const many = (n) => ({ tiles: Array.from({ length: n }, (_, i) => ({ active: i === 0 })), defeated: [], round: 1 });
  const p = ST.prefsOf(null), few = ST.layout(many(4), p, 1600), lots = ST.layout(many(18), p, 1600), crowd = ST.layout(many(50), p, 1600);
  assert.strictEqual(few.tile, 64);
  assert.ok(few.width < 500 && few.height < 150, JSON.stringify(few));
  assert.ok(lots.tile < 64 && lots.tile > 34 && lots.width <= 1280);
  assert.deepStrictEqual([crowd.tile, crowd.width], [34, 1280], 'small as they go, and the row scrolls');
  const folded = ST.layout(many(18), ST.prefsOf({ folded: true }), 1600);
  assert.ok(folded.width <= 240 && folded.height <= 32);
  assert.ok(ST.layout(many(4), p, 0).width > 0, 'a width Owlbear never told');
});

/* A stand-in Owlbear for the background page. */
function fakeRoom(items, role) {
  const calls = [];
  const r = { calls, items, ready: true, width: 1600, refuse: '', changed: null, readied: null };
  const note = (what) => async (...a) => { if (r.refuse) throw new Error(r.refuse); calls.push([what, ...a]); };
  r.obr = {
    player: { getRole: async () => { if (!role) throw new Error('late'); return role; } },
    items: { getAll: async () => r.items, onChange: (fn) => { r.changed = fn; } },
    scene: { isReady: async () => r.ready, onReadyChange: (fn) => { r.readied = fn; } },
    popover: { open: note('open'), close: note('close') },
    viewport: { getWidth: async () => r.width }
  };
  r.set = (list) => { r.items = list; r.changed(list); };
  r.take = () => calls.splice(0).map((c) => c[0]);
  return r;
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms || 5));
/* t: the test, which stops the strip when it ends: a failed one must not leave its timers running. */
function run(t, r, prefs) {
  const sent = [], p = prefs || {};
  const s = ST.start({ obr: r.obr, url: 'https://x.example/strip.html', readPrefs: () => p, send: (m) => sent.push(m), resizeMs: 10, retryMs: 10 });
  t.after(() => s.stop());
  return { s, sent, p, last: () => sent[sent.length - 1] };
}

test('strip: the panel opens in the middle of the top once there is a turn order, and closes when it is over', async (t) => {
  const r = fakeRoom([token('idle', 'Barrel')], 'PLAYER'), { s, last } = run(t, r);
  await s.started;
  assert.deepStrictEqual(r.take(), [], 'nobody in the order: no panel');
  r.set(room());
  await wait();
  const o = r.calls[0][1];
  assert.deepStrictEqual(r.take(), ['open']);
  assert.deepStrictEqual([o.id, o.anchorPosition, o.disableClickAway, o.hidePaper, o.width], [ST.POPOVER, { left: 800, top: 56 }, true, true, last().look.width]);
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

test('strip: the manifest\'s paths are whole paths from the site root, to files that exist', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../manifest.json'), 'utf8'));
  for (const p of [m.icon, m.background_url, m.action.icon, m.action.popover]) {
    assert.match(p, /^\/PF2e-Toolkit\/strip\/[\w.-]+$/, p);
    assert.ok(fs.existsSync(path.join(__dirname, '..', path.basename(p))), p);
  }
});
