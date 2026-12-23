/* The GM Aid's front door (gm-bridge/door.js): who gets the app's page opened, when it is tried again, and what its window
 * hears, against a stand-in Owlbear. What a browser does about localhost can't be tried here; that nothing of a player's
 * leads there can. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const DOOR = require('../door');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
/* A clock the test moves, a millisecond at a time with promises finishing in between, so a busy computer changes nothing. */
function clock(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const settle = () => new Promise((r) => setImmediate(r));
  return async (ms) => { await settle(); for (let i = 0; i < ms; i++) { t.mock.timers.tick(1); await settle(); } };
}
const TIMES = { open: 60, answer: 30, retry: 5, look: 10 };

/* A browser tab in a room. app: whether the app's page would load, and answer. Every page in it hears a 'LOCAL' message. */
function tab(role, app) {
  const r = { app, calls: [], open: null, ears: [], refuse: 0, isOpen: false, panel: { bridges: 1, panel: { theme: 'ember' } } };
  const tell = (data, connectionId) => { for (const f of [...r.ears]) f({ data, connectionId: connectionId || 'con' }); };
  const maybe = (v) => { if (r.refuse > 0) { r.refuse--; return Promise.reject(new Error('Too many requests')); } return Promise.resolve(v); };
  const page = (type) => {                                   // the app's page
    if (!r.open || !r.loaded) return;
    if (type === 'there?' && !r.slow) tell({ type: 'here', version: 30 });
    if (type === 'look') tell(Object.assign({ type: 'panel' }, r.panel));
  };
  r.tell = tell;
  r.obr = {
    player: { getRole: () => maybe(role), getConnectionId: () => maybe('con') },
    popover: {
      open: (p) => maybe().then(() => { r.calls.push('open'); r.open = p; r.loaded = r.app; if (r.app && !r.slow) setTimeout(() => page('there?'), 2); }),
      close: (id) => { r.calls.push('close'); assert.strictEqual(id, DOOR.POPOVER); r.open = null; return Promise.resolve(); }
    },
    broadcast: {
      send: (channel, data, where) => { r.calls.push(data.type); assert.deepStrictEqual([channel, where], [DOOR.CHANNEL, 'LOCAL'], 'never to the room'); setTimeout(() => { tell(data); page(data.type); }, 1); return Promise.resolve(); },
      on: (channel, f) => { assert.strictEqual(channel, DOOR.CHANNEL); r.ears.push(f); }
    },
    action: { isOpen: () => Promise.resolve(r.isOpen), onOpenChange: (f) => { r.turn = (v) => { r.isOpen = v; f(v); }; } }
  };
  r.count = (what) => r.calls.filter((c) => c === what).length;
  return r;
}
function run(t, r, was) {
  const known = { now: !!was, get: () => known.now, set() { known.now = true; } };
  const d = DOOR.start({ obr: r.obr, known, times: TIMES });
  t.after(() => d.stop());
  return Object.assign(d, { known });
}

test('door: a player\'s copy asks who they are and does nothing else, ever', async (t) => {
  const wait = clock(t);
  const r = tab('PLAYER', true), d = run(t, r, true);
  assert.strictEqual(await d.started, false);
  r.tell({ type: 'again' }); r.tell({ type: 'here' });
  await wait(150);
  assert.deepStrictEqual([r.calls, r.ears.length], [[], 0]);
});

test('door: a GM\'s has Owlbear open the app\'s page, unseen, and leaves it alone once it is up', async (t) => {
  const wait = clock(t);
  const r = tab('GM', true), d = run(t, r);
  assert.strictEqual(await d.started, true);
  assert.deepStrictEqual(r.open, { id: 'pf2e-gm-aid/bridge', url: 'http://localhost:41749/obr/door.html', width: 0, height: 0, hidePaper: true, disableClickAway: true, anchorReference: 'POSITION', anchorPosition: { left: 0, top: 0 } });
  await wait(250);
  assert.deepStrictEqual([r.calls, d.known.now], [['open'], true]);
});

test('door: where the app has never answered, it is opened once and not taken away: the browser may be asking', async (t) => {
  const wait = clock(t);
  const r = tab('GM', false), d = run(t, r);
  await d.started;
  await wait(400);
  assert.deepStrictEqual([r.count('open'), r.count('close'), d.known.now], [1, 0, false]);
  // The window's button tries again, once.
  r.app = true;
  r.tell({ type: 'again' });
  await wait(150);
  assert.deepStrictEqual([r.count('open'), r.count('close'), d.known.now], [2, 1, true]);
  await wait(200);
  assert.strictEqual(r.count('open'), 2);
});

