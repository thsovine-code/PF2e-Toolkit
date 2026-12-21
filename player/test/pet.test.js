/* Pets (animal companions, familiars, other minions): their cards on their owner, their actions from Command, a mature
 * companion's one action without one, their own multiple attack penalty, Support, and the plan. (companion.test.js is
 * the Owlbear companion extension's.) The pet is made here, shaped as companionFromPdf makes one, so this runs without
 * the (private) pet PDFs; pdf-import.test.js reads a real one. */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const O = require('../src/options');
const { character } = require('./helpers');

const bear = (more) => Object.assign({
  id: 'pet-bruno', name: 'Bruno', species: 'Mature Bear', level: 4, mature: true, hpMax: 50,
  sheet: { name: 'Bruno - Mature Bear', level: 4, traits: ['minion', 'animal'], speeds: [{ type: 'land', value: 35 }, { type: 'swim', value: 20 }],
    strikes: [
      { id: 's0', name: 'Jaws', attackType: 'melee', bonus: 10, traits: [], damage: [{ formula: '2d8+4', type: 'piercing' }] },
      { id: 's1', name: 'Claw', attackType: 'melee', bonus: 10, traits: ['agile'], damage: [{ formula: '2d6+4', type: 'slashing' }] }],
    abilities: [{ name: 'Support Benefit', actionType: 'passive', actions: null, text: 'Support Benefit Your bear mauls your enemies when you create an opening. Until the start of your next turn, each time you hit a creature in the bear\'s reach with a Strike, the creature takes 1d8 slashing damage. If your bear is nimble or savage, the slashing damage increases to 2d8.' }] }
}, more);
const owner = (comp) => C.attachCompanions(character('ranger'), [comp || bear()]);
const card = (ch, id) => ch.options.find((o) => o.id === 'pet:pet-bruno:' + id);
const view = (ch, tr, id) => O.assess(card(ch, id), O.contextOf(tr, ch));
const doIt = (ch, tr, id) => O.use(tr, card(ch, id), undefined, { character: ch });

test('a pet\'s cards join its owner\'s: Command, its Strikes, its moves, Support and Another action', () => {
  const ch = owner();
  assert.deepStrictEqual(ch.companions.map((c) => [c.name, c.mature]), [['Bruno', true]]);
  const mine = ch.options.filter((o) => o.group === 'companion');
  assert.deepStrictEqual(mine.map((o) => o.name), ['Command Bruno', 'Jaws', 'Claw', 'Stride', 'Swim', 'Step', 'Support', 'Another action']);
  assert.strictEqual(card(ch, 'command').command, 'pet-bruno', 'Command is the owner\'s action');
  assert.ok(!card(ch, 'command').pet);
  assert.deepStrictEqual([card(ch, 'strike:s1').strike.agile, card(ch, 'strike:s1').strike.pet, card(ch, 'strike:s1').pet], [true, true, 'pet-bruno']);
  assert.strictEqual(C.attachCompanions(ch, [bear()]).options.length, ch.options.length, 'attaching again does not add its cards twice');
  assert.ok(!O.offTurnStrikes(ch, O.freshTracker(ch)).some((x) => x.o.pet), 'its Strikes are not the owner\'s reactions');
});

test('Command: one of your actions gives it two, once per turn', () => {
  const ch = owner();
  let tr = O.freshTracker(ch);
  assert.strictEqual(view(ch, tr, 'strike:s0').status, 'check', 'mature: a Strike without a command, with a word on what that costs');
  assert.strictEqual(view(ch, tr, 'step').status, 'blocked', 'but not a Step');
  assert.match(view(ch, tr, 'step').reasons[0], /Command it first/);
  tr = O.use(tr, card(ch, 'command'), undefined, { character: ch });
  assert.strictEqual(tr.turn.actionsUsed, 1, 'Command is one of yours');
  assert.strictEqual(O.petStatus(ch, tr.turn, 'pet-bruno').granted, 2);
  assert.strictEqual(view(ch, tr, 'step').status, 'ready');
  const again = O.assess(card(ch, 'command'), O.contextOf(tr, ch));
  assert.deepStrictEqual([again.status, again.reasons[0]], ['blocked', 'Bruno has been commanded this turn: once per turn.']);
  tr = doIt(ch, doIt(ch, tr, 'stride'), 'strike:s0');
  assert.strictEqual(tr.turn.actionsUsed, 1, 'its actions are not yours');
  assert.strictEqual(O.petStatus(ch, tr.turn, 'pet-bruno').left, 0);
  assert.match(view(ch, tr, 'strike:s1').reasons[0], /has used both its actions/);
  // pressed anyway: still only 2
  const twice = O.use(tr, card(ch, 'command'), undefined, { character: ch });
  assert.strictEqual(O.petStatus(ch, twice.turn, 'pet-bruno').granted, 2, 'a second Command gives no more');
  // a pip given back takes the Command back
  const back = O.giveBackAction(O.use(O.freshTracker(ch), card(ch, 'command'), undefined, { character: ch }), ch);
  assert.deepStrictEqual([back.turn.actionsUsed, O.petStatus(ch, back.turn, 'pet-bruno').granted], [0, 0]);
});

