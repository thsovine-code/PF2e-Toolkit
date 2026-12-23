/* Bone Ledger player: turns a Pathbuilder 2e export into the character the player app shows: the numbers (from the shared
 * Pathbuilder converter) and every option the character can pick from in play, each with its cost, traits, trigger,
 * requirements, frequency and rules text taken from the shared reference lists. No screen in it, so it is tested in Node.
 * Works in Node (require) and in the browser (window.BLCharacter). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/pathbuilder'), require('../../shared/src/reference'), require('../../shared/src/spells'), require('../../shared/src/combat'), require('../../shared/src/thralls'), require('./consumables'), require('./recalc'), require('./staves'), require('./forms'));
  else root.BLCharacter = factory(root.PF2EPathbuilder, root.PF2EReference, root.PF2ESpells, root.PF2ECombat, root.PF2EThralls, root.BLConsumables, root.BLRecalc, root.BLStaves, root.BLForms);
})(typeof self !== 'undefined' ? self : this, function (PB, Ref, SP, CB, TH, U, RC, SV, F) {
  // the same few hundred names are compared over and over, so each is worked out once
  const KEYS = new Map();
  function key(s) {
    const t = String(s || '');
    let k = KEYS.get(t);
    if (k === undefined) { k = t.toLowerCase().replace(/’/g, "'").replace(/\s+/g, ' ').trim(); if (t.length < 80 && KEYS.size < 20000) KEYS.set(t, k); }
    return k;
  }
  const slug = (s) => key(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  // Pathbuilder still names some things by their pre-Remaster names; the reference lists use the new ones.
  const OLD_NAMES = { 'attack of opportunity': 'reactive strike', 'flat-footed': 'off-guard', 'power attack': 'vicious swing' };
  // Monster versions of PC actions share their names (Reactive Strike, Shield Block): a player never wants those.
  const MONSTER_SOURCE = /bestiary|monster core|npc core/i;
  const SKILLS = ['acrobatics', 'arcana', 'athletics', 'crafting', 'deception', 'diplomacy', 'intimidation', 'medicine', 'nature', 'occultism', 'performance', 'religion', 'society', 'stealth', 'survival', 'thievery'];
  const SKILL_ABILITY = { acrobatics: 'dex', arcana: 'int', athletics: 'str', crafting: 'int', deception: 'cha', diplomacy: 'cha', intimidation: 'cha', medicine: 'wis', nature: 'wis', occultism: 'int', performance: 'cha', religion: 'wis', society: 'int', stealth: 'dex', survival: 'wis', thievery: 'dex', perception: 'wis' };

  /** A name-keyed lookup that leaves out the monster versions, so the PC's record is the one found. */
  const pcRecords = (records) => (records || []).filter((r) => r && !MONSTER_SOURCE.test(r.source || ''));
  function pcLibrary(records) { return Ref.library(pcRecords(records)); }
  function findIn(lib, name) { return lib ? Ref.find(lib, name) || Ref.find(lib, OLD_NAMES[key(name)] || '') : null; }

  /** 1, 2, 3, 'reaction', 'free', or null for something with no action. */
  function costOf(rec) {
    if (!rec) return null;
    if (rec.actionType === 'action') return Math.max(1, Math.min(3, Number(rec.actions) || 1));
    if (rec.actionType === 'reaction') return 'reaction';
    if (rec.actionType === 'free') return 'free';
    return null;
  }

  /** Pulls the Trigger, Requirements, Frequency and Prerequisites lines off the front of a rules text, so the engine can
   * read them and the card can show them apart. "Effect" on the next paragraph is dropped: the rest is the effect. */
  const HEADS = { trigger: 'trigger', requirement: 'requirements', requirements: 'requirements', frequency: 'frequency', prerequisite: 'prerequisites', prerequisites: 'prerequisites', cost: 'cost' };
  function splitText(text) {
    const out = { trigger: '', requirements: '', frequency: '', prerequisites: '', cost: '', text: '' };
    const paras = String(text || '').split(/\n\s*\n/);
    while (paras.length) {
      const pieces = paras[0].split(/;\s*(?=(?:Trigger|Requirements?|Frequency)\s)/);
      const heads = pieces.map((p) => /^(Trigger|Requirements?|Frequency|Prerequisites?|Cost)\s+([\s\S]*)$/.exec(p.trim()));
      if (!heads.every(Boolean)) break;
      heads.forEach((m) => { out[HEADS[m[1].toLowerCase()]] = m[2].trim().replace(/[;.]$/, ''); });
      paras.shift();
    }
    if (paras.length) paras[0] = paras[0].replace(/^Effect\s+/, '');
    out.text = paras.join('\n\n').trim();
    return out;
  }

  /** "You gain the Rage action" / "You gain the magus's Spellstrike activity": the names a feature or feat hands out. */
  function granted(text) {
    const out = [];
    const re = /\b[Yy]ou gain the (?:[a-z]+['’]s )?([A-Z][\w'’-]*(?: (?:[A-Z][\w'’-]*|a|an|the|of|to|in|for))*) (?:action|reaction|free action|activity|(?:general |skill |class )?feat)\b/g;
    let m;
    while ((m = re.exec(String(text || ''))) !== null) out.push(m[1]);
    return out;
  }

  function option(id, rec, extra) {
    const parts = splitText(rec && rec.text);
    return Object.assign({
      id, name: rec ? rec.name : '', cost: costOf(rec), traits: (rec && rec.traits ? rec.traits : []).map(key),
      trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text,
      level: rec && rec.level, source: '', group: null, skill: null, trainedOnly: false
    }, extra);
  }

  /** Where a card sits when nothing more specific says. */
  function groupFor(o) {
    if (o.group) return o.group;
    if (o.cost === null) return 'passive';
    if (o.cost === 'reaction' || (o.cost === 'free' && o.trigger)) return 'reaction';
    if (o.traits.includes('exploration') || o.traits.includes('downtime')) return 'exploration';
    if (o.traits.includes('attack')) return 'offense';
    if (o.traits.includes('move')) return 'move';
    if (o.traits.includes('stance')) return 'defense';
    return 'feat';
  }

  /** The skill a feat's action rolls, when its text says "attempt a(n) X check". */
  function skillIn(text) {
    const m = /\b(?:attempt|roll|make) an? (Acrobatics|Arcana|Athletics|Crafting|Deception|Diplomacy|Intimidation|Medicine|Nature|Occultism|Performance|Religion|Society|Stealth|Survival|Thievery|Perception) check/i.exec(String(text || ''));
    return m ? m[1].toLowerCase() : null;
  }

  const FEAT_SOURCE = { 'class feat': 'Class feat', 'ancestry feat': 'Ancestry feat', 'skill feat': 'Skill feat', 'general feat': 'General feat', 'archetype feat': 'Archetype feat', 'awarded feat': 'Bonus feat', heritage: 'Heritage' };

  /** A weapon's or shield's gear record by the name on the sheet. A PDF names it with its runes ("+1 Striking Bastard
   * Sword", "+2 Striking (Greater) Fearsome Shortsword"), so words come off the front until a record is found. A
   * combination weapon's half ("Axe Musket - Melee") is the weapon. */
  function gearRecord(gear, name) {
    if (!gear || !gear.size) return null;
    const words = String(name || '').replace(/\s+-\s+(melee|ranged)$/i, '').trim().split(/\s+/);
    for (let i = 0; i < words.length; i++) { const r = Ref.find(gear, words.slice(i).join(' ')); if (r) return r; }
    return null;
  }

  /** A Strike's weapon group ('flail'; unarmed attacks are 'brawling'), its potency rune (+1 to +3, for bleed effects)
   * and whether it has a grievous rune: { weaponGroup, potency, grievous }. A JSON's weapon list has the runes; a PDF
   * names them. */
  function weaponFacts(st, traits, gear, build) {
    const rec = gearRecord(gear, st.name);
    const own = (build.weapons || []).find((w) => w && (key(w.name) === key(st.name) || key(w.display) === key(st.name)));
    const unarmed = (traits || []).includes('unarmed') || (!rec && UNARMED.test(st.name || ''));
    const pot = own && Number(own.pot) > 0 ? Number(own.pot) : Number((/^\+(\d)\b/.exec(String(st.name || '')) || [])[1]) || 0;
    const runes = [String(st.name || ''), own ? String(own.display || '') + ' ' + (own.runes || []).join(' ') : ''].join(' ');
    return Object.assign({ weaponGroup: rec && rec.kind === 'weapon' && rec.group ? rec.group : unarmed ? 'brawling' : null, potency: pot, grievous: /\bgrievous\b/i.test(runes) },
      unarmed ? { unarmed: true, runes: RC.readRunes(st.name, runeNames(gear), null, false, givenRunes(own)).runes } : null);
  }
  /** The property runes in the item list, by name. */
  const NAMES = new WeakMap();
  function runeNames(gear) {
    if (!gear || !gear.size) return [];
    if (!NAMES.has(gear)) NAMES.set(gear, [...new Set([...gear.values()].filter((r) => /^etched/.test(r.usage || '') && !/^mythic |potency|^(?:striking|resilient)\b/i.test(r.name)).map((r) => r.name))]);
    return NAMES.get(gear);
  }
  /** A JSON's own word on a weapon's or armor's runes: "greaterStriking", "resilient". */
  const givenRunes = (w) => { const n = (t) => (!t ? 0 : /^major/i.test(t) ? 3 : /^greater/i.test(t) ? 2 : 1); return w && (w.pot !== undefined || w.runes) ? { potency: w.pot, striking: n(w.str), resilient: n(w.res), property: Array.isArray(w.runes) ? w.runes : [] } : null; };
  const isWraps = (rec) => !!rec && rec.kind === 'weapon' && /\bhandwraps\b/i.test(rec.name);
  /** An item's runes and its name without them (recalc.js readRunes), for a weapon or armor; {} for anything else. */
  function runesFor(name, rec, gear, given, isStrike) {
    const armor = !!RC.armorFacts(rec, name);
    if (!armor && !(rec && rec.kind === 'weapon' && !U.isBomb(rec)) && !(isStrike && !rec && !/\bbomb\b/i.test(name))) return {};
    return RC.readRunes(name, runeNames(gear), rec, armor, given);
  }

  /* ---------- Gear: what the character carries, as the file gives it ----------
   * What the player changes in the app (counts, bags, coins, investing) is a layer of its own over this: gear.js. */
  // Older names Pathbuilder still uses, and shorter ones, for the names the gear list has.
  const GEAR_NAMES = { 'healer\'s tools': 'healer\'s toolkit', 'basic prosthesis': 'prosthesis', 'goggles of night': 'obsidian goggles', silversheen: 'silver salve',
    'potion of expeditious retreat': 'potion of emergency escape', 'potion of flying': 'potion of flying (standard)' };
  /** An item's gear record by the name on the sheet, or null. Only a name with a potency rune loses words off the front ("+1 Raiment Studded
   * Leather"), so "Whistle Ball" never becomes some other ball. */
  function itemRecord(gear, name) {
    if (!gear || !gear.size) return null;
    const n = String(name || '').trim(), k = key(n);
    const found = Ref.find(gear, n) || Ref.find(gear, GEAR_NAMES[k] || '')
      || Ref.find(gear, k.replace(/^(.+) \((\d+\w\w)-rank spell\)$/, '$1 ($2-rank)')) || Ref.find(gear, k.replace(/^(.+) - (\w+) \((\w+)\)$/, '$1 ($3, $2)'));
    if (found) return found;
    const bare = n.replace(/\s*\([^)]*\)/g, ''), armour = (x) => { const r = gearRecord(gear, x); return r && r.kind === 'armor' ? r : null; };
    return /^\+\d/.test(n) ? armour(n) || armour(bare + ' Armor') || gearRecord(gear, n) : Ref.find(gear, bare + ' Armor');
  }
  const WORN = /^(?:worn|tattooed|implanted)/;
  /** What the gear tab needs of an item's record; {} for one the list doesn't have (its Bulk is unknown). */
  function itemFacts(rec, name) {
    if (!rec) return {};
    const out = { known: true };
    if (key(rec.name) !== key(name)) out.of = rec.name;                 // what the list calls it now
    for (const k of ['kind', 'level', 'price', 'bulk', 'per', 'holds', 'free', 'stowed', 'usage', 'category', 'rarity', 'fits', 'text', 'bonuses']) if (rec[k] !== undefined) out[k] = rec[k];
    out.traits = (rec.traits || []).map(key);
    return out;
  }
  /**
   * { from: 'json' | 'pdf', items, bags, coins } from a build and its cards. items: [{ key, name, n, place, card?, investable?, invested?, armor?, runes?, plain?, strikes?, wraps?, ...itemFacts }]
   * runes and plain: recalc.js readRunes. strikes: its Strike cards' ids, both halves of a combination weapon. wraps: handwraps, whose runes go on unarmed attacks.
   * where place is 'worn', 'carried' or 'in:' + a bag's id. bags: [{ id, name, item? }]: the ones the file names; one that is an item too has
   * that item's key as its id. card: the Strike's or shield's id in tracker.held. coins: { pp, gp, sp, cp }, null from a PDF, which prints none.
   * A JSON marks every item "Invested", torches too, so that says nothing: what can be invested and is on you counts as invested.
   */
  function gearOf(build, sheet, options, gear, fromPdf) {
    const items = [], taken = new Set();
    const add = (name, n, place, rec, extra, raw) => {
      const same = items.find((i) => i.name === name && i.place === place);
      if (same) { same.n += n; return same; }
      let k = 'g:' + slug(name), i = 2;
      while (taken.has(k)) k = 'g:' + slug(name) + ':' + i++;
      taken.add(k);
      const it = Object.assign({ key: k, name, n, place }, itemFacts(rec, name), extra), suit = RC.armorFacts(rec, name);
      if (suit) it.armor = suit;
      Object.assign(it, runesFor(name, rec, gear, givenRunes(raw), !!it.card));
      if (isWraps(rec)) it.wraps = true;
      if ((it.traits || []).includes('invested') || (it.kind === 'armor' && /^\+\d/.test(name))) { it.investable = true; it.invested = place === 'worn' || (place === 'carried' && it.kind !== 'armor'); }
      items.push(it);
      return it;
    };
    const count = (n) => Math.max(1, Math.trunc(Number(n)) || 1);
    const onYou = (rec) => (rec && WORN.test(rec.usage || '') ? 'worn' : 'carried');
    const strikeCard = (...names) => { const o = options.find((x) => x.group === 'strike' && x.strike && x.strike.hands && x.strike.hands.hold > 0 && names.some((n) => key(CB.shortWeaponName(n)) === key(x.name))); return o ? { card: o.id, strikes: options.filter((x) => x.strike && !x.strike.unarmed && (x === o || key(halfOff(x.name)) === key(halfOff(o.name)))).map((x) => x.id) } : {}; };
    const halfOff = (n) => String(n).replace(/\s+-\s+(?:melee|ranged)$/i, '');       // a combination weapon has a Strike for each half
    const isShield = (a) => a.prof === 'shield' || /shield|buckler/i.test(a.name || '');
    const unarmed = (name, rec) => !rec && UNARMED.test(name || '');
    // armour, shields and weapons first, as the sheet's own numbers go by them
    const arm = (build.armor || []).filter(Boolean), shields = arm.filter(isShield);
    if (!fromPdf) {
      // Pathbuilder adds an "Unarmored" stand-in with the same runes: it isn't a second suit.
      for (const a of arm) if (!isShield(a) && !/\bunarmou?red$/i.test(a.display || a.name || '')) add(a.display || a.name, count(a.qty), a.worn === false ? 'carried' : 'worn', itemRecord(gear, a.name) || itemRecord(gear, a.name + ' Armor'), null, a);
      shields.forEach((a, i) => add(a.display || a.name, count(a.qty), 'carried', gearRecord(gear, a.name), { card: 'shield:' + i }));
      for (const w of build.weapons || []) {
        if (!w || !w.name) continue;
        const rec = gearRecord(gear, w.name);
        if (!unarmed(w.name, rec)) add(String(w.display || w.name).replace(/\s*\(x\d+\)$/i, ''), count(w.qty), 'carried', rec, strikeCard(w.display || w.name, w.name), w);
      }
    } else {
      const seen = new Set();
      for (const st of sheet.strikes || []) {
        const name = String(st.name || '').replace(/\s+-\s+(?:melee|ranged)$/i, ''), rec = gearRecord(gear, name);
        if (seen.has(key(name)) || unarmed(name, rec) || (st.traits || []).map(key).includes('unarmed')) continue;
        seen.add(key(name));
        add(name, 1, 'carried', rec, strikeCard(st.name));
      }
    }
    const bags = [], where = {};
    if (!fromPdf) {
      const list = (Array.isArray(build.equipment) ? build.equipment : []).filter((e) => Array.isArray(e) && e[0]);
      const boxes = build.equipmentContainers && typeof build.equipmentContainers === 'object' ? build.equipmentContainers : {};
      const inBox = (e) => e.slice(2).find((x) => boxes[x]);
      for (const e of list.filter((x) => !inBox(x))) add(String(e[0]), count(e[1]), onYou(itemRecord(gear, e[0])), itemRecord(gear, e[0]));
      // A bag that is an item as well is that item; an empty one that isn't says nothing.
      for (const [id, b] of Object.entries(boxes)) {
        const name = String((b && b.containerName) || 'Bag'), item = items.find((i) => i.holds && key(i.name) === key(name) && !bags.some((x) => x.id === i.key));
        if (!item && !list.some((e) => inBox(e) === id)) continue;
        const bag = item ? { id: item.key, name: item.name, item: true } : Object.assign({ id: 'c:' + id, name }, b && b.bagOfHolding ? { weightless: true } : itemFacts(Ref.find(gear, name)).holds ? { holds: Ref.find(gear, name).holds, free: Ref.find(gear, name).free } : null);
        where[id] = bag.id;
        bags.push(bag);
      }
      for (const e of list.filter(inBox)) add(String(e[0]), count(e[1]), 'in:' + where[inBox(e)], itemRecord(gear, e[0]));
    } else {
      let worn = false, sh = 0;
      for (const n of build.items || []) {
        const m = /\s*\((\d+)\)$/.exec(n), name = n.replace(/\s*\((?:\d+|[^()]*\bHardness\b[^()]*)\)$/i, '').trim(), rec = itemRecord(gear, name);
        if (/shield|buckler/i.test(name) && (!rec || rec.kind === 'shield')) { add(name, m ? count(m[1]) : 1, 'carried', rec, sh < shields.length ? { card: 'shield:' + sh++ } : {}); continue; }
        const armour = rec && rec.kind === 'armor';
        add(name, m ? count(m[1]) : 1, armour ? (worn ? 'carried' : 'worn') : onYou(rec), rec);
        if (armour) worn = true;
      }
    }
    // Pathbuilder puts the handwraps' runes on the Fist, whatever the item is called
    const pair = items.find((i) => i.wraps && i.runes && i.place === 'worn'), fist = pair && options.find((o) => o.strike && o.strike.unarmed && RC.anyRunes(o.strike.runes));
    if (fist) pair.runes = JSON.parse(JSON.stringify(fist.strike.runes));
    for (const i of items) if (i.holds && !bags.some((b) => b.id === i.key)) bags.push({ id: i.key, name: i.name, item: true });
    const money = build.money;
    return { from: fromPdf ? 'pdf' : 'json', items, bags, coins: !fromPdf && money ? { pp: Number(money.pp) || 0, gp: Number(money.gp) || 0, sp: Number(money.sp) || 0, cp: Number(money.cp) || 0 } : null };
  }

  /** The class DC from a JSON build (10 + level + proficiency + key ability), or null. */
  function classDcOf(build, level) {
    const rank = Number((build.proficiencies || {}).classDC);
    const ab = build.abilities && build.keyability ? build.abilities[build.keyability] : undefined;
    return rank > 0 && Number.isFinite(Number(ab)) ? 10 + level + rank + PB.abilityMod(ab) : null;
  }

  /** The shields the character carries, from Pathbuilder's armour list and the gear list:
   * [{ id, name, ac, hardness, hp, buckler }]. A buckler is strapped to the forearm: it takes no hand to carry, but that
   * hand must be free of weapons to raise it. */
  function shieldsOf(build, gear) {
    return (build.armor || []).filter((a) => a && (a.prof === 'shield' || /shield|buckler/i.test(a.name || ''))).map((s, i) => {
      const rec = gearRecord(gear, s.name);
      return { id: 'shield:' + i, name: s.name, ac: rec && Number.isFinite(rec.ac) ? rec.ac : /buckler/i.test(s.name) ? 1 : 2,
        hardness: rec ? rec.hardness || null : null, hp: rec ? rec.hp || null : null, buckler: /buckler/i.test(s.name) };
    });
  }
  /** The first shield, for code that only needs to know whether there is one. */
  function shieldOf(build, gear) { const s = shieldsOf(build, gear)[0]; return s ? { name: s.name, ac: s.ac, hardness: s.hardness, hp: s.hp } : null; }

  // Attacks with no weapon to hold: fists, a special unarmed attack, an ancestry's claws or jaws.
  const UNARMED = /\b(fist|unarmed|claws?|jaws|fangs?|horns?|tail|talons?|wings?|tusks?|beak|hoof|hooves|tentacles?|bite|kick|knee|elbow|headbutt|mandibles?)\b/i;
  /**
   * How many hands a weapon is carried in and how many it needs to Strike: { hold, strike, twoHand }.
   * "held in one plus hands" (bows) is carried in one and fired with two; a two-hand trait weapon (bastard sword) is
   * used in one or two, with bigger dice in two (twoHand: the die size). Unarmed attacks and worn weapons take none.
   */
  const handsFor = (st, traits, gear) => handsOf(gearRecord(gear, st.name), traits, st.name);
  function handsOf(rec, traits, name) {
    const twoHand = (traits || []).map((t) => /^two-hand-d(\d+)$/.exec(t)).find(Boolean);
    const usage = rec && rec.kind === 'weapon' ? String(rec.usage || '') : '';
    if ((!rec && UNARMED.test(name || '')) || (traits || []).includes('unarmed') || /^worn/.test(usage)) return { hold: 0, strike: 0, twoHand: null };
    if (/two hands/.test(usage)) return { hold: 2, strike: 2, twoHand: null };
    if (/one plus hands/.test(usage)) return { hold: 1, strike: 2, twoHand: null };
    return { hold: 1, strike: 1, twoHand: twoHand ? Number(twoHand[1]) : null };
  }

  /**
   * build: a Pathbuilder export (whole file or the bare build). libs: the reference lists as arrays or Maps:
   * { actions, feats, features, heritages, gear, spells, core } where core is player/data/core-actions.json.
   * Returns { error } or the character.
   */
  /* picks: { choice feature name: the option the player picked in the app } (Hybrid Study: Laughing Shadow), for a
   * class choice the file doesn't name. Kept with the character's source, so a rebuild keeps them. */
  function buildCharacter(json, libs, picks) {
    const L = libsOf(libs);
    const build = PB.findBuilds(json)[0];
    if (!build) return { error: 'That file does not look like a Pathbuilder 2e export.' };
    const conv = PB.convertBuild(build, { lookupSpell: L.lookupSpell });
    if (conv.error) return { error: conv.error };
    conv.sheet.strikes = Ref.pcStrikes(L.gear, conv.sheet.strikes, true);
    return assemble(build, conv, L, null, picks);
  }

  /**
   * lines: what the shared PDF reader (pdf-text.js extractLines) read from a Pathbuilder 2e PDF. libs as for
   * buildCharacter. A PDF has the numbers, the weapons with their traits, the actions and reactions with their rules
   * text, and the spells, but not the feat list a JSON has: the feats it prints in full are matched to the reference
   * lists, the ones it only names ("Additional Feats") are looked up by name, and one the lists lack keeps the PDF's
   * own text. Returns { error } or the character, like buildCharacter.
   */
  function characterFromPdf(lines, libs, picks) {
    const L = libsOf(libs);
    const conv = PB.convertStatBlock(lines, { lookupSpell: L.lookupSpell });
    if (conv.error) return { error: conv.error };
    if (PB.isPetSheet(conv.sheet)) return { error: 'That is a pet\'s or companion\'s stat block: load its character first, then import it again to add it to them.', pet: true };
    conv.sheet = classSpells(L, conv.sheet);
    conv.sheet.strikes = Ref.pcStrikes(L.gear, conv.sheet.strikes, false);
    const ch = assemble(pdfBuild(conv), conv, L, conv.sheet.abilities || [], picks);
    ch.fromPdf = true;
    return ch;
  }

  /* A PDF lists class spells such as Necrotic Bomb or Force Fang among the actions, by name only. The shared pcSpells moves
   * them to the focus spells; here each gets what the spell list says of it, as the other spells have. */
  function classSpells(L, sheet) {
    if (!L.spells) return sheet;
    const out = SP.pcSpells(L.spells, sheet);
    return Object.assign({}, out, { spellcasting: (out.spellcasting || []).map((en) => Object.assign({}, en, { spells: (en.spells || []).map((sp) => {
      const rec = sp.text ? null : L.lookupSpell(sp.name);
      return rec ? Object.assign({}, sp, JSON.parse(JSON.stringify(rec)), { name: sp.name, rank: sp.rank, cantrip: sp.cantrip, castRank: sp.castRank, uses: sp.uses }) : sp;
    }) })) });
  }

  /* ---------- Companions: an animal companion, a familiar or another minion, from its own stat block PDF ---------- */
  /* A mature companion (or one grown past it: nimble, savage, indomitable...) acts once on its owner's turn without a
   * command. Pathbuilder puts the stage in the pet's name line ("Bruno - Mature Bear"). */
  const GROWN = /\b(?:mature|nimble|savage|indomitable|incredible|specialized)\b/i;
  /**
   * lines: what pdf-text.js read from a pet's Pathbuilder PDF. Returns { error } or the companion: { id, name, species,
   * level, mature, hpMax, sheet }. name: the pet's own name ("Bruno"); species: the rest of the name line ("Mature Bear").
   */
  function companionFromPdf(lines) {
    const conv = PB.convertStatBlock(lines);
    if (conv.error) return { error: conv.error };
    if (!PB.isPetSheet(conv.sheet)) return { error: 'That is not a pet\'s stat block (it has no minion trait).' };
    const full = String(conv.sheet.name || conv.name || 'Companion').trim();
    const m = /^(.+?)\s+[-\u2013\u2014]\s+(.+)$/.exec(full);
    const name = m ? m[1].trim() : full, species = m ? m[2].trim() : '';
    return { id: 'pet-' + (slug(name) || 'companion'), name, species, level: conv.level, mature: GROWN.test(species || full),
      hpMax: conv.stats.hpMax, sheet: conv.sheet };
  }
  /** Whether a pet stat block's name is one of the pets a character's JSON names ("Bruno" in its pets list). */
  function petOf(ch, comp) {
    const names = (ch && ch.petNames) || [];
    return names.some((n) => key(n) === key(comp.name) || key(n) === key(comp.sheet.name));
  }
  /**
   * The character with its companions: ch.companions [companion] and their cards among ch.options. comps: companions
   * from companionFromPdf. Each companion's cards (group 'companion') carry pet: its id, except Command, which is the
   * character's own action and carries command: its id. A companion counts as mature by its name line or by the
   * character's Mature Animal Companion feat. Returns a new character; one with no companions comes back as it was.
   */
  function attachCompanions(ch, comps) {
    const list = (comps || []).filter((c) => c && !c.error);
    if (!ch || ch.error || !list.length) return ch;
    const feat = (ch.passives || []).concat(ch.options || []).some((o) => /^mature\b.*\bcompanion\b/i.test(o.name || ''))
      || /\bmature (?:animal|beastmaster) companion\b/i.test(String((ch.sheet && ch.sheet.description) || ''));
    const companions = list.map((c) => Object.assign({}, c, { mature: c.mature || (feat && (c.sheet.traits || []).includes('animal')) }));
    const options = (ch.options || []).filter((o) => o.group !== 'companion');
    for (const c of companions) options.push(...companionOptions(c));
    return Object.assign({}, ch, { companions, options });
  }
  /** A companion's cards: Command it (the character's action), then its Strikes, its moves, Support, its own actions,
   * and Another action for whatever else it is told to do. */
  function companionOptions(c) {
    const s = c.sheet, base = 'pet:' + c.id + ':', out = [];
    const card = (id, more) => out.push(Object.assign({ id: base + id, cost: 1, traits: [], trigger: '', requirements: '', frequency: '', text: '', source: c.name,
      group: 'companion', skill: null, trainedOnly: false, pet: c.id }, more));
    out.push({ id: base + 'command', name: 'Command ' + c.name, cost: 1, traits: ['auditory', 'concentrate'], trigger: '', requirements: '', frequency: '',
      text: 'Command a Minion: ' + c.name + ' gains 2 actions, used straight after this, before your next action. Once per turn.'
        + (c.mature ? ' Without a command it can still use 1 action on your turn, to Stride or Strike; then you can\'t command it this round.' : ''),
      source: 'Command a Minion', group: 'companion', skill: null, trainedOnly: false, command: c.id });
    for (const st of s.strikes || []) {
      const traits = (st.traits || []).slice();
      if (!traits.includes('attack')) traits.unshift('attack');
      card('strike:' + st.id, { name: st.name, traits, text: c.name + '\'s ' + st.attackType + ' Strike. Its own multiple attack penalty, apart from yours.',
        strike: { id: st.id, bonus: st.bonus, damage: st.damage, attackType: st.attackType, agile: traits.includes('agile'), hands: { hold: 0, strike: 0, twoHand: null }, weaponGroup: null, potency: 0, grievous: false, pet: true } });
    }
    const MOVE = { land: 'Stride', fly: 'Fly', swim: 'Swim', climb: 'Climb', burrow: 'Burrow' };
    for (const sp of s.speeds || []) {
      const n = MOVE[sp.type];
      if (n && Number(sp.value) > 0) card(sp.type === 'land' ? 'stride' : 'move:' + sp.type, { name: n, traits: ['move'], text: c.name + ' moves up to ' + sp.value + ' feet.', speed: Number(sp.value), matureOk: true });
    }
    card('step', { name: 'Step', traits: ['move'], text: c.name + ' moves 5 feet without triggering reactions.' });
    const sb = (s.abilities || []).find((a) => key(a.name) === 'support benefit');
    if (sb) card('support', { name: 'Support', text: 'Support Benefit: ' + String(sb.text || '').replace(/^support benefit\s*/i, ''), support: true,
      requirements: '' });
    for (const a of s.abilities || []) {
      if (!a || a === sb || !a.name) continue;
      const cost = a.actionType === 'reaction' ? 'reaction' : a.actionType === 'free' ? 'free' : a.actionType === 'action' && Number(a.actions) >= 1 ? Number(a.actions) : null;
      if (cost === null || cost === 'reaction') continue;     // passives and reactions are not spent from its actions
      card('ability:' + slug(a.name), { name: a.name, cost, traits: (a.traits || []).slice(), text: String(a.text || '') });
    }
    card('other', { name: 'Another action', text: 'Anything else ' + c.name + ' is told to do: Seek, Interact, a skill action, an ability of its own.' });
    return out;
  }

  /* "a, b (c, d), e" -> ['a', 'b (c, d)', 'e']: commas inside brackets stay. */
  function splitTop(text) {
    const out = [];
    let depth = 0, cur = '';
    for (const c of String(text || '')) {
      if (c === '(') depth++;
      if (c === ')') depth = Math.max(0, depth - 1);
      if (c === ',' && !depth) { out.push(cur.trim()); cur = ''; } else cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.filter(Boolean);
  }
  /* What buildCharacter reads from a JSON build, as far as a PDF tells it: class, the feats and specials it only names,
   * and the shields among its items. */
  function pdfBuild(conv) {
    const desc = conv.sheet.description || '';
    // The player's own notes come last on the sheet and run on from the line before them: they are not features.
    const note = (label) => { const m = new RegExp('^' + label + ':\\s*(.*?)\\.?$', 'm').exec(desc); return m ? splitTop(m[1].split(/\s+Notes?:/)[0]) : []; };
    const cls = /^(.+?)\s+\d+\s*·/.exec(conv.sheet.source || '');
    return {
      name: conv.name, level: conv.level, class: cls ? cls[1] : '', ancestry: '', heritage: '', background: '', keyability: '',
      feats: note('Additional Feats').map((n) => [n, null, 'PDF feat']),
      items: note('Items'),
      specials: note('Additional Specials').filter((n) => !/\bABP\b/.test(n)),       // automatic bonus progression steps are numbers, not features
      armor: note('Items').filter((n) => /shield|buckler/i.test(n)).map((n) => ({ name: n.replace(/^\+\d+\s+/, '').replace(/\s*\((?:\d+|[^()]*\bHardness\b[^()]*)\)$/i, ''), prof: 'shield' }))
    };
  }

  /** A trait's text: "deadly-d10", "two-hand-d12", "versatile-p" by its own entry, else the one without its die or letter. */
  function traitText(tl, t) {
    const r = Ref.find(tl, t.replace(/-/g, ' ')) || Ref.find(tl, t.replace(/(?:-(?:\d*d?\d+|[a-z]))+$/, '').replace(/-/g, ' '));
    return r ? r.text : '';
  }
  function libsOf(libs) {
    libs = libs || {};
    const asLib = (x, pc) => (x instanceof Map ? x : pc ? pcLibrary(x) : Ref.library(x));
    const spells = libs.spells ? asLib(libs.spells) : null;
    return { raw: libs, actions: asLib(libs.actions, true), feats: asLib(libs.feats, true), features: asLib(libs.features, true),
      heritages: asLib(libs.heritages), gear: asLib(libs.gear), spells, lookupSpell: spells ? (n) => SP.find(spells, n) : undefined, asLib };
  }

  /* ---------- Class features the file doesn't name ----------
   * A Pathbuilder PDF names only some class features, and names a class choice in brackets: "Hunter's Edge
   * (Precision)". The class's list (reference/classes.json, from Foundry) says what the class has at each level and what
   * each choice is between. */
  const sentencesOf = (text) => String(text || '').toLowerCase().split(/(?<=[.!?])\s+|\n+/).map((x) => x.replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()).filter((x) => x.length > 12);
  /** The class's record in classes.json for a class name ("Ranger"), or null. */
  function classOf(classes, name) {
    const k = key(name);
    return k ? (classes || []).find((c) => key(c.name) === k) || null : null;
  }
  /** The option a file names for a choice, in Pathbuilder's wordings: "Hunter's Edge (Precision)" or "Hunter's Edge:
   * Flurry" (the PDF and the JSON), "Thief Racket", "Gymnast Style" or "Draconic Bloodline" (the choice's own word
   * around the option), or just the option ("Laughing Shadow", "Polymath"). specials: the file's specials; names: those
   * and its feats and abilities, which only count by the option's whole name. */
  function choiceNamed(choice, specials, names) {
    const opts = choice.options, f = key(choice.feature);
    const fit = (x) => { const k = key(x); return opts.find((o) => key(o) === k) || opts.find((o) => key(o).includes(k) && k.length > 3) || null; };
    for (const n of specials) {
      const m = /^(.+?)\s*(?:\(([^()]+)\)|:\s*(.+))\s*$/.exec(n);
      if (m && key(m[1]) === f) { const o = fit(m[2] || m[3]); if (o) return o; }
    }
    for (const n of names) { const o = opts.find((x) => key(x) === key(n)); if (o) return o; }
    // the choice's own words (racket, style, bloodline, order...) taken off both sides
    const own = new Set(f.split(/[^a-z]+/).filter(Boolean).map((w) => w.replace(/(?:'s|s)$/, '')));
    const base = (x) => key(x).split(/[^a-z]+/).filter((w) => w && !own.has(w.replace(/s$/, ''))).join(' ');
    for (const n of specials) { const b = base(n); const o = b && opts.find((x) => base(x) === b); if (o) return o; }
    return null;
  }
  /**
   * Adds the class features up to the character's level that it doesn't have yet, and each class choice's feature, by
   * addFeature. A feature it already has under an older name (Evasion for Tempered Reflexes, Juggernaut for Battle
   * Hardened) is known by its rules: every sentence after the first (the flavour) is in a card it has.
   * Returns [{ feature, options, picked, by: 'sheet'|'pick'|null }] for the class's choices up to its level.
   */
  function fillClass(build, level, classes, picks, find, addFeature, seen, cards, own) {
    const cls = classOf(classes, build.class);
    if (!cls) return [];
    const lvl = Number(level) || 1;
    const names = (build.specials || []).concat((build.feats || []).map((f) => (Array.isArray(f) ? f[0] : f && f.name)), (own || []).map((a) => a && a.name)).filter(Boolean);
    const out = [];
    for (const c of cls.choices.filter((x) => x.level <= lvl)) {
      const fromSheet = choiceNamed(c, build.specials || [], names);
      const picked = fromSheet || (c.options.includes(picks[c.feature]) ? picks[c.feature] : null);
      if (picked) addFeature(picked, { choiceOf: c.feature });
      out.push({ feature: c.feature, options: c.options, picked, by: fromSheet ? 'sheet' : picked ? 'pick' : null });
    }
    const known = new Set();
    for (const o of cards()) for (const x of sentencesOf(o.text)) known.add(x);
    for (const f of cls.features.filter((x) => x.level <= lvl)) {
      const rec = find(f.name);
      if (!rec || seen.has(key(f.name)) || seen.has(key(rec.name))) continue;
      const rest = sentencesOf(rec.text).slice(1);
      if (rest.length && rest.every((x) => known.has(x))) continue;      // the same feature under its older name
      const before = cards().length;
      addFeature(f.name, { fromLevel: f.level });
      for (const o of cards().slice(before)) for (const x of sentencesOf(o.text)) known.add(x);
    }
    return out;
  }

  /* A thrall's Strike (thralls.js) as a card's strike: nothing to hold, no weapon group or runes. */
  function thrallStrike(st) {
    return { id: st.id, bonus: st.bonus, damage: st.damage, attackType: 'melee', agile: false, hands: { hold: 0, strike: 0, twoHand: null }, weaponGroup: null, potency: 0, grievous: false, thrall: true };
  }
  /* Harming Hands and Healing Hands: Harm or Heal rolls d10s instead of d8s. seen: the names of everything the character has. */
  const HANDS_FEAT = { harm: 'harming hands', heal: 'healing hands' };
  function biggerDice(name, seen, base) {
    if (!HANDS_FEAT[name] || !seen.has(HANDS_FEAT[name])) return base;
    return JSON.parse(JSON.stringify(base), (k, v) => (typeof v === 'string' ? v.replace(/^(\d+)d8$/, '$1d10') : v));
  }
  /**
   * The class rules from class-extras.json (rules Foundry has no feature for) up to the character's level: a passive card
   * each, and for the necromancer's thralls (thralls.js) the thrall's Strike as well, rolled with the spell attack.
   */
  function addExtras(build, level, sheet, extras, add, choices) {
    const cls = extras && Object.keys(extras).find((k) => k.charAt(0) !== '_' && key(k) === key(build.class));
    if (!cls) return;
    for (const x of extras[cls]) {
      if (!x || !x.name || (Number(x.level) || 1) > (Number(level) || 1)) continue;
      if (x.from === 'thralls') {
        // thralls.js reads the choices from the sheet's text ("Grim Fascination (Bone)"): a pick made in the app goes there too
        const picked = (choices || []).filter((c) => c.picked).map((c) => c.feature + ' (' + c.picked + ')').join(', ');
        const sum = TH && TH.summary(Object.assign({}, sheet, { description: String(sheet.description || '') + (picked ? '\n' + picked : '') }));
        if (!sum) continue;     // no Create Thrall or Command a Thrall on the sheet
        add({ id: 'feature:thralls', name: x.name, cost: null, traits: [], trigger: '', requirements: '', frequency: '', text: sum.text, source: 'Class feature', group: 'passive', skill: null, trainedOnly: false });
        const st = TH.strikes(sheet)[0];
        if (st) add({ id: 'thrall:strike', name: 'Thrall Strike', cost: 1, traits: ['attack', 'concentrate', 'necromancer'], trigger: '', requirements: 'A thrall within 30 feet.', frequency: '',
          text: 'Command a Thrall: one thrall within 30 feet makes a melee Strike against a creature in its reach, with your spell attack modifier. It counts toward your multiple attack penalty.',
          source: 'Command a Thrall', group: 'strike', skill: null, trainedOnly: false,
          strike: thrallStrike(st) });
      } else if (x.text) add({ id: 'feature:' + slug(x.name), name: x.name, cost: null, traits: [], trigger: '', requirements: '', frequency: '', text: x.text, source: 'Class feature', group: 'passive', skill: null, trainedOnly: false });
    }
  }

  /** What a Strike uses up: { ammo: what it shoots ('arrows') }, or a bomb's own damage, with its splash, in place of the export's. */
  function thrownOrShot(st, gear) {
    const rec = gearRecord(gear, st.name);
    if (!rec || rec.kind !== 'weapon') return null;
    if (!U.isBomb(rec)) return rec.ammo && st.attackType === 'ranged' ? { ammo: rec.ammo } : null;
    const flat = Number((/([+-]\d+)$/.exec(((st.damage || [])[0] || {}).formula || '') || [])[1]) || 0;
    return { bomb: true, attackType: 'ranged', damage: U.bombDamage(rec, flat).concat((st.damage || []).slice(1).filter((d) => !d.persistent && /d/.test(d.formula) && d.type !== (rec.damage || {}).type)), range: rec.range || null };
  }
  /** A consumable's card, with what was written by hand for it; null for an item with none. */
  function itemCard(i, raw) {
    const name = i.of || i.name, c = U.card(i, splitText, key), hand = c && raw && raw.abilities && raw.abilities[name];
    if (!hand) return c;
    Object.assign(c, handFor(name, raw));
    if (hand.effect) c.item.fx = Object.assign({ label: i.name, source: 'Item', mods: [] }, hand.effect);
    c.item.byHand = true;
    return c;
  }
  /** A spell's card. c: the casting it is of ({ name, type, tradition, dc, attack }), ci its place among the sheet's (null for a staff's or a wand's spell).
   * seen: the character's feats and features by key (biggerDice). */
  function spellCard(sp, c, ci, seen, lookup) {
    const time = String(sp.time || '').trim().toLowerCase();
    const range = /^([123]) (?:to|or) ([123])$/.exec(time);
    const cost = /^[123]$/.test(time) ? Number(time) : range ? Number(range[1]) : time === 'reaction' ? 'reaction' : /^free/.test(time) ? 'free' : null;
    const parts = splitText(sp.text);
    // Heightening counts up from the spell's own rank. sp.rank is the slot it is prepared in ("Harm (H+2)" in a rank
    // 3 slot), with the dice still those of the lowest rank.
    const rec = lookup ? lookup(sp.name) : null;
    const base = biggerDice(SP.nameKey(sp.name), seen, { rank: (rec && rec.rank) || sp.rank, damage: sp.damage || {}, heighten: sp.heighten || null });
    return { id: 'spell:' + ci + ':' + slug(sp.name), name: sp.name, cost, costs: range ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => Number(range[1]) + i) : null,
      traits: (sp.traits || []).map(key), trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text,
      source: c.name + ' · ' + (sp.cantrip ? 'Cantrip ' + sp.castRank : (c.type === 'focus' ? 'Focus ' : 'Rank ') + (sp.castRank || sp.rank)), group: 'spell', skill: null, trainedOnly: false,
      spell: { ci, entry: c.name, type: c.type, tradition: c.tradition, rank: sp.rank, castRank: sp.castRank, cantrip: !!sp.cantrip, dc: c.dc, attack: c.attack, save: sp.save,
        damage: SP.damageAt(base, sp.castRank || sp.rank), range: sp.range, area: sp.area, target: SP.atRank(sp.target, sp.castRank), duration: sp.duration, time: sp.time,
        // for working out the damage in a higher slot
        base } };
  }
  /* ---------- Spells from staves and wands (staves.js) ---------- */
  const spellOf = (rec, rank, castRank) => Object.assign({ traits: [], time: '', range: '', area: '', save: null, damage: {}, text: '' }, JSON.parse(JSON.stringify(rec)), { rank, cantrip: !rank, castRank });
  /** The cards of an item's spells: spells is [{ rank (0: cantrip), sp: the spell's record }]. They use your own DC and attack. what: 'staff' or 'wand'. */
  function itemSpells(i, what, spells, ch) {
    const own = SV.ownCasting(ch.sheet) || {}, seen = new Set((ch.options || []).concat(ch.passives || []).map((o) => key(o.name)));
    const c = { name: i.name, type: 'item', tradition: own.tradition || '', dc: Number.isFinite(own.dc) ? own.dc : null, attack: Number.isFinite(own.attack) ? own.attack : null };
    return spells.map(({ rank, sp }) => Object.assign(spellCard(spellOf(sp, rank, rank || Math.max(1, Math.ceil(ch.level / 2))), c, null, seen, () => sp), { id: what + ':' + i.key + ':' + rank + ':' + slug(sp.name), [what]: { key: i.key } }));
  }
  const staffSpells = (rec, lookup) => (lookup ? SV.readStaff(rec, lookup).map((x) => ({ rank: x.rank, sp: lookup(x.name) })) : []);
  /** The character with the cards of the spells its wands hold (tracker.wands), whose records are in book as 'spell:<name>'. */
  function withWands(ch, tracker, book) {
    const cards = [].concat(...SV.wands(ch, tracker).filter((w) => w.spell && w.rank).map((w) => { const e = (book || {})['spell:' + w.spell]; return e && e.spell ? itemSpells(w, 'wand', [{ rank: w.rank, sp: e.spell }], ch) : []; }));
    return cards.length ? Object.assign({}, ch, { options: ch.options.concat(cards) }) : ch;
  }
  /* ---------- Items added from the catalogue ----------
   * They are the player's, in the tracker (gear.js, added), and the lists are too big to load each time the page opens. So the page keeps what
   * it needs of each: its record, what was written by hand for it, and its traits' texts. */
  /** { build, rec, hand, traits, runes, plain } for an item by its name; rec is null when the list has none by it. */
  /* Names a shop gives (shop.js), by the gear list's: exact is the item itself; near is it without a choice in brackets ("Charm of Resistance
   * (Cold)"), never without a grade ("(Greater)"), which would be another item; spellItem is a scroll or wand named for its spell. */
  const GRADE = /\b(?:minor|lesser|moderate|greater|major|true|supreme|standard|type|rank|level|[ivx]+)\b|\d/i;
  const ordinal = (n) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');
  function finderOf(L) {
    const gear = L.gear;
    return {
      exact: (name) => (gear ? gear.get(key(name)) || itemRecord(gear, name) : null),
      near(name) { const m = /^(.+?) \(([^()]+)\)$/.exec(String(name).trim()); return gear && m && !GRADE.test(m[2]) ? Ref.find(gear, m[1]) : null; },
      /** { name, rec, spell, rank } or null. level: the item's, which tells the rank (null: from the name, else the spell's own). */
      spellItem(name, level) {
        const m = /^(?:Magic )?(Scroll|Wand) of (.+?)(?: \(Rank (\d+)\))?$/i.exec(String(name).trim()), scroll = m && /scroll/i.test(m[1]);
        const sp = m && gear && L.lookupSpell ? L.lookupSpell(m[2]) : null, told = Number.isInteger(level) ? (scroll ? level + 1 : level - 1) / 2 : NaN;
        if (!sp || !(sp.rank >= 1)) return null;
        const rank = Number(m[3]) || (Number.isInteger(told) && told >= sp.rank && told <= 10 ? told : sp.rank);
        const rec = Ref.find(gear, scroll ? 'Scroll of ' + ordinal(rank) + '-rank Spell' : 'Magic Wand (' + ordinal(rank) + '-Rank Spell)');
        return rec ? { name: (scroll ? 'Scroll of ' : 'Wand of ') + sp.name + (rank > sp.rank ? ' (Rank ' + rank + ')' : ''), rec, spell: sp, rank } : null;
      }
    };
  }
  const itemFinder = (libs) => finderOf(libsOf(libs));
  function bookEntry(name, libs) {
    if (/^spell:/.test(name)) return { build: BUILD, spell: SP.find(libsOf(libs).spells, name.slice(6)) || null };      // the spell in a wand (withWands)
    const L = libsOf(libs), it = finderOf(L), rec = it.exact(name) || (it.spellItem(name, null) || {}).rec || it.near(name), traits = {}, tl = libs && libs.traits ? L.asLib(libs.traits) : null;
    for (const t of rec && tl ? (rec.traits || []).map(key) : []) { const r = traitText(tl, t); if (r) traits[t] = r; }
    const hand = rec && libs.abilities && libs.abilities[rec.name], staff = staffSpells(rec, L.lookupSpell);
    return Object.assign({ build: BUILD, rec }, runesFor(name, rec, L.gear), hand ? { hand } : null, staff.length ? { staff } : null, { traits });
  }
  /** The character with those items among its gear (none of each: the counts are the tracker's) and their cards among its own. An item whose
   * book entry isn't there yet is only its name. The character it was given is left alone.
   * opts: { layer: tracker.gear (your proficiencies, runes or level, which weapons and shields are left), auto: false gives weapons no Strike, only
   * i.numbers, and shields nothing to raise }. What armor does is recalc.js dress. */
  function withGear(ch, added, book, opts) {
    if (!ch || !ch.gear || !added || !added.length) return ch;
    const layer = (opts && opts.layer) || {}, auto = !opts || opts.auto !== false, strikes = {}, shields = [];
    const items = [], bags = [], cards = [], traitInfo = Object.assign({}, ch.traitInfo);
    for (const a of added) {
      const e = (book || {})[a.name] || {}, rec = e.rec || null, i = Object.assign({ key: a.key, name: a.name, n: 0, place: a.place, added: true }, itemFacts(rec, a.name));
      const suit = RC.armorFacts(rec, a.name);
      if (suit) i.armor = suit;
      if (e.runes) Object.assign(i, { runes: e.runes, plain: e.plain });
      if (isWraps(rec)) i.wraps = true;
      if ((i.traits || []).includes('invested') || (suit && suit.potency)) { i.investable = true; i.invested = false; }
      items.push(i);
      if (i.holds) bags.push({ id: i.key, name: i.name, item: true });
      Object.assign(traitInfo, e.traits);
      const c = rec && itemCard(i, { abilities: e.hand ? { [rec.name]: e.hand } : {} });
      if (c) cards.push(c);
      if (e.staff) cards.push(...itemSpells(i, 'staff', e.staff, ch));
      if (rec && rec.kind === 'shield') {
        i.shield = { ac: Number(rec.ac) || 0, hardness: rec.hardness || null, hp: rec.hp || null, speedPenalty: Number(rec.speedPenalty) || 0 };
        if (!auto || !((layer.items || {})[a.key] || {}).n) continue;
        i.card = 'gear:' + i.key;                 // the id it has in your hands anyway (gear.js idOf)
        // the text of the other bucklers says so ("This steel buckler (Hardness 6..."), and "similar in size to a buckler" is none
        const buckler = /buckler/i.test(a.name) || /^(?!Similar).{0,90}\bbuckler\b/i.test(rec.text || '');
        shields.push(Object.assign({ id: i.card, name: a.name, buckler }, i.shield));
        continue;
      }
      if (!rec || rec.kind !== 'weapon') continue;
      if (U.isBomb(rec)) {
        const p = RC.proficiency(ch.maths, rec, layer.prof);
        i.prof = p;
        if (p.rank !== null) { const s = bombStrike(i, rec, { [rec.category]: p.rank }, ch.sheet, ch.level, !ch.weaponRanks); cards.push(s); i.card = s.id; }
        continue;
      }
      const list = weaponStrikes(i, rec, ch, layer);
      if (!list.length) continue;
      i.prof = list[0].strike.how.prof;
      i.numbers = list.map((s) => ({ name: s.name, bonus: s.strike.bonus, damage: s.strike.damage, how: s.strike.how }));
      if (!auto || i.prof.rank === null || !((layer.items || {})[a.key] || {}).n) continue;
      for (const s of list) { cards.push(s); strikes[s.strike.id] = s.strike.potency; }
      i.card = list[0].id;
    }
    // what the runes give is in the new Strikes' numbers, so an effect's item bonus doesn't add to it
    const itemBonuses = Object.keys(strikes).length ? Object.assign({}, ch.itemBonuses, { strikes: Object.assign({}, (ch.itemBonuses || {}).strikes, strikes) }) : ch.itemBonuses;
    return Object.assign({}, ch, shields.length ? { shields: (ch.shields || []).concat(shields) } : null, { itemBonuses, options: ch.options.concat(cards), traitInfo, gear: Object.assign({}, ch.gear, { items: ch.gear.items.concat(items), bags: ch.gear.bags.concat(bags) }) });
  }
  /** The Strike cards for a weapon from the item list: one, or two for a combination weapon (its melee half has modeOf: the card of the
   * weapon that is held). Their id is the one the item has in your hands anyway (gear.js idOf), so it stays there when its card comes or goes.
   * strike.how says where the numbers come from: { prof, attack: parts, flat: parts, dice, abp }. bonus is null while the proficiency isn't known. */
  function weaponStrikes(i, rec, ch, layer) {
    const worn = /^worn/.test(rec.usage || ''), sheet = ch.sheet || {}, m = ch.maths || {};
    if (worn || !rec.damage) return [];                   // handwraps and the like change your fists: no weapon of their own
    // the player's; else those in its name ("+1 Striking Flail", kept from a file that doesn't have it any more), or a listed magic weapon's own
    const mine = ((layer.items || {})[i.key] || {}).runes, runes = mine || i.runes || rec.runes || {}, name = mine ? RC.runedName(mine, i.plain || i.name) : i.name;
    const who = { level: ch.level, mods: sheet.abilityMods || {}, special: m.special, thief: m.thief, abp: RC.abp(ch, { gear: layer }).on };
    const halves = [rec];
    if (rec.melee) halves.push(Object.assign({}, rec, { range: null, ammo: null }, rec.melee, { attackType: 'melee' }));
    const out = [];
    for (const [n, half] of halves.entries()) {
      const prof = RC.proficiency(m, half, layer.prof), num = RC.weaponStrike(who, half, prof.rank || 0, (m.status || {})[rec.category], runes);
      const traits = RC.deadlier(Array.from(new Set(['attack'].concat((half.traits || []).map(key)))), num.dice), ranged = RC.weaponWay(half).ranged, id = i.key + (n ? ':melee' : '');
      out.push({ id: 'gear:' + id, name: name + (n ? ' (melee)' : ''), cost: 1, traits, trigger: '', requirements: '', frequency: '', text: '', level: rec.level || 0, source: ranged ? 'Ranged Strike' : 'Melee Strike', group: 'strike', skill: null, trainedOnly: false,
        strike: Object.assign({ id, bonus: prof.rank === null ? null : num.bonus, damage: num.damage, attackType: ranged ? 'ranged' : 'melee', agile: traits.includes('agile'), hands: handsOf(rec, traits, rec.name), weaponGroup: half.group || null, potency: num.potency,
          grievous: (runes.property || []).some((p) => RC.runeFamily(p) === 'grievous'), added: true, how: { prof, attack: num.attack, flat: num.flat, dice: num.dice, abp: who.abp } }, ranged && half.ammo ? { ammo: half.ammo } : null, half.range ? { range: half.range } : null, n ? { modeOf: out[0].id } : null) });
    }
    return out;
  }
  /** A Strike card for a bomb carried as an item: Dexterity, the proficiency for its category, and its own item bonus. inHand: a PDF's, that may be in your hands before it has a card. */
  function bombStrike(i, rec, ranks, sheet, level, inHand) {
    const rank = Number((ranks || {})[rec.category]) || 0, dex = Number((sheet.abilityMods || {}).dex) || 0;
    const traits = Array.from(new Set(['attack'].concat((rec.traits || []).map(key))));
    return { id: (inHand ? 'gear:' : 'strike:') + i.key, name: i.name, cost: 1, traits, trigger: '', requirements: '', frequency: '', text: '', level: rec.level || 0, source: 'Ranged Strike', group: 'strike', skill: null, trainedOnly: false,
      strike: { id: i.key, bonus: dex + (rank ? rank + level : 0) + (Number(rec.attackBonus) || 0), damage: U.bombDamage(rec), attackType: 'ranged', agile: false, hands: { hold: 1, strike: 1, twoHand: null }, weaponGroup: rec.group || null, potency: 0, grievous: false, bomb: true, range: rec.range || null } };
  }

  /* The character from a build (JSON, or what a PDF tells), its converted sheet, and, from a PDF, the abilities it prints. */
  function assemble(build, conv, L, own, picks) {
    const libs = L.raw, asLib = L.asLib, actions = L.actions, feats = L.feats, features = L.features, heritages = L.heritages, gear = L.gear;
    const sheet = conv.sheet;
    const options = [], passives = [], unmatched = [], seen = new Set();
    const add = (o) => {
      const k = key(o.name);
      if (!k || seen.has(k)) return false;
      seen.add(k);
      o.group = groupFor(o);
      if (!o.skill && o.cost !== null) o.skill = skillIn(o.text);
      (o.group === 'passive' ? passives : options).push(o);
      return true;
    };
    // Something a feature or feat hands out: an action from the actions list, or a feat.
    const byHand = (name) => (libs.abilities && libs.abilities[name]) || {};
    const addGranted = (text, from) => {
      // and what the text hands out in other words, by hand (abilities.json grants: a name, or { name, level })
      const more = (byHand(from).grants || []).filter((g) => !g.level || conv.level >= g.level).map((g) => g.name || g);
      for (const name of granted(text).concat(more)) {
        const rec = findIn(actions, name) || findIn(feats, name);
        if (rec) add(option((rec.actionType ? 'action:' : 'feat:') + slug(rec.name), rec, { source: 'From ' + from }));
      }
    };

    // Weapons first: one Strike card each, knowing how many hands it is carried and used in, and its weapon group and
    // runes for critical specialization.
    for (const st of sheet.strikes) {
      const traits = Array.from(new Set(['attack'].concat((st.traits || []).map(key))));
      // the weapon's name as the GM Aid's roller writes it: "+1 Striking Cold Iron Flail" is the Flail
      add({ id: 'strike:' + st.id, name: CB.shortWeaponName(st.name), cost: 1, traits, trigger: '', requirements: '', frequency: '', text: '', source: st.attackType === 'ranged' ? 'Ranged Strike' : 'Melee Strike',
        group: 'strike', skill: null, trainedOnly: false, strike: Object.assign({ id: st.id, bonus: st.bonus, damage: st.damage || [], attackType: st.attackType || 'melee', agile: traits.includes('agile'), hands: handsFor(st, traits, gear) },
          weaponFacts(st, traits, gear, build), thrownOrShot(st, gear)) });
    }

    // A PDF's own actions, reactions and passives: the reference lists' record when they have it (traits, and rules
    // text in paragraphs the engine can read), else the PDF's. Items' activations (potions, wands) stay, as an Item.
    for (const ab of own || []) {
      if (!ab || !ab.name || key(ab.name) === 'spellstrike frequency') continue;     // Spellstrike's own text, printed twice
      const item = PB.isGearAbility(ab);
      const feat = item ? null : findIn(feats, ab.name);
      const rec = feat || (item ? null : findIn(features, ab.name) || findIn(actions, ab.name));
      if (rec) {
        const traits = (rec.traits || []).map(key);
        const source = !feat ? (costOf(rec) && rec.actionType ? 'Action' : 'Class feature')
          : traits.includes('skill') ? 'Skill feat' : traits.includes('general') ? 'General feat' : traits.includes('archetype') ? 'Archetype feat'
            : traits.includes(key(build.class)) ? 'Class feat' : 'Feat';
        // A class feature's record has no action, though what it gives you is one (Hunt Prey): the PDF's icon says.
        const cost = costOf(rec) !== null ? costOf(rec) : costOf(ab);
        add(option((feat ? 'feat:' : cost !== null ? 'action:' : 'feature:') + slug(rec.name), rec, { source, cost }));
        addGranted(rec.text, rec.name);
      } else {
        // The PDF prints the rules as one run of text, so Trigger and Requirements are not split off.
        add(option('own:' + slug(ab.name), Object.assign({}, ab, { text: '' }), { text: ab.text || '', trigger: ab.actionType === 'reaction' ? 'See the rules text.' : '',
          source: item ? 'Item' : 'From your PDF' }));
      }
    }

    // Feats, then class features (which may hand out actions of their own), then the actions everyone has.
    for (const f of build.feats || []) {
      const [name, , type] = Array.isArray(f) ? f : [f && f.name, null, f && f.type];
      if (!name) continue;
      const source = FEAT_SOURCE[key(type)] || 'Feat';
      if (key(type) === 'heritage') {
        const h = findIn(heritages, name);
        add(option('heritage:' + slug(name), h || { name }, { source, cost: null }));
        continue;
      }
      const rec = findIn(feats, name);
      if (!rec) { unmatched.push({ name, source }); continue; }
      add(option('feat:' + slug(rec.name), rec, { source }));
      addGranted(rec.text, rec.name);
    }
    // A class feature by name: its card, and the actions it hands out. Returns whether the lists have it.
    const addFeature = (name, extra) => {
      let rec = findIn(features, name) || findIn(actions, name) || findIn(feats, name);
      if (!rec) return false;
      // a feature with no more than the words around its action, which has the same name: the action has the rules (Unleash Psyche)
      if (['unleash psyche', 'overdrive', 'explode'].includes(key(name))) rec = findIn(actions, name) || rec;
      // a psychic's subconscious mind names its psyche action on a line of its own
      const mind = /(?:^|\n)Psyche Action ([^\n]+)/.exec(rec.text || ''), does = mind && findIn(actions, mind[1].trim());
      if (does) add(option('action:' + slug(does.name), does, { source: 'From ' + rec.name }));
      const before = options.length + passives.length;
      addGranted(rec.text, rec.name);
      // A feature that only hands out an action is shown by that action; one with rules of its own is shown too.
      const handedOut = options.length + passives.length > before && !costOf(rec) && granted(rec.text).length && splitText(rec.text).text.length < 220;
      if (!handedOut) add(option((costOf(rec) ? 'action:' : 'feature:') + slug(rec.name), rec, Object.assign({ source: 'Class feature' }, extra)));
      return true;
    };
    for (const name of build.specials || []) {
      if (SKILLS.includes(key(name))) continue;                       // a skill increase, not a feature
      if (!addFeature(name) && !seen.has(key(name))) unmatched.push({ name, source: 'Class feature' });
    }
    const classChoices = fillClass(build, conv.level, libs && libs.classes, picks || {}, (n) => findIn(features, n) || findIn(actions, n) || findIn(feats, n),
      addFeature, seen, () => options.concat(passives), own);
    addExtras(build, conv.level, sheet, libs && libs.extras, add, classChoices);
    // Spells: one card per spell and casting, so the engine weighs their action costs like any other option. spell.ci is
    // the casting's place in sheet.spellcasting, where the engine finds its slots or Focus Points (options.js spellUse).
    // A spell prepared twice is one card; the engine counts both copies.
    (sheet.spellcasting || []).forEach((c, ci) => {
      for (const sp of c.spells || []) {
        const k = 'spell:' + key(c.name) + ':' + key(sp.name);
        if (seen.has(k)) continue;
        seen.add(k);
        options.push(spellCard(sp, c, ci, seen, L.lookupSpell));
      }
    });
    // Thrall Charge is a cantrip whose damage is a thrall's Strike: thralls.js has its dice and attack. destroy: what
    // destroying the thrall adds (a switch on the card, options.js traitDamage).
    const charge = options.find((o) => o.spell && SP.nameKey(o.name) === 'thrall charge'), cs = charge && TH && TH.strikes(sheet).find((x) => x.id === 'thrall-charge');
    if (cs) {
      charge.traits = ['attack'].concat(charge.traits);
      charge.strike = Object.assign(thrallStrike(cs), { destroy: cs.destroyBonus });
    }

    const core = libs.core || {};
    for (const [name, info] of Object.entries(core)) {
      if (name.charAt(0) === '_') continue;
      const rec = findIn(actions, name);
      if (!rec || (info.needs === 'focus' && !options.some((o) => o.spell && o.spell.type === 'focus'))) continue;
      add(option('core:' + slug(name), rec, { source: 'Basic action', core: true, group: info.group, skill: info.skill || null, alt: info.alt || null, choice: info.choice || null, trainedOnly: !!info.trained }));
    }
    // Spellstrike is spent once used: recharging it is an action of its own, so it gets a card. The archetype's (Spellstriker) takes
    // a minute, so it has none: the switch in States, or the encounter's end, brings it back.
    if (seen.has('spellstrike') && !seen.has('spellstriker')) {
      add({ id: 'action:recharge-spellstrike', name: 'Recharge Spellstrike', cost: 1, traits: ['concentrate', 'magus'], trigger: null, requirements: null, frequency: null,
        text: 'You recharge your Spellstrike, so you can use it again.\n\nCasting a conflux spell that takes at least 1 action recharges it too.',
        level: 1, source: 'Class feature (Spellstrike)', group: null, skill: null, trainedOnly: false });
    }
    // Arcane Cascade is an action, but a file names the feature: it gets its action's card, in place of the feature's passive one.
    const cascade = seen.has('arcane cascade') && !options.some((o) => key(o.name) === 'arcane cascade') && findIn(actions, 'Arcane Cascade');
    if (cascade) {
      const at = passives.findIndex((o) => key(o.name) === 'arcane cascade');
      if (at >= 0) passives.splice(at, 1);
      seen.delete('arcane cascade');
      add(option('action:arcane-cascade', cascade, { level: 1, source: 'Class feature' }));
    }
    // Versatile Performance: Performance does for these too.
    if (seen.has('versatile performance')) for (const o of options) if (o.core && ['demoralize', 'make an impression', 'impersonate'].includes(key(o.name))) o.alt = (o.alt || []).concat('performance');
    if (seen.has('panache')) {
      const brave = ['tumble through'].concat(...Object.keys(BRAVADO).filter((s) => seen.has(s)).map((s) => BRAVADO[s]));
      for (const o of options) if (brave.includes(key(o.name)) && !o.traits.includes('bravado')) o.traits = o.traits.concat('bravado');
    }
    // Aid is a reaction that needs an action on your turn first ("you must first prepare to help"): that action gets a
    // card of its own, so it can be planned and spent, and it opens the Aid reaction (options.js, aidReady).
    if (seen.has('aid')) {
      add({ id: 'core:prepare-to-aid', name: 'Prepare to Aid', cost: 1, traits: [], trigger: null, requirements: null, frequency: null,
        text: 'You get ready to help an ally with a task they are about to attempt. Tell the GM exactly how you are trying to help; they decide whether you can Aid, and what you roll.\n\nYour Aid reaction is open until your next turn.',
        level: 0, source: 'Basic action (Aid)', core: true, group: 'utility', skill: null, trainedOnly: false });
    }

    // The consumables carried, each with a card of its own (consumables.js).
    const carried = gearOf(build, sheet, options, gear, !!own);
    for (const i of carried.items) {
      const c = itemCard(i, L.raw);
      if (c) options.push(c);
      const spells = staffSpells({ text: i.text }, L.lookupSpell);
      if (spells.length) options.push(...itemSpells(i, 'staff', spells, { sheet, level: conv.level, options, passives }));
      // a bomb among the equipment, which Pathbuilder gives no attack: thrown with your own numbers (a PDF doesn't give the proficiency)
      const rec = !i.card && itemRecord(gear, i.name);
      if (rec && U.isBomb(rec) && !own) { const s = bombStrike(i, rec, build.proficiencies, sheet, conv.level); options.push(s); i.card = s.id; }
    }

    // What each trait used on a card means, for the chips' tooltips.
    const traitInfo = {};
    if (libs.traits) {
      const tl = asLib(libs.traits);
      for (const o of options.concat(passives)) for (const t of o.traits) if (!(t in traitInfo)) {
        const r = traitText(tl, t);
        if (r) traitInfo[t] = r;
      }
    }

    // Assurance, one feat per skill: { athletics: 22 } (10 + proficiency bonus), or null where a PDF does not tell the rank.
    const assurance = {};
    const addAssurance = (skill) => {
      const s = key(skill);
      if (!s) return;
      const rank = Number((build.proficiencies || {})[s]);
      assurance[s] = rank > 0 ? 10 + conv.level + rank : null;
    };
    for (const f of build.feats || []) if (Array.isArray(f) && key(f[0]) === 'assurance' && f[1]) addAssurance(f[1]);
    for (const n of build.specials || []) { const m = /^Assurance \((.+)\)$/i.exec(String(n)); if (m) addAssurance(m[1]); }

    const cls = build.class || '';
    // The weapons a feat or feature lets you treat as an easier category, from the lists' own data.
    const familiar = () => [...seen].flatMap((n) => [findIn(feats, n), findIn(features, n)].filter(Boolean).slice(0, 1).flatMap((r) => (r.familiar || []).map((x) => Object.assign({ from: r.name }, x))));
    // A name that turned out to be a spell (a focus spell among a PDF's specials) has its card already.
    const spellNames = new Set(options.filter((o) => o.spell).map((o) => key(o.name)));
    unmatched.splice(0, unmatched.length, ...unmatched.filter((u) => !spellNames.has(key(u.name))));
    // An ikon's transcendence is an action of its own; the ikon keeps its immanence (options.js, the divine spark).
    for (const o of options.concat(passives)) {
      const t = !o.spell && !o.strike && ikonAction(o);
      if (t && !options.some((x) => x.id === t.card.id)) { o.text = t.immanence; options.push(t.card); }
    }
    // An eidolon's abilities are actions of their own too, from the level they come at.
    for (const o of passives) if (isEidolon(o)) { const cut = eidolonActions(o, conv.level); o.text = cut.text; for (const c of cut.cards) if (!options.some((x) => x.id === c.id)) options.push(c); }
    // A commander's tactics: every one, for the player to say which are prepared (options.js, folio). The ones the file names count as such.
    if (key(build.class) === 'commander') {
      for (const o of options) if (o.traits.includes('tactic')) { o.tactic = true; o.told = true; }
      for (const rec of actions.values()) if ((rec.traits || []).some((t) => key(t) === 'tactic')) { const o = option('action:' + slug(rec.name), rec, { source: 'Tactic' }); o.tactic = true; add(o); }
    }
    if (key(build.class) === 'alchemist') { const v = vialStrike(findIn(gear, 'Versatile Vial'), build, sheet, conv.level, passives); if (v) options.push(v); }
    // Numbers that grow with level are formulas in the lists ("(ceil(@actor.level/2))d8"): on a card they are this
    // character's. A spell's go by the rank it is cast at, so options.js textOf works those out as it is read.
    for (const o of options.concat(passives)) if (!o.spell) for (const k of ['text', 'trigger', 'requirements', 'frequency']) if (/@(?:actor|item)\.level/.test(o[k] || '')) o[k] = Ref.textAt(o[k], conv.level);
    for (const o of options.concat(passives)) if (!o.spell && !o.strike && !o.item) Object.assign(o, abilityFor(o, L, Object.assign(abilityVars(sheet, conv.level, skillRanksOf(build, sheet)), { guns: gunDice(options) })));
    for (const o of options.concat(passives)) if (o.spell && !o.strike) Object.assign(o, spellByHand(o, L, abilityVars(sheet, conv.level, skillRanksOf(build, sheet))));
    for (const o of options.concat(passives)) { const v = o.variants; Object.assign(o, handFor(o.name, L.raw), v ? { variants: v } : null); }
    // a result's line can have a number in it that grows: {floor(@level/6)}d4
    const now = abilityVars(sheet, conv.level, skillRanksOf(build, sheet)), told = (r) => (r && /\{/.test(JSON.stringify(r)) ? Object.fromEntries(Object.entries(r).map(([k, t]) => [k, t.replace(/\{([^}]+)\}/g, (x, f) => plainFormula(f, now) || '0')])) : r);
    for (const o of options.concat(passives)) if (o.results) o.results = told(o.results);
    // The battle forms a card can take, each a version of it (forms.js).
    if (libs.forms) {
      const names = new Set(options.concat(passives).map((o) => key(o.name))), x = { forms: libs.forms, has: (n) => names.has(n), level: conv.level, deity: build.deity };
      for (const o of options) { const list = F.versions(o, x); if (list) { o.forms = list; if (list.length > 1) o.variants = list.map((f) => ({ label: f.label })); } }
    }
    // A psychic's conscious mind amps its psi cantrips: each such card has the amped version to pick.
    for (const p of passives) for (const [n, list] of Object.entries(p.amps || {})) for (const o of options) {
      if (o.spell && o.spell.cantrip && !o.strike && key(o.name) === key(n)) o.variants = (o.variants || [{ label: 'Not amped' }]).concat([].concat(list).map((a) => Object.assign({ label: 'Amped' }, a, { amp: true })));
    }
    for (const o of options) { const more = ((L.raw.abilities || {})[o.name] || {}).addTraits; if (more) o.traits = [...new Set(o.traits.concat(more))]; if (o.later) o.happens = true; }
    // a passive that does something when its moment comes has a button for it
    for (const o of passives) if (!isIkon(o) && (o.ability || o.buff || o.put || o.gives || o.temp || o.regain)) o.happens = true;
    kineticBlast(options, passives, build, conv.level, sheet);
    sparkVersions(options, passives);
    const more = handExtras(options.concat(passives), abilityVars(sheet, conv.level, skillRanksOf(build, sheet)));
    if (more.length) sheet.moreExtras = more;
    const ch = {
      v: 1, id: slug(build.name) || 'character', name: build.name, level: conv.level, className: cls, ancestry: build.ancestry || '', heritage: build.heritage || '',
      background: build.background || '', keyAbility: build.keyability || '', sheet, shield: shieldOf(build, gear), shields: shieldsOf(build, gear),
      // what the party does while it travels (options.js, ongoing activities)
      tactics: ((libs.core || {})._tactics || []).map((n) => ({ key: key(n), rec: findIn(actions, n) })).filter((t) => t.rec).map((t) => ({ key: t.key, name: t.rec.name, text: t.rec.text })),
      options, passives, unmatched, traitInfo, assurance, classDc: classDcOf(build, conv.level), skillRanks: skillRanksOf(build, sheet), itemBonuses: itemBonusesOf(build, sheet, conv.level, gear), maths: RC.factsOf(build, sheet.description, conv.level, seen, !!own, { cls, familiar: familiar(), weapon: (n) => { const r = gearRecord(gear, n); return r && r.kind === 'weapon' ? r : null; } }), classChoices, unarmored: !own && !(build.armor || []).some((a) => a && a.prof !== 'shield' && !/shield|buckler|unarmou?red/i.test((a.name || '') + ' ' + (a.prof || '')) && a.worn !== false), petNames: conv.pets || [], gear: carried,
      weaponRanks: own ? null : ['simple', 'martial', 'advanced'].reduce((r, k) => Object.assign(r, { [k]: Number((build.proficiencies || {})[k]) || 0 }), {}), built: BUILD
    };
    ch.options.push(...grantedStrikes(ch));
    // with no class DC (a PDF) an impulse attack is rolled by hand, and its damage here
    if (!Number.isFinite(ch.classDc)) for (const o of ch.options) if (o.attackBy) o.sure = true;
    if (libs.traits) for (const o of ch.options) if (o.strike && o.strike.from) for (const t of o.traits) if (!(t in traitInfo)) { const r = traitText(asLib(libs.traits), t); if (r) traitInfo[t] = r; }
    return ch;
  }
  /* ---------- What an ability rolls (abilities.json) ----------
   * reference/abilities.json holds the damage, save and healing Foundry gives for feats and actions; player/data/abilities.json, by hand,
   * wins over it. A card with an entry gets one of:
   *   ability: { damage: [{ formula, type, persistent }], save: { statistic, basic }, against }, or { heal: formula }
   *   rider: what it adds to a Harm or Heal (options.js riders) */
  const RANK_NUMBER = { U: 0, T: 1, E: 2, M: 3, L: 4 };
  /** The numbers a formula can use: the level, the ability modifiers, and each skill's rank where it is known. */
  /** The most weapon dice among a character's firearms and crossbows (Spinning Crush goes by its striking rune). */
  function gunDice(options) {
    return Math.max(1, ...options.filter((o) => o.strike && ['firearm', 'crossbow'].includes(o.strike.weaponGroup)).map((o) => Number((/^(\d+)d/.exec(((o.strike.damage || [])[0] || {}).formula || '') || [])[1]) || 1));
  }
  /* The actions a swashbuckler's style gives the bravado trait, besides Tumble Through. */
  const BRAVADO = { battledancer: ['perform'], braggart: ['demoralize'], fencer: ['create a diversion', 'feint'], gymnast: ['grapple', 'reposition', 'shove', 'trip'], rascal: ['dirty trick'], wit: ['bon mot'] };
  function abilityVars(sheet, level, ranks) {
    const vars = Object.assign({ level }, sheet.abilityMods);
    for (const [skill, r] of Object.entries(ranks)) if (r in RANK_NUMBER) vars['rank.' + skill] = RANK_NUMBER[r];
    return vars;
  }
  /** "((6d8+5))" -> "6d8+5"; '' when it isn't a plain roll once worked out (a number it needs isn't known, or no dice yet). */
  function plainFormula(formula, vars) {
    const f = SP.fillIn(formula, vars).replace(/[\s()]/g, '').replace(/\+-/g, '-');
    const sum = /^\d+(?:[+-]\d+)+$/.test(f) ? String(f.match(/[+-]?\d+/g).reduce((n, x) => n + Number(x), 0)) : f;      // "1+1+0" is 2
    return /^\d+(?:d\d+)?(?:[+-]\d+(?:d\d+)?)*$/.test(sum) && !/^0/.test(sum) ? sum : '';
  }
  /** The entry for a card, by its name and its record's book (source, else looked up: two abilities can share a name): raw, with its formulas; null when there is none. */
  function abilityEntry(name, L, source) {
    const own = L.raw.abilities && L.raw.abilities[name];
    if (own === false) return null;
    if (own && (own.rider || own.save || own.sure || own.variants || own.perRank || own.attackBy || own.weaponDamage || (own.heal && !(L.raw.rolls || {})[name]))) return own;      // whole by hand, with nothing of Foundry's under it
    const list = L.raw.rolls && L.raw.rolls[name];
    if (!list) return null;
    const books = source ? [source] : [L.feats, L.actions, L.features].map((l) => findIn(l, name)).filter(Boolean).map((r) => r.source || '');
    const found = list.find((x) => books.includes(x.source));
    return found ? Object.assign({}, found, own) : null;
  }
  /** What an entry by hand says besides rolls, with its formulas as written (options.js works them out): { thralls, temp, tap, put... }. */
  function handFor(name, raw) {
    const e = (raw && raw.abilities && raw.abilities[name]) || {}, out = {};
    for (const k of ['thralls', 'temp', 'tap', 'put', 'vs', 'perform', 'regain', 'fast', 'crash', 'extra', 'makes', 'seq', 'strikeBy', 'choose', 'as', 'skill', 'alt', 'check', 'guard', 'fx', 'gives', 'on', 'types', 'boost', 'by', 'panache', 'buff', 'results', 'hurts', 'sure', 'variants', 'extras', 'attacks', 'perRank', 'penalties', 'note', 'later', 'leaves', 'mentions', 'misses', 'amps', 'attackBy', 'costs', 'maps', 'ikon', 'weaponDamage']) if (e[k]) out[k] = e[k];
    if (e.skill === false) out.skill = null;      // its text names a skill it asks no check of
    return out;
  }
  /** What an entry by hand says of a spell: its damage and save where the spell list has none (cast), and its versions. The rank stays in the formulas (options.js spellEntries). */
  function spellByHand(o, L, vars) {
    const e = (L.raw.abilities || {})[o.name];
    if (!e || !(e.cast || e.variants)) return null;
    const mine = (list) => (list || []).map((d) => Object.assign({}, d, { formula: d.formula.replace(/@(level|str|dex|con|int|wis|cha)\b/g, (m, k) => (Number.isFinite(vars[k]) ? String(vars[k]) : m)) }));
    const variants = (e.variants || []).map((v) => Object.assign({}, v, v.damage ? { damage: mine(v.damage) } : null)), costs = variants.map((v) => v.actions).filter(Boolean);
    return Object.assign({}, e.cast ? Object.assign({ cast: mine(e.cast.damage) }, e.cast.save ? { spell: Object.assign({}, o.spell, { save: e.cast.save }) } : null) : variants[0].damage ? { cast: variants[0].damage } : null,
      variants.length ? { variants } : null, costs.length > 1 ? { costs } : null);
  }
  /* ---------- Attacks a stance or a feature gives ----------
   * abilities.json attacks: [{ name, die, type, traits, range?, group?, crit? (what a critical hit adds, in words) }]. Each is a Strike card worked out from the Fist: its
   * proficiency, runes and damage bonus are the same, and only the die, the traits and the ability modifiers differ. With no Fist in the file the numbers come from its
   * proficiencies; a PDF with neither gets no card, and the feat keeps its mark. strike.from: what gives it; strike.stance: the state it needs. */
  function grantedStrikes(ch) {
    const all = ch.options.concat(ch.passives), givers = all.filter((o) => o.attacks), out = [];
    if (!givers.length) return out;
    const mods = Object.assign({ str: 0, dex: 0 }, (ch.sheet || {}).abilityMods), m = ch.maths || {}, best = Math.max(mods.str, mods.dex);
    const fist = ch.options.find((o) => o.strike && o.strike.unarmed && /^fist\b/i.test(o.name) && /^\d+d\d+/.test((o.strike.damage[0] || {}).formula || ''));
    for (const g of givers) {
      const stance = (g.traits || []).includes('stance') ? 'stance:' + g.id : null, own = /\bonly Strikes you can make\b/i.test(g.text || '');
      if (own) g.onlyOwn = true;
      for (const a of g.attacks) {
        if (a.level && ch.level < a.level) continue;
        const had = ch.options.concat(out).find((o) => o.strike && key(o.name).replace(/s$/, '') === key(a.name));
        if (had) { Object.assign(had.strike, { from: g.name }, stance ? { stance } : null); continue; }      // the file has it already, with its own numbers
        const traits = [...new Set(['attack'].concat(a.traits, 'unarmed'))], ranged = !!a.range, finesse = traits.includes('finesse'), id = 'own-' + slug(a.name);
        let bonus, damage, potency = 0, runes = null;
        if (fist) {
          const f = /^(\d+)d\d+([+-]\d+)?$/.exec(fist.strike.damage[0].formula), dice = Number(f[1]), flat = Number(f[2]) || 0, dexes = m.thief && mods.dex > mods.str;
          bonus = fist.strike.bonus - best + (ranged ? mods.dex : finesse ? best : mods.str);
          const n = flat - (dexes ? mods.dex : mods.str) + (ranged ? (traits.includes('propulsive') ? (mods.str > 0 ? Math.floor(mods.str / 2) : mods.str) : 0) : dexes && finesse ? mods.dex : mods.str);
          damage = [{ formula: dice + (a.die || 'd6') + (n ? (n > 0 ? '+' : '') + n : ''), type: a.type }].concat(fist.strike.damage.slice(1).map((d) => Object.assign({}, d)));
          potency = fist.strike.potency; runes = fist.strike.runes || null;
        } else {
          const rank = m.weapons && m.weapons.unarmed;
          if (!Number.isFinite(rank)) continue;
          const num = RC.weaponStrike({ level: ch.level, mods, special: m.special, thief: m.thief, abp: RC.abp(ch, {}).on }, { damage: { formula: '1' + (a.die || 'd6'), type: a.type }, traits, range: a.range || null, attackType: ranged ? 'ranged' : 'melee', category: 'unarmed' }, rank, (m.status || {}).unarmed, {});
          bonus = num.bonus; damage = num.damage; potency = num.potency;
        }
        out.push({ id: 'strike:' + id, name: a.name, cost: 1, traits, trigger: '', requirements: '', frequency: '', text: a.crit ? 'Critical hit: ' + a.crit : '', source: g.name, group: 'strike', skill: null, trainedOnly: false, level: g.level || 1,
          strike: Object.assign({ id, bonus, damage, attackType: ranged ? 'ranged' : 'melee', agile: traits.includes('agile'), hands: { hold: 0, strike: 0, twoHand: null }, weaponGroup: a.group || 'brawling', potency, grievous: false, unarmed: true, from: g.name },
            stance ? { stance } : null, g.spell && g.buff ? { needs: ('card-' + slug(g.name).replace(/[^a-z-]/g, '')).slice(0, 40) } : null, runes ? { runes } : null, ranged ? { range: a.range } : null, a.crit ? { onCrit: a.crit } : null) });
      }
    }
    return out;
  }
  /* ---------- Ikons ----------
   * An exemplar's ikon is one text with two halves: "Immanence ..." (while the spark is in it) and "Transcendence—Name ◆ (traits) ...", an action. */
  const isIkon = (o) => !!o && /^feature:/.test(o.id) && (o.traits || []).includes('ikon');
  /** The transcendence in a text: { card, immanence (the text without it) }, or null. ikonOf: the ikon it belongs to; '' for a feat's, which is imbued in one the file doesn't name. */
  function ikonAction(o) {
    const m = /(?:^|\n)\s*Transcendence\s*[—–-]\s*([^\n◆]+?)\s*(◆+)\s*(?:\(([^)]*)\))?\s*(?:\n|$)/.exec(o.text || '');
    if (!m) return null;
    const parts = splitText(o.text.slice(m.index + m[0].length).trim().replace(/\n(?=Effect )/g, '\n\n'));
    const traits = [...new Set((m[3] || '').split(',').map(key).filter(Boolean).concat('transcendence', 'divine', 'exemplar'))];
    const card = { id: 'ikon:' + slug(m[1]), name: m[1].trim(), cost: m[2].length, traits, trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text, level: o.level, source: 'From ' + o.name, group: null, skill: null, trainedOnly: false, ikonOf: isIkon(o) ? o.id : '' };
    card.group = groupFor(card);
    card.skill = skillIn(card.text);
    return { card, immanence: o.text.slice(0, m.index).trim() };
  }
  /* An eidolon's own actions stand in its text as "Initial (1st)—Dragon Breath ◆◆ (eidolon) ...". */
  const isEidolon = (o) => !!o && /^feature:/.test(o.id) && /\beidolon$/i.test(o.name) && /(?:^|\n)\s*Initial \(1st\)/.test(o.text || '');
  /** Those actions as cards, the ones the summoner's level gives: { cards, text (the eidolon's, without them) }. */
  function eidolonActions(o, level) {
    const re = /(?:^|\n)\s*(Initial|Symbiosis|Transcendence) \((\d+)(?:st|nd|rd|th)\)\s*[—–-]\s*/g, text = o.text || '', heads = [], cards = [];
    for (let m; (m = re.exec(text));) heads.push({ at: m.index, from: re.lastIndex, level: Number(m[2]) });
    let kept = heads.length ? text.slice(0, heads[0].at) : text;
    heads.forEach((h, i) => {
      const end = i + 1 < heads.length ? heads[i + 1].at : text.length, body = text.slice(h.from, end), m = /^([^◆(\n]+?)\s*(?:(◆+)|\((reaction|free action)\))\s*(?:\(([^)]*)\))?\s*/.exec(body);
      if (!m || h.level > level) { kept += text.slice(h.at, end); return; }
      const parts = splitText(body.slice(m[0].length).trim().replace(/\n(?=(?:Effect|Requirements|Trigger|Frequency) )/g, '\n\n'));
      // (Drain Life is a spell of the same name as well)
      const name = m[1].trim() + (key(m[1]) === 'drain life' ? ' (eidolon)' : '');
      const card = { id: 'eidolon:' + slug(name), name, cost: m[2] ? m[2].length : m[3] === 'reaction' ? 'reaction' : 'free', traits: [...new Set((m[4] || '').split(',').map(key).filter(Boolean).concat('eidolon', 'summoner'))], trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text, level: h.level, source: 'From ' + o.name, group: null, skill: null, trainedOnly: false };
      card.group = groupFor(card);
      cards.push(card);
    });
    return { cards, text: kept.trim() };
  }
  /** An alchemist's versatile vial thrown as a bomb: dice, splash and item bonus by level (Foundry's list), and what the research field changes. */
  function vialStrike(rec, build, sheet, level, passives) {
    if (!rec) return null;
    const n = 1 + [4, 12, 18].filter((l) => level >= l).length, mods = sheet.abilityMods || {}, has = (x) => passives.some((p) => key(p.name) === x);
    // the file's rank; a PDF has none, and the class's own steps tell it
    const rank = Number((build.proficiencies || {})[rec.category]) || (has('alchemical weapon mastery') ? 6 : has('alchemical weapon expertise') ? 4 : 2);
    const type = has('toxicologist') ? 'poison' : rec.damage.type, spec = rank >= 4 ? (rank / 2) * (has('greater weapon specialization') ? 2 : has('weapon specialization') ? 1 : 0) : 0;
    const splash = has('bomber') && level >= 5 ? Math.max(n, Number(mods.int) || 0) : n;
    const o = bombStrike({ key: 'vial', name: rec.name }, Object.assign({}, rec, { damage: { formula: n + 'd6', type }, splash, attackBonus: n - 1 }), { [rec.category]: rank }, sheet, level, false);
    o.strike.damage = U.bombDamage(Object.assign({}, rec, { damage: { formula: n + 'd6', type }, splash }), spec);
    Object.assign(o.strike, { bomb: false, vial: true, hands: { hold: 0, strike: 1, twoHand: null } });
    if (type !== rec.damage.type) o.traits = o.traits.map((t) => (t === rec.damage.type ? type : t));
    return Object.assign(o, { id: 'strike:vial', text: rec.text || '', note: has('bomber') ? 'It can deal cold, electricity or fire damage instead.' + (level >= 5 ? ' Splash: your Intelligence modifier if that is more.' : '') : '' });
  }
  /** The Strikes an ikon's usage fits (abilities.json ikon: one or more { melee | ranged, groups, types, names, traits, unarmed }), or null for one that is no weapon. */
  function ikonStrikes(o, options) {
    if (!o.ikon) return null;
    const type = (s) => ((s.strike.damage || [])[0] || {}).type || '', bare = (s) => s.traits.includes('unarmed') || !!s.strike.unarmed || (s.strike.hands && !s.strike.hands.hold);
    return options.filter((s) => s.strike && !s.strike.thrall && !s.strike.pet && [].concat(o.ikon).some((u) => (!u.melee || s.strike.attackType !== 'ranged') && (!u.ranged || s.strike.attackType === 'ranged') && (!u.unarmed || bare(s))
      && (!u.groups || u.groups.includes(s.strike.weaponGroup)) && (!u.types || u.types.includes(type(s))) && (!u.traits || u.traits.some((t) => s.traits.some((x) => x.indexOf(t) === 0))) && (!u.names || u.names.some((n) => key(s.name).includes(n)))));
  }
  /** Shift Immanence's versions: an ikon each, and each weapon one could be. */
  function sparkVersions(options, passives) {
    const ikons = passives.filter(isIkon);
    for (const o of ikons) { const w = ikonStrikes(o, options); if (w) o.ikonStrikes = w.map((s) => s.id); }
    for (const o of options) if (['shift immanence', 'rapid spark'].includes(key(o.name))) {
      o.variants = [].concat(...ikons.map((k) => ((k.ikonStrikes || []).length > 1 ? k.ikonStrikes.map((id) => ({ label: k.name + ': ' + options.find((s) => s.id === id).name, spark: k.id, weapon: id })) : [{ label: k.name, spark: k.id }]))).concat({ label: 'Back to your soul', spark: '' });
      o.ability = { damage: [], save: null, against: '' };
    }
  }

  /* ---------- The kineticist's Elemental Blast ----------
   * Its versions: each element known, by its gate, else by the impulses taken; each damage type; ranged, or melee with Strength. Two actions add Constitution (o.twoPlus). */
  const BLASTS = { air: ['d6', 60, ['electricity', 'slashing'], 'cold'], earth: ['d8', 30, ['bludgeoning', 'piercing'], 'poison'], fire: ['d6', 60, ['fire'], 'cold'], metal: ['d8', 30, ['piercing', 'slashing'], 'electricity'], water: ['d8', 30, ['bludgeoning', 'cold'], 'acid'], wood: ['d8', 30, ['bludgeoning', 'vitality'], 'poison'] };
  function kineticBlast(options, passives, build, level, sheet) {
    const o = options.find((x) => key(x.name) === 'elemental blast' && !x.spell);
    if (!o) return;
    const all = options.concat(passives), names = all.map((x) => key(x.name)), mods = Object.assign({ str: 0, con: 0 }, sheet.abilityMods), ELEMENTS = Object.keys(BLASTS);
    let mine = ELEMENTS.filter((e) => names.includes(e + ' gate'));
    const taught = ELEMENTS.filter((e) => all.some((x) => x.traits.includes('impulse') && x.traits.includes(e) && !x.traits.includes('composite')));
    mine = [...new Set(mine.concat(taught))];
    if (!mine.length) mine = ELEMENTS;
    const own = key(build.class) === 'kineticist', dice = own ? 1 + Math.floor((level - 1) / 4) : 1 + (build.feats || []).filter((f) => key(Array.isArray(f) ? f[0] : f && f.name) === 'improved elemental blast').length;
    const plus = (n) => (n ? (n > 0 ? '+' : '') + n : ''), cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    o.variants = [].concat(...mine.map((e) => { const [die, far, types, rare] = BLASTS[e]; return [].concat(...types.concat(names.includes('versatile blasts') ? rare : []).map((type) => [
      { label: cap(e) + ', ' + (type === e ? '' : type + ', ') + far + ' feet', element: e, damage: [{ formula: dice + die, type }] },
      { label: cap(e) + ', ' + (type === e ? '' : type + ', ') + 'melee', element: e, damage: [{ formula: dice + die + plus(mods.str), type }] }])); }));
    o.costs = [1, 2];
    o.twoPlus = mods.con;
    o.ability = { damage: o.variants[0].damage, save: null, against: '' };
    // the archetype's Channel Elements comes with no blast or stance
    const ch = options.find((x) => key(x.name) === 'channel elements');
    if (ch && !own) ch.noFree = true;
  }
  /** The Strike switches feats and features give by hand (abilities.json extras), as strike-extras.js takes them from the sheet. */
  function handExtras(all, vars) {
    const out = [];
    for (const o of all) (o.extras || []).forEach((x, i) => {
      if ((x.level && vars.level < x.level) || (x.below && vars.level >= x.below)) return;
      const formula = x.formula ? plainFormula(x.formula, vars) : '';
      if (!formula && !x.perDie) return;
      const id = 'x:' + slug(o.name) + (i ? ':' + i : '');
      out.push(Object.assign({}, x, { id, name: x.name || o.name, formula: formula || undefined, tip: x.tip || '' }, x.state === 'stance' ? { state: 'stance:' + o.id, while: 'while you are in ' + o.name } : null,
        isIkon(o) ? Object.assign({ ikon: o.id }, x.state === 'spark' ? { state: 'spark:' + o.id, while: 'while your spark is in ' + o.name } : null) : null));
      if (x.arm && o.cost !== null) o.on = id;      // using the card switches it on
    });
    return out;
  }
  function abilityFor(o, L, vars) {
    const e = abilityEntry(o.name, L);
    if (!e) return null;
    if (e.rider) return { rider: e.rider };
    if (o.cost === null && !(L.raw.abilities || {})[o.name]) return null;      // a passive only by hand: Foundry's say nothing of when
    if (e.heal) { const heal = plainFormula(e.heal, vars); return heal ? { ability: Object.assign({ heal }, e.to ? { to: e.to } : null) } : null; }
    const plain = (list, by) => (list || []).map((d) => Object.assign({}, d, { formula: plainFormula(d.formula, by || vars) })).filter((d) => d.formula);
    if (e.sure || e.variants || e.perRank || e.attackBy || e.weaponDamage) {
      // damage with no save (it just happens), or a choice of amounts: the first is the card's own until another is picked
      // perRank: one that goes by the rank of the spell it is used with, highest first
      const ranks = e.perRank ? Array.from({ length: Math.min(10, Math.ceil(vars.level / 2)) }, (x, i) => i + 1).reverse().map((rank) => Object.assign({ label: 'With a spell of rank ' + rank, rank }, e.perRank)) : null;
      const at = (v) => (v.rank ? Object.assign({}, vars, { rank: v.rank }) : vars);
      const variants = (ranks || e.variants || []).filter((v) => !v.level || vars.level >= v.level).map((v) => Object.assign({}, v, v.damage ? { damage: plain(v.damage, at(v)) } : null, v.heal ? { heal: plainFormula(v.heal, at(v)) } : null)), save = e.save || null;
      return Object.assign({ ability: variants[0] && variants[0].heal && !e.damage ? { heal: variants[0].heal, damage: [], to: e.to || 'any' } : { damage: e.damage ? plain(e.damage) : (variants[0] && variants[0].damage) || [], save, against: (save && save.dc) || '' } }, variants.length ? { variants } : null);
    }
    const damage = e.damage.map((d) => Object.assign({}, d, { formula: plainFormula(d.formula, vars) }));
    return damage.every((d) => d.formula) ? { ability: { damage, save: { statistic: e.save.statistic, basic: !!e.save.basic }, against: e.save.dc || '' } } : null;
  }

  /* What version of this file built a character. Raise it when a change here adds or fixes something on the built
   * character (weapon groups, class DC, Assurance...): the app then builds saved characters again from their file. */
  const BUILD = 38;

  /* ---------- Item bonuses already in the sheet's numbers ----------
   * Pathbuilder's totals include what the character's gear gives. An item bonus from an effect (a mutagen, an elixir)
   * doesn't add to those, so the app has to know how much of each number is one. A JSON says. A PDF prints only totals:
   * what is left after the level and the ability modifier is the proficiency (2, 4, 6 or 8) and the item bonus. An odd
   * remainder is certain at most levels; an even one can be read two ways once +2 items are about, and then what the
   * sheet names (armour runes, gear, automatic bonus progression) decides. */
  const RANK_FROM = { skill: { 2: 1, 4: 2, 6: 7, 8: 15 }, other: { 2: 1, 4: 1, 6: 5, 8: 13 } };   // the lowest level each proficiency can come at
  const ITEM_FROM = { skill: [0, 1, 8, 15], save: [0, 5, 11, 17], perception: [0, 1, 8, 15], attack: [0, 1, 8, 14] };   // and each item bonus (a few levels early: gear above the character's level turns up)
  /** The item bonus in a remainder: { value, sure }. hint: what the sheet's gear names for it. */
  function itemBonusIn(left, level, kind, hint) {
    const from = RANK_FROM[kind === 'skill' ? 'skill' : 'other'], said = Number(hint) || 0;
    const fits = ITEM_FROM[kind].map((lv, n) => ({ n, lv })).filter((x) => level >= x.lv && from[left - x.n] <= level).map((x) => x.n);
    if (!fits.length) return { value: 0, sure: false };
    const value = fits.slice().sort((a, b) => Math.abs(a - said) - Math.abs(b - said) || a - b)[0];
    return { value, sure: fits.length === 1 || (said > 0 && fits.includes(said)) };
  }
  const RESILIENT = { greater: 2, major: 3 };
  /** { ac, fortitude, reflex, will, perception, skills: { skill: n }, strikes: { strike id: n }, unsure: ['ac', 'athletics'...] } */
  function itemBonusesOf(build, sheet, level, gear) {
    const out = { ac: 0, fortitude: 0, reflex: 0, will: 0, perception: 0, skills: {}, strikes: {}, unsure: [] };
    const saves = sheet.saves || {}, mods = sheet.abilityMods || {};
    const strikePot = (st) => {
      const own = (build.weapons || []).find((w) => w && (key(w.name) === key(st.name) || key(w.display) === key(st.name)));
      return own ? Number(own.pot) || 0 : Number((/^\+(\d)\b/.exec(String(st.name || '')) || [])[1]) || 0;
    };
    if (build.proficiencies && typeof build.proficiencies === 'object') {
      const given = (name) => PB.itemBonus(build.mods, name);
      out.ac = Math.max(0, Number((build.acTotal || {}).acItemBonus) || 0);
      for (const k of ['fortitude', 'reflex', 'will', 'perception']) out[k] = given(k);
      for (const s of SKILLS) if (Number.isFinite((sheet.skills || {})[s])) out.skills[s] = given(s);
      for (const st of sheet.strikes || []) out.strikes[st.id] = strikePot(st);
      return out;
    }
    const desc = String(sheet.description || '').split(/\s+Notes?:/)[0];
    const items = splitTop((/^Items:\s*(.*?)\.?\s*$/m.exec(desc) || ['', ''])[1]);
    // Armour: what it adds is its own bonus and its potency rune, and a resilient rune is in every save.
    // Pathbuilder leaves "Armor" off ("+1 Studded Leather").
    const armour = (n) => [gearRecord(gear, n), gearRecord(gear, n.replace(/\s*\([^)]*\)/g, '') + ' Armor')].find((r) => r && r.kind === 'armor') || null;
    const worn = items.map((n) => ({ n, rec: armour(n) })).find((x) => x.rec);
    if (worn) out.ac = (Number(worn.rec.ac) || 0) + (Number((/^\+(\d)\b/.exec(worn.n) || [])[1]) || 0);
    if (Number.isFinite(sheet.ac) && Number.isFinite(mods.dex)) {
      const cap = worn && Number.isFinite(worn.rec.dexCap) ? worn.rec.dexCap : Infinity;
      if (![2, 4, 6, 8].includes(sheet.ac - 10 - level - Math.min(mods.dex, cap) - out.ac)) out.unsure.push('ac');
    }
    const rune = worn && /\bresilient\b(?:\s*\((greater|major)\))?/i.exec(worn.n);
    const read = (name, total, ability, kind, hint) => {
      if (!Number.isFinite(total) || !Number.isFinite(mods[ability])) return 0;
      const left = total - level - mods[ability];
      if (left < 2) return 0;                                   // untrained: no proficiency, and no level in it either
      const got = itemBonusIn(left, level, kind, hint);
      if (!got.sure) out.unsure.push(name);
      return got.value;
    };
    // Gear that says "+2 item bonus to Stealth checks", and automatic bonus progression's "1st ABP Skill +1 (Stealth)" (those add up).
    const texts = items.map((n) => { const r = gearRecord(gear, n); return r && r.kind !== 'consumable' ? String(r.text || '') : ''; });
    const named = (stat) => {
      let best = 0, abp = 0;
      for (const t of texts) for (const m of t.matchAll(new RegExp('\\+(\\d) item bonus to [^.]*?\\b' + stat + '\\b', 'gi'))) best = Math.max(best, Number(m[1]));
      for (const m of desc.matchAll(new RegExp('\\bABP Skill \\+(\\d) \\(' + stat + '\\)', 'gi'))) abp += Number(m[1]);
      return Math.max(best, abp);
    };
    const saveHint = rune ? RESILIENT[String(rune[1] || '').toLowerCase()] || 1 : 0;
    for (const [k, ab] of [['fortitude', 'con'], ['reflex', 'dex'], ['will', 'wis']]) out[k] = read(k, saves[k], ab, 'save', saveHint);
    out.perception = read('perception', (sheet.perception || {}).mod, 'wis', 'perception', named('Perception'));
    for (const [s, total] of Object.entries(sheet.skills || {})) out.skills[s] = read(s, total, SKILL_ABILITY[s] || 'int', 'skill', named(s));
    // A potency rune is in the weapon's name; without one there, an odd remainder still gives it away (a double-barrelled
    // weapon prints without its runes).
    for (const st of sheet.strikes || []) {
      const dex = st.attackType === 'ranged' || (st.traits || []).some((t) => key(t) === 'finesse') ? Math.max(mods.dex, st.attackType === 'ranged' ? -9 : mods.str) : mods.str;
      const left = st.bonus - level - dex;
      out.strikes[st.id] = strikePot(st) || (left >= 3 && left <= 9 && left % 2 ? 1 : 0);
    }
    return out;
  }

  /* Proficiency ranks as letters, from the proficiency bonus Pathbuilder keeps (0, 2, 4, 6, 8). */
  const RANK_LETTER = { 0: 'U', 2: 'T', 4: 'E', 6: 'M', 8: 'L' };
  /** { skill: 'U' | 'T' | 'E' | 'M' | 'L' } for the skills, Perception and Lores. A JSON gives every rank. A PDF prints
   * only totals, so there a skill it lists is trained or better (null: not known which) and one it leaves out is
   * untrained. */
  function skillRanksOf(build, sheet) {
    const pr = build.proficiencies && typeof build.proficiencies === 'object' ? build.proficiencies : null;
    const out = {};
    const known = (sheet && sheet.skills) || {};
    for (const s of SKILLS.concat(['perception'])) {
      const n = pr ? Number(pr[s]) : NaN;
      out[s] = Number.isFinite(n) && RANK_LETTER[n] ? RANK_LETTER[n] : s !== 'perception' && !Number.isFinite(known[s]) ? 'U' : null;
    }
    for (const l of Array.isArray(build.lores) ? build.lores : []) {
      if (!Array.isArray(l) || !l[0]) continue;
      const n = Number(l[1]);
      const name = String(l[0]).trim().toLowerCase();       // named as the sheet names it (pathbuilder.js)
      out[/lore$/.test(name) ? name : name + ' lore'] = RANK_LETTER[n] || null;
    }
    for (const s of Object.keys(known)) if (/ lore$/.test(s) && !(s in out)) out[s] = null;
    return out;
  }
  /** A skill's rank letter, or null when not known (an older import, or a PDF's trained skill). */
  function skillRank(ch, skill) {
    if (!ch || !skill) return null;
    const r = ch.skillRanks && ch.skillRanks[skill];
    if (r) return r;
    return ch.skillRanks ? null : (isTrained(ch, skill) ? null : 'U');
  }

  /* ---------- Reminders: what your other feats say about a card ----------
   * A feat or feature that names an action ("You can Demoralize with a mere glare") changes how that action works for
   * you, so it is shown on that action's card with the sentence that says how. An action that names another (Tut-Tut,
   * Opportune Riposte) is shown there as related. One that names more than MAX_NAMED actions is about actions in general
   * (Direct Follower lists eleven) and is left out. Worked out from the character as it is, so saved characters get
   * them too. */
  const MAX_NAMED = 5;
  const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /* The action's name on its own: not the end of a longer name ("Magic Hide", "Brutish Shove", "Fleet Step"), which is a
   * capitalised word before it that is not an ordinary one opening a sentence ("You Step", "When you Demoralize"). */
  const PLAIN_CAPS = new Set(['you', 'your', "you're", 'when', 'whenever', 'if', 'then', 'as', 'and', 'or', 'to', 'a', 'an', 'the',
    'can', 'attempt', 'use', 'while', 'after', 'before', 'each', 'this', 'that', 'it', 'also', 'instead', 'make', 'take', 'on', 'until', 'once']);
  const mentionRe = (name) => {
    const re = new RegExp('(?:([A-Z][\\w\'’-]*)\\s)?\\b' + escapeRe(name) + '\\b', 'g');
    return { test: (text) => [...String(text || '').matchAll(re)].some((m) => !m[1] || PLAIN_CAPS.has(m[1].toLowerCase())) };
  };
  /* "You gain the Reactive Strike reaction." hands the action out; it says nothing about how it works. */
  const GRANT = /^You gain the [A-Z][^.]*\b(?:action|reaction|activity|feat)\b/;
  /** The sentences of text that name the action, as it says them; the first that is not a grant, cut to about 200
   *  characters. '' when every one is a grant. */
  function sentenceAbout(text, name) {
    const re = mentionRe(name);
    const s = String(text || '').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).find((x) => re.test(x) && !GRANT.test(x)) || '';
    return s.length > 200 ? s.slice(0, 197).replace(/\s+\S*$/, '') + '...' : s;
  }
  /**
   * { optionId: [{ from, fromId, kind: 'feat' | 'related' | 'assurance', cost, text, value }] } for the character's cards.
   * Strikes and spells get none: every feat mentions Strikes, and spells name each other only in passing.
   */
  function reminders(ch) {
    const out = {};
    if (!ch) return out;
    const push = (id, r) => { (out[id] = out[id] || []).push(r); };
    const cards = (ch.options || []).filter((o) => !o.spell && !o.strike && !o.item && o.name && o.name.length > 3);
    const sources = (ch.passives || []).concat((ch.options || []).filter((o) => !o.core && !o.strike && !o.spell && !o.item));
    for (const src of sources) {
      const text = [src.trigger, src.requirements, src.text].filter(Boolean).join(' ');
      const named = cards.filter((t) => t.id !== src.id && mentionRe(t.name).test(text));
      if (!named.length || named.length > MAX_NAMED) continue;
      for (const t of named) {
        const said = sentenceAbout(text, t.name);
        if (!said) continue;                                  // only hands the action out
        push(t.id, { from: src.name, fromId: src.id, kind: src.cost === null ? 'feat' : 'related', cost: src.cost, text: said });
      }
    }
    for (const [skill, value] of Object.entries(ch.assurance || {})) {
      for (const t of ch.options || []) {
        if (t.skill !== skill || t.strike || t.spell) continue;
        push(t.id, { from: 'Assurance (' + skill.replace(/\b\w/g, (c) => c.toUpperCase()) + ')', fromId: null, kind: 'assurance', cost: null, value,
          text: 'Instead of rolling, you can take ' + (value ? value : '10 + your proficiency bonus') + ', with no other bonuses or penalties (a fortune effect).' });
      }
    }
    // feats first, then Assurance, then related actions
    const order = { feat: 0, assurance: 1, related: 2 };
    for (const id of Object.keys(out)) out[id].sort((a, b) => order[a.kind] - order[b.kind]);
    return out;
  }

  /* ---------- Saves that change a result: Evasion, Juggernaut, Bravery, Resolve... ----------
   * The sentence "When you roll a success on a Reflex save, you get a critical success instead", in its few wordings
   * ("roll a success at", "critically fail", "succeed at"). Sentences about an eidolon ("they get") are not the PC's. */
  const DEGREE_WORDS = [['critical success', 'criticalSuccess'], ['critical failure', 'criticalFailure'], ['success', 'success'], ['failure', 'failure']];
  const degreeOf = (s) => { const w = DEGREE_WORDS.find(([k]) => s.toLowerCase().startsWith(k)); return w ? w[1] : null; };
  const SAVE_STATS = ['fortitude', 'reflex', 'will'];
  /** One save sentence read: { stats, from, to, against } or null. stats: the saves it is about (all three for "a
   * saving throw" or "the chosen save"). against: what it is limited to ("a fear effect"), or null. */
  function readSaveUpgrade(sentence) {
    const s = String(sentence || '');
    if (!/\bsav(?:e|es|ing throws?)\b/i.test(s) || !/\byou (?:instead )?get an? (?:critical )?(?:success|failure)\b/i.test(s)) return null;
    let from = null;
    const rolled = /\brolls? an? (critical success|critical failure|successful|success|failure)\b/i.exec(s);
    if (rolled) from = degreeOf(rolled[1]);
    else if (/\bcritically fail\b/i.test(s)) from = 'criticalFailure';
    else if (/\bsucceed\b/i.test(s)) from = 'success';
    const got = /\byou (?:instead )?get an? (critical success|critical failure|success|failure)\b/i.exec(s);
    const to = got && degreeOf(got[1]);
    if (!from || !to || from === to) return null;
    const named = SAVE_STATS.filter((k) => new RegExp('\\b' + k + '\\b', 'i').test(s));
    const against = /\bsav(?:e|ing throw)s? against (an? [^,.;]+?|[^,.;]+? effects?)(?=,|\.|;| you\b|$)/i.exec(s);
    return { stats: named.length ? named : SAVE_STATS.slice(), from, to, against: against ? against[1].trim() : null, chosen: !named.length && /\bchosen\b/i.test(s) };
  }
  /**
   * { fortitude: [...], reflex: [...], will: [...] }, each [{ from: the feature's name, fromDegree, toDegree, against,
   * chosen (the save picked when the feature was taken, which the sheet doesn't say: listed under all three), text }], from the character's features and feats. Worked out when asked, not stored, so a saved character has it.
   */
  function saveUpgrades(ch) {
    const out = { fortitude: [], reflex: [], will: [] };
    if (!ch) return out;
    const seen = new Set();
    for (const o of (ch.passives || []).concat((ch.options || []).filter((x) => !x.core && !x.strike && !x.spell && !x.item))) {
      for (const sentence of String(o.text || '').split(/(?<=[.!?])\s+|\n+/)) {
        const u = readSaveUpgrade(sentence);
        if (!u) continue;
        for (const stat of u.stats) {
          const k = stat + '|' + o.name + '|' + u.from + '|' + u.against;
          if (seen.has(k)) continue;
          seen.add(k);
          out[stat].push({ from: o.name, fromDegree: u.from, toDegree: u.to, against: u.against, chosen: u.chosen, text: sentence.trim() });
        }
      }
    }
    return out;
  }

  /** The character's bonus for a skill (or Perception) before conditions: the sheet's number when trained, else the ability modifier. */
  function skillBonus(ch, skill) {
    if (!ch || !skill) return null;
    if (skill === 'perception') return ch.sheet.perception ? ch.sheet.perception.mod : 0;
    const v = ch.sheet.skills ? ch.sheet.skills[skill] : undefined;
    if (Number.isFinite(v)) return v;
    // a thaumaturge's own lore, where the file doesn't list it: Charisma, and a rank that grows by itself
    if (skill === 'esoteric lore') {
      const lv = Number(ch.level) || 1;
      return key(ch.className) === 'thaumaturge' ? ((ch.sheet.abilityMods || {}).cha || 0) + lv + (lv >= 15 ? 8 : lv >= 7 ? 6 : lv >= 3 ? 4 : 2) : null;
    }
    const ab = SKILL_ABILITY[skill];
    const worn = ch.worn && !ch.worn.off ? ch.worn.loose[skill] || 0 : 0;          // an item's bonus to a skill you aren't trained in
    return ab && ch.sheet.abilityMods ? (ch.sheet.abilityMods[ab] || 0) + worn : null;
  }
  function isTrained(ch, skill) { return skill === 'perception' || !!(ch && ch.sheet.skills && Number.isFinite(ch.sheet.skills[skill])); }
  /** For "Recall Knowledge"-style actions: the best of the skills it can use. */
  function bestSkill(ch, skills) {
    let best = null;
    for (const s of skills || []) { const b = skillBonus(ch, s); if (b !== null && (best === null || b > best.bonus)) best = { skill: s, bonus: b }; }
    return best;
  }

  return { BUILD, isIkon, ikonAction, isEidolon, eidolonActions, itemFinder, bookEntry, withGear, withWands, abilityEntry, handFor, itemBonusIn, itemBonusesOf, key, slug, costOf, splitText, granted, groupFor, skillIn, shieldOf, shieldsOf, handsFor, gearRecord, splitTop, pcRecords, pcLibrary, buildCharacter, characterFromPdf, companionFromPdf, attachCompanions, petOf, reminders, saveUpgrades, readSaveUpgrade, classOf, choiceNamed, sentenceAbout, skillBonus, isTrained, bestSkill, skillRank, SKILLS, SKILL_ABILITY };
});
