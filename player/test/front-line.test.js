/* Monk, Barbarian, Champion and Guardian: stances and their attacks, and what their cards roll, put on and give. The characters are made up (helpers.js made). */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const SE = require('../../shared/src/strike-extras');
const R = require('../../shared/src/rules');
const { made } = require('./helpers');

const STATS = { abilities: { str: 18, dex: 16, con: 14, cha: 16 } };
const card = (ch, name) => { const o = ch.options.concat(ch.passives).find((x) => x.name === name); assert.ok(o, name); return o; };
const fresh = (ch) => O.freshTracker(ch);
const ogre = (tr) => O.addTarget(tr, { name: 'Ogre', ac: 20, fortitude: 10, reflex: 8, will: 6 });
const use = (tr, ch, name, more) => O.use(tr, card(ch, name), undefined, Object.assign({ character: ch }, more));
const ac = (tr, ch) => O.statWith(ch.sheet.ac, R.acTarget(), O.whoOf(ch, tr)).value;
const see = (ch, tr, name) => O.assess(card(ch, name), O.contextOf(tr, ch));
const dmg = (ch, tr, name) => O.strikeView(card(ch, name), ch, tr, O.loadout(ch, tr.held || [])).damage;
const puts = (ch, name, degree) => O.putsOf(card(ch, name), degree, ch).map((p) => (p.me ? 'me ' : '') + p.list.map((l) => l.add + ' ' + l.value + (l.until ? ' ' + l.until : '')).join());
const acts = (ch, tr, name, pick) => O.activityStrikes(card(ch, name), ch, tr, pick);
const saves = (ch, name) => O.saveResults(card(ch, name)).results.map((r) => O.saveConditions(card(ch, name), r.degree).map((c) => c.add + ' ' + c.value).join());

test('a stance gives its attack, its bonus and its block, one stance at a time', () => {
  const ch = made('Monk', 5, ['Crane Stance', 'Dragon Stance', 'Tiger Stance'], STATS), wing = card(ch, 'Crane Wing'), tail = card(ch, 'Dragon Tail');
  // level 5, expert (+4), Str or Dex: crane wing is finesse, the tail is not, and both use the better or Strength
  assert.equal(wing.strike.bonus, 5 + 4 + 4);
  assert.deepEqual([wing.strike.damage[0].formula, tail.strike.damage[0].formula], ['1d6+4', '1d10+4']);
  assert.ok(wing.traits.includes('agile') && tail.traits.includes('backswing'));
  let tr = fresh(ch);
  assert.match(see(ch, tr, 'Crane Wing').reasons.join(), /Enter Crane Stance first/);
  const before = ac(tr, ch);
  tr = use(tr, ch, 'Crane Stance');
  assert.equal(O.stanceOf(ch, tr).name, 'Crane Stance');
  assert.equal(ac(tr, ch), before + 1);
  assert.deepEqual(see(ch, tr, 'Crane Wing').reasons, []);
  assert.match(see(ch, tr, 'Crane Stance').reasons.join(), /in this stance already/);
  tr = use(tr, ch, 'Dragon Stance');
  assert.equal(ac(tr, ch), before, 'the crane\'s bonus went with its stance');
  assert.match(see(ch, tr, 'Crane Wing').reasons.join(), /Enter Crane Stance first/);
  tr = O.endEncounter(tr, ch).tracker || O.endEncounter(tr, ch);
  assert.equal(O.stanceOf(ch, tr), null);
  // by hand: the switch off, nothing happens by itself
  assert.equal(O.stanceOf(ch, use(fresh(ch), ch, 'Crane Stance', { keepStance: true })), null);
});

test('a stance\'s attack follows the level: dice, potency and specialization', () => {
  const at = (level, unarmed, more) => card(made('Monk', level, ['Wolf Stance'], Object.assign({}, STATS, { proficiencies: { unarmed } }, more)), 'Wolf Jaw').strike;
  assert.deepEqual([at(1, 4).bonus, at(1, 4).damage[0].formula], [9, '1d8+4']);
  // expert at 7: weapon specialization is 2
  assert.deepEqual([at(7, 4).bonus, at(7, 4).damage[0].formula], [15, '1d8+6']);
});

