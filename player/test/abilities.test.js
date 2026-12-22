const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/abilities');
const { getLibs, character, opt } = require('./helpers');
const privateTest = require('../../shared/test/private');

const kinds = (list) => list.map((g) => g.kind);
const rec = (list, name) => A.recordCard(require('../../shared/data/reference/' + list + '.json').find((x) => x.name === name));
const spell = (name) => A.spellCard(getLibs().spells.find((x) => x.name === name));
const someone = { level: 7, options: [], passives: [], sheet: { level: 7, description: '', abilities: [] } };

test('gaps: damage, healing, conditions and bonuses the app leaves to the player', () => {
  assert.deepEqual(kinds(A.gaps(rec('feats', 'Bone Burst'), someone)), ['damage']);
  assert.deepEqual(kinds(A.gaps(rec('feats', 'Draining Strike'), someone)), ['damage', 'healing']);
  assert.deepEqual(kinds(A.gaps(rec('feats', 'Misdirecting Composition'), someone)), ['condition']);
  assert.deepEqual(kinds(A.gaps(rec('feats', 'Magus\'s Analysis'), someone)), ['bonus']);
  // a passive's healing counts, though it is never used
  assert.deepEqual(kinds(A.gaps(rec('feats', 'Sap Life'), someone)), ['healing']);
  assert.match(A.gaps(rec('feats', 'Sap Life'), someone)[0].text, /^When you cast a Harm spell/);
});

test('gaps: what the app does already is no gap', () => {
  assert.deepEqual(A.gaps(spell('Soothe'), someone).filter((g) => g.kind === 'healing'), []);
  assert.deepEqual(A.gaps(spell('Heal'), someone), []);
  assert.deepEqual(A.gaps(spell('Fireball'), someone), []);
  assert.deepEqual(A.gaps(spell('Courageous Anthem'), someone), []);
  assert.deepEqual(A.gaps(spell('Fear'), someone), []);          // each save result's condition is one click
  assert.deepEqual(kinds(A.gaps(spell('Conglomerate of Limbs'), someone)), ['condition']);
  assert.deepEqual(A.gaps(rec('feats', 'Vicious Swing'), someone), []);
});

test('gaps: a Spellstrike\'s spell', () => {
  assert.deepEqual(kinds(A.gaps(rec('actions', 'Spellstrike'), someone)), []);
  assert.deepEqual(kinds(A.gaps(rec('actions', 'Double Spellstrike'), someone)), ['spell']);
});

test('does: asking for a condition, or not getting one, is not giving it', () => {
  assert.deepEqual(A.does('If the target is Off-Guard, you can Step.'), {});
  assert.deepEqual(A.does('You must be Prone, benefiting from cover, or near a feature.'), {});
  assert.deepEqual(A.does('The creature is no longer Grabbed.'), {});
  assert.deepEqual(A.does('It can\'t regain its lost Hit Points in any way.'), {});
  assert.deepEqual(A.does('You gain a fangs unarmed attack that deals 1d6 piercing damage.'), {});
  assert.deepEqual(A.does('Heightened (+1) The damage increases by 1d12.'), {});
  // the sentence kept is the rule, not the flourish before it
  assert.equal(A.does('Its thoughts become clumsy.\nFailure The target is Clumsy 1.').condition, 'Failure The target is Clumsy 1.');
});

test('gaps: basic actions are never marked, and a demo character\'s Strikes neither', () => {
  const ch = character('rogue');
  for (const o of ch.options.filter((x) => /^core:/.test(x.id) || x.strike)) assert.deepEqual(A.gaps(o, ch), [], o.name);
  assert.deepEqual(A.gaps(opt(ch, 'Sneak Attack') || { id: 'x', name: 'Sneak Attack', text: 'You deal an additional 1d6 precision damage.', cost: null, traits: [] }, ch), []);
});

privateTest('gaps: a real fighter\'s cards', () => {
  const ch = character('yaratza');
  assert.deepEqual(kinds(A.gaps(opt(ch, 'Brutish Shove'), ch)), ['condition']);
});

test('coverage: every class, adding up, with its actions and spells', () => {
  const list = A.coverage(getLibsLists());
  assert.equal(list.length, 29);
  for (const c of list) { assert.equal(c.done + c.gaps.length, c.does, c.name); assert.ok(c.total > 50, c.name); }
  const by = (n) => list.find((c) => c.name === n).gaps.map((g) => g.name);
  assert.ok(by('Magus').includes('Spellstrike'));
  assert.ok(by('Necromancer').includes('Vampiric Spell') && by('Necromancer').includes('Skeletal Lancers'));
  assert.ok(by('Bard').includes('Discordant Voice'));
});
/* The lists as they are on disk (getLibs has them as lookups by name). */
function getLibsLists() {
  const ref = (n) => require('../../shared/data/reference/' + n + '.json');
  return { feats: ref('feats'), features: ref('features'), actions: ref('actions'), classes: ref('classes'), spells: getLibs().spells };
}

test('rules text: level and rank formulas read as numbers', () => {
  const C = require('../src/character'), O = require('../src/options');
  const json = JSON.parse(JSON.stringify(require('../data/examples/bard.json')));
  json.build.level = 12;
  json.build.feats.push(['Bone Burst', null, 'Class Feat', 6]);
  const ch = C.buildCharacter(json, getLibs()), burst = opt(ch, 'Bone Burst');
  assert.match(burst.text, /dealing 3d10 piercing damage/);
  for (const o of ch.options.concat(ch.passives)) assert.doesNotMatch(O.textOf(o), /@(?:actor|item)\./, o.name);
  // a spell's go by the rank it is cast at, and so do the result lines in the log
  const infusion = Object.assign(spell('Blood Infusion'));
  infusion.spell.castRank = 4;
  assert.match(O.textOf(infusion), /persistent bleed damage is 4d6 bleed/);
  assert.match(O.saveResults(infusion, 6).results.find((r) => r.degree === 'failure').text, /6d6 bleed/);
});
