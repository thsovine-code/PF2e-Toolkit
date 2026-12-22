/* Your conditions and effects kept the same here and in the GM Aid (player/src/gm-sync.js), what is read off tokens for
 * it (owlbear.js), and what the companion passes on. */
const { test } = require('node:test');
const assert = require('node:assert');
const GS = require('../src/gm-sync');
const PS = require('../../shared/src/pc-sync');
const EF = require('../../shared/src/effects');
const O = require('../src/options');
const OB = require('../src/owlbear');
const CC = require('../owlbear/companion-core');

const tr = (o) => Object.assign({ conditions: [], effects: [], states: {}, turn: {} }, o);
const listed = (key, at, id) => EF.fromList(EF.LIST.find((x) => x.key === key), at || 0, { id: id || key, inTurn: true });
/* The GM Aid as far as this side sees it: a state as its token would carry it, changed the way its app changes it. */
const gm = (o) => PS.pcState(Object.assign({ v: 1, sync: true, conditions: [], effects: [], shield: false }, o));
const state = (o) => GS.theirState(gm(o));
const conds = (t) => Object.fromEntries(t.conditions.map((c) => [c.key, c.value]));

test('gm sync: every listed effect comes back from the GM Aid\'s records as it was', () => {
  for (const x of EF.LIST) x.versions.forEach((v, i) => {
    const e = listed(x.key, i), back = GS.unpack(PS.records(GS.pack(e)));
    assert.deepStrictEqual(back, JSON.parse(JSON.stringify(Object.assign({}, e, { mods: e.mods.map((m) => { const c = Object.assign({}, m); delete c.needs; return c; }) }))), x.key + ' ' + v.label);
    assert.strictEqual(GS.stateOf(tr({ effects: [back] })).effects[e.id].sig, GS.stateOf(tr({ effects: [e] })).effects[e.id].sig);
  });
  const lore = EF.make({ label: 'Study', mods: [{ type: 'status', value: 2, targets: ['skill:warfare lore'], when: 'about dragons' }], lasts: 'end-next', once: true }, { id: 'c', inTurn: true }).effect;
  assert.deepStrictEqual(GS.unpack(PS.records(GS.pack(lore))), lore);
});

test('gm sync: first link joins both lists, and the GM Aid\'s counts for what is on both', () => {
  const mine = tr({ conditions: [{ key: 'frightened', value: 1 }, { key: 'clumsy', value: 1 }, { key: 'quickened', value: 1 }], effects: [listed('bless')] });
  const theirs = state({ conditions: [{ key: 'frightened', value: 3 }, { key: 'sickened', value: 1 }], effects: [{ id: 'g1', label: 'Curse', type: 'status', value: -1, targets: ['ac'], rounds: 3 }] });
  const out = GS.merge(null, theirs, mine);
  assert.deepStrictEqual(conds(out.tracker), { frightened: 3, clumsy: 1, quickened: 1, sickened: 1 });
  assert.deepStrictEqual(out.tracker.effects.map((e) => [e.id, !!e.gm, e.source]), [['bless', false, 'Spell'], ['g1', true, 'GM']]);
  const d = GS.diff(theirs, out.tracker);
  assert.deepStrictEqual([d.conditions, d.put.map((r) => r.key), d.drop], [[{ key: 'clumsy', value: 1 }], ['bless'], []], 'quickened isn\'t one the GM Aid knows');
});

test('gm sync: each side\'s own changes stand; both changed: the GM\'s', () => {
  const base = state({ conditions: [{ key: 'frightened', value: 2 }, { key: 'sickened', value: 2 }, { key: 'clumsy', value: 1 }], effects: GS.pack(listed('bless')) });
  // here: sickened gone, clumsy 2, Heroism on.  There: frightened 1, clumsy 3, Bless taken off.
  const mine = tr({ conditions: [{ key: 'frightened', value: 2 }, { key: 'clumsy', value: 2 }], effects: [listed('bless'), listed('heroism')] });
  const theirs = state({ conditions: [{ key: 'frightened', value: 1 }, { key: 'sickened', value: 2 }, { key: 'clumsy', value: 3 }] });
  const out = GS.merge(base, theirs, mine);
  assert.deepStrictEqual(conds(out.tracker), { frightened: 1, clumsy: 3 });
  assert.deepStrictEqual(out.tracker.effects.map((e) => e.id), ['heroism']);
  assert.deepStrictEqual(out.off, ['Bless']);
  const d = GS.diff(theirs, out.tracker);
  assert.deepStrictEqual([d.conditions, d.put.map((r) => r.key), d.drop], [[{ key: 'sickened', value: 0 }], ['heroism'], []]);
  assert.strictEqual(GS.merge(base, base, mine).tracker, mine, 'nothing new there: nothing changes here');
});

