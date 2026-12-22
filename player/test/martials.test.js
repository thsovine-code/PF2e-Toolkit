/* Fighter, Gunslinger, Ranger, Rogue, Swashbuckler and Thaumaturge: what their cards roll, put on and give. The characters are made up, from the
 * demo bard's file. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const O = require('../src/options');
const { ROOT, getLibs } = require('./helpers');

const weapon = (name, more) => Object.assign({ name, qty: 1, prof: 'martial', die: 'd8', pot: 1, str: 'striking', mat: null, display: name, runes: [], damageType: 'S', attack: 14, damageBonus: 4, extraDamage: [], increasedDice: false }, more);
const ARMS = { Greatsword: { die: 'd12' }, Shortsword: { die: 'd6', damageType: 'P' }, Dagger: { die: 'd4', damageType: 'P' }, Longbow: { damageType: 'P' }, 'Flintlock Musket': { die: 'd6', damageType: 'P' }, Crossbow: { damageType: 'P' } };
function make(cls, level, feats, specials, arms) {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', 'bard.json'), 'utf8')), b = json.build || json;
  Object.assign(b, { class: cls, level, armor: [], specials: specials || [], feats: feats.map((n) => [n, null, 'Class Feat', 1]), spellCasters: [], focus: {}, focusPoints: 0 });
  b.weapons = (arms || Object.keys(ARMS)).map((n) => weapon(n, ARMS[n]));
  return C.buildCharacter(json, getLibs());
}
const card = (ch, name) => { const o = ch.options.find((x) => x.name === name); assert.ok(o, name); return o; };
const hold = (ch, ...names) => Object.assign(O.freshTracker(ch), { held: names.map((n) => ({ id: card(ch, n).id, hands: n === 'Greatsword' || n === 'Longbow' ? 2 : 1 })) });
const acts = (ch, tr, name, pick) => O.activityStrikes(card(ch, name), ch, tr, pick);
const plain = (ch, tr, name) => O.rollFor(card(ch, name), O.contextOf(tr, ch)).bonus;
const puts = (ch, name, degree) => O.putsOf(card(ch, name), degree, ch).map((p) => (p.me ? 'me ' : '') + (p.state || p.extra || p.list[0].add + ' ' + p.list[0].value) + (p.list[0] && p.list[0].until ? ' ' + p.list[0].until : ''));
const extra = (list, label) => (list.find((d) => d.label === label) || {}).formula;
const ogre = (tr) => O.addTarget(tr, { name: 'Ogre', ac: 20, will: 8 });

test('a Strike\'s conditions go by its result, and all are offered until it is known', () => {
  const ch = make('Fighter', 10, ['Intimidating Strike', 'Brutish Shove', 'Snagging Strike', 'Disarming Twist', 'Overwhelming Blow']);
  assert.deepEqual(puts(ch, 'Intimidating Strike', 'success'), ['frightened 1']);
  assert.deepEqual(puts(ch, 'Intimidating Strike', 'criticalSuccess'), ['frightened 2']);
  assert.deepEqual(puts(ch, 'Intimidating Strike', 'failure'), []);
  assert.deepEqual(O.putsOf(card(ch, 'Intimidating Strike'), null, ch).map((p) => p.label), ['on a success', 'on a critical success']);
  assert.deepEqual([puts(ch, 'Brutish Shove', 'failure'), puts(ch, 'Brutish Shove', 'criticalFailure')], [['off-guard 1 end-turn'], []]);
  assert.deepEqual([puts(ch, 'Disarming Twist', 'failure').length, puts(ch, 'Disarming Twist', 'success').length], [1, 0]);
  // on you
  assert.deepEqual(puts(ch, 'Overwhelming Blow'), ['me stunned 1', 'me off-guard 1 start-next']);
  const r = O.applyPut(O.freshTracker(ch), O.putsOf(card(ch, 'Overwhelming Blow'), null, ch)[0]);
  assert.equal(r.tracker.conditions.find((c) => c.key === 'stunned').value, 1);
  assert.equal(acts(ch, hold(ch, 'Greatsword'), 'Overwhelming Blow').mapAdd, 3);
  assert.equal(O.applyPut(O.freshTracker(ch), O.putsOf(card(ch, 'Snagging Strike'), 'success', ch)[0]), null);      // no target picked
});

test('what an activity adds to its Strike: a bonus to hit, damage, dice', () => {
  const ch = make('Ranger', 11, ['Hunter\'s Aim', 'Deadly Aim', 'Time Dilation Cascade', 'United Assault', 'Advantageous Assault']), bow = hold(ch, 'Longbow'), base = plain(ch, bow, 'Longbow');
  assert.equal(acts(ch, bow, 'Hunter\'s Aim').strikes[0].bonus, base + 2);
  const deadly = acts(ch, bow, 'Deadly Aim').strikes[0];
  assert.deepEqual([deadly.bonus, extra(deadly.damage, 'Deadly Aim')], [base - 2, '6']);
  const six = acts(ch, bow, 'Time Dilation Cascade');
  assert.deepEqual([six.strikes.length, six.mapAdd, six.strikes[5].bonus], [6, 6, base - 10]);
  const gs = hold(ch, 'Greatsword');
  assert.equal(extra(acts(ch, gs, 'Advantageous Assault').strikes[0].damage, 'Advantageous Assault'), '4');           // 2 dice, both hands
  assert.equal(extra(acts(ch, hold(ch, 'Shortsword'), 'Advantageous Assault').strikes[0].damage, 'Advantageous Assault'), '2');
  assert.equal(acts(ch, gs, 'United Assault').strikes[0].damage.length, 1);
  assert.equal(acts(ch, gs, 'United Assault', { choice: 3 }).strikes[0].damage[1].formula, '3');
});

test('a Strike after which the target saves', () => {
  const ch = make('Swashbuckler', 18, ['Stunning Finisher', 'Lethal Finisher', 'Dazing Blow'], ['Panache', 'Precise Strike']), o = card(ch, 'Stunning Finisher');
  assert.deepEqual(O.saveResults(o).statistic, 'fortitude');
  assert.equal(O.saveDc(o, ch, O.freshTracker(ch)).value, ch.classDc);
  assert.deepEqual(['success', 'failure', 'criticalFailure'].map((d) => O.saveConditions(o, d).map((c) => c.add + ' ' + c.value)), [[], ['stunned 1'], ['stunned 3']]);
  const tr = hold(ch, 'Shortsword');
  assert.ok(extra(acts(ch, tr, 'Stunning Finisher').strikes[0].damage, 'Finisher'));
  assert.equal(extra(acts(ch, tr, 'Lethal Finisher').strikes[0].damage, 'Finisher'), undefined);
});

test('panache: from a bravado action by its result, spent by a finisher, and gone in time', () => {
  const ch = make('Swashbuckler', 8, ['Confident Finisher', 'Flashy Dodge'], ['Panache', 'Stylish Combatant', 'Braggart']), tr = ogre(hold(ch, 'Shortsword')), dem = card(ch, 'Demoralize');
  assert.deepEqual(['Tumble Through', 'Demoralize', 'Feint'].map((n) => card(ch, n).traits.includes('bravado')), [true, true, false]);
  assert.equal(plain(ch, tr, 'Demoralize'), C.skillBonus(ch, 'intimidation') + 1);
  assert.equal(O.bravado(dem, ch, tr, 'criticalFailure'), null);
  const good = O.bravado(dem, ch, tr, 'success').tracker, brief = O.bravado(dem, ch, tr, 'failure').tracker;
  assert.equal(O.speedBonus(ch, good).delta, 15);         // Vivacious Speed at 8th
  const turn = (t) => O.endTurn(O.newTurn(t, ch).tracker).tracker;
  assert.equal(turn(turn(good)).states.panache, true);
  assert.equal(O.endTurn(brief).tracker.states.panache, true);
  assert.equal(turn(O.endTurn(brief).tracker).states.panache, false);
  assert.equal(turn(O.endTurn(O.bravado(dem, ch, brief, 'success').tracker).tracker).states.panache, true);      // a success makes it last
  assert.equal(turn(O.endTurn(O.gainPanache(good, true)).tracker).states.panache, true);                          // and a brief one doesn't cut it short
  assert.equal(O.use(good, card(ch, 'Confident Finisher'), undefined, { character: ch }).states.panache, false);
  assert.equal(O.bravado(dem, make('Fighter', 8, []), tr, 'success'), null);
});

test('a dodge says the AC or save it gives, with no double circumstance bonus', () => {
  const ch = make('Swashbuckler', 8, ['Flashy Dodge', 'Charmed Life', 'Dueling Parry'], ['Panache']), tr = O.freshTracker(ch), ac = ch.sheet.ac;
  assert.equal(O.guardText(card(ch, 'Flashy Dodge'), ch, tr), 'AC ' + (ac + 2) + ' against it');
  const fx = O.cardEffect(card(ch, 'Dueling Parry'), ch);
  const up = Object.assign({}, tr, { effects: [O.EF.fromList(fx.entry, fx.at, { inTurn: true })] });
  assert.equal(O.guardText(card(ch, 'Flashy Dodge'), ch, up), 'AC ' + (ac + 2) + ' against it');
  assert.match(O.guardText(card(ch, 'Charmed Life'), ch, tr), new RegExp('Reflex \\+' + (ch.sheet.saves.reflex + 2)));
});

test('Twin Feint: the second Strike is against an off-guard target, with Sneak Attack', () => {
  const ch = make('Rogue', 9, ['Twin Feint', 'Sly Striker', 'Precise Debilitations'], ['Sneak Attack', 'Debilitating Strike']), tr = hold(ch, 'Shortsword', 'Dagger'), v = acts(ch, tr, 'Twin Feint');
  assert.deepEqual(v.strikes.map((s) => s.weapon.name).sort(), ['Dagger', 'Shortsword']);
  assert.deepEqual(v.strikes.map((s) => extra(s.damage, 'Sneak Attack')), [undefined, '2d6']);
  assert.equal(v.strikes[1].mods.find((m) => m.label === 'Target off-guard').value, 2);
  const og = O.targetConditions(ogre(tr), ogre(tr).targetId, () => []), at = ogre(tr);
  assert.ok(og);
  const known = O.targetConditions(at, at.targetId, () => [{ key: 'off-guard', value: 1 }]);
  assert.equal(acts(ch, known, 'Twin Feint').strikes[1].mods.some((m) => m.label === 'Target off-guard'), false);
  // Sly Striker is for the others
  const dmg = (t) => O.strikeView(card(ch, 'Shortsword'), ch, t, O.loadout(ch, t.held)).damage.map((d) => d.label).filter(Boolean);
  assert.deepEqual([dmg(tr), dmg(at), dmg(known)], [[], ['Sly Striker'], ['Sneak Attack']]);
  assert.deepEqual(puts(ch, 'Debilitating Strike'), ['enfeebled 1 end-next', 'off-guard 1 end-next', 'debilitated']);
});

test('Poison Weapon and Analyze Weakness switch their damage on, until a hit', () => {
  const ch = make('Rogue', 12, ['Poison Weapon', 'Improved Poison Weapon', 'Analyze Weakness'], ['Sneak Attack']), o = card(ch, 'Shortsword');
  const tr = O.use(O.use(hold(ch, 'Shortsword'), card(ch, 'Poison Weapon'), undefined, { character: ch }), card(ch, 'Analyze Weakness'), undefined, { character: ch }), lo = O.loadout(ch, tr.held);
  const dmg = (t) => O.strikeView(o, ch, t, lo).damage;
  assert.deepEqual([extra(dmg(tr), 'Poison Weapon'), extra(dmg(tr), 'Analyze Weakness')], ['2d4', '3d6']);
  assert.equal(dmg(O.afterStrike(tr, ch, o, lo, false)).length, 3);
  assert.equal(dmg(O.afterStrike(tr, ch, o, lo, true)).length, 1);
});

test('gunslinger: precision by weapon, a melee and a ranged Strike in one, and the target\'s choice', () => {
  const ch = make('Gunslinger', 14, ['Stab and Blast', 'Cover Fire', 'Alchemical Shot', 'Sniper\'s Aim'], ['Slinger\'s Precision', 'Spinning Crush'], ['Shortsword', 'Flintlock Musket', 'Crossbow', 'Longbow']);
  const dmg = (n) => { const t = hold(ch, n); return extra(O.strikeView(card(ch, n), ch, t, O.loadout(ch, t.held)).damage, 'Slinger\'s Precision'); };
  assert.deepEqual([dmg('Flintlock Musket'), dmg('Crossbow'), dmg('Longbow'), dmg('Shortsword')], ['1d6', '3', undefined, undefined]);
  const v = acts(ch, hold(ch, 'Shortsword', 'Flintlock Musket'), 'Stab and Blast');
  assert.deepEqual(v.strikes.map((s) => s.weapon.name), ['Shortsword', 'Flintlock Musket']);
  assert.deepEqual([v.mapAdd, v.strikes[1].bonus], [2, plain(ch, hold(ch, 'Flintlock Musket'), 'Flintlock Musket') + 2]);
  const gun = hold(ch, 'Flintlock Musket'), b = plain(ch, gun, 'Flintlock Musket');
  assert.deepEqual([0, 1, 2].map((choice) => acts(ch, gun, 'Cover Fire', { choice }).strikes[0].bonus - b), [1, -2, -4]);
  const cold = acts(ch, gun, 'Alchemical Shot', { choice: 2 }).strikes[0].damage;
  assert.equal(cold[0].type, 'cold');
  assert.deepEqual(cold.filter((d) => d.persistent).map((d) => d.formula + ' ' + d.type), ['2d6 cold']);
});

test('skill checks of their own: which skill, against what, and a change to it', () => {
  const ch = make('Rogue', 8, ['You\'re Next', 'Watch Your Back', 'Swipe Souvenir', 'Divine Disharmony']), tr = O.freshTracker(ch);
  assert.equal(O.vsOf(card(ch, 'You\'re Next')), 'will');
  assert.equal(plain(ch, tr, 'You\'re Next'), C.skillBonus(ch, 'intimidation') + 2);
  assert.equal(O.vsOf(card(ch, 'Watch Your Back')), 'will');
  assert.deepEqual(O.skillChoices(card(ch, 'Divine Disharmony'), ch).slice().sort(), ['deception', 'intimidation']);
  assert.equal(O.skillAction(card(ch, 'Swipe Souvenir')).id, 'escape');
});

test('thaumaturge: Exploit Vulnerability, Fling Magic and the chalice', () => {
  const ch = make('Thaumaturge', 8, [], ['Exploit Vulnerability', 'Esoteric Lore', 'Chalice', 'Wand', 'Drink from the Chalice', 'Fling Magic']), tr = hold(ch, 'Shortsword');
  assert.equal(plain(ch, tr, 'Exploit Vulnerability'), ch.sheet.abilityMods.cha + 8 + 6);
  assert.deepEqual([puts(ch, 'Exploit Vulnerability', 'failure'), puts(ch, 'Exploit Vulnerability', 'criticalFailure')], [['exploit'], ['me off-guard 1 start-next']]);
  const on = O.applyPut(tr, O.putsOf(card(ch, 'Exploit Vulnerability'), 'success', ch)[0]).tracker;
  assert.ok(O.strikeView(card(ch, 'Shortsword'), ch, on, O.loadout(ch, on.held)).extras.find((x) => x.id === 'exploit').on);
  assert.deepEqual(O.givesOf(card(ch, 'Drink from the Chalice'), ch).map((g) => g.temp || g.n), [8, 24, 16, 40]);
  const fling = (p) => O.pickedCard(card(ch, 'Fling Magic'), p).ability.damage[0];
  assert.deepEqual(fling(), { formula: '6d4', type: 'cold' });
  assert.deepEqual(fling({ type: 'fire', boost: true }), { formula: '6d6', type: 'fire' });
});

test('dazzled and blinded can be put on, from a save\'s result too', () => {
  const o = { name: 'x', traits: [], text: 'Failure The target is blinded for 1 round and dazzled for 2 rounds.', spell: { save: { statistic: 'will' }, rank: 1 } };
  assert.deepEqual(O.saveConditions(o, 'failure').map((c) => c.add), ['blinded', 'dazzled']);
});
