/* What the Bone Ledger reads off an Owlbear room's tokens (player/src/owlbear.js): the GM Aid's creatures as targets,
 * the player's own token, and the HP written back to it. */
const test = require('node:test');
const assert = require('node:assert');
const OB = require('../src/owlbear');
const O = require('../src/options');

const B = OB.BUBBLES, L = OB.LINK, T = OB.TARGET;
const token = (id, name, metadata, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, metadata: metadata || {} }, extra || {});
const ogreTarget = { v: 1, stance: 'enemy', ac: 15, fortitude: 12, reflex: 6, will: 4, perception: 9, conditions: [{ key: 'off-guard', value: null }] };
const room = [
  token('o1', 'Ogre', { [L]: { key: 'c:a' }, [B]: { health: 40, 'max health': 50, 'temporary health': 0, 'armor class': 15, hide: false }, [T]: ogreTarget }),
  token('g1', 'Goblin', { [L]: { key: 'c:b' }, [B]: { health: 9, 'max health': 9, 'armor class': 16, hide: true }, [T]: { v: 1, stance: 'enemy', ac: 16, fortitude: null, reflex: null, will: null, perception: null, conditions: [] } }),
  token('s1', 'Spy', { [L]: { key: 'c:c' }, [B]: { health: 20 }, [T]: { v: 1, hidden: true } }),
  token('h1', 'Hidden by hand', { [L]: { key: 'c:d' }, [T]: { v: 1, stance: 'enemy', ac: 14 } }, { visible: false }),
  token('a1', 'Guard', { [L]: { key: 'c:e' }, [B]: { health: 30, 'max health': 30, 'armor class': 18 }, [T]: { v: 1, stance: 'ally', ac: 18, conditions: [] } }),
  token('old', 'Bandit', { [L]: { key: 'c:f' }, [B]: { health: 12, 'max health': 12, 'armor class': 13 } }),
  token('done', 'Wolf', { [L]: { key: 'c:g' }, [B]: { health: 0, 'max health': 18, 'armor class': 15 }, [T]: { v: 1, off: true } }),
  token('p1', 'Bufor Rutius', { [L]: { key: 'pc:x' }, [B]: { health: 60, 'max health': 68, 'temporary health': 0 } }, { createdUserId: 'me' }),
  token('n1', 'Just a map pin', {}),
  Object.assign(token('m', 'Map'), { layer: 'MAP' })
];

test('owlbear: the GM Aid\'s creatures on the map are targets; hidden ones, PCs and other tokens are not', () => {
  const live = OB.liveTargets(room);
  assert.deepStrictEqual(live.map((t) => t.name), ['Goblin', 'Ogre', 'Guard'], 'enemies first, then allies, by name');
  const ogre = live.find((t) => t.name === 'Ogre');
  assert.deepStrictEqual([ogre.id, ogre.live, ogre.ac, ogre.fortitude, ogre.will, ogre.hp, ogre.maxHp], ['live:o1', true, 15, 12, 4, 40, 50]);
  assert.deepStrictEqual(ogre.gmConditions, [{ key: 'off-guard', value: null }]);
  const goblin = live.find((t) => t.name === 'Goblin');
  assert.deepStrictEqual([goblin.hp, goblin.maxHp, goblin.ac, goblin.reflex], [null, null, 16, null], 'the GM hides its HP; saves not shared');
  assert.ok(!live.some((t) => t.name === 'Bandit'), 'no target data (a token the bridge no longer looks after): not live');
  assert.ok(!live.some((t) => t.name === 'Wolf'), 'target data off (no live encounter): not live');
  assert.strictEqual(ogre.damage, null, 'the GM takes no damage from Bone Ledgers unless the token says so');
});

test('owlbear: a creature whose GM takes damage from the Bone Ledger says so, and how', () => {
  const asks = token('o2', 'Ogre', { [L]: { key: 'c:a' }, [B]: { health: 40 }, [T]: Object.assign({}, ogreTarget, { damage: 'ask' }) });
  const auto = token('o3', 'Imp', { [L]: { key: 'c:h' }, [T]: { v: 1, stance: 'enemy', ac: 17, damage: 'auto' } });
  const odd = token('o4', 'Odd', { [L]: { key: 'c:i' }, [T]: { v: 1, stance: 'enemy', ac: 17, damage: 'yes please' } });
  const live = OB.liveTargets([asks, auto, odd]);
  assert.deepStrictEqual(live.map((t) => [t.name, t.damage]), [['Imp', 'auto'], ['Odd', null], ['Ogre', 'ask']]);
  assert.deepStrictEqual(OB.damageTarget(asks), { key: 'c:a', mode: 'ask' });
  assert.strictEqual(OB.damageTarget(odd), null);
  assert.strictEqual(OB.damageTarget(room.find((t) => t.id === 'done')), null, 'off: no damage');
  assert.strictEqual(OB.damageTarget(token('p', 'PC', { [L]: { key: 'pc:x' }, [T]: { v: 1, damage: 'auto' } })), null, 'never a PC');
});

