/* Effects on the player's own numbers: stacking with conditions and gear, one-use bonuses through the turn, planning,
 * and the item bonuses worked out at import. */
const nodeTest = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const O = require('../src/options');
const R = require('../../shared/src/rules');
const PDF = require('../../shared/src/pdf-text');
const ST = require('../src/store');
const privateTest = require('../../shared/test/private');
const { ROOT, getLibs, character, opt } = require('./helpers');
const test = nodeTest;
const EF = O.EF;

const listed = (key, at, inTurn = true) => EF.fromList(EF.LIST.find((x) => x.key === key), at || 0, { inTurn });
const withFx = (tr, ...fx) => fx.reduce((t, e) => O.addEffect(t, e), tr);
const conds = (tr, ...list) => Object.assign({}, tr, { conditions: list.reduce((c, [k, v]) => O.addCondition(c, k, v), tr.conditions) });
const roll = (o, ch, tr) => O.rollFor(o, O.contextOf(tr, ch));
const applied = (r) => r.mods.filter((m) => m.applied).map((m) => m.label);
const rapier = () => { const ch = character('swashbuckler'); return { ch, o: ch.options.find((x) => x.strike && x.strike.hands.hold), tr: O.freshTracker(ch) }; };

test('effects: Bless raises attacks and says why; the higher status bonus wins; conditions count beside it', () => {
  const { ch, o, tr } = rapier();
  const base = roll(o, ch, tr).bonus;
  const blessed = withFx(tr, listed('bless'));
  assert.equal(roll(o, ch, blessed).bonus, base + 1);
  assert.deepEqual(applied(roll(o, ch, blessed)), ['Bless']);
  const both = withFx(blessed, listed('heroism', 1));
  assert.equal(roll(o, ch, both).bonus, base + 2);
  assert.match(roll(o, ch, both).mods.find((m) => m.label === 'Bless').reason, /highest status bonus/);
  assert.equal(roll(o, ch, conds(both, ['frightened', 1])).bonus, base + 1);
  const rep = O.effectReport(ch, both);
  assert.deepEqual(rep.map((r) => r.state), ['off', 'on']);
  assert.match(rep[0].mods[0].why, /Heroism \+2 status counts instead/);
});

test('effects: Bane and frightened are both status penalties: only the worse counts', () => {
  const { ch, o, tr } = rapier();
  const base = roll(o, ch, tr).bonus, t = conds(withFx(tr, listed('bane')), ['frightened', 2]);
  assert.equal(roll(o, ch, t).bonus, base - 2);
  assert.equal(O.effectReport(ch, t)[0].state, 'off');
});

test('effects: a damage bonus is in the card\'s damage, once, and so are conditions', () => {
  const { ch, o, tr } = rapier();
  const lo = O.loadout(ch, tr.held), flat = (t) => Number((/([+-]\d+)$/.exec(O.strikeView(o, ch, t, lo).damage[0].formula) || [0, 0])[1]);
  const t = withFx(tr, listed('courageous-anthem'));
  assert.equal(flat(t), flat(tr) + 1);
  assert.deepEqual(O.strikeView(o, ch, t, lo).mods.filter((m) => m.applied).map((m) => m.label), ['Courageous Anthem']);
});

test('effects: a one-use bonus is offered, used up by the roll it was taken on, and kept otherwise', () => {
  const { ch, o, tr } = rapier();
  const t = withFx(tr, listed('guidance'));
  const v = O.assess(o, O.contextOf(t, ch));
  assert.deepEqual(v.offers.map((f) => [f.label, f.gain, f.on]), [['Guidance', 1, false]]);
  assert.equal(O.use(t, o, undefined, { character: ch }).effects.length, 1, 'not taken: kept');
  const on = O.toggleEffect(t, t.effects[0].id);
  assert.equal(roll(o, ch, on).bonus, roll(o, ch, t).bonus + 1);
  assert.equal(O.use(on, opt(ch, 'Stride'), undefined, { character: ch }).effects.length, 1, 'Stride rolls nothing');
  const after = O.use(on, o, undefined, { character: ch });
  assert.equal(after.effects.length, 0);
  assert.equal(on.effects.length, 1, 'the old tracker is left for Undo');
  // Assurance rolls nothing either
  const skill = ch.options.find((x) => x.skill === 'athletics' && !x.strike);
  assert.equal(O.use(on, skill, undefined, { character: ch, fixed: 20 }).effects.length, 1);
  // switched on but beaten to it by an equal bonus: it added nothing, so it is kept
  const beaten = O.toggleEffect(withFx(tr, listed('bless'), listed('guidance')), 'none');
  const armed = O.toggleEffect(beaten, beaten.effects[1].id);
  assert.deepEqual(O.use(armed, o, undefined, { character: ch }).effects.map((e) => e.key), ['bless', 'guidance']);
  assert.equal(O.spendEffects(armed, [R.saveTarget('will')], ch).effects.length, 1, 'Bless gives saves nothing: a save uses it');
  // with a higher status bonus on, it would gain nothing: not offered
  assert.deepEqual(O.assess(o, O.contextOf(withFx(t, listed('heroism', 0)), ch)).offers, []);
});

