/* The Owlbear companion (player/owlbear/companion-core.js, companion-dice.js) with a stand-in Owlbear and relay: rolling
 * the Bone Ledger's damage with Dice+, and passing its damage on to the GM Aid's bridge only where the GM takes it. */
const test = require('node:test');
const assert = require('node:assert');
const OB = require('../src/owlbear');
const CD = require('../owlbear/companion-dice');
const CC = require('../owlbear/companion-core');

const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle() { for (let i = 0; i < 6; i++) await tick(); }

/* A stand-in Owlbear room: broadcasts reach every listener, with the sender's connection id. */
function fakeObr(items, opts) {
  const o = opts || {};
  const listeners = {}, sent = [];
  const obr = {
    sent,
    player: { getId: async () => 'u1', getName: async () => 'Kim', getRole: async () => 'PLAYER', getConnectionId: async () => 'conn-me' },
    items: { getAll: async () => items, get: async (ids) => items.filter((i) => ids.includes(i.id)), update: async () => {}, onChange: () => {} },
    scene: { isReady: async () => true, onReadyChange: () => {} },
    broadcast: {
      send: async (channel, data) => {
        sent.push({ channel, data });
        if (o.onSend) o.onSend(channel, data, obr);
      },
      on: (channel, cb) => { (listeners[channel] = listeners[channel] || []).push(cb); return () => { listeners[channel] = listeners[channel].filter((x) => x !== cb); }; }
    },
    emit: (channel, data, connectionId) => (listeners[channel] || []).forEach((cb) => cb({ data, connectionId }))
  };
  return obr;
}
function fakeLink() {
  const out = [];
  let onMessage = null;
  return {
    out,
    connect: (o) => { onMessage = o.onMessage; return { send: (m) => { out.push(m); return true; }, close: () => {} }; },
    deliver: (m) => onMessage(m)
  };
}
const T = OB.TARGET, L = OB.LINK;
const ogre = (damage) => ({ id: 'o1', type: 'IMAGE', layer: 'CHARACTER', name: 'Ogre', visible: true, metadata: { [L]: { key: 'c:a' }, [T]: Object.assign({ v: 1, stance: 'enemy', ac: 15 }, damage ? { damage } : {}) } });

test('companion dice: a Dice+ request only from clean notation; the answer\'s dice read back, kept dice only', () => {
  const me = { id: 'u1', name: 'Kim' };
  assert.deepStrictEqual(CD.request({ id: 'r1', notation: '2d6+1d4', rollAs: 'Fireball · DC 22 Reflex' }, me, 'x', 5),
    { rollId: 'x', playerId: 'u1', playerName: 'Kim', rollTarget: 'everyone', diceNotation: '2d6+1d4', showResults: true, timestamp: 5, source: 'bone-ledger', rollAs: 'Fireball · DC 22 Reflex' });
  // who sees it: the room, the GM and the player, or the player alone; anything else (the GM-only roll) is the room's
  assert.strictEqual(CD.request({ id: 'r1', notation: '1d20+7', target: 'dm' }, me, 'x', 5).rollTarget, 'dm');
  assert.strictEqual(CD.request({ id: 'r1', notation: '1d20+7', target: 'self' }, me, 'x', 5).rollTarget, 'self');
  assert.strictEqual(CD.request({ id: 'r1', notation: '1d20+7', target: 'gm_only' }, me, 'x', 5).rollTarget, 'everyone');
  assert.strictEqual(CD.request({ id: 'r1', notation: '1d20-1' }, me, 'x', 5).diceNotation, '1d20-1');
  for (const bad of ['1d20; x', '2d20kh1', '', 'd6']) assert.strictEqual(CD.request({ id: 'r1', notation: bad }, me, 'x', 1), null, bad);
  const r = CD.readResult({ rollId: 'x', result: { groups: [{ diceType: 'd6', dice: [{ value: 2 }, { value: 6, kept: false }, { value: 5 }] }, { diceType: 'd4', dice: [{ value: 4 }] }] } }, 'x');
  assert.deepStrictEqual(r, { dice: [[6, 2], [6, 5], [4, 4]] });
  assert.strictEqual(CD.readResult({ rollId: 'y', result: {} }, 'x'), null, 'another roll');
  assert.match(CD.readResult({ rollId: 'x', result: { groups: [{ diceType: 'd6', dice: [{ value: 9 }] }] } }, 'x').error, /cannot read/);
  assert.ok(CD.isBusy({ error: 'Roll in progress' }));
});

