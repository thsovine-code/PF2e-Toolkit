/* Converts Foundry VTT pf2e JSON (creatures, spells, and the reference data: feats, gear, hazards...) into the compact
 * formats the app uses. Node only. Used by the scripts/import-*.js scripts and the in-app folder import. */

const SIZE_NAMES = { tiny: 'Tiny', sm: 'Small', med: 'Medium', lg: 'Large', huge: 'Huge', grg: 'Gargantuan' };

function titleCase(s) {
  return String(s).replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function camelToWords(s) {
  return String(s).replace(/([a-z])([A-Z])/g, '$1 $2');
}

/* ---------- Description cleaning ---------- */

function cleanText(html) {
  if (!html) return '';
  let t = String(html);

  // Foundry inline rolls: [[/r 1d4 #rounds]]{1d4 rounds} reads "1d4 rounds", [[/r 1d4]] reads "1d4", [[/r 4d8[healing]]] "4d8 healing"
  t = t.replace(/\[\[\/\w+\s+((?:[^\[\]]|\[[^\[\]]*\])*)\]\](?:\{([^}]*)\})?/g, (_, roll, label) => label || roll.replace(/#.*$/, '').replace(/[{}]/g, '').replace(/\[([^\]]*)\]/g, ' $1').trim());
  // Action symbols are letters in a font of their own
  t = t.replace(/<span class="action-glyph">\s*(\w+)\s*<\/span>/gi, (_, g) => ({ 1: '\u25c6', 2: '\u25c6\u25c6', 3: '\u25c6\u25c6\u25c6', a: '\u25c6', d: '\u25c6\u25c6', t: '\u25c6\u25c6\u25c6', r: '(reaction)', f: '(free action)' }[g.toLowerCase()] || g));

  // Foundry inline tags
  t = t.replace(/@Localize\[([^\]]+)\]/g, (_, key) => {
    const last = key.split('.').pop();
    return '(Standard ability: ' + camelToWords(last) + ' - see the Monster Abilities glossary.)';
  });
  t = t.replace(/@UUID\[([^\]]+)\](?:\{([^}]*)\})?/g, (_, uuid, label) => label || uuid.split('.').pop());
  t = t.replace(/@Damage\[((?:[^\[\]]|\[[^\]]*\])*)\](?:\{([^}]*)\})?/g, (_, inner, label) => {
    if (label) return label;
    const main = inner.split('|')[0];
    return main
      .replace(/(\([^)]*\)|[^\s,\[\]]+)\[([^\]]*)\]/g, (m, formula, types) => formula + ' ' + types.replace(/,/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
  });
  t = t.replace(/@Check\[([^\]]+)\](?:\{([^}]*)\})?/g, (_, inner, label) => {
    if (label) return label;
    const parts = inner.split('|');
    const type = parts[0].replace(/^type:/, '');
    const dc = (parts.find((p) => p.startsWith('dc:')) || '').replace('dc:', '');
    const basic = parts.includes('basic');
    const name = titleCase(type);
    const numericDc = /^\d+$/.test(dc) ? 'DC ' + dc + ' ' : '';
    return numericDc + (basic ? 'basic ' : '') + name;
  });
  t = t.replace(/@Template\[([^\]]+)\]/g, (_, inner) => {
    const parts = inner.split('|');
    const shape = parts[0].replace(/^type:/, '');
    const dist = (parts.find((p) => p.startsWith('distance:')) || '').replace('distance:', '');
    return dist ? dist + '-foot ' + shape : shape;
  });
  t = t.replace(/@\w+\[[^\]]*\](?:\{([^}]*)\})?/g, (m, label) => label || '');

  // HTML to plain text
  t = t
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h\d|li|tr)>/gi, '\n')
    .replace(/<\/t[dh]>\s*(?=<t[dh])/gi, ' | ')                 // a table's cells, kept apart on their line
    .replace(/<li[^>]*>/gi, '\u2022 ')
    .replace(/<hr\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, '\u2014').replace(/&ndash;/g, '\u2013').replace(/&times;/g, '\u00d7');
  return t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- Spells ---------- */

const { damageAt, atRank } = require('./spells');
const { putSlots } = require('./spell-use');

