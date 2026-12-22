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
    rolls: ref('abilities'), abilities: require(path.join(ROOT, 'player', 'data', 'abilities.json')) };
  return libs;
}
const files = {
  yaratza: path.join(ROOT, 'shared', 'test', 'fixtures', 'yaratza-pathbuilder2e.json'),
  bard: path.join(ROOT, 'player', 'data', 'examples', 'bard.json'),
  swashbuckler: path.join(ROOT, 'player', 'data', 'examples', 'swashbuckler.json'),
  rogue: path.join(ROOT, 'player', 'data', 'examples', 'rogue.json'),
  ranger: path.join(ROOT, 'player', 'data', 'examples', 'ranger.json')
};
const cache = {};
function character(name) { return cache[name] || (cache[name] = C.buildCharacter(require(files[name]), getLibs())); }
const opt = (ch, name) => ch.options.concat(ch.passives).find((o) => o.name === name);

module.exports = { ROOT, getLibs, character, opt };
