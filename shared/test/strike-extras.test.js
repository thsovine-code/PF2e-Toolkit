const test = require('node:test');
const assert = require('node:assert');
const SX = require('../src/strike-extras');
const R = require('../src/rules');
const C = require('../src/combat');
const PB = require('../src/pathbuilder');
const D = require('../src/dice');

const strike = (more) => Object.assign({ id: 's0', name: 'Sword', attackType: 'melee', bonus: 10, traits: [], damage: [{ formula: '2d8+4', type: 'slashing' }], effects: [] }, more);
const sheet = (cls, level, more) => Object.assign({ name: 'X', level, abilities: [], spellcasting: [], abilityMods: {}, description: cls + ' ' + level + ', Medium.' }, more);
const labels = (sh, st) => (SX.apply(sh, [st || strike()], null)[0].extras || []).map((x) => x.label);
const damage = (sh, on, st, more) => SX.apply(sh, [st || strike()], Object.assign({ on }, more))[0].damage.map((d) => d.formula + ' ' + d.type);

test('extras: each class has its own, at its level, on the Strikes they work with', () => {
  const agile = strike({ traits: ['agile'] }), bow = strike({ attackType: 'ranged' }), fist = strike({ traits: ['unarmed', 'agile'] });
  assert.deepStrictEqual(labels(sheet('Rogue', 5), agile), ['Sneak Attack +2d6']);
  assert.deepStrictEqual(labels(sheet('Rogue', 5), bow), ['Sneak Attack +2d6']);
  assert.deepStrictEqual(labels(sheet('Rogue', 5)), [], 'a sword that is neither agile nor finesse');
  assert.deepStrictEqual(labels(sheet('Swashbuckler', 9), agile), ['Precise Strike +4', 'Finisher +4d6']);
  assert.deepStrictEqual(labels(sheet('Investigator', 13), agile), ['Strategic Strike +4d6']);
  assert.deepStrictEqual(labels(sheet('Ranger', 11, { description: 'Ranger 11, Medium.\n\nAdditional Specials: Hunter\'s Edge (Precision), Trackless Step.' })), ['Precision edge +2d8']);
  assert.deepStrictEqual(labels(sheet('Ranger', 11)), [], 'no precision edge named');
  assert.deepStrictEqual(labels(sheet('Monk', 1), fist), ['Flurry of Blows']);
  const rage = (level, inst, st) => labels(sheet('Barbarian', level, { description: 'Barbarian ' + level + ', Medium.\n\nAdditional Specials: ' + inst + '.' }), st);
  assert.deepStrictEqual([rage(1, 'Fury Instinct'), rage(7, 'Giant Instinct'), rage(15, 'Spirit Instinct'), rage(1, 'None', agile), rage(1, 'None', bow)], [['Rage +3'], ['Rage +10'], ['Rage +13 spirit'], ['Rage +1'], []]);
  assert.deepStrictEqual(labels(sheet('Inventor', 7, { abilityMods: { int: 5 } })), ['Overdrive +4', 'Critical Overdrive +7', 'Overdrive (failed) +1 fire']);
  assert.deepStrictEqual(labels(sheet('Thaumaturge', 5)), ["Implement's Empowerment +4", 'Exploit Vulnerability 4']);
  assert.deepStrictEqual(labels(sheet('Wizard', 5)), []);
});
test('extras: feats count for any class, by their whole name, and not from what is under Notes', () => {
  const withText = (t) => sheet('Fighter', 10, { description: 'Fighter 10, Medium. Items: Storage, Rage Potion.\n\nAdditional Feats: ' + t + '.' });
  assert.deepStrictEqual(labels(withText('Vicious Swing, Assurance')), ['Vicious Swing +2 dice']);
  assert.deepStrictEqual(labels(withText('Assurance')), []);
  assert.deepStrictEqual(labels(withText('Assurance Notes: Rage, Titan Swing')), []);
  assert.deepStrictEqual(labels(sheet('Gunslinger', 5, { abilities: [{ name: 'One Shot, One Kill', text: '' }, { name: 'Precision Damage', text: 'One Shot, One Kill 1d6' }] }), strike({ attackType: 'ranged' })), ['One Shot, One Kill +1d6'], 'printed and known: once');
  assert.deepStrictEqual(labels(sheet('Fighter', 5, { abilities: [{ name: 'Precision Damage', text: 'Hidden Knife 2d4, Odd Trick 3' }] })), ['Hidden Knife +2d4', 'Odd Trick +3']);
});
test('extras: what is on joins the damage, more weapon dice first', () => {
  const titan = sheet('Thaumaturge', 5, { abilities: [{ name: 'Titan Swing', text: '' }] });
  assert.deepStrictEqual(damage(titan, ['implement']), ['2d8+4 slashing', '4 slashing']);
  assert.deepStrictEqual(damage(titan, ['implement', 'titan']), ['3d8+4 slashing', '6 slashing'], 'the extra die counts for the empowerment');
  assert.deepStrictEqual(damage(sheet('Magus', 5), ['cascade']), ['2d8+4 slashing', '1 force']);
  assert.deepStrictEqual(damage(titan, []), ['2d8+4 slashing']);
});
test('extras: one of a group at a time, and those for one attack or one hit switch themselves off', () => {
  const sh = sheet('Swashbuckler', 1), light = strike({ traits: ['finesse'] });
  let s = SX.toggle(sh, null, 'precise');
  s = SX.toggle(sh, s, 'finisher');
  assert.deepStrictEqual(s.on, ['finisher']);
  assert.deepStrictEqual(SX.spend(s, SX.apply(sh, [light], s)[0], false).on, [], 'a finisher is spent on a miss too');
  const r = sheet('Ranger', 1, { description: 'Ranger 1, Medium. Additional Specials: Precision.' }), on = SX.toggle(r, null, 'edge'), st = SX.apply(r, [strike()], on)[0];
  assert.strictEqual(SX.spend(on, st, false), null, 'the edge waits for a hit');
  assert.deepStrictEqual(SX.spend(on, st, true).on, []);
  assert.deepStrictEqual(SX.toggle(r, on, 'edge').on, [], 'and off again');
});
test('extras: precision damage, weaknesses and what is not doubled against a target', () => {
  const st = SX.apply(sheet('Rogue', 1), [strike({ traits: ['agile'] })], { on: ['sneak'] })[0];
  assert.deepStrictEqual(SX.against(st, { immunities: ['precision'] }).damage.length, 1);
  assert.deepStrictEqual(SX.against(st, {}).damage.length, 2);
  const ex = SX.apply(sheet('Thaumaturge', 5), [strike()], { on: ['exploit'] })[0];
  const final = (def) => { const vs = SX.against(ex, def); return R.applyDefenses([{ type: 'slashing', amount: 10 }], vs.defenses, {}).total; };
  assert.deepStrictEqual([final({}), final({ weaknesses: [{ type: 'fire', value: 10 }] }), final({ weaknesses: [{ type: 'slashing', value: 3 }] })], [14, 20, 14], 'the antithesis, the creature\'s highest, never both');
  const rolled = R.rollWeaponDamage({ entries: [{ formula: '5', type: 'slashing' }, { formula: '3', type: 'slashing', single: true }], evaluation: null, crit: true, traits: [], dice: D });
  assert.strictEqual(rolled.total, 13);
});
test('extras: a pet\'s Support Benefit is its owner\'s', () => {
  const pet = (name) => ({ id: 'b', name, sheet: { name, abilities: [{ name: 'Support Benefit', text: 'Until the start of your next turn, each time you hit a creature with a Strike, the creature takes 1d8 slashing damage from the bear. If your bear is nimble or savage, the slashing damage increases to 2d8.' }] } });
  const got = (name) => SX.apply(sheet('Fighter', 6), [strike()], null, [pet(name)])[0].extras[0].label;
  assert.deepStrictEqual([got('Mannis - Mature Bear'), got('Mannis - Savage Bear')], ['Support: Mannis - Mature Bear +1d8 slashing', 'Support: Mannis - Savage Bear +2d8 slashing']);
});
test('extras: a Spellstrike carries a spell with an attack in the Strike, and one with a save beside it', () => {
  const sp = (name, more) => Object.assign({ name, castRank: 3, time: '2', traits: [], damage: [{ formula: '3d6', type: 'fire' }], save: null }, more);
  const sh = sheet('Magus', 5, { spellcasting: [{ name: 'Arcane', dc: 20, attack: 10, spells: [sp('Bolt', { traits: ['attack'] }), sp('Grasp', { save: { statistic: 'reflex', basic: true } }), sp('Slow', { damage: [] }), sp('Ritual', { time: '10 minutes', traits: ['attack'] })] }] });
  const st = (spell) => SX.apply(sh, [strike()], { on: ['spellstrike'], spell })[0];
  assert.deepStrictEqual(st('').spellChoices.map((x) => x.label), ['Bolt (rank 3)', 'Grasp (rank 3)']);
  assert.deepStrictEqual([st('').damage.length, !!st('').spell, st('').attacks], [2, false, 2]);
  assert.deepStrictEqual([st('Arcane|Grasp|3').damage.length, st('Arcane|Grasp|3').spell.sp.name], [1, 'Grasp']);
});
test('extras: what is saved is read safely', () => {
  assert.deepStrictEqual(SX.state('x'), { on: [], own: [], spell: '', pair: '', twoHand: [], stratagem: null });
  assert.deepStrictEqual(SX.state({ own: [{ id: 'a', formula: '1d6' }, { id: 'b', formula: 'lots' }, null] }).own.map((x) => [x.name, x.formula]), [['Extra damage', '1d6']]);
  assert.deepStrictEqual(['1d6', ' +2D6 + 3', '4', '', '0', '1d7', '999d6', 'x'].map(SX.amount), ['1d6', '2d6+3', '4', null, null, null, null, null]);
});
test('two damage rolls can count as one', () => {
  const roll = (type, n) => ({ total: n, crit: false, byType: [{ type, amount: n }], pieces: [{}], extras: [], mods: [], persistent: [] });
  const both = C.mergeDamage(roll('slashing', 8), roll('slashing', 6));
  C.finishDamage(both, { defenses: { resistances: [{ type: 'physical', value: 5 }] }, crit: false });
  assert.deepStrictEqual([both.total, both.final, both.pieces.length], [14, 9, 2], 'resisted once');
});
test('a damage type given as a letter in any case meets resistances, also for a PC imported before', () => {
  const s = PB.ensureSheet({ name: 'X', strikes: [{ id: 's0', name: 'A', damage: [{ formula: '1d6', type: 'b,' }, { formula: '1d6', type: 'p' }, { formula: '1d6', type: 'fire' }] }] });
  assert.deepStrictEqual(s.strikes[0].damage.map((d) => d.type), ['bludgeoning', 'piercing', 'fire']);
});
test('stratagem: the d20 goes to a Strike that may use it, with Intelligence when that is better', () => {
  const magus = sheet('Magus', 5, { abilities: [{ name: 'Devise a Stratagem', text: '' }], abilityMods: { str: 4, dex: 3, int: 1 } }), inv = sheet('Investigator', 5, { abilityMods: { str: 0, dex: 3, int: 4 } });
  const planned = (sh, st, n) => SX.apply(sh, [strike(st)], SX.devise(sh, null, n === undefined ? 14 : n))[0].planned;
  assert.deepStrictEqual(planned(magus, { traits: ['finesse'] }), { natural: 14, gain: 0 }, 'Strength is better');
  assert.deepStrictEqual(planned(inv, { traits: ['finesse'] }), { natural: 14, gain: 1 });
  assert.strictEqual(planned(inv, {}), undefined, 'neither agile nor finesse');
  assert.ok(planned(inv, { attackType: 'ranged' }));
  assert.strictEqual(planned(inv, { attackType: 'ranged', traits: ['thrown'] }), undefined, 'a bola');
  assert.deepStrictEqual([SX.canDevise(magus), SX.canDevise(inv), SX.canDevise(sheet('Wizard', 5))], [true, true, false]);
  assert.deepStrictEqual(SX.devise(inv, null, 14).on, ['stratagem', 'strategic']);
  assert.deepStrictEqual([SX.useStratagem(SX.devise(inv, null, 14)).on, SX.devise(inv, SX.devise(inv, null, 14), null).on], [['strategic'], []]);
  assert.deepStrictEqual([0, 21, '5', 3.5].map((n) => SX.state({ stratagem: n }).stratagem), [null, null, null, null]);
});
