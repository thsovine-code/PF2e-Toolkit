/* The exploration clock: time added, durations and uses that follow it, and staying right with the GM Aid's count. */
const test = require('node:test');
const assert = require('node:assert');
const O = require('../src/options');
const GS = require('../src/gm-sync');
const EF = O.EF;
const { character, opt } = require('./helpers');

const ch = () => character('bard');
const fresh = (more) => Object.assign(O.freshTracker(ch()), { mode: 'exploration' }, more);
const lasting = (label, lasts, id) => EF.make({ label, lasts, mods: [{ type: 'status', value: 1, targets: ['attack'] }] }, { inTurn: true, id }).effect;
const auto = { durations: true, uses: true };
const labels = (tr) => tr.effects.map((e) => e.label);

test('time adds up, with what it was for, and starts over', () => {
  let tr = O.addTime(fresh(), ch(), 10, { what: 'Negotiated' }).tracker;
  tr = O.addTime(tr, ch(), 30).tracker;
  assert.equal(O.clockOf(tr).total, 40);
  assert.deepEqual(O.clockOf(tr).log, [{ min: 10, what: 'Negotiated' }, { min: 30, what: '' }]);
  const over = O.clockOf(O.clearClock(tr));
  assert.deepEqual([over.total, over.log.length, over.at], [0, 0, 40]);
  assert.equal(O.clockOf(O.newDay(tr)).total, 0);
  assert.equal(O.clockOf(O.freshTracker(ch())).total, 0);     // a tracker saved before the clock
  assert.deepEqual([O.timeText(40), O.timeText(60), O.timeText(130), O.timeText(0)], ['40 min', '1 h', '2 h 10 min', '0 min']);
});

test('durations run down all at once', () => {
  const tr = fresh({ effects: [lasting('Bless', '1m'), lasting('Heroism', '10m'), lasting('Antidote', '6h'), lasting('Mystic Armor', 'day'), lasting('Mine', '')], conditions: [{ key: 'frightened', value: 2 }, { key: 'clumsy', value: 1, until: O.untilFor('m10', true) }, { key: 'sickened', value: 1 }], thralls: 2 });
  assert.deepEqual(O.timeEnds(tr, 10), { long: ['Heroism', 'Clumsy 1'], short: ['Bless'] });
  const r = O.addTime(tr, ch(), 30, auto);
  assert.deepEqual(labels(r.tracker), ['Antidote', 'Mystic Armor', 'Mine']);
  assert.equal(r.tracker.effects[0].until.left, 3600 - 300);
  assert.deepEqual(r.tracker.conditions.map((c) => c.key), ['sickened']);
  assert.deepEqual(r.ended.sort(), ['Bless', 'Clumsy 1', 'Frightened 2', 'Heroism', 'Your thralls']);
  assert.equal(tr.effects.length, 5);                          // the tracker passed in is not changed
});

test('a raised shield and Rage end with it', () => {
  const r = O.passTime(fresh({ states: { shieldRaised: true, rage: true, panache: true } }), 10);
  assert.deepEqual(r.ended, ['Your raised shield', 'Rage']);
  assert.deepEqual([r.tracker.states.shieldRaised, r.tracker.states.rage, r.tracker.states.panache], [false, false, true]);
});

test('kept, an effect of 10 minutes or more stays with the time it had; a shorter one still ends', () => {
  const r = O.addTime(fresh({ effects: [lasting('Bless', '1m'), lasting('Heroism', '10m'), lasting('Antidote', '6h')] }), ch(), 10, Object.assign({ keep: true }, auto));
  assert.deepEqual(r.tracker.effects.map((e) => [e.label, e.until.left]), [['Heroism', 100], ['Antidote', 3500]]);
});

test('with the switches off only the clock moves, and both can be done after', () => {
  const o = { id: 'x', name: 'X', cost: 1, traits: [], frequency: 'once per 10 minutes' }, c = Object.assign({}, ch(), { options: [o] });
  const used = O.use(fresh({ effects: [lasting('Heroism', '10m')] }), o, 1, { character: c });
  const r = O.addTime(used, c, 10, {});
  assert.deepEqual([labels(r.tracker), r.tracker.uses, O.clockOf(r.tracker).total], [['Heroism'], { x: 1 }, 10]);
  assert.deepEqual(O.usesBack(r.tracker, c).back, ['X']);
  assert.deepEqual(O.passTime(r.tracker, 10).ended, ['Heroism']);
});