test('owlbear: live targets replace the old live ones, keep hand-typed targets and the player\'s own conditions', () => {
  let tr = O.addTarget(O.freshTracker(), { name: 'Typed', ac: 20 });
  const typedId = tr.targetId;
  tr = OB.mergeLive(tr, OB.liveTargets(room));
  assert.deepStrictEqual(tr.targets.map((t) => t.name), ['Typed', 'Goblin', 'Ogre', 'Guard']);
  assert.strictEqual(tr.targetId, typedId);
  // The player Trips the Ogre: prone is theirs until the GM puts it on in the GM Aid.
  tr = O.pickTarget(tr, 'live:o1');
  tr = O.targetConditions(tr, 'live:o1', (c) => O.addCondition(c, 'prone'));
  tr = OB.mergeLive(tr, OB.liveTargets(room));
  const ogre = O.currentTarget(tr);
  assert.ok(ogre.conditions.some((c) => c.key === 'prone'), 'kept across an update');
  // AC 15 from the GM Aid already counts its off-guard; the player's prone adds its own −2 only once (off-guard).
  assert.strictEqual(O.targetDc(ogre, 'ac').dc, 15, 'prone brings off-guard, which the GM already counted');
  tr = O.targetConditions(tr, 'live:o1', (c) => O.addCondition(O.removeCondition(c, 'prone'), 'frightened', 1));
  assert.strictEqual(O.targetDc(O.currentTarget(tr), 'ac').dc, 14, 'frightened 1 the GM has not put on yet');
  assert.strictEqual(O.targetDc(O.currentTarget(tr), 'will').dc, 13, 'Will 4 + 10, less frightened');
  // The GM puts frightened on: theirs counts, the player's copy goes.
  const gmFrightened = room.map((t) => (t.id === 'o1' ? token('o1', 'Ogre', Object.assign({}, t.metadata, { [T]: Object.assign({}, ogreTarget, { ac: 14, conditions: [{ key: 'frightened', value: 1 }] }) })) : t));
  tr = OB.mergeLive(tr, OB.liveTargets(gmFrightened));
  assert.deepStrictEqual(O.currentTarget(tr).conditions, []);
  assert.strictEqual(O.targetDc(O.currentTarget(tr), 'ac').dc, 14);
  // The Ogre leaves the map: so does the target, and nothing is picked.
  tr = OB.mergeLive(tr, OB.liveTargets(room.filter((t) => t.id !== 'o1')));
  assert.strictEqual(tr.targetId, null);
  assert.ok(!tr.targets.some((t) => t.name === 'Ogre'));
});