const areaText = (a) => (a && a.value ? a.value + '-foot ' + a.type : '');
/* A spell's base damage and how it grows with rank, in the shape the spell library keeps. */
function spellNumbers(sys) {
  const damage = {}, h = sys.heightening;
  for (const [k, d] of Object.entries(sys.damage || {})) if (d && d.formula) damage[k] = Object.assign({ formula: d.formula, type: d.type || '' }, d.category === 'persistent' || d.type === 'bleed' ? { persistent: true } : null);
  let heighten = null;
  if (h && h.type === 'interval' && h.damage && Object.keys(h.damage).length) heighten = { type: 'interval', interval: h.interval || 1, damage: h.damage };
  else if (h && h.type === 'fixed' && h.levels) {
    const levels = {};
    for (const [l, v] of Object.entries(h.levels)) if (v && v.damage) levels[l] = { damage: v.damage };
    if (Object.keys(levels).length) heighten = { type: 'fixed', levels };
  }
  return { rank: sys.level && sys.level.value ? sys.level.value : 1, damage, heighten };
}
function spellDamage(spell, castRank) { return damageAt(spellNumbers(spell.system), castRank); }

/** A Foundry spell file -> a record of the spell library (see src/spells.js), or null for anything else. */
function normalizeSpell(raw) {
  if (!raw || raw.type !== 'spell' || !raw.name || !raw.system) return null;
  const sys = raw.system, traits = (sys.traits && sys.traits.value) || [], dur = sys.duration || {};
  const length = String(dur.value || '').trim();
  return Object.assign({ name: String(raw.name).trim(), cantrip: traits.includes('cantrip') }, spellNumbers(sys), {
    traits, time: String((sys.time && sys.time.value) || ''), range: String((sys.range && sys.range.value) || ''), area: areaText(sys.area),
    target: String((sys.target && sys.target.value) || ''),
    duration: dur.sustained && !/sustained/i.test(length) ? 'sustained' + (length ? ' up to ' + length : '') : length,
    save: sys.defense && sys.defense.save ? { statistic: sys.defense.save.statistic, basic: !!sys.defense.save.basic } : null,
    text: cleanText(sys.description && sys.description.value)
  });
}

/* ---------- Strikes and abilities (creatures and hazards) ---------- */

/* How far a strike reaches, as the traits the app reads. Newer files keep it apart from the traits ({ increment, max }). */
function rangeTraits(range) {
  if (range && range.increment) return ['range-increment-' + range.increment];
  return range && range.max ? ['range-' + range.max] : [];
}
/* Older files say melee or ranged. Newer ones do not, so it is told as a stat block is read: what has a range is ranged, and
 * so are bombs and what is reloaded. A thrown weapon is listed as the thrown attack, after its melee one if it has both;
 * finesse only matters in melee, so a thrown weapon with it is the melee attack. */
function isRangedStrike(item, strikes) {
  const sys = item.system, traits = (sys.traits && sys.traits.value) || [], has = (re) => traits.some((t) => re.test(t));
  if (sys.weaponType && sys.weaponType.value) return sys.weaponType.value === 'ranged';
  if (rangeTraits(sys.range).length || has(/^(?:range-|reload|volley|propulsive|bomb$)/)) return true;
  if (!has(/^thrown/)) return false;
  const twins = strikes.filter((x) => x.name === item.name);
  return twins.length > 1 ? twins[0] !== item : !has(/^finesse$/);
}
function strikesOf(items, slug) {
  return items.filter((i) => i.type === 'melee').map((i, idx, all) => {
    const sys = i.system;
    const damage = Object.values(sys.damageRolls || {}).map((d) => Object.assign({ formula: String(d.damage).replace(/\s+/g, ''), type: d.damageType || '' }, d.category === 'persistent' || d.damageType === 'bleed' ? { persistent: true } : null));
    return {
      id: 's' + idx,
      name: i.name,
      attackType: isRangedStrike(i, all) ? 'ranged' : 'melee',
      bonus: sys.bonus ? sys.bonus.value : 0,
      traits: Array.from(new Set(((sys.traits && sys.traits.value) || []).concat(rangeTraits(sys.range)))).sort(),
      damage,
      effects: ((sys.attackEffects && sys.attackEffects.value) || []).map((e) => titleCase(e.indexOf(slug + '-') === 0 ? e.slice(slug.length + 1) : e))
    };
  });
}

