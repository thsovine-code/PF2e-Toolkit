/* Finds dice expressions in ability and spell text and works out what each one is.
 * Works in Node (require) and in the browser (window.PF2EDamageText).
 *
 * parse(text) returns a list of segments in reading order:
 *   { type: 'text', text }
 *   { type: 'roll', raw, formula, kind, dmgType, persistent, save, label }
 *
 * kind:  'damage'     dice followed by a damage type or the word damage ("15d6 fire damage")
 *        'healing'    dice followed by healing / Hit Points ("regains (10d8+80) Hit Points")
 *        'persistent' persistent damage: rolled and logged, never applied
 *        'plain'      any other dice (durations, recharge timers, "roll 1d6 on the list")
 * area:  true when the wording means a shape or "each creature" (several targets can be picked).
 * entries: for damage joined by "and" under one save, every { formula, type } in the effect, else null.
 * save:  { statistic: 'fortitude'|'reflex'|'will', dc: number|null, basic: true } or null.
 *        Every save found beside damage is treated as a basic save (as the GM asked).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EDamageText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const TYPES = ['bludgeoning', 'piercing', 'slashing', 'acid', 'cold', 'electricity', 'fire', 'force', 'sonic',
    'spirit', 'vitality', 'void', 'positive', 'negative', 'poison', 'bleed', 'mental', 'untyped',
    'good', 'evil', 'lawful', 'chaotic'];
  const TYPE_RE = TYPES.join('|');
  const FORMULA_OK = /^\d*d\d+(?:[+-]\d+)?$/;

  const SAVE_NAMES = { fortitude: 'fortitude', reflex: 'reflex', will: 'will' };
  const SAVE_FWD = [
    /DC\s*(\d+)\s*(?:basic\s+)?(fortitude|reflex|will)/i,
    /(?:basic\s+)?(fortitude|reflex|will)\s+(?:save\s+)?DC\s*(\d+)/i,
    /basic\s+(fortitude|reflex|will)\s+save/i
  ];

  /* Wording that means the effect hits everything in a shape, so several targets can be picked. */
  const AREA_RE = /\b(?:each|all|every|any) (?:other )?(?:creatures?|enemies|enemy|foes?|allies|ally|targets?|PCs?)\b|\bcreatures? (?:in|within|inside)\b|\b(?:cone|line|burst|emanation|cylinder)\b/i;
  /* What may sit between two damage expressions for them to be one effect: "4d6 fire damage and 4d6 acid damage". */
  const JOIN_RE = new RegExp('^\\s*(?:persistent\\s+)?(?:(?:' + TYPE_RE + ')\\s+)?(?:(?:precision|splash)\\s+)?(?:damage)?\\s*(?:,\\s*(?:and|plus)|,|and|plus|\\+)\\s*(?:an additional\\s+)?$', 'i');

  function sameSave(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.statistic === b.statistic && a.dc === b.dc;
  }

  function cleanFormula(s) { return String(s).replace(/[\s()]/g, '').toLowerCase().replace(/^d/, '1d'); }

  /* Reads a save from a stretch of text. Returns { statistic, dc, basic: true } or null. */
  function findSave(chunk, last) {
    let best = null;
    for (const re of SAVE_FWD) {
      const g = new RegExp(re.source, 'gi');
      let m;
      while ((m = g.exec(chunk)) !== null) {
        let statistic, dc = null;
        if (/^dc/i.test(re.source)) { dc = parseInt(m[1], 10); statistic = m[2]; }
        else if (m[2] && /^\d+$/.test(m[2])) { statistic = m[1]; dc = parseInt(m[2], 10); }
        else statistic = m[1];
        const hit = { at: m.index, save: { statistic: SAVE_NAMES[statistic.toLowerCase()], dc, basic: true } };
        if (!best || (last ? hit.at > best.at : hit.at < best.at)) best = hit;
        if (!last) break;
      }
    }
    return best ? best.save : null;
  }

  /* Classifies the dice that end at `end` by what follows them. */
  function classify(text, end) {
    const tail = text.slice(end, end + 70);
    const m = new RegExp('^\\s*(?:(persistent)\\s+)?(?:(' + TYPE_RE + ')\\b\\s*)?(?:(?:precision|splash)\\s+)?(damage|healing|hit points|hp)?', 'i').exec(tail);
    if (!m) return { kind: 'plain' };
    const persistent = !!m[1], type = m[2] ? m[2].toLowerCase() : '', word = m[3] ? m[3].toLowerCase() : '';
    if (word === 'healing' || word === 'hit points' || word === 'hp') {
      if (!type && !persistent) return { kind: 'healing', dmgType: '' };
    }
    if (persistent && (type || word)) return { kind: 'persistent', dmgType: type };
    if (type || word === 'damage') return { kind: 'damage', dmgType: type };
    return { kind: 'plain' };
  }

  function parseParagraph(para, stageSave) {
    // 1) Foundry inline rolls: [[/gmr 1d4 #rounds]]{1d4 rounds}
    // 2) bare dice such as 2d6, (3d6+10), 1d12 + 14
    const re = /\[\[\/(?:gm)?b?r\s+([^\]#]+?)\s*(?:#([^\]]*))?\]\](?:\{([^}]*)\})?|\(?\b(\d*d\d+(?:\s*[+-]\s*\d+)?)\)?/gi;
    const found = [];
    let m;
    while ((m = re.exec(para)) !== null) {
      if (m[1] !== undefined) {
        const formula = cleanFormula(m[1]);
        if (!FORMULA_OK.test(formula)) continue;
        found.push({ start: m.index, end: re.lastIndex, raw: m[3] || m[2] || m[1], formula, kind: 'plain', dmgType: '', label: (m[2] || m[3] || '').trim() });
      } else {
        const formula = cleanFormula(m[4]);
        if (!FORMULA_OK.test(formula)) continue;
        // keep a trailing ")" with a leading "(" so the chip shows "(3d6+10)"
        const c = classify(para, re.lastIndex);
        let start = m.index, raw = m[0];
        if (raw.startsWith('(') && !raw.endsWith(')')) { raw = raw.slice(1); start += 1; }   // an unmatched "(" is not part of the roll
        found.push({ start, end: re.lastIndex, raw, formula, kind: c.kind, dmgType: c.dmgType || '', label: '' });
      }
    }
    // a save beside each damage expression: first one after it (before the next dice), else the last one before it in its sentence
    found.forEach((f, i) => {
      f.save = null;
      f.persistent = f.kind === 'persistent';
      if (f.kind !== 'damage') return;
      const nextDamage = found.slice(i + 1).find((g) => g.kind === 'damage');
      const nextStart = nextDamage ? nextDamage.start : para.length;
      const after = para.slice(f.end, Math.min(nextStart, f.end + 220));
      f.save = findSave(after, false);
      if (!f.save && stageSave && /^\s*Stage\s+\d+/i.test(para)) {
        // an affliction: "Saving Throw DC 38 Fortitude" up top covers each "Stage N ... damage" line
        f.save = { statistic: stageSave.statistic, dc: stageSave.dc, basic: false, affliction: true };
        return;
      }
      if (!f.save) {
        const sentenceStart = Math.max(para.lastIndexOf('. ', f.start), para.lastIndexOf('\n', f.start), -1) + 1;
        const prevEnd = i > 0 ? found[i - 1].end : 0;
        const before = para.slice(Math.max(sentenceStart, prevEnd, f.start - 160), f.start);
        f.save = findSave(before, true);
      }
    });
    // area wording anywhere in the paragraph, for damage and healing
    const area = AREA_RE.test(para);
    // two damage expressions joined by "and" with the same save are one effect (one save, both rolled)
    let group = [];
    const closeGroup = () => {
      if (group.length) {
        const entries = group.map((g) => ({ formula: g.formula, type: g.dmgType }));
        const save = (group.find((g) => g.save) || {}).save || null;   // a save after the last one covers them all
        if (group.length > 1) group.forEach((g) => { g.entries = entries; g.save = save; });
      }
      group = [];
    };
    found.forEach((f, i) => {
      f.area = (f.kind === 'damage' || f.kind === 'healing') && area;
      f.entries = null;
      if (f.kind !== 'damage') { closeGroup(); return; }
      const prev = i > 0 ? found[i - 1] : null;
      const joined = prev && prev.kind === 'damage' && group.length && JOIN_RE.test(para.slice(prev.end, f.start)) && (!group[0].save || !f.save || sameSave(group[0].save, f.save));
      if (!joined) closeGroup();
      group.push(f);
    });
    closeGroup();
    // a group of one is not a group
    const out = [];
    let pos = 0;
    for (const f of found) {
      if (f.start > pos) out.push({ type: 'text', text: para.slice(pos, f.start) });
      out.push({ type: 'roll', raw: f.raw, formula: f.formula, kind: f.kind, dmgType: f.dmgType, persistent: f.persistent, save: f.save, label: f.label, area: f.area, entries: f.entries });
      pos = f.end;
    }
    if (pos < para.length) out.push({ type: 'text', text: para.slice(pos) });
    return out;
  }

  /* Paragraphs are separated by blank lines. "Heightened" paragraphs describe how amounts grow, so they get no rolls. */
  function parse(text) {
    const src = String(text === undefined || text === null ? '' : text);
    const out = [];
    const parts = src.split(/(\n\s*\n)/);
    const header = /Saving Throw\s+(?:DC\s*)?(\d+)\s*(?:basic\s+)?(Fortitude|Reflex|Will)/i.exec(src);
    const stageSave = header ? { statistic: header[2].toLowerCase(), dc: parseInt(header[1], 10) } : null;
    for (const part of parts) {
      if (/^\n\s*\n$/.test(part) || !part) { out.push({ type: 'text', text: part }); continue; }
      if (/^\s*heightened/i.test(part)) { out.push({ type: 'text', text: part }); continue; }
      out.push(...parseParagraph(part, stageSave));
    }
    return out;
  }

  /* Only the roll segments, numbered in order (handy for tests and for choosing between several). */
  function rolls(text) { return parse(text).filter((s) => s.type === 'roll'); }

  /* Half damage rounds down; a critical failure doubles; a critical success takes none. */
  const SAVE_MULTIPLIER = { criticalSuccess: 0, success: 0.5, failure: 1, criticalFailure: 2 };
  const AFFLICTION_MULTIPLIER = { criticalSuccess: 0, success: 0, failure: 1, criticalFailure: 1 };
  /* scale: the multipliers of a spell whose save is not a basic one (saveScale in spells.js). */
  function scaleBySave(byType, degree, basic, scale) {
    const mult = (scale || (basic === false ? AFFLICTION_MULTIPLIER : SAVE_MULTIPLIER))[degree];
    return (byType || []).map((p) => ({ type: p.type, amount: Math.floor(p.amount * mult) }));
  }

  /** Persistent damage ([{ formula, type }]) after a save against what deals it: doubled on a critical failure, none on a
   *  critical success, and on a success what the effect says (onSuccess: 'half', 'none' or 'full'). Half of dice cannot be
   *  written as dice, so it is marked half and halved when rolled. */
  function persistentAfterSave(list, degree, onSuccess, double) {
    if (degree === 'criticalSuccess' || (degree === 'success' && onSuccess === 'none')) return [];
    if (degree === 'criticalFailure') return (list || []).map((p) => Object.assign({}, p, { formula: double(p.formula) }));
    if (degree !== 'success' || onSuccess === 'full') return list || [];
    return (list || []).map((p) => (/^\d+$/.test(p.formula) ? Object.assign({}, p, { formula: String(Math.floor(Number(p.formula) / 2)) }) : Object.assign({}, p, { half: true }))).filter((p) => p.formula !== '0');
  }

  return { parse, rolls, persistentAfterSave, scaleBySave, SAVE_MULTIPLIER, AFFLICTION_MULTIPLIER, TYPES };
});