test('uses come back after their 10 minutes or hour, counted from when they were used', () => {
  const o = (id, frequency) => ({ id, name: id, cost: 1, traits: [], frequency });
  const c = Object.assign({}, ch(), { options: [o('ten', 'once per 10 minutes'), o('every', 'once every 10 minutes'), o('hour', 'once per hour'), o('day', 'once per day'), o('old', 'once per hour')] });
  let tr = O.addTime(fresh({ uses: { old: 1 } }), c, 50, auto).tracker;     // old: used before there was a clock
  for (const x of c.options.slice(0, 4)) tr = O.use(tr, x, 1, { character: c });
  let r = O.addTime(tr, c, 10, auto);
  assert.deepEqual(r.back, ['ten', 'every', 'old']);
  assert.deepEqual(r.tracker.uses, { hour: 1, day: 1 });
  r = O.addTime(O.clearClock(r.tracker), c, 50, auto);
  assert.deepEqual(r.back, ['hour']);
  assert.match(O.assess(c.options[2], O.contextOf(tr, c)).reasons.join(), /back when 1 h have passed, or your next daily preparations/);
});

test('ending an encounter keeps conditions of 10 minutes or more, and a new day ends them', () => {
  const conditions = [{ key: 'clumsy', value: 1, until: O.untilFor('r10', true) }, { key: 'enfeebled', value: 1, until: O.untilFor('m10', true) }, { key: 'dazzled', until: O.untilFor('h1', true) }];
  const out = O.endEncounter(fresh({ conditions }), ch());
  assert.deepEqual(out.conditions.map((c) => c.key), ['enfeebled', 'dazzled']);
  assert.deepEqual(O.newDay(fresh({ conditions })).conditions, []);
  assert.deepEqual(conditions.map((c) => O.untilText(c.until)), ['for 10 more rounds', 'for 10 min more', 'for 1 h more']);
  assert.equal(O.newTurn(fresh({ conditions }), ch()).tracker.conditions.find((c) => c.key === 'enfeebled').until.left, 99);
});

test('the GM Aid counting turns from its older time doesn\'t bring back the minutes the clock took', () => {
  const theirs = (left) => ({ conditions: {}, shield: null, effects: { h: (() => { const s = GS.stateOf({ effects: [lasting('Heroism', '1h', 'h')] }).effects.h; return Object.assign({}, s, { left, records: s.records.map((r) => Object.assign({}, r, { rounds: left })) }); })() } });
  const tr = O.addTime(fresh({ effects: [lasting('Heroism', '1h', 'h')] }), ch(), 30, auto).tracker;
  assert.equal(tr.effects[0].until.left, 300);
  const left = (o) => o.tracker.effects.map((e) => e.until.left);
  assert.deepEqual(left(GS.merge(theirs(600), theirs(600), tr)), [300]);
  assert.deepEqual(left(GS.merge(theirs(600), theirs(599), tr)), [299]);
  const gone = GS.merge(theirs(301), theirs(300), Object.assign({}, tr, { effects: tr.effects }));
  assert.deepEqual([left(gone), gone.off], [[], ['Heroism']]);
  assert.deepEqual(left(GS.merge(theirs(500), theirs(600), tr)), [600]);      // the GM gave it more time
  assert.equal(GS.diff(theirs(600), tr), null);                                // rounds left are never sent
});