function abilitiesOf(items) {
  return items.filter((i) => i.type === 'action').map((i) => {
    const sys = i.system;
    return {
      name: i.name,
      actionType: sys.actionType ? sys.actionType.value : 'passive',
      actions: sys.actions ? sys.actions.value : null,
      category: sys.category || '',
      traits: (sys.traits && sys.traits.value) || [],
      text: cleanText(sys.description && sys.description.value)
    };
  });
}

/* ---------- Reference data: feats, features, heritages, gear, actions, hazards, conditions ---------- */

const REFERENCE_LISTS = ['feats', 'features', 'heritages', 'gear', 'actions', 'hazards', 'conditions', 'traits', 'glossary'];
const FEATURE_CATEGORIES = new Set(['classfeature', 'ancestryfeature', 'calling', 'deityboon', 'curse']);
const GEAR_TYPES = new Set(['weapon', 'armor', 'shield', 'equipment', 'consumable', 'ammo', 'treasure', 'backpack', 'kit']);
const COINS = ['pp', 'gp', 'sp', 'cp'];

/* A number worked out from how good someone is at a skill, in words: "(ternary(gte(@actor.skills.religion.rank,4),6,2))d6"
 * reads "2d6 (6d6 if legendary)". */
const RANK_WORDS = ['untrained', 'trained', 'expert', 'master', 'legendary'];
function rankWords(text) {
  const VAR = /@actor\.(?:system\.)?skills\.\w+\.rank/g;
  const words = (start) => {
    let end = -1;
    for (let i = start, depth = 0; i < text.length; i++) { if (text[i] === '(') depth++; else if (text[i] === ')' && !--depth) { end = i + 1; break; } }
    if (end < 0 || text[start - 1] === '*') return false;
    const die = (/^d\d+/.exec(text.slice(end)) || [''])[0], formula = text.slice(start, end).replace(VAR, '@item.level');
    const at = [1, 2, 3, 4].map((rank) => atRank(formula, rank));
    if (!at.every((v) => /^\d+$/.test(v))) return false;
    const steps = at.map((v, i) => (i && v !== at[i - 1] ? v + die + ' if ' + RANK_WORDS[i + 1] : '')).filter(Boolean);
    text = text.slice(0, start).replace(/\($/, (m) => (text[end] === ')' ? m : '')) + at[0] + die + (steps.length ? ' (' + steps.join(', ') + ')' : '') + text.slice(end + die.length);
    return true;
  };
  for (let n = 0; n < 20; n++) {
    const at = text.search(VAR), starts = [];
    if (at < 0) break;
    // the widest bracket around the variable that comes to a number (with the name of its function, if it has one)
    const from = Math.max(0, ...['\n', '. ', ': '].map((x) => text.lastIndexOf(x, at) + 1));
    for (const m of text.slice(from, at).matchAll(/[a-z]*\(/g)) starts.push(from + m.index);
    if (!starts.some(words)) break;
  }
  return text;
}
/* Rules text, with the few Foundry variables that mean nothing outside it put in words. @actor.level and @item.level stay:
 * they are numbers once it is known whose feat or item it is. */
function referenceText(html) {
  return rankWords(cleanText(html))
    .replace(/@(?:item|actor)\.flags\.[\w.]+/g, 'chosen-type')
    .replace(/@item\.system\.damage\.dice/g, 'the number of weapon damage dice')
    .replace(/@actor\.(?:system\.)?abilities\.(\w+)\.mod/g, (_, k) => titleCase(k) + ' modifier')
    .replace(/@actor\.(?:system\.)?skills\.(\w+)\.rank/g, (_, k) => titleCase(k) + ' rank');
}

/* Most fields are empty on most records, so an empty one is left out: it keeps thousands of records small. */
function compact(o) {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === '' || v === null || v === undefined || v === false || (Array.isArray(v) && !v.length)) delete o[k];
  }
  return o;
}

function priceText(price) {
  const v = (price && price.value) || {}, per = Number(price && price.per) || 1;
  const coins = COINS.filter((c) => Number(v[c]) > 0).map((c) => v[c] + ' ' + c).join(', ');
  return coins && per > 1 ? coins + ' for ' + per : coins;
}

