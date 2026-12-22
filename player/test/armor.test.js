/* The armor you wear and the shields you add move your AC, saves, Speed and checks (recalc.js dress, character.js withGear). */
const nodeTest = require('node:test');
const test = require('../../shared/test/private');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const RC = require('../src/recalc');
const PDF = require('../../shared/src/pdf-text');
const { ROOT, getLibs, character, opt } = require('./helpers');

const rec = (n) => getLibs().gear.find((r) => r.name === n);
/** The character as the app has it, for a tracker. */
function now(base, tr, auto) {
  const added = (tr.gear && tr.gear.added) || [], book = Object.fromEntries(added.map((a) => [a.name, C.bookEntry(a.name, getLibs())])), layer = tr.gear || {};
  const ch = C.withGear(base, added, book, { layer, auto });
  return RC.dress(ch, G.itemsOf(ch, { gear: layer }), layer, auto);
}
/** Adds an armor and puts it on: { tr, ch }. */
function put(base, name, tr0) {
  const a = G.add(tr0 || O.freshTracker(base), base, rec(name), 1), tr = G.wear(a.tracker, now(base, a.tracker), a.key).tracker;
  return { tr, ch: now(base, tr), key: a.key };
}
const wornKey = (ch) => ch.gear.items.find((i) => i.armor && i.place === 'worn').key;
const pdf = (cls) => { const D = path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep; return fs.readdirSync(D).filter((f) => /\.pdf$/.test(f)).map((f) => C.characterFromPdf(PDF.extractLines(fs.readFileSync(D + f)), getLibs())).find((c) => !c.error && c.className === cls); };

nodeTest('nothing changed: the very same character, also after a change is taken back', () => {
  for (const n of ['bard', 'ranger', 'rogue', 'swashbuckler']) {
    const base = character(n), tr = O.freshTracker(base);
    assert.equal(now(base, tr), base, n);
    const k = wornKey(base), off = G.move(tr, base, k, 'carried');
    assert.notEqual(now(base, off).sheet.ac, base.sheet.ac, n);
    assert.equal(now(base, G.move(off, base, k, 'worn')), base, n);
    assert.equal(now(base, G.setCoin(tr, base, 'gp', 3)), base);
  }
});

nodeTest('another armor: AC with its Dexterity cap, and the difference on the file\'s own number', () => {
  // the swashbuckler (level 5, ABP, light armor trained, Dexterity +3): studded leather 2 to leather 1
  const base = character('swashbuckler'), a = put(base, 'Leather Armor');
  assert.equal(a.ch.sheet.ac, base.sheet.ac - 1);
  assert.equal(base.sheet.ac, 23, 'the file\'s stays');
  assert.equal(a.ch.wear.ac.parts.reduce((n, p) => n + p.value, 0), a.ch.sheet.ac);
  assert.equal(a.ch.itemBonuses.ac, base.itemBonuses.ac - 1, 'an effect\'s item bonus is measured against the new armor');
  // full plate, heavy: untrained, so no proficiency or level, Dexterity capped at 0, +6, and +1 by level
  const p = put(base, 'Full Plate');
  assert.equal(p.ch.sheet.ac, 10 + 0 + 0 + 6 + 1);
  assert.equal(p.ch.wear.rank, 0);
  // one suit at a time: the other is carried, and back again
  const items = G.itemsOf(p.ch, p.tr).filter((i) => i.armor && i.place === 'worn');
  assert.deepEqual(items.map((i) => i.name), ['Full Plate']);
  assert.equal(now(base, G.wear(p.tr, p.ch, wornKey(base)).tracker).sheet.ac, 23);
});

nodeTest('no armor: unarmored defense, with the level\'s bonus still there under ABP', () => {
  const base = character('swashbuckler'), ch = now(base, G.move(O.freshTracker(base), base, wornKey(base), 'carried'));
  assert.equal(ch.sheet.ac, 21);
  assert.equal(ch.unarmored, true);
  const rogue = character('rogue');
  assert.equal(now(rogue, G.move(O.freshTracker(rogue), rogue, wornKey(rogue), 'carried')).sheet.ac, rogue.sheet.ac - 1);
});

