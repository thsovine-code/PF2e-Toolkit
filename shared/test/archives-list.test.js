/* The list of our items' pages on the Archives of Nethys: how it is matched (import-archives.js), and the one that is shipped. */
const test = require('node:test');
const assert = require('node:assert');
const { keyOf, pageOf, match } = require('../scripts/import-archives');
const GEAR = require('../data/reference/gear.json');
const LIST = require('../data/reference/archives.json');

const rec = (id, name, o) => pageOf(Object.assign({ 'game-obj': 'Equipment', aonid: id, name, sources: [{ name: (o && o.book) || 'Core' }], stat_block: { level: o && o.level, variants: ((o && o.kinds) || []).map(([n, level]) => ({ name: n, level })) } }, o && o.alt ? { alternate_link: { alternate_type: o.alt[0], 'game-obj': 'Equipment', aonid: o.alt[1] } } : {}));
const item = (name, level, source) => ({ name, level, source: 'Pathfinder ' + (source || 'Core') });
/** What a page leads to, by name. */
const on = (r, page, from) => (r.list[from || 'pages'][page] || []).map((i) => r.list.items[i][0]);

test('archives list: only the way a grade or a rank is written may differ', () => {
  for (const [a, b] of [['Lesser Spider Satchel', 'Spider Satchel (Lesser)'], ['Wand of Mercy (4th-rank)', 'Wand of Mercy (4th-Rank Spell)'], ['Magic Wand (1st-Level Spell)', 'Magic Wand (1st-Rank Spell)'], ['Arboreal Wand (Rank 2)', 'Arboreal Wand (2nd-Rank Spell)'], ['Niyah\u00e1at', 'Niyahaat'], ['Lovers\' Ink', 'Lover\u2019s Ink']]) assert.equal(keyOf(a), keyOf(b), a);
  for (const [a, b] of [['Wand of Mercy (4th-rank)', 'Wand of Mercy (5th-rank)'], ['Hag Eye', 'Hag Eye (Smoky)'], ['Weapon Potency (+1)', 'Weapon Potency (+2)'], ['Calvary Lance', 'Cavalry Lance']]) assert.notEqual(keyOf(a), keyOf(b), a);
});

test('archives list: a page gives all its versions; another level in another book is not the item', () => {
  const r = match([item('Potion (Minor)', 1), item('Potion (Lesser)', 3), item('Rope', 0), item('Lamp', 4, 'New Book'), item('Bell', 2)], [rec(5, 'Potion', { level: 1, kinds: [['Potion (Minor)', 1], ['Lesser Potion', 3]] }), rec(6, 'Lamp', { level: 9 }), rec(7, 'Bell', { level: 1 })]);
  assert.deepEqual(on(r, 'Equipment 5'), ['Potion (Lesser)', 'Potion (Minor)']);
  assert.deepEqual(on(r, 'Equipment 7'), ['Bell']);   // the same book: an erratum
  assert.equal(r.list.pages['Equipment 6'], undefined);
  assert.deepEqual([r.left.items.map((x) => x.name), r.left.levels.map((x) => x.name)], [['Rope', 'Lamp'], ['Lamp']]);
});

test('archives list: an old page leads to the remastered item when it was renamed, and both know which they are', () => {
  const r = match([Object.assign(item('Spacious Pouch', 4), { remaster: true }), Object.assign(item('Rope', 0), { remaster: true })],
    [rec(1, 'Bag of Holding', { level: 4, alt: ['remastered', 2] }), rec(2, 'Spacious Pouch', { level: 4, alt: ['legacy', 1] }), rec(3, 'Rope', { level: 0, alt: ['remastered', 4] }), rec(4, 'Rope', { level: 0, alt: ['legacy', 3] })]);
  assert.deepEqual([on(r, 'Equipment 1'), on(r, 'Equipment 1', 'linked'), on(r, 'Equipment 2')], [[], ['Spacious Pouch'], ['Spacious Pouch']]);
  assert.deepEqual([r.list.old, r.list.new], [['Equipment 1', 'Equipment 3'], ['Equipment 2', 'Equipment 4']]);
  assert.deepEqual(r.list.items, [['Rope', 'Equipment 4'], ['Spacious Pouch', 'Equipment 2']]);
  // ours is the old one: its page is, and is marked so
  assert.deepEqual(match([item('Horn', 1)], [rec(1, 'Horn', { level: 1, alt: ['remastered', 2] }), rec(2, 'Trumpet', { level: 1, alt: ['legacy', 1] })]).list.items, [['Horn', 'Equipment 1', 1]]);
});

test('archives list: one kind of a page\'s item needs its book and level; a pair by hand is checked as well', () => {
  const pages = [rec(1, 'Crown', { level: 4 }), rec(2, 'Calvary Lance', { level: 6 })], gear = [item('Crown (Animal)', 4), item('Crown (Fury)', 5), item('Crown (Giant)', 4, 'New Book'), item('Cavalry Lance', 6)];
  const r = match(gear, pages, [{ ours: 'Cavalry Lance', page: 'Equipment 2' }, { ours: 'Crown \\(Fury\\)', page: 'Equipment 1' }, { ours: 'Hat', page: 'Equipment 1' }]);
  assert.deepEqual([on(r, 'Equipment 1'), on(r, 'Equipment 2')], [['Crown (Animal)'], ['Cavalry Lance']]);
  assert.equal(r.left.refused.length, 2);
});

test('archives list: the shipped one fits our items, and holds only pages, numbers and our names', () => {
  const names = new Set(GEAR.map((r) => r.name)), page = /^(?:Equipment|Weapons|Armor|Shields) [1-9]\d*$/;
  assert.deepEqual(Object.keys(LIST).sort(), ['items', 'linked', 'new', 'old', 'pages']);
  assert.ok(LIST.items.length > 5000);
  assert.equal(new Set(LIST.items.map((x) => x[0])).size, LIST.items.length);
  for (const x of LIST.items) assert.ok(x.length === 2 || (x.length === 3 && x[2] === 1 && LIST.old.includes(x[1])), x[0]);
  for (const [n, p] of LIST.items) assert.ok(names.has(n) && page.test(p) && LIST.pages[p].some((i) => LIST.items[i][0] === n), n);
  for (const t of [LIST.pages, LIST.linked]) for (const [p, is] of Object.entries(t)) assert.ok(page.test(p) && is.length && is.every((i) => Number.isInteger(i) && LIST.items[i]), p);
  for (const p of LIST.old.concat(LIST.new)) assert.ok(page.test(p) && (LIST.pages[p] || LIST.linked[p]), p);
  const at = (p) => (LIST.pages[p] || LIST.linked[p]).map((i) => LIST.items[i][0]);
  assert.deepEqual(at('Equipment 2943').length, 5);
  assert.ok(at('Weapons 8').includes('Morningstar') && at('Armor 8').includes('Scale Mail') && at('Equipment 249').includes('Spacious Pouch (Type I)'));
});