function hazardRecord(raw, sys, common) {
  const attrs = sys.attributes || {}, det = sys.details || {}, saves = sys.saves || {}, items = raw.items || [];
  const hp = attrs.hasHealth === false ? 0 : (attrs.hp && attrs.hp.max) || 0;
  const save = (k) => (saves[k] && saves[k].value) || null;                  // 0 means the hazard has no such save
  return compact(Object.assign(common, {
    level: det.level ? det.level.value : 0, complex: !!det.isComplex,
    stealth: attrs.stealth ? attrs.stealth.value : null, stealthText: referenceText(attrs.stealth && attrs.stealth.details),
    ac: hp ? (attrs.ac && attrs.ac.value) || null : null, hp: hp || null, hpDetails: referenceText(attrs.hp && attrs.hp.details), hardness: (hp && attrs.hardness) || null,
    saves: hp ? compact({ fortitude: save('fortitude'), reflex: save('reflex'), will: save('will') }) : null,
    immunities: (attrs.immunities || []).map((x) => x.type),
    resistances: (attrs.resistances || []).map((x) => ({ type: x.type, value: x.value, exceptions: x.exceptions || [], doubleVs: x.doubleVs || [] })),
    weaknesses: (attrs.weaknesses || []).map((x) => ({ type: x.type, value: x.value, exceptions: x.exceptions || [], doubleVs: x.doubleVs || [] })),
    text: referenceText(det.description), disable: referenceText(det.disable), routine: referenceText(det.routine), reset: referenceText(det.reset),
    // (newer files do not say melee or ranged: for a hazard it is left open unless something in the strike tells)
    strikes: strikesOf(items, '').map((s, i) => (s.attackType === 'ranged' || s.traits.some((t) => /^(?:reach|finesse|agile|trip|grapple|shove|sweep|unarmed)/.test(t)) || items.filter((x) => x.type === 'melee')[i].system.weaponType ? s : Object.assign(s, { attackType: '' }))), abilities: abilitiesOf(items).map((a) => Object.assign(a, { text: referenceText(a.text) }))
  }));
}

/* The fundamental and property runes an item comes with ("Four-Tiger Blade": +2 striking, ghost touch), or null:
 * { potency, striking, resilient, reinforcing (1 the plain one, 2 greater...), property: [Foundry's names] }, only what it has. */
function runesOf(r) {
  const out = compact({ potency: (r && r.potency) || null, striking: (r && r.striking) || null, resilient: (r && r.resilient) || null, reinforcing: (r && r.reinforcing) || null, property: Array.isArray(r && r.property) ? r.property.filter(Boolean) : [] });
  return Object.keys(out).length ? out : null;
}
/* The item bonuses an item gives: [{ to: [Foundry's selectors: 'stealth', 'saving-throw', 'land-speed'...], value, when }]. value is a
 * number, or a formula on @actor.level. when: it doesn't always count (only to Climb, say); its text tells. to is 'choice' for one picked
 * as the item is got, and 'this-attack' or 'this-damage' for the weapon's own Strikes. */
function bonusesOf(rules) {
  const out = [];
  for (const r of rules || []) {
    if (!r || r.key !== 'FlatModifier' || r.type !== 'item' || r.value === undefined || r.value === null) continue;
    if (!Number.isFinite(Number(r.value)) && /@(?!actor\.level\b)/.test(String(r.value))) continue;      // it goes by something else of Foundry's: the text tells
    const to = [].concat(r.selector || []).map((x) => String(x).replace(/^\{item\|_?id\}-(attack|damage)$/, 'this-$1')).map((x) => (/[{}]/.test(x) ? 'choice' : x));
    if (to.length) out.push(compact({ to, value: Number.isFinite(Number(r.value)) ? Number(r.value) : String(r.value), when: !!(r.predicate && r.predicate.length) }));
  }
  return out;
}

/* The weapons a feat or feature makes its owner familiar with: [{ as: 'simple' | 'martial' | 'unarmed' (they count as those for proficiency),
 * when: Foundry's own conditions, max }]. A condition is a word ('item:trait:elf', 'item:base:longbow'), or { or }, { and }, { not }. Rules that
 * hang on something else (a noble house, say) or set a rank outright are left out: the text tells. */
