const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const C = require('../src/character');
const O = require('../src/options');
const PDF = require('../../shared/src/pdf-text');
const { ROOT, getLibs, opt } = require('./helpers');

const fixture = (n) => path.join(ROOT, 'shared', 'test', 'fixtures', n + '-pathbuilder2e.pdf');
const cache = {};
const fromPdf = (n) => cache[n] || (cache[n] = C.characterFromPdf(PDF.extractLines(fs.readFileSync(fixture(n))), getLibs()));

test('the PDF reader runs in a browser too: no zlib, the browser\'s own unpacking, the same lines', async () => {
  // The file as the page loads it: no module, no require, no Buffer; only what a browser has.
  const page = { DecompressionStream, Uint8Array, Map, Set, Error, Promise };
  page.self = page;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'shared', 'src', 'pdf-text.js'), 'utf8'), page);
  assert.ok(page.PF2EPdfText, 'window.PF2EPdfText');
  const bytes = fs.readFileSync(fixture('stannis'));
  const inBrowser = await page.PF2EPdfText.extractLinesAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(inBrowser)), JSON.parse(JSON.stringify(PDF.extractLines(bytes))));
  await assert.rejects(page.PF2EPdfText.extractLinesAsync(new Uint8Array([104, 105])), /not a PDF/, 'refused in plain words');
  assert.strictEqual((await PDF.extractLinesAsync(bytes)).length, 65, 'and in Node, through zlib');
});

test('a fighter from a PDF: numbers, Strikes with their traits and hands, feats matched to the reference lists', () => {
  const ch = fromPdf('stannis');
  assert.ok(!ch.error, ch.error);
  assert.deepStrictEqual([ch.name, ch.className, ch.level, ch.sheet.ac, ch.sheet.hp, ch.fromPdf], ['Stannis Bearathian', 'Fighter', 6, 25, 88, true]);
  const sword = opt(ch, 'Bastard Sword');
  assert.ok(sword, 'named as the GM Aid\'s roller names it, without "+1 Striking"');
  assert.deepStrictEqual(sword.strike.hands, { hold: 1, strike: 1, twoHand: 12 }, 'found in the gear list under its runes');
  assert.strictEqual(sword.strike.potency, 1, 'its potency rune still read from the full name');
  assert.ok(opt(ch, 'Light Hammer').traits.includes('thrown-20-ft'), 'the PDF\'s own traits are kept');
  assert.deepStrictEqual([opt(ch, 'Double Slice').cost, opt(ch, 'Double Slice').source], [2, 'Class feat']);
  assert.strictEqual(opt(ch, 'Shield Block').source, 'General feat');
  assert.ok(opt(ch, 'Titan Wrestler'), 'a feat the PDF only names is looked up');
  assert.ok(opt(ch, 'Fighter Weapon Mastery'), 'and a class feature among its specials');
  assert.ok(!ch.unmatched.some((u) => /ABP/.test(u.name)), 'automatic bonus progression steps are not features');
  assert.ok(opt(ch, 'Stride') && opt(ch, 'Trip'), 'the basic actions');
  assert.deepStrictEqual(O.freshTracker(ch).held, [{ id: sword.id, hands: 1 }], 'starts with the first weapon drawn');
});

test('a PDF: an ability the lists lack keeps its own text, items are Items, and the player\'s notes stay out', () => {
  const hk = fromPdf('huskatha');
  assert.deepStrictEqual([opt(hk, 'Hunt Prey').cost, opt(hk, 'Hunt Prey').group], [1, 'feat'], 'a class feature the PDF shows as an action is one');
  assert.strictEqual(opt(hk, 'Gecko Potion').source, 'Item');
  const own = opt(hk, 'Precision Damage');
  assert.strictEqual(own.source, 'From your PDF');
  assert.strictEqual(own.text, 'Hunter\'s Edge 2d8', 'its text as the PDF prints it');
  assert.match(opt(hk, 'Gecko Potion').text, /^Activate Interact A gecko potion/);
  assert.ok(opt(hk, 'Wild Stride'), 'the last special, cut where the notes begin');
  assert.ok(!hk.unmatched.some((u) => /Notes|Drake/.test(u.name)), hk.unmatched.map((u) => u.name).join(' | '));
  assert.ok(!hk.unmatched.some((u) => u.name === 'Gravity Weapon'), 'a focus spell has its card, so it is not missing');
  assert.strictEqual(O.spellUse(hk, {}).byOption[opt(hk, 'Gravity Weapon').id].kind, 'focus', 'Focus Points from the PDF');
  assert.deepStrictEqual(O.extrasOf(hk).map((x) => x.name).includes('Precision edge'), true, 'strike extras from class and level');

  const sp = fromPdf('sprocket');
  assert.deepStrictEqual(sp.shields.map((s) => [s.name, s.ac, s.buckler]), [['Buckler', 1, true]], 'a shield from the items, without its stats in the name');
  assert.deepStrictEqual(opt(sp, 'Fist').strike.hands, { hold: 0, strike: 0, twoHand: null });
});

test('a pet\'s PDF and what is not a stat block are refused in plain words', () => {
  assert.match(fromPdf('mannis-pet').error, /pet/);
  assert.match(C.characterFromPdf([], getLibs()).error, /stat block/);
});

test('a JSON and a PDF of the same character are one character: the PDF updates it', () => {
  assert.strictEqual(fromPdf('stannis').id, C.slug('Stannis Bearathian'));
});