test('owlbear: the turn order from Owlbear\'s Initiative Tracker, and where the player stands in it', () => {
  const I = OB.INIT;
  const inInit = (id, name, count, active, meta, extra) => token(id, name, Object.assign({ [I]: { count, active } }, meta || {}), extra);
  const tokens = [
    inInit('p1', 'Bufor Rutius', '14', false, { [L]: { key: 'pc:x' } }),
    inInit('o1', 'Ogre', '20', true, { [L]: { key: 'c:a' } }),
    inInit('v1', 'Valeros', '9', false, { [L]: { key: 'pc:y' } }),
    inInit('w1', 'Wolf', '14', false),                                     // the GM's own token, not linked
    inInit('s1', 'Spy', '17', false, { [L]: { key: 'c:s' } }, { visible: false }),
    inInit('x1', 'Nobody', 'abc', false),
    token('n1', 'Not in it', { [L]: { key: 'c:z' } })
  ];
  assert.deepStrictEqual(OB.turnOrder(tokens).map((e) => e.name), ['Ogre', 'Bufor Rutius', 'Wolf', 'Valeros', 'Nobody'], 'highest first, on a tie the PC before the unlinked token, hidden left out');
  const at = (activeId) => tokens.map((t) => (OB.initOf(t) ? token(t.id, t.name, Object.assign({}, t.metadata, { [I]: { count: t.metadata[I].count, active: t.id === activeId } }), { visible: t.visible }) : t));
  assert.strictEqual(OB.turnInfo(at('o1'), 'p1').state, 'next', 'right after the Ogre');
  assert.strictEqual(OB.turnInfo(at('p1'), 'p1').state, 'mine');
  assert.strictEqual(OB.turnInfo(at('w1'), 'p1').state, 'other');
  assert.strictEqual(OB.turnInfo(at('w1'), 'p1').current.name, 'Wolf');
  assert.strictEqual(OB.turnInfo(at('x1'), 'o1').state, 'next', 'round the end of the order');
  assert.strictEqual(OB.turnInfo(at(null), 'p1').state, null, 'no turn running');
  // An enemy's turn: a GM Aid creature marked as an enemy (the Wolf, unlinked, is nobody's guess).
  const withT = (list, id, tg) => list.map((t) => (t.id === id ? token(t.id, t.name, Object.assign({}, t.metadata, { [T]: tg }), { visible: t.visible }) : t));
  assert.strictEqual(OB.turnInfo(withT(at('o1'), 'o1', { v: 1, stance: 'enemy' }), 'v1').enemy, true);
  assert.strictEqual(OB.turnInfo(withT(at('o1'), 'o1', { v: 1, stance: 'ally' }), 'v1').enemy, false, 'an ally creature');
  assert.strictEqual(OB.turnInfo(withT(at('o1'), 'o1', { v: 1, off: true }), 'v1').enemy, false, 'not in the live encounter');
  assert.strictEqual(OB.turnInfo(at('w1'), 'p1').enemy, false);
  assert.strictEqual(OB.turnInfo(at('o1'), 'n1').state, null, 'not in the order');
  // The companion sends the tracker's unlinked tokens too, but never hidden ones or anything else of theirs.
  const sent = OB.roomTokens(tokens.concat(token('plain', 'Tree', { other: 1 })));
  assert.deepStrictEqual(sent.map((t) => t.id), ['p1', 'o1', 'v1', 'w1', 'x1', 'n1']);
  assert.deepStrictEqual(sent.find((t) => t.id === 'w1').metadata, { [I]: { count: '14', active: false } });
});

test('owlbear: tied initiative goes as the GM Aid runs it: enemies, PCs, then allies, neutrals and unlinked tokens', () => {
  const I = OB.INIT;
  const at = (id, name, key, stance, active) => token(id, name, Object.assign({ [I]: { count: '15', active: !!active } }, key ? { [L]: { key } } : {}, stance ? { [T]: { v: 1, stance } } : {}));
  const room = (activeId) => [
    at('al', 'Abe the ally', 'c:al', 'ally'), at('un', 'A lamp', null, null), at('ne', 'Aldo', 'c:ne', 'neutral'),
    at('p2', 'Zora', 'pc:z'), at('p1', 'Mira', 'pc:b'),
    at('g10', 'Goblin 10', 'c:g10', 'enemy'), at('g2', 'Goblin 2', 'c:g2', 'enemy')
  ].map((t) => (t.id === activeId ? token(t.id, t.name, Object.assign({}, t.metadata, { [I]: { count: '15', active: true } })) : t));
  assert.deepStrictEqual(OB.turnOrder(room()).map((e) => e.name), ['Goblin 2', 'Goblin 10', 'Mira', 'Zora', 'A lamp', 'Abe the ally', 'Aldo']);
  assert.strictEqual(OB.turnInfo(room('g10'), 'p1').state, 'next', 'after the last enemy on the same number');
  assert.strictEqual(OB.turnInfo(room('g2'), 'p1').state, 'other', 'not after the first of them');
  assert.strictEqual(OB.turnInfo(room('al'), 'p1').state, 'other', 'an ally on the same number comes later');
  assert.strictEqual(OB.turnInfo(room('ne'), 'p1').state, 'other');
  // The GM Aid's own word on who is next (bridge 22) wins over the order worked out here; anything but true or false is no word.
  const told = (next, activeId) => room(activeId).map((t) => (t.id === 'p2' ? token('p2', 'Zora', Object.assign({}, t.metadata, { [OB.TURN]: { v: 1, round: 2, next } })) : t));
  assert.strictEqual(OB.turnInfo(told(true, 'g10'), 'p2').state, 'next', 'Zora goes before Mira in the GM Aid');
  assert.strictEqual(OB.turnInfo(told(false, 'p1'), 'p2').state, 'other');
  assert.strictEqual(OB.turnInfo(told(true, 'p2'), 'p2').state, 'mine');
  assert.strictEqual(OB.turnInfo(told('yes', 'p1'), 'p2').state, 'next', 'worked out here');
  assert.strictEqual(OB.turnInfo(OB.roomTokens(told(true, 'g10')), 'p2').state, 'next', 'the companion passes it on');
  // A higher number still goes first, whoever it is, and tokens with no number stay last, enemies first among them.
  const none = (id, name, key, stance) => { const t = at(id, name, key, stance); return token(id, name, Object.assign({}, t.metadata, { [I]: { count: '', active: false } })); };
  const pcAhead = token('p1', 'Mira', { [L]: { key: 'pc:b' }, [I]: { count: '16', active: false } });
  assert.deepStrictEqual(OB.turnOrder([none('n1', 'Ann', 'pc:n'), none('n2', 'Zed', 'c:n', 'enemy'), at('g2', 'Goblin 2', 'c:g2', 'enemy'), pcAhead]).map((e) => e.name), ['Mira', 'Goblin 2', 'Zed', 'Ann']);
});

