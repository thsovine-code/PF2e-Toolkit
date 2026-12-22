/* The spell library: what each spell does, for spells that come into the app by name only (Pathbuilder's exports) or with
 * no text. data/spells.json holds it, made from Foundry pf2e spell files by scripts/import-spells.js. Works in Node
 * (require) and in the browser (window.PF2ESpells).
 * A record: { name, rank, cantrip, traits, time, range, area, target, duration, save, damage, heighten, text }, where damage
 * is { key: { formula, type, persistent } } at the base rank and heighten is how it grows ({ type: 'interval', interval, damage } or
 * { type: 'fixed', levels }). The text may hold @item.rank and @item.level, worked out when the spell is cast at a rank. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./dice'));
  else root.PF2ESpells = factory(root.PF2EDice);
})(typeof self !== 'undefined' ? self : this, function (D) {
  /* Spells the Remaster renamed. The old name is only used when the library has no spell of that name itself. */
  const RENAMED = {
    'acid splash': 'caustic blast', 'baleful polymorph': 'cursed metamorphosis', 'bind soul': 'seize soul', 'blink': 'flicker',
    'burning hands': 'breathe fire', 'calm emotions': 'calm', 'chill touch': 'void warp', 'cloudkill': 'toxic cloud',
    'color spray': 'dizzying colors', 'comprehend language': 'translate', 'cone of cold': 'howling blizzard', 'continual flame': 'everlight',
    'dancing lights': 'light', 'dimension door': 'translocate', 'dimensional anchor': 'planar tether', 'dimensional lock': 'planar seal',
    'discern location': 'pinpoint', 'disrupt undead': 'vitality lash', 'disrupting weapons': 'infuse vitality', 'entangle': 'entangling flora',
    'false life': 'false vitality', 'feather fall': 'gentle landing', 'feeblemind': 'never mind', 'finger of death': 'execute',
    'flaming sphere': 'floating flame', 'freedom of movement': 'unfettered movement', 'gaseous form': 'vapor form', 'glitterdust': 'revealing light',
    'hallucinatory terrain': 'mirage', 'hideous laughter': 'laughing fit', 'hypnotic pattern': 'hypnotize', 'inspire competence': 'uplifting overture', 'inspire courage': 'courageous anthem', 'inspire defense': 'rallying anthem', 'know direction': 'know the way',
    'longstrider': 'tailwind', 'mage armor': 'mystic armor', 'mage hand': 'telekinetic hand', 'magic aura': 'disguise magic', 'magic fang': 'runic body',
    'magic missile': 'force barrage', 'magic weapon': 'runic weapon', 'maze': 'quandary', 'meld into stone': 'one with stone', 'mind blank': 'hidden mind',
    'neutralize poison': 'cleanse affliction', 'nondetection': 'veil of privacy', 'obscuring mist': 'mist', 'pass without trace': 'vanishing tracks',
    'passwall': 'magic passage', 'planar ally': 'planar servitor', 'plane shift': 'interplanar teleport', 'produce flame': 'ignition', 'prying eye': 'scouting eye',
    'ray of enfeeblement': 'enfeeble', 'ray of frost': 'frostbite', 'remove curse': 'cleanse affliction', 'remove disease': 'cleanse affliction',
    'scorching ray': 'blazing bolt', 'searing light': 'holy light', 'see invisibility': 'see the unseen', 'shield other': 'share life', 'shocking grasp': 'thunderstrike', 'sound burst': 'noise blast',
    'spider climb': 'gecko grip', 'stoneskin': 'mountain resilience', 'tanglefoot': 'tangle vine', 'tongues': 'truespeech', 'tree shape': 'one with plants',
    'true seeing': 'truesight', 'true strike': 'sure strike', 'unseen servant': 'phantasmal minion', 'vampiric touch': 'vampiric feast', 'veil': 'illusory disguise',
    'wail of the banshee': 'wails of the damned', 'wind walk': 'migration', 'zone of truth': 'ring of truth'
  };

  /* A name to look up by: case, curly apostrophes and the notes added to a name do not matter ("Harm (H+2)" as Pathbuilder
   * prints a heightened spell, "Veil (At Will)", "True Seeing (Constant)"). */
  function nameKey(name) { return String(name || '').replace(/[‘’]/g, "'").replace(/(\s*\([^()]*\))+\s*$/, '').trim().toLowerCase(); }

  /** records (the parsed data/spells.json) -> a library to look spells up in. Anything that is not a spell record is left out. */
  function library(records) {
    const map = new Map();
    for (const r of Array.isArray(records) ? records : []) {
      if (r && typeof r === 'object' && typeof r.name === 'string' && typeof r.text === 'string' && !map.has(nameKey(r.name))) map.set(nameKey(r.name), r);
    }
    return map;
  }
  function find(lib, name) {
    if (!lib || !lib.size) return null;
    const key = nameKey(name);
    return lib.get(key) || (Object.prototype.hasOwnProperty.call(RENAMED, key) && lib.get(RENAMED[key])) || null;
  }

  /* ---------- numbers that follow the rank ---------- */

  const FUNCS = {
    floor: (a) => Math.floor(a), ceil: (a) => Math.ceil(a), max: (...a) => Math.max(...a), min: (...a) => Math.min(...a),
    gte: (a, b) => (a >= b ? 1 : 0), gt: (a, b) => (a > b ? 1 : 0), lte: (a, b) => (a <= b ? 1 : 0), lt: (a, b) => (a < b ? 1 : 0), ternary: (c, a, b) => (c ? a : b)
  };
  /* "2*5-1" -> 9: numbers with + - * / only, * and / first. NaN for anything else. */
  function sum(text) {
    const t = String(text).replace(/\s+/g, '');
    if (!/^-?[\d.]+([+\-*/]-?[\d.]+)*$/.test(t)) return NaN;
    const parts = t.match(/(?:^-|[+\-*/]-|[+\-*/])?[\d.]+/g);
    const terms = [];
    for (const p of parts) {
      const m = /^([*/+]?)(-?)([\d.]+)$/.exec(p), n = (m[2] ? -1 : 1) * Number(m[3]);
      if (m[1] === '*') terms[terms.length - 1] *= n; else if (m[1] === '/') terms[terms.length - 1] /= n; else terms.push(n);
    }
    return terms.reduce((a, b) => a + b, 0);
  }
  /* Puts the rank in a text's formulas: "(floor(@item.rank/2))d6" at rank 5 reads "2d6". Each number that comes from the
   * rank is marked while it is worked out, so brackets that have nothing to do with it are left as they are. */
  const MARK = '\u0001';
  function atRank(text, rank) {
    let t = String(text || '');
    if (!t.includes('@item.')) return t;
    return worked(t.replace(/@item\.(?:rank|level)/g, MARK + rank + MARK));
  }
  /** A formula with the character's own numbers: "(@wis + @level)" and { wis: 4, level: 10 } -> "14". A name with no number stays as it is. */
  function fillIn(formula, vars) {
    return worked(String(formula || '').replace(/@([a-z][a-z.]*)/g, (m, k) => (Number.isFinite(vars[k]) ? MARK + vars[k] + MARK : m)));
  }
  function worked(t) {
    const group = /(floor|ceil|max|min|gte|gt|lte|lt|ternary)?\(([\d\s+\-*/.,\u0001]*\u0001[\d\s+\-*/.,\u0001]*)\)/;
    for (let n = 0; n < 60; n++) {
      let changed = false;
      t = t.replace(group, (whole, fn, inner) => {
        const args = inner.split(MARK).join('').split(',').map(sum);
        if (args.some(Number.isNaN) || (!fn && args.length > 1)) return whole;
        changed = true;
        return MARK + (fn ? FUNCS[fn](...args) : args[0]) + MARK;
      });
      if (!changed) break;
    }
    t = t.replace(/(\d+)\s*\*\s*\u0001(-?\d+)\u0001/g, (m, a, b) => String(Number(a) * Number(b)));
    return t.split(MARK).join('');
  }

  /** A record's damage when cast at a rank, with its heightening: [{ formula, type }]. */
  function damageAt(record, castRank) {
    const out = [], base = record.damage || {}, h = record.heighten, rank = Math.max(1, Number(castRank) || 1), from = record.rank || 1;
    for (const k of Object.keys(base)) {
      const entry = base[k];
      if (!entry || !entry.formula) continue;
      let formula = entry.formula;
      if (h && h.type === 'interval' && h.damage && h.damage[k] && rank > from) {
        const steps = Math.floor((rank - from) / (h.interval || 1));
        for (let i = 0; i < steps; i++) formula += '+' + h.damage[k];
      } else if (h && h.type === 'fixed' && h.levels) {
        const at = Object.keys(h.levels).map(Number).filter((l) => l <= rank).sort((a, b) => b - a)
          .map((l) => h.levels[String(l)]).find((l) => l && l.damage && l.damage[k] && l.damage[k].formula);
        if (at) formula = at.damage[k].formula;
      }
      formula = atRank(formula, rank);
      // Only formulas the dice roller can read (plain NdM+X terms).
      if (/^[\dd+\-\s]+$/i.test(formula)) out.push(Object.assign({ formula: D.merge(formula.replace(/\s+/g, '')), type: entry.type || '' }, entry.persistent ? { persistent: true } : null));
    }
    return out;
  }

  /* The text gives a spell's damage at its lowest rank. On a card it is cast at a higher one, so the first mention of those
   * dice reads (and rolls) as they are there. Only for a spell with one kind of damage, where there is no doubt which is meant. */
  function damageInText(text, record, damage) {
    const base = Object.values(record.damage || {});
    if (base.length !== 1 || damage.length !== 1 || !/^\d+d\d+$/.test(base[0].formula || '') || base[0].formula === damage[0].formula) return text;
    const at = text.search(/\n\s*Heightened/), head = at < 0 ? text : text.slice(0, at);
    return head.replace(new RegExp('(^|[^\\w+-])' + base[0].formula + '(?![\\d+]|\\s*[+-]\\s*\\d)'), (m, before) => before + damage[0].formula) + (at < 0 ? '' : text.slice(at));
  }

  /* The text after "Success", "Failure" and so on at the start of a line, or undefined. */
  function resultLine(text, degree) { return (new RegExp('(?:^|\\n)[ \\t]*' + degree + '\\b([^\\n]*)').exec(text || '') || [])[1]; }
  /* A basic save by its data, or by its words (Dehydrate's data leaves it out). */
  function isBasic(sp) { return !!sp.save.basic || /\bbasic (?:Fortitude|Reflex|Will) sav/i.test(sp.text || ''); }
  /* How much of the spell's damage a result line deals: 0.5, 1 or 2 from "half", "full" and "double", or from dice of the
   * spell's own kind ("takes 4d6 mental damage" in a spell of 8d6). Whichever comes first counts, so "full damage; you regain
   * half the damage" is full. Undefined when the line says nothing about it. */
  function shareIn(line, dmg) {
    const found = [[/\bhalf\b[^.]{0,30}\bdamage\b/i, 0.5], [/\bfull\b[^.]{0,30}\bdamage\b/i, 1], [/\bdoubled?\b/i, 2]]
      .map(([re, share]) => ({ at: line.search(re), share })).filter((x) => x.at >= 0);
    const own = /^(\d+)d(\d+)/.exec((dmg && dmg.formula) || '');
    if (own) {
      const type = dmg.type && dmg.type !== 'untyped' ? dmg.type : 'damage';
      const m = new RegExp('\\b(\\d+)d' + own[2] + '(?=[.,;]|$|\\s+(?:persistent\\s+)?' + type + '\\b)', 'i').exec(line), share = m ? Number(m[1]) / Number(own[1]) : 0;
      if ([0.5, 1, 2].includes(share)) found.push({ at: m.index, share });
    }
    return found.length ? found.sort((a, b) => a.at - b.at)[0].share : undefined;
  }
  /** What each save result leaves of a spell's damage: { criticalSuccess, success, failure, criticalFailure }, each 0, 0.5, 1 or
   *  2, read from the spell's own results. Null for a basic save, which is always none, half, full and double. fixed: true when
   *  the save decides something else and the damage is dealt whatever it is (Agitate, or a sting's first wound). */
  function saveScale(lib, sp) {
    if (!sp.save || isBasic(sp)) return null;
    const r = find(lib, sp.name) || sp, rank = r.rank || 1;              // the library's text and dice are both at the lowest rank
    if (!r.save || isBasic(r) || !String(r.text || '').trim()) return null;
    const list = r === sp ? sp.damage || [] : damageAt(r, rank), dmg = list.find((d) => !d.persistent) || list[0], text = atRank(r.text, rank);
    const [none, good, bad, worst] = ['Critical Success', 'Success', 'Failure', 'Critical Failure'].map((d) => resultLine(text, d));
    const read = (line) => (line === undefined ? undefined : shareIn(line, dmg));
    const s = read(good), b = read(bad), w = read(worst);
    if (s === undefined && b === undefined && w === undefined) return { criticalSuccess: 1, success: 1, failure: 1, criticalFailure: 1, fixed: true };
    const success = s === undefined ? 0 : s;
    // "As success, but..." keeps the success; a failure beside "half damage", or with damage of its own the dice cannot give, is full
    const failure = b !== undefined ? b : /^\s*As success\b/i.test(bad || '') ? success : success === 0.5 || /\bdamage\b/i.test(bad || '') ? 1 : 0;
    return { criticalSuccess: read(none) || 0, success, failure, criticalFailure: w === undefined ? failure : w };
  }

  /** What a successful save does to a spell's persistent damage, read from its own Success line: 'half' (as a basic save),
   *  'none' ("half damage and no persistent damage", "unaffected") or 'full'. */
  function persistentOnSuccess(sp) {
    const line = sp.save ? resultLine(sp.text, 'Success') : undefined;
    if (line !== undefined && /\bno persistent\b/i.test(line)) return 'none';                 // (Acid Grip says so beside a basic save)
    if (line === undefined || isBasic(sp)) return 'half';
    if (/\bunaffected\b/i.test(line)) return 'none';
    if (/\bhalf (?:the |that )?(?:damage|persistent)/i.test(line)) return 'half';
    return /\bpersistent\b/i.test(line) || !/\bdamage\b/i.test(line) ? 'full' : 'none';      // (a line about something else leaves the damage alone)
  }
  /** Marks the persistent part of a spell imported before it was kept, when its damage is the library's, dice for dice. */
  function markPersistent(lib, sp) {
    const own = sp.damage || [], r = own.length ? find(lib, sp.name) : null;
    for (const d of own) if (d.type === 'bleed') d.persistent = true;
    if (!r || !Object.values(r.damage || {}).some((d) => d.persistent)) return;
    const known = damageAt(r, Math.max(1, Number(sp.castRank) || Number(sp.rank) || r.rank || 1));
    if (known.length === own.length && known.every((d, i) => d.formula === own[i].formula && d.type === own[i].type)) known.forEach((d, i) => { if (d.persistent) own[i].persistent = true; });
  }

  /** A spell as it is on a card (name, rank, castRank, uses...) with what it does from the library, or the same spell when
   *  the library does not have it. */
  function fill(lib, sp) {
    const r = find(lib, sp.name);
    if (!r) return sp;
    const rank = Math.max(1, Number(sp.castRank) || Number(sp.rank) || r.rank || 1);
    const renamed = nameKey(r.name) !== nameKey(sp.name) ? 'Remastered as ' + r.name + '.\n' : '';
    const damage = damageAt(r, rank);
    return Object.assign({}, sp, {
      traits: r.traits || [], time: r.time || '', range: r.range || '', area: r.area || '', target: r.target || '', duration: r.duration || '',
      save: r.save || null, damage, text: renamed + damageInText(atRank(r.text, rank), r, damage)
    });
  }
  /** A PC's spellcasting with every spell the library knows filled in: their files only name the spells. */
  function fillAll(lib, spellcasting) { return (spellcasting || []).map((en) => Object.assign({}, en, { spells: (en.spells || []).map((sp) => fill(lib, sp)) })); }

  /** A caster's cantrips at the rank they are cast: half the caster's level, rounded up. The creature files give them at rank 1,
   *  with the dice of before the Remaster (1d4 and the casting modifier, which the dice cannot hold), so one that deals damage is
   *  taken whole from the library, where the words and the dice agree. One with a higher rank written down (a PC's) keeps it. */
  function heightenCantrips(lib, spellcasting, level) {
    const half = Math.max(1, Math.ceil((Number(level) || 0) / 2));
    return (spellcasting || []).map((en) => ((en.spells || []).some((sp) => sp.cantrip) ? Object.assign({}, en, { spells: en.spells.map((sp) => {
      if (!sp.cantrip) return sp;
      const at = Object.assign({}, sp, { castRank: Math.max(half, Number(sp.castRank) || 1) }), r = find(lib, sp.name);
      return r && Object.keys(r.damage || {}).length ? fill(lib, at) : at;
    }) }) : en));
  }

  /** A PC's sheet with its spells put right. Pathbuilder's PDFs list class spells such as Create Thrall or Force Fang as
   *  actions with no text. Those go with the focus spells, where Pathbuilder itself shows them and where they can be rolled;
   *  a save "against your spell DC" in an ability's text gets its number, so that can be rolled too. */
  function pcSpells(lib, sheet) {
    const casting = sheet.spellcasting || [], numbers = casting.filter((en) => Number.isFinite(en.dc));
    const focus = casting.find((en) => kindOf(en) === 'focus');
    const caster = (focus && Number.isFinite(focus.dc) ? focus : null) || numbers.reduce((a, b) => (!a || b.dc > a.dc ? b : a), null);
    const rank = Math.max(1, Math.ceil((Number(sheet.level) || 1) / 2)), moved = [], abilities = [];
    for (const ab of sheet.abilities || []) {
      const r = caster && !String(ab.text || '').trim() ? find(lib, ab.name) : null;
      if (r && (r.traits || []).some((t) => t === 'focus' || t === 'cantrip')) {
        if (!focus || !(focus.spells || []).some((sp) => nameKey(sp.name) === nameKey(ab.name))) moved.push({ name: ab.name, rank: r.cantrip ? 0 : rank, cantrip: !!r.cantrip, castRank: rank, uses: null, traits: [], time: '', range: '', area: '', save: null, damage: [], text: '' });
      } else if (caster && /against your spell DC/i.test(ab.text || '')) {
        abilities.push(Object.assign({}, ab, { text: ab.text.replace(/\bbasic (Fortitude|Reflex|Will) (save|saving throw) against your spell DC\b(?! \d)/gi, 'DC ' + caster.dc + ' basic $1 $2') }));
      } else abilities.push(ab);
    }
    if (!moved.length) return Object.assign({}, sheet, { abilities });
    const into = focus || { name: 'Focus Spells', tradition: caster.tradition || '', type: 'focus', dc: caster.dc, attack: caster.attack, spells: [] };
    const filled = Object.assign({}, into, { spells: (into.spells || []).concat(moved) });
    return Object.assign({}, sheet, { abilities, spellcasting: focus ? casting.map((en) => (en === focus ? filled : en)) : casting.concat([filled]) });
  }

  /* The line under a spell's name: "Cast 2 actions. Range 30 feet. Targets 1 creature." A time with a unit is as it is. */
  function facts(sp) {
    const time = String(sp.time || '').trim();
    const cast = time === '1' ? '1 action' : /^\d( (to|or) \d)?$/.test(time) ? time + ' actions' : /^\d to \d rounds$/.test(time) ? time.replace(' to', ' actions to') : time === 'free' ? 'free action' : time;
    return [['Cast', cast], ['Range', sp.range], ['Area', sp.area], ['Targets', sp.target], ['Duration', sp.duration]]
      .filter((f) => f[1]).map((f) => f[0] + ' ' + String(f[1]).replace(/\.$/, '') + '.').join(' ');
  }

  /* ---------- the kinds of spellcasting (the tabs) ---------- */

  const KINDS = [
    { key: 'prepared', label: 'Prepared' }, { key: 'spontaneous', label: 'Spontaneous' }, { key: 'innate', label: 'Innate' },
    { key: 'item', label: 'Wand / Staff' }, { key: 'focus', label: 'Focus' }, { key: 'ritual', label: 'Rituals' }, { key: 'other', label: 'Other' }
  ];
  /* Pathbuilder gives its staves and wands a type of their own only in the name ("Other Spells (Staves etc)", type prepared),
   * so the name is looked at first. */
  function kindOf(en) {
    const name = String((en && en.name) || ''), type = String((en && en.type) || '').toLowerCase();
    if (/\b(stav(e|es)|staff|staffs|wands?|scrolls?)\b/i.test(name) || type === 'items') return 'item';
    if (type === 'focus' || /\bfocus spells?\b/i.test(name)) return 'focus';
    if (type === 'ritual' || /\brituals?\b/i.test(name)) return 'ritual';
    return KINDS.some((k) => k.key === type) ? type : 'other';
  }
  /** The kinds a creature has, in order: [{ key, label, count }] (count: its spells). */
  function kindsIn(spellcasting) {
    return KINDS.map((k) => {
      const own = (spellcasting || []).filter((en) => kindOf(en) === k.key);
      return { key: k.key, label: k.label, entries: own.length, count: own.reduce((n, en) => n + (en.spells || []).length, 0) };
    }).filter((k) => k.entries).map((k) => ({ key: k.key, label: k.label, count: k.count }));
  }

  return { nameKey, library, find, atRank, fillIn, damageAt, fill, fillAll, heightenCantrips, saveScale, persistentOnSuccess, markPersistent, pcSpells, facts, kindOf, kindsIn, KINDS, RENAMED };
});
