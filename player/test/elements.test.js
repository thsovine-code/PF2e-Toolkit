/* Kineticist, Exemplar and Runesmith: the kinetic aura and impulses, the divine spark and its ikons, runes. The characters are made up (helpers.js made). */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const O = require('../src/options');
const { made } = require('./helpers');

const card = (ch, name) => { const o = ch.options.concat(ch.passives).find((x) => x.name === name); assert.ok(o, name); return o; };
const entries = (list) => list.map((d) => d.formula + (d.persistent ? ' persistent ' : ' ') + d.type).join(' + ');
const damage = (o, ch, tr) => entries(O.spellDamage(o, ch, tr || O.freshTracker(ch)).damage);
const version = (o, label, actions) => { const i = o.variants.findIndex((v) => v.label === label); assert.ok(i >= 0, label + ' among ' + o.variants.map((v) => v.label)); return O.pickedCard(o, { variant: i }, actions); };
const pick = (o, label) => ({ variant: o.variants.findIndex((v) => v.label === label) });
const saves = (o) => O.saveResults(o).results.map((r) => O.saveConditions(o, r.degree).map((c) => (c.add ? c.add + ' ' + c.value : c.penalty.map(O.EF.modText).join())).join('; '));
const see = (ch, tr, name) => O.assess(card(ch, name), O.contextOf(tr, ch));
const use = (ch, tr, name, actions, more) => O.use(tr, card(ch, name), actions, Object.assign({ character: ch }, more));
const kineticist = (level, feats, more) => made('Kineticist', level, feats, Object.assign({ specials: ['Fire Gate'], abilities: { con: 18, str: 12 }, keyability: 'con' }, more));
const exemplar = (level, feats, more) => made('Exemplar', level, feats, Object.assign({ specials: ['Gleaming Blade', 'Victor\'s Wreath', 'Scar of the Survivor'], abilities: { str: 18 }, weapons: [{ name: 'Longsword' }, { name: 'Dagger' }] }, more));

test('Kineticist: the actions the class gives, and the archetype\'s without the free blast', () => {
  const ch = kineticist(1, []);
  for (const n of ['Channel Elements', 'Elemental Blast', 'Base Kinesis']) assert.ok(card(ch, n).cost, n);
  assert.deepEqual(card(ch, 'Elemental Blast').costs, [1, 2]);
  const arch = made('Fighter', 9, ['Kineticist Dedication', 'Improved Elemental Blast'], { abilities: { con: 14 } });
  assert.match(card(arch, 'Elemental Blast').variants[0].damage[0].formula, /^2d/);
  const tr = use(arch, O.freshTracker(arch), 'Channel Elements');
  assert.equal(tr.states.aura, true);
  assert.equal(tr.turn.freeImpulse, undefined);
});

test('Elemental Blast: dice by level, Strength in melee, Constitution with 2 actions; the attack is the class DC less 10', () => {
  for (const [level, dice] of [[1, 1], [4, 1], [5, 2], [10, 3], [20, 5]]) {
    const ch = kineticist(level, []), o = card(ch, 'Elemental Blast');
    assert.equal(entries(version(o, 'Fire, 60 feet', 1).ability.damage), dice + 'd6 fire');
    assert.equal(entries(version(o, 'Fire, melee', 1).ability.damage), dice + 'd6+1 fire');
    assert.equal(entries(version(o, 'Fire, melee', 2).ability.damage), dice + 'd6+5 fire');
    assert.equal(see(ch, O.freshTracker(ch), 'Elemental Blast').roll.bonus, ch.classDc - 10);
  }
  const dual = kineticist(1, ['Versatile Blasts'], { specials: ['Water Gate', 'Metal Gate'] });
  assert.deepEqual(card(dual, 'Elemental Blast').variants.filter((v) => /feet/.test(v.label)).map((v) => v.label), ['Metal, piercing, 30 feet', 'Metal, slashing, 30 feet', 'Metal, electricity, 30 feet', 'Water, bludgeoning, 30 feet', 'Water, cold, 30 feet', 'Water, acid, 30 feet']);
});

test('impulse attacks: the multiple attack penalty, drained and frightened, but nothing for spell attacks', () => {
  const ch = kineticist(5, ['Magnetic Pinions'], { specials: ['Metal Gate'] }), base = ch.classDc - 10;
  let tr = use(ch, O.freshTracker(ch), 'Channel Elements');
  tr = use(ch, tr, 'Elemental Blast', 1);
  assert.equal(see(ch, tr, 'Elemental Blast').roll.bonus, base - 5);
  const hurt = Object.assign({}, O.freshTracker(ch), { conditions: O.addCondition(O.addCondition([], 'drained', 2), 'stupefied', 3) });
  assert.equal(see(ch, hurt, 'Elemental Blast').roll.bonus, base - 2);
  assert.equal(O.vsOf(card(ch, 'Elemental Blast')), 'ac');
  const three = O.use(O.freshTracker(ch), card(ch, 'Magnetic Pinions'), undefined, { character: ch, thrallPick: { variant: 2 } });
  assert.equal(three.turn.attacks, 3);
  assert.equal(damage(O.pickedCard(card(ch, 'Magnetic Pinions'), { variant: 2 }), ch), '3d4 bludgeoning + 3d4 piercing');
});

