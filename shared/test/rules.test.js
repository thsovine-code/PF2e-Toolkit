const test = require('node:test');
const assert = require('node:assert');
const Dice = require('../src/dice');
const R = require('../src/rules');

test('same-type bonuses do not stack: highest wins', () => {
  const r = R.resolveModifiers([
    { label: 'Bless', type: 'status', value: 1 },
    { label: 'Heroism', type: 'status', value: 2 },
    { label: 'Shield', type: 'circumstance', value: 1 }
  ]);
  assert.strictEqual(r.total, 3);
  assert.strictEqual(r.modifiers.find((m) => m.label === 'Bless').applied, false);
});

test('same-type penalties do not stack: worst wins', () => {
  const r = R.resolveModifiers([
    { label: 'Frightened 1', type: 'status', value: -1 },
    { label: 'Sickened 2', type: 'status', value: -2 }
  ]);
  assert.strictEqual(r.total, -2);
});

test('a bonus and a penalty of the same type both apply', () => {
  const r = R.resolveModifiers([
    { label: 'Bless', type: 'status', value: 1 },
    { label: 'Frightened 2', type: 'status', value: -2 }
  ]);
  assert.strictEqual(r.total, -1);
});

test('untyped modifiers always stack', () => {
  const r = R.resolveModifiers([
    { label: 'A', type: 'untyped', value: -1 },
    { label: 'B', type: 'untyped', value: -1 },
    { label: 'C', type: 'untyped', value: 2 }
  ]);
  assert.strictEqual(r.total, 0);
});

test('degree of success, with natural 20 and natural 1 steps', () => {
  assert.strictEqual(R.degreeOfSuccess(30, 20, 10), 'criticalSuccess');
  assert.strictEqual(R.degreeOfSuccess(20, 20, 10), 'success');
  assert.strictEqual(R.degreeOfSuccess(19, 20, 10), 'failure');
  assert.strictEqual(R.degreeOfSuccess(10, 20, 10), 'criticalFailure');
  assert.strictEqual(R.degreeOfSuccess(19, 20, 20), 'success');
  assert.strictEqual(R.degreeOfSuccess(30, 20, 1), 'success');
  assert.strictEqual(R.degreeOfSuccess(5, 20, 1), 'criticalFailure');
  assert.strictEqual(R.degreeOfSuccess(40, 20, 20), 'criticalSuccess');
});

test('frightened and sickened overlap (both status): only worst applies to AC', () => {
  const inst = { conditions: [{ key: 'frightened', value: 1 }, { key: 'sickened', value: 2 }], effects: [] };
  const ev = R.evaluate(20, inst, R.acTarget());
  assert.strictEqual(ev.total, 18);
});

test('off-guard gives -2 circumstance to AC, and prone does not repeat it', () => {
  const inst = { conditions: [{ key: 'off-guard' }, { key: 'prone' }], effects: [] };
  assert.strictEqual(R.evaluate(20, inst, R.acTarget()).total, 18);
});

test('prone also gives -2 circumstance to attack rolls but not saves', () => {
  const inst = { conditions: [{ key: 'prone' }], effects: [] };
  const strike = { id: 'x', attackType: 'melee', traits: [] };
  assert.strictEqual(R.evaluate(10, inst, R.strikeTarget(strike)).total, 8);
  assert.strictEqual(R.evaluate(10, inst, R.saveTarget('reflex')).total, 10);
});

test('clumsy hits AC, Reflex, Acrobatics, finesse/ranged strikes, not Athletics or Fortitude', () => {
  const inst = { conditions: [{ key: 'clumsy', value: 2 }], effects: [] };
  assert.strictEqual(R.evaluate(20, inst, R.acTarget()).total, 18);
  assert.strictEqual(R.evaluate(10, inst, R.saveTarget('reflex')).total, 8);
  assert.strictEqual(R.evaluate(10, inst, R.skillTarget('acrobatics')).total, 8);
  assert.strictEqual(R.evaluate(10, inst, R.skillTarget('athletics')).total, 10);
  assert.strictEqual(R.evaluate(10, inst, R.saveTarget('fortitude')).total, 10);
  assert.strictEqual(R.evaluate(10, inst, R.strikeTarget({ id: 'a', attackType: 'melee', traits: ['finesse'] })).total, 8);
  assert.strictEqual(R.evaluate(10, inst, R.strikeTarget({ id: 'b', attackType: 'melee', traits: [] })).total, 10);
});

