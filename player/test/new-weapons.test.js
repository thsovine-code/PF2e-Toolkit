/* Weapons added from the catalogue get a Strike (character.js withGear, recalc.js proficiency and weaponStrike). */
const nodeTest = require('node:test');
const test = require('../../shared/test/private');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const RC = require('../src/recalc');
const PDF = require('../../shared/src/pdf-text');
const { ROOT, getLibs, character, opt } = require('./helpers');

const rec = (n) => getLibs().gear.find((r) => r.name === n && r.kind === 'weapon');
const book = (names) => Object.fromEntries(names.map((n) => [n, C.bookEntry(n, getLibs())]));
/** The character with those weapons added: { ch, tr, base, again(tracker, opts) }. */
function armed(base, names, prep) {
  let tr = O.freshTracker(base);
  if (prep) tr = prep(tr);
  for (const n of names) tr = G.add(tr, base, rec(n), 1).tracker;
  const b = book(names), again = (t, opts) => C.withGear(base, t.gear.added, b, Object.assign({ layer: t.gear }, opts));
  return { base, tr, ch: again(tr), again };
}
const item = (a, n) => a.ch.gear.items.find((i) => i.name === n);
const dmg = (o) => o.strike.damage.map((d) => d.formula + ' ' + d.type).join(' + ');

nodeTest('an added weapon has the numbers Pathbuilder gives the same one', () => {
  // the demo carries these two; the same ones from the catalogue, on the character without their file's cards
  const base = character('swashbuckler');
  for (const n of ['Flail', 'Bola', 'Composite Shortbow', 'Bastard Sword']) {
    const file = base.options.find((o) => o.strike && o.name === n), bare = Object.assign({}, base, { gear: Object.assign({}, base.gear, { items: base.gear.items.filter((i) => i.name !== n && !i.name.endsWith(' ' + n)) }) });
    const got = armed(bare, [n]).ch.options.find((o) => o.strike && o.strike.added);
    assert.equal(got.strike.bonus, file.strike.bonus, n + ' attack');
    assert.equal(got.strike.damage[0].formula, file.strike.damage[0].formula, n + ' damage');
    assert.deepEqual([got.strike.hands, got.strike.weaponGroup, got.strike.attackType, got.strike.ammo, got.strike.potency], [file.strike.hands, file.strike.weaponGroup, file.strike.attackType, file.strike.ammo, file.strike.potency], n);
  }
});

nodeTest('the file\'s own Strikes and numbers stay as they are', () => {
  const base = character('swashbuckler'), before = JSON.stringify(base), a = armed(base, ['Longsword', 'Greataxe']);
  assert.equal(JSON.stringify(base), before, 'the character from the file is left alone');
  for (const o of base.options) assert.equal(a.ch.options.find((x) => x.id === o.id), o);
  assert.equal(a.ch.options.length, base.options.length + 2);
  assert.deepEqual(base.itemBonuses.strikes, Object.fromEntries(Object.entries(a.ch.itemBonuses.strikes).filter(([k]) => !/^a:/.test(k))));
});

nodeTest('draw it, Strike with it, and it goes with its count or the switch', () => {
  const a = armed(character('swashbuckler'), ['Longsword']), o = opt(a.ch, 'Longsword');
  let tr = Object.assign({}, a.tr, { held: [] });
  const look = (t) => O.assess(o, O.contextOf(t, a.ch));
  assert.match(look(tr).reasons.join(), /Not in hand/);
  const d = O.draw(tr, a.ch, o.id, 1);
  assert.equal(look(d.tracker).status, 'ready');
  assert.equal(look(d.tracker).roll.bonus, o.strike.bonus);
  assert.ok(!a.again(a.tr, { auto: false }).options.some((x) => x.id === o.id), 'off: no Strike');
  const off = a.again(a.tr, { auto: false }).gear.items.find((i) => i.name === 'Longsword');
  assert.equal(off.numbers[0].bonus, o.strike.bonus, 'off: the Gear tab still has what it would be');
  // in hand all the while, whether it has its card or not
  assert.equal(O.loadout(a.again(a.tr, { auto: false }), d.tracker.held).held[0].name, 'Longsword');
  const none = O.setGearCount(d.tracker, a.ch, 'a:longsword', 0);
  assert.ok(!a.again(none).options.some((x) => x.id === o.id));
  assert.deepEqual(none.held, []);
});

nodeTest('familiarity: from the feats, in both steps, by trait, name and group', () => {
  const facts = (names) => ({ weapons: { simple: 6, martial: 4, advanced: 2, unarmed: 6 }, named: {}, familiar: names.flatMap((n) => getLibs().feats.get(C.key(n)).familiar.map((x) => Object.assign({ from: n }, x))) });
  const rank = (f, n) => RC.proficiency(f, rec(n)).rank;
  const hob = facts(['Hobgoblin Weapon Familiarity']);
  assert.equal(rank(hob, 'Phalanx Piercer'), 4, 'advanced as martial');
  assert.equal(rank(hob, 'Longsword'), 6, 'martial as simple');
  assert.equal(rank(hob, 'Flail'), 4);
  assert.deepEqual(RC.proficiency(hob, rec('Phalanx Piercer')).why, ['Hobgoblin Weapon Familiarity: counts as martial']);
  const mauler = facts(['Mauler Dedication']);
  assert.deepEqual(['Greataxe', 'Bastard Sword', 'Longsword', 'Longbow'].map((n) => rank(mauler, n)), [6, 6, 4, 4]);
  assert.equal(rank(facts(['Monastic Weaponry']), 'Kama'), 6, 'as unarmed');
  assert.equal(rank(facts(['Elven Weapon Familiarity']), 'Four-Tiger Blade'), 4, 'a named longsword is a longsword');
  // the demo rogue's file counts its advanced weapon as martial
  const base = character('rogue');
  assert.deepEqual(base.maths.familiar.map((x) => x.as).sort(), ['martial', 'simple']);
  const file = opt(base, 'Phalanx Piercer'), got = RC.proficiency(base.maths, rec('Phalanx Piercer'));
  assert.equal(got.rank, base.maths.weapons.martial);
  assert.equal(file.strike.bonus, RC.weaponStrike({ level: base.level, mods: base.sheet.abilityMods, abp: false }, Object.assign({}, rec('Phalanx Piercer'), { runes: { potency: file.strike.potency } }), got.rank).bonus);
});

test('a fighter\'s mastered group is told from the weapon the file names', () => {
  const base = character('yaratza'), f = base.maths;
  assert.deepEqual(f.groups, { polearm: 'Guisarme' });
  assert.deepEqual(['Halberd', 'Longsword', 'Dagger'].map((n) => RC.proficiency(f, rec(n)).rank), [8, 6, 6]);
  assert.equal(RC.proficiency(f, rec('Phalanx Piercer')).rank, 6, 'the file\'s own rank for one weapon');
  // a Halberd hits as the Guisarme does: the same rank, runes by level and Strength
  assert.equal(opt(armed(base, ['Halberd']).ch, 'Halberd').strike.bonus, opt(base, 'Guisarme').strike.bonus);
});

nodeTest('classes: a gunslinger\'s guns, an alchemist\'s bombs, and a fighter whose group isn\'t known', () => {
  const facts = (cls, level) => RC.factsOf({ proficiencies: { simple: 4, martial: 2, advanced: 0, unarmed: 4 } }, '', level, new Set(), false, { cls });
  const gun = facts('Gunslinger', 5);
  assert.deepEqual([RC.proficiency(gun, rec('Dueling Pistol')).rank, RC.proficiency(gun, rec('Longsword')).rank], [6, 2]);
  assert.equal(RC.proficiency(facts('Alchemist', 7), { name: 'X', group: 'bomb', category: 'martial', traits: [] }).rank, 4);
  assert.match(facts('Fighter', 5).hint, /weapon group/);
  assert.equal(facts('Fighter', 4).hint, undefined);
});

