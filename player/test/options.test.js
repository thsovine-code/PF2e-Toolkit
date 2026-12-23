const test = require('../../shared/test/private');   // skips on GitHub what needs a private export
const assert = require('node:assert');
const O = require('../src/options');
const { character, opt } = require('./helpers');

const ctxFor = (ch, tracker) => Object.assign({ character: ch }, tracker || O.freshTracker());   // no held: the default loadout
const see = (ch, name, tracker) => O.assess(opt(ch, name), ctxFor(ch, tracker));
const withConds = (...pairs) => { let t = O.freshTracker(); for (const [k, v] of pairs) t.conditions = O.addCondition(t.conditions, k, v); return t; };

test('the action pool: three actions, less what stunned or slowed take, plus quickened', () => {
  assert.strictEqual(O.actionPool([]).total, 3);
  assert.strictEqual(O.actionPool([{ key: 'slowed', value: 1 }]).total, 2);
  assert.strictEqual(O.actionPool([{ key: 'stunned', value: 2 }, { key: 'slowed', value: 1 }]).total, 1, 'stunned overrides slowed');
  assert.strictEqual(O.actionPool([{ key: 'stunned', value: 5 }]).total, 0, 'at most three lost in a turn');
  assert.strictEqual(O.actionPool([{ key: 'quickened', value: 1 }]).total, 4);
  assert.strictEqual(O.actionPool([{ key: 'stunned', value: 1 }]).reactions, false);
  assert.strictEqual(O.actionPool([{ key: 'unconscious', value: 1 }]).cantAct, true);
});

test('costs: a two-action activity is blocked with one action left, and a used reaction blocks the rest', () => {
  const ch = character('fighter');
  let tr = O.freshTracker();
  assert.strictEqual(see(ch, 'Sudden Charge', tr).status, 'ready');
  tr = O.use(tr, opt(ch, 'Stride'));
  tr = O.use(tr, opt(ch, 'Stride'));
  const sc = see(ch, 'Sudden Charge', tr);
  assert.strictEqual(sc.status, 'blocked');
  assert.deepStrictEqual(sc.reasons, ['Needs 2 actions; 1 left.']);
  tr = O.use(tr, opt(ch, 'Reactive Strike'));
  assert.deepStrictEqual(see(ch, 'Shield Block', tr).reasons.slice(0, 1), ['Reaction already used.']);
});

test('the multiple attack penalty: every attack-trait action counts, agile weapons take less', () => {
  const ch = character('fighter');
  let tr = O.freshTracker();
  assert.strictEqual(see(ch, 'Guisarme', tr).roll.bonus, 30);
  tr = O.use(tr, opt(ch, 'Trip'));                                   // an Athletics attack counts too
  assert.strictEqual(see(ch, 'Guisarme', tr).roll.bonus, 25);
  assert.strictEqual(see(ch, 'Dagger', tr).roll.bonus, opt(ch, 'Dagger').strike.bonus - 4, 'agile');
  assert.strictEqual(see(ch, 'Trip', tr).roll.bonus, 28 - 5, 'the skill check of an attack action takes it as well');
  tr = O.use(tr, opt(ch, 'Guisarme'));
  assert.strictEqual(see(ch, 'Guisarme', tr).roll.bonus, 20, 'no worse than -10');
  tr = O.use(tr, opt(ch, 'Guisarme'));
  assert.strictEqual(see(ch, 'Guisarme', tr).roll.bonus, 20);
});

test('conditions change the numbers through the shared rules: frightened, prone, clumsy', () => {
  const ch = character('fighter');
  assert.strictEqual(see(ch, 'Guisarme', withConds(['frightened', 2])).roll.bonus, 28);
  assert.strictEqual(see(ch, 'Guisarme', withConds(['prone'])).roll.bonus, 28, 'prone: -2 circumstance to attacks');
  assert.strictEqual(see(ch, 'Guisarme', withConds(['frightened', 1], ['sickened', 2])).roll.bonus, 28, 'status penalties do not stack');
  assert.strictEqual(see(ch, 'Balance', withConds(['clumsy', 1])).roll.bonus, ch.sheet.skills.acrobatics - 1);
});

test('prone: only Crawl and Stand move you, Stand lights up, and standing takes off the off-guard prone brought', () => {
  const ch = character('fighter');
  let tr = withConds(['prone']);
  assert.ok(tr.conditions.some((c) => c.key === 'off-guard'));
  assert.deepStrictEqual(see(ch, 'Stride', tr).reasons, ['Prone: only Crawl or Stand.']);
  assert.strictEqual(see(ch, 'Stand', tr).status, 'unlocked');
  assert.strictEqual(see(ch, 'Crawl', tr).status, 'unlocked', 'its requirement (you are prone) is met');
  assert.strictEqual(see(ch, 'Stand').status, 'blocked', 'not prone: nothing to stand from');
  assert.deepStrictEqual(see(ch, 'Drop Prone', tr).reasons, ['You are already prone.']);
  tr = O.use(tr, opt(ch, 'Stand'));
  assert.deepStrictEqual(tr.conditions, []);
});

test('grabbed and restrained: no moving, Escape lights up, restrained also stops attacks', () => {
  const ch = character('fighter');
  const grabbed = withConds(['grabbed']);
  assert.match(see(ch, 'Stride', grabbed).reasons[0], /Grabbed/);
  assert.strictEqual(see(ch, 'Escape', grabbed).status, 'unlocked');
  assert.strictEqual(see(ch, 'Guisarme', grabbed).status, 'ready', 'grabbed does not stop Strikes');
  assert.strictEqual(see(ch, 'Escape').status, 'blocked');
  assert.match(see(ch, 'Guisarme', withConds(['restrained'])).reasons.join(' '), /Restrained/);
});

test('traits: one flourish a turn, press needs an attack first, open only before one', () => {
  const ch = character('fighter');
  let tr = O.use(O.freshTracker(), opt(ch, 'Sudden Charge'));
  assert.match(see(ch, 'Whirlwind Strike', tr).reasons.join(' ') + see(ch, 'Sudden Charge', tr).reasons.join(' '), /flourish/);
  const press = { id: 'x:press', name: 'Test Press', cost: 1, traits: ['press'], requirements: '', frequency: '', group: 'offense' };
  assert.deepStrictEqual(O.assess(press, ctxFor(ch)).reasons, ['Press: make an attack first.']);
  const after = O.use(O.freshTracker(), opt(ch, 'Guisarme'));
  assert.strictEqual(O.assess(press, ctxFor(ch, after)).status, 'unlocked');
  const open = { id: 'x:open', name: 'Test Open', cost: 1, traits: ['open'], requirements: '', frequency: '', group: 'offense' };
  assert.strictEqual(O.assess(open, ctxFor(ch)).status, 'ready');
  assert.deepStrictEqual(O.assess(open, ctxFor(ch, after)).reasons, ['Open: only before your first attack.']);
});

test('requirements the app knows: shield raised, panache; ones it does not are left for the player to check', () => {
  const bard = character('bard');
  const sb = { id: 'x:sb', name: 'Shield Block', cost: 'reaction', traits: [], requirements: 'Your shield is raised', frequency: '', group: 'reaction' };
  assert.deepStrictEqual(O.assess(sb, ctxFor(bard)).reasons, ['Raise your shield first.']);
  const raised = O.use(O.freshTracker(), opt(bard, 'Raise a Shield'));
  assert.strictEqual(raised.states.shieldRaised, true);
  assert.strictEqual(O.assess(sb, ctxFor(bard, raised)).status, 'unlocked');
  assert.deepStrictEqual(O.assess(sb, ctxFor(character('fighter'), raised)).reasons, ['You have no shield.']);

  const sw = character('swashbuckler');
  const fin = opt(sw, 'Confident Finisher');
  assert.match(O.assess(fin, ctxFor(sw)).reasons.join(' '), /panache/);
  const withPanache = O.freshTracker(); withPanache.states.panache = true;
  assert.strictEqual(O.assess(fin, ctxFor(sw, withPanache)).status, 'unlocked');
  assert.strictEqual(O.use(withPanache, fin).states.panache, false, 'a finisher spends panache');

  const ch = character('fighter');
  assert.deepStrictEqual(see(ch, 'Brutish Shove').reasons, ['Press: make an attack first.'], 'a press action, before any attack');
  const bs = see(ch, 'Brutish Shove', O.use(O.freshTracker(), opt(ch, 'Guisarme')));
  assert.strictEqual(bs.status, 'unlocked', 'after a Strike');
  assert.deepStrictEqual(bs.checks, [], 'the guisarme is in both hands, so the grip needs no checking');
});

test('the loadout: what a character starts holding, and what is free', () => {
  const y = character('fighter'), sw = character('swashbuckler'), bard = character('bard'), ranger = character('ranger');
  const names = (ch) => O.loadout(ch, O.defaultLoadout(ch)).held.map((h) => h.name + '/' + h.hands);
  assert.deepStrictEqual(names(y), ['Guisarme/2']);
  assert.deepStrictEqual(names(sw), ['Flail/1', 'Buckler/0'], 'a buckler is strapped on and takes no hand');
  assert.deepStrictEqual(names(bard), ['Steel Shield/1'], 'no weapon to hold, so the shield goes in hand rather than the buckler');
  assert.strictEqual(O.loadout(sw, O.defaultLoadout(sw)).shield.name, 'Buckler', 'the flail hand leaves the buckler hand free');
  assert.strictEqual(O.loadout(ranger, O.defaultLoadout(ranger)).shield, null, 'a two-handed gill hook ties up the buckler hand');
  assert.ok(!O.itemsOf(y).some((i) => i.name === 'Fist'), 'fists are not held');
});

test('hands: every character can draw an object, which fills a hand until it is put away', () => {
  const sw = character('swashbuckler');
  assert.ok(O.itemsOf(sw).some((i) => i.id === O.OBJECT_ID), 'the object is always there to draw');
  let tr = O.freshTracker(sw);
  assert.strictEqual(O.loadout(sw, tr.held).free, 1, 'the flail takes one hand');
  const d = O.draw(tr, sw, O.OBJECT_ID);
  assert.ok(!d.error, d.error);
  tr = d.tracker;
  assert.strictEqual(tr.turn.actionsUsed, 1, 'drawing it is an Interact');
  assert.strictEqual(O.loadout(sw, tr.held).free, 0, 'no hand free while holding it');
  assert.strictEqual(O.handOption(tr, sw, { what: 'stow', id: O.OBJECT_ID }, false).name, 'Stow the object');
  tr = O.stow(tr, sw, O.OBJECT_ID).tracker;
  assert.strictEqual(O.loadout(sw, tr.held).free, 1);
});

test('good third actions: by name and by trait, never an attack', () => {
  const sw = character('swashbuckler');
  const why = (name) => O.thirdAction(opt(sw, name));
  assert.match(why('Raise a Shield'), /AC/);
  assert.match(why('Demoralize'), /Frightened/);
  assert.match(why('Step'), /flanking/);
  assert.strictEqual(why('Trip'), '', 'Trip has the attack trait: the penalty applies to it');
  assert.strictEqual(why('Fist'), '', 'no Strike');
  assert.match(O.thirdAction({ name: 'Made Up', cost: 1, traits: ['bravado'] }), /panache/);
  assert.match(O.thirdAction({ name: 'Some Stance', cost: 1, traits: ['stance'] }), /stance/i);
  assert.strictEqual(O.thirdAction({ name: 'Reactive Strike', cost: 'reaction', traits: [] }), '');
});

