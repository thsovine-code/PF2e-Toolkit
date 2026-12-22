/* Consumables as cards: reading an item's text (consumables.js), and using one (options.js). */
const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/consumables');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const A = require('../src/abilities');
const { character } = require('./helpers');

const LIST = require('../../shared/data/reference/gear.json').filter((i) => i.kind === 'consumable');
const item = (name) => { const i = LIST.find((x) => x.name === name); assert.ok(i, name); return Object.assign({ key: 'g:x' }, i); };
const card = (name) => U.card(item(name), C.splitText, C.key);
const POTION = 'gear:g:healing-potion-lesser', USE = 'use:g:healing-potion-lesser';
const start = () => { const ch = character('swashbuckler'); return { ch, tr: O.freshTracker(ch), o: ch.options.find((x) => x.id === USE) }; };
const inHand = (ch, tr) => O.draw(O.stow(tr, ch, 'strike:s0', true).tracker, ch, POTION).tracker;
const count = (ch, tr) => G.view(ch, tr, { held: tr.held.map((h) => h.id), dropped: tr.dropped }).items.find((i) => i.key === 'g:healing-potion-lesser').n;
const view = (o, ch, tr) => O.assess(o, O.contextOf(tr, ch));

test('consumables: how each is activated', () => {
  assert.equal(card('Healing Potion (Lesser)').cost, 1);
  assert.equal(card('Snapleaf').cost, 'reaction');
  assert.equal(card('Snapleaf').group, 'reaction');
  assert.ok(card('Snapleaf').trigger);
  assert.ok(card('Healing Potion (Lesser)').traits.includes('manipulate'), 'an Interact');
  for (const i of LIST.filter((x) => ['scroll', 'wand', 'snare', 'catalyst'].includes(x.category))) assert.equal(U.activation(i), null, i.name);
});

test('consumables: the card\'s text leaves out how it is used and made', () => {
  for (const i of LIST) { const c = U.card(Object.assign({ key: 'g:x' }, i), C.splitText, C.key); if (c) assert.doesNotMatch(c.text, /^(?:Usage|Activate|Effect:|Craft Requirements)\b/m, i.name); }
});

test('consumables: healing, and who it can be for', () => {
  assert.deepEqual(card('Healing Potion (Moderate)').ability, { heal: '3d8+10', to: 'any' });
  assert.deepEqual(card('Elixir of Life (Minor)').ability, { heal: '1d6', to: 'any' });
  assert.equal(card('Golden Breath Fulu').ability.to, 'me');
  for (const n of ['Crimson Godsblood Serum (Greater)', "Mender's Soup"]) assert.equal(U.healing(item(n)), '', n);
  assert.equal(card('Numbing Tonic (Lesser)').temp, '5');
  const h = O.abilityHeal(card('Healing Potion (Lesser)'));
  assert.equal(h.self, true);
  assert.equal(h.only, false);
});

test('consumables: bonuses are the listed effect at its grade, else a form from the text', () => {
  const { ch } = start(), quick = O.cardEffect(card('Quicksilver Mutagen (Greater)'), ch);
  assert.equal(quick.entry.versions[quick.at].grade, 'Greater');
  const life = O.cardEffect(card('Elixir of Life (Greater)'), ch).form;
  assert.deepEqual(life.mods, [{ type: 'item', value: 2, targets: ['saves'], when: 'against diseases and poisons' }]);
  assert.equal(life.lasts, '10m');
  assert.equal(O.cardEffect(card('Healing Potion (Lesser)'), ch), null);
});

test('consumables: a potion has to be in hand, and can be drawn first', () => {
  const { ch, tr, o } = start();
  assert.match(view(o, ch, tr).reasons[0], /Not in hand/);
  const full = O.draw(tr, ch, O.OBJECT_ID).tracker;
  assert.match(O.drawFirst(o, view(o, ch, full), O.contextOf(full, ch)).error, /hand free/);
  const free = O.stow(tr, ch, 'strike:s0', true).tracker, d = O.drawFirst(o, view(o, ch, free), O.contextOf(free, ch));
  assert.deepEqual(d, { id: POTION, hands: 1, cost: 1, error: '' });
  const two = JSON.parse(JSON.stringify(free));
  two.turn.actionsUsed = 2;
  assert.match(O.drawFirst(o, view(o, ch, two), O.contextOf(two, ch)).error, /Needs 2 actions/);
  const held = inHand(ch, tr);
  assert.equal(view(o, ch, held).status, 'ready');
  assert.equal(O.drawFirst(o, view(o, ch, held), O.contextOf(held, ch)), null);
});

test('consumables: using one takes it off the count and out of the hand, unless the player counts', () => {
  const { ch, tr, o } = start(), held = inHand(ch, tr), n = count(ch, held);
  const after = O.use(held, o, undefined, { character: ch });
  assert.equal(count(ch, after), n - 1);
  assert.ok(!after.held.some((h) => h.id === POTION));
  assert.equal(after.turn.actionsUsed, held.turn.actionsUsed + 1);
  assert.equal(count(ch, held), n, 'the tracker passed in is not changed');
  const kept = O.use(held, o, undefined, { character: ch, keepItems: true });
  assert.equal(count(ch, kept), n);
  const none = O.setGearCount(tr, ch, 'g:healing-potion-lesser', 0);
  assert.match(view(o, ch, none).reasons.join(' '), /none left/);
});

test('consumables: This turn plans the draw and the use', () => {
  const { ch, tr, o } = start(), free = O.stow(tr, ch, 'strike:s0', true).tracker;
  const plan = [{ key: 'a', hand: { what: 'draw', id: POTION, hands: 1 } }, { key: 'b', id: o.id, actions: 1 }];
  const r = O.planTurn(free, ch, plan, {});
  assert.equal(r.steps[1].view.status, 'ready');
  assert.equal(r.end.turn.actionsUsed, 2);
  assert.equal(count(ch, r.end), count(ch, free) - 1);
  assert.equal(count(ch, O.planTurn(free, ch, plan, { keepItems: true }).end), count(ch, free));
});

test('consumables: spell slots can be left to the player', () => {
  const ch = character('bard'), tr = O.freshTracker(ch), use = O.spellUse(ch, tr.spells);
  const o = ch.options.find((x) => x.spell && !x.spell.cantrip && use.byOption[x.id] && use.byOption[x.id].kind === 'slots');
  assert.notDeepEqual(O.use(tr, o, 2, { character: ch }).spells, tr.spells);
  assert.deepEqual(O.use(tr, o, 2, { character: ch, keepSlots: true }).spells, tr.spells);
});

test('consumables: what the app can\'t do is marked, and what it does isn\'t', () => {
  const { ch } = start();
  assert.deepEqual(A.gaps(card('Healing Potion (Lesser)'), ch), []);
  assert.ok(LIST.some((i) => { const c = U.card(Object.assign({ key: 'g:x' }, i), C.splitText, C.key); return c && A.gaps(c, ch).some((g) => g.kind === 'damage'); }));
});

test('consumables: cards name no reminders and are gear in the kind filter', () => {
  const { ch, o } = start();
  assert.equal(O.kindOf(o), 'gear');
  const r = C.reminders(ch);
  assert.ok(!Object.keys(r).some((id) => /^use:/.test(id)));
});