test('enfeebled hits Strength strikes, Athletics, and Strength damage', () => {
  const inst = { conditions: [{ key: 'enfeebled', value: 2 }], effects: [] };
  const claw = { id: 'c', attackType: 'melee', traits: [] };
  assert.strictEqual(R.evaluate(10, inst, R.strikeTarget(claw)).total, 8);
  assert.strictEqual(R.evaluate(10, inst, R.skillTarget('athletics')).total, 8);
  assert.strictEqual(R.evaluate(0, inst, R.damageTarget(claw)).modifierTotal, -2);
});

test('stupefied hits Will, Perception, mental skills and spell attack/DC', () => {
  const inst = { conditions: [{ key: 'stupefied', value: 1 }], effects: [] };
  assert.strictEqual(R.evaluate(10, inst, R.saveTarget('will')).total, 9);
  assert.strictEqual(R.evaluate(10, inst, R.perceptionTarget()).total, 9);
  assert.strictEqual(R.evaluate(10, inst, R.skillTarget('deception')).total, 9);
  assert.strictEqual(R.evaluate(30, inst, R.spellDcTarget()).total, 29);
  assert.strictEqual(R.evaluate(10, inst, R.saveTarget('fortitude')).total, 10);
});

test('custom effect status bonus competes with a status penalty condition (both apply), and with other status bonuses (best wins)', () => {
  const inst = {
    conditions: [{ key: 'frightened', value: 1 }],
    effects: [
      { label: 'Bless', type: 'status', value: 1, targets: ['attack'] },
      { label: 'Heroism', type: 'status', value: 2, targets: ['all'] }
    ]
  };
  const ev = R.evaluate(10, inst, R.strikeTarget({ id: 'a', attackType: 'melee', traits: [] }));
  // Best status bonus +2, worst status penalty -1 => +1
  assert.strictEqual(ev.total, 11);
  assert.strictEqual(ev.modifiers.find((m) => m.label === 'Bless').applied, false);
});

test('drained reduces max HP by level x value', () => {
  assert.strictEqual(R.drainedHpLoss([{ key: 'drained', value: 2 }], 5), 10);
});

test('creature XP table and out of range notes', () => {
  assert.strictEqual(R.creatureXp(5, 5).xp, 40);
  assert.strictEqual(R.creatureXp(7, 5).xp, 80);
  assert.strictEqual(R.creatureXp(1, 5).xp, 10);
  assert.strictEqual(R.creatureXp(0, 5).note, 'tooWeak');
  assert.strictEqual(R.creatureXp(10, 5).note, 'tooStrong');
});

test('encounter budgets scale with party size', () => {
  const b4 = R.encounterBudgets(4).map((x) => x.xp);
  assert.deepStrictEqual(b4, [40, 60, 80, 120, 160]);
  const b5 = R.encounterBudgets(5).map((x) => x.xp);
  assert.deepStrictEqual(b5, [50, 75, 100, 150, 200]);
  assert.strictEqual(R.classifyEncounter(90, 4).current.key, 'moderate');
  assert.strictEqual(R.classifyEncounter(90, 4).next.key, 'severe');
});

test('dice parsing and rolling with a fixed rng', () => {
  const always = () => 4;
  const r = Dice.roll('2d6+1d4+3', always);
  assert.strictEqual(r.total, 8 + 4 + 3);
  assert.strictEqual(Dice.roll('1d8-1', always).total, 3);
  assert.throws(() => Dice.roll('banana'));
});

test('rollCheck and rollDamage', () => {
  const ev = R.evaluate(9, { conditions: [], effects: [] }, R.acTarget());
  const c = R.rollCheck({ evaluation: ev, dc: 18, rng: () => 10, dice: Dice });
  assert.strictEqual(c.total, 19);
  assert.strictEqual(c.degree, 'success');
  const dmg = R.rollDamage({ formula: '1d6+1', evaluation: { modifierTotal: -1 }, crit: true, rng: () => 3, dice: Dice });
  assert.strictEqual(dmg.total, (3 + 1 - 1) * 2);
});

