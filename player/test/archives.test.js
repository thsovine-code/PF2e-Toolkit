/* Archives of Nethys links (archives.js): what counts as one, and what is read from it. */
const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/archives');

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
