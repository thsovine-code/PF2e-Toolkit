/* The strip's names under the tokens on the map (map-names.js), with a stand-in for the parts of Owlbear it uses. */
const test = require('node:test');
const assert = require('node:assert');
const MN = require('../map-names');

const token = (id, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name: id, visible: true, position: { x: 100, y: 100 }, scale: { x: 1, y: 1 }, rotation: 0, metadata: {} }, extra || {});
const tile = (id, name, extra) => Object.assign({ id, name, tail: (/ (\d+)$/.exec(name) || [])[1] || '', active: false, hidden: false }, extra || {});
const wait = (ms) => new Promise((done) => setTimeout(done, ms || 5));
/* Local items kept as Owlbear would; box: a token's bounds, 150 wide round where it stands. */
function screen(tokens) {
  const s = { tokens, items: [], refuse: '', calls: [], told: [], slow: null };
  const call = (what, fn) => async (a) => { if (s.refuse) throw new Error(s.refuse); s.calls.push(what); return fn(a); };
  s.obr = {
    local: { getAll: call('all', () => s.items.slice()), add: call('add', (list) => { s.items = s.items.concat(list); }), remove: call('remove', (ids) => { s.items = s.items.filter((i) => !ids.includes(i.id)); }) },
    items: { getBounds: call('bounds', async ([id]) => { const p = s.tokens.find((t) => t.id === id).position; if (s.slow) await s.slow(); return { min: { x: p.x - 75, y: p.y - 75 }, max: { x: p.x + 75, y: p.y + 75 } }; }) }
  };
  let n = 0;
  s.names = MN.createNames({ obr: s.obr, playerId: () => 'me', uuid: () => 'n' + (++n), failed: (why) => s.told.push(why) });
  s.see = async (tiles, gm) => { s.names.see(tiles, s.tokens, gm); await wait(); };
  s.words = () => s.items.filter((i) => i.type === 'TEXT').map((i) => i.text.plainText);
  s.take = () => s.calls.splice(0);
  return s;
}

test('map names: two lines at most, cut short but for the number at the end', () => {
  const lines = (name, tail, n) => MN.linesOf(name, tail, (t) => t.length <= n);
  assert.deepStrictEqual(lines('Wolf', '', 10), ['Wolf']);
  assert.deepStrictEqual(lines('Goblin Warrior 2', '2', 10), ['Goblin', 'Warrior 2']);
  assert.deepStrictEqual(lines('Old Red Dragon of the Hill', '', 12), ['Old Red', 'Dragon of t\u2026']);
  assert.deepStrictEqual(lines('Skeleton Guard Captain 12', '12', 10), ['Skeleton', 'Guard\u2026 12']);
  assert.deepStrictEqual(lines('Thunderbirdling 3', '3', 8), ['Thunder\u2026', '3']);
  assert.deepStrictEqual(lines('Thunderbirdling', '', 8), ['Thunder\u2026']);
  for (const name of ['Skeleton Guard Captain 12', 'Thunderbirdling 3', 'A Very Long Name Indeed For Anyone']) for (const n of [6, 9, 14]) assert.ok(lines(name, (/ (\d+)$/.exec(name) || [])[1] || '', n).every((l) => l.length <= n), name + ' in ' + n);
});

test('map names: one for each portrait\'s token, but not where a label says it already', () => {
  const text = (t) => ({ text: Object.assign({ type: 'PLAIN', plainText: '', richText: [] }, t) });
  const items = [token('kim'), token('ogre', text({ plainText: 'Ogre' })), token('rich', text({ type: 'RICH', richText: [{ type: 'paragraph', children: [{ text: 'Bob' }] }] })),
    token('empty', text({ plainText: '  ', richText: [{ type: 'paragraph', children: [{ text: '' }] }] })), token('barrel')];
  assert.deepStrictEqual(MN.wanted([tile('kim', 'Kim'), tile('ogre', 'Ogre'), tile('rich', 'Bob'), tile('empty', 'Empty'), tile('gone', 'Gone')], items).map((w) => w.id), ['kim', 'empty']);
  assert.deepStrictEqual(MN.wanted(undefined, undefined), []);
});