test('weapon traits in the damage: backstabber against an off-guard target, forceful from the second attack', () => {
  const sw = character('swashbuckler'), flail = opt(sw, 'Flail');
  const o = Object.assign({}, flail, { traits: flail.traits.concat(['backstabber', 'forceful']), strike: Object.assign({}, flail.strike, { potency: 1 }) });
  const tr = O.freshTracker(sw), lo = O.loadout(sw, tr.held);
  const labels = (t) => O.strikeView(o, sw, t, lo).damage.map((d) => (d.label || 'weapon') + ':' + d.formula + (d.precision ? 'p' : ''));
  assert.deepStrictEqual(labels(tr).filter((l) => /Backstabber|Forceful/.test(l)), [], 'first attack, no target: nothing');
  const bs = O.strikeView(o, sw, tr, lo).extras.find((x) => x.id === 'backstabber');
  assert.deepStrictEqual([bs.on, bs.auto], [false, undefined], 'a switch while no off-guard target is picked');
  const og = Object.assign({}, tr, { targets: [{ id: 't1', name: 'Orc', conditions: [{ key: 'off-guard', value: 1 }] }], targetId: 't1' });
  assert.ok(labels(og).includes('Backstabber:1p'), '1 precision damage against an off-guard target');
  assert.ok(O.strikeView(o, sw, og, lo).extras.find((x) => x.id === 'backstabber').auto, 'on by itself');
  const plus3 = Object.assign({}, o, { strike: Object.assign({}, o.strike, { potency: 3 }) });
  assert.ok(O.strikeView(plus3, sw, og, lo).damage.some((d) => d.label === 'Backstabber' && d.formula === '2'), '2 with a +3 weapon');
  const byHand = O.toggleExtra(tr, sw, 'backstabber');
  assert.ok(labels(byHand).includes('Backstabber:1p'), 'switched on by hand (flanking the app does not know about)');
  const dice = Number(/^(\d+)d/.exec(flail.strike.damage[0].formula)[1]);
  const after = (n) => Object.assign({}, tr, { turn: Object.assign({}, tr.turn, { attacks: n }) });
  assert.ok(labels(after(1)).includes('Forceful:' + dice), 'second attack: 1 per weapon die');
  assert.ok(labels(after(2)).includes('Forceful:' + 2 * dice), 'third attack: 2 per weapon die');
  assert.ok(!labels(Object.assign(after(2), { turn: Object.assign({}, tr.turn, { attacks: 2, ended: true }) })).some((l) => /Forceful/.test(l)), 'not off your turn');
});

test('Sneak Attack comes on by itself against an off-guard target, on its own weapons', () => {
  const rogue = character('rogue'), scarf = opt(rogue, 'Bladed Scarf');
  const tr = O.freshTracker(rogue), lo = O.loadout(rogue, tr.held);
  const og = Object.assign({}, tr, { targets: [{ id: 't1', name: 'Orc', conditions: [{ key: 'off-guard', value: 1 }] }], targetId: 't1' });
  assert.deepStrictEqual(O.extrasOn(rogue, tr), [], 'no target: off');
  assert.deepStrictEqual(O.extrasOn(rogue, og), ['sneak']);
  const x = O.strikeView(scarf, rogue, og, lo).extras.find((e) => e.id === 'sneak');
  assert.deepStrictEqual([x.on, x.auto], [true, 'against an off-guard target']);
  assert.ok(O.strikeView(scarf, rogue, og, lo).damage.some((d) => d.precision), 'in the damage');
  const notOg = Object.assign({}, og, { targets: [{ id: 't1', name: 'Orc', conditions: [] }] });
  assert.deepStrictEqual(O.extrasOn(rogue, notOg), [], 'a target that is not off-guard: still a switch');
});

test('sweep and twin: what this turn\'s Strikes hit before, and at whom', () => {
  const sw = character('swashbuckler'), flail = opt(sw, 'Flail');
  const sweep = Object.assign({}, flail, { traits: flail.traits.includes('sweep') ? flail.traits : flail.traits.concat('sweep') });
  const targets = [{ id: 'a', name: 'Orc', conditions: [] }, { id: 'b', name: 'Goblin', conditions: [] }];
  let tr = Object.assign(O.freshTracker(sw), { targets, targetId: 'a' });
  tr = O.use(tr, sweep);
  assert.deepStrictEqual(tr.turn.struck, [{ id: flail.id, name: 'Flail', target: 'a', by: flail.id }], 'the Strike is kept with its target');
  const sweepMod = (t) => O.rollFor(sweep, O.contextOf(t, sw)).mods.some((m) => m.label === 'Sweep');
  assert.strictEqual(sweepMod(tr), false, 'the same target: no bonus');
  const other = Object.assign({}, tr, { targetId: 'b' });
  assert.strictEqual(sweepMod(other), true, 'a different target: +1');
  assert.strictEqual(O.rollFor(sweep, O.contextOf(other, sw)).bonus - O.rollFor(flail, O.contextOf(Object.assign({}, other, { turn: Object.assign({}, other.turn, { struck: [] }) }), sw)).bonus, 1);
  assert.strictEqual(sweepMod(Object.assign({}, other, { targetId: null })), false, 'no target picked: no bonus');
  assert.deepStrictEqual(O.giveBackAction(tr, sw).turn.struck, [], 'an action given back takes its Strike with it');

  // twin: a different weapon of the same type attacked with first
  const twinA = Object.assign({}, flail, { id: 'strike:twA', name: 'Flail', traits: flail.traits.concat('twin') });
  const twinB = Object.assign({}, twinA, { id: 'strike:twB' });
  const lo = O.loadout(sw, tr.held), dice = Number(/^(\d+)d/.exec(flail.strike.damage[0].formula)[1]);
  const twin = (o, t) => O.strikeView(o, sw, t, lo).damage.find((d) => d.label === 'Twin');
  let tw = O.use(O.freshTracker(sw), twinA);
  assert.strictEqual(twin(twinA, tw), undefined, 'the same weapon again: nothing');
  assert.strictEqual(twin(twinB, tw).formula, String(dice), 'its twin: 1 per weapon die');
});

test('hands: a Strike needs its weapon in hand, and a bow both hands to fire', () => {
  const y = character('fighter');
  let tr = O.freshTracker(y);
  assert.strictEqual(see(y, 'Guisarme', tr).status, 'ready');
  assert.strictEqual(see(y, 'Fist', tr).status, 'ready', 'fists need nothing drawn');
  assert.deepStrictEqual(see(y, 'Composite Longbow', tr).reasons, ['Not in hand: draw it first.']);
  assert.match(O.draw(tr, y, 'strike:' + opt(y, 'Composite Longbow').strike.id, 1).error, /Not enough free hands/);

  tr = O.drop(tr, y, opt(y, 'Guisarme').id).tracker;                 // Release: free
  assert.strictEqual(tr.turn.actionsUsed, 0);
  assert.deepStrictEqual(see(y, 'Guisarme', tr).reasons, ['On the ground: pick it up first.']);
  const bow = opt(y, 'Composite Longbow');
  tr = O.draw(tr, y, bow.id, 1).tracker;                              // Interact: one action
  assert.strictEqual(tr.turn.actionsUsed, 1);
  assert.strictEqual(see(y, 'Composite Longbow', tr).status, 'ready', 'carried in one hand, the other free to draw an arrow');
  tr = O.draw(tr, y, opt(y, 'Dagger').id, 1, true).tracker;            // free: setting up, no action
  assert.strictEqual(tr.turn.actionsUsed, 1);
  assert.deepStrictEqual(see(y, 'Composite Longbow', tr).reasons, ['Needs both hands: free your other hand.']);
  assert.strictEqual(see(y, 'Dagger', tr).status, 'ready');
});

test('hands: free-hand maneuvers, Climb, two-handed grips and two-weapon feats', () => {
  const y = character('fighter'), sw = character('swashbuckler'), ranger = character('ranger');
  let tr = O.freshTracker(y);                                          // guisarme in both hands
  assert.deepStrictEqual(see(y, 'Grapple', tr).reasons, ['No free hand.']);
  assert.strictEqual(see(y, 'Trip', tr).status, 'ready', 'the guisarme has the trip trait');
  assert.deepStrictEqual(see(y, 'Trip', tr).checks, [], 'the size limit is about the target and stays on the card, not as a check');
  assert.deepStrictEqual(see(y, 'Climb', tr).reasons, ['Needs both hands free.']);
  assert.strictEqual(see(y, 'Hammer Quake', tr).checks.length, 0, 'a non-finesse weapon in two hands');
  assert.deepStrictEqual(see(y, 'Reposition', tr).checks, ['No free hand: only if you are grabbing or restraining the target.']);
  tr = O.stow(tr, y, opt(y, 'Guisarme').id, true).tracker;
  assert.strictEqual(see(y, 'Climb', tr).status, 'ready');
  assert.match(see(y, 'Hammer Quake', tr).reasons.join(' '), /two hands/);

  let st = O.freshTracker(ranger);                                     // gill hook in both hands
  assert.deepStrictEqual(see(ranger, 'Twin Takedown', st).reasons, ['Needs two weapons in hand.']);
  st = O.stow(st, ranger, opt(ranger, 'Gill Hook').id, true).tracker;
  st = O.draw(st, ranger, opt(ranger, 'Dandpatta').id, 1, true).tracker;
  assert.match(see(ranger, 'Twin Takedown', st).reasons.join(' '), /two weapons/, 'one weapon is not two');
  assert.strictEqual(see(ranger, 'Raise a Shield', st).status, 'ready', 'one hand free of weapons: the buckler can be raised');

  // The bastard sword: one hand or two, with d12 dice in two.
  const bs = opt(sw, 'Bastard Sword');
  let t2 = O.stow(O.freshTracker(sw), sw, opt(sw, 'Flail').id, true).tracker;
  t2 = O.draw(t2, sw, bs.id, 1, true).tracker;
  assert.match(O.strikeDamage(bs, O.loadout(sw, t2.held))[0].formula, /d8/);
  assert.strictEqual(O.loadout(sw, t2.held).shield.name, 'Buckler');
  t2 = O.regrip(t2, sw, bs.id, 2).tracker;
  assert.strictEqual(t2.turn.actionsUsed, 1, 'adding a hand is an Interact');
  assert.match(O.strikeDamage(bs, O.loadout(sw, t2.held))[0].formula, /d12/);
  assert.strictEqual(O.loadout(sw, t2.held).shield, null, 'both hands on the sword: the buckler can\'t be raised');
  const raised = Object.assign({}, t2, { states: Object.assign({}, t2.states, { shieldRaised: true }) });
  assert.strictEqual(O.regrip(raised, sw, bs.id, 1).tracker.states.shieldRaised, true, 'a hand off keeps nothing lowered');
  assert.strictEqual(O.stow(Object.assign({}, raised, { held: [{ id: 'shield:0', hands: 0 }] }), sw, 'shield:0', true).tracker.states.shieldRaised, false, 'a shield put away is lowered');
});

test('spell slots: a spontaneous caster spends a slot of the rank, and a higher one only for a signature spell', () => {
  const bard = character('bard');
  const sp = (n, entry) => bard.options.find((o) => o.name === n && (!entry || o.spell.entry === entry));
  const cast = (tr, n, more) => { const t = O.use(tr, sp(n), 2, Object.assign({ character: bard }, more)); t.turn = O.freshTurn(); return t; };
  let tr = O.freshTracker(bard);
  assert.deepStrictEqual(see(bard, 'Fear', tr).spell, { kind: 'slots', left: 2, max: 2, rank: 3, guess: false }, 'Pathbuilder\'s perDay gives the count');
  tr = cast(cast(tr, 'Fear'), 'Slow');
  const fear = see(bard, 'Fear', tr);
  assert.strictEqual(fear.status, 'blocked');
  assert.match(fear.reasons.join(' '), /No rank 3 slots left/);
  assert.strictEqual(see(bard, 'Daze', tr).spell, null, 'cantrips draw on nothing');

  for (let i = 0; i < 3; i++) tr = cast(tr, 'Command');
  const cmd = see(bard, 'Command', tr);
  assert.strictEqual(cmd.status, 'check', 'rank 2 slots are left, but only a signature spell can use them');
  assert.match(cmd.checks.join(' '), /signature spell/);
  assert.strictEqual(see(bard, 'Protection', tr).spell.left, 0, 'Protection shares the rank 1 slots');
  assert.strictEqual(O.assess(sp('Protection', 'Other Spells (Staves etc)'), ctxFor(bard, tr)).spell.left, 1, 'but the staff\'s copy is its own');

  tr = cast(tr, 'Command', { castRank: 2 });                          // cast higher: spends a rank 2 slot
  assert.strictEqual(O.spellUse(bard, tr.spells).byOption[sp('Calm').id].pools[0].used, 1);
  const day = O.newDay(tr);
  assert.deepStrictEqual(day.spells.used, {}, 'daily preparations bring every slot back');
});

