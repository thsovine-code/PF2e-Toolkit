/* The rest of the Magus and the Bard: Arcane Cascade, conflux spells' Strikes, Spell Crash, and compositions. Both characters are made up, from
 * the demo bard's file. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const O = require('../src/options');
const EF = require('../../shared/src/effects');
const { ROOT, getLibs } = require('./helpers');

const weapon = (name, more) => Object.assign({ name, qty: 1, prof: 'martial', die: 'd8', pot: 1, str: 'striking', mat: null, display: name, runes: [], damageType: 'S', attack: 14, damageBonus: 4, extraDamage: [], increasedDice: false }, more);
const demo = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', 'bard.json'), 'utf8'));
function magus(study, level) {
  const json = demo(), b = json.build || json;
  Object.assign(b, { class: 'Magus', level: level || 8, keyability: 'str', armor: [], specials: ['Spellstrike', 'Arcane Cascade', 'Conflux Spells', study || 'Laughing Shadow'],
    feats: ['Spell Crash', 'Capture Magic', 'Sustaining Steel', 'Spell Parry', 'Shattering Spellstrike'].map((n) => [n, null, 'Class Feat', 1]) });
  b.weapons = [weapon('Longsword'), weapon('Greatsword', { die: 'd12' }), weapon('Staff', { die: 'd4', damageType: 'B' }), weapon('Longbow', { damageType: 'P' })];
  const spells = [{ spellLevel: 0, list: ['Ignition', 'Shield'] }, { spellLevel: 1, list: ['Shocking Grasp'] }, { spellLevel: 3, list: ['Fireball'] }];
  b.spellCasters = [{ name: 'Magus', magicTradition: 'arcane', spellcastingType: 'prepared', ability: 'int', proficiency: 2, focusPoints: 0, innate: false, perDay: [5, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0], spells, prepared: spells, blendedSpells: [] }];
  b.focusPoints = 3;
  b.focus = { arcane: { int: { abilityBonus: 3, proficiency: 2, itemBonus: 0, focusCantrips: [], focusSpells: ['Dimensional Assault', 'Thunderous Strike', 'Spinning Staff', 'Shielding Strike', 'Shooting Star', 'Force Fling'] } } };
  return C.buildCharacter(json, getLibs());
}
function bard(feats, level) {
  const json = demo(), b = json.build || json;
  b.level = level || 8;
  b.feats = (feats || ['Martial Performance', 'Harmonize', 'Vigorous Anthem', 'Emotional Push', 'Infectious Joke', 'Versatile Performance']).map((n) => [n, null, 'Class Feat', 1]);
  b.weapons = [weapon('Longsword')];
  b.focusPoints = 3;
  b.focus = { occult: { cha: { abilityBonus: 4, proficiency: 4, itemBonus: 0, focusCantrips: ['Courageous Anthem', 'Rallying Anthem', 'Dirge of Doom', 'Triple Time', 'Uplifting Overture'], focusSpells: ['Lingering Composition', 'Fortissimo Composition', 'Counter Performance', 'Hymn of Healing'] } } };
  return C.buildCharacter(json, getLibs());
}
const card = (ch, name) => { const o = ch.options.find((x) => x.name === name); assert.ok(o, name); return o; };
const holding = (ch, name, hands) => Object.assign(O.freshTracker(ch), { held: [{ id: card(ch, name).id, hands: hands || 1 }] });
const use = (ch, tr, name, more) => O.use(tr, card(ch, name), undefined, Object.assign({ character: ch }, more));
const status = (ch, tr, name) => O.assess(card(ch, name), O.contextOf(tr, ch));
const damage = (ch, tr, name) => O.strikeView(card(ch, name), ch, tr, O.loadout(ch, tr.held)).damage.filter((d) => /Cascade/.test(d.label || '')).map((d) => d.formula + ' ' + d.type);
const focus = (ch, tr) => { const p = O.spellUse(ch, tr.spells).tracked.flatMap((x) => x.pools).find((x) => x.kind === 'focus'); return p.max - p.used; };

test('Arcane Cascade is an action, and its damage follows the stance', () => {
  const ch = magus('Starlit Span'), tr = holding(ch, 'Longsword');
  assert.equal(card(ch, 'Arcane Cascade').cost, 1);
  assert.equal(ch.passives.some((o) => o.name === 'Arcane Cascade'), false);
  assert.deepEqual(damage(ch, tr, 'Longsword'), []);
  const on = use(ch, tr, 'Arcane Cascade');
  assert.deepEqual(damage(ch, on, 'Longsword'), ['2 force']);
  assert.deepEqual(damage(ch, on, 'Longbow'), []);
  assert.equal(O.cascadeResists(ch, on), 2);
  assert.match(status(ch, on, 'Arcane Cascade').reasons.join(), /in the stance already/);
  assert.deepEqual(damage(ch, O.newTurn(on, ch).tracker, 'Longsword'), ['2 force']);
  assert.equal(O.endEncounter(on, ch).states.cascade, false);
});

test('Arcane Cascade takes the type of a spell cast this turn, a Spellstrike\'s too', () => {
  const ch = magus('Starlit Span'), tr = holding(ch, 'Longsword'), casc = card(ch, 'Arcane Cascade');
  assert.deepEqual(O.cascadeTypes(casc, tr), ['force']);
  const cast = use(ch, tr, 'Fireball'), strike = use(ch, tr, 'Spellstrike', { spell: { id: card(ch, 'Shocking Grasp').id, rank: 1 } });
  assert.deepEqual(O.cascadeTypes(casc, cast), ['force', 'fire']);
  assert.deepEqual(O.cascadeTypes(casc, strike), ['force', 'electricity']);
  assert.deepEqual(damage(ch, use(ch, cast, 'Arcane Cascade', { thrallPick: { type: 'fire' } }), 'Longsword'), ['2 fire']);
  assert.deepEqual(damage(ch, use(ch, tr, 'Arcane Cascade', { thrallPick: { type: 'fire' } }), 'Longsword'), ['2 force']);
  assert.deepEqual(O.cascadeTypes(casc, O.newTurn(cast, ch).tracker), ['force']);
});

test('Laughing Shadow: more against an off-guard target with a hand free, and faster', () => {
  const ch = magus(), on = O.addTarget(use(ch, holding(ch, 'Longsword'), 'Arcane Cascade'), { name: 'Ogre' });
  assert.deepEqual(damage(ch, on, 'Longsword'), ['2 force']);
  const og = O.targetConditions(on, on.targetId, () => [{ key: 'off-guard', value: 1 }]);
  assert.deepEqual(damage(ch, og, 'Longsword'), ['5 force']);
  assert.deepEqual(damage(ch, Object.assign({}, og, { held: [{ id: card(ch, 'Greatsword').id, hands: 2 }] }), 'Greatsword'), ['2 force']);
  assert.equal(O.speedBonus(ch, on).delta, 10);                 // unarmoured
  assert.equal(O.speedBonus(ch, holding(ch, 'Longsword')).delta, 0);
});

test('Capture Magic enters the stance, or adds 2 until the end of your next turn', () => {
  const ch = magus('Starlit Span'), tr = holding(ch, 'Longsword'), their = O.endTurn(tr).tracker;
  assert.deepEqual(damage(ch, use(ch, their, 'Capture Magic', { thrallPick: { type: 'cold' } }), 'Longsword'), ['2 cold']);
  const up = use(ch, O.endTurn(use(ch, tr, 'Arcane Cascade')).tracker, 'Capture Magic');
  assert.deepEqual(damage(ch, up, 'Longsword'), ['4 force']);
  assert.equal(O.cascadeResists(ch, up), 4);
  const next = O.newTurn(up, ch).tracker;
  assert.deepEqual(damage(ch, next, 'Longsword'), ['4 force']);
  assert.deepEqual(damage(ch, O.endTurn(next).tracker, 'Longsword'), ['2 force']);
});

test('Inexorable Iron: temporary HP with a melee weapon in both hands, entering and each turn', () => {
  const ch = magus('Inexorable Iron'), two = use(ch, holding(ch, 'Greatsword', 2), 'Arcane Cascade'), one = use(ch, holding(ch, 'Longsword'), 'Arcane Cascade');
  assert.deepEqual(O.turnRows(ch, two, true).map((r) => [r.name, r.temp]), [['Inexorable Iron', 4]]);
  assert.equal(O.turnRows(ch, O.newTurn(two, ch).tracker).length, 1);
  assert.deepEqual(O.turnRows(ch, one, true), []);
  assert.deepEqual(O.turnRows(ch, holding(ch, 'Greatsword', 2)), []);
});

test('conflux spells make their Strike, spend the Focus Point and recharge the Spellstrike', () => {
  const ch = magus(), tr = holding(ch, 'Longsword'), act = (n, t) => O.activityStrikes(card(ch, n), ch, t);
  const d = act('Dimensional Assault', tr);
  assert.deepEqual([d.strikes.length, d.mapAdd, d.strikes[0].weapon.name], [1, 1, 'Longsword']);
  const spent = Object.assign({}, tr, { states: Object.assign({}, tr.states, { spellstrikeSpent: true }) });
  const after = use(ch, spent, 'Dimensional Assault', { attacks: 1 });
  assert.deepEqual([focus(ch, tr) - focus(ch, after), after.states.spellstrikeSpent, after.turn.attacks], [1, false, 1]);
  // its own weapon, and in both hands when it says so
  assert.match(status(ch, tr, 'Thunderous Strike').reasons.join(), /two-handed melee weapon/);
  assert.equal(act('Thunderous Strike', holding(ch, 'Greatsword', 2)).strikes[0].weapon.name, 'Greatsword');
  assert.match(status(ch, tr, 'Spinning Staff').reasons.join(), /No staff in hand/);
  assert.deepEqual([act('Spinning Staff', holding(ch, 'Staff')).strikes.length, act('Spinning Staff', holding(ch, 'Staff')).mapAdd], [2, 2]);
  assert.equal(act('Shooting Star', holding(ch, 'Longbow', 2)).strikes[0].weapon.name, 'Longbow');
  assert.ok(act('Force Fling', tr).strikes[0].damage.every((x) => x.type === 'force'));
  // Thunderous Strike's cone
  assert.ok(O.saveResults(card(ch, 'Thunderous Strike')).basic);
  assert.deepEqual(O.saveConditions(card(ch, 'Thunderous Strike'), 'criticalFailure').map((c) => c.add), ['prone']);
  assert.deepEqual(O.saveConditions(card(ch, 'Thunderous Strike'), 'failure'), []);
});

test('Spell Crash spends a prepared spell and the Spellstrike', () => {
  const ch = magus(), tr = holding(ch, 'Longsword'), o = card(ch, 'Spell Crash'), low = O.crashUse(o, ch, tr.spells), high = O.crashUse(o, ch, tr.spells, { spell: card(ch, 'Fireball').id, type: 'fire' });
  assert.deepEqual(low.spells.map((s) => [s.o.name, s.rank]), [['Shocking Grasp', 1], ['Fireball', 3]]);
  assert.deepEqual(O.spellEntries(low.o), [{ formula: '1d10', type: 'force' }]);
  assert.deepEqual(O.spellEntries(high.o), [{ formula: '3d10', type: 'fire' }]);
  assert.ok(O.saveResults(high.o).basic);
  const after = use(ch, tr, 'Spell Crash', { spell: O.crashSpell(high) });
  assert.deepEqual(O.crashUse(o, ch, after.spells).spells.map((s) => s.o.name), ['Shocking Grasp']);
  assert.equal(after.states.spellstrikeSpent, true);
  assert.equal(status(ch, tr, 'Spell Crash').status, 'ready');
  assert.match(status(ch, O.newTurn(after, ch).tracker, 'Spell Crash').reasons.join(), /recharge it first/);
  assert.equal((after.turn.casts || []).length, 0);             // spent, not cast
});

test('Sustaining Steel: the rank of the last slot cast this turn, doubled in the stance', () => {
  const ch = magus(), o = card(ch, 'Sustaining Steel'), tr = use(ch, holding(ch, 'Longsword'), 'Fireball');
  assert.equal(O.regainOf(o, ch, holding(ch, 'Longsword')), 0);
  assert.equal(O.regainOf(o, ch, tr), 3);
  assert.equal(O.regainOf(o, ch, use(ch, tr, 'Arcane Cascade')), 6);
});

test('Shattering Spellstrike adds its force, and the rank of a spell from a slot', () => {
  const ch = magus(), tr = holding(ch, 'Longsword'), extra = (id) => O.activityStrikes(card(ch, 'Shattering Spellstrike'), ch, tr, { spell: id }).strikes[0].damage.find((d) => d.label === 'Shattering Spellstrike').formula;
  assert.equal(extra(card(ch, 'Ignition').id), '2d6');
  assert.equal(extra(card(ch, 'Fireball').id), '2d6+3');
});

test('one composition a turn, and a new one ends your last', () => {
  const ch = bard(), song = (key, more) => Object.assign(EF.fromList(EF.LIST.find((x) => x.key === key), 0, { inTurn: true }), more);
  const tr = use(ch, O.freshTracker(ch), 'Courageous Anthem');
  assert.match(status(ch, tr, 'Rallying Anthem').reasons.join(), /one a turn/);
  assert.equal(status(ch, O.newTurn(tr, ch).tracker, 'Rallying Anthem').status, 'ready');
  const on = Object.assign(O.freshTracker(ch), { effects: [song('courageous-anthem'), song('rallying-anthem', { id: 'val', by: 'x', byName: 'Val' }), song('bless')] });
  assert.deepEqual(use(ch, on, 'Triple Time').effects.map((e) => e.key), ['rallying-anthem', 'bless']);     // another bard's stays
  // harmonized: beside another, and it doesn't count as the turn's one
  const h = use(ch, use(ch, on, 'Harmonize'), 'Rallying Anthem');
  assert.ok(h.effects.some((e) => e.key === 'courageous-anthem'));
  assert.equal(status(ch, h, 'Triple Time').reasons.length, 0);
});

test('Lingering and Fortissimo Composition: the check, the next composition, and the Focus Point back on a failure', () => {
  const ch = bard(), ling = card(ch, 'Lingering Composition'), fort = card(ch, 'Fortissimo Composition'), fresh = O.freshTracker(ch), cast = use(ch, fresh, 'Lingering Composition');
  assert.equal(O.rollFor(ling, O.contextOf(fresh, ch)).skill, 'performance');
  assert.equal(O.performDc(ling, ch, fresh).dc, 24);
  assert.equal(O.performDc(fort, ch, fresh).dc, 10 + ch.sheet.saves.will);
  assert.equal(focus(ch, fresh) - focus(ch, cast), 1);
  const good = O.performed(ling, ch, cast, 'criticalSuccess');
  assert.deepEqual(good.tracker.turn.encore, { rounds: 4 });
  assert.match(status(ch, good.tracker, 'Courageous Anthem').unlockedBy, /lasts 4 rounds/);
  const bad = O.performed(ling, ch, cast, 'failure');
  assert.equal(focus(ch, bad.tracker), focus(ch, fresh));
  assert.equal(bad.tracker.turn.encore, undefined);
  const again = O.performed(ling, ch, bad.tracker, 'success', bad.refunded);     // a hero point
  assert.deepEqual([focus(ch, again.tracker), again.tracker.turn.encore.rounds, again.refunded], [focus(ch, cast), 3, false]);
  // it goes with the next action, whatever it is
  assert.equal(use(ch, good.tracker, 'Stride').turn.encore, undefined);
  const base = EF.fromList(EF.LIST.find((x) => x.key === 'courageous-anthem'), 0, { inTurn: true });
  assert.equal(O.encored(base, { encore: { rounds: 3 } }).until.left, base.until.left + 2);
  assert.deepEqual(O.encored(base, { encore: { bonus: 2 } }).mods.map((m) => m.value), [2, 2]);
  assert.equal(O.encoreFor(card(ch, 'Triple Time'), { bonus: 2 }), null);
  assert.ok(O.encoreFor(card(ch, 'Dirge of Doom'), { rounds: 3 }));
  assert.equal(O.encoreFor(card(ch, 'Hymn of Healing'), { rounds: 3 }), null);
});

test('Martial Performance lengthens your own anthem once', () => {
  const ch = bard(), mine = EF.fromList(EF.LIST.find((x) => x.key === 'courageous-anthem'), 0, { inTurn: true }), tr = Object.assign(O.freshTracker(ch), { effects: [mine] });
  const longer = O.extendAnthem(tr, ch);
  assert.equal(longer.effects[0].until.left, mine.until.left + 1);
  assert.equal(O.extendAnthem(longer, ch), null);
  assert.equal(O.extendAnthem(Object.assign({}, tr, { effects: [Object.assign({}, mine, { by: 'x' })] }), ch), null);
  assert.equal(O.extendAnthem(tr, bard(['Harmonize'])), null);
});

test('Hymn of Healing, Vigorous Anthem, Triple Time and Uplifting Overture', () => {
  const ch = bard(), hymn = card(ch, 'Hymn of Healing');
  assert.deepEqual([O.tempOf(hymn, ch), O.fastOf(hymn, ch)], [8, 8]);
  let tr = use(ch, O.freshTracker(ch), 'Hymn of Healing');
  const rounds = [];
  for (let i = 0; i < 4; i++) { tr = O.newTurn(tr, ch).tracker; rounds.push(O.turnRows(ch, tr).length); }
  assert.deepEqual(rounds, [2, 2, 2, 0]);
  assert.equal(O.tempOf(card(ch, 'Vigorous Anthem'), ch), 3 + ch.sheet.abilityMods.cha);
  assert.equal(O.speedBonus(ch, { effects: [EF.fromList(EF.LIST.find((x) => x.key === 'triple-time'), 0, {})] }).delta, 10);
  assert.equal(use(ch, O.freshTracker(ch), 'Uplifting Overture').states.aidReady, true);
});

test('conditions put with a button, and Infectious Joke\'s save against your Performance DC', () => {
  const ch = bard(), list = (n, d) => O.putsOf(card(ch, n), d).map((p) => p.list[0].add + ' ' + p.list[0].value + (p.list[0].until ? ' ' + p.list[0].until : ''));
  assert.deepEqual(list('Dirge of Doom'), ['frightened 1']);
  assert.deepEqual(list('Emotional Push'), ['off-guard 1 end-next']);
  const hit = { name: 'x', put: [{ add: 'immobilized', when: 'hit' }] };
  assert.deepEqual([O.putsOf(hit, null).length, O.putsOf(hit, 'success').length, O.putsOf(hit, 'failure').length], [1, 1, 0]);
  const joke = card(ch, 'Infectious Joke');
  assert.equal(O.saveDc(joke, ch, O.freshTracker(ch)).value, 10 + C.skillBonus(ch, 'performance'));
  assert.deepEqual(O.saveConditions(joke, 'criticalFailure').map((c) => c.add), ['slowed', 'prone']);
});

test('Versatile Performance: Performance can stand in for Demoralize', () => {
  assert.ok(O.skillChoices(card(bard(), 'Demoralize'), bard()).includes('performance'));
  assert.deepEqual(O.skillChoices(card(bard(['Harmonize']), 'Demoralize'), bard(['Harmonize'])), []);
});
