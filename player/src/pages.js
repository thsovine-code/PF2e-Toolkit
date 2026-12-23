/* Bone Ledger player: what the Spells, Skills and Details tabs show, worked out from a character and its tracker. No screen in it.
 * Works in Node (require) and in the browser (window.BLPages). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/rules.js'), require('../../shared/src/spells.js'), require('./recalc.js'), require('./character.js'), require('./options.js'));
  else root.BLPages = factory(root.PF2ERules, root.PF2ESpells, root.BLRecalc, root.BLCharacter, root.BLOptions);
})(typeof self !== 'undefined' ? self : this, function (R, SP, RC, C, O) {
  const words = (t) => String(t || '').replace(/-/g, ' ').trim();
  const title = (t) => words(t).replace(/(^|\s)([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const isLore = (s) => /\blore$/.test(s);

  /* ---------- Skills ---------- */
  const ABILITY = { acrobatics: 'dex', arcana: 'int', athletics: 'str', crafting: 'int', deception: 'cha', diplomacy: 'cha', intimidation: 'cha', medicine: 'wis', nature: 'wis', occultism: 'int',
    performance: 'cha', religion: 'wis', society: 'int', stealth: 'dex', survival: 'wis', thievery: 'dex', perception: 'wis' };
  const RANKS = ['T', 'E', 'M', 'L'];
  const RANK_NAME = { U: 'Untrained', T: 'Trained', E: 'Expert', M: 'Master', L: 'Legendary' };

  /** The character with the ranks the player gave for skills whose file doesn't tell (a PDF prints totals only). What the file says is never changed. */
  function withRanks(ch, ranks) {
    const known = (ch && ch.skillRanks) || null, got = {};
    if (known) for (const k of Object.keys(ranks || {})) if (known[k] === null && RANKS.includes(ranks[k])) got[k] = ranks[k];
    return Object.keys(got).length ? Object.assign({}, ch, { skillRanks: Object.assign({}, known, got) }) : ch;
  }
  /** A rank given for a skill, or taken back ('' or null). Returns a new tracker. */
  function setRank(tracker, skill, rank) {
    const ranks = Object.assign({}, tracker.skillRanks);
    if (RANKS.includes(rank)) ranks[skill] = rank; else delete ranks[skill];
    return Object.assign({}, tracker, { skillRanks: ranks });
  }
  /**
   * Perception, the skills, then the Lores: [{ key, label, ability, rank ('U'..'L', null: trained, how far isn't known), pips (0 to 4), value, delta, mods, list,
   * target, assurance }]. value counts conditions, effects and worn armor's check penalty.
   */
  function skillRows(ch, tracker) {
    if (!ch || !ch.sheet) return [];
    const who = O.whoOf(ch, tracker), lores = new Set(Object.keys(ch.sheet.skills || {}).concat(Object.keys(ch.skillRanks || {})).filter(isLore));
    if (C.key(ch.className) === 'thaumaturge') lores.add('esoteric lore');
    return ['perception'].concat(C.SKILLS, [...lores].sort()).map((key) => {
      const base = C.skillBonus(ch, key);
      if (!Number.isFinite(base)) return null;
      const target = key === 'perception' ? R.perceptionTarget() : R.skillTarget(key), res = O.statWith(base, target, who, RC.armorCheck(ch, key, []));
      const rank = C.skillRank(ch, key);
      return { key, label: title(key), ability: isLore(key) ? 'int' : ABILITY[key] || '', rank, pips: rank ? 'UTEML'.indexOf(rank) : 1, value: res.value, delta: res.delta, mods: O.modLine(res.mods), list: res.mods,
        target, assurance: (ch.assurance && ch.assurance[key]) || null, lore: isLore(key) };
    }).filter(Boolean);
  }

  /* ---------- Spells ---------- */
  /** The character's spell lists: [{ key, ci, name, kind, tradition, dc, attack }]; dc and attack as they are now, null where the file has none. */
  function spellLists(ch, tracker) {
    const who = O.whoOf(ch, tracker), now = (n, target) => (Number.isFinite(n) ? O.statWith(n, target, who) : null);
    return ((ch && ch.sheet && ch.sheet.spellcasting) || []).map((en, ci) => ({ key: 'e:' + en.name, ci, name: en.name, kind: SP.kindOf(en), tradition: en.tradition || '',
      dc: now(en.dc, R.spellDcTarget()), attack: now(en.attack, R.spellAttackTarget()), count: (en.spells || []).length }));
  }
  const SHARED = [{ key: 'innate', label: 'Innate' }, { key: 'item', label: 'Staves & wands' }, { key: 'focus', label: 'Focus' }, { key: 'ritual', label: 'Rituals' }];
  /** The tabs: All, one for each list you cast from slots, then one for each other kind you have. hasItems: there is a staff or wand in the gear. */
  function spellTabs(lists, hasItems) {
    const own = lists.filter((l) => !SHARED.some((s) => s.key === l.kind)).map((l) => ({ key: l.key, label: l.name }));
    const kinds = SHARED.filter((s) => lists.some((l) => l.kind === s.key) || (s.key === 'item' && hasItems));
    return own.length + kinds.length ? [{ key: 'all', label: 'All' }].concat(own, kinds) : [];
  }
  /** Whether a spell fits a search (q: lower case): its name, a trait or its text. */
  const fits = (o, q) => !q || o.name.toLowerCase().includes(q) || (o.traits || []).some((t) => t.includes(q)) || String(o.text || '').toLowerCase().includes(q);
  const inTab = (list, tab) => tab === 'all' || tab === list.key || tab === list.kind;

  const ABOUT_CASTING = /\b(?:when(?:ever)?|if|each time|the first time|after|before) you (?:next )?(?:cast|sustain|refocus)|\byour spells\b|\bspell attack|\bspell DC|\bspell slots?\b|\bfocus (?:points?|pool)\b|\brefocus|\bcast a spell\b|next action is to cast/i;
  const isShape = (o) => (o.traits || []).some((t) => t === 'spellshape' || t === 'metamagic');
  /** What your feats and features do with spells: { shapes: [options you use with a spell], notes: [passives that say something about casting] }. */
  function spellFeats(ch) {
    if (!ch) return { shapes: [], notes: [] };
    const mine = (o) => !o.spell && !o.strike && !o.item && !o.core && !o.pet;
    return { shapes: ch.options.filter((o) => mine(o) && (isShape(o) || ABOUT_CASTING.test(o.text || ''))), notes: ch.passives.filter((o) => ABOUT_CASTING.test(o.text || '')) };
  }

  /* ---------- Details ---------- */
  const said = (v) => { const t = String(v === undefined || v === null ? '' : v).trim(); return /^(?:|not set|none|none selected|null|undefined)$/i.test(t) ? '' : t; };
  /** Who the character is, as far as the file tells: [{ label, value }]. source: ch.source, { json } or { pdf }. */
  function about(ch, source) {
    const j = source && source.json, b = (j && (j.build || j)) || {}, sh = ch.sheet || {}, key = said(ch.keyAbility);
    return [['Class', [ch.className, ch.level].filter(Boolean).join(' ')], ['Ancestry', ch.ancestry], ['Heritage', ch.heritage], ['Background', ch.background], ['Key attribute', key && title(key)], ['Size', title(sh.size)],
      ['Deity', b.deity], ['Gender', b.gender], ['Age', b.age]].map(([label, v]) => ({ label, value: said(v) })).filter((x) => x.value);
  }
  function attributes(ch) {
    const m = (ch.sheet && ch.sheet.abilityMods) || {};
    return [['str', 'Strength'], ['dex', 'Dexterity'], ['con', 'Constitution'], ['int', 'Intelligence'], ['wis', 'Wisdom'], ['cha', 'Charisma']]
      .map(([key, label]) => ({ key, short: title(key), label, value: Number.isFinite(m[key]) ? m[key] : null, main: C.key(ch.keyAbility || '').slice(0, 3) === key }));
  }
  /** Languages, senses, resistances and the like in words: [{ label, value }], only the ones there are. */
  function traitsOf(ch) {
    const sh = ch.sheet || {}, res = (r) => title(r.type) + (r.value ? ' ' + r.value : '') + (r.exceptions && r.exceptions.length ? ' (except ' + r.exceptions.map(words).join(', ') + ')' : '');
    return [['Languages', (sh.languages || []).filter(said).map(title)], ['Senses', ((sh.perception && sh.perception.senses) || []).filter(said).map(title)], ['Immunities', (sh.immunities || []).map(title)],
      ['Resistances', (sh.resistances || []).map(res)], ['Weaknesses', (sh.weaknesses || []).map(res)]].filter((x) => x[1].length).map(([label, v]) => ({ label, value: v.join(', ') }));
  }
  const PASSIVE_GROUPS = [
    { key: 'class', label: 'Class features', re: /class feature/i }, { key: 'classfeat', label: 'Class & archetype feats', re: /class feat|archetype/i },
    { key: 'ancestry', label: 'Ancestry & heritage', re: /ancestry|heritage/i }, { key: 'skill', label: 'Skill feats', re: /skill feat/i }, { key: 'other', label: 'General & other', re: /./ }];
  const passiveGroup = (o) => (PASSIVE_GROUPS.find((g) => g.re.test(o.source || '')) || PASSIVE_GROUPS[PASSIVE_GROUPS.length - 1]).key;
  /** The passives in their groups, those the search fits: [{ key, label, list }]. */
  function passives(ch, search) {
    const q = String(search || '').trim().toLowerCase(), fits = (o) => !q || [o.name, o.source, o.text].concat(o.traits || []).some((t) => String(t || '').toLowerCase().includes(q));
    return PASSIVE_GROUPS.map((g) => ({ key: g.key, label: g.label, list: ((ch && ch.passives) || []).filter((o) => passiveGroup(o) === g.key && fits(o)) })).filter((g) => g.list.length);
  }

  return { withRanks, setRank, skillRows, RANKS, RANK_NAME, spellLists, spellTabs, inTab, fits, spellFeats, isShape, about, attributes, traitsOf, passives };
});
