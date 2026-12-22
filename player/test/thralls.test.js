/* The count of thralls, what the necromancer's cards do to it, and the conditions a save's result puts on a target. The necromancer is
 * made up, from the demo bard's file. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../src/abilities');
const C = require('../src/character');
const O = require('../src/options');
const { ROOT, getLibs } = require('./helpers');

const FEATS = ['Draining Strike', 'Reclaim Power', 'Power Hungry', 'Bone Burst', 'Body Shield', 'Osteo Armaments', 'Amalgamate', 'Instant Army', 'Instinctual Creation', 'Become as Spirit'];
const GRAVE = ['Necrotic Bomb', 'Blood Infusion', 'Life Tap', 'Dead Weight', 'Muscle Barrier', 'Bony Barrage', 'Deathly Scream', 'Bloody Tendrils'];
function necromancer(level, specials) {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', 'bard.json'), 'utf8')), b = json.build || json;
  Object.assign(b, { class: 'Necromancer', level: level || 7, keyability: 'int', specials: specials || ['Puppeteer', 'Blood', 'Consume Thrall', 'Command a Thrall', 'Inevitable Return'], feats: FEATS.map((n) => [n, null, 'Class Feat', 1]) });
  b.weapons = [{ name: 'Longsword', qty: 1, prof: 'martial', die: 'd8', pot: 1, str: 'striking', mat: null, display: 'Longsword', runes: [], damageType: 'S', attack: 14, damageBonus: 4, extraDamage: [], increasedDice: false }];
  b.spellCasters = [];
  b.focusPoints = 3;
  b.focus = { occult: { int: { abilityBonus: 4, proficiency: 4, itemBonus: 0, focusCantrips: ['Create Thrall', 'Thrall Charge'], focusSpells: GRAVE } } };
  return C.buildCharacter(json, getLibs());
}
const card = (ch, name) => { const o = ch.options.find((x) => x.name === name); assert.ok(o, name); return o; };
const having = (ch, n, more) => Object.assign(O.freshTracker(ch), { thralls: n }, more);
const use = (ch, tr, name, more) => O.use(tr, card(ch, name), undefined, Object.assign({ character: ch }, more));
const status = (ch, tr, name) => O.assess(card(ch, name), O.contextOf(tr, ch));

test('making thralls: Create Thrall, and the Puppeteer\'s extra one once a round', () => {
  const ch = necromancer(), plain = necromancer(7, ['Reaper', 'Bone']);
  let tr = use(ch, O.freshTracker(ch), 'Create Thrall');
  assert.equal(tr.thralls, 3);
  tr = use(ch, tr, 'Create Thrall');
  assert.equal(tr.thralls, 5);                                                  // the extra one is spent this round
  tr = use(ch, O.newTurn(tr, ch).tracker, 'Create Thrall', { thrallPick: { thralls: 1 } });
  assert.equal(tr.thralls, 7);                                                  // one, commanded at once, and the extra one
  assert.equal(use(plain, O.freshTracker(plain), 'Create Thrall').thralls, 2);
  assert.equal(use(ch, having(ch, 0), 'Inevitable Return').thralls, 1);
  assert.equal(use(ch, having(ch, 1), 'Instant Army', { thrallPick: { thralls: 12 } }).thralls, 13);
  assert.equal(use(ch, having(ch, 0), 'Bloody Tendrils').thralls, 3);
  assert.equal(O.endEncounter(tr, ch).thralls, 0);
});

test('destroying them: the count, what a card needs, and Undo\'s copy left alone', () => {
  const ch = necromancer(), tr = having(ch, 2), after = use(ch, tr, 'Necrotic Bomb');
  assert.equal(after.thralls, 1);
  assert.equal(after.turn.thrallsLost, 1);
  assert.equal(tr.thralls, 2);
  assert.equal(use(ch, having(ch, 2), 'Amalgamate').thralls, 1);
  assert.equal(use(ch, having(ch, 2), 'Deathly Scream').thralls, 2);            // it uses one, which stays
  for (const n of ['Necrotic Bomb', 'Thrall Strike', 'Command a Thrall', 'Bone Burst', 'Deathly Scream', 'Thrall Charge']) assert.match(status(ch, having(ch, 0), n).reasons.join(), /You have no thralls/, n);
  assert.match(status(ch, having(ch, 1), 'Amalgamate').reasons.join(), /Needs 2 thralls; you have 1/);
  assert.doesNotMatch(status(ch, having(ch, 0), 'Draining Strike').reasons.join(), /thrall/i);   // it can be made without
  assert.equal(status(ch, having(ch, 1), 'Necrotic Bomb').status, 'ready');
});

test('Blood heals you for each thrall destroyed, more as you level', () => {
  const at = (level, n) => O.thrallsLost(necromancer(level), n).find((r) => r.name === 'Blood').n;
  assert.deepEqual([at(4, 1), at(5, 1), at(9, 2)], [1, 2, 6]);
  assert.ok(O.thrallsLost(necromancer(), 1).some((r) => r.name === 'Become as Spirit' && r.n === 0));
  assert.deepEqual(O.thrallsLost(necromancer(), 0), []);
});

test('Draining Strike: a die of spirit damage a thrall, as many as the level allows', () => {
  const ch = necromancer(), high = necromancer(10), dice = (c, n, pick) => O.activityStrikes(card(c, 'Draining Strike'), c, having(c, n), pick).strikes[0].damage.filter((d) => d.label === O.DRAIN).map((d) => d.formula + ' ' + d.type);
  assert.deepEqual(dice(ch, 3), ['1d6 spirit']);
  assert.deepEqual(dice(ch, 0), []);
  assert.deepEqual(dice(ch, 3, { thralls: 0 }), []);
  assert.deepEqual(dice(high, 3, { thralls: 2 }), ['2d6 spirit']);
  assert.deepEqual(dice(high, 1, { thralls: 2 }), ['1d6 spirit']);
  assert.equal(O.activityStrikes(card(ch, 'Draining Strike'), ch, having(ch, 1)).mapAdd, 2);
});

test('Reclaim Power: up to three, the level in HP for each, and Power Hungry\'s Focus Points', () => {
  const ch = necromancer(), at = (n, pick) => O.thrallUse(card(ch, 'Reclaim Power'), ch, having(ch, n), pick);
  assert.deepEqual([at(5).kill, at(5).heal, at(2).heal, at(5, { thralls: 1 }).heal], [3, 21, 14, 7]);
  let tr = use(ch, having(ch, 4), 'Necrotic Bomb');
  const left = (t) => { const p = O.spellUse(ch, t.spells).tracked.flatMap((x) => x.pools).find((x) => x.kind === 'focus'); return p.max - p.used; };
  tr = use(ch, use(ch, tr, 'Dead Weight'), 'Life Tap');
  assert.equal(left(tr), 0);
  assert.equal(left(use(ch, Object.assign({}, tr, { thralls: 1 }), 'Reclaim Power')), 0);
  assert.equal(left(use(ch, Object.assign({}, tr, { thralls: 3 }), 'Reclaim Power')), 3);
  // Consume Thrall: one back, only when there are none left
  assert.equal(left(use(ch, Object.assign({}, tr, { thralls: 1 }), 'Consume Thrall')), 1);
  assert.match(status(ch, having(ch, 1), 'Consume Thrall').reasons.join(), /Only with no Focus Points left; you have 3/);
});

test('Thrall Charge\'s switch destroys the thrall with its Strike', () => {
  const ch = necromancer(), o = card(ch, 'Thrall Charge'), on = O.toggleExtra(having(ch, 2), ch, 'thrall-destroy');
  assert.equal(O.afterStrike(on, ch, o, O.loadout(ch, on.held), null).thralls, 1);
  assert.equal(O.afterStrike(having(ch, 2), ch, o, O.loadout(ch, on.held), null).thralls, 2);
});

test('a planned turn counts the thralls as it goes; a Strike paid for by another action is free', () => {
  const ch = necromancer(), plan = (names) => O.planTurn(O.freshTracker(ch), ch, names.map((n, i) => ({ key: 'k' + i, id: card(ch, n).id })), {});
  const p = plan(['Create Thrall', 'Necrotic Bomb']);
  assert.deepEqual(p.steps.map((s) => s.view.status), ['ready', 'ready']);
  assert.deepEqual(p.steps.map((s) => s.view.tu.have), [0, 3]);
  assert.equal(p.end.thralls, 2);
  assert.match(plan(['Necrotic Bomb']).steps[0].view.reasons.join(), /no thralls/);
  const free = use(ch, having(ch, 1), 'Thrall Strike', { free: true });
  assert.deepEqual([free.turn.actionsUsed, free.turn.attacks], [0, 1]);
});

test('temporary Hit Points go by the rank', () => {
  const ch = necromancer();
  assert.equal(O.tempOf(card(ch, 'Muscle Barrier'), ch), 40);
  assert.equal(O.tempOf(card(ch, 'Life Tap'), ch), 0);
});

test('someone with no thralls sees none of it', () => {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', 'bard.json'), 'utf8')), ch = C.buildCharacter(json, getLibs());
  assert.equal(O.usesThralls(ch), false);
  assert.equal(O.usesThralls(necromancer()), true);
});

test('a save\'s result gives its conditions, "As success" and all', () => {
  const spell = (n) => A.spellCard(getLibs().spells.find((s) => s.name === n)), says = (n, d) => O.saveConditions(spell(n), d).map((c) => c.add + (c.value > 1 ? ' ' + c.value : '') + (c.until ? ' ' + c.until : ''));
  assert.deepEqual(says('Fear', 'criticalFailure'), ['frightened 3']);
  assert.deepEqual(says('Fear', 'criticalSuccess'), []);
  assert.deepEqual(says('Life Tap', 'criticalFailure'), ['drained 3']);
  assert.deepEqual(says('Dead Weight', 'failure'), ['slowed start-next', 'off-guard start-next']);
  assert.deepEqual(says('Slow', 'success'), ['slowed start-next']);
  assert.deepEqual(says('Slow', 'failure'), ['slowed']);
  // not yours, not a number it doesn't give, not one it may avoid
  assert.deepEqual(says('Banishment', 'criticalSuccess'), []);
  assert.deepEqual(says('Coral Scourge', 'failure'), ['clumsy 2']);
  assert.deepEqual(says('Confusing Colors', 'criticalFailure'), ['confused']);
  // and on a target
  const tr = O.addTarget(O.freshTracker(), { name: 'Goblin' }), res = O.putOnTarget(tr, tr.targetId, O.saveConditions(spell('Fear'), 'failure'));
  assert.deepEqual(res.tracker.targets[0].conditions.map((c) => [c.key, c.value]), [['frightened', 2]]);
  assert.deepEqual(res.applied, ['Frightened 2']);
});
