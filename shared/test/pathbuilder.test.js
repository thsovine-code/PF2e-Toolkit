const test = require('./private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const PB = require('../src/pathbuilder');

const fixture = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fighter15-pathbuilder2e.json'), 'utf8'));   // read by each test
const convert = (opts) => PB.convertBuild(PB.findBuilds(fixture())[0], opts);

test('a Pathbuilder export is found whether it holds one character, a list, or a builds array', () => {
  assert.strictEqual(PB.findBuilds(fixture()).length, 1);
  assert.strictEqual(PB.findBuilds(fixture())[0].name, test.nameOf('fighter15'));
  assert.strictEqual(PB.findBuilds([fixture(), fixture().build]).length, 2);
  assert.strictEqual(PB.findBuilds({ builds: [fixture(), fixture()] }).length, 2);
  assert.strictEqual(PB.findBuilds(fixture().build).length, 1, 'the bare build');
  for (const junk of ['text', 5, null, {}, [], { build: 'x' }]) assert.deepStrictEqual(PB.findBuilds(junk), []);
});

test('defences, perception, saves and HP come out as on the character sheet', () => {
  const r = convert();
  const s = r.sheet;
  assert.strictEqual(r.name, test.nameOf('fighter15'));
  assert.strictEqual(r.level, 15);
  assert.strictEqual(s.ac, 36, "Pathbuilder's own AC total");
  assert.deepStrictEqual(s.saves, { fortitude: 27, reflex: 27, will: 22 });
  assert.strictEqual(s.perception.mod, 24);
  assert.deepStrictEqual(s.perception.senses, ['low-light-vision']);
  assert.strictEqual(s.hp, 216, 'ancestry 6 + (class 10 + Con 4) x 15');
  assert.deepStrictEqual(s.speeds, [{ type: 'land', value: 40 }]);
  assert.deepStrictEqual(s.abilityMods, { str: 5, dex: 4, con: 4, int: 1, wis: 1, cha: 4 });
  assert.deepStrictEqual(r.stats, { ac: 36, fort: 27, ref: 27, will: 22, hpMax: 216, resistances: [{ type: 'cold', value: 10 }] });
  assert.deepStrictEqual(s.resistances, [{ type: 'cold', value: 10, exceptions: [], doubleVs: [] }], 'two cold resistances do not add: the higher counts');
});

test('skills include only trained ones, with item bonuses, and lores', () => {
  const k = convert().sheet.skills;
  assert.strictEqual(k.athletics, 28);       // Str 5 + level 15 + master 6 + potency 2
  assert.strictEqual(k.acrobatics, 29);      // Dex 4 + 15 + legendary 8 + 2
  assert.strictEqual(k.intimidation, 25);    // Cha 4 + 15 + master 6, no item bonus
  assert.strictEqual(k.diplomacy, 22);       // Cha 4 + 15 + trained 2 + 1
  assert.strictEqual(k['one terrain lore'], 18);
  assert.ok(!('arcana' in k) && !('thievery' in k), 'untrained skills are left out');
});

test('weapons become strikes with the dice their runes give, extra damage and the right reach', () => {
  const byName = Object.fromEntries(convert().sheet.strikes.map((s) => [s.name, s]));
  assert.strictEqual(byName.Guisarme.bonus, 30);
  assert.deepStrictEqual(byName.Guisarme.damage, [{ formula: '3d10+13', type: 'slashing' }]);
  assert.deepStrictEqual(byName.Guisarme.traits, ['fearsome-greater', 'grievous', 'cold-iron-low-grade']);
  assert.deepStrictEqual(byName['Phalanx Piercer'].damage, [
    { formula: '3d10+8', type: 'piercing' }, { formula: '1d4', type: 'fire' }, { formula: '1d4', type: 'evil' }
  ]);
  assert.strictEqual(byName.Fist.damage[0].formula, '3d4+11');
  assert.strictEqual(byName['Composite Longbow'].attackType, 'ranged');
  assert.strictEqual(byName.Guisarme.attackType, 'melee');
  assert.deepStrictEqual(convert().sheet.strikes.map((s) => s.id), ['s0', 's1', 's2', 's3', 's4']);
  const one = (w) => PB.convertBuild({ name: 'T', abilities: { str: 10 }, weapons: [w] }).sheet.strikes[0];
  assert.strictEqual(one({ name: 'Sword', die: 'd8', str: '', damageBonus: 0, damageType: 'S' }).damage[0].formula, '1d8', 'no striking: one die; no bonus: no +0');
  assert.strictEqual(one({ name: 'Sword', die: 'd8', str: 'striking', damageBonus: 2, damageType: 'S' }).damage[0].formula, '2d8+2');
  assert.strictEqual(one({ name: 'Sword', die: 'd8', str: 'majorStriking', damageBonus: -1, damageType: 'S' }).damage[0].formula, '4d8-1');
  assert.strictEqual(one({ name: 'Bow Staff', die: 'd6', damageType: 'B' }).attackType, 'melee', 'a bow staff is not a bow');
  assert.strictEqual(one({ name: 'Hand Crossbow', die: 'd6', damageType: 'P' }).attackType, 'ranged');
});

test('spells: innate and focus entries get a DC, a staff gets none, and known spells borrow their text', () => {
  const casters = convert({ lookupSpell: (n) => (n === 'Ill Omen' ? { name: 'Ill Omen', text: 'A curse.', range: '30 feet', traits: ['curse'] } : null) }).sheet.spellcasting;
  const byName = Object.fromEntries(casters.map((c) => [c.name, c]));
  assert.strictEqual(byName['Wildborn Magic'].dc, 31);       // 10 + Cha 4 + level 15 + trained 2
  assert.strictEqual(byName['Wildborn Magic'].attack, 21);
  assert.strictEqual(byName['Wildborn Magic'].type, 'innate');
  assert.strictEqual(byName['Other Spells (Staves etc)'].dc, null, 'an untrained entry has no DC of its own');
  assert.strictEqual(byName['Other Spells (Staves etc)'].attack, null);
  assert.strictEqual(byName['Focus Spells'].type, 'focus');
  assert.strictEqual(byName['Focus Spells'].tradition, 'primal', 'borrowed from the character\'s primal casting');
  assert.deepStrictEqual(byName['Focus Spells'].spells.map((s) => [s.name, s.rank, s.cantrip]), [['Fey Glamour', 8, false]]);
  const omen = byName['Fey Influence'].spells[0];
  assert.deepStrictEqual([omen.name, omen.rank, omen.uses, omen.text, omen.range, omen.traits], ['Ill Omen', 1, 1, 'A curse.', '30 feet', ['curse']]);
  const cantrip = byName['Wildborn Magic'].spells[0];
  assert.deepStrictEqual([cantrip.cantrip, cantrip.castRank, cantrip.text], [true, 8, ''], 'a cantrip casts at half level, rounded up; unknown spells have no text');
});

test('the description lists feats by kind, features, gear and money; class DC is an ability', () => {
  const s = convert().sheet;
  assert.match(s.description, /^Fighter 15, Elf \(Arctic Elf\), Scout background\./);
  assert.match(s.description, /Class feats: Sudden Charge, Brutish Shove/);
  assert.match(s.description, /Skill feats: Skill Training \(Intimidation\)/);
  assert.match(s.description, /Gear: Torch x3, Rope x3/);
  assert.match(s.description, /Money: 3460 gp\./);
  assert.strictEqual(s.abilities[0].name, 'Class DC');
  assert.match(s.abilities[0].text, /^DC 34 /);
  assert.deepStrictEqual(s.traits, ['elf', 'arctic-elf']);
  assert.strictEqual(s.source, 'Fighter 15 \u00b7 Pathbuilder 2e');
  assert.strictEqual(s.pc, true);
});

test('what is not a character is refused politely, and sparse characters still convert', () => {
  for (const bad of [null, {}, { name: '' , abilities: {} }, { name: 'X' }, 'text']) assert.match(PB.convertBuild(bad).error, /does not look like a Pathbuilder 2e character/);
  const r = PB.convertBuild({ name: 'Bare', level: 99, abilities: {} });
  assert.strictEqual(r.level, 20, 'levels are kept in range');
  assert.strictEqual(r.sheet.hp, 1, 'at least 1 HP');
  assert.deepStrictEqual(r.sheet.strikes, []);
  assert.deepStrictEqual(r.sheet.spellcasting, []);
  assert.strictEqual(r.sheet.ac, 10);
});

test('a stored sheet is read back with every list the stat block loops over', () => {
  assert.strictEqual(PB.ensureSheet(null), null);
  assert.strictEqual(PB.ensureSheet({ level: 3 }), null, 'no name, no sheet');
  const s = PB.ensureSheet({ name: 'Z', strikes: 'oops', skills: null, perception: 5 });
  for (const k of ['traits', 'languages', 'immunities', 'resistances', 'weaknesses', 'speeds', 'strikes', 'abilities', 'spellcasting']) assert.ok(Array.isArray(s[k]), k);
  assert.deepStrictEqual(s.skills, {});
  assert.deepStrictEqual(s.perception, { mod: 0, senses: [] });
  assert.strictEqual(s.rarity, 'common');
  assert.strictEqual(s.pc, true);
});