test('a gate attenuator adds to the impulse attack, except with Automatic Bonus Progression', () => {
  const gear = (name) => ({ gear: { from: 'json', items: [{ key: 'g', name, n: 1, place: 'worn' }], bags: [], coins: {} } });
  assert.equal(O.impulseItem(gear('Gate Attenuator'), undefined), 1);
  assert.equal(O.impulseItem(gear('Gate Attenuator (Greater)'), undefined), 2);
  assert.equal(O.impulseItem(gear('Healing Potion'), undefined), 0);
  assert.equal(O.impulseItem(gear('Gate Attenuator'), { abp: true }), 0);
});

test('kinetic aura: impulses need it, Channel Elements pays for a blast, and overflow ends it once a round', () => {
  const ch = kineticist(6, ['Scorching Column', 'Air Shroud', 'Driving Rain']);
  let tr = O.freshTracker(ch);
  assert.match(see(ch, tr, 'Elemental Blast').reasons.join(), /kinetic aura isn't active/);
  tr = use(ch, tr, 'Channel Elements');
  assert.equal(see(ch, tr, 'Elemental Blast').status, 'unlocked');
  assert.match(see(ch, tr, 'Channel Elements').reasons.join(), /active already/);
  const two = use(ch, tr, 'Elemental Blast', 2);
  assert.equal(two.turn.actionsUsed, 3, 'with 2 actions it is not the free one');
  const stance = use(ch, tr, 'Air Shroud');
  assert.equal(stance.turn.actionsUsed, 1);
  const after = use(ch, Object.assign({}, stance, { turn: Object.assign({}, stance.turn, { actionsUsed: 0 }) }), 'Scorching Column');
  assert.equal(after.states.aura, false);
  assert.equal(O.stanceOf(ch, after), null, 'the stance impulse ends with it');
  const again = O.setAura(after, ch, true);
  assert.match(see(ch, again, 'Driving Rain').reasons.join(), /one a round/);
  const next = O.newTurn(O.endTurn(again).tracker, ch).tracker;
  assert.ok(!see(ch, next, 'Driving Rain').reasons.length);
  // switched off in Settings: the aura is left to the player
  assert.equal(use(ch, O.freshTracker(ch), 'Channel Elements', undefined, { keepStance: true }).states.aura, undefined);
});

test('the fire impulse junction makes the dice bigger, from 2 actions up', () => {
  const ch = kineticist(5, ['Scorching Column']), o = card(ch, 'Elemental Blast'), on = Object.assign({}, O.freshTracker(ch), { states: { fireJunction: true } });
  assert.equal(damage(version(o, 'Fire, 60 feet', 1), ch, on), '2d6 fire');
  assert.equal(damage(version(o, 'Fire, 60 feet', 2), ch, on), '2d8+4 fire');
  assert.equal(damage(O.pickedCard(card(ch, 'Scorching Column'), { variant: 0 }), ch, on), '2d8 fire');
  assert.equal(damage(O.pickedCard(card(ch, 'Scorching Column'), { variant: 0 }), ch), '2d6 fire');
});

test('impulses at a low, a middle and a high level', () => {
  const low = kineticist(1, ['Shard Strike', 'Scorching Column']);
  assert.equal(damage(O.pickedCard(card(low, 'Shard Strike'), { variant: 0 }), low), '1d6 slashing');
  assert.deepEqual(saves(O.pickedCard(card(low, 'Shard Strike'), { variant: 1 })), ['', '', '', 'clumsy 1']);
  assert.equal(O.saveResults(O.pickedCard(card(low, 'Scorching Column'), { variant: 1 })).none, true);
  const mid = kineticist(12, ['Lightning Rod', 'Molten Wire', 'Whirling Grindstone', 'Sea Glass Guardians', 'Rain of Razors', 'Elemental Artillery', 'Rain of Rust'], { abilities: { con: 20, str: 14 } });
  assert.equal(damage(version(card(mid, 'Lightning Rod'), 'piercing, melee'), mid), '3d8+7 piercing + 2d12 electricity');
  assert.equal(damage(card(mid, 'Molten Wire'), mid), '3d6 slashing');
  assert.match(O.noteText(card(mid, 'Molten Wire'), mid), /3d4 fire/);
  assert.equal(damage(card(mid, 'Whirling Grindstone'), mid), '3d6 slashing + 2d6 fire');
  assert.equal(damage(card(mid, 'Elemental Artillery'), mid), '5d12 piercing');
  assert.equal(damage(card(mid, 'Rain of Rust'), mid), '7d6 untyped');
  assert.equal(damage(O.pickedCard(card(mid, 'Rain of Razors'), { variant: 0 }), mid), '9d6 slashing');
  assert.equal(card(mid, 'Sea Glass Guardians').ability.heal, '4d8+8');
  assert.equal(damage(card(mid, 'Extract Element'), mid), '6d4 untyped');
  for (const [level, first, sun] of [[18, '13d6', '40'], [20, '17d6', '50']]) {
    const high = kineticist(level, ['Hell of 1,000,000 Needles', 'Rebirth in Living Stone', 'The Thousand Lashes of the Weeping Willow']);
    assert.equal(damage(O.pickedCard(card(high, 'Hell of 1,000,000 Needles'), { variant: 0 }), high), first + ' piercing');
    assert.equal(O.tempOf(card(high, 'Rebirth in Living Stone'), high), Number(sun));
    assert.equal(damage(O.pickedCard(card(high, 'The Thousand Lashes of the Weeping Willow'), { variant: 0 }), high), (level === 20 ? 14 : 10) + 'd8 slashing');
  }
});

test('Exemplar: an ikon is its immanence, and a card for its transcendence', () => {
  const ch = exemplar(5, ['Steel on Steel']), blade = card(ch, 'Gleaming Blade'), flow = card(ch, 'Flowing Spirit Strike');
  assert.ok(!/Transcendence/.test(blade.text) && /Immanence/.test(blade.text));
  assert.equal(flow.cost, 2);
  assert.equal(flow.ikonOf, blade.id);
  assert.ok(flow.traits.includes('transcendence'));
  assert.equal(card(ch, 'Ringing Challenge').ikonOf, '');
  assert.equal(C.ikonAction({ id: 'feat:x', text: 'Nothing here.', traits: [] }), null);
});

test('the divine spark: one ikon at a time, with its bonus and its weapon\'s damage', () => {
  const ch = exemplar(5, []), shift = card(ch, 'Shift Immanence'), [sword, dagger] = ch.options.filter((o) => o.strike && ['Longsword', 'Dagger'].includes(o.name));
  const extra = (s, tr) => O.strikeView(s, ch, tr, O.loadout(ch, tr.held)).damage.slice(1).map((d) => d.formula + ' ' + d.type).join();
  let tr = O.freshTracker(ch);
  assert.match(see(ch, tr, 'Flowing Spirit Strike').reasons.join(), /Shift Immanence first/);
  tr = O.use(tr, shift, undefined, { character: ch, thrallPick: pick(shift, 'Gleaming Blade: Dagger') });
  assert.equal(extra(sword, tr), '');
  assert.equal(extra(dagger, tr), '2 spirit');
  tr = O.setSpark(tr, ch, card(ch, 'Victor\'s Wreath').id);
  assert.equal(extra(dagger, tr), '');
  assert.deepEqual(tr.effects.map((e) => e.label), ['Victor\'s Wreath']);
  assert.equal(O.assess(sword, O.contextOf(tr, ch)).roll.bonus, sword.strike.bonus + 1);
  tr = O.setSpark(tr, ch, '');
  assert.equal(tr.effects.length, 0);
  assert.equal(O.sparkOf(ch, tr), null);
});

test('transcendence: once a round, and the spark goes on to the ikon picked', () => {
  const ch = exemplar(10, []), scar = card(ch, 'Scar of the Survivor').id;
  let tr = O.setSpark(O.freshTracker(ch), ch, scar);
  assert.equal(card(ch, 'No Scar but This').ability.heal, '5d8');
  tr = use(ch, tr, 'No Scar but This', undefined, { thrallPick: { spark: card(ch, 'Victor\'s Wreath').id } });
  assert.equal(O.sparkOf(ch, tr).name, 'Victor\'s Wreath');
  assert.match(see(ch, tr, 'One Moment till Glory').reasons.join(), /once a round/);
  const next = O.newTurn(O.endTurn(tr).tracker, ch).tracker;
  assert.ok(!see(ch, next, 'One Moment till Glory').reasons.length);
  // the archetype has one ikon: back to the soul
  const one = made('Fighter', 4, ['Exemplar Dedication'], { specials: ['Scar of the Survivor'] });
  assert.equal(O.sparkOf(one, use(one, O.setSpark(O.freshTracker(one), one, scar), 'No Scar but This')), null);
});

test('ikons: Strikes with the ikon\'s own weapon, and damage that goes by it', () => {
  const ch = exemplar(10, ['Compliant Gold', 'Crown of Rule'], { specials: ['Gleaming Blade', 'Hands of the Wildling', 'Noble Branch'], weapons: [{ name: 'Longsword' }, { name: 'Dagger' }, { name: 'Staff' }] });
  const shift = card(ch, 'Shift Immanence');
  let tr = O.use(O.freshTracker(ch), shift, undefined, { character: ch, thrallPick: pick(shift, 'Gleaming Blade: Longsword') });
  const s = O.activityStrikes(card(ch, 'Flowing Spirit Strike'), ch, tr, {}).strikes;
  assert.deepEqual(s.map((x) => x.weapon.name), ['Longsword', 'Longsword']);
  assert.equal(s[1].bonus, s[0].bonus - 2, 'not agile: the second takes -2');
  assert.match(damage(card(ch, 'Strike, Breathe, Rend'), ch, tr), /^\d+d\d+ spirit$/);
  const swing = card(ch, 'Feral Swing');
  assert.equal(damage(swing, ch, tr), '', 'no unarmed attack in the file: never the sword\'s damage');
  assert.equal(O.saveResults(swing).basic, true);
  assert.equal(damage(O.pickedCard(card(ch, 'Topple the Pillar of Heaven'), { type: 'slashing' }), ch, tr), '6d8 slashing');
  assert.deepEqual(saves(card(ch, 'Heavy is the Crown')).slice(2), ['prone 1', 'prone 1']);
  // Reap the Field is made at the penalty the Strike before it had
  const reap = exemplar(5, [], { specials: ['Mortal Harvest'], weapons: [{ name: 'Sickle' }] }), blow = card(reap, 'Sickle');
  let t = O.setSpark(O.freshTracker(reap), reap, card(reap, 'Mortal Harvest').id);
  t = O.use(t, blow, undefined, { character: reap });
  assert.equal(O.activityStrikes(card(reap, 'Reap the Field'), reap, t, {}).strikes[0].bonus, blow.strike.bonus);
  assert.deepEqual(O.strikeView(blow, reap, t, O.loadout(reap, t.held)).damage.filter((d) => d.persistent).map((d) => d.type), ['spirit']);
});

test('Exemplar features and feats', () => {
  const ch = exemplar(9, ['Ringing Challenge', 'Steel on Steel', 'Rejoice in Solstice Storm', 'Vow of Mortal Defiance'].slice(1), { specials: ['Gleaming Blade', 'Dancer in the Seasons', 'Whose Cry is Thunder'] });
  assert.equal(damage(card(ch, 'Ringing Challenge'), ch), '3d4 spirit + 3d4 sonic');
  assert.deepEqual(O.givesOf(card(ch, 'Dancer in the Seasons'), ch).map((g) => g.temp), [4]);
  assert.match(saves(O.pickedCard(card(ch, 'Whose Cry is Thunder'), { variant: 0 }))[2], /prone.*deafened|deafened.*prone/);
  assert.equal(damage(version(card(ch, 'Rejoice in Solstice Storm'), 'Winter: cold'), ch), '5d8 cold');
  assert.match(saves(version(card(ch, 'Rejoice in Solstice Storm'), 'Winter: cold'))[3], /stupefied 2/);
});

test('Runesmith: tracing in one action or two, and what the feats give', () => {
  for (const level of [1, 10, 20]) {
    const ch = made('Runesmith', level, ['Rune Ward', 'Smithing Weapons', 'Astral Compound Invocation', 'Tracing Trance', 'Edifying Trace'], { weapons: [{ name: 'Warhammer' }, { name: 'Longsword' }] });
    assert.deepEqual(card(ch, 'Trace Rune').costs, [1, 2]);
    assert.ok(card(ch, 'Invoke Rune').cost);
    assert.equal(use(ch, O.freshTracker(ch), 'Trace Rune', 2).turn.actionsUsed, 2);
    assert.match(O.guardText(card(ch, 'Rune Ward'), ch, O.freshTracker(ch)), new RegExp('AC ' + (ch.sheet.ac + 1)));
    assert.deepEqual(saves(card(ch, 'Astral Compound Invocation')), ['', 'stupefied 1', 'stupefied 2', 'stupefied 3']);
    assert.equal(O.putsOf(card(ch, 'Edifying Trace'), null, ch)[0].list[0].penalty[0].value, -1);
    const offers = (n) => O.strikeView(card(ch, n), ch, O.freshTracker(ch), O.loadout(ch, [])).extras.map((x) => x.label);
    assert.deepEqual(offers('Warhammer'), ['Smithing Weapons +1 fire']);
    assert.deepEqual(offers('Longsword'), []);
  }
});
