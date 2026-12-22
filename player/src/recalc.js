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
   * special: 0, 1 (weapon specialization) or 2 (greater). thief: Dexterity to damage with finesse. iron: Unburdened Iron, no armor slows you.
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
      special: has('greater weapon specialization') ? 2 : has('weapon specialization') ? 1 : 0, thief: has('thief racket') || has('thief'), iron: has('unburdened iron') };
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
  /* ---------- Runes ----------
   * An item's runes: { potency, striking or resilient (0 to 3), property: [names, as the item list writes them: "Flaming (Greater)"] }. */
  const STRIKING = { '': 1, greater: 2, major: 3 }, GRADES = ['minor', 'lesser', 'moderate', 'greater', 'major', 'true', 'supreme'];
  /** One spelling for a rune: Foundry's "greaterGhostTouch", "Ghost Touch (Greater)" and "ghost-touch greater" are the same. */
  function runeKey(name) {
    const words = String(name || '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9']+/).filter(Boolean), grade = words.filter((w) => GRADES.includes(w));
    return words.filter((w) => !GRADES.includes(w)).concat(grade).join(' ');
  }
  /** The rune without its grade, or what comes after a dash ("Energy-Resistant (Greater) - Cold"). */
  const runeFamily = (name) => runeKey(String(name || '').replace(/\s+-\s+.*$/, '')).split(' ').filter((w) => !GRADES.includes(w)).join(' ');
  const second = (armor) => (armor ? 'resilient' : 'striking');
  function sameRunes(a, b) {
    const x = a || {}, y = b || {}, list = (r) => (r.property || []).map(runeKey).sort().join('|');
    return ['potency', 'striking', 'resilient'].every((k) => num(x[k]) === num(y[k])) && list(x) === list(y);
  }
  const anyRunes = (r) => !!r && !!(num(r.potency) || num(r.striking) || num(r.resilient) || (r.property || []).length);
  /**
   * An item's runes and its name without them: { runes, plain }. "+2 Striking (Greater) Fearsome Cold Iron Dagger" is a Cold Iron Dagger.
   * names: the property runes there are. rec: its record (a listed magic weapon has runes of its own). given: the file's own list, which wins.
   */
  function readRunes(name, names, rec, armor, given) {
    const known = new Map((names || []).map((n) => [runeKey(n), n])), two = second(armor), own = (rec && rec.runes) || {};
    const m = /^\+(\d)\s+(?=\S)(?:armor\s+(?=\S))?/i.exec(name || ''), found = { potency: 0, [two]: 0, property: [] };
    let rest = String(name || '');
    if (m) {
      found.potency = Number(m[1]);
      rest = rest.slice(m[0].length);
      const s = new RegExp('^' + two + '\\b(?:\\s*\\((greater|major)\\))?\\s*', 'i').exec(rest);
      if (s) { found[two] = STRIKING[String(s[1] || '').toLowerCase()]; rest = rest.slice(s[0].length); }
      const base = key(rec && rec.name), end = (t) => base && (key(t) === base || key(t) === base.replace(/ armor$/, '')), words = [];
      // the longest run of words that is a rune, one after another, until what is left is the item itself
      while (rest && !end(rest)) {
        const w = rest.split(/\s+/);
        let n = Math.min(w.length - 1, 4);
        const plain = (k) => w.slice(0, k).join(' '), at = (k) => known.get(runeKey(plain(k)));
        while (n && (w[n - 1] === '-' || !at(n))) n--;
        if (n) { let more = n; if (w[n] === '-' && w.length > n + 2) more = n + 2; found.property.push(more > n ? plain(more) : at(n)); rest = w.slice(more).join(' '); } else { words.push(w[0]); rest = w.slice(1).join(' '); }
      }
      rest = words.concat(rest).join(' ').trim();
    } else if (anyRunes(own)) Object.assign(found, { potency: num(own.potency), [two]: num(own[two]), property: (own.property || []).map((p) => known.get(runeKey(p)) || spaced(p)) });
    if (given) Object.assign(found, { potency: num(given.potency), [two]: num(given[two]), property: (given.property || []).map((p) => known.get(runeKey(p)) || String(p)) });
    return { runes: found, plain: rest || String(name || '') };
  }
  const GRADE_TEXT = ['', '', ' (Greater)', ' (Major)'];
  function runedName(runes, plain, armor) {
    const n = num(runes[second(armor)]);
    return [runes.potency ? '+' + runes.potency : '', n ? (armor ? 'Resilient' : 'Striking') + GRADE_TEXT[n] : ''].concat(runes.property || [], plain).filter(Boolean).join(' ');
  }
  const best = (a, b) => ({ potency: Math.max(num(a.potency), num(b.potency)), striking: Math.max(num(a.striking), num(b.striking)), property: (a.property || []).concat((b.property || []).filter((p) => !(a.property || []).some((q) => runeKey(q) === runeKey(p)))) });
  /** Whether a property rune can go on it. rune: its record. what: { armor: category } or { rec (the weapon's), wraps: any unarmed attack }. */
  function runeFits(rune, what) {
    const u = String(rune.usage || '').replace(/^etched onto (?:a |an )?/, ''), rec = what.rec || {}, cat = what.armor;
    if (/^mythic /i.test(rune.name) || /potency|^(?:striking|resilient)\b/i.test(rune.name) || !/^etched/.test(rune.usage || '')) return false;
    if (cat) return /armor$/.test(u) && (!/heavy/.test(u) || cat === 'heavy' || (/med/.test(u) && cat === 'medium')) && (!/^light/.test(u) || cat === 'light') && (!/^lm/.test(u) || cat === 'light' || cat === 'medium');
    if (/armor$|shield/.test(u)) return false;
    if (/clan dagger/.test(u)) return /clan dagger/i.test(rec.name || '');
    const traits = (rec.traits || []).map(key), types = ['bludgeoning', 'piercing', 'slashing'].filter((t) => u.includes(t)), way = weaponWay(rec);
    if (/thrown/.test(u) && !way.throws) return false;
    if (/melee/.test(u) && way.ranged && !rec.melee && !what.wraps) return false;
    if (/monk/.test(u) && !traits.includes('monk') && !what.wraps) return false;
    return !types.length || !!what.wraps || !rec.damage || [rec.damage.type].concat(traits.map((t) => ({ 'versatile-b': 'bludgeoning', 'versatile-p': 'piercing', 'versatile-s': 'slashing' })[t])).some((t) => types.includes(t));
  }
  /* Deadly adds a die for each step of striking past the first (Player Core). */
  const deadlier = (traits, dice) => traits.map((t) => String(t).replace(/^deadly-\d*d(\d+)$/, (x, d) => 'deadly-' + (dice > 2 ? dice - 1 : '') + 'd' + d));

  /** A Strike of the file's with other runes on its weapon: the card, its numbers moved by what the runes make different. on: Automatic Bonus
   * Progression, where only property runes do anything. strike.runed = { from, to, was: { bonus, damage } }. */
  function restrike(o, from, to, on) {
    const s = o.strike, up = on ? 0 : num(to.potency) - num(from.potency), dice = on ? 0 : num(to.striking) - num(from.striking);
    const lost = (from.property || []).filter((p) => !(to.property || []).some((q) => runeKey(q) === runeKey(p))), got = (to.property || []).filter((p) => !(from.property || []).some((q) => runeKey(q) === runeKey(p)));
    let damage = (s.damage || []).slice(), count = 0;
    const main = damage.findIndex((d) => /^\d+d\d+/.test(d.formula) && !d.persistent && !d.precision);
    if (main === 0) damage[0] = Object.assign({}, damage[0], { formula: damage[0].formula.replace(/^\d+/, (n) => { count = Math.max(1, Number(n) + dice); return count; }) });
    // what a rune added is among the file's extra damage, if the file has it at all
    for (const d of runeDamage({ property: lost })) { const at = damage.findIndex((x, i) => i > 0 && x.formula === d.formula && key(x.type) === d.type); if (at > 0) damage.splice(at, 1); }
    damage = damage.concat(runeDamage({ property: got }));
    const gone = lost.map(dashed), traits = (dice && count ? deadlier(o.traits, count) : o.traits).filter((t) => !gone.includes(t)).concat(got.map(dashed));
    return Object.assign({}, o, { traits, strike: Object.assign({}, s, { bonus: Number.isFinite(s.bonus) ? s.bonus + up : s.bonus, damage, potency: num(s.potency) + up,
      grievous: (to.property || []).some((p) => runeFamily(p) === 'grievous'), runed: { from, to, up, dice, abp: on, was: { bonus: s.bonus, damage: s.damage } } }) });
  }
  /**
   * The character with the runes the player changed on what the file has, and the handwraps worn, in its Strikes. items: gear.js itemsOf.
   * With nothing changed it is the very same one. Otherwise a copy with runed = { item key: [{ name, bonus, damage, was }] }, for the Gear tab;
   * with auto false that is all, and the Strikes stay.
   * Handwraps: the file's own Fist has the runes of the pair the file has. With a pair in the file, what is worn now decides; without
   * one, runes the file's Fist has all the same stay, and a pair put on gives what is better.
   */
  function reforge(ch, items, layer, auto) {
    if (!ch || !ch.gear || !items) return ch;
    const on = abp(ch, { gear: layer }).on, change = new Map(), owners = new Set();
    for (const i of items) {
      if (i.added || !i.fileRunes || !i.strikes) continue;
      const mine = i.strikes.filter((id) => !owners.has(id));
      mine.forEach((id) => owners.add(id));
      if (!sameRunes(i.fileRunes, i.runes)) for (const id of mine) change.set(id, { key: i.key, from: i.fileRunes, to: i.runes });
    }
    const wraps = items.filter((i) => i.wraps), file = wraps.find((i) => !i.added && i.imported.n > 0 && i.imported.invested), worn = wraps.filter((i) => i.n > 0 && i.place === 'worn' && i.invested);
    const now = worn.find((i) => i !== file) || worn[0] || null;
    if (now !== (file || null) || (now && now.fileRunes && !sameRunes(now.fileRunes, now.runes))) {
      const none = { potency: 0, striking: 0, property: [] }, put = (now && now.runes) || none;
      for (const o of ch.options) if (o.strike && o.strike.unarmed) { const from = o.strike.runes || none, to = file ? put : best(from, put); if (!sameRunes(from, to)) change.set(o.id, { key: (now || file).key, from, to }); }
    }
    if (!change.size) return ch;
    const runed = {}, strikes = {}, options = ch.options.map((o) => {
      const c = change.get(o.id);
      if (!c) return o;
      const n = restrike(o, c.from, c.to, on), s = n.strike;
      (runed[c.key] = runed[c.key] || []).push({ name: o.name, bonus: s.bonus, damage: s.damage, was: s.runed.was });
      if (s.runed.up) strikes[s.id] = Math.max(0, num(((ch.itemBonuses || {}).strikes || {})[s.id]) + s.runed.up);
      return n;
    });
    if (auto === false) return Object.assign({}, ch, { runed });
    return Object.assign({}, ch, { runed, options, itemBonuses: Object.assign({}, ch.itemBonuses, { strikes: Object.assign({}, (ch.itemBonuses || {}).strikes, strikes) }) });
  }

  /* Damage a property rune adds to every hit: Foundry's names, a greater one the same as its plain one unless it is here. */
  const RUNE_DAMAGE = { ashen: ['1d4', 'fire', true], greaterAshen: ['1d8', 'fire', true], astral: ['1d6', 'spirit'], brilliant: ['1d4', 'fire'], corrosive: ['1d6', 'acid'], decaying: ['1d4', 'void'], flaming: ['1d6', 'fire'],
    frost: ['1d6', 'cold'], impactful: ['1d6', 'force'], nightmare: ['1d6', 'mental'], serrating: ['1d4', 'slashing'], shock: ['1d6', 'electricity'], thundering: ['1d6', 'sonic'], wounding: ['1d6', 'bleed', true] };
  const spaced = (rune) => { const w = rune.replace(/([A-Z])/g, ' $1').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };
  const RUNES_THAT_HURT = new Map(Object.entries(RUNE_DAMAGE).map(([k, d]) => [runeKey(k), d]));
  function runeDamage(runes) {
    return ((runes && runes.property) || []).map((r) => ({ r, d: RUNES_THAT_HURT.get(runeKey(r)) || RUNES_THAT_HURT.get(runeFamily(r)) })).filter((x) => x.d)
      .map(({ r, d }) => Object.assign({ formula: d[0], type: d[1], label: /[a-z][A-Z]/.test(r) || /^[a-z]/.test(r) ? spaced(r) : r }, d[2] ? { persistent: true } : null));
  }
  /**
   * A Strike with a weapon from the item list: { bonus, attack (its parts), damage: [{ formula, type }], flat (the parts of what is added to
   * the dice), potency, dice }. who as above, and abp: Automatic Bonus Progression is on, so runes for potency and striking don't count.
   * has: the runes on it now, when they aren't the record's own.
   */
  function weaponStrike(who, rec, rank, status, has) {
    const way = weaponWay(rec), runes = has || rec.runes || {}, at = who.abp ? abpAt(who.level) : null;
    const potency = at ? at.attack : num(runes.potency), dice = at ? at.dice : 1 + num(runes.striking);
    const hit = attack(who, way, rank, potency, status), flat = flatDamage(who, way, rank, status), m = /^(\d+)(d\d+)?$/.exec((rec.damage || {}).formula || ''), damage = [];
    for (const p of hit.parts) if (p.label === 'Potency') p.label = at ? 'Your level (ABP)' : 'Potency rune';
    if (m) {
      // a listed weapon with several dice has its striking rune's in them; what is over that is its own
      const more = m[2] ? Math.max(0, Number(m[1]) - 1 - (Number(m[1]) > 1 ? num((rec.runes || {}).striking) : 0)) : 0, n = flat.total;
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

  /* ---------- The armor worn now ---------- */
  const ARMORS = ['unarmored', 'light', 'medium', 'heavy'], CHECKED = ['acrobatics', 'athletics', 'stealth', 'thievery'];
  /** What an armor's record and name say, kept on the item: { category, ac, dexCap?, strength?, checkPenalty, speedPenalty, potency, resilient }. */
  function armorFacts(rec, name) {
    if (!rec || rec.kind !== 'armor' || !ARMORS.includes(rec.category)) return null;       // barding is an animal's
    const pot = /^\+(\d)\b/.exec(name || ''), res = /\bresilient\b(?:\s*\((greater|major)\))?/i.exec(pot ? name : ''), own = rec.runes || {};
    const out = { category: rec.category, ac: num(rec.ac), checkPenalty: num(rec.checkPenalty), speedPenalty: num(rec.speedPenalty), potency: pot ? Number(pot[1]) : num(own.potency), resilient: res ? STRIKING[String(res[1] || '').toLowerCase()] : num(own.resilient) };
    for (const k of ['dexCap', 'strength']) if (Number.isFinite(rec[k])) out[k] = rec[k];
    return out;
  }
  const BARE = { category: 'unarmored', ac: 0, checkPenalty: 0, speedPenalty: 0, potency: 0, resilient: 0 };
  /** The check penalty by skill: { stealth: -2 }. Flexible armor leaves Acrobatics and Athletics out, and Strength doesn't quiet a noisy one. */
  function checksOf(i, str) {
    const out = {}, a = i && i.armor, t = (i && i.traits) || [];
    if (!a || !a.checkPenalty) return out;
    const strong = !burden(a, str).check;
    for (const s of CHECKED) if ((!strong || (s === 'stealth' && t.includes('noisy'))) && !(t.includes('flexible') && (s === 'acrobatics' || s === 'athletics'))) out[s] = a.checkPenalty;
    return out;
  }
  const slowed = (i, str, iron) => (i && i.armor ? (iron ? 0 : burden(i.armor, str).speed) - ((i.traits || []).includes('hindering') ? 5 : 0) : 0);
  /** Which armor is worn: { was: the file's item, now, known: whether the file's is }. Of two at once (an older save), the one the player put on. */
  function armorOn(ch, items) {
    const suits = items.filter((i) => i.armor), was = suits.find((i) => !i.added && i.imported && i.imported.n > 0 && i.imported.place === 'worn') || null;
    const on = suits.filter((i) => i.place === 'worn' && i.n > 0), now = on.find((i) => i !== was) || on[0] || null;
    // no armor in the file: sure of a JSON; a PDF only prints items, so not with one the item list doesn't have
    return { was, now, known: !!was || !!ch.unarmored || (ch.gear.from === 'pdf' && !items.some((i) => !i.added && !i.known && !i.card)) };
  }
  /**
   * The character as dressed now: its AC, saves, Speeds and check penalties moved by the difference the armor makes. items: gear.js itemsOf.
   * Wearing what the file has gives back the very same character. Otherwise a copy with wear = { was, now (names, or null), same (the file's, with other runes or investing), ac: { value, was, parts },
   * saves: { value: what each gains } or null, speed: { value, was } or null, checks: { skill: n }, notes, category, rank, by,
   * ask: the armor category whose proficiency isn't known, cant: why there are no numbers }.
   * With auto false, or ask or cant, the numbers stay and wear only tells.
   */
  function dress(ch, items, layer, auto) {
    if (!ch || !ch.gear || !ch.sheet || !ch.maths) return ch;
    const { was, now, known } = armorOn(ch, items), on = abp(ch, { gear: layer }).on, f = ch.maths, mine = (layer && layer.prof) || {};
    const lit = (i, invested) => on || !i || !i.investable || invested;              // a rune only works while its armor is invested
    const sameRune = !was || on || sameRunes(was.fileRunes, was.runes);
    if (was === now && (!was || (sameRune && lit(was, was.invested) === lit(was, was.imported.invested)))) return ch;
    const wear = { same: was === now, was: was ? was.fileName || was.name : null, now: now ? now.name : null, ac: null, saves: null, speed: null, checks: {}, notes: [], off: auto === false };
    const say = (cant) => Object.assign({}, ch, { wear: Object.assign(wear, { cant }) });
    if (!known) return say('The armor in your file isn\'t in the item list, so the app can\'t tell what taking it off changes. Your AC stays as the file has it.');
    const who = { level: ch.level, mods: ch.sheet.abilityMods || {} }, str = who.mods.str, at = on ? abpAt(ch.level) : null, bonuses = ch.itemBonuses || {};
    const a = was ? was.fileArmor || was.armor : BARE, b = now ? now.armor : BARE;
    const potA = at ? at.ac : was ? (lit(was, was.imported.invested) ? a.potency : 0) : num(bonuses.ac), potB = at ? at.ac : lit(now, now && now.invested) ? b.potency : 0;
    // the proficiency: the file's; from a PDF what its AC leaves, and for another category the player's own answer
    const left = ch.sheet.ac - armorClass(who, a, 0, potA).total, rankA = f.armor ? num(f.armor[a.category]) : left - ch.level;
    const said = now && (mine.named || {})[key(now.of || now.name)], cat = (mine.cats || {})[b.category];
    let rank = Number.isFinite(said) ? said : f.armor ? num(f.armor[b.category]) : b.category === a.category ? rankA : cat;
    wear.by = Number.isFinite(said) || (!f.armor && b.category !== a.category) ? 'you' : 'file';
    wear.category = b.category;
    if (!f.armor && b.category !== a.category) wear.asks = b.category;
    if (!Number.isFinite(rank)) return Object.assign({}, ch, { wear: Object.assign(wear, { ask: b.category }) });
    wear.rank = rank;
    const old = armorClass(who, a, rankA, potA), made = armorClass(who, b, rank, potB), value = ch.sheet.ac + made.total - old.total;
    const parts = made.parts.map((p) => (p.label === 'Potency' ? Object.assign({}, p, { label: on ? 'Your level (ABP)' : 'Potency rune' }) : p.label === 'Armor' ? Object.assign({}, p, { label: now.name }) : p));
    if (value !== made.total) parts.push({ label: 'Other, from your file', value: value - made.total });
    wear.ac = { value, was: ch.sheet.ac, parts };
    const res = at ? 0 : (lit(now, now && now.invested) ? b.resilient : 0) - (was && lit(was, was.imported.invested) ? a.resilient : 0);
    if (res) wear.saves = { value: res };
    const slow = slowed(now, str, f.iron) - slowed(was, str, f.iron), land = (ch.sheet.speeds || []).find((s) => s.type === 'land');
    if (slow && land) wear.speed = { value: Math.max(5, land.value + slow), was: land.value };
    // A JSON's skills are worked out without the armor, so its penalty was never in them. A PDF's may have it: what isn't sure isn't given back.
    const before = checksOf(was, str);
    for (const [s, n] of Object.entries(checksOf(now, str))) { const d = ch.gear.from === 'pdf' ? Math.min(0, n - num(before[s])) : n; if (d) wear.checks[s] = d; }
    if (ch.gear.from === 'pdf' && Object.keys(before).length) wear.notes.push('Your file\'s skills may still have the check penalty of ' + was.name + ' in them.');
    const t = (now && now.traits) || [];
    if (t.includes('bulwark') && num(who.mods.dex) < 3) wear.notes.push('Bulwark: on a Reflex save against damage, use +3 in place of your Dexterity (add ' + (3 - num(who.mods.dex)) + ').');
    if (t.includes('ponderous')) wear.notes.push('Ponderous: a penalty to initiative, -1 or its check penalty without the Strength for it.');
    if (now && !on && b.potency + b.resilient && !lit(now, now.invested)) wear.notes.push('Its runes don\'t count until you invest it.');
    if (auto === false) return Object.assign({}, ch, { wear });
    const saves = Object.assign({}, ch.sheet.saves), items2 = Object.assign({}, bonuses, { ac: b.ac + potB });
    if (res) for (const k of Object.keys(SAVES)) { saves[k] += res; items2[k] = Math.max(0, num(bonuses[k]) + res); }
    return Object.assign({}, ch, { wear, itemBonuses: items2, unarmored: b.category === 'unarmored',
      sheet: Object.assign({}, ch.sheet, { ac: value, saves }, slow ? { speeds: ch.sheet.speeds.map((s) => (s.value > 0 ? Object.assign({}, s, { value: Math.max(5, s.value + slow) }) : s)) } : null) });
  }
  /** What the armor put on takes off a check, as modifiers: none with the attack trait. */
  function armorCheck(ch, skill, traits) {
    const w = ch && ch.wear, n = w && !w.off && w.checks[skill];
    return n && !(traits || []).includes('attack') ? [{ label: w.now + ' (check penalty)', type: 'untyped', value: n }] : [];
  }

  /* ---------- Worn items ----------
   * An item's bonuses are the item list's: [{ to: [Foundry's selectors], value (a number, or a formula on the level), when: it doesn't always count }]. */
  const SKILL_LIST = ['acrobatics', 'arcana', 'athletics', 'crafting', 'deception', 'diplomacy', 'intimidation', 'medicine', 'nature', 'occultism', 'performance', 'religion', 'society', 'stealth', 'survival', 'thievery'];
  /** "ternary(gte(@actor.level,17),3,2)" at a level; null for anything else. */
  function valueAt(value, level) {
    if (Number.isFinite(value)) return value;
    const s = String(value).replace(/@actor\.level/g, level).replace(/\s+/g, '');
    let at = 0;
    const F = { ternary: (a, b, c) => (a ? b : c), gte: (a, b) => a >= b, gt: (a, b) => a > b, lte: (a, b) => a <= b, lt: (a, b) => a < b, min: Math.min, max: Math.max, floor: Math.floor };
    const read = () => {
      const m = /^(?:(-?\d+(?:\.\d+)?)|([a-z]+)\()/.exec(s.slice(at));
      if (!m || (m[2] && !F[m[2]])) throw new Error('unread');
      at += m[0].length;
      if (m[1]) return Number(m[1]);
      const args = [read()];
      while (s[at] === ',') { at++; args.push(read()); }
      if (s[at++] !== ')') throw new Error('unread');
      return F[m[2]](...args);
    };
    try { const n = read(); return at === s.length && Number.isFinite(n) ? n : null; } catch (e) { return null; }
  }
  /** The numbers a selector is about, as keys: 'stealth', 'warfare lore', 'perception', 'fortitude', 'ac', 'land-speed'. [] for what the app has no number for. */
  function statsOf(ch, to) {
    const t = to.replace(/-check$/, ''), skills = Object.keys((ch.sheet && ch.sheet.skills) || {}), lores = skills.filter((k) => /\blore\b/.test(k));
    if (SKILL_LIST.includes(t) || ['perception', 'ac', 'fortitude', 'reflex', 'will'].includes(t)) return [t];
    if (t === 'saving-throw') return Object.keys(SAVES);
    if (t === 'skill') return [...new Set(SKILL_LIST.concat(skills))];
    if (t === 'lore' || t === 'lore-skill') return lores;
    const lore = /^lore-(.+)$/.exec(t) || /^(.+)-lore$/.exec(t);
    if (lore) return lores.filter((k) => k.replace(/^lore:\s*|\s*\blore$/g, '') === lore[1].replace(/-/g, ' '));
    if (/^(?:all-)?speeds?$|-speed$/.test(t)) return t === 'travel-speed' ? [] : [/^(?:all-speeds|speed)$/.test(t) ? 'all-speed' : t];
    return [];
  }
  const NEEDS_WEARING = /^(?:worn|implanted|tattooed|applied to|sewn into)/;
  /** Whether an item's bonuses can count from where it is: on you, and invested if it has to be. null for one that is only used in hand. */
  function wearing(i, place, invested, n) {
    const carried = i.usage === 'carried';
    if (!carried && !NEEDS_WEARING.test(i.usage || '') && !i.armor) return null;
    return n > 0 && (carried ? !/^in:/.test(place) : place === 'worn') && (!i.investable || !!invested);
  }
  /**
   * The bonuses of an item: [{ to (keys as statsOf), raw (the selectors), value, when, state }]. state: 'on' it can count now, 'off' not worn or not invested,
   * 'abp' (its bonuses to rolls and DCs don't count by level), 'when' it doesn't always count, 'hand' only while you use it, 'told' the app has no number for it.
   */
  function bonusesOn(ch, i, on) {
    const at = wearing(i, i.place, i.invested, i.n), out = [];
    for (const b of i.bonuses || []) {
      const value = valueAt(b.value, ch.level), to = [...new Set([].concat(...b.to.map((t) => statsOf(ch, t))))], speed = to.length > 0 && to.every((k) => /-speed$/.test(k));
      if (!value) continue;
      out.push({ to, raw: b.to, value, when: !!b.when, state: on && !speed && value > 0 ? 'abp' : b.when ? 'when' : at === null ? 'hand' : !to.length ? 'told' : at ? 'on' : 'off' });
    }
    return out;
  }
  /**
   * The character with the item bonuses of what it wears now. items: gear.js itemsOf. Runs last, as armor's bonuses count too: only the best
   * item bonus does. What the file wears is in the file's numbers already, or left out of them there, and stays as it is; so with
   * nothing changed it is the very same character. Otherwise a copy with worn = { stats: { key: { value, was, gain, from: [names], lost: [names] } }, notes, loose: { untrained skill: n }, off }.
   */
  function outfit(ch, items, layer, auto) {
    if (!ch || !ch.gear || !ch.sheet || !items) return ch;
    const on = abp(ch, { gear: layer }).on, f = ch.itemBonuses || {}, unsure = f.unsure || [], stats = {}, notes = [];
    const at = (k) => (stats[k] = stats[k] || { file: [], kept: [], put: [] });
    let moved = false;
    for (const i of items) {
      if (!i.bonuses) continue;
      const was = !i.added && !!i.imported && wearing(i, i.imported.place, i.imported.invested, i.imported.n), is = wearing(i, i.place, i.invested, i.n);
      if (is === null || (!was && !is)) continue;
      if (was !== is) moved = true;
      for (const b of bonusesOn(ch, Object.assign({}, i, { place: 'worn', invested: true, n: 1 }), on)) if (b.state === 'on') {
        for (const k of b.to) { const x = { name: i.name, value: b.value }; if (was) at(k).file.push(x); if (is) at(k)[was ? 'kept' : 'put'].push(x); }
      }
    }
    // armor put on or off here takes the file's own bonus to AC with it, so what else gives one is weighed again
    const dressedNow = !!(ch.wear && !ch.wear.off && ch.wear.ac), suit = items.find((i) => i.armor && i.place === 'worn' && i.n > 0);
    if (dressedNow && stats.ac && stats.ac.kept.length) { moved = true; stats.ac.put.push(...stats.ac.kept); }
    if (!moved) return ch;
    const armorGives = (k) => (!suit ? 0 : k === 'ac' ? num(suit.armor.ac) + (on ? abpAt(ch.level).ac : !suit.investable || suit.invested ? num(suit.armor.potency) : 0) : k in SAVES && !on && (!suit.investable || suit.invested) ? num(suit.armor.resilient) : 0);
    const top = (list) => list.reduce((n, x) => Math.max(n, x.value), 0), low = (list) => list.reduce((n, x) => Math.min(n, x.value), 0), out = {};
    for (const [k, s] of Object.entries(stats)) {
      const gone = s.file.filter((x) => !s.kept.includes(x) && !s.kept.some((y) => y.name === x.name)), speed = /-speed$/.test(k);
      if (!s.put.length && !gone.length) continue;
      if (unsure.includes(k)) { notes.push(k + ': your PDF can be read two ways, so the app can\'t tell which item bonus is in it. Change it by hand.'); continue; }
      if (speed && gone.length) notes.push('Your file\'s Speed may have ' + gone.map((x) => x.name).join(' and ') + ' in it: the app can\'t tell, so it stays.');
      const has = speed ? top(s.kept) : k === 'ac' || k === 'perception' || k in SAVES ? num(f[k]) : num((f.skills || {})[k]);
      // the file's bonus came from something you took off: what is still on you gives what it gives
      const lost = !speed && has > 0 && top(gone) === has && top(s.kept) < has && armorGives(k) < has;
      const base = lost ? Math.max(top(s.kept), armorGives(k)) : has, value = Math.max(base, top(s.put)), gain = value - has + low(s.put);
      if (gain) out[k] = { value, gain, from: s.put.filter((x) => x.value === value && value > base).map((x) => x.name).slice(0, 1).concat(s.put.filter((x) => x.value < 0).map((x) => x.name)), lost: lost ? gone.filter((x) => x.value === has).map((x) => x.name) : [] };
    }
    if (!Object.keys(out).length && !notes.length) return ch;
    const sheet = Object.assign({}, ch.sheet, { skills: Object.assign({}, ch.sheet.skills), saves: Object.assign({}, ch.sheet.saves) }), itemBonuses = Object.assign({}, f, { skills: Object.assign({}, f.skills) }), loose = {};
    for (const [k, x] of Object.entries(out)) {
      if (/-speed$/.test(k)) {
        const type = k.replace(/-speed$/, ''), land = (sheet.speeds || []).find((s) => s.type === (type === 'all' ? 'land' : type));
        if (!land) { delete out[k]; notes.push('+' + x.gain + ' ft to a ' + type + ' Speed you don\'t have (' + x.from.join(', ') + ').'); continue; }
        x.was = land.value; x.now = land.value + x.gain;
        sheet.speeds = sheet.speeds.map((s) => (type === 'all' || s.type === type ? Object.assign({}, s, { value: s.value + x.gain }) : s));
      } else if (k === 'ac') { x.was = sheet.ac; sheet.ac = x.now = sheet.ac + x.gain; itemBonuses.ac = x.value; }
      else if (k in SAVES) { x.was = sheet.saves[k]; sheet.saves[k] = x.now = x.was + x.gain; itemBonuses[k] = x.value; }
      else if (k === 'perception') { x.was = num((sheet.perception || {}).mod); x.now = x.was + x.gain; sheet.perception = Object.assign({}, sheet.perception, { mod: x.now }); itemBonuses[k] = x.value; }
      else {
        itemBonuses.skills[k] = x.value;
        if (Number.isFinite(sheet.skills[k])) { x.was = sheet.skills[k]; sheet.skills[k] = x.now = x.was + x.gain; } else loose[k] = x.gain;       // untrained: no number on the sheet
      }
    }
    const worn = { stats: out, notes, loose, off: auto === false };
    return Object.assign({}, ch, { worn }, auto === false ? null : { sheet, itemBonuses });
  }

  return { outfit, bonusesOn, valueAt, abpAt, abpIn, abp, setAbp, factsOf, rankOf, RANKS, wordsOf, proficiency, setProficiency, weaponStrike, weaponWay, attack, flatDamage, armorClass, save, burden, armorFacts, readRunes, runedName, sameRunes, anyRunes, runeKey, runeFamily, runeFits, reforge, deadlier, dress, armorCheck, SAVES };
});
