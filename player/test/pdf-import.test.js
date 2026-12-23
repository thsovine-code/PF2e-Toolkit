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
  const bytes = fs.readFileSync(fixture('fighter6'));
  const inBrowser = await page.PF2EPdfText.extractLinesAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.deepStrictEqual(JSON.parse(JSON.stringify(inBrowser)), JSON.parse(JSON.stringify(PDF.extractLines(bytes))));
  await assert.rejects(page.PF2EPdfText.extractLinesAsync(new Uint8Array([104, 105])), /not a PDF/, 'refused in plain words');
  assert.strictEqual((await PDF.extractLinesAsync(bytes)).length, 65, 'and in Node, through zlib');
});

test('a fighter from a PDF: numbers, Strikes with their traits and hands, feats matched to the reference lists', () => {
  const ch = fromPdf('fighter6');
  assert.ok(!ch.error, ch.error);
  assert.deepStrictEqual([ch.name, ch.className, ch.level, ch.sheet.ac, ch.sheet.hp, ch.fromPdf], [test.nameOf('fighter6'), 'Fighter', 6, 25, 88, true]);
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
  const hk = fromPdf('ranger15');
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

  const sp = fromPdf('gunslinger5');
  assert.deepStrictEqual(sp.shields.map((s) => [s.name, s.ac, s.buckler]), [['Buckler', 1, true]], 'a shield from the items, without its stats in the name');
  assert.deepStrictEqual(opt(sp, 'Fist').strike.hands, { hold: 0, strike: 0, twoHand: null });
});

test('a pet\'s PDF is not a character, and what is not a stat block is refused in plain words', () => {
  assert.match(fromPdf('bear-pet').error, /pet/);
  assert.strictEqual(fromPdf('bear-pet').pet, true, 'the app then adds it to a character');
  assert.match(C.characterFromPdf([], getLibs()).error, /stat block/);
});

test('a pet\'s PDF is its owner\'s companion: name, stage, Strikes and Support', () => {
  const pet = C.companionFromPdf(PDF.extractLines(fs.readFileSync(fixture('bear-pet'))));
  const name = test.nameOf('bear-pet').split(' - ')[0], id = 'pet-' + C.slug(name);
  assert.deepStrictEqual([pet.id, pet.name, pet.species, pet.level, pet.mature, pet.hpMax], [id, name, 'Mature Bear', 6, true, 62]);
  const ch = C.attachCompanions(fromPdf('fighter6'), [pet]);
  const jaws = ch.options.find((o) => o.id === 'pet:' + id + ':strike:s0'), claw = ch.options.find((o) => o.id === 'pet:' + id + ':strike:s1');
  assert.deepStrictEqual([jaws.name, jaws.strike.bonus, claw.name, claw.strike.agile], ['Jaws', 12, 'Claw', true]);
  assert.ok(O.extrasOf(ch).some((x) => x.id === 'support:' + id && x.formula === '1d8' && x.type === 'slashing'));
  assert.match(C.companionFromPdf(PDF.extractLines(fs.readFileSync(fixture('fighter6')))).error, /not a pet/);
});