nodeTest('runes on armor count without ABP, and only while it is invested', () => {
  const base = character('bard'), k = wornKey(base), tr = O.freshTracker(base);      // +1 studded leather, runes
  const un = now(base, G.invest(tr, base, k, false).tracker);
  assert.equal(un.sheet.ac, base.sheet.ac - 1);
  assert.match(un.wear.notes.join(), /until you invest/);
  assert.equal(now(base, RC.setAbp(G.invest(tr, base, k, false).tracker, base, true)), base, 'by level it doesn\'t matter');
  // a listed armor with runes of its own: potency 1 and resilient 1, once invested
  const r = getLibs().gear.find((x) => x.kind === 'armor' && x.category === 'light' && x.runes && x.runes.potency && x.runes.resilient && (x.traits || []).includes('invested'));
  const a = put(base, r.name), on = now(base, G.invest(a.tr, a.ch, a.key, true).tracker);
  assert.equal(on.sheet.ac - a.ch.sheet.ac, r.runes.potency);
  assert.equal(on.sheet.saves.will, base.sheet.saves.will + r.runes.resilient);
  assert.equal(a.ch.sheet.saves.will, base.sheet.saves.will);
});

nodeTest('Speed and check penalties: by Strength, never on an attack, and by trait', () => {
  const base = character('rogue'), a = put(base, 'Half Plate'), land = (ch) => ch.sheet.speeds.find((s) => s.type === 'land').value;     // Strength +2, needs +3
  assert.equal(land(a.ch), land(base) - 10);
  const ctx = O.contextOf(a.tr, a.ch), at = (n) => O.rollFor(opt(a.ch, n), ctx), was = (n) => O.rollFor(opt(base, n), O.contextOf(O.freshTracker(base), base));
  assert.equal(at('Hide').bonus, was('Hide').bonus - 3);
  assert.deepEqual(at('Hide').mods.filter((m) => m.applied).map((m) => m.label), ['Half Plate (check penalty)']);
  assert.equal(at('Trip').bonus, was('Trip').bonus, 'an attack');
  assert.equal(at('Demoralize').bonus, was('Demoralize').bonus);
  const suit = (traits, str) => RC.dress(Object.assign({}, base, { sheet: Object.assign({}, base.sheet, { abilityMods: Object.assign({}, base.sheet.abilityMods, { str }) }) }),
    G.itemsOf(a.ch, a.tr).map((i) => (i.key === a.key ? Object.assign({}, i, { traits }) : i)), a.tr.gear).wear;
  assert.deepEqual(suit([], 3).checks, {});
  assert.deepEqual(suit(['noisy'], 3).checks, { stealth: -3 });
  assert.deepEqual(suit(['flexible'], 2).checks, { stealth: -3, thievery: -3 });
  assert.equal(suit([], 3).speed.value, land(base) - 5);
  assert.equal(suit(['hindering'], 3).speed.value, land(base) - 10);
  // Unburdened Iron: no armor slows you
  assert.equal(land(RC.dress(Object.assign({}, base, { maths: Object.assign({}, base.maths, { iron: true }) }), G.itemsOf(a.ch, a.tr), a.tr.gear)), land(base));
});

nodeTest('the switch off: the numbers stay, and what would change is still told', () => {
  const base = character('swashbuckler'), a = put(base, 'Leather Armor'), off = now(base, a.tr, false);
  assert.equal(off.sheet, base.sheet);
  assert.equal(off.itemBonuses, base.itemBonuses);
  assert.deepEqual([off.wear.off, off.wear.ac.value], [true, 22]);
  assert.deepEqual(RC.armorCheck(off, 'stealth', []), []);
});

