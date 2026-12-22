/* The maths behind attacks, damage, AC and saves (recalc.js), checked against what Pathbuilder says: the demos, and every private export
 * (skipped on GitHub). What the rules don't explain is listed here, so a new difference is noticed; it stays in the number as imported. */
const nodeTest = require('node:test');
const test = require('../../shared/test/private');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const RC = require('../src/recalc');
const PB = require('../../shared/src/pathbuilder');
const PDF = require('../../shared/src/pdf-text');
const { ROOT, getLibs } = require('./helpers');

const FIX = path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep;
const gear = () => gear.lib || (gear.lib = C.pcLibrary(getLibs().gear));
const armorRec = (n) => [C.gearRecord(gear(), n), C.gearRecord(gear(), n.replace(/\s*\([^)]*\)/g, '') + ' Armor')].find((r) => r && r.kind === 'armor') || null;
const whoOf = (ch) => ({ level: ch.level, mods: ch.sheet.abilityMods, special: ch.maths.special, thief: ch.maths.thief });
const DICE = { '': 1, striking: 2, greaterStriking: 3, majorStriking: 4 };

/** Every number of a JSON next to the same rebuilt: ["Dagger attack: 27, not 28"...] where they part, and how many were compared. */
function checkJson(json) {
  const build = PB.findBuilds(json)[0], ch = C.buildCharacter(json, getLibs()), who = whoOf(ch), off = [], at = RC.abpAt(ch.level);
  let n = 0;
  const same = (what, file, ours) => { n++; if (file !== ours) off.push(what + ': ' + file + ', not ' + ours); };
  for (const w of build.weapons) {
    const rec = C.gearRecord(gear(), w.name), way = RC.weaponWay(rec), rank = RC.rankOf(ch.maths, w.name, w.prof), status = ch.maths.status[w.prof];
    same(w.name + ' attack', w.attack, RC.attack(who, way, rank, w.pot, status).total);
    same(w.name + ' damage', w.damageBonus, RC.flatDamage(who, way, rank, status).total);
    if (rec && rec.damage && !w.increasedDice) same(w.name + ' die', w.die, rec.damage.formula.replace(/^\d+/, ''));
    if (ch.maths.abp) { same(w.name + ' potency by level', w.pot, at.attack); same(w.name + ' dice by level', DICE[w.str], at.dice); }
  }
  const worn = build.armor.find((a) => a.worn && a.prof !== 'shield'), rec = armorRec(worn.name);
  same('AC', build.acTotal.acTotal, RC.armorClass(who, rec, ch.maths.armor[worn.prof], worn.pot).total);
  if (ch.maths.abp) {
    same('armor by level', worn.pot, at.ac);
    for (const k of Object.keys(RC.SAVES)) same(k, ch.sheet.saves[k], RC.save(who, k, ch.maths.saves[k], at.save).total);
  }
  return { ch, off, n };
}
/** A PDF prints totals and no proficiencies: a number fits when what is left for the proficiency is one there is. */
function checkPdf(file) {
  const lines = PDF.extractLines(fs.readFileSync(file)), ch = C.characterFromPdf(lines, getLibs());
  if (ch.error) return null;                                  // a pet's
  const who = whoOf(ch), at = RC.abpAt(ch.level), off = [], fits = (what, left) => { if (![2, 4, 6, 8].includes(left)) off.push(what + ': ' + left + ' left'); return left; };
  for (const s of ch.sheet.strikes) {
    const way = RC.weaponWay(s), name = s.name.replace(/^.*\)\s(?=\w)/, '');
    const rank = fits(name + ' attack', s.bonus - ch.level - RC.attack(who, way, 0, at.attack).total);
    const m = /^(\d+)d\d+([+-]\d+)?$/.exec((s.damage[0] || {}).formula || '');
    if (!m) continue;                                         // a bomb's come from its item
    if (Number(m[1]) !== at.dice) off.push(name + ' dice');
    const flat = RC.flatDamage(who, way, rank).total;
    if (Number(m[2] || 0) !== flat) off.push(name + ' damage: ' + Number(m[2] || 0) + ', not ' + flat);
  }
  const worn = ch.gear.items.find((i) => i.kind === 'armor' && i.place === 'worn');
  fits('AC', ch.sheet.ac - ch.level - RC.armorClass(who, armorRec(worn.name), 0, at.ac).total);
  for (const k of Object.keys(RC.SAVES)) fits(k, ch.sheet.saves[k] - ch.level - RC.save(who, k, 0, at.save).total);
  fits('Perception', ch.sheet.perception.mod - ch.level - who.mods.wis - at.perception);
  return { ch, off };
}

