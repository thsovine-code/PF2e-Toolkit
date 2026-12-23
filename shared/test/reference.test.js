const test = require('./private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const RF = require('../src/reference');
const PB = require('../src/pathbuilder');
const { normalizeReference, normalizeLanguage, normalizeCreature, cleanText, REFERENCE_LISTS } = require('../src/importer');
const { readFolder } = require('../scripts/foundry-files');
const { importFolders } = require('../src/import-folder');
const root = path.join(__dirname, '..');
const list = (name) => JSON.parse(fs.readFileSync(path.join(root, 'data', 'reference', name + '.json'), 'utf8'));
const gear = RF.library(list('gear'));

test('reference data: every list is there, trimmed, and reads as plain text', () => {
  const least = { feats: 5000, features: 900, heritages: 300, gear: 5000, actions: 1000, hazards: 1000, conditions: 43, traits: 400, glossary: 50 };
  assert.deepStrictEqual(Object.keys(least).sort(), REFERENCE_LISTS.slice().sort());
  let size = 0;
  for (const [name, n] of Object.entries(least)) {
    const records = list(name), text = JSON.stringify(records);
    size += text.length;
    assert.ok(records.length >= n, name + ' has ' + records.length);
    assert.ok(records.every((r) => r.name && !('_id' in r) && !('img' in r) && !('rules' in r)), name + ' has none of Foundry\'s own fields');
    const left = text.match(/@(?!(?:actor|item)\.level\b)\w+[[.].{0,30}|\[\[\/.{0,30}|<\/?(?:p|strong|em|ul|li|hr|span)\b|&[a-z]+;/);
    assert.ok(!left, name + ' has markup left in it: ' + (left && left[0]));
  }
  assert.ok(size < 16e6, 'about 14 MB in all, not ' + size);
});

// The GM Aid's test of its installer file list and main.js reference reader stays in the GM Aid: it checks that app's packaging.

test('reference files: what the app uses is kept, and what it does not is left out', () => {
  const desc = (value) => ({ value });
  const weapon = normalizeReference({ type: 'weapon', name: 'Axe Musket', img: 'x.webp', system: { traits: { value: ['combination'], rarity: 'uncommon' }, level: { value: 1 }, price: { value: { gp: 10 } }, bulk: { value: 2 }, usage: { value: 'held-in-two-hands' }, damage: { dice: 1, die: 'd6', damageType: 'piercing' }, range: 50, hp: { max: 0 }, rules: [{ key: 'x' }], meleeUsage: { damage: { die: 'd8', type: 'slashing' }, group: 'axe', traits: ['sweep'] }, publication: { title: 'Guns', remaster: true }, description: desc('<p>A gun.</p>') } });
  assert.deepStrictEqual(weapon, { list: 'gear', record: { name: 'Axe Musket', traits: ['combination'], rarity: 'uncommon', source: 'Guns', remaster: true, kind: 'weapon', level: 1, price: '10 gp', bulk: 2, usage: 'held in two hands', damage: { formula: '1d6', type: 'piercing' }, range: 50, melee: { damage: { formula: '1d8', type: 'slashing' }, group: 'axe', traits: ['sweep'] }, text: 'A gun.' } });
  const feat = normalizeReference({ type: 'feat', name: 'Tamper', system: { category: 'class', level: { value: 1 }, actionType: { value: 'action' }, actions: { value: 1 }, prerequisites: { value: [{ value: 'trained in Crafting' }] }, traits: { value: ['inventor'], rarity: 'common' }, description: desc('<p>It deals (@actor.level)d6 @item.flags.pf2e.rulesSelections.damage damage.</p>') } });
  assert.deepStrictEqual(feat, { list: 'feats', record: { name: 'Tamper', traits: ['inventor'], level: 1, category: 'class', actionType: 'action', actions: 1, prerequisites: ['trained in Crafting'], text: 'It deals (@actor.level)d6 chosen-type damage.' } });
  const listOf = (type, category) => { const r = normalizeReference({ type, name: 'X', system: { category, description: desc('<p>X.</p>') } }); return r && r.list; };
  assert.deepStrictEqual([listOf('feat', 'classfeature'), listOf('feat', 'ancestryfeature'), listOf('feat', 'skill'), listOf('action'), listOf('condition'), listOf('heritage')], ['features', 'features', 'feats', 'actions', 'conditions', 'heritages']);
  for (const type of ['effect', 'npc', 'spell', 'character', 'army', 'campaignFeature', 'script']) assert.strictEqual(listOf(type), null, type);
  assert.strictEqual(listOf('feat', 'pfsboon'), null, 'organised play boons');
  for (const junk of [null, {}, { name: 'X' }, { type: 'feat', system: {} }]) assert.strictEqual(normalizeReference(junk), null);
  const say = (value) => normalizeReference({ type: 'action', name: 'X', system: { description: desc(value) } }).record.text;
  assert.strictEqual(say('You deal @Damage[(ternary(gte(@actor.skills.religion.rank,4),6,2))d6[spirit]] damage.'), 'You deal 2d6 (6d6 if legendary) spirit damage.');
  assert.strictEqual(cleanText('regains [[/r 4d8[healing] #Treat Wounds]] Hit Points'), 'regains 4d8 healing Hit Points');
});

test('reference data: a hazard keeps its numbers, strikes and actions', () => {
  const hazards = RF.library(list('hazards')), darts = RF.find(hazards, 'Poisoned Dart Gallery'), orb = RF.find(hazards, 'Armageddon Orb');
  assert.deepStrictEqual([darts.level, darts.complex, darts.stealth, darts.ac, darts.hp, darts.hardness, darts.saves], [8, true, 16, 27, 56, 14, { fortitude: 13, reflex: 17 }]);
  assert.ok(darts.strikes.length && darts.strikes[0].damage[0].formula && darts.abilities.length && darts.routine && darts.disable);
  assert.ok(!('hp' in orb) && !('ac' in orb), 'one with no body has no HP or AC');
});

test('gear is found by name, the remastered one first', () => {
  assert.strictEqual(RF.find(gear, 'dagger').name, 'Dagger');
  assert.strictEqual(RF.find(gear, 'Acid Flask (Greater)').name, 'Acid Flask (Greater)', 'a grade is an item of its own');
  assert.strictEqual(RF.find(gear, 'Longsword (Main Hand)').name, 'Longsword', 'a note is not');
  for (const n of ['', null, 'Homebrew Blade', 'constructor']) assert.strictEqual(RF.find(gear, n), null);
  assert.strictEqual(RF.find(null, 'Dagger'), null);
  assert.strictEqual(RF.library('junk').size, 0);
});

test('weapons: traits and reach by name, fists, and the two halves of a combination weapon', () => {
  assert.deepStrictEqual(RF.weaponOf(gear, 'Dagger'), { traits: ['agile', 'finesse', 'thrown-10', 'versatile-s'], ranged: false });
  assert.strictEqual(RF.weaponOf(gear, 'Javelin').ranged, true);
  assert.deepStrictEqual(RF.weaponOf(null, 'Fist'), { traits: ['agile', 'finesse', 'nonlethal', 'unarmed'], ranged: false });
  assert.deepStrictEqual(RF.weaponOf(gear, 'Axe Musket - Melee'), { traits: ['critical-fusion', 'forceful', 'sweep'], ranged: false });
  assert.deepStrictEqual(RF.weaponOf(gear, 'Axe Musket - Ranged'), { traits: ['combination', 'concussive', 'fatal-d10'], ranged: true });
  assert.strictEqual(RF.weaponOf(gear, 'Full Plate'), null, 'gear that is not a weapon');
});

test('a Pathbuilder JSON\'s strikes get their weapon traits; a PDF\'s keep the ones it printed', () => {
  const sheet = PB.convertBuild(PB.findBuilds(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fighter15-pathbuilder2e.json'), 'utf8')))[0]).sheet;
  assert.ok(PB.isJsonSheet(sheet));
  assert.ok(!PB.isJsonSheet({ name: 'X', description: 'Imported from a Pathbuilder 2e PDF.' }) && !PB.isJsonSheet(null));
  const before = JSON.stringify(sheet.strikes), out = RF.pcStrikes(gear, sheet.strikes, true), by = (n) => out.find((s) => s.name === n);
  assert.deepStrictEqual(by('Guisarme').traits, ['reach', 'trip', 'fearsome-greater', 'grievous', 'cold-iron-low-grade'], 'with its runes and material after');
  assert.ok(by('Dagger').traits.includes('agile') && by('Fist').traits.includes('agile'));
  assert.strictEqual(by('Phalanx Piercer').attackType, 'ranged', 'its name alone does not say so');
  assert.strictEqual(JSON.stringify(sheet.strikes), before, 'the saved sheet is not changed');
  const pdf = { name: '+1 Striking Dagger', attackType: 'melee', traits: ['magical'], damage: [{ formula: '2d4', type: 'piercing' }] };
  assert.deepStrictEqual(RF.pcStrikes(gear, [pdf], false), [pdf]);
  assert.deepStrictEqual(RF.pcStrikes(null, [{ name: 'Dagger' }], true), [{ name: 'Dagger', traits: [] }], 'no gear list: as it came');
  assert.deepStrictEqual(RF.pcStrikes(gear, undefined, true), []);
});

test('deadly adds two dice with a greater striking rune and three with a major one', () => {
  const deadly = (name, formula, json) => RF.pcStrikes(gear, [{ name, traits: ['deadly-d10'], damage: [{ formula, type: 'piercing' }] }], json)[0].traits[0];
  assert.strictEqual(deadly('+2 Striking (Greater) Composite Longbow', '3d8+8', false), 'deadly-2d10');
  assert.strictEqual(deadly('+3 Major Striking Longbow', '4d8', false), 'deadly-3d10');
  assert.strictEqual(deadly('+1 Striking Longbow', '2d8', false), 'deadly-d10');
  assert.strictEqual(deadly('Homebrew Bow', '4d8', false), 'deadly-d10', 'a PDF\'s dice alone do not say why there are that many');
  assert.deepStrictEqual(['1d8', '2d8', '3d8+8', '4d8'].map((x) => deadly('Longbow', x, true)), ['deadly-d10', 'deadly-d10', 'deadly-2d10', 'deadly-3d10']);
});

/* ---------- the rules lookup ---------- */
const lists = Object.fromEntries(REFERENCE_LISTS.map((k) => [k, list(k)]));
lists.spells = JSON.parse(fs.readFileSync(path.join(root, 'data', 'spells.json'), 'utf8'));
const index = RF.lookupIndex(lists);
const first = (q) => { const h = RF.lookup(index, q)[0]; return h ? [h.kind, h.r.name, h.was] : null; };

test('lookup: the rule itself comes first, then names that start with the words, then the rest', () => {
  for (const [q, kind, name] of [['grapple', 'actions', 'Grapple'], ['FRIGHTENED', 'conditions', 'Frightened'], ['treat wounds', 'actions', 'Treat Wounds'], ['fireball', 'spells', 'Fireball'], ['hidden pit', 'hazards', 'Hidden Pit'], ['dagger', 'gear', 'Dagger'], ['raise a sh', 'actions', 'Raise a Shield'], ['trip', 'actions', 'Trip'], ['hide', 'actions', 'Hide']]) assert.deepStrictEqual(first(q), [kind, name, ''], q);
  assert.strictEqual(RF.lookup(index, '  '), null, 'nothing typed');
  assert.deepStrictEqual(RF.lookup(index, 'qqqq zz'), []);
});

test('lookup: names from before the Remaster find what the thing is called now', () => {
  assert.deepStrictEqual(first('flat-footed'), ['conditions', 'Off-Guard', 'Flat-Footed']);
  assert.deepStrictEqual(first('magic missile'), ['spells', 'Force Barrage', 'Magic Missile']);
  assert.ok(RF.lookup(index, 'attack of opportunity').slice(0, 3).some((h) => h.r.name === 'Reactive Strike' && h.was === 'Attack Of Opportunity'), 'next to the monsters\' old one');
});

test('lookup: traits, kinds and levels narrow it, and a number means that level only', () => {
  const feats = RF.lookup(index, 'fighter feat 4');
  assert.ok(feats.length > 5 && feats.every((h) => h.kind === 'feats' && (h.r.level === 4 && (h.r.traits.includes('fighter') || /Fighter/.test(h.r.name)))));
  assert.ok(RF.lookup(index, 'martial sword').some((h) => h.r.name === 'Bastard Sword'));
  assert.ok(RF.lookup(index, 'complex hazard 8').some((h) => h.r.name === 'Poisoned Dart Gallery'));
});

test('lookup: standard monster abilities and traits have their text; one that only points at a glossary is left out', () => {
  for (const k of REFERENCE_LISTS) assert.ok(!lists[k].some((r) => /Standard ability:/.test(r.text || '')), k);
  assert.match(RF.lookup(index, 'grab')[0].r.text, /attempts to grapple the creature/);
  assert.deepStrictEqual([first('agile'), first('deadly')], [['traits', 'Agile', ''], ['traits', 'Deadly', '']]);
  assert.ok(!lists.traits.some((r) => r.name === 'Cyborg'), 'not Starfinder\'s');
  assert.strictEqual(RF.lookupIndex({ actions: [{ name: 'X', text: '(Standard ability: X - see the Monster Abilities glossary.)' }] }).length, 0);
  assert.deepStrictEqual(['deadly-d10', 'deadly-3d10', 'versatile-s', 'range-increment-120', 'awakened-animal', 'Free-Hand'].map(RF.traitKey), ['deadly', 'deadly', 'versatile', 'rangeincrement', 'awakenedanimal', 'freehand']);
});

test('standard abilities: every note the bundled creatures have is in the glossary', () => {
  const glossary = RF.library(list('glossary'));
  let n = 0;
  for (const c of JSON.parse(fs.readFileSync(path.join(root, 'data', 'creatures.json'), 'utf8'))) for (const a of c.abilities) if (/Standard ability:/.test(a.text)) { n++; assert.ok(RF.standardRules(glossary, a.text), c.name + ': ' + a.name); }
  assert.ok(n > 50);
  assert.strictEqual(RF.standardRules(glossary, 'It bites.'), '');
  assert.strictEqual(RF.standardRules(null, '(Standard ability: Grab - see the Monster Abilities glossary.)'), '');
});

test('hazards: every one makes a sheet the app can show, under an id of its own that does not change', () => {
  const ids = new Set();
  for (const r of lists.hazards) {
    const c = RF.hazardSheet(r);
    assert.ok(!ids.has(c.id), c.id); ids.add(c.id);
    assert.ok(RF.isHazardId(c.id) && c.hp > 0 && c.noHp === !r.hp && Number.isFinite(c.level), c.name);
    for (const s of c.strikes) assert.ok(['melee', 'ranged', ''].includes(s.attackType) && Number.isFinite(s.bonus), c.name);
  }
  const darts = RF.hazardSheet(lists.hazards.find((r) => r.name === 'Poisoned Dart Gallery'));
  assert.deepStrictEqual([darts.id, darts.skills, darts.abilities.slice(0, 2).map((a) => a.name), darts.abilities.at(-1).name], ['hazard:poisoned-dart-gallery~pathfinder-gm-core', { stealth: 16 }, ['Disable', 'Routine'], 'Reset']);
  assert.strictEqual(RF.missingHazard('hazard:old-trap~some-book').name, 'Old Trap');
});

/* ---------- newer Foundry files ---------- */
const strike = (name, traits, more) => ({ type: 'melee', name, system: Object.assign({ traits: { value: traits }, bonus: { value: 5 }, damageRolls: {} }, more) });
test('newer Foundry files: a strike\'s range is a field of its own, and melee or ranged is told from what it is', () => {
  const made = (items) => normalizeCreature({ name: 'X', items, system: { saves: { fortitude: {}, reflex: {}, will: {} } } }, 'x').strikes.map((s) => [s.attackType, s.traits.join()]);
  assert.deepStrictEqual(made([
    strike('Crossbow', ['reload-1'], { range: { increment: 120, max: null } }), strike('Eye Beam', [], { range: { increment: null, max: 30 } }), strike('Jaws', ['reach-10'], { range: null }),
    strike('Dagger', ['agile', 'thrown-10'], { range: null }), strike('Dagger', ['agile', 'thrown-10'], { range: null }), strike('Javelin', ['thrown-30']), strike('Knife', ['finesse', 'thrown-10']), strike('Acid Flask', ['bomb'])
  ]), [['ranged', 'range-increment-120,reload-1'], ['ranged', 'range-30'], ['melee', 'reach-10'], ['melee', 'agile,thrown-10'], ['ranged', 'agile,thrown-10'], ['ranged', 'thrown-30'], ['melee', 'finesse,thrown-10'], ['ranged', 'bomb']]);
  assert.deepStrictEqual(made([strike('Dagger', ['thrown-10'], { weaponType: { value: 'melee' } }), strike('Bow', [], { weaponType: { value: 'ranged' } })]).map((s) => s[0]), ['melee', 'ranged'], 'older files say it');
  assert.strictEqual(normalizeReference({ type: 'ammo', name: 'Arrows', system: {} }).list, 'gear');
});

test('newer Foundry files: texts that point at another text say it themselves, and Starfinder is left alone', () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'packs-'));
  try {
    const put = (p, o) => { fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true }); fs.writeFileSync(path.join(dir, p), JSON.stringify(o)); };
    const npc = (name) => ({ type: 'npc', name, items: [], system: { saves: { fortitude: {}, reflex: {}, will: {} } } });
    put('en.json', { PF2E: { TraitAgile: 'Agile', TraitDescriptionAgile: 'Light.', NPC: { Abilities: { Glossary: { ImprovedGrab: '<p>Holds "on".</p>' } } } } });
    put('pf2e/a.json', { _id: 'aaa', type: 'action', name: 'Roar', system: { description: { value: '<p>Loud.</p>' } } });
    put('pf2e/b.json', { _id: 'bbb', type: 'feat', name: 'Roarer', system: { description: { value: '<p>You Roar.</p>@Embed[Compendium.pf2e.actionspf2e.Item.aaa inline] @Localize[PF2E.NPC.Abilities.Glossary.ImprovedGrab]@Localize[PF2E.Nowhere]' } } });
    put('pf2e/c.json', npc('Ogre')); put('sf2e/d.json', npc('Robot'));
    const { files, en } = readFolder(path.join(dir, 'pf2e'), (file, err) => { throw err; });
    const text = normalizeReference(files.find((x) => x.raw.name === 'Roarer').raw).record.text;
    assert.deepStrictEqual(text.split(/\s*\n+\s*/), ['You Roar.', 'Loud.', 'Holds "on".']);
    assert.deepStrictEqual(normalizeLanguage(en), { traits: [{ name: 'Agile', text: 'Light.' }], glossary: [{ name: 'Improved Grab', text: 'Holds "on".' }] });
    assert.deepStrictEqual(importFolders([dir]).creatures.map((c) => c.name), ['Ogre']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('lookup: an entry has its kind, facts and text, with numbers that grow worked out at the party\'s level', () => {
  const get = (kind, name, level) => RF.details(kind, lists[kind].find((r) => r.name === name), level);
  const fact = (d, label) => (d.facts.find((x) => x.label === label) || {}).value;
  const odor = get('feats', 'Emit Defensive Odor', 6);
  assert.deepStrictEqual([odor.line, odor.atLevel, /takes 4d6 poison/.test(odor.sections[0].text)], ['Ancestry feat 1', 6, true]);
  assert.match(get('feats', 'Emit Defensive Odor', 1).sections[0].text, /takes 2d6 poison/);
  const ball = get('spells', 'Fireball', 6);
  assert.deepStrictEqual([ball.line, fact(ball, 'Cast'), fact(ball, 'Range'), fact(ball, 'Area'), fact(ball, 'Save'), fact(ball, 'Damage'), ball.atLevel], ['Spell 3', '2 actions', '500 feet', '20-foot burst', 'basic Reflex', '6d6 fire', 0]);
  const pit = get('hazards', 'Hidden Pit'), darts = get('hazards', 'Poisoned Dart Gallery');
  assert.strictEqual(fact(pit, 'Stealth'), 'DC 18 (or 0 if the trapdoor is disabled or broken)', 'a simple hazard only has the DC to notice it');
  assert.match(fact(darts, 'Stealth'), /^\+16 \(DC 26\)/, 'a complex one rolls it for initiative');
  assert.strictEqual(fact(pit, 'HP'), '12 (broken at 6)');
  assert.ok(darts.sections.some((s) => s.title === 'Disable') && darts.sections.some((s) => /Damage \d+d\d+/.test(s.text)));
  assert.deepStrictEqual([fact(get('gear', 'Dagger'), 'Bulk'), fact(get('gear', 'Dagger'), 'Damage'), fact(get('gear', 'Full Plate'), 'AC bonus')], ['L', '1d4 piercing', '+6']);
  for (const e of index) for (const level of [1, 15]) {
    const d = RF.details(e.kind, e.r, level), text = JSON.stringify([d.line, d.facts, d.sections.map((s) => s.text)]);
    assert.ok(!/@\w+[.[]|undefined|NaN/.test(text), d.name + ' at level ' + level);
  }
});

test('lookup: the conditions a rule names can be read on to', () => {
  const grapple = RF.details('actions', lists.actions.find((r) => r.name === 'Grapple'), 1);
  assert.deepStrictEqual(RF.conditionsIn(grapple.sections, lists.conditions, 'Grapple'), ['Grabbed', 'Prone', 'Restrained']);
  assert.deepStrictEqual(RF.conditionsIn([{ text: 'It is hidden in a broken box. Prone.' }], lists.conditions, 'Prone'), [], 'plain words, and itself');
});
