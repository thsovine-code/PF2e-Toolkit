const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const DT = require('../src/damage-text');

const rolls = (text) => DT.rolls(text);

test('damage with a basic save: the dice, the type and the DC are all picked up', () => {
  const [r] = rolls('The dragon breathes a cone that deals 15d6 fire damage (DC 40 basic Reflex).');
  assert.strictEqual(r.formula, '15d6');
  assert.strictEqual(r.kind, 'damage');
  assert.strictEqual(r.dmgType, 'fire');
  assert.deepStrictEqual(r.save, { statistic: 'reflex', dc: 40, basic: true });
});

test('flat bonuses and brackets: 2d6+8, (1d12 + 14), (3d6+10)', () => {
  const r = rolls('It deals 2d6+8 bludgeoning damage. Another hit deals (1d12 + 14) slashing damage, and a third (3d6+10) fire damage.');
  assert.deepStrictEqual(r.map((x) => x.formula), ['2d6+8', '1d12+14', '3d6+10']);
  assert.deepStrictEqual(r.map((x) => x.raw), ['2d6+8', '(1d12 + 14)', '(3d6+10)']);
  assert.deepStrictEqual(r.map((x) => x.dmgType), ['bludgeoning', 'slashing', 'fire']);
});

test('an unmatched bracket is not part of the roll', () => {
  const r = rolls('Harmed by acid (9d10 untyped, 2d10 untyped from areas)');
  assert.strictEqual(r[0].raw, '9d10');
  assert.strictEqual(r[0].dmgType, 'untyped');
  assert.strictEqual(r[0].kind, 'damage');
});

test('healing, persistent damage and plain rolls are told apart', () => {
  const r = rolls('It regains (10d8+80) Hit Points, takes 2d6 persistent fire damage, and can use it again after [[/gmr 1d4 #Recharge]]{1d4 rounds}. Roll 1d6 on the list.');
  assert.deepStrictEqual(r.map((x) => x.kind), ['healing', 'persistent', 'plain', 'plain']);
  assert.strictEqual(r[1].dmgType, 'fire');
  assert.strictEqual(r[1].save, null);
  assert.strictEqual(r[2].raw, '1d4 rounds');
  assert.strictEqual(r[2].formula, '1d4');
  assert.strictEqual(r[2].label, 'Recharge');
  assert.strictEqual(r[3].formula, '1d6');
});

test('a save is found before the dice when the sentence puts it first', () => {
  const [r] = rolls('Each creature must attempt a DC 28 Fortitude save and takes 3d8 poison damage on a failure.');
  assert.strictEqual(r.save.statistic, 'fortitude');
  assert.strictEqual(r.save.dc, 28);
});

test('a save without a DC is kept so the spell DC can fill it in', () => {
  const [r] = rolls('The target takes 11d6 mental damage (basic Will save).');
  assert.deepStrictEqual(r.save, { statistic: 'will', dc: null, basic: true });
});

test('damage with no save carries none', () => {
  const [r] = rolls('A foe that starts its turn in the aura takes (3d6+10) fire damage.');
  assert.strictEqual(r.save, null);
});

test('heightened paragraphs get no rolls', () => {
  const segs = DT.parse('The spell deals 2d6 fire damage.\n\nHeightened (+1) The damage increases by 1d6.');
  assert.strictEqual(segs.filter((s) => s.type === 'roll').length, 1);
  assert.strictEqual(segs.map((s) => s.text || s.raw).join(''), 'The spell deals 2d6 fire damage.\n\nHeightened (+1) The damage increases by 1d6.');
});

test('the text is kept whole: segments join back to the original, bar the Foundry markup', () => {
  const text = 'A 15d6 fire damage breath (DC 40 basic Reflex).\nLine two with 1d4 rounds.';
  assert.strictEqual(DT.parse(text).map((s) => (s.type === 'text' ? s.text : s.raw)).join(''), text);
});

test('basic save scaling: none, half rounded down, full, double', () => {
  const dmg = [{ type: 'fire', amount: 15 }, { type: 'cold', amount: 7 }];
  assert.deepStrictEqual(DT.scaleBySave(dmg, 'criticalSuccess').map((p) => p.amount), [0, 0]);
  assert.deepStrictEqual(DT.scaleBySave(dmg, 'success').map((p) => p.amount), [7, 3]);
  assert.deepStrictEqual(DT.scaleBySave(dmg, 'failure').map((p) => p.amount), [15, 7]);
  assert.deepStrictEqual(DT.scaleBySave(dmg, 'criticalFailure').map((p) => p.amount), [30, 14]);
});

