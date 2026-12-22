/* Activities on the exploration clock: their minutes, open time they fill, sharing, Refocus by feats, and who was treated. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const { character, opt } = require('./helpers');

const ch = () => character('bard');
const fresh = (more) => Object.assign(O.freshTracker(ch()), { mode: 'exploration' }, more);
const having = (...feats) => Object.assign({}, ch(), { passives: ch().passives.concat(feats.map((f) => (typeof f === 'string' ? { id: f, name: f, text: '' } : f))) });
const log = (tr) => O.clockOf(tr).log.map((x) => x.min + ' ' + x.what);
const act = (tr, name, min, more) => O.spendActivity(tr, ch(), name, min, more);

test('what takes 10 minutes, and what makes it shorter', () => {
  for (const n of ['Treat Wounds', 'Refocus', 'Repair', 'Identify Magic', 'Identify Alchemy', 'Impersonate', 'Affix a Talisman']) assert.equal(O.activityTime(opt(ch(), n), ch()), 10, n);
  for (const n of ['Coerce', 'Learn a Spell', 'Gather Information', 'Trip', 'Craft']) assert.equal(O.activityTime(opt(ch(), n), ch()), 0, n);
  assert.equal(O.activityTime(opt(ch(), 'Repair'), having('Quick Repair')), 0);
  const c = (more) => O.activityTime(Object.assign({ name: 'X', cost: null, traits: [], group: 'spell' }, more), ch());
  assert.deepEqual([c({ spell: { time: '10 minutes' } }), c({ spell: { time: '1 minute' } }), c({ spell: { time: '1 hour' } }), c({ spell: { time: '30 minutes' } }), c({ item: { time: '10 minutes' } })], [10, 0, 0, 30, 10]);
  assert.equal(c({ group: 'feat', text: 'You spend 10 minutes in contemplation.' }), 10);
  assert.equal(c({ group: 'feat', text: 'You can spend 10 minutes during your daily preparations.' }), 0);
  assert.equal(opt(character('rogue'), 'Refocus'), undefined);     // no focus spells
});

test('an activity adds its minutes, or fills time already added', () => {
  let r = act(fresh(), 'Repair', 10);
  assert.deepEqual([log(r.tracker), r.add, r.start], [['10 Repair'], 10, 0]);
  let tr = O.addTime(r.tracker, ch(), 30).tracker;
  assert.equal(O.openTime(tr), 30);
  r = act(tr, 'Treat Wounds', 10);
  assert.deepEqual([log(r.tracker), r.add, r.start, O.clockOf(r.tracker).total], [['10 Repair', '10 Treat Wounds', '20 '], 0, 10, 40]);
  r = act(r.tracker, 'Refocus', 10);
  assert.equal(r.start, 20);
  r = act(r.tracker, 'Long spell', 30);
  assert.deepEqual([log(r.tracker).slice(-1), r.add, r.start, O.openTime(r.tracker), O.clockOf(r.tracker).total], [['30 Long spell'], 20, 30, 0, 60]);
});

test('time with a name, left as it is, or before a fight is not open', () => {
  assert.equal(O.openTime(O.addTime(fresh(), ch(), 30, { what: 'Negotiated' }).tracker), 0);
  const tr = O.addTime(act(fresh(), 'Repair', 10).tracker, ch(), 30).tracker;
  for (const x of [O.closeTime(tr), O.startEncounter(tr), O.modeStep(tr, { live: true, auto: true })]) {
    assert.deepEqual([O.openTime(x), O.shareable(x), log(x)], [0, null, ['10 Repair', '30 Exploring']]);
  }
  assert.equal(O.openTime(fresh()), 0);
});

test('two activities can share the same 10 minutes', () => {
  const one = act(fresh(), 'Treat Wounds', 10).tracker, r = act(one, 'Refocus', 10, { share: true });
  assert.deepEqual([log(r.tracker), r.add, r.start, r.shared, O.clockOf(r.tracker).total], [['10 Treat Wounds + Refocus'], 0, 0, 'Treat Wounds', 10]);
  assert.equal(O.shareable(r.tracker), null);                              // two, not three
  const longer = act(one, 'Long spell', 30, { share: true });
  assert.deepEqual([log(longer.tracker), longer.add, O.clockOf(longer.tracker).total], [['30 Treat Wounds + Long spell'], 20, 30]);
  assert.equal(act(fresh(), 'Refocus', 10, { share: true }).add, 10);     // nothing to share with
});

test('Refocus gives back what your feats say', () => {
  const raw = { used: {}, max: {} }, bard = ch(), tr = fresh({ spells: raw });
  const pool = O.spellUse(bard, raw).tracked.map((e) => e.pools.find((p) => p.kind === 'focus')).find(Boolean);
  const wide = O.resizePool(O.resizePool(tr, pool, 1), Object.assign({}, pool, { max: pool.max + 1 }), 1);
  const three = O.spellUse(bard, wide.spells).tracked.map((e) => e.pools.find((p) => p.kind === 'focus')).find(Boolean);
  assert.equal(three.max, 3);
  const spent = O.adjustSpell(wide, three, 3);
  assert.equal(spent.focusSpent, 3);
  const says = (text) => having({ id: 'f', name: 'F', text });
  const n = (c, t) => O.refocus(t || spent, c).n;
  assert.equal(n(bard), 1);
  assert.equal(n(says('Whenever you Refocus, completely refill your focus pool.')), 3);
  assert.equal(n(says('When you Refocus, you regain all your Focus Points instead of 1.')), 3);
  assert.equal(n(says('Whenever you destroy three thralls with Reclaim Power, you completely refill your focus pool.')), 1);
  const well = says('You can recover 3 Focus Points when you Refocus instead of 1 if you have spent at least 3 Focus Points since the last time you Refocused.');
  assert.equal(n(well), 3);
  assert.equal(n(well, Object.assign({}, spent, { focusSpent: 2 })), 1);
  assert.equal(O.refocus(spent, bard).tracker.focusSpent, 0);
  const old = Object.assign({}, spent); delete old.focusSpent;             // saved before the count: what the pool lacks
  assert.equal(n(well, old), 3);
  assert.match(O.assess(opt(bard, 'Refocus'), O.contextOf(tr, bard)).reasons.join(), /full/);
  const song = opt(bard, 'Counter Performance');
  assert.equal(O.use(fresh(), song, song.cost, { character: bard }).focusSpent, 1);
});

test('who was treated, and when again', () => {
  const tw = opt(ch(), 'Treat Wounds'), bm = { id: 'bm', name: 'Battle Medicine' }, bob = [{ key: O.patientKey(' Bob '), name: 'Bob' }], me = [{ key: 'me', name: 'You' }];
  const left = (tr) => O.treatedNow(tr).map((t) => [t.what, t.key, t.left]);
  let r = act(fresh(), 'Treat Wounds', 10), tr = O.treat(r.tracker, tw, ch(), bob, r.start);
  assert.deepEqual(left(tr), [['Treat Wounds', 'bob', 50]]);               // the hour overlaps the treatment
  assert.deepEqual(left(O.addTime(tr, ch(), 50).tracker), []);
  assert.deepEqual(left(O.treat(r.tracker, tw, having('Continual Recovery'), bob, r.start)), []);
  tr = O.treat(tr, bm, ch(), bob.concat(me), 10);
  assert.deepEqual(left(O.addTime(tr, ch(), 120).tracker), [['Battle Medicine', 'bob', 'day'], ['Battle Medicine', 'me', 'day']]);
  assert.deepEqual(left(O.treat(fresh(), bm, having('Godless Healing'), me, 0)), [['Battle Medicine', 'me', 60]]);
  assert.deepEqual(left(O.untreat(tr, 'treat wounds:bob')).length, 2);
  assert.deepEqual(left(O.newDay(Object.assign({}, tr, { party: ['Bob'] }))), []);
  assert.deepEqual(O.newDay(Object.assign({}, tr, { party: ['Bob'] })).party, ['Bob']);
  assert.deepEqual(left(fresh()), []);
  assert.deepEqual([O.patientsMax(tw, ch()), O.patientsMax(tw, having('Ward Medic')) >= 2, O.patientsMax(bm, having('Ward Medic'))], [1, true, 1]);
  assert.match(O.healingCheck(tw, having('Continual Recovery'), 5).immune, /10 minutes/);
});