test('multiple attack penalty is untyped, stacks with status penalties, agile is smaller', () => {
  const claw = { id: 'c', attackType: 'melee', traits: [] };
  const inst = { conditions: [{ key: 'frightened', value: 1 }], effects: [] };
  const ev = R.evaluate(10, inst, R.strikeTarget(claw), R.multipleAttackPenalty(2, false));
  assert.strictEqual(ev.total, 10 - 1 - 5);
  assert.strictEqual(R.evaluate(10, null, R.strikeTarget(claw), R.multipleAttackPenalty(3, true)).total, 2);
  assert.deepStrictEqual(R.multipleAttackPenalty(1, false), []);
});

/* ---------- deadly and fatal ---------- */

test('trait names are read, including the dice count on deadly', () => {
  assert.deepStrictEqual(R.critTraits(['agile', 'deadly-3d12']).deadly, { count: 3, sides: 12 });
  assert.deepStrictEqual(R.critTraits(['deadly-d8']).deadly, { count: 1, sides: 8 });
  assert.deepStrictEqual(R.critTraits(['fatal-d12']).fatal, { sides: 12 });
  assert.deepStrictEqual(R.critTraits(['fatal-aim-d10']).fatal, { sides: 10 });
  assert.deepStrictEqual(R.critTraits(['magical', 'reach-15']), { deadly: null, fatal: null });
  assert.deepStrictEqual(R.critTraits(undefined), { deadly: null, fatal: null });
});

test('dice formulas can have their first group of dice resized', () => {
  assert.strictEqual(Dice.withFirstDieSides('3d6+17', 12), '3d12+17');
  assert.strictEqual(Dice.withFirstDieSides('2d8-1', 10), '2d10-1');
  assert.strictEqual(Dice.withFirstDieSides('1d6+2d4+3', 12), '1d12+2d4+3', 'only the first dice change');
  assert.strictEqual(Dice.withFirstDieSides('5', 12), '5');
});

const five = () => 5;
const weapon = (extra) => R.rollWeaponDamage(Object.assign({ entries: [{ formula: '2d8+4', type: 'piercing' }], evaluation: { modifierTotal: 0 }, crit: false, traits: [], rng: five, dice: Dice }, extra));

test('no critical hit: deadly and fatal do nothing', () => {
  const r = weapon({ traits: ['deadly-d10', 'fatal-d12'] });
  assert.strictEqual(r.total, 14);
  assert.deepStrictEqual(r.extras, []);
  assert.strictEqual(r.pieces[0].rolledFormula, '2d8+4');
});

test('critical hit without either trait just doubles', () => {
  assert.strictEqual(weapon({ crit: true }).total, 28);
});

test('deadly adds its dice after the doubling, so they are not doubled', () => {
  const r = weapon({ crit: true, traits: ['deadly-d10'] });
  assert.strictEqual(r.total, (10 + 4) * 2 + 5);
  assert.strictEqual(r.extras.length, 1);
  assert.strictEqual(r.extras[0].label, 'Deadly');
  const three = weapon({ crit: true, traits: ['deadly-3d12'] });
  assert.strictEqual(three.total, 28 + 15, 'three extra dice');
  assert.deepStrictEqual(three.extras[0].rolls, [5, 5, 5]);
});

test('fatal resizes the first dice before doubling, then adds one extra die after', () => {
  const r = weapon({ crit: true, traits: ['fatal-d12'] });
  assert.strictEqual(r.pieces[0].rolledFormula, '2d12+4');
  assert.strictEqual(r.total, (10 + 4) * 2 + 5);
  assert.strictEqual(r.extras[0].label, 'Fatal');
  assert.strictEqual(r.extras[0].sides, 12);
  // with big dice the resize matters: every die rolls its maximum
  const max = R.rollWeaponDamage({ entries: [{ formula: '2d8+4', type: 'piercing' }], evaluation: { modifierTotal: 0 }, crit: true, traits: ['fatal-d12'], rng: (sides) => sides, dice: Dice });
  assert.strictEqual(max.total, (24 + 4) * 2 + 12);
  const aim = weapon({ crit: true, traits: ['fatal-aim-d12'] });
  assert.strictEqual(aim.total, r.total, 'fatal aim works the same way');
});

