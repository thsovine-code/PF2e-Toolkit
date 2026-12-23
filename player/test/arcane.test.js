/* Sorcerer, Wizard, Witch and Psychic: blood magic, Sorcerous Potency, the bonded item, hexes and familiars, amps and the unleashed psyche. The characters are made up (helpers.js made). */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const { made } = require('./helpers');

const card = (ch, name, test_) => { const o = ch.options.concat(ch.passives).find((x) => x.name === name && (!test_ || test_(x))); assert.ok(o, name); return o; };
const entries = (o, rank) => O.spellEntries(o, rank).map((d) => d.formula + (d.persistent ? ' persistent ' : ' ') + d.type).join(' + ');
const saves = (o) => O.saveResults(o).results.map((r) => O.saveConditions(o, r.degree).map((c) => (c.add ? c.add + ' ' + c.value : c.penalty.map(O.EF.modText).join())).join('; '));
const pick = (o, label) => { const i = o.variants.findIndex((v) => v.label === label); assert.ok(i >= 0, label + ' among ' + o.variants.map((v) => v.label)); return { variant: i }; };
const gives = (o, ch, tr, rank) => O.givesOf(o, ch, tr, rank).map((g) => g.dice || g.temp || g.n);
const caster = (cls, level, feats, more) => made(cls, level, feats, Object.assign({ tradition: 'arcane' }, more));

test('Sorcerous Potency: a slot\'s rank to its damage and healing, not to cantrips or focus spells', () => {
  const ch = caster('Sorcerer', 5, [], { type: 'spontaneous', tradition: 'divine', specials: ['Bloodline: Undead'], spells: [[0, ['Ignition']], [1, ['Heal']], [3, ['Fireball']]], focus: ['Drain Life'] });
  const tr = O.freshTracker(ch), dmg = (n, r) => O.spellDamage(card(ch, n), ch, tr, r).damage.map((d) => d.formula).join('+');
  assert.equal(dmg('Fireball'), '6d6+3');
  assert.equal(dmg('Fireball', 4), '8d6+4');
  assert.equal(dmg('Ignition'), '4d4');
  assert.equal(dmg('Drain Life'), '3d4');
  const heal = card(ch, 'Heal');
  assert.equal(O.vitalCast(heal, ch, { actions: 2, castRank: 1 }).heal, '1d8+9');
  assert.equal(O.vitalCast(heal, ch, { actions: 1, castRank: 3 }).heal, '3d8+3');
  const wizard = caster('Wizard', 5, [], { spells: [[3, ['Fireball']]] });
  assert.equal(O.spellDamage(card(wizard, 'Fireball'), wizard, O.freshTracker(wizard)).damage[0].formula, '6d6');
});

test('blood magic: by the rank of the spell, as damage or for you', () => {
  for (const [level, top] of [[1, 1], [9, 5], [20, 10]]) {
    const ch = caster('Sorcerer', level, ['Explosion of Power'], { specials: ['Bloodline: Undead'] }), o = card(ch, 'Bloodline: Undead'), at = O.pickedCard(o, { variant: 0 });
    assert.equal(o.happens, true);
    assert.equal(entries(at), top + ' void');
    assert.deepEqual(gives(at, ch), [top]);
    assert.equal(o.variants.length, top);
    assert.equal(O.saveResults(at).none, true);
    const boom = card(ch, 'Explosion of Power');
    assert.equal(entries(O.pickedCard(boom, { variant: 0, type: 'fire' })), top + 'd6 fire');
  }
  const hag = made('Sorcerer', 7, [], { specials: ['Bloodline: Hag'] }), h = O.pickedCard(card(hag, 'Bloodline: Hag'), { variant: 1 });
  assert.equal(entries(h), '12 mental');
  assert.equal(O.saveResults(h).basic, true);
  const aberrant = made('Sorcerer', 1, [], { specials: ['Bloodline: Aberrant'] }), a = card(aberrant, 'Bloodline: Aberrant');
  assert.deepEqual(O.buffsOf(a, aberrant).map((b) => b.text), ['+2 status to Will']);
  assert.equal(O.putsOf(a, undefined, aberrant)[0].list[0].penalty[0].value, -1);
});