test('door: where it has, the app may be started later: it is tried until it answers', async (t) => {
  const wait = clock(t);
  const r = tab('GM', false), d = run(t, r, true);
  await d.started;
  await wait(330);
  assert.ok(r.count('open') >= 3 && r.count('close') === r.count('open') - 1, r.calls.join());
  r.app = true;
  await wait(150);
  const n = r.count('open');
  await wait(200);
  assert.strictEqual(r.count('open'), n, 'and then it rests');
});

test('door: a page that is up but slow to say so is asked first, and not closed', async (t) => {
  const wait = clock(t);
  const r = tab('GM', true), d = run(t, r, true);
  r.slow = true;
  await d.started;
  await wait(75);
  assert.strictEqual(r.count('there?'), 1);
  r.tell({ type: 'here' });
  await wait(200);
  assert.deepStrictEqual([r.count('open'), r.count('close')], [1, 0]);
  r.slow = false;
  r.tell({ type: 'again' });                                 // the button, with the page there after all
  await wait(150);
  assert.deepStrictEqual([r.count('open'), r.count('close')], [1, 0]);
});

test('door: Owlbear refusing is asked again; another connection is not listened to', async (t) => {
  const wait = clock(t);
  const r = tab('GM', false), d = run(t, r);
  r.refuse = 5;
  await wait(40);
  assert.strictEqual(await d.started, true);
  assert.strictEqual(r.count('open'), 1);
  r.tell({ type: 'here' }, 'somebody-else'); r.tell({ type: 'again' }, 'somebody-else');
  await wait(150);
  assert.deepStrictEqual([d.known.now, r.count('open')], [false, 1]);
});

function look(t, r) {
  const seen = [], draw = (got) => seen.push(got);
  draw.player = () => seen.push('player');
  const w = DOOR.watch({ obr: r.obr, draw, times: TIMES });
  t.after(() => w.stop());
  return Object.assign(w, { seen, last: () => seen[seen.length - 1] });
}

test('window: asks only while it is open, and shows what the app\'s page says', async (t) => {
  const wait = clock(t);
  const r = tab('GM', true), w = look(t, r);
  r.open = {}; r.loaded = true;
  await w.started;
  await wait(60);
  assert.deepStrictEqual([r.calls, w.seen], [[], []], 'Owlbear loads it closed, with the room');
  r.turn(true);
  await wait(35);
  assert.deepStrictEqual(w.last(), { bridges: 1, panel: { theme: 'ember' } });
  r.panel = { bridges: 0, panel: null };                     // the app was closed; its page stays
  await wait(30);
  assert.deepStrictEqual(w.last(), { bridges: 0, panel: null });
  r.tell({ type: 'panel', bridges: 1, panel: { theme: 'fake' } }, 'somebody-else');
  assert.strictEqual(w.last().bridges, 0, 'a player can\'t put anything in it');
  r.turn(false);
  await wait(15);
  const n = r.calls.length;
  await wait(60);
  assert.strictEqual(r.calls.length, n);
});

test('window: says when no page answers, but gives it time first; a player gets nothing', async (t) => {
  const wait = clock(t);
  const r = tab('GM', false), w = look(t, r);
  r.isOpen = true;
  await w.started;
  await wait(15);
  assert.deepStrictEqual(w.seen, []);
  await wait(60);
  assert.strictEqual(w.last(), null);
  w.again();
  assert.strictEqual(r.count('again'), 1);
  const p = tab('PLAYER', true), pw = look(t, p);
  p.isOpen = true;
  assert.strictEqual(await pw.started, false);
  await wait(40);
  assert.deepStrictEqual([pw.seen, p.calls, p.ears.length], [['player'], [], 0]);
});

test('nothing a player loads leads to their own computer: the address is in door.js alone, for a GM to be sent to', () => {
  const files = fs.readdirSync(path.join(__dirname, '..')).filter((f) => /\.\w+$/.test(f));
  assert.ok(files.length >= 7);
  const code = (f) => read(f).replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '');
  for (const f of files) {
    const local = code(f).match(/localhost|127\.0\.0\.1/g) || [];
    assert.strictEqual(local.length, f === 'door.js' ? 1 : 0, f);
    assert.ok(!/\bfetch\(|XMLHttpRequest|EventSource|WebSocket|innerHTML|<iframe|createElement\('(iframe|img|script|link)'/.test(code(f)), f + ' loads and contacts nothing');
  }
  for (const f of ['background.html', 'window.html']) assert.match(read(f), /content="default-src 'none'; script-src 'self'/, f);
});

test('the manifest\'s paths are whole paths from the site root, to files that exist, and Owlbear takes its words', () => {
  const m = JSON.parse(read('manifest.json'));
  for (const p of [m.icon, m.background_url, m.action.icon, m.action.popover]) {
    assert.match(p, /^\/PF2e-Toolkit\/gm-bridge\/[\w.-]+$/, p);
    assert.ok(fs.existsSync(path.join(__dirname, '..', path.basename(p))), p);
  }
  assert.ok(m.description.length <= 128 && m.name.length <= 45);
});