nodeTest('an added shield: draw it, raise it, block with it, and its weight', () => {
  const base = character('rogue');                    // no shield in the file
  assert.ok(!O.statesFor(base).some((s) => s.key === 'shieldRaised'));
  const a = G.add(O.freshTracker(base), base, rec('Steel Shield'), 1).tracker, ch = now(base, a), id = 'gear:a:steel-shield';
  assert.ok(O.statesFor(ch).some((s) => s.key === 'shieldRaised'));
  const empty = Object.assign({}, a, { held: [] }), held = O.draw(empty, ch, id, 1).tracker, sh = O.loadout(ch, held.held).shield;
  assert.deepEqual([sh.name, sh.ac, sh.hardness, sh.hp], ['Steel Shield', 2, 5, 20]);
  assert.equal(O.loadout(ch, empty.held).shield, null);
  const up = Object.assign({}, held, { states: Object.assign({}, held.states, { shieldRaised: true }) });
  assert.deepEqual(O.shieldMods(ch, up, { kind: 'ac', key: 'ac' }).map((m) => m.value), [2]);
  assert.equal(O.stow(up, ch, id).tracker.states.shieldRaised, false);
  // off, it stays in hand as a thing you hold
  const off = now(base, a, false);
  assert.equal(O.loadout(off, held.held).held[0].name, 'Steel Shield');
  assert.equal(O.loadout(off, held.held).shield, null);
  // a buckler takes no hand, by its name or its text; "similar in size to a buckler" is none
  const t2 = ['Buckler', 'Shield of Silent Words', 'Heavy Rondache', 'Tower Shield'].reduce((t, n) => G.add(t, base, rec(n), 1).tracker, a), c2 = now(base, t2);
  assert.deepEqual(c2.shields.map((s) => s.buckler), [false, true, true, false, false]);
  const tower = O.draw(Object.assign({}, t2, { held: [] }), c2, 'gear:a:tower-shield', 1).tracker;
  assert.equal(O.speedBonus(c2, tower).delta, -5);
  assert.equal(O.speedBonus(c2, Object.assign({}, tower, { held: [] })).delta, 0);
});

test('a PDF: the same kind of armor from its own AC, another kind once the player says', () => {
  const base = pdf('Gunslinger'), a = put(base, 'Studded Leather Armor');              // +1 leather
  assert.equal(a.ch.sheet.ac, base.sheet.ac + 1 - Math.max(0, base.sheet.abilityMods.dex - 3));
  const h = put(base, 'Half Plate');
  assert.equal(h.ch.wear.ask, 'heavy');
  assert.equal(h.ch.sheet.ac, base.sheet.ac, 'nothing guessed');
  const said = now(base, RC.setProficiency(h.tr, { cat: 'heavy' }, 2));
  assert.equal(said.sheet.ac, 10 + base.level + 2 + Math.min(1, base.sheet.abilityMods.dex) + 5 + 1);
  assert.equal(said.wear.by, 'you');
  // out of the file's half plate, with the Strength for it: 5 feet back, and the AC once unarmored is told
  const f = pdf('Fighter'), off = G.move(O.freshTracker(f), f, wornKey(f), 'carried');
  assert.equal(now(f, off).wear.ask, 'unarmored');
  const bare = now(f, RC.setProficiency(off, { cat: 'unarmored' }, 4));
  assert.deepEqual([bare.sheet.ac, bare.wear.speed], [10 + f.level + 4 + f.sheet.abilityMods.dex + 1, { value: 35, was: 30 }]);
});

nodeTest('armor the item list doesn\'t have: no numbers made up', () => {
  const base = character('rogue'), k = wornKey(base), items = base.gear.items.map((i) => { const c = Object.assign({}, i); if (i.key === k) { delete c.armor; delete c.known; } return c; });
  const odd = Object.assign({}, base, { gear: Object.assign({}, base.gear, { items }) }), a = put(odd, 'Hide Armor');
  assert.match(a.ch.wear.cant, /isn't in the item list/);
  assert.equal(a.ch.sheet, odd.sheet);
});