test('companion dice: rolls one at a time, takes answers from its own tab only, and says when Dice+ is not there', async () => {
  const replies = [];
  const obr = fakeObr([], {
    onSend: (channel, data, o) => {
      if (channel === CD.CHANNEL.ready) setTimeout(() => o.emit(CD.CHANNEL.ready, { ready: true, requestId: data.requestId }, 'conn-me'), 0);
      if (channel === CD.CHANNEL.roll) setTimeout(() => {
        o.emit(CD.CHANNEL.result, { rollId: data.rollId, result: { groups: [{ diceType: 'd6', dice: [{ value: 1 }, { value: 1 }] }] } }, 'conn-someone-else');
        o.emit(CD.CHANNEL.result, { rollId: data.rollId, result: { groups: [{ diceType: 'd6', dice: [{ value: 3 }, { value: 4 }] }] } }, 'conn-me');
      }, 0);
    }
  });
  let n = 0;
  const roller = CD.createRoller({ obr, reply: (m) => replies.push(m), uuid: () => 'u' + (++n) });
  roller.roll({ id: 'a', notation: '2d6', rollAs: 'Flail damage' });
  roller.roll({ id: 'b', notation: '2d6' });
  // both answers, however busy the machine is; then a moment for one too many
  for (let i = 0; i < 100 && replies.filter((m) => m.type === 'rolled').length < 2; i++) await new Promise((r) => setTimeout(r, 40));
  await new Promise((r) => setTimeout(r, 100));
  const rolled = replies.filter((m) => m.type === 'rolled');
  assert.deepStrictEqual(rolled, [{ type: 'rolled', id: 'a', dice: [[6, 3], [6, 4]] }, { type: 'rolled', id: 'b', dice: [[6, 3], [6, 4]] }], 'the made-up answer from another tab is ignored');
  assert.strictEqual(obr.sent.filter((s) => s.channel === CD.CHANNEL.roll)[0].data.rollAs, 'Flail damage');
  roller.stop();

  const lonely = fakeObr([]);
  const out = [];
  const r2 = CD.createRoller({ obr: lonely, reply: (m) => out.push(m), uuid: () => 'q' });
  const t0 = Date.now();
  await r2.roll({ id: 'c', notation: '1d8' });
  assert.ok(Date.now() - t0 >= 2900);
  assert.deepStrictEqual(out, [{ type: 'rolled', id: 'c', error: 'Dice+ is not running in your Owlbear tab.' }]);
  r2.stop();
});

test('companion: the room goes to the relay only while a Bone Ledger is there, and whoever comes or comes back gets it as it is now', async () => {
  let list = [ogre('ask')], changed = null, link = null;
  const obr = fakeObr(list), out = [];
  obr.items.getAll = async () => list;
  obr.items.onChange = (fn) => { changed = fn; };
  const c = CC.start({ obr, relay: 'ws://x', code: 'abc', debounceMs: 0, connect: (o) => { link = o; return { send: (m) => { out.push(m); return true; }, close: () => {} }; } });
  const ac = async (n) => { list = [Object.assign({}, list[0], { metadata: Object.assign({}, list[0].metadata, { [T]: { v: 1, stance: 'enemy', ac: n } }) })]; changed(list); await settle(); };
  const peers = (ledger) => link.onMessage({ type: 'peers', owlbear: 1, ledger });
  const rooms = () => out.filter((m) => m.type === 'room').map((m) => m.tokens[0].metadata[T].ac);
  await settle();
  peers(0);
  await ac(16);
  assert.deepStrictEqual(rooms(), [], 'no Bone Ledger: nothing is sent');
  assert.strictEqual(c.status().tokens, 1, 'the popover still counts the tokens');
  peers(1);
  assert.deepStrictEqual(rooms(), [16], 'one comes in: the room as it is now');
  await ac(17);
  assert.deepStrictEqual(rooms(), [16, 17]);
  peers(0);
  await ac(18);
  assert.deepStrictEqual(rooms(), [16, 17], 'it left');
  // A page that slept was left out of the count, and speaks again on the same connection.
  link.onMessage({ type: 'hello' });
  assert.deepStrictEqual(rooms(), [16, 17, 18], 'sent once');
  await ac(19);
  assert.deepStrictEqual(rooms(), [16, 17, 18, 19]);
  // The relay drops and comes back with the same Bone Ledger there.
  link.onStatus({ state: 'closed', peers: { owlbear: 0, ledger: 0 } });
  await ac(20);
  link.onStatus({ state: 'open', peers: { owlbear: 0, ledger: 0 } });
  peers(1);
  assert.deepStrictEqual(rooms(), [16, 17, 18, 19, 20], 'what changed meanwhile comes too');
  c.stop();
});