test('fatal only affects the first set of dice; other damage parts just double', () => {
  const entries = [{ formula: '2d8+4', type: 'piercing' }, { formula: '1d6', type: 'fire' }];
  const r = R.rollWeaponDamage({ entries, evaluation: { modifierTotal: 0 }, crit: true, traits: ['fatal-d12'], rng: (sides) => sides, dice: Dice });
  assert.strictEqual(r.pieces[0].rolledFormula, '2d12+4');
  assert.strictEqual(r.pieces[1].rolledFormula, '1d6');
  assert.strictEqual(r.total, (24 + 4) * 2 + 6 * 2 + 12);
});

test('both traits together, modifiers double, and extra dice take the first part\'s damage type', () => {
  const r = R.rollWeaponDamage({
    entries: [{ formula: '2d8+4', type: 'piercing' }, { formula: '1d6', type: 'fire' }],
    evaluation: { modifierTotal: 2 }, crit: true, traits: ['deadly-d10', 'fatal-d12'], rng: five, dice: Dice
  });
  // first part: (2d12 [10] + 4 + 2 modifier) doubled = 32; fire 1d6 [5] doubled = 10; fatal d12 [5]; deadly d10 [5]
  assert.strictEqual(r.pieces[0].total, 32);
  assert.strictEqual(r.pieces[1].total, 10);
  assert.strictEqual(r.total, 32 + 10 + 5 + 5);
  assert.deepStrictEqual(r.byType, [{ type: 'piercing', amount: 42 }, { type: 'fire', amount: 10 }]);
});

test('a penalty can bring damage to zero but never below, and no damage parts is fine', () => {
  const r = weapon({ evaluation: { modifierTotal: -50 } });
  assert.strictEqual(r.total, 0);
  const none = R.rollWeaponDamage({ entries: [], evaluation: null, crit: true, traits: ['deadly-d10'], rng: five, dice: Dice });
  assert.strictEqual(none.pieces.length, 0);
  assert.strictEqual(none.total, 5, 'deadly dice still apply');
});

/* ---------- immunities, resistances, weaknesses ---------- */

const hit = (list, defenses, crit) => R.applyDefenses(list, defenses, { crit });

test('defense types: exact, groups, all-damage, and spacing/case differences', () => {
  assert.strictEqual(R.defenseMatches('fire', 'fire'), true);
  assert.strictEqual(R.defenseMatches('Fire', ' FIRE '), true);
  assert.strictEqual(R.defenseMatches('physical', 'slashing'), true);
  assert.strictEqual(R.defenseMatches('physical', 'fire'), false);
  assert.strictEqual(R.defenseMatches('energy', 'spirit'), true);
  assert.strictEqual(R.defenseMatches('energy', 'piercing'), false);
  assert.strictEqual(R.defenseMatches('all-damage', 'poison'), true);
  assert.strictEqual(R.defenseMatches('all', ''), true, 'untyped damage is covered by all');
  assert.strictEqual(R.defenseMatches('cold', 'cold-iron'), false, 'a material is not a damage type');
  assert.strictEqual(R.defenseMatches('fire', 'cold'), false);
});

test('no defenses: damage passes through; zero parts are ignored', () => {
  assert.deepStrictEqual(hit([{ type: 'piercing', amount: 14 }], {}), { total: 14, notes: [] });
  assert.deepStrictEqual(hit([], null), { total: 0, notes: [] });
  assert.strictEqual(hit([{ type: 'fire', amount: 0 }], { immunities: ['fire'] }).notes.length, 0);
});

