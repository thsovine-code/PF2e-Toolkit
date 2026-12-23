// Alchemist, Inventor, Investigator, Commander and Summoner: vials, Overdrive, Devise a Stratagem, tactics and the eidolon's actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../src/options.js');
const C = require('../src/character.js');
const EF = require('../../shared/src/effects.js');
const SE = require('../../shared/src/strike-extras.js');
const { made, opt, getLibs } = require('./helpers.js');

const card = (ch, name) => ch.options.concat(ch.passives).find((o) => o.name === name);
const dmg = (o) => o.ability.damage.map((d) => d.formula + ' ' + d.type).join(', ');

test('a versatile vial grows with level, and what the field changes is in it', () => {
  const vial = (level, more) => card(made('Alchemist', level, [], Object.assign({ abilities: { dex: 16, int: 18 } }, more)), 'Versatile Vial').strike;
  const says = (s) => s.damage.map((d) => d.formula).join('+');
  assert.deepEqual([1, 4, 12, 18].map((l) => says(vial(l))), ['1d6+1', '2d6+2', '3d6+3', '4d6+2+4']);      // +2: weapon specialization, expert
  // +3 Dexterity, expert, level, and the vial's own item bonus
  assert.deepEqual([1, 4, 12, 18].map((l) => vial(l).bonus - l), [7, 8, 9, 10]);
  assert.equal(says(vial(5, { specials: ['Bomber'] })), '2d6+4');
  assert.equal(vial(5, { specials: ['Toxicologist'] }).damage[0].type, 'poison');
});

test('vials: a consumable or a thrown one takes one, a quick one none, and a day brings them back', () => {
  const ch = made('Alchemist', 5, [], { abilities: { int: 18 } }), qa = card(ch, 'Quick Alchemy'), vial = card(ch, 'Versatile Vial');
  let t = O.freshTracker(ch);
  assert.equal(O.vialsLeft(ch, t), 6);
  t = O.use(t, qa, 1, { character: ch, thrallPick: { variant: 0 } });
  assert.equal(O.vialsLeft(ch, t), 5);
  t = O.use(t, qa, 1, { character: ch, thrallPick: { variant: 1 } });
  assert.equal(O.vialsLeft(ch, t), 5);
  t = O.use(t, vial, 1, { character: ch });      // the quick one goes first
  assert.equal(O.vialsLeft(ch, t), 5);
  assert.equal(O.vialsLeft(ch, O.use(t, vial, 1, { character: ch })), 4);
  assert.equal(O.vialsLeft(ch, O.use(t, vial, 1, { character: ch, keepItems: true })), 5);      // counted by hand
  const none = O.adjustVials(t, ch, -20);
  assert.equal(O.vialsLeft(ch, none), 0);
  assert.equal(O.assess(vial, O.contextOf(none, ch)).status, 'blocked');
  assert.equal(O.vialsLeft(ch, O.newDay(none)), 6);
  assert.equal(O.vialMax(made('Fighter', 5, [])), 0);
});

test('Overdrive is a Crafting check against the DC of your level, and one Overdrive takes the place of another', () => {
  const ch = made('Inventor', 5, [], { abilities: { int: 18 } }), o = card(ch, 'Overdrive');
  assert.equal(o.cost, 1);
  assert.equal(O.performDc(o, ch, O.freshTracker(ch)).dc, 20);
  assert.equal(O.rollFor(o, O.contextOf(O.freshTracker(ch), ch)).bonus, ch.sheet.skills.crafting);
  assert.deepEqual(O.hurtsOf(o, 'criticalFailure', ch), { formula: '3', type: 'fire' });
  let t = O.freshTracker(ch);
  for (const d of ['success', 'criticalSuccess']) { const [p] = O.putsOf(o, d, ch); t = O.applyPut(t, p).tracker; }
  assert.deepEqual(SE.state(t.extras).on, ['overdrive-crit']);
  assert.deepEqual(SE.state(O.endEncounter(t, ch).extras).on, []);
  assert.deepEqual([1, 3, 10].map((l) => dmg(card(made('Inventor', l, []), 'Explode'))), ['2d6 fire', '3d6 fire', '10d6 fire']);
});

