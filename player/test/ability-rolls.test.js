/* What abilities roll (abilities.json, from Foundry and by hand), and what feats add to Harm and Heal. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../src/abilities');
const C = require('../src/character');
const O = require('../src/options');
const SP = require('../../shared/src/spells');
const Dice = require('../../shared/src/dice');
const { ROOT, getLibs, opt } = require('./helpers');

const FEATS = require('../../shared/data/reference/feats.json');
/** A demo character with these feats (or class features), at a level. */
function withFeats(file, feats, level, change) {
  const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', file + '.json'), 'utf8')), b = json.build || json;
  b.feats = b.feats.concat(feats.map((n) => [n, null, 'Class Feat', 1]));
  b.specials = (b.specials || []).concat(feats.filter((n) => !FEATS.some((f) => f.name === n)));
  if (level) b.level = level;
  if (change) change(b);
  return C.buildCharacter(json, getLibs());
}
const rec = (name) => A.recordCard(require('../../shared/data/reference/feats.json').find((x) => x.name === name), getLibs());
const someone = { level: 7, options: [], passives: [], sheet: { level: 7, description: '', abilities: [] } };

test('formulas are worked out with the character\'s own numbers', () => {
  assert.equal(SP.fillIn('(@wis + @level)', { wis: 4, level: 10 }), '14');
  assert.equal(SP.fillIn('(ternary(gte(@level,18),4,ternary(gte(@level,12),3,2)))d10', { level: 12 }), '3d10');
  assert.equal(SP.fillIn('2d6+@str', { level: 3 }), '2d6+@str');           // a number that isn't known stays
  assert.equal(SP.atRank('(@item.rank)d6 (a note)', 4), '4d6 (a note)');
});

test('an ability with a known amount and save gets both, by level', () => {
  for (const [level, dice] of [[6, '2d10'], [12, '3d10'], [18, '4d10']]) {
    const o = opt(withFeats('bard', ['Bone Burst'], level), 'Bone Burst');
    assert.deepEqual(o.ability, { damage: [{ formula: dice, type: 'piercing' }], save: { statistic: 'reflex', basic: true }, against: 'spell' });
    assert.deepEqual(O.saveResults(o).results.map((r) => r.share), [0, 0.5, 1, 2]);
    assert.deepEqual(O.spellEntries(o), o.ability.damage);
  }
  // a save that isn't basic: its own lines
  const wail = opt(withFeats('bard', ['Wailing Dead'], 14), 'Wailing Dead'), save = O.saveResults(wail);
  assert.equal(wail.ability.damage[0].formula, '6d10');
  assert.equal(save.basic, false);
  assert.match(save.results[1].text, /half damage and is Frightened 1/);
  assert.equal(save.results[3].share, 2);
});

test('its DC: the spell DC, the class DC, the higher of the two, or unknown', () => {
  const ch = withFeats('ranger', ['Bone Burst', 'Echoing Violence', 'Mind Shards', 'Aerial Boomerang']), tr = O.freshTracker(ch);
  const dc = (name, c, t) => { const d = O.saveDc(opt(c || ch, name), c || ch, t || tr); return d && d.value; };
  assert.equal(dc('Bone Burst'), 17);          // spell DC
  assert.equal(dc('Echoing Violence'), 21);    // class DC
  assert.equal(dc('Mind Shards'), 21);         // whichever is higher
  assert.equal(dc('Aerial Boomerang'), null);  // a kineticist's class DC, which a ranger's file doesn't give
  // a PDF gives no class DC: only a caster's spell DC can stand in for the higher
  const pdf = Object.assign({}, ch, { classDc: null });
  assert.equal(dc('Echoing Violence', pdf), null);
  assert.equal(dc('Mind Shards', pdf), null);
  assert.equal(dc('Mind Shards', Object.assign({}, pdf, { className: 'Witch' })), 17);
  // conditions count, as on every other DC
  assert.equal(dc('Bone Burst', ch, Object.assign({}, tr, { conditions: [{ key: 'frightened', value: 2 }] })), 15);
});

