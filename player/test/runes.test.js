/* Runes the player adds, upgrades or takes off (recalc.js readRunes, reforge; gear.js setRunes, runesCost), and handwraps. */
const nodeTest = require('node:test');
const test = require('../../shared/test/private');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const RC = require('../src/recalc');
const { ROOT, getLibs, character } = require('./helpers');

const rec = (n) => getLibs().gear.find((r) => r.name === n);
const price = (n) => { const p = G.priceOf(rec(n)); return p ? p.cp : null; };
function now(base, tr, auto) {
  const added = (tr.gear && tr.gear.added) || [], book = Object.fromEntries(added.map((a) => [a.name, C.bookEntry(a.name, getLibs())])), layer = tr.gear || {};
  const ch = C.withGear(base, added, book, { layer, auto }), items = G.itemsOf(ch, { gear: layer });
  return RC.dress(RC.reforge(ch, items, layer, auto), items, layer, auto);
}
const item = (ch, tr, k) => G.itemsOf(ch, tr).find((i) => i.key === k);
const strike = (ch, id) => ch.options.find((o) => o.id === id).strike;
const w = (potency, striking, ...property) => ({ potency, striking, property });
const NAMES = getLibs().gear.filter((r) => /^etched/.test(r.usage || '')).map((r) => r.name);

nodeTest('runes read from a name, and put back in one', () => {
  const read = (n, r, armor) => { const x = RC.readRunes(n, NAMES, r && rec(r), armor); return [x.plain, x.runes.potency, x.runes[armor ? 'resilient' : 'striking'], x.runes.property]; };
  assert.deepEqual(read('+2 Striking (Greater) Fearsome (Greater) Grievous Cold Iron (Low-Grade) Guisarme', 'Guisarme'), ['Cold Iron (Low-Grade) Guisarme', 2, 2, ['Fearsome (Greater)', 'Grievous']]);
  assert.deepEqual(read('+2 Armor Resilient (Greater) Gliding Energy Resistant (Greater) - Cold Studded Leather', 'Studded Leather Armor', true), ['Studded Leather', 2, 2, ['Gliding', 'Energy Resistant (Greater) - Cold']]);
  assert.deepEqual(read('+1 Leather', 'Leather Armor', true), ['Leather', 1, 0, []]);
  assert.deepEqual(read('Holy Water'), ['Holy Water', 0, 0, []]);
  assert.equal(RC.runedName(w(2, 2, 'Flaming'), 'Flail'), '+2 Striking (Greater) Flaming Flail');
  assert.equal(RC.runeKey('greaterGhostTouch'), RC.runeKey('Ghost Touch (Greater)'));
});

nodeTest('other runes on the file\'s weapon: attack, dice and property damage move by the difference', () => {
  const base = character('rogue'), tr = O.freshTracker(base), k = 'g:1-phalanx-piercer', id = 'strike:s1', was = strike(base, id);      // +1, runes
  const a = G.setRunes(tr, base, k, w(2, 2, 'Flaming')), ch = now(base, a.tracker), s = strike(ch, id);
  assert.equal(s.bonus, was.bonus + 1);
  assert.deepEqual(s.damage, [{ formula: '3d10+1', type: 'piercing' }, { formula: '1d6', type: 'fire', label: 'Flaming' }]);
  assert.equal(ch.itemBonuses.strikes.s1, base.itemBonuses.strikes.s1 + 1, 'an effect\'s item bonus is measured against it');
  assert.equal(item(ch, a.tracker, k).name, '+2 Striking (Greater) Flaming Phalanx Piercer');
  assert.equal(item(ch, a.tracker, k).changed, true);
  assert.deepEqual(strike(base, id), was, 'the file\'s stays');
  assert.equal(now(base, G.setRunes(a.tracker, base, k, w(1, 0)).tracker), base, 'put back: the very same character');
  const off = now(base, a.tracker, false);
  assert.equal(off.options, base.options);
  assert.equal(off.runed[k][0].bonus, was.bonus + 1, 'still told');
  assert.equal(now(base, G.setRunes(tr, base, k, w(0, 0)).tracker).options.find((o) => o.id === id).strike.bonus, was.bonus - 1);
});

nodeTest('Automatic Bonus Progression: only property runes do anything, and the file\'s own come off', () => {
  const base = character('ranger'), tr = O.freshTracker(base), k = 'g:1-striking-flaming-dandpatta', was = strike(base, 'strike:s1');
  const bare = strike(now(base, G.setRunes(tr, base, k, w(3, 3)).tracker), 'strike:s1');
  assert.deepEqual([bare.bonus, bare.damage], [was.bonus, was.damage.slice(0, 1)]);
  const more = strike(now(base, G.setRunes(tr, base, k, w(1, 1, 'Flaming (Greater)', 'Wounding')).tracker), 'strike:s1');
  assert.deepEqual(more.damage.slice(1).map((d) => [d.formula, d.type, !!d.persistent]), [['1d6', 'fire', false], ['1d6', 'bleed', true]]);
  const g = now(base, G.setRunes(tr, base, 'g:1-striking-grievous-gill-hook', w(1, 1)).tracker);
  assert.deepEqual([strike(base, 'strike:s0').grievous, strike(g, 'strike:s0').grievous], [true, false]);
});

