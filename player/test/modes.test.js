/* Encounter and Exploration: the mode, what using a card costs in each, and how the page follows the table. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const EF = O.EF;
const { character, opt } = require('./helpers');

const ch = () => character('bard');
const fresh = (more) => Object.assign(O.freshTracker(ch()), more);
const lasting = (label, lasts) => EF.make({ label, lasts, mods: [{ type: 'status', value: 1, targets: ['attack'] }] }, { inTurn: true }).effect;

test('a tracker saved before modes is in an encounter', () => {
  assert.equal(O.exploring(fresh()), false);
  assert.equal(O.exploring(null), false);
  assert.strictEqual(O.turnOf(fresh({ round: 3 })).actionsUsed, 0);
});

test('exploring, a card costs no actions, attacks or reaction, and the turn stays as it was', () => {
  const trip = opt(ch(), 'Trip'), before = O.use(fresh(), trip, 1, { character: ch() });
  assert.equal(before.turn.attacks, 1);
  const out = O.setMode(before, 'exploration', ch());
  assert.deepEqual(O.contextOf(out, ch()).turn, O.freshTurn());
  const after = O.use(O.use(out, trip, 1, { character: ch() }), trip, 1, { character: ch() });
  assert.deepEqual(after.turn, before.turn);
  assert.deepEqual(O.setMode(after, 'encounter', ch()).turn, before.turn);
});

test('exploring, a use that comes back within a minute is back at once; a daily one is spent', () => {
  const o = (id, frequency) => ({ id, name: id, cost: 1, traits: [], frequency });
  const list = [o('a', 'once per round'), o('b', 'once per minute'), o('c', 'once per 10 minutes'), o('d', 'once per day')];
  let tr = fresh({ mode: 'exploration' });
  for (const x of list) tr = O.use(tr, x, 1, { character: Object.assign({}, ch(), { options: list }) });
  assert.deepEqual(tr.uses, { c: 1, d: 1 });
});

test('an activity needs no "takes longer than a turn" while exploring', () => {
  const o = opt(ch(), 'Coerce'), checks = (tr) => O.assess(o, O.contextOf(tr, ch())).checks.join();
  assert.match(checks(fresh()), /longer than a turn/);
  assert.doesNotMatch(checks(fresh({ mode: 'exploration' })), /longer than a turn/);
});

test('slots are still spent while exploring', () => {
  const spell = ch().options.find((o) => o.spell && !o.spell.cantrip && !o.traits.includes('focus'));
  const tr = O.use(fresh({ mode: 'exploration' }), spell, undefined, { character: ch() });
  assert.notDeepEqual(tr.spells.used, {});
});

test('leaving an encounter by hand clears nothing, and offers to end it when there is something to end', () => {
  const bless = lasting('Bless', '1m'), hero = lasting('Heroism', '10m');
  const out = O.setMode(fresh({ effects: [bless, hero] }), 'exploration', ch());
  assert.equal(out.effects.length, 2);
  assert.equal(out.endAsk, true);
  assert.deepEqual(O.encounterEnds(out, ch()), ['Bless']);
  assert.equal(O.setMode(fresh(), 'exploration', ch()).endAsk, undefined);
  // the link was cut in the middle of the table's encounter: it is still asked about
  assert.equal(O.setMode(fresh({ round: 3, liveSeen: true }), 'exploration', ch(), false).endAsk, true);
  assert.equal(O.setMode(fresh({ round: 3, liveSeen: true }), 'exploration', ch(), true).endAsk, undefined);
  assert.equal(O.endEncounter(out, ch()).endAsk, undefined);
  assert.equal(O.setMode(out, 'encounter', ch()).endAsk, undefined);
});

test('starting an encounter begins at round 1 with every action, and keeps effects', () => {
  const tr = O.startEncounter(Object.assign(O.newTurn(fresh({ mode: 'exploration', effects: [lasting('Heroism', '10m')] }), ch()).tracker, { endAsk: true }));
  assert.equal(tr.round, 1);
  assert.equal(tr.mode, 'encounter');
  assert.deepEqual(tr.turn, O.freshTurn());
  assert.equal(tr.effects.length, 1);
  assert.equal(tr.endAsk, undefined);
});

test('the page follows the table once for each encounter', () => {
  const live = { live: true, over: false, auto: true }, over = { live: false, over: true, auto: true }, lost = { live: false, over: false, auto: true };
  let tr = O.modeStep(fresh({ mode: 'exploration' }), live);
  assert.equal(tr.mode, 'encounter');
  assert.equal(O.modeStep(tr, live), null);
  tr = O.setMode(tr, 'exploration', ch(), true);                    // by hand, in the middle of it
  assert.equal(O.modeStep(tr, live), null);
  assert.equal(tr.endAsk, undefined);
  assert.equal(O.modeStep(tr, lost), null);                   // the link dropped
  tr = O.modeStep(Object.assign({}, tr, { effects: [lasting('Bless', '1m')] }), over);
  assert.equal(tr.mode, 'exploration');
  assert.equal(tr.endAsk, true);
  assert.equal(tr.effects.length, 1);                         // nothing cleared until the player says so
  assert.equal(O.modeStep(tr, over), null);
  assert.equal(O.modeStep(tr, live).mode, 'encounter');
});

test('with the switch off the mode stays, and the end is still offered', () => {
  const tr = O.modeStep(fresh({ mode: 'exploration' }), { live: true, auto: false });
  assert.equal(tr.mode, 'exploration');
  assert.equal(O.modeStep(Object.assign({}, tr, { round: 4 }), { over: true, auto: false }).endAsk, true);
});

test('cards go to their section on the Exploration page', () => {
  const at = (n, c) => O.exploreSection(opt(c || ch(), n), c || ch());
  assert.equal(at('Treat Wounds'), 'heal');
  assert.equal(at('Repair'), 'exploration');
  assert.equal(at('Climb'), 'skill');
  assert.equal(at('Trip'), null);
  assert.equal(at('Delay'), null);
  assert.equal(at('Raise a Shield'), null);
  const spell = (duration, time) => O.exploreSection({ name: 'X', cost: 2, traits: [], group: 'spell', spell: { duration, time } }, ch());
  assert.deepEqual([spell('1 minute'), spell('sustained up to 1 minute'), spell('10 minutes'), spell('8 hours'), spell('', '10 minutes'), spell('until your next daily preparations')], [null, null, 'spell', 'spell', 'spell', 'spell']);
  for (const o of ch().options) if (o.strike || o.cost === 'reaction') assert.equal(O.exploreSection(o, ch()), null);
});
