/* Archives of Nethys links (archives.js): what counts as one, and what is read from it. */
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/archives');
const G = require('../src/gear');
const GEAR = require('../../shared/data/reference/gear.json');
const PAGES = require('../../shared/data/reference/archives.json');
const find = (link) => A.find(PAGES, GEAR, A.read(link));

test('archives: an item link gives its page and number, however it is written', () => {
  const is = (text, page, id) => assert.deepEqual(A.read(text), { page, id }, text);
  is('https://2e.aonprd.com/Equipment.aspx?ID=2943', 'Equipment', 2943);
  is('  http://2e.aonprd.com/weapons.aspx?id=8 \n', 'Weapons', 8);
  is('2e.aonprd.com/Armor.aspx?ID=45&Redirected=1', 'Armor', 45);
  is('https://2E.AONPRD.com/Shields.aspx?NoRedirect=1&ID=4#top', 'Shields', 4);
});

test('archives: an ordinary search is no link', () => {
  for (const t of ['', '   ', 'healing potion', 'rope', 'potion: healing', 'look at https://2e.aonprd.com/Equipment.aspx?ID=5', null, undefined]) assert.equal(A.read(t), null, String(t));
});

test('archives: other sites, look-alikes and other pages are turned away in words', () => {
  const no = (text, says) => { const r = A.read(text); assert.ok(r && r.error && r.page === undefined && r.id === undefined, text); assert.match(r.error, says, text); };
  for (const t of ['https://example.com/Equipment.aspx?ID=5', 'https://2e.aonprd.com.example.com/Equipment.aspx?ID=5', 'https://example.com/?u=2e.aonprd.com/Equipment.aspx?ID=5', 'https://2e.aonprd.com@example.com/Equipment.aspx?ID=5',
    'https://me:pw@2e.aonprd.com/Equipment.aspx?ID=5', 'https://2e.aonprd.com:8443/Equipment.aspx?ID=5', 'ftp://2e.aonprd.com/Equipment.aspx?ID=5', 'javascript://2e.aonprd.com/Equipment.aspx?ID=5', 'https://2e-aonprd.com/Equipment.aspx?ID=5']) no(t, /isn't an Archives/);
  no('https://aonprd.com/MagicWeapons.aspx?ID=5', /first edition/);
  no('https://2e.aonprd.com/Spells.aspx?ID=5', /isn't an item's/);
  no('https://2e.aonprd.com/', /isn't an item's/);
  no('https://2e.aonprd.com/x/Equipment.aspx?ID=5', /isn't an item's/);
  no('https://2e.aonprd.com/Equipment.aspx?Category=6', /list of items/);
  for (const id of ['0', '-5', '5.5', '5abc', '1e3', '', '%3Cb%3E', '12345678', '5&ID=6']) no('https://2e.aonprd.com/Equipment.aspx?ID=' + id, /no item number/);
  no('https://', /can't be read/);
});

test('archives: the search link carries the name and nothing else', () => {
  assert.equal(A.searchUrl('Healing Potion (Minor)'), 'https://2e.aonprd.com/Search.aspx?q=Healing%20Potion%20(Minor)');
  const u = new URL(A.searchUrl('A&B #1? +1 "x"'));
  assert.deepEqual([u.host, u.searchParams.get('q'), u.hash], ['2e.aonprd.com', 'A&B #1? +1 "x"', '']);
});

test('archives: a page\'s link gives every version of its item, the lowest first, ready for the catalogue', () => {
  const f = find('https://2e.aonprd.com/Equipment.aspx?ID=2943');
  assert.deepEqual(f.rows.map((r) => r.name), ['Minor', 'Lesser', 'Moderate', 'Greater', 'Major'].map((g) => 'Healing Potion (' + g + ')'));
  assert.equal(G.costOf(f.rows[0], 1), 400);
  assert.deepEqual([f.side, f.says], ['new', 'This link is for the remastered version. The items here are that version too.']);
});

test('archives: an old page\'s link says so, also where the item has a new name', () => {
  const old = find('https://2e.aonprd.com/Equipment.aspx?ID=249');
  assert.ok(old.rows.every((r) => /^Spacious Pouch/.test(r.name)));
  assert.equal(old.says, 'This link is for the old version. The items here are the remastered version.');
  assert.deepEqual(find('https://2e.aonprd.com/Weapons.aspx?ID=8').rows.map((r) => r.name), ['Morningstar']);
});

test('archives: which version is only said when there are two, and a mix is left to each item', () => {
  const gear = [{ name: 'New Lamp', remaster: true }, { name: 'Old Lamp' }, { name: 'Bell', remaster: true }], list = { items: [['New Lamp', 'Equipment 2'], ['Old Lamp', 'Equipment 1'], ['Bell', 'Equipment 3']], pages: { 'Equipment 1': [1], 'Equipment 2': [0], 'Equipment 3': [2] }, linked: { 'Equipment 1': [0] }, old: ['Equipment 1'], new: ['Equipment 2'] };
  const says = (id) => A.find(list, gear, { page: 'Equipment', id }).says;
  assert.match(says(1), /old version\. Each item here says/);
  assert.match(says(2), /remastered version\. The item here is that version too/);
  assert.equal(says(3), '');
  assert.match(A.find(Object.assign({}, list, { new: ['Equipment 1'], old: [], linked: {} }), gear, { page: 'Equipment', id: 1 }).says, /remastered version\. The item here is the old version/);
});

test('archives: a page the list doesn\'t know gives nothing', () => {
  for (const u of ['Equipment.aspx?ID=5139', 'Equipment.aspx?ID=2797', 'Shields.aspx?ID=2943']) assert.equal(find('https://2e.aonprd.com/' + u), null, u);
  assert.equal(A.find({ items: [['Gone', 'Equipment 1']], pages: { 'Equipment 1': [0] } }, GEAR, { page: 'Equipment', id: 1 }), null);
});

test('archives: View on Archives opens the item\'s own page, the old one when ours is, and searches for what the list doesn\'t have', () => {
  const at = (...names) => A.urlFor(PAGES, names).replace('https://2e.aonprd.com/', '');
  assert.equal(at('Healing Potion (Minor)'), 'Equipment.aspx?ID=2943');
  assert.equal(at('longsword', undefined), 'Weapons.aspx?ID=' + PAGES.items.find((x) => x[0] === 'Longsword')[1].split(' ')[1]);
  assert.equal(at('Red Dragon\'s Breath Potion (Young)'), 'Equipment.aspx?ID=185&NoRedirect=1');
  assert.equal(at('Dwarven War Axe'), 'Weapons.aspx?ID=62');                     // ours is remastered: the Archives send you on
  assert.equal(at('Goggles of Night', 'Obsidian Goggles'), at('Obsidian Goggles'));
  assert.equal(at('Copper Pieces'), 'Search.aspx?q=Copper%20Pieces');
  assert.equal(A.urlFor(null, ['Longsword']), A.searchUrl('Longsword'));
  // what opens reads back as the same page
  for (const [n, p] of PAGES.items.filter((x, i) => i % 97 === 0)) { const r = A.read(A.urlFor(PAGES, [n])); assert.equal(r.page + ' ' + r.id, p); }
});