test('Sorcerer spells: what they put on and give', () => {
  const ch = caster('Sorcerer', 9, [], { focus: ['Glutton\'s Jaws', 'Rejuvenating Flames', 'Wish-Twisted Form', 'Invoke the Harrow', 'Faerie Dust'] });
  assert.deepEqual(gives(card(ch, 'Glutton\'s Jaws'), ch), ['5d4']);
  assert.deepEqual(gives(card(ch, 'Rejuvenating Flames'), ch), ['5d4']);
  assert.equal(entries(card(ch, 'Rejuvenating Flames')), '5d4 fire');
  assert.match(saves(card(ch, 'Wish-Twisted Form'))[3], /-1 status to AC, saves/);
  assert.match(saves(card(ch, 'Faerie Dust'))[2], /-2 status to Perception/);
  const harrow = card(ch, 'Invoke the Harrow'), keys = O.pickedCard(harrow, { variant: 1 });
  assert.deepEqual(saves(keys), ['', '', 'clumsy 1', 'clumsy 1']);
  assert.deepEqual(O.buffsOf(keys, ch).map((b) => b.text), ['+1 status to AC']);
  const high = caster('Sorcerer', 11, [], { focus: ['Invoke the Harrow'] });
  assert.deepEqual(O.buffsOf(O.pickedCard(card(high, 'Invoke the Harrow'), { variant: 0 }), high).map((b) => b.text), ['+4 status to damage']);
});

test('Wizard: the bonded item casts a spell already cast, for no slot; focus spells by rank', () => {
  const ch = caster('Wizard', 7, [], { spells: [[3, ['Fireball']]], focus: ['Vengeful Glare', 'Unsettling Perspective', 'Life Siphon', 'Community Restoration'] }), fire = card(ch, 'Fireball'), drain = card(ch, 'Drain Bonded Item');
  const view = (tr) => O.assess(fire, O.contextOf(tr, ch));
  let tr = O.use(O.freshTracker(ch), fire, undefined, { character: ch });
  assert.equal(view(tr).status, 'blocked');
  const used = JSON.stringify(tr.spells);
  assert.deepEqual(gives(card(ch, 'Life Siphon'), ch, tr), ['3d8']);
  assert.deepEqual(gives(card(ch, 'Community Restoration'), ch, tr), [6, 6]);
  assert.deepEqual(gives(card(ch, 'Life Siphon'), ch, O.freshTracker(ch)), [], 'no spell cast from a slot yet');
  tr = O.newTurn(O.endTurn(tr).tracker, ch).tracker;
  tr = O.use(tr, drain, undefined, { character: ch });
  assert.notEqual(view(tr).status, 'blocked');
  tr = O.use(tr, fire, undefined, { character: ch });
  assert.equal(JSON.stringify(tr.spells), used, 'no slot spent');
  assert.equal(view(tr).status, 'blocked', 'one spell only');
  // unused, it is gone with the turn
  const lost = O.newTurn(O.endTurn(O.use(O.newDay ? O.freshTracker(ch) : tr, drain, undefined, { character: ch })).tracker, ch).tracker;
  assert.equal(lost.turn.freeCast, undefined);
  const glare = card(ch, 'Vengeful Glare');
  assert.equal(entries(O.pickedCard(glare, pick(glare, 'Fire, and you hurt it earlier this turn'))), '4d4 fire + 4 persistent fire');
  assert.equal(entries(card(ch, 'Unsettling Perspective')), '2d10 mental');
});

test('Witch: hexes put on what they say, and the familiar gives its own', () => {
  const ch = caster('Witch', 9, ['Witch\'s Armaments', 'Wild Witch\'s Armaments'], { tradition: 'occult', specials: ['Faith\'s Flamekeeper'], focus: ['Stumbling Curse', 'Veil of Dreams', 'Curse of Death', 'Return the Favor'], focusCantrips: ['Evil Eye', 'Murmuration'] });
  assert.deepEqual(saves(card(ch, 'Evil Eye')), ['', '', 'sickened 1', 'sickened 2']);
  assert.match(saves(card(ch, 'Stumbling Curse'))[1], /-2 status to Athletics and Acrobatics|-2 status to Athletics, Acrobatics/);
  assert.match(saves(card(ch, 'Veil of Dreams'))[2], /-1 status to Perception/);
  assert.equal(entries(O.pickedCard(card(ch, 'Murmuration'), { variant: 1 })), '5d4 sonic');
  assert.deepEqual(gives(card(ch, 'Faith\'s Flamekeeper'), ch), [6]);
  assert.deepEqual(gives(card(ch, 'Return the Favor'), ch), [20]);
  const curse = card(ch, 'Curse of Death');
  assert.equal(curse.happens, true);
  assert.deepEqual([0, 1, 2].map((i) => entries(O.pickedCard(curse, { variant: i }))), ['4d6 void', '8d6 void', '12d6 void']);
  assert.equal(O.saveResults(O.pickedCard(curse, { variant: 0 })).none, true, 'a stage has no save of its own');
  assert.deepEqual(ch.options.filter((o) => o.strike && /Armaments/.test(o.strike.from || '')).map((o) => o.name).sort(), ['Eldritch Nails', 'Hair Quills', 'Iron Teeth', 'Living Hair']);
});

