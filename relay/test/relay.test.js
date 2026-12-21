/* The relay (rules.js, and dev-server.js speaking them), then the whole link: an Owlbear room stand-in running the
 * companion, the relay, and the Bone Ledger's side reading the room and sending HP back. Needs Node 22+ (WebSocket). */
const test = require('node:test');
const assert = require('node:assert');
const rules = require('../rules');
const { startRelay } = require('../dev-server');
const LK = require('../../player/src/link');
const OB = require('../../player/src/owlbear');
const CORE = require('../../player/owlbear/companion-core');

const until = async (fn, ms) => {
  const end = Date.now() + (ms || 3000);
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 15));
  }
};
const CODE = 'abcdefghijklmnopqrstuvwx';

test('relay rules: channel codes, roles, origins, sizes and rate', () => {
  assert.deepStrictEqual(rules.parseRequest('/link/' + CODE + '?role=ledger'), { code: CODE, role: 'ledger' });
  assert.ok(rules.parseRequest('/link/short?role=ledger').error, 'a guessable code');
  assert.ok(rules.parseRequest('/link/' + CODE + '?role=gm').error);
  assert.ok(rules.parseRequest('/other/' + CODE + '?role=ledger').error);
  assert.strictEqual(rules.originAllowed('https://x.github.io', ''), true, 'no list: any site');
  assert.strictEqual(rules.originAllowed('https://x.github.io', 'https://x.github.io, http://localhost:8770'), true);
  assert.strictEqual(rules.originAllowed('https://evil.example', 'https://x.github.io'), false);
  assert.strictEqual(rules.originAllowed(undefined, 'https://x.github.io'), false);
  assert.strictEqual(rules.messageOk('x'.repeat(rules.MAX_MESSAGE)), true);
  assert.strictEqual(rules.messageOk('x'.repeat(rules.MAX_MESSAGE + 1)), false);
  let r = null, ok = 0;
  for (let i = 0; i < rules.RATE_MAX + 5; i++) { const c = rules.countMessage(r, 1000); r = c.rate; if (c.ok) ok++; }
  assert.strictEqual(ok, rules.RATE_MAX);
  assert.strictEqual(rules.countMessage(r, 1000 + rules.RATE_WINDOW_MS).ok, true, 'a new window');
  assert.strictEqual(rules.peersMessage(['owlbear', 'ledger', 'ledger']), '{"type":"peers","owlbear":1,"ledger":2}');
  assert.strictEqual(LK.codeFrom('https://me.github.io/bl/player/#link=' + CODE), CODE);
  assert.strictEqual(LK.codeFrom('  ' + CODE + ' '), CODE);
  assert.strictEqual(LK.codeFrom('#link=short'), null);
  assert.match(LK.newCode(require('crypto').webcrypto), rules.CODE_RE);
});

test('relay: passes messages to the other pages in the channel only, and says who is there', async (t) => {
  const relay = await startRelay({ port: 0 });
  t.after(() => relay.close());
  const url = 'ws://127.0.0.1:' + relay.port;
  const got = { a: [], b: [], other: [] };
  const a = LK.connect({ relay: url, code: CODE, role: 'owlbear', onMessage: (m) => got.a.push(m) });
  const b = LK.connect({ relay: url, code: CODE, role: 'ledger', onMessage: (m) => got.b.push(m) });
  const other = LK.connect({ relay: url, code: CODE.replace('a', 'z'), role: 'ledger', onMessage: (m) => got.other.push(m) });
  t.after(() => { a.close(); b.close(); other.close(); });
  await until(() => a.status().peers.ledger === 1 && b.status().peers.owlbear === 1);
  assert.ok(a.send({ type: 'room', tokens: [] }));
  await until(() => got.b.some((m) => m.type === 'room'));
  assert.ok(!got.a.some((m) => m.type === 'room'), 'not back to the sender');
  assert.ok(!got.other.some((m) => m.type === 'room'), 'not to another channel');
  b.close();
  await until(() => a.status().peers.ledger === 0);
});

test('relay: refuses other sites when it has a list, and a full channel', async (t) => {
  const relay = await startRelay({ port: 0, allowedOrigins: 'https://me.github.io' });
  t.after(() => relay.close());
  const refused = await new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:' + relay.port + '/link/' + CODE + '?role=ledger');   // Node sends no Origin
    ws.onopen = () => { ws.close(); resolve(false); };
    ws.onerror = () => resolve(true);
  });
  assert.strictEqual(refused, true);
});

