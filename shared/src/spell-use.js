/* Casting a spell: what it costs in actions, what changes with the number of actions spent on it, and what is left of the
 * day's spells (each prepared spell, the slots of a spontaneous caster's ranks, Focus Points). Works in Node (require) and in
 * the browser (window.PF2ESpellUse). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./spells'));
  else root.PF2ESpellUse = factory(root.PF2ESpells);
})(typeof self !== 'undefined' ? self : this, function (SP) {
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const ICON = '◆', glyph = (n) => ICON.repeat(n);

  /* ---------- action costs ---------- */

  /** A cast time as the card shows it: { text, acts }. acts: what can be spent on it, when there is a choice ([1, 2, 3]; 'r' is
   *  two rounds). Null when the time is not known. */
  function cost(time) {
    const t = String(time || '').trim().toLowerCase();
    if (!t) return null;
    if (/^[123]$/.test(t)) return { text: glyph(Number(t)), acts: [] };
    const m = /^([123]) (to|or) ([123])( rounds)?$/.exec(t);
    if (m) {
      const from = Number(m[1]), to = m[4] ? 3 : Number(m[3]), acts = [];
      for (let n = from; n <= to; n++) acts.push(n);
      return { text: glyph(from) + ' ' + m[2] + ' ' + (m[4] ? m[3] + ' rounds' : glyph(to)), acts: m[4] ? acts.concat('r') : acts };
    }
    return { text: t === 'reaction' ? 'Reaction' : /^free/.test(t) ? 'Free action' : String(time).trim(), acts: [] };
  }
  const actLabel = (n) => (n === 'r' ? '2 rounds' : glyph(n));
  const actName = (n) => (n === 'r' ? '2 rounds' : n === 1 ? '1 action' : n + ' actions');

  /* What each number of actions changes, for the spells where it changes the roll. s: how many times the spell is heightened
   * past its lowest rank (every: ranks for one step). Dice are written out because the library only has one version's.
   * d: damage; plus: added to healing; area; many: several targets; noSave: no save; heal: it heals, whatever its data says. */
  const dmg = (formula, type) => ({ formula, type });
  const burst = (n) => n + '-foot burst', cone = (n) => n + '-foot cone', around = (n) => n + '-foot emanation', line = (n) => n + '-foot line';
  const BY_ACTIONS = {
    'heal': { of: (s, rank) => ({ 1: {}, 2: { plus: 8 * rank }, 3: { area: around(30) } }) },
    'harm': { of: (s, rank) => ({ 1: {}, 2: { eight: 8 * rank }, 3: { area: around(30) } }) },
    'heal animal': { heal: true, of: (s, rank) => ({ 1: {}, 2: { plus: 8 * rank } }) },
    'heal companion': { heal: true, of: (s, rank) => ({ 1: {}, 2: { plus: 8 * rank } }) },
    'rebuke death': { heal: true, of: () => ({ 1: { area: '' }, 2: { many: true }, 3: { many: true } }) },
    'force barrage': {
      every: 2,
      of: (s) => Object.fromEntries([1, 2, 3].map((n) => {
        const k = n * (s + 1);
        return [n, { d: [dmg(k + 'd4+' + k, 'force')], note: (k === 1 ? '1 shard' : k + ' shards, here all at one target') + '. Each shard is 1d4+1.' }];
      }))
    },
    'blazing bolt': {
      of: (s) => {
        const two = [dmg(4 + 2 * s + 'd6', 'fire')], rays = (n) => n + ' rays at different targets: roll once for each.';
        return { 1: { d: [dmg(2 + s + 'd6', 'fire')], note: '1 ray.' }, 2: { d: two, note: rays(2) }, 3: { d: two, note: rays(3) } };
      }
    },
    'banishing touch': { every: 2, of: (s) => { const k = Math.min(3, s), more = { d: [dmg(2 + k + 'd6', 'bludgeoning')] }; return { 1: { d: [dmg(1 + k + 'd6', 'bludgeoning')] }, 2: more, 3: more }; } },
    'concordant choir': { of: (s) => { const d = [dmg(2 + 2 * s + 'd4', 'sonic')]; return { 1: { d: [dmg(1 + s + 'd4', 'sonic')], area: '' }, 2: { d, area: burst(10) }, 3: { d, area: around(30) } }; } },
    'disorienting flash': { of: (s) => { const d = [dmg(2 + s + 'd10', 'sonic')]; return { 1: { d: [dmg(1 + s + 'd10', 'sonic')], area: '5-foot square' }, 2: { d, area: burst(10) }, 3: { d, area: burst(20) } }; } },
    'elemental annihilation wave': { of: () => ({ 2: {}, 3: {}, r: { area: cone(60) } }) },
    'force rain': { of: (s) => ({ 1: { d: [dmg(4 + s + 'd6', 'force')], area: '5-foot square' }, 2: { d: [dmg(8 + 2 * s + 'd6', 'force')], area: burst(10) }, 3: { d: [dmg(String(20 + 5 * s), 'force')], area: burst(10), noSave: true } }) },
    "ibex's harvest": { of: (s) => ({ 1: { d: [], area: '' }, 2: { d: [], area: '' }, 3: { d: [dmg(2 + s + 'd8', 'mental')], area: '' } }) },
    'inner radiance torrent': { of: (s) => ({ 2: { area: line(60) }, 3: { area: line(120) }, r: { d: [dmg(8 + 4 * s + 'd4', 'force')], area: line(120) } }) },
    'kinetic ram': { of: () => ({ 1: {}, 2: {}, 3: { area: around(5) } }) },
    'metallic meteorite glyph': { of: () => ({ 2: {}, 3: { many: true }, r: { many: true } }) },
    'mutilate': { of: () => ({ 2: {}, 3: { area: burst(5) } }) },
    'plasma whirl': { every: 2, of: (s) => { const d = (n) => [dmg(n + 'd6', 'electricity'), dmg(n + 'd6', 'fire')]; return { 1: { d: d(2 + s), area: cone(15) }, 2: { d: d(5 + 2 * s), area: cone(30) }, 3: { d: d(5 + 2 * s), area: cone(60) } }; } },
    'psychic outburst': { of: (s) => { const d = [dmg(6 + s + 'd10', 'mental')]; return { 2: { d }, 3: { d }, r: { d: [dmg(8 + s + 'd10', 'mental')], area: around(40) } }; } },
    'qi blast': { of: (s) => ({ 1: { d: [dmg(2 + s + 'd6', 'force')], area: cone(15) }, 2: { d: [dmg(3 + 2 * s + 'd6', 'force')], area: cone(30) }, 3: { d: [dmg(4 + 2 * s + 'd6', 'force')], area: cone(60) } }) },
    'rip the spirit': { of: (s) => ({ 1: { d: [dmg(5 + s + 'd6', 'void')] }, 2: { d: [dmg(10 + 2 * s + 'd6', 'void')] }, 3: { d: [dmg(5 + s + 'd6', 'void')], area: around(30) } }) },
    'soul cutter': { of: (s) => { const more = { d: [dmg(6 + 2 * s + 'd6', 'spirit')] }; return { 1: { d: [dmg(3 + s + 'd6', 'spirit')] }, 2: more, 3: more }; } },
    'splinter volley': { of: () => ({ 2: {}, 3: { note: 'At two different targets: roll once for each.' } }) },
    'vampiric revelry': { of: () => ({ 2: { area: around(20) }, 3: { area: around(20) }, r: { area: around(30) } }) },
    'weapon tide': { every: 2, of: (s) => ({ 2: {}, 3: {}, r: { d: [dmg(6 + 4 * s + 'd6', 'untyped')], area: cone(60) } }) },
    "wronged monk's wrath": { every: 2, of: (s) => { const d = (n) => [dmg(n + 'd6', 'force'), dmg(n + 'd12', 'electricity')]; return { 1: { d: d(2 + s), area: around(5) }, 2: { d: d(3 + 2 * s), area: around(10) }, 3: { d: d(4 + 2 * s), area: around(20) } }; } }
  };

  /* The spell's own words for one number of actions: the paragraph that starts with that many action icons, or "Two Rounds". */
  function noteFor(text, n) {
    const re = n === 'r' ? /^\s*Two Rounds\s+/i : new RegExp('^\\s*' + ICON + '{' + n + '}(?!' + ICON + ')\\s*(?:\\([^)]*\\)\\s*)?');
    const at = String(text || '').split(/\n+/).find((p) => re.test(p));
    return at ? at.replace(re, '').trim() : '';
  }

  /** A spell as it is when cast with n actions (one of its cost's acts): the same record with that version's damage, area and
   *  save. A spell whose time leaves no choice comes back as it is. lib: the spell library, for older names and for words. */
  function version(lib, sp, n) {
    const c = cost(sp.time);
    if (!c || !c.acts.length) return sp;
    const at = c.acts.includes(n) ? n : c.acts.includes(2) ? 2 : c.acts[0], r = SP.find(lib, sp.name), rule = BY_ACTIONS[SP.nameKey(r ? r.name : sp.name)];
    const from = (r && r.rank) || 1, rank = Math.max(from, Number(sp.castRank) || Number(sp.rank) || from);
    const v = (rule && rule.of(Math.floor((rank - from) / (rule.every || 1)), rank)[at]) || {}, low = (rule && rule.of(0, from)[at]) || {};
    const out = Object.assign({}, sp, { acts: c.acts, act: at, note: v.note || noteFor(sp.text, at) || (r ? noteFor(SP.atRank(r.text, rank), at) : '') });
    // The words give the numbers at the lowest rank; they should say what the buttons roll.
    if (!v.note && v.d && low.d) v.d.forEach((d, i) => { out.note = out.note.replace(low.d[i].formula + ' ' + d.type, d.formula + ' ' + d.type); });
    if (v.plus || v.eight) out.note = out.note.replace(/\b8\b/, String(v.plus || v.eight));
    if (v.d) out.damage = v.d;
    if (v.area !== undefined) out.area = v.area;
    if (v.plus) out.plus = v.plus;
    if (v.many) out.many = true;
    if (v.noSave) out.save = null;
    if (rule && rule.heal) out.heal = true;
    return out;
  }

  /* ---------- what is left of the day's spells ---------- */

  const SLOTS_GUESS = 3, MOST = 10;
  const counts = (raw, least) => Object.fromEntries(Object.entries(isObject(raw) ? raw : {}).filter(([k, v]) => k && k.length <= 300 && k !== '__proto__' && Number.isInteger(v) && v >= least && v <= 20).slice(0, 400));
  /** What is saved with a creature in an encounter or a PC: { used: how many are spent, max: counts set by hand }, by key. */
  function state(raw) { return { used: counts(raw && raw.used, 1), max: counts(raw && raw.max, 0) }; }

  /** A creature's spellcasting with what is spent put on it. Each spell gets use: { key, max, used, each } (each: it is crossed
   *  out on its own; otherwise it draws on a pool), or none when it can be cast at will. An entry's pools are
   *  [{ key, kind: 'slots' | 'focus', rank, max, used, guess }]. Keys are names, so they outlast a new import. */
  function track(spellcasting, raw) {
    const s = state(raw), seen = new Map(), list = spellcasting || [];
    const nth = (k) => { const n = (seen.get(k) || 0) + 1; seen.set(k, n); return n > 1 ? k + '#' + n : k; };
    const set = (key) => s.max[key] !== undefined;
    const pool = (key, max, more) => { const top = set(key) ? s.max[key] : max; return Object.assign({ key, max: top, used: Math.min(top, s.used[key] || 0) }, more); };
    const casts = (sp) => !sp.cantrip && Number(sp.rank) > 0 && !/\((?:at will|constant)\)/i.test(sp.name);
    // one pool for every focus entry: a point for each focus spell, three at most, unless the sheet says how many
    const focus = list.filter((en) => SP.kindOf(en) === 'focus');
    const said = focus.map((en) => Number(en.points) || Number((/\((\d+) points?\)/.exec(en.name) || [])[1]) || 0).find((n) => n > 0);
    const points = focus.length ? pool('focus', said || Math.min(3, focus.reduce((n, en) => n + (en.spells || []).filter(casts).length, 0)), { kind: 'focus' }) : null;
    return list.map((en) => {
      const kind = SP.kindOf(en), own = nth('e:' + en.name), spells = en.spells || [];
      const using = (pools, of) => Object.assign({}, en, { pools, spells: spells.map((sp) => (casts(sp) ? Object.assign({}, sp, { use: of(sp) }) : sp)) });
      if (kind === 'ritual' || kind === 'other') return Object.assign({}, en, { pools: [] });
      if (kind === 'focus') return using(points.max || set('focus') ? [points] : [], () => points);
      if (kind === 'spontaneous') {
        const slots = isObject(en.slots) ? en.slots : {}, ranks = [...new Set(spells.filter(casts).map((sp) => Number(sp.rank)))];
        const pools = ranks.map((rank) => { const key = own + '|' + rank, known = Number(slots[rank]); return pool(key, known || SLOTS_GUESS, { kind: 'slots', rank, guess: !known && !set(key) }); });
        return using(pools, (sp) => pools.find((p) => p.rank === Number(sp.rank)));
      }
      return using([], (sp) => pool(nth(own + '|' + sp.rank + '|' + SP.nameKey(sp.name)), Number(sp.uses) || Number(sp.count) || 1, { each: true }));
    });
  }
  /** The saved state with one more (by 1) or one fewer (by -1) of something spent. */
  function spend(raw, use, by) {
    const s = state(raw), n = Math.max(0, Math.min(use.max, use.used + by));
    if (n) s.used[use.key] = n; else delete s.used[use.key];
    return s;
  }
  /** The saved state with a pool made larger or smaller. */
  function resize(raw, use, by) {
    const s = state(raw), n = Math.max(0, Math.min(use.kind === 'focus' ? 3 : MOST, use.max + by));
    s.max[use.key] = n;
    if (s.used[use.key] > n) { if (n) s.used[use.key] = n; else delete s.used[use.key]; }
    return s;
  }
  /** A night's rest: nothing is spent. The counts set by hand stay. */
  const rest = (raw) => ({ used: {}, max: state(raw).max });
  const anySpent = (raw) => Object.keys(state(raw).used).length > 0;

  /* ---------- creatures' slots ----------
   * Creatures imported before slots were kept have none. data/reference/spell-slots.json (npm run import-spell-slots) has them
   * by name and book: [[name, source, { entry name: { s: { rank: slots }, p: { "rank|spell": times prepared } } }]]. */
  function putSlots(en, rec) {
    if (!rec) return;
    if (rec.s && !en.slots) en.slots = rec.s;
    if (rec.p) for (const sp of en.spells || []) { const n = rec.p[sp.rank + '|' + sp.name]; if (n > 1 && !sp.count) sp.count = n; }
  }
  function fillSlots(creatures, records) {
    const key = (name, source) => (name + '~' + (source || '')).toLowerCase();
    const at = new Map((Array.isArray(records) ? records : []).filter((r) => Array.isArray(r) && isObject(r[2])).map((r) => [key(r[0], r[1]), r[2]]));
    if (!at.size) return;
    for (const c of creatures || []) {
      const has = (c.spellcasting || []).length ? at.get(key(c.name, c.source)) : null;
      if (has) for (const en of c.spellcasting) putSlots(en, has[en.name]);
    }
  }

  return { cost, actLabel, actName, version, state, track, spend, resize, rest, anySpent, fillSlots, putSlots };
});
