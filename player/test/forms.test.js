/* Battle forms (player/src/forms.js): the shapes on a card, what taking one gives, and playing in one. */
const test = require('node:test');
const assert = require('node:assert');
const { made, opt, getLibs } = require('./helpers');
const O = require('../src/options');
const F = require('../src/forms');
const AB = require('../src/abilities');

const libs = getLibs();
const druid = (level, more) => made('Druid', level, ['Insect Shape', 'Ferocious Shape', 'Soaring Shape', 'Elemental Shape', 'Dragon Shape', 'Monstrosity Shape', 'Heart of the Kaiju', 'Form Control'],
  Object.assign({ abilities: { str: 18, dex: 14, wis: 20 }, focus: ['Untamed Form'], tradition: 'primal', spells: [[2, ['Animal Form']], [6, ['Dragon Form']]] }, more));
/** The character in a shape of a card: { b: its buffs, tr, ch, view(name) }. */
function into(c, name, label, o2) {
  const { rank, version, add } = o2 || {}, o = opt(c, name), i = o.variants ? o.variants.findIndex((v) => v.label.startsWith(label)) : 0;
  assert.ok(i >= 0, name + ' has ' + label);
  const b = O.buffsOf(O.pickedCard(o, { variant: i }), c, null, rank), made1 = O.EF.make(b[version || 0].make);
  assert.ok(made1.effect, made1.error);
  let tr = O.addEffect(O.freshTracker(c), made1.effect);
  for (const e of add || []) tr = O.addEffect(tr, O.EF.make(e).effect);
  const ch = F.shaped(c, tr.effects);
  return { b, tr, ch, card: (n) => ch.options.find((x) => x.name === n), view: (n) => O.assess(ch.options.find((x) => x.name === n), O.contextOf(tr, ch)),
    damage: (n) => { const s = ch.options.find((x) => x.name === n); return O.strikeView(s, ch, tr, O.loadout(ch, tr.held)).damage; } };
}

test('forms: every shape makes a form with a time, an AC and a way out', () => {
  let n = 0;
  for (const [spell, shapes] of Object.entries(libs.forms)) for (const s of shapes) {
    assert.ok(s.ranks.length, spell + ' ' + s.shape);
    for (const r of s.ranks) for (const st of r.strikes) { n++; assert.ok(st.name && (st.dice || st.does), spell + ' ' + s.shape + ' ' + st.name); }
  }
  assert.ok(n > 300);
  const c = druid(20), o = opt(c, 'Untamed Form');
  o.forms.forEach((f, i) => {
    const b = O.buffsOf(O.pickedCard(o, { variant: i }), c, null);
    assert.ok(b.length && b.every((x) => x.make.form && O.EF.make(x.make).effect), f.label);
    const ch = F.shaped(c, O.addEffect(O.freshTracker(c), O.EF.make(b[0].make).effect).effects);
    assert.ok(ch.form && Number.isFinite(ch.sheet.ac) && ch.options.some((x) => x.endsForm), f.label);
  });
});

test('forms: Animal Form\'s bear by rank; a higher attack modifier of your own counts', () => {
  const low = into(druid(3), 'Animal Form', 'Bear');
  assert.strictEqual(low.ch.sheet.ac, 16 + 3);
  assert.strictEqual(low.b[0].temp, 5);
  assert.deepStrictEqual(low.damage('Jaws').map((d) => d.formula), ['2d8+1']);
  // someone weaker uses the form's +9
  const weak = into(druid(3, { abilities: { str: 10, dex: 14, wis: 18 } }), 'Animal Form', 'Bear');
  assert.strictEqual(weak.ch.form.fixed.strikes['form-jaws'], 'form');
  assert.strictEqual(weak.view('Jaws').roll.bonus, 9);
  const high = into(druid(16), 'Animal Form', 'Bear', { rank: 5 });
  assert.strictEqual(high.ch.form.fixed.strikes['form-jaws'], 'own');
  assert.ok(high.view('Jaws').roll.bonus > 18);
});

test('forms: Untamed Form adds 2 to an attack of your own, not to the form\'s', () => {
  const plain = into(druid(16), 'Animal Form', 'Bear', { rank: 5 }), wild = into(druid(16), 'Untamed Form', 'Bear');
  assert.strictEqual(wild.view('Jaws').roll.bonus, plain.view('Jaws').roll.bonus + 2);
  const dragon = into(druid(16), 'Untamed Form', 'Rune');
  assert.strictEqual(dragon.ch.form.fixed.strikes['form-jaws'], 'form');
  assert.strictEqual(dragon.view('Jaws').roll.bonus, 28);
});

test('forms: only status and circumstance bonuses change the form\'s own numbers, and every penalty', () => {
  const add = [{ label: 'Item', source: 'x', mods: [{ type: 'item', value: 3, targets: ['attack', 'ac'] }], lasts: '10m' }, { label: 'Heroism', source: 'x', mods: [{ type: 'status', value: 2, targets: ['attack'] }], lasts: '10m' }];
  const a = into(druid(16), 'Untamed Form', 'Rune'), b = into(druid(16), 'Untamed Form', 'Rune', { add });
  assert.strictEqual(b.view('Jaws').roll.bonus, a.view('Jaws').roll.bonus + 2);
  const ac = (x) => O.statWith(x.ch.sheet.ac, { kind: 'ac' }, { character: x.ch, conditions: [], effects: x.tr.effects }).value;
  assert.strictEqual(ac(b), ac(a));
  const scared = Object.assign({}, a.tr, { conditions: O.addCondition(a.tr.conditions, 'frightened', 2) });
  assert.strictEqual(O.assess(a.card('Jaws'), O.contextOf(scared, a.ch)).roll.bonus, a.view('Jaws').roll.bonus - 2);
});