test('resistance subtracts but never below zero; weakness adds; the highest applicable one wins', () => {
  assert.strictEqual(hit([{ type: 'fire', amount: 10 }], { resistances: [{ type: 'fire', value: 4 }] }).total, 6);
  assert.strictEqual(hit([{ type: 'fire', amount: 3 }], { resistances: [{ type: 'fire', value: 8 }] }).total, 0);
  assert.strictEqual(hit([{ type: 'fire', amount: 10 }], { weaknesses: [{ type: 'fire', value: 5 }] }).total, 15);
  const both = hit([{ type: 'slashing', amount: 20 }], { resistances: [{ type: 'physical', value: 5 }, { type: 'slashing', value: 8 }] });
  assert.strictEqual(both.total, 12, 'the highest applicable resistance, not the sum');
  const weak = hit([{ type: 'cold', amount: 10 }], { weaknesses: [{ type: 'cold', value: 5 }, { type: 'energy', value: 8 }] });
  assert.strictEqual(weak.total, 18);
  assert.match(weak.notes[0], /Cold 10: weakness 8 \(energy\) \u2192 18/);
});

test('each damage type is handled separately, and weakness applies once per type', () => {
  const r = hit([{ type: 'piercing', amount: 20 }, { type: 'fire', amount: 6 }], {
    resistances: [{ type: 'physical', value: 10 }], weaknesses: [{ type: 'fire', value: 5 }]
  });
  assert.strictEqual(r.total, 10 + 11);
  assert.strictEqual(r.notes.length, 2);
});

test('immunity removes that damage entirely, including by group', () => {
  assert.strictEqual(hit([{ type: 'poison', amount: 12 }], { immunities: ['poison'] }).total, 0);
  assert.strictEqual(hit([{ type: 'piercing', amount: 9 }, { type: 'fire', amount: 4 }], { immunities: ['physical'] }).total, 4);
  assert.match(hit([{ type: 'poison', amount: 12 }], { immunities: ['poison'] }).notes[0], /Poison 12: immune/);
  assert.strictEqual(hit([{ type: 'fire', amount: 7 }], { immunities: ['sleep', 'paralyzed', 'critical-hits'] }).total, 7, 'condition and critical-hit immunities are not damage immunities');
  assert.strictEqual(R.immuneToCrits({ immunities: ['fire', 'Critical-Hits'] }), true);
  assert.strictEqual(R.immuneToCrits({ immunities: ['fire'] }), false);
  assert.strictEqual(R.immuneToCrits(null), false);
});

test('exceptions that are damage types are honoured; material exceptions are flagged', () => {
  const demilich = { resistances: [{ type: 'physical', value: 5, exceptions: ['bludgeoning'] }] };
  assert.strictEqual(hit([{ type: 'bludgeoning', amount: 10 }], demilich).total, 10, 'bludgeoning is excepted');
  assert.strictEqual(hit([{ type: 'piercing', amount: 10 }], demilich).total, 5);
  const golem = { resistances: [{ type: 'physical', value: 15, exceptions: ['vorpal-adamantine'] }] };
  const r = hit([{ type: 'piercing', amount: 24 }], golem);
  assert.strictEqual(r.total, 9);
  assert.match(r.notes[0], /except vorpal-adamantine: check the weapon/);
  const sonic = { resistances: [{ type: 'all-damage', value: 10, exceptions: ['sonic'] }] };
  assert.strictEqual(hit([{ type: 'sonic', amount: 15 }], sonic).total, 15);
  assert.strictEqual(hit([{ type: 'fire', amount: 15 }], sonic).total, 5);
});

test('double resistance against critical hits only on a critical hit', () => {
  const d = { resistances: [{ type: 'physical', value: 5, doubleVs: ['critical-hits'] }] };
  assert.strictEqual(hit([{ type: 'slashing', amount: 30 }], d, false).total, 25);
  assert.strictEqual(hit([{ type: 'slashing', amount: 30 }], d, true).total, 20);
});

test('weaknesses and resistances that depend on the weapon are reported, not guessed', () => {
  const r = hit([{ type: 'piercing', amount: 10 }], { weaknesses: [{ type: 'cold-iron', value: 10 }, { type: 'holy', value: 5 }], resistances: [{ type: 'protean-anatomy', value: 5 }] });
  assert.strictEqual(r.total, 10, 'nothing guessed');
  const last = r.notes[r.notes.length - 1];
  assert.match(last, /^Not checked/);
  for (const part of ['weakness cold-iron 10', 'weakness holy 5', 'resistance protean-anatomy 5']) assert.ok(last.includes(part), part);
  assert.strictEqual(hit([], { weaknesses: [{ type: 'holy', value: 5 }] }).notes.length, 0, 'no damage, no note');
});

