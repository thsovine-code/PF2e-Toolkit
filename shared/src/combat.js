/* The arithmetic and wording of combat results, with no screen or state in it: hit points, how a save or an attack
 * turns into damage, and the log entries that describe it. app.js rolls the dice and changes the creatures; this
 * decides what the numbers mean. Works in Node (require) and in the browser (window.PF2ECombat). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules'), require('./damage-text'));
  else root.PF2ECombat = factory(root.PF2ERules, root.PF2EDamageText);
})(typeof self !== 'undefined' ? self : this, function (R, DT) {
  const ARROW = ' \u2192 ';
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

  /* ----- hit points ----- */
  function creatureDamage(hp, amount) {
    const after = Math.max(0, hp - amount);
    return { before: hp, after, down: hp > 0 && after === 0 };
  }
  function creatureDamageText(name, amount, r) {
    if (amount <= 0) return name + ' takes no damage.';
    return name + ' takes ' + amount + ' damage: HP ' + r.before + ARROW + r.after + (r.after === 0 ? ' (down)' : '');
  }
  /* Temporary HP soaks up damage first. */
  function pcDamage(hp, temp, amount) {
    const t = Number(temp) || 0;
    const absorbed = Math.min(t, amount);
    return { before: hp, hp: Math.max(0, hp - (amount - absorbed)), temp: t - absorbed, absorbed };
  }
  function pcDamageText(name, amount, r) {
    if (amount <= 0) return name + ' takes no damage.';
    return name + ' takes ' + amount + ' damage' + (r.absorbed ? ' (' + r.absorbed + ' absorbed by temp HP)' : '') + ': HP ' + r.before + ARROW + r.hp + (r.hp === 0 ? ' (down)' : '');
  }
  /* Healing stops at the maximum and never adds temporary HP. */
  function heal(hp, max, amount) {
    const next = Math.min(max, hp + amount);
    return { before: hp, next, gained: next - hp, full: next === max };
  }
  function healText(name, r) {
    if (r.gained === 0) return name + ' is already at full HP.';
    return name + ' regains ' + r.gained + ' HP: HP ' + r.before + ARROW + r.next + (r.full ? ' (full)' : '');
  }

  /* ----- checks ----- */
  const isHit = (degree) => degree === 'success' || degree === 'criticalSuccess';
  const missText = (degree) => (degree === 'failure' ? 'Miss. No damage.' : 'Critical miss. No damage.');

  /* The log entry for an attack roll or a save: what was rolled, against what, and the degree it reached. */
  function checkEntry(o) {
    return {
      kind: 'attack', who: o.who, title: o.title, natural: o.res.natural, base: o.evaluation.base, mods: o.evaluation.modifiers,
      total: o.res.total, dc: o.dc, vs: o.vs, degree: o.res.degree, degreeLabel: R.DEGREE_LABELS[o.res.degree], damage: null, applied: ''
    };
  }

  /* The flat check against a concealed or hidden target: the line it adds to the attack, and the entry for when it fails and
   * nothing else is rolled. */
  function flatCheckLine(need, res) { return 'Flat check (' + need.label + ', DC ' + need.dc + '): ' + res.total + ', ' + (isHit(res.degree) ? 'passed.' : 'failed.'); }
  function flatMissEntry(o) {
    return { kind: 'check', who: o.who, title: o.title, natural: o.res.natural, base: 0, mods: [], total: o.res.total, dc: o.need.dc, vs: '',
      degree: 'failure', degreeLabel: 'Flat check failed', applied: o.need.label + ' target: ' + o.lost };
  }

  /* ----- damage ----- */
  const BASIC_EFFECT = { criticalSuccess: 'no damage', success: 'half damage, rounded down', failure: 'full damage', criticalFailure: 'double damage' };
  const AFFLICTION_EFFECT = { criticalSuccess: 'no effect', success: 'no effect', failure: 'takes this stage', criticalFailure: 'takes this stage (the affliction may advance further)' };
  const SHARE_EFFECT = { 0: 'no damage', 0.5: 'half damage, rounded down', 1: 'full damage', 2: 'double damage' };
  /* scale: what each result leaves of the damage, for a save that is not a basic one. */
  function saveNote(statistic, basic, degree, rolled, scale) {
    if (scale) return cap(statistic) + ' save, ' + R.DEGREE_LABELS[degree] + ': ' + (scale.fixed ? 'the damage does not depend on it' : SHARE_EFFECT[scale[degree]]) + (rolled === null ? '' : ' (rolled ' + rolled + ')');
    const isBasic = basic !== false;
    return (isBasic ? 'Basic ' : 'Affliction ') + cap(statistic) + ' save, ' + R.DEGREE_LABELS[degree] + ': ' + (isBasic ? BASIC_EFFECT : AFFLICTION_EFFECT)[degree] + (rolled === null ? '' : ' (rolled ' + rolled + ')');
  }
  const IMMUNE_CRIT_NOTE = 'Immune to critical hits: treated as a normal hit';

  /* One damage roll shared by several targets: a critical hit doubles it for that target only. */
  function sharedDamage(shared, crit) {
    const dmg = Object.assign({}, shared, { crit: !!crit });
    if (crit) {
      dmg.byType = shared.byType.map((p) => ({ type: p.type, amount: p.amount * 2 }));
      dmg.total = shared.total * 2;
      dmg.persistent = (shared.persistent || []).map((p) => Object.assign({}, p, { formula: R.doubledFormula(p.formula) }));
    }
    return dmg;
  }

  /* Two damage rolls that count as one, for Strikes whose damage is added together before resistances and weaknesses. */
  function mergeDamage(a, b) {
    const byType = a.byType.map((p) => Object.assign({}, p));
    for (const p of b.byType) { const same = byType.find((x) => x.type === p.type); if (same) same.amount += p.amount; else byType.push(Object.assign({}, p)); }
    const joined = (k) => (a[k] || []).concat(b[k] || []);
    return { total: a.total + b.total, crit: a.crit && b.crit, byType, pieces: joined('pieces'), extras: joined('extras'), mods: joined('mods'), persistent: joined('persistent') };
  }

  /* Turns a damage roll into what the target takes: scaled by its save (if any), then resistances, weaknesses and immunities.
   * Fills in dmg.final and dmg.notes and returns the defenses result. */
  function finishDamage(dmg, o) {
    const notes = (o.notes || []).slice();
    let parts = dmg.byType;
    if (o.save) {
      parts = DT.scaleBySave(dmg.byType, o.degree, o.save.basic, o.save.scale);
      notes.push(saveNote(o.save.statistic, o.save.basic, o.degree, (dmg.persistent || []).length && !dmg.pieces.length ? null : dmg.total, o.save.scale));
    }
    const after = R.applyDefenses(parts, o.defenses, { crit: !!o.crit });
    dmg.final = after.total;
    dmg.notes = notes.concat(after.notes);
    return after;
  }

  /* ----- log entries ----- */
  function rollEntry(o) {
    const d = o.dmg;
    return { kind: 'roll', who: o.who, title: o.title, total: d.total, final: o.final, word: o.word, pieces: d.pieces, extras: d.extras, mods: d.mods, notes: d.notes, applied: o.applied };
  }
  function healEntry(o) {
    return { kind: 'roll', who: o.who, title: o.title, total: o.total, final: null, word: 'healing', pieces: [{ formula: o.formula, type: '', dice: o.dice, flat: 0 }], extras: [], mods: [], notes: [], applied: o.applied };
  }
  /* HP typed by hand ("-12", "+8" or a new number) logs as damage or healing, in the same words as applied damage.
   * absorbed is the temp HP a PC's typed damage used up, so the line can say so. */
  function hpEditEntry(name, before, after, max, absorbed) {
    const soaked = Number(absorbed) || 0;
    const lost = before - after + soaked;
    const applied = lost > 0
      ? (soaked ? pcDamageText(name, lost, { before, hp: after, absorbed: soaked }) : creatureDamageText(name, lost, { before, after }))
      : healText(name, { before, next: after, gained: after - before, full: after === max });
    return { kind: 'roll', who: name, title: 'HP typed by hand', total: lost > 0 ? lost : after - before, final: null, word: lost > 0 ? 'damage' : 'healing', pieces: [], extras: [], mods: [], notes: [], applied };
  }
  /* The per-target lines of an area effect, from the entries each target produced. */
  function areaRows(entries, healing) {
    return entries.map((e) => ({
      name: e.targetName,
      check: e.kind === 'attack' ? e.total + ' vs ' + e.vs + ' ' + e.dc : '',
      degreeLabel: e.degreeLabel || '',
      degree: e.degree || '',                 // colours the outcome badge
      final: e.kind === 'skip' ? null : (e.damage ? e.damage.final : (e.final !== undefined && e.final !== null ? e.final : null)),
      word: healing ? 'healing' : 'damage',
      notes: e.damage ? e.damage.notes : (e.notes || []),
      applied: [e.flat, e.applied].filter(Boolean).join(' ')
    }));
  }

  /* Pathbuilder names a weapon with all its runes and its material: "+2 Striking (Greater) Fearsome (Greater) Grievous
   * Cold Iron (Low-Grade) Guisarme". In the roll log that hides what matters, so the front is cut down to the weapon.
   * Only names that start with a potency rune (+1 to +4) lose rune words, so a creature's "Frost Breath" is safe; a
   * material with its grade is dropped from the front of any name. Works on a whole log title too. */
  const RUNE_WORDS = ['Striking', 'Fearsome', 'Grievous', 'Flaming', 'Frost', 'Shock', 'Corrosive', 'Thundering', 'Holy', 'Unholy', 'Keen', 'Returning', 'Shifting', 'Ghost Touch', 'Wounding', 'Vorpal', 'Speed', 'Disrupting', 'Anarchic', 'Axiomatic', 'Brilliant', 'Bane', 'Spell-Storing', 'Spell Reservoir', 'Impactful', 'Astral', 'Crushing', 'Hauling', 'Kinetic', 'Pacifying', 'Serrated', 'Swarming', 'Merciful', 'Ancestral Echoing', 'Authorized', 'Called', 'Conducting', 'Decaying', 'Extending', 'Hopeful', 'Majestic', 'Bloodbane', 'Bloodthirsty', 'Demolishing', 'Energizing', 'Giant-Killing', 'Earthbinding', 'Ashen', 'Coating', 'Fanged', 'Underwater', 'Cunning', 'Dancing', 'Greater', 'Major', 'Lesser', 'Moderate', 'True'];
  const MATERIALS = ['Cold Iron', 'Silver', 'Adamantine', 'Mithral', 'Dawnsilver', 'Orichalcum', 'Darkwood', 'Duskwood', 'Sovereign Steel', 'Djezet', 'Inubrix', 'Siccatite', 'Abysium', 'Noqual', 'Peachwood', 'Sisterstone', 'Warpglass', 'Dragonhide', 'Keep Stone', 'Keep-Stone', 'Sloughstone', 'Throneglass'];
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');
  const GRADE = '(?:\\s*\\((?:Low|Standard|High)-Grade\\))';
  const RUNE_RE = new RegExp('^(?:' + RUNE_WORDS.map(esc).join('|') + ')(?:\\s*\\([^)]*\\))?\\s+');
  const MAT_RE = new RegExp('^(?:' + MATERIALS.map(esc).join('|') + ')' + GRADE + '?\\s+');
  const MAT_GRADED_RE = new RegExp('^(?:' + MATERIALS.map(esc).join('|') + ')' + GRADE + '\\s+');
  /* The weapon and what was cut off its front: { name: 'Guisarme', runes: ['+2', 'Striking (Greater)', ..., 'Cold Iron (Low-Grade)'] }. */
  function splitWeaponName(full) {
    const original = String(full || '');
    let s = original;
    const runes = [];
    const take = (m) => { runes.push(m[0].trim()); s = s.slice(m[0].length); };
    const potency = /^\+[1-4]\s+/.exec(s);
    if (potency) {
      take(potency);
      for (let guard = 0; guard < 12; guard++) {
        const m = RUNE_RE.exec(s) || MAT_RE.exec(s);
        if (!m) break;
        take(m);
      }
    } else {
      const m = MAT_GRADED_RE.exec(s);
      if (m) take(m);
    }
    return s.trim() ? { name: s, runes } : { name: original, runes: [] };
  }
  function shortWeaponName(name) { return splitWeaponName(name).name; }
  /* Trait slugs that only repeat a rune or material from the byline ("fearsome-greater", "cold-iron-low-grade"). */
  function runeSlugs(runes) {
    return (runes || []).filter((r) => !/^\+\d$/.test(r)).map((r) => r.toLowerCase().replace(/[()]/g, '').trim().replace(/\s+/g, '-'));
  }
  return { shortWeaponName, splitWeaponName, runeSlugs, creatureDamage, creatureDamageText, pcDamage, pcDamageText, heal, healText, isHit, missText, flatCheckLine, flatMissEntry, checkEntry, saveNote, IMMUNE_CRIT_NOTE, sharedDamage, mergeDamage, finishDamage, rollEntry, healEntry, hpEditEntry, areaRows };
});
