/* The reference data: what the rules say about things that come into the app by name only. data/reference/*.json holds it
 * (feats, features, heritages, gear, actions, hazards, conditions, traits, and the glossary of standard monster abilities),
 * made from Foundry pf2e files by
 * scripts/import-reference.js. The gear list gives a PC's weapons the traits a Pathbuilder JSON does not have, and all of
 * them, with the spell library, are what the rules lookup searches.
 * Works in Node (require) and in the browser (window.PF2EReference). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./search'), require('./spells'));
  else root.PF2EReference = factory(root.PF2ESearch, root.PF2ESpells);
})(typeof self !== 'undefined' ? self : this, function (Search, SP) {
  const exactKey = (name) => String(name || '').replace(/[\u2018\u2019]/g, "'").trim().toLowerCase();

  /** records (one parsed list) -> a library to look names up in. Of two with the same name the first counts, which is the
   *  remastered one. Anything that is not a record is left out. */
  function library(records) {
    const map = new Map();
    for (const r of Array.isArray(records) ? records : []) if (r && typeof r === 'object' && typeof r.name === 'string' && r.name && !map.has(exactKey(r.name))) map.set(exactKey(r.name), r);
    return map;
  }
  /* The name as it is, then without the notes in brackets after it: "Acid Flask (Greater)" is an item of its own, but
   * "Longsword (Main Hand)" is a longsword. */
  function find(lib, name) {
    if (!lib || !lib.size) return null;
    const key = exactKey(name);
    return lib.get(key) || lib.get(key.replace(/(\s*\([^()]*\))+\s*$/, '')) || null;
  }

  /* ---------- standard monster abilities and traits ---------- */

  /** The rules of the standard abilities a text points at ("(Standard ability: Grab - see ...)"), or '' when it points at
   *  none or the glossary (a library) has none of them. */
  function standardRules(glossary, text) {
    const out = [];
    for (const m of String(text || '').matchAll(/\(Standard ability: (.+?) - see /g)) { const r = find(glossary, m[1]); if (r && r.text && !out.includes(r.text)) out.push(r.text); }
    return out.join('\n\n');
  }
  /** A trait's name without its number or letter, to look it up: "deadly-d10" and "Deadly" are both "deadly". */
  const traitKey = (t) => String(t || '').toLowerCase().replace(/(?:-(?:\d*d?\d+|[a-z]))+$/, '').replace(/[^a-z0-9]/g, '');

  /* ---------- a PC's weapons ---------- */

  // Everyone has fists, and no book lists them as gear.
  const FIST = { name: 'Fist', kind: 'weapon', traits: ['agile', 'finesse', 'nonlethal', 'unarmed'] };
  /** What a strike's weapon is: { traits, ranged }, or null when the gear list has no such weapon. A combination weapon's
   *  two halves are told by the end of the name ("Axe Musket - Melee"). */
  function weaponOf(gear, name) {
    const half = /^(.*\S)\s+-\s+(melee|ranged)$/i.exec(String(name || '').trim());
    const base = half ? half[1] : name;
    const r = exactKey(base) === 'fist' ? FIST : find(gear, base);
    if (!r || r.kind !== 'weapon') return null;
    const melee = half && /melee/i.test(half[2]) && r.melee;
    return { traits: (melee ? melee.traits : r.traits) || [], ranged: !melee && Number(r.range) > 0 };
  }

  /* Deadly adds one die on a critical hit, two with a greater striking rune and three with a major one. The rune shows in a
   * PDF's strike name ("+2 Striking (Greater) Composite Longbow"), and in a JSON strike's dice (3 and 4). */
  function deadlyDice(strike, fromDice) {
    const rune = /\bstriking\s*\((greater|major)\)/i.exec(strike.name || '') || /\b(greater|major)\s+striking\b/i.exec(strike.name || '');
    if (rune) return rune[1].toLowerCase() === 'major' ? 3 : 2;
    const dice = fromDice ? /^(\d+)d/.exec(((strike.damage || [])[0] || {}).formula || '') : null;
    return dice ? Math.min(3, Math.max(1, Number(dice[1]) - 1)) : 1;
  }
  const withDeadly = (traits, n) => (n > 1 ? traits.map((t) => String(t).replace(/^deadly-d(\d+)$/, 'deadly-' + n + 'd$1')) : traits);

  /** A PC's strikes as the rules see them. fromJson: they came from a Pathbuilder JSON, which names its weapons without
   *  their traits, so those are added from the gear list. A PDF has them, and keeps its own. */
  function pcStrikes(gear, strikes, fromJson) {
    return (strikes || []).map((st) => {
      const weapon = fromJson ? weaponOf(gear, st.name) : null, own = st.traits || [];
      const traits = withDeadly(weapon ? Array.from(new Set(weapon.traits.concat(own))) : own, deadlyDice(st, fromJson));
      return Object.assign({}, st, { traits }, weapon ? { attackType: weapon.ranged ? 'ranged' : 'melee' } : null);
    });
  }

  /* ---------- hazards in encounters ---------- */

  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  /** What a saved encounter knows a hazard by. Its name and book make it, so it is the same after the lists are made again. */
  const hazardId = (r) => 'hazard:' + slug(r.name) + '~' + slug(r.source);
  const isHazardId = (id) => typeof id === 'string' && id.startsWith('hazard:');
  const hazardStealth = (r) => [Number.isFinite(r.stealth) ? (r.complex ? signed(r.stealth) + ' (DC ' + (r.stealth + 10) + ')' : 'DC ' + (r.stealth + 10)) : '', r.stealthText].filter(Boolean).join(' ');
  /** A hazard in the shape of a creature, so it can stand in an encounter and everything that works on one works on it: HP,
   *  strikes, saves, reactions, initiative (Stealth, for a complex one). What it has not got is left empty, and noHp marks
   *  one that cannot be broken: its 1 HP only says whether it is still working. */
  function hazardSheet(r) {
    const passive = (name, text) => (text ? [{ name, actionType: 'passive', actions: null, category: '', traits: [], text }] : []);
    return {
      id: hazardId(r), name: r.name, hazard: true, complex: !!r.complex, level: r.level || 0, rarity: r.rarity || 'common', size: '', traits: r.traits || [], source: r.source || '', remaster: !!r.remaster,
      languages: [], abilityMods: {}, perception: { mod: 0, senses: [] }, initiative: 'stealth', skills: r.complex && Number.isFinite(r.stealth) ? { stealth: r.stealth } : {}, stealth: hazardStealth(r),
      ac: Number.isFinite(r.ac) ? r.ac : null, acDetails: '', saves: r.saves || {}, hp: r.hp || 1, noHp: !r.hp, hpDetails: r.hp ? 'broken at ' + Math.floor(r.hp / 2) + (r.hpDetails ? '; ' + r.hpDetails : '') : '', hardness: r.hardness || 0,
      speeds: [], immunities: r.immunities || [], resistances: r.resistances || [], weaknesses: r.weaknesses || [],
      strikes: r.strikes || [], abilities: passive('Disable', r.disable).concat(passive('Routine', r.routine), r.abilities || [], passive('Reset', r.reset)), spellcasting: [], description: r.text || ''
    };
  }
  /** Stands in for a hazard in a saved encounter that the lists no longer have, so it is not lost. */
  const missingHazard = (id) => Object.assign(hazardSheet({ name: title(String(id).slice(7).split('~')[0]) || 'Hazard', text: 'This hazard is not in the app\'s hazard list any more.' }), { id });

  /* ---------- the rules lookup ---------- */

  // In the order their results come when they match equally well: what a GM looks up in the middle of a turn first.
  const KINDS = [
    { key: 'conditions', label: 'Conditions', one: 'condition' }, { key: 'actions', label: 'Actions', one: 'action' },
    { key: 'spells', label: 'Spells', one: 'spell' }, { key: 'feats', label: 'Feats', one: 'feat' }, { key: 'gear', label: 'Gear', one: 'item' }, { key: 'traits', label: 'Traits', one: 'trait' },
    { key: 'hazards', label: 'Hazards', one: 'hazard' }, { key: 'features', label: 'Features', one: 'feature' }, { key: 'heritages', label: 'Heritages', one: 'heritage' }
  ];
  /* Names the Remaster changed, so the old one still finds the new. */
  const OLD_NAMES = Object.assign({ 'flat-footed': 'off-guard', 'attack of opportunity': 'reactive strike' }, SP.RENAMED);
  const RENAMED_KINDS = new Set(['spells', 'conditions', 'actions']);
  const title = (s) => String(s || '').replace(/-/g, ' ').replace(/(^|[\s(])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const signed = (n) => (n >= 0 ? '+' + n : '\u2212' + Math.abs(n));
  /* An ability whose text is only a pointer to Foundry's own glossary, which the app does not have. */
  const isPointer = (r) => /^\(?Standard ability:[^\n]*\)?$/.test(String(r.text || '').trim());

  /** { conditions: [records], spells: [...], ... } -> what lookup searches: [{ id, kind, r, name, words }]. The words are
   *  its traits, kind, level and so on, so "fighter feat 4" and "martial sword" find things too. */
  function lookupIndex(lists) {
    const out = [];
    KINDS.forEach((k, order) => {
      (lists[k.key] || []).forEach((r, i) => {
        if (!r || typeof r.name !== 'string' || isPointer(r)) return;
        const level = k.key === 'spells' ? r.rank : r.level;
        out.push({
          id: k.key + ':' + i, kind: k.key, order, r, level: Number.isFinite(level) ? level : 0, name: Search.normalize(r.name), key: exactKey(r.name),
          words: Search.normalize([k.one, r.kind, r.category, r.group, r.ancestry, r.rarity, r.cantrip ? 'cantrip' : '', r.complex ? 'complex' : '', level === undefined ? '' : level].concat(r.traits || []).join(' ')).split(' ')
        });
      });
    });
    return out;
  }

  /** The entries a query finds, best first: the name itself, names that start with it, names with its words, then names and
   *  words together. An old name finds what it is called now. null when nothing is typed. */
  function lookup(index, query) {
    const tokens = Search.normalize(query).split(' ').filter(Boolean);
    if (!tokens.length) return null;
    const phrase = tokens.join(' '), renamed = new Map();
    if (phrase.length >= 4) for (const [old, now] of Object.entries(OLD_NAMES)) if (Search.normalize(old).startsWith(phrase)) renamed.set(now, old);
    const inWords = (words, t) => words.some((w) => (/^\d+$/.test(t) ? w === t : w.startsWith(t)));
    const hits = [];
    for (const e of index) {
      const old = RENAMED_KINDS.has(e.kind) && renamed.get(e.key);
      let tier = -1;
      if (e.name === phrase) tier = 0;
      else if (old) tier = Search.normalize(old) === phrase ? 1 : 2;
      else if (e.name.startsWith(phrase)) tier = 2;
      else {
        const names = e.name.split(' ');
        if (tokens.every((t) => inWords(names, t))) tier = 3;
        else if (tokens.every((t) => e.name.includes(t))) tier = 4;
        else if (tokens.every((t) => inWords(names, t) || inWords(e.words, t))) tier = 5;
      }
      if (tier >= 0) hits.push({ e, tier, was: old && tier > 0 ? old.replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase()) : '' });
    }
    // Names: the shortest is the closest. Found by its words: by level, as a list to choose from.
    hits.sort((a, b) => a.tier - b.tier || a.e.order - b.e.order || (a.tier === 5 ? a.e.level - b.e.level : a.e.name.length - b.e.name.length) || (a.e.name < b.e.name ? -1 : a.e.name > b.e.name ? 1 : 0));
    return hits.map((h) => ({ id: h.e.id, kind: h.e.kind, r: h.e.r, was: h.was }));
  }

  /* Text whose numbers grow with level, at a level: "(ceil(@actor.level/2))d8" at 5 reads "3d8". */
  const grows = (text) => /@actor\.level/.test(String(text || ''));
  const textAt = (text, level) => SP.atRank(String(text || '').replace(/@actor\.level/g, '@item.level'), level);

  const FEATURE_NAMES = { classfeature: 'Class feature', ancestryfeature: 'Ancestry feature', calling: 'Mythic calling', deityboon: 'Divine boon', curse: 'Curse' };
  const bulkText = (b) => (b === undefined ? '' : b < 1 ? 'L' : String(b));
  const defences = (list) => (list || []).map((d) => title(d.type).toLowerCase() + ' ' + d.value + (d.exceptions && d.exceptions.length ? ' (except ' + d.exceptions.map((x) => title(typeof x === 'string' ? x : x.label || '').toLowerCase()).join(', ') + ')' : '')).join(', ');
  const damageText = (list) => list.filter((d) => d && d.formula).map((d) => d.formula + (d.persistent ? ' persistent' : '') + (d.type ? ' ' + d.type : '')).join(' plus ');

  /** One line saying what a record is: "Class feat 4", "Cantrip", "Complex hazard 8". */
  function kindLine(kind, r) {
    const at = (name, n) => name + (Number.isFinite(n) ? ' ' + n : '');
    if (kind === 'spells') return r.cantrip ? 'Cantrip' : at((r.traits || []).includes('focus') ? 'Focus spell' : 'Spell', r.rank);
    if (kind === 'feats') return at(cap(r.category || '') + (r.category ? ' feat' : 'Feat'), r.level);
    if (kind === 'features') return at(FEATURE_NAMES[r.category] || 'Feature', r.level);
    if (kind === 'gear') return at(r.kind === 'equipment' || r.kind === 'backpack' ? 'Item' : r.kind === 'ammo' ? 'Ammunition' : cap(r.kind), r.level);
    if (kind === 'hazards') return at(r.complex ? 'Complex hazard' : 'Hazard', r.level);
    if (kind === 'heritages') return r.ancestry ? r.ancestry + ' heritage' : 'Versatile heritage';
    return kind === 'conditions' ? 'Condition' : kind === 'traits' ? 'Trait' : 'Action';
  }

  function factsOf(kind, r) {
    const facts = [], add = (label, value) => { if (value !== undefined && value !== null && value !== '') facts.push({ label, value: String(value) }); };
    if (kind === 'feats' || kind === 'features') add('Prerequisites', (r.prerequisites || []).join('; '));
    if (kind === 'gear') {
      add('Price', r.price); add('Bulk', bulkText(r.bulk)); add('Usage', r.usage);
      if (r.kind === 'weapon' || r.kind === 'armor') { add('Category', r.category); add('Group', r.group); }
      add('Damage', r.damage && damageText([r.damage])); add('Range', r.range && r.range + ' feet');
      if (r.melee) add('As a melee weapon', damageText([r.melee.damage]) + ', ' + [r.melee.group].concat(r.melee.traits || []).filter(Boolean).join(', '));
      add('AC bonus', r.ac && signed(r.ac)); add('Dex cap', r.dexCap === undefined ? '' : signed(r.dexCap));
      add('Check penalty', r.checkPenalty && signed(r.checkPenalty)); add('Speed penalty', r.speedPenalty && signed(r.speedPenalty) + ' feet');
      add('Hardness', r.hardness); add('HP', r.hp);
    }
    if (kind === 'spells') {
      for (const part of SP.facts(r).split(/(?<=\.)\s+(?=(?:Cast|Range|Area|Targets|Duration) )/)) { const m = /^(Cast|Range|Area|Targets|Duration) (.*?)\.?$/.exec(part); if (m) add(m[1], m[2]); }
      add('Save', r.save && (r.save.basic ? 'basic ' : '') + cap(r.save.statistic)); add('Damage', damageText(SP.damageAt(r, r.rank)));
    }
    if (kind === 'hazards') {
      // a complex hazard rolls Stealth for initiative; a simple one only has the DC to notice it
      add('Stealth', hazardStealth(r));
      add('AC', r.ac); add('Hardness', r.hardness); add('HP', r.hp && r.hp + ' (broken at ' + Math.floor(r.hp / 2) + ')' + (r.hpDetails ? ' ' + r.hpDetails : ''));
      add('Saves', Object.entries(r.saves || {}).map(([k, v]) => cap(k) + ' ' + signed(v)).join(', '));
      add('Immunities', (r.immunities || []).map((x) => x.replace(/-/g, ' ')).join(', ')); add('Weaknesses', defences(r.weaknesses)); add('Resistances', defences(r.resistances));
    }
    return facts;
  }

  /** A record as the lookup shows it: { name, line, action, traits, rarity, facts, sections: [{ title, action, traits, text }],
   *  atLevel, source, old }. Numbers that grow with level are worked out at the level given, and atLevel says so. */
  function details(kind, r, level) {
    const at = kind === 'spells' ? Math.max(1, r.rank || 1) : kind === 'gear' ? r.level || 1 : Math.max(1, Number(level) || 1);
    const parts = [{ text: r.text }];
    if (kind === 'hazards') {
      parts.push({ title: 'Disable', text: r.disable });
      for (const a of r.abilities || []) parts.push({ title: a.name, action: a, traits: a.traits, text: a.text });
      for (const s of r.strikes || []) parts.push({ title: s.name, traits: s.traits, text: (cap(s.attackType) || 'Strike') + ' ' + signed(s.bonus) + '. Damage ' + damageText(s.damage || []) + ' damage' + ((s.effects || []).length ? ' plus ' + s.effects.join(', ') : '') + '.' });
      parts.push({ title: 'Routine', text: r.routine }, { title: 'Reset', text: r.reset });
    }
    const sections = parts.filter((p) => p.text).map((p) => ({ title: p.title || '', action: p.action || null, traits: p.traits || [], text: textAt(p.text, at) }));
    return {
      name: r.name, line: kindLine(kind, r), action: r.actionType ? r : null, traits: r.traits || [], rarity: r.rarity || '', facts: factsOf(kind, r), sections,
      atLevel: kind !== 'spells' && parts.some((p) => grows(p.text)) ? at : 0, source: r.source || '', old: !!r.source && !r.remaster
    };
  }

  /** The conditions a text names, to read on from it. Rules text writes them with a capital ("Off-Guard"); a lower-case
   *  "hidden" or "broken" may be just a word. */
  function conditionsIn(sections, conditions, self) {
    const text = sections.map((s) => s.text).join('\n');
    return (conditions || []).filter((c) => c.name !== self && new RegExp('\\b' + c.name.replace(/[^A-Za-z-]/g, '.') + '\\b').test(text)).map((c) => c.name);
  }

  return { hazardId, isHazardId, hazardSheet, missingHazard, library, find, standardRules, traitKey, weaponOf, pcStrikes, KINDS, lookupIndex, lookup, kindLine, details, conditionsIn, textAt };
});
