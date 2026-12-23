/* Pathfinder 2e rules helpers. Works in Node (require) and in the browser (window.PF2ERules).
 *
 * Core idea: every roll or DC is a base number plus a list of modifiers. Each modifier has a
 * type (circumstance, item, status, untyped). For each typed category only the highest bonus
 * and the worst penalty apply. Untyped modifiers always stack.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2ERules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MODIFIER_TYPES = ['circumstance', 'item', 'status', 'untyped'];

  /* ---------- Modifier stacking ---------- */

  /**
   * mods: [{ label, type, value }]
   * Returns { total, modifiers: [{label, type, value, applied, reason}] }
   * "applied: false" entries are the ones lost to the stacking rule. fx: which effect a modifier came from (effects.js), kept.
   */
  function resolveModifiers(mods) {
    const list = (mods || [])
      .filter((m) => m && Number.isFinite(m.value) && m.value !== 0)
      .map((m) => Object.assign(m.fx ? { fx: m.fx } : {}, {
        label: m.label,
        type: MODIFIER_TYPES.includes(m.type) ? m.type : 'untyped',
        value: m.value,
        applied: !m.excluded,
        reason: m.excluded || undefined
      }));

    for (const type of MODIFIER_TYPES) {
      if (type === 'untyped') continue;
      const ofType = list.filter((m) => m.type === type && m.applied);
      const bonuses = ofType.filter((m) => m.value > 0);
      const penalties = ofType.filter((m) => m.value < 0);
      keepOnly(bonuses, (a, b) => b.value - a.value, type, 'bonus');
      keepOnly(penalties, (a, b) => a.value - b.value, type, 'penalty');
    }
    const total = list.filter((m) => m.applied).reduce((sum, m) => sum + m.value, 0);
    return { total, modifiers: list };
  }

  function keepOnly(group, sorter, type, noun) {
    if (group.length < 2) return;
    const sorted = group.slice().sort(sorter);
    // Ties: the first listed stays; the rest are ignored.
    for (let i = 1; i < sorted.length; i++) {
      sorted[i].applied = false;
      sorted[i].reason = 'Only the highest ' + type + ' ' + noun + ' applies';
    }
  }

  /* ---------- Degrees of success ---------- */

  const DEGREES = ['criticalFailure', 'failure', 'success', 'criticalSuccess'];
  const DEGREE_LABELS = {
    criticalFailure: 'Critical Failure',
    failure: 'Failure',
    success: 'Success',
    criticalSuccess: 'Critical Success'
  };

  function degreeOfSuccess(total, dc, natural) {
    let step;
    if (total >= dc + 10) step = 3;
    else if (total >= dc) step = 2;
    else if (total <= dc - 10) step = 0;
    else step = 1;
    if (natural === 20) step = Math.min(3, step + 1);
    else if (natural === 1) step = Math.max(0, step - 1);
    return DEGREES[step];
  }

  /* ---------- Targets and abilities ----------
   * A "target" describes what is being rolled so conditions and effects know whether they apply:
   *   { kind: 'ac'|'save'|'perception'|'skill'|'strike'|'spellAttack'|'spellDC'|'classDC'|'damage',
   *     key: 'fortitude'|'athletics'|..., ability: 'str'|'dex'|'con'|'int'|'wis'|'cha'|'mental' }
   */
  const SKILL_ABILITY = {
    acrobatics: 'dex', arcana: 'int', athletics: 'str', crafting: 'int', deception: 'cha',
    diplomacy: 'cha', intimidation: 'cha', medicine: 'wis', nature: 'wis', occultism: 'int',
    performance: 'cha', religion: 'wis', society: 'int', stealth: 'dex', survival: 'wis', thievery: 'dex'
  };
  const SAVE_ABILITY = { fortitude: 'con', reflex: 'dex', will: 'wis' };

  function skillTarget(name) {
    const key = String(name).toLowerCase();
    return { kind: 'skill', key, ability: SKILL_ABILITY[key] || 'int' }; // lore skills are Int-based
  }
  function saveTarget(name) { return { kind: 'save', key: name, ability: SAVE_ABILITY[name] }; }
  function acTarget() { return { kind: 'ac', key: 'ac', ability: 'dex' }; }
  function perceptionTarget() { return { kind: 'perception', key: 'perception', ability: 'wis' }; }
  function strikeTarget(strike) {
    if (strike.spellAttack) return { kind: 'strike', key: strike.id, ability: 'mental' };          // a thrall's: made with a spell attack modifier
    const ranged = strike.attackType === 'ranged';
    const finesse = (strike.traits || []).includes('finesse');
    const unarmed = (strike.traits || []).includes('unarmed');
    return Object.assign({ kind: 'strike', key: strike.id, ability: strike.ability || (ranged || finesse ? 'dex' : 'str') }, unarmed ? { unarmed } : null);
  }
  function damageTarget(strike) {
    // Only Strength-based (non-finesse melee) damage is affected by enfeebled.
    if (strike.spellAttack) return { kind: 'damage', key: strike.id, ability: null };
    const ranged = strike.attackType === 'ranged';
    return { kind: 'damage', key: strike.id, ability: strike.ability || (ranged ? 'dex' : 'str') };      // ability: some battle forms' attacks are Dexterity based
  }
  function spellAttackTarget() { return { kind: 'spellAttack', key: 'spellAttack', ability: 'mental' }; }
  /** A kineticist's impulse attack: Constitution's, and no spell attack for what helps those. */
  function impulseTarget() { return { kind: 'spellAttack', key: 'impulse', ability: 'con' }; }
  function spellDcTarget() { return { kind: 'spellDC', key: 'spellDC', ability: 'mental' }; }
  /** ability: the class's key ability, so clumsy lowers a rogue's class DC. */
  function classDcTarget(ability) { return { kind: 'classDC', key: 'classDC', ability: ability || null }; }

  const ATTACK_KINDS = ['strike', 'spellAttack'];
  // "Checks and DCs" for frightened/sickened: everything except damage rolls.
  const CHECK_OR_DC_KINDS = ['ac', 'save', 'perception', 'skill', 'strike', 'spellAttack', 'spellDC', 'classDC'];

  function abilityMatches(conditionAbility, targetAbility) {
    if (!targetAbility) return false;
    if (conditionAbility === 'mental') return ['int', 'wis', 'cha', 'mental'].includes(targetAbility);
    return conditionAbility === targetAbility;
  }

  /* ---------- Conditions ----------
   * Each condition returns the modifiers it applies to a given target.
   * valued: true means it has a number (frightened 2).
   */
  const CONDITIONS = {
    frightened: {
      label: 'Frightened', valued: true,
      mods: (v, t) => CHECK_OR_DC_KINDS.includes(t.kind) ? [{ type: 'status', value: -v }] : []
    },
    sickened: {
      label: 'Sickened', valued: true,
      mods: (v, t) => CHECK_OR_DC_KINDS.includes(t.kind) ? [{ type: 'status', value: -v }] : []
    },
    enfeebled: {
      label: 'Enfeebled', valued: true,
      mods: (v, t) => (CHECK_OR_DC_KINDS.includes(t.kind) || t.kind === 'damage') && abilityMatches('str', t.ability) ? [{ type: 'status', value: -v }] : []
    },
    clumsy: {
      label: 'Clumsy', valued: true,
      mods: (v, t) => CHECK_OR_DC_KINDS.includes(t.kind) && abilityMatches('dex', t.ability) ? [{ type: 'status', value: -v }] : []
    },
    drained: {
      label: 'Drained', valued: true,
      mods: (v, t) => CHECK_OR_DC_KINDS.includes(t.kind) && abilityMatches('con', t.ability) ? [{ type: 'status', value: -v }] : []
    },
    stupefied: {
      label: 'Stupefied', valued: true,
      mods: (v, t) => CHECK_OR_DC_KINDS.includes(t.kind) && abilityMatches('mental', t.ability) ? [{ type: 'status', value: -v }] : []
    },
    fatigued: {
      label: 'Fatigued', valued: false,
      mods: (v, t) => t.kind === 'ac' || t.kind === 'save' ? [{ type: 'status', value: -1 }] : []
    },
    'off-guard': {
      label: 'Off-Guard', valued: false,
      mods: (v, t) => t.kind === 'ac' ? [{ type: 'circumstance', value: -2 }] : []
    },
    // These make one off-guard as well. That is a condition of its own, put on with them (see addCondition), so it can be taken
    // off by itself for a creature that is not off-guard while prone; the -2 to AC is therefore not repeated here.
    prone: {
      label: 'Prone', valued: false, adds: 'off-guard',
      mods: (v, t) => ATTACK_KINDS.includes(t.kind) ? [{ type: 'circumstance', value: -2 }] : []
    },
    grabbed: { label: 'Grabbed', valued: false, adds: 'off-guard', mods: () => [] },
    restrained: { label: 'Restrained', valued: false, adds: 'off-guard', mods: () => [] },
    // No numbers of their own either: a flat check for whoever targets them, said in the chip's tooltip.
    concealed: { label: 'Concealed', valued: false, mods: () => [], flatDc: 5, tip: 'Targeting it needs a DC 5 flat check first (rolled for you when you pick it as the target).' },
    hidden: { label: 'Hidden', valued: false, mods: () => [], flatDc: 11, tip: 'Those it is hidden from need a DC 11 flat check to target it (rolled for you when you pick it as the target), and are off-guard to it.' },
    // These two change no numbers; the turn reminders bring them up at the start of a turn.
    stunned: { label: 'Stunned', valued: true, mods: () => [] },
    slowed: { label: 'Slowed', valued: true, mods: () => [] },
    // A PC's road to death (pcOnly: not offered for creatures, which die at 0 HP). Dying means unconscious: a -4 status
    // penalty to AC, Perception and Reflex saves, and off-guard (-2 circumstance to AC).
    dying: {
      label: 'Dying', valued: true, pcOnly: true,
      mods: (v, t) => {
        if (t.kind === 'ac') return [{ type: 'status', value: -4 }, { type: 'circumstance', value: -2 }];
        if (t.kind === 'perception' || (t.kind === 'save' && t.key === 'reflex')) return [{ type: 'status', value: -4 }];
        return [];
      }
    },
    wounded: { label: 'Wounded', valued: true, pcOnly: true, mods: () => [] },
    doomed: { label: 'Doomed', valued: true, pcOnly: true, mods: () => [] }
  };

  /* ---------- Dying ----------
   * Knocked out at 0 HP: dying 1 plus the wounded value, or 1 more when already dying; a critical hit (or a critical
   * failure on the save) makes both 2 instead of 1. Dying 4 (less doomed) is death.
   * A recovery check is a flat check against DC 10 + dying: a critical success lowers dying by 2, a success by 1, a failure
   * raises it by 1 and a critical failure by 2. At dying 0 the PC is stable (and wounded goes up by 1). */
  const condValue = (conditions, key) => { const c = (conditions || []).find((x) => x.key === key); return c ? Number(c.value) || 0 : 0; };
  function dyingOnDown(conditions, crit) { const step = crit ? 2 : 1, d = condValue(conditions, 'dying'); return d > 0 ? d + step : step + condValue(conditions, 'wounded'); }
  function deathAt(conditions) { return Math.max(1, 4 - condValue(conditions, 'doomed')); }
  const RECOVERY_STEP = { criticalSuccess: -2, success: -1, failure: 1, criticalFailure: 2 };
  function recoveryDc(dying) { return 10 + dying; }
  function afterRecovery(dying, degree) { return Math.max(0, dying + (RECOVERY_STEP[degree] || 0)); }

  /** Puts a condition on a list (one it has already is left alone), with the one it brings: prone, grabbed and restrained add
   * off-guard. linked: it has brought it, so taking the off-guard off by hand sticks. auto: off-guard that came that way. */
  function addCondition(list, key, value = 1) {
    if (list.some((c) => c.key === key)) return;
    const brings = CONDITIONS[key] && CONDITIONS[key].adds;
    list.push(Object.assign({ key, value }, brings ? { linked: true } : null));
    if (brings && !list.some((c) => c.key === brings)) list.push({ key: brings, value: 1, auto: true });
  }
  /** After a condition has gone: takes off what it had brought, unless another one on the list still brings it. Returns what
   * went, as [{ item, index }], for Undo. */
  function dropBrought(list) {
    const gone = [];
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.auto && !list.some((x) => CONDITIONS[x.key] && CONDITIONS[x.key].adds === c.key)) gone.push({ item: list.splice(i, 1)[0], index: i });
    }
    return gone;
  }

  /** The flat check someone needs to target a creature or PC with these conditions: { label, dc }, or null. Only the harder
   * one counts for one that is both concealed and hidden. */
  function flatCheckFor(conditions) {
    let need = null;
    for (const c of conditions || []) { const def = CONDITIONS[c.key]; if (def && def.flatDc && (!need || def.flatDc > need.dc)) need = { label: def.label, dc: def.flatDc }; }
    return need;
  }

  function conditionLabel(c) {
    const def = CONDITIONS[c.key];
    const name = def ? def.label : c.key;
    return def && def.valued ? name + ' ' + c.value : name;
  }

  function conditionModifiers(conditions, target) {
    const out = [];
    for (const c of conditions || []) {
      const def = CONDITIONS[c.key];
      if (!def) continue;
      for (const m of def.mods(c.value || 1, target)) out.push({ label: conditionLabel(c), type: m.type, value: m.value });
    }
    return out;
  }

  /** Maximum HP reduction from drained: level x value. */
  function drainedHpLoss(conditions, level) {
    const d = (conditions || []).find((c) => c.key === 'drained');
    return d ? Math.max(0, level * (d.value || 1)) : 0;
  }

  /* ---------- Custom effects (spells, auras, story adjustments, future templates) ----------
   * effect = { id, label, type, value, targets: ['attack','ac','saves','fortitude','reflex','will',
   *            'perception','skills','skill:<name>','spell','damage','all'] }
   * The Bone Ledger's effects also use the narrower ones: 'strikes' (weapon and unarmed attacks, not spell attacks),
   * 'unarmed', 'dexattack', 'lore', 'spelldc' and 'dcs' (spell and class DCs).
   */
  const EFFECT_TARGETS = {
    all: 'All checks and DCs',
    attack: 'Attack rolls',
    damage: 'Damage rolls',
    ac: 'AC',
    saves: 'All saves',
    fortitude: 'Fortitude',
    reflex: 'Reflex',
    will: 'Will',
    perception: 'Perception',
    skills: 'All skills',
    spell: 'Spell attack and DC',
    dcs: 'Spell and class DCs'
  };

  function effectApplies(effectTarget, t) {
    switch (effectTarget) {
      case 'all': return CHECK_OR_DC_KINDS.includes(t.kind);
      case 'attack': return ATTACK_KINDS.includes(t.kind);
      case 'damage': return t.kind === 'damage';
      case 'strikedamage': return t.kind === 'damage' && !!t.ability;      // a weapon's or an unarmed attack's, not a spell's
      case 'ac': return t.kind === 'ac';
      case 'speed': return t.kind === 'speed';
      case 'saves': return t.kind === 'save';
      case 'fortitude': case 'reflex': case 'will': return t.kind === 'save' && t.key === effectTarget;
      case 'perception': return t.kind === 'perception';
      case 'skills': return t.kind === 'skill';
      case 'lore': return t.kind === 'skill' && /\blore\b/.test(t.key);
      case 'strikes': return t.kind === 'strike' && t.ability !== 'mental';
      case 'unarmed': return t.kind === 'strike' && !!t.unarmed;
      case 'dexattack': return t.kind === 'strike' && t.ability === 'dex';
      case 'spelldc': return t.kind === 'spellDC';
      case 'dcs': return t.kind === 'spellDC' || t.kind === 'classDC';
      default:
        if (String(effectTarget).indexOf('skill:') === 0) return t.kind === 'skill' && t.key === String(effectTarget).slice(6);
        return false;
      case 'spell': return (t.kind === 'spellAttack' && t.key !== 'impulse') || t.kind === 'spellDC';
    }
  }

  function effectModifiers(effects, target) {
    const out = [];
    for (const e of effects || []) {
      if ((e.targets || []).some((tg) => effectApplies(tg, target))) {
        out.push({ label: e.label || 'Effect', type: e.type, value: Number(e.value) });
      }
    }
    return out;
  }

  /**
   * Template modifiers never stack with each other, whatever their type: for the statistic being
   * worked out, only the highest bonus and the lowest penalty among active template modifiers apply.
   * The survivors then go through the normal typed stacking against conditions and effects.
   * templateMods: [{ label, type, value, target, active }]
   */
  function templateModifiers(templateMods, target) {
    const hits = (templateMods || []).filter((m) =>
      m.active !== false && Number.isFinite(m.value) && m.value !== 0 && effectApplies(m.target, target));
    const bonuses = hits.filter((m) => m.value > 0).sort((a, b) => b.value - a.value);
    const penalties = hits.filter((m) => m.value < 0).sort((a, b) => a.value - b.value);
    const note = 'Templates do not stack: only the highest bonus and the lowest penalty apply';
    const out = [];
    bonuses.forEach((m, i) => out.push({ label: m.label, type: m.type, value: m.value, excluded: i ? note : undefined }));
    penalties.forEach((m, i) => out.push({ label: m.label, type: m.type, value: m.value, excluded: i ? note : undefined }));
    return out;
  }

  /**
   * The level adjuster's amount for one statistic (level-scale.js works them out per statistic). It is untyped and
   * kept apart from the templates, so it stacks with Elite or Weak instead of competing with them.
   * levelMods: { label, ac, perception, saves: { fortitude }, skills: { athletics }, strike: { id }, damage: { id },
   *              spellDC, spellAttack }
   */
  function levelModifiers(levelMods, t) {
    if (!levelMods || !t) return [];
    let v = 0;
    switch (t.kind) {
      case 'ac': v = levelMods.ac; break;
      case 'perception': v = levelMods.perception; break;
      case 'save': v = (levelMods.saves || {})[t.key]; break;
      case 'skill': v = (levelMods.skills || {})[t.key]; break;
      case 'strike': v = (levelMods.strike || {})[t.key]; break;
      case 'damage': v = (levelMods.damage || {})[t.key]; break;
      case 'spellDC': v = levelMods.spellDC; break;
      case 'spellAttack': v = levelMods.spellAttack; break;
      default: v = 0;
    }
    return Number.isFinite(v) && v ? [{ label: levelMods.label || 'Level', type: 'untyped', value: v }] : [];
  }

  /**
   * Full evaluation of one statistic for one creature instance.
   * base: the stat's printed number. instance: { conditions, effects }.
   * extra: optional additional modifiers, e.g. a multiple attack penalty (untyped).
   */
  function evaluate(base, instance, target, extra) {
    const mods = conditionModifiers(instance && instance.conditions, target)
      .concat(effectModifiers(instance && instance.effects, target))
      .concat(templateModifiers(instance && instance.templateMods, target))
      .concat(levelModifiers(instance && instance.levelMods, target))
      .concat(extra || []);
    const resolved = resolveModifiers(mods);
    return { base, total: base + resolved.total, modifiers: resolved.modifiers, modifierTotal: resolved.total };
  }

  /** Multiple attack penalty as an untyped modifier list. attackNumber: 1, 2 or 3. */
  function multipleAttackPenalty(attackNumber, agile) {
    const steps = Math.max(0, Math.min(2, (attackNumber || 1) - 1));
    const value = -(agile ? 4 : 5) * steps;
    return value ? [{ label: 'Multiple attack penalty', type: 'untyped', value }] : [];
  }

  /* ---------- Checks ---------- */

  function rollCheck({ evaluation, dc, rng, dice }) {
    const natural = dice.d20(rng);
    const total = natural + evaluation.total;
    const result = { natural, total, evaluation, dc: Number.isFinite(dc) ? dc : null };
    if (result.dc !== null) result.degree = degreeOfSuccess(total, dc, natural);
    return result;
  }

  /* ---------- Damage ---------- */

  /** Adds up damage modifiers (conditions/effects) and rolls the formula; doubles on a critical hit. doubleDice: a
   * critical hit rolls twice the dice and twice the flat numbers instead ("2d6+4" as "4d6+8"), the way a table that
   * sees the dice (Dice+) reads it; on average the same. */
  function rollDamage({ formula, evaluation, crit, rng, dice, doubleDice }) {
    const dd = !!(crit && doubleDice);
    const rolled = dice.roll(dd ? doubledFormula(formula) : formula, rng);
    const flat = evaluation ? evaluation.modifierTotal : 0;
    let total = rolled.total + (dd ? 2 * flat : flat);
    if (crit && !dd) total *= 2;
    return { formula, rolled, modifierTotal: flat, crit: !!crit, doubledDice: dd, total: Math.max(0, total), evaluation };
  }

  /* ---------- Deadly and fatal ---------- */

  /** Reads trait names such as "deadly-3d12", "deadly-d10", "fatal-d12" and "fatal-aim-d12". */
  function critTraits(traits) {
    let deadly = null, fatal = null;
    for (const t of traits || []) {
      const d = /^deadly-(\d*)d(\d+)$/.exec(t);
      if (d) deadly = { count: d[1] === '' ? 1 : parseInt(d[1], 10), sides: parseInt(d[2], 10) };
      const f = /^fatal(?:-aim)?-d(\d+)$/.exec(t);
      if (f) fatal = { sides: parseInt(f[1], 10) };
    }
    return { deadly, fatal };
  }

  /** "1d6+2" -> "2d6+4". */
  const doubledFormula = (formula) => String(formula).replace(/(^|[+-])(\d+|(?=d))(d\d+)?/g, (m, sign, n, die) => sign + 2 * Number(n || 1) + (die || ''));

  /**
   * Rolls every damage part of a Strike. On a critical hit everything doubles, except:
   *  - Fatal: the first set of dice becomes the fatal die size (before doubling), and one extra die
   *    of that size is added after the doubling.
   *  - Deadly: its dice are added after the doubling.
   * A part marked single (it comes with the hit but is not the Strike's own damage) is not doubled.
   * Persistent parts are not rolled: they hurt at the end of the target's turn. They come back as they will be then,
   * doubled on a critical hit.
   * doubleDice: a critical hit doubles the dice instead of the total (rollDamage); fatal and deadly as above.
   * Returns { pieces, extras, total, byType, persistent: [{ formula, type }] }. Extra dice use the first damage part's type.
   * Each piece says how it was doubled: doubled (its total, ×2) or doubledDice (its dice).
   */
  function rollWeaponDamage({ entries, evaluation, crit, traits, rng, dice, doubleDice }) {
    const ct = crit ? critTraits(traits) : { deadly: null, fatal: null };
    const list = (entries || []).filter((d) => !d.persistent);
    const persistent = (entries || []).filter((d) => d.persistent).map((d) => ({ formula: crit ? doubledFormula(d.formula) : d.formula, type: d.type || 'untyped' }));
    const pieces = list.map((d, i) => {
      const formula = i === 0 && ct.fatal ? dice.withFirstDieSides(d.formula, ct.fatal.sides) : d.formula;
      const out = rollDamage({ formula, evaluation: i === 0 ? evaluation : null, crit: crit && !d.single, rng, dice, doubleDice });
      return {
        label: d.label || '',
        formula: d.formula, rolledFormula: out.doubledDice ? doubledFormula(formula) : formula, type: d.type || '', rolled: out.rolled,
        flat: i === 0 && evaluation ? evaluation.modifierTotal * (out.doubledDice ? 2 : 1) : 0, total: out.total,
        doubled: !!(out.crit && !out.doubledDice), doubledDice: out.doubledDice
      };
    });
    const extras = [];
    const extraType = list.length ? list[0].type || '' : '';
    const addExtra = (label, count, sides) => {
      const r = dice.roll(count + 'd' + sides, rng);
      extras.push({ label, count, sides, type: extraType, rolls: r.parts[0].rolls, total: r.total });
    };
    if (ct.fatal) addExtra('Fatal', 1, ct.fatal.sides);
    if (ct.deadly) addExtra('Deadly', ct.deadly.count, ct.deadly.sides);

    const byType = [];
    for (const part of pieces.concat(extras)) {
      const found = byType.find((b) => b.type === part.type);
      if (found) found.amount += part.total;
      else byType.push({ type: part.type, amount: part.total });
    }
    const total = pieces.concat(extras).reduce((sum, p) => sum + p.total, 0);
    return { pieces, extras, total, byType, persistent };
  }

  /* ---------- Immunities, resistances and weaknesses ---------- */

  const PHYSICAL_TYPES = ['bludgeoning', 'piercing', 'slashing'];
  const ENERGY_TYPES = ['acid', 'cold', 'electricity', 'fire', 'force', 'sonic', 'spirit', 'vitality', 'void', 'positive', 'negative'];
  const OTHER_TYPES = ['poison', 'bleed', 'mental', 'untyped'];
  const DAMAGE_TYPES = PHYSICAL_TYPES.concat(ENERGY_TYPES, OTHER_TYPES);

  const normType = (t) => String(t === undefined || t === null ? '' : t).trim().toLowerCase().replace(/[\s_]+/g, '-');
  const capWord = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const isDamageName = (t) => {
    const n = normType(t);
    return n === 'all' || n === 'all-damage' || n === 'physical' || n === 'energy' || DAMAGE_TYPES.includes(n);
  };

  const OBJECT_IMMUNE = ['bleed', 'mental', 'poison'];
  /** Does a resistance / weakness / immunity of type defType cover damage of type dmgType? */
  function defenseMatches(defType, dmgType) {
    const d = normType(defType);
    const t = normType(dmgType) || 'untyped';
    if (d === 'all' || d === 'all-damage') return true;
    if (d === t) return true;
    if (d === 'physical') return PHYSICAL_TYPES.includes(t);
    if (d === 'energy') return ENERGY_TYPES.includes(t);
    return false;
  }

  function immuneTo(defenses, type) {
    const list = ((defenses && defenses.immunities) || []).map(normType);
    return list.some((i) => defenseMatches(i, type)) || (list.includes('object-immunities') && OBJECT_IMMUNE.includes(normType(type)));
  }
  function immuneToCrits(defenses) {
    return !!defenses && (defenses.immunities || []).some((i) => normType(i) === 'critical-hits');
  }

  /**
   * byType: [{ type, amount }] from rollWeaponDamage. defenses: { immunities: [type], resistances: [{type, value,
   * exceptions, doubleVs}], weaknesses: [...] }. For each damage type: immunity removes it, otherwise weakness
   * is added and resistance (the highest that applies) is taken off, never below 0. Exceptions that are damage
   * types are honoured; material exceptions (adamantine, silver...) cannot be known, so they are flagged.
   * A hazard's hardness (defenses.hardness) then comes off what is left, once.
   * Returns { total, notes }.
   */
  function applyDefenses(byType, defenses, opts) {
    const def = defenses || {};
    const crit = !!(opts && opts.crit);
    let immunities = (def.immunities || []).map(normType);
    if (immunities.includes('object-immunities')) immunities = immunities.concat(OBJECT_IMMUNE);
    const usable = (list) => (list || []).filter((r) => normType(r.type) && Number.isFinite(Number(r.value)));
    const resistances = usable(def.resistances);
    const weaknesses = usable(def.weaknesses);
    const notes = [];
    let total = 0, anyDamage = false;

    for (const part of byType || []) {
      const dt = normType(part.type) || 'untyped';
      const before = part.amount;
      if (!(before > 0)) continue;
      anyDamage = true;
      const label = capWord(dt) + ' ' + before;
      if (immunities.some((i) => defenseMatches(i, dt))) { notes.push(label + ': immune, no damage'); continue; }

      let res = 0, resName = '', materials = [];
      for (const r of resistances) {
        if (!defenseMatches(r.type, dt)) continue;
        const exc = (r.exceptions || []).map(normType);
        if (exc.some((e) => defenseMatches(e, dt))) continue;
        let v = Number(r.value);
        if (crit && (r.doubleVs || []).map(normType).includes('critical-hits')) v *= 2;
        if (v > res) { res = v; resName = normType(r.type); materials = exc.filter((e) => !isDamageName(e)); }
      }
      let weak = 0, weakName = '';
      for (const w of weaknesses) {
        if (!defenseMatches(w.type, dt)) continue;
        const v = Number(w.value);
        if (v > weak) { weak = v; weakName = normType(w.type); }
      }
      const after = Math.max(0, before + weak - res);
      total += after;
      if (weak || res) {
        const bits = [];
        if (weak) bits.push('weakness ' + weak + ' (' + weakName + ')');
        if (res) bits.push('resistance ' + res + ' (' + resName + ')');
        notes.push(label + ': ' + bits.join(', ') + ' \u2192 ' + after + (materials.length ? ' (except ' + materials.join(', ') + ': check the weapon)' : ''));
      }
    }

    const hard = Number(def.hardness) || 0;
    if (hard > 0 && total > 0) {
      const left = Math.max(0, total - hard);
      notes.push('Hardness ' + hard + ': ' + total + ' \u2192 ' + left);
      total = left;
    }

    if (anyDamage) {
      const unchecked = resistances.map((r) => ['resistance', r]).concat(weaknesses.map((w) => ['weakness', w]))
        .filter(([, x]) => !isDamageName(x.type)).map(([kind, x]) => kind + ' ' + normType(x.type) + ' ' + x.value);
      if (unchecked.length) notes.push('Not checked (depends on the weapon or the damage): ' + unchecked.join(', '));
    }
    return { total, notes };
  }

  /* ---------- XP and encounter budget (Core Rulebook / GM Core) ---------- */

  const CREATURE_XP = { '-4': 10, '-3': 15, '-2': 20, '-1': 30, '0': 40, '1': 60, '2': 80, '3': 120, '4': 160 };

  /** Returns { xp, note } where note is 'tooWeak' or 'tooStrong' when outside the -4..+4 range. */
  function creatureXp(creatureLevel, partyLevel) {
    const diff = creatureLevel - partyLevel;
    if (diff < -4) return { xp: 0, diff, note: 'tooWeak' };
    if (diff > 4) return { xp: 0, diff, note: 'tooStrong' };
    return { xp: CREATURE_XP[String(diff)], diff, note: null };
  }

  /** The XP of anything in an encounter. A complex hazard is worth a creature of its level, a simple one a fifth of that. */
  function xpFor(c, partyLevel) {
    const x = creatureXp(c.level, partyLevel);
    return c.hazard && !c.complex ? Object.assign(x, { xp: x.xp / 5 }) : x;
  }

  /* How much a creature counts toward the encounter budget by who it is to the party: an enemy counts in full,
   * a neutral for half, and an ally takes half away (it fights alongside the party). */
  const STANCE_XP_FACTOR = { enemy: 1, neutral: 0.5, ally: -0.5 };
  function stanceXp(xp, stance) {
    const f = Object.prototype.hasOwnProperty.call(STANCE_XP_FACTOR, stance) ? STANCE_XP_FACTOR[stance] : 1;
    return xp * f;
  }

  const THREATS = [
    { key: 'trivial', label: 'Trivial', base: 40, perPc: 10 },
    { key: 'low', label: 'Low', base: 60, perPc: 15 },
    { key: 'moderate', label: 'Moderate', base: 80, perPc: 20 },
    { key: 'severe', label: 'Severe', base: 120, perPc: 30 },
    { key: 'extreme', label: 'Extreme', base: 160, perPc: 40 }
  ];

  function encounterBudgets(partySize) {
    return THREATS.map((t) => ({ key: t.key, label: t.label, xp: Math.max(0, t.base + (partySize - 4) * t.perPc) }));
  }

  /** Highest threat tier whose budget the total meets, plus the next one up. */
  function classifyEncounter(totalXp, partySize) {
    const budgets = encounterBudgets(partySize);
    let current = null, next = null;
    for (let i = 0; i < budgets.length; i++) {
      if (totalXp >= budgets[i].xp) current = budgets[i];
      else { next = budgets[i]; break; }
    }
    return { current, next, budgets };
  }

  /* ---------- Recall Knowledge (GM Core: DCs by level, rarity adjustments, creature identification skills) ---------- */
  const LEVEL_DCS = { '-1': 13, 0: 14, 1: 15, 2: 16, 3: 18, 4: 19, 5: 20, 6: 22, 7: 23, 8: 24, 9: 26, 10: 27, 11: 28, 12: 30, 13: 31, 14: 32, 15: 34, 16: 35, 17: 36, 18: 38, 19: 39, 20: 40, 21: 42, 22: 44, 23: 46, 24: 48, 25: 50 };
  const RARITY_DC = { common: 0, uncommon: 2, rare: 5, unique: 10 };
  const RK_SKILLS = {
    aberration: ['Occultism'], animal: ['Nature'], astral: ['Occultism'], beast: ['Arcana', 'Nature'], celestial: ['Religion'],
    construct: ['Arcana', 'Crafting'], dragon: ['Arcana'], dream: ['Occultism'], elemental: ['Arcana', 'Nature'], ethereal: ['Occultism'],
    fey: ['Nature'], fiend: ['Religion'], fungus: ['Nature'], humanoid: ['Society'], monitor: ['Religion'], ooze: ['Occultism'],
    plant: ['Nature'], shade: ['Religion'], spirit: ['Occultism'], undead: ['Religion']
  };
  function levelDc(level) {
    const l = Math.max(-1, Math.min(25, Math.round(Number(level) || 0)));
    return LEVEL_DCS[l];
  }
  /** The DC to Recall Knowledge about a creature, the skills that apply, and the easier Lore DCs (specific -2, very specific -5). */
  function recallKnowledge(level, rarity, traits) {
    const dc = levelDc(level) + (RARITY_DC[String(rarity || 'common').toLowerCase()] || 0);
    const skills = [];
    for (const t of traits || []) for (const s of RK_SKILLS[String(t).toLowerCase()] || []) if (!skills.includes(s)) skills.push(s);
    return { dc, skills, loreDc: dc - 2, specificLoreDc: dc - 5 };
  }
  return {
    levelDc, recallKnowledge,
    MODIFIER_TYPES, resolveModifiers, degreeOfSuccess, DEGREE_LABELS,
    SKILL_ABILITY, skillTarget, saveTarget, acTarget, perceptionTarget, strikeTarget, damageTarget, spellAttackTarget, impulseTarget, spellDcTarget, classDcTarget,
    CONDITIONS, flatCheckFor, addCondition, dropBrought, conditionLabel, conditionModifiers, drainedHpLoss, condValue, dyingOnDown, deathAt, recoveryDc, afterRecovery,
    EFFECT_TARGETS, effectApplies, effectModifiers, templateModifiers, levelModifiers, evaluate,
    multipleAttackPenalty, rollCheck, rollDamage, critTraits, rollWeaponDamage,
    DAMAGE_TYPES, defenseMatches, immuneTo, immuneToCrits, doubledFormula, applyDefenses,
    creatureXp, xpFor, stanceXp, STANCE_XP_FACTOR, encounterBudgets, classifyEncounter
  };
});