test('effects: This turn planning gives Guidance to the first roll only', () => {
  const { ch, o, tr } = rapier();
  const t = O.toggleEffect(withFx(tr, listed('guidance')), 'none');
  const on = O.toggleEffect(t, t.effects[0].id);
  const plan = O.planTurn(on, ch, [{ key: 'a', id: o.id }, { key: 'b', id: o.id }], {});
  assert.deepEqual(plan.steps.map((s) => applied(s.view.roll).includes('Guidance')), [true, false]);
  assert.equal(plan.end.effects.length, 0);
  assert.equal(on.effects.length, 1);
});

test('effects: turns count them down, End encounter keeps 10 minutes or more, New day clears', () => {
  const { ch, tr } = rapier();
  let t = withFx(tr, listed('shield'), listed('bless'), listed('heroism'), listed('mystic-armor'));
  const next = O.newTurn(t, ch);
  assert.deepEqual(next.tracker.effects.map((e) => e.key), ['bless', 'heroism', 'mystic-armor']);
  assert.ok(next.notes.includes('Shield (Spell) has ended.'));
  t = O.endEncounter(next.tracker, ch);
  assert.deepEqual(t.effects.map((e) => e.key), ['heroism', 'mystic-armor']);
  assert.deepEqual(O.newDay(t).effects, []);
});

test('effects: a tracker saved before effects existed still works', () => {
  const { ch, o, tr } = rapier();
  const old = Object.assign({}, tr); delete old.effects;
  assert.equal(roll(o, ch, old).bonus, roll(o, ch, tr).bonus);
  assert.deepEqual(O.newTurn(old, ch).tracker.effects, []);
  assert.deepEqual(O.endEncounter(old, ch).effects, []);
  assert.equal(O.addEffect(old, listed('bless')).effects.length, 1);
});

test('effects: an item bonus only adds what is above the gear\'s own', () => {
  const ch = { itemBonuses: { ac: 0, perception: 1, skills: { stealth: 2 }, strikes: {}, unsure: ['stealth'] } };
  const who = (e) => ({ character: ch, conditions: [], effects: [e] });
  assert.equal(O.statWith(10, R.perceptionTarget(), who(listed('eagle-eye-elixir', 2))).value, 12);   // +3 over +1
  const same = O.statWith(10, R.skillTarget('stealth'), who(listed('quicksilver-mutagen', 1)));       // +2 over +2
  assert.equal(same.value, 10);
  assert.equal(same.mods[0].reason, 'Your gear already gives +2');
});

test('effects: a Strike that needs no hand is an unarmed attack, whatever its traits say', () => {
  const ch = character('bard'), o = ch.options.find((x) => x.strike && !x.strike.hands.hold), tr = O.freshTracker(ch);
  assert.ok(!o.traits.includes('unarmed'), 'the export leaves the trait out');
  assert.equal(roll(o, ch, withFx(tr, listed('bestial-mutagen', 1))).bonus, roll(o, ch, tr).bonus + 2);
});

test('effects: spell and class DCs move with conditions and effects', () => {
  const ch = character('bard'), tr = O.freshTracker(ch);
  const o = ch.options.find((x) => x.spell && x.spell.save && Number.isFinite(x.spell.dc));
  assert.equal(O.spellDc(o, ch, conds(tr, ['frightened', 2])).value, o.spell.dc - 2);
  assert.equal(O.spellDc(o, ch, conds(tr, ['stupefied', 1])).value, o.spell.dc - 1);
  const custom = EF.make({ label: 'Focus', mods: [{ type: 'status', value: 2, targets: ['dcs'] }] }).effect;
  assert.equal(O.spellDc(o, ch, withFx(tr, custom)).value, o.spell.dc + 2);
  assert.equal(O.classDc(Object.assign({}, ch, { classDc: 20 }), withFx(tr, custom)).value, 22);
});