test('abilities that heal: how much, and who', () => {
  const ch = withFeats('bard', ['No Scar but This', 'Rallying Banner', 'Nudge the Scales', 'Restore the Mind', 'Solidarity'], 10);
  const heal = (n) => O.abilityHeal(opt(ch, n));
  assert.deepEqual(heal('No Scar but This'), { heal: '5d8', many: false, self: true, only: true });
  assert.equal(heal('Rallying Banner').many, true);
  assert.deepEqual(heal('Nudge the Scales'), { heal: '22', many: false, self: true, only: false });
  assert.deepEqual(heal('Restore the Mind'), { heal: '22', many: false, self: false, only: false });
  assert.equal(opt(ch, 'Solidarity').ability, undefined);                   // it mends an object, not a creature
});

test('every entry gives a plain roll at levels 1 to 20, and names a real save', () => {
  const vars = { str: 4, dex: 4, con: 4, int: 4, wis: 4, cha: 4, 'rank.athletics': 3, 'rank.religion': 3 };
  let n = 0;
  for (const [name, list] of Object.entries(getLibs().rolls)) for (const x of list) {
    n++;
    if (x.save) assert.ok(['fortitude', 'reflex', 'will'].includes(x.save.statistic), name);
    for (const f of x.heal ? [x.heal] : x.damage.map((d) => d.formula)) {
      const text = SP.fillIn(f, Object.assign({ level: 20 }, vars)).replace(/[\s()]/g, '');
      const total = Dice.roll(text, () => 1).total;
      assert.ok(Number.isFinite(total) && total > 0 && !/[@a-ce-z]/.test(text), name + ': ' + f + ' -> ' + text);
    }
  }
  assert.ok(n > 100);
  // the ones by hand name abilities the lists have
  const known = new Set(['feats', 'actions', 'features'].flatMap((f) => require('../../shared/data/reference/' + f + '.json')).concat(getLibs().spells, getLibs().gear).map((r) => r.name).concat('Thrall Strike', 'Drain Life (eidolon)'));
  for (const name of Object.keys(getLibs().abilities)) if (name !== '_about') assert.ok(known.has(name), name);
});

test('Sap Life and Communal Healing add to a Harm and a Heal', () => {
  const ch = withFeats('bard', ['Sap Life', 'Communal Healing']);
  const names = (v, c) => O.riders(c || ch, Object.assign({ both: false, rank: 3 }, v)).map((r) => r.name + ' ' + r.n);
  assert.deepEqual(names({ kind: 'harm', mode: 'harm' }), ['Sap Life 3']);
  assert.deepEqual(names({ kind: 'harm', mode: 'harm', both: true, rank: 5 }), ['Sap Life 5']);
  assert.deepEqual(names({ kind: 'harm', mode: 'heal' }), []);               // no living creature damaged
  assert.deepEqual(names({ kind: 'heal', mode: 'heal' }), ['Communal Healing 3']);
  assert.deepEqual(names({ kind: 'heal', mode: 'heal', both: true }), []);   // it heals more than a single creature
  assert.deepEqual(names({ kind: 'heal', mode: 'harm' }), []);
  // from the real cast, at the slot's rank
  const heal = O.vitalCast(opt(ch, 'Heal'), ch, { mode: 'heal', actions: 2, castRank: 2 });
  assert.deepEqual(O.riders(ch, heal), [{ name: 'Communal Healing', text: 'Another willing living creature in range regains 2 HP.', n: 2, me: true, others: true }]);
  // an undead character gains nothing from Sap Life, and can't be the living creature healed
  const undead = Object.assign({}, ch, { sheet: Object.assign({}, ch.sheet, { traits: ['Undead'] }) });
  assert.deepEqual(names({ kind: 'harm', mode: 'harm' }, undead), []);
  assert.equal(O.riders(undead, heal)[0].me, false);
  assert.deepEqual(O.riders(ch, null), []);
});

test('a card the app rolls now has no mark for it', () => {
  assert.deepEqual(A.gaps(rec('Bone Burst'), someone), []);
  assert.deepEqual(A.gaps(rec('Sap Life'), someone), []);
  assert.deepEqual(A.gaps(rec('Communal Healing'), someone), []);
  assert.deepEqual(A.gaps(rec('Draining Strike'), someone), []);
  assert.ok(A.gaps(rec('Vampiric Spell'), someone).length);                 // not covered yet: still marked
  // and the report by class counts it
  const lists = Object.assign({}, getLibs(), { feats: FEATS, features: require('../../shared/data/reference/features.json'), actions: require('../../shared/data/reference/actions.json') });
  const left = A.coverage(lists).find((c) => c.name === 'Necromancer').gaps.map((g) => g.name);
  assert.ok(!left.includes('Bone Burst') && left.includes('Vampiric Spell'));
});