test('focus points, Refocus, and spells cast once a day', () => {
  const bard = character('bard');
  const cp = opt(bard, 'Counter Performance'), heal = opt(bard, 'Heal');
  let tr = O.freshTracker(bard);
  assert.deepStrictEqual(see(bard, 'Counter Performance', tr).spell, { kind: 'focus', left: 1, max: 1, rank: 3 });
  tr = O.use(tr, cp, 'reaction', { character: bard });
  tr.turn = O.freshTurn();
  assert.match(see(bard, 'Counter Performance', tr).reasons.join(' '), /No Focus Points left: Refocus/);
  assert.strictEqual(see(bard, 'Courageous Anthem', tr).status, 'ready', 'a focus cantrip costs no point');
  assert.match(O.refocus(O.freshTracker(bard), bard).error, /full/);
  tr = O.refocus(tr, bard).tracker;
  assert.strictEqual(see(bard, 'Counter Performance', tr).spell.left, 1);
  assert.strictEqual(O.endEncounter(O.use(tr, cp, 'reaction', { character: bard }), bard).spells.used.focus, 1, 'the end of an encounter brings no point back');

  tr = O.use(tr, heal, 1, { character: bard });
  assert.deepStrictEqual(see(bard, 'Heal', tr).reasons, ['Already cast; back at daily preparations.']);
  const again = O.use(tr, heal, 1, { character: bard });
  assert.deepStrictEqual(again.spells, tr.spells, 'with nothing left, casting anyway spends nothing more');

  // Pools set by hand: one more slot than Pathbuilder said.
  const pool = O.spellUse(bard, tr.spells).tracked[0].pools.find((p) => p.rank === 1);
  assert.strictEqual(O.spellUse(bard, O.resizePool(tr, pool, 1).spells).tracked[0].pools.find((p) => p.rank === 1).max, 4);
});

test('strike extras: Precise Strike follows panache, a Finisher replaces it for one attack, Sneak Attack is a switch', () => {
  const sw = character('swashbuckler');
  const flail = opt(sw, 'Flail'), fist = opt(sw, 'Fist'), bow = opt(sw, 'Composite Shortbow');
  let tr = O.freshTracker(sw);
  const lo = () => O.loadout(sw, tr.held);
  const view = (o) => O.strikeView(o, sw, tr, lo());
  assert.deepStrictEqual(O.extrasOf(sw).map((x) => x.id), ['precise', 'finisher']);
  assert.strictEqual(view(fist).damage.length, 1, 'no panache: nothing added');
  assert.strictEqual(view(fist).extras.find((x) => x.id === 'precise').auto, 'while you have panache');
  assert.deepStrictEqual(view(bow).extras, [], 'Precise Strike is for agile or finesse melee attacks');
  assert.deepStrictEqual(view(flail).extras, [], 'the flail is neither agile nor finesse');

  tr.states.panache = true;
  assert.deepStrictEqual(view(fist).damage.slice(1).map((d) => [d.formula, d.precision]), [['3', true]], 'Precise Strike at 5th level: 3 precision');
  tr = O.toggleExtra(tr, sw, 'finisher');
  assert.deepStrictEqual(view(fist).damage.slice(1).map((d) => d.formula), ['3d6'], 'the finisher\'s dice instead of the flat 3');
  tr = O.afterStrike(O.use(tr, fist), sw, fist, lo(), null);
  assert.deepStrictEqual(O.extrasOn(sw, tr), ['precise'], 'the finisher switch goes off after the attack');

  const rogue = character('rogue');
  const scarf = opt(rogue, 'Bladed Scarf');
  let rt = O.freshTracker(rogue);
  const rv = () => O.strikeView(scarf, rogue, rt, O.loadout(rogue, rt.held));
  assert.deepStrictEqual(scarf.strike.damage.map((d) => d.formula), ['2d6+4', '2d6'], 'the export has Sneak Attack typed in as extra damage');
  assert.deepStrictEqual(rv().damage.map((d) => d.formula), ['2d6+4'], 'which the switch replaces');
  assert.deepStrictEqual(rv().extras.map((x) => [x.id, x.on, !!x.auto]), [['sneak', false, false]]);
  rt = O.toggleExtra(rt, rogue, 'sneak');
  assert.deepStrictEqual(rv().damage.slice(1).map((d) => d.formula), ['2d6'], 'Sneak Attack at 5th level');
  rt = O.afterStrike(O.use(rt, scarf), rogue, scarf, O.loadout(rogue, rt.held), true);
  assert.deepStrictEqual(O.extrasOn(rogue, rt), ['sneak'], 'Sneak Attack lasts until switched off: the target decides it');
});

test('strike extras: Rage follows the Raging state, and Vicious Swing stays its own card', () => {
  const y = character('fighter');
  assert.deepStrictEqual(O.extrasOf(y), [], 'Vicious Swing is an activity card, not a switch');
  const barb = JSON.parse(JSON.stringify(y));
  barb.sheet.description = barb.sheet.description.replace(/^Fighter 15/, 'Barbarian 15') + '\nFury Instinct';
  barb.sheet.level = 15;
  const tr = O.freshTracker(barb);
  const gu = opt(barb, 'Guisarme'), dag = opt(barb, 'Dagger');
  assert.strictEqual(O.strikeView(gu, barb, tr, O.loadout(barb, tr.held)).damage.length, 1);
  tr.states.rage = true;
  assert.deepStrictEqual(O.strikeView(gu, barb, tr, O.loadout(barb, tr.held)).damage.slice(1).map((d) => d.formula), ['13'], 'fury instinct at 15th level');
  assert.deepStrictEqual(O.strikeView(dag, barb, tr, O.loadout(barb, tr.held)).damage.slice(1).map((d) => d.formula), ['6'], 'halved for an agile weapon');
});

test('skill action outcomes: what each result does, and what it puts on the player', () => {
  const sw = character('swashbuckler');
  const trip = O.skillAction(opt(sw, 'Trip'));
  assert.strictEqual(trip.id, 'trip');
  assert.strictEqual(O.versusText(trip), 'the target\'s Reflex DC');
  assert.strictEqual(O.skillAction(opt(sw, 'Stride')), null, 'not every action has outcomes');
  assert.strictEqual(O.skillAction(opt(sw, 'Fist')), null, 'nor a Strike');

  const crit = O.outcomeOf(trip, 'criticalSuccess', 'Tamsin');
  assert.match(crit.text, /falls prone and takes 1d6 bludgeoning/);
  assert.deepStrictEqual(crit.self, [], 'knocking the target down puts nothing on you');
  assert.deepStrictEqual(crit.damage, { formula: '1d6', type: 'bludgeoning' });

  const fumble = O.outcomeOf(trip, 'criticalFailure', 'Tamsin');
  assert.match(fumble.text, /^Tamsin loses balance/);
  let res = O.applyOutcome(O.freshTracker(sw), fumble);
  assert.deepStrictEqual(res.applied, ['Prone']);
  assert.ok(res.tracker.conditions.some((c) => c.key === 'off-guard' && c.auto), 'prone brings off-guard along');
  assert.deepStrictEqual(see(sw, 'Stride', res.tracker).reasons, ['Prone: only Crawl or Stand.'], 'and the cards follow');

  const escape = O.skillAction(opt(sw, 'Escape'));
  const grabbed = O.freshTracker(sw); grabbed.conditions = O.addCondition(grabbed.conditions, 'grabbed');
  res = O.applyOutcome(grabbed, O.outcomeOf(escape, 'success', 'Tamsin'));
  assert.deepStrictEqual(res.applied, ['No longer grabbed']);
  assert.deepStrictEqual(res.tracker.conditions, [], 'the off-guard grabbed brought goes too');

  const feint = O.skillAction(opt(sw, 'Feint'));
  res = O.applyOutcome(O.freshTracker(sw), O.outcomeOf(feint, 'criticalFailure', 'Tamsin'));
  assert.deepStrictEqual(res.applied, ['Off-Guard until the end of your next turn'], 'a critically failed Feint leaves you off-guard, for a while');
  const demo = O.outcomeOf(O.skillAction(opt(sw, 'Demoralize')), 'success', 'Tamsin');
  assert.match(demo.text, /^The target is frightened 1\. The target is then immune/, 'sentences start with a capital');
  assert.deepStrictEqual(O.applyOutcome(O.freshTracker(sw), demo).applied, [], 'frightening the target puts nothing on you');
});

test('hands: a thrown weapon leaves the hand when it is thrown', () => {
  const sw = character('swashbuckler');
  const bola = opt(sw, 'Bola');
  let tr = O.stow(O.freshTracker(sw), sw, opt(sw, 'Flail').id, true).tracker;
  tr = O.draw(tr, sw, bola.id, 1, true).tracker;
  tr = O.use(tr, bola);
  assert.ok(!tr.held.some((h) => h.id === bola.id));
  assert.deepStrictEqual(see(sw, 'Bola', tr).reasons, ['On the ground: pick it up first.']);
});

test('frequency: "once per round" comes back next turn, "once per day" only after daily preparations', () => {
  assert.deepStrictEqual(O.frequencyOf('once per round'), { limit: 1, resets: 'turn', label: 'once per round' });
  assert.strictEqual(O.frequencyOf('once per 10 minutes').resets, 'encounter');
  assert.strictEqual(O.frequencyOf('three times per day').limit, 3);
  assert.strictEqual(O.frequencyOf('no limit'), null);
  const ch = character('fighter');
  const daily = { id: 'x:daily', name: 'Daily Thing', cost: 1, traits: [], requirements: '', frequency: 'once per day', group: 'feat' };
  const perRound = { id: 'x:round', name: 'Round Thing', cost: 1, traits: [], requirements: '', frequency: 'once per round', group: 'feat' };
  const chx = Object.assign({}, ch, { options: ch.options.concat([daily, perRound]) });
  let tr = O.use(O.use(O.freshTracker(), daily), perRound);
  assert.match(O.assess(daily, ctxFor(chx, tr)).reasons.join(' '), /daily preparations/);
  assert.match(O.assess(perRound, ctxFor(chx, tr)).reasons.join(' '), /next turn/);
  tr = O.newTurn(tr, chx).tracker;
  assert.strictEqual(O.assess(perRound, ctxFor(chx, tr)).status, 'ready');
  assert.strictEqual(O.assess(daily, ctxFor(chx, tr)).status, 'blocked');
  tr = O.endEncounter(tr, chx);
  assert.strictEqual(O.assess(daily, ctxFor(chx, tr)).status, 'blocked');
  tr = O.newDay(tr);
  assert.strictEqual(O.assess(daily, ctxFor(chx, tr)).status, 'ready');
});

test('a new turn: actions and reaction back, shield lowered, stunned paid off; ending a turn lowers frightened', () => {
  const ch = character('bard');
  let tr = O.use(O.use(O.freshTracker(), opt(ch, 'Raise a Shield')), opt(ch, 'Aid'));
  tr.conditions = O.addCondition(O.addCondition(tr.conditions, 'stunned', 2), 'frightened', 2);
  const end = O.endTurn(tr);
  assert.strictEqual(end.tracker.conditions.find((c) => c.key === 'frightened').value, 1);
  const next = O.newTurn(end.tracker, ch);
  const t = next.tracker;
  assert.deepStrictEqual([t.turn.actionsUsed, t.turn.reactionUsed, t.turn.attacks, t.states.shieldRaised], [0, false, 0, false]);
  assert.ok(!t.conditions.some((c) => c.key === 'stunned'), 'stunned 2 took two actions and is gone');
  assert.match(next.notes.join(' '), /Stunned took 2 actions/);
});