test('companion: damage goes to the GM Aid only for a creature whose token says the GM takes it, and the answer comes back', async () => {
  for (const [damage, sent, note] of [[null, false, /not taking damage/], ['ask', true, /waiting for the GM/], ['auto', true, /applies it/]]) {
    const obr = fakeObr([ogre(damage)]);
    const lk = fakeLink();
    const c = CC.start({ obr, relay: 'ws://x', code: 'abc', connect: lk.connect, debounceMs: 0 });
    await settle();
    lk.deliver({ type: 'damage', id: 'd1', tokenId: 'o1', amount: 12, parts: [{ type: 'fire', amount: 12 }, { type: 'BAD', amount: 3 }], title: 'Fireball', from: 'Kim' });
    await settle();
    const dmg = obr.sent.filter((s) => s.channel === CC.DAMAGE_CHANNEL);
    assert.strictEqual(dmg.length, sent ? 1 : 0, String(damage));
    const result = lk.out.find((m) => m.type === 'damage-result');
    assert.strictEqual(result.ok, sent);
    assert.match(result.message, note);
    if (sent) {
      assert.deepStrictEqual(dmg[0].data, { id: 'd1', tokenId: 'o1', amount: 12, parts: [{ type: 'fire', amount: 12 }], title: 'Fireball', from: 'Kim', key: 'c:a', player: 'Kim' });
      obr.emit(CC.DAMAGE_RESULT, { id: 'd1', ok: true, status: 'applied', message: 'Ogre takes 12 damage.' }, 'conn-gm');
      obr.emit(CC.DAMAGE_RESULT, { id: 'not-mine', ok: true, status: 'applied', message: 'x' }, 'conn-gm');
      const back = lk.out.filter((m) => m.type === 'damage-result');
      assert.deepStrictEqual(back[back.length - 1], { type: 'damage-result', id: 'd1', ok: true, status: 'applied', message: 'Ogre takes 12 damage.' });
      assert.strictEqual(back.length, 2, 'only answers for damage this companion sent');
    }
    c.stop();
  }
  assert.strictEqual(CC.damageMessage({ id: 'd1', tokenId: 'o1', amount: 0 }), null, 'no damage');
  assert.strictEqual(CC.damageMessage({ id: 'd 1', tokenId: 'o1', amount: 3 }), null);
});

test('companion: conditions go to the GM Aid only where the GM takes them; End turn only for the player\'s own PC token', async () => {
  const withCond = (mode) => { const o = ogre(null); if (mode) o.metadata[T].condSend = mode; return o; };
  const pc = { id: 'p1', type: 'IMAGE', layer: 'CHARACTER', name: 'Tamsin', visible: true, metadata: { [L]: { key: 'pc:x' } } };
  for (const [mode, sent, note] of [[null, false, /not taking conditions/], ['ask', true, /waiting for the GM/], ['auto', true, /puts them on/]]) {
    const obr = fakeObr([withCond(mode), pc]);
    const lk = fakeLink();
    const c = CC.start({ obr, relay: 'ws://x', code: 'abc', connect: lk.connect, debounceMs: 0 });
    await settle();
    lk.deliver({ type: 'condition', id: 'c1', tokenId: 'o1', conditions: [{ key: 'prone', value: null }, { key: 'frightened', value: 2 }, { key: 'Bad', value: 1 }], title: 'Trip', from: 'Tamsin' });
    await settle();
    const out = obr.sent.filter((x) => x.channel === CC.CONDITION_CHANNEL);
    assert.strictEqual(out.length, sent ? 1 : 0, String(mode));
    assert.match(lk.out.find((m) => m.type === 'damage-result').message, note);
    if (sent) {
      assert.deepStrictEqual(out[0].data, { id: 'c1', tokenId: 'o1', conditions: [{ key: 'prone', value: null }, { key: 'frightened', value: 2 }], title: 'Trip', from: 'Tamsin', key: 'c:a', player: 'Kim' });
      obr.emit(CC.DAMAGE_RESULT, { id: 'c1', ok: true, status: 'applied', message: 'Ogre: Prone, Frightened 2.' }, 'conn-gm');
      assert.strictEqual(lk.out.filter((m) => m.type === 'damage-result').pop().message, 'Ogre: Prone, Frightened 2.');
    }
    // End turn: the PC's token goes with its link key; a creature's token is refused.
    lk.deliver({ type: 'end-turn', id: 'e1', tokenId: 'p1', from: 'Tamsin' });
    lk.deliver({ type: 'end-turn', id: 'e2', tokenId: 'o1', from: 'Tamsin' });
    await settle();
    const turns = obr.sent.filter((x) => x.channel === CC.TURN_CHANNEL);
    assert.deepStrictEqual(turns.map((x) => x.data), [{ id: 'e1', tokenId: 'p1', from: 'Tamsin', key: 'pc:x', player: 'Kim' }]);
    assert.match(lk.out.filter((m) => m.type === 'damage-result' && m.id === 'e2').pop().message, /isn't linked/);
    c.stop();
  }
  assert.strictEqual(CC.conditionMessage({ id: 'c1', tokenId: 'o1', conditions: [] }), null, 'nothing to send');
  assert.strictEqual(CC.turnMessage({ id: 'e 1', tokenId: 'p1' }), null);
});

test('companion dice: asks Dice+ twice before saying it is missing, and once it has answered a later silence is not taken for that', async () => {
  let clock = 1e6, answer = 'second', readyAsks = 0;
  const out = [];
  const obr = fakeObr([], {
    onSend: (channel, data, o) => {
      if (channel === CD.CHANNEL.ready) {
        readyAsks++;
        // the first ask goes unheard; the second is answered (then, later on, none are)
        if (answer === 'second' && readyAsks === 2) setTimeout(() => o.emit(CD.CHANNEL.ready, { ready: true, requestId: data.requestId }, 'conn-me'), 0);
      }
      if (channel === CD.CHANNEL.roll) setTimeout(() => o.emit(CD.CHANNEL.result, { rollId: data.rollId, result: { groups: [{ diceType: 'd8', dice: [{ value: 5 }] }] } }, 'conn-me'), 0);
    }
  });
  let n = 0;
  const roller = CD.createRoller({ obr, reply: (m) => out.push(m), uuid: () => 'v' + (++n), now: () => clock, hidden: () => false });
  await roller.roll({ id: 'a', notation: '1d8' });
  await settle();
  assert.strictEqual(readyAsks, 2);
  assert.deepStrictEqual(out.filter((m) => m.type === 'rolled'), [{ type: 'rolled', id: 'a', dice: [[8, 5]] }]);
  answer = 'none'; clock += 120000;                       // past the minute it is kept: asked again, and no answer comes
  await roller.roll({ id: 'b', notation: '1d8' });
  await settle();
  assert.deepStrictEqual(out.filter((m) => m.type === 'rolled').pop(), { type: 'rolled', id: 'b', dice: [[8, 5]] }, 'rolled anyway');
  roller.stop();
});

const TP = require('../owlbear/turn-pulse');
/* The ring as the GM Aid's bridge 25 puts it on the map: two pieces, 157 across, round a token at (100, 200) to (250, 350). */
const ring = (token, mark, extra) => ['r1', 'r2'].map((id, i) => Object.assign({ id: id + token, type: 'PATH', layer: 'ATTACHMENT', attachedTo: token, visible: true, position: { x: 96.5, y: 196.5 }, rotation: 0, scale: { x: 1, y: 1 }, zIndex: 1000 + i,
  metadata: { [TP.MARK]: Object.assign({ token, kind: 'turn', style: 3, tone: 'enemy', size: 157, pulse: { strength: 60, rate: 15 } }, mark) } }, extra));
function pulseRoom(items, role) {
  const obr = fakeObr(items), on = {};
  obr.shown = []; obr.calls = 0; obr.refuse = false;
  obr.player.getRole = async () => role || 'PLAYER';
  obr.items.getAll = async () => obr.map;
  obr.map = items;
  obr.items.onChange = (cb) => { on.items = cb; };
  obr.scene.onReadyChange = (cb) => { on.scene = cb; };
  obr.local = {
    getAll: async () => { obr.calls++; return obr.shown; },
    add: async (l) => { obr.calls++; if (obr.refuse) throw new Error('no'); obr.shown = obr.shown.concat(l); },
    remove: async (ids) => { if (ids.length) obr.calls++; obr.shown = obr.shown.filter((i) => !ids.includes(i.id)); }
  };
  obr.change = async (l) => { obr.map = l; on.items(l); await settle(); };
  obr.scene.change = async () => { obr.shown = []; on.scene(true); await settle(); };
  return obr;
}

test('companion: the turn ring pulses on a player\'s own screen, once a turn, and follows the GM\'s settings', async () => {
  const token = ogre(), obr = pulseRoom([token, ...ring('o1')]);
  obr.shown = [{ id: 'old', metadata: { [TP.OURS]: true } }, { id: 'weather', metadata: {} }];
  const c = CC.start({ obr, debounceMs: 0 });
  await settle();
  const waves = () => obr.shown.filter((i) => i.metadata[TP.OURS]);
  assert.deepStrictEqual([obr.shown.length, waves().length, obr.sent.length], [2, 1, 0], 'one wave, the left-over one gone, the other extension\'s item kept');
  const w = waves()[0];
  assert.deepStrictEqual([w.type, w.effectType, w.attachedTo, w.disableHit, w.zIndex], ['EFFECT', 'STANDALONE', 'o1', true, 999]);
  assert.deepStrictEqual([w.position.x + w.width / 2, w.position.y + w.height / 2], [175, 275], 'round the token');
  assert.match(w.sksl, /vec3\(0\.898, 0\.282, 0\.302\)/);
  const n = obr.calls;
  for (let x = 0; x < 5; x++) await obr.change([Object.assign({}, token, { position: { x, y: 0 } }), ...ring('o1', {}, { position: { x, y: 0 } })]);
  assert.strictEqual(obr.calls, n, 'a token moving about asks nothing: the wave is attached to it');
  await obr.change([token, ...ring('o1', { pulse: { strength: 100, rate: 30 } })]);
  assert.match(waves()[0].sksl, /mod\(time, 2\.000\)/);
  assert.strictEqual(waves().length, 1);
  await obr.scene.change();
  assert.strictEqual(waves().length, 1, 'drawn again on the map opened next');
  for (const gone of [ring('o1', { pulse: undefined }), ring('o1', {}, { visible: false }), []]) {
    await obr.change([token, ...gone]); assert.strictEqual(waves().length, 0);
    await obr.change([token, ...ring('o1')]); assert.strictEqual(waves().length, 1);
  }
  c.stop();
  await settle();
  assert.strictEqual(waves().length, 0);
  await obr.change([token, ...ring('o1', { tone: 'pc' })]);
  assert.strictEqual(waves().length, 0, 'a stopped one draws no more');
});

test('companion: no pulse for a GM or with reduced motion; a bad mark or a refusal does no harm', async () => {
  const map = [ogre(), ...ring('o1')];
  for (const [role, pulse] of [['GM', true], ['PLAYER', false]]) {
    const obr = pulseRoom(map, role), c = CC.start({ obr, pulse, debounceMs: 0 });
    await settle();
    assert.strictEqual(obr.calls, 0);
    c.stop();
  }
  const obr = pulseRoom(map);
  obr.refuse = true;
  const c = CC.start({ obr, debounceMs: 0 });
  await settle();
  for (let i = 0; i < 10; i++) await obr.change(map);
  const n = obr.calls;
  await obr.change(map);
  assert.strictEqual(obr.calls, n, 'it leaves off after a few');
  assert.strictEqual(c.status().error, '');
  c.stop();
  const one = (mark, extra) => TP.wanted([ogre(), ...ring('o1', mark, extra)])[0];
  assert.deepStrictEqual([one({ tone: '); evil(' }).tone, one({ tone: 'constructor' }).tone], ['enemy', 'enemy']);
  assert.deepStrictEqual([one({ pulse: { strength: 1e9, rate: -5 } }).strength, one({ pulse: { strength: 1e9, rate: -5 } }).rate], [100, 5]);
  for (const bad of [{ pulse: { strength: 'x', rate: 15 } }, { size: '157' }, { size: NaN }, { pulse: 'on' }]) assert.strictEqual(one(bad), undefined);
  assert.strictEqual(TP.wanted([...ring('o1')]).length, 0, 'no token, no wave');
  const turned = one({}, { rotation: 90, position: { x: 253.5, y: 196.5 } });
  assert.deepStrictEqual([Math.round(turned.x), Math.round(turned.y)], [175, 275], 'a turned token: still round its middle');
  const flipped = one({}, { scale: { x: -1, y: 1 }, position: { x: 253.5, y: 196.5 } });
  assert.deepStrictEqual([Math.round(flipped.x), Math.round(flipped.y), Math.round(flipped.size)], [175, 275, 157], 'and a flipped one');
});
