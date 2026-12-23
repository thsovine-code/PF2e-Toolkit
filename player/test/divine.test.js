/* Cleric, Druid, Oracle and Animist: what their focus spells and feats roll, put on and give, and the penalties a target keeps. The characters are made up (helpers.js made). */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const R = require('../../shared/src/rules');
const { made } = require('./helpers');

const STATS = { abilities: { str: 18, dex: 14, con: 14, wis: 18, cha: 16 }, weapons: [{ name: 'Mace' }] };
const card = (ch, name) => { const o = ch.options.concat(ch.passives).find((x) => x.name === name); assert.ok(o, name); return o; };
const fresh = (ch) => O.freshTracker(ch);
const ogre = (ch) => O.addTarget(fresh(ch), { name: 'Ogre', ac: 20, fortitude: 10, reflex: 8, will: 6, perception: 9 });
const dmg = (ch, tr, name) => O.strikeView(card(ch, name), ch, tr, O.loadout(ch, tr.held || [])).damage.map((d) => d.formula + ' ' + d.type).join(' + ');
const saves = (o) => O.saveResults(o).results.map((r) => O.saveConditions(o, r.degree).map((c) => (c.add ? c.add + ' ' + c.value : c.penalty.map(O.EF.modText).join())).join('; '));
const entries = (o, rank) => O.spellEntries(o, rank).map((d) => d.formula + (d.persistent ? ' persistent ' : ' ') + d.type).join(' + ');
const buffs = (ch, name) => O.buffsOf(card(ch, name), ch).map((b) => b.text);
const gives = (ch, name) => O.givesOf(card(ch, name), ch).map((g) => g.temp || g.n || g.text);

test('a penalty on a target counts in your rolls against it, and runs out', () => {
  const ch = made('Cleric', 7, ['Cast Down'], Object.assign({ focus: ['Parch', 'Delusional Pride', 'Overflowing Sorrow'] }, STATS)), parch = card(ch, 'Parch');
  assert.deepEqual(saves(parch), ['', '-1 status to all checks and DCs', '-1 status to all checks and DCs', 'dazzled 1; -2 status to all checks and DCs']);
  let tr = ogre(ch);
  const id = tr.targetId, at = () => { const t = O.currentTarget(tr); return [O.targetDc(t, 'ac').dc, O.targetDc(t, 'will').dc, O.targetSave(t, 'reflex').bonus]; };
  assert.deepEqual(at(), [20, 16, 8]);
  tr = O.putOnTarget(tr, id, O.saveConditions(parch, 'success')).tracker;
  assert.deepEqual(at(), [19, 15, 7]);
  // a worse one from the same spell takes its place, and frightened (the same type) does not add to it
  tr = O.putOnTarget(tr, id, O.saveConditions(parch, 'criticalFailure')).tracker;
  tr = O.targetConditions(tr, id, (c) => O.addCondition(c, 'frightened', 1));
  assert.deepEqual(at(), [18, 14, 6]);
  assert.equal(O.currentTarget(tr).conditions.filter((c) => c.mods).length, 1);
  // 1 round: gone as your next turn starts
  tr = O.putOnTarget(ogre(ch), id, []).tracker;
  tr = ogre(ch);
  tr = O.putOnTarget(tr, tr.targetId, O.saveConditions(parch, 'success')).tracker;
  tr = O.newTurn(O.endTurn(tr, { character: ch }).tracker, { character: ch }).tracker;
  assert.deepEqual(at(), [20, 16, 8]);
  // a penalty that counts only sometimes is on its chip, not in the numbers
  const put = O.putsOf(card(ch, 'Cast Down'), undefined, ch);
  assert.deepEqual(put.map((p) => p.label), ['it took damage from the spell', 'it critically failed']);
  tr = O.applyPut(ogre(ch), put[1]).tracker;
  assert.deepEqual(at(), [20, 16, 8]);
  assert.match(O.conditionLabel(O.currentTarget(tr).conditions[0]), /Cast Down: -10 status to Speed/i);
});