function familiarOf(rules) {
  return (rules || []).filter((r) => r && r.key === 'MartialProficiency' && r.kind !== 'defense' && r.sameAs && r.value === undefined && !(r.predicate || []).length && (r.definition || []).length)
    .map((r) => compact({ as: r.sameAs, when: r.definition, max: r.maxRank || null }));
}

/* A price for several ("1 sp for 10" arrows) is a Bulk for as many: per. A container also has how much Bulk it holds, how much of
 * that doesn't count against you, and its own Bulk when it is carried rather than worn. */
function gearRecord(raw, sys, common) {
  const b = sys.bulk || {}, per = Number(sys.price && sys.price.per) || 1, box = raw.type === 'backpack';
  // a die too few is flat damage (an acid flask's 1, a blowgun's). A bomb splashes, burns on and has an item bonus of its own
  const bomb = raw.type === 'weapon' && sys.group === 'bomb', hurt = sys.damage || {}, lasting = bomb && hurt.persistent;
  const dmg = hurt.die || (raw.type === 'weapon' && hurt.dice && hurt.damageType) ? hurt : null, melee = sys.meleeUsage;
  const shoots = raw.type === 'weapon' && sys.ammo && sys.ammo.baseType, fits = raw.type === 'ammo' ? (sys.baseItem ? [sys.baseItem] : sys.craftableAs || []) : [];
  return compact(Object.assign(common, {
    kind: raw.type, level: (sys.level && sys.level.value) || null, price: priceText(sys.price), bulk: (sys.bulk && sys.bulk.value) || null,
    usage: String((sys.usage && sys.usage.value) || '').replace(/-/g, ' '), category: sys.category, group: sys.group,
    damage: dmg ? { formula: (dmg.dice || 1) + (dmg.die || ''), type: dmg.damageType || '' } : null, range: sys.range,
    // a combination weapon is two in one: the record is its ranged half, and this is its melee half
    melee: melee ? { damage: { formula: '1' + melee.damage.die, type: melee.damage.type || '' }, group: melee.group || '', traits: melee.traits || [] } : null,
    splash: (bomb && sys.splashDamage && sys.splashDamage.value) || null, attackBonus: (bomb && sys.bonus && sys.bonus.value) || null,
    persistent: lasting && lasting.number ? { formula: lasting.number + (lasting.faces ? 'd' + lasting.faces : ''), type: lasting.type || '' } : null,
    // what a weapon shoots, and what a piece of ammunition can be shot as: Foundry's names ('arrows', 'rounds-jezail')
    ammo: shoots || null, fits,
    // the plain weapon a named one is ("Four-Tiger Blade": longsword): proficiency goes by it
    base: raw.type === 'weapon' && sys.baseItem && sys.baseItem !== String(raw.name).toLowerCase().replace(/[^a-z0-9]+/g, '-') ? sys.baseItem : null,
    ac: sys.acBonus, dexCap: sys.dexCap, checkPenalty: sys.checkPenalty, speedPenalty: sys.speedPenalty,
    // the Strength modifier that takes an armor's check penalty off, and 5 feet of its Speed penalty
    strength: raw.type === 'armor' ? sys.strength : null, runes: runesOf(sys.runes), bonuses: bonusesOf(sys.rules),
    per: per > 1 ? per : null, holds: (box && b.capacity) || null, free: (box && b.ignored) || null, stowed: box && b.heldOrStowed !== b.value ? b.heldOrStowed : null,
    hardness: sys.hardness || null, hp: (sys.hp && sys.hp.max) || null, text: referenceText(sys.description && sys.description.value)
  }));
}

/** A Foundry file -> { list, record } for the reference data (list is one of REFERENCE_LISTS), or null when the app has no
 *  use for it: effects, macros, artwork, pregenerated characters, kingdoms and armies. */