test('owlbear: the companion manifest\'s paths are whole paths from the site root, to files that exist', () => {
  // Owlbear joins the site's address and each path as they are ("…github.io" + "popover.html" is no address), so each
  // starts with a slash and the GitHub Pages repository folder; player/serve.js swaps that folder out locally.
  const fs = require('fs'), path = require('path');
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, '../owlbear/manifest.json'), 'utf8'));
  for (const p of [m.icon, m.background_url, m.action.icon, m.action.popover]) {
    assert.match(p, /^\/[^/]+\/player\/owlbear\/[\w.-]+$/, p);
    assert.ok(fs.existsSync(path.join(__dirname, '../owlbear', path.basename(p))), p);
  }
});

test('owlbear: the player\'s own token, and their HP written to it', () => {
  const ch = { name: 'Bufor Rutius' };
  assert.strictEqual(OB.myToken(room, ch, 'me').id, 'p1');
  assert.strictEqual(OB.myToken(room, { name: 'Bufor' }, null).id, 'p1', 'a first-name match');
  assert.strictEqual(OB.myToken(room, { name: 'Ogre' }, null), null, 'only tokens linked to a PC');
  assert.strictEqual(OB.myToken(room, ch, null, 'a1').id, 'a1', 'one picked by hand wins');
  const two = room.concat(token('p2', 'Bufor Rutius', { [L]: { key: 'pc:y' } }, { createdUserId: 'someone' }));
  assert.strictEqual(OB.myToken(two, ch, 'someone').id, 'p2', 'the one the player owns');

  const mine = OB.myToken(room, ch, 'me');
  assert.deepStrictEqual(OB.tokenHp(mine), { current: 60, temp: 0, max: 68 });
  const u = OB.hpUpdate(mine, { current: 53, temp: 5 });
  assert.deepStrictEqual(u.metadata[B], { health: 53, 'max health': 68, 'temporary health': 5 });
  assert.deepStrictEqual(u.metadata[L], { key: 'pc:x' }, 'the rest of the token is kept');
  assert.strictEqual(OB.hpUpdate(mine, { current: 60, temp: 0 }), null, 'nothing to write');
});

test('owlbear: a creature whose GM takes conditions from the Bone Ledger says so', () => {
  const tok = (tg) => token('o1', 'Ogre', { [L]: { key: 'c:a' }, [T]: Object.assign({ v: 1, stance: 'enemy', ac: 15 }, tg) });
  assert.deepStrictEqual(OB.conditionTarget(tok({ condSend: 'ask' })), { key: 'c:a', mode: 'ask' });
  assert.strictEqual(OB.conditionTarget(tok({})), null);
  assert.strictEqual(OB.conditionTarget(tok({ condSend: 'auto', off: true })), null);
  assert.strictEqual(OB.liveTargets([tok({ condSend: 'auto' })])[0].condSend, 'auto');
  assert.strictEqual(OB.liveTargets([tok({ condSend: 'maybe' })])[0].condSend, null);
});

test('live targets: known follows the GM Aid\'s reveal; an older GM Aid (no word) counts as revealed', () => {
  const hidden = token('k1', 'Ghoul', { [L]: { key: 'c:k' }, [T]: { v: 1, stance: 'enemy', ac: 16, known: false, conditions: [] } });
  const [g, o] = OB.liveTargets([hidden, room[0]]);
  assert.deepStrictEqual([g.name, g.known, g.ac], ['Ghoul', false, 16], 'the numbers still come, to judge rolls by');
  assert.strictEqual(o.known, true);
  assert.strictEqual(O.numbersHidden(g), true);
  assert.strictEqual(O.numbersHidden(o), false);
  assert.strictEqual(O.numbersHidden({ id: 't1', name: 'Typed in', known: false }), false, 'a target the player typed in is never hidden');
  assert.strictEqual(O.numbersHidden(null), false);
});