test('a JSON and a PDF of the same character are one character: the PDF updates it', () => {
  assert.strictEqual(fromPdf('fighter6').id, C.slug(test.nameOf('fighter6')));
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

/* The made-up necromancer with more feats named in its PDF. */
const necro = (feats) => C.characterFromPdf(statBlock(NECRO.concat(feats ? [['**Additional Feats ', feats]] : [])), getLibs());

test('Thrall Charge: a thrall\'s Strike with its extra dice, and more for destroying the thrall', () => {
  const ch = necro(), o = opt(ch, 'Thrall Charge'), lo = O.loadout(ch, []);
  let tr = O.freshTracker(ch);
  const dmg = (t) => O.strikeView(o, ch, t, lo).damage.map((d) => d.formula);
  assert.deepStrictEqual([o.group, o.cost, o.strike.bonus, O.kindOf(o)], ['spell', 2, 15, 'class']);
  assert.deepStrictEqual(dmg(tr), ['4d6'], '2d6 for a thrall at level 7, 2d6 more for the charge');
  assert.ok(!O.isSpellAttack(o) && O.vsOf(o) === 'ac');
  tr = O.toggleExtra(tr, ch, 'thrall-destroy');
  assert.deepStrictEqual(dmg(tr), ['4d6', '4'], 'the spell\'s rank on top');
  assert.deepStrictEqual(O.strikeView(opt(ch, 'Thrall Strike'), ch, tr, lo).damage.map((d) => d.formula), ['2d6'], 'not on a plain thrall Strike');
  let after = O.use(tr, o, undefined, { character: ch });
  assert.deepStrictEqual([after.turn.actionsUsed, after.turn.attacks], [2, 1], 'it counts toward the multiple attack penalty');
  after = O.afterStrike(after, ch, o, lo, null);
  assert.deepStrictEqual(dmg(after), ['4d6'], 'that thrall is gone: the switch is off again');
  assert.strictEqual(O.assess(o, O.contextOf(after, ch)).roll.bonus, 10);
  assert.ok(!O.itemsOf(ch).some((i) => i.id === o.id) && !O.offTurnStrikes(ch, Object.assign({ character: ch }, O.freshTracker())).some((s) => s.o.id === o.id));
});

test('Harm: heals the undead or harms the living, by its number of actions', () => {
  const ch = necro(), o = opt(ch, 'Harm (H+2)');
  const cast = (mode, actions, castRank) => O.vitalCast(o, ch, { mode, actions, castRank });
  assert.deepStrictEqual([cast().mode, cast().heals, cast().harms, cast().self], ['harm', 'undead', 'living', false]);
  assert.deepStrictEqual([1, 2, 3].map((n) => cast('heal', n).heal), ['3d8', '3d8+24', '3d8'], 'only two actions add 8 a rank');
  assert.deepStrictEqual([1, 2, 3].map((n) => cast('harm', n).heal), [null, null, '3d8'], 'three actions do both at once');
  assert.deepStrictEqual([1, 2, 3].map((n) => cast('heal', n).where), ['touch', '30 feet', '30-foot emanation']);
  assert.strictEqual(cast('heal', 2, 5).heal, '5d8+40', 'in a higher slot');
  assert.strictEqual(O.vitalCast(opt(ch, 'Necrotic Bomb'), ch), null);
});

test('feats that change Harm: Invert Harm, Overwhelming Harm, Harming Hands', () => {
  const ch = necro('Invert Harm, Overwhelming Harm, Harming Hands'), o = opt(ch, 'Harm (H+2)');
  const v = O.vitalCast(o, ch, { mode: 'heal', actions: 2 });
  assert.deepStrictEqual([v.heals, v.self, v.heal], ['undead or living', true, '3d10+24']);
  assert.match(O.vitalCast(o, ch, { actions: 3 }).where, /60-foot/);
  assert.strictEqual(o.spell.damage[0].formula, '3d10');
  assert.strictEqual(O.spellEntries(o, 5)[0].formula, '5d10');
  assert.strictEqual(opt(ch, 'Void Warp').spell.damage[0].formula, opt(necro(), 'Void Warp').spell.damage[0].formula, 'other spells keep their dice');
});

test('Heal heals the living first, and harms the undead', () => {
  const bard = require('./helpers').character('bard'), v = O.vitalCast(opt(bard, 'Heal'), bard, { actions: 2 });
  assert.deepStrictEqual([v.mode, v.heals, v.harms, v.heal, v.self], ['heal', 'living', 'undead', '1d8+8', true]);
  assert.strictEqual(O.vitalCast(opt(bard, 'Heal'), bard, { mode: 'harm', actions: 2 }).heal, null);
});