function normalizeReference(raw) {
  if (!raw || typeof raw.name !== 'string' || !raw.name.trim() || !raw.system) return null;
  const sys = raw.system, t = sys.traits || {}, pub = sys.publication || (sys.details && sys.details.publication) || {};
  const common = { name: raw.name.trim(), traits: t.value || [], rarity: t.rarity === 'common' ? '' : t.rarity, source: pub.title || '', remaster: !!pub.remaster };
  if (raw.type === 'hazard') return { list: 'hazards', record: hazardRecord(raw, sys, common) };
  if (GEAR_TYPES.has(raw.type)) return { list: 'gear', record: gearRecord(raw, sys, common) };
  const text = referenceText(sys.description && sys.description.value);
  if (raw.type === 'condition') return { list: 'conditions', record: compact(Object.assign(common, { valued: !!(sys.value && sys.value.isValued), group: sys.group, text })) };
  if (raw.type === 'heritage') return { list: 'heritages', record: compact(Object.assign(common, { ancestry: sys.ancestry && sys.ancestry.name, text })) };
  if ((raw.type !== 'feat' && raw.type !== 'action') || sys.category === 'pfsboon') return null;
  const kind = sys.actionType ? sys.actionType.value : 'passive';
  const record = compact(Object.assign(common, {
    level: (sys.level && sys.level.value) || null, category: sys.category, actionType: kind === 'passive' ? '' : kind, actions: sys.actions && sys.actions.value,
    prerequisites: ((sys.prerequisites && sys.prerequisites.value) || []).map((p) => cleanText(p.value)), text, familiar: raw.type === 'feat' ? familiarOf(sys.rules) : []
  }));
  return { list: raw.type === 'action' ? 'actions' : FEATURE_CATEGORIES.has(sys.category) ? 'features' : 'feats', record };
}

/** Foundry's English texts (lang/en.json) -> { traits, glossary }: what each trait means, and the rules of the standard
 *  monster abilities, by the name a creature's "(Standard ability: ...)" note uses. */
function normalizeLanguage(en) {
  const words = (en && en.PF2E) || {}, glossary = (((words.NPC || {}).Abilities || {}).Glossary) || {}, traits = [];
  for (const [key, value] of Object.entries(words)) {
    const m = /^TraitDescription(\w+)$/.exec(key), text = m && typeof value === 'string' ? referenceText(value) : '';
    if (text) traits.push({ name: typeof words['Trait' + m[1]] === 'string' ? words['Trait' + m[1]] : camelToWords(m[1]), text });
  }
  return { traits, glossary: Object.entries(glossary).filter(([, v]) => typeof v === 'string').map(([k, v]) => ({ name: camelToWords(k), text: referenceText(v) })) };
}

/* ---------- Main normalizer ---------- */

