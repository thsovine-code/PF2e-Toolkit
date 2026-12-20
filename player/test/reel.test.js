/* The roll highlight's reel (player/src/reel.js): how long each number stays up as it slows, and the stand-ins. */
const test = require('node:test');
const assert = require('node:assert');
const RL = require('../src/reel');

test('reel: it slows on an ease-out curve and lands in about a second', () => {
  const steps = RL.landing(1000);
  const total = steps.reduce((t, d) => t + d, 0);
  assert.ok(total >= 1000 && total < 1000 + RL.SLOW_MS, 'about a second: ' + total);
  assert.strictEqual(steps[0], RL.SPIN_MS, 'starts at full speed');
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] >= steps[i - 1], 'never speeds up again');
  assert.ok(steps[steps.length - 1] > steps[0] * 3, 'ends slow');
});

test('reel: blurred at full speed, sharp once slowed', () => {
  assert.strictEqual(RL.blurFor(RL.SPIN_MS), RL.BLUR_PX);
  assert.strictEqual(RL.blurFor(RL.SLOW_MS), 0);
  assert.ok(RL.blurFor(120) < RL.BLUR_PX && RL.blurFor(120) > 0);
});

test('reel: stand-in numbers stay in the range and never repeat the last one', () => {
  let last = null;
  for (let i = 0; i < 300; i++) {
    const n = RL.between(5, 24, last);
    assert.ok(n >= 5 && n <= 24 && Number.isInteger(n));
    assert.notStrictEqual(n, last);
    last = n;
  }
  assert.strictEqual(RL.between(7, 7, 7), 7, 'a fixed result (Assurance) has nothing else to show');
  assert.strictEqual(RL.between(10, 1, null, () => 0), 1, 'a range given backwards');
  assert.deepStrictEqual(RL.checkRange(11), [12, 31]);
});

test('reel: a check\'s modifier pops up signed, with a real minus sign', () => {
  assert.strictEqual(RL.modText(10), '+10');
  assert.strictEqual(RL.modText(0), '+0');
  assert.strictEqual(RL.modText(-2), '\u22122');
  assert.strictEqual(RL.modText(null), '');
  assert.ok(RL.NAT_HOLD_MS + RL.MOD_MS < 1000, 'the die and the modifier add under a second to the landing');
});
