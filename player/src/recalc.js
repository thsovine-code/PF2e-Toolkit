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
   * Kept on the character as ch.maths: { abp, weapons, armor, saves, named, status, special, thief }.
   * weapons, armor and saves: proficiency bonuses without the level (0, 2, 4, 6, 8) by category; null from a PDF, which has none.
   * named: { weapon's name: its own proficiency }. status: a status bonus the file adds to a category's attack and damage.
   * special: 0, 1 (weapon specialization) or 2 (greater). thief: Dexterity to damage with finesse.
   */
  function factsOf(build, text, level, names, fromPdf) {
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

  return { abpAt, abpIn, abp, setAbp, factsOf, rankOf, weaponWay, attack, flatDamage, armorClass, save, burden, SAVES };
});
