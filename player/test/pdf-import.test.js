const test = require('../../shared/test/private');   // skips on GitHub what needs a private export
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

test('a pet\'s PDF is not a character, and what is not a stat block is refused in plain words', () => {
  assert.match(fromPdf('mannis-pet').error, /pet/);
  assert.strictEqual(fromPdf('mannis-pet').pet, true, 'the app then adds it to a character');
  assert.match(C.characterFromPdf([], getLibs()).error, /stat block/);
});

test('a pet\'s PDF is its owner\'s companion: name, stage, Strikes and Support', () => {
  const pet = C.companionFromPdf(PDF.extractLines(fs.readFileSync(fixture('mannis-pet'))));
  assert.deepStrictEqual([pet.id, pet.name, pet.species, pet.level, pet.mature, pet.hpMax], ['pet-mannis', 'Mannis', 'Mature Bear', 6, true, 62]);
  const ch = C.attachCompanions(fromPdf('stannis'), [pet]);
  const jaws = ch.options.find((o) => o.id === 'pet:pet-mannis:strike:s0'), claw = ch.options.find((o) => o.id === 'pet:pet-mannis:strike:s1');
  assert.deepStrictEqual([jaws.name, jaws.strike.bonus, claw.name, claw.strike.agile], ['Jaws', 12, 'Claw', true]);
  assert.ok(O.extrasOf(ch).some((x) => x.id === 'support:pet-mannis' && x.formula === '1d8' && x.type === 'slashing'));
  assert.match(C.companionFromPdf(PDF.extractLines(fs.readFileSync(fixture('stannis')))).error, /not a pet/);
});

test('a JSON and a PDF of the same character are one character: the PDF updates it', () => {
  assert.strictEqual(fromPdf('stannis').id, C.slug('Stannis Bearathian'));
});

/* A made-up necromancer's stat block, as the PDF reader hands it over: "**bold** plain", ◆ for an action icon. */
const ICON = { '\u25C6': 18, '\u25C6\u25C6': 26 };
function statBlock(rows) {
  return rows.map((row, i) => ({ page: 1, top: 40 + i * 16, items: row.map((t, j) => (ICON[t] ? { type: 'icon', x: 43 + j * 60, px: ICON[t] }
    : { type: 'text', x: 43 + j * 60, bold: t.startsWith('**'), size: 10.5, text: t.replace(/^\*\*/, '') })) }));
}
const NECRO = [['**Mortis', '** Necromancer 7'], ['Medium', ' Human'], ['**Perception ', '+12'], ['**Skills ', 'Occultism +14'],
  ['**Str ', '+0, ', '**Dex ', '+2, ', '**Con ', '+2, ', '**Int ', '+4, ', '**Wis ', '+1, ', '**Cha ', '+0'],
  ['**AC ', '23; ', '**Fort ', '+13, ', '**Ref ', '+11, ', '**Will ', '+13'], ['**HP ', '70'], ['**Speed ', '25 feet'],
  ['**Occult Prepared Spells ', 'DC 25, attack +15; ', '**3rd ', 'Harm (H+2); ', '**2nd ', 'Harm (H+1); ', '**1st ', 'Harm; ', '**Cantrips ', 'Void Warp'],
  ['**Focus Spells ', '(2 points) ', '**Blood Infusion ', '\u25C6\u25C6'],
  ['**Create Thrall ', '\u25C6'], ['**Necrotic Bomb ', '\u25C6\u25C6'], ['**Thrall Charge ', '\u25C6\u25C6']];

test('a PDF\'s spells deal the damage of the rank they are cast at', () => {
  const ch = C.characterFromPdf(statBlock(NECRO), getLibs());
  assert.ok(!ch.error, ch.error);
  const dice = (n) => opt(ch, n).spell.damage.map((d) => d.formula).join('+');
  assert.deepStrictEqual(['Harm', 'Harm (H+1)', 'Harm (H+2)'].map(dice), ['1d8', '2d8', '3d8']);
  assert.strictEqual(O.spellEntries(opt(ch, 'Harm (H+1)'), 4)[0].formula, '4d8', 'in a higher slot it counts up from rank 1 too');
});

test('a PDF names class spells among the actions: they become focus spells with their rules, dice and DC', () => {
  const ch = C.characterFromPdf(statBlock(NECRO), getLibs());
  assert.deepStrictEqual(ch.options.filter((o) => !o.text && !o.strike).map((o) => o.name), [], 'no card without rules');
  const bomb = opt(ch, 'Necrotic Bomb'), use = O.spellUse(ch, {}).byOption;
  assert.deepStrictEqual([bomb.group, bomb.cost, bomb.spell.dc, bomb.spell.save.statistic, bomb.spell.damage], ['spell', 2, 25, 'fortitude', [{ formula: '4d12', type: 'void' }]]);
  assert.strictEqual(use[bomb.id].kind, 'focus', 'it costs a Focus Point');
  const charge = opt(ch, 'Thrall Charge');
  assert.deepStrictEqual([charge.group, charge.cost, charge.spell.cantrip], ['spell', 2, true]);
  assert.match(charge.text, /urge a thrall/);
  assert.ok(!use[charge.id], 'a cantrip costs none');
  assert.ok(opt(ch, 'Thralls') && opt(ch, 'Thrall Strike'), 'Create Thrall is still found on the sheet');
});

test('heightening leaves what each save result deals alone', () => {
  const SP = require('../../shared/src/spells');
  let seen = 0;
  for (const r of getLibs().spells) {
    if (!r.save || r.cantrip || r.rank > 7 || !Object.keys(r.damage || {}).length || (r.traits || []).includes('attack')) continue;
    const card = (rank) => ({ name: r.name, text: r.text, traits: r.traits || [], spell: { rank, castRank: rank, save: r.save, dc: 20, damage: SP.damageAt(r, rank), base: { rank: r.rank, damage: r.damage, heighten: r.heighten } } });
    const shares = (rank) => { const s = O.saveResults(card(rank)); return s && s.results.map((x) => x.share); };
    assert.deepStrictEqual(shares(r.rank + 2), shares(r.rank), r.name);
    seen++;
  }
  assert.ok(seen > 200, String(seen));
});
