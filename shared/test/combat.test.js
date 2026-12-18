const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/combat');

test('creature damage stops at 0, says when it goes down, and says nothing was taken for 0', () => {
  const r = C.creatureDamage(10, 4);
  assert.deepStrictEqual(r, { before: 10, after: 6, down: false });
  assert.strictEqual(C.creatureDamageText('Ghoul', 4, r), 'Ghoul takes 4 damage: HP 10 \u2192 6');
  const dead = C.creatureDamage(5, 99);
  assert.deepStrictEqual(dead, { before: 5, after: 0, down: true });
  assert.strictEqual(C.creatureDamageText('Ghoul', 99, dead), 'Ghoul takes 99 damage: HP 5 \u2192 0 (down)');
  assert.strictEqual(C.creatureDamage(0, 5).down, false, 'already down');
  assert.strictEqual(C.creatureDamageText('Ghoul', 0, C.creatureDamage(8, 0)), 'Ghoul takes no damage.');
});

test('a PC\'s temporary HP absorbs damage first', () => {
  assert.deepStrictEqual(C.pcDamage(20, 5, 3), { before: 20, hp: 20, temp: 2, absorbed: 3 });
  const r = C.pcDamage(20, 5, 12);
  assert.deepStrictEqual(r, { before: 20, hp: 13, temp: 0, absorbed: 5 });
  assert.strictEqual(C.pcDamageText('Valeros', 12, r), 'Valeros takes 12 damage (5 absorbed by temp HP): HP 20 \u2192 13');
  const down = C.pcDamage(4, 0, 9);
  assert.strictEqual(down.hp, 0);
  assert.strictEqual(C.pcDamageText('Valeros', 9, down), 'Valeros takes 9 damage: HP 4 \u2192 0 (down)');
  assert.strictEqual(C.pcDamage(10, undefined, 2).temp, 0, 'no temp HP entered');
  assert.strictEqual(C.pcDamageText('Valeros', 0, C.pcDamage(10, 0, 0)), 'Valeros takes no damage.');
});

test('healing stops at the maximum', () => {
  const r = C.heal(30, 50, 14);
  assert.deepStrictEqual(r, { before: 30, next: 44, gained: 14, full: false });
  assert.strictEqual(C.healText('Bandit', r), 'Bandit regains 14 HP: HP 30 \u2192 44');
  const capped = C.heal(45, 50, 14);
  assert.strictEqual(capped.next, 50);
  assert.strictEqual(C.healText('Bandit', capped), 'Bandit regains 5 HP: HP 45 \u2192 50 (full)');
  assert.strictEqual(C.healText('Bandit', C.heal(50, 50, 9)), 'Bandit is already at full HP.');
});

test('hits, misses and the check log entry', () => {
  assert.strictEqual(C.isHit('success'), true);
  assert.strictEqual(C.isHit('criticalSuccess'), true);
  assert.strictEqual(C.isHit('failure'), false);
  assert.strictEqual(C.missText('failure'), 'Miss. No damage.');
  assert.strictEqual(C.missText('criticalFailure'), 'Critical miss. No damage.');
  const e = C.checkEntry({ who: 'Ghoul', title: 'Claw attack \u2192 Valeros', res: { natural: 14, total: 25, degree: 'success' }, evaluation: { base: 11, modifiers: [{ label: 'x' }] }, dc: 20, vs: 'Valeros AC' });
  assert.deepStrictEqual(e, { kind: 'attack', who: 'Ghoul', title: 'Claw attack \u2192 Valeros', natural: 14, base: 11, mods: [{ label: 'x' }], total: 25, dc: 20, vs: 'Valeros AC', degree: 'success', degreeLabel: 'Success', damage: null, applied: '' });
});

test('save notes read the same for basic saves and afflictions', () => {
  assert.strictEqual(C.saveNote('reflex', true, 'success', 24), 'Basic Reflex save, Success: half damage, rounded down (rolled 24)');
  assert.strictEqual(C.saveNote('fortitude', undefined, 'criticalFailure', 9), 'Basic Fortitude save, Critical Failure: double damage (rolled 9)');
  assert.strictEqual(C.saveNote('fortitude', false, 'success', 9), 'Affliction Fortitude save, Success: no effect (rolled 9)');
  assert.match(C.saveNote('will', false, 'criticalFailure', 9), /takes this stage \(the affliction may advance further\)/);
});

test('finishing damage: a basic save halves, then defenses apply, and the notes are in reading order', () => {
  const dmg = { total: 24, byType: [{ type: 'fire', amount: 24 }], pieces: [], extras: [], mods: [] };
  const defenses = { immunities: [], resistances: [{ type: 'fire', value: 5 }], weaknesses: [] };
  const after = C.finishDamage(dmg, { defenses, crit: false, save: { statistic: 'reflex', basic: true }, degree: 'success' });
  assert.strictEqual(after.total, 12 - 5);
  assert.strictEqual(dmg.final, 7);
  assert.strictEqual(dmg.notes[0], 'Basic Reflex save, Success: half damage, rounded down (rolled 24)');
  assert.ok(dmg.notes.some((n) => /resistance 5/i.test(n)));
  const plain = { total: 10, byType: [{ type: 'fire', amount: 10 }], pieces: [], extras: [], mods: [] };
  C.finishDamage(plain, { defenses: { immunities: [], resistances: [], weaknesses: [] }, crit: true, notes: [C.IMMUNE_CRIT_NOTE] });
  assert.strictEqual(plain.final, 10);
  assert.strictEqual(plain.notes[0], 'Immune to critical hits: treated as a normal hit', 'leading notes come first');
  const crit = { total: 24, byType: [{ type: 'cold', amount: 24 }], pieces: [], extras: [], mods: [] };
  C.finishDamage(crit, { defenses: { immunities: [], resistances: [], weaknesses: [] }, save: { statistic: 'will', basic: true }, degree: 'criticalSuccess' });
  assert.strictEqual(crit.final, 0);
});

