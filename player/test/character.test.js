const test = require('../../shared/test/private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const C = require('../src/character');
const { getLibs, character, opt } = require('./helpers');

test('rules text: trigger, requirements and frequency come off the front, and "Effect" is dropped', () => {
  assert.deepStrictEqual(C.splitText('Requirements You are wielding a shield.\n\nYou position your shield.'),
    { trigger: '', requirements: 'You are wielding a shield', frequency: '', prerequisites: '', cost: '', text: 'You position your shield.' });
  const s = C.splitText('Frequency once per 10 minutes\n\nEffect You rally.');
  assert.strictEqual(s.frequency, 'once per 10 minutes');
  assert.strictEqual(s.text, 'You rally.');
  const both = C.splitText('Frequency once per day; Trigger You are hit.\n\nYou shrug it off.');
  assert.deepStrictEqual([both.frequency, both.trigger, both.text], ['once per day', 'You are hit', 'You shrug it off.'], 'two heads on one line');
  assert.strictEqual(C.splitText('Plain text only.').text, 'Plain text only.');
});

test('"You gain the X action" and "the X general feat" are read as what a feature hands out', () => {
  assert.deepStrictEqual(C.granted('You gain the Rage action, which lets you fly into a frenzy.'), ['Rage']);
  assert.deepStrictEqual(C.granted('Ever watchful. You gain the Reactive Strike reaction.'), ['Reactive Strike']);
  assert.deepStrictEqual(C.granted('You gain the Shield Block general feat, a reaction.'), ['Shield Block']);
  assert.deepStrictEqual(C.granted('You gain an elegant finishing attack. You gain the Confident Finisher action.'), ['Confident Finisher']);
  assert.deepStrictEqual(C.granted('You gain a +1 bonus.'), []);
});

test('every basic action in core-actions.json is found in the shared actions list', () => {
  const libs = getLibs();
  const missing = Object.keys(libs.core).filter((n) => n.charAt(0) !== '_' && !require('../../shared/src/reference').find(libs.actions, n));
  assert.deepStrictEqual(missing, []);
});

test('a fighter export: numbers from the shared converter, one Strike per weapon, feats sorted by what they do', () => {
  const ch = character('fighter');
  assert.strictEqual(ch.name, test.nameOf('fighter15'));
  assert.strictEqual(ch.level, 15);
  assert.strictEqual(ch.className, 'Fighter');
  assert.strictEqual(ch.sheet.ac, 36);
  const strikes = ch.options.filter((o) => o.group === 'strike');
  assert.deepStrictEqual(strikes.map((s) => s.name), ['Guisarme', 'Fist', 'Dagger', 'Phalanx Piercer', 'Composite Longbow', 'Holy Water']);
  assert.ok(strikes.every((s) => s.traits.includes('attack') && s.cost === 1));
  assert.strictEqual(opt(ch, 'Dagger').strike.agile, true, 'traits come from the gear list');
  assert.strictEqual(opt(ch, 'Sudden Charge').cost, 2);
  assert.ok(opt(ch, 'Sudden Charge').traits.includes('flourish'));
  assert.strictEqual(opt(ch, 'Brutish Shove').requirements, 'You are wielding a two-handed melee weapon');
  assert.strictEqual(opt(ch, 'Shield Block').group, 'reaction');
});

test('a class feature that hands out a reaction shows as that reaction, by its Remaster name', () => {
  const ch = character('fighter');
  const rs = opt(ch, 'Reactive Strike');
  assert.strictEqual(rs.cost, 'reaction', 'Pathbuilder says Attack of Opportunity');
  assert.strictEqual(rs.group, 'reaction');
  assert.match(rs.trigger, /within your reach/);
  assert.ok(!ch.options.some((o) => o.name === 'Attack of Opportunity'));
  assert.strictEqual(opt(ch, 'Vicious Swing').cost, 2, 'Power Attack is found by its new name');
  const sw = character('swashbuckler');
  assert.strictEqual(opt(sw, 'Opportune Riposte').cost, 'reaction');
  assert.ok(opt(sw, 'Confident Finisher').traits.includes('finisher'));
  assert.strictEqual(opt(sw, 'Panache').group, 'passive', 'a feature with rules of its own stays as a passive card');
});

test('basic actions: everyone has them, with the skill that rolls them and whether it needs training', () => {
  const ch = character('bard');
  const trip = opt(ch, 'Trip');
  assert.deepStrictEqual([trip.group, trip.skill, trip.cost, trip.core], ['offense', 'athletics', 1, true]);
  assert.ok(trip.traits.includes('attack'));
  assert.strictEqual(opt(ch, 'Treat Wounds').trainedOnly, true);
  assert.strictEqual(opt(ch, 'Stand').group, 'move');
  assert.ok(!ch.options.some((o) => o.name === 'Strike'), 'Strike is one card per weapon instead');
});

test('spells become cards with their cast time as the cost, and a choice of actions where the spell has one', () => {
  const ch = character('bard');
  const spells = ch.options.filter((o) => o.group === 'spell');
  const by = (n) => spells.find((s) => s.name === n);
  assert.strictEqual(by('Figment').cost, 2);
  assert.strictEqual(by('Message').cost, 1);
  assert.strictEqual(by('Counter Performance').cost, 'reaction');
  assert.match(by('Counter Performance').trigger, /saving throw/);
  assert.deepStrictEqual([by('Heal').cost, by('Heal').costs], [1, [1, 2, 3]]);
  assert.strictEqual(by('Daze').spell.dc, 21);
  assert.strictEqual(by('Daze').spell.ci, 0, 'which casting it is, for its slots');
  assert.deepStrictEqual(by('Daze').spell.damage, [{ formula: '2d6', type: 'mental' }], 'a cantrip at rank 3 has its heightened dice');
  assert.match(by('Courageous Anthem').source, /^Focus Spells/);
});

test('a shield is found in the armour list with its bonus from the gear list', () => {
  assert.deepStrictEqual(character('bard').shield, { name: 'Buckler', ac: 1, hardness: 3, hp: 6 });
  assert.strictEqual(character('fighter').shield, null);
});

test('skill bonuses: the sheet for trained skills, the ability modifier for untrained ones, the best for Recall Knowledge', () => {
  const ch = character('fighter');
  assert.strictEqual(C.skillBonus(ch, 'athletics'), 28);
  assert.strictEqual(C.skillBonus(ch, 'arcana'), 1, 'untrained: Int +1, no proficiency');
  assert.strictEqual(C.skillBonus(ch, 'perception'), 24);
  assert.strictEqual(C.isTrained(ch, 'arcana'), false);
  assert.deepStrictEqual(C.bestSkill(ch, ['arcana', 'nature']), { skill: 'nature', bonus: 18 }, 'trained Nature beats untrained Arcana');
});

test('reminders: a feat that names an action shows on its card, with the sentence that says how', () => {
  const rg = character('rogue');
  const rem = C.reminders(rg);
  const demo = rem[opt(rg, 'Demoralize').id];
  assert.deepStrictEqual(demo.map((r) => [r.kind, r.from]), [['feat', 'Intimidating Glare'], ['feat', 'Agonizing Rebuke'], ['related', 'You\'re Next']]);
  assert.strictEqual(demo[0].text, 'You can Demoralize with a mere glare.');
  assert.strictEqual(rem[opt(rg, 'Coerce').id][0].from, 'Quick Coercion');

  const sw = character('swashbuckler');
  const swr = C.reminders(sw);
  for (const n of ['Trip', 'Grapple', 'Shove', 'Reposition', 'Disarm']) assert.ok(swr[opt(sw, n).id].some((r) => r.from === 'Titan Wrestler'), n);
  assert.ok(!swr[opt(sw, 'Reactive Strike').id], '"You gain the Reactive Strike reaction" only hands it out');

  const ya = C.reminders(character('fighter'));
  const yo = (n) => ya[opt(character('fighter'), n).id] || [];
  assert.ok(!yo('Shove').some((r) => /Aggressive Block or Brutish Shove/.test(r.text)), 'a sentence about Brutish Shove is not about Shove');
  assert.ok(yo('Step').some((r) => r.from === 'Elf Step'), '"You Step 5 feet twice" names Step');
  assert.ok(!yo('Step').some((r) => r.from === 'Fey Influence'), '"Fleet Step" is another name');
  assert.ok(!Object.values(C.reminders(character('bard'))).flat().some((r) => r.from === 'Direct Follower'), 'naming eleven actions is about actions in general');
  assert.ok(!Object.values(C.reminders(character('ranger'))).flat().some((r) => r.from === 'Initiate Warden'), '"Magic Hide" is a spell, not Hide');
});

test('Assurance: its skill and value from the feat list, a reminder on every card of that skill', () => {
  const ya = character('fighter');
  assert.deepStrictEqual(Object.keys(ya.assurance), ['athletics']);
  assert.strictEqual(ya.assurance.athletics, 10 + ya.level + require('../../shared/test/fixtures/fighter15-pathbuilder2e.json').build.proficiencies.athletics);
  const rem = C.reminders(ya);
  const trip = rem[opt(ya, 'Trip').id].find((r) => r.kind === 'assurance');
  assert.match(trip.text, new RegExp('take ' + ya.assurance.athletics + ', with no other bonuses'));
  assert.ok(!(rem[opt(ya, 'Demoralize').id] || []).some((r) => r.kind === 'assurance'), 'not on another skill');
  assert.deepStrictEqual(character('swashbuckler').assurance, { medicine: character('swashbuckler').assurance.medicine });
  assert.deepStrictEqual(C.reminders(null), {});
});

test('what is not a Pathbuilder export is refused, and feats the data lacks are listed, not dropped', () => {
  assert.match(C.buildCharacter({ nope: 1 }, getLibs()).error, /Pathbuilder/);
  const names = character('fighter').unmatched.map((u) => u.name);
  assert.ok(names.includes('Knockdown'), names.join(', '));
});

test('skill ranks: the letter for each skill from the export (U, T, E, M, L), lores by their names', () => {
  const sw = character('swashbuckler');
  assert.deepStrictEqual([C.skillRank(sw, 'athletics'), C.skillRank(sw, 'deception'), C.skillRank(sw, 'arcana'), C.skillRank(sw, 'gladiatorial lore')], ['E', 'T', 'U', 'T']);
  assert.strictEqual(C.skillRank(sw, null), null);
});

test('saves that change a result: Juggernaut, Evasion and Bravery (against fear) for the fighter', () => {
  const ups = C.saveUpgrades(character('fighter'));
  const one = (stat) => ups[stat].map((u) => [u.from, u.fromDegree, u.toDegree, u.against]);
  assert.deepStrictEqual(one('fortitude'), [['Juggernaut', 'success', 'criticalSuccess', null]]);
  assert.deepStrictEqual(one('reflex'), [['Evasion', 'success', 'criticalSuccess', null]]);
  assert.deepStrictEqual(one('will'), [['Bravery', 'success', 'criticalSuccess', 'a fear effect']]);
  assert.deepStrictEqual(C.saveUpgrades(character('bard')), { fortitude: [], reflex: [], will: [] });
});

test('save sentences in their wordings; an eidolon\'s and a reaction\'s are not read', () => {
  const r = C.readSaveUpgrade;
  assert.deepStrictEqual(r('When you critically fail a Will save, you get a failure instead.'), { stats: ['will'], from: 'criticalFailure', to: 'failure', against: null, chosen: false });
  assert.strictEqual(r('When you succeed at a Will save, you get a critical success instead.').from, 'success');
  assert.strictEqual(r('When you roll a successful saving throw against a disease or poison, you get a critical success instead.').against, 'a disease or poison');
  const chosen = r('When you roll a success on the chosen saving throw, you get a critical success instead.');
  assert.deepStrictEqual([chosen.stats.length, chosen.chosen], [3, true]);
  assert.strictEqual(r('When your eidolon rolls a success on a Will save, it gets a critical success instead.'), null);
  assert.strictEqual(r('You get a critical success on the triggering saving throw, and that creature is Off-Guard to you.'), null);
  assert.strictEqual(r('When you roll a success on an Athletics check, you get a critical success instead.'), null, 'not a save');
});


/* ---------- Class features the file doesn't name ---------- */
const path = require('path');
const { ROOT } = require('./helpers');
const PDFT = require('../../shared/src/pdf-text');
const fsx = require('fs');
const pdfOf = (n) => C.characterFromPdf(PDFT.extractLines(fsx.readFileSync(path.join(ROOT, 'shared', 'test', 'fixtures', n + '-pathbuilder2e.pdf'))), getLibs());
const names = (ch) => ch.options.concat(ch.passives).map((o) => o.name);
/* A necromancer made from the demo bard: no real necromancer's export is at hand. */
function necromancer(level, specials) {
  const json = JSON.parse(JSON.stringify(require('../data/examples/bard.json')));
  Object.assign(json.build, { name: 'Test Necromancer', class: 'Necromancer', level, specials: specials || [], spellCasters: [], focusPoints: 1,
    focus: { occult: { int: { abilityBonus: 4, proficiency: 4, itemBonus: 0, focusCantrips: [], focusSpells: ['Create Thrall'] } } } });
  return json;
}

test('a PDF\'s class: every feature up to its level, and the choice it names in brackets', () => {
  const h = pdfOf('ranger15');                     // Ranger 15; the PDF names five class features and "Hunter's Edge (Precision)"
  for (const n of ['Precision', 'Natural Reflexes', 'Greater Natural Reflexes', 'Warden\'s Endurance', 'Weapon Specialization']) assert.ok(names(h).includes(n), n);
  assert.deepStrictEqual(h.classChoices, [{ feature: 'Hunter\'s Edge', options: ['Flurry', 'Outwit', 'Precision', 'Vindicator'], picked: 'Precision', by: 'sheet' }]);
  assert.strictEqual(opt(h, 'Precision').choiceOf, 'Hunter\'s Edge');
  assert.ok(!names(h).includes('Flurry'), 'only the edge it chose');
  assert.deepStrictEqual(C.saveUpgrades(h).reflex.map((u) => u.from), ['Natural Reflexes', 'Greater Natural Reflexes'], 'so the save reminders find them');
  assert.ok(names(pdfOf('gunslinger5')).includes('Way of the Sniper'), '"Gunslinger\'s Way (Way of the Sniper)"');
});

test('a feature it has under an older name is not added again; nothing past its level is', () => {
  const y = character('fighter');                  // Fighter 15 with Evasion, Juggernaut and Attack of Opportunity
  assert.ok(names(y).includes('Fighter Weapon Mastery') && names(y).includes('Weapon Legend'));
  for (const n of ['Tempered Reflexes', 'Battle Hardened']) assert.ok(!names(y).includes(n), n + ' is the Evasion or Juggernaut it has');
  assert.ok(!names(y).includes('Versatile Legend'), 'a 19th-level feature');
});

test('the JSON\'s wordings for a choice: "Hunter\'s Edge: Flurry", "Thief Racket", "Gymnast Style", "Draconic Bloodline"', () => {
  assert.strictEqual(character('ranger').classChoices[0].picked, 'Flurry');
  assert.strictEqual(character('rogue').classChoices[0].picked, 'Thief');
  assert.strictEqual(character('swashbuckler').classChoices[0].picked, 'Gymnast');
  const pick = (f, o, sp) => C.choiceNamed({ feature: f, options: o }, sp, sp);
  assert.strictEqual(pick('Bloodline', ['Bloodline: Draconic', 'Bloodline: Fey'], ['Draconic Bloodline']), 'Bloodline: Draconic');
  assert.strictEqual(pick('Kinetic Gate', ['Air Gate', 'Fire Gate'], ['Kinetic Gate (Fire)']), 'Fire Gate');
  assert.strictEqual(pick('Grim Fascination', ['Blood', 'Bone'], ['Bone Speaker']), null, 'a feat with the option\'s word in it is no choice');
});

test('a choice the file doesn\'t name is open until picked; the pick builds in its feature', () => {
  const json = necromancer(5, ['Grim Fascination (Bone)']);
  const open = C.buildCharacter(json, getLibs());
  assert.deepStrictEqual(open.classChoices.map((c) => [c.feature, c.picked, c.by]), [['Fatal Method', null, null], ['Grim Fascination', 'Bone', 'sheet']]);
  const picked = C.buildCharacter(json, getLibs(), { 'Fatal Method': 'Reaper', 'Grim Fascination': 'Blood' });
  assert.deepStrictEqual(picked.classChoices.map((c) => [c.feature, c.picked, c.by]), [['Fatal Method', 'Reaper', 'pick'], ['Grim Fascination', 'Bone', 'sheet']], 'the file wins over a pick');
  assert.ok(names(picked).includes('Reaper'));
  assert.match(opt(picked, 'Thralls').text, /Reaper:/, 'the Thralls card knows a method picked in the app');
  assert.ok(!names(picked).includes('Blood'));
  assert.deepStrictEqual(C.buildCharacter(json, getLibs(), { 'Fatal Method': 'Not an option' }).classChoices[0].picked, null);
});

test('a necromancer\'s thralls (class-extras.json): their rules, and a Thrall Strike with the spell attack', () => {
  const ch = C.buildCharacter(necromancer(5, ['Grim Fascination (Bone)']), getLibs());
  assert.match(opt(ch, 'Thralls').text, /Speed 20 feet/, 'bone thralls are faster');
  const st = opt(ch, 'Thrall Strike');
  assert.ok(st && st.strike.thrall);
  assert.strictEqual(st.strike.bonus, ch.sheet.spellcasting.find((e) => e.type === 'focus').attack);
  assert.deepStrictEqual(st.strike.damage[0], { formula: '2d6', type: 'bludgeoning' });
  assert.deepStrictEqual(st.strike.hands, { hold: 0, strike: 0, twoHand: null }, 'nothing to hold');
  assert.ok(!opt(character('bard'), 'Thralls'), 'only for a necromancer');
  const O = require('../src/options');
  assert.ok(!O.itemsOf(ch).some((i) => i.id === st.id), 'not in the Hands panel');
  assert.ok(!O.offTurnStrikes(ch, Object.assign({ character: ch }, O.freshTracker())).some((s) => s.o.id === st.id), 'not one of your reaction Strikes');
});
