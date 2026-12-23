const test = require('./private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { extractLines } = require('../src/pdf-text');
const PB = require('../src/pathbuilder');

const pdfBytes = () => fs.readFileSync(path.join(__dirname, 'fixtures', 'fighter6-pathbuilder2e.pdf'));
let read = null;
const readLines = () => read || (read = extractLines(pdfBytes()));
const convert = (opts) => PB.convertStatBlock(readLines(), opts);
const text = (l) => l.items.map((i) => (i.type === 'icon' ? '[icon]' : i.text)).join('').replace(/\s+/g, ' ').trim();

/* A line the way the extractor makes one: runs of text, bold or not, and icons. */
const L = (...parts) => ({ page: 1, top: 0, items: parts.map((p) => (p === '#1' ? { type: 'icon', px: 18 } : p === '#2' ? { type: 'icon', px: 26 } : p === '#3' ? { type: 'icon', px: 34 }
  : { type: 'text', bold: p[0] === '*', text: p[0] === '*' ? p.slice(1) : p })) });
const HEAD = [L('*Test PC', '*Wizard 5'), L('*Medium', '*Human'), L('*Perception', ' +9; Low-Light Vision'), L('*AC', ' 20; ', '*Fort', ' +6, ', '*Ref', ' +8, ', '*Will', ' +11'), L('*HP', ' 40'), L('*Speed', ' 25 feet')];

test('the extractor reads the lines of a Chromium-made PDF, in order, with bold and icons', () => {
  const lines = readLines();
  assert.strictEqual(lines.length, 65);
  assert.deepStrictEqual(lines[0].items.map((i) => [i.text.trim(), i.bold]), [[test.nameOf('fighter6'), true], ['Fighter 6', true]], 'name and level are separate runs');
  assert.deepStrictEqual(lines[1].items.map((i) => i.text.trim()), ['Large', 'Awakened Animal', 'Running Animal', 'Humanoid'], 'each trait chip is one run');
  assert.strictEqual(text(lines[2]), 'Perception +13; Darkvision');
  assert.deepStrictEqual(lines[2].items.map((i) => i.bold), [true, false], 'the label is bold, its value is not');
  assert.strictEqual(text(lines[7]), 'AC 25; Fort +13, Ref +12, Will +13; Bravery');
  assert.strictEqual(text(lines[8]), 'HP 88');
  const icons = lines.flatMap((l) => l.items.filter((i) => i.type === 'icon').map((i) => i.px));
  assert.deepStrictEqual(icons, [18, 18, 26, 18, 26, 26, 18, 26], 'eight action icons, in reading order, sized by what they show');
  assert.strictEqual(lines.filter((l) => l.page === 1).length > 30 && lines.filter((l) => l.page === 2).length > 10, true, 'both pages');
  assert.match(text(lines.find((l) => /^Shield Block/.test(text(l)))), /^Shield Block \[icon\]Trigger While you have your shield raised/);
  assert.strictEqual(text(lines[lines.length - 1]), 'Fighter Weapon Mastery (Sword), Imprecise Scent', 'the last line of page two');
  assert.ok(lines.every((l, i) => i === 0 || l.page > lines[i - 1].page || l.top >= lines[i - 1].top - 0.01), 'top to bottom within a page');
});

test('a file that is not a readable PDF is refused in plain words, never with a crash', () => {
  const fails = (buf, re) => assert.throws(() => extractLines(buf), re);
  fails(Buffer.from('hello there'), /not a PDF/);
  fails(Buffer.alloc(0), /not a PDF/);
  fails(Buffer.from('%PDF-1.4\nnothing else here'), /no page list/);
  fails(pdfBytes().subarray(0, Math.floor(pdfBytes().length / 2)), /no page list|could not be read|No text/);
  fails(Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n')]), /No text was found/);
  fails(Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /Standard >>\nendobj\ntrailer\n<< /Root 1 0 R /Encrypt 1 0 R >>\n'), /encrypted/);
  const garbled = Buffer.from(pdfBytes());
  for (let i = 3000; i < 3400; i++) garbled[i] = (garbled[i] + 77) & 255;       // damage some compressed data
  try { extractLines(garbled); } catch (err) { assert.ok(err instanceof Error && err.message.length > 5); }
});

test('the PDF becomes a character: numbers, skills, strikes with their traits, and rules text', () => {
  const r = convert();
  const s = r.sheet;
  assert.deepStrictEqual([r.name, r.level, s.size, s.rarity], [test.nameOf('fighter6'), 6, 'Large', 'common']);
  assert.deepStrictEqual(r.stats, { ac: 25, fort: 13, ref: 12, will: 13, hpMax: 88, resistances: [] });
  assert.deepStrictEqual(s.traits, ['awakened-animal', 'running-animal', 'humanoid']);
  assert.deepStrictEqual(s.perception, { mod: 13, senses: ['darkvision'] });
  assert.deepStrictEqual(s.languages, [], '"None selected" is no languages');
  assert.deepStrictEqual(s.skills, { acrobatics: 2, athletics: 15, medicine: 11, nature: 11, stealth: 11, survival: 13 });
  assert.deepStrictEqual(s.abilityMods, { str: 4, dex: 2, con: 3, int: -1, wis: 3, cha: 0 });
  assert.deepStrictEqual(s.speeds, [{ type: 'land', value: 30 }]);
  assert.deepStrictEqual(s.strikes.map((k) => [k.name, k.attackType, k.bonus, k.damage[0].formula, k.damage[0].type]), [
    ['+1 Striking Bastard Sword', 'melee', 17, '2d8+4', 'slashing'],
    ['+1 Striking Dogslicer', 'melee', 17, '2d6+4', 'slashing'],
    ['+1 Striking Light Hammer', 'melee', 15, '2d6+4', 'bludgeoning']
  ]);
  assert.ok(s.strikes[1].traits.includes('agile') && s.strikes[2].traits.includes('thrown-20-ft'), 'weapon traits, which the JSON export lacks');
  assert.deepStrictEqual(s.strikes.map((k) => k.id), ['s0', 's1', 's2']);
  assert.strictEqual(s.pc, true);
  assert.strictEqual(s.source, 'Fighter 6 \u00b7 Pathbuilder 2e');
});

test('abilities keep their full text, action cost and which part of the card they belong to', () => {
  const ab = Object.fromEntries(convert().sheet.abilities.map((a) => [a.name, a]));
  assert.deepStrictEqual(Object.keys(ab), ['Shield Block', 'Reactive Strike', 'Slam Down', 'Shatter Defenses', 'Intimidating Strike', 'Double Slice', 'Battle Medicine', 'Wild Stride']);
  assert.deepStrictEqual([ab['Shield Block'].actionType, ab['Shield Block'].actions, ab['Shield Block'].category], ['reaction', null, 'defensive']);
  assert.strictEqual(ab['Reactive Strike'].actionType, 'reaction');
  assert.deepStrictEqual([ab['Slam Down'].actionType, ab['Slam Down'].actions, ab['Slam Down'].category], ['action', 2, 'offensive']);
  assert.strictEqual(ab['Shatter Defenses'].actions, 1);
  assert.strictEqual(ab['Wild Stride'].actions, 2);
  assert.deepStrictEqual(ab['Intimidating Strike'].traits, ['emotion', 'fear', 'mental']);
  assert.deepStrictEqual(ab['Slam Down'].traits, ['flourish']);
  assert.deepStrictEqual(ab['Double Slice'].traits, []);
  assert.match(ab['Shield Block'].text, /^Trigger While you have your shield raised[\s\S]*possibly breaking or destroying the shield\.$/);
  assert.match(ab['Slam Down'].text, /^Prerequisites trained in Athletics You make an attack[\s\S]*until after you've made both of them\.$/, 'wrapped lines are joined');
  assert.match(ab['Battle Medicine'].text, /Requirements You're holding or wearing a healer's toolkit\./, 'a line that starts with a label continues the entry');
  assert.match(ab['Double Slice'].text, /counts as two attacks when calculating your multiple attack penalty\.$/, 'across the page break too');
});

test('spells, and what the PDF lists without rules, come out too', () => {
  const casters = convert({ lookupSpell: (n) => (n === 'Rousing Splash' ? { name: n, text: 'A splash.', range: '30 feet' } : null) }).sheet.spellcasting;
  assert.strictEqual(casters.length, 1);
  assert.deepStrictEqual([casters[0].name, casters[0].tradition, casters[0].type, casters[0].dc, casters[0].attack], ['Primal Innate Spells', 'primal', 'innate', 18, 8]);
  const sp = casters[0].spells[0];
  assert.deepStrictEqual([sp.name, sp.rank, sp.cantrip, sp.castRank, sp.text, sp.range], ['Rousing Splash', 0, true, 3, 'A splash.', '30 feet']);
  const d = convert().sheet.description;
  assert.match(d, /^Fighter 6, Large\./);
  assert.match(d, /Items: \+1 Half Plate\./);
  assert.match(d, /Defenses: Bravery\./);
  assert.match(d, /Additional Feats: Assurance, Awakened Magic[\s\S]*Tooth And Claw\./);
  assert.match(d, /Additional Specials: 1st ABP Skill \+1 \(Athletics\)[\s\S]*Imprecise Scent\./);
  assert.match(d, /Imported from a Pathbuilder 2e PDF\.$/);
});

test('other stat blocks read too: resistances, ranged strikes with extra damage, spell ranks and uses, focus spells', () => {
  const r = PB.convertStatBlock([
    L('*Mage Two', '*Wizard 9'), L('*Small', '*Uncommon', '*Gnome', '*Humanoid'),
    L('*Perception', ' +15; Darkvision, Scent (imprecise) 30 feet'), L('*Languages', ' Common, Gnomish'),
    L('*Skills', ' Arcana +17, Underworld Lore +12'), L('*Str', ' +0, ', '*Dex', ' +3, ', '*Con', ' +2, ', '*Int', ' +5, ', '*Wis', ' +1, ', '*Cha', ' +0'),
    L('*AC', ' 28; ', '*Fort', ' +14, ', '*Ref', ' +17, ', '*Will', ' +20; +1 status to all saves vs. magic'),
    L('*HP', ' 90; ', '*Resistances', ' fire 5, cold 10 (except magical); ', '*Immunities', ' paralyzed'),
    L('*Aegis', ' ', '#1', ' (Abjuration) A ward.'), L('*Speed', ' 25 feet, fly 30 feet'),
    L('*Ranged', ' +2 Longbow +24 (Deadly d10, Range Increment 100 ft.), ', '*Damage', ' 3d8+6 P plus 1d6 fire'),
    L('*Quick Cast', ' ', '#3', ' (Concentrate) Cast three spells.'),
    L('*Arcane Prepared Spells', ' DC 33, attack +25; ', '*5th', ' Wall of Ice (x2), Fireball; ', '*Cantrips', ' (5th) Shield, Light'),
    L('*Focus Spells', ' DC 33, attack +25, 2 Focus Points; ', '*3rd', ' Force Bolt')
  ]);
  assert.strictEqual(r.error, undefined);
  const s = r.sheet;
  assert.deepStrictEqual([s.size, s.rarity, s.traits], ['Small', 'uncommon', ['gnome', 'humanoid']]);
  assert.deepStrictEqual(s.perception.senses, ['darkvision', 'scent-imprecise-30-feet']);
  assert.deepStrictEqual(s.skills, { arcana: 17, 'underworld lore': 12 });
  assert.deepStrictEqual(r.stats.resistances, [{ type: 'fire', value: 5 }, { type: 'cold', value: 10 }]);
  assert.deepStrictEqual(s.resistances[1].exceptions, ['magical']);
  assert.deepStrictEqual(s.immunities, ['paralyzed']);
  assert.deepStrictEqual(s.speeds, [{ type: 'land', value: 25 }, { type: 'fly', value: 30 }]);
  assert.deepStrictEqual(s.strikes[0].damage, [{ formula: '3d8+6', type: 'piercing' }, { formula: '1d6', type: 'fire' }]);
  assert.strictEqual(s.strikes[0].attackType, 'ranged');
  assert.deepStrictEqual(s.strikes[0].traits, ['deadly-d10', 'range-increment-100-ft']);
  assert.deepStrictEqual(s.abilities.map((a) => [a.name, a.actionType, a.actions, a.category]), [['Aegis', 'action', 1, 'defensive'], ['Quick Cast', 'action', 3, 'offensive']]);
  assert.match(s.description, /Defenses: \+1 status to all saves vs\. magic\./);
  const [prep, focus] = s.spellcasting;
  assert.deepStrictEqual([prep.tradition, prep.type, prep.dc, prep.attack], ['arcane', 'prepared', 33, 25]);
  assert.deepStrictEqual(prep.spells.map((x) => [x.name, x.rank, x.cantrip, x.castRank, x.uses]), [['Wall of Ice', 5, false, 5, 2], ['Fireball', 5, false, 5, null], ['Shield', 0, true, 5, null], ['Light', 0, true, 5, null]]);
  assert.deepStrictEqual([focus.type, focus.tradition, focus.spells[0].name, focus.spells[0].rank], ['focus', '', 'Force Bolt', 3]);
});

test('anything that is not a Pathbuilder stat block is refused politely, and odd data cannot break the reader', () => {
  const nope = /does not look like a Pathbuilder 2e stat block/;
  for (const bad of [null, undefined, 'text', 5, {}, [], [L('just'), L('some'), L('text')], [L('*Name', '*Fighter 1'), L('*Medium'), L('*AC', ' nonsense'), L('*HP', ' 10')]]) {
    assert.match(PB.convertStatBlock(bad).error, nope);
  }
  assert.match(PB.convertStatBlock([...HEAD.slice(0, 3)]).error, nope, 'no AC or HP');
  assert.strictEqual(PB.convertStatBlock([...HEAD]).error, undefined, 'the smallest valid block');
  const junky = [null, {}, { items: null }, { items: [null, 5, { type: 'text' }, { type: 'text', text: 7 }, { type: 'icon' }] }, ...HEAD];
  assert.doesNotThrow(() => PB.convertStatBlock(junky));
  const min = PB.convertStatBlock([...HEAD]);
  assert.deepStrictEqual([min.name, min.level, min.sheet.size, min.sheet.speeds, min.sheet.ac], ['Test PC', 5, 'Medium', [{ type: 'land', value: 25 }], 20]);
  assert.deepStrictEqual(PB.convertStatBlock([...HEAD.slice(0, 5)]).sheet.speeds, [{ type: 'land', value: 25 }], 'no speed line: the usual 25');
  assert.strictEqual(PB.ensureSheet(min.sheet).name, 'Test PC');
});

test('a PDF printed with browser headers and footers, single-stream pages and plain trait chips', () => {
  const hl = extractLines(fs.readFileSync(path.join(__dirname, 'fixtures', 'ranger15-pathbuilder2e.pdf')));
  assert.ok(hl.length > 100, 'the page text is found when /Contents is one stream reference');
  assert.ok(!hl.some((l) => /pathbuilder2e\.com|^\d+\/\d+\/\d+,/.test(text(l))), 'the date header and address footer are dropped');
  const r = PB.convertStatBlock(hl);
  assert.strictEqual(r.error, undefined);
  assert.strictEqual(r.name, test.nameOf('ranger15'));
  assert.strictEqual(r.level, 15);
  assert.strictEqual(r.sheet.size, 'Small');
  assert.deepStrictEqual(r.sheet.traits, ['gnome', 'sensate-gnome', 'humanoid'], 'the alignment chip is not a trait');
  assert.strictEqual(r.sheet.ac, 36);
  assert.strictEqual(r.sheet.hp, 218);
  assert.ok(!r.sheet.abilities.some((a) => /^(2nd|Focus Spells)$/.test(a.name)), 'wrapped spell lists and focus spells are not abilities');
  const innate = r.sheet.spellcasting.find((s) => s.spells.some((x) => x.name === 'Teleport'));
  assert.deepStrictEqual(innate.spells.map((x) => x.name), ['Teleport', 'Rewinding Step', 'Invisibility Curtain', 'Time Pocket', "Loose Time's Arrow", 'Pocket Library', 'Guidance']);
  const focus = r.sheet.spellcasting.find((s) => s.type === 'focus');
  assert.deepStrictEqual(focus.spells.map((x) => x.name), ['Gravity Weapon']);
});

test('pdf: a PC with a shield ("AC 23 (24 with shield raised); Fort ...") is read, with the shield note, initiative note and precision damage', () => {
  const r = PB.convertStatBlock(extractLines(fs.readFileSync(path.join(__dirname, 'fixtures', 'gunslinger5-pathbuilder2e.pdf'))), {});
  assert.ok(!r.error, r.error);
  assert.strictEqual(r.name, test.nameOf('gunslinger5'));
  assert.strictEqual(r.level, 5);
  assert.deepStrictEqual({ ac: r.stats.ac, fort: r.stats.fort, ref: r.stats.ref, will: r.stats.will, hp: r.stats.hpMax }, { ac: 23, fort: 12, ref: 13, will: 10, hp: 65 });
  assert.strictEqual(r.sheet.acDetails, '24 with shield raised', 'the bracket after AC becomes the AC note');
  assert.strictEqual(r.sheet.size, 'Large');
  assert.deepStrictEqual(r.sheet.perception, { mod: 10, senses: ['darkvision'] }, '"(+2 initiative)" is not a sense');
  assert.match(r.sheet.description, /Perception: \+2 initiative\./, 'it is kept as a note');
  const st = (n) => r.sheet.strikes.find((s) => s.name === n);
  assert.deepStrictEqual(st('Solar Shellflower').damage, [{ formula: '2d6', type: 'piercing' }, { formula: '1d4', type: 'piercing', precision: true }], '"2d6 P +1d4 precision": the letter is the type, precision dice are the same type');
  assert.deepStrictEqual(st('+1 Striking Crossbow').damage, [{ formula: '2d8+2', type: 'piercing' }], 'flat precision joins the dice');
  assert.deepStrictEqual(st('Explosive Shotgun - Melee').damage, [{ formula: '2d6', type: 'slashing' }]);
  assert.strictEqual(st('Explosive Shotgun - Melee').attackType, 'melee');
  assert.ok(st('Explosive Shotgun - Melee').traits.includes('uncommon'), 'a trait list that wraps onto the next line is read whole');
  assert.deepStrictEqual(st('+1 Striking Bomb').damage, [], '"Special Varies" has no dice to roll');
  for (const s of r.sheet.strikes) for (const d of s.damage) assert.ok(d.type.length > 1, s.name + ': no one-letter damage types');
  const reactions = r.sheet.abilities.filter((a) => a.actionType === 'reaction').map((a) => a.name);
  assert.ok(reactions.includes('Hit the Dirt!') && reactions.includes('Fake Out'));
  assert.strictEqual(r.sheet.spellcasting.length, 1);
});

test('a pet\'s stat block PDF reads like a character\'s, and is known for a pet by its minion trait', () => {
  const r = PB.convertStatBlock(extractLines(fs.readFileSync(path.join(__dirname, 'fixtures', 'bear-pet-pathbuilder2e.pdf'))));
  assert.deepStrictEqual([r.name, r.level, r.sheet.size, r.sheet.traits], [test.nameOf('bear-pet'), 6, 'Medium', ['minion', 'animal']]);
  assert.deepStrictEqual(r.stats, { ac: 24, fort: 13, ref: 13, will: 12, hpMax: 62, resistances: [] });
  assert.deepStrictEqual(r.sheet.skills, { acrobatics: 8, athletics: 9, intimidation: 10, stealth: 8, survival: 10 });
  assert.deepStrictEqual(r.sheet.strikes.map((s) => [s.name, s.bonus, s.traits, s.damage]), [
    ['Jaws', 12, [], [{ formula: '2d8+4', type: 'piercing' }]],
    ['Claw', 12, ['agile'], [{ formula: '2d6+4', type: 'slashing' }]]
  ], 'the traits repeated in the name come off it');
  assert.strictEqual(r.sheet.abilities[0].name, 'Support Benefit');
  assert.strictEqual(PB.isPetSheet(r.sheet), true);
  assert.strictEqual(PB.isPetSheet(convert().sheet), false);
});
