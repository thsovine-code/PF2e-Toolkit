const test = require('node:test');
const assert = require('node:assert');
const SA = require('../src/skill-actions');
const R = require('../src/rules');

test('skill actions: each skill has its own, any Lore recalls knowledge, and the rest only roll against a DC', () => {
  const names = (s) => SA.actionsFor(s).map((a) => a.name);
  assert.deepStrictEqual(names('athletics'), ['Grapple', 'Trip', 'Shove', 'Reposition', 'Disarm', 'Escape']);
  assert.deepStrictEqual(names('Intimidation'), ['Demoralize', 'Coerce']);
  assert.deepStrictEqual(names('perception'), ['Seek', 'Sense Motive']);
  assert.deepStrictEqual(names('warfare lore'), ['Recall Knowledge']);
  assert.deepStrictEqual(names('survival'), []);
  assert.deepStrictEqual(SA.PLAIN.map((a) => SA.vsLabel(a.vs)), ['Fortitude', 'Reflex', 'Will', 'Perception']);
});

test('skill actions: every one is complete and names only conditions the app has', () => {
  for (const a of SA.ACTIONS) {
    assert.ok(a.out.success && a.out.criticalSuccess, a.id);
    for (const d of Object.keys(a.out)) {
      const o = SA.outcome(a, d, 'Ann', 'Bob');
      assert.ok(o.text && !/[{}]/.test(o.text), a.id + ' ' + d);
      for (const c of o.on.map((x) => x.cond).concat(...o.off.map((x) => x.conds))) assert.ok(R.CONDITIONS[c], c);
    }
  }
  assert.strictEqual(SA.outcome(SA.actionsFor('intimidation')[0], 'failure', 'Ann', 'Bob').text, "Nothing happens. Bob is then immune to Ann's Demoralize for 10 minutes.");
});
