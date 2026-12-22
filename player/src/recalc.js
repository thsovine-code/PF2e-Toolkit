/* Bone Ledger player: the maths behind attacks, damage, AC and saves. Works in Node (require) and in the browser (window.BLRecalc).
 *
 * Pathbuilder's own totals are what the app shows. This rebuilds a number from its parts, so that a change of gear can move it:
 * new number = imported number + (the maths with the new gear - the same maths with the imported gear). What a file has that these rules
 * don't explain stays in the number that way, and no change is a difference of zero. test/recalc.test.js checks it against real exports.
 *
 * Automatic Bonus Progression (GM Core), the variant without potency, striking and resilient runes: those bonuses come from the character's
 * level, on every weapon and armor, and an item's own item bonuses don't count (an armor's base AC does). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLRecalc = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const key = (s) => String(s || '').toLowerCase().replace(/\u2019/g, "'").replace(/\s+/g, ' ').trim();
  const num = (v) => Number(v) || 0;
  const SAVES = { fortitude: 'con', reflex: 'dex', will: 'wis' };
  const total = (parts) => parts.reduce((n, p) => n + p.value, 0);
  const sum = (parts) => { const list = parts.filter((p) => p.value); return { total: total(list), parts: list }; };

  /* ---------- Automatic Bonus Progression ---------- */
  const STEPS = { attack: [2, 10, 16], dice: [4, 12, 19], ac: [5, 11, 18], perception: [7, 13, 19], save: [8, 14, 20] };
  /** What it gives at a level: { attack, dice (weapon damage dice in all), ac, perception, save }. */
  function abpAt(level) {
    const at = (k) => STEPS[k].filter((x) => level >= x).length;
    return { attack: at('attack'), dice: 1 + at('dice'), ac: at('ac'), perception: at('perception'), save: at('save') };
  }
  /**
   * Whether the file uses it: true, false, or null when it can't tell. build: the JSON's, or null with a PDF's text (its specials).
   * A JSON has "Potency Bonus" among its modifiers from level 2. Only those on saves are left out of it: a resilient rune may be written
   * the same way. A PDF names each skill step ("1st ABP Skill +1"), the first at level 3.
   */
  function abpIn(build, text, level) {
    if (build && build.mods && typeof build.mods === 'object') {
      const found = Object.entries(build.mods).some(([k, v]) => !(key(k) in SAVES) && v && typeof v === 'object' && 'Potency Bonus' in v);
      return found || (level >= 2 ? false : null);
    }
    return /\bABP Skill\b/.test(String(text || '')) || (level >= 3 ? false : null);
  }
  /** { on, by: 'you' | 'file' | null (not known: counted as off), file }: the player's own answer (tracker.gear.abp) wins over the file's. */
  function abp(ch, tracker) {
    const file = ch && ch.maths && typeof ch.maths.abp === 'boolean' ? ch.maths.abp : null, mine = tracker && tracker.gear && tracker.gear.abp;
    if (typeof mine === 'boolean') return { on: mine, by: 'you', file };
    return { on: !!file, by: file === null ? null : 'file', file };
  }
  /** The tracker with the player's answer; the file's own (or null) takes it away again. */
  function setAbp(tracker, ch, on) {
    const gear = Object.assign({}, tracker.gear), file = ch && ch.maths ? ch.maths.abp : null;
    if (on === null || on === file) delete gear.abp; else gear.abp = !!on;
    return Object.assign({}, tracker, { gear });
  }

  /* ---------- What the maths needs of a character ---------- */
  const SPECIFIC = { trained: 2, expert: 4, master: 6, legendary: 8 };
  const STATUS_KEYS = { simple: 'Simple Weapons', martial: 'Martial Weapons', advanced: 'Advanced Weapons', unarmed: 'Unarmed Attacks' };
  /**
   * Kept on the character as ch.maths: { abp, weapons, armor, saves, named, status, special, thief, familiar, groups, guns, bombs, hint }.
   * weapons, armor and saves: proficiency bonuses without the level (0, 2, 4, 6, 8) by category; null from a PDF, which has none.
   * named: { weapon's name: its own proficiency }. status: a status bonus the file adds to a category's attack and damage.
   * special: 0, 1 (weapon specialization) or 2 (greater). thief: Dexterity to damage with finesse.
   * familiar: [{ from, as, when, max }] what feats and features make you treat as an easier category (importer.js familiarOf).
   * groups: { weapon group: the weapon that shows it } a fighter's mastered one. guns: a gunslinger's firearms and crossbows,
   * { easy (simple and martial), advanced }. bombs: an alchemist's go by simple weapons. hint: what the file can't tell.
   * more: { cls, familiar, weapon(name): its record }.
   */
  function factsOf(build, text, level, names, fromPdf, more) {
    const out = numbersOf(build, text, level, names, fromPdf), m = more || {}, cls = key(m.cls);
    out.familiar = m.familiar || [];
    if (cls === 'alchemist') out.bombs = true;
    // Pathbuilder names only the weapons you carry, so the group these classes are better with is told apart here.
    if (cls === 'gunslinger') { const n = level >= 13 ? 3 : level >= 5 ? 2 : 1; out.guns = { easy: 2 + 2 * n, advanced: 2 * n }; }
    if (cls === 'fighter' && level >= 5) {
      out.groups = {};
      for (const [name, n] of Object.entries(out.named)) {
        const rec = m.weapon && m.weapon(name);
        if (rec && rec.group && (rec.category === 'simple' || rec.category === 'martial') && n > num(out.weapons && out.weapons[rec.category])) out.groups[rec.group] = rec.name;
      }
      if (level < 19 && !Object.keys(out.groups).length) out.hint = 'A fighter is better with one weapon group, and your file doesn\'t say which: if this weapon is in it, pick your rank here.';
    }
    return out;
  }
  function numbersOf(build, text, level, names, fromPdf) {
    const has = (n) => names.has(n), out = { abp: abpIn(fromPdf ? null : build, text, level), weapons: null, armor: null, saves: null, named: {}, status: {},
      special: has('greater weapon specialization') ? 2 : has('weapon specialization') ? 1 : 0, thief: has('thief racket') || has('thief') };
    const pr = !fromPdf && build.proficiencies && typeof build.proficiencies === 'object' ? build.proficiencies : null;
    if (!pr) return out;
    const pick = (keys) => keys.reduce((r, k) => Object.assign(r, { [k]: num(pr[k]) }), {});
    out.weapons = pick(['simple', 'martial', 'advanced', 'unarmed']);
    out.armor = pick(['unarmored', 'light', 'medium', 'heavy']);
    out.saves = pick(Object.keys(SAVES));
    for (const [rank, n] of Object.entries(SPECIFIC)) for (const w of (build.specificProficiencies || {})[rank] || []) out.named[key(w)] = Math.max(n, out.named[key(w)] || 0);
    for (const [cat, k] of Object.entries(STATUS_KEYS)) { const n = num(((build.mods || {})[k] || {})['Status Bonus']); if (n) out.status[cat] = n; }
    return out;
  }
  /** A weapon's proficiency bonus without the level: its category's, or its own when that is better. null when not known. */
  function rankOf(facts, name, category) {
    if (!facts || !facts.weapons) return null;
    return Math.max(num(facts.weapons[category]), num(facts.named[key(name)]));
  }

  /* ---------- Your proficiency with a weapon ---------- */
  const EASY = { unarmed: 0, simple: 1, martial: 2, advanced: 3 }, TOP = { trained: 2, expert: 4, master: 6, legendary: 8 };
  const RANKS = { 0: 'untrained', 2: 'trained', 4: 'expert', 6: 'master', 8: 'legendary' };
  const dashed = (s) => key(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const plainOf = (rec) => rec.base || dashed(rec.name);
  /** What Foundry's conditions can ask of a weapon, as the words they use. */
  function wordsOf(rec) {
    const out = new Set(['item:base:' + plainOf(rec), 'item:slug:' + dashed(rec.name), 'item:group:' + rec.group, 'item:category:' + rec.category, weaponWay(rec).ranged ? 'item:ranged' : 'item:melee']);
    for (const t of rec.traits || []) out.add('item:trait:' + key(t));
    if (/two hands/.test(rec.usage || '')) out.add('item:usage:hands:2');
    return out;
  }
  const holds = (c, words) => (typeof c === 'string' ? words.has(c) : c && c.or ? c.or.some((x) => holds(x, words)) : c && c.and ? c.and.every((x) => holds(x, words)) : c && c.not ? !holds(c.not, words) : false);
  /**
   * A weapon's proficiency: { rank (the bonus without the level, or null: not known), by: 'you' | 'file', cat (the category it went by),
   * why: [what made it so], ask (the category a PDF's player has to give) }.
   * mine: the player's own answers (tracker.gear.prof): { cats: { martial: 4 } for a file that gives none, named: { weapon: 6 } over anything }.
   */
  function proficiency(facts, rec, mine) {
    const f = facts || {}, own = mine || {}, words = wordsOf(rec), said = (own.named || {})[key(rec.name)];
    if (Number.isFinite(said)) return { rank: said, by: 'you', cat: rec.category, why: [] };
    const ways = [{ cat: rec.category }];
    for (const x of f.familiar || []) if (x.when.every((c) => holds(c, words))) ways.push({ cat: x.as, from: x.from, max: TOP[x.max] || 8 });
    if (f.bombs && rec.group === 'bomb') ways.push({ cat: 'simple', from: 'Alchemist' });
    const cats = f.weapons || own.cats || {}, by = f.weapons ? 'file' : 'you', found = [];
    for (const w of ways) if (Number.isFinite(cats[w.cat])) found.push({ rank: Math.min(cats[w.cat], w.max || 8), cat: w.cat, from: w.from, by });
    // a file that gives no proficiencies: the easiest category it counts as decides
    const ask = f.weapons ? null : ways.slice().sort((a, b) => EASY[a.cat] - EASY[b.cat])[0].cat;
    const group = (f.groups || {})[rec.group];
    if (group) for (const x of found.slice()) if (x.rank) found.push(Object.assign({}, x, { rank: Math.min(8, x.rank + 2), group: 'your weapon group, like your ' + group }));
    const gun = f.guns && (rec.group === 'firearm' || rec.group === 'crossbow') && f.guns;
    if (gun) found.push({ rank: ways.some((w) => w.cat !== 'advanced') ? gun.easy : gun.advanced, cat: rec.category, by: 'file', group: 'Gunslinger' });
    for (const n of [rec.name, plainOf(rec).replace(/-/g, ' ')]) if ((f.named || {})[key(n)]) found.push({ rank: f.named[key(n)], cat: rec.category, by: 'file', group: 'your file names it' });
    if (!found.length || (ask && !gun && !Number.isFinite(cats[ask]))) return { rank: null, by: null, cat: rec.category, why: [], ask };
    const best = found.reduce((a, b) => (b.rank > a.rank ? b : a));
    return { rank: best.rank, by: best.by, cat: best.cat, why: [best.from && best.cat !== rec.category ? best.from + ': counts as ' + best.cat : '', best.group || ''].filter(Boolean), ask };
  }
  /** The tracker with the player's answer: for a category (cat) or one weapon (name). rank null takes it away. */
  function setProficiency(tracker, what, rank) {
    const gear = Object.assign({}, tracker.gear), prof = JSON.parse(JSON.stringify(gear.prof || {})), at = what.cat ? 'cats' : 'named', k = what.cat || key(what.name);
    const list = Object.assign({}, prof[at]);
    if (rank === null || !(rank in RANKS)) delete list[k]; else list[k] = Number(rank);
    prof[at] = list;
    if (!Object.keys(prof.cats || {}).length) delete prof.cats;
    if (!Object.keys(prof.named || {}).length) delete prof.named;
    if (Object.keys(prof).length) gear.prof = prof; else delete gear.prof;
    return Object.assign({}, tracker, { gear });
  }

  /* ---------- The numbers ----------
   * who: { level, mods (ability modifiers), special, thief }. Each returns { total, parts: [{ label, value }] }. */
  /** How a weapon is used, from its traits and range: { ranged, finesse, propulsive, throws (its Strength counts, as in melee) }. */
  function weaponWay(rec) {
    const traits = ((rec && rec.traits) || []).map(key), has = (re) => traits.some((t) => re.test(t));
    // "thrown-10": a melee weapon that can be thrown; "thrown" with a range of its own (a bola): only ever thrown
    const ranged = rec && rec.attackType ? rec.attackType === 'ranged' : !!(rec && rec.range) && !has(/^thrown-\d/);
    return { ranged, finesse: has(/^finesse$/), propulsive: has(/^propulsive$/), throws: has(/^thrown/) };
  }
  const better = (mods) => (num(mods.dex) > num(mods.str) ? 'dex' : 'str');
  const NAME = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', wis: 'Wisdom' };
  const profPart = (rank, level) => ({ label: 'Proficiency', value: rank > 0 ? rank + level : 0 });
  /** way: weaponWay. rank: the proficiency bonus. potency: from the rune or the level. status: the file's own, if any. */
  function attack(who, way, rank, potency, status) {
    const ab = way.ranged ? 'dex' : way.finesse ? better(who.mods) : 'str';
    return sum([profPart(rank, who.level), { label: NAME[ab], value: num(who.mods[ab]) }, { label: 'Potency', value: num(potency) }, { label: 'Status bonus', value: num(status) }]);
  }
  /** What is added to the damage dice. */
  function flatDamage(who, way, rank, status) {
    const str = num(who.mods.str), parts = [];
    if (!way.ranged || way.throws) {
      const dex = who.thief && way.finesse && !way.ranged && num(who.mods.dex) > str;
      parts.push(dex ? { label: 'Dexterity', value: num(who.mods.dex) } : { label: 'Strength', value: str });
    } else if (way.propulsive) parts.push({ label: 'Strength (propulsive)', value: str > 0 ? Math.floor(str / 2) : str });
    const spec = rank >= 4 ? (rank / 2) * num(who.special) : 0;
    return sum(parts.concat({ label: num(who.special) > 1 ? 'Greater weapon specialization' : 'Weapon specialization', value: spec }, { label: 'Status bonus', value: num(status) }));
  }
  /* Damage the property runes a weapon comes with add to every hit: Foundry's names, a greater one the same as its plain one unless it is here. */
  const RUNE_DAMAGE = { ashen: ['1d4', 'fire', true], greaterAshen: ['1d8', 'fire', true], astral: ['1d6', 'spirit'], brilliant: ['1d4', 'fire'], corrosive: ['1d6', 'acid'], decaying: ['1d4', 'void'], flaming: ['1d6', 'fire'],
    frost: ['1d6', 'cold'], impactful: ['1d6', 'force'], nightmare: ['1d6', 'mental'], serrating: ['1d4', 'slashing'], shock: ['1d6', 'electricity'], thundering: ['1d6', 'sonic'], wounding: ['1d6', 'bleed', true] };
  const spaced = (rune) => { const w = rune.replace(/([A-Z])/g, ' $1').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };
  function runeDamage(runes) {
    return ((runes && runes.property) || []).map((r) => ({ r, d: RUNE_DAMAGE[r] || RUNE_DAMAGE[r.replace(/^greater([A-Z])/, (m, c) => c.toLowerCase())] })).filter((x) => x.d)
      .map(({ r, d }) => Object.assign({ formula: d[0], type: d[1], label: spaced(r) }, d[2] ? { persistent: true } : null));
  }
  /**
   * A Strike with a weapon from the item list: { bonus, attack (its parts), damage: [{ formula, type }], flat (the parts of what is added to
   * the dice), potency, dice }. who as above, and abp: Automatic Bonus Progression is on, so runes for potency and striking don't count.
   */
  function weaponStrike(who, rec, rank, status) {
    const way = weaponWay(rec), runes = rec.runes || {}, at = who.abp ? abpAt(who.level) : null;
    const potency = at ? at.attack : num(runes.potency), dice = at ? at.dice : 1 + num(runes.striking);
    const hit = attack(who, way, rank, potency, status), flat = flatDamage(who, way, rank, status), m = /^(\d+)(d\d+)?$/.exec((rec.damage || {}).formula || ''), damage = [];
    for (const p of hit.parts) if (p.label === 'Potency') p.label = at ? 'Your level (ABP)' : 'Potency rune';
    if (m) {
      // a listed weapon with several dice has its striking rune's in them; what is over that is its own
      const more = m[2] ? Math.max(0, Number(m[1]) - 1 - (Number(m[1]) > 1 ? num(runes.striking) : 0)) : 0, n = flat.total;
      damage.push({ formula: m[2] ? dice + more + m[2] + (n ? (n > 0 ? '+' : '') + n : '') : String(Math.max(1, Number(m[1]) + n)), type: rec.damage.type });
    }
    return { bonus: hit.total, attack: hit.parts, damage: damage.concat(runeDamage(runes)), flat: flat.parts, potency, dice };
  }
  /** armor: { ac, dexCap } of what is worn, or null. potency: its rune's, or the level's. */
  function armorClass(who, armor, rank, potency) {
    const dex = num(who.mods.dex), cap = armor && Number.isFinite(armor.dexCap) ? armor.dexCap : Infinity;
    return sum([{ label: 'Base', value: 10 }, profPart(rank, who.level), { label: dex > cap ? 'Dexterity (capped by the armor)' : 'Dexterity', value: Math.min(dex, cap) },
      { label: 'Armor', value: num(armor && armor.ac) }, { label: 'Potency', value: num(potency) }]);
  }
  function save(who, stat, rank, item) {
    return sum([profPart(rank, who.level), { label: NAME[SAVES[stat]], value: num(who.mods[SAVES[stat]]) }, { label: 'Item', value: num(item) }]);
  }
  /**
   * What an armor's weight does: { check, speed } (0 or less). With enough Strength the check penalty is gone and the Speed penalty is 5 feet
   * less. rec: its record (strength, checkPenalty, speedPenalty).
   */
  function burden(rec, str) {
    if (!rec) return { check: 0, speed: 0 };
    const strong = !Number.isFinite(rec.strength) || num(str) >= rec.strength, speed = num(rec.speedPenalty);
    return { check: strong ? 0 : num(rec.checkPenalty), speed: strong ? Math.min(0, speed + 5) : speed };
  }

  return { abpAt, abpIn, abp, setAbp, factsOf, rankOf, RANKS, wordsOf, proficiency, setProficiency, weaponStrike, weaponWay, attack, flatDamage, armorClass, save, burden, SAVES };
});