test('one shared damage roll: a critical hit doubles it for one target without changing the original', () => {
  const shared = { total: 10, crit: false, byType: [{ type: 'fire', amount: 6 }, { type: 'cold', amount: 4 }], pieces: ['p'] };
  const normal = C.sharedDamage(shared, false);
  assert.strictEqual(normal.total, 10);
  assert.strictEqual(normal.crit, false);
  const doubled = C.sharedDamage(shared, true);
  assert.strictEqual(doubled.total, 20);
  assert.deepStrictEqual(doubled.byType, [{ type: 'fire', amount: 12 }, { type: 'cold', amount: 8 }]);
  assert.strictEqual(doubled.crit, true);
  assert.strictEqual(shared.total, 10, 'the shared roll is untouched');
  assert.strictEqual(shared.byType[0].amount, 6);
});

test('log entries for a damage roll, a heal, and the per-target rows of an area effect', () => {
  const dmg = { total: 9, final: 7, pieces: [{ formula: '2d6' }], extras: [], mods: [], notes: ['n'] };
  assert.deepStrictEqual(C.rollEntry({ who: 'A', title: 'T', dmg, final: 7, word: 'damage', applied: 'ok' }), { kind: 'roll', who: 'A', title: 'T', total: 9, final: 7, word: 'damage', pieces: [{ formula: '2d6' }], extras: [], mods: [], notes: ['n'], applied: 'ok' });
  assert.deepStrictEqual(C.healEntry({ who: 'A', title: 'T', total: 14, formula: '2d8+4', dice: '2d8 [5, 5] +4', applied: 'ok' }), { kind: 'roll', who: 'A', title: 'T', total: 14, final: null, word: 'healing', pieces: [{ formula: '2d8+4', type: '', dice: '2d8 [5, 5] +4', flat: 0 }], extras: [], mods: [], notes: [], applied: 'ok' });
  const rows = C.areaRows([
    { kind: 'attack', targetName: 'Orc', total: 16, vs: 'Reflex DC', dc: 20, degree: 'failure', degreeLabel: 'Failure', damage: { final: 24, notes: ['note'] }, applied: 'Orc takes 24' },
    { kind: 'roll', targetName: 'Imp', final: 5, notes: ['x'], applied: 'Imp takes 5' },
    { kind: 'skip', targetName: 'Bat', applied: 'Skipped: no save' }
  ], false);
  assert.deepStrictEqual(rows[0], { name: 'Orc', check: '16 vs Reflex DC 20', degreeLabel: 'Failure', degree: 'failure', final: 24, word: 'damage', notes: ['note'], applied: 'Orc takes 24' });
  assert.deepStrictEqual(rows[1], { name: 'Imp', check: '', degreeLabel: '', degree: '', final: 5, word: 'damage', notes: ['x'], applied: 'Imp takes 5' });
  assert.strictEqual(rows[2].final, null);
  assert.strictEqual(C.areaRows([{ kind: 'roll', targetName: 'A', final: null, total: 3 }], true)[0].word, 'healing');
});

// The GM Aid's test that its page loads combat.js before its app.js stays in the GM Aid: it checks that app, not this module.

test('shortWeaponName cuts Pathbuilder runes and materials off the front, and leaves creature attacks alone', () => {
  const cases = [
    ['+2 Striking (Greater) Fearsome (Greater) Grievous Cold Iron (Low-Grade) Guisarme', 'Guisarme'],
    ['+1 Striking Bastard Sword attack', 'Bastard Sword attack'],
    ['+1 Striking Silver Elven Curve Blade', 'Elven Curve Blade'],
    ['+1 Longsword', 'Longsword'],
    ['Cold Iron (Low-Grade) Dagger', 'Dagger'],
    ['Frost Breath', 'Frost Breath'],
    ['Silver Tongue', 'Silver Tongue'],
    ['Jaws attack → Ghoul', 'Jaws attack → Ghoul']
  ];
  for (const [name, want] of cases) assert.strictEqual(C.shortWeaponName(name), want, name);
});
test('splitWeaponName gives the weapon and the runes cut off it; runeSlugs matches them to trait slugs', () => {
  assert.deepStrictEqual(C.splitWeaponName('+1 Striking Silver Elven Curve Blade'), { name: 'Elven Curve Blade', runes: ['+1', 'Striking', 'Silver'] });
  assert.deepStrictEqual(C.splitWeaponName('Jaws'), { name: 'Jaws', runes: [] });
  assert.deepStrictEqual(C.runeSlugs(['+2', 'Striking (Greater)', 'Cold Iron (Low-Grade)']), ['striking-greater', 'cold-iron-low-grade']);
});