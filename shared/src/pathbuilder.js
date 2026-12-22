/* Pathbuilder 2e characters -> the app's creature record, so a PC can be shown on a stat block.
 * Works in Node (require) and in the browser (window.PF2EPathbuilder).
 *
 * Pathbuilder's "Export JSON" gives { success, build: { ... } }. Its totals (AC, attack bonuses, damage bonuses) are
 * already worked out, so those are used as they are; saves, skills, perception and HP are worked out here from the
 * proficiency ranks, ability scores and item bonuses it gives. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EPathbuilder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SKILL_ABILITY = {
    acrobatics: 'dex', arcana: 'int', athletics: 'str', crafting: 'int', deception: 'cha', diplomacy: 'cha',
    intimidation: 'cha', medicine: 'wis', nature: 'wis', occultism: 'int', performance: 'cha', religion: 'wis',
    society: 'int', stealth: 'dex', survival: 'wis', thievery: 'dex'
  };
  const TRADITIONS = ['arcane', 'divine', 'occult', 'primal'];
  const DAMAGE_TYPE = { S: 'slashing', B: 'bludgeoning', P: 'piercing' };
  /* A damage type as the rules know it, from a letter in either case and with a stray comma ("b," on a custom weapon). */
  function damageType(t) { const s = String(t || '').trim().replace(/[,;.]+$/, ''); return DAMAGE_TYPE[s.toUpperCase()] || s.toLowerCase(); }
  const RANGED = /(bow\b|sling|blowgun|dart|shuriken|pistol|musket|rifle|arquebus|blunderbuss|atlatl|cannon)/i;   // "Longbow", "Hand Crossbow"...
  const isRanged = (name) => RANGED.test(name) && !/staff/i.test(name);                                          // ...but not a "Bow Staff\"
  const SENSES = /^(low-light vision|darkvision|greater darkvision|scent|tremorsense|echolocation|wavesense|lifesense)$/i;

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = (v, d = 0) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : d);
  const slug = (s) => String(s == null ? '' : s).toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const abilityMod = (score) => Math.floor((num(score, 10) - 10) / 2);
  /* Proficiency: Pathbuilder gives 0, 2, 4, 6, 8 for untrained to legendary. Untrained adds no level. */
  const prof = (rank, level) => (num(rank) > 0 ? level + num(rank) : 0);
  function itemBonus(mods, name) {
    if (!isObj(mods)) return 0;
    const key = Object.keys(mods).find((k) => k.toLowerCase() === String(name).toLowerCase());
    return key && isObj(mods[key]) ? Object.values(mods[key]).reduce((s, v) => s + num(v), 0) : 0;
  }
  const uniq = (list) => Array.from(new Set(list));

  /* A file can hold one character, a list of them, or { builds: [...] }. Returns the build objects it finds. */
  function findBuilds(json) {
    const out = [];
    const take = (v) => {
      if (Array.isArray(v)) v.forEach(take);
      else if (isObj(v) && isObj(v.build)) out.push(v.build);
      else if (isObj(v) && Array.isArray(v.builds)) v.builds.forEach(take);
      else if (isObj(v) && typeof v.name === 'string' && isObj(v.abilities)) out.push(v);
    };
    take(json);
    return out;
  }

  function strikeFor(w) {
    const dieCount = /^major/i.test(w.str || '') ? 4 : /^greater/i.test(w.str || '') ? 3 : /striking/i.test(w.str || '') ? 2 : 1;
    const bonus = num(w.damageBonus);
    const formula = dieCount + (/^d\d+$/.test(w.die || '') ? w.die : 'd4') + (bonus ? (bonus > 0 ? '+' : '') + bonus : '');
    const damage = [{ formula, type: damageType(w.damageType) || 'bludgeoning' }];
    for (const extra of Array.isArray(w.extraDamage) ? w.extraDamage : []) {
      const m = /^(\d+d\d+(?:[+-]\d+)?)\s+(.+)$/.exec(String(extra).trim());
      if (m) damage.push({ formula: m[1], type: m[2].toLowerCase() });
    }
    const traits = (Array.isArray(w.runes) ? w.runes : []).map(slug).filter(Boolean);
    if (w.mat) traits.push(slug(w.mat));
    return {
      name: String(w.name || 'Strike'), attackType: isRanged(w.name || '') ? 'ranged' : 'melee',
      bonus: num(w.attack), traits, damage, effects: []
    };
  }

  const JSON_NOTE = 'Imported from Pathbuilder 2e. Totals come from the export';   // how a sheet from a JSON is told from a PDF's

  function listText(heading, items) { return items.length ? heading + ': ' + items.join(', ') + '.' : ''; }

  /* lookupSpell(name) may return the full spell (text, range, damage...) from the creature data, when it knows it. */
  function spellcastingFor(build, level, lookupSpell) {
    const out = [];
    const known = (name, rank, cantrip, uses) => {
      const found = typeof lookupSpell === 'function' ? lookupSpell(name) : null;
      const base = found && isObj(found) ? JSON.parse(JSON.stringify(found)) : {};
      return Object.assign({ traits: [], time: '', range: '', area: '', save: null, damage: [], text: '' }, base, {
        name, rank, cantrip, castRank: cantrip ? Math.max(1, Math.ceil(level / 2)) : rank, uses: uses || null
      });
    };
    let firstCaster = null;
    for (const c of Array.isArray(build.spellCasters) ? build.spellCasters : []) {
      const perDay = Array.isArray(c.perDay) ? c.perDay : [];
      const spells = [];
      for (const band of Array.isArray(c.spells) ? c.spells : []) {
        const rank = num(band.spellLevel);
        for (const name of Array.isArray(band.list) ? band.list : []) {
          spells.push(known(String(name), rank, rank === 0, c.innate && rank > 0 ? num(perDay[rank]) || null : null));
        }
      }
      if (!spells.length) continue;
      const ability = abilityMod((build.abilities || {})[c.ability] != null ? build.abilities[c.ability] : 10);
      const trained = num(c.proficiency) > 0;
      const dc = trained ? 10 + ability + prof(c.proficiency, level) : null;     // a staff or item has no DC of the character's own
      const tradition = TRADITIONS.includes(c.magicTradition) ? c.magicTradition : '';
      if (!firstCaster && trained) firstCaster = { ability, rank: num(c.proficiency), tradition };
      const slots = {};
      if (!c.innate && c.spellcastingType === 'spontaneous') perDay.forEach((n, rank) => { if (rank > 0 && num(n) > 0) slots[rank] = num(n); });
      out.push({
        name: String(c.name || 'Spells'), tradition,
        type: c.innate ? 'innate' : String(c.spellcastingType || 'prepared'), dc, attack: dc === null ? null : dc - 10, spells, ...(Object.keys(slots).length ? { slots } : null)
      });
    }
    // focus spells: { Tradition: { Ability: { focusCantrips: [], focusSpells: [] } } }
    const focusSpells = [];
    for (const [trad, byAbility] of Object.entries(isObj(build.focus) ? build.focus : {})) {
      for (const f of Object.values(isObj(byAbility) ? byAbility : {})) {
        if (!isObj(f)) continue;
        for (const n of Array.isArray(f.focusCantrips) ? f.focusCantrips : []) focusSpells.push({ trad, name: n, cantrip: true });
        for (const n of Array.isArray(f.focusSpells) ? f.focusSpells : []) focusSpells.push({ trad, name: n, cantrip: false });
      }
    }
    if (focusSpells.length) {
      const src = firstCaster || { ability: abilityMod((build.abilities || {}).cha), rank: 2 };
      const dc = 10 + src.ability + level + src.rank;
      const named = String(focusSpells[0].trad).toLowerCase();
      const trad = TRADITIONS.includes(named) ? named : (firstCaster && firstCaster.tradition) || '';
      out.push({
        name: 'Focus Spells', tradition: trad, type: 'focus', dc, attack: dc - 10, ...(num(build.focusPoints) > 0 ? { points: Math.min(3, num(build.focusPoints)) } : null),
        spells: focusSpells.map((f) => known(String(f.name), f.cantrip ? 0 : Math.max(1, Math.ceil(level / 2)), f.cantrip, null))
      });
    }
    return out;
  }

  /* One build -> { name, level, sheet, stats } or { error }. */
  function convertBuild(build, options) {
    const opts = options || {};
    if (!isObj(build) || typeof build.name !== 'string' || !build.name.trim() || !isObj(build.abilities)) {
      return { error: 'This does not look like a Pathbuilder 2e character.' };
    }
    const level = Math.max(1, Math.min(20, Math.floor(num(build.level, 1))));
    const ab = build.abilities;
    const mods = { str: abilityMod(ab.str), dex: abilityMod(ab.dex), con: abilityMod(ab.con), int: abilityMod(ab.int), wis: abilityMod(ab.wis), cha: abilityMod(ab.cha) };
    const pr = isObj(build.proficiencies) ? build.proficiencies : {};
    const bonuses = isObj(build.mods) ? build.mods : {};
    const attrs = isObj(build.attributes) ? build.attributes : {};

    const hp = Math.max(1, num(attrs.ancestryhp) + (num(attrs.classhp) + mods.con + num(attrs.bonushpPerLevel)) * level + num(attrs.bonushp));
    const perception = mods.wis + prof(pr.perception, level) + itemBonus(bonuses, 'Perception');
    const saves = {
      fortitude: mods.con + prof(pr.fortitude, level) + itemBonus(bonuses, 'Fortitude'),
      reflex: mods.dex + prof(pr.reflex, level) + itemBonus(bonuses, 'Reflex'),
      will: mods.wis + prof(pr.will, level) + itemBonus(bonuses, 'Will')
    };
    const skills = {};
    for (const [skill, key] of Object.entries(SKILL_ABILITY)) {
      if (num(pr[skill]) > 0) skills[skill] = mods[key] + prof(pr[skill], level) + itemBonus(bonuses, skill);
    }
    for (const lore of Array.isArray(build.lores) ? build.lores : []) {
      if (!Array.isArray(lore) || !lore[0]) continue;
      const name = /lore$/i.test(String(lore[0]).trim()) ? String(lore[0]).trim() : String(lore[0]).trim() + ' Lore';
      skills[name.toLowerCase()] = mods.int + prof(lore[1], level);
    }
    const ac = isObj(build.acTotal) && Number.isFinite(Number(build.acTotal.acTotal)) ? Number(build.acTotal.acTotal) : 10 + mods.dex;

    // resistances: the highest of each type counts (they do not add together)
    const resist = new Map();
    for (const r of Array.isArray(build.resistances) ? build.resistances : []) {
      const m = /^(.*?)\s+(\d+)\s*(?:\((.*)\))?$/.exec(String(r).trim());
      if (!m) continue;
      const type = slug(m[1]);
      if (type && (!resist.has(type) || resist.get(type).value < Number(m[2]))) resist.set(type, { type, value: Number(m[2]), exceptions: m[3] ? [slug(m[3].replace(/^except\s+/i, ''))] : [], doubleVs: [] });
    }
    const resistances = Array.from(resist.values());

    const specials = uniq((Array.isArray(build.specials) ? build.specials : []).map(String).filter(Boolean));
    const senses = uniq(specials.filter((s) => SENSES.test(s)).map(slug));
    const speed = num(attrs.speed, 25) + num(attrs.speedBonus);

    const classDc = 10 + mods[String(build.keyability || 'str').toLowerCase()] + prof(pr.classDC, level);
    const abilities = [{
      name: 'Class DC', actionType: 'passive', actions: null, category: 'offensive', traits: [],
      text: 'DC ' + classDc + ' (' + String(build.class || 'class') + ', key ability ' + String(build.keyability || 'str').toUpperCase() + ').'
    }];

    // feats grouped by kind, then class features, then gear: a readable summary where a monster would have lore text
    const featGroups = new Map();
    for (const f of Array.isArray(build.feats) ? build.feats : []) {
      if (!Array.isArray(f) || !f[0]) continue;
      const kind = String(f[2] || 'Feat').replace(/\s+Feat$/i, '') + ' feats';
      if (!featGroups.has(kind)) featGroups.set(kind, []);
      featGroups.get(kind).push(String(f[0]) + (f[1] ? ' (' + f[1] + ')' : '') + '');
    }
    const gear = (Array.isArray(build.equipment) ? build.equipment : []).filter((e) => Array.isArray(e) && e[0]).map((e) => String(e[0]) + (num(e[1]) > 1 ? ' x' + num(e[1]) : ''));
    const money = isObj(build.money) ? build.money : {};
    const coins = ['pp', 'gp', 'sp', 'cp'].filter((k) => num(money[k]) > 0).map((k) => num(money[k]) + ' ' + k).join(', ');
    const description = [
      [build.class && build.class + ' ' + level, [build.ancestry, build.heritage && build.heritage !== build.ancestry ? '(' + build.heritage + ')' : ''].filter(Boolean).join(' '), build.background && build.background + ' background'].filter(Boolean).join(', ') + '.',
      Array.isArray(build.languages) && build.languages.length ? 'Languages: ' + build.languages.join(', ') + '.' : '',
      ...Array.from(featGroups.entries()).map(([k, v]) => listText(k.charAt(0).toUpperCase() + k.slice(1), v)),
      listText('Class and ancestry features', specials),
      listText('Gear', gear),
      coins ? 'Money: ' + coins + '.' : '',
      JSON_NOTE + '; HP is worked out from ancestry, class and Constitution, so check it against your sheet.'
    ].filter(Boolean).join('\n\n');

    const ancestry = slug(build.ancestry);
    const traits = uniq([ancestry, slug(build.heritage)].filter(Boolean));
    const sheet = {
      id: '', name: build.name.trim(), level, rarity: 'common', size: String(build.sizeName || 'Medium'), traits,
      source: [build.class && build.class + ' ' + level, 'Pathbuilder 2e'].filter(Boolean).join(' \u00b7 '),
      remaster: true, languages: (Array.isArray(build.languages) ? build.languages : []).map((l) => String(l).toLowerCase()),
      abilityMods: mods, perception: { mod: perception, senses }, initiative: 'perception', skills, ac, acDetails: '',
      saves, hp, hpDetails: '', speeds: [{ type: 'land', value: speed }], immunities: [], resistances, weaknesses: [],
      strikes: (Array.isArray(build.weapons) ? build.weapons : []).filter(isObj).map((w, i) => Object.assign({ id: 's' + i }, strikeFor(w))),
      abilities, spellcasting: spellcastingFor(build, level, opts.lookupSpell), description, pc: true
    };
    // The JSON only names a character's pets (their numbers are in the pet's own stat block PDF), which says whose they are.
    const pets = [build.pets, build.familiars].flatMap((l) => (Array.isArray(l) ? l : [])).filter((p) => isObj(p) && typeof p.name === 'string' && p.name.trim()).map((p) => p.name.trim());
    return {
      name: sheet.name, level, sheet, pets,
      stats: { ac, fort: saves.fortitude, ref: saves.reflex, will: saves.will, hpMax: hp, resistances: resistances.map((r) => ({ type: r.type, value: r.value })) }
    };
  }

  /* ---------- the PDF export ----------
   * Pathbuilder's PDF is a stat block. src/pdf-text.js turns the file into lines (text runs, which are bold, and where
   * the action icons are); this reads those lines. It has what the JSON lacks, the rules text of feats and abilities. */
  const ICON_CHARS = ['', '\ue001', '\ue002', '\ue003'];
  const ICON_RE = /[\ue001-\ue003]/;
  /* Words that start a bold label inside an entry, so a line starting with one continues the entry above it. */
  const LABELS = new Set(['damage', 'requirements', 'requirement', 'trigger', 'prerequisites', 'frequency', 'effect', 'cost', 'duration',
    'range', 'area', 'targets', 'target', 'saving throw', 'critical success', 'success', 'failure', 'critical failure', 'special', 'maximum duration', 'stage 1', 'stage 2', 'stage 3']);
  const SIZES = /^(tiny|small|medium|large|huge|gargantuan)$/i;
  const RARITIES = /^(uncommon|rare|unique)$/i;
  const ALIGNMENTS = /^(?:LG|NG|CG|LN|N|CN|LE|NE|CE)$/;     // pre-remaster builds still print one
  const RANK = '(?:\\d+(?:st|nd|rd|th))';

  function lineView(line) {
    const items = Array.isArray(line && line.items) ? line.items : [];
    let text = '', head = '', startsBold = false, icon = 0, seenText = false, headDone = false;
    for (const it of items) {
      if (!isObj(it)) continue;
      if (it.type === 'icon') {
        const n = it.px >= 30 ? 3 : it.px >= 22 ? 2 : 1;
        text += ICON_CHARS[n];
        if (!icon) icon = n;
        headDone = true;
      } else if (typeof it.text === 'string') {
        if (!seenText) { startsBold = !!it.bold; seenText = true; }
        if (startsBold && !headDone && it.bold) head += it.text; else headDone = true;
        text += it.text;
      }
    }
    return { text: text.replace(/\s+/g, ' ').trim(), head: head.replace(/\s+/g, ' ').trim(), startsBold, icon, items };
  }

  function splitList(text) { return String(text).split(/,\s*(?![^()]*\))/).map((x) => x.trim()).filter(Boolean); }

  function spellFrom(name, rank, cantrip, castRank, uses, lookupSpell) {
    const found = typeof lookupSpell === 'function' ? lookupSpell(name) : null;
    const base = found && isObj(found) ? JSON.parse(JSON.stringify(found)) : {};
    return Object.assign({ traits: [], time: '', range: '', area: '', save: null, damage: [], text: '' }, base, { name, rank, cantrip, castRank, uses: uses || null });
  }

  function parseSpellEntry(head, text, level, lookupSpell) {
    const h = /^(?:(arcane|divine|occult|primal)\s+)?(innate|prepared|spontaneous|focus)\s+spells?$/i.exec(head);
    const [stats, ...lists] = text.split(';').map((x) => x.trim());
    const dc = /\bDC\s+(\d+)/i.exec(stats), atk = /attack\s+([+-]\d+)/i.exec(stats);
    const spells = [], slots = {};
    for (const seg of lists) {
      const m = new RegExp('^(Cantrips|Constant|' + RANK + ')(?:\\s*\\((' + RANK + ')\\))?\\s+(.+)$', 'i').exec(seg);
      if (!m) continue;
      const cantrip = /^cantrips$/i.test(m[1]);
      const rank = cantrip ? 0 : /^constant$/i.test(m[1]) ? 0 : parseInt(m[1], 10);
      const castRank = cantrip ? (m[2] ? parseInt(m[2], 10) : Math.max(1, Math.ceil(level / 2))) : rank;
      const sm = /^\((\d+) slots?\)\s*/i.exec(m[3]);                // "3rd (4 slots) Fireball, Haste"
      if (sm) { slots[rank] = Number(sm[1]); m[3] = m[3].slice(sm[0].length); }
      for (const raw of splitList(m[3])) {
        const um = /^(.*?)\s*\(x(\d+)\)$/i.exec(raw);
        spells.push(spellFrom((um ? um[1] : raw).trim(), rank, cantrip, castRank, um ? Number(um[2]) : null, lookupSpell));
      }
    }
    const type = h ? h[2].toLowerCase() : 'prepared';
    return {
      name: head, tradition: h && h[1] ? h[1].toLowerCase() : '', type,
      dc: dc ? Number(dc[1]) : null, attack: atk ? Number(atk[1]) : dc ? Number(dc[1]) - 10 : null, spells, ...(Object.keys(slots).length ? { slots } : null)
    };
  }

  function parseStrike(text, index) {
    const m = /^(Melee|Ranged)\s+(.+?)\s+([+-]\d+)\s*(?:\(([^)]*)\))?\s*,?\s*Damage\s+(.+)$/i.exec(text);
    if (!m) return null;
    const damage = [];
    const parts = m[5].split(/\s+plus\s+/i);
    for (const part of parts) {
      const d = /^(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*(.*)$/i.exec(part.trim());
      if (!d) continue;
      // "2d6 P +1d4 precision" or "2d8 P +2 precision": the type letter, then precision damage, which is the weapon's own
      // type in the rules (a flat amount joins the dice; extra dice are a part of their own)
      const tm = /^(\S+)\s*(.*)$/.exec(d[2].trim()) || ['', '', ''];
      const type = damageType(tm[1]) || 'bludgeoning';
      let formula = d[1].replace(/\s+/g, '');
      const extras = [];
      for (const pm of tm[2].matchAll(/([+-])\s*(\d+d\d+|\d+)\s+precision\b/gi)) {
        if (/d/i.test(pm[2])) extras.push({ formula: pm[2], type, precision: true });
        else formula += pm[1] + pm[2];
      }
      damage.push({ formula, type }, ...extras);
    }
    const traits = (m[4] ? splitList(m[4]) : []).map(slug).filter(Boolean);
    // A pet's strike repeats its traits in the name ("Claw (Agile) +12 (Agile)"), so a bracket that only says what the
    // traits say comes off it.
    let name = m[2].trim();
    const nm = /^(.+?)\s*\(([^)]*)\)$/.exec(name);
    if (nm && traits.length && splitList(nm[2]).every((t) => traits.includes(slug(t)))) name = nm[1];
    return { id: 's' + index, name, attackType: /^ranged$/i.test(m[1]) ? 'ranged' : 'melee', bonus: Number(m[3]), traits, damage, effects: [] };
  }

  function parseAbility(entry, category) {
    let rest = entry.text.slice(entry.head.length).trim();
    let icon = 0;
    const im = ICON_RE.exec(rest);
    if (im) { icon = im[0].charCodeAt(0) - 0xe000; rest = (rest.slice(0, im.index) + ' ' + rest.slice(im.index + 1)).replace(/\s+/g, ' ').trim(); }
    let traits = [];
    const tm = /^\(([^)]*)\)\s*/.exec(rest);
    if (tm) { traits = splitList(tm[1]).map(slug).filter(Boolean); rest = rest.slice(tm[0].length); }
    const reaction = icon === 1 && /\bTrigger\b/.test(rest);
    return {
      name: entry.head, actionType: icon ? (reaction ? 'reaction' : 'action') : 'passive', actions: icon && !reaction ? icon : null,
      category, traits, text: rest
    };
  }

  /* The lines of a Pathbuilder PDF -> { name, level, sheet, stats } or { error }, like convertBuild. */
  function convertStatBlock(lines, options) {
    const opts = options || {};
    const notStatBlock = { error: 'This PDF does not look like a Pathbuilder 2e stat block.' };
    if (!Array.isArray(lines) || lines.length < 4) return notStatBlock;
    const views = lines.map(lineView).filter((v) => v.text);
    if (views.length < 4) return notStatBlock;

    // title: the name, then the class and level at the right
    const title = views[0].items.filter((i) => isObj(i) && i.type === 'text' && typeof i.text === 'string' && i.text.trim()).map((i) => i.text.trim());
    const name = title[0] || '';
    const cl = /^(.*?)\s*(\d+)$/.exec(title.slice(1).join(' '));
    const className = cl ? cl[1].trim() : '';
    const level = cl ? Math.max(1, Math.min(20, Number(cl[2]))) : 1;
    // the chips: size, rarity, traits
    let from = 1, size = 'Medium', rarity = 'common';
    const chips = [];
    // the chip line is bold in some exports and plain in others; plain, it must at least name a size
    const chipRuns = views[1] ? views[1].items.filter((i) => isObj(i) && i.type === 'text' && typeof i.text === 'string' && i.text.trim()).map((i) => i.text.trim()) : [];
    if (views[1] && !/\d/.test(views[1].text) && !/[:;]/.test(views[1].text) && views[1].items.every((i) => !isObj(i) || i.type !== 'icon')
      && (views[1].startsBold || (chipRuns.length >= 2 && chipRuns.some((c) => SIZES.test(c))))) {
      chips.push(...chipRuns);
      from = 2;
    }
    const traits = [];
    for (const c of chips) {
      if (ALIGNMENTS.test(c)) continue;
      if (SIZES.test(c)) size = c.charAt(0).toUpperCase() + c.slice(1).toLowerCase();
      else if (RARITIES.test(c)) rarity = c.toLowerCase();
      else traits.push(slug(c));
    }

    // entries: a line that starts bold begins a new one, unless it starts with a label such as Damage or Requirements
    const entries = [];
    for (const v of views.slice(from)) {
      const prev = entries[entries.length - 1];
      // a long spell list wraps onto a line that starts with a bold rank ("2nd Loose Time's Arrow; ...")
      const spellWrap = prev && /spells?$/i.test(prev.head) && new RegExp('^(?:' + RANK + '|cantrips|constant)$', 'i').test(v.head);
      const cont = entries.length && (!v.startsBold || LABELS.has(v.head.toLowerCase()) || spellWrap);
      if (cont) entries[entries.length - 1].text += ' ' + v.text;
      else entries.push({ head: v.head, text: v.text, icon: v.icon });
    }

    const sheet = {
      id: '', name, level, rarity, size, traits: uniq(traits), source: [className && className + ' ' + level, 'Pathbuilder 2e'].filter(Boolean).join(' \u00b7 '),
      remaster: true, languages: [], abilityMods: {}, perception: { mod: 0, senses: [] }, initiative: 'perception', skills: {}, ac: 10, acDetails: '',
      saves: { fortitude: 0, reflex: 0, will: 0 }, hp: 1, hpDetails: '', speeds: [], immunities: [], resistances: [], weaknesses: [],
      strikes: [], abilities: [], spellcasting: [], description: '', pc: true
    };
    const notes = [];
    let sawAc = false, sawHp = false, pastSpeed = false;
    const resistList = (t) => splitList(t).map((x) => /^(.*?)\s+(\d+)\s*(?:\((.*)\))?$/.exec(x)).filter(Boolean)
      .map((m) => ({ type: slug(m[1]), value: Number(m[2]), exceptions: m[3] ? [slug(m[3].replace(/^except\s+/i, ''))] : [], doubleVs: [] }));
    for (const e of entries) {
      const body = e.text.slice(e.head.length).trim();
      const key = e.head.toLowerCase();
      let m;
      if (key === 'perception') {
        // "+10 (+2 initiative); Darkvision": the bracket is a note, not a sense
        const pm = /^([+-]\d+)\s*(?:\(([^)]*)\))?\s*;?\s*(.*)$/.exec(body);
        if (pm) {
          sheet.perception = { mod: Number(pm[1]), senses: splitList(pm[3].replace(/;/g, ',')).map(slug).filter(Boolean) };
          if (pm[2]) notes.push('Perception: ' + pm[2].trim() + '.');
        }
      } else if (key === 'languages') {
        sheet.languages = /^none/i.test(body) ? [] : splitList(body).map((l) => l.toLowerCase());
      } else if (key === 'skills') {
        for (const part of splitList(body)) { const sm = /^(.*?)\s+([+-]\d+)$/.exec(part); if (sm) sheet.skills[sm[1].toLowerCase()] = Number(sm[2]); }
      } else if (key === 'str' || /^(str|dex|con|int|wis|cha)$/.test(key)) {
        for (const am of e.text.matchAll(/\b(Str|Dex|Con|Int|Wis|Cha)\s+([+-]\d+)/g)) sheet.abilityMods[am[1].toLowerCase()] = Number(am[2]);
      } else if (key === 'items') {
        notes.push('Items: ' + body + (/\.$/.test(body) ? '' : '.'));
      } else if (key === 'ac') {
        // a PC with a shield has a note after the number: "AC 23 (24 with shield raised); Fort +12, ..."
        const am = /^(\d+)\s*(?:\(([^)]*)\))?\s*;\s*Fort\s*([+-]\d+)\s*,\s*Ref\s*([+-]\d+)\s*,\s*Will\s*([+-]\d+)\s*(?:;\s*(.*))?$/i.exec(body);
        if (am) {
          sawAc = true;
          sheet.ac = Number(am[1]);
          if (am[2]) sheet.acDetails = am[2].trim();
          sheet.saves = { fortitude: Number(am[3]), reflex: Number(am[4]), will: Number(am[5]) };
          if (am[6]) notes.push('Defenses: ' + am[6].trim() + (/\.$/.test(am[6].trim()) ? '' : '.'));
        }
      } else if (key === 'hp') {
        const hm = /^(\d+)\s*(.*)$/.exec(body);
        if (hm) {
          sawHp = true;
          sheet.hp = Math.max(1, Number(hm[1]));
          for (const part of hm[2].split(';')) {
            const rm = /^\s*(Resistances?|Immunit(?:y|ies)|Weakness(?:es)?)\s+(.*)$/i.exec(part);
            if (!rm) continue;
            if (/^resist/i.test(rm[1])) sheet.resistances.push(...resistList(rm[2]));
            else if (/^weak/i.test(rm[1])) sheet.weaknesses.push(...resistList(rm[2]).map((w) => ({ type: w.type, value: w.value, exceptions: w.exceptions })));
            else sheet.immunities.push(...splitList(rm[2]).map(slug));
          }
        }
      } else if (/^(resistances?|immunit(?:y|ies)|weakness(?:es)?)$/.test(key)) {
        if (/^resist/.test(key)) sheet.resistances.push(...resistList(body));
        else if (/^weak/.test(key)) sheet.weaknesses.push(...resistList(body).map((w) => ({ type: w.type, value: w.value, exceptions: w.exceptions })));
        else sheet.immunities.push(...splitList(body).map(slug));
      } else if (key === 'speed') {
        pastSpeed = true;
        for (const part of splitList(body.split(';')[0])) {
          const sm = /^(?:([a-z]+)\s+)?(\d+)\s*feet?/i.exec(part);
          if (sm) sheet.speeds.push({ type: sm[1] ? sm[1].toLowerCase() : 'land', value: Number(sm[2]) });
        }
      } else if (/^(melee|ranged)$/.test(key) && (m = parseStrike(e.text, sheet.strikes.length))) {
        sheet.strikes.push(m);
      } else if (/spells?$/.test(key) && /\bDC\b/i.test(body)) {
        sheet.spellcasting.push(parseSpellEntry(e.head, body, level, opts.lookupSpell));
      } else if (key === 'focus spells') {
        // "(1 points) Gravity Weapon [icon] Other Spell [icon]": names, each followed by its action icon
        const pts = /^\((\d+)\s*points?\)\s*/i.exec(body);
        const names = (pts ? body.slice(pts[0].length) : body).split(/[-;,]/).map((x) => x.trim()).filter(Boolean);
        const castRank = Math.max(1, Math.ceil(level / 2));
        const dcFrom = sheet.spellcasting.find((sc) => sc.dc);
        sheet.spellcasting.push({
          name: 'Focus Spells' + (pts ? ' (' + pts[1] + ' point' + (pts[1] === '1' ? '' : 's') + ')' : ''), tradition: '', type: 'focus',
          dc: dcFrom ? dcFrom.dc : null, attack: dcFrom ? dcFrom.attack : null,
          spells: names.map((n) => spellFrom(n, castRank, false, castRank, null, opts.lookupSpell))
        });
      } else if (/^additional\s/.test(key)) {
        notes.push(e.head + ': ' + body + (/\.$/.test(body) ? '' : '.'));
      } else if (e.head) {
        sheet.abilities.push(parseAbility(e, pastSpeed ? 'offensive' : sawHp ? 'defensive' : 'interaction'));
      }
    }
    if (!name || !sawAc || !sawHp) return notStatBlock;
    if (!sheet.speeds.length) sheet.speeds.push({ type: 'land', value: 25 });
    const intro = [className && className + ' ' + level, size].filter(Boolean).join(', ') + '.';
    sheet.description = [intro, ...notes, 'Imported from a Pathbuilder 2e PDF.'].join('\n\n');
    return {
      name, level, sheet,
      stats: { ac: sheet.ac, fort: sheet.saves.fortitude, ref: sheet.saves.reflex, will: sheet.saves.will, hpMax: sheet.hp, resistances: sheet.resistances.map((r) => ({ type: r.type, value: r.value })) }
    };
  }

  /* A stored sheet read back safely: every list the stat block loops over exists, whatever was saved. */
  function ensureSheet(raw) {
    if (!isObj(raw) || typeof raw.name !== 'string') return null;
    const s = Object.assign({}, raw);
    for (const k of ['traits', 'languages', 'immunities', 'resistances', 'weaknesses', 'speeds', 'strikes', 'abilities', 'spellcasting']) s[k] = Array.isArray(s[k]) ? s[k] : [];
    // PCs imported before damageType was that careful: their types did not meet any resistance or weakness
    s.strikes = s.strikes.map((st) => (isObj(st) && Array.isArray(st.damage) ? Object.assign({}, st, { damage: st.damage.map((d) => (isObj(d) ? Object.assign({}, d, { type: damageType(d.type) }) : d)) }) : st));
    for (const k of ['skills', 'saves', 'abilityMods']) s[k] = isObj(s[k]) ? s[k] : {};
    s.perception = isObj(s.perception) ? Object.assign({ mod: 0, senses: [] }, s.perception) : { mod: 0, senses: [] };
    s.perception.senses = Array.isArray(s.perception.senses) ? s.perception.senses : [];
    s.level = num(s.level, 1); s.ac = num(s.ac, 10); s.hp = num(s.hp, 1);
    s.rarity = s.rarity || 'common'; s.size = s.size || 'Medium'; s.source = s.source || ''; s.acDetails = s.acDetails || '';
    s.hpDetails = s.hpDetails || ''; s.description = typeof s.description === 'string' ? s.description : '';
    s.pc = true;
    return s;
  }

  /* Gear, not class: an ability that came from an item. Pathbuilder's PDF lists worn and carried items among the
   * abilities, and their traits give them away (feats and class features never have "magical" or "invested").
   * An item with no traits still starts its text with how it is activated ("Activate Interact; ..."), which feats never
   * do, and a rune is named as one. */
  const GEAR_TRAITS = new Set(['consumable', 'talisman', 'invested', 'magical', 'alchemical', 'potion', 'elixir', 'oil', 'scroll',
    'wand', 'staff', 'fulu', 'gadget', 'snare', 'tattoo', 'spellheart', 'mutagen', 'ammunition', 'apex', 'artifact', 'cursed',
    'intelligent', 'grimoire', 'missive', 'catalyst', 'precious', 'drug', 'contract', 'figurehead', 'censer', 'clockwork']);
  function isGearAbility(ab) {
    if (!ab) return false;
    if ((ab.traits || []).some((t) => GEAR_TRAITS.has(String(t).toLowerCase()))) return true;
    return /^\s*Activate\b/.test(String(ab.text || '')) || /\b(rune|runestone)\b/i.test(String(ab.name || ''));
  }

  /* Pathbuilder gives a pet's stat block the minion trait, which a character never has. */
  function isPetSheet(sheet) { return isObj(sheet) && Array.isArray(sheet.traits) && sheet.traits.includes('minion'); }

  /* A sheet made from a JSON, which names its weapons without their traits (a PDF prints them). It goes by the note in the
   * description, so PCs imported before this was asked are told apart too. */
  function isJsonSheet(sheet) { return isObj(sheet) && typeof sheet.description === 'string' && sheet.description.includes(JSON_NOTE); }

  return { itemBonus, isPetSheet, isJsonSheet, findBuilds, convertBuild, convertStatBlock, ensureSheet, abilityMod, slug, isGearAbility, GEAR_TRAITS };
});
