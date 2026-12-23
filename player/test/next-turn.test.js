/* Planning the next turn once this one has ended (O.nextTurn; the app's nextUp and planFrom). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT, getLibs } = require('./helpers.js');
const C = require('../src/character.js');
const O = require('../src/options.js');

const dir = path.join(ROOT, 'player', 'data', 'examples');
const bard = C.buildCharacter(JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /bard/i.test(f))), 'utf8')), getLibs());
const spent = () => { const tr = O.freshTracker(bard); Object.assign(tr.turn, { actionsUsed: 3, attacks: 2, reactionUsed: true }); tr.states = Object.assign({}, tr.states, { shieldRaised: true }); return tr; };

test('next turn: while the turn lasts it is the turn as it stands', () => {
  const tr = spent();
  assert.equal(O.nextTurn(tr, bard), tr);
});

test('next turn: once it has ended, every action back and no attacks, and the real turn left alone', () => {
  const ended = O.endTurn(spent()).tracker, copy = JSON.stringify(ended), next = O.nextTurn(ended, bard);
  assert.equal(next.turn.actionsUsed, 0);
  assert.equal(next.turn.attacks, 0);
  assert.equal(next.states.shieldRaised, false);
  assert.equal(JSON.stringify(ended), copy);
  assert.equal(ended.states.shieldRaised, true, 'the shield is up until the turn starts');
  assert.equal(ended.turn.reactionUsed, true);
});

test('next turn: three actions can be planned after a spent turn, and a fourth is one too many', () => {
  const ended = O.endTurn(spent()).tracker, stride = bard.options.find((o) => o.name === 'Stride'), plan = ['a', 'b', 'c', 'd'].map((key) => ({ key, id: stride.id }));
  assert.equal(O.planTurn(ended, bard, plan.slice(0, 1), {}).steps[0].view.status, 'blocked');
  assert.deepEqual(O.planTurn(O.nextTurn(ended, bard), bard, plan, {}).steps.map((s) => s.view.status), ['ready', 'ready', 'ready', 'blocked']);
});

test('stunned: the actions it took stay lost for that turn, and the turn after has all three', () => {
  const at = (n, slowed) => { const tr = O.endTurn(O.freshTracker(bard)).tracker; tr.conditions = O.addCondition(tr.conditions, 'stunned', n); if (slowed) tr.conditions = O.addCondition(tr.conditions, 'slowed', slowed); return O.newTurn(tr, bard).tracker; };
  const total = (tr) => O.actionPool(tr.conditions, tr.turn).total, stride = bard.options.find((o) => o.name === 'Stride');
  const one = at(1);
  assert.equal(total(one), 2);
  assert.equal(total(O.newTurn(one, bard).tracker), 3);
  assert.deepEqual(O.planTurn(one, bard, ['a', 'b', 'c'].map((key) => ({ key, id: stride.id })), {}).steps.map((s) => s.view.status), ['ready', 'ready', 'blocked']);
  assert.equal(total(at(1, 2)), 1, 'what stunned took counts towards slowed');
  assert.equal(total(at(2, 1)), 1);
  const five = at(5);
  assert.equal(total(five), 0);
  assert.equal(total(O.newTurn(five, bard).tracker), 1, 'the other two come off the next turn');
});