nodeTest('maths: the demos come out as Pathbuilder has them, but for two numbers no rule explains', () => {
  const demo = (n) => checkJson(JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', n + '.json'), 'utf8')));
  assert.deepEqual(demo('swashbuckler').off, []);
  assert.deepEqual(demo('rogue').off, [], 'a thief\'s Dexterity to damage, too');
  assert.deepEqual(demo('ranger').off, ['Gill Hook damage: 5, not 4']);
  assert.deepEqual(demo('bard').off, ['Special Unarmed (1d6) attack: 11, not 8'], 'its finesse isn\'t in the file');
});

test('maths: the private JSON exports', () => {
  let n = 0;
  for (const f of fs.readdirSync(FIX).filter((x) => /\.json$/.test(x))) {
    const r = checkJson(JSON.parse(fs.readFileSync(FIX + f, 'utf8')));
    n += r.n;
    assert.equal(r.ch.maths.abp, true);
    assert.deepEqual(r.off, ['Dagger attack: 27, not 28'], 'finesse, but the file counts the lower Dexterity');
  }
  assert.ok(n >= 28, n + ' numbers compared');
});

test('maths: the private PDFs', () => {
  const off = [];
  let n = 0;
  for (const f of fs.readdirSync(FIX).filter((x) => /\.pdf$/.test(x))) {
    const r = checkPdf(FIX + f);
    if (!r) continue;
    n++;
    assert.equal(r.ch.maths.abp, true);
    assert.equal(r.ch.maths.weapons, null, 'a PDF gives no proficiencies');
    off.push(...r.off.map((x) => r.ch.className + ': ' + x));
  }
  assert.equal(n, 3);
  // The ranger's file has a +1 status bonus to weapons, and more damage on each than the rules give. The gunslinger's crossbow has 2 precision.
  assert.deepEqual(off.filter((x) => !/^Ranger: .*(?:attack|damage)/.test(x)), ['Gunslinger: +1 Striking Crossbow damage: 2, not 0']);
  assert.equal(off.filter((x) => /^Ranger/.test(x)).length, 6, off.join('\n'));
});

nodeTest('Automatic Bonus Progression: its steps by level', () => {
  assert.deepEqual(RC.abpAt(1), { attack: 0, dice: 1, ac: 0, perception: 0, save: 0 });
  assert.deepEqual(RC.abpAt(5), { attack: 1, dice: 2, ac: 1, perception: 0, save: 0 });
  assert.deepEqual(RC.abpAt(15), { attack: 2, dice: 3, ac: 2, perception: 2, save: 2 });
  assert.deepEqual(RC.abpAt(20), { attack: 3, dice: 4, ac: 3, perception: 3, save: 3 });
});

nodeTest('Automatic Bonus Progression: told from the file, and the player\'s own answer wins', () => {
  const { character } = require('./helpers');
  assert.deepEqual(['swashbuckler', 'ranger', 'rogue', 'bard'].map((n) => character(n).maths.abp), [true, true, false, false]);
  assert.equal(RC.abpIn({ mods: { Will: { 'Potency Bonus': 1 } } }, '', 8), false, 'a bonus on saves alone could be a resilient rune');
  assert.equal(RC.abpIn({ mods: {} }, '', 1), null, 'nothing to see at level 1');
  assert.equal(RC.abpIn(null, 'Additional Specials: 1st ABP Skill +1 (Stealth).', 3), true);
  assert.deepEqual([RC.abpIn(null, 'Items: Rope.', 2), RC.abpIn(null, 'Items: Rope.', 3)], [null, false]);
  const ch = character('rogue'), tr = O.freshTracker(ch);
  assert.deepEqual(RC.abp(ch, tr), { on: false, by: 'file', file: false });
  const mine = RC.setAbp(tr, ch, true);
  assert.deepEqual(RC.abp(ch, mine), { on: true, by: 'you', file: false });
  assert.ok(!(tr.gear && 'abp' in tr.gear), 'the tracker given is left alone, for Undo');
  assert.equal(RC.abp(ch, RC.setAbp(mine, ch, false)).by, 'file', 'back to what the file says');
  // it stays with the rest of the gear layer: over a gear change, and a new import
  assert.equal(G.setCoin(mine, ch, 'gp', 3).gear.abp, true);
  assert.equal(G.settle(mine, ch, G.differences(ch, mine, ch)).gear.abp, true);
  assert.deepEqual(RC.abp({ sheet: {} }, {}), { on: false, by: null, file: null }, 'a character saved before this');
});

nodeTest('maths: proficiency for one weapon, and each part of a number has its name', () => {
  const facts = RC.factsOf({ proficiencies: { martial: 6, advanced: 4 }, specificProficiencies: { legendary: ['Guisarme'] }, mods: { 'Martial Weapons': { 'Status Bonus': 1 } } }, '', 15, new Set(['greater weapon specialization']), false);
  assert.deepEqual([RC.rankOf(facts, 'Guisarme', 'martial'), RC.rankOf(facts, 'Flail', 'martial'), RC.rankOf(facts, 'Dagger', 'simple')], [8, 6, 0]);
  assert.equal(facts.status.martial, 1);
  assert.equal(RC.rankOf(RC.factsOf({}, '', 5, new Set(), true), 'Flail', 'martial'), null, 'never guessed for a PDF');
  const who = { level: 15, mods: { str: 5, dex: 4 }, special: 2 };
  assert.deepEqual(RC.attack(who, RC.weaponWay({ traits: ['reach'] }), 8, 2).parts, [{ label: 'Proficiency', value: 23 }, { label: 'Strength', value: 5 }, { label: 'Potency', value: 2 }]);
  assert.deepEqual(RC.flatDamage(who, RC.weaponWay({ traits: ['reach'] }), 8).parts, [{ label: 'Strength', value: 5 }, { label: 'Greater weapon specialization', value: 8 }]);
  assert.equal(RC.attack(who, RC.weaponWay({}), 0, 0).total, 5, 'untrained: no level either');
});

nodeTest('armor: enough Strength takes the check penalty off and 5 feet of the Speed penalty', () => {
  const plate = armorRec('Half Plate');
  assert.deepEqual([plate.strength, plate.ac, plate.dexCap], [3, 5, 1]);
  assert.deepEqual(RC.burden(plate, 2), { check: -3, speed: -10 });
  assert.deepEqual(RC.burden(plate, 3), { check: 0, speed: -5 });
  assert.deepEqual(RC.burden(armorRec('Hide'), 2), { check: 0, speed: 0 });
  assert.deepEqual(RC.burden(null, 0), { check: 0, speed: 0 });
});

nodeTest('the gear list: an item\'s built-in runes and its item bonuses', () => {
  const item = (n) => gear().get(C.key(n));
  assert.deepEqual(item('Four-Tiger Blade').runes, { potency: 2, striking: 1, property: ['ghostTouch'] });
  assert.equal(item('Half Plate').runes, undefined, 'a plain one has none');
  assert.deepEqual(item('Demon Mask').bonuses, [{ to: ['intimidation'], value: 1 }]);
  assert.deepEqual(item('Obsidian Goggles').bonuses, [{ to: ['perception'], value: 1, when: true }], 'not always: only for sight');
  const all = getLibs().gear.flatMap((r) => (r.bonuses || []).flatMap((b) => b.to));
  assert.ok(all.length > 700 && !all.some((t) => /[{}|]/.test(t)), 'none of Foundry\'s own placeholders');
});