test('forms: no spells, no gear, and yourself again after Dismiss', () => {
  const c = druid(16), f = into(c, 'Untamed Form', 'Tyranno');
  assert.match(f.view('Dragon Form').reasons.join(), /can't cast spells/);
  assert.deepStrictEqual(O.itemsOf(f.ch), []);
  assert.match(O.draw(f.tr, f.ch, 'item:object', false).error, /part of you/);
  assert.match(f.view('Trip').checks.map((x) => x.text || x).join(), /no hands/);
  const out = O.use(f.tr, f.card('Dismiss Untamed Form'), 1, { character: f.ch });
  assert.strictEqual(F.shaped(c, out.effects), c, 'the same character, unchanged');
  assert.strictEqual(F.shaped(c, []), c);
});

test('forms: Form Control is two ranks lower, for an hour; not offered below the shape\'s lowest rank', () => {
  const c = druid(16), rex = into(c, 'Untamed Form', 'Tyranno', { version: 1 });
  assert.strictEqual(rex.b[1].make.lasts, '1h');
  assert.strictEqual(rex.b[1].make.form.rank, rex.b[0].make.form.rank - 2);
  assert.ok(rex.b[1].temp < rex.b[0].temp);
  assert.strictEqual(into(druid(12), 'Untamed Form', 'Rune').b.length, 1);
});

test('forms: a breath has its damage and save, and waits until it is recharged', () => {
  const f = into(druid(16), 'Untamed Form', 'Rune'), breath = f.card('Dragon Breath');
  assert.deepStrictEqual(breath.ability.damage, [{ formula: '14d6', type: 'fire' }]);
  assert.strictEqual(breath.recharge, '1d4');
  const tr = O.recharging(f.tr, breath, 3);
  assert.match(O.assess(breath, O.contextOf(tr, f.ch)).reasons.join(), /isn't back yet/);
  let t = tr;
  for (let i = 0; i < 3; i++) t = O.newTurn(t, f.ch).tracker;
  assert.strictEqual(O.assess(breath, O.contextOf(t, f.ch)).status, 'ready');
  assert.ok(F.shaped(druid(16), t.effects).form, 'the form itself goes on');
});

test('forms: Animal Rage keeps your own numbers, Dragon Transformation your AC and Rage', () => {
  const b = made('Barbarian', 18, ['Animal Rage', 'Dragon Transformation'], { abilities: { str: 22, dex: 14 }, specials: ['Rage', 'Dragon Instinct'] });
  const bear = into(b, 'Animal Rage', 'Bear');
  assert.strictEqual(bear.ch.sheet.ac, b.sheet.ac);
  assert.strictEqual(bear.b[0].temp, 0);
  const dragon = into(b, 'Dragon Transformation', 'Cinder');
  assert.strictEqual(dragon.ch.sheet.ac, b.sheet.ac);
  assert.strictEqual(dragon.b[0].addTemp, true);
  assert.deepStrictEqual(dragon.damage('Claw')[0], { formula: '3d10+12', type: 'slashing' });
  assert.strictEqual(dragon.card('Dragon Breath').ability.damage[0].formula, '10d6+14');
});

test('forms: Primal Herd\'s Trample has its own DC, a kithangian\'s extra dice are a switch', () => {
  const a = made('Animist', 20, [], { abilities: { wis: 20 }, spells: [[10, ['Primal Herd']], [6, ['Demon Form']]] });
  const herd = into(a, 'Primal Herd', '');
  assert.strictEqual(O.saveDc(herd.card('Trample'), herd.ch, herd.tr).value, 39);
  const kith = into(a, 'Demon Form', 'Kith'), pincer = kith.card('Pincer');
  const view = (tr) => O.strikeView(pincer, kith.ch, tr, O.loadout(kith.ch, tr.held));
  const x = view(kith.tr).extras.find((e) => e.id === 'form-extra');
  assert.ok(x && !x.on);
  assert.ok(view(O.extraOn(kith.tr, 'form-extra')).damage.some((d) => d.formula === '2d6' && d.precision));
});

test('forms: Avatar is your deity\'s, or your apparition\'s', () => {
  const a = made('Animist', 20, [], { abilities: { wis: 20 }, specials: ['Speaker in Sibilance'], spells: [[10, ['Avatar']]] });
  const f = into(a, 'Avatar', 'Medusa');
  assert.strictEqual(f.view('Biting Hair').roll.bonus, 33);
  assert.ok(f.damage('Biting Hair').some((d) => d.persistent && d.formula === '2d6'));
});

test('forms: nothing is claimed for a card with no battle form', () => {
  const humanoid = libs.spells.find((s) => s.name === 'Humanoid Form');
  if (humanoid) assert.ok(!AB.spellCard(humanoid, libs).forms);
  assert.ok(AB.spellCard(libs.spells.find((s) => s.name === 'Animal Form'), libs).forms);
});