test('timed conditions: a failed Feint\'s off-guard lasts through your next turn and ends with it', () => {
  const sw = character('swashbuckler');
  const feint = O.skillAction(opt(sw, 'Feint'));
  let tr = O.applyOutcome(O.freshTracker(sw), O.outcomeOf(feint, 'criticalFailure', 'Tamsin')).tracker;
  const og = () => tr.conditions.find((c) => c.key === 'off-guard');
  assert.deepStrictEqual(og().until, { at: 'end', left: 2, from: 'Feint' });
  let r = O.endTurn(tr); tr = r.tracker;
  assert.ok(og() && tr.turn.ended, 'still on through the others\' turns');
  assert.strictEqual(O.isMyTurn(tr), false);
  r = O.newTurn(tr, sw); tr = r.tracker;
  assert.ok(og(), 'and through your next turn');
  assert.strictEqual(O.untilText(og().until), 'until your turn ends');
  r = O.newTurn(tr, sw); tr = r.tracker;                         // New turn alone ends the turn first
  assert.ok(!og(), 'gone once that turn has ended');
  assert.match(r.notes.join(' '), /Off-Guard \(Feint\) has ended/);

  // Disarm's lasts only until your next turn starts
  const disarm = O.skillAction(opt(sw, 'Disarm'));
  tr = O.applyOutcome(O.freshTracker(sw), O.outcomeOf(disarm, 'criticalFailure', 'Tamsin')).tracker;
  tr = O.endTurn(tr).tracker;
  assert.ok(og(), 'on while the others act');
  tr = O.newTurn(tr, sw).tracker;
  assert.ok(!og(), 'off when your turn starts');

  // put on when it is not your turn (a reaction's outcome, after End turn), "your next turn" is the coming one
  tr = O.endTurn(O.freshTracker(sw)).tracker;
  tr = O.applyOutcome(tr, O.outcomeOf(feint, 'criticalFailure', 'Tamsin')).tracker;
  assert.strictEqual(og().until.left, 1);
});

test('timed conditions: set by hand, in rounds, outlasting prone, and ended with the encounter', () => {
  const ch = character('bard');
  let tr = O.freshTracker(ch);
  tr.conditions = O.addCondition(tr.conditions, 'clumsy', 1);
  tr.conditions = O.setUntil(tr.conditions, 'clumsy', O.untilFor('r2', true));
  assert.strictEqual(O.untilText(tr.conditions[0].until), 'for 2 more rounds');
  tr = O.newTurn(tr, ch).tracker;
  assert.strictEqual(O.untilText(tr.conditions[0].until), 'until your next turn starts');
  tr = O.newTurn(tr, ch).tracker;
  assert.deepStrictEqual(tr.conditions, [], 'two rounds later');
  assert.strictEqual(O.untilFor('', true), null, 'no timer');
  assert.deepStrictEqual(O.untilFor('end-turn', false), { at: 'end', left: 1 });

  // off-guard from a failed Feint on top of prone's: standing up leaves the Feint's; its time up with prone still on, prone's stays
  const sw = character('swashbuckler');
  const feint = O.outcomeOf(O.skillAction(opt(sw, 'Feint')), 'criticalFailure', 'Tamsin');
  tr = O.freshTracker(sw); tr.conditions = O.addCondition(tr.conditions, 'prone');
  tr = O.applyOutcome(tr, feint).tracker;
  const stood = O.removeCondition(tr.conditions, 'prone');
  assert.ok(stood.some((c) => c.key === 'off-guard'), 'standing up does not end the Feint\'s off-guard');
  let t = O.tick(O.tick(tr.conditions, 'end').conditions, 'end');
  const og = t.conditions.find((c) => c.key === 'off-guard');
  assert.ok(og && og.auto && !og.until, 'prone still causes it');
  assert.match(t.notes.join(' '), /prone still causes it/);

  tr = O.freshTracker(sw);
  tr.conditions = O.setUntil(O.addCondition(O.addCondition(tr.conditions, 'clumsy', 1), 'frightened', 1), 'clumsy', O.untilFor('r10', true));
  tr = O.endEncounter(tr, sw);
  assert.deepStrictEqual(tr.conditions.map((c) => c.key), ['frightened'], 'a timed condition ends with the encounter; an untimed one is left to the player');
});

test('ending a turn twice changes nothing, and a new turn after End turn does not end it again', () => {
  const ch = character('bard');
  let tr = O.freshTracker(ch);
  tr.conditions = O.addCondition(tr.conditions, 'frightened', 3);
  tr = O.endTurn(O.endTurn(tr).tracker).tracker;
  assert.strictEqual(tr.conditions[0].value, 2);
  tr = O.newTurn(tr, ch).tracker;
  assert.strictEqual(tr.conditions[0].value, 2, 'frightened dropped once, at the end of the turn');
  assert.strictEqual(tr.turn.ended, false);
});

test('a planned turn: each step assessed after the ones before it; moving a step changes what it can do', () => {
  const ya = character('fighter');
  const tr = O.freshTracker(ya);
  const plan = [{ key: 'a', id: opt(ya, 'Brutish Shove').id }, { key: 'b', id: opt(ya, 'Trip').id }, { key: 'c', id: opt(ya, 'Stride').id }, { key: 'd', id: opt(ya, 'Stride').id }];
  const look = (p, t) => O.planTurn(t || tr, ya, p).steps.map((s) => s.view && s.view.status);
  assert.deepStrictEqual(look(plan), ['blocked', 'ready', 'ready', 'blocked'], 'Press first; a fourth action is one too many');
  assert.match(O.planTurn(tr, ya, plan).steps[3].view.reasons[0], /No actions left/);
  const moved = O.movePlanned(plan, 'b', 0);
  assert.deepStrictEqual(moved.map((p) => p.key), ['b', 'a', 'c', 'd']);
  assert.deepStrictEqual(look(moved), ['ready', 'unlocked', 'ready', 'blocked']);
  // The attack before it shows in the roll: Trip second takes the multiple attack penalty.
  const trip = (p) => O.planTurn(tr, ya, p).steps.find((s) => s.entry.key === 'b').view.roll.bonus;
  assert.strictEqual(trip([plan[1]]) - trip([{ key: 'x', id: opt(ya, 'Guisarme').id }, plan[1]]), 5);
  // A step already done is in the tracker: it is skipped, and the rest start from the turn as it stands.
  const done = O.use(tr, opt(ya, 'Trip'));
  assert.deepStrictEqual(look([Object.assign({}, moved[0], { done: true })].concat(moved.slice(1)), done), [null, 'unlocked', 'ready', 'blocked']);
  assert.deepStrictEqual(O.movePlanned(plan, 'zz', 0).map((p) => p.key), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(O.planTurn(tr, ya, [{ key: 'q', id: 'gone' }]).steps, [{ entry: { key: 'q', id: 'gone' }, o: null, view: null }]);
  assert.strictEqual(O.planTurn(tr, ya, plan).end.turn.attacks, 2, 'end: the turn after every step');
  assert.ok(!tr.turn.actionsUsed, 'the tracker itself is left alone');
});

test('a planned turn with hand changes: Release is free, Interact an action, and later steps see the grip', () => {
  const sw = character('swashbuckler');
  const bs = opt(sw, 'Bastard Sword').id;
  let tr = O.freshTracker(sw);
  for (const h of tr.held.slice()) tr = O.handChange(tr, sw, { what: 'stow', id: h.id }, true).tracker;
  tr = O.handChange(tr, sw, { what: 'draw', id: bs, hands: 2 }, true).tracker;
  const run = (plan) => O.planTurn(tr, sw, plan);
  const show = (r) => r.steps.map((s) => s.o.name + ':' + s.o.cost + ':' + s.view.status);

  // Trip > Both hands > Strike, with both hands already on the sword: Trip needs a free hand.
  const a = run([{ key: 1, id: opt(sw, 'Trip').id }, { key: 2, hand: { what: 'regrip', id: bs, hands: 2 } }, { key: 3, id: bs }]);
  assert.match(a.steps[0].view.reasons[0], /free hand/i);
  // One hand off first, and it all works: Release free, Interact one action, the Strike at -5 with d12s.
  const b = run([{ key: 0, hand: { what: 'regrip', id: bs, hands: 1 } }, { key: 1, id: opt(sw, 'Trip').id }, { key: 2, hand: { what: 'regrip', id: bs, hands: 2 } }, { key: 3, id: bs }]);
  assert.deepStrictEqual(show(b), ['One hand off Bastard Sword:free:ready', 'Trip:1:ready', 'Both hands on Bastard Sword:1:ready', 'Bastard Sword:1:ready']);
  assert.strictEqual(b.steps[3].view.roll.bonus, opt(sw, 'Bastard Sword').strike.bonus - 5);
  assert.match(b.steps[3].view.sv.damage[0].formula, /d12/);
  assert.deepStrictEqual([b.end.turn.actionsUsed, b.end.turn.attacks, b.end.held[0].hands], [3, 2, 1 + 1]);
  // Stride > Strike > One hand off > Grapple: the Grapple has its free hand.
  const c = run([{ key: 1, id: opt(sw, 'Stride').id }, { key: 2, id: bs }, { key: 3, hand: { what: 'regrip', id: bs, hands: 1 } }, { key: 4, id: opt(sw, 'Grapple').id }]);
  assert.deepStrictEqual(c.steps.map((s) => s.view.status), ['ready', 'ready', 'ready', 'ready']);
  assert.strictEqual(c.steps[3].o.name, 'Grapple');
  // A blocked Draw (no actions left) is still played out, so the steps after it see the weapon in hand.
  const d = run([{ key: 1, id: opt(sw, 'Stride').id }, { key: 2, id: opt(sw, 'Stride').id }, { key: 3, id: opt(sw, 'Stride').id }, { key: 4, hand: { what: 'stow', id: bs } }, { key: 5, hand: { what: 'draw', id: opt(sw, 'Flail').id } }]);
  assert.deepStrictEqual(d.steps.slice(3).map((s) => s.view.status), ['blocked', 'blocked']);
  assert.deepStrictEqual(d.end.held.map((h) => h.id), [opt(sw, 'Flail').id]);
  // With hand changes free (Settings), an Interact costs nothing.
  assert.strictEqual(O.planTurn(tr, sw, [{ key: 1, hand: { what: 'stow', id: bs } }], { freeHands: true }).steps[0].o.cost, 'free');
});

test('Swap: a Draw and a Stow next to each other are one Interact, in either order', () => {
  const sw = character('swashbuckler');
  const bs = opt(sw, 'Bastard Sword').id, flail = opt(sw, 'Flail').id;
  let tr = O.freshTracker(sw);
  for (const h of tr.held.slice()) tr = O.handChange(tr, sw, { what: 'stow', id: h.id }, true).tracker;
  tr = O.handChange(tr, sw, { what: 'draw', id: bs, hands: 2 }, true).tracker;
  const show = (r) => r.steps.map((s) => s.o.name + ':' + s.o.cost + ':' + s.view.status);

  // Stow then Draw: the Draw is the free half.
  const a = O.planTurn(tr, sw, [{ key: 1, hand: { what: 'stow', id: bs } }, { key: 2, hand: { what: 'draw', id: flail } }]);
  assert.deepStrictEqual(show(a), ['Stow Bastard Sword:1:ready', 'Draw Flail:free:ready']);
  assert.ok(a.steps.every((s) => /^Swap/.test(s.o.source)));
  assert.deepStrictEqual([a.end.turn.actionsUsed, a.end.held.map((h) => h.id)], [1, [flail]]);
  // Draw then Stow, with both hands on the sword: the Swap frees the hand first.
  const b = O.planTurn(tr, sw, [{ key: 1, hand: { what: 'draw', id: flail } }, { key: 2, hand: { what: 'stow', id: bs } }]);
  assert.deepStrictEqual(show(b), ['Draw Flail:1:ready', 'Stow Bastard Sword:free:ready']);
  assert.deepStrictEqual([b.end.turn.actionsUsed, b.end.held.map((h) => h.id)], [1, [flail]]);
  // Something in between: two Interacts.
  const c = O.planTurn(tr, sw, [{ key: 1, hand: { what: 'stow', id: bs } }, { key: 2, id: opt(sw, 'Stride').id }, { key: 3, hand: { what: 'draw', id: flail } }]);
  assert.deepStrictEqual([c.steps[2].o.cost, c.end.turn.actionsUsed], [1, 3]);
  // Done straight away (not planned), and the second half says it was a Swap.
  const s1 = O.stow(tr, sw, bs, false), s2 = O.draw(s1.tracker, sw, flail, 1, false);
  assert.deepStrictEqual([s1.swap, s2.swap, s2.tracker.turn.actionsUsed], [false, true, 1]);
  // The same weapon back, or a third change after the Swap, is an Interact of its own.
  assert.strictEqual(O.draw(s1.tracker, sw, bs, 2, false).tracker.turn.actionsUsed, 2);
  assert.strictEqual(O.stow(s2.tracker, sw, flail, false).tracker.turn.actionsUsed, 2);
  // Picking up what was dropped is no Draw.
  const dropped = O.drop(tr, sw, bs).tracker;
  const p1 = O.stow(O.draw(dropped, sw, flail, 1, true).tracker, sw, flail, false);
  assert.strictEqual(O.draw(p1.tracker, sw, bs, 2, false).tracker.turn.actionsUsed, 2);
  // A Draw with no hand free and no Stow after it is still blocked.
  assert.match(O.planTurn(tr, sw, [{ key: 1, hand: { what: 'draw', id: flail } }]).steps[0].view.reasons[0], /free hands/);
});

test('the filter, dimmed cards and the hit points box', () => {
  const sw = character('swashbuckler');
  assert.strictEqual(O.kindOf(opt(sw, 'Trip')), 'standard');
  assert.strictEqual(O.kindOf(opt(sw, 'Bastard Sword')), 'gear');
  assert.strictEqual(O.kindOf(sw.options.find((o) => o.group === 'spell') || sw.options.find((o) => /feat/i.test(o.source))), 'class');
  assert.deepStrictEqual(O.KINDS.map((k) => k.key), ['all', 'class', 'standard', 'gear']);

  let tr = O.toggleDim(O.freshTracker(sw), 'core:stride');
  assert.deepStrictEqual(tr.dimmed, ['core:stride']);
  assert.deepStrictEqual(O.toggleDim(tr, 'core:stride').dimmed, []);
  assert.deepStrictEqual(O.endEncounter(tr, sw).dimmed, [], 'they come back when the encounter ends');

  assert.deepStrictEqual(['-7', '+5', '30', '=12', 't5', '5t', 'temp 4', ' - 3 ', 'x', '', '-'].map(O.parseHp),
    [{ kind: 'damage', n: 7 }, { kind: 'heal', n: 5 }, { kind: 'set', n: 30 }, { kind: 'set', n: 12 }, { kind: 'temp', n: 5 }, { kind: 'temp', n: 5 },
      { kind: 'temp', n: 4 }, { kind: 'damage', n: 3 }, null, null, null]);
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'damage', 8), { current: 37, temp: 0 }, 'temporary HP first');
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 0 }, 50, 'heal', 30), { current: 50, temp: 0 });
  assert.deepStrictEqual(O.applyHp(null, 50, 'set', 70), { current: 50, temp: 0 });
  assert.deepStrictEqual(O.applyHp({ current: 3, temp: 0 }, 50, 'damage', 9), { current: 0, temp: 0 });
  assert.deepStrictEqual(O.applyHp({ current: 3, temp: 6 }, 50, 'temp', 4), { current: 3, temp: 6 }, 'the higher temporary HP stays');
});