test('untyped damage, blank or invalid entries, and string numbers', () => {
  assert.strictEqual(hit([{ type: '', amount: 10 }], { resistances: [{ type: 'all-damage', value: 3 }] }).total, 7);
  assert.strictEqual(hit([{ type: '', amount: 10 }], { resistances: [{ type: 'fire', value: 3 }] }).total, 10);
  const messy = hit([{ type: 'fire', amount: 10 }], { resistances: [{ type: '', value: 4 }, { type: 'fire', value: '' }, { type: 'fire', value: 'abc' }, { type: 'fire', value: '3' }] });
  assert.strictEqual(messy.total, 7, 'blank and non-numeric rows are ignored, string numbers work');
});

test('Recall Knowledge: the DC by level and rarity, the skills from creature traits, and the easier Lore DCs', () => {
  assert.strictEqual(R.levelDc(-1), 13);
  assert.strictEqual(R.levelDc(0), 14);
  assert.strictEqual(R.levelDc(13), 31);
  assert.strictEqual(R.levelDc(25), 50);
  assert.strictEqual(R.levelDc(30), 50, 'past the table it stays at the top');
  const oni = R.recallKnowledge(13, 'common', ['uncommon-ish', 'giant', 'humanoid', 'oni']);
  assert.deepStrictEqual(oni, { dc: 31, skills: ['Society'], loreDc: 29, specificLoreDc: 26 });
  assert.strictEqual(R.recallKnowledge(1, 'uncommon', ['undead']).dc, 17, 'uncommon is +2');
  assert.strictEqual(R.recallKnowledge(1, 'rare', []).dc, 20, 'rare is +5');
  assert.strictEqual(R.recallKnowledge(1, 'Unique', []).dc, 25, 'unique is +10, any case');
  assert.deepStrictEqual(R.recallKnowledge(5, 'common', ['beast', 'elemental']).skills, ['Arcana', 'Nature'], 'skills named twice are listed once');
  assert.deepStrictEqual(R.recallKnowledge(5, 'common', ['dragon', 'fiend']).skills, ['Arcana', 'Religion']);
  assert.deepStrictEqual(R.recallKnowledge(5, undefined, undefined).skills, [], 'no traits: no skills');
});
test('a critical hit can double the dice instead of the total (for Dice+): the same at the top end, flat numbers doubled', () => {
  const dd = R.rollDamage({ formula: '2d6+4', evaluation: { modifierTotal: 1 }, crit: true, doubleDice: true, rng: (n) => n, dice: Dice });
  assert.strictEqual(dd.rolled.parts.find((p) => p.rolls).rolls.length, 4, 'four dice, not two');
  assert.strictEqual(dd.total, (12 + 4 + 1) * 2, 'the highest roll is the same either way');
  assert.strictEqual(dd.doubledDice, true);
  const hit = R.rollDamage({ formula: '2d6+4', evaluation: null, crit: false, doubleDice: true, rng: () => 1, dice: Dice });
  assert.strictEqual(hit.rolled.parts[0].rolls.length, 2, 'only a critical hit');
  // fatal: the bigger die first, then doubled; the extra fatal die and deadly dice still after
  const w = R.rollWeaponDamage({ entries: [{ formula: '2d8+4', type: 'piercing' }, { formula: '1d6', type: 'fire', single: true }], evaluation: { modifierTotal: 0 }, crit: true, traits: ['fatal-d12', 'deadly-d6'], rng: (n) => n, dice: Dice, doubleDice: true });
  assert.strictEqual(w.pieces[0].rolledFormula, '4d12+8');
  assert.deepStrictEqual([w.pieces[0].doubled, w.pieces[0].doubledDice, w.pieces[1].doubled], [false, true, false]);
  assert.strictEqual(w.total, 48 + 8 + 6 + 12 + 6);
  const plain = R.rollWeaponDamage({ entries: [{ formula: '2d8+4', type: 'piercing' }], evaluation: { modifierTotal: 0 }, crit: true, traits: [], rng: (n) => n, dice: Dice });
  assert.deepStrictEqual([plain.pieces[0].doubled, plain.pieces[0].doubledDice, plain.total], [true, false, 40]);
});
