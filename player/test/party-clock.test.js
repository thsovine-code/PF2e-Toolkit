/* The GM's exploration clock, shared through the GM Aid: time given and taken back, what the GM hears of it, and the companion. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const GS = require('../src/gm-sync');
const OB = require('../src/owlbear');
const CC = require('../owlbear/companion-core');
const PS = require('../../shared/src/pc-sync');
const { character, opt } = require('./helpers');
const EF = O.EF;

const ch = () => character('bard');
const at = (n, total, more) => Object.assign({ id: 'k1', at: n, total: total === undefined ? n : total, ran: 0 }, more);
const auto = { durations: true, uses: true };
const linked = (more) => O.partyTime(Object.assign(O.freshTracker(ch()), { mode: 'exploration' }, more), ch(), at(0), auto).tracker;
const take = (tr, c, opts) => O.partyTime(tr, ch(), c, Object.assign({}, auto, opts));
const heroism = (left) => ({ id: 'h', label: 'Heroism', source: 'Spell', mods: [{ type: 'status', value: 1, targets: ['attack'] }], until: { at: 'start', left, length: 600 } });
const all = () => true;

test('the first time a clock is seen, only its place is noted', () => {
  const r = O.partyTime(O.freshTracker(ch()), ch(), at(90), auto);
  assert.deepEqual([r.add, O.clockOf(r.tracker).total, r.tracker.gmClock.at], [0, 0, 90]);
  assert.equal(take(r.tracker, at(90)), null, 'nothing new');
  assert.equal(take(r.tracker, Object.assign(at(200), { id: 'k2' })).add, 0, 'another campaign\'s clock');
});

test('time the GM gives is open for activities: 30 minutes is three of them', () => {
  let tr = take(linked(), at(30)).tracker;
  assert.equal(O.openTime(tr), 30);
  for (const n of ['Treat Wounds', 'Refocus', 'Repair']) { const r = O.spendActivity(tr, ch(), n, 10, Object.assign({ party: true }, auto)); assert.equal(r.add, 0); tr = r.tracker; }
  assert.deepEqual([O.openTime(tr), O.clockOf(tr).total, tr.gmClock.ahead], [0, 30, 0]);
});

test('used before the GM gave it: you are ahead, and the next time given covers that first', () => {
  let tr = O.spendActivity(linked(), ch(), 'Repair', 10, Object.assign({ party: true }, auto)).tracker;
  assert.equal(tr.gmClock.ahead, 10);
  const r = take(tr, at(30));
  assert.deepEqual([O.clockOf(r.tracker).total, O.openTime(r.tracker), r.tracker.gmClock.ahead], [30, 20, 0]);
});

test('taken back: open time goes first, then you are ahead by the rest', () => {
  let tr = take(linked(), at(30)).tracker;
  tr = O.spendActivity(tr, ch(), 'Repair', 10, Object.assign({ party: true }, auto)).tracker;
  tr = take(tr, at(10)).tracker;
  assert.deepEqual([O.openTime(tr), O.clockOf(tr).total, tr.gmClock.ahead], [0, 10, 0]);
  tr = take(tr, at(0)).tracker;
  assert.deepEqual([O.clockOf(tr).log.map((x) => x.what), tr.gmClock.ahead], [['Repair'], 10]);
  assert.equal(O.openTime(take(tr, at(10)).tracker), 0);
});

test('the GM starting it over clears yours, and time given in the same breath still comes', () => {
  const tr = take(linked(), at(40)).tracker;
  assert.equal(O.clockOf(take(tr, at(40, 0)).tracker).total, 0);
  assert.deepEqual([take(tr, at(50, 10)).add, O.openTime(take(tr, at(50, 10)).tracker)], [10, 10]);
});

test('effects the GM Aid ran down are not run down twice', () => {
  const tr = linked({ effects: [heroism(300)] });
  assert.equal(take(tr, at(10)).tracker.effects[0].until.left, 200, 'the GM Aid doesn\'t run them down: they run here');
  assert.equal(take(tr, at(10), { skip: all }).tracker.effects[0].until.left, 300, 'its own count comes with the sync');
  assert.deepEqual([O.partyDue(tr, at(30)).long, O.partyDue(tr, at(30), all).long], [['Heroism'], []]);
});

test('ahead of the GM: the effect keeps its true time once the GM Aid has counted it too', () => {
  const pc = (left) => PS.pcState({ v: 1, sync: true, counts: true, ally: 'auto', conditions: [], effects: GS.pack(heroism(left)) });
  const base = GS.theirState(pc(300));
  const tr = O.spendActivity(linked({ effects: [heroism(300)] }), ch(), 'Repair', 10, Object.assign({ party: true }, auto)).tracker;
  assert.deepEqual([tr.effects[0].until.left, tr.effects[0].until.ahead], [200, 100]);
  // the room's message has both: the clock first, then the GM Aid's count (as syncFromRoom)
  const both = GS.merge(base, GS.theirState(pc(200)), take(tr, at(10), { skip: all }).tracker).tracker.effects[0].until;
  assert.deepEqual([both.left, both.ahead], [200, undefined]);
  // the clock taken in later (it asked first): the count had come without it
  const late = take(GS.merge(base, GS.theirState(pc(200)), tr).tracker, at(10), { skip: all, late: true }).tracker.effects[0].until;
  assert.deepEqual([late.left, late.ahead], [200, undefined]);
});

test('an effect sent to the GM Aid for the first time goes with the time it has now', () => {
  const tr = O.addTime(linked({ effects: [heroism(300)] }), ch(), 10, auto).tracker, base = GS.stateOf(linked());
  const sent = GS.sent(base, GS.diff(base, tr), tr);
  assert.deepEqual([sent.effects[0].until.left, sent.effects[0].until.ahead], [200, undefined]);
  assert.equal(GS.sent(GS.stateOf(tr), { put: GS.pack(tr.effects[0]) }, tr), tr, 'one it has already keeps its count');
});

test('what the GM hears: what goes on, what filled the time, the plan', () => {
  const c = ch(), tactic = c.tactics[0];
  let tr = Object.assign(take(linked(), at(20)).tracker, { ongoing: [tactic.key], explorePlan: [{ key: 'a', id: opt(c, 'Repair').id }, { key: 'b', id: opt(c, 'Refocus').id, done: true }] });
  tr = O.spendActivity(tr, c, 'Refocus', 10, Object.assign({ party: true }, auto)).tracker;
  const d = O.doingNow(tr, c);
  assert.deepEqual(d, { ongoing: [tactic.name], did: [{ what: 'Refocus', min: 10 }], plan: [{ what: 'Repair', min: 10 }], open: 10, ahead: 0 });
  const msg = { id: 'd1', tokenId: 't', key: 'pc:v', kind: 'doing', from: 'Val' };
  assert.deepEqual(PS.doingRequest(Object.assign({}, msg, d)).did, d.did);
  assert.equal(PS.doingRequest(Object.assign({}, msg, d, { key: 'c:v' })), null);
  assert.equal(PS.doingRequest(Object.assign({}, msg, { kind: 'init', total: 21, skill: 'Stealth' })).total, 21);
  for (const total of ['21', 1e9, NaN, undefined]) assert.equal(PS.doingRequest(Object.assign({}, msg, { kind: 'init', total })), null);
  assert.equal(PS.exploreState({ v: 1, clock: { id: 'k', at: -1, total: 0, ran: 0 } }), null);
});

test('companion: passes it on only where the GM Aid takes it, with the key off the token', async () => {
  const token = (id, explore) => ({ id, type: 'IMAGE', layer: 'CHARACTER', name: 'Val', visible: true, metadata: { [OB.LINK]: { key: 'pc:' + id }, [PS.EXPLORE]: explore } });
  const items = [token('me', { v: 1, clock: at(10), init: false }), token('old')], sent = [], out = [];
  assert.equal(OB.exploreOf(OB.roomTokens(items)[0]).clock.at, 10, 'and the page gets the clock');
  let deliver;
  const obr = { player: { getId: async () => 'u', getName: async () => 'Kim', getRole: async () => 'PLAYER', getConnectionId: async () => 'c1' }, scene: { isReady: async () => true, onReadyChange() {} },
    items: { getAll: async () => items, get: async (ids) => items.filter((i) => ids.includes(i.id)), update: async () => {}, onChange() {} },
    broadcast: { send: async (channel, data) => { sent.push({ channel, data }); }, on: () => () => {} } };
  const c = CC.start({ obr, relay: 'x', code: 'y', connect: (o) => { deliver = o.onMessage; return { send: (m) => { out.push(m); return true; }, close() {} }; }, debounceMs: 0 });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  await settle();
  const doing = { type: 'doing', kind: 'doing', key: 'pc:else', ongoing: ['Scout'], did: [], plan: [], open: 0, ahead: 0, from: 'Val' };
  deliver(Object.assign({ id: 'd1', tokenId: 'me' }, doing));
  deliver(Object.assign({ id: 'd2', tokenId: 'old' }, doing));
  deliver({ type: 'doing', id: 'd3', tokenId: 'me', kind: 'init', total: 20 });
  await settle();
  assert.deepEqual(sent.map((s) => [s.channel, s.data.key, s.data.player]), [[PS.DOING, 'pc:me', 'Kim']]);
  assert.deepEqual(out.filter((m) => m.type === 'damage-result' && !m.ok).map((m) => m.id), ['d2', 'd3'], 'no clock there, and no initiative taken');
  c.stop();
});