test('Psychic: an amped cantrip costs a Focus Point and has its own numbers', () => {
  const ch = caster('Psychic', 5, [], { tradition: 'occult', type: 'spontaneous', castWith: 'int', specials: ['The Silent Whisper'], focus: [], focusCantrips: ['Daze', 'Forbidden Thought', 'Shatter Mind', 'Message'] });
  const daze = card(ch, 'Daze'), amped = pick(daze, 'Amped');
  assert.equal(entries(O.pickedCard(daze, {})), '2d6 mental');
  assert.equal(entries(O.pickedCard(daze, amped)), '3d10 mental');
  assert.match(saves(O.pickedCard(daze, amped))[2], /-1 status to Will/);
  assert.match(O.noteText(daze, ch, amped), /weakness 2 .*\(4 on/);
  assert.match(saves(O.pickedCard(card(ch, 'Shatter Mind'), pick(card(ch, 'Shatter Mind'), 'Amped')))[3], /stupefied 2/);
  let tr = O.freshTracker(ch);
  const left = (t) => O.ampOf(daze, ch, t.spells, amped).left, start = left(tr);
  assert.equal(start, 3);
  assert.equal(left(O.use(tr, daze, undefined, { character: ch, thrallPick: {} })), start);
  assert.equal(left(O.use(tr, daze, undefined, { character: ch, thrallPick: amped, keepSlots: true })), start);
  for (let i = 0; i < 3; i++) tr = O.use(tr, daze, undefined, { character: ch, thrallPick: amped });
  assert.equal(left(tr), 0);
  const view = (p) => O.assess(daze, Object.assign(O.contextOf(tr, ch), { picks: { [daze.id]: p } }));
  assert.ok(view(amped).reasons.some((r) => /amp/.test(r)));
  assert.ok(!view({}).reasons.some((r) => /amp/.test(r)));
  // someone else's Daze has no amp
  assert.equal(card(caster('Witch', 5, [], { spells: [[0, ['Daze']]] }), 'Daze').variants, undefined);
});

test('Psychic: the unleashed psyche adds to spells, opens psyche actions, and ends after 2 rounds', () => {
  const ch = caster('Psychic', 12, ['Psi Burst', 'Psi Catastrophe', 'Psi Strikes'], { tradition: 'occult', type: 'spontaneous', castWith: 'int', specials: ['The Oscillating Wave', 'Gathered Lore'], spells: [[3, ['Fireball']]], focus: [], focusCantrips: ['Frostbite', 'Ignition'] });
  // the subconscious mind's own action comes with it
  assert.equal(card(ch, 'Recall the Teachings').cost, 1);
  const un = card(ch, 'Unleash Psyche', (o) => o.cost !== null), burst = card(ch, 'Psi Burst');
  let tr = O.freshTracker(ch);
  assert.equal(O.assess(burst, O.contextOf(tr, ch)).status, 'blocked');
  tr = O.use(tr, un, undefined, { character: ch });
  assert.notEqual(O.assess(burst, O.contextOf(tr, ch)).status, 'blocked');
  assert.equal(O.use(O.freshTracker(ch), un, undefined, { character: ch, keepStance: true }).states.psyche, undefined, 'by hand, with the switch off');
  assert.equal(O.spellDamage(card(ch, 'Fireball'), ch, tr).damage[0].formula, '6d6+6');
  const frost = card(ch, 'Frostbite'), amped = pick(frost, 'Amped');
  assert.equal(O.spellDamage(O.pickedCard(frost, amped), ch, tr).damage[0].formula, '13d4+12');
  assert.equal(entries(card(ch, 'Psi Catastrophe')), '12d6 bludgeoning');
  assert.equal(O.use(tr, card(ch, 'Psi Catastrophe'), undefined, { character: ch }).states.psyche, false);
  let r = O.newTurn(O.endTurn(tr).tracker, ch);
  assert.equal(r.tracker.states.psyche, true);
  r = O.newTurn(O.endTurn(r.tracker).tracker, ch);
  assert.equal(r.tracker.states.psyche, false);
  assert.ok(r.notes.some((n) => /subsides/.test(n)));
  assert.equal(O.endEncounter(tr, ch).states.psyche, false);
  // an unleashed psyche's bonus is a status bonus: it does not add to another one
  assert.equal(O.spellDamage(card(ch, 'Fireball'), ch, O.endEncounter(tr, ch)).damage[0].formula, '6d6');
});