test('attacks counted for the multiple attack penalty: the attack trait, and activities that make Strikes', () => {
  const ya = character('fighter'), rg = character('ranger'), sw = character('swashbuckler');
  const n = (ch, name) => O.attackCount(opt(ch, name));
  assert.deepStrictEqual([n(ya, 'Trip'), n(ya, 'Guisarme'), n(ya, 'Brutish Shove'), n(ya, 'Vicious Swing'), n(sw, 'Confident Finisher'), n(rg, 'Twin Takedown')], [1, 1, 1, 2, 1, 2]);
  assert.deepStrictEqual([n(ya, 'Stride'), n(ya, 'Reactive Strike'), n(ya, 'Demoralize')], [0, 0, 0]);
  assert.strictEqual(O.use(O.freshTracker(rg), opt(rg, 'Twin Takedown')).turn.attacks, 2);
});

test('Strike activities: read from their text, with the weapon, penalty and damage for each Strike', () => {
  const ya = character('fighter'), rg = character('ranger');
  const fresh = O.freshTracker(ya);
  const strikes = (ch, name, tr, pick) => O.activityStrikes(opt(ch, name), ch, tr || O.freshTracker(ch), pick);
  const guisarme = opt(ya, 'Guisarme').strike.bonus;

  // Vicious Swing: one melee Strike with more weapon dice (two at 15th level), counted as two attacks.
  const vs = strikes(ya, 'Vicious Swing');
  assert.strictEqual(vs.strikes.length, 1);
  assert.strictEqual(vs.strikes[0].weapon.name, 'Guisarme');
  assert.match(vs.strikes[0].damage[0].formula, /^5d10/);
  assert.ok(vs.weapons.every((w) => w.o.strike.attackType !== 'ranged'), 'melee only');
  assert.strictEqual(O.use(fresh, opt(ya, 'Vicious Swing')).turn.attacks, 2);
  // Furious Focus: with the guisarme in both hands it counts as one attack; with the fist, two.
  assert.deepStrictEqual([vs.mapAdd, vs.lowered], [1, 'Furious Focus']);
  assert.strictEqual(strikes(ya, 'Vicious Swing', null, { weapons: [opt(ya, 'Fist').id] }).mapAdd, 2);

  // Brutish Shove: a two-handed weapon held in both hands, its failure line, its hit line.
  assert.deepStrictEqual(strikes(ya, 'Brutish Shove').weapons.map((w) => w.o.name), ['Guisarme']);
  assert.deepStrictEqual(O.activityOutcome(opt(ya, 'Brutish Shove'), 'failure', ya), ['The target becomes Off-Guard until the end of your current turn.']);
  assert.match(O.activityOutcome(opt(ya, 'Brutish Shove'), 'success', ya)[0], /^If you hit a target that is your size or smaller/);
  assert.strictEqual(O.activityOutcome(opt(ya, 'Felling Strike'), 'success', ya).length, 1);
  assert.strictEqual(O.activityOutcome(opt(ya, 'Felling Strike'), 'criticalSuccess', ya).length, 2, 'a critical hit adds its own sentence');

  // Whirlwind Strike: one Strike per enemy in reach, all at the penalty it started with; each counts as an attack.
  const after = O.use(fresh, opt(ya, 'Trip'));
  const ww = strikes(ya, 'Whirlwind Strike', after, { targets: 3 });
  assert.deepStrictEqual(ww.strikes.map((s) => s.bonus), [guisarme - 5, guisarme - 5, guisarme - 5]);
  assert.strictEqual(O.use(after, opt(ya, 'Whirlwind Strike'), undefined, { attacks: 3 }).turn.attacks, 4);

  // Avenge Ally rolls twice; Twin Takedown makes two Strikes with different weapons at the normal penalty.
  assert.ok(strikes(ya, 'Avenge Ally').activity.rollTwice);
  const tt = strikes(rg, 'Twin Takedown');
  assert.deepStrictEqual(tt.strikes.map((s) => s.weapon.name), ['Gill Hook', 'Dandpatta']);
  assert.strictEqual(tt.strikes[0].bonus - tt.strikes[1].bonus, opt(rg, 'Gill Hook').strike.bonus - opt(rg, 'Dandpatta').strike.bonus + (opt(rg, 'Dandpatta').strike.agile ? 4 : 5));
  // A weapon picked on the card is used.
  assert.strictEqual(strikes(ya, 'Felling Strike', null, { weapons: [opt(ya, 'Dagger').id] }).strikes[0].weapon.name, 'Dagger');

  // Blocked without a weapon it can use in hand.
  let bare = fresh;
  for (const h of fresh.held.slice()) bare = O.handChange(bare, ya, { what: 'stow', id: h.id }, true).tracker;
  assert.ok(O.assess(opt(ya, 'Brutish Shove'), O.contextOf(bare, ya)).reasons.includes('Needs a two-handed melee weapon, held in both hands.'));

  // Not an activity: a Strike, a skill action, a reaction, an option with a roll of its own.
  for (const [ch, n] of [[ya, 'Guisarme'], [ya, 'Trip'], [ya, 'Reactive Strike'], [ya, 'Stride']]) assert.strictEqual(O.strikeActivity(opt(ch, n), ch), null, n);
  // In a planned turn the activity's Strikes are seen as they would be then.
  const plan = O.planTurn(fresh, ya, [{ key: 1, id: opt(ya, 'Trip').id }, { key: 2, id: opt(ya, 'Vicious Swing').id }]);
  assert.strictEqual(plan.steps[1].view.act.strikes[0].bonus, guisarme - 5);
  assert.strictEqual(plan.end.turn.attacks, 2, 'Trip, and the Vicious Swing as one with Furious Focus');
});

test('targets: the DC for each roll, lowered by their conditions, and what skill actions do to them', () => {
  const ya = character('fighter');
  const SA = require('../../shared/src/skill-actions');
  const act = (n) => SA.ACTIONS.find((a) => a.name === n);
  let tr = O.addTarget(O.freshTracker(ya), { name: 'Ogre', ac: 17, fortitude: '11', reflex: 5, will: 4, perception: '', maxHp: 50 });
  const t = () => O.currentTarget(tr);
  assert.deepStrictEqual([t().name, t().hp, t().maxHp, t().perception], ['Ogre', 50, 50, null]);

  // What each roll is against: AC for a Strike, an activity's Strike or a spell attack; the skill action's DC otherwise.
  assert.deepStrictEqual([O.vsOf(opt(ya, 'Guisarme')), O.vsOf(opt(ya, 'Trip')), O.vsOf(opt(ya, 'Demoralize')), O.vsOf(opt(ya, 'Stride'))], ['ac', 'reflex', 'will', null]);
  assert.deepStrictEqual(['ac', 'fortitude', 'reflex', 'will'].map((v) => O.targetDc(t(), v).dc), [17, 21, 15, 14]);
  assert.strictEqual(O.targetDc(t(), 'perception'), null, 'not known: the DC box is used');

  // Trip and Demoralize put prone and frightened on it; its AC and saves drop.
  for (const [n, d] of [['Trip', 'success'], ['Demoralize', 'criticalSuccess'], ['Demoralize', 'success']]) tr = O.applyToTarget(tr, t().id, act(n), d).tracker;
  assert.deepStrictEqual(t().conditions.map((c) => c.key + (c.value > 1 ? c.value : '')).sort(), ['frightened2', 'off-guard', 'prone'], 'frightened 1 does not lower frightened 2');
  assert.strictEqual(O.targetDc(t(), 'ac').dc, 13);
  assert.deepStrictEqual(O.targetSave(t(), 'will'), { bonus: 2, mods: O.targetSave(t(), 'will').mods });
  assert.deepStrictEqual(O.needed(9, 13), { hit: 4, crit: 14 });

  // A Grapple's grabbed and a Feint's off-guard last until the end of the player's next turn.
  const r = O.applyToTarget(tr, t().id, act('Grapple'), 'success');
  assert.deepStrictEqual(r.applied, ['Grabbed until the end of your next turn']);
  tr = O.applyToTarget(r.tracker, t().id, act('Feint'), 'criticalSuccess').tracker;
  let n = O.newTurn(O.endTurn(tr).tracker, ya);
  assert.ok(O.currentTarget(n.tracker).conditions.some((c) => c.key === 'grabbed'), 'still on after one end of turn');
  n = O.endTurn(n.tracker);
  assert.ok(n.notes.includes('Ogre: Grabbed (Grapple) has ended.'));
  assert.ok(!O.currentTarget(n.tracker).conditions.some((c) => c.key === 'grabbed'));

  // Its own turn ending lowers its frightened; damage stops at 0; End encounter clears the targets.
  tr = O.targetTurnEnded(tr, t().id).tracker;
  assert.strictEqual(t().conditions.find((c) => c.key === 'frightened').value, 1);
  const h = O.hurtTarget(tr, t().id, 60);
  assert.deepStrictEqual([h.before, h.after], [50, 0]);
  assert.strictEqual(O.hurtTarget(h.tracker, t().id, -10).after, 10, 'healing');
  assert.deepStrictEqual(O.endEncounter(tr, ya).targets, []);
  // Editing, picking and removing.
  tr = O.addTarget(tr, { name: 'Wolf', ac: 18 });
  assert.strictEqual(t().name, 'Wolf', 'a new target is picked');
  const ogre = tr.targets[0].id;
  tr = O.updateTarget(tr, ogre, { name: 'Big Ogre', ac: '19' });
  assert.deepStrictEqual([tr.targets[0].name, tr.targets[0].ac], ['Big Ogre', 19]);
  tr = O.removeTarget(O.pickTarget(tr, ogre), ogre);
  assert.strictEqual(t().name, 'Wolf');
});

