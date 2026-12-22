/* Spellstrike: the spell it carries, the slot it spends, and when it is charged. The magus is made up, from the demo bard's file. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../src/abilities');
const C = require('../src/character');
const O = require('../src/options');
const { ROOT, getLibs, opt } = require('./helpers');

const FEATS = ['Magus\'s Analysis', 'Running Recharge', 'Spell Crash', 'Devastating Spellstrike', 'Lunging Spellstrike', 'Spell Swipe', 'Spell Retaliation', 'Meteoric Spellstrike', 'Unsheathing the Sword-Light'];
function magus(change) {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', 'bard.json'), 'utf8')), b = json.build || json;
  Object.assign(b, { class: 'Magus', level: 5, keyability: 'str', specials: ['Spellstrike', 'Arcane Cascade', 'Conflux Spells'], feats: FEATS.map((n) => [n, null, 'Class Feat', 1]) });
  b.weapons = [{ name: 'Longsword', qty: 1, prof: 'martial', die: 'd8', pot: 1, str: 'striking', mat: null, display: 'Longsword', runes: [], damageType: 'S', attack: 14, damageBonus: 4, extraDamage: [], increasedDice: false },
    { name: 'Longbow', qty: 1, prof: 'martial', die: 'd8', pot: 0, str: '', mat: null, display: 'Longbow', runes: [], damageType: 'P', attack: 12, damageBonus: 0, extraDamage: [], increasedDice: false }];
  b.spellCasters = [{ name: 'Magus', magicTradition: 'arcane', spellcastingType: 'prepared', ability: 'int', proficiency: 2, focusPoints: 0, innate: false, perDay: [5, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0],
    spells: [{ spellLevel: 0, list: ['Ignition', 'Shield', 'Electric Arc'] }, { spellLevel: 1, list: ['Shocking Grasp'] }, { spellLevel: 3, list: ['Fireball', 'Haste'] }],
    prepared: [{ spellLevel: 0, list: ['Ignition', 'Shield', 'Electric Arc'] }, { spellLevel: 1, list: ['Shocking Grasp'] }, { spellLevel: 3, list: ['Fireball', 'Haste'] }], blendedSpells: [] }];
  b.focusPoints = 1;
  b.focus = { arcane: { int: { abilityBonus: 3, proficiency: 2, itemBonus: 0, focusCantrips: [], focusSpells: ['Dimensional Assault'] } } };
  if (change) change(b);
  return C.buildCharacter(json, getLibs());
}
const card = (ch, name) => ch.options.find((o) => o.name === name);
const view = (ch, tr, pick, name) => O.activityStrikes(card(ch, name || 'Spellstrike'), ch, tr, pick);
const armed = (ch) => Object.assign(O.freshTracker(ch), { held: [{ id: ch.options.find((o) => o.strike && o.name === 'Longsword').id, hands: 1 }] });
const status = (ch, tr, name) => O.assess(card(ch, name), O.contextOf(tr, ch));
const SPENT = /spent: recharge it first/;

test('it offers the spells with a spell attack or a save, cantrips first', () => {
  const ch = magus(), v = view(ch, armed(ch));
  assert.deepEqual(v.spells.map((s) => [s.o.name, s.attack, s.kind]), [['Electric Arc', false, 'cantrip'], ['Ignition', true, 'cantrip'], ['Shocking Grasp', true, 'each'], ['Fireball', false, 'each']]);
  assert.equal(v.spell.o.name, 'Electric Arc');       // a cantrip to begin with, so no slot goes by accident
  assert.equal(v.mapAdd, 2);
  assert.equal(v.strikes.length, 1);
});

test('a spell attack\'s damage goes with the Strike\'s; a save spell\'s is rolled apart', () => {
  const ch = magus(), tr = armed(ch), id = (n) => card(ch, n).id;
  const grasp = view(ch, tr, { spell: id('Shocking Grasp') });
  assert.equal(grasp.strikes[0].damage.length, 2);
  assert.deepEqual([grasp.strikes[0].damage[1].formula, grasp.strikes[0].damage[1].type, grasp.strikes[0].damage[1].label], ['2d12', 'electricity', 'Shocking Grasp']);
  const ball = view(ch, tr, { spell: id('Fireball') });
  assert.equal(ball.strikes[0].damage.length, 1);
  assert.deepEqual(ball.spell.entries.map((d) => d.formula + ' ' + d.type), ['6d6 fire']);
  // what the Strike's result means for the spell
  assert.match(O.carriedLine(card(ch, 'Fireball'), false, 'criticalFailure'), /disrupted/);
  assert.equal(O.carriedLine(card(ch, 'Fireball'), false, 'failure'), '');
  assert.match(O.carriedLine(card(ch, 'Shocking Grasp'), true, 'failure'), /misses too/);
});

test('using it casts the spell, counts as two attacks and spends the Spellstrike', () => {
  const ch = magus(), tr = armed(ch), v = view(ch, tr, { spell: card(ch, 'Shocking Grasp').id });
  const after = O.use(tr, card(ch, 'Spellstrike'), undefined, { character: ch, attacks: v.mapAdd, weapons: v.strikes.map((s) => s.weapon), spell: O.spellOf(v) });
  assert.equal(after.turn.actionsUsed, 2);
  assert.equal(after.turn.attacks, 2);
  assert.equal(after.states.spellstrikeSpent, true);
  assert.equal(view(ch, after, { spell: card(ch, 'Shocking Grasp').id }).spell.left, 0);
  assert.equal(view(ch, after).spells.find((s) => s.o.name === 'Fireball').left, 1);
  assert.match(status(ch, after, 'Spellstrike').reasons.join(), SPENT);
  assert.equal(tr.states.spellstrikeSpent, undefined);                   // the old tracker is left for Undo
  // a cantrip spends nothing
  const free = O.use(tr, card(ch, 'Spellstrike'), undefined, { character: ch, attacks: 2, spell: O.spellOf(view(ch, tr)) });
  assert.deepEqual(free.spells.used, tr.spells.used);
});

test('it stays spent until something recharges it', () => {
  const ch = magus(), spent = Object.assign(armed(ch), { states: { spellstrikeSpent: true } });
  const charged = (name) => !O.use(spent, card(ch, name), undefined, { character: ch }).states.spellstrikeSpent;
  for (const n of ['Recharge Spellstrike', 'Dimensional Assault', 'Magus\'s Analysis', 'Running Recharge', 'Spell Retaliation']) assert.equal(charged(n), true, n);
  for (const n of ['Haste', 'Shocking Grasp', 'Stride']) assert.equal(charged(n), false, n);
  assert.equal(O.newTurn(spent, ch).tracker.states.spellstrikeSpent, true);
  assert.equal(O.endEncounter(spent, ch).states.spellstrikeSpent, false);
  assert.equal(O.newDay(spent).states.spellstrikeSpent, false);
  // the Recharge card and Spell Retaliation only have a use once it is spent
  assert.match(status(ch, armed(ch), 'Recharge Spellstrike').reasons.join(), /charged already/);
  assert.equal(status(ch, spent, 'Recharge Spellstrike').status, 'unlocked');
  assert.match(status(ch, armed(ch), 'Spell Retaliation').reasons.join(), /charged already/);
  // by hand, from States
  assert.ok(O.statesFor(ch).some((s) => s.key === 'spellstrikeSpent' && s.off));
});

test('the feats that make a Spellstrike: which carry one, with what, and that they spend it', () => {
  const ch = magus(), tr = armed(ch), names = (n) => view(ch, tr, null, n).spells.map((s) => s.o.name);
  assert.deepEqual(names('Lunging Spellstrike'), ['Shocking Grasp', 'Fireball']);          // no cantrip or focus spell
  assert.equal(names('Devastating Spellstrike').length, 4);
  assert.equal(O.carriesSpell(card(ch, 'Spell Swipe')), null);                             // two Strikes: by hand
  assert.deepEqual(view(ch, tr, null, 'Meteoric Spellstrike').weapons.map((w) => w.o.name), ['Longbow']);
  for (const n of ['Devastating Spellstrike', 'Lunging Spellstrike', 'Spell Swipe', 'Spell Crash', 'Unsheathing the Sword-Light']) {
    assert.equal(O.use(tr, card(ch, n), undefined, { character: ch }).states.spellstrikeSpent, true, n);
  }
  const spent = Object.assign({}, tr, { states: { spellstrikeSpent: true } });
  for (const n of ['Devastating Spellstrike', 'Lunging Spellstrike', 'Spell Swipe', 'Spell Crash']) assert.match(status(ch, spent, n).reasons.join(), SPENT, n);
  // the rest of the sentence is still the player's to check
  assert.match(status(ch, tr, 'Unsheathing the Sword-Light').checks.join(), /sword group/);
  assert.deepEqual(status(ch, tr, 'Devastating Spellstrike').checks, []);
});

test('ranged Spellstrikes only with a hybrid study that allows them', () => {
  const ch = magus(), star = magus((b) => b.specials.push('Starlit Span'));
  const names = (c) => view(c, armed(c)).weapons.map((w) => w.o.name);
  assert.ok(!names(ch).includes('Longbow'));
  assert.ok(names(star).includes('Longbow') && names(star).includes('Longsword'));
});

test('the archetype\'s has no 1-action recharge, and no conflux recharge', () => {
  const ch = magus((b) => { b.class = 'Fighter'; b.specials = []; b.feats = [['Spellstriker', null, 'Class Feat', 4]]; });
  assert.ok(opt(ch, 'Spellstrike'));
  assert.equal(opt(ch, 'Recharge Spellstrike'), undefined);
  assert.equal(O.rechargesSpellstrike(card(ch, 'Dimensional Assault'), ch), false);
});

test('a planned turn: Spellstrike, recharge, and a second one with the slot gone', () => {
  const ch = magus(), tr = armed(ch), id = (n) => card(ch, n).id;
  const run = (names) => O.planTurn(tr, ch, names.map((n, i) => ({ key: 'k' + i, id: id(n) })), { picks: { [id('Spellstrike')]: { spell: id('Shocking Grasp') } } });
  const twice = run(['Spellstrike', 'Spellstrike']);
  assert.match(twice.steps[1].view.reasons.join(), SPENT);
  assert.equal(twice.steps[1].view.act.spell.left, 0);
  const again = run(['Spellstrike', 'Recharge Spellstrike']);
  assert.equal(again.steps[1].view.status, 'unlocked');
  assert.equal(again.end.states.spellstrikeSpent, false);
});

test('Spellstrike\'s card no longer says its spell is by hand; Spell Swipe\'s does', () => {
  const ch = magus();
  assert.deepEqual(A.gaps(card(ch, 'Spellstrike'), ch), []);
  assert.ok(A.gaps(card(ch, 'Spell Swipe'), ch).some((g) => g.kind === 'spell'));
});