test('effects: the cards that offer theirs, and the ones that don\'t', () => {
  const ch = character('bard');
  const spell = (name, more) => Object.assign({ name, traits: [], text: '', spell: { rank: 1 } }, more);
  assert.equal(O.cardEffect(spell('Bless'), ch, 1).entry.key, 'bless');
  assert.equal(O.cardEffect(spell('Heroism'), ch, 6).at, 1);
  assert.equal(O.cardEffect(spell('Bane'), ch, 1), null, 'cast at enemies');
  assert.equal(O.cardEffect(spell('Fear', { text: 'a +1 status bonus to attack', spell: { rank: 1, save: { statistic: 'will' } } }), ch, 1), null);
  assert.ok(O.cardEffect(spell('Odd Song', { text: 'You gain a +1 status bonus to AC.' }), ch, 1).form);
  assert.equal(O.cardEffect(opt(ch, 'Stride'), ch), null);
  // a cantrip or focus spell is cast at half your level, not at the rank it is written down at
  assert.equal(O.cardEffect(spell('Forbidding Ward', { traits: ['cantrip'] }), Object.assign({}, ch, { level: 12 }), 1).at, 1);
});

test('effects: a backup carries them', () => {
  const { ch, tr } = rapier();
  const t = withFx(tr, listed('heroism', 1));
  const b = ST.readBackup(JSON.parse(JSON.stringify(ST.makeBackup({ characters: { [ch.id]: ch }, trackers: { [ch.id]: t }, activeId: ch.id }))));
  assert.ok(!b.error, b.error);
  assert.deepEqual(b.trackers[ch.id].effects, t.effects);
});

test('item bonuses: a remainder read as proficiency and item bonus', () => {
  assert.deepEqual(C.itemBonusIn(4, 5, 'skill'), { value: 0, sure: true });
  assert.deepEqual(C.itemBonusIn(5, 5, 'skill'), { value: 1, sure: true });
  assert.deepEqual(C.itemBonusIn(6, 15, 'skill'), { value: 0, sure: false });
  assert.deepEqual(C.itemBonusIn(6, 15, 'skill', 2), { value: 2, sure: true });
  assert.deepEqual(C.itemBonusIn(9, 15, 'save', 1), { value: 1, sure: true });
});

test('item bonuses: a JSON export says them', () => {
  const b = character('rogue').itemBonuses;
  assert.deepEqual([b.ac, b.skills.intimidation, b.skills.stealth, Object.values(b.strikes), b.unsure], [1, 1, 0, [1, 1], []]);
});

privateTest('item bonuses: worked out from a PDF\'s totals, with its armour and runes', () => {
  const pdf = (n) => C.characterFromPdf(PDF.extractLines(fs.readFileSync(path.join(ROOT, 'shared', 'test', 'fixtures', n))), getLibs()).itemBonuses;
  const files = fs.readdirSync(path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep)   // (the separator lets private.js know a missing folder)
    .filter((n) => /pathbuilder2e\.pdf$/.test(n) && !/-pet-/.test(n));
  assert.ok(files.length >= 3, 'the PDF exports');
  const got = files.map(pdf);
  assert.ok(got.some((b) => b.ac === 6 && b.skills.athletics === 1 && b.skills.stealth === 1 && b.fortitude === 0), 'half plate +1 and two skills by automatic progression');
  assert.ok(got.some((b) => b.ac === 3 && b.fortitude === 2 && b.reflex === 2 && b.will === 2 && b.perception === 2), 'a greater resilient rune');
  assert.ok(got.every((b) => !b.unsure.includes('ac')), 'every AC adds up');
});

test('effects: a raised shield counts for Reflex saves only with Reflexive Shield', () => {
  const ch = character('bard'), tr = O.freshTracker(ch);
  tr.held = [{ id: 'shield:0', hands: 1 }];
  tr.states = Object.assign({}, tr.states, { shieldRaised: true });
  const ac = O.shieldMods(ch, tr, R.acTarget());
  assert.equal(ac.length, 1);
  assert.deepEqual(O.shieldMods(ch, tr, R.saveTarget('reflex')), []);
  const feat = Object.assign({}, ch, { passives: ch.passives.concat({ name: 'Reflexive Shield' }) });
  assert.equal(O.shieldMods(feat, tr, R.saveTarget('reflex'))[0].value, ac[0].value);
  assert.deepEqual(O.shieldMods(feat, tr, R.saveTarget('will')), []);
});