test('its actions come straight after the Command: an action of yours ends them, a free action does not', () => {
  const ch = owner();
  const stride = ch.options.find((o) => o.name === 'Stride' && !o.pet);
  const release = { id: 'x:release', name: 'Release', cost: 'free', traits: ['manipulate'], text: '' };
  let tr = O.use(O.freshTracker(ch), card(ch, 'command'), undefined, { character: ch });
  tr = O.use(tr, release, undefined, { character: ch });
  assert.strictEqual(view(ch, tr, 'strike:s0').status, 'ready', 'a free action of yours in between is fine');
  tr = doIt(ch, tr, 'strike:s0');
  tr = O.use(tr, stride, undefined, { character: ch });
  const st = O.petStatus(ch, tr.turn, 'pet-bruno');
  assert.deepStrictEqual([st.open, st.left, st.lost], [false, 0, 1]);
  const v = view(ch, tr, 'strike:s1');
  assert.deepStrictEqual([v.status, v.reasons[0]], ['blocked', 'Its actions come straight after your Command, and you have acted since: 1 lost.']);
  // the mature action has no such rule: any time in your turn
  let t2 = O.use(O.freshTracker(ch), stride, undefined, { character: ch });
  assert.strictEqual(view(ch, t2, 'strike:s0').status, 'check');
});

test('the basic Command an Animal commands the one animal companion too', () => {
  const ch = owner();
  const cmd = ch.options.find((o) => o.name === 'Command an Animal');
  assert.ok(cmd, 'the ranger has the basic action');
  assert.strictEqual(O.commandOf(cmd, ch), 'pet-bruno');
  const tr = O.use(O.freshTracker(ch), cmd, undefined, { character: ch });
  assert.strictEqual(O.petStatus(ch, tr.turn, 'pet-bruno').granted, 2);
  assert.strictEqual(O.commandOf(cmd, character('ranger')), null, 'without a pet it is only itself');
});

test('mature: one Stride or Strike without a command, and then no command this round', () => {
  const ch = owner();
  let tr = doIt(ch, O.freshTracker(ch), 'move:swim');
  const st = O.petStatus(ch, tr.turn, 'pet-bruno');
  assert.deepStrictEqual([st.matureUsed, st.used, st.over], [true, 0, 0], 'not counted against commanded actions');
  assert.match(view(ch, tr, 'strike:s0').reasons[0], /used its one action without a command/);
  const cmd = O.assess(card(ch, 'command'), O.contextOf(tr, ch));
  assert.strictEqual(cmd.status, 'blocked', 'greyed, still there to press');
  assert.match(cmd.reasons[0], /no command this round/);
  tr = O.newTurn(tr, ch).tracker;
  assert.strictEqual(view(ch, tr, 'strike:s0').status, 'check', 'back next round');
  // a companion that isn't mature has no action without a command
  const young = owner(bear({ mature: false, species: 'Bear', sheet: Object.assign({}, bear().sheet, { name: 'Bruno - Bear' }) }));
  assert.match(view(young, O.freshTracker(young), 'strike:s0').reasons[0], /Command Bruno first/);
});

