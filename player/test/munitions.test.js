/* Items that hurt, bombs and ammunition (consumables.js, character.js, options.js), and the effects written by hand for items. */
const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/consumables');
const C = require('../src/character');
const G = require('../src/gear');
const O = require('../src/options');
const R = require('../../shared/src/rules');
const { getLibs } = require('./helpers');

const GEAR = require('../../shared/data/reference/gear.json');
const item = (name) => { const i = GEAR.find((x) => x.name === name); assert.ok(i, name); return Object.assign({ key: 'g:x' }, i); };
const card = (name) => U.card(item(name), C.splitText, C.key);
function archer(equipment) {
  const j = JSON.parse(JSON.stringify(require('../data/examples/ranger.json')));
  j.build.equipment = equipment;
  const ch = C.buildCharacter(j, getLibs()), bow = ch.options.find((o) => o.strike && o.strike.ammo === 'arrows');
  assert.ok(bow, 'the demo ranger has a bow');
  const tr = Object.assign(O.freshTracker(ch), { held: [{ id: bow.id, hands: 1 }], dropped: [] });
  return { ch, bow, tr };
}
const count = (ch, tr, key) => G.itemsOf(ch, tr).find((i) => i.key === key).n;
const view = (o, ch, tr, more) => O.assess(o, Object.assign(O.contextOf(tr, ch), more));

test('item damage: a save at the item\'s own DC, whoever uses it', () => {
  const o = card('Black Powder (Horn)');
  assert.deepEqual(o.ability.damage, [{ formula: '1d6', type: 'fire' }]);
  assert.deepEqual(O.saveDc(o, null, null), { value: 16, base: 16, delta: 0, mods: [] });
  const s = O.saveResults(o);
  assert.equal(s.basic, true);
  assert.equal(s.dc, 16);
  // no damage read where the save isn't a basic one, and its sentence stands in for the results it doesn't list
  const eye = card('Basilisk Eye');
  assert.deepEqual(eye.ability.damage, []);
  assert.match(O.saveResults(eye).results.find((r) => r.degree === 'failure').text, /Slowed 1/i);
});

test('item damage: poisons are left to the player, and every formula rolls', () => {
  for (const i of GEAR.filter((x) => x.kind === 'consumable')) {
    const h = U.harm(i);
    if (['poison', 'drug'].includes(i.category)) assert.equal(h, null, i.name);
    if (h) for (const d of h.damage) assert.match(d.formula, /^\d+d\d+(\+\d+)?$/, i.name);
  }
});

test('bombs: damage, what keeps burning, and a splash a critical hit doesn\'t double', () => {
  const dmg = U.bombDamage(item('Alchemist\'s Fire (Lesser)'));
  assert.deepEqual(dmg.map((d) => [d.formula, d.type, !!d.persistent, !!d.single]), [['1d8', 'fire', false, false], ['1', 'fire', true, false], ['1', 'fire', false, true]]);
  assert.deepEqual(U.bombDamage(item('Holy Water')).map((d) => d.formula + ' ' + d.type), ['1d6 spirit', '1 spirit']);
  const total = (crit) => R.rollWeaponDamage({ entries: dmg, crit, traits: [], dice: require('../../shared/src/dice'), rng: () => 0.5 }).total;
  assert.equal(total(true) - 1, (total(false) - 1) * 2);
});

test('bombs: one in the gear is a Strike; thrown, it is gone and not on the ground', () => {
  const { ch, tr } = archer([['Alchemist\'s Fire (Lesser)', 2]]);
  const bomb = ch.options.find((o) => o.strike && o.strike.bomb), key = 'g:alchemist-s-fire-lesser';
  assert.ok(bomb.strike.bonus > 0);
  const free = Object.assign({}, tr, { held: [] });
  assert.equal(O.drawFirst(bomb, view(bomb, ch, free), O.contextOf(free, ch)).cost, 1);
  const held = O.draw(free, ch, bomb.id).tracker, after = O.use(held, bomb, 1, { character: ch, useId: 'u' });
  assert.equal(count(ch, after, key), 1);
  assert.deepEqual([after.held, after.dropped], [[], []]);
  assert.deepEqual(after.takenOff, ['u:0']);
  assert.equal(count(ch, held, key), 2, 'the tracker it was given is untouched');
  assert.equal(count(ch, O.use(held, bomb, 1, { character: ch, keepItems: true }), key), 2);
  assert.match(O.attackOutcome(bomb, 'failure', ch).text, /only the 1 fire splash/);
  assert.equal(O.attackOutcome(bomb, 'criticalFailure', ch).text, 'No damage.');
});

