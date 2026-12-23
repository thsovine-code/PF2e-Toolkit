// What was left in the classes done first, and the actions a champion's cause and a gunslinger's way hand out.
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../src/options.js');
const { made, opt } = require('./helpers.js');

const card = (ch, name) => ch.options.concat(ch.passives).find((o) => o.name === name);
const guns = [{ name: 'Flintlock Pistol', damageType: 'P' }, { name: 'Longsword' }];

test('a champion\'s cause gives its reaction, with the resistance worked out', () => {
  const given = { Iniquity: 'Destructive Vengeance', Grandeur: 'Flash of Grandeur', Redemption: 'Glimpse of Redemption', Justice: 'Retributive Strike', Liberation: 'Liberating Step', Obedience: 'Iron Command', Desecration: 'Selfish Shield' };
  for (const [cause, name] of Object.entries(given)) {
    const ch = made('Champion', 9, [], { specials: [cause] });
    assert.equal(opt(ch, name).cost, 'reaction', name);
    for (const other of Object.values(given)) if (other !== name) assert.equal(card(ch, other), undefined, cause + ' and ' + other);
  }
  const ch = made('Champion', 9, [], { specials: ['Justice'] });
  assert.match(O.noteText(card(ch, 'Retributive Strike'), ch), /damage: 11\./);
  const mean = made('Champion', 9, [], { specials: ['Desecration'] });
  assert.match(O.noteText(card(mean, 'Selfish Shield'), mean), /damage: 6\./);
});

test('a gunslinger\'s way gives its reload and deeds at their levels', () => {
  const has = (level) => made('Gunslinger', level, [], { specials: ['Way of the Sniper'], weapons: guns });
  const names = (ch) => ['Covered Reload', 'One Shot, One Kill', 'Vital Shot', 'Ghost Shot'].filter((n) => card(ch, n));
  assert.equal(names(has(1)).length, 2);
  assert.equal(names(has(9)).length, 3);
  assert.equal(names(has(15)).length, 4);
  // Vital Shot's extra die is for an off-guard target
  const ch = has(9), die = (choice) => O.activityStrikes(card(ch, 'Vital Shot'), ch, O.freshTracker(ch), { choice }).strikes[0].damage[0].formula;
  assert.equal(die(0), '2d8+4');
  assert.equal(die(1), '1d8+4');
  const drifter = made('Gunslinger', 15, [], { specials: ['Way of the Drifter'], weapons: guns });
  assert.equal(O.activityStrikes(card(drifter, 'Reloading Strike'), drifter, O.freshTracker(drifter), {}).strikes[0].weapon.name, 'Longsword');
  assert.equal(O.attackCount(card(drifter, "Drifter's Wake")), 3);
});

test('a free action for rolling initiative is a switch there, off until you say so', () => {
  const ch = made('Gunslinger', 5, [], { specials: ['Way of the Pistolero'] }), [b] = O.initiativeBonuses(ch).filter((x) => x.from === 'Ten Paces');
  assert.equal(b.value, 2);
  assert.ok(b.when);
  const at = (on) => { const i = O.initiative(Object.assign(O.freshTracker(ch), { init: { on } }), ch); return (i.now || i).bonus; };
  assert.equal(at([b.id]) - at([]), 2);
  assert.ok(O.initiativeBonuses(made('Swashbuckler', 5, ['Swaggering Initiative'])).some((x) => x.from === 'Swaggering Initiative'));
});

test('a greater thrall\'s extra dice are a switch on Thrall Charge', () => {
  const spells = { focus: ['Recurring Nightmare', 'Dread Mosquito Storm'], focusCantrips: ['Create Thrall', 'Thrall Charge'], tradition: 'occult' };
  const dice = (level) => { const ch = made('Necromancer', level, [], spells), t = O.extraOn(O.freshTracker(ch), 'x:recurring-nightmare'); return O.strikeView(card(ch, 'Thrall Charge'), ch, t, O.loadout(ch, [])).damage.pop().formula; };
  assert.equal(dice(13), '2d6');
  assert.equal(dice(15), '3d6');
  const ch = made('Necromancer', 18, [], spells), storm = card(ch, 'Dread Mosquito Storm');
  assert.deepEqual([1, 2, 3].map((variant) => O.spellEntries(O.pickedCard(storm, { variant }))[0].formula), ['3d10', '4d10', '5d10']);
  assert.equal(O.saveResults(O.pickedCard(storm, { variant: 1 })), null);
});

test('a big foe that falls, and an animal\'s claws', () => {
  const ch = made('Rogue', 11, ['The Harder They Fall']), o = card(ch, 'The Harder They Fall');
  assert.deepEqual(O.pickedCard(o, { variant: 1 }).ability.damage.map((d) => d.formula), ['1d6', '3d6']);
  const r = made('Ranger', 8, ['Animal Strength'], { focus: ['Animal Feature', "Ranger's Bramble"], tradition: 'primal' });
  assert.equal(card(r, 'Animal Feature Claws').strike.damage[0].formula, '1d6+2');      // expert, weapon specialization
  const b = O.saveResults(card(r, "Ranger's Bramble")).results;
  assert.match(b[3].text, /3d4 persistent bleed/);
  assert.match(b[1].text, /unaffected/);
});

test('spells of 1 to 3 actions deal what that many actions deal', () => {
  const names = ['Force Barrage', 'Force Rain', 'Concordant Choir', 'Disorienting Flash', 'Rip the Spirit', 'Banishing Touch', "Ibex's Harvest"];
  const ch = made('Wizard', 9, [], { tradition: 'arcane', spells: [[5, names]] });
  const dice = (name, rank) => [1, 2, 3].map((n) => O.spellEntries(O.pickedCard(card(ch, name), {}, n), rank).map((d) => d.formula).join('+'));
  assert.deepEqual(dice('Force Barrage', 1), ['1d4+1', '2d4+2', '3d4+3']);
  assert.deepEqual(dice('Force Barrage', 5), ['3d4+3', '6d4+6', '9d4+9']);
  assert.deepEqual(dice('Force Rain', 5), ['5d6', '10d6', '25']);
  assert.deepEqual(dice('Concordant Choir', 1), ['1d4', '2d4', '2d4']);
  assert.deepEqual(dice('Disorienting Flash', 3), ['2d10', '4d10', '4d10']);
  assert.deepEqual(dice('Rip the Spirit', 5), ['5d6', '10d6', '5d6']);
  assert.deepEqual(dice('Banishing Touch', 2), ['1d6', '2d6', '2d6']);
  assert.deepEqual(dice('Banishing Touch', 4), ['2d6', '3d6', '3d6']);
  const at = (n) => O.saveResults(O.pickedCard(card(ch, 'Force Rain'), {}, n), 5);
  assert.equal(at(2).basic, true);
  assert.equal(at(3).none, true);      // it just lands
  const ibex = O.pickedCard(card(ch, "Ibex's Harvest"), {}, 1);
  assert.equal(O.saveResults(ibex, 5), null);
  assert.equal(O.givesOf(ibex, ch, null, 5)[0].temp, 16);
});

test('a card that only names a skill rolls none by itself', () => {
  assert.equal(opt(made('Oracle', 2, ['Meddling Futures']), 'Meddling Futures').skill, null);
  assert.equal(opt(made('Sorcerer', 1, ['Tap into Blood']), 'Tap into Blood').skill, null);
});