test('map names: the pieces are under the token, attached to it, let clicks through, and are this screen\'s own', () => {
  let n = 0;
  const make = (want, gm) => MN.nameItems({ want: Object.assign({ id: 'g', name: 'Goblin Warrior 2', tail: '2', active: false, hidden: false }, want), box: { min: { x: 0, y: 0 }, max: { x: 150, y: 150 } }, gm, playerId: 'me', now: 1000, newId: () => 'i' + (++n) });
  const [pill, a, b] = make({}, false), right = Math.max(...pill.commands.filter((c) => c.length > 2).map((c) => c[c.length - 2])), foot = Math.max(...pill.commands.filter((c) => c.length > 2).map((c) => c[c.length - 1]));
  assert.deepStrictEqual([pill.type, a.text.plainText, b.text.plainText], ['PATH', 'Goblin', 'Warrior 2']);
  assert.ok(pill.position.y > 150 && a.position.y >= pill.position.y && b.position.y + b.text.height <= pill.position.y + foot, 'under the token, the lines on the pill');
  assert.ok(right <= 150 + MN.LOOK.pad, 'two tokens side by side: neither covers the other\'s');
  for (const i of [pill, a, b]) {
    assert.deepStrictEqual([i.attachedTo, i.layer, i.locked, i.disableHit, i.visible, i.metadata[MN.OURS].token, i.rotation], ['g', 'TEXT', true, true, true, 'g', 0]);
    assert.ok(!i.disableAttachmentBehavior.includes('VISIBLE'), 'hidden from a player with its token, by Owlbear itself');
    assert.ok(!i.disableAttachmentBehavior.includes('POSITION') && !i.disableAttachmentBehavior.includes('DELETE'));
  }
  for (const t of [a, b]) assert.strictEqual(t.position.x + t.text.width / 2, 75, 'in the middle');
  assert.ok(make({ hidden: true }, true).every((i) => i.disableAttachmentBehavior.includes('VISIBLE')), 'a GM goes on seeing it');
  assert.deepStrictEqual([make({ active: true })[1].text.style.fillColor, make({})[1].text.style.fillColor], [MN.LOOK.turn, MN.LOOK.ink]);
});

test('map names: only what changed is drawn again, and a token that moved keeps its name', async () => {
  const s = screen([token('kim'), token('ogre'), token('wolf')]), order = (on) => [tile('kim', 'Kim'), tile('ogre', 'Ogre'), tile('wolf', 'Wolf')].map((t) => Object.assign(t, { active: t.id === on }));
  await s.see(order('kim'), true);
  assert.deepStrictEqual([s.words(), s.take()], [['Kim', 'Ogre', 'Wolf'], ['all', 'bounds', 'bounds', 'bounds', 'add']]);
  s.tokens = s.tokens.map((t) => Object.assign({}, t, { position: { x: 400, y: 90 } }));
  await s.see(order('kim'), true);
  assert.deepStrictEqual(s.take(), [], 'Owlbear moves it along');
  await s.see(order('ogre'), true);
  assert.deepStrictEqual([s.words().sort(), s.take()], [['Kim', 'Ogre', 'Wolf'], ['bounds', 'bounds', 'add', 'remove']], 'the turn passed: those two');
  s.tokens = s.tokens.map((t) => (t.id === 'wolf' ? Object.assign({}, t, { scale: { x: 2, y: 2 } }) : t));
  await s.see(order('ogre').map((t) => (t.id === 'kim' ? Object.assign(t, { name: 'Kim the Bold' }) : t)), true);
  assert.deepStrictEqual([s.words().sort(), s.take()], [['Kim the Bold', 'Ogre', 'Wolf'], ['bounds', 'bounds', 'add', 'remove']], 'a new name, and a token that grew');
  await s.see(order('ogre').slice(1), false);
  assert.deepStrictEqual(s.words().sort(), ['Ogre', 'Wolf']);
  await s.names.stop();
  assert.deepStrictEqual(s.items, []);
});

test('map names: a token that goes, goes first; one that moves while it is measured is measured again', async () => {
  const s = screen([token('spy'), token('kim')]);
  await s.see([tile('spy', 'Spy')], false);
  s.take();
  await s.see([tile('kim', 'Kim')], false);
  assert.deepStrictEqual([s.words(), s.take()], [['Kim'], ['remove', 'bounds', 'add']]);
  s.slow = async () => { s.slow = null; s.tokens = s.tokens.map((t) => Object.assign({}, t, { position: { x: 900, y: 100 } })); s.names.see([tile('kim', 'Kim', { active: true })], s.tokens, false); };
  await s.see([tile('kim', 'Kim', { active: true })], false);
  const t = s.items.find((i) => i.type === 'TEXT');
  assert.deepStrictEqual([s.words(), t.position.x + t.text.width / 2], [['Kim'], 900]);
});

test('map names: those left from before are cleared, and Owlbear refusing is said, and not asked for ever', async () => {
  const s = screen([token('kim')]);
  s.items = [{ id: 'old', metadata: { [MN.OURS]: { token: 'kim' } } }, { id: 'theirs', metadata: {} }];
  await s.see([tile('kim', 'Kim')], true);
  assert.deepStrictEqual([s.items.some((i) => i.id === 'old'), s.items.some((i) => i.id === 'theirs'), s.words()], [false, true, ['Kim']]);
  s.refuse = 'Invalid item';
  await s.see([tile('kim', 'Kimmy')], true);
  assert.deepStrictEqual(s.told, ['Invalid item']);
  s.refuse = ''; s.take();
  await s.see([tile('kim', 'Kimmy')], true);
  assert.deepStrictEqual(s.take(), [], 'it has left off');
  s.names.newScene();
  await s.see([tile('kim', 'Kimmy')], true);
  assert.deepStrictEqual([s.told, s.words()], [['Invalid item', ''], ['Kimmy']], 'until another map');
});
