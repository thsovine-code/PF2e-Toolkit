const test = require('./private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SU = require('../src/spell-use');
const SP = require('../src/spells');
const PB = require('../src/pathbuilder');
const { spellSlots } = require('../src/importer');
const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8'));
const records = read('spells.json'), lib = SP.library(records);
const A = '\u25C6';

test('cast times: icons for actions, words for the rest, and the choices there are', () => {
  assert.deepStrictEqual(SU.cost('2'), { text: A + A, acts: [] });
  assert.deepStrictEqual(SU.cost('1 to 3').acts, [1, 2, 3]);
  assert.deepStrictEqual(SU.cost('2 or 3'), { text: A + A + ' or ' + A + A + A, acts: [2, 3] });
  assert.deepStrictEqual(SU.cost('2 to 2 rounds').acts, [2, 3, 'r']);
  assert.deepStrictEqual(['reaction', 'free', '10 minutes'].map((t) => SU.cost(t).text), ['Reaction', 'Free action', '10 minutes']);
  assert.strictEqual(SU.cost(''), null);
});

const at = (name, rank) => { const sp = SP.fill(lib, { name, rank, castRank: rank }); return (n) => SU.version(lib, sp, n); };
const dice = (sp) => sp.damage.map((d) => d.formula + ' ' + d.type).join(' + ');
test('versions: each number of actions has its own damage, area and save, at the rank it is cast', () => {
  const heal = at('Heal', 3);
  assert.deepStrictEqual([dice(heal(1)), heal(1).plus, heal(2).plus, heal(3).plus, heal(3).area], ['3d8 vitality', undefined, 24, undefined, '30-foot emanation']);
  assert.match(heal(2).note, /^The spell has a range of 30 feet.*by 24\./, 'in the spell\'s words, with the numbers of this rank');
  assert.match(at('Harm', 2)(2).note, /by 16\./);
  assert.deepStrictEqual([1, 2, 3].map((n) => dice(at('Magic Missile', 3)(n))), ['2d4+2 force', '4d4+4 force', '6d4+6 force'], 'by its old name');
  assert.deepStrictEqual([1, 2, 3].map((n) => dice(at('Scorching Ray', 4)(n))), ['4d6 fire', '8d6 fire', '8d6 fire']);
  const rain = at('Force Rain', 5);
  assert.deepStrictEqual([dice(rain(1)), dice(rain(2)), dice(rain(3)), rain(2).save.statistic, rain(3).save], ['5d6 force', '10d6 force', '25 force', 'reflex', null]);
  assert.match(rain(2).note, /10d6 force/); assert.match(rain(3).note, /25 force/);
  assert.deepStrictEqual([dice(at('Inner Radiance Torrent', 3)(3)), dice(at('Inner Radiance Torrent', 3)('r'))], ['6d4 force', '12d4 force']);
  assert.strictEqual(dice(at('Plasma Whirl', 7)(2)), '7d6 electricity + 7d6 fire');
  assert.strictEqual(at('Fireball', 3)(1).acts, undefined, 'no choice, no versions');
  assert.strictEqual(SU.version(null, { name: 'Homebrew', rank: 1, time: '1 to 3', damage: [], text: '' }, 9).act, 2, 'two actions to start with');
});
test('versions: at its lowest rank, the version the library has the dice of agrees with them', () => {
  let n = 0;
  for (const r of records) {
    const c = SU.cost(r.time);
    if (!c || !c.acts.length) continue;
    const sp = SP.fill(lib, { name: r.name, rank: r.rank, castRank: r.rank });
    if (!sp.damage.length) continue;
    const up = SP.fill(lib, { name: r.name, rank: r.rank + 2, castRank: r.rank + 2 }), some = (x) => c.acts.some((a) => dice(SU.version(lib, x, a)) === dice(x));
    assert.ok(some(sp), r.name); n++;
    if (!['Force Barrage', 'Qi Blast', 'Banishing Touch', "Wronged Monk's Wrath"].includes(r.name)) assert.ok(some(up), r.name + ' heightened');
  }
  assert.ok(n > 15);
});

const sp = (name, rank, more) => Object.assign({ name, rank, castRank: rank, cantrip: !rank }, more);
test('what is left: prepared spells one by one, spontaneous by rank, focus from one pool', () => {
  const casting = [
    { name: 'P', type: 'prepared', spells: [sp('Fear', 1), sp('Fear', 1), sp('Haste', 3, { count: 2 }), sp('Daze', 0)] },
    { name: 'S', type: 'spontaneous', slots: { 1: 4 }, spells: [sp('Bless', 1), sp('Heal', 1), sp('Slow', 3)] },
    { name: 'I', type: 'innate', spells: [sp('Fly (At Will)', 4), sp('Truesight (Constant)', 6), sp('Dominate', 6, { uses: 3 })] },
    { name: 'Focus Spells', type: 'focus', spells: [sp('A', 2), sp('B', 2), sp('C', 0)] },
    { name: 'Rituals', type: 'ritual', spells: [sp('Create Undead', 2)] }
  ];
  let s = null;
  const now = () => SU.track(casting, s), use = (e, i) => now()[e].spells[i].use;
  assert.deepStrictEqual([use(0, 0).max, use(0, 2).max, use(0, 3), use(2, 0), use(2, 1), use(2, 2).max, use(3, 2), use(4, 0)], [1, 2, undefined, undefined, undefined, 3, undefined, undefined]);
  s = SU.spend(s, use(0, 1), 1);
  assert.deepStrictEqual([use(0, 0).used, use(0, 1).used], [0, 1]);
  for (let i = 0; i < 6; i++) s = SU.spend(s, use(1, 0), 1);
  assert.deepStrictEqual([use(1, 1).used, use(1, 1).max, use(1, 2).used, use(1, 2).max, use(1, 2).guess], [4, 4, 0, 3, true], 'a rank shares its slots, never below none');
  assert.strictEqual(now()[3].pools[0].max, 2, 'a Focus Point for each focus spell');
  s = SU.resize(s, now()[1].pools[0], -2);
  assert.deepStrictEqual([use(1, 0).max, use(1, 0).used], [4 - 2, 2]);
  assert.deepStrictEqual(SU.state(JSON.parse(JSON.stringify(s))), s);
  assert.deepStrictEqual(SU.rest(s), { used: {}, max: s.max });
  assert.deepStrictEqual(SU.state({ used: { a: -1, b: 'x', c: 2 }, max: 5 }), { used: { c: 2 }, max: {} }, 'read safely');
  assert.strictEqual(SU.track([{ name: 'Focus Spells (1 point)', type: 'focus', spells: [sp('A', 1), sp('B', 1)] }], null)[0].pools[0].max, 1, 'as the PDF says');
});

test('slots come from a creature\'s Foundry file, and for creatures imported earlier from the list', () => {
  const raw = { items: [
    { type: 'spellcastingEntry', _id: 'e', name: 'Arcane', system: { prepared: { value: 'prepared' }, slots: { slot0: { max: 5, prepared: [{ id: 'a' }] }, slot3: { max: 3, prepared: [{ id: 'a' }, { id: 'a' }, { id: 'b' }] } } } },
    { type: 'spellcastingEntry', _id: 'f', name: 'Occult', system: { prepared: { value: 'spontaneous' }, slots: { slot1: { max: 4 }, slot2: { max: 0 } } } },
    { type: 'spell', _id: 'a', name: 'Fireball' }, { type: 'spell', _id: 'b', name: 'Haste' }
  ] };
  assert.deepStrictEqual(spellSlots(raw), { Arcane: { p: { '3|Fireball': 2 } }, Occult: { s: { 1: 4 } } });
  assert.strictEqual(spellSlots({ items: [] }), null);
  const list = read('reference/spell-slots.json'), creatures = read('creatures.json').filter((c) => c.spellcasting.some((e) => e.type === 'spontaneous'));
  SU.fillSlots(creatures, list);
  const known = creatures.filter((c) => c.spellcasting.some((e) => e.slots)).length;
  assert.ok(known >= creatures.length * 0.8, known + ' of ' + creatures.length);
});

test('a Pathbuilder JSON brings a spontaneous caster\'s slots and the Focus Points', () => {
  const build = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'fighter15-pathbuilder2e.json'), 'utf8')).build;
  build.spellCasters = [{ name: 'Sorcerer', magicTradition: 'arcane', spellcastingType: 'spontaneous', ability: 'cha', proficiency: 2, innate: false, perDay: [5, 4, 3], spells: [{ spellLevel: 1, list: ['Fear'] }] }];
  const casting = PB.convertBuild(build).sheet.spellcasting;
  assert.deepStrictEqual(casting[0].slots, { 1: 4, 2: 3 });
  assert.strictEqual(casting.find((e) => e.type === 'focus').points, 1);
});

