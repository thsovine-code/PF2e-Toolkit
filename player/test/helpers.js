/* Loads the reference lists once for every player test, and builds the test characters from real exports. */
const path = require('path');
const C = require('../src/character');

const ROOT = path.join(__dirname, '..', '..');
const ref = (n) => require(path.join(ROOT, 'shared', 'data', 'reference', n + '.json'));
let libs = null;
function getLibs() {
  if (!libs) libs = { actions: C.pcLibrary(ref('actions')), feats: C.pcLibrary(ref('feats')), features: C.pcLibrary(ref('features')), heritages: ref('heritages'), gear: ref('gear'),
    spells: require(path.join(ROOT, 'shared', 'data', 'spells.json')), core: require(path.join(ROOT, 'player', 'data', 'core-actions.json')),
    classes: ref('classes'), extras: require(path.join(ROOT, 'player', 'data', 'class-extras.json')),
    rolls: ref('abilities'), forms: ref('forms'), abilities: require(path.join(ROOT, 'player', 'data', 'abilities.json')) };
  return libs;
}
const files = {
  fighter: path.join(ROOT, 'shared', 'test', 'fixtures', 'fighter15-pathbuilder2e.json'),
  bard: path.join(ROOT, 'player', 'data', 'examples', 'bard.json'),
  swashbuckler: path.join(ROOT, 'player', 'data', 'examples', 'swashbuckler.json'),
  rogue: path.join(ROOT, 'player', 'data', 'examples', 'rogue.json'),
  ranger: path.join(ROOT, 'player', 'data', 'examples', 'ranger.json')
};
const cache = {};
function character(name) { return cache[name] || (cache[name] = C.buildCharacter(require(files[name]), getLibs())); }
const opt = (ch, name) => ch.options.concat(ch.passives).find((o) => o.name === name);

/** A made-up character, from the demo bard's file: made('Monk', 10, ['Crane Stance'], { abilities: { str: 18, dex: 16 }, specials, proficiencies, weapons, spells: [[rank, names]], focus: [names] }).
 * Its abilities are 10 unless given, and every proficiency is what is given (the class DC, unarmed attacks and saves are expert by default). */
function made(cls, level, feats, more) {
  const m = more || {}, json = JSON.parse(JSON.stringify(require(files.bard))), b = json.build || json;
  Object.assign(b, { name: 'Test ' + cls, class: cls, level, armor: [], weapons: (m.weapons || []).map((w) => Object.assign({ qty: 1, prof: 'martial', die: 'd8', pot: 0, str: '', mat: null, display: w.name, runes: [], damageType: 'S', attack: 10, damageBonus: 4, extraDamage: [], increasedDice: false }, w)),
    specials: m.specials || [], feats: (feats || []).map((n) => [n, null, 'Class Feat', 1]), spellCasters: [], focus: {}, focusPoints: 0, familiars: [], pets: [], formula: [] });
  b.abilities = Object.assign({}, b.abilities, { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }, m.abilities);
  b.proficiencies = Object.assign({}, b.proficiencies, { classDC: 4, unarmed: 4, simple: 4, martial: 4, advanced: 0, fortitude: 4, reflex: 4, will: 4, perception: 4 }, m.proficiencies);
  if (m.keyability) b.keyability = m.keyability;
  if (m.spells) b.spellCasters = [Object.assign({ name: cls, magicTradition: m.tradition || 'divine', spellcastingType: m.type || 'prepared', ability: m.castWith || 'wis', proficiency: m.castRank || 4, focusPoints: 0, innate: false, perDay: [5, 3, 3, 3, 3, 3, 3, 3, 3, 3, 1], blendedSpells: [] },
    { spells: m.spells.map(([rank, list]) => ({ spellLevel: rank, list })), prepared: m.spells.map(([rank, list]) => ({ spellLevel: rank, list })) })];
  if (m.focus) { b.focus = { [m.tradition || 'divine']: { [m.castWith || 'wis']: { abilityBonus: 0, proficiency: m.castRank || 4, itemBonus: 0, focusCantrips: m.focusCantrips || [], focusSpells: m.focus } } }; b.focusPoints = 3; }
  return C.buildCharacter(json, getLibs());
}

module.exports = { ROOT, getLibs, character, opt, made };
