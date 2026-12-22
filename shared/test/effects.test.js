/* The effects module: durations, one-use bonuses, what outlives an encounter, and the built-in list against the rules text. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const E = require('../src/effects');
const R = require('../src/rules');

const make = (f, o) => { const r = E.make(Object.assign({ label: 'Test', mods: [{ type: 'status', value: 1, targets: ['attack'] }] }, f), o); assert.ok(!r.error, r.error); return r.effect; };
const listed = (key, at, o) => E.fromList(E.LIST.find((x) => x.key === key), at || 0, o);
const strike = R.strikeTarget({ id: 's0', attackType: 'melee', traits: [] });
const unarmed = R.strikeTarget({ id: 's1', attackType: 'melee', traits: ['unarmed'] });
const values = (list, t, all) => E.modifiers(list, t, all).map((m) => m.value);

test('effects: rounds count down as turns start, and it goes when they run out', () => {
  let l = [make({ lasts: '1m' })];
  for (let i = 0; i < 9; i++) l = E.tick(l, 'start').effects;
  assert.equal(E.leftText(l[0]), 'until your next turn starts');
  assert.equal(E.tick(l, 'end').effects.length, 1, 'the end of a turn doesn\'t count');
  const r = E.tick(l, 'start');
  assert.deepEqual([r.effects, r.notes], [[], ['Test has ended.']]);
});

test('effects: the end of this turn, and of the next one, by whose turn it is', () => {
  assert.equal(E.tick([make({ lasts: 'end-turn' })], 'end').effects.length, 0);
  assert.equal(E.tick([make({ lasts: 'end-next' }, { inTurn: true })], 'end').effects.length, 1);
  assert.equal(E.tick([make({ lasts: 'end-next' }, { inTurn: false })], 'end').effects.length, 0);
});

test('effects: the encounter\'s end keeps what lasts 10 minutes or more in all, whatever is left of it', () => {
  const l = ['9m', '10m', '1h', 'day', '', 'encounter', '1r'].map((lasts) => make({ label: lasts || 'mine', lasts }));
  l[1].until.left = 1;                                     // a Heroism nearly over is still a 10-minute effect
  assert.deepEqual(E.endEncounter(l).map((e) => e.label), ['10m', '1h', 'day', 'mine']);
  assert.deepEqual(E.newDay(l).map((e) => e.label), ['mine']);
});

test('effects: a one-use bonus counts only when switched on, and only the roll it fits uses it up', () => {
  const l = [listed('guidance')];
  assert.deepEqual(values(l, strike), []);
  assert.equal(E.offers(l, strike).length, 1);
  assert.equal(E.offers(l, R.acTarget()).length, 0, 'not a roll it fits');
  assert.equal(E.spend(l, strike), l, 'not taken: kept');
  const on = E.toggle(l, l[0].id);
  assert.deepEqual(values(on, strike), [1]);
  assert.equal(E.spend(on, R.damageTarget({ id: 's0', attackType: 'melee' })), on, 'a roll it doesn\'t fit leaves it');
  assert.deepEqual(E.spend(on, strike), []);
  assert.ok(!l[0].armed, 'the old list is left alone');
});

test('effects: an "only when" bonus goes back off after its roll, and the effect stays', () => {
  const on = E.toggle([listed('courageous-anthem')], undefined).map((e) => Object.assign({}, e, { armed: true }));
  assert.deepEqual(values(on, R.saveTarget('will')), [1]);
  assert.equal(E.spend(on, strike), on, 'its attack bonus isn\'t the switched one');
  const after = E.spend(on, R.saveTarget('will'));
  assert.deepEqual([after.length, after[0].armed, values(after, R.saveTarget('will')), values(after, strike)], [1, undefined, [], [1]]);
});

test('effects: the same effect again starts over; another version replaces it; custom ones go by name', () => {
  let l = E.add([], listed('bless'));
  l = E.tick(l, 'start').effects;
  l = E.add(l, listed('bless'));
  assert.deepEqual([l.length, l[0].until.left], [1, 10]);
  l = E.add(E.add(l, listed('heroism', 0)), listed('heroism', 1));
  assert.deepEqual([l.length, l[1].mods[0].value], [2, 2]);
  assert.equal(E.add(E.add([], make({ label: 'Potion' })), make({ label: 'potion' })).length, 1);
});

test('effects: a form with nothing in it says what is missing', () => {
  assert.match(E.make({ mods: [{ type: 'status', value: 0, targets: ['ac'] }] }).error, /other than 0/);
  assert.match(E.make({ mods: [{ type: 'status', value: 1, targets: [] }] }).error, /what it applies to/);
});

test('effects: flattened, each modifier is one of the GM Aid\'s effects', () => {
  const l = listed('courageous-anthem');
  const flat = E.flatten(l);
  assert.deepEqual(flat.map((x) => Object.keys(x).join()), ['id,label,type,value,targets,rounds', 'id,label,type,value,targets,rounds']);
  assert.notEqual(flat[0].id, flat[1].id);
  assert.equal(flat[0].rounds, 1);
  assert.equal(E.flatten(listed('mystic-armor'))[0].rounds, undefined);
});

test('effects: a spell heightens to the version of its rank; older names are found', () => {
  const her = E.find('Heroism');
  assert.deepEqual([3, 5, 6, 8, 9, 10].map((r) => E.versionAt(her, r)), [0, 0, 1, 1, 2, 2]);
  assert.equal(E.find('Inspire Courage').key, 'courageous-anthem');
  assert.equal(E.find('Mage Armor').key, 'mystic-armor');
  assert.equal(E.find('Bestial Mutagen (Greater)').key, 'bestial-mutagen');
  assert.equal(E.find('Fireball'), null);
});

test('effects: mutagens touch only their own numbers', () => {
  const beast = [listed('bestial-mutagen', 1)], quick = [listed('quicksilver-mutagen', 0)], cog = [listed('cognitive-mutagen', 0)];
  assert.deepEqual([values(beast, unarmed), values(beast, strike), values(beast, R.skillTarget('athletics')), values(beast, R.saveTarget('reflex'))], [[2], [], [2], [-2]]);
  assert.deepEqual([values(quick, R.strikeTarget({ id: 'b', attackType: 'ranged', traits: [] })), values(quick, strike)], [[1], []]);
  assert.deepEqual([values(cog, R.skillTarget('Lore: Ancient Empire')), values(cog, R.spellAttackTarget()), values(cog, strike)], [[1], [], [-2]]);
});

test('effects: a spell not in the list is read for the form', () => {
  const g = E.guess('Test Ward', 'You gain a +2 circumstance bonus to AC and Reflex saves for the duration.', '3 rounds');
  assert.deepEqual([g.mods, g.lasts], [[{ type: 'circumstance', value: 2, targets: ['ac', 'reflex'] }], '3r']);
  assert.equal(E.guess('Fireball', 'A burst of fire.', ''), null);
});

/* The built-in values against the reference lists: every bonus and duration they state must be in the rules text. */
test('effects: the built-in list matches the spell and gear data', () => {
  const data = (f) => { const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', f), 'utf8')); return Array.isArray(d) ? d : d.spells || Object.values(d); };
  const spells = data('spells.json'), gear = data('reference/gear.json');
  const text = (r) => JSON.stringify(r).replace(/−|–/g, '-');
  const has = (t, m, type) => new RegExp('\\' + (m.value < 0 ? '' : '+') + m.value + (type ? ' ' + type : '') + '\\b').test(t);
  for (const x of E.LIST) {
    if (x.kind === 'action') continue;
    if (x.kind === 'spell') {
      const rec = spells.find((s) => s.name.toLowerCase() === x.name.toLowerCase());
      assert.ok(rec, x.name + ' is in the spell list');
      const first = x.versions[0].mods[0];
      assert.ok(first.targets[0] === 'speed' ? text(rec).includes('+' + first.value + '-foot ' + first.type) : has(text(rec), first, first.type), x.name + ' ' + E.modText(first));
      if (x.key === 'shield') continue;            // its other versions are shields: checked below
      for (const v of x.versions) for (const m of v.mods) assert.ok(text(rec).includes(String(Math.abs(m.value))), x.name + ' ' + v.label + ' ' + E.modText(m));
      assert.ok(x.versions[0].rank === Number(rec.rank !== undefined ? rec.rank : rec.level) || Number(rec.rank !== undefined ? rec.rank : rec.level) <= 1, x.name + ' starts at its own rank');
      continue;
    }
    for (const v of x.versions) {
      const rec = gear.find((g) => g.name.toLowerCase() === (x.name + ' (' + v.grade + ')').toLowerCase());
      assert.ok(rec, x.name + ' (' + v.grade + ') is in the gear list');
      const t = text(rec);
      for (const m of v.mods) assert.ok(has(t, m), rec.name + ': ' + E.modText(m));
      const d = { '1m': /1 minute/, '10m': /10 minutes?/, '1h': /(?:1|next) hour\b/, '6h': /6 hours/, '24h': /24 hours/ }[v.lasts];
      assert.match(t, d, rec.name + ' lasts ' + v.lasts);
    }
  }
});

test('effects: Shield has the cantrip and each kind of raised shield, by the gear list\'s bonuses', () => {
  const gear = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'reference', 'gear.json'), 'utf8')), ac = (n) => gear.find((g) => g.name === n).ac;
  const x = E.find('Shield');
  assert.deepEqual(x.versions.map((v) => [v.label, v.mods[0].value]), [['Spell', 1], ['Buckler', ac('Buckler')], ['Standard', ac('Steel Shield')], ['Tower', ac('Tower Shield')], ['Tower + Take Cover', 4]]);
  assert.match(gear.find((g) => g.name === 'Tower Shield').text, /\+4 if you are using the Take Cover/);
  const plain = listed('shield', 2), feat = listed('shield', 2, { has: (f) => f === 'Reflexive Shield' });
  assert.deepEqual([plain.label, plain.source, values([plain], R.acTarget()), values([plain], R.saveTarget('reflex'))], ['Shield (Standard)', 'Raised shield', [2], []]);
  assert.deepEqual([values([feat], R.saveTarget('reflex')), values([feat], R.saveTarget('will'))], [[2], []]);
});

test('effects: the Add window shows the pinned ones, all of them when asked, and searches everything', () => {
  const keys = (g) => g.map((x) => [x.kind, x.entries.length]);
  assert.deepEqual(E.browse(['aid', 'cover'], false, '').map((g) => g.entries.map((x) => x.key)), [['aid', 'cover']]);
  const all = E.browse(['bless', 'gone', 'bless'], true, '');
  assert.deepEqual(keys(all)[0], ['pinned', 1]);
  assert.equal(all.reduce((n, g) => n + g.entries.length, 0), E.LIST.length, 'each once');
  assert.deepEqual(E.browse(['aid'], false, 'inspire courage').map((g) => g.entries[0].key), ['courageous-anthem']);
  assert.deepEqual(E.browse([], false, ''), []);
});