test('Mountain Stance: +4 item AC in place of Dexterity, 5 feet slower; Stronghold lets 1 of it back', () => {
  const plain = made('Monk', 6, ['Mountain Stance'], STATS), strong = made('Monk', 6, ['Mountain Stance', 'Mountain Stronghold'], STATS);
  const gain = (ch) => ac(use(fresh(ch), ch, 'Mountain Stance'), ch) - ac(fresh(ch), ch);
  assert.deepEqual([gain(plain), gain(strong)], [4 - 3, 4 - 2]);
  const tr = use(use(fresh(strong), strong, 'Mountain Stance'), strong, 'Mountain Stronghold');
  assert.equal(O.buffsOf(card(strong, 'Mountain Stronghold'), strong)[0].make.mods[0].value, 2);
  assert.deepEqual(see(plain, fresh(plain), 'Falling Stone').reasons.length, 1);
  assert.ok(tr.effects.length);
});

test('Monk: activities use the stance\'s attack, with what they add', () => {
  const ch = made('Monk', 14, ['Wolf Stance', 'Wolf Drag', 'Rain of Embers Stance', 'Blazing Talon Surge', 'Rushing Goat Stance', 'Five-Gods Ram', 'Disrupt Qi', 'Whirling Throw', 'Mountain Stance', 'Mountain Quake', 'Tiger Stance'], STATS);
  const wolf = use(fresh(ch), ch, 'Wolf Stance'), drag = acts(ch, wolf, 'Wolf Drag').strikes[0];
  assert.deepEqual([drag.weapon.name, drag.addTraits, puts(ch, 'Wolf Drag', 'success'), puts(ch, 'Wolf Drag', 'failure')], ['Wolf Jaw', ['fatal-d12'], ['prone 1'], []]);
  assert.match(see(ch, fresh(ch), 'Wolf Drag').reasons.join(), /Wolf/);
  const talon = acts(ch, use(fresh(ch), ch, 'Rain of Embers Stance'), 'Blazing Talon Surge').strikes[0].damage;
  assert.deepEqual([talon[1].formula, talon[1].type, talon[1].persistent], ['1d4', 'fire', true]);
  const ram = acts(ch, use(fresh(ch), ch, 'Rushing Goat Stance'), 'Five-Gods Ram');
  assert.deepEqual([ram.strikes.length, ram.mapAdd, ram.strikes[0].bonus === ram.strikes[1].bonus], [2, 2, true]);
  assert.deepEqual(acts(ch, wolf, 'Disrupt Qi').strikes[0].damage.pop().formula, '2d6');
  // thrown 10 + 5 x 4 = 30 feet: 3d6 + Str, and a modifier for its size
  assert.deepEqual(O.hurtsOf(card(ch, 'Whirling Throw'), 'success', ch), { formula: '3d6+4', type: 'bludgeoning' });
  assert.equal(O.hurtsOf(card(ch, 'Whirling Throw'), 'failure', ch), null);
  const roll = (choice) => O.rollFor(card(ch, 'Whirling Throw'), Object.assign(O.contextOf(fresh(ch), ch), { picks: { [card(ch, 'Whirling Throw').id]: { choice } } })).bonus;
  assert.deepEqual([roll(1) - roll(0), roll(2) - roll(0), roll(4) - roll(0)], [-2, -4, 4]);
  assert.deepEqual([card(ch, 'Mountain Quake').ability.damage[0].formula, saves(ch, 'Mountain Quake')], ['4', ['', '', 'prone 1', 'prone 1']]);
  assert.match(card(ch, 'Tiger Claw').strike.onCrit, /1d4 persistent bleed/);
});