test('gm sync: what a condition brings comes and goes with it', () => {
  const on = GS.merge(state(), state({ conditions: [{ key: 'prone', value: 1 }, { key: 'off-guard', value: 1 }] }), tr());
  assert.deepStrictEqual(conds(on.tracker), { prone: 1, 'off-guard': 1 });
  assert.strictEqual(GS.diff(state({ conditions: [{ key: 'prone', value: 1 }, { key: 'off-guard', value: 1 }] }), on.tracker), null);
  const off = GS.merge(state({ conditions: [{ key: 'prone', value: 1 }, { key: 'off-guard', value: 1 }] }), state(), on.tracker);
  assert.deepStrictEqual(conds(off.tracker), {});
});

test('gm sync: rounds left are the GM Aid\'s once it counts, and are never sent', () => {
  const at = (n) => Object.assign(listed('bless'), { until: { at: 'start', left: n, length: 10 } });
  const mine = tr({ effects: [at(10)] });
  assert.strictEqual(GS.merge(state({ effects: GS.pack(at(10)) }), state({ effects: GS.pack(at(7)) }), mine).tracker.effects[0].until.left, 7);
  const ahead = tr({ effects: [at(8)] });
  assert.strictEqual(GS.merge(state({ effects: GS.pack(at(10)) }), state({ effects: GS.pack(at(10)) }), ahead).tracker, ahead, 'counted here outside its encounter');
  assert.strictEqual(GS.diff(state({ effects: GS.pack(at(10)) }), ahead), null);
  assert.strictEqual(GS.signature(mine), GS.signature(ahead));
  // with the GM Aid counting, your turns don't run them down as well; without it, they do
  const t = O.freshTracker(); t.effects = [at(5)];
  assert.strictEqual(O.newTurn(t, { options: [] }, { gmCounts: true }).tracker.effects[0].until.left, 5);
  assert.strictEqual(O.newTurn(t, { options: [] }).tracker.effects[0].until.left, 4);
});

test('gm sync: frightened the GM lowered as your turn ended isn\'t lowered again here', () => {
  const t = O.freshTracker(); t.conditions = [{ key: 'frightened', value: 2 }];
  const two = state({ conditions: [{ key: 'frightened', value: 2 }] }), one = state({ conditions: [{ key: 'frightened', value: 1 }] });
  const got = GS.merge(two, one, t, { notMyTurn: true }).tracker;
  assert.strictEqual(O.newTurn(got, { options: [] }).tracker.conditions[0].value, 1);
  assert.strictEqual(O.endTurn(GS.merge(two, one, t, {}).tracker).tracker.conditions.length, 0, 'lowered during your turn: your turn\'s end still counts');
});

test('gm sync: the shield, and gear the GM Aid hasn\'t heard of', () => {
  const up = tr({ states: { shieldRaised: true } });
  assert.strictEqual(GS.diff(state(), up).shield, true);
  assert.strictEqual(GS.diff(state({ shield: null }), up), null, 'a PC with no shield bonus there');
  assert.strictEqual(GS.merge(state({ shield: true }), state({ shield: false }), up).tracker.states.shieldRaised, false);
  const gear = PS.gear({ ac: 3, skills: { stealth: 1 } });
  assert.deepStrictEqual(GS.diff(state(), tr(), { mine: gear, theirs: null }).gear, gear);
  assert.strictEqual(GS.diff(state(), tr(), { mine: gear, theirs: PS.gear({ skills: { stealth: 1 }, ac: 3 }) }), null);
  assert.strictEqual(GS.diff(state(), tr(), { mine: PS.gear({}), theirs: null }), null);
});

test('gm sync: Undo of something of yours keeps what the GM did since', () => {
  const before = tr({ conditions: [{ key: 'clumsy', value: 1 }] });                     // on the undo list, from before Bless
  const base = state({ conditions: [{ key: 'clumsy', value: 1 }], effects: GS.pack(listed('bless')) });
  const theirs = state({ conditions: [{ key: 'clumsy', value: 1 }, { key: 'sickened', value: 1 }], effects: GS.pack(listed('bless')) });
  const undone = GS.merge(base, theirs, before).tracker;
  assert.deepStrictEqual([conds(undone), undone.effects.length], [{ clumsy: 1, sickened: 1 }, 0]);
  assert.deepStrictEqual(GS.diff(theirs, undone).drop, ['bless']);
});