test('cantrips: every one a bundled creature has is at half its level, and those with damage have the library\'s dice', () => {
  let n = 0;
  for (const c of read('creatures.json')) for (const en of SP.heightenCantrips(lib, c.spellcasting, c.level)) for (const s of en.spells) if (s.cantrip) {
    assert.strictEqual(s.castRank, Math.max(1, Math.ceil(c.level / 2)), c.name + ' ' + s.name);
    const r = SP.find(lib, s.name);
    if (r && Object.keys(r.damage || {}).length) { assert.strictEqual(dice(s), SP.damageAt(r, s.castRank).map((d) => d.formula + ' ' + d.type).join(' + ')); n++; }
  }
  assert.ok(n > 10);
  const own = [{ name: 'X', spells: [{ name: 'Homebrew Zap', cantrip: true, castRank: 1, damage: [{ formula: '1d4', type: 'fire' }] }, { name: 'Fireball', rank: 3, castRank: 3 }] }];
  const out = SP.heightenCantrips(lib, own, 10)[0].spells;
  assert.deepStrictEqual([out[0].castRank, out[0].damage[0].formula, out[1]], [5, '1d4', own[0].spells[1]], 'one the library does not know keeps its dice; other spells are untouched');
  assert.strictEqual(SP.heightenCantrips(lib, [{ spells: [{ name: 'Daze', cantrip: true, castRank: 1 }] }], -1)[0].spells[0].castRank, 1);
  assert.deepStrictEqual(SP.heightenCantrips(null, undefined, 3), []);
});