test('Cleric: domain spells and weapon feats at low, middle and high levels', () => {
  const low = made('Cleric', 1, [], Object.assign({ focus: ['Savor the Sting', 'Weapon Surge', 'Moonbeam', 'Divine Plagues'] }, STATS));
  assert.equal(entries(card(low, 'Savor the Sting')), '1d4 mental + 1d4 persistent mental');
  const on = (ch, id) => O.extraOn(Object.assign(fresh(ch), { held: [{ id: card(ch, 'Mace').id, hands: 1 }] }), id);
  assert.match(dmg(low, on(low, 'x:weapon-surge'), 'Mace'), /1d6 spirit/);
  assert.deepEqual(O.putsOf(card(low, 'Moonbeam'), 'criticalSuccess', low).map((p) => p.list[0].until), ['m1']);
  assert.deepEqual(O.putsOf(card(low, 'Divine Plagues'), undefined, low).map((p) => p.list[0].value), [1, 1, 1, 1]);
  const mid = made('Cleric', 9, ['Defensive Recovery', 'Martyr', 'Sapping Symbol', 'Divine Weapon', 'Prayer-Touched Weapon'], Object.assign({ focus: ['Savor the Sting', 'Weapon Surge', 'Sweet Dream', 'Remember the Lost', 'Dutiful Challenge', "Nature's Bounty", 'Divine Plagues'] }, STATS));
  assert.equal(entries(card(mid, 'Savor the Sting')), '5d4 mental + 5d4 persistent mental');
  assert.match(dmg(mid, on(mid, 'x:weapon-surge'), 'Mace'), /2d6 spirit/);
  assert.match(buffs(mid, 'Sweet Dream')[0], /^\+2 status/);
  assert.deepEqual(buffs(mid, 'Dutiful Challenge'), ['-1 status to attack rolls, damage, skill checks (against anyone but it)']);
  assert.deepEqual(buffs(mid, 'Defensive Recovery'), ['+2 status to AC, saves']);
  const lost = card(mid, 'Remember the Lost');
  assert.equal(entries(O.pickedCard(lost, { variant: 0 })), '8d6 mental');
  assert.equal(entries(O.pickedCard(lost, { variant: 1 })), '8d10 mental');
  assert.deepEqual(saves(lost), ['', '', '', 'frightened 1']);
  // rank 5: 3d10+12 and 6 more
  assert.equal(O.healSpell(O.pickedCard(card(mid, "Nature's Bounty"), {}), mid).heal, '3d10+18');
  // the rank of the spell it goes with, highest first
  const martyr = card(mid, 'Martyr');
  assert.deepEqual([O.abilityHeal(O.pickedCard(martyr, {})).heal, O.abilityHeal(O.pickedCard(martyr, { variant: 4 })).heal, martyr.variants.length], ['5d8', '1d8', 5]);
  assert.deepEqual(O.putsOf(card(mid, 'Sapping Symbol'), 'success', mid).map((p) => p.list[0].value), [1]);
  assert.deepEqual(O.putsOf(card(mid, 'Divine Plagues'), undefined, mid).map((p) => p.list[0].value), [2, 2, 2, 1]);
  const high = made('Cleric', 20, ['Inviolable', 'Replenishment of War'], Object.assign({ focus: ['Weapon Surge', 'Serrate', 'Pulse of Civilization'] }, STATS));
  assert.match(dmg(high, on(high, 'x:weapon-surge'), 'Mace'), /3d6 spirit/);
  assert.match(dmg(high, on(high, 'x:serrate'), 'Mace'), /5d4 slashing/);
  assert.deepEqual(gives(high, 'Replenishment of War'), [10, 20]);
  assert.match(buffs(high, 'Pulse of Civilization')[0], /^\+3 status to Lore/);
});

test('Druid: order spells, the claws of Untamed Shift, and feats that go by a spell\'s rank', () => {
  const low = made('Druid', 1, [], Object.assign({ tradition: 'primal', focus: ['Tempest Surge', 'Untamed Shift'] }, STATS));
  assert.deepEqual(saves(card(low, 'Tempest Surge')), ['', '', 'clumsy 2', 'clumsy 2']);
  assert.equal(entries(card(low, 'Tempest Surge')), '1d12 electricity');
  const see = (tr) => O.assess(card(low, 'Untamed Claws'), O.contextOf(tr, low));
  assert.match(see(fresh(low)).checks.join(), /Only while Untamed Shift is on you/);
  const made1 = O.EF.make(O.buffsOf(card(low, 'Untamed Shift'), low)[0].make).effect;
  assert.doesNotMatch(see(O.addEffect(fresh(low), made1)).checks.join(), /Only while/);
  const mid = made('Druid', 12, ['Explosive Metamorphosis', 'Healing Transformation', 'Current Spell', 'Garland Spell'], Object.assign({ tradition: 'primal', focus: ['Fungal Exhalation', 'Untamed Shift'] }, STATS));
  assert.deepEqual(saves(card(mid, 'Fungal Exhalation')), ['', '', 'sickened 1', 'sickened 2']);
  assert.equal(entries(card(mid, 'Fungal Exhalation')), '12d4 poison');
  assert.equal(O.pickedCard(card(mid, 'Explosive Metamorphosis'), { type: 'cold' }).ability.damage.map((d) => d.formula + d.type).join(), '6d6cold');
  assert.equal(O.abilityHeal(O.pickedCard(card(mid, 'Healing Transformation'), { variant: 2 })).heal, '4d6');
  assert.match(dmg(mid, O.extraOn(fresh(mid), 'x:untamed-shift'), 'Untamed Claws'), /2d6 bleed/);
  assert.match(buffs(mid, 'Current Spell')[0], /\+1 circumstance to AC; \+2 circumstance to AC \(against ranged attacks\)/);
  const high = made('Druid', 20, ['Garland Spell'], Object.assign({ tradition: 'primal', focus: ['Storm Lord', 'Impaling Briars'] }, STATS));
  assert.equal(card(high, 'Garland Spell').ability.damage[0].formula, '4d6');
  assert.deepEqual(saves(card(high, 'Storm Lord')), ['', '', 'deafened 1', 'deafened 1']);
});