test('gm sync: an effect given to an ally says whose turns it runs on, and never comes switched on', () => {
  const e = Object.assign(listed('guidance'), { armed: true, until: { at: 'start', left: 1, length: 1 } });
  assert.ok(GS.gift(e).every((r) => !r.armed && r.group === 'guidance'));
  const got = GS.unpack(GS.gift(e).map((r) => PS.record(Object.assign({}, r, { by: 'pc:v', byName: 'Val' }))));
  assert.strictEqual(EF.leftText(got), 'until Val\'s next turn starts');
});

const token = (id, name, key, meta) => ({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, metadata: Object.assign({ [OB.LINK]: { key } }, meta) });
const B = { health: 10, 'max health': 20 };
const room = () => [
  token('me', 'Val', 'pc:v', { [OB.PC]: { v: 1, sync: true, ally: 'auto' }, [OB.BUBBLES]: B }),
  token('ky', 'Kyra', 'pc:k', { [OB.PC]: { v: 1, sync: true, ally: 'auto', conditions: [{ key: 'prone', value: 1 }], effects: [] }, [OB.BUBBLES]: B }),
  token('old', 'Harsk', 'pc:h', { [OB.BUBBLES]: B }),
  token('wolf', 'Wolf', 'c:w', { [OB.TARGET]: { v: 1, stance: 'ally', ac: 15, ally: 'ask', conditions: [] } }),
  token('gob', 'Goblin', 'c:g', { [OB.TARGET]: { v: 1, stance: 'enemy', ac: 15, ally: 'auto', conditions: [] } }),
  token('dead', 'Hawk', 'c:h', { [OB.TARGET]: { v: 1, stance: 'ally', ac: 15, ally: 'auto', conditions: [{ key: 'dead', value: null }] } })
];
test('owlbear: allies are the other PCs and living creatures on your side, where the GM allows it', () => {
  assert.deepStrictEqual(OB.allies(OB.roomTokens(room()), 'me').map((a) => [a.name, a.mode, a.hp, a.conditions.length]), [['Kyra', 'auto', 10, 1], ['Wolf', 'ask', null, 0]]);
  assert.strictEqual(OB.pcOf(room()[4]), null, 'a creature is never a PC');
});

test('companion: passes on changes to your own PC and help for allies, with keys off the tokens', async () => {
  const sent = [], out = [];
  let deliver;
  const items = room();
  const obr = { player: { getId: async () => 'u', getName: async () => 'Kim', getRole: async () => 'PLAYER', getConnectionId: async () => 'c1' }, scene: { isReady: async () => true, onReadyChange() {} },
    items: { getAll: async () => items, get: async (ids) => items.filter((i) => ids.includes(i.id)), update: async () => {}, onChange() {} },
    broadcast: { send: async (channel, data) => { sent.push({ channel, data }); }, on: () => () => {} } };
  const c = CC.start({ obr, relay: 'x', code: 'y', connect: (o) => { deliver = o.onMessage; return { send: (m) => { out.push(m); return true; }, close() {} }; }, debounceMs: 0 });
  const settle = () => new Promise((r) => setTimeout(r, 10));
  await settle();
  deliver({ type: 'pc-change', id: 'g1', tokenId: 'me', key: 'pc:someone-else', conditions: [{ key: 'prone', value: 1 }], put: [], drop: [], from: 'Val' });
  await settle();
  assert.deepStrictEqual([sent[0].channel, sent[0].data.key, sent[0].data.player], [PS.CHANGE, 'pc:v', 'Kim']);
  deliver({ type: 'ally', id: 'a1', tokenId: 'me', kind: 'heal', amount: 9, targets: ['ky', 'gob', 'wolf'], title: 'Heal', from: 'Val' });
  await settle();
  assert.deepStrictEqual([sent[1].channel, sent[1].data.by, sent[1].data.targets.map((t) => t.key)], [PS.ALLY, 'pc:v', ['pc:k', 'c:w']], 'never the enemy');
  deliver({ type: 'ally', id: 'a2', tokenId: 'me', kind: 'heal', amount: 9, targets: ['gob'], from: 'Val' });
  deliver({ type: 'pc-change', id: 'g2', tokenId: 'old', conditions: [{ key: 'prone', value: 1 }], put: [], drop: [] });
  await settle();
  assert.strictEqual(sent.length, 2);
  assert.deepStrictEqual(out.filter((m) => m.type === 'damage-result' && !m.ok).map((m) => m.id).sort(), ['a2', 'g2']);
  c.stop();
});