test('every creature in the library parses, and the text still joins back together', () => {
  const creatures = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'creatures.json'), 'utf8'));
  let damage = 0, healing = 0, saved = 0;
  for (const c of creatures) {
    const texts = (c.abilities || []).map((a) => a.text);
    for (const sc of c.spellcasting || []) for (const s of sc.spells || []) texts.push(s.text);
    for (const t of texts) {
      const segs = DT.parse(t);
      for (const s of segs) {
        if (s.type !== 'roll') continue;
        assert.match(s.formula, /^\d*d\d+([+-]\d+)?$/, c.name + ': ' + s.raw);
        if (s.kind === 'damage') damage++;
        if (s.kind === 'healing') healing++;
        if (s.save) { saved++; assert.ok(['fortitude', 'reflex', 'will'].includes(s.save.statistic)); }
      }
      const rebuilt = segs.map((s) => (s.type === 'text' ? s.text : s.raw)).join('');
      if (!/\[\[/.test(t || '')) assert.strictEqual(rebuilt.replace(/[()]/g, ''), String(t || '').replace(/[()]/g, ''), c.name);
    }
  }
  assert.ok(damage > 250, 'damage found: ' + damage);
  assert.ok(healing > 10, 'healing found: ' + healing);
  assert.ok(saved > 100, 'saves found: ' + saved);
});

test('area wording is detected; "and" joins damage types under one save into one effect', () => {
  const r = rolls('The dragon breathes a 60-foot cone that deals 4d6 fire damage and 4d6 acid damage (DC 30 basic Reflex).');
  assert.strictEqual(r.length, 2);
  assert.ok(r.every((x) => x.area));
  assert.deepStrictEqual(r[0].entries, [{ formula: '4d6', type: 'fire' }, { formula: '4d6', type: 'acid' }]);
  assert.deepStrictEqual(r[1].save, { statistic: 'reflex', dc: 30, basic: true });
  assert.deepStrictEqual(r[0].save, r[1].save, 'the save after the last one covers both');
});

test('alternatives, different saves and single-target text are not grouped or marked as areas', () => {
  const alt = rolls('It takes (3d6+10) fire damage, or (6d6+20) fire damage.');
  assert.ok(alt.every((x) => !x.entries && !x.area));
  const two = rolls('It takes 4d6 fire damage (DC 20 basic Reflex), and 2d6 acid damage (DC 30 basic Fortitude).');
  assert.ok(two.every((x) => !x.entries));
  assert.strictEqual(rolls('A foe that starts its turn nearby takes 3d6 fire damage.')[0].area, false);
  assert.strictEqual(rolls('Each creature in the area regains 2d8 Hit Points.')[0].area, true);
});

test('an affliction header gives each Stage line its save; the stage damage is not a basic save', () => {
  const text = 'Saving Throw DC 38 Fortitude\n\nMaximum Duration 10 rounds\n\nStage 1 5d6 cold damage and Drained 1 (1 round);\n\nStage 2 7d6 cold damage and Drained 2 (1 round)';
  const r = rolls(text);
  assert.deepStrictEqual(r.map((x) => x.formula), ['5d6', '7d6']);
  for (const x of r) assert.deepStrictEqual(x.save, { statistic: 'fortitude', dc: 38, basic: false, affliction: true });
  const dmg = [{ type: 'cold', amount: 20 }];
  assert.strictEqual(DT.scaleBySave(dmg, 'success', false)[0].amount, 0);
  assert.strictEqual(DT.scaleBySave(dmg, 'criticalSuccess', false)[0].amount, 0);
  assert.strictEqual(DT.scaleBySave(dmg, 'failure', false)[0].amount, 20);
  assert.strictEqual(DT.scaleBySave(dmg, 'criticalFailure', false)[0].amount, 20);
});

test('a save in the next sentence is found even when persistent damage sits between', () => {
  const [a, b] = rolls('The fire mephit breathes a 15-foot cone that deals 2d4 fire damage and 1d4 persistent fire damage (DC 17 basic Reflex save).');
  assert.deepStrictEqual(a.save, { statistic: 'reflex', dc: 17, basic: true });
  assert.strictEqual(b.kind, 'persistent');
  const [c] = rolls('dealing 4d6 poison damage and 1d6 persistent poison damage. A creature can attempt a DC 27 basic Reflex save to reduce this damage.');
  assert.strictEqual(c.save.dc, 27);
});

test('dice of the same size merge: 1d8+1d8+1d8 reads 3d8', () => {
  const D = require('../src/dice');
  assert.strictEqual(D.merge('1d8+1d8+1d8+1d8+1d8+1d8+1d8+1d8'), '8d8');
  assert.strictEqual(D.merge('7d10+1d10+1d10+1d10'), '10d10');
  assert.strictEqual(D.merge('8d10+1d10+1d10+1d10'), '11d10');
  assert.strictEqual(D.merge('3d8+2d8'), '5d8');
  assert.strictEqual(D.merge('2d6+2d6+2d6+4'), '6d6+4');
  assert.strictEqual(D.merge('1d4+1'), '1d4+1');
  assert.strictEqual(D.merge('8d10+8d4'), '8d10+8d4', 'different dice stay apart');
  assert.strictEqual(D.merge('70'), '70');
  assert.strictEqual(D.merge('1+1+1'), '3');
  assert.strictEqual(D.merge('nonsense'), 'nonsense');
});