test('its own multiple attack penalty: -5 then -10, or -4 then -8 with an agile Claw; yours stays as it was', () => {
  const ch = owner();
  let tr = O.use(O.freshTracker(ch), card(ch, 'command'), undefined, { character: ch });
  assert.strictEqual(view(ch, tr, 'strike:s0').roll.bonus, 10);
  tr = doIt(ch, tr, 'strike:s0');
  assert.deepStrictEqual([view(ch, tr, 'strike:s0').roll.bonus, view(ch, tr, 'strike:s1').roll.bonus], [5, 6]);
  assert.strictEqual(tr.turn.attacks, 0, 'its attacks are not yours');
  tr = doIt(ch, tr, 'strike:s1');
  assert.deepStrictEqual([view(ch, tr, 'strike:s0').roll.bonus, view(ch, tr, 'strike:s1').roll.bonus], [0, 2]);
  const sv = O.strikeView(card(ch, 'strike:s0'), ch, tr, O.loadout(ch, tr.held));
  assert.deepStrictEqual(sv.damage.map((d) => d.formula), ['2d8+4'], 'its damage is its own: no extras of yours');
});

test('Support: its first action, moves only after it, and its damage on your Strikes until your next turn', () => {
  const ch = owner();
  let tr = O.use(O.freshTracker(ch), card(ch, 'command'), undefined, { character: ch });
  assert.ok(O.extrasOf(ch).some((x) => x.id === 'support:pet-bruno' && x.formula === '1d8'), 'the extra is known');
  tr = doIt(ch, tr, 'support');
  assert.ok(tr.extras.on.includes('support:pet-bruno'), 'switched on');
  assert.strictEqual(view(ch, tr, 'stride').status, 'ready', 'it can still move');
  assert.match(view(ch, tr, 'strike:s0').reasons.join(' '), /After Support it can only move/);
  const pc = ch.options.find((o) => o.strike && !o.pet);
  assert.ok(O.strikeView(pc, ch, tr, O.loadout(ch, tr.held)).damage.some((d) => d.label === 'Support: Bruno'), 'on your Strike');
  tr = O.newTurn(tr, ch).tracker;
  assert.ok(!tr.extras.on.includes('support:pet-bruno'), 'off at the start of your next turn');
  // after a Strike it can't Support
  let t2 = O.use(O.freshTracker(ch), card(ch, 'command'), undefined, { character: ch });
  t2 = doIt(ch, t2, 'strike:s0');
  assert.match(view(ch, t2, 'support').reasons[0], /first action/);
});

test('This turn: its steps between yours, each assessed as the turn would stand by then', () => {
  const ch = owner();
  const plan = (ids) => ids.map((id, i) => ({ key: 'k' + i, id: 'pet:pet-bruno:' + id }));
  const res = O.planTurn(O.freshTracker(ch), ch, plan(['strike:s0', 'command', 'strike:s0']), {});
  assert.deepStrictEqual(res.steps.map((s) => s.view.status), ['check', 'blocked', 'blocked'], 'a mature Strike first, then no command, and nothing after it');
  const stride = ch.options.find((o) => o.name === 'Stride' && !o.pet);
  const mixed = plan(['command', 'strike:s0']).concat({ key: 'y', id: stride.id }, { key: 'z', id: 'pet:pet-bruno:strike:s1' });
  assert.deepStrictEqual(O.planTurn(O.freshTracker(ch), ch, mixed, {}).steps.map((s) => s.view.status), ['ready', 'ready', 'ready', 'blocked'],
    'your Stride between its actions ends them');
  const r2 = O.planTurn(O.freshTracker(ch), ch, plan(['command', 'strike:s0', 'strike:s1', 'strike:s1']), {});
  assert.deepStrictEqual(r2.steps.map((s) => s.view.status), ['ready', 'ready', 'ready', 'blocked']);
  assert.deepStrictEqual(r2.steps.slice(1, 3).map((s) => s.view.roll.bonus), [10, 6], 'the Claw after the Jaws: -4, agile');
  assert.deepStrictEqual(r2.steps[1].view.sv.damage.map((d) => d.formula), ['2d8+4']);
  assert.strictEqual(r2.end.turn.actionsUsed, 1);
  assert.strictEqual(O.petStatus(ch, r2.end.turn, 'pet-bruno').over, 1, 'the step past what it was given shows as over');
});