test('critical specialization on the target: its condition, after a save against the class DC for some', () => {
  const ya = character('fighter');
  const tr = O.addTarget(O.freshTracker(ya), { name: 'Ogre', ac: 17, fortitude: 11 });
  const id = tr.targetId;
  const on = (g, d) => O.applyCritSpec(tr, id, g, ya, d);
  assert.deepStrictEqual(on('sword').applied, ['Off-Guard until your next turn starts']);
  assert.deepStrictEqual(on('spear').applied, ['Clumsy 1 until your next turn starts']);
  assert.deepStrictEqual([on('hammer').applied, on('flail').applied], [['Prone'], ['Prone']]);
  // Brawling, firearm and sling: a Fortitude save against the class DC; only a failure puts it on.
  assert.deepStrictEqual([O.critSpecEffect('brawling', ya).save, O.critSpecEffect('brawling', ya).dc], ['fortitude', ya.classDc]);
  assert.deepStrictEqual(on('sling', 'success'), { tracker: tr, applied: [], resisted: true });
  assert.deepStrictEqual(on('sling', 'criticalFailure').applied, ['Stunned 1']);
  assert.deepStrictEqual(on('brawling', 'failure').applied, ['Slowed 1 until the end of your next turn']);
  // The bow pins only beside a surface: asked. Forced movement, splash and bleed stay as text.
  assert.ok(O.critSpecEffect('bow', ya).ask);
  for (const g of ['axe', 'bomb', 'club', 'polearm', 'knife', 'pick']) assert.strictEqual(O.critSpecEffect(g, ya), null, g);
  // The sword's off-guard ends when the player's next turn starts.
  const n = O.newTurn(O.endTurn(on('sword').tracker).tracker, ya);
  assert.ok(!O.currentTarget(n.tracker).conditions.some((c) => c.key === 'off-guard'));
});

test('giving an action back gives back its attack too', () => {
  const sw = character('swashbuckler');
  let tr = O.use(O.freshTracker(sw), opt(sw, 'Trip'));
  tr = O.use(tr, opt(sw, 'Stride'));
  tr = O.use(tr, opt(sw, 'Bastard Sword'));
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks], [3, 2]);
  tr = O.giveBackAction(tr, sw);
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks], [2, 1], 'the Strike');
  tr = O.giveBackAction(tr, sw);
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks], [1, 1], 'the Stride was no attack');
  const none = O.freshTracker(sw);
  assert.strictEqual(O.giveBackAction(none, sw), none);
});

test('turns the GM Aid starts: once a round, and a new encounter\'s first turn whatever its round number', () => {
  const T = O.turnStart;
  // someone else's turn, or none
  assert.deepStrictEqual(T({ state: 'other', round: 2, turnRound: 1 }), { saw: true });
  assert.deepStrictEqual(T({ state: 'next', round: 2, turnRound: 1 }), { saw: true });
  assert.strictEqual(T({ state: null, round: null, turnRound: 3 }), null, 'not over (the link is down, say): nothing changes');
  // your turn in a new round: every action back; the same round again (a reload): nothing
  assert.deepStrictEqual(T({ state: 'mine', round: 2, turnRound: 1 }), { start: 2 });
  assert.strictEqual(T({ state: 'mine', round: 2, turnRound: 2, sawOther: true }), null);
  // the encounter ends: turnRound goes to 0, and the next one's round 1 starts even after a round-1 encounter
  assert.deepStrictEqual(T({ over: true, turnRound: 1 }), { reset: true });
  assert.strictEqual(T({ over: true, turnRound: 0 }), null, 'once');
  assert.strictEqual(T({ over: true }), null, 'never in a GM Aid encounter: nothing to reset');
  assert.deepStrictEqual(T({ state: 'mine', round: 1, turnRound: 0 }), { start: 1 });
  // End encounter pressed in an older version left null: the next turn starts
  assert.deepStrictEqual(T({ state: 'mine', round: 1, turnRound: null }), { start: 1 });
  // never seen a round (the GM Aid just updated, perhaps mid-turn): only an ended turn starts
  assert.deepStrictEqual(T({ state: 'mine', round: 3 }), { mark: 3 });
  assert.deepStrictEqual(T({ state: 'mine', round: 3, ended: true }), { start: 3 });
  // no round (an older GM Aid): your turn starts once you ended the last or saw another's
  assert.deepStrictEqual(T({ state: 'mine', round: null, sawOther: true }), { start: null });
  assert.strictEqual(T({ state: 'mine', round: null }), null);
});

test('a new turn on a tracker with no states (an odd old save) gives it some, shield down and no Aid ready', () => {
  const sw = character('swashbuckler');
  const tr = O.freshTracker(sw);
  delete tr.states;
  const n = O.newTurn(tr, sw).tracker;
  assert.deepStrictEqual([n.states.shieldRaised, n.states.aidReady], [false, false]);
  const kept = O.newTurn(Object.assign(O.freshTracker(sw), { states: { panache: true, shieldRaised: true, aidReady: true } }), sw).tracker.states;
  assert.deepStrictEqual(kept, { panache: true, shieldRaised: false, aidReady: false }, 'the others stay');
});

test('a pip given back skips free actions and reactions, and takes a 2-action activity a piece at a time', () => {
  const base = character('swashbuckler');
  const strike = opt(base, 'Bastard Sword');
  const free = Object.assign({}, opt(base, 'Stride'), { id: 'test:free', name: 'Test Free', cost: 'free' });
  const two = Object.assign({}, strike, { id: 'test:two', name: 'Test Two', cost: 2 });
  const sw = Object.assign({}, base, { options: base.options.concat(free, two) });
  // a Strike, then a free action: the pip takes the Strike's attack back, and the free action stays
  let tr = O.use(O.use(O.freshTracker(sw), strike), free);
  tr = O.giveBackAction(tr, sw);
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks, tr.turn.used], [0, 0, ['test:free']]);
  assert.deepStrictEqual(tr.turn.struck, []);
  // a 2-action attack: one pip leaves it spent, the second takes it back
  tr = O.use(O.freshTracker(sw), two);
  tr = O.giveBackAction(tr, sw);
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks, tr.turn.used.length], [1, 1, 1], 'one of its two actions back');
  tr = O.giveBackAction(tr, sw);
  assert.deepStrictEqual([tr.turn.actionsUsed, tr.turn.attacks, tr.turn.used.length], [0, 0, 0], 'both back');
  // a turn saved before turn.spent: worked out from the options' costs
  const old = O.use(O.use(O.freshTracker(sw), strike), free);
  delete old.turn.spent;
  assert.deepStrictEqual(O.giveBackAction(old, sw).turn.used, ['test:free']);
});

test('critical specialization: by weapon group, from what gives it, on critical hits only', () => {
  const sw = character('swashbuckler');
  assert.deepStrictEqual(O.critSpecSources(sw).map((s) => s.from), ['Weapon Expertise']);
  const flail = O.attackOutcome(opt(sw, 'Flail'), 'criticalSuccess', sw);
  assert.strictEqual(flail.spec.group, 'flail');
  assert.strictEqual(flail.spec.text, 'The target is knocked prone.');
  assert.match(flail.spec.when[0].text, /expert proficiency/);
  assert.match(O.attackOutcome(opt(sw, 'Fist'), 'criticalSuccess', sw).spec.text, /Fortitude save against DC 20: on a failure, it is slowed 1/);
  assert.ok(!O.attackOutcome(opt(sw, 'Flail'), 'success', sw).spec, 'only on a critical hit');
  assert.ok(!O.attackOutcome(opt(sw, 'Flail'), 'criticalSuccess').spec, 'no character, no effect');

  const ya = character('fighter');
  assert.strictEqual(ya.classDc, 34);
  const dagger = O.critSpec(opt(ya, 'Dagger'), ya);
  assert.strictEqual(dagger.text, 'The target takes 1d6 persistent bleed damage + 2.');
  const guisarme = O.critSpec(opt(ya, 'Guisarme'), ya);
  assert.ok(guisarme.always, 'a grievous rune gives it whatever the feats say');
  assert.strictEqual(guisarme.when[0].from, 'Grievous rune');

  const bard = character('bard');
  assert.deepStrictEqual(O.critSpecSources(bard), []);
  assert.strictEqual(O.critSpec(bard.options.find((o) => o.strike), bard), null, 'a bard at 5th level has nothing that gives it');
  assert.deepStrictEqual(O.critSpecSources(character('rogue')).map((s) => s.from), ['Hobgoblin Weapon Familiarity', 'Weapon Tricks']);
});

test('attack outcomes: hit, critical hit with deadly and fatal, miss; a spell attack\'s own result lines', () => {
  const sw = character('swashbuckler');
  const flail = opt(sw, 'Flail');
  assert.deepStrictEqual(O.attackOutcome(flail, 'success'), { degree: 'success', label: 'Hit', text: 'Full damage.', hit: true, crit: false });
  assert.deepStrictEqual([O.attackOutcome(flail, 'failure').text, O.attackOutcome(flail, 'criticalFailure').label], ['No damage.', 'Critical miss']);
  const deadly = Object.assign({}, flail, { traits: flail.traits.concat('deadly-d10') });
  assert.strictEqual(O.attackOutcome(deadly, 'criticalSuccess').text, 'Double damage, plus 1d10 (deadly).');
  const fatal = Object.assign({}, flail, { traits: flail.traits.concat('fatal-d12') });
  assert.match(O.attackOutcome(fatal, 'criticalSuccess').text, /d12 dice and one more d12 \(fatal\)/);
  const spell = { name: 'Zap', traits: ['attack'], spell: { rank: 1, damage: [{ formula: '2d6', type: 'fire' }] },
    text: 'You zap it.\n\nCritical Success The target takes double damage and is dazzled.\n\nSuccess The target takes full damage.' };
  assert.ok(O.isSpellAttack(spell));
  assert.strictEqual(O.attackOutcome(spell, 'criticalSuccess').text, 'The target takes double damage and is dazzled.');
  assert.strictEqual(O.attackOutcome(spell, 'failure').text, 'No damage.', 'no line of its own: the plain result');
});

test('a hit told after the roll spends what lasts until a hit, and only that', () => {
  const fs = require('fs'), path = require('path');
  const pdf = require('../../shared/src/pdf-text').extractLines(fs.readFileSync(path.join(__dirname, '..', '..', 'shared', 'test', 'fixtures', 'ranger15-pathbuilder2e.pdf')));
  const rg = require('../src/character').characterFromPdf(pdf, require('./helpers').getLibs());
  const x = O.extrasOf(rg).find((e) => e.until === 'hit');
  assert.ok(x, 'the ranger has a precision edge');
  const bow = rg.options.find((o) => o.strike && o.strike.attackType === 'ranged') || rg.options.find((o) => o.strike);
  let tr = O.toggleExtra(O.freshTracker(rg), rg, x.id);
  tr = O.afterStrike(tr, rg, bow, O.loadout(rg, O.defaultLoadout(rg)), null);
  assert.ok(O.extrasOn(rg, tr).includes(x.id), 'not known to hit yet: still on');
  tr = O.afterHit(tr, rg, bow, O.loadout(rg, O.defaultLoadout(rg)));
  assert.ok(!O.extrasOn(rg, tr).includes(x.id), 'the GM says it hit: spent');
});