nodeTest('an added weapon with runes, and one more of it plain', () => {
  const base = character('rogue'), a = G.add(O.freshTracker(base), base, rec('Longsword'), 1), plain = strike(now(base, a.tracker), 'gear:a:longsword');
  const r = G.setRunes(a.tracker, now(base, a.tracker), a.key, w(1, 1, 'Frost')), ch = now(base, r.tracker), s = strike(ch, 'gear:a:longsword');
  assert.equal(s.bonus, plain.bonus + 1);
  assert.match(s.damage[0].formula, /^2d8/);
  assert.equal(s.damage[1].type, 'cold');
  const b = G.add(r.tracker, ch, rec('Longsword'), 1), both = now(base, b.tracker);
  assert.equal(b.key, 'a:longsword:2');
  assert.equal(strike(both, 'gear:a:longsword:2').bonus, plain.bonus);
  assert.equal(strike(both, 'gear:a:longsword').bonus, s.bonus);
  assert.equal(G.remove(b.tracker, both, b.key).gear.added.length, 1);
});

nodeTest('one of several gets them, as an item of its own', () => {
  const base = character('swashbuckler'), tr = O.freshTracker(base), k = 'g:1-striking-bola', r = G.setRunes(tr, base, k, w(1, 1, 'Shock')), ch = now(base, r.tracker);
  assert.equal(r.split, true);
  assert.deepEqual([item(ch, r.tracker, k).n, item(ch, r.tracker, r.key).n, item(ch, r.tracker, r.key).name], [2, 1, '+1 Striking Shock Bola']);
  assert.equal(strike(ch, 'strike:s2'), strike(base, 'strike:s2'));
  assert.deepEqual(strike(ch, 'gear:' + r.key).damage.map((d) => d.type), ['bludgeoning', 'electricity']);
});

nodeTest('armor: potency and resilient, once invested, on the file\'s own suit', () => {
  const base = character('rogue'), tr = O.freshTracker(base), r = G.setRunes(tr, base, 'g:leather', { potency: 2, resilient: 1, property: [] }), a = now(base, r.tracker);
  assert.equal(a.sheet.ac, base.sheet.ac);
  assert.match(a.wear.notes.join(), /until you invest/);
  const inv = G.invest(r.tracker, a, 'g:leather', true), on = now(base, inv.tracker);
  assert.deepEqual([on.sheet.ac, on.sheet.saves.reflex, on.itemBonuses.reflex], [base.sheet.ac + 2, base.sheet.saves.reflex + 1, (base.itemBonuses.reflex || 0) + 1]);
  assert.equal(on.wear.same, true);
  // the bard's +1 taken off
  const b = character('bard'), k = b.gear.items.find((i) => i.armor).key;
  assert.equal(now(b, G.setRunes(O.freshTracker(b), b, k, { potency: 0, resilient: 0, property: [] }).tracker).sheet.ac, b.sheet.ac - 1);
  // by level, they change nothing
  const s = character('swashbuckler'), sk = s.gear.items.find((i) => i.armor).key;
  assert.equal(now(s, G.setRunes(O.freshTracker(s), s, sk, { potency: 3, resilient: 2, property: [] }).tracker), s);
});

nodeTest('handwraps: their runes on unarmed attacks, worn and invested', () => {
  const base = character('bard'), un = base.options.find((o) => o.strike && o.strike.unarmed), was = un.strike;      // runes, none on the fists
  const a = G.add(O.freshTracker(base), base, rec('Handwraps of Mighty Blows'), 1), full = now(base, a.tracker);
  assert.equal(strike(full, un.id), was, 'not invested yet');
  const inv = G.invest(a.tracker, full, a.key, true).tracker;
  assert.equal(strike(now(base, inv), un.id).bonus, was.bonus + 1);
  const r = G.setRunes(inv, now(base, inv), a.key, w(1, 1, 'Flaming')).tracker, ch = now(base, r), s = strike(ch, un.id);
  assert.deepEqual([s.bonus, s.damage.map((d) => d.formula)], [was.bonus + 1, ['2d6+1', '1d6']]);
  assert.equal(ch.runed[a.key][0].name, un.name);
  assert.equal(strike(now(base, G.move(r, ch, a.key, 'carried')), un.id), was);
  assert.ok(!ch.options.some((o) => o.id === 'gear:' + a.key), 'no Strike of their own');
});