function normalizeCreature(raw, slug) {
  const s = raw.system;
  const attrs = s.attributes || {};
  const level = s.details && s.details.level ? s.details.level.value : 0;
  const items = raw.items || [];

  const skills = {};
  for (const [name, v] of Object.entries(s.skills || {})) skills[name] = v.base !== undefined ? v.base : v.value;
  for (const it of items) if (it.type === 'lore') skills[(it.name || 'Lore').toLowerCase()] = it.system.mod ? it.system.mod.value : 0;

  const strikes = strikesOf(items, slug);
  const abilities = abilitiesOf(items);

  // Spellcasting
  const entries = items.filter((i) => i.type === 'spellcastingEntry').map((e) => ({
    id: e._id,
    name: e.name,
    tradition: e.system.tradition ? e.system.tradition.value : '',
    type: e.system.prepared ? e.system.prepared.value : '',
    dc: e.system.spelldc ? e.system.spelldc.dc : null,
    attack: e.system.spelldc ? e.system.spelldc.value : null,
    spells: []
  }));
  for (const sp of items.filter((i) => i.type === 'spell')) {
    const sys = sp.system;
    const loc = sys.location || {};
    const entry = entries.find((e) => e.id === loc.value) || entries[0];
    if (!entry) continue;
    const isCantrip = (sys.traits.value || []).includes('cantrip');
    const baseRank = sys.level ? sys.level.value : 1;
    const rank = loc.heightenedLevel || baseRank;
    entry.spells.push({
      name: sp.name,
      rank: isCantrip ? 0 : rank,
      cantrip: isCantrip,
      castRank: rank,
      uses: loc.uses ? loc.uses.max : null,
      traits: sys.traits.value || [],
      time: sys.time ? sys.time.value : '',
      range: sys.range ? sys.range.value : '',
      area: sys.area ? (sys.area.value + '-foot ' + sys.area.type) : '',
      save: sys.defense && sys.defense.save ? { statistic: sys.defense.save.statistic, basic: !!sys.defense.save.basic } : null,
      damage: spellDamage(sp, rank),
      text: cleanText(sys.description && sys.description.value)
    });
  }
  const slots = spellSlots(raw);
  for (const e of entries) {
    if (slots) putSlots(e, slots[e.name]);
    e.spells.sort((a, b) => b.rank - a.rank || a.name.localeCompare(b.name));
    delete e.id;
  }

  const speed = attrs.speed || {};
  const speeds = [{ type: 'land', value: speed.value }].concat((speed.otherSpeeds || []).map((o) => ({ type: o.type, value: o.value })));

  return {
    id: slug,
    name: raw.name,
    level,
    rarity: (s.traits && s.traits.rarity) || 'common',
    size: SIZE_NAMES[s.traits && s.traits.size && s.traits.size.value] || 'Medium',
    traits: (s.traits && s.traits.value) || [],
    source: s.details && s.details.publication ? s.details.publication.title : '',
    remaster: !!(s.details && s.details.publication && s.details.publication.remaster),
    languages: (s.details && s.details.languages && s.details.languages.value) || [],
    abilityMods: Object.fromEntries(Object.entries(s.abilities || {}).map(([k, v]) => [k, v.mod])),
    perception: { mod: s.perception ? s.perception.mod : 0, senses: ((s.perception && s.perception.senses) || []).map((x) => x.type + (x.acuity ? ' (' + x.acuity + ')' : '')) },
    initiative: s.initiative ? s.initiative.statistic : 'perception',
    skills,
    ac: attrs.ac ? attrs.ac.value : 10,
    acDetails: attrs.ac ? attrs.ac.details : '',
    saves: {
      fortitude: s.saves.fortitude.value,
      reflex: s.saves.reflex.value,
      will: s.saves.will.value
    },
    hp: attrs.hp ? attrs.hp.max : 1,
    hpDetails: attrs.hp ? attrs.hp.details : '',
    speeds,
    immunities: (attrs.immunities || []).map((x) => x.type),
    resistances: (attrs.resistances || []).map((x) => ({ type: x.type, value: x.value, exceptions: x.exceptions || [], doubleVs: x.doubleVs || [] })),
    weaknesses: (attrs.weaknesses || []).map((x) => ({ type: x.type, value: x.value, exceptions: x.exceptions || [], doubleVs: x.doubleVs || [] })),
    strikes,
    abilities,
    spellcasting: entries,
    description: cleanText(s.details && s.details.publicNotes)
  };
}

/** A creature's spell slots from its Foundry file: { entry name: { s: { rank: slots } (spontaneous), p: { "rank|spell": times }
 *  (prepared more than once) } }, or null when there is nothing to say. */
function spellSlots(raw) {
  const items = raw.items || [], out = {};
  for (const e of items) {
    const kind = e.type === 'spellcastingEntry' && e.system.prepared ? e.system.prepared.value : '', s = {}, p = {};
    if (kind !== 'spontaneous' && kind !== 'prepared') continue;
    for (const [key, slot] of Object.entries(e.system.slots || {})) {
      const rank = Number(key.replace('slot', ''));
      if (!(rank > 0) || !slot) continue;
      if (kind === 'spontaneous') { if (Number(slot.max) > 0) s[rank] = Number(slot.max); continue; }
      const times = {};
      for (const x of Object.values(slot.prepared || {})) if (x && x.id) times[x.id] = (times[x.id] || 0) + 1;
      for (const [id, n] of Object.entries(times)) { const sp = n > 1 && items.find((i) => i._id === id); if (sp) p[rank + '|' + sp.name] = n; }
    }
    if (Object.keys(s).length || Object.keys(p).length) out[e.name] = Object.assign({}, Object.keys(s).length ? { s } : null, Object.keys(p).length ? { p } : null);
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { spellSlots, normalizeCreature, normalizeSpell, normalizeReference, normalizeLanguage, cleanText, REFERENCE_LISTS };