test('ammunition: ordinary arrows are only counted when asked', () => {
  const { ch, bow, tr } = archer([['Arrows', 1]]);
  assert.equal(count(ch, O.use(tr, bow, 1, { character: ch }), 'g:arrows'), 1);
  const out = O.use(tr, bow, 1, { character: ch, countAmmo: true });
  assert.equal(count(ch, out, 'g:arrows'), 0);
  assert.match(view(bow, ch, out, { countAmmo: true }).reasons.join(), /No arrows left/);
  assert.notEqual(view(bow, ch, out).status, 'blocked');
  // planned: the second shot sees the first one's arrow gone
  const plan = [{ key: 'a', id: bow.id }, { key: 'b', id: bow.id }], p = O.planTurn(tr, ch, plan, { countAmmo: true });
  assert.deepEqual(p.steps.map((s) => s.view.status === 'blocked'), [false, true]);
});

test('ammunition: a special arrow is activated, goes with the next shot, and is kept if it isn\'t shot', () => {
  const { ch, bow, tr } = archer([['Antler Arrow', 2], ['Arrows', 5]]), o = ch.options.find((x) => x.name === 'Antler Arrow');
  assert.equal(o.cost, 1);
  assert.equal(o.item.shot.dc, 16);
  assert.match(view(o, ch, Object.assign({}, tr, { held: [] })).reasons.join(), /weapon in hand that shoots it/);
  const loaded = O.use(tr, o, 1, { character: ch });
  assert.equal(count(ch, loaded, 'g:antler-arrow'), 2, 'not used up until it is shot');
  assert.equal(O.loadedFor(loaded, ch, bow).name, 'Antler Arrow');
  const shots = O.shotsOf(loaded, ch, [bow, bow], { countAmmo: true });
  assert.deepEqual(shots.map((s) => s.kind), ['special', 'ammo']);
  const shot = O.use(loaded, bow, 1, { character: ch });
  assert.equal(count(ch, shot, 'g:antler-arrow'), 1);
  assert.equal(shot.turn.ammo, undefined);
  const ended = O.endTurn(loaded).tracker;
  assert.equal(O.loadedFor(ended, ch, bow), null);
  assert.equal(count(ch, O.newTurn(ended, ch).tracker, 'g:antler-arrow'), 2);
});

test('ammunition: what shoots what', () => {
  assert.ok(U.shotBy(item('Antler Arrow'), 'arrows'));
  assert.ok(!U.shotBy(item('Antler Arrow'), 'bolts'));
  assert.ok(U.shotBy({ fits: [], text: 'Ammunition any' }, 'bolts'));
  assert.ok(U.shotBy({ fits: ['repeating-crossbow-magazine'] }, 'magazine-repeating-crossbow'));
});

test('items: an effect with no numbers keeps its time, and fast healing is offered at the start of a turn', () => {
  const { ch, tr } = archer([['Potion of Flying', 1], ['Life-Boosting Oil (Lesser)', 1], ['Fear Gem', 1]]), of = (n) => ch.options.find((o) => o.name === n);
  const fly = O.cardEffect(of('Potion of Flying'), ch).form, e = O.EF.make(fly, { inTurn: true }).effect;
  assert.ok(e, 'made with no numbers');
  assert.equal(e.until.length, 10);
  const oil = O.EF.make(O.cardEffect(of('Life-Boosting Oil (Lesser)'), ch).form, { inTurn: true }).effect, on = Object.assign({}, tr, { effects: [e, oil] });
  assert.equal(O.effectReport(ch, on)[0].state, 'on');
  assert.equal(O.turnRows(ch, on)[0].n, 3);
  assert.ok(O.strikeActivity(of('Fear Gem'), ch));
});