nodeTest('a pair in the file: its runes are the Fist\'s, and taking it off takes them away', () => {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'player', 'data', 'examples', fs.readdirSync(path.join(ROOT, 'player', 'data', 'examples')).find((f) => /bard/.test(f)))));
  j.build.weapons = [{ name: 'Fist', qty: 1, prof: 'unarmed', die: 'd4', pot: 1, str: 'striking', display: '+1 Striking Fist', runes: [], damageType: 'B', attack: 12, damageBonus: 1, extraDamage: [] }];
  j.build.equipment = (j.build.equipment || []).concat([['Handwraps of Mighty Blows', 1, 'Invested']]);
  const base = C.buildCharacter(j, getLibs()), i = base.gear.items.find((x) => x.wraps), tr = O.freshTracker(base), id = base.options.find((o) => o.strike && o.strike.unarmed).id;
  assert.deepEqual(i.runes, w(1, 1));
  assert.equal(now(base, tr), base);
  const off = strike(now(base, G.invest(tr, base, i.key, false).tracker), id);
  assert.deepEqual([off.bonus, off.damage[0].formula], [11, '1d4+1']);
  assert.equal(strike(now(base, G.setRunes(tr, base, i.key, w(2, 1)).tracker), id).bonus, 13);
});

nodeTest('what it costs: the difference for an upgrade, nothing back', () => {
  const cost = (a, b, armor) => G.runesCost(a, b, armor, price) / 100;
  assert.equal(cost(w(1, 0), w(1, 1)), 65);
  assert.equal(cost(w(1, 1), w(2, 2)), 935 - 35 + 1065 - 65);
  assert.equal(cost(w(1, 1, 'Flaming'), w(1, 1, 'Flaming (Greater)')), 6500 - 500);
  assert.equal(cost(w(1, 1, 'Flaming'), w(1, 1, 'Frost')), 500);
  assert.equal(cost(w(3, 3, 'Flaming'), w(0, 0)), 0);
  assert.equal(cost({ potency: 0, resilient: 0 }, { potency: 1, resilient: 1 }, true), 160 + 340);
  assert.equal(G.runesCost(w(0, 0), w(0, 0, 'Made Up'), false, (n) => (n === 'Made Up' ? null : price(n))), null);
  const base = character('rogue'), tr = O.freshTracker(base), k = 'g:1-phalanx-piercer';
  const paid = G.setRunes(G.setCoin(tr, base, 'gp', 100), base, k, w(1, 1), 6500);
  assert.equal(paid.tracker.gear.coins.gp, 35);
  assert.match(G.setRunes(G.setCoin(tr, base, 'gp', 10), base, k, w(1, 1), 6500).error, /too little/);
});

nodeTest('which property runes fit', () => {
  const fits = (r, what) => RC.runeFits(rec(r), what), sword = { rec: rec('Longsword') }, bow = { rec: rec('Longbow') }, club = { rec: rec('Club') };
  assert.deepEqual(['Flaming', 'Keen', 'Crushing', 'Returning', 'Trudd\'s Strength', 'Slick', 'Striking', 'Mythic Striking'].map((r) => fits(r, sword)), [true, true, false, false, false, false, false, false]);
  assert.deepEqual(['Flaming', 'Keen', 'Extending'].map((r) => fits(r, bow)), [true, false, false]);
  assert.deepEqual([fits('Crushing', club), fits('Returning', club), fits('Keen', club)], [true, true, false]);
  assert.deepEqual(['Slick', 'Fortification', 'Flaming', 'Resilient'].map((r) => fits(r, { armor: 'light' })), [true, false, false, false]);
  assert.equal(fits('Fortification', { armor: 'medium' }), true);
});

nodeTest('imported again: your runes are kept, and the window says where the file differs', () => {
  const base = character('rogue'), k = 'g:1-phalanx-piercer', tr = G.setRunes(O.freshTracker(base), base, k, w(2, 1)).tracker, rows = G.differences(now(base, tr), tr, base);
  assert.deepEqual(rows.map((r) => [r.kind, r.mine, r.file, r.fileChanged]), [['item', '1, carried, +2 Striking', '1, carried, +1', false]]);
  assert.deepEqual(G.settle(tr, base, rows, {}).gear.items[k].runes, w(2, 1));
  assert.equal(G.settle(tr, base, rows, { [k]: 'file' }).gear.items[k], undefined);
});

test('a PDF: the runes in the name, moved by the difference', () => {
  const PDF = require('../../shared/src/pdf-text'), D = path.join(ROOT, 'shared', 'test', 'fixtures') + path.sep;
  const base = fs.readdirSync(D).filter((f) => /\.pdf$/.test(f)).map((f) => C.characterFromPdf(PDF.extractLines(fs.readFileSync(D + f)), getLibs())).find((c) => c.className === 'Fighter');
  const k = 'g:1-striking-dogslicer', r = G.setRunes(O.freshTracker(base), base, k, w(1, 1, 'Frost')).tracker, s = strike(now(base, r), 'strike:s1');
  assert.deepEqual([s.bonus, s.damage.map((d) => d.formula + ' ' + d.type)], [17, ['2d6+4 slashing', '1d6 cold']]);
  const runes = strike(now(base, RC.setAbp(G.setRunes(r, base, k, w(2, 2, 'Frost')).tracker, base, false)), 'strike:s1');
  assert.deepEqual([runes.bonus, runes.damage[0].formula], [18, '3d6+4']);
});