test('relay rules: a connection is stale only once it has pinged and gone quiet; a full channel makes room from those', () => {
  const now = 1e7;
  assert.strictEqual(rules.isStale(null, now), false, 'never pinged (a page from before the heartbeat)');
  assert.strictEqual(rules.isStale(now - rules.PING_MS, now), false);
  assert.strictEqual(rules.isStale(now - rules.STALE_MS - 1, now), true);
  const peers = (stale) => Array.from({ length: rules.MAX_PEERS }, (_, i) => ({ id: i, lastPing: stale.includes(i) ? now - rules.STALE_MS - 10 * (i + 1) : now }));
  assert.deepStrictEqual(rules.evictFor(peers([]), now), [], 'all alive: the newcomer is refused');
  assert.deepStrictEqual(rules.evictFor(peers([1, 4]), now), [4, 1], 'oldest ping first');
  assert.deepStrictEqual(rules.evictFor(peers([1]).slice(1), now), [], 'not full: nobody goes');
});

test('relay: answers the heartbeat itself, never passing it on or counting it', async (t) => {
  const relay = await startRelay({ port: 0 });
  t.after(() => relay.close());
  const url = 'ws://127.0.0.1:' + relay.port + '/link/' + CODE;
  const open = (role) => new Promise((resolve) => { const ws = new WebSocket(url + '?role=' + role); const got = []; ws.onmessage = (e) => got.push(e.data); ws.onopen = () => resolve({ ws, got }); });
  const a = await open('owlbear'), b = await open('ledger');
  t.after(() => { a.ws.close(); b.ws.close(); });
  for (let i = 0; i < rules.RATE_MAX + 5; i++) a.ws.send(rules.PING);
  await until(() => a.got.filter((m) => m === rules.PONG).length === rules.RATE_MAX + 5);
  a.ws.send(JSON.stringify({ type: 'room', tokens: [] }));
  await until(() => b.got.some((m) => m.includes('"room"')));
  assert.ok(!b.got.includes(rules.PING), 'pings stay with the relay');
  assert.ok(relay.peers(CODE).some((p) => p.lastPing > 0));
});

test('relay: a full channel lets a newcomer in in place of a stale connection, and stale ones aren\'t counted', async (t) => {
  const relay = await startRelay({ port: 0 });
  t.after(() => relay.close());
  const links = [];
  t.after(() => links.forEach((l) => l.close()));
  for (let i = 0; i < rules.MAX_PEERS; i++) links.push(LK.connect({ relay: 'ws://127.0.0.1:' + relay.port, code: CODE, role: i ? 'ledger' : 'owlbear' }));
  // each link pings as it opens: wait for those, or a late one would make the sleeper below look awake again
  await until(() => relay.peers(CODE).length === rules.MAX_PEERS && relay.peers(CODE).every((p) => p.lastPing > 0));
  // one ledger went to sleep long ago
  const sleeper = relay.peers(CODE).find((p) => p.role === 'ledger');
  sleeper.lastPing = Date.now() - rules.STALE_MS - 1000;
  const late = LK.connect({ relay: 'ws://127.0.0.1:' + relay.port, code: CODE, role: 'ledger' });
  links.push(late);
  await until(() => late.status().state === 'open' && !relay.peers(CODE).includes(sleeper));
  assert.strictEqual(relay.peers(CODE).length, rules.MAX_PEERS);
});

test('link: a relay that answered pings and then goes silent is dropped and dialled again; one that never answers is kept', async () => {
  const made = [];
  class FakeWS {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; made.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 0); }
    send(t) { this.sent.push(t); if (t === LK.PING && this.answer) setTimeout(() => this.onmessage && this.onmessage({ data: LK.PONG }), 0); }
    close() { this.readyState = 3; }
  }
  const states = [];
  const link = LK.connect({ relay: 'ws://x', code: CODE, role: 'ledger', WebSocket: FakeWS, pingMs: 40, pongWait: 20, onStatus: (s) => states.push(s.state) });
  made[0].answer = true;
  await until(() => made[0].sent.filter((t) => t === LK.PING).length >= 2);
  assert.strictEqual(link.status().state, 'open', 'answering: kept');
  made[0].answer = false;                     // the network went away without a close
  await until(() => made.length === 2, 3000);
  assert.ok(states.includes('closed'));
  assert.strictEqual(made[0].onmessage, null, 'the old one is let go of');
  // the new connection's relay never answers (one from before the heartbeat): it stays
  await new Promise((r) => setTimeout(r, 150));
  assert.deepStrictEqual([made.length, link.status().state], [2, 'open']);
  link.close();
});

/* An Owlbear room stand-in: items, the scene, the player, and permission to change only some tokens. */
function fakeRoom(items, opts) {
  const o = opts || {};
  let list = items.slice(), cb = null;
  const obr = {
    player: { getId: async () => 'me', getName: async () => 'Tess', getRole: async () => 'PLAYER' },
    scene: { isReady: async () => true, onReadyChange: () => () => {} },
    items: {
      getAll: async () => list,
      get: async (ids) => list.filter((i) => ids.includes(i.id)),
      update: async (updates) => {
        for (const u of updates) {
          if (o.locked && o.locked.includes(u.id)) throw new Error('permission');
          list = list.map((i) => (i.id === u.id ? Object.assign({}, i, { metadata: u.metadata }) : i));
        }
        if (cb) cb(list);
      },
      onChange: (fn) => { cb = fn; return () => {}; }
    }
  };
  return { obr, change(fn) { list = fn(list); if (cb) cb(list); }, items: () => list };
}