test('Monk: what a later moment brings waits for it, and Golden Body heals', () => {
  const ch = made('Monk', 20, ['Stumbling Stance', 'Golden Body', 'Stunning Blows', 'Prevailing Position', 'Crane Stance'], STATS);
  assert.ok(card(ch, 'Stumbling Stance').later && card(ch, 'Stumbling Stance').happens);
  assert.ok(card(ch, 'Golden Body').happens);
  assert.equal(O.regainOf(card(ch, 'Golden Body'), ch, fresh(ch)), 20);
  assert.deepEqual(saves(ch, 'Stunning Blows'), ['', '', 'stunned 1', 'stunned 3']);
  const tr = use(use(fresh(ch), ch, 'Crane Stance'), ch, 'Prevailing Position');
  assert.equal(O.stanceOf(ch, tr), null, 'it gives up the stance');
});

test('Monk: focus spells grow with the actions and the rank', () => {
  const ch = made('Monk', 9, [], { focus: ['Qi Blast', "Wronged Monk's Wrath"], abilities: STATS.abilities }), d = (n, actions) => O.spellEntries(O.pickedCard(card(ch, n), null, actions), 5).map((x) => x.formula);
  assert.deepEqual([d('Qi Blast', 1), d('Qi Blast', 2), d('Qi Blast', 3)], [['4d6'], ['7d6'], ['8d6']]);      // rank 5: +1d6, or +2d6, for each rank over 3
  assert.deepEqual(d("Wronged Monk's Wrath", 3), ['4d6', '4d12']);
  const nine = O.spellEntries(O.pickedCard(card(ch, "Wronged Monk's Wrath"), null, 2), 7).map((x) => x.formula);
  assert.deepEqual(nine, ['5d6', '5d12']);
});

test('Barbarian: Rage gives its temporary Hit Points and its instinct\'s damage', () => {
  const ch = made('Barbarian', 7, ['Furious Finish', 'Rip and Tear', 'Mage Hunter'], Object.assign({ specials: ['Rage', 'Elemental Instinct'], weapons: [{ name: 'Greataxe', die: 'd12' }] }, STATS));
  assert.equal(O.tempOf(card(ch, 'Rage'), ch), 9);
  const rage = SE.known(ch.sheet, []).find((x) => x.id === 'rage');
  assert.equal(rage.formula({ traits: [] }), '6');
  assert.equal(rage.formula({ traits: ['agile'] }), '3');
  const inst = (name, level) => SE.known(made('Barbarian', level, [], { specials: [name] }).sheet, []).find((x) => x.id === 'rage').formula({ traits: [] });
  assert.deepEqual(['Fury Instinct', 'Dragon Instinct', 'Giant Instinct', 'Animal Instinct', 'Ligneous Instinct', 'Decay Instinct'].map((n) => [1, 7, 15].map((l) => inst(n, l)).join('/')), ['3/7/13', '4/8/16', '6/10/18', '2/5/12', '6/10/18', '6/10/18']);
  const tr = Object.assign(fresh(ch), { held: [{ id: card(ch, 'Greataxe').id, hands: 2 }] }), raging = use(tr, ch, 'Rage');
  const finish = acts(ch, raging, 'Furious Finish', { choice: 2 }).strikes[0].damage;
  assert.equal(finish[finish.length - 1].formula, '8');
  assert.equal(use(raging, ch, 'Furious Finish').states.rage, false);
  assert.deepEqual([puts(ch, 'Mage Hunter', 'success'), puts(ch, 'Mage Hunter', 'criticalSuccess')], [['stupefied 1 start-next'], ['stupefied 2 start-next']]);
});