test('winding back: the total, the list, and the time the clock took', () => {
  const c = character('bard'), on = { durations: true, uses: true };
  const heroism = EF.make({ label: 'Heroism', lasts: '10m', mods: [{ type: 'status', value: 1, targets: ['attack'] }] }, { inTurn: true }).effect;
  const long = EF.make({ label: 'Longstrider', lasts: '1h', mods: [{ type: 'status', value: 10, targets: ['speed'] }] }, { inTurn: true }).effect;
  const tr = Object.assign(O.freshTracker(c), { mode: 'exploration', effects: [heroism, long], conditions: [{ key: 'frightened', value: 1 }] });
  const left = (t, n) => { const e = t.effects.find((x) => x.label === n); return e ? e.until.left : null; };
  let t = O.addTime(tr, c, 30, Object.assign({ what: 'Searching' }, on)).tracker, before = JSON.stringify(t);
  assert.deepEqual([left(t, 'Heroism'), left(t, 'Longstrider'), t.conditions.length], [null, long.until.left - 300, 0]);
  const some = O.windBack(t, c, 10, on);
  assert.equal(JSON.stringify(t), before);
  assert.deepEqual([some.tracker.clock.total, some.tracker.clock.log, left(some.tracker, 'Longstrider'), some.again], [20, [{ min: 20, what: 'Searching' }], long.until.left - 200, []]);
  const all = O.windBack(some.tracker, c, 60, on);
  assert.deepEqual([all.min, all.tracker.clock.total, all.tracker.clock.log, all.tracker.clock.at], [20, 0, [], 0]);
  assert.deepEqual(all.tracker.effects.find((e) => e.label === 'Heroism'), heroism);
  assert.deepEqual(all.tracker.effects.find((e) => e.label === 'Longstrider'), long);
  assert.deepEqual(all.tracker.conditions, tr.conditions);
  assert.equal(O.windBack(all.tracker, c, 10, on).tracker, all.tracker);
  // an effect put on afterwards keeps the time it has
  t = O.addTime(tr, c, 10, on).tracker;
  t = Object.assign({}, t, { effects: t.effects.concat(Object.assign({}, heroism, { id: 'new' })) });
  assert.equal(O.windBack(t, c, 10, on).tracker.effects.find((e) => e.id === 'new').until.left, heroism.until.left);
  // with the switches off nothing but the clock moves; after a fight or a new day what ended stays ended
  assert.equal(left(O.windBack(O.addTime(tr, c, 10, on).tracker, c, 10, {}).tracker, 'Heroism'), null);
  assert.equal(left(O.windBack(O.startEncounter(O.addTime(tr, c, 10, on).tracker), c, 10, on).tracker, 'Heroism'), null);
});

test('winding back: conditions with a timer, uses, and who was treated', () => {
  const c = character('bard'), on = { durations: true, uses: true };
  const sick = { key: 'sickened', value: 1, until: { at: 'end', left: 600, length: 600 } };
  let t = Object.assign(O.freshTracker(c), { mode: 'exploration', conditions: [sick] });
  assert.deepEqual(O.windBack(O.addTime(t, c, 20, on).tracker, c, 20, on).tracker.conditions, [sick]);
  assert.deepEqual(O.windBack(O.addTime(t, c, 60, on).tracker, c, 50, on).tracker.conditions[0].until.left, 500);
  const hourly = Object.assign({}, c, { options: c.options.concat({ id: 'h', name: 'Hourly', frequency: 'once per hour', cost: 1, traits: [] }) });
  t = Object.assign({}, t, { uses: { h: 1 }, usedAt: { h: 0 } });
  const back = O.addTime(t, hourly, 60, on).tracker;
  assert.equal(back.uses.h, undefined);
  assert.deepEqual([O.windBack(back, hourly, 10, on).tracker.uses.h, O.windBack(back, hourly, 10, on).tracker.usedAt.h], [1, 0]);
  const tw = c.options.find((o) => o.name === 'Treat Wounds'), done = O.spendActivity(t, c, 'Treat Wounds', 10, on);
  const treated = O.treat(done.tracker, tw, c, [{ key: 'bob', name: 'Bob' }], done.start);
  assert.equal(O.treatedNow(treated).length, 1);
  assert.equal(O.treatedNow(O.windBack(treated, c, 10, on).tracker).length, 0);
  assert.deepEqual(O.treatedNow(O.windBack(O.addTime(treated, c, 10, on).tracker, c, 10, on).tracker).map((x) => x.left), [50]);
});

test('every exploration activity of Player Core page 438 is there', () => {
  const c = character('bard'), names = c.tactics.map((t) => t.name).concat(c.options.filter((o) => o.group === 'exploration').map((o) => o.name));
  for (const n of ['Avoid Notice', 'Defend', 'Detect Magic', 'Follow the Expert', 'Hustle', 'Investigate', 'Repeat a Spell', 'Scout', 'Search', 'Borrow an Arcane Spell', 'Coerce', 'Cover Tracks', 'Decipher Writing',
    'Gather Information', 'Identify Alchemy', 'Identify Magic', 'Impersonate', 'Learn a Spell', 'Make an Impression', 'Repair', 'Sense Direction', 'Squeeze', 'Track', 'Treat Wounds']) assert.ok(names.includes(n), n);
  assert.equal(O.toldTime(c.options.find((o) => o.name === 'Squeeze'), c), 10);
});
