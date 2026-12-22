/* The This exploration plan, what goes on while travelling, and rolling initiative from it. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const EF = O.EF;
const { character, opt } = require('./helpers');

const ch = () => character('bard');
const fresh = (more) => Object.assign(O.freshTracker(ch()), { mode: 'exploration' }, more);
const having = (...feats) => Object.assign({}, ch(), { passives: ch().passives.concat(feats.map((f) => (typeof f === 'string' ? { id: f, name: f, text: '' } : f))) });
const says = (text, more) => having(Object.assign({ id: 'f', name: 'F', cost: null, text }, more));
const id = (n) => opt(ch(), n).id;
const steps = (...list) => list.map((x, i) => (typeof x === 'string' ? { key: 's' + i, id: id(x) } : Object.assign({ key: 's' + i }, x, { id: id(x.n) })));
const on = { durations: true, uses: true };

test('plan: what each activity takes, what it shares and fills, and what it would end', () => {
  const heroism = EF.make({ label: 'Heroism', lasts: '10m', mods: [{ type: 'status', value: 1, targets: ['attack'] }] }, { inTurn: true }).effect;
  const tr = fresh({ effects: [heroism] }), before = JSON.stringify(tr);
  const p = O.planExplore(tr, ch(), steps('Treat Wounds', { n: 'Repair', share: true }, 'Identify Alchemy', 'Coerce'), on);
  assert.deepEqual(p.steps.map((s) => [s.min, s.add, s.shared]), [[10, 10, null], [10, 0, 'Treat Wounds'], [10, 10, null], [0, 0, null]]);
  assert.deepEqual([p.add, p.start, O.clockOf(p.end).total], [20, 0, 20]);
  assert.deepEqual(p.steps.map((s) => s.ends), [['Heroism'], [], [], []]);
  assert.match(p.steps[3].note, /at least 1 minute/);
  assert.equal(JSON.stringify(tr), before);
  const open = O.planExplore(O.addTime(fresh(), ch(), 10).tracker, ch(), steps('Repair', 'Refocus'), on);
  assert.deepEqual([open.steps.map((s) => [s.open, s.add]), open.add], [[[10, 0], [0, 10]], 10]);
});

test('plan: a step sees what the ones before it did, and done ones are left out', () => {
  const plan = steps({ n: 'Treat Wounds', patients: ['bob'] }, { n: 'Treat Wounds', patients: ['bob'] });
  const p = O.planExplore(fresh(), ch(), plan, on);
  assert.deepEqual([p.steps[0].waits.length, p.steps[1].waits.map((w) => w.left)], [0, [50]]);
  assert.equal(O.planExplore(fresh(), ch(), [Object.assign({ done: true }, plan[0]), plan[1]], on).add, 10);
  assert.deepEqual(O.planExplore(fresh(), ch(), undefined, on).steps, []);
  assert.deepEqual(O.newDay(fresh({ explorePlan: [{ key: 'a', done: true }, { key: 'b' }] })).explorePlan, [{ key: 'b' }]);
});

test('which cards are activities', () => {
  for (const n of ['Treat Wounds', 'Coerce', 'Refocus', 'Gather Information']) assert.equal(O.isActivity(opt(ch(), n), ch()), true, n);
  for (const n of ['Trip', 'Stride', 'Recall Knowledge']) assert.equal(O.isActivity(opt(ch(), n), ch()), false, n);
});

test('ongoing: one at a time, two with a feat that says so', () => {
  assert.ok(ch().tactics.find((t) => t.key === 'search' && t.text));
  const go = (c, ...keys) => keys.reduce((tr, k) => O.toggleOngoing(tr, c, k), fresh()).ongoing;
  assert.deepEqual(go(ch(), 'scout', 'avoid notice'), ['avoid notice']);
  assert.deepEqual(go(ch(), 'scout', 'scout'), []);
  assert.deepEqual(go(having('Ambush Hunter'), 'scout', 'avoid notice'), ['scout', 'avoid notice']);
  assert.deepEqual(go(having('Ambush Hunter'), 'scout', 'search'), ['search']);
  assert.deepEqual(go(having('Ongoing Investigation'), 'investigate', 'search'), ['investigate', 'search']);
  assert.deepEqual(go(having('Ongoing Investigation'), 'investigate', 'search', 'defend'), ['defend']);
});

test('initiative: Perception, or Stealth when Avoiding Notice, or the skill picked', () => {
  const plain = O.initiative(fresh(), ch());
  assert.deepEqual([plain.skill, plain.bonus], ['perception', ch().sheet.perception.mod]);
  assert.equal(O.initiative(fresh({ ongoing: ['avoid notice'] }), ch()).skill, 'stealth');
  assert.equal(O.initiative(fresh({ ongoing: ['avoid notice'], init: { skill: 'survival' } }), ch()).skill, 'survival');
  assert.equal(O.initiative(fresh({ conditions: [{ key: 'frightened', value: 2 }] }), ch()).bonus, plain.bonus - 2);
  assert.ok(plain.choices.length > 10);
});

test('initiative: Scout, yours or an ally\'s, once', () => {
  const base = O.initiative(fresh(), ch()).bonus, by = (more, c) => O.initiative(fresh(more), c || ch()).bonus - base;
  assert.equal(by({ ongoing: ['scout'] }), 1);
  const two = says('When you Scout, you grant your party a +2 circumstance bonus to initiative rolls instead of the normal +1.');
  assert.equal(by({ ongoing: ['scout'] }, two), 2);
  assert.equal(by({}, two), 0);
  assert.equal(by({ ongoing: ['scout'], init: { ally: 2 } }), 2);
  assert.equal(by({ ongoing: ['scout'] }, says('You gain a +2 circumstance bonus to initiative rolls.')), 2);      // circumstance bonuses don't add up
  assert.equal(O.scoutBonus(says('The bonus to initiative you grant when you Scout is +2 instead of +1.')).value, 2);
  assert.equal(O.scoutBonus(says('When using the Scout exploration activity, you grant your allies a +2 circumstance bonus to their initiative rolls instead of a +1 circumstance bonus.')).value, 2);
});

test('initiative: what feats add, always, with one skill, or only sometimes', () => {
  const b = (text) => O.initiativeBonuses(says(text)).map((x) => [x.type, x.value, x.skill, !!x.when]);
  assert.deepEqual(b('You gain a +2 circumstance bonus to initiative rolls.'), [['circumstance', 2, null, false]]);
  assert.deepEqual(b('In addition, you gain a +2 circumstance bonus to Perception checks for initiative, making you faster to react during combat.'), [['circumstance', 2, 'perception', false]]);
  assert.deepEqual(b('You gain a +2 circumstance bonus to Perception checks made as initiative rolls.'), [['circumstance', 2, 'perception', false]]);
  assert.deepEqual(b('You gain a +2 circumstance bonus to initiative rolls when using Perception, and when you\'re Scouting, you grant your allies a +2 circumstance bonus instead of +1.'), [['circumstance', 2, 'perception', false]]);
  assert.deepEqual(b('You gain a +1 circumstance bonus to AC and saves against hazards, and to all of your initiative rolls.'), [['circumstance', 1, null, false]]);
  assert.deepEqual(b('Additionally, you gain a +1 circumstance bonus to initiative checks when you roll Deception for initiative.'), [['circumstance', 1, 'deception', false]]);
  assert.deepEqual(b('You gain a +2 status bonus to Perception checks made to Seek and when using Perception for your initiative roll. At 12th level, this status bonus increases to +3, and at 20th level, to +4.'), [['status', 2, 'perception', false]]);
  assert.deepEqual(b('You gain a +1 circumstance bonus to initiative rolls in encounters against fiends, and if you tie with a fiend\'s initiative roll, you go first.'), [['circumstance', 1, null, true]]);
  assert.deepEqual(b('When aboard a boat, you gain a +2 status bonus to all initiative rolls.'), [['status', 2, null, true]]);
  assert.deepEqual(b('Each ally within 20 feet gains a +2 status bonus to their initiative roll.'), []);
  assert.deepEqual(O.initiativeBonuses(says('You gain a +2 circumstance bonus to your initiative roll.', { cost: 'free' })), []);
  const c = says('You gain a +1 circumstance bonus to initiative rolls in encounters against fiends.'), base = O.initiative(fresh(), c);
  assert.deepEqual(base.sometimes.map((x) => x.on), [false]);
  assert.equal(O.initiative(fresh({ init: { on: ['f'] } }), c).bonus, base.bonus + 1);
});

test('starting the encounter: Defend raises the shield until your first turn, which is round 1', () => {
  const c = ch(), held = [{ id: c.shields[0].id, hands: 1 }], tr = fresh({ held, ongoing: ['defend'], explorePlan: [{ key: 'a', done: true }] });
  const go = O.startEncounter(tr, { character: c, carry: true, total: 17 });
  assert.deepEqual([go.mode, go.states.shieldRaised, go.turn.ended, go.round, go.init.total, go.explorePlan], ['encounter', true, true, 0, 17, []]);
  const first = O.newTurn(go, c).tracker;
  assert.deepEqual([first.round, first.states.shieldRaised, !!first.turn.ended], [1, false, false]);
  assert.equal(!!O.startEncounter(tr, { character: c, carry: false }).states.shieldRaised, false);
  assert.equal(!!O.startEncounter(Object.assign({}, tr, { held: [] }), { character: c, carry: true }).states.shieldRaised, false);
  assert.match(O.initiative(Object.assign({}, tr, { held: [] }), c).notes.join(), /no shield in hand/);
  const live = O.modeStep(tr, { live: true, auto: true, carry: true, character: c });
  assert.deepEqual([live.mode, live.states.shieldRaised, live.turn.ended], ['encounter', true, true]);
  assert.equal(O.startEncounter(fresh()).round, 1);
  assert.equal(O.newTurn(fresh({ mode: 'encounter' }), c).tracker.round, 2);
});

test('a live fight after initiative was rolled by hand keeps the number', () => {
  const rolled = O.startEncounter(fresh({ ongoing: ['defend'] }), { character: ch(), carry: true, total: 21 });
  const live = O.modeStep(rolled, { live: true, auto: true, carry: true, character: ch() });
  assert.deepEqual([live.init.total, live.round, live.turn.ended], [21, 0, true]);
  assert.equal(O.endEncounter(live, ch()).init.total, undefined);
});