test('Barbarian: breath, explosion, and a feat\'s number at its level', () => {
  const ch = made('Barbarian', 12, ["Dragon's Rage Breath", 'Elemental Explosion', 'Rip and Tear', 'Renewed Vigor', 'Desperate Wrath'], Object.assign({ specials: ['Rage'], weapons: [{ name: 'Fist', prof: 'unarmed', die: 'd4', damageType: 'B' }] }, STATS));
  const breath = O.pickedCard(card(ch, "Dragon's Rage Breath"), { type: 'cold' });
  assert.deepEqual([breath.ability.damage[0].formula, breath.ability.damage[0].type, breath.ability.save.statistic], ['12d6', 'cold', 'reflex']);
  assert.equal(card(ch, 'Elemental Explosion').ability.damage[0].formula, '12d8');
  assert.equal(acts(ch, fresh(ch), 'Rip and Tear').strikes[0].damage.pop().formula, '2d6');
  assert.deepEqual(O.givesOf(card(ch, 'Renewed Vigor'), ch).map((g) => g.temp), [8, 14]);
  assert.deepEqual(O.buffsOf(card(ch, 'Desperate Wrath'), ch)[0].make.mods.map((m) => m.value), [2, -1]);
});

test('Champion: a reaction\'s damage, and the switch that lasts as long as its effect', () => {
  const at = (level) => made('Champion', level, [], Object.assign({ specials: ['Destructive Vengeance', 'Selfish Shield', 'Iron Command'], weapons: [{ name: 'Longsword' }] }, STATS));
  assert.deepEqual([1, 5, 9, 12, 16, 19].map((l) => card(at(l), 'Destructive Vengeance').ability.damage[0].formula), ['1d6', '2d6', '3d6', '4d6', '5d6', '6d6']);
  const ch = at(9), b = O.buffsOf(card(ch, 'Destructive Vengeance'), ch)[0];
  assert.deepEqual([b.on, SE.known(ch.sheet, []).find((x) => x.id === 'x:destructive-vengeance').formula, SE.known(ch.sheet, []).find((x) => x.id === 'x:iron-command').formula], [['x:destructive-vengeance'], '4', '2']);
  // used on someone else's turn: on until the end of your next one
  let tr = O.endTurn(Object.assign(fresh(ch), { held: [{ id: card(ch, 'Longsword').id, hands: 1 }] })).tracker;
  tr = O.extraOn(O.addEffect(tr, O.EF.make(b.make, { inTurn: false }).effect), b.on[0]);
  const spirit = (t) => dmg(ch, t, 'Longsword').filter((d) => d.type === 'spirit').map((d) => d.formula);
  tr = O.newTurn(tr, ch).tracker;
  assert.deepEqual(spirit(tr), ['4']);
  tr = O.endTurn(tr).tracker;
  assert.deepEqual(spirit(tr), []);
  assert.equal(O.saveResults(card(ch, 'Destructive Vengeance')).none, true, 'no save: it just takes it');
});

test('Champion: Lay on Hands heals or hurts, and its touches', () => {
  const ch = made('Champion', 12, ['Smite', 'Divine Grace', 'Accelerating Touch', 'Rejuvenating Touch', 'Oath of the Slayer', 'Enforce Oath'], Object.assign({ focus: ['Lay on Hands', 'Touch of the Void'] }, STATS)), lay = card(ch, 'Lay on Hands');
  assert.equal(O.healSpell(O.pickedCard(lay, { variant: 0 }), ch, { castRank: 6 }).heal, '36');
  const harm = O.pickedCard(lay, { variant: 1 });
  assert.equal(O.healSpell(harm, ch, { castRank: 6 }), null);
  assert.deepEqual([O.spellEntries(harm, 6)[0].formula, O.saveResults(harm, 6).basic], ['6d6', true]);
  assert.equal(O.healSpell(O.pickedCard(card(ch, 'Touch of the Void'), { variant: 1 }), ch, { castRank: 6 }).heal, '36');
  assert.deepEqual(O.buffsOf(card(ch, 'Smite'), ch).map((b) => b.make.mods[0].value), [3, 4]);
  const thirteen = made('Champion', 13, ['Smite'], STATS);
  assert.deepEqual(O.buffsOf(card(thirteen, 'Smite'), thirteen).map((b) => b.make.mods[0].value), [4, 6]);
  assert.equal(SE.known(ch.sheet, []).find((x) => x.id === 'x:oath-of-the-slayer').formula, '2');
  assert.match(O.guardText(card(ch, 'Divine Grace'), ch, fresh(ch)), /for that save/);
});