test('save spells: each of the target\'s results, basic or the spell\'s own, and its damage taken after the save', () => {
  const bard = character('bard');
  const daze = O.saveResults(opt(bard, 'Daze'));
  assert.strictEqual(daze.basic, true);
  assert.deepStrictEqual(daze.results.map((r) => [r.label, r.share, r.text]),
    [['Critical success', 0, 'No damage.'], ['Success', 0.5, 'Half damage.'], ['Failure', 1, 'Full damage.'], ['Critical failure', 2, 'Double damage.']]);
  const fear = O.saveResults(opt(bard, 'Fear'));
  assert.deepStrictEqual(fear.results.map((r) => r.text)[2], 'The target is Frightened 2.');
  assert.strictEqual(fear.results[0].share, null, 'no damage to share');
  const inv = O.saveResults(opt(bard, 'Blistering Invective'));
  assert.match(inv.results[3].text, /double the persistent fire damage/);
  assert.strictEqual(O.saveResults(opt(bard, 'Electric Arc')).statistic, 'reflex');
  assert.strictEqual(O.saveResults(opt(bard, 'Spiritual Armament')), null, 'no save');

  const rolled = { total: 7, persistent: [{ formula: '2d6', type: 'fire' }] };
  const r = (d, share) => ({ degree: d, share });
  assert.deepStrictEqual(O.damageAfterSave(rolled, r('success', 0.5), 'half'), { total: 3, persistent: [{ formula: '2d6', type: 'fire', half: true }] });
  assert.deepStrictEqual(O.damageAfterSave(rolled, r('criticalFailure', 2), 'half'), { total: 14, persistent: [{ formula: '4d6', type: 'fire' }] });
  assert.deepStrictEqual(O.damageAfterSave(rolled, r('criticalSuccess', 0), 'half'), { total: 0, persistent: [] });
  assert.strictEqual(O.damageAfterSave({ total: 1, persistent: [] }, r('success', 0.5), 'half').total, 1, 'half of 1 is still 1');

  // damage heightened in a higher slot, rolled once
  const arc = opt(bard, 'Electric Arc');
  assert.deepStrictEqual(O.spellEntries(arc), arc.spell.damage);
  const roll = O.rollSpellDamage([{ formula: '2d6', type: 'fire' }, { formula: '1d4', type: 'fire', persistent: true }], true, require('../../shared/src/dice'));
  assert.ok(roll.total >= 4 && roll.total <= 24, 'a critical spell attack doubles');
  assert.deepStrictEqual(roll.persistent, [{ formula: '2d4', type: 'fire' }]);
});

test('training: trained-only actions are blocked for an untrained character', () => {
  const ch = character('fighter');
  assert.match(see(ch, 'Pick a Lock').reasons.join(' '), /Needs training in Thievery/);
  assert.ok(!see(ch, 'Treat Wounds').reasons.some((r) => /training/.test(r)), 'she is trained in Medicine');
});

test('states offered: shield for someone with one, panache for a swashbuckler', () => {
  assert.deepStrictEqual(O.statesFor(character('bard')).map((s) => s.key), ['shieldRaised']);
  assert.ok(O.statesFor(character('swashbuckler')).some((s) => s.key === 'panache'));
  const states = O.statesFor(character('fighter'));
  assert.deepStrictEqual(states.filter((s) => !s.stance), [], 'Shield Block but no shield: nothing to raise');
  assert.deepStrictEqual(states.map((s) => s.label), ['Disruptive Stance'], 'the stance they have is a state to be in');
});

test('spells: slowed blocks a two-action cast with one action left; Heal spends what it is cast with', () => {
  const ch = character('bard');
  const spell = (n) => ch.options.find((o) => o.group === 'spell' && o.name === n);
  let tr = withConds(['slowed', 2]);
  assert.deepStrictEqual(O.assess(spell('Figment'), ctxFor(ch, tr)).reasons, ['Needs 2 actions; 1 left.']);
  assert.strictEqual(O.assess(spell('Heal'), ctxFor(ch, tr)).status, 'ready', 'one-action Heal still fits');
  tr = O.use(O.freshTracker(), spell('Heal'), 3);
  assert.strictEqual(tr.turn.actionsUsed, 3);
  assert.strictEqual(O.use(O.freshTracker(), spell('Heal'), 7).turn.actionsUsed, 1, 'an action count it cannot take falls back to the least');
});

test('using an option never changes the tracker it was given', () => {
  const ch = character('fighter');
  const tr = O.freshTracker();
  O.use(tr, opt(ch, 'Guisarme'));
  assert.deepStrictEqual(tr, O.freshTracker());
});

test('hit points typed in: damage comes off temporary HP first; the temp box sets temporary HP to what it says', () => {
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'damage', 7), { current: 38, temp: 0 });
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'set', 30), { current: 30, temp: 5 });
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'temp', 3), { current: 40, temp: 5 }, 'gaining temp HP keeps the higher');
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'setTemp', 3), { current: 40, temp: 3 }, 'typed: what it says');
  assert.deepStrictEqual(O.applyHp({ current: 40, temp: 5 }, 50, 'setTemp', 0), { current: 40, temp: 0 });
});

test('sorting cards: by modifier (best first, nothing to roll last), A-Z, or level; spells grouped by rank', () => {
  const card = (name, bonus, extra) => ({ o: Object.assign({ name }, extra || {}), view: { status: 'ready', roll: bonus === null ? null : { bonus } } });
  const list = [card('Seek', 7), card('Stride', null), card('Flail', 14), card('Fireball', null, { spell: { save: 'reflex', dc: 22, rank: 3 } }), card('Demoralize', 9)];
  assert.deepStrictEqual(O.sortCards(list, 'modifier').map((c) => c.o.name), ['Flail', 'Fireball', 'Demoralize', 'Seek', 'Stride'], 'a DC 22 spell sorts as +12');
  assert.deepStrictEqual(O.sortCards(list, 'alpha').map((c) => c.o.name), ['Demoralize', 'Fireball', 'Flail', 'Seek', 'Stride']);
  assert.strictEqual(O.sortCards(list, 'level')[4].o.name, 'Fireball', 'rank 3 after level-0 basics');
  assert.deepStrictEqual([O.spellRankOf({ spell: { cantrip: true } }).label, O.spellRankOf({ spell: { rank: 2 } }).label, O.spellRankOf({ spell: { type: 'focus', rank: 1 } }).label],
    ['Cantrips', 'Rank 2', 'Focus spells']);
});

test('sections with every card hidden go below the ones with a card on screen, each keeping its order', () => {
  const sec = (key, cards, hidden) => ({ group: { key }, cards: Array(cards).fill({}), hidden });
  const list = [sec('offense', 0, 3), sec('move', 2, 1), sec('skill', 0, 5), sec('passive', 4, 0), sec('reaction', 1, 0)];
  assert.deepStrictEqual(O.hiddenLast(list).map((s) => s.group.key), ['move', 'passive', 'reaction', 'offense', 'skill']);
  assert.strictEqual(O.hiddenLast(list).length, list.length);
});

test('off your turn: Strikes have no multiple attack penalty, except a readied one, which keeps the penalty from when you Readied', () => {
  const sw = character('swashbuckler');
  let tr = O.freshTracker(sw);
  const flail = () => O.offTurnStrikes(sw, O.contextOf(tr, sw), tr.readied).find((s) => s.o.name === 'Flail').roll.bonus;
  const fresh = flail();
  tr = O.use(tr, opt(sw, 'Flail'));
  tr = O.use(tr, opt(sw, 'Flail'));
  tr = O.endTurn(tr).tracker;
  assert.strictEqual(flail(), fresh, 'two Strikes this turn, but a reaction Strike off it has no penalty');
  tr = O.use(O.newTurn(tr, sw).tracker, opt(sw, 'Flail'));
  tr = O.use(tr, opt(sw, 'Flail'));
  tr = O.use(tr, opt(sw, 'Ready'));
  assert.deepStrictEqual([tr.readied.attacks, tr.readied.round], [2, tr.round || 1]);
  assert.strictEqual(O.offTurnStrikes(sw, O.contextOf(tr, sw), tr.readied).find((s) => s.o.name === 'Flail').roll.bonus, fresh - 10, 'the third-attack penalty');
  assert.ok(!O.newTurn(O.endTurn(tr).tracker, sw).tracker.readied, 'a readied action lasts until your next turn');
  assert.deepStrictEqual(sw.options.filter(O.reactionStrikes).map((o) => o.name), ['Reactive Strike'], 'the reaction that makes a Strike');
});

test('damage sent to the GM Aid: types written out, halves and doubles of a save, nothing left out', () => {
  assert.deepStrictEqual(O.damageParts([{ type: 's', amount: 9 }, { type: 'fire', amount: 3 }]), [{ type: 'slashing', amount: 9 }, { type: 'fire', amount: 3 }]);
  assert.deepStrictEqual(O.damageParts([{ type: 'fire', amount: 7 }, { type: 'cold', amount: 1 }], 0.5), [{ type: 'fire', amount: 3 }, { type: 'cold', amount: 1 }], 'half rounds down, at least 1');
  assert.deepStrictEqual(O.damageParts([{ type: 'fire', amount: 7 }], 0), []);
  assert.deepStrictEqual(O.damageParts([{ type: 'electricity', amount: 4 }], 2), [{ type: 'electricity', amount: 8 }]);
  assert.deepStrictEqual(O.damageParts([{ type: 'b', amount: 2 }, { type: 'bludgeoning', amount: 3 }, { type: '???', amount: 1 }]), [{ type: 'bludgeoning', amount: 5 }, { type: 'untyped', amount: 1 }]);
  assert.strictEqual(O.damageType('p or s'), 'piercing');
});

test('dying: down at 0 HP, hit while down, recovery checks, back up, Heroic Recovery, and death at 4 less doomed', () => {
  const keys = (r) => r.conditions.filter((c) => !c.auto).map((c) => c.key + (c.value > 1 || ['dying', 'wounded', 'doomed'].includes(c.key) ? ' ' + c.value : ''));
  let r = O.afterHp([], 10, 0, {});
  assert.deepStrictEqual(keys(r), ['dying 1', 'unconscious']);
  assert.match(r.notes[0], /Down: dying 1/);
  assert.deepStrictEqual(keys(O.afterHp([{ key: 'wounded', value: 1 }], 10, 0, { crit: true })), ['wounded 1', 'dying 3', 'unconscious'], 'a critical: 2 plus wounded');
  r = O.afterHp(r.conditions, 0, 0, { hurt: true });
  assert.strictEqual(r.dying, 2, 'hit while dying: 1 more');
  assert.strictEqual(O.afterHp(r.conditions, 0, 0, {}).dying, 2, 'set to 0 again without damage: no change');
  assert.deepStrictEqual(keys(O.recover(r.conditions, 'success')), ['dying 1', 'unconscious']);
  const stable = O.recover(r.conditions, 'criticalSuccess');
  assert.deepStrictEqual(keys(stable), ['unconscious', 'wounded 1'], 'stable: wounded 1, still unconscious');
  assert.strictEqual(O.recover(stable.conditions, 'failure'), null, 'not dying: no recovery check');
  assert.deepStrictEqual(keys(O.afterHp(stable.conditions, 0, 0, { hurt: true })), ['unconscious', 'wounded 1', 'dying 2'], 'hit while stable: down again, with wounded');
  const up = O.afterHp(r.conditions, 0, 5, {});
  assert.deepStrictEqual(keys(up), ['wounded 1']);
  assert.deepStrictEqual(up.notes, ['Back up: no longer dying; wounded 1.', 'Awake.']);
  const hero = O.heroicRecovery(r.conditions);
  assert.deepStrictEqual(keys(hero), ['unconscious'], 'no dying, wounded not raised');
  assert.strictEqual(O.recover([{ key: 'dying', value: 2 }], 'criticalFailure').dead, true, 'dying 4');
  assert.strictEqual(O.recover([{ key: 'dying', value: 1 }, { key: 'doomed', value: 1 }], 'criticalFailure').dead, true, 'doomed 1: dead at 3');
  assert.strictEqual(O.heroPoints({}), 1, 'one to start');
  assert.strictEqual(O.heroPoints({ heroPoints: 7 }), 3);
});