test('live targets: a dead creature stays listed but can\'t be picked; a dying one is still a target', () => {
  const tok = (id, name, conditions) => token(id, name, { [L]: { key: 'c:' + id }, [B]: { health: 0, 'max health': 20 }, [T]: { v: 1, stance: 'enemy', ac: 15, damage: 'auto', condSend: 'auto', conditions } });
  const dead = tok('d1', 'Bandit', [{ key: 'dead', value: null }]);
  const dying = tok('y1', 'Thug', [{ key: 'dying', value: 2 }]);
  const live = OB.liveTargets([dead, dying, room[0]]);
  assert.deepStrictEqual(live.map((t) => [t.name, t.dead]), [['Ogre', false], ['Thug', false], ['Bandit', true]], 'the dead after the living');
  assert.deepStrictEqual(live[2].gmConditions, [{ key: 'dead', value: null }]);
  assert.deepStrictEqual(live[1].gmConditions, [{ key: 'dying', value: 2 }]);
  assert.deepStrictEqual([O.conditionLabel({ key: 'dead', value: null }), O.conditionLabel({ key: 'dying', value: 2 })], ['Dead', 'Dying 2']);
  assert.ok(!O.CONDITION_LIST.some((c) => c.key === 'dead'), 'not one the player can pick');

  let tr = OB.mergeLive(O.freshTracker(), live);
  assert.strictEqual(O.pickTarget(tr, 'live:d1').targetId, null, 'the dead one can\'t be picked');
  tr = O.pickTarget(tr, 'live:y1');
  assert.strictEqual(tr.targetId, 'live:y1', 'dying, not dead: still a target');
  assert.strictEqual(O.currentTarget(tr).name, 'Thug');
});

test('live targets: a picked creature that dies is let go', () => {
  const ogreWith = (conditions) => token('o1', 'Ogre', Object.assign({}, room[0].metadata, { [T]: Object.assign({}, ogreTarget, { conditions }) }));
  let tr = OB.mergeLive(O.freshTracker(), OB.liveTargets([ogreWith([{ key: 'dying', value: 3 }])]));
  tr = O.pickTarget(tr, 'live:o1');
  assert.strictEqual(tr.targetId, 'live:o1');
  tr = OB.mergeLive(tr, OB.liveTargets([ogreWith([{ key: 'dying', value: 4 }, { key: 'dead', value: null }])]));
  assert.strictEqual(tr.targetId, null, 'nothing is picked');
  assert.strictEqual(O.currentTarget(tr), null);
  assert.ok(tr.targets.find((t) => t.id === 'live:o1').dead, 'still on the list, dead');
  // A hand-typed target taken off falls back to a living one, never the dead.
  tr = O.addTarget(tr, { name: 'Typed', ac: 18 });
  tr = O.removeTarget(tr, tr.targetId);
  assert.strictEqual(tr.targetId, null);
});

test('My turn only: rolls go to the table on your turn, outside a turn order, and for reactions, saves and flat checks', () => {
  assert.strictEqual(OB.rollsToTable('other', true, false), false, 'an attack on someone else\'s turn stays here');
  assert.strictEqual(OB.rollsToTable('next', true, false), false);
  assert.strictEqual(OB.rollsToTable('other', true, true), true, 'a reaction or a save goes');
  assert.strictEqual(OB.rollsToTable('mine', true, false), true);
  assert.strictEqual(OB.rollsToTable(null, true, false), true, 'no turn order running: every roll goes');
  assert.strictEqual(OB.rollsToTable('other', false, false), true, 'switched off: every roll goes');
});

test('the GM Aid\'s round on a PC\'s token: read, and passed on by the companion; nothing for anything else', () => {
  const pc = token('p1', 'Bufor Rutius', { [L]: { key: 'pc:x' }, [OB.TURN]: { v: 1, round: 3 } });
  assert.strictEqual(OB.roundOf(pc), 3);
  assert.deepStrictEqual(OB.roomTokens([pc])[0].metadata[OB.TURN], { v: 1, round: 3 });
  assert.strictEqual(OB.roundOf(token('p2', 'Old', { [L]: { key: 'pc:y' } })), null, 'an older GM Aid, or no live encounter');
  for (const bad of [0, -1, 2.5, '3', null]) assert.strictEqual(OB.roundOf(token('p3', 'X', { [OB.TURN]: { v: 1, round: bad } })), null, String(bad));
  assert.ok(!OB.roomTokens([token('u', 'Unlinked', { [OB.TURN]: { v: 1, round: 2 } })]).length, 'not from an unlinked token');
});