test('Guardian: its armored fist, its saves, and dice that depend on the taunt', () => {
  const ch = made('Guardian', 18, ['Shoulder Check', 'Ring Their Bell', 'Stomp Ground', 'Shield Wallop', 'Tough Cookie', 'Weakening Assault', 'Demolish Defenses', 'Clobber', 'Armored Courage', 'Repositioning Block'],
    Object.assign({ specials: ['Taunt'], weapons: [{ name: 'Longsword' }, { name: 'Fist', prof: 'unarmed', die: 'd4', damageType: 'B' }] }, STATS)), tr = Object.assign(fresh(ch), { held: [{ id: card(ch, 'Longsword').id, hands: 1 }] });
  assert.equal(acts(ch, tr, 'Shoulder Check').strikes[0].weapon.name, 'Fist');
  assert.deepEqual([puts(ch, 'Shoulder Check', 'success'), puts(ch, 'Shoulder Check', 'criticalFailure')], [['off-guard 1 end-turn'], ['me off-guard 1 end-next']]);
  assert.deepEqual(saves(ch, 'Ring Their Bell'), ['', 'stunned 1', 'stunned 2', 'stunned 3']);
  assert.deepEqual(saves(ch, 'Stomp Ground'), ['', 'off-guard 1', 'prone 1', 'prone 1']);
  const dice = (choice) => acts(ch, tr, 'Demolish Defenses', { choice }).strikes[0].damage[0].formula;
  assert.deepEqual([dice(0), dice(1)], ['2d8+4', '3d8+4']);
  assert.deepEqual([acts(ch, tr, 'Clobber').mapAdd, acts(ch, tr, 'Weakening Assault').strikes.length], [2, 2]);
  assert.equal(O.tempOf(card(ch, 'Armored Courage'), ch), 18);
  assert.equal(O.tempOf(card(ch, 'Tough Cookie'), ch), Math.floor(ch.sheet.hp / 2));
  assert.ok(ogre(tr).targets.length);
});

test('a bonus to Strike damage is a Strike\'s alone, and Lay on Hands gives its AC only to the living', () => {
  const ch = made('Champion', 9, ['Smite'], Object.assign({ specials: ['Destructive Vengeance'], focus: ['Lay on Hands'], weapons: [{ name: 'Longsword' }] }, STATS));
  const make = O.buffsOf(card(ch, 'Smite'), ch)[0].make, tr = Object.assign(fresh(ch), { effects: [O.EF.make(make).effect] }), who = O.whoOf(ch, tr);
  const dmg = (o) => O.damageWith([{ formula: '1d6', type: 'spirit' }], O.damageStat(o), who).damage[0].formula;
  assert.equal(dmg(card(ch, 'Longsword')), '1d6+3');
  assert.equal(dmg(card(ch, 'Destructive Vengeance')), '1d6');
  const hands = card(ch, 'Lay on Hands'), ac = (variant) => O.buffsOf(O.pickedCard(hands, { variant }), ch).length;
  assert.deepEqual([ac(0) > 0, ac(1) < ac(0)], [true, true]);
});

test('a stance\'s attack is worked out from the Fist the file has, and there is none without a proficiency', () => {
  const ch = made('Monk', 10, ['Crane Stance', 'Ironblood Stance'], Object.assign({ weapons: [{ name: 'Fist', prof: 'unarmed', die: 'd6', damageType: 'B', str: 'striking', pot: 1, attack: 21, damageBonus: 7 }] }, STATS));
  assert.deepEqual([card(ch, 'Crane Wing').strike.bonus, card(ch, 'Crane Wing').strike.damage[0].formula, card(ch, 'Iron Sweep').strike.damage[0].formula], [21, '2d6+7', '2d8+7']);
});