test('a stratagem: its d20 goes with the next Strike it fits, with Intelligence when that is better', () => {
  const w = (name, type) => ({ name, type, prof: 'martial' });
  const ch = made('Investigator', 5, [], { abilities: { dex: 14, int: 18 }, weapons: [w('Rapier'), w('Longsword')] });
  const rapier = ch.options.find((o) => o.strike && /Rapier/.test(o.name)), sword = ch.options.find((o) => o.strike && /Longsword/.test(o.name));
  const t0 = O.addTarget(O.freshTracker(ch), { name: 'Ogre', ac: 20 }), t = O.setStratagem(t0, 17, t0.targetId);
  const bonus = (o, tr) => O.rollFor(o, O.contextOf(tr, ch)).bonus;
  assert.equal(bonus(rapier, t) - bonus(rapier, t0), 2);      // Intelligence +4 over Dexterity +2
  assert.equal(bonus(sword, t), bonus(sword, t0));
  assert.ok(O.strikeView(rapier, ch, t, O.loadout(ch, t.held)).mods.concat(O.strikeView(rapier, ch, t, O.loadout(ch, t.held)).damage).some((d) => /Strategic|precision/i.test(JSON.stringify(d))));
  assert.ok(O.use(t, sword, 1, { character: ch }).stratagem);
  assert.equal(O.use(t, rapier, 1, { character: ch }).stratagem, undefined);
  assert.equal(t.stratagem.d20, 17);
  assert.equal(O.newTurn(O.endTurn(t).tracker, ch).tracker.stratagem, undefined);
  const other = O.addTarget(t, { name: 'Goblin', ac: 15 });
  assert.equal(O.stratagemFits(rapier, O.pickTarget(other, other.targets[1].id)), false);      // it is against the ogre
});

test('an investigator has the lead, the clue and the question, and Forensic Medicine heals more', () => {
  const ch = made('Investigator', 5, ['Battle Medicine'], { specials: ['Interrogation Methodology'] });
  for (const n of ['Pursue a Lead', 'Clue In', 'Pointed Question']) assert.ok(opt(ch, n), n);
  const heals = (c) => { const h = O.healingCheck(card(c, 'Battle Medicine'), c, 10); return O.healFormula(h.tiers[0], false); };
  const plain = made('Investigator', 5, ['Battle Medicine']), forensic = made('Investigator', 5, ['Battle Medicine'], { specials: ['Forensic Medicine Methodology'] });
  assert.equal(heals(plain), '2d8');
  assert.match(heals(forensic), /2d8\+5/);
});

test('a commander\'s tactics: all of them are cards, the ones prepared are the player\'s', () => {
  const ch = made('Commander', 5, []), all = ch.options.filter((o) => o.tactic);
  assert.ok(all.length >= 30, String(all.length));
  const t = O.freshTracker(ch), o = all[0];
  assert.equal(O.inFolio(o, t), false);
  const on = O.toggleFolio(t, o.id);
  assert.equal(O.inFolio(o, on), true);
  assert.equal(O.inFolio(o, O.toggleFolio(on, o.id)), false);
  assert.equal(O.inFolio(o, O.newDay(O.endEncounter(on, ch))), true);
  assert.equal(O.attackCount(o), 0);
  assert.equal(made('Fighter', 5, []).options.some((x) => x.tactic), false);
});

test('an eidolon\'s own actions are cards from the level they come at, with their numbers', () => {
  const dragon = (l) => made('Summoner', l, [], { specials: ['Dragon Eidolon'] }), names = (ch) => ch.options.filter((o) => /^eidolon:/.test(o.id)).map((o) => o.name);
  assert.deepEqual(names(dragon(1)), ['Dragon Breath']);
  assert.ok(names(dragon(7)).includes('Draconic Frenzy'));
  const b = card(dragon(5), 'Dragon Breath');
  assert.equal(b.cost, 2);
  assert.equal(dmg(b), '3d6 fire');
  assert.equal(b.ability.save.statistic, 'reflex');
  const p = card(dragon(1), 'Dragon Eidolon');
  assert.ok(!/Initial \(1st\)/.test(p.text) && /Transcendence/.test(p.text) && /Symbiosis/.test(p.text));      // what comes later is still there to read
  for (const n of ['Manifest Eidolon', 'Act Together', 'Share Senses']) assert.ok(opt(dragon(1), n), n);
  // its Strikes are the eidolon's, and count in your multiple attack penalty
  const f = card(dragon(7), 'Draconic Frenzy');
  assert.equal(O.strikeActivity(f, dragon(7)), null);
  assert.equal(O.attackCount(f), 3);
});

test('every duration in the entries by hand is one the app knows', () => {
  const each = (o, seen) => {
    for (const b of o.buff || []) { const m = EF.make({ label: 'x', lasts: b.lasts, mods: [], bare: true, note: 'y' }); assert.ok(m.effect && (!b.lasts || ['day', 'encounter'].includes(b.lasts) || m.effect.until), seen + ': ' + b.lasts); }
    for (const p of (o.put || []).concat(...Object.values(o.penalties || {}))) if (p.until) assert.ok(O.untilFor(p.until, true), seen + ': ' + p.until);
    for (const v of o.variants || []) each(v, seen);
  };
  for (const [n, o] of Object.entries(getLibs().abilities)) if (o && n !== '_about') each(o, n);
});
