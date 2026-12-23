/* Every ability of every class on a made-up character at a low, a middle and a high level: each entry written by hand (player/data/abilities.json) has to work out, whatever is
 * picked or rolled. What the numbers should be is in the class's own test. */
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/character');
const O = require('../src/options');
const EF = require('../../shared/src/effects');
const SE = require('../../shared/src/strike-extras');
const { ROOT, getLibs, made } = require('./helpers');
const path = require('path');
const list = (n) => C.pcRecords(require(path.join(ROOT, 'shared', 'data', 'reference', n + '.json')));

const DEGREES = ['criticalSuccess', 'success', 'failure', 'criticalFailure'];
const ROLL = /^\d+(?:d\d+)?(?:[+-]\d+(?:d\d+)?)*$/;
/** All a class can have at a level: its feats, features and focus spells. */
function whole(cls, level) {
  const libs = getLibs(), trait = cls.name.toLowerCase(), mine = (r) => (r.traits || []).includes(trait) && (r.level || 1) <= level;
  const feats = list('feats').filter((f) => f.category === 'class' && mine(f)).map((f) => f.name);
  const names = (cls.features || []).filter((f) => f.level <= level).map((f) => f.name).concat(...(cls.choices || []).filter((c) => c.level <= level).map((c) => c.options || []));
  const actions = list('actions').filter(mine).map((a) => a.name);
  const focus = libs.spells.filter((s) => (s.traits || []).includes(trait) && s.rank <= Math.ceil(level / 2)).map((s) => s.name);
  return made(cls.name, level, [...new Set(feats)], { specials: [...new Set(names.concat(actions))], focus, abilities: { str: 16, dex: 16, con: 14, int: 14, wis: 16, cha: 16 },
    weapons: [{ name: 'Longsword' }, { name: 'Shortbow', damageType: 'P', die: 'd6' }] });
}

for (const cls of getLibs().classes) {
  test(cls.name + ': every card works out at levels 1, 10 and 20', () => {
    for (const level of [1, 10, 20]) {
      const ch = whole(cls, level), extras = new Set(SE.known(ch.sheet, []).map((x) => x.id));
      const target = O.addTarget(O.freshTracker(ch), { name: 'Ogre', ac: 20, fortitude: 10, reflex: 8, will: 6 });
      const ctx = O.contextOf(target, ch);
      for (const o of ch.options.concat(ch.passives)) {
        const at = o.name + ' at level ' + level, picks = Array.from({ length: Math.max(1, (o.variants || o.choose || []).length) }, (x, i) => ({ variant: i, choice: i }));
        for (const pick of picks) {
          const p = O.pickedCard(o, pick), rolls = (o.spell ? O.spellEntries(p) : (p.ability && p.ability.damage) || []);
          for (const d of rolls) assert.match(String(d.formula), ROLL, at + ': ' + JSON.stringify(d));
          if (p.ability && p.ability.heal) assert.match(p.ability.heal, ROLL, at);
          const res = O.saveResults(p);
          if (res) for (const r of res.results) assert.ok(!/undefined|NaN|@/.test(String(r.text || '')), at + ': ' + r.text);
          const h = O.healSpell(p, ch, {});
          if (h) assert.match(h.heal, ROLL, at);
        }
        for (const b of (o.buff || [])) for (const m of b.mods || []) assert.match(m, /^\S+ (status|circumstance|item|untyped) [\w@:,-]+(?: [a-z]+)?(?: \| .+)?$/, at + ': ' + m);
        for (const d of [null].concat(DEGREES)) {
          for (const b of O.buffsOf(o, ch, d)) { const made1 = EF.make(b.make, {}); assert.ok(made1.effect, at + ': ' + made1.error); assert.ok(!/NaN|undefined|@|\{/.test(b.text), at + ': ' + b.text); }
          for (const p of O.putsOf(o, d, ch)) { if (p.extra) assert.ok(extras.has(p.extra), at + ': no switch ' + p.extra); else assert.ok(O.applyPut(target, p), at); }
          const h = O.hurtsOf(o, d, ch);
          if (h) assert.match(h.formula, ROLL, at);
        }
        for (const g of O.givesOf(o, ch)) assert.ok((g.temp || g.n) > 0, at);
        for (const g of o.gives || []) assert.ok(!/\dd\d|\)d\d/.test(g.temp || g.heal), at + ': dice in gives are not rolled');
        if (o.temp) assert.ok(Number.isFinite(O.tempOf(o, ch)), at);
        if (o.group === 'passive') continue;
        assert.ok(O.assess(o, ctx).status, at);
        const act = O.strikeActivity(o, ch) && picks.map((pick) => O.activityStrikes(o, ch, target, pick));
        for (const a of act || []) for (const s of a.strikes) for (const d of s.damage) assert.match(d.formula, ROLL, at + ': ' + JSON.stringify(d));
        O.planTurn(target, ch, [{ key: 'a', id: o.id }], {});
        const after = O.use(target, o, undefined, { character: ch });
        O.newTurn(O.endTurn(after).tracker, ch);
        O.endEncounter(after, ch);
      }
    }
  });
}
