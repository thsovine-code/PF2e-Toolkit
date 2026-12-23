/* The Spells, Skills and Details tabs (pages.js), the major tabs in the page, and what you pay for an item (gear.js). */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { ROOT, getLibs } = require('./helpers.js');
const C = require('../src/character.js');
const O = require('../src/options.js');
const G = require('../src/gear.js');
const PG = require('../src/pages.js');

const demo = (n) => C.buildCharacter(JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', n), 'utf8')), getLibs());
const bard = demo(fs.readdirSync(path.join(ROOT, 'player', 'data', 'examples')).find((f) => /bard/i.test(f)));
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('skills: Perception, every skill and the Lores, with rank, pips and the sheet\'s number', () => {
  const rows = PG.skillRows(bard, O.freshTracker(bard)), keys = rows.map((r) => r.key);
  assert.equal(keys[0], 'perception');
  for (const s of C.SKILLS) assert.ok(keys.includes(s), s);
  for (const s of Object.keys(bard.sheet.skills).filter((k) => / lore$/.test(k))) assert.ok(keys.includes(s), s);
  for (const r of rows) { assert.equal(r.value, C.skillBonus(bard, r.key), r.key); assert.equal(r.pips, 'UTEML'.indexOf(r.rank), r.key); }
});

test('skills: conditions and worn armor\'s check penalty count', () => {
  const tr = Object.assign(O.freshTracker(bard), { conditions: O.addCondition([], 'frightened', 2) }), at = (ch, t) => PG.skillRows(ch, t).find((r) => r.key === 'stealth');
  assert.equal(at(bard, tr).delta, -2);
  const armored = Object.assign({}, bard, { wear: { now: 'Full Plate', checks: { stealth: -3 } } });
  assert.equal(at(armored, O.freshTracker(bard)).delta, -3);
});

test('skills: a rank the file doesn\'t tell can be given and taken back; one it tells stays', () => {
  const pdf = Object.assign({}, bard, { skillRanks: Object.assign({}, bard.skillRanks, { occultism: null, stealth: 'U' }) });
  let tr = PG.setRank(PG.setRank(O.freshTracker(pdf), 'occultism', 'E'), 'stealth', 'L');
  const got = PG.withRanks(pdf, tr.skillRanks);
  assert.equal(got.skillRanks.occultism, 'E');
  assert.equal(got.skillRanks.stealth, 'U');
  assert.equal(pdf.skillRanks.occultism, null, 'the one passed in is left alone');
  tr = PG.setRank(tr, 'occultism', '');
  assert.equal(PG.withRanks(pdf, tr.skillRanks), pdf);
});

test('spells: a tab for each list you cast from, then innate, staves and focus', () => {
  const lists = PG.spellLists(bard, O.freshTracker(bard)), tabs = PG.spellTabs(lists).map((t) => t.key);
  assert.deepEqual(tabs, ['all', 'e:Bard', 'innate', 'item', 'focus']);
  assert.equal(lists.filter((l) => PG.inTab(l, 'focus')).length, 1);
  assert.equal(lists.filter((l) => PG.inTab(l, 'all')).length, lists.length);
  assert.equal(lists[0].dc.value, bard.sheet.spellcasting[0].dc);
  assert.deepEqual(PG.spellTabs([]), []);
});

test('spells: the feats about casting are picked out, the spells themselves are not', () => {
  const f = PG.spellFeats(bard);
  assert.ok(f.shapes.some((o) => o.name === 'Melodious Spell'));
  assert.ok(f.notes.some((o) => o.name === 'Signature Spells'));
  assert.ok(f.shapes.every((o) => !o.spell && !o.core));
});

test('details: every passive is in one group, and what the file leaves unset is left out', () => {
  const all = [].concat(...PG.passives(bard, '').map((g) => g.list));
  assert.equal(all.length, bard.passives.length);
  assert.equal(new Set(all).size, all.length);
  const about = PG.about(bard, { json: { build: { deity: 'Not set', age: '31' } } }).map((x) => x.label);
  assert.ok(!about.includes('Deity') && about.includes('Age') && about.includes('Class'));
  assert.equal(PG.attributes(bard).filter((a) => a.main).length, 1);
});

test('price: typed money is read, and nonsense is not', () => {
  for (const [t, cp] of [['3 gp 5 sp', 350], ['3gp, 5sp', 350], ['2.5', 250], ['1,200 gp', 120000], ['1 pp', 1000], ['0', 0], ['7 cp', 7]]) assert.equal(G.readMoney(t), cp, t);
  for (const t of ['', 'cheap', '-3 gp', '3 gp off', '3 xp']) assert.equal(G.readMoney(t), null, t);
});

test('price: a percentage of the list, and a price of your own, also for what has none', () => {
  const rope = { name: 'Rope', price: '5 sp' }, odd = { name: 'Odd Thing', price: '' };
  assert.equal(G.costAt(rope, 2, 90), 90);
  assert.equal(G.costAt(rope, 1, ''), 50);
  assert.equal(G.costAt(odd, 1, 50), null);
  const ch = Object.assign({}, bard, { gear: Object.assign({}, bard.gear, { coins: { pp: 0, gp: 2, sp: 0, cp: 0 } }) }), tr = O.freshTracker(ch);
  assert.equal(G.buy(tr, ch, rope, 1, 30).cost, 30);
  assert.equal(G.buy(tr, ch, rope, 1).cost, 50);
  assert.ok(G.buy(tr, ch, odd, 1).error);
  const got = G.buy(tr, ch, odd, 1, 150);
  assert.equal(G.worth(G.view(ch, got.tracker, {}).coins), 50);
  assert.ok(G.buy(tr, ch, odd, 1, 500).error, 'not more than you have');
});

test('page: the major tabs sit above the filters, and the passives have no tab among the actions', () => {
  assert.match(html, /<nav class="pages"[\s\S]*?<nav class="views" v-if="page === 'actions'"/);
  assert.doesNotMatch(html, /prefs\.view === 'gear'/);
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(app, /tabShown\(g\) \{ return g\.key !== 'passive'/);
});