nodeTest('runes: a listed weapon\'s own count without Automatic Bonus Progression, and only the property ones with it', () => {
  const who = { level: 5, mods: { str: 4, dex: 0 } }, r = Object.assign({}, rec('Four-Tiger Blade'), { runes: { potency: 2, striking: 1, property: ['greaterFlaming', 'wounding', 'keen'] } });
  const plain = RC.weaponStrike(who, r, 4), abp = RC.weaponStrike(Object.assign({ abp: true }, who), r, 4);
  assert.deepEqual([plain.bonus, plain.potency, plain.damage[0].formula], [15, 2, '2d8+4']);
  assert.deepEqual([abp.bonus, abp.potency, abp.damage[0].formula], [14, 1, '2d8+4'], '+1 and two dice at level 5');
  assert.deepEqual(plain.damage.slice(1).map((d) => [d.formula, d.type, !!d.persistent]), [['1d6', 'fire', false], ['1d6', 'bleed', true]]);
  assert.equal(RC.weaponStrike(who, rec('Ankylostar'), 4).damage[0].formula, '3d6+4', 'its striking rune is in its dice already');
  assert.equal(RC.weaponStrike(Object.assign({ abp: true }, who), rec('Ankylostar'), 4).damage[0].formula, '2d6+4');
  assert.equal(RC.weaponStrike(who, rec('Blowgun'), 4).damage[0].formula, '1');
  // the switch in the Gear tab changes an added weapon's
  const base = character('rogue'), a = armed(base, ['Longsword']), on = a.again(RC.setAbp(a.tr, base, true));
  assert.equal(opt(on, 'Longsword').strike.bonus, opt(a.ch, 'Longsword').strike.bonus + 1);
  assert.equal(dmg(opt(on, 'Longsword')).slice(0, 3), '2d8');
});

nodeTest('a combination weapon: two Strikes with the one weapon in hand', () => {
  const a = armed(character('ranger'), ['Axe Musket']), gun = opt(a.ch, 'Axe Musket'), axe = opt(a.ch, 'Axe Musket (melee)');
  assert.deepEqual([gun.strike.attackType, axe.strike.attackType, axe.strike.weaponGroup, axe.strike.ammo], ['ranged', 'melee', 'axe', undefined]);
  const tr = O.draw(Object.assign({}, a.tr, { held: [] }), a.ch, gun.id, 2).tracker, ctx = O.contextOf(tr, a.ch);
  assert.ok(!O.assess(gun, ctx).reasons.length && !O.assess(axe, ctx).reasons.length);
  assert.equal(O.itemsOf(a.ch).filter((i) => /Axe Musket/.test(i.name)).length, 1, 'one thing to hold');
  assert.equal(O.loadout(a.ch, tr.held).free, 0);
});

nodeTest('handwraps get no Strike, and an effect\'s item bonus doesn\'t add to the potency', () => {
  const a = armed(character('swashbuckler'), ['Handwraps of Mighty Blows', 'Longsword']);
  assert.equal(item(a, 'Handwraps of Mighty Blows').card, undefined);
  const s = opt(a.ch, 'Longsword').strike;
  assert.equal(a.ch.itemBonuses.strikes[s.id], s.potency);
  assert.ok(s.potency > 0);
});

test('a PDF: nothing is guessed, the player\'s answer is asked once and kept', () => {
  const FIX = path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep;
  const base = fs.readdirSync(FIX).filter((f) => /\.pdf$/.test(f)).map((f) => C.characterFromPdf(PDF.extractLines(fs.readFileSync(FIX + f)), getLibs())).find((c) => !c.error && c.className === 'Ranger');
  const a = armed(base, ['Longsword', 'Greataxe']);
  assert.ok(!a.ch.options.some((o) => o.strike && o.strike.added));
  assert.deepEqual([item(a, 'Longsword').prof.rank, item(a, 'Longsword').prof.ask, item(a, 'Longsword').numbers[0].bonus], [null, 'martial', null]);
  const tr = RC.setProficiency(a.tr, { cat: 'martial' }, 4), ch = a.again(tr);
  assert.equal(ch.options.filter((o) => o.strike && o.strike.added).length, 2, 'both martial weapons from one answer');
  assert.equal(opt(ch, 'Longsword').strike.how.prof.by, 'you');
  assert.deepEqual(G.settle(tr, ch, G.differences(ch, tr, base)).gear.prof, { cats: { martial: 4 } }, 'kept over a new import');
  // one weapon alone, and taking both back
  const one = RC.setProficiency(tr, { name: 'Greataxe' }, 8);
  assert.equal(opt(a.again(one), 'Greataxe').strike.bonus - opt(ch, 'Greataxe').strike.bonus, 4);
  assert.equal(RC.setProficiency(RC.setProficiency(one, { name: 'greataxe' }, null), { cat: 'martial' }, null).gear.prof, undefined);
});
