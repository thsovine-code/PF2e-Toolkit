/* The gear in the character's hands: drawing it, stowing it, bags, counts and This turn (options.js with gear.js). */
const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/gear');
const O = require('../src/options');
const { character } = require('./helpers');

const POTION = 'gear:g:healing-potion-lesser', TORCH = 'gear:g:torch', FLAIL = 'strike:s0';
const start = () => { const ch = character('swashbuckler'); return { ch, tr: O.freshTracker(ch) }; };
const ids = (tr) => tr.held.map((h) => h.id);
const empty = (tr, ch) => O.stow(tr, ch, FLAIL, true).tracker;
const itemOf = (ch, tr, name) => G.view(ch, tr, { held: ids(tr), dropped: tr.dropped }).items.find((i) => i.name === name);

test('gear in hand: a potion fills a hand for an Interact, and goes back to where it was', () => {
  const { ch, tr } = start(), d = O.draw(tr, ch, POTION).tracker;
  assert.ok(ids(d).includes(POTION));
  assert.equal(d.turn.actionsUsed, 1);
  assert.equal(O.loadout(ch, d.held).free, 0);
  assert.equal(itemOf(ch, d, 'Healing Potion (Lesser)').held, true);
  assert.match(O.draw(d, ch, 'gear:g:bolts').error, /free hands/);
  const s = O.stow(d, ch, POTION).tracker;
  assert.equal(s.turn.actionsUsed, 2);
  assert.equal(s.gear, undefined, 'nothing about the gear changed');
});

test('gear in hand: a Stow then a Draw of a potion is a Swap', () => {
  const { ch, tr } = start(), r = O.draw(O.stow(tr, ch, FLAIL).tracker, ch, POTION);
  assert.equal(r.swap, true);
  assert.equal(r.tracker.turn.actionsUsed, 1);
});

test('gear in hand: out of a backpack on your back takes both hands and two actions, and no Swap', () => {
  const { ch, tr } = start();
  assert.match(O.draw(tr, ch, TORCH).error, /both hands/);
  const s = O.stow(tr, ch, FLAIL).tracker, r = O.draw(s, ch, TORCH);
  assert.equal(r.tracker.turn.actionsUsed, 3);
  assert.ok(!r.swap);
  assert.deepEqual(r.tracker.turn.spent.slice(-1), [2]);
  assert.equal(O.giveBackAction(O.giveBackAction(r.tracker, ch), ch).turn.actionsUsed, 1);
  assert.match(O.draw(Object.assign({}, s, { turn: Object.assign({}, s.turn, { actionsUsed: 2 }) }), ch, TORCH).error, /Needs 2 actions/);
  const off = G.move(empty(tr, ch), ch, 'g:backpack', 'carried');
  assert.equal(O.draw(off, ch, TORCH).tracker.turn.actionsUsed, 1, 'off your back already');
  assert.equal(O.draw(tr, ch, TORCH, 1, true).tracker.turn.actionsUsed, 0, 'setting up: no actions, no hands to clear');
  assert.match(O.swapHands(tr, ch, { id: TORCH }, FLAIL).error, /isn't a Swap/);
});

test('gear in hand: one of a stack is out; the rest stay in the bag, and one on the ground weighs nothing', () => {
  const { ch, tr } = start(), t = O.draw(empty(tr, ch), ch, TORCH, 1, true).tracker;
  const v = (x) => G.view(ch, x, { held: ids(x), dropped: x.dropped }), group = (x, k) => v(x).groups.find((g) => g.key === k);
  assert.equal(group(t, 'held').items.find((i) => i.name === 'Torch').n, 5);
  assert.ok(Math.abs(group(tr, 'in:g:backpack').bulk - group(t, 'in:g:backpack').bulk - 1) < 1e-9);
  const down = O.drop(t, ch, TORCH).tracker;
  assert.deepEqual(group(down, 'ground').items.map((i) => i.name), ['Torch']);
  assert.equal(group(down, 'ground').bulk, 0);
  assert.equal(O.draw(down, ch, TORCH).tracker.turn.actionsUsed, 1, 'picked up in one');
});

test('gear in hand: a weapon down to none leaves your hand, and its Strike says so', () => {
  const { ch, tr } = start(), key = ch.gear.items.find((i) => i.card === FLAIL).key, card = ch.options.find((o) => o.id === FLAIL);
  assert.notEqual(O.assess(card, O.contextOf(tr, ch)).status, 'blocked');
  const none = O.setGearCount(tr, ch, key, 0);
  assert.ok(!ids(none).includes(FLAIL));
  assert.ok(ids(tr).includes(FLAIL), 'the old tracker is as it was');
  assert.deepEqual(O.assess(card, O.contextOf(none, ch)).reasons, ['You have none left (Gear).']);
  assert.match(O.draw(none, ch, FLAIL).error, /no Flail left/i);
  const packed = G.move(empty(tr, ch), ch, key, 'in:g:backpack');
  assert.deepEqual(O.assess(card, O.contextOf(packed, ch)).reasons, ['In your Backpack: get it out first.']);
});

test('gear in hand: a shield you no longer have is no longer raised', () => {
  const { ch, tr } = start();
  tr.states.shieldRaised = true;
  assert.equal(O.setGearCount(tr, ch, 'g:buckler', 0).states.shieldRaised, false);
});

test('gear in hand: This turn plans it, with what it costs', () => {
  const { ch, tr } = start();
  const p = O.planTurn(tr, ch, [{ key: 'a', hand: { what: 'stow', id: FLAIL } }, { key: 'b', hand: { what: 'draw', id: TORCH } }], {});
  assert.deepEqual(p.steps.map((s) => [s.o.name, s.o.cost, s.view.status]), [['Stow Flail', 1, 'ready'], ['Draw Torch from your Backpack', 2, 'ready']]);
  assert.equal(p.end.turn.actionsUsed, 3);
  const bad = O.planTurn(tr, ch, [{ key: 'b', hand: { what: 'draw', id: TORCH } }, { key: 'a', hand: { what: 'stow', id: FLAIL } }], {});
  assert.equal(bad.steps[0].view.status, 'blocked');
});

test('gear in hand: armor is never held, and a character with no gear read keeps the object', () => {
  const { ch } = start();
  assert.ok(!O.itemsOf(ch).some((i) => /Studded Leather/.test(i.name)));
  const old = Object.assign({}, ch, { gear: undefined });
  assert.equal(O.itemsOf(old).filter((i) => i.kind === 'item').length, 0);
  assert.ok(O.draw(O.freshTracker(old), old, O.OBJECT_ID).tracker);
});