test('Aid: any trained skill, picked on the card; blocked until Prepare to Aid, which a new turn or Aid itself ends', () => {
  const ch = character('fighter');
  const C = require('../src/character');
  const aid = opt(ch, 'Aid'), prep = opt(ch, 'Prepare to Aid');
  assert.ok(prep, 'Prepare to Aid has a card');
  assert.deepStrictEqual([prep.cost, prep.group], [1, 'utility']);
  const choices = O.skillChoices(aid, ch);
  assert.ok(choices.length > 1, 'every trained skill');
  assert.ok(choices.every((s) => C.isTrained(ch, s)), 'only trained ones');
  assert.ok(C.skillBonus(ch, choices[0]) >= C.skillBonus(ch, choices[choices.length - 1]), 'best first');
  let tr = O.freshTracker();
  let v = see(ch, 'Aid', tr);
  assert.strictEqual(v.status, 'blocked');
  assert.match(v.reasons.join(' '), /Prepare to Aid first/);
  assert.strictEqual(v.roll.skill, choices[0], 'the best skill unless one is picked');
  const other = choices[choices.length - 1];
  const picked = O.assess(aid, Object.assign(ctxFor(ch, tr), { skillPick: { [aid.id]: other } }));
  assert.deepStrictEqual([picked.roll.skill, picked.roll.base], [other, C.skillBonus(ch, other)]);
  assert.strictEqual(O.assess(aid, Object.assign(ctxFor(ch, tr), { skillPick: { [aid.id]: 'not a skill' } })).roll.skill, choices[0]);
  tr = O.use(tr, prep);
  assert.strictEqual(tr.states.aidReady, true);
  v = see(ch, 'Aid', tr);
  assert.strictEqual(v.status, 'unlocked');
  assert.strictEqual(O.use(tr, aid).states.aidReady, false, 'Aid spends the preparation');
  assert.strictEqual(O.newTurn(tr, ch).tracker.states.aidReady, false, 'not used by your next turn: gone');
  assert.strictEqual(O.endEncounter(tr, ch).states.aidReady, false);
  assert.ok(!O.statesFor(ch).some((s) => s.key === 'aidReady'), 'no States switch: everyone has Aid, and the card shows it');
  assert.match(O.thirdAction(prep), /Aid reaction/);
  assert.strictEqual(O.thirdAction(aid), '', 'the reaction itself is no third action');
});

test('a plan step after Prepare to Aid sees Aid open, with the skill picked on the card', () => {
  const ch = character('fighter');
  const aid = opt(ch, 'Aid'), prep = opt(ch, 'Prepare to Aid'), other = O.skillChoices(aid, ch).slice(-1)[0];
  const res = O.planTurn(O.freshTracker(), ch, [{ key: 'a', id: prep.id }, { key: 'b', id: aid.id }], { skillPick: { [aid.id]: other } });
  assert.strictEqual(res.steps[1].view.status, 'unlocked');
  assert.strictEqual(res.steps[1].view.roll.skill, other);
});

test('Escape: Athletics or Acrobatics, the better one first', () => {
  const ch = character('fighter');
  const C = require('../src/character');
  const esc = opt(ch, 'Escape');
  const choices = O.skillChoices(esc, ch);
  assert.deepStrictEqual([...choices].sort(), ['acrobatics', 'athletics']);
  assert.ok(C.skillBonus(ch, choices[0]) >= C.skillBonus(ch, choices[1]));
  assert.deepStrictEqual(O.skillChoices(opt(ch, 'Trip'), ch), [], 'no choice on a plain skill action');
});

test('favorite chips: the pinned cards with a cost, in the order pinned, reactions and costless cards left out', () => {
  const card = (id, cost, costs) => ({ o: { id, name: id, cost, costs }, view: { status: 'ready' } });
  const cards = [card('a', 1), card('b', 'reaction'), card('c', 2), card('d', null), card('e', null, [1, 2, 3]), card('f', 'free'), card('g', 1)];
  assert.deepStrictEqual(O.favoriteChips(cards, ['g', 'b', 'e', 'd', 'a', 'f']).map((c) => c.o.id), ['g', 'e', 'a', 'f']);
  assert.deepStrictEqual(O.favoriteChips(cards, undefined), []);
});

test('damage dealt: the last roll from each attack, none once it missed, a save spell\'s by the picked result', () => {
  const hit = { attack: true, outcome: { hit: true }, dealt: 12 };
  const miss = { attack: true, outcome: { hit: false }, dealt: 9 };
  const unjudged = { attack: true, dealt: 7 };                     // no DC: counted
  const save = { save: { results: [] }, rolled: { total: 20 } };
  const unpicked = { save: { results: [] }, rolled: { total: 30 } };
  const row = (e) => (e === save ? { after: { total: 10 } } : null);
  assert.deepStrictEqual(O.dealtDamage([hit, miss, unjudged, save, unpicked, { title: 'Stride' }, null], row), { total: 29, count: 3 });
  assert.deepStrictEqual(O.dealtDamage([], row), { total: 0, count: 0 });
  assert.strictEqual(O.isTurnMark({ divider: true, title: 'New turn' }), true);
  assert.strictEqual(O.isTurnMark({ divider: true, title: 'Turn ended' }), true);
  assert.strictEqual(O.isTurnMark({ divider: true, title: 'Encounter over' }), true);
  assert.strictEqual(O.isTurnMark({ title: 'New turn' }), false, 'only a divider');
  assert.strictEqual(O.isTurnMark({ divider: true, title: 'HP changed in Owlbear' }), false);
});

test('damage breakdown: dice in brackets, then flat; ×2 for a crit doubled after; types only when there are several', () => {
  const Dice = require('../../shared/src/dice');
  const R = require('../../shared/src/rules');
  const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };
  const one = R.rollWeaponDamage({ entries: [{ formula: '2d6+4', type: 'slashing' }], evaluation: { modifierTotal: 3 }, crit: false, traits: [], rng: seq(5, 3), dice: Dice });
  assert.strictEqual(O.damageBreakdown(one), '[5+3]+4+3');
  const crit = R.rollWeaponDamage({ entries: [{ formula: '2d6+4', type: 'slashing' }], evaluation: null, crit: true, traits: ['deadly-d8'], rng: seq(5, 3, 7), dice: Dice });
  assert.strictEqual(O.damageBreakdown(crit), '([5+3]+4)×2+[7] deadly');
  const dd = R.rollWeaponDamage({ entries: [{ formula: '1d6+2', type: 'slashing' }], evaluation: null, crit: true, traits: [], rng: seq(4, 2), dice: Dice, doubleDice: true });
  assert.strictEqual(O.damageBreakdown(dd), '[4+2]+4', 'doubled dice show as rolled');
  const two = R.rollWeaponDamage({ entries: [{ formula: '1d8+4', type: 'slashing' }, { formula: '1d6', type: 'fire' }], evaluation: null, crit: true, traits: [], rng: seq(6, 3), dice: Dice });
  assert.strictEqual(O.damageBreakdown(two), '([6]+4)×2 slashing · [3]×2 fire');
  assert.strictEqual(O.damageBreakdown(Dice.roll('2d4+1', seq(2, 3))), '[2+3]+1', 'a plain roll (a skill action\'s damage)');
  assert.strictEqual(O.damageBreakdown(O.rollSpellDamage([{ formula: '2d6', type: 'fire' }], false, Dice, seq(1, 6))), '[1+6]');
  assert.strictEqual(O.damageBreakdown(null), '');
});

test('damage sent: a damage roll sent, or a save spell sent for its picked result', () => {
  const save = { save: {}, sentTo: 'Ogre' };
  const row = (e) => (e === save ? { after: { total: 9 } } : null);
  assert.strictEqual(O.sentDamage([{ damage: true, total: 14, sentTo: 'Ogre' }, { damage: true, total: 5 }, save, null], row), 23);
});

test('healing checks: Treat Wounds and Battle Medicine pick a DC by Medicine rank and heal by it', () => {
  const ch = character('rogue');                       // trained in Medicine, with Battle Medicine
  const bm = O.healingCheck(opt(ch, 'Battle Medicine'), ch, 9);
  assert.deepStrictEqual(bm.tiers.map((t) => t.dc), [15], 'trained: DC 15 only');
  assert.strictEqual(bm.wounded, false, 'Battle Medicine leaves the wounded condition');
  assert.strictEqual(O.healingCheck(opt(ch, 'Treat Wounds'), ch, 9).wounded, true);
  assert.strictEqual(O.healingCheck(opt(ch, 'Trip'), ch, 9), null, 'not a healing check');
  // a master: up to DC 30, and the default is the DC that heals the most on average for the bonus
  const master = Object.assign({}, ch, { skillRanks: Object.assign({}, ch.skillRanks, { medicine: 'M' }) });
  const low = O.healingCheck(opt(master, 'Treat Wounds'), master, 8), high = O.healingCheck(opt(master, 'Treat Wounds'), master, 26);
  assert.deepStrictEqual(low.tiers.map((t) => t.dc), [15, 20, 30]);
  assert.strictEqual(low.best, 20, '+8: DC 30 mostly fails, and DC 20\'s extra 10 HP outweighs its misses');
  assert.strictEqual(high.best, 30, '+26 makes DC 30 worth it');
  assert.strictEqual(O.healTier(high, 20).dc, 20, 'a DC picked on the card wins');
  assert.strictEqual(O.healFormula(O.healTier(high, 20), false), '2d8+10');
  assert.strictEqual(O.healFormula(O.healTier(high, 30), true), '4d8+30');
  const s = O.healOutcome(high, O.healTier(high, 20), 'success');
  assert.deepStrictEqual(s.heal, { formula: '2d8+10' });
  assert.match(s.text, /loses the wounded condition/);
  const cf = O.healOutcome(high, O.healTier(high, 20), 'criticalFailure');
  assert.strictEqual(cf.heal, null);
  assert.deepStrictEqual(cf.damage, { formula: '1d8', type: 'untyped' });
  assert.strictEqual(O.healOutcome(high, O.healTier(high, 20), 'failure').heal, null);
});

test('healing checks: Medic Dedication adds 5, 10 or 15 HP at DC 20, 30 or 40', () => {
  const ch = character('rogue');
  const medic = Object.assign({}, ch, { skillRanks: Object.assign({}, ch.skillRanks, { medicine: 'L' }), passives: ch.passives.concat([{ id: 'feat:medic-dedication', name: 'Medic Dedication' }]) });
  const hc = O.healingCheck(opt(medic, 'Treat Wounds'), medic, 30);
  assert.deepStrictEqual(hc.tiers.map((t) => t.medic), [0, 5, 10, 15]);
  assert.strictEqual(O.healFormula(O.healTier(hc, 40), false), '2d8+65');
});

test('healing spells: what they heal, by rank and actions; and who they can be for', () => {
  const list = require('../../shared/data/spells.json'), ch = {};
  const card = (name, rank) => { const s = list.find((x) => x.name === name); return { name, text: s.text, traits: s.traits, costs: / or | to /.test(s.time) ? [1, 2] : null,
    spell: { rank: s.rank, save: s.save, area: s.area, target: s.target, damage: Object.values(s.damage || {}), base: s, castRank: rank } }; };
  const h = (name, rank, actions) => O.healSpell(card(name, rank), ch, { castRank: rank, actions });
  assert.deepStrictEqual(h('Soothe', 1), { heal: '1d10+4', many: false, self: true, only: false });
  assert.match(h('Soothe', 3).heal, /^3d10\+12$/);
  assert.strictEqual(h('Lay on Hands', 4).heal, '24');
  assert.deepStrictEqual([h('Heal Animal', 2, 1).heal, h('Heal Animal', 2, 2).heal, h('Heal Animal', 2, 2).self], ['2d8', '2d8+16', false]);
  assert.strictEqual(h('Soothing Ballad', 7).many, true);
  assert.strictEqual(h('Harmonize Self', 2).only, true);
  assert.strictEqual(h('Life Link', 1).self, false);
  for (const n of ['Heal', 'Restoration', 'Cloak of Light', 'Life Siphon']) assert.strictEqual(h(n, 4), null, n);
});

test('roll parts: the sheet\'s number, then each modifier with its source, and the ones that didn\'t count', () => {
  const effects = [{ id: 'g', label: 'Guidance', byName: 'Val', source: 'Spell' }, { id: 'c', label: 'Curse', gm: true }, { id: 'b', label: 'Bless', source: 'Spell' }];
  const p = O.rollParts({ bonus: 8, mods: [{ label: 'Guidance', type: 'status', value: 1, fx: 'g', applied: true }, { label: 'Bless', type: 'status', value: 1, fx: 'b', applied: false, reason: 'Only the highest status bonus applies' },
    { label: 'Curse', type: 'untyped', value: -2, fx: 'c', applied: true }, { label: 'Frightened 1', type: 'status', value: -1, applied: true }] }, effects);
  assert.strictEqual(p.base, 10);
  assert.deepStrictEqual(p.mods.map((m) => [m.label, m.type, m.from, m.why]), [['Guidance', 'status', 'from Val', ''], ['Bless', 'status', 'Spell', 'Only the highest status bonus applies'], ['Curse', '', 'from the GM', ''], ['Frightened 1', 'status', '', '']]);
});
