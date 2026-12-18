/* Dice rolled elsewhere (Dice+, through the Bone Ledger's Owlbear companion) fed into the shared rules (src/remote-dice.js).
 * A copy of the GM Aid's module: keep the two the same. */
const test = require('node:test');
const assert = require('node:assert');
const RD = require('../src/remote-dice');
const D = require('../src/dice');
const R = require('../src/rules');

test('remote dice: a dry run finds the dice a damage roll needs, and they become Dice+ notation', () => {
  const dmg = (rng) => R.rollWeaponDamage({ entries: [{ formula: '2d6+3' }, { formula: '1d4' }], evaluation: null, crit: true, traits: ['deadly-d10'], rng, dice: D });
  const sides = RD.sidesOf(dmg);
  assert.deepStrictEqual(sides, [6, 6, 4, 10], 'deadly adds its die on a critical hit');
  assert.strictEqual(RD.notation(sides, 0), '2d6+1d4+1d10');
  assert.strictEqual(RD.notation([], 5), '', 'nothing to roll');
  assert.strictEqual(RD.notation(new Array(101).fill(6), 0), '', 'too many dice to send');
});

test('remote dice: the dice Dice+ rolled play the same roll again, and only the dice asked for are taken', () => {
  const two = RD.check([6, 4, 6], [[6, 2], [6, 5], [4, 4]]);
  assert.ok(!two.error);
  assert.strictEqual(D.roll('2d6+1d4', RD.queue(two.values)).total, 11);
  const run = (rng) => R.rollWeaponDamage({ entries: [{ formula: '2d6+3', type: 'fire' }], evaluation: null, crit: false, traits: [], rng, dice: D });
  const ok = RD.check(RD.sidesOf(run), [[6, 6], [6, 1]]);
  assert.strictEqual(run(RD.queue(ok.values)).total, 10);
  assert.match(RD.check([6], [[6, 7]]).error, /cannot read/, 'a face the die does not have');
  assert.match(RD.check([6], [[8, 3]]).error, /different dice/);
  assert.match(RD.check([6], [[6, 3], [6, 4]]).error, /2 dice, not 1/);
  assert.strictEqual(RD.label('', 'Fireball · DC 22 Reflex (basic)'), 'Fireball · DC 22 Reflex (basic)');
  assert.strictEqual(RD.label('', 'x'.repeat(60)).length, 40);
});