test('Oracle: revelation spells, cursebound feats and the forms', () => {
  const low = made('Oracle', 2, ['Oracular Warning', 'Whispers of Weakness', 'Meddling Futures', 'Divine Aegis'], Object.assign({ focus: ['Incendiary Aura', 'Call to Arms'], castWith: 'cha' }, STATS));
  assert.deepEqual(gives(low, 'Oracular Warning'), [1]);
  assert.deepEqual(buffs(low, 'Oracular Warning').map((t) => t.slice(0, 2)), ['+2', '+3', '+4']);
  assert.equal(buffs(low, 'Meddling Futures').length, 7);
  assert.equal(entries(card(low, 'Incendiary Aura')), '2d4 persistent fire');
  const mid = made('Oracle', 11, ['Trial by Skyfire', 'Debilitating Dichotomy', 'Bespell Strikes'], Object.assign({ focus: ['Life-Giving Form', 'Tempest Form', 'Call to Arms', 'Incendiary Aura'], castWith: 'cha' }, STATS));
  assert.equal(entries(card(mid, 'Incendiary Aura')), '4d4 persistent fire');
  assert.match(buffs(mid, 'Call to Arms')[0], /^\+3 status/);
  const life = card(mid, 'Life-Giving Form'), touch = O.pickedCard(life, { variant: 0 });
  assert.deepEqual([O.healSpell(touch, mid).heal, O.saveResults(touch), entries(O.pickedCard(life, { variant: 1 }))], ['6d8', null, '3d4 vitality']);
  assert.equal(entries(card(mid, 'Tempest Form')), '1d6 electricity');
  assert.deepEqual([0, 1].map((variant) => O.pickedCard(card(mid, 'Trial by Skyfire'), { variant }).ability.damage[0].formula), ['2d6', '4d6']);
  const two = card(mid, 'Debilitating Dichotomy');
  assert.equal(two.ability ? two.ability.damage[0].formula : '', '12d6');
  assert.deepEqual(saves(two), ['', '', '', 'stunned 1']);
});

test('Animist: apparition feats and vessel spells', () => {
  const ch = made('Animist', 13, ["Apparition's Enhancement", 'Channeled Protection', 'Blazing Spirit', 'Grudge Strike', 'Roaring Heart', 'Relinquish Control'], Object.assign({ focus: ['Devouring Dark Form', 'Gift of the Anemos', "Nymph's Grace"] }, STATS));
  assert.deepEqual(card(ch, 'Blazing Spirit').ability.damage.map((d) => d.formula), ['2d6', '2']);
  assert.deepEqual(gives(ch, 'Roaring Heart'), [6, 13]);
  assert.deepEqual(buffs(ch, 'Channeled Protection').map((t) => t.slice(0, 2)), ['+1', '+2']);
  assert.deepEqual([saves(card(ch, 'Gift of the Anemos')), saves(card(ch, "Nymph's Grace"))], [['', '', 'off-guard 1', 'off-guard 1'], ['', '', 'confused 1', 'confused 1']]);
  const tr = Object.assign(fresh(ch), { held: [{ id: card(ch, 'Mace').id, hands: 1 }] }), s = (choice) => O.activityStrikes(card(ch, 'Grudge Strike'), ch, tr, { choice }).strikes[0];
  assert.equal(s(0).bonus, card(ch, 'Mace').strike.bonus + 2);
  assert.deepEqual([0, 1].map((c) => s(c).damage.slice(-1).map((d) => d.formula + ' ' + d.type)[0]), ['2d6 void', '2d6 vitality']);
  assert.equal(s(0).damage[0].type, card(ch, 'Mace').strike.damage[0].type, 'the weapon keeps its own');
  assert.match(card(ch, 'Tentacle').strike.damage[0].formula, /^\dd8/);
});