test('the whole link: the room\'s enemies reach the Bone Ledger, its HP reaches the token, and the GM\'s changes come back', async (t) => {
  const relay = await startRelay({ port: 0 });
  t.after(() => relay.close());
  const url = 'ws://127.0.0.1:' + relay.port;
  const B = OB.BUBBLES, L = OB.LINK, T = OB.TARGET;
  const tok = (id, name, meta, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, metadata: meta }, extra || {});
  const room = fakeRoom([
    tok('pc', 'Tess', { [L]: { key: 'pc:1' }, [B]: { health: 30, 'max health': 30, 'temporary health': 0 }, other: { keep: 1 } }, { createdUserId: 'me' }),
    tok('ogre', 'Ogre', { [L]: { key: 'c:1' }, [B]: { health: 50, 'max health': 50, 'armor class': 17 }, [T]: { v: 1, stance: 'enemy', ac: 17, fortitude: 12, reflex: 5, will: 3, perception: 8, conditions: [] } }),
    tok('spy', 'Spy', { [L]: { key: 'c:2' }, [T]: { v: 1, stance: 'enemy', ac: 15 } }, { visible: false }),
    tok('friend', 'Valeros', { [L]: { key: 'pc:2' }, [B]: { health: 40 } }, { createdUserId: 'someone' })
  ], { locked: ['friend'] });

  const comp = CORE.start({ obr: room.obr, relay: url, code: CODE, connect: LK.connect, debounceMs: 10 });
  t.after(() => comp.stop());

  // The Bone Ledger's side, as app.js does it.
  let latest = null; const results = [];
  const ledger = LK.connect({ relay: url, code: CODE, role: 'ledger', onMessage: (m) => {
    if (m.type === 'room') latest = m;
    if (m.type === 'hp-result') results.push(m);
  } });
  t.after(() => ledger.close());
  await until(() => latest);
  assert.deepStrictEqual(latest.player, { id: 'me', name: 'Tess', role: 'PLAYER' });
  assert.deepStrictEqual(latest.tokens.map((x) => x.id), ['pc', 'ogre', 'friend'], 'the hidden spy never leaves the room');
  assert.strictEqual(latest.tokens[0].metadata.other, undefined, 'only what the Bone Ledger reads');
  assert.deepStrictEqual(OB.liveTargets(latest.tokens).map((x) => [x.name, x.ac, x.will, x.hp]), [['Ogre', 17, 3, 50]]);
  const mine = OB.myToken(latest.tokens, { name: 'Tess' }, latest.player.id);
  assert.strictEqual(mine.id, 'pc');

  // The player takes 7 damage in the Bone Ledger: on the token, the rest of its metadata kept.
  ledger.send({ type: 'hp', tokenId: 'pc', current: 23, temp: 2 });
  await until(() => results.length === 1);
  assert.deepStrictEqual(results[0], { type: 'hp-result', ok: true, message: '' });
  const pc = room.items().find((i) => i.id === 'pc');
  assert.deepStrictEqual(pc.metadata[B], { health: 23, 'max health': 30, 'temporary health': 2 });
  assert.deepStrictEqual(pc.metadata.other, { keep: 1 });
  await until(() => OB.tokenHp(latest.tokens.find((x) => x.id === 'pc')).current === 23);

  // A token Owlbear won't let this player change, and one that is not a PC's.
  ledger.send({ type: 'hp', tokenId: 'friend', current: 1, temp: 0 });
  await until(() => results.length === 2);
  assert.strictEqual(results[1].ok, false);
  assert.match(results[1].message, /Owner Only/);
  ledger.send({ type: 'hp', tokenId: 'ogre', current: 1, temp: 0 });
  await until(() => results.length === 3);
  assert.strictEqual(results[2].ok, false);
  assert.strictEqual(room.items().find((i) => i.id === 'ogre').metadata[B].health, 50);

  // The GM hurts the Ogre and frightens it in the GM Aid: the Bone Ledger sees it.
  room.change((list) => list.map((i) => (i.id === 'ogre' ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [B]: Object.assign({}, i.metadata[B], { health: 38 }), [T]: Object.assign({}, i.metadata[T], { ac: 15, conditions: [{ key: 'frightened', value: 2 }] }) }) }) : i)));
  await until(() => OB.liveTargets(latest.tokens)[0].hp === 38);
  assert.strictEqual(OB.liveTargets(latest.tokens)[0].ac, 15);

  // Moving a token changes nothing the Bone Ledger reads: nothing is sent.
  const before = latest;
  room.change((list) => list.map((i) => (i.id === 'ogre' ? Object.assign({}, i, { position: { x: 5, y: 5 } }) : i)));
  await new Promise((r) => setTimeout(r, 80));
  assert.strictEqual(latest, before);
});
