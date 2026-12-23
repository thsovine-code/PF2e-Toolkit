/* Bone Ledger player: the "what can I do right now" engine. Given the character, their conditions, their class states
 * (shield raised, panache, rage), the turn so far and what they have used, it says for each option whether it is ready,
 * blocked (and why), needs checking (a requirement the app cannot know), or newly unlocked by the turn so far. It also
 * spends actions, counts attacks for the multiple attack penalty, and resets at the start of a turn, an encounter's end
 * and a new day. No screen in it, so it is tested in Node. Works in Node (require) and in the browser (window.BLOptions). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/rules'), require('./character'), require('../../shared/src/strike-extras'), require('../../shared/src/spell-use'), require('../../shared/src/skill-actions'), require('../../shared/src/spells'), require('../../shared/src/damage-text'), require('../../shared/src/effects'), require('./gear'), require('./consumables'), require('./recalc'), require('./staves'), require('./forms'));
  else root.BLOptions = factory(root.PF2ERules, root.BLCharacter, root.PF2EStrikeExtras, root.PF2ESpellUse, root.PF2ESkillActions, root.PF2ESpells, root.PF2EDamageText, root.PF2EEffects, root.BLGear, root.BLConsumables, root.BLRecalc, root.BLStaves, root.BLForms);
})(typeof self !== 'undefined' ? self : this, function (R, C, SE, SU, SA, SP, DT, EF, G, U, RC, SV, F) {
  /* Conditions that change what a player can do but carry no numbers, so the shared rules do not list them.
   * Numbers for the rest (frightened, clumsy, prone's -2 to attacks...) come from R.CONDITIONS. */
  const EXTRA_CONDITIONS = {
    quickened: { label: 'Quickened', valued: false, tip: 'One extra action each turn, only for what the effect that quickened you allows.' },
    immobilized: { label: 'Immobilized', valued: false, tip: 'You can\'t use actions with the move trait.' },
    confused: { label: 'Confused', valued: false, adds: 'off-guard', tip: 'You can\'t Delay, Ready or use reactions, and you attack whoever is nearest.' },
    fascinated: { label: 'Fascinated', valued: false, tip: '-2 status to Perception and skill checks, and concentrate actions only on the fascinating thing.' },
    paralyzed: { label: 'Paralyzed', valued: false, adds: 'off-guard', tip: 'You can\'t act, except Recall Knowledge and actions that use only the mind.' },
    unconscious: { label: 'Unconscious', valued: false, adds: 'off-guard', tip: 'You can\'t act.' },
    dazzled: { label: 'Dazzled', valued: false, tip: 'Everything is concealed from you, if sight is your only precise sense.' },
    blinded: { label: 'Blinded', valued: false, tip: 'You can\'t see: all terrain is difficult, and everything is undetected or hidden to you.' },
    deafened: { label: 'Deafened', valued: false, tip: 'You can\'t hear.' },
    petrified: { label: 'Petrified', valued: false, tip: 'You can\'t act.' },
    encumbered: { label: 'Encumbered', valued: false, tip: 'Clumsy 1 and -10 feet to your Speeds.' },
    invisible: { label: 'Invisible', valued: false, tip: 'Undetected by everyone, or hidden from those who Seek you.' }
  };
  /** Every condition a player can pick, in the order the picker shows them: { key, label, valued, tip }. */
  const CONDITION_LIST = (() => {
    const out = [];
    for (const [key, def] of Object.entries(R.CONDITIONS)) if (key !== 'concealed') out.push({ key, label: def.label, valued: !!def.valued, tip: def.tip || '' });
    out.push({ key: 'concealed', label: 'Concealed', valued: false, tip: 'Those targeting you need a DC 5 flat check.' });
    for (const [key, def] of Object.entries(EXTRA_CONDITIONS)) out.push({ key, label: def.label, valued: def.valued, tip: def.tip });
    return out.sort((a, b) => a.label.localeCompare(b.label));
  })();
  const has = (conds, key) => (conds || []).some((c) => c.key === key);
  const val = (conds, key) => R.condValue(conds, key);

  /** Puts a condition on, with what it brings (prone, grabbed, restrained, confused, paralyzed and unconscious make you
   * off-guard; grabbed and restrained also immobilize). */
  function addCondition(conds, key, value) {
    const list = (conds || []).slice();
    if (EXTRA_CONDITIONS[key]) {
      if (!has(list, key)) list.push({ key, value: value || 1 });
      const brings = EXTRA_CONDITIONS[key].adds;
      if (brings && !has(list, brings)) list.push({ key: brings, value: 1, auto: true });
    } else R.addCondition(list, key, value || 1);
    return list;
  }
  const broughtBy = (list, c) => list.some((x) => x !== c && ((R.CONDITIONS[x.key] && R.CONDITIONS[x.key].adds === c.key) || (EXTRA_CONDITIONS[x.key] && EXTRA_CONDITIONS[x.key].adds === c.key)));
  function removeCondition(conds, key) {
    const list = (conds || []).filter((c) => c.key !== key);
    // R.dropBrought only knows the shared conditions; an off-guard brought by one of ours stays while that one is on,
    // and so does one that has a timer of its own (a failed Feint's off-guard outlasts standing up).
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.auto && !c.until && !broughtBy(list, c)) list.splice(i, 1);
    }
    return list;
  }

  /* ---------- Timed conditions ----------
   * A condition can carry until: { at: 'start' | 'end', left: n, from }: it ends after n more of the character's turns
   * start (at 'start') or end (at 'end'). "Until the end of your next turn", put on during your turn, is { at: 'end',
   * left: 2 }: this turn's end, then the next one's. Durations in rounds count down as your turns start. tracker.turn.ended
   * says the player pressed End turn, so it is not their turn until New turn. */
  const UNTIL_CHOICES = [
    { key: '', label: 'Until taken off' },
    { key: 'end-turn', label: 'Until your turn ends' },
    { key: 'start-next', label: 'Until your next turn starts' },
    { key: 'end-next', label: 'Until the end of your next turn' },
    { key: 'r2', label: '2 rounds' }, { key: 'r3', label: '3 rounds' }, { key: 'r10', label: '1 minute (10 rounds)' },
    { key: 'm10', label: '10 minutes' }, { key: 'h1', label: '1 hour' }, { key: 'h8', label: '8 hours' }      // these run on the exploration clock
  ];
  /** A choice's timer. inTurn: it is the character's turn now (so "your next turn" is the one after this). */
  function untilFor(choice, inTurn, from) {
    const long = /^([mh])(\d+)$/.exec(choice || '');
    if (long) { const n = Number(long[2]) * (long[1] === 'h' ? 600 : 10); return Object.assign({ at: 'start', left: n, length: n }, from ? { from } : null); }
    const u = choice === 'end-turn' ? { at: 'end', left: 1 } : choice === 'start-next' ? { at: 'start', left: 1 }
      : choice === 'end-next' ? { at: 'end', left: inTurn ? 2 : 1 } : /^r(\d+)$/.test(choice || '') ? { at: 'start', left: Number(choice.slice(1)) } : null;
    return u && from ? Object.assign(u, { from }) : u;
  }
  /** Minutes in words: "40 min", "1 h 10 min". */
  function timeText(min) { const h = Math.floor(min / 60), m = min % 60; return [h ? h + ' h' : '', m || !h ? m + ' min' : ''].filter(Boolean).join(' '); }
  /** How long a timer has left, in words: "until your next turn starts", "for 3 more rounds". */
  function untilText(u) {
    if (!u) return '';
    if (u.length >= EF.LONG && u.left >= 10) return 'for ' + timeText(Math.ceil(u.left / 10)) + ' more';
    if (u.at === 'start') return u.left <= 1 ? 'until your next turn starts' : 'for ' + u.left + ' more rounds';
    return u.left <= 1 ? 'until your turn ends' : u.left === 2 ? 'until the end of your next turn' : 'until ' + u.left + ' of your turns have ended';
  }
  /** The conditions with key's timer set (null: no timer). */
  function setUntil(conds, key, until) {
    return (conds || []).map((c) => { if (c.key !== key) return c; const n = Object.assign({}, c); if (until) n.until = Object.assign({}, until); else delete n.until; return n; });
  }
  const isMyTurn = (tracker) => !(tracker && tracker.turn && tracker.turn.ended);

  /* ---------- Your numbers with conditions and effects ----------
   * tracker.effects is the shared effects list (shared/src/effects.js). Every number of the character's own goes through
   * statWith: the conditions' modifiers and the effects', stacked by the shared rules. */
  /** What conditions do to a statistic: the shared rules' and fascinated's (a condition only this app has). */
  function condMods(conds, target) {
    return R.conditionModifiers(conds, target).concat(has(conds, 'fascinated') && (target.kind === 'skill' || target.kind === 'perception') ? [{ label: 'Fascinated', type: 'status', value: -2 }] : []);
  }
  /** The item bonus already in the sheet's number for a statistic: { value, sure } (character.js itemBonusesOf). */
  function gearBonus(ch, target) {
    const b = (ch && ch.itemBonuses) || {}, k = target.kind;
    const n = k === 'ac' ? b.ac : k === 'save' || k === 'perception' ? b[target.key] : k === 'skill' ? (b.skills || {})[target.key] : k === 'strike' ? (b.strikes || {})[target.key] : 0;
    return { value: Number(n) || 0, sure: !(b.unsure || []).includes(target.key) };
  }
  /**
   * One of the character's numbers now: { value, base, delta, mods }. who: { character, conditions, effects }. extra: more
   * modifiers (the multiple attack penalty, a raised shield). An item bonus only counts for what it is above the one
   * the gear already put in the sheet's number.
   */
  function statWith(base, target, who, extra) {
    const gear = gearBonus(who.character, target);
    // a battle form's own numbers take only status and circumstance bonuses, and penalties (forms.js)
    const form = who.character && who.character.form, set = form && formSets(form, target);
    const fx = EF.modifiers(who.effects, target).map((m) => {
      if (set && m.value > 0 && !['status', 'circumstance'].includes(m.type)) return Object.assign({}, m, { gear: 'Not in a battle form: its own numbers take only status and circumstance bonuses' });
      if (m.type !== 'item' || m.value <= 0 || !gear.value) return m;
      return m.value > gear.value ? Object.assign({}, m, { value: m.value - gear.value, label: m.label + ' (+' + m.value + ', your gear has +' + gear.value + ')' })
        : Object.assign({}, m, { gear: 'Your gear already gives +' + gear.value });
    });
    const res = R.resolveModifiers(condMods(who.conditions, target).concat(fx.filter((m) => !m.gear), extra || [], form && target.kind === 'skill' ? form.mods.filter((m) => m.skill === target.key) : []));
    const lost = fx.filter((m) => m.gear).map((m) => ({ label: m.label, type: m.type, value: m.value, fx: m.fx, applied: false, reason: m.gear }));
    return { value: base + res.total, base, delta: res.total, mods: res.modifiers.concat(lost) };
  }
  /** Whether a statistic is the battle form's own number, not yours. */
  function formSets(form, t) {
    return t.kind === 'ac' ? form.fixed.ac : t.kind === 'skill' ? !!form.fixed.skills[t.key] : t.kind === 'strike' ? form.fixed.strikes[t.key] === 'form' : t.kind === 'damage' && !!form.fixed.strikes[t.key];
  }
  const modLine = (mods) => mods.filter((m) => m.applied).map((m) => m.label + ' ' + (m.value > 0 ? '+' : '') + m.value).join(', ');
  const whoOf = (ch, tracker) => ({ character: ch, conditions: (tracker && tracker.conditions) || [], effects: (tracker && tracker.effects) || [] });
  /** The switches (Guidance, "against fear") that fit a statistic, each with what it would change: gain. One that would
   * change nothing is left out while it is off. */
  function offersFor(target, who) {
    return EF.offers(who.effects, target).map((f) => {
      const at = (on) => statWith(0, target, Object.assign({}, who, { effects: (who.effects || []).map((e) => (e.id === f.id ? Object.assign({}, e, { armed: on }) : e)) })).delta;
      return Object.assign(f, { gain: at(true) - at(false) });
    }).filter((f) => f.on || f.gain !== 0);
  }
  function withEffects(tracker, fn) {
    const before = tracker.effects || [], after = fn(before);
    return after === before ? tracker : Object.assign({}, tracker, { effects: after });
  }
  const addEffect = (tracker, effect) => withEffects(tracker, (l) => EF.add(l, effect));
  const removeEffect = (tracker, id) => dropSwitches(withEffects(tracker, (l) => EF.remove(l, id)), tracker.effects);
  const toggleEffect = (tracker, id) => withEffects(tracker, (l) => EF.toggle(l, id));
  /** An effects list after a roll of these statistics: the switches that counted go (effects.js spend), judged together, as
   * an attack and its damage are one use. */
  function spent(list, targets, who) {
    const w = Object.assign({}, who, { effects: list || [] }), ids = new Set();
    if (!w.effects.some((e) => e.armed)) return list;
    for (const t of targets) for (const f of offersFor(t, w)) if (f.on && f.gain) ids.add(f.id);
    return targets.reduce((l, t) => EF.spend(l, t, (e) => ids.has(e.id)), list);
  }
  /** After rolls outside use() (a save, Roll only): targets are rules.js ones. */
  const spendEffects = (tracker, targets, ch) => withEffects(tracker, (l) => spent(l, targets, whoOf(ch, tracker)));

  // (Pathbuilder's fists and "Special Unarmed" come without the unarmed trait: a Strike that needs no hand is one)
  const strikeStat = (o) => R.strikeTarget({ id: o.strike.id, attackType: o.strike.attackType, spellAttack: !!o.strike.thrall, ability: o.strike.ability,
    traits: o.strike.hands && !o.strike.hands.hold && !(o.traits || []).includes('unarmed') ? (o.traits || []).concat('unarmed') : o.traits });
  const damageStat = (o) => (o.strike ? R.damageTarget({ id: o.strike.id, attackType: o.strike.attackType, spellAttack: !!o.strike.thrall, ability: o.strike.ability }) : { kind: 'damage', key: o.id, ability: null });
  /** A number as the card shows it, for your DCs: { value, delta, mods }, or null when the card has none. */
  function spellDc(o, ch, tracker) { return o && o.spell && Number.isFinite(o.spell.dc) ? statWith(o.spell.dc, R.spellDcTarget(), whoOf(ch, tracker)) : null; }
  function classDc(ch, tracker) { return ch && Number.isFinite(ch.classDc) ? statWith(ch.classDc, R.classDcTarget(ch.keyAbility), whoOf(ch, tracker)) : null; }
  /* The classes whose spell DC is at least their class DC, for a PDF that gives no class DC. */
  const CASTERS = ['animist', 'bard', 'cleric', 'druid', 'necromancer', 'oracle', 'psychic', 'sorcerer', 'witch', 'wizard'];
  const OF_SPELLS = CASTERS.concat('arcane', 'divine', 'occult', 'primal', 'spell');
  /** The DC a card's save is against, as a number as the card shows it (with its base): a spell's own; an ability's class or spell DC,
   * whichever its rules say ("class-spell": the higher). Null when the character's file doesn't tell it. */
  function saveDc(o, ch, tracker) {
    if (!o || !o.ability) return spellDc(o, ch, tracker);
    if (o.ability.save && o.ability.dc && (o.item || o.formCard)) return { value: o.ability.dc, base: o.ability.dc, delta: 0, mods: [] };      // an item's own, whoever uses it
    if (!o.ability.save || !ch) return null;
    const by = o.ability.against, dcs = ((ch.sheet && ch.sheet.spellcasting) || []).map((c) => Number(c.dc)).filter((n) => n > 0);
    const spell = dcs.length ? statWith(Math.max(...dcs), R.spellDcTarget(), whoOf(ch, tracker)) : null, own = classDc(ch, tracker);
    if (OF_SPELLS.includes(by)) return spell;
    if (by === 'class-spell' || by === 'deviant') return own && spell ? (spell.value > own.value ? spell : own) : own || (CASTERS.includes(C.key(ch.className)) ? spell : null);
    if (/^skill:/.test(by)) { const n = C.skillBonus(ch, by.slice(6)); return Number.isFinite(n) ? statWith(10 + n, R.skillTarget(by.slice(6)), whoOf(ch, tracker)) : null; }
    return by === 'class' || by === C.key(ch.className) ? own : null;      // another class's DC (an archetype's) isn't in the file
  }
  /** What an ability with set healing does: { heal, many, self, only }, as healSpell; null for the others. */
  function abilityHeal(o) {
    if (!o || !o.ability || !o.ability.heal) return null;
    if (o.ability.to) return { heal: o.ability.heal, many: false, self: o.ability.to !== 'ally', only: o.ability.to === 'me' };      // 'any': you or someone else (a potion)
    const text = String(o.text || ''), others = /\b(?:ally|allies|(?:a|one|the|each|another|triggering|willing|living|adjacent) creatures?)\b[^.]*\b(?:Hit Points|HP)\b|\b(?:Hit Points|HP)\b[^.]*\b(?:ally|allies|creature|target|to it|to them)\b|\b(?:It|The (?:target|creature|ally)) (?:regains|recovers)\b/i.test(text);
    const mine = /\byou (?:also |immediately |then )?(?:regain|recover)\b/i.test(text);
    return { heal: o.ability.heal, many: /\beach (?:ally|creature|living)\b[^.]*\b(?:Hit Points|HP)\b|\b(?:Hit Points|HP)\b[^.]*\beach (?:ally|creature)\b/i.test(text), self: mine || !/triggering (?:ally|creature)|\bto an ally\b/i.test(text), only: mine && !others };
  }
  /**
   * What your feats add to a Harm or a Heal just cast (Sap Life, Communal Healing): [{ name, text, n: Hit Points, me: it can be you, others:
   * it can be an ally }]. v: its vitalCast. A feat for living creatures gives an undead character nothing.
   */
  function riders(ch, v) {
    if (!v || !ch) return [];
    const harms = v.both || v.mode === 'harm', living = !isUndead(ch), out = [];
    for (const o of (ch.passives || []).concat(ch.options || [])) {
      const r = o.rider;
      if (!r || r.spell !== v.kind || !(r.when === 'harms' ? harms : !harms)) continue;
      const n = Number(SP.fillIn(r.heal, { rank: v.rank })), others = r.to !== 'me';
      if (n > 0 && (living || others)) out.push({ name: o.name, text: r.text + ' ' + n + ' HP.', n, me: living, others });
    }
    return out;
  }
  /* ---------- Thralls ----------
   * tracker.thralls is how many a necromancer has: a count, with no places or hit points. A card's thralls entry (abilities.json) says what using it
   * does to that. turn.thrallsLost counts the ones destroyed this turn, for what your features do about it; turn.extraThrall is
   * the Puppeteer's extra one, used once a round. */
  const usesThralls = (ch) => !!ch && (ch.options || []).some((o) => o.thralls);
  const thrallsOf = (tr) => Math.max(0, (tr && tr.thralls) || 0);
  const worth = (f, vars) => { const n = Number(/@/.test(f) ? SP.fillIn('(' + f + ')', vars) : f); return Number.isFinite(n) ? n : 0; };
  /**
   * What using a card does to your thralls, or null: { have, make, kill, need (at least this many), onHit, choices: [{ n, label }] (how many, when it is
   * yours to pick), pick, command (Create Thrall: one thrall, commanded at once), heal (Hit Points for the ones destroyed), drain }. pick: { thralls } picked on the card.
   */
  function thrallUse(o, ch, tracker, pick, castRank) {
    const t = o && o.cost !== null && o.thralls;
    if (!t || !ch) return null;
    const vars = { level: ch.level, rank: Number(castRank) || (o.spell && (Number(o.spell.castRank) || Number(o.spell.rank))) || 1 };
    const have = thrallsOf(tracker), turn = (tracker && tracker.turn) || {}, said = pick && Number.isFinite(pick.thralls) ? pick.thralls : null;
    const out = { have, make: t.make ? worth(t.make, vars) : 0, kill: t.kill ? worth(t.kill, vars) : 0, need: t.need ? 1 : 0, onHit: !!t.onHit, choices: [], pick: null, command: false, heal: 0, drain: t.drain || '' };
    out.need = Math.max(out.need, out.kill);
    const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (x, i) => ({ n: from + i, label: String(from + i) }));
    if (t.create) {
      const more = has1(ch, 'puppeteer') && !turn.extraThrall ? 1 : 0;      // once a round, one more
      out.choices = [{ n: 2, label: (2 + more) + ' thralls' }, { n: 1, label: (more ? '2 thralls' : '1 thrall') + ', and command one' }];
      out.pick = said === 1 ? 1 : 2;
      Object.assign(out, { make: out.pick + more, command: out.pick === 1, extra: more > 0 });
    } else if (t.upTo) {
      out.choices = range(1, out.make);
      out.make = out.pick = said === null ? out.make : Math.max(1, Math.min(out.make, said));
    } else if (t.most) {
      const least = out.kill, most = Math.max(least, Math.min(worth(t.most, vars), have));
      out.choices = most > least ? range(least, most) : [];
      out.kill = out.pick = said !== null ? Math.max(least, Math.min(most, said)) : t.all ? most : t.none ? least : Math.min(most, Math.max(1, least));
    }
    if (t.heal) out.heal = worth(t.heal, vars) * out.kill;
    return out;
  }
  /** Thralls destroyed (n above 0) or made (below 0). Returns a new tracker. */
  function loseThralls(tracker, n) {
    const turn = Object.assign({}, tracker.turn);
    if (n > 0) turn.thrallsLost = (turn.thrallsLost || 0) + n;
    return Object.assign({}, tracker, { thralls: Math.max(0, thrallsOf(tracker) - n), turn });
  }
  /** What your features do when n thralls are destroyed: [{ name, text, n: Hit Points you regain }]. */
  function thrallsLost(ch, n) {
    if (!(n > 0) || !usesThralls(ch)) return [];
    return (ch.passives || []).filter((o) => o.thralls && o.thralls.lost).map((o) => {
      const l = o.thralls.lost, hp = l.heal ? worth(l.heal, { level: ch.level }) * n : 0;
      return { name: o.name, text: hp ? l.text + ' ' + hp + ' HP (' + n + (n === 1 ? ' thrall' : ' thralls') + ' destroyed).' : l.text, n: hp };
    });
  }
  /** The temporary Hit Points a card gives, or 0. */
  function tempOf(o, ch, castRank) {
    return o && o.temp && ch ? worth(o.temp, amountVars(o, ch, null, castRank)) : 0;
  }
  function amountVars(o, ch, tracker, castRank) {
    const cast = tracker && ((tracker.turn && tracker.turn.casts) || []).filter((c) => c.slot).pop();
    return Object.assign({ str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 }, (ch.sheet && ch.sheet.abilityMods) || {}, { level: ch.level, hp: (ch.sheet && Number(ch.sheet.hp)) || 0, rank: Number(castRank) || (o.spell && Number(o.spell.castRank)) || 1,
      cast: cast ? cast.rank : 0, cascade: tracker && tracker.states && tracker.states.cascade ? 1 : 0 });
  }
  /** The Hit Points a card gives you that depend on the turn (Sustaining Steel: the last slot cast), or 0. */
  const regainOf = (o, ch, tracker) => (o && o.regain && ch ? worth(o.regain, amountVars(o, ch, tracker)) : 0);
  /** A spell's fast healing, or 0. */
  const fastOf = (o, ch, castRank) => (o && o.fast && ch ? worth(o.fast, amountVars(o, ch, null, castRank)) : 0);
  /** The conditions a card puts on your target with no save of its own to read them from: [{ text, list }], a button each. degree: of its check or
   * Strike, null when it isn't known. */
  const HITS = ['success', 'criticalSuccess'], PUT_ON = { success: ['success'], crit: ['criticalSuccess'], failure: ['failure'], critfail: ['criticalFailure'], near: HITS.concat('failure'), notcritfail: HITS.concat('failure') };
  const PUT_WHEN = { success: 'on a success', crit: 'on a critical success', failure: 'on a failure', critfail: 'on a critical failure' };
  /* ch: for a put a feat of theirs adds. Besides a condition a put can be a switch: state (panache) or extra (a strike extra). me: on you. */
  function putsOf(o, degree, ch) {
    return ((o && o.put) || []).filter((p) => (!p.level || ch.level >= p.level) && (!p.below || ch.level < p.below) && (!p.has || has1(ch, C.key(p.has))) && (!p.unless || !has1(ch, C.key(p.unless))) && (!degree || !(p.on || p.when === 'hit') || (p.on ? PUT_ON[p.on] : HITS).includes(degree)))
      .map((p) => Object.assign({ label: [p.label, !degree && PUT_WHEN[p.on]].filter(Boolean).join(', '), list: p.penalty ? penaltyOf(o, p, amountVars(o, ch)) : p.remove ? [{ remove: p.remove }] : p.add ? [Object.assign({ add: p.add, value: p.value || 1 }, p.until ? { until: p.until, from: o.name } : {})] : [] },
        p.who === 'me' ? { me: true } : null, p.state ? { state: p.state, name: 'Panache' } : null, p.extra ? { extra: p.extra, name: p.text } : null, p.last ? { last: true } : null, p.on || p.when ? { result: true } : null));
  }
  /** Puts one of putsOf's on: a condition on you or your target, or a switch. { tracker, done: what to say }. */
  function applyPut(tracker, p) {
    if (p.state === 'panache') return { tracker: gainPanache(tracker, true), done: 'You have panache, until the end of your next turn.' };
    if (p.extra) return { tracker: extraOn(tracker, p.extra), done: 'Switched on: ' + p.name + '.' };
    if (p.me) { const r = applyConds(tracker.conditions, p.list, isMyTurn(tracker)); return { tracker: Object.assign({}, tracker, { conditions: r.conditions }), done: p.list.some((x) => x.remove) ? (r.applied.join(', ') || 'You don\'t have it') + '.' : (r.applied.length ? r.applied.join(', ') : 'Already') + ' on you' }; }
    const t = currentTarget(tracker);
    if (!t || t.dead) return null;
    const r = putOnTarget(tracker, t.id, p.list);
    return { tracker: r.tracker, done: (r.applied.length ? r.applied.join(', ') : 'Already') + ' on ' + t.name };
  }
  function extraOn(tracker, id) { const s = SE.state(tracker.extras), od = /^overdrive/; return Object.assign({}, tracker, { extras: Object.assign({}, s, { on: s.on.filter((x) => x !== id && !(od.test(id) && od.test(x))).concat(id) }) }); }

  /* ---------- What a card gives you, by hand (abilities.json buff) ----------
   * One or more effects, each { label?, lasts, mods: ["+1 circumstance ac,reflex | against ranged attacks"], once?, note?, many?, allies?, on?, level?, has?, unless? }. A mod's
   * number can be a formula (no spaces). With no mods it only keeps the time of what the note says (resistances, a fly Speed). */
  const MOD = /^(\S+) (status|circumstance|item|untyped) ([^|]+?)(?: \| (.+))?$/;
  function modsOf(list, vars) {
    return (list || []).map((s) => {
      const m = MOD.exec(s), value = worth(m[1].replace(/^\+/, ''), vars);
      return Object.assign({ type: m[2], value, targets: m[3].split(',').map((t) => t.trim().replace(/^@/, 'skill:')) }, m[4] ? { when: m[4] } : null);
    }).filter((m) => m.value);
  }
  const buffKey = (o, i) => ('card-' + C.slug(o.name).replace(/[^a-z-]/g, '') + (i ? '-' + 'abcdefghij'[i] : '')).slice(0, 40);
  /** The effects a card gives as things stand: [{ make (fields for effects.js make), allies, many, text }]. degree: of its check, for one that goes by it. */
  function buffsOf(o, ch, degree, castRank) {
    if (o && o.forms && ch) {      // a battle form: the shape picked on the card
      const at = o.variant && o.variants ? Math.max(0, o.variants.indexOf(o.variant)) : 0;
      if (!(o.forms[at] || {}).none) return F.buffs(o, ch, at, amountVars(o, ch, null, castRank).rank, (n) => has1(ch, n));
    }
    if (!o || !o.buff || !ch) return [];
    const vars = amountVars(o, ch, null, castRank);
    return o.buff.map((b, i) => ({ b, i })).filter(({ b }) => (!b.level || ch.level >= b.level) && (!b.below || ch.level < b.below) && (!b.has || has1(ch, C.key(b.has))) && (!b.unless || !has1(ch, C.key(b.unless))) && (b.variant === undefined || !o.variant || o.variants.indexOf(o.variant) === b.variant) && (!b.on || (!!degree && PUT_ON[b.on].includes(degree))))
      .map(({ b, i }) => {
        const mods = modsOf(b.mods, vars), note = b.note ? b.note.replace(/\{([^}]+)\}/g, (x, f) => worth(f, vars)) : '';
        const make = { key: buffKey(o, i), label: o.name + (b.label ? ' (' + b.label + ')' : ''), source: o.spell ? 'Your spell' : 'Your action', mods, lasts: b.lasts, once: b.once, note, bare: !mods.length };
        // a Strike switch that lasts as long as the effect goes on with it, and off when it ends (dropSwitches)
        const on = (o.extras || []).map((x, k) => (x.with ? 'x:' + C.slug(o.name) + (k ? ':' + k : '') : null)).filter(Boolean);
        return { make, on, allies: !!b.allies, many: !!b.many, label: b.label || '', text: mods.length ? mods.map(EF.modText).join('; ') : note };
      });
  }
  /** What went with an effect that is over: its Strike switches go off. before, after: the tracker's effects. */
  function dropSwitches(tracker, before) {
    const s = SE.state(tracker.extras), has = new Set((tracker.effects || []).map((e) => e.key)), gone = new Set((before || []).map((e) => e.key).filter((k) => /^card-/.test(k || '') && !has.has(k)));
    const of = (id) => ('card-' + id.slice(2).replace(/:\d+$/, '').replace(/[^a-z-]/g, '')).slice(0, 40);
    const on = gone.size ? s.on.filter((id) => !/^x:/.test(id) || !gone.has(of(id))) : s.on;
    return on.length === s.on.length ? tracker : Object.assign({}, tracker, { extras: Object.assign({}, s, { on }) });
  }
  /* ---------- Stances ----------
   * states['stance:' + card id] is on while you are in it: one at a time, and Arcane Cascade is one too. Its bonuses (buff) come and go with it as effects. */
  const isStance = (o) => !!o && (o.traits || []).includes('stance') && C.key(o.name) !== 'arcane cascade' && !o.pet;
  const stanceKey = (o) => 'stance:' + o.id;
  /** The stance you are in: its card, or null. */
  function stanceOf(ch, tracker) { const st = (tracker && tracker.states) || {}; return ((ch && ch.options) || []).find((o) => isStance(o) && st[stanceKey(o)]) || null; }
  /** Into a stance (its card), or out of the one you are in (null). A new tracker. */
  function setStance(tracker, ch, o) {
    const states = Object.assign({}, tracker.states), old = stanceOf(ch, tracker);
    for (const k of Object.keys(states)) if (/^stance:/.test(k)) states[k] = false;
    const gone = new Set(old ? (old.buff || []).map((b, i) => buffKey(old, i)) : []);
    let effects = (tracker.effects || []).filter((e) => !gone.has(e.key) || e.by || e.gm);
    if (o) {
      states.cascade = false;
      states[stanceKey(o)] = true;
      for (const b of buffsOf(o, ch)) { const made = EF.make(Object.assign({}, b.make, { lasts: 'encounter', source: 'Your stance' })); if (made.effect) effects = EF.add(effects, made.effect); }
    }
    return Object.assign({}, tracker, { states, effects });
  }
  /** What is wrong with using this Strike in the stance you are in, or not: { reason } for a stance's own Strike outside it, { check } for another in a stance that has only its own. */
  function stanceBlock(o, ch, states, effects) {
    if (!o.strike || o.pet) return null;
    if (o.strike.needs && effects && !effects.some((e) => (e.key || '').indexOf(o.strike.needs) === 0)) return { check: 'Only while ' + o.strike.from + ' is on you.' };
    if (o.strike.stance) return states[o.strike.stance] ? null : { reason: 'Enter ' + o.strike.from + ' first.' };
    const at = stanceOf(ch, { states });
    return at && at.onlyOwn && !o.strike.thrall ? { check: 'In ' + at.name + ' the only Strikes you can make are its own.' } : null;
  }

  /* ---------- Panache ----------
   * states.panache, until the encounter ends or a finisher spends it. tracker.panacheEnds: the ends of your turns it has left, when it only
   * lasts until the end of your next turn. */
  function gainPanache(tracker, brief) {
    const had = tracker.states && tracker.states.panache, tr = Object.assign({}, tracker, { states: Object.assign({}, tracker.states, { panache: true }) });
    if (!brief) delete tr.panacheEnds; else if (!had) tr.panacheEnds = isMyTurn(tracker) ? 2 : 1;      // one that lasts already isn't shortened
    return tr;
  }
  /** A bravado action's result: panache on a success, and on a failure until the end of your next turn. { tracker, text } or null. */
  function bravado(o, ch, tracker, degree) {
    if (!o || !(o.traits || []).includes('bravado') || !has1(ch, 'panache') || !degree || degree === 'criticalFailure') return null;
    const brief = degree === 'failure';
    return { tracker: gainPanache(tracker, brief), text: 'You have panache' + (brief ? ', until the end of your next turn.' : '.') };
  }

  /** What a dodge or a deflection gives against one attack, in numbers: "AC 27 against it", or ''. */
  function guardText(o, ch, tracker) {
    const g = o && o.guard;
    if (!g || !ch) return '';
    if (g.perception) return 'the attack is against your Perception DC, ' + (10 + statWith(ch.sheet.perception, R.perceptionTarget(), whoOf(ch, tracker)).value);
    if (g.ally) return 'your ally\'s AC is ' + g.ally + ' higher against it';
    const s = ch.sheet, who = whoOf(ch, tracker), at = (base, t, n) => statWith(base, t, who, shieldMods(ch, tracker, t).concat({ label: o.name, type: 'circumstance', value: n })).value;
    const ac = g.ac ? 'AC ' + at(s.ac, R.acTarget(), g.ac) + ' against it' : '';
    if (!g.saves) return ac;
    return (ac ? ac + ', or ' : '') + ['fortitude', 'reflex', 'will'].map((k) => k.charAt(0).toUpperCase() + k.slice(1) + ' +' + at(s.saves[k], R.saveTarget(k), g.saves)).join(', ') + ' for that save';
  }
  /** The damage a check of its own deals, by its result: { formula, type } or null (abilities.json hurts: Whirling Throw). */
  function hurtsOf(o, degree, ch) {
    const h = o && ch && o.hurts && o.hurts[RESULT_KEY[degree]];
    if (!h) return null;
    const formula = SP.fillIn(h.formula, amountVars(o, ch)).replace(/[\s()]/g, '').replace(/\+-/g, '-');
    return /^0/.test(formula) ? null : { formula, type: h.type };
  }
  /** What a card can give, one or the other (a sip or a drain of the chalice): [{ name, temp } | { name, n }]. */
  function givesOf(o, ch, tracker, castRank) {
    const vars = o && ch ? amountVars(o, ch, tracker, (o.variant && o.variant.rank) || castRank) : null;
    return ((o && ch && o.gives) || []).filter((g) => !g.level || ch.level >= g.level).map((g) => {
      const dice = /\)?d\d/.test(g.temp || g.heal) ? tidyDice(SP.fillIn(g.temp || g.heal, vars)) : '';
      if (dice) return Object.assign({ name: g.label, text: dice + (g.temp ? ' temporary HP.' : ' HP.'), dice, isTemp: !!g.temp }, /^0d/.test(dice) ? null : { n: 1 });      // rolled as it is given (app giveRows)
      const n = worth(g.temp || g.heal, vars); return Object.assign({ name: g.label, text: n + (g.temp ? ' temporary HP.' : ' HP.') }, g.temp ? { temp: n } : { n }); }).filter((g) => g.temp || g.n);      // (half of level 1 is none)
  }
  /** The version of a card being used: by the number of actions, where that decides (a spell of 1 to 3 actions), else the one picked on it. */
  /** A card's line of its own (abilities.json note), of the version picked, with its {formulas} worked out. */
  function noteText(o, ch, pick, castRank) {
    const note = o && ((o.variants ? variantOf(o, pick) : null) || {}).note || (o && o.note) || '';
    return note && ch ? note.replace(/\{([^}]+)\}/g, (x, f) => worth(f, amountVars(o, ch, null, castRank))) : note;
  }
  /** The Focus Point an amped psi cantrip takes: { need, left }, or null for anything else. */
  function ampOf(o, ch, spells, pick) {
    const v = o && o.variants && pick ? variantOf(o, pick) : null;
    if (!v || !v.amp || !ch) return null;
    const pool = focusPool(ch, spells);
    return { pool, left: pool ? Math.max(0, pool.max - pool.used) : 0 };
  }
  function variantOf(o, pick, actions) {
    const list = (o && o.variants) || [], byCost = list.find((v) => v.actions && v.actions === actions);
    return byCost || list[Math.min(list.length - 1, Math.max(0, Number(pick && pick.variant) || 0))] || null;
  }
  /** A card with the damage type and the bigger dice picked on it (Fling Magic), or its variant's own damage. pick: { type, boost, variant }. */
  function pickedCard(o, pick, actions) {
    // Elemental Blast: its version, and with 2 actions your Constitution modifier as a status bonus. acts: how many it is used with
    if (o && o.twoPlus !== undefined) {
      const { twoPlus, ...rest } = o, p = pickedCard(rest, pick);
      return Object.assign({}, p, { acts: actions || 1 }, actions === 2 && twoPlus ? { ability: Object.assign({}, p.ability, { damage: p.ability.damage.map((d, i) => (i ? d : Object.assign({}, d, { formula: plusFlat(d.formula, twoPlus) }))) }) } : null);
    }
    const v = o && o.variants ? variantOf(o, pick, actions) : null;
    if (v && o.forms) return Object.assign({}, o, { variant: v });
    if (v && o.types && !o.spell) return pickedCard(Object.assign({}, pickedCard(Object.assign({}, o, { types: null }), pick, actions), { types: o.types, variants: null }), pick);      // both: the version, then its type
    if (v) {
      // a spell's own formulas stay with its rank (spellEntries reads cast); an ability's are worked out already
      const of = o.spell ? 'spell' : 'ability', save = v.save === undefined ? (o[of] || {}).save : v.save;
      return Object.assign({}, o, { variant: v, cast: o.spell && v.heal ? null : o.spell && v.damage ? v.damage : o.cast, [of]: Object.assign({}, o[of], { save }, o.spell ? null : v.heal ? { heal: v.heal, damage: [] } : { damage: v.damage || o.ability.damage }) }, v.results ? { results: v.results } : null, ...['put', 'buff', 'gives', 'penalties', 'note', 'times'].map((k) => (v[k] ? { [k]: v[k] } : null)));
    }
    if (!o || !o.types || !o.ability) return o;
    const p = pick || {}, type = o.types.includes(p.type) ? p.type : o.types[0];
    return Object.assign({}, o, { ability: Object.assign({}, o.ability, { damage: o.ability.damage.map((d) => Object.assign({}, d, { type, formula: p.boost && o.boost ? d.formula.replace(/d\d+/, 'd' + o.boost) : d.formula })) }) });
  }

  /* ---------- Arcane Cascade ----------
   * states.cascade is the stance; tracker.cascadeType its damage type (force when unset); tracker.cascadeUp counts the ends of your turns
   * Capture Magic's +2 has left. turn.casts is what was cast this turn: [{ name, rank, slot, types }]. */
  const ENERGY = ['force', 'acid', 'cold', 'electricity', 'fire', 'sonic', 'vitality', 'void', 'spirit', 'mental', 'poison', 'bludgeoning', 'piercing', 'slashing'];
  /** The damage types a card can enter the stance with: force, or one of a spell cast this turn; Capture Magic's is the enemy's spell's. null for other cards. */
  function cascadeTypes(o, tracker) {
    const k = C.key(o && o.name), turn = (tracker && tracker.turn) || {};
    if (k === 'capture magic') return tracker && tracker.states && tracker.states.cascade ? null : ENERGY;
    return k === 'arcane cascade' && o.cost !== null ? [...new Set(['force'].concat(...(turn.casts || []).map((c) => c.types)))] : null;
  }
  /** The resistance to spells the stance gives. */
  function cascadeResists(ch, tracker) {
    const x = extrasOf(ch).find((e) => e.id === 'cascade');
    return x && tracker.states && tracker.states.cascade ? Number(x.formula) + (tracker.cascadeUp > 0 ? 2 : 0) : 0;
  }
  /** What the start of your turn gives (entering: what taking the stance does): [{ name, text, temp? , n? }]. Inexorable Iron's temporary Hit Points, and
   * the fast healing of a Hymn of Healing still going (tracker.fast). */
  function turnRows(ch, tracker, entering) {
    const out = entering ? [] : (tracker.effects || []).filter((e) => e.fast).map((e) => ({ name: e.label, text: 'You regain ' + e.fast + ' HP (fast healing), if it has started.', n: e.fast })), iron = (ch.passives || []).find((o) => C.key(o.name) === 'inexorable iron');
    const lo = loadout(ch, heldOf(tracker, ch)), melee = (id) => (ch.options || []).some((o) => o.id === id && o.strike && o.strike.attackType !== 'ranged');
    if (iron && iron.temp && tracker.states && tracker.states.cascade && lo.weapons.some((w) => w.hands === 2 && melee(w.id))) { const n = tempOf(iron, ch); out.push({ name: iron.name, text: n + ' temporary HP.', temp: n }); }
    if (tracker.fast && !entering) out.push({ name: tracker.fast.name, text: 'If you Sustain it: ' + tracker.fast.n + ' temporary HP for its target.', temp: tracker.fast.n }, { name: tracker.fast.name + ', fast healing', text: 'Its target regains ' + tracker.fast.n + ' HP at the start of its turn.', n: tracker.fast.n });
    return out;
  }
  /** What effects and Laughing Shadow add to your Speeds, in feet: { delta, mods } as statWith's. */
  /** A swashbuckler's Speed with panache. Without it, Vivacious Speed's half may be in the sheet's Speed already, so it isn't added. */
  function panacheSpeed(ch, tracker) {
    if (!(tracker && tracker.states && tracker.states.panache)) return [];
    if (has1(ch, 'vivacious speed')) return [{ label: 'Vivacious Speed', type: 'status', value: 10 + 5 * [7, 11, 15, 19].filter((l) => ch.level >= l).length }];
    return has1(ch, 'stylish combatant') ? [{ label: 'Stylish Combatant', type: 'status', value: 5 }] : [];
  }
  function speedBonus(ch, tracker) {
    const shadow = tracker && tracker.states && tracker.states.cascade && has1(ch, 'laughing shadow');
    return statWith(0, { kind: 'speed', key: 'speed' }, { character: ch, conditions: [], effects: (tracker && tracker.effects) || [] }, (shadow ? [{ label: 'Laughing Shadow', type: 'status', value: ch.unarmored ? 10 : 5 }] : []).concat(panacheSpeed(ch, tracker), shieldSpeed(ch, tracker)));
  }
  /** A heavy shield you added slows you while you hold it (one from your file is left as the file counts it); Unburdened Iron takes 5 feet off that. */
  function shieldSpeed(ch, tracker) {
    if (!ch || !(ch.shields || []).some((s) => s.speedPenalty) || !tracker) return [];
    return loadout(ch, heldOf(tracker, ch)).held.filter((h) => h.speedPenalty).map((h) => ({ label: h.name, type: 'untyped', value: Math.min(0, h.speedPenalty + (ch.maths && ch.maths.iron ? 5 : 0)) })).filter((m) => m.value);
  }

  /* ---------- Spell Crash ----------
   * A prepared spell spent for damage by its rank. Returns { spells: [{ o, rank, left }], spell, types, o (the card with the damage worked out) }, or null for other
   * cards. pick: { spell, type } from the card; the lowest rank to begin with. */
  function crashUse(o, ch, spells, pick) {
    if (!o || !o.crash || !ch) return null;
    const use = spellUse(ch, spells), p = pick || {};
    const list = (ch.options || []).filter((s) => s.spell && !s.spell.cantrip && !s.traits.includes('focus') && use.byOption[s.id] && use.byOption[s.id].kind !== 'focus').map((s) => { const l = spellLeft(use.byOption[s.id]); return { o: s, rank: l.rank, left: l.left }; })
      .filter((x) => x.left > 0).sort((a, b) => a.rank - b.rank || a.o.name.localeCompare(b.o.name));
    const spell = list.find((x) => x.o.id === p.spell) || list[0] || null;
    const types = [...new Set(['force'].concat(spell ? spellEntries(spell.o).map((d) => d.type) : []))].filter((t) => t && t !== 'untyped'), type = types.includes(p.type) ? p.type : 'force';
    return { spells: list, spell, types, type, o: spell && o.ability ? Object.assign({}, o, { ability: Object.assign({}, o.ability, { damage: [{ formula: spell.rank + 'd10', type }] }) }) : o };
  }

  /* ---------- Compositions ----------
   * One composition a turn, and a new one ends your last. turn.encore is what Lingering or Fortissimo Composition gives the next one; turn.harmonize lets
   * the next one stand beside another. */
  const isComposition = (o) => !!(o && o.spell && o.traits.includes('composition'));
  const ANTHEMS = ['courageous-anthem', 'rallying-anthem', 'song-of-strength'];
  const ownSong = (e) => !e.by && !e.gm && EF.LIST.some((x) => x.composition && x.key === e.key);
  /** The DC of a Performance check cast with a spell: { dc, why }, or null when only the GM knows it. Lingering's is standard for your level, Fortissimo's your own Will DC:
   * a higher ally in either is typed in. */
  function performDc(o, ch, tracker) {
    if (!o || !ch) return null;
    if (o.perform === 'linger' || o.vs === 'level') return { dc: R.levelDc(ch.level), why: 'standard for level ' + ch.level };
    const will = ch.sheet && ch.sheet.saves && Number(ch.sheet.saves.will);
    return o.perform === 'fortissimo' && Number.isFinite(will) ? { dc: 10 + will, why: 'your Will DC' } : null;
  }
  /** Lingering or Fortissimo Composition's check made: { tracker, text, refunded }. A failure gives the Focus Point back. was: the refund of the result before (a hero point's reroll). */
  function performed(o, ch, tracker, degree, was) {
    if (!degree || !['linger', 'fortissimo'].includes(o.perform)) return { tracker, text: '', refunded: !!was };
    const ok = degree === 'success' || degree === 'criticalSuccess', crit = degree === 'criticalSuccess', turn = Object.assign({}, tracker.turn);
    if (ok) turn.encore = o.perform === 'linger' ? { rounds: crit ? 4 : 3 } : { bonus: crit ? 3 : 2 }; else delete turn.encore;
    let tr = Object.assign({}, tracker, { turn });
    const pool = !ok !== !!was && focusPool(ch, tr.spells);
    if (pool) tr = adjustSpell(tr, pool, ok ? 1 : -1);
    return { tracker: tr, refunded: !ok, text: !ok ? 'Your next composition is an ordinary one. The Focus Point is back.' : o.perform === 'linger' ? 'Your next composition cantrip, if it lasts 1 round, lasts ' + turn.encore.rounds + ' rounds.' : 'Your next anthem or Song of Strength gives +' + turn.encore.bonus + '.' };
  }
  /** What the encore does for a card: { rounds } or { bonus }, or null when it doesn't fit it. */
  function encoreFor(o, encore) {
    if (!encore || !isComposition(o)) return null;
    if (encore.rounds) return o.spell.cantrip && /^1 round$/i.test(String(o.spell.duration || '')) ? encore : null;
    const e = EF.find(o.name);
    return e && ANTHEMS.includes(e.key) ? encore : null;
  }
  /** An effect with its encore: more rounds, or a higher status bonus. */
  function encored(effect, x) {
    const e = Object.assign({}, effect), enc = x && x.encore;
    if (enc && enc.rounds && e.until) e.until = Object.assign({}, e.until, { left: e.until.left + enc.rounds - 1, length: enc.rounds });
    if (enc && enc.bonus) e.mods = e.mods.map((m) => (m.type === 'status' && m.value > 0 ? Object.assign({}, m, { value: enc.bonus }) : m));
    if (x && x.harmonized) e.harmonized = true;
    return e;
  }
  /** Martial Performance: a Strike's damage makes your anthem last 1 round longer, once a casting. The new tracker, or null. Its new id
   * has the GM Aid take it as a new one, with its longer time. */
  function extendAnthem(tracker, ch) {
    const list = tracker.effects || [], e = has1(ch, 'martial performance') && list.find((x) => ANTHEMS.includes(x.key) && ownSong(x) && x.until && !x.extended);
    return e ? Object.assign({}, tracker, { effects: list.map((x) => (x === e ? Object.assign({}, x, { id: x.id + '-x', extended: true, until: Object.assign({}, x.until, { left: x.until.left + 1, length: x.until.length + 1 }) }) : x)) }) : null;
  }
  const focusPool = (ch, spells) => spellUse(ch, spells).tracked.map((en) => (en.pools || []).find((p) => p.kind === 'focus')).find(Boolean) || null;

  /* ---------- Conditions a save's result gives ---------- */
  const TIMELESS = ['frightened', 'stunned', 'doomed', 'drained', 'prone', 'sickened', 'dying', 'wounded'];     // they end their own way
  const ABOUT_OTHERS = ['concealed', 'invisible', 'hidden', 'undetected', 'quickened'];     // a save's line says these of someone else
  /** The conditions one of a target's save results puts on it, from the card's own line: [{ add, value, until?, from? }] for applyConds. "As success, but Drained 2"
   * starts from that result's. A condition it might get ("or", "if", "while") is left out. */
  function saveConditions(o, degree, castRank, depth) {
    const s = o && (o.spell || o.ability);
    if (!s || (!s.save && !(o.results && o.sure)) || (depth || 0) > 3) return [];
    let line = lineOf(o, degree, castRank), list = [];
    // a basic save's own sentence for it, with no result lines (Thunderous Strike)
    if (!line && degree === 'criticalFailure') line = (/(?:^|[.\n]\s*)On a critical failure, ([^.]*\.)/.exec(textOf(o, castRank)) || [])[1] || '';
    const as = /^As (critical success|success|failure|critical failure)\b/i.exec(line);
    if (as) {
      list = saveConditions(o, { 'critical success': 'criticalSuccess', success: 'success', failure: 'failure', 'critical failure': 'criticalFailure' }[as[1].toLowerCase()], castRank, (depth || 0) + 1);
      line = line.slice(as[0].length);
    }
    const valued = new Set(CONDITION_LIST.filter((c) => c.valued).map((c) => c.key));
    const names = CONDITION_LIST.map((c) => c.key).filter((k) => !ABOUT_OTHERS.includes(k));
    const re = new RegExp('(\\b(?:or|not|no longer|isn\'t|never|already|against|loses?|maximum of|you are|you\'re|the)\\s+(?:the\\s+)?)?\\b(' + names.join('|') + ')\\b(?:\\s+(\\d)(?!d))?', 'gi'), own = new Set();
    for (const part of line.split(/(?<=[.;])\s+/)) {
      if (/^(?:If|When|Whenever|Each time|Once|While|It can|The target can|At the|Every)\b|\byour choice of\b/i.test(part)) continue;
      const plain = part.split(/\b(?:while|as long as|if|when|unless|until|each time|which|that|on a failure)\b/i)[0];
      const until = /\bfor 1 round\b|\buntil the start of your next turn\b/i.test(part) ? 'start-next' : /\buntil the end of your next turn\b/i.test(part) ? 'end-next' : (/\bfor (\d+) rounds\b/i.exec(part) || [])[1];
      let m;
      while ((m = re.exec(plain)) !== null) {
        const key = m[2].toLowerCase();
        if (m[1] || own.has(key) || (valued.has(key) && !m[3])) continue;      // "stunned for 1 round" has no number to put on
        const t = until || (/^1 round$/i.test(String(s.duration || '')) && !/\buntil\b|\bfor (?:\d|the)/i.test(part) ? 'start-next' : '');
        const c = Object.assign({ add: key, value: Number(m[3]) || 1 }, t && !TIMELESS.includes(key) ? { until: /^\d+$/.test(t) ? 'r' + t : t, from: o.name } : {});
        own.add(key);
        list = list.filter((x) => x.add !== key).concat(c);
      }
    }
    // a penalty that result gives, by hand
    const pen = o.penalties && o.penalties[RESULT_KEY[degree]];
    if (pen) list = list.filter((x) => !x.penalty).concat(penaltyOf(o, pen, { rank: Number(castRank) || (o.spell && (Number(o.spell.castRank) || Number(o.spell.rank))) || 1 }));
    return list;
  }
  /** Conditions put on a target. Returns { tracker, applied: ['Prone', ...] }. */
  function putOnTarget(tracker, id, list) {
    let applied = [];
    const tr = targetConditions(tracker, id, (c) => { const r = applyConds(c, list, isMyTurn(tracker)); applied = r.applied; return r.conditions; });
    return { tracker: tr, applied };
  }

  /** A roll's damage with what conditions and effects add to it: { damage, mods }. It goes on the first part's flat number
   * (persistent damage gets none), so a critical hit doubles it with the rest. */
  /* What a class adds to a spell's own damage or healing, as status bonuses of statWith: Sorcerous Potency (a slot's rank), and an unleashed
   * psyche (twice the rank, damage only). healing: it is healing that is asked about. */
  const fromSlot = (o) => !!(o && o.spell && !o.spell.cantrip && !o.staff && !o.wand && !o.traits.includes('focus') && !['focus', 'innate'].includes(o.spell.type));
  function spellPower(o, ch, tracker, castRank, healing) {
    if (!o || !o.spell || !ch) return [];
    const rank = Number(castRank) || Number(o.spell.castRank) || Number(o.spell.rank) || 1, out = [];
    if (fromSlot(o) && has1(ch, 'sorcerous potency')) out.push({ type: 'status', value: rank, label: 'Sorcerous Potency' });
    if (!healing && tracker && tracker.states && tracker.states.psyche && o.spell.type !== 'innate' && !o.wand) out.push({ type: 'status', value: 2 * rank, label: 'Unleashed psyche' });
    return out;
  }
  /* ---------- Kinetic aura and impulses ----------
   * states.aura is the kinetic aura: impulses need it, and a hand free. Channel Elements starts it and pays for a 1-action blast or stance impulse used next
   * (turn.freeImpulse). An overflow impulse ends it, with the stance impulse, and there is one a round (turn.overflow). */
  const isImpulse = (o) => !!o && (o.traits || []).includes('impulse');
  /** Whether Channel Elements pays for this one. actions: how many it is used with. */
  function channelled(o, turn, actions) {
    return !!(turn && turn.freeImpulse && !turn.ended && isImpulse(o) && (actions === undefined || actions === 1) && (C.key(o.name) === 'elemental blast' || (o.cost === 1 && o.traits.includes('stance'))));
  }
  function kineticRules(o, states, turn, ctx, reasons, checks) {
    if (C.key(o.name) === 'channel elements' && states.aura) reasons.push('Your kinetic aura is active already.');
    if (!isImpulse(o)) return;
    if (!states.aura) reasons.push('Your kinetic aura isn\'t active: Channel Elements first.');
    if (!loadout(ctx.character, ctx.held || defaultLoadout(ctx.character)).free) reasons.push('Needs a free hand.');
    if (o.traits.includes('overflow') && turn.overflow) reasons.push('You have used an overflow impulse this round: one a round.');
    if (o.attackBy && !Number.isFinite(ctx.character.classDc)) checks.push('Your file doesn\'t give your class DC, so the app can\'t roll this attack: its modifier is your class DC less 10.');
  }
  /** The kinetic aura on or off; off takes the stance impulse with it. A new tracker. */
  function setAura(tracker, ch, on) {
    const st = stanceOf(ch, tracker), tr = !on && st && isImpulse(st) ? setStance(tracker, ch, null) : tracker;
    return Object.assign({}, tr, { states: Object.assign({}, tr.states, { aura: !!on }) });
  }
  function useImpulse(tr, o, ch, keep) {
    if (C.key(o.name) === 'channel elements') { if (!o.noFree) tr.turn.freeImpulse = true; return keep ? tr : setAura(tr, ch, true); }
    if (!isImpulse(o) || !o.traits.includes('overflow')) return tr;
    tr.turn.overflow = true;
    return keep ? tr : setAura(tr, ch, false);
  }
  /** A gate attenuator's bonus to impulse attacks: worn, and one the character has. None with Automatic Bonus Progression, as for other items. */
  function impulseItem(ch, layer) {
    if (!ch || !ch.gear || RC.abp(ch, { gear: layer }).on) return 0;
    return Math.max(0, ...G.itemsOf(ch, { gear: layer }).filter((i) => i.n && /^gate attenuator/i.test(i.name) && !/^in:/.test(i.place || '')).map((i) => (/greater|major/i.test(i.name) ? 2 : 1)));
  }
  const BIGGER = { d4: 'd6', d6: 'd8', d8: 'd10', d10: 'd12', d12: 'd12' };
  /** Damage with the fire impulse junction in it (states.fireJunction): for an impulse of 2 actions or more. */
  function junctionDice(o, tracker, list) {
    if (!isImpulse(o) || !tracker || !tracker.states || !tracker.states.fireJunction || (Number(o.acts) || costNumber(o)) < 2) return list;
    if (!o.traits.includes('fire') && !(o.variant && o.variant.element === 'fire')) return list;
    return list.map((d) => (d.type === 'fire' && !d.persistent ? Object.assign({}, d, { formula: d.formula.replace(/d(?:4|6|8|10|12)\b/g, (x) => BIGGER[x]) }) : d));
  }

  /* ---------- Devise a Stratagem ----------
   * tracker.stratagem = { d20, target? }: the d20 rolled, for the next Strike against that creature. states.stratagem shows it. */
  const isDevise = (o) => !!o && C.key(o.name) === 'devise a stratagem' && !o.happens;
  const setStratagem = (tracker, d20, target) => Object.assign({}, tracker, { stratagem: Object.assign({ d20 }, target ? { target } : null), states: Object.assign({}, tracker.states, { stratagem: true }) });
  function dropStratagem(tr) { delete tr.stratagem; if (tr.states && tr.states.stratagem) tr.states = Object.assign({}, tr.states, { stratagem: false }); return tr; }
  /* tracker.onCase: the creatures that are part of one of your investigations, by their target's id ('' while no target is picked). Devising against one is a free
   * action. Only the player knows which they are, so it is a switch on the card; it goes when the encounter ends. */
  const onCase = (at) => !!at && (at.onCase || []).includes(at.targetId || '');
  function setOnCase(tracker, on) {
    const id = tracker.targetId || '', rest = (tracker.onCase || []).filter((x) => x !== id);
    return Object.assign({}, tracker, { onCase: on ? rest.concat(id) : rest });
  }
  /** A card with the cost it has as things stand: the same one, but for a stratagem that is free. at: the tracker, or a card's context. */
  const asItStands = (o, at) => (isDevise(o) && o.cost !== 'free' && onCase(at) ? Object.assign({}, o, { cost: 'free' }) : o);
  /** Shared Stratagem, for a character who has it: what a hit with the stratagem's d20 does for an ally (its put and buff in abilities.json). */
  const sharedStratagem = (ch) => ((ch && ch.passives) || []).find((o) => C.key(o.name) === 'shared stratagem') || null;
  /** Whether a Strike uses it: a ranged weapon, or one with the agile or finesse trait. at: the tracker, or a card's context. */
  function stratagemFits(o, at) {
    const s = at && at.stratagem;
    if (!s || !o || !o.strike || o.strike.pet || o.strike.thrall || (s.target && at.targetId && s.target !== at.targetId)) return false;
    return o.traits.some((t) => t === 'agile' || t === 'finesse') || (o.strike.attackType === 'ranged' && !o.traits.some((t) => /^thrown/.test(t)));
  }
  /** What Intelligence adds over the ability the Strike goes by. */
  function stratagemGain(o, ctx) {
    if (!stratagemFits(o, ctx)) return 0;
    const m = Object.assign({ str: 0, dex: 0, int: 0 }, (ctx.character.sheet || {}).abilityMods), used = o.strike.attackType === 'ranged' ? m.dex : o.traits.includes('finesse') ? Math.max(m.str, m.dex) : m.str;
    return Math.max(0, m.int - used);
  }

  /* ---------- Versatile vials ----------
   * An alchemist has 2 + Intelligence of them a day: tracker.vialsUsed counts the ones gone. turn.quickVials: the quick ones Quick Alchemy made, until the turn ends. */
  const vialMax = (ch) => ((ch && ch.options) || []).some((o) => o.strike && o.strike.vial) ? Math.max(0, 2 + (Number((ch.sheet.abilityMods || {}).int) || 0)) : 0;
  const vialsLeft = (ch, tracker) => Math.max(0, vialMax(ch) - (Number(tracker && tracker.vialsUsed) || 0));
  /** n vials more (or fewer) by hand: a new tracker. */
  const adjustVials = (tracker, ch, n) => Object.assign({}, tracker, { vialsUsed: Math.max(0, Math.min(vialMax(ch), (Number(tracker.vialsUsed) || 0) - n)) });
  function useVial(tr, o, ch, pick, keep) {
    if (!vialMax(ch)) return tr;
    const v = C.key(o.name) === 'quick alchemy' ? variantOf(o, pick) : null;
    if (v && !v.vial) { tr.turn.quickVials = (tr.turn.quickVials || 0) + 1; return tr; }
    if (o.strike && o.strike.vial && tr.turn.quickVials > 0) { tr.turn.quickVials--; return tr; }
    return (v || (o.strike && o.strike.vial)) && !keep ? adjustVials(tr, ch, -1) : tr;
  }

  /* ---------- A commander's tactics ----------
   * tracker.folio: the ids of the tactics prepared. The ones the file names are always in. */
  const inFolio = (o, tracker) => !o.tactic || !!o.told || ((tracker && tracker.folio) || []).includes(o.id);
  const toggleFolio = (tracker, id) => { const f = tracker.folio || []; return Object.assign({}, tracker, { folio: f.includes(id) ? f.filter((x) => x !== id) : f.concat(id) }); };

  /* ---------- The divine spark ----------
   * states['spark:' + an ikon's id] is where the spark is: one ikon at a time. Its immanence (buff, and extras with state 'spark') goes with it. tracker.ikonWeapons:
   * which Strike each weapon ikon is, { ikon id: Strike id }, as picked with Shift Immanence. A transcendence needs the spark in its ikon, once a round, and sends it on. */
  const ikonsOf = (ch) => ((ch && ch.passives) || []).filter(C.isIkon);
  const sparkOf = (ch, tracker) => ikonsOf(ch).find((o) => ((tracker && tracker.states) || {})['spark:' + o.id]) || null;
  /** The Strike a weapon ikon is: the one picked, else the first that fits. */
  function ikonWeapon(ch, tracker, id) {
    const k = ikonsOf(ch).find((o) => o.id === id), fit = (k && k.ikonStrikes) || [], picked = ((tracker && tracker.ikonWeapons) || {})[id];
    return fit.includes(picked) ? picked : fit[0] || null;
  }
  /** The spark into an ikon (its id), or back to the soul (''). A new tracker. */
  function setSpark(tracker, ch, id, weapon) {
    const states = Object.assign({}, tracker.states), had = sparkOf(ch, tracker), to = ikonsOf(ch).find((o) => o.id === id);
    for (const k of Object.keys(states)) if (/^spark:/.test(k)) states[k] = false;
    const gone = new Set(had ? (had.buff || []).map((b, i) => buffKey(had, i)) : []);
    let effects = (tracker.effects || []).filter((e) => !gone.has(e.key) || e.by || e.gm);
    if (to) {
      states['spark:' + to.id] = true;
      for (const b of buffsOf(to, ch)) { const made = EF.make(Object.assign({}, b.make, { lasts: '', source: 'Your ikon' })); if (made.effect) effects = EF.add(effects, made.effect); }
    }
    return Object.assign({}, tracker, { states, effects }, to && weapon ? { ikonWeapons: Object.assign({}, tracker.ikonWeapons, { [to.id]: weapon }) } : null);
  }
  /** Where the spark can go after a transcendence: [{ id, name }], the pick first in line; empty when there is no other ikon (back to the soul). null for another card. */
  function sparkTo(o, ch, tracker) {
    if (!o || o.ikonOf === undefined) return null;
    const from = o.ikonOf || (sparkOf(ch, tracker) || {}).id;
    return ikonsOf(ch).filter((k) => k.id !== from).map((k) => ({ id: k.id, name: k.name }));
  }
  function ikonRules(o, ch, states, turn, reasons, checks) {
    if (o.ikonOf === undefined) return;
    const at = sparkOf(ch, { states }), own = o.ikonOf && ikonsOf(ch).find((k) => k.id === o.ikonOf);
    if (turn.transcended) reasons.push('You have Sparked Transcendence this round: once a round.');
    if (own && (!at || at.id !== own.id)) reasons.push('Your spark isn\'t in ' + own.name + ': Shift Immanence first.');
    else if (!own && !at) reasons.push('Your spark is in none of your ikons: Shift Immanence first.');
    else if (!own) checks.push('Your spark has to be in the ikon this is imbued in.');
  }
  function useIkon(tr, o, ch, pick, keep) {
    if (['shift immanence', 'rapid spark'].includes(C.key(o.name)) && o.variants) { const v = variantOf(o, pick); return keep || !v ? tr : setSpark(tr, ch, v.spark, v.weapon); }
    if (o.ikonOf === undefined) return tr;
    tr.turn.transcended = true;
    if (keep) return tr;
    const to = sparkTo(o, ch, tr), next = to.find((k) => pick && k.id === pick.spark) || to[0];
    return setSpark(tr, ch, next ? next.id : '');
  }
  /** Damage that goes by a Strike's (abilities.json weaponDamage: { type, dice: only this many times its weapon dice }): the ikon's weapon, else the first in hand. */
  function weaponEntries(o, ch, tracker) {
    const w = o.weaponDamage, lo = loadout(ch, heldOf(tracker || {}, ch)), all = (ch.options || []).filter((s) => s.strike && !s.strike.thrall && !s.strike.pet), id = o.ikonOf && ikonWeapon(ch, tracker, o.ikonOf);
    // an ikon that none of the character's Strikes fits (Hands of the Wildling, and no fist in the file): no number, never another weapon's
    const lone = o.ikonOf && ((ikonsOf(ch).find((k) => k.id === o.ikonOf) || {}).ikonStrikes || [null]).length === 0;
    const s = lone ? null : all.find((x) => x.id === id) || all.find((x) => lo.weapons.some((h) => h.id === x.id)) || all[0];
    if (!s) return [];
    const list = strikeDamage(s, lo), first = list[0] || {}, dice = /^(\d+)(d\d+)/.exec(first.formula || '');
    if (w.dice) return dice ? [{ formula: Number(dice[1]) * (w.dice === true ? 1 : w.dice) + dice[2], type: w.type || first.type }] : [];
    return damageWith(list.filter((d) => !d.persistent && !d.splash), damageStat(s), whoOf(ch, tracker)).damage.map((d) => ({ formula: d.formula, type: w.type || d.type }));
  }
  /** A spell's damage as cast now: its dice at that rank, with your conditions, effects and class in it: { damage, mods }. */
  function spellDamage(o, ch, tracker, castRank, entries) {
    return damageWith(junctionDice(o, tracker, entries || (o.weaponDamage && ch ? weaponEntries(o, ch, tracker) : spellEntries(o, castRank))), damageStat(o), whoOf(ch, tracker), spellPower(o, ch, tracker, castRank));
  }
  function damageWith(entries, target, who, more) {
    const list = entries || [], r = statWith(0, target, who, more), at = list.findIndex((d) => !d.persistent);
    if (at < 0 || !r.delta) return { damage: list, mods: at < 0 ? [] : r.mods };
    return { damage: list.map((d, i) => (i === at ? Object.assign({}, d, { formula: plusFlat(d.formula, r.delta) }) : d)), mods: r.mods };
  }
  /** "2d6+4" and 1: "2d6+5". */
  function plusFlat(formula, n) {
    const m = /^(.*?)([+-]\d+)?$/.exec(String(formula));
    if (/^\d+$/.test(formula)) return String(Math.max(0, Number(formula) + n));
    const flat = Number(m[2] || 0) + n;
    return m[1] + (flat ? (flat > 0 ? '+' : '') + flat : '');
  }

  /** The listed effect a card puts on you ({ entry, at }), or what its text suggests ({ form }), or null: for its log entry
   * once used. A spell cast at enemies (it has a save) or healing gives none. rank: the slot it was cast from. */
  function cardEffect(o, ch, rank) {
    const spell = o && o.spell, entry = o && EF.find(o.name);
    // a consumable: the listed one at its grade, else what its text gives, for the player to check
    if (o && o.item) {
      if (entry && entry.kind === 'item') { const at = entry.versions.findIndex((v) => v.grade && o.name.includes('(' + v.grade + ')')); return at < 0 ? null : { entry, at }; }
      return o.item.fx ? { form: JSON.parse(JSON.stringify(o.item.fx)) } : null;
    }
    if (!o || o.pet || (entry ? entry.foe || (entry.kind === 'spell') !== !!spell : !spell || (spell.save && spell.save.statistic) || isSpellAttack(o) || vitalKind(o))) return null;
    if (!entry && o.buff) return null;      // written by hand (abilities.json)
    if (!entry) { const form = EF.guess(o.name, o.text, spell.duration); return form && { form }; }
    // cantrips and focus spells are cast at half your level, rounded up
    const own = !spell || (o.traits || []).some((t) => t === 'cantrip' || t === 'focus') || spell.focus ? Math.ceil((Number(ch.level) || 1) / 2) : Number(rank) || Number(spell.rank) || 1;
    return { entry, at: EF.versionAt(entry, own) };
  }

  const hasFeat = (ch, name) => !!ch && (ch.options || []).concat(ch.passives || []).some((o) => o.name === name);
  /** What a raised shield gives a statistic: its bonus to AC, and to Reflex saves with Reflexive Shield. [] or one modifier. */
  function shieldMods(ch, tracker, target) {
    const sh = tracker && tracker.states && tracker.states.shieldRaised && ch && loadout(ch, heldOf(tracker, ch)).shield;
    return sh && (target.kind === 'ac' || (target.key === 'reflex' && hasFeat(ch, 'Reflexive Shield'))) ? [{ label: sh.name + ' raised', type: 'circumstance', value: sh.ac }] : [];
  }

  /** Every number effects can change, for the Effects panel: [{ label, target }]. */
  function statsOf(ch) {
    const s = ch.sheet || {}, cap = (x) => x.replace(/\b\w/g, (c) => c.toUpperCase());
    const out = [{ label: 'AC', target: R.acTarget() }].concat(['fortitude', 'reflex', 'will'].map((k) => ({ label: cap(k), target: R.saveTarget(k) })), [{ label: 'Perception', target: R.perceptionTarget() }],
      C.SKILLS.concat(Object.keys(s.skills || {}).filter((k) => !C.SKILLS.includes(k))).map((k) => ({ label: cap(k), target: R.skillTarget(k) })));
    for (const o of ch.options || []) if (o.strike && !o.strike.pet) out.push({ label: o.name, target: strikeStat(o) }, { label: o.name + ' damage', target: damageStat(o) });
    out.push({ label: 'Speed', target: { kind: 'speed', key: 'speed' } });
    if ((s.spellcasting || []).some((c) => Number.isFinite(c.attack))) out.push({ label: 'Spell attack', target: R.spellAttackTarget() }, { label: 'Spell DC', target: R.spellDcTarget() });
    if (Number.isFinite(ch.classDc)) out.push({ label: 'Class DC', target: R.classDcTarget(ch.keyAbility) });
    return out;
  }
  /**
   * Which effects count, and why the others don't: [{ effect, state, mods: [{ text, state, why, unsure }] }].
   * state: 'on' (every number it applies to), 'part', 'off' (something else is higher, or the gear), or 'switch' (it waits
   * for its switch). An effect's own state is the best of its modifiers'.
   */
  function effectReport(ch, tracker) {
    const list = (tracker && tracker.effects) || [], who = whoOf(ch, tracker);
    if (!ch || !list.length) return [];
    const stats = statsOf(ch), signed = (n) => (n > 0 ? '+' : '') + n;
    return list.map((e) => {
      const mods = e.mods.map((m) => {
        const text = EF.modText(m), fits = stats.filter((s) => EF.applies(m, s.target));
        if (EF.gated(e, m) && !e.armed) return { text, state: 'switch', why: e.once ? 'Switch it on for the roll you want it on.' : 'Counts only ' + m.when + ': switch it on for a roll like that.', unsure: false };
        // Judged by itself among the rest: the effect's other modifiers of the same type are other effects to it.
        const rest = list.map((x) => (x.id === e.id ? Object.assign({}, x, { mods: x.mods.filter((y) => y !== m) }) : x));
        const own = { id: 'judged', label: e.label, mods: [{ type: m.type, value: m.value, targets: m.targets }] };
        let on = 0, why = '', unsure = false;
        const off = [];
        for (const s of fits) {
          // in its own place in the list, as the stacking rule keeps the first of two equal ones
          const all = [].concat(...rest.map((x) => (x.id === e.id ? [own, x] : [x])));
          const r = statWith(0, s.target, Object.assign({}, who, { effects: all }), shieldMods(ch, tracker, s.target));
          const mine = r.mods.find((x) => x.fx === 'judged');
          if (mine && mine.applied) on++;
          else if (mine) {
            const winner = r.mods.find((x) => x.applied && x.type === mine.type && (x.value > 0) === (mine.value > 0));
            const reason = /gear/.test(mine.reason || '') ? mine.reason + ' ' + m.type + '.' : winner ? winner.label + ' ' + signed(winner.value) + ' ' + m.type + ' counts instead.' : mine.reason;
            if (!why) why = reason;
            off.push(s.label);
          }
          if (m.type === 'item' && m.value > 0 && !gearBonus(ch, s.target).sure) unsure = true;
        }
        const state = !fits.length ? 'off' : !off.length ? 'on' : on ? 'part' : 'off';
        return { text, state, why: !fits.length ? 'You have nothing it applies to.' : state === 'part' ? 'Not for ' + (off.length > 4 ? off.slice(0, 4).join(', ') + ' and ' + (off.length - 4) + ' more' : off.join(', ')) + ': ' + why : why, unsure };
      });
      if (!mods.length) return { effect: e, state: 'on', mods };          // only keeps the time
      const state = ['on', 'part', 'switch', 'off'].find((s) => mods.some((m) => m.state === s));
      return { effect: e, state: state === 'on' && mods.some((m) => m.state === 'off' || m.state === 'part') ? 'part' : state, mods };
    });
  }

  /** What the app does when Owlbear's turn order (run by the GM Aid) changes. at: { state ('mine' | 'next' | 'other' |
   * null), round (the GM Aid's round on your token, or null), turnRound (the round your last turn started in:
   * undefined if no round was ever seen, 0 between encounters), ended (you pressed End turn), sawOther (someone
   * else's turn was seen since), over (linked, and the GM Aid has no encounter running: no turn order, no round) }.
   * Returns null, { saw: true }, { start: round | null } (a new turn: every action back), { mark: round } (only
   * remember the round) or { reset: true } (turnRound to 0, so the next encounter's first turn starts whatever its
   * round number; a round 1 matching the last encounter's round 1 used to be taken for a turn already started). */
  function turnStart(at) {
    const a = at || {}, r = Number.isInteger(a.round) ? a.round : null;
    if (a.over) return Number.isInteger(a.turnRound) && a.turnRound !== 0 ? { reset: true } : null;
    if (a.state === 'other' || a.state === 'next') return { saw: true };
    if (a.state !== 'mine') return null;
    const seen = !!(a.ended || a.sawOther);
    if (r !== null) {
      if (a.turnRound === r) return null;            // this round's turn has started already (a reload, the order redrawn)
      // The first round ever seen (the GM Aid just updated, mid-turn perhaps): only a turn that had ended starts.
      if (a.turnRound === undefined && !seen) return { mark: r };
      return { start: r };
    }
    return seen ? { start: null } : null;
  }
  /* One of the character's turns starting or ending: timers that run out end their condition. One that something else
   * still brings (prone's off-guard) only loses its timer. Returns { conditions, notes }. */
  function tick(conds, at, rounds, keep) {      // at 'any': time passing outside turns, in rounds; keep(c): it stays as it is
    let list = (conds || []).map((c) => (c.until && (at === 'any' || c.until.at === at) && !(keep && keep(c)) ? Object.assign({}, c, { until: Object.assign({}, c.until, { left: c.until.left - (rounds || 1) }) }) : c));
    const notes = [];
    for (const c of list.filter((x) => x.until && x.until.left <= 0)) {
      const name = conditionLabel(c) + (c.until.from ? ' (' + c.until.from + ')' : '');
      if (broughtBy(list, c)) {
        list = setUntil(list, c.key, null).map((x) => (x.key === c.key ? Object.assign({}, x, { auto: true }) : x));
        const bringer = list.find((x) => broughtBy([x], c));
        notes.push(name + ': its time is up, but ' + (bringer ? conditionLabel(bringer).toLowerCase() : 'something else') + ' still causes it.');
      }
      else { list = removeCondition(list, c.key); notes.push(name + ' has ended.'); }
    }
    return { conditions: list, notes };
  }
  function setConditionValue(conds, key, value) {
    if (value <= 0) return removeCondition(conds, key);
    return (conds || []).map((c) => (c.key === key ? Object.assign({}, c, { value }) : c));
  }
  /** Conditions only the GM Aid puts on a live creature, to read on its chips: not in the picker. */
  const TARGET_ONLY_CONDITIONS = {
    dead: { label: 'Dead', valued: false }
  };
  /** What a live creature's chip says for the GM Aid's road to death (dying has no tip of its own: it is a PC's in the picker). */
  const TARGET_CONDITION_TIPS = {
    dead: 'Dead, says the GM Aid: it can\'t be picked as a target, and no damage or conditions are sent to it.',
    dying: 'Down and dying: unconscious, so -4 to AC, Perception and Reflex and off-guard (in its numbers already). Still a target.'
  };
  function conditionLabel(c) {
    if (c.mods) return c.label + ': ' + c.mods.map(EF.modText).join('; ');      // a penalty on a target (penaltyOf)
    const def = R.CONDITIONS[c.key] || EXTRA_CONDITIONS[c.key] || TARGET_ONLY_CONDITIONS[c.key];
    return def ? def.label + (def.valued && c.value !== null && c.value !== undefined ? ' ' + c.value : '') : c.key;
  }

  /** How many actions this turn has, and whether reactions are open, after stunned, slowed, quickened and the like.
   * turn.stunned: what stunned took as the turn started. The condition went down by that much, but the actions are still
   * lost, and they count towards what slowed takes (stunned 1 and slowed 2 lose 2 in all). */
  function actionPool(conds, turn) {
    const notes = [];
    if (['paralyzed', 'unconscious', 'petrified'].some((k) => has(conds, k)) || val(conds, 'dying') > 0) {
      return { total: 0, base: 3, lost: 3, extra: 0, reactions: false, cantAct: true, notes: ['You can\'t act.'] };
    }
    const stunned = val(conds, 'stunned'), slowed = val(conds, 'slowed');
    const lost = Math.min(3, Math.max(stunned + ((turn && turn.stunned) || 0), slowed));
    if (stunned > 0) notes.push('Stunned ' + stunned + ': lose ' + Math.min(3, stunned) + ' action' + (stunned === 1 ? '' : 's') + ' this turn.');
    else if (slowed > 0) notes.push('Slowed ' + slowed + ': lose ' + Math.min(3, slowed) + ' action' + (slowed === 1 ? '' : 's') + ' each turn.');
    const extra = has(conds, 'quickened') ? 1 : 0;
    if (extra) notes.push('Quickened: the extra action is only for what the effect allows.');
    const reactions = !(stunned > 0) && !has(conds, 'confused');
    if (!reactions) notes.push(stunned > 0 ? 'Stunned: no reactions.' : 'Confused: no reactions.');
    return { total: Math.max(0, 3 + extra - lost), base: 3, lost, extra, reactions, cantAct: false, notes };
  }

  /* ---------- Frequency ---------- */
  const PERIODS = { round: 'turn', turn: 'turn', minute: 'encounter', '10 minutes': 'encounter', hour: 'day', day: 'day', 'day for each target': 'day' };
  const COUNTS = { once: 1, twice: 2, 'three times': 3, 'four times': 4 };
  /** "once per round" to { limit: 1, resets: 'turn', label }. Minutes count as the encounter, an hour as the day. */
  function frequencyOf(text) {
    const m = /\b(once|twice|three times|four times|(\d+) times)\s+(?:per|each|every)\s+(round|turn|minute|10 minutes|hour|day)/i.exec(String(text || ''));
    if (!m) return null;
    const limit = m[2] ? Number(m[2]) : COUNTS[m[1].toLowerCase()];
    const per = m[3].toLowerCase();
    return { limit, resets: PERIODS[per] || 'day', label: m[0] };
  }
  const RESET_WORDS = { turn: 'your next turn', encounter: 'the encounter ends', day: 'your next daily preparations' };

  /* ---------- Requirements ----------
   * Each rule reads a requirement's text. check(ctx) returns null when it is met, or a reason why not. A requirement no
   * rule knows becomes a "check" note: the player decides. unlocks: meeting it is a state the turn brought about (a raised
   * shield, panache), so the card is lit up rather than merely ready. */
  const REQUIREMENT_RULES = [
    { re: /\b(?:your )?shield (?:is )?raised|have (?:your|a) shield raised|raised (?:your|a) shield/i, unlocks: true, trigger: true,
      check: (x) => shieldProblem(x) || (x.states.shieldRaised ? null : 'Raise your shield first.') },
    { re: /\bwielding a shield\b/i, check: shieldProblem },
    { re: /\bboth (?:of your )?hands (?:are )?free\b|\btwo (?:free hands|hands free)\b/i, check: (x) => (formless(x) ? { check: 'This form has no hands: ask your GM what it can do this with.' } : x.lo.free >= 2 ? null : 'Needs both hands free.') },
    // Trip, Disarm, Shove... can be done with a weapon that has the trait of the same name instead of a free hand.
    { re: /\b(?:a|one|at least one) (?:free hand|hand free)\b|\bhave a hand free\b/i,
      check: (x) => (formless(x) ? { check: 'This form has no hands: ask your GM what it can do this with.' } : x.lo.free >= 1 || maneuverWeapon(x) ? null
        : /\bor you(?:'re| are) grabbing\b/i.test(x.req) ? { check: 'No free hand: only if you are grabbing or restraining the target.' } : 'No free hand.') },
    { re: /\bwielding an? (?:non-finesse )?(?:melee )?weapon in two hands\b/i,
      check: (x) => (x.lo.weapons.some((w) => w.hands === 2 && (!/melee/i.test(x.req) || w.melee) && (!/non-finesse/i.test(x.req) || !w.traits.includes('finesse'))) ? null
        : 'Needs ' + (/non-finesse/i.test(x.req) ? 'a non-finesse weapon' : 'a weapon') + ' held in two hands.') },
    { re: /\bwielding two (?:melee )?weapons\b/i,
      check: (x) => (new Set(x.lo.weapons.filter((w) => !/melee/i.test(x.req) || w.melee).map((w) => w.of || w.id)).size >= 2 ? null : 'Needs two weapons in hand.') },
    { re: /\bwielding a two-handed (?:melee )?weapon\b/i,
      check: (x) => (x.lo.weapons.some((w) => w.hands === 2 && (!/melee/i.test(x.req) || w.melee)) ? null : 'Needs a weapon held in two hands.') },
    { re: /\bwielding an? (melee|ranged) weapon\b/i,
      check: (x) => { const melee = /wielding an? melee/i.test(x.req); return x.lo.weapons.some((w) => w.melee === melee) ? null : 'No ' + (melee ? 'melee' : 'ranged') + ' weapon in hand.'; } },
    { re: /\bwielding a weapon\b/i, check: (x) => (x.lo.weapons.length ? null : 'No weapon in hand.') },
    { re: /\byou have panache\b/i, unlocks: true, check: (x) => (x.states.panache ? null : 'You need panache.') },
    { re: /^Your Spellstrike is charged, and you have at least one spell prepared/i, check: (x) => (x.states.spellstrikeSpent ? 'Your Spellstrike is spent: recharge it first.' : null) },
    { re: /\byou(?:'re| are) in Arcane Cascade(?: stance)?\b/i, unlocks: true, check: (x) => (x.states.cascade ? (/\band\b|,/.test(x.req) ? { check: x.req } : null) : 'You need to be in Arcane Cascade.') },
    { re: /\byou(?:'re| are) in (?:a|your) stance\b/i, unlocks: true, check: (x) => (stanceOf(x.ch, x) || x.states.cascade ? null : 'You need to be in a stance.') },
    { re: /\byou(?:'re| are) in (?!Arcane Cascade)(?:the )?[A-Z][\w' -]*? Stance\b/, unlocks: true,
      check: (x) => {
        const name = /\bin (?:the )?([A-Z][\w' -]*? Stance)\b/.exec(x.req)[1], o = x.ch.options.find((y) => isStance(y) && C.key(y.name) === C.key(name));
        if (!o) return { check: x.req };
        return !x.states[stanceKey(o)] ? 'You need to be in ' + o.name + '.' : /\band\b|\bor\b|,/.test(x.req.replace(name, '')) ? { check: x.req } : null;
      } },
    { re: /\byou(?:'re| are) raging\b/i, unlocks: true, check: (x) => (x.states.rage ? null : 'You need to be raging.') },
    { re: /\baren'?t (?:fatigued or )?raging\b|\bnot (?:already )?raging\b/i,
      check: (x) => (x.states.rage ? 'You are already raging.' : has(x.conditions, 'fatigued') && /fatigued/i.test(x.req) ? 'You are fatigued.' : null) },
    // Spellstrike: spent by using one (states.spellstrikeSpent). What else the sentence asks for ("and you're wielding...") is the
    // player's to check, unless another rule knows it.
    { re: /^(?!Your Spellstrike is charged, and you have at least one spell prepared).*\bSpellstrike is charged\b/i,
      check: (x) => {
        if (x.states.spellstrikeSpent) return 'Your Spellstrike is spent: recharge it first.';
        const rest = x.req.replace(/(?:,? and |, )?your Spellstrike is charged(?:,? and |, )?/i, '').replace(/^\.$/, '').trim();
        return rest && !REQUIREMENT_RULES.some((r) => r.re.test(rest)) ? { check: x.req } : null;
      } },
    { re: /\bSpellstrike isn'?t charged\b/i, unlocks: true, check: (x) => (x.states.spellstrikeSpent ? null : 'Your Spellstrike is charged already.') },
    { re: /\byou have 0 focus points\b/i,
      check: (x) => { const p = x.ch && focusPool(x.ch, x.spells); return p && p.max - p.used > 0 ? 'Only with no Focus Points left; you have ' + (p.max - p.used) + '.' : null; } },
    // Aid: an action on your turn to prepare (the Prepare to Aid card), then the reaction when the ally acts.
    { re: /\bprepared to help\b/i, unlocks: true, check: (x) => (x.states.aidReady ? null : 'Prepare to Aid first: an action on your turn.') },
    { re: /\byou(?:'re| are) prone\b/i, unlocks: true, check: (x) => (has(x.conditions, 'prone') ? null : 'You aren\'t prone.') },
    { re: /\baren'?t encumbered\b/i, check: (x) => (has(x.conditions, 'encumbered') ? 'You are encumbered.' : null) },
    { re: /\byour speed is at least 10 feet\b/i, check: (x) => (has(x.conditions, 'immobilized') || has(x.conditions, 'grabbed') || has(x.conditions, 'restrained') ? 'You can\'t move.' : null) }
  ];

  function shieldProblem(x) {
    if (!x.lo.items.some((i) => i.kind === 'shield')) return 'You have no shield.';
    if (x.lo.shield) return null;
    return x.lo.buckler ? 'Your buckler hand is holding a weapon.' : 'Your shield isn\'t in hand.';
  }
  const MANEUVERS = { trip: ['trip', 'ranged-trip'], disarm: ['disarm'], shove: ['shove'], grapple: ['grapple'], reposition: ['reposition'] };
  function formless(x) { const f = x.ch && x.ch.form; return !!f && !f.hands; }
  function maneuverWeapon(x) { const t = MANEUVERS[C.key(x.option.name)]; return !!t && x.lo.weapons.some((w) => w.traits.some((tr) => t.includes(tr))); }

  /* ---------- Loadout: what is in each hand ----------
   * tracker.held: [{ id, hands }], where id is a Strike's option id ('strike:s0') or a shield's ('shield:0'). Two hands in
   * all; a buckler takes none (it is strapped on) but can only be raised while that hand holds no weapon.
   * tracker.dropped: ids of what was let go with Release and lies on the ground. */

  /** The generic object every character can draw: OBJECT_ID in tracker.held, like a weapon's id. */
  const OBJECT_ID = 'item:object';
  const OBJECT_ITEM = Object.freeze({ id: OBJECT_ID, name: 'Object', kind: 'object', hold: 1, strike: 0, traits: [] });
  /** The rest of the gear as things to hold (gear.js), by how it is used: worked out once for each import. Armor is worn, never held. */
  const heldGear = new WeakMap();
  function gearItems(ch) {
    if (!ch.gear) return [];
    if (!heldGear.has(ch.gear)) heldGear.set(ch.gear, ch.gear.items.filter((i) => !i.card && i.kind !== 'armor').map((i) => ({ id: G.idOf(i), name: i.name, kind: 'item', hold: /two hands/.test(i.usage || '') && !/one/.test(i.usage) ? 2 : 1, strike: 0, traits: i.traits || [], gear: i.key })));
    return heldGear.get(ch.gear);
  }
  /** Everything the character can hold: weapons (not fists or claws), shields, the rest of their gear (kind 'item'), and an object. */
  function itemsOf(ch) {
    if (ch.form) return ch.form.hands ? [OBJECT_ITEM] : [];      // in a battle form your gear is part of you
    const out = [];
    for (const o of ch.options || []) {
      const h = o.strike && o.strike.hands;
      if (o.strike && o.strike.modeOf) continue;          // the other half of a weapon that is there already
      if (h && h.hold > 0) out.push({ id: o.id, name: o.name, kind: 'weapon', hold: h.hold, strike: h.strike, twoHand: h.twoHand, melee: o.strike.attackType !== 'ranged', traits: o.traits, bomb: !!o.strike.bomb, added: !!o.strike.added });
    }
    // A character saved before shields were listed has only ch.shield.
    const shields = ch.shields || (ch.shield ? [Object.assign({ id: 'shield:0', buckler: /buckler/i.test(ch.shield.name) }, ch.shield)] : []);
    for (const s of shields) out.push({ id: s.id, name: s.name, kind: 'shield', hold: s.buckler ? 0 : 1, strike: 0, buckler: !!s.buckler, ac: s.ac, hardness: s.hardness, hp: s.hp, speedPenalty: s.speedPenalty || 0, traits: [] });
    // Anything the list doesn't have, taken in hand: one hand, so it fills a hand as a weapon would.
    return out.concat(gearItems(ch), OBJECT_ITEM);
  }
  /** What the hands hold now: { items, held, free, weapons, shield, buckler, twoHanded }. shield is the one that can be
   * raised: one in hand, or a buckler whose hand is free of weapons. twoHanded: names of weapons gripped in both hands. */
  function loadout(ch, held) {
    const items = itemsOf(ch), byId = new Map(items.map((i) => [i.id, i]));
    const list = (held || []).filter((h) => byId.has(h.id)).map((h) => Object.assign({}, byId.get(h.id), { hands: h.hands }));
    const used = list.reduce((n, h) => n + h.hands, 0);
    const weapons = list.filter((h) => h.kind === 'weapon');
    const buckler = list.find((h) => h.buckler) || null;
    const bucklerReady = !!buckler && weapons.reduce((n, w) => n + w.hands, 0) <= 1;
    const shield = list.find((h) => h.kind === 'shield' && !h.buckler) || (bucklerReady ? buckler : null);
    // A combination weapon's melee half is in the same hands (of: the weapon it is part of).
    for (const o of ch.options || []) {
      const whole = o.strike && o.strike.modeOf && weapons.find((w) => w.id === o.strike.modeOf);
      if (whole) weapons.push(Object.assign({}, whole, { id: o.id, name: o.name, of: whole.id, melee: true, traits: o.traits }));
    }
    return { items, held: list, free: Math.max(0, 2 - used), weapons, shield, buckler, twoHanded: weapons.filter((w) => w.hands === 2).map((w) => w.name) };
  }
  /** What a new character starts holding: the first weapon (ready to use, so a bow in both hands), and a shield in the
   * other hand if there is one free, or a buckler strapped on. */
  function defaultLoadout(ch) {
    if (ch.form) return defaultLoadout(ch.form.own);      // what you held is as it was when the form ends
    const items = itemsOf(ch), held = [];
    let free = 2;
    const w = items.find((i) => i.kind === 'weapon' && !i.bomb && !i.added);
    if (w) { const n = Math.max(w.hold, w.strike); held.push({ id: w.id, hands: n }); free -= n; }
    const sh = items.find((i) => i.kind === 'shield' && !i.buckler);
    const bk = items.find((i) => i.buckler);
    if (sh && free >= 1) held.push({ id: sh.id, hands: 1 });
    else if (bk) held.push({ id: bk.id, hands: 0 });
    return held;
  }

  /* ---------- Spells: slots, Focus Points and once-a-day spells ----------
   * tracker.spells is the shared spell-use state: { used: { key: n }, max: { key: n } }, keyed by names so it outlasts a
   * new import. The shared track() says what each spell draws on: a spontaneous caster's slots of a rank, the Focus
   * Point pool, or (prepared, innate, staves) each copy on its own. Cantrips draw on nothing. */

  /** What each spell card draws on: { tracked, byOption: { id: { kind: 'slots'|'focus'|'each', uses, pools, rank } } }.
   * pools: for slots, the entry's pools of the spell's rank and up, for casting it higher. */
  function spellUse(ch, raw) {
    const tracked = SU.track((ch.sheet && ch.sheet.spellcasting) || [], raw || {});
    const byOption = {};
    for (const o of ch.options || []) {
      const en = o.spell && tracked[o.spell.ci];
      if (!en) continue;
      const seen = new Set(), uses = [];
      for (const sp of en.spells || []) {
        if (!sp.use || C.key(sp.name) !== C.key(o.name) || Number(sp.rank) !== Number(o.spell.rank) || seen.has(sp.use.key)) continue;
        seen.add(sp.use.key);
        uses.push(sp.use);
      }
      if (!uses.length) continue;
      const kind = uses[0].each ? 'each' : uses[0].kind;
      const rank = Number(o.spell.rank);
      byOption[o.id] = { kind, uses, rank, entry: en.name, pools: kind === 'slots' ? (en.pools || []).filter((p) => p.rank >= rank).sort((a, b) => a.rank - b.rank) : [] };
    }
    return { tracked, byOption };
  }
  const leftIn = (u) => Math.max(0, u.max - u.used);
  /** What a spell card has left: { kind, left, max, rank, poolKey }. at: the slot rank it would be cast with. */
  function spellLeft(info, at) {
    if (info.kind === 'slots') {
      const p = info.pools.find((x) => x.rank === (at || info.rank));
      return p ? { kind: 'slots', left: leftIn(p), max: p.max, rank: p.rank, guess: !!p.guess } : { kind: 'slots', left: 0, max: 0, rank: at || info.rank };
    }
    return { kind: info.kind, left: info.uses.reduce((n, u) => n + leftIn(u), 0), max: info.uses.reduce((n, u) => n + u.max, 0), rank: info.rank };
  }
  /** Spends what casting draws on (rank: the slot used, for a spontaneous caster). Returns the new spell state, or null
   * when nothing is left. */
  function spendSpell(raw, info, rank) {
    let pick;
    if (info.kind === 'slots') pick = info.pools.find((p) => p.rank === (rank || info.rank));
    else pick = info.uses.find((u) => u.used < u.max);
    if (!pick || pick.used >= pick.max) return null;
    return SU.spend(raw, pick, 1);
  }
  /** A pool or once-a-day spell changed by hand: by 1 spends one, by -1 gives one back. */
  function adjustSpell(tracker, use, by) {
    const tr = JSON.parse(JSON.stringify(tracker));
    tr.spells = SU.spend(tr.spells, use, by);
    if (use.kind === 'focus') countFocus(tr, by, use.used);
    return tr;
  }
  /** tracker.focusSpent: Focus Points spent since the last Refocus, which some feats go by. was: how many were spent
   * before, for a tracker saved without the count. */
  function countFocus(tr, by, was) { tr.focusSpent = Math.max(0, (Number.isInteger(tr.focusSpent) ? tr.focusSpent : was || 0) + by); }
  /** A pool's size changed by hand (when Pathbuilder gave no count and the app guessed). */
  function resizePool(tracker, use, by) {
    const tr = JSON.parse(JSON.stringify(tracker));
    tr.spells = SU.resize(tr.spells, use, by);
    return tr;
  }
  /** How many Focus Points a Refocus gives back: { n, from }. 1, unless a feat says the pool refills, or that enough
   * points spent since the last Refocus (spent) give more back. */
  function refocusGain(ch, spent) {
    let out = { n: 1, from: null };
    for (const o of ch.options.concat(ch.passives || [])) for (const s of String(o.text || '').split(/(?<=[.!?])\s+|\n+/)) {
      if (/\bwhen(?:ever)? you Refocus\b.*\b(?:refill your focus pool|regain all your Focus Points)\b/i.test(s)) return { n: Infinity, from: o.name };
      const more = /\brecover (\d+) Focus Points when you Refocus\b/i.exec(s), need = /\bspent at least (\d+) Focus Points\b/i.exec(s);
      if (more && Number(more[1]) > out.n && (!need || spent >= Number(need[1]))) out = { n: Number(more[1]), from: o.name };
    }
    return out;
  }
  /** Refocus (10 minutes): Focus Points back. Returns { tracker, n, from (the feat that gives more than one) } or { error }. */
  function refocus(tracker, ch) {
    const pool = spellUse(ch, tracker.spells).tracked.map((en) => (en.pools || []).find((p) => p.kind === 'focus')).find(Boolean);
    if (!pool) return { error: 'No Focus Points to get back.' };
    if (!pool.used) return { error: 'Your Focus Points are full.' };
    const gain = refocusGain(ch, Number.isInteger(tracker.focusSpent) ? tracker.focusSpent : pool.used), n = Math.min(gain.n, pool.used);
    return { tracker: Object.assign(adjustSpell(tracker, pool, -n), { focusSpent: 0 }), n, from: gain.from };
  }

  /* ---------- Skill action outcomes ----------
   * The shared skill-actions list says, for Trip, Demoralize, Feint and the rest, what each degree of success does and
   * to whom. What happens to the target is told; what happens to the player (falling prone, getting free, being
   * off-guard) is put on their conditions. */
  const DEGREES = ['criticalSuccess', 'success', 'failure', 'criticalFailure'];
  /** The shared skill action an option is, by name, or null. */
  function skillAction(o) { const k = C.key(o && (o.as || o.name)); return (o && !o.strike && !o.spell && SA.ACTIONS.find((a) => C.key(a.name) === k)) || null; }
  /** What the roll is against, for the card: "the target's Fortitude DC". */
  function versusText(a) { return a.vs === 'recall' ? 'the Recall Knowledge DC the GM sets' : 'the target\'s ' + SA.vsLabel(a.vs) + ' DC'; }
  /** What a result does: { text, self: [what it changes for the player, in words], damage }. actor: the character's name. */
  function outcomeOf(a, degree, actor) {
    const out = SA.outcome(a, degree, actor, 'the target');
    const self = [];
    for (const c of out.on) if (c.who === 'self') self.push({ add: c.cond, value: c.value });
    for (const c of out.off) if (c.who === 'self') for (const k of c.conds) self.push({ remove: k });
    // rounds 1: until the start of your next turn (Disarm); 2: until the end of your next turn (Feint)
    if (out.effect && out.effect.who === 'self') self.push({ add: 'off-guard', value: 1, note: out.effect.label, until: out.effect.rounds >= 2 ? 'end-next' : 'start-next', from: a.name });
    // "the target" opens some sentences: "The target is frightened 1."
    return { degree, text: out.text.replace(/(^|[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase()), self, damage: out.damage };
  }
  /* ---------- Healing checks: Treat Wounds and Battle Medicine ----------
   * Rolled against a DC the healer picks by their Medicine rank (15; 20 for +10 HP as an expert; 30 for +30 as a
   * master; 40 for +50 as legendary), not against a target. Battle Medicine uses Treat Wounds' DCs and healing but
   * leaves the wounded condition. Medic Dedication adds 5, 10 or 15 HP at DC 20, 30 or 40. */
  const HEAL_TIERS = [{ rank: 'T', dc: 15, add: 0 }, { rank: 'E', dc: 20, add: 10 }, { rank: 'M', dc: 30, add: 30 }, { rank: 'L', dc: 40, add: 50 }];
  const MEDIC_ADD = { 20: 5, 30: 10, 40: 15 };
  const HEALING_CHECKS = {
    'treat wounds': { wounded: true, immune: 'The patient can\'t be treated with Treat Wounds again for 1 hour.', more: ' Treated for a full hour instead, it regains double.' },
    'battle medicine': { wounded: false, immune: 'The patient is immune to your Battle Medicine for 1 day.' }
  };
  const RANK_ORDER = ['U', 'T', 'E', 'M', 'L'];
  const has1 = (ch, name) => !!ch && (ch.options || []).concat(ch.passives || []).some((x) => C.key(x.name) === name);
  /** A healing check's average healing at a DC with a check bonus: crits and successes heal, a critical failure hurts. */
  function healAverage(bonus, tier) {
    let sum = 0;
    for (let nat = 1; nat <= 20; nat++) {
      const d = R.degreeOfSuccess(nat + bonus, tier.dc, nat);
      sum += d === 'criticalSuccess' ? 18 + tier.add + tier.medic : d === 'success' ? 9 + tier.add + tier.medic : d === 'criticalFailure' ? -4.5 : 0;
    }
    return sum / 20;
  }
  /**
   * An option that is a healing check (Treat Wounds, Battle Medicine), or null. bonus: the check's bonus as it stands,
   * for picking the DC that heals the most on average. Returns { name, wounded, immune, tiers: [{ dc, add, medic, avg }],
   * best (that DC) }. The tiers go up to the healer's Medicine rank (all of them when the rank isn't known).
   */
  function healingCheck(o, ch, bonus) {
    const info = o && !o.strike && !o.spell ? HEALING_CHECKS[C.key(o.name)] : null;
    if (!info) return null;
    const rank = C.skillRank(ch, 'medicine');
    const top = rank ? RANK_ORDER.indexOf(rank) : RANK_ORDER.length - 1;
    const medic = has1(ch, 'medic dedication'), forensic = !info.wounded && has1(ch, 'forensic medicine methodology') ? Number(ch.level) || 0 : 0;      // more Hit Points on a success
    const tiers = HEAL_TIERS.filter((t) => RANK_ORDER.indexOf(t.rank) <= Math.max(1, top))
      .map((t) => Object.assign({}, t, { medic: (medic ? MEDIC_ADD[t.dc] || 0 : 0) + forensic }));
    let best = tiers[0];
    for (const t of tiers) {
      t.avg = Number.isFinite(bonus) ? Math.round(healAverage(bonus, t) * 10) / 10 : null;
      if (t.avg !== null && t.avg > best.avg) best = t;
    }
    const quick = info.wounded && has1(ch, 'continual recovery');
    return { name: o.name, wounded: info.wounded, immune: (quick ? 'With Continual Recovery, the patient can be treated again after 10 minutes.'  : forensic ? 'The patient is immune to your Battle Medicine for 1 hour.' : info.immune) + (info.more || ''), tiers, best: best.dc };
  }
  /** The tier for a DC picked on the card, else the one that heals the most on average. */
  function healTier(hc, dc) { return hc.tiers.find((t) => t.dc === Number(dc)) || hc.tiers.find((t) => t.dc === hc.best) || hc.tiers[0]; }
  /** The healing dice for a tier: "2d8+10", "4d8" on a critical success. */
  function healFormula(tier, crit) { const add = tier.add + tier.medic; return (crit ? '4d8' : '2d8') + (add ? '+' + add : ''); }
  /** What a healing check's result does: { label, text, heal: { formula } | null, damage: { formula, type } | null }. */
  function healOutcome(hc, tier, degree) {
    const label = { criticalSuccess: 'Critical success', success: 'Success', failure: 'Failure', criticalFailure: 'Critical failure' }[degree];
    if (degree === 'criticalSuccess' || degree === 'success') {
      const f = healFormula(tier, degree === 'criticalSuccess');
      return { label, text: 'The patient regains ' + f + ' HP' + (hc.wounded ? ' and loses the wounded condition.' : ' (the wounded condition stays).') + ' ' + hc.immune, heal: { formula: f }, damage: null };
    }
    if (degree === 'criticalFailure') return { label, text: 'The patient takes 1d8 damage. ' + hc.immune, heal: null, damage: { formula: '1d8', type: 'untyped' } };
    return { label, text: 'No healing. ' + hc.immune, heal: null, damage: null };
  }

  /** The tracker with what a result does to the player put on. Returns { tracker, applied: ['Prone', 'No longer grabbed'] }.
   * A timed effect (a failed Feint's off-guard) gets its timer, counted from now: the outcome of an action is on your turn
   * unless you pressed End turn. */
  function applyOutcome(tracker, outcome) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const res = applyConds(tr.conditions, outcome.self, isMyTurn(tracker));
    tr.conditions = res.conditions;
    return { tracker: tr, applied: res.applied };
  }
  /** Conditions put on or taken off a list ({ add, value, until, from } / { remove }). A valued one already on is
   * raised to the new value, never lowered (frightened 1 on a frightened 2 creature leaves it at 2). */
  /* A penalty (or a bonus) on a target that is no condition: { penalty: ["-1 status ac,saves | when"], until?, label? } in abilities.json. It is kept among the target's
   * conditions, with their timers and chips, as { key: 'fx:<card>', label, mods, until? }: your rolls count it, and the GM reads the rest off the chip. */
  function penaltyOf(o, p, vars) {
    const mods = modsOf(p.penalty || p.mods, vars);
    return mods.length ? [{ penalty: mods, key: 'fx:' + C.slug(o.name), label: p.name || o.name, until: p.until || '' }].map((x) => (p.name ? Object.assign(x, { from: o.name }) : x)) : [];
  }
  function applyConds(conds, list, inTurn) {
    let out = (conds || []).slice();
    const applied = [];
    for (const s of list || []) {
      if (s.penalty) {
        const until = s.until ? untilFor(s.until, inTurn, s.from || s.label) : null, c = Object.assign({ key: s.key, value: 1, label: s.label, mods: s.penalty }, until ? { until } : null);
        out = out.filter((x) => x.key !== s.key).concat(c);
        applied.push((s.from ? s.label + ': ' : '') + s.penalty.map(EF.modText).join('; ') + (until ? ' ' + untilText(until) : ''));
        continue;
      }
      if (s.add && s.until) {
        const until = untilFor(s.until, inTurn, s.from);
        const had = out.find((c) => c.key === s.add);
        if (!had) out = addCondition(out, s.add, s.value);
        // one already on with no timer of its own lasts anyway; prone's off-guard gets the timer so it outlasts standing up
        if (!had || had.auto || had.until) out = setUntil(out, s.add, until);
        applied.push(conditionLabel({ key: s.add, value: s.value }) + (s.against ? ' ' + s.against : '') + ' ' + untilText(until));
        continue;
      }
      if (s.add) {
        const had = out.find((c) => c.key === s.add);
        if (!had) { out = addCondition(out, s.add, s.value); applied.push(conditionLabel({ key: s.add, value: s.value })); }
        else if (s.value > (had.value || 0) && CONDITION_LIST.some((d) => d.key === s.add && d.valued)) { out = setConditionValue(out, s.add, s.value); applied.push(conditionLabel({ key: s.add, value: s.value })); }
      }
      if (s.remove && has(out, s.remove)) { out = removeCondition(out, s.remove); applied.push('No longer ' + s.remove); }
    }
    return { conditions: out, applied };
  }

  /* ---------- Targets ----------
   * The creatures the player is fighting, with what the GM has told them: AC, save and Perception modifiers, HP. A roll
   * is then made against the picked target's DC for it (AC for an attack, Fortitude DC for a Trip...), lowered by its
   * conditions (off-guard, frightened...). What a skill action does to the target (prone, frightened, grabbed, a
   * Feint's off-guard) is put on it, with a timer counted in the player's turns. */
  const TARGET_STATS = [
    { key: 'ac', label: 'AC', dc: true }, { key: 'fortitude', label: 'Fort' }, { key: 'reflex', label: 'Ref' },
    { key: 'will', label: 'Will' }, { key: 'perception', label: 'Perception' }
  ];
  const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  /** A target from what was typed: numbers left blank stay unknown (null). */
  function newTarget(fields, id) {
    const f = fields || {};
    const t = { id: id || 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: String(f.name || '').trim() || 'Target', conditions: [] };
    for (const s of TARGET_STATS) t[s.key] = num(f[s.key]);
    t.maxHp = num(f.maxHp !== undefined ? f.maxHp : f.hp);
    t.hp = num(f.hp !== undefined ? f.hp : f.maxHp);
    return t;
  }
  const targetsOf = (tr) => (tr && tr.targets) || [];
  /** Whether a target's numbers are kept from the player: a live creature whose GM hasn't revealed them yet (the GM
   * Aid's reveal). Rolls are still judged against them; the screen shows only the result. */
  const numbersHidden = (t) => !!(t && t.live && t.known === false);
  /** The favorites as chips under This turn: the pinned cards that take an action or are free (not reactions, which
   * have their own column, nor cards with no cost), in the order they were pinned. */
  function favoriteChips(cards, ids) {
    const at = new Map((ids || []).map((id, i) => [id, i]));
    return (cards || []).filter((c) => at.has(c.o.id) && c.o.cost !== 'reaction' && ((c.o.costs && c.o.costs.length) || c.o.cost))
      .sort((a, b) => at.get(a.o.id) - at.get(b.o.id));
  }
  function currentTarget(tr) { return targetsOf(tr).find((t) => t.id === (tr && tr.targetId)) || null; }
  function withTargets(tracker, fn) {
    const tr = JSON.parse(JSON.stringify(tracker));
    tr.targets = targetsOf(tr);
    fn(tr);
    return tr;
  }
  /** Adds a target and picks it. */
  function addTarget(tracker, fields) {
    return withTargets(tracker, (tr) => { const t = newTarget(fields); tr.targets.push(t); tr.targetId = t.id; });
  }
  function updateTarget(tracker, id, patch) {
    return withTargets(tracker, (tr) => {
      tr.targets = tr.targets.map((t) => {
        if (t.id !== id) return t;
        const n = Object.assign({}, t);
        for (const [k, v] of Object.entries(patch || {})) n[k] = k === 'name' ? String(v || '').trim() || t.name : k === 'conditions' ? v : num(v);
        return n;
      });
    });
  }
  function removeTarget(tracker, id) {
    return withTargets(tracker, (tr) => {
      tr.targets = tr.targets.filter((t) => t.id !== id);
      if (tr.targetId === id) { const alive = tr.targets.filter((t) => !t.dead); tr.targetId = alive.length ? alive[alive.length - 1].id : null; }
    });
  }
  /** Picks a target (none for an id not on the list). A dead one (a live creature the GM Aid says is dead) can't be. */
  function pickTarget(tracker, id) { return withTargets(tracker, (tr) => { tr.targetId = tr.targets.some((t) => t.id === id && !t.dead) ? id : null; }); }
  /** The target's conditions changed by fn(conditions). */
  function targetConditions(tracker, id, fn) {
    return withTargets(tracker, (tr) => { tr.targets = tr.targets.map((t) => (t.id === id ? Object.assign({}, t, { conditions: fn(t.conditions || []) }) : t)); });
  }
  /** Damage to a target (healing when negative). Returns { tracker, before, after }. */
  function hurtTarget(tracker, id, amount) {
    let before = null, after = null;
    const tr = withTargets(tracker, (x) => {
      x.targets = x.targets.map((t) => {
        if (t.id !== id || t.hp === null) return t;
        before = t.hp;
        after = Math.max(0, Math.min(t.maxHp !== null ? t.maxHp : Infinity, t.hp - amount));
        return Object.assign({}, t, { hp: after });
      });
    });
    return { tracker: tr, before, after };
  }
  /** The end of the target's own turn: its frightened goes down by 1. Returns { tracker, note }. */
  function targetTurnEnded(tracker, id) {
    const t = targetsOf(tracker).find((x) => x.id === id);
    const fr = t ? val(t.conditions, 'frightened') : 0;
    if (!fr) return { tracker, note: '' };
    return { tracker: targetConditions(tracker, id, (c) => setConditionValue(c, 'frightened', fr - 1)), note: fr > 1 ? 'frightened down to ' + (fr - 1) : 'no longer frightened' };
  }
  const statTargetFor = (vs) => (vs === 'ac' ? R.acTarget() : vs === 'perception' ? R.perceptionTarget() : ['fortitude', 'reflex', 'will'].includes(vs) ? R.saveTarget(vs) : R.skillTarget(vs));
  /** What a roll by the player is against: 'ac' for an attack, a save or Perception for a skill action, or null (no
   * target DC: Recall Knowledge, a check with no target, a save spell, which the target rolls). */
  function vsOf(o) {
    if (!o) return null;
    if (o.strike || isSpellAttack(o)) return 'ac';
    const a = skillAction(o);
    if (a) return a.vs === 'recall' ? null : a.vs;
    return o.vs || null;
  }
  /** The target's DC against a roll: { dc, base, mods: [applied { label, value }], label ("AC", "Fortitude DC") }, or
   * null when the GM hasn't given that number. Conditions on the target lower it. */
  /* The conditions that change a target's numbers here. A live target's numbers come from the GM Aid with the GM's
   * conditions already counted (gmConditions), so only the ones the player put on that the GM has not are added. */
  function countedConditions(t) {
    if (!t.live) return t.conditions || [];
    const gm = new Set((t.gmConditions || []).map((c) => c.key));
    return (t.conditions || []).filter((c) => !gm.has(c.key));
  }
  /** What a target's conditions, and the penalties you put on it, do to a number. One that counts only sometimes is left to its chip. */
  function targetMods(t, target) {
    const mine = countedConditions(t);
    return R.conditionModifiers(mine, target).concat(...mine.map((c) => (c.mods || []).filter((m) => !m.when && EF.applies(m, target)).map((m) => ({ label: c.label, type: m.type, value: m.value }))));
  }
  function targetDc(t, vs) {
    if (!t || !vs) return null;
    const base = vs === 'ac' ? t.ac : Number.isFinite(t[vs]) ? 10 + t[vs] : null;
    if (!Number.isFinite(base)) return null;
    const res = R.resolveModifiers(targetMods(t, statTargetFor(vs)));
    return { dc: base + res.total, base, mods: res.modifiers.filter((m) => m.applied), label: vs === 'ac' ? 'AC' : (SA.vsLabel(vs) || vs) + ' DC' };
  }
  /** The target's modifier for its own save (a spell the player cast): { bonus, mods }, or null. */
  function targetSave(t, statistic) {
    if (!t || !Number.isFinite(t[statistic])) return null;
    const res = R.resolveModifiers(targetMods(t, R.saveTarget(statistic)));
    return { bonus: t[statistic] + res.total, mods: res.modifiers.filter((m) => m.applied) };
  }
  /** The d20 the player needs for a success and a critical success against a DC: { hit, crit } (21: only a natural
   * 20 can help, and only by one step). */
  function needed(bonus, dc) {
    const at = (n) => Math.max(2, Math.min(21, n - bonus));
    return { hit: at(dc), crit: at(dc + 10) };
  }
  /** What a skill action's result does to its target: [{ add, value, until, note }] for applyConds. */
  function targetEffects(a, degree) {
    const out = SA.outcome(a, degree, 'you', 'the target');
    const list = [];
    const timed = /\buntil the end of you's next turn\b|\buntil the end of your next turn\b/i.test(out.text) ? 'end-next' : null;
    for (const c of out.on) if (c.who === 'target') list.push(Object.assign({ add: c.cond, value: c.value }, timed ? { until: timed, from: a.name } : {}));
    for (const c of out.off) if (c.who === 'target') for (const k of c.conds) list.push({ remove: k });
    if (out.effect && out.effect.who === 'target') list.push({ add: 'off-guard', value: 1, until: out.effect.rounds >= 2 ? 'end-next' : 'end-turn', from: a.name, against: 'to your melee attacks' });
    return list;
  }
  /** A skill action's result put on a target. Returns { tracker, applied: ['Prone', ...] }. */
  function applyToTarget(tracker, id, a, degree) {
    const t = targetsOf(tracker).find((x) => x.id === id);
    const list = t ? targetEffects(a, degree) : [];
    if (!list.length) return { tracker, applied: [] };
    let applied = [];
    const tr = targetConditions(tracker, id, (c) => { const r = applyConds(c, list, isMyTurn(tracker)); applied = r.applied; return r.conditions; });
    return { tracker: tr, applied };
  }

  /* ---------- Strike and spell outcomes ----------
   * An attack (a Strike, or a spell with the attack trait) is rolled against the target's AC: a hit deals its damage, a
   * critical hit double, with deadly and fatal dice. A save spell is rolled against by the target: what each of their
   * results does comes from the spell's own result lines, and how much of the damage they take from the basic save's
   * none, half, full, double, or what a non-basic spell says (the shared spells saveScale). */
  const ATTACK_LABEL = { criticalSuccess: 'Critical hit', success: 'Hit', failure: 'Miss', criticalFailure: 'Critical miss' };
  const SAVE_LABEL = { criticalSuccess: 'Critical success', success: 'Success', failure: 'Failure', criticalFailure: 'Critical failure' };
  const RESULT_HEAD = { criticalSuccess: 'Critical Success', success: 'Success', failure: 'Failure', criticalFailure: 'Critical Failure' };
  /** A spell's own line for a result: "The target is Frightened 2." or ''. */
  function resultLine(text, degree) {
    const m = new RegExp('(?:^|\\n)[ \\t]*' + RESULT_HEAD[degree] + '\\b[ \\t]*([^\\n]*)').exec(String(text || ''));
    return m ? m[1].trim() : '';
  }
  /** A card's line for a result: written by hand where its text hides it in a sentence (o.results, with its short names), else the text's own. */
  const RESULT_KEY = { criticalSuccess: 'crit', success: 'success', failure: 'failure', criticalFailure: 'critfail' };
  function lineOf(o, degree, castRank) { return (o && o.results && o.results[RESULT_KEY[degree]]) || resultLine(textOf(o, castRank), degree); }
  /* Critical specialization: what a critical hit does besides the damage, by weapon group (Player Core), in short.
   * f: { dc (class DC or null), dice (the weapon's damage dice), potency }. */
  const SAVE_VS = (f) => (f.dc ? 'DC ' + f.dc : 'your class DC');
  const CRIT_SPEC = {
    axe: () => 'Pick a creature adjacent to the target and within your reach: if its AC is no higher than this attack roll, it takes damage equal to the weapon damage dice you rolled (not doubled, no bonuses).',
    bomb: () => 'The splash spreads to 10 feet.',
    bow: () => 'If the target is beside a surface, the arrow pins it there: immobilized until it Interacts to pull free (DC 10 Athletics).',
    brawling: (f) => 'The target attempts a Fortitude save against ' + SAVE_VS(f) + ': on a failure, it is slowed 1 until the end of your next turn.',
    club: () => 'You knock the target up to 10 feet away from you (forced movement).',
    crossbow: (f) => 'The target takes 1d8 persistent bleed damage' + (f.potency ? ' + ' + f.potency : '') + '.',
    dart: (f) => 'The target takes 1d6 persistent bleed damage' + (f.potency ? ' + ' + f.potency : '') + '.',
    firearm: (f) => 'The target attempts a Fortitude save against ' + SAVE_VS(f) + ': on a failure, it is stunned 1.',
    flail: () => 'The target is knocked prone.',
    hammer: () => 'The target is knocked prone.',
    knife: (f) => 'The target takes 1d6 persistent bleed damage' + (f.potency ? ' + ' + f.potency : '') + '.',
    pick: (f) => 'The target takes ' + 2 * Math.max(1, f.dice) + ' more damage (2 for each weapon damage die).',
    polearm: () => 'You move the target 5 feet in a direction of your choice (forced movement).',
    shield: () => 'You knock the target back 5 feet (forced movement).',
    sling: (f) => 'The target attempts a Fortitude save against ' + SAVE_VS(f) + ': on a failure, it is stunned 1.',
    spear: () => 'The target is clumsy 1 until the start of your next turn.',
    sword: () => 'The target is off-guard until the start of your next turn.'
  };
  /* What each group's effect puts on the target: a condition (with a timer counted in your turns), after a Fortitude
   * save against your class DC for some. ask: only when the table says so (the bow pins only beside a surface).
   * Forced movement, splash, bleed and extra damage stay as text. */
  const CRIT_SPEC_EFFECT = {
    bow: { add: 'immobilized', value: 1, ask: 'If it is beside a surface' },
    brawling: { add: 'slowed', value: 1, until: 'end-next', save: 'fortitude' },
    firearm: { add: 'stunned', value: 1, save: 'fortitude' },
    sling: { add: 'stunned', value: 1, save: 'fortitude' },
    flail: { add: 'prone', value: 1 },
    hammer: { add: 'prone', value: 1 },
    spear: { add: 'clumsy', value: 1, until: 'start-next' },
    sword: { add: 'off-guard', value: 1, until: 'start-next' }
  };
  /** A group's effect on the target: { add, value, until, save, dc (your class DC, for a save), ask, label } or null. */
  function critSpecEffect(group, ch) {
    const e = CRIT_SPEC_EFFECT[group];
    if (!e) return null;
    return Object.assign({}, e, { dc: e.save && ch && Number.isFinite(ch.classDc) ? ch.classDc : null, label: conditionLabel({ key: e.add, value: e.value }) });
  }
  /** The effect put on a target: after its save when saveDegree is given (only a failure puts it on). Returns
   * { tracker, applied, resisted }. */
  function applyCritSpec(tracker, id, group, ch, saveDegree) {
    const e = critSpecEffect(group, ch);
    if (!e || !targetsOf(tracker).some((t) => t.id === id)) return { tracker, applied: [], resisted: false };
    if (saveDegree && (saveDegree === 'success' || saveDegree === 'criticalSuccess')) return { tracker, applied: [], resisted: true };
    const item = Object.assign({ add: e.add, value: e.value }, e.until ? { until: e.until, from: 'Critical specialization' } : {});
    let applied = [];
    const tr = targetConditions(tracker, id, (c) => { const r = applyConds(c, [item], isMyTurn(tracker)); applied = r.applied; return r.conditions; });
    return { tracker: tr, applied, resisted: false };
  }
  // What hands it out: "you gain access to the critical specialization effects of...", "you get its critical
  // specialization effect", "you apply the critical specialization effect"; not a feat that only mentions one.
  const CRIT_SPEC_GRANT = /\b(?:gain access to|get|apply|use) (?:the |its |their )?critical specialization effects?\b/i;
  /** Where the character's critical specialization comes from: [{ from, text }], text the sentence that says when. */
  function critSpecSources(ch) {
    const out = [];
    for (const o of (ch && (ch.options || []).concat(ch.passives || [])) || []) {
      if (o.item) continue;
      const s = [o.requirements, o.text].filter(Boolean).join(' ').split(/(?<=[.!?])\s+|\n+/).find((x) => CRIT_SPEC_GRANT.test(x));
      if (s) out.push({ from: o.name, text: s.trim() });
    }
    return out;
  }
  /** A critical hit's specialization effect with this Strike: { group, text, when: [{ from, text }], always } or null when
   *  the weapon's group is not known or nothing gives the character the effect. always: a grievous rune gives it. */
  function critSpec(o, ch) {
    const g = o && o.strike && o.strike.weaponGroup;
    if (!g || !CRIT_SPEC[g]) return null;
    const when = critSpecSources(ch), always = !!o.strike.grievous;
    if (!when.length && !always) return null;
    const dice = (o.strike.damage || []).reduce((n, d) => n + (d.precision || d.persistent ? 0 : Number((/^(\d+)d/.exec(d.formula || '') || [])[1]) || 0), 0);
    return { group: g, text: CRIT_SPEC[g]({ dc: ch && ch.classDc, dice, potency: o.strike.potency || 0 }), when: always ? [{ from: 'Grievous rune', text: 'The rune gives this weapon its critical specialization effect.' }].concat(when) : when, always };
  }
  // (Thrall Charge is a spell too, but what it rolls is a thrall's Strike: o.strike.)
  // (an impulse attack is one too: the class DC less 10, against AC, with damage of its own)
  const isSpellAttack = (o) => !!(o && (o.spell || o.attackBy) && !o.strike && o.traits.includes('attack'));
  /** What an attack's result does: { degree, label, text, hit, crit }, and on a critical hit with a Strike, spec: its
   *  critical specialization (critSpec) when ch is given and has it. */
  function attackOutcome(o, degree, ch) {
    const out = attackOutcomeBase(o, degree);
    const spec = out.crit && ch ? critSpec(o, ch) : null;
    return spec ? Object.assign(out, { spec }) : out;
  }
  function attackOutcomeBase(o, degree) {
    const hit = degree === 'success' || degree === 'criticalSuccess', crit = degree === 'criticalSuccess';
    let text = crit ? 'Double damage.' : hit ? 'Full damage.' : 'No damage.';
    if (crit && o.strike) {
      const ct = R.critTraits(o.traits);
      if (ct.fatal) text = 'Double damage, with d' + ct.fatal.sides + ' dice and one more d' + ct.fatal.sides + ' (fatal).';
      if (ct.deadly) text = text.replace(/\.$/, '') + ', plus ' + ct.deadly.count + 'd' + ct.deadly.sides + ' (deadly).';
    }
    // a spell attack with result lines of its own (Ignition, Spiritual Armament) says what they are
    const own = o.results ? lineOf(o, degree) : o.spell ? resultLine(textOf(o), degree) : '';
    if (own) text = own;
    const splash = o.strike && (o.strike.damage || []).find((d) => d.splash);
    if (splash) {
      const n = splash.formula + ' ' + splash.type + ' splash';
      if (hit) text = text.replace(/\.$/, '') + (crit ? ' (not the splash)' : '') + '. Everything else within 5 feet of it takes ' + n + '.';
      else if (degree === 'failure') text = 'It takes only the ' + n + ', and so does everything within 5 feet of it.';
    }
    if (crit && o.strike && o.strike.onCrit) text += ' ' + o.strike.onCrit;
    if (degree === 'criticalFailure' && o.strike) text = 'No damage.';
    return { degree, label: ATTACK_LABEL[degree], text, hit, crit };
  }
  /** "(2+@rank)d6+4" at a rank: "5d6+4". */
  function plainDice(formula, rank) {
    return tidyDice(SP.fillIn(formula, { rank }));
  }
  function tidyDice(t) { return String(t).replace(/[\s()]/g, '').replace(/\+-/g, '-').replace(/[+-]0$/, ''); }
  /** A spell's damage, cast at castRank (a higher slot heightens it). Its own by hand (o.cast) where the list has none. */
  function spellEntries(o, castRank) {
    const s = o && (o.spell || o.ability);
    if (!s) return [];
    if (o.cast && o.spell) return o.cast.map((d) => Object.assign({}, d, { formula: plainDice(d.formula, Number(castRank) || Number(s.castRank) || Number(s.rank) || 1) }));
    return castRank && s.base && Number(castRank) !== Number(s.rank) ? SP.damageAt(s.base, castRank) : (s.damage || []);
  }
  /* ---------- Harm and Heal ----------
   * Each heals one kind of creature and harms the other: Heal the living and the undead, Harm the other way round. The
   * player picks which on the card. The number of actions sets the range, and two actions add 8 HP a rank to healing
   * (never to damage). With three, everything in the area is healed or harmed at once by the one roll. */
  const VITAL_RANGE = { 1: 'touch', 2: '30 feet' };
  /** 'heal' or 'harm' for those spells' cards ("Harm (H+2)" too), else null. */
  function vitalKind(o) { const k = o && o.spell && o.costs ? SP.nameKey(o.name) : ''; return k === 'heal' || k === 'harm' ? k : null; }
  const isUndead = (ch) => ((ch.sheet && ch.sheet.traits) || []).some((t) => C.key(t) === 'undead')
    || ['void healing', 'negative healing', 'basic undead benefits', 'dhampir'].some((n) => has1(ch, n));
  /**
   * Harm or Heal as cast: { kind, mode, actions, rank, where, heals, harms, heal, self }, or null for another card.
   * opts: { mode: 'heal' | 'harm' (else what the spell is named for), actions, castRank }.
   * heals / harms: who. heal: the healing's formula, null when it only harms. self: whether it would heal this character.
   */
  function vitalCast(o, ch, opts) {
    const kind = vitalKind(o);
    if (!kind) return null;
    const p = opts || {}, actions = o.costs.includes(p.actions) ? p.actions : o.costs[0];
    const rank = Number(p.castRank) || Number(o.spell.castRank) || Number(o.spell.rank) || 1;
    const both = actions === 3, mode = p.mode === 'heal' || p.mode === 'harm' ? p.mode : kind;
    // the shared rules give the added healing under Heal only; Harm heals by the same numbers
    const v = SU.version(null, { name: 'Heal', time: o.spell.time, castRank: rank }, actions), invert = kind === 'harm' && has1(ch, 'invert harm');
    const dice = spellEntries(o, p.castRank).map((d) => d.formula).join('+'), plus = (v.plus || 0) + powerOf(o, ch, p.castRank);
    const area = both ? (kind === 'harm' && has1(ch, 'overwhelming harm') ? '30- or 60-foot emanation' : v.area) : '';
    return { kind, mode, actions, rank, both, where: area || VITAL_RANGE[actions] || '',
      heals: kind === 'heal' ? 'living' : invert ? 'undead or living' : 'undead', harms: kind === 'heal' ? 'undead' : 'living',
      heal: both || mode === 'heal' ? dice + (plus ? '+' + plus : '') : null,
      self: isUndead(ch) ? kind === 'harm' : kind === 'heal' || invert };
  }

  /* More healing with two actions, per spell rank (their text). */
  const TWO_ACTION_HEAL = { 'heal animal': 8, 'heal companion': 8 };
  /**
   * The other healing spells (Soothe, Lay on Hands): { heal: formula at the rank cast, many (an area's, or several
   * targets), self (it can be you), only (it is always you) }. Null for Harm and Heal (vitalCast), a spell with a save,
   * and one whose text doesn't restore its dice as Hit Points in one go.
   */
  const powerOf = (o, ch, castRank) => spellPower(o, ch, null, castRank, true).reduce((n, m) => n + m.value, 0);      // to healing
  function healSpell(o, ch, opts) {
    const h = healSpellBase(o, ch, opts), n = h ? powerOf(o, ch, opts && opts.castRank) : 0;
    return n ? Object.assign(h, { heal: plusFlat(h.heal, n) }) : h;
  }
  function healSpellBase(o, ch, opts) {
    const s = o && o.spell, p = opts || {}, key = o ? SP.nameKey(o.name) : '';
    // a spell with versions: the one that heals says how much, one that harms heals nobody (Lay on Hands on an undead creature)
    if (s && o.variant && o.variant.heal) return { heal: plainDice(o.variant.heal, Number(p.castRank) || Number(s.castRank) || Number(s.rank) || 1), many: false, self: true, only: false };
    if (s && o.variant && o.variant.damage) return null;
    if (!s || (s.save && key !== 'soothing mist') || vitalKind(o) || isSpellAttack(o) || !o.traits.includes('healing') || key === 'life siphon') return null;
    const rank = Number(p.castRank) || Number(s.castRank) || Number(s.rank) || 1, text = String(o.text || '');
    const entries = spellEntries(o, p.castRank);
    if (key === 'lay on hands') return { heal: String(6 * rank), many: false, self: true, only: false };
    if (!entries.length || !/Hit Points|\bHP\b/.test(text)) return null;
    const more = TWO_ACTION_HEAL[key] && p.actions === 2 ? '+' + TWO_ACTION_HEAL[key] * rank : '';
    const target = String(s.target || '');
    return { heal: entries.map((d) => d.formula).join('+') + more, many: !!s.area || /up to|creatures|allies/.test(target),
      self: !/other than you|your animal companion|animal|thrall/.test(target), only: !target && !s.area && /\byou regain\b/i.test(text) };
  }

  /* ---------- What went into a check ---------- */
  /**
   * A roll's bonus taken apart, for its result: { base (the sheet's number), mods: [{ label, value, type, from, applied, why }] }.
   * roll: { bonus, mods }; effects: the tracker's as the roll was made, which say where a bonus came from ("from Val").
   * A modifier that didn't count (a second status bonus) stays in, with why.
   */
  function rollParts(roll, effects) {
    const mods = (roll.mods || []).map((m) => {
      const e = m.fx ? (effects || []).find((x) => x.id === m.fx) : null;
      const from = !e ? '' : e.byName ? 'from ' + e.byName : e.gm ? 'from the GM' : e.source || '';
      return { label: m.label, value: m.value, type: m.type && m.type !== 'untyped' ? m.type : '', from, applied: !!m.applied, why: m.applied ? '' : m.reason || 'not counted' };
    });
    return { base: roll.bonus - mods.reduce((n, m) => n + (m.applied ? m.value : 0), 0), mods };
  }

  /** A card's rules text, with a spell's numbers as cast at a rank (its own when none is given): "(@item.rank)d6" reads "4d6". */
  function textOf(o, castRank) { return o && o.spell ? SP.atRank(o.text, Number(castRank) || o.spell.castRank || o.spell.rank || 1) : (o && o.text) || ''; }

  /** What each of the target's save results does (a save spell's, or an ability's with a save): { basic, statistic, dc, onSuccess, results: [{ degree, label, text, share }] }
   *  share: the part of the damage taken (0, 0.5, 1, 2); null when the spell deals none. Null when the spell has no save.
   *  castRank: the slot it was cast from, for the numbers its lines give. */
  function saveResults(o, castRank) {
    const s = o && (o.spell || o.ability);
    if (s && !s.save && o.sure && ((o.cast || s.damage || []).length || o.weaponDamage)) {
      // damage with no save and no attack roll: it lands, so there is one result, and it is that
      return { none: true, basic: false, statistic: '', dc: null, onSuccess: 'none', results: [{ degree: 'failure', label: 'Damage', share: 1, text: o.variant && !o.results ? '' : lineOf(o, 'failure', castRank) }] };      // (a version's own damage: the text's save lines are the first cast's)
    }
    if (!s || !s.save || isSpellAttack(o)) return null;
    // The text names the dice of the spell's lowest rank, so its result lines are read against those, not the heightened ones.
    const low = s.base ? Math.max(1, Number(s.base.rank) || 1) : s.rank;
    const sp = { name: o.name, save: s.save, damage: s.base ? SP.damageAt(s.base, low) : s.damage || [], text: o.text || '', rank: low };
    const basic = !!s.save.basic || /\bbasic (?:Fortitude|Reflex|Will) sav/i.test(o.text || '');
    const hurts = (o.cast || s.damage || []).length > 0 || !!o.weaponDamage;
    const scale = hurts ? (basic ? DT.SAVE_MULTIPLIER : SP.saveScale(null, sp) || DT.SAVE_MULTIPLIER) : null;
    const plain = { 0: 'No damage.', 0.5: 'Half damage.', 1: 'Full damage.', 2: 'Double damage.' };
    return {
      basic, statistic: s.save.statistic, dc: s.dc, onSuccess: SP.persistentOnSuccess(sp),
      results: DEGREES.map((d) => {
        const own = lineOf(o, d, castRank) || (d === 'criticalSuccess' && o.results && o.results.success && /unaffected/i.test(o.results.success) ? o.results.success : '');
        const share = scale ? scale[d] : null;
        // an item whose text has one sentence for the save: that sentence, for the ones who failed it
        const said = o.item && s.said ? (/fail/i.test(d) || d === 'failure' ? s.said : 'It avoids the effect, unless its text says otherwise.') : 'See the spell.';
        return { degree: d, label: SAVE_LABEL[d], share, text: own || (share !== null ? plain[share] : basic ? '' : said) };
      })
    };
  }
  /** Rolls a spell's damage once: { total, pieces, persistent }. crit: a critical hit with a spell attack doubles it. */
  function rollSpellDamage(entries, crit, dice, rng, doubleDice) {
    const out = R.rollWeaponDamage({ entries, crit: !!crit, traits: [], dice, rng, doubleDice });
    return { total: out.total, byType: out.byType, persistent: out.persistent,
      pieces: out.pieces.map((p) => ({ formula: p.rolledFormula, type: p.type, rolls: p.rolled.parts.filter((x) => x.rolls).map((x) => x.rolls.join(', ')).join('; '), total: p.total,
        parts: p.rolled.parts, flat: p.flat, doubled: p.doubled })) };
  }
  /** A damage roll in brief, as the roll highlight shows it under the total: the dice in brackets, then the flat
   * numbers. "[8+4]+7"; a critical hit doubled after "([8+4]+7)×2" (doubled dice show as rolled); several types, each
   * piece with its type, "[8+4]+7 slashing · [3] fire"; fatal and deadly dice after, "+[9] deadly". r: a weapon or
   * spell roll ({ pieces: [{ rolled.parts or parts, flat, type, doubled }], extras }) or a plain dice roll ({ parts }). */
  function damageBreakdown(r) {
    if (!r) return '';
    const terms = (parts, flat) => {
      let s = '';
      for (const p of parts || []) {
        if (p.rolls) s += (p.subtotal < 0 ? '-' : s ? '+' : '') + '[' + p.rolls.join('+') + ']';
        else if (p.flat) s += (p.flat < 0 ? '-' : s ? '+' : '') + Math.abs(p.flat);
      }
      if (flat) s += (flat < 0 ? '-' : s ? '+' : '') + Math.abs(flat);
      return s;
    };
    if (!r.pieces) return terms(r.parts, 0);
    const types = new Set(r.pieces.map((p) => p.type || ''));
    const many = types.size > 1;
    const all = r.pieces.length > 0 && r.pieces.every((p) => p.doubled);
    const bits = r.pieces.map((p) => {
      let s = terms(p.rolled ? p.rolled.parts : p.parts, p.flat);
      if (p.doubled && (many || !all)) s = (/^-?\[[^\]]*\]$|^-?\d+$/.test(s) ? s : '(' + s + ')') + '×2';
      return many && p.type ? s + ' ' + p.type : s;
    }).filter(Boolean);
    let out = bits.join(many ? ' · ' : '+');
    if (all && !many) out = (bits.length > 1 || /[+-]/.test(out) ? '(' + out + ')' : out) + '×2';
    for (const x of r.extras || []) out += '+[' + x.rolls.join('+') + '] ' + String(x.label).toLowerCase();
    return out;
  }
  /** The damage some log entries sent to the GM Aid: a damage roll's total, or a save spell's for the picked result. */
  function sentDamage(entries, saveRow) {
    let total = 0;
    for (const e of entries || []) {
      if (!e || !e.sentTo) continue;
      if (e.damage === true && Number.isFinite(e.total)) total += e.total;
      else if (e.save && saveRow) { const row = saveRow(e); if (row && row.after && Number.isFinite(row.after.total)) total += row.after.total; }
    }
    return total;
  }
  /* Damage types as the GM Aid's resistances name them: a weapon's letters (b, p, s) written out, anything unknown
   * untyped. "b, p or s" (a choice) takes the first. */
  const TYPE_LETTER = { b: 'bludgeoning', p: 'piercing', s: 'slashing' };
  function damageType(t) {
    const s = String(t || '').trim().toLowerCase();
    const first = s.split(/[\s,/]+|\bor\b/).filter(Boolean)[0] || '';
    const word = TYPE_LETTER[first] || first;
    return /^[a-z][a-z-]{0,29}$/.test(word) ? word : 'untyped';
  }
  /** Damage by type ([{ type, amount }], from a roll) as the GM Aid takes it: types written out, each amount times
   * share (a save's half or double; half rounds down but leaves at least 1), types of nothing left out. */
  function damageParts(byType, share) {
    const k = share === undefined || share === null ? 1 : share;
    const out = [];
    for (const b of byType || []) {
      let n = Math.floor((Number(b.amount) || 0) * k);
      if (k === 0.5 && b.amount > 0) n = Math.max(1, n);
      if (n <= 0) continue;
      const type = damageType(b.type), had = out.find((x) => x.type === type);
      if (had) had.amount += n; else out.push({ type, amount: n });
    }
    return out;
  }
  /** One roll of a save spell's damage, as one target takes it after its save: { total, persistent: [{ formula, type, half }] }.
   *  Half rounds down, and is at least 1 when there was damage to halve. */
  function damageAfterSave(rolled, result, onSuccess) {
    const share = result.share === null || result.share === undefined ? 1 : result.share;
    let total = Math.floor(rolled.total * share);
    if (share === 0.5 && rolled.total > 0) total = Math.max(1, total);
    const persistent = share === 0 ? [] : DT.persistentAfterSave(rolled.persistent, result.degree, onSuccess, R.doubledFormula);
    return { total, persistent };
  }

  /** A log divider where a turn begins or ends (New turn, Turn ended, Passing the turn, Encounter over, New day). */
  const isTurnMark = (e) => !!(e && e.divider && /^(New turn|Turn ended|Passing the turn|Encounter over|New day)\b/.test(e.title || ''));

  /** The damage some log entries dealt: { total, count }. An attack's, a spell attack's or a skill action's damage is
   * the last one rolled from it (entry.dealt), left out once it missed. A save spell's is what the target's picked
   * result takes of the rolled damage (saveRow(entry) gives that row, with its after); not counted until picked. */
  function dealtDamage(entries, saveRow) {
    let total = 0, count = 0;
    for (const e of entries || []) {
      if (!e) continue;
      const missed = e.attack && e.outcome && !e.outcome.hit;
      if (Number.isFinite(e.dealt) && !missed) { total += e.dealt; count++; continue; }
      if (e.save && e.rolled && saveRow) {
        const row = saveRow(e);
        if (row && row.after && Number.isFinite(row.after.total)) { total += row.after.total; count++; }
      }
    }
    return { total, count };
  }

  /** The flags that open or close options this turn. */
  /* struck: this turn's Strikes, [{ id: the weapon's Strike, name, target: the picked target's id or null, by: the option
   * used (a Strike, or an activity that made it) }], for sweep and twin. */
  /* ---------- Companions (character.js attachCompanions) ----------
   * A minion acts on its owner's turn, once per turn, when commanded (1 action of yours, auditory and concentrate): it
   * has 2 actions, and they come straight after the Command, before your next action (one of yours that costs actions
   * ends them; a free action or a reaction does not). A mature animal companion not commanded can still use 1 action
   * at any point of your turn to Stride or Strike (or Fly, Swim, Climb or Burrow); then it does nothing else that round
   * and can't be commanded. Its attacks have their own multiple attack penalty. The turn keeps each one's round in
   * turn.pets: { [companion id]: { commands, after, used, mature, attacks, acted } }. after: your actions spent when it
   * was last commanded (the Command's included), so its actions are still open while that is still the count. acted:
   * what it did, in order ('support' for Support). A second Command is against the rules: it gives no more actions. */
  const PET_ACTIONS = 2;
  function petTurn(turn, id) {
    const p = ((turn && turn.pets) || {})[id] || {};
    return { commands: p.commands || 0, after: Number.isFinite(p.after) ? p.after : null, used: p.used || 0, mature: !!p.mature, attacks: p.attacks || 0, acted: Array.isArray(p.acted) ? p.acted.slice() : [] };
  }
  function companionOf(ch, id) { return ((ch && ch.companions) || []).find((c) => c.id === id) || null; }
  const petName = (ch, id) => { const c = companionOf(ch, id); return c ? c.name : 'Your companion'; };
  /** The companion an option commands: Command <name>'s own, or the basic Command an Animal when there is just one
   * animal companion to command. null for anything else. */
  function commandOf(o, ch) {
    if (o.command) return o.command;
    if (C.key(o.name) !== 'command an animal' || !ch) return null;
    const animals = (ch.companions || []).filter((c) => (c.sheet.traits || []).includes('animal'));
    return animals.length === 1 ? animals[0].id : null;
  }
  /** Whether using this companion option now would be its mature action (no command yet, nothing done yet). */
  function matureAction(o, comp, p) { return !!comp && comp.mature && !p.commands && !p.mature && !p.used && o.cost === 1 && !!(o.strike || o.matureOk); }
  /**
   * How a companion stands this turn: { id, name, mature (it can act without a command), commands, granted, used,
   * left, matureUsed, attacks, supported, over (actions spent past what it was given) }.
   */
  function petStatus(ch, turn, id) {
    const comp = companionOf(ch, id), p = petTurn(turn, id), granted = petGranted(p), open = petOpen(turn, p), left = Math.max(0, granted - p.used);
    return { id, name: comp ? comp.name : 'Companion', mature: !!(comp && comp.mature), commands: p.commands, granted, used: p.used, open,
      left: open ? left : 0, lost: open ? 0 : left, over: Math.max(0, p.used - granted), matureUsed: p.mature, attacks: p.attacks, supported: p.acted.includes('support') };
  }
  const petGranted = (p) => (p.commands ? PET_ACTIONS : 0);
  /** Whether its commanded actions are still to be had: none of your actions since the Command. */
  const petOpen = (turn, p) => !!p.commands && (turn ? turn.actionsUsed || 0 : 0) === p.after;
  /** assess for a companion's card: its actions, not yours; its multiple attack penalty; no hands or conditions of yours. */
  function assessPet(o, ctx) {
    const comp = companionOf(ctx.character, o.pet), p = petTurn(ctx.turn, o.pet), name = comp ? comp.name : 'Your companion';
    const reasons = [], checks = [], cost = typeof o.cost === 'number' ? o.cost : 0;
    const granted = petGranted(p), left = granted - p.used;
    const mature = matureAction(o, comp, p);
    if (p.mature) reasons.push(name + ' used its one action without a command this round.');
    else if (granted) {
      if (left <= 0) reasons.push(name + ' has used both its actions this turn.');
      else if (!petOpen(ctx.turn, p)) reasons.push('Its actions come straight after your Command, and you have acted since: ' + left + ' lost.');
      else if (cost > left) reasons.push('Needs ' + cost + ' actions; ' + name + ' has ' + left + ' left.');
    }
    else if (mature) checks.push('Mature: its one action this round without a command. You can\'t command it after.');
    else if (cost && comp && comp.mature && !p.used) reasons.push('Command it first: without a command it can only Stride or Strike.');
    else if (cost) reasons.push('Command ' + name + ' first.');
    // Support: only moves come with it, and it has to come first.
    if (o.support && p.acted.length) reasons.push('Support has to be its first action this turn.');
    if (!o.support && p.acted.includes('support') && !(o.traits || []).includes('move')) reasons.push('After Support it can only move.');
    let roll = null;
    if (o.strike) {
      const res = R.resolveModifiers(R.multipleAttackPenalty(p.attacks + 1, o.strike.agile));
      roll = { bonus: o.strike.bonus + res.total, base: o.strike.bonus, mods: res.modifiers };
    }
    const status = reasons.length ? 'blocked' : checks.length ? 'check' : 'ready';
    return { status, reasons, checks, unlockedBy: null, roll, frequency: null, spell: null, mature };
  }
  /** use for a companion's card: spent from its actions (or as its mature action), its attack counted on its own. */
  function usePet(tracker, o, ch) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const p = petTurn(tr.turn, o.pet), comp = companionOf(ch, o.pet);
    if (matureAction(o, comp, p)) p.mature = true;
    else p.used += typeof o.cost === 'number' ? o.cost : 0;
    p.attacks += attackCount(o);
    p.acted.push(o.support ? 'support' : o.id);
    tr.turn.pets = Object.assign({}, tr.turn.pets, { [o.pet]: p });
    // Support switches its extra damage on your Strikes on, until the start of your next turn.
    if (o.support && comp) {
      const s = SE.state(tr.extras), id = 'support:' + comp.id;
      if (extrasOf(ch).some((x) => x.id === id) && !s.on.includes(id)) tr.extras = Object.assign(s, { on: s.on.concat(id) });
    }
    return tr;
  }
  /** The extras state with every companion's Support switched off. */
  function supportOff(raw) {
    if (!raw) return raw;
    const s = SE.state(raw);
    return s.on.some((id) => /^support:/.test(id)) ? Object.assign(s, { on: s.on.filter((id) => !/^support:/.test(id)) }) : raw;
  }

  /* turn.spent runs beside turn.used: the actions each used option took (0 for a free action or a reaction), so a pip
   * given back comes off the last thing that cost an action, a piece at a time. */
  function freshTurn() { return { actionsUsed: 0, reactionUsed: false, attacks: 0, flourish: false, used: [], spent: [], last: null, ended: false, struck: [] }; }
  /** A tracker for a character; with one, its hands start with defaultLoadout. Without one, held is left out and
   * assess takes the character's default loadout. */
  function freshTracker(ch) {
    const tr = { conditions: [], states: { shieldRaised: false, panache: false, rage: false }, turn: freshTurn(), uses: {}, round: 1, dropped: [], spells: { used: {}, max: {} }, effects: [] };
    if (ch) tr.held = defaultLoadout(ch);
    return tr;
  }
  const heldOf = (tr, ch) => (tr.held ? tr.held : defaultLoadout(ch));

  /* Changing what is held. Drawing, stowing, picking up and adding a hand to a grip is an Interact (one action); letting go
   * is a Release (free). free: true changes it without spending anything, for setting up outside an encounter.
   * Each returns { tracker } or { error } and leaves the tracker it was given alone. */
  function afterHands(tr, ch) {
    if (!loadout(ch, tr.held).shield) tr.states.shieldRaised = false;   // a shield put away is no longer raised
    return { tracker: tr };
  }
  /* hand: { what: 'draw' | 'stow', id } for a Draw or Stow, which can make a Swap: a Draw straight after a Stow (or a
   * Stow straight after a Draw) of another item, with nothing done in between, is the same Interact (Player Core: Swap),
   * so it costs nothing more. turn.lastHand remembers the last Draw or Stow and the action count after it. */
  function interact(tr, free, hand, actions) {
    if (free) return null;
    const last = tr.turn.lastHand;
    if (hand && last && !last.swapped && last.what !== hand.what && last.id !== hand.id && last.at === tr.turn.actionsUsed && tr.turn.last === 'core:interact') {
      tr.turn.lastHand = { what: hand.what, id: hand.id, at: tr.turn.actionsUsed, swapped: true };
      return null;
    }
    const pool = actionPool(tr.conditions, tr.turn);
    if (pool.cantAct) return 'You can\'t act.';
    const cost = actions || 1;
    if (pool.total - tr.turn.actionsUsed < cost) return cost > 1 ? 'Needs ' + cost + ' actions: your backpack has to come off first.' : 'No actions left for Interact.';
    tr.turn.actionsUsed += cost;
    tr.turn.used.push('core:interact');
    if (Array.isArray(tr.turn.spent)) tr.turn.spent.push(cost);
    tr.turn.last = 'core:interact';
    tr.turn.lastHand = hand ? { what: hand.what, id: hand.id, at: tr.turn.actionsUsed } : null;
    return null;
  }
  /** Whether the hand change just made was the free half of a Swap. */
  const swapped = (tr, id) => !!(tr.turn.lastHand && tr.turn.lastHand.swapped && tr.turn.lastHand.id === id);
  /** The gear item behind an id in the hands, as it is now, or null (no gear read, or the object). */
  const gearFor = (tr, ch, id) => (ch.gear ? G.itemsOf(ch, tr).find((i) => G.idOf(i) === id) || null : null);
  /** A new count for an item: at none, it leaves your hands (or the ground), and a shield is no longer raised. */
  function setGearCount(tracker, ch, key, n) {
    const next = G.setCount(tracker, ch, key, n), i = ch.gear && G.itemsOf(ch, next).find((x) => x.key === key);
    if (!i || i.n || next === tracker) return next;
    const gone = (id) => id === G.idOf(i);
    next.held = heldOf(next, ch).filter((h) => !gone(h.id));
    next.dropped = (next.dropped || []).filter((d) => !gone(d));
    return afterHands(next, ch).tracker;
  }
  function draw(tracker, ch, id, hands, free) {
    const tr = JSON.parse(JSON.stringify(tracker));
    tr.held = heldOf(tr, ch); tr.dropped = tr.dropped || [];
    const item = itemsOf(ch).find((i) => i.id === id);
    if (!item) return { error: ch.form ? 'In a battle form your gear is part of you.' : 'Nothing to draw.' };
    if (tr.held.some((h) => h.id === id)) return { error: item.name + ' is already in hand.' };
    const n = item.hold === 0 ? 0 : Math.max(item.hold, Math.min(2, hands || item.hold));
    const own = gearFor(tr, ch, id), spare = loadout(ch, tr.held).free;
    if (own && !own.n) return { error: 'You have no ' + item.name + ' left.' };
    if (n > spare) return { error: 'Not enough free hands for ' + item.name + '.' };
    // Picking something up off the ground is an Interact, but not a Draw: it makes no Swap. Nor does getting it out of a bag.
    const pickUp = tr.dropped.includes(id), way = pickUp ? null : G.reach(ch, tr, id);
    if (way && way.bag && !free && spare < way.hands) return { error: 'Getting ' + item.name + ' out of your ' + way.bag + ' takes both hands free.' };
    const err = interact(tr, free, pickUp || way.bag ? null : { what: 'draw', id }, way && way.actions);
    if (err) return { error: err };
    tr.held.push({ id, hands: n });
    tr.dropped = tr.dropped.filter((d) => d !== id);
    return Object.assign(afterHands(tr, ch), { swap: !free && swapped(tr, id) });
  }
  function stow(tracker, ch, id, free) {
    const tr = JSON.parse(JSON.stringify(tracker));
    if (!(tr.held || []).some((h) => h.id === id)) return { error: 'That is not in hand.' };
    const way = G.reach(ch, tr, id), h = tr.held.find((x) => x.id === id);
    if (way.bag && !free && loadout(ch, tr.held).free + h.hands < way.hands) return { error: 'Putting it back in your ' + way.bag + ' takes your other hand too.' };
    const err = interact(tr, free, way.bag ? null : { what: 'stow', id }, way.actions);
    if (err) return { error: err };
    tr.held = tr.held.filter((h) => h.id !== id);
    return Object.assign(afterHands(tr, ch), { swap: !free && swapped(tr, id) });
  }
  /** A Swap the other way round: Draw one item and Stow another that fills the hand it needs, as one Interact. The Stow
   * goes first, so the hand is free; the Draw is then the free half. Returns { tracker, swap } or { error }. */
  function swapHands(tracker, ch, drawHand, stowId, free) {
    if (G.reach(ch, tracker, drawHand.id).bag || G.reach(ch, tracker, stowId).bag) return { error: 'Getting something out of a bag, or into one, isn\'t a Swap.' };
    const s = stow(tracker, ch, stowId, free);
    if (s.error) return s;
    const d = draw(s.tracker, ch, drawHand.id, drawHand.hands, free);
    return d.error ? d : { tracker: d.tracker, swap: !free };
  }
  function drop(tracker, ch, id) {
    const tr = JSON.parse(JSON.stringify(tracker));
    if (!(tr.held || []).some((h) => h.id === id)) return { error: 'That is not in hand.' };
    tr.held = tr.held.filter((h) => h.id !== id);
    tr.dropped = (tr.dropped || []).concat(id);
    if (tr.turn) tr.turn.lastHand = null;   // something done in between: no Swap across it
    return afterHands(tr, ch);
  }
  /** One hand or two on a weapon that can take either. Adding a hand is an Interact; taking one off is a Release. */
  function regrip(tracker, ch, id, hands, free) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const h = (tr.held || []).find((x) => x.id === id);
    const item = itemsOf(ch).find((i) => i.id === id);
    if (!h || !item) return { error: 'That is not in hand.' };
    if (hands === h.hands) return { tracker: tr };
    if (hands < item.hold || hands > 2) return { error: item.name + ' can\'t be held that way.' };
    if (hands > h.hands) {
      if (hands - h.hands > loadout(ch, tr.held).free) return { error: 'No free hand to add.' };
      const err = interact(tr, free);
      if (err) return { error: err };
    }
    h.hands = hands;
    return afterHands(tr, ch);
  }

  /** A Strike's damage with its grip: a two-hand trait weapon held in both hands rolls its bigger dice. */
  function strikeDamage(o, lo) {
    if (!o.strike) return [];
    return SE.grip([{ name: o.name, traits: o.traits, damage: o.strike.damage }], lo.twoHanded)[0].damage;
  }

  /* ---------- Strike extras: Sneak Attack, Precise Strike, Rage... ----------
   * The shared strike-extras module knows which a character has (class, level, feats) and adds what is switched on to a
   * Strike's damage. tracker.extras is its saved state ({ on: [ids] }). Extras that follow a state the app already tracks
   * are switched by it and not by hand: Precise Strike with panache, Rage while raging. Activities that are cards of
   * their own here (Vicious Swing, Double Slice, Flurry of Blows, Spellstrike) are left out of the switches. */
  const AUTO_EXTRAS = { precise: { state: 'panache', label: 'while you have panache' }, rage: { state: 'rage', label: 'while you are raging' }, cascade: { state: 'cascade', label: 'while you are in Arcane Cascade' } };
  function extrasOf(ch) { return SE.known(ch.sheet || {}, ch.companions || []).filter((x) => !x.kind && !x.d20 && x.group !== 'activity'); }
  /* Extras that come on by themselves against an off-guard target (and stay a switch otherwise): Sneak Attack. Its
   * weapons (agile, finesse, ranged) are still its own to pick. */
  /* Always on, for the weapons they fit. */
  const ALWAYS_EXTRAS = { 'slinger-gun': 'always on', 'slinger-bow': 'always on' };
  const OFF_GUARD_EXTRAS = { sneak: 'against an off-guard target' };
  /** The ids switched on: by hand (tracker.extras.on), by state, and Sneak Attack by an off-guard target. A finisher's
   * damage replaces Precise Strike's. */
  function extrasOn(ch, tracker) {
    const known = new Set(extrasOf(ch).map((x) => x.id)), states = tracker.states || {};
    const on = SE.state(tracker.extras).on.filter((id) => known.has(id) && !AUTO_EXTRAS[id] && !ALWAYS_EXTRAS[id]);
    // Laughing Shadow's bigger bonus takes the place of the stance's own: off-guard target, other hand free (or by hand, when flanking)
    const shadow = states.cascade && known.has('cascade-shadow') && (on.includes('cascade-shadow') || (targetOffGuard(tracker) && loadout(ch, heldOf(tracker, ch)).free > 0));
    for (const id of Object.keys(ALWAYS_EXTRAS)) if (known.has(id)) on.push(id);
    if (tracker.stratagem && known.has('strategic') && !on.includes('strategic')) on.push('strategic');      // on the Strikes it fits (strikeView)
    // the ones a feat gives while you are in a stance or a state of its own
    for (const x of extrasOf(ch)) if (x.state && states[x.state] && !on.includes(x.id)) on.push(x.id);
    for (const [id, a] of Object.entries(AUTO_EXTRAS)) if (known.has(id) && states[a.state] && !(id === 'precise' && on.includes('finisher')) && !(id === 'cascade' && shadow)) on.push(id);
    if (shadow && !on.includes('cascade-shadow')) on.push('cascade-shadow');
    if (targetOffGuard(tracker)) for (const id of Object.keys(OFF_GUARD_EXTRAS)) if (known.has(id) && !on.includes(id)) on.push(id);
    // Sly Striker is for a target that isn't off-guard: on with one picked, and never beside Sneak Attack
    if (on.includes('sneak')) return on.filter((id) => id !== 'sly');
    const t = currentTarget(tracker);
    if (known.has('sly') && t && !t.dead && !on.includes('sly')) on.push('sly');
    return on;
  }
  /**
   * A Strike as it would deal damage now: { damage, extras: [{ id, label, on, tip, auto }], spent }. The grip and every
   * extra switched on are in damage, and so is what conditions and effects add (mods says what); auto: the state it
   * follows, for extras the player can't switch by hand.
   */
  function strikeView(o, ch, tracker, lo) {
    if (o.strike.pet) return { damage: (o.strike.damage || []).map((d) => Object.assign({}, d)), extras: [], spent: [] };   // a companion's: its own damage
    const base = { id: o.id, name: o.name, traits: o.traits, attackType: o.strike.attackType, weaponGroup: o.strike.weaponGroup, damage: strikeDamage(o, lo) };
    // a battle form's damage takes no extra dice of yours: only a companion's Support, and Rage where the form says so
    const fits = (x) => !o.strike.form || /^support:/.test(x.id) || (x.id === 'rage' && ch.form && ch.form.rage);
    const list = extrasOf(ch).filter((x) => fits(x) && (!x.ikon || ikonWeapon(ch, tracker, x.ikon) === o.id)), byTrait = traitDamage(o, tracker, base.damage);      // a weapon ikon's go with that weapon alone
    const total = (damage) => { const r = damageWith(damage, damageStat(o), whoOf(ch, tracker)); return { damage: r.damage, mods: r.mods }; };
    if (!list.length) return Object.assign(total(base.damage.concat(byTrait.damage)), { extras: byTrait.extras, spent: byTrait.spent });
    // Players often type Sneak Attack into a weapon's extra damage in Pathbuilder ("2d6 precision"). With a switch for
    // precision damage, that always-on copy goes, or it would be counted twice.
    if (list.some((x) => x.precision && !x.hand)) base.damage = base.damage.filter((d, i) => i === 0 || !(d.precision || /^precision$/i.test(d.type || '')));
    const st = SE.apply(ch.sheet, [base], { on: extrasOn(ch, tracker).filter((id) => list.some((x) => x.id === id)) }, ch.companions || [])[0];
    if (tracker.cascadeType || tracker.cascadeUp > 0) st.damage = st.damage.map((d) => (/^Arcane Cascade/.test(d.label || '') ? Object.assign({}, d, { type: tracker.cascadeType || d.type, formula: tracker.cascadeUp > 0 ? plusFlat(d.formula, 2) : d.formula }) : d));
    const mine = new Set(list.map((x) => x.id));
    const og = targetOffGuard(tracker);
    const extras = (st.extras || []).filter((x) => mine.has(x.id)).map((x) => Object.assign({}, x, AUTO_EXTRAS[x.id] ? { auto: AUTO_EXTRAS[x.id].label } : (list.find((y) => y.id === x.id) || {}).state ? { auto: list.find((y) => y.id === x.id).while } : ALWAYS_EXTRAS[x.id] ? { auto: ALWAYS_EXTRAS[x.id] } : og && OFF_GUARD_EXTRAS[x.id] ? { auto: OFF_GUARD_EXTRAS[x.id] } : null));
    return Object.assign(total(st.damage.concat(byTrait.damage)), { extras: extras.concat(byTrait.extras), spent: (st.spent || []).concat(byTrait.spent) });
  }
  /** Sweep: +1 circumstance to the attack when this weapon already attacked a different target this turn (both picked). */
  function sweeps(o, turn, targetId) {
    return !!(targetId && (o.traits || []).includes('sweep') && turn && !turn.ended && (turn.struck || []).some((x) => x.id === o.id && x.target && x.target !== targetId));
  }
  /** Whether the picked target is off-guard: its conditions (yours, or the GM's for a live one). */
  function targetOffGuard(tracker) {
    const t = currentTarget(tracker);
    return !!t && ((t.conditions || []).some((c) => c.key === 'off-guard') || !!(t.live && (t.gmConditions || []).some((c) => c.key === 'off-guard')));
  }
  const DESTROY = 'thrall-destroy', DRAIN = 'Thralls';
  /** Damage a weapon's traits add that the app can tell for itself: { damage, extras }.
   *  - Backstabber: 1 precision damage against an off-guard creature (2 with a +3 weapon). On by itself when the picked
   *    target is off-guard; a switch on the card otherwise (no target picked, or flanking the app doesn't know about).
   *  - Forceful: 1 more damage per weapon die on your second attack of the turn, 2 per die on the third and later.
   *  - Twin: 1 more damage per weapon die when you attacked with a different weapon of the same type this turn.
   *  - Thrall Charge's switch for destroying the thrall (not a trait, but worked out the same way).
   *  spent: the switches used up by this Strike. */
  function traitDamage(o, tracker, damage) {
    const out = { damage: [], extras: [], spent: [] }, traits = o.traits || [], first = damage[0];
    if (!first) return out;
    // Thrall Charge: destroying the thrall adds the spell's rank. For that one Strike, so the switch goes off after it.
    if (o.strike.destroy) {
      const on = SE.state(tracker.extras).on.includes(DESTROY);
      out.extras.push({ id: DESTROY, label: 'Destroy the thrall +' + o.strike.destroy, on, tip: 'The thrall is destroyed as part of this Strike: a +' + o.strike.destroy + ' status bonus to its damage.' });
      if (on) { out.damage.push({ formula: String(o.strike.destroy), type: first.type, label: 'Thrall destroyed' }); out.spent.push({ id: DESTROY, until: 'attack' }); }
    }
    // a battle form's extra damage that isn't always there (a kithangian's against animals)
    for (const [i, x] of (o.strike.sometimes || []).entries()) {
      const id = 'form-extra' + (i ? ':' + i : ''), og = /off-guard$/.test(x.when) && targetOffGuard(tracker), on = og || SE.state(tracker.extras).on.includes(id);
      out.extras.push(Object.assign({ id, label: '+' + x.formula + ' ' + x.when, on, tip: x.formula + (x.precision ? ' precision' : ' ' + x.type) + ' damage ' + x.when + '.' }, og ? { auto: 'against an off-guard target' } : null));
      if (on) out.damage.push(Object.assign({ formula: x.formula, type: x.type, label: 'Battle form' }, x.precision ? { precision: true } : null, x.persistent ? { persistent: true } : null));
    }
    if (traits.includes('backstabber')) {
      const og = targetOffGuard(tracker);
      const byHand = SE.state(tracker.extras).on.includes('backstabber'), n = (o.strike.potency || 0) >= 3 ? 2 : 1;
      out.extras.push(Object.assign({ id: 'backstabber', label: 'Backstabber +' + n, on: og || byHand, tip: 'Backstabber: ' + n + ' precision damage against an off-guard creature. On by itself when your target is off-guard.' }, og ? { auto: 'against an off-guard target' } : null));
      if (og || byHand) out.damage.push({ formula: String(n), type: first.type, precision: true, label: 'Backstabber' });
    }
    const attacks = (tracker.turn && tracker.turn.attacks) || 0, dice = Number((/^(\d+)d/.exec(first.formula || '') || [])[1]) || 1;
    if (traits.includes('forceful') && attacks >= 1 && isMyTurn(tracker)) {
      out.damage.push({ formula: String(dice * (attacks >= 2 ? 2 : 1)), type: first.type, label: 'Forceful' });
    }
    const struck = (tracker.turn && tracker.turn.struck) || [];
    if (traits.includes('twin') && isMyTurn(tracker) && struck.some((x) => x.id !== o.id && C.key(x.name) === C.key(o.name))) {
      out.damage.push({ formula: String(dice), type: first.type, label: 'Twin' });
    }
    return out;
  }
  /** Switches an extra on or off by hand (one of a group switches off the rest: Finisher and Precise Strike). */
  function toggleExtra(tracker, ch, id) {
    const tr = JSON.parse(JSON.stringify(tracker));
    tr.extras = SE.toggle(ch.sheet, tr.extras, id, ch.companions || []);
    return tr;
  }
  /** After a Strike: what lasts one attack is switched off, and on a hit what lasts until one (a precision edge).
   * hit: true, false, or null when the result is not known (then only the one-attack extras go). */
  /** A hit told after the roll (no DC was typed): what lasts until a hit goes now. */
  function afterHit(tracker, ch, o, lo) {
    if (!o.strike || o.strike.pet) return tracker;
    const spent = strikeView(o, ch, tracker, lo).spent.filter((x) => x.until === 'hit');
    const next = SE.spend(tracker.extras, { spent }, true);
    return next ? Object.assign({}, tracker, { extras: next }) : tracker;
  }
  function afterStrike(tracker, ch, o, lo, hit) {
    if (!o.strike || o.strike.pet) return tracker;
    const view = strikeView(o, ch, tracker, lo);
    const next = SE.spend(tracker.extras, { spent: view.spent }, hit === true);
    if (!next) return tracker;
    const out = Object.assign({}, tracker, { extras: next });
    return view.spent.some((x) => x.id === DESTROY) ? loseThralls(out, 1) : out;     // the thrall went with its charge
  }

  /** Class states this character can have, so the screen only offers those. */
  function statesFor(ch, tracker) {
    const names = new Set((ch.options || []).concat(ch.passives || []).map((o) => C.key(o.name)));
    const text = (ch.options || []).map((o) => o.requirements || '').join(' ');
    const out = [];
    // Only with a shield in the armour list: Shield Block alone (a fighter has it, with no shield) is no reason to offer it.
    const sh = (ch.shields && ch.shields[0]) || ch.shield;
    if (sh) out.push({ key: 'shieldRaised', label: 'Shield raised', tip: 'A shield in hand (or a buckler with that hand free of weapons): its bonus to AC until your next turn.' });
    if (names.has('panache') || /panache/i.test(text)) out.push({ key: 'panache', label: 'Panache', tip: 'Finishers need it; using one ends it.' });
    if (tracker && tracker.stratagem) out.push({ key: 'stratagem', label: 'Stratagem: d20 ' + tracker.stratagem.d20, tip: 'Your next Strike against that creature uses this d20, with Intelligence when that is better. Click to let it go.' });
    if (names.has('unleash psyche')) out.push({ key: 'psyche', label: 'Psyche unleashed', tip: 'Your spells deal twice their rank more damage, and you can use psyche actions, for 2 rounds or until you are knocked out.' });
    if (names.has('channel elements')) out.push({ key: 'aura', label: 'Kinetic aura', tip: 'Your impulses need it. Channel Elements starts it; an overflow impulse, being knocked out or Dismissing it ends it, and your stance impulse with it.' });
    if (names.has('channel elements') && names.has('fire gate')) out.push({ key: 'fireJunction', label: 'Fire impulse junction', tip: 'The fire damage of your impulses of 2 actions or more has dice one size bigger, once a round. Off when you don\'t have the junction, or have used one this round.' });
    for (const o of ch.passives || []) if (C.isIkon(o)) out.push({ key: 'spark:' + o.id, spark: true, label: 'Spark: ' + o.name, tip: 'Your divine spark is in this ikon: its immanence is on, and you can use its transcendence. It can be in one at a time.' });
    if (names.has('rage') || /raging/i.test(text)) out.push({ key: 'rage', label: 'Raging', tip: 'Rage lasts a minute or until you are knocked out.' });
    for (const o of ch.options || []) if (isStance(o)) out.push({ key: stanceKey(o), stance: true, label: o.name, tip: 'The stance you are in: one at a time, until the encounter ends, you leave it, or you are knocked out.' });
    if (names.has('arcane cascade')) out.push({ key: 'cascade', label: 'Arcane Cascade', tip: 'The stance: extra damage on your melee Strikes and resistance to spells, until the encounter ends or you are knocked out.' });
    // kept as spent, so a charged one needs nothing saved: off shows the switch as on
    if (names.has('spellstrike')) out.push({ key: 'spellstrikeSpent', off: true, label: 'Spellstrike charged', tip: 'Using Spellstrike spends it; recharging it (1 action), or a conflux spell, brings it back. Click to change it by hand.' });
    return out;
  }

  /** The attack's multiple attack penalty this turn: 0, -5, -10 (or -4, -8 when agile). */
  function mapPenalty(turn, agile) { return R.multipleAttackPenalty((turn.attacks || 0) + 1, agile).reduce((s, m) => s + m.value, 0); }
  function isAttack(o) { return o.traits.includes('attack'); }
  /* "Make a Strike", "Make a melee Strike", "Make two Strikes": an action without the attack trait whose Strikes are
   * attacks, so they count toward the multiple attack penalty (Brutish Shove, Confident Finisher, Twin Takedown). */
  const MAKES_STRIKES = /(?:^|[.!?\n]\s*)(?:You |Then )?(?:make|attempt) (a|an|one|two|three|six) (?:\w+[- ]){0,3}?Strikes?\b/i;
  const COUNT_WORD = { a: 1, an: 1, one: 1, two: 2, three: 3, six: 6 };
  /** How many attacks using an option adds to the turn's count: 1 for an attack, the Strikes an activity makes, else
   * 0. A reaction's Strike is on someone else's turn, so it adds none. */
  function attackCount(o) {
    if (o.maps) return o.maps;      // an eidolon's Strikes count in your multiple attack penalty
    if ((o.traits || []).includes('tactic')) return 0;      // your allies'
    if (isAttack(o)) return 1;
    const cf = confluxStrike(o);
    if (cf) return cf.count;
    if (o.strike || o.cost === 'reaction') return 0;
    const m = MAKES_STRIKES.exec((o.makes ? o.makes + ' ' : '') + (o.text || ''));
    if (!m) return 0;
    return /\bcounts as two attacks\b/i.test(o.text) ? 2 : COUNT_WORD[m[1].toLowerCase()];
  }

  /** The Strike a magus's conflux spell makes: { count, words (its "make a melee Strike"), only (the weapons it can be made with, { re or group, name }) }, or null. */
  function confluxStrike(o) {
    if (!o || !o.spell || o.strike || !o.traits.includes('magus') || !o.traits.includes('focus')) return null;
    const text = o.text || '', m = /\bmake (?:a|an|two) (?:\w+[- ]){0,3}?Strikes?\b/i.exec(text);
    if (!m) return null;
    const only = /\bwith your staff\b/i.test(text) ? { re: /staff/i, name: 'staff' } : /\bwith your sword\b/i.test(text) ? { group: 'sword', name: 'sword' }
      : /\bfirearm\b/i.test(m[0]) ? { group: 'firearm', name: 'firearm' } : /\bqi-infused fabric\b/i.test(text) ? { re: /scarf|fabric/i, name: 'qi-infused fabric (a bladed scarf)' } : null;
    return { count: /\bthen a second (?:melee )?Strike\b/i.test(text) || /^make two/i.test(m[0]) ? 2 : 1, words: m[0], only };
  }

  /* ---------- Strike activities: Vicious Swing, Twin Takedown, Whirlwind Strike, Brutish Shove... ----------
   * An action that makes Strikes, read from its text, so a card can pick the weapon and roll them. */
  /* A sentence only about a critical hit ("If the attack is a critical hit, ..."), not one that mentions one in passing. */
  const CRIT_ONLY = /^(?:If|When) (?:the attack|it|this Strike|the Strike|your Strike|you) (?:is a critical hit|critically (?:hit|succeed))/i;
  const sentencesOf = (text) => String(text || '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  /** The one attack an activity names ("Make a wolf jaw Strike"), when a stance or a feature gives you it: { re, name }, or undefined. */
  function namedStrike(words, ch) {
    if (/\bfist Strike\b/i.test(words)) return { re: /^(?:fist|(?:spiked )?gauntlet)\b/i, name: 'fist' };      // a guardian's fist, or the gauntlet on it
    const w = ((ch && ch.options) || []).find((x) => x.strike && x.strike.from && new RegExp('\\b' + escapeRe(x.name) + '\\b', 'i').test(words));
    return w ? { re: new RegExp('^' + escapeRe(w.name) + '$', 'i'), name: w.name } : undefined;
  }
  /**
   * What a Strike activity does, or null: { count (Strikes), each (one per target: Whirlwind Strike), mapAdd (attacks it
   * counts as, per target for each), samePenalty (every Strike at the penalty it started with), secondPenalty (the second
   * Strike's extra penalty without agile: Double Slice), melee, ranged, unarmed, twoHanded, eachWeapon (one Strike with
   * each weapon), extraDice, rollTwice (fortune), finisher, hit, crit (sentences for a hit and a critical hit) }.
   */
  function strikeActivity(o, ch) {
    const cf = confluxStrike(o);
    if (cf) return { count: cf.count, each: false, mapAdd: cf.count, samePenalty: false, secondPenalty: 0, melee: /\bmelee\b/i.test(cf.words), ranged: /\branged\b/i.test(cf.words), unarmed: false, twoHanded: /\bwith your two-handed weapon\b/i.test(o.text), eachWeapon: false,
      extraDice: 0, rollTwice: false, finisher: false, conflux: true, only: cf.only, hit: sentencesOf(o.text).filter((s) => /^(?:On a success|If the Strike hits)\b/i.test(s)), crit: sentencesOf(o.text).filter((s) => /^On a critical success\b/i.test(s)) };
    if (o && !o.makes && (o.traits || []).some((t) => t === 'eidolon' || t === 'tandem' || t === 'tactic')) return null;      // its Strikes are an eidolon's, or your allies'
    if (!o || o.pet || (o.item && !o.makes) || o.strike || o.spell || (o.skill && !o.makes) || o.cost === 'reaction' || isAttack(o)) return null;
    const text = (o.makes ? o.makes + ' ' : '') + (o.text || ''), hand = o.strikeBy || {}, carries = carriesSpell(o), m = MAKES_STRIKES.exec(text) || (carries && ['Make a melee Strike', 'a']);
    if (!m) return null;
    // Spellstrike: one Strike with a spell in it. A melee one, unless the hybrid study or the feat says otherwise.
    if (carries) return { count: 1, each: false, mapAdd: 2, samePenalty: false, secondPenalty: 0, melee: !carries.ranged, ranged: carries.ranged, unarmed: false, twoHanded: false, eachWeapon: false, extraDice: 0,
      rollTwice: false, finisher: false, spell: carries,
      hit: C.key(o.name) === 'spellstrike' ? [] : sentencesOf(text).filter((s) => /\bif (?:it|the attack|your attack) hits\b/i.test(s)), crit: [] };
    const req = o.requirements || '', both = text + ' ' + req, level = (ch && ch.level) || 1;
    const each = /\bStrikes? against each\b/i.test(text);
    const twoHanded = /\btwo-handed (?:melee )?weapon\b/i.test(both);
    const says = sentencesOf(text).filter((s) => !/^(?:Critical )?(?:Success|Failure)\b/.test(s));
    return {
      count: COUNT_WORD[m[1].toLowerCase()], each,
      seq: o.seq || null, only: namedStrike(m[0], ch),
      mapAdd: hand.counts || (/\bcounts as two attacks\b/i.test(text)) ? hand.counts || 2 : COUNT_WORD[m[1].toLowerCase()],
      samePenalty: each || !!hand.same || /\bdon't increase (?:your|the) (?:multiple attack )?penalty until\b|\bsame multiple attack penalty\b/i.test(text),
      secondPenalty: /\bdoesn't have the agile trait, (?:it|the second Strike) takes a [–-]2 penalty\b/i.test(text) ? 2 : 0,
      melee: !o.seq && (/\bmelee\b/i.test(m[0]) || twoHanded || /\bmelee weapons?\b/i.test(req)),
      ranged: /\branged\b/i.test(m[0]),
      unarmed: /\bunarmed\b/i.test(m[0]),
      twoHanded,
      eachWeapon: /\bone with each\b/i.test(text),
      // (with a list of its own the pick says whether there is one: Vital Shot)
      extraDice: /\bextra die of weapon damage\b/i.test(text) && !(o.choose || []).some((x) => x.dice) ? (level >= 18 && /\b18th\b/.test(text) ? 3 : level >= 10 && /\b10th\b/.test(text) ? 2 : 1) : 0,
      rollTwice: /\broll twice on the attack roll and use the higher\b/i.test(text),
      finisher: o.traits.includes('finisher'),
      hit: says.filter((s) => /\b(?:if|when) (?:you|it|this Strike|the Strike|the attack|both|either) (?:hits?|deals? damage)\b|\bIf you hit and damage\b/i.test(s) && !/\bextra die of weapon damage\b/i.test(s)),
      crit: says.filter((s) => CRIT_ONLY.test(s))
    };
  }
  /* ---------- Spellstrike ----------
   * One Strike that carries a spell: the spell is cast into it, so its slot goes whatever the Strike does. A spell with a spell attack
   * uses the Strike's result and its damage is rolled with the Strike's; with a save, the target rolls it, unless the Strike critically
   * fails. Then the Spellstrike is spent (states.spellstrikeSpent) until it is recharged. */
  /** What an activity's Spellstrike can carry: { ranged, slots (no cantrip or focus spell), hurts (a spell that deals damage) }, or null when it
   * isn't one Strike with one spell (Split Spellstrike, Spell Swipe, Double Spellstrike: by hand). */
  function carriesSpell(o) {
    if (!o || o.spell || o.strike || o.pet || typeof o.cost !== 'number') return null;
    const text = o.text || '', base = C.key(o.name) === 'spellstrike';
    if (!base && (!/\bMake a (?:\w+ )?Spellstrike\b/i.test(text) || /\broll separate Strikes\b|\btwo melee Strikes\b/i.test(text))) return null;
    return { ranged: !base && /\bSpellstrike with a ranged\b/i.test(text), slots: !base && /\b(?:isn['’]t|can['’]t be) a cantrip or focus spell\b/i.test(text), hurts: !base && /\bspell that can deal damage\b/i.test(text) };
  }
  /** Using it spends your Spellstrike: Spellstrike and every activity that makes one, and Spell Crash. */
  const spendsSpellstrike = (o) => !!carriesSpell(o) || (!!o && !o.spell && typeof o.cost === 'number' && /\bSpellstrike is no longer charged\b|\bMake a Spellstrike\b|\bYou (?:use )?Spellstrike,/.test(o.text || ''));
  /** Using it recharges your Spellstrike: the Recharge card, a conflux spell (a magus's focus spell), and the feats that say so. With the archetype's
   * (Spellstriker), only a minute's work does. */
  function rechargesSpellstrike(o, ch) {
    if (!o || o.cost === null || C.key(o.name) === 'spellstrike' || has1(ch, 'spellstriker') || !has1(ch, 'spellstrike')) return false;
    if (o.spell) return o.traits.includes('focus') && o.traits.includes('magus') && typeof o.cost === 'number';
    return /\brecharge your Spellstrike\b/i.test(o.text || '');
  }
  /** Whether a weapon can make the character's Spellstrikes from range: Starlit Span any, Volatile Spark a firearm. */
  const rangedSpellstrike = (ch, w) => has1(ch, 'starlit span') || (has1(ch, 'volatile spark') && w.strike.weaponGroup === 'firearm');
  /**
   * The spells a Spellstrike can carry, cantrips first (they cost nothing), then focus spells and slots by rank: [{ o, attack, rank, ranks (the slots
   * it can be cast with, a spontaneous caster's), left, max, kind }]. A spell with a spell attack or a save that takes 1 or 2 actions, and makes no Strike itself.
   * at: the slot rank picked for the spell with id atId.
   */
  function carriedSpells(o, ch, spells, atId, at) {
    const c = carriesSpell(o);
    if (!c || !ch) return [];
    const use = spellUse(ch, spells), out = [];
    for (const s of ch.options || []) {
      if (!s.spell || s.strike || s.pet || s.staff || s.wand) continue;      // your own spells only
      const attack = isSpellAttack(s), cantrip = !!s.spell.cantrip;
      if (!(attack || (s.spell.save && s.spell.save.statistic)) || MAKES_STRIKES.test(s.text || '')) continue;
      if (!((typeof s.cost === 'number' && s.cost <= 2) || (s.costs || []).some((n) => n <= 2))) continue;
      if ((c.slots && (cantrip || s.traits.includes('focus'))) || (c.hurts && !spellEntries(s).length)) continue;
      const info = cantrip ? null : use.byOption[s.id], left = info && spellLeft(info, s.id === atId ? at : undefined);
      out.push({ o: s, attack, cantrip, kind: cantrip ? 'cantrip' : left ? left.kind : 'free', rank: left ? left.rank : Number(s.spell.castRank) || Number(s.spell.rank) || 1,
        ranks: info && info.kind === 'slots' && info.pools.length > 1 ? info.pools.map((p) => p.rank) : [], left: left ? left.left : null, max: left ? left.max : null });
    }
    const order = (x) => (x.cantrip ? 0 : x.o.traits.includes('focus') ? 1 : 1 + x.rank);
    return out.sort((a, b) => order(a) - order(b) || a.o.name.localeCompare(b.o.name));
  }
  /** What a spell in a Spellstrike does with the Strike's result: its own line for it, or that it misses or is disrupted. '' when there is
   * nothing to add. attack: it uses the Strike's result. */
  function carriedLine(s, attack, degree, rank) {
    if (!s || !degree) return '';
    if (!attack) return degree === 'criticalFailure' ? s.name + ' is disrupted: it has no effect.' : '';
    const own = resultLine(textOf(s, rank), degree);
    return own ? s.name + ': ' + own : degree === 'failure' || degree === 'criticalFailure' ? s.name + ' misses too.' : '';
  }

  /** The character's Strikes an activity can use: [{ o, inHand }], the ones in hand first. */
  /* states: for the Strikes a stance gives, which are in hand only while you are in it. */
  function activityWeapons(o, ch, held, states) {
    const a = strikeActivity(o, ch);
    if (!a) return [];
    const lo = loadout(ch, held || defaultLoadout(ch));
    const out = [], monk = a.unarmed && (o.traits || []).includes('monk') && has1(ch, 'monastic weaponry');      // its weapons do for a monk's unarmed Strikes
    const ikon = o.ikonOf && ikonsOf(ch).find((k) => k.id === o.ikonOf), fit = (ikon && ikon.ikonStrikes) || [];      // an ikon's Strikes are made with that ikon
    for (const w of ch.options || []) {
      if (fit.length && !fit.includes(w.id)) continue;
      if (!w.strike || w.strike.thrall || w.strike.pet || w.strike.vial) continue;      // a thrall's or a companion's Strike is commanded, not one of yours
      const melee = w.strike.attackType !== 'ranged';
      if ((a.melee && !melee && !(a.spell && rangedSpellstrike(ch, w))) || (a.ranged && melee) || (a.unarmed && !w.traits.includes('unarmed') && !(monk && w.traits.includes('monk') && melee))) continue;
      if (a.only && !(a.only.re ? a.only.re.test(w.name) : w.strike.weaponGroup === a.only.group)) continue;
      const hands = w.strike.hands || {};
      const h = lo.weapons.find((x) => x.id === w.id);
      const inHand = w.strike.stance ? !states || !!states[w.strike.stance] : !(hands.hold > 0) || !!h;
      if (a.twoHanded && !(hands.hold === 2 || hands.twoHand)) continue;
      out.push({ o: w, inHand: inHand && (!a.twoHanded || (h && h.hands === 2)) });
    }
    return out.sort((x, y) => (y.inHand ? 1 : 0) - (x.inHand ? 1 : 0));
  }
  /** Why an activity can't be made with what is in hand, or ''. */
  function activityBlock(o, ch, held, states) {
    const a = strikeActivity(o, ch);
    if (!a) return '';
    const ready = activityWeapons(o, ch, held, states).filter((w) => w.inHand);
    // "One with each weapon": its requirement ("two melee weapons, each in a different hand") already says so.
    if (a.eachWeapon && !/\btwo\b.*\bweapons\b/i.test(o.requirements || '') && new Set(ready.filter((w) => w.o.strike.hands && w.o.strike.hands.hold > 0).map((w) => w.o.strike.modeOf || w.o.id)).size < 2) return 'Needs a ' + (a.melee ? 'melee ' : '') + 'weapon in each hand.';
    if (!ready.length) return a.only ? 'No ' + a.only.name + ' in hand.' : a.twoHanded ? 'Needs a two-handed melee weapon, held in both hands.' : a.unarmed ? 'No unarmed attack.' : 'No ' + (a.melee ? 'melee ' : a.ranged ? 'ranged ' : '') + 'weapon in hand.';
    return '';
  }
  /**
   * An activity's Strikes as they would be made now: { activity, weapons, strikes: [{ i, weapon, bonus, mods, damage,
   * agile }] }. pick: { weapons: [option ids], targets } chosen on the card; without one, the weapons in hand (a different
   * one for each Strike when it says "one with each"). Each Strike has its multiple attack penalty (the same for all with
   * samePenalty), conditions, the activity's extra dice, and a finisher's damage for a finisher. Null for no activity.
   */
  /** "(1+1)d6" or "4+2*2" with its values in: the dice stay dice. */
  function filled(formula, vars) { const m = /^(.*?)(d\d+)$/.exec(String(formula)); return m ? worth(m[1], vars) + m[2] : String(worth(formula, vars)); }
  /** The list on a Strike activity's card (Cover Fire: does it duck?): { list, at, item } or null. */
  function choiceOf(o, pick) {
    if (!o || !o.choose) return null;
    const at = Math.min(o.choose.length - 1, Math.max(0, Number(pick && pick.choice) || 0));
    return { list: o.choose, at, item: o.choose[at] };
  }
  const PHYSICAL = ['bludgeoning', 'piercing', 'slashing'];
  function activityStrikes(o, ch, tracker, pick) {
    const a = strikeActivity(o, ch);
    if (!a) return null;
    const held = heldOf(tracker, ch), lo = loadout(ch, held);
    const weapons = activityWeapons(o, ch, held, tracker.states || {}), ikon = o.ikonOf && ikonWeapon(ch, tracker, o.ikonOf);
    if (ikon) weapons.sort((x, y) => (y.inHand - x.inHand) || ((y.o.id === ikon) - (x.o.id === ikon)));      // the ikon's own weapon first
    if (!weapons.length) return { activity: a, weapons, strikes: [] };
    const p = pick || {}, chosen = (p.weapons || []).map((id) => weapons.find((w) => w.o.id === id)).filter(Boolean);
    const ready = weapons.filter((w) => w.inHand), pool = ready.length ? ready : weapons;
    const n = a.each ? Math.max(1, Math.min(12, Number(p.targets) || 1)) : a.count;
    // A finisher's Strike deals the Finisher's damage instead of Precise Strike's.
    let tr = tracker;
    if (a.finisher && extrasOf(ch).some((x) => x.id === 'finisher') && !SE.state(tracker.extras).on.includes('finisher')) tr = Object.assign({}, tracker, { extras: SE.toggle(ch.sheet, tracker.extras, 'finisher') });
    const ctx = contextOf(tracker, ch), base = Math.max(0, (tracker.turn.attacks || 0) - ((o.strikeBy || {}).back || 0));      // back: at the penalty the Strike before it had
    const strikes = [];
    const by = o.strikeBy || {}, chosenOne = (choiceOf(o, p) || {}).item || null;
    let effects = tracker.effects;     // a switched-on Guidance goes on the first Strike only
    for (let i = 0; i < n; i++) {
      const isRanged = (x) => x.o.strike.attackType === 'ranged', fits = a.seq ? weapons.filter((x) => isRanged(x) === (a.seq[i] === 'ranged')) : weapons;
      let w = a.seq ? fits.find((x) => (p.weapons || [])[i] === x.o.id) || fits[0] : chosen[a.eachWeapon ? i : 0];
      // One with each weapon: the next one not used yet, in hand first (sorted so), else any.
      if (!w) w = a.eachWeapon ? weapons.find((x) => !strikes.some((s) => s.weapon.id === x.o.id) && !chosen.includes(x)) || pool[0] : pool[0];
      // What the activity itself changes on this Strike: its bonus, the list's, and an off-guard target (as +2, since its AC is only lower for this).
      const own = i >= (by.from || 0), og = own && by.og && !targetOffGuard(tracker), more = [];
      if (own && by.attack) more.push({ label: by.label || o.name, type: by.attack < 0 ? 'untyped' : 'circumstance', value: by.attack });
      if (chosenOne && chosenOne.attack) more.push({ label: chosenOne.label, type: chosenOne.kind || (chosenOne.attack < 0 ? 'untyped' : 'circumstance'), value: chosenOne.attack });
      if (og) more.push({ label: 'Target off-guard', type: 'untyped', value: 2 });
      const r = rollFor(w.o, Object.assign({}, ctx, { more, effects, turn: Object.assign({}, tracker.turn, { attacks: a.samePenalty ? base : base + i }) }));
      const before = effects;
      effects = spent(effects, [strikeStat(w.o), damageStat(w.o)], whoOf(ch, tracker));
      const mods = r.mods.slice();
      let bonus = r.bonus;
      if (i > 0 && a.secondPenalty && !w.o.strike.agile) { bonus -= a.secondPenalty; mods.push({ label: 'Second Strike, not agile', value: -a.secondPenalty, applied: true }); }
      let at = Object.assign({}, tr, { effects: before });
      if (og && extrasOf(ch).some((x) => x.id === 'sneak')) at = extraOn(at, 'sneak');
      const view = strikeView(w.o, ch, at, lo);
      let damage = view.damage.map((d) => Object.assign({}, d));
      if (by.plain) damage = damage.filter((d) => !['Precise Strike', 'Finisher'].includes(d.label));      // Lethal Finisher: the save's dice instead
      const grip = lo.held.find((h) => h.id === w.o.id), vars = Object.assign(amountVars(o, ch), { dice: Number((/^(\d+)d/.exec((damage[0] || {}).formula || '') || [])[1]) || 1, twohands: grip && grip.hands === 2 ? 1 : 0 });
      if (chosenOne && chosenOne.type && !chosenOne.extra) damage = damage.map((d) => (PHYSICAL.includes(damageType(d.type)) ? Object.assign({}, d, { type: chosenOne.type }) : d));
      for (const x of [own && by.damage ? { damage: by.damage, type: by.type, persistent: by.persistent } : null, chosenOne].concat((own && by.more) || [])) {
        const f = x && x.damage && damage[0] ? filled(x.damage, vars) : '0';
        if (f !== '0') damage.push(Object.assign({ formula: f, type: x.type || damage[0].type, label: x.label || o.name }, x.persistent ? { persistent: true } : null));
      }
      const plus = (own && by.dice || 0) + (chosenOne && chosenOne.dice || 0);
      if (plus && damage[0]) damage[0].formula = damage[0].formula.replace(/^(\d+)(?=d)/, (x) => Number(x) + plus);
      if (a.extraDice && damage[0]) damage[0].formula = damage[0].formula.replace(/^(\d+)(?=d)/, (x) => Number(x) + a.extraDice);
      strikes.push({ i, addTraits: own && by.traits, weapon: w.o, inHand: w.inHand, bonus, mods, damage, damageMods: view.mods || [], agile: w.o.strike.agile, choices: fits });
    }
    // A Spellstrike's spell: one with a spell attack is rolled with the Strike (and doubled by its critical hit).
    let spells = null, spell = null;
    if (a.spell) {
      spells = carriedSpells(o, ch, tracker.spells, p.spell, p.spellRank);
      spell = spells.find((s) => s.o.id === p.spell) || spells.find((s) => s.left === null || s.left > 0) || spells[0] || null;
      if (spell) spell.entries = spellEntries(spell.o, spell.cantrip ? undefined : spell.rank);
      if (spell && spell.attack && strikes[0]) strikes[0].damage.push(...spell.entries.map((d) => Object.assign({}, d, { label: spell.o.name })));
    }
    // Damage the activity adds of its own (Shattering Spellstrike), and Force Fling's force in place of the weapon's physical damage.
    if (o.extra && strikes[0]) strikes[0].damage.push({ formula: o.extra.slot && spell && !spell.cantrip && spell.kind !== 'focus' ? plusFlat(o.extra.formula, spell.rank) : o.extra.formula, type: o.extra.type, label: o.name });
    if (a.conflux && /\bphysical damage the weapon would deal is force\b/i.test(o.text)) for (const s of strikes) s.damage = s.damage.map((d) => (['bludgeoning', 'piercing', 'slashing'].includes(damageType(d.type)) ? Object.assign({}, d, { type: 'force' }) : d));
    // Draining Strike: a die for each thrall destroyed on a hit, on the Strike's damage.
    const tu = thrallUse(o, ch, tracker, p);
    if (tu && tu.drain && tu.kill && strikes[0]) strikes[0].damage.push({ formula: tu.kill + 'd6', type: tu.drain, label: DRAIN });
    // How many attacks it counts as. A feat can lower it: Furious Focus makes a two-handed Vicious Swing count as one.
    let mapAdd = a.each ? n : a.mapAdd, lowered = null;
    if (mapAdd > 1 && !a.each) {
      const name = escapeRe(o.name), first = strikes[0] && lo.held.find((h) => h.id === strikes[0].weapon.id);
      for (const p of ch.passives || []) {
        const s = sentencesOf(p.text).find((x) => new RegExp('\\b' + name + '\\b', 'i').test(x) && /\bcounts as one attack\b/i.test(x));
        if (!s || (/\bin two hands\b/i.test(s) && !(first && first.hands === 2))) continue;
        mapAdd = 1; lowered = p.name;
      }
    }
    return Object.assign({ activity: a, weapons, strikes, mapAdd, lowered }, a.spell ? { spells, spell } : null);
  }
  const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  /** What the activity adds to a Strike's result: its failure effect, or what it does on a hit or a critical hit. */
  function activityOutcome(o, degree, ch) {
    const a = strikeActivity(o, ch);
    if (!a) return [];
    const own = lineOf(o, degree);
    if (own) return [own];
    if (degree === 'criticalSuccess') return a.hit.concat(a.crit.filter((s) => !a.hit.includes(s)));
    if (degree === 'success') return a.hit.filter((s) => !CRIT_ONLY.test(s));
    return [];
  }
  function costNumber(o) { return typeof o.cost === 'number' ? o.cost : 0; }

  const trainedIn = (ch, s) => { const r = C.skillRank(ch, s); return r ? r !== 'U' : C.isTrained(ch, s); };
  /** The skills a card lets the player pick from on the card, best first: Aid takes any skill you are trained in (skill
   * 'trained'), Escape Acrobatics as well as Athletics (alt). [] when there is no choice. */
  function skillChoices(o, ch) {
    if (!o || !ch || o.strike || o.spell || !o.skill) return [];
    const list = o.skill === 'trained' ? C.SKILLS.concat(Object.keys(ch.sheet.skills || {}).filter((s) => / lore$/.test(s))).filter((s) => C.isTrained(ch, s))
      : o.alt && o.alt.length ? [o.skill].concat(o.alt)
      : o.choice && o.skill !== 'lore' ? o.choice.filter((s) => !o.trainedOnly || trainedIn(ch, s)) : [];      // Identify Magic: any of its skills you are trained in
    const bonus = (s) => { const b = C.skillBonus(ch, s); return b === null || b === undefined ? -Infinity : b; };
    return [...new Set(list)].sort((a, b) => bonus(b) - bonus(a));
  }

  /** What an option rolls, before any modifier: { base, target, skill } or null.
   * ctx.skillPick: { option id: the skill picked on its card } for the cards with skillChoices. */
  function rollStat(o, ctx) {
    const ch = ctx.character;
    let base, target, skill = o.perform ? 'performance' : o.skill;
    if (o.strike) { base = o.strike.bonus; target = strikeStat(o); }
    else if (o.spell && !o.perform && !(o.skill && o.vs)) {      // (a spell can have a check of its own: Qi Cutting Sight's Perception)
      if (!isAttack(o) || !Number.isFinite(o.spell.attack)) return null;     // a save spell has no roll of the caster's
      base = o.spell.attack; target = R.spellAttackTarget();
    } else if (o.attackBy) {
      if (!Number.isFinite(ch.classDc)) return null;      // a PDF doesn't tell the class DC
      base = ch.classDc - 10; target = R.impulseTarget();
    } else if (skill) {
      const choices = skillChoices(o, ch);
      if (choices.length) {
        const picked = ctx.skillPick && ctx.skillPick[o.id];
        skill = choices.includes(picked) ? picked : choices[0];
        base = C.skillBonus(ch, skill);
      } else if (skill === 'trained') return null;       // Aid with no trained skill: the GM decides what you roll
      else if (skill === 'lore' || o.choice) { const best = C.bestSkill(ch, (o.choice || []).concat(skill !== 'lore' ? [] : Object.keys(ch.sheet.skills || {}).filter((s) => / lore$/.test(s)))); if (!best) return null; skill = best.skill; base = best.bonus; }
      else base = C.skillBonus(ch, skill);
      if (base === null || base === undefined) return null;
      target = skill === 'perception' ? R.perceptionTarget() : R.skillTarget(skill);
    } else return null;
    return { base, target, skill };
  }
  /** The roll an option makes now, with conditions, effects and the multiple attack penalty: { bonus, base, mods, skill } or null. */
  function rollFor(o, ctx) {
    const at = rollStat(o, ctx);
    if (!at) return null;
    const mods = (ctx.more || []).slice(), smart = stratagemGain(o, ctx);
    if (smart) mods.push({ label: 'Intelligence (stratagem)', type: 'untyped', value: smart });
    if (isAttack(o)) mods.push(...R.multipleAttackPenalty((ctx.turn.attacks || 0) + 1, o.strike ? o.strike.agile : false));
    if (o.strike && o.strike.formPlus) mods.push({ label: o.strike.formPlus.label, type: 'status', value: o.strike.formPlus.value });
    if (o.attackBy) { const n = impulseItem(ctx.character, ctx.gear); if (n) mods.push({ label: 'Gate Attenuator', type: 'item', value: n }); }
    if (o.check && !o.strike) mods.push({ label: o.name, type: 'circumstance', value: o.check });
    // the list on a card with a check of its own (Whirling Throw: how big is it?)
    const listed = o.choose && at.skill && (choiceOf(o, (ctx.picks || {})[o.id]) || {}).item;
    if (listed && listed.attack) mods.push({ label: listed.label, type: listed.kind || 'circumstance', value: listed.attack });
    if (at.skill && (o.traits || []).includes('bravado') && has1(ctx.character, 'stylish combatant')) mods.push({ label: 'Stylish Combatant', type: 'circumstance', value: 1 });
    if (at.skill) mods.push(...RC.armorCheck(ctx.character, at.skill, o.traits));
    if (o.strike && sweeps(o, ctx.turn, ctx.targetId)) mods.push({ label: 'Sweep', type: 'circumstance', value: 1 });
    const res = statWith(at.base, at.target, ctx, mods);
    return { bonus: res.value, base: at.base, mods: res.mods, skill: at.skill };
  }
  /** What a card rolls, as rules.js targets: its check, and its damage. An activity's are its first Strike's. */
  function rollTargets(o, ctx) {
    if (o.pet) return [];
    const act = strikeActivity(o, ctx.character), w = act && activityWeapons(o, ctx.character, ctx.held || defaultLoadout(ctx.character), ctx.states)[0];
    const strike = w ? w.o : o.strike ? o : null, at = strike ? null : rollStat(o, ctx);
    return (strike ? [strikeStat(strike), damageStat(strike)] : at ? [at.target] : []).concat(isSpellAttack(o) || (o.spell && o.spell.damage && o.spell.damage.length) ? [damageStat(o)] : []);
  }
  /** The effect switches that fit what a card rolls (offersFor). */
  function cardOffers(o, ctx) {
    if (!(ctx.effects || []).some(EF.hasSwitch)) return [];
    const seen = new Set();
    return [].concat(...rollTargets(o, ctx).map((t) => offersFor(t, ctx))).filter((f) => !seen.has(f.id) && seen.add(f.id));
  }

  /**
   * What an option looks like right now. ctx: { character, conditions, states, turn, uses }.
   * Returns { status: 'ready'|'unlocked'|'check'|'blocked', reasons: [], checks: [], unlockedBy, roll, frequency }.
   */
  function assess(card, ctx) {
    const o = asItStands(card, ctx);
    if (o.pet) return assessPet(o, ctx);
    const reasons = [], checks = [];
    const conds = ctx.conditions || [], turn = ctx.turn || freshTurn(), states = ctx.states || {};
    const pool = actionPool(conds, turn);
    const left = pool.total - turn.actionsUsed;
    let unlockedBy = null;

    if (o.id === 'core:refocus') { const p = focusPool(ctx.character, ctx.spells); if (p && !p.used) reasons.push('Your Focus Points are full.'); }
    if (o.cost === null && !o.happens && !(ctx.exploring && !(o.item && o.item.time))) checks.push(o.item && o.item.time ? 'Takes ' + o.item.time + '.' : o.trainedOnly || o.group === 'exploration' ? 'Takes longer than a turn.' : 'No action cost given.');
    if (pool.cantAct) reasons.push('You can\'t act.');
    else if (typeof o.cost === 'number' && o.cost > left && !channelled(o, turn)) reasons.push(left <= 0 ? 'No actions left.' : 'Needs ' + o.cost + ' actions; ' + left + ' left.');
    else if (o.cost === 'reaction') {
      if (turn.reactionUsed) reasons.push('Reaction already used.');
      else if (!pool.reactions) reasons.push(has(conds, 'confused') ? 'Confused: no reactions.' : 'Stunned: no reactions.');
    }

    const t = o.traits, name = C.key(o.name);
    const immobile = has(conds, 'immobilized') || has(conds, 'grabbed') || has(conds, 'restrained');
    if (t.includes('move')) {
      if (immobile) reasons.push(has(conds, 'restrained') ? 'Restrained: you can\'t move.' : has(conds, 'grabbed') ? 'Grabbed: you can\'t move.' : 'Immobilized.');
      else if (name === 'drop prone' && has(conds, 'prone')) reasons.push('You are already prone.');
      else if (has(conds, 'prone') && !['crawl', 'stand', 'drop prone'].includes(name)) reasons.push('Prone: only Crawl or Stand.');
    }
    const form = ctx.character && ctx.character.form;
    if (form) {
      if ((o.spell || carriesSpell(o)) && !form.cast) reasons.push('In a battle form you can\'t cast spells.');
      else if (o.spell && form.cast) checks.push('In this form you can cast ' + form.cast + '.');
      else if (o.item && !o.item.time) reasons.push('In a battle form your gear is part of you.');
      else if (t.includes('manipulate') && !form.hands) checks.push('This form has no hands: only if it needs none.');
      if (!form.speaks && (t.includes('auditory') || t.includes('linguistic'))) checks.push('In a battle form you can\'t speak.');
    }
    if (o.recharge && (ctx.effects || []).some((e) => e.key === rechargeKey(o))) reasons.push(o.name + ' isn\'t back yet: ' + EF.leftText(ctx.effects.find((e) => e.key === rechargeKey(o))) + '.');
    if (name === 'stand') { if (!has(conds, 'prone')) reasons.push('You aren\'t prone.'); else unlockedBy = 'You are prone.'; }
    if (name === 'escape') { if (!immobile) reasons.push('Nothing is holding you.'); else unlockedBy = 'You are held.'; }
    if (has(conds, 'restrained') && (isAttack(o) || t.includes('manipulate')) && !['escape', 'force open'].includes(name)) reasons.push('Restrained: no attack or manipulate actions.');
    else if (has(conds, 'grabbed') && t.includes('manipulate')) checks.push('Grabbed: DC 5 flat check or the action is lost.');
    if (t.includes('concentrate') && has(conds, 'fascinated')) checks.push('Fascinated: only on the fascinating thing.');
    if (has(conds, 'confused') && ['delay', 'ready'].includes(name)) reasons.push('Confused: you can\'t Delay or Ready.');
    if (t.includes('flourish') && turn.flourish) reasons.push('Already used a flourish this turn.');
    if (t.includes('press')) { if (!turn.attacks) reasons.push('Press: make an attack first.'); else unlockedBy = unlockedBy || 'You have attacked this turn.'; }
    if (t.includes('open') && turn.attacks > 0) reasons.push('Open: only before your first attack.');
    if (t.includes('finisher')) { if (!states.panache) reasons.push('Finisher: you need panache.'); else unlockedBy = unlockedBy || 'You have panache.'; }
    if (t.includes('psyche')) { if (!states.psyche) reasons.push('Your psyche isn\'t unleashed.'); else unlockedBy = unlockedBy || 'Your psyche is unleashed.'; }
    if (name === 'unleash psyche') { if (states.psyche) reasons.push('Your psyche is unleashed already.'); else if (has(conds, 'stupefied')) reasons.push('You are stupefied.'); }
    if (t.includes('stance') && states[stanceKey(o)]) reasons.push('You are in this stance already.');
    else if (t.includes('stance')) checks.push('Stance: one at a time, in an encounter.');
    if (!ctx.exploring) kineticRules(o, states, turn, ctx, reasons, checks);
    if (channelled(o, turn)) unlockedBy = unlockedBy || 'Free with Channel Elements' + (o.costs ? ', as 1 action.' : '.');
    ikonRules(o, ctx.character, states, turn, reasons, checks);
    if (o.strike && o.strike.vial && !turn.quickVials && !vialsLeft(ctx.character, ctx)) reasons.push('No versatile vial left: make a quick one with Quick Alchemy.');
    if (o.tactic && !inFolio(o, ctx)) checks.push('It isn\'t among the tactics you have prepared.');
    if (isDevise(o) && onCase(ctx)) unlockedBy = unlockedBy || 'Free: this creature is part of your investigation.';
    if (stratagemFits(o, ctx)) unlockedBy = unlockedBy || 'Your stratagem: this Strike uses its d20, ' + ctx.stratagem.d20 + '.';
    const sb = stanceBlock(o, ctx.character, states, ctx.effects || []);
    if (sb && sb.reason) reasons.push(sb.reason); else if (sb) checks.push(sb.check);
    if (o.trainedOnly && o.skill && ![o.skill].concat(o.choice || []).some((s) => C.isTrained(ctx.character, s))) reasons.push('Needs training in ' + (o.choice || [o.skill]).map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' or ') + '.');

    // Hands: a weapon has to be in hand to Strike with it, with enough hands free to use it (a bow is fired with two).
    const lo = loadout(ctx.character, ctx.held || defaultLoadout(ctx.character));
    if (o.strike && o.strike.hands && o.strike.hands.hold > 0) {
      const h = lo.weapons.find((w) => w.id === o.id);
      if (!h) {
        const id = o.strike.modeOf || o.id, own = gearFor({ gear: ctx.gear }, ctx.character, id), way = own && G.reach(ctx.character, { gear: ctx.gear }, id);
        reasons.push(own && !own.n ? 'You have none left (Gear).' : (ctx.dropped || []).includes(id) ? 'On the ground: pick it up first.' : way && way.bag ? 'In your ' + way.bag + ': get it out first.' : 'Not in hand: draw it first.');
      }
      else if (h.hands + lo.free < o.strike.hands.strike) reasons.push('Needs both hands: free your other hand.');
    }
    // Ordinary ammunition, when the player counts it (Settings, Automation)
    if (o.strike && o.strike.ammo && ctx.countAmmo && !loadedFor({ gear: ctx.gear, turn: ctx.turn }, ctx.character, o)) {
      const have = plainAmmo({ gear: ctx.gear }, ctx.character, o);
      if (have.length && !have.some((i) => i.n)) reasons.push('No ' + have[0].name.toLowerCase() + ' left (Gear).');
      else if (!have.length && ammoKnown(o.strike.ammo)) checks.push('None of its ammunition is in your gear.');
    }
    // A consumable: some left, and in hand unless it is affixed to something.
    if (o.item) {
      const own = gearFor({ gear: ctx.gear }, ctx.character, 'gear:' + o.item.key), way = own && G.reach(ctx.character, { gear: ctx.gear }, 'gear:' + o.item.key);
      if (!own || !own.n) reasons.push('You have none left (Gear).');
      else if (o.item.ammo) {
        if (way.bag) reasons.push('In your ' + way.bag + ': get it out first.');
        else if (!lo.weapons.some((w) => { const s = ctx.character.options.find((x) => x.id === w.id); return s && shoots(s, own); })) reasons.push('Needs a weapon in hand that shoots it.');
        else if (ctx.turn && ctx.turn.ammo === o.item.key) reasons.push('Loaded already: Strike with it.');
      }
      else if (o.item.affixed) { if (way.bag) reasons.push('In your ' + way.bag + ': it has to be affixed to use it.'); }
      else if (!lo.held.some((h) => h.id === 'gear:' + o.item.key)) reasons.push((ctx.dropped || []).includes('gear:' + o.item.key) ? 'On the ground: pick it up first.' : way.bag ? 'In your ' + way.bag + ': get it out first.' : 'Not in hand: draw it first.');
    }
    if (name === 'spellstrike' || (carriesSpell(o) && !/Spellstrike is charged/i.test(o.requirements || ''))) {
      if (states.spellstrikeSpent) reasons.push('Your Spellstrike is spent: recharge it first.');
      if (!carriedSpells(o, ctx.character, ctx.spells).length) reasons.push('No spell it can carry: it needs a spell attack or a save, and 1 or 2 actions to cast.');
    }
    if (o.crash && ctx.character && !crashUse(o, ctx.character, ctx.spells).spells.length) reasons.push('No prepared spell left to spend.');
    if (name === 'arcane cascade' && states.cascade) reasons.push('You are in the stance already.');
    if (isComposition(o) && turn.composition && !turn.harmonize && o.cost !== 'reaction' && !turn.ended) reasons.push('You have cast a composition this turn: one a turn, unless it is harmonized.');
    if (isComposition(o) && turn.encore && encoreFor(o, turn.encore)) unlockedBy = turn.encore.rounds ? 'Lingering: it lasts ' + turn.encore.rounds + ' rounds.' : 'Fortissimo: its bonus is +' + turn.encore.bonus + '.';
    if (name === 'recharge spellstrike') { if (states.spellstrikeSpent) unlockedBy = 'Your Spellstrike is spent.'; else reasons.push('Your Spellstrike is charged already.'); }
    const tu = thrallUse(o, ctx.character, { thralls: ctx.thralls, turn }, null, (ctx.castRank || {})[o.id]);
    if (tu && tu.need > tu.have) reasons.push(tu.have ? 'Needs ' + tu.need + ' thralls; you have ' + tu.have + '.' : 'You have no thralls.');
    if (name === 'raise a shield' && states.shieldRaised) reasons.push('Your shield is already raised.');
    // A Strike activity needs a weapon it can use in hand (two melee weapons for Twin Takedown).
    const actBlock = activityBlock(o, ctx.character, ctx.held || defaultLoadout(ctx.character), states);
    if (actBlock) reasons.push(actBlock);

    // Sentence by sentence: "You have a hand free. Your target can't be more than one size larger" is known in its first
    // half and left to the player in its second.
    for (const req of String(o.requirements || '').split(/(?<=\.)\s+(?=[A-Z])|;\s*/).map((s) => s.trim()).filter(Boolean)) {
      const x = { character: ctx.character, conditions: conds, states, req, lo, option: o, ch: ctx.character, spells: ctx.spells };
      let known = false;
      for (const rule of REQUIREMENT_RULES) {
        if (!rule.re.test(req)) continue;
        known = true;
        const why = rule.check(x);
        if (why && why.check) checks.push(why.check);       // the app knows part of it; the player decides the rest
        else if (why) reasons.push(why);
        else if (rule.unlocks) unlockedBy = unlockedBy || req;
      }
      // About the target, not you ("Your target can't be more than one size larger"): the card's Requirements line shows it,
      // without turning every maneuver amber.
      if (!known && !/^(?:your|the) target\b/i.test(req)) checks.push(req);
    }

    const freq = frequencyOf(o.frequency);
    if (freq && (ctx.uses || {})[o.id] >= freq.limit) reasons.push('Used ' + freq.label + '; back when ' + (clockPeriod(o) ? timeText(clockPeriod(o)) + ' have passed, or ' : '') + RESET_WORDS[freq.resets] + '.');

    // Spells: a slot of the rank, a Focus Point, or a copy not yet cast today. ctx.spellUse saves working it out for
    // every card; ctx.castRank: { option id: slot rank } chosen on the card.
    let spell = null;
    if (o.spell && !o.spell.cantrip) {
      const info = (ctx.spellUse || spellUse(ctx.character, ctx.spells)).byOption[o.id];
      if (info) {
        spell = spellLeft(info, (ctx.castRank || {})[o.id]);
        if (turn.freeCast && spell.kind !== 'focus' && fromSlot(o) && !turn.ended) unlockedBy = unlockedBy || 'Your bonded item casts it, for no slot, if you prepared it and cast it today.';
        else if (spell.left <= 0) {
          if (spell.kind === 'slots') {
            const higher = info.pools.find((p) => p.rank > spell.rank && leftIn(p) > 0);
            if (higher) checks.push('No rank ' + spell.rank + ' slots left. A rank ' + higher.rank + ' slot works only for a signature spell.');
            else reasons.push('No rank ' + spell.rank + ' slots left; back at daily preparations.');
          } else if (spell.kind === 'focus') reasons.push('No Focus Points left: Refocus for 10 minutes to get one back.');
          else reasons.push((spell.max > 1 ? 'Every copy is cast' : 'Already cast') + '; back at daily preparations.');
        }
      }
    }

    const amp = ampOf(o, ctx.character, ctx.spells, (ctx.picks || {})[o.id]);
    if (amp && !amp.left) reasons.push('No Focus Points left to amp it: pick it without the amp.');

    const from = SV.casting(o, ctx.character, Object.assign({}, ctx, { held: ctx.held || defaultLoadout(ctx.character) }));
    if (from) { reasons.push(...from.reasons); checks.push(...from.checks); spell = from.spell; }

    const cmd = commandOf(o, ctx.character), cp = cmd && petTurn(turn, cmd);
    if (cp && cp.mature) reasons.push(petName(ctx.character, cmd) + ' used its one action without a command: no command this round.');
    else if (cp && cp.commands) reasons.push(petName(ctx.character, cmd) + ' has been commanded this turn: once per turn.');

    for (let i = reasons.length - 1; i > 0; i--) if (reasons.indexOf(reasons[i]) < i) reasons.splice(i, 1);
    const status = reasons.length ? 'blocked' : unlockedBy ? 'unlocked' : checks.length ? 'check' : 'ready';
    return { status, reasons, checks, unlockedBy: status === 'unlocked' ? unlockedBy : null, roll: rollFor(o, Object.assign({}, ctx, { turn })), offers: cardOffers(o, ctx), frequency: freq, spell };
  }

  const rechargeKey = (o) => 'recharge-' + C.slug(o.name);
  /** The wait before something can be used again ("for 1d4 rounds"), as an effect that only keeps its time. rounds: what the dice came to. */
  function recharging(tracker, o, rounds) {
    const made = EF.make({ key: rechargeKey(o), label: o.name + ' recharging', source: 'Your action', bare: true, note: 'You can\'t use ' + o.name + ' until this ends. Take it off to have it back sooner.', lasts: rounds + 'r' });
    return made.effect ? addEffect(tracker, made.effect) : tracker;
  }
  /* What using an option changes besides the action economy, by name. Kept small: only what the app can know for sure. */
  const ON_USE = {
    'raise a shield': (tr) => { tr.states.shieldRaised = true; },
    'stand': (tr) => { tr.conditions = removeCondition(tr.conditions, 'prone'); },   // takes the off-guard prone brought with it
    'drop prone': (tr) => { tr.conditions = addCondition(tr.conditions, 'prone'); },
    'rage': (tr) => { tr.states.rage = true; },
    'unleash psyche': (tr, x) => { if (x.keep) return; tr.states.psyche = true; tr.psycheTurns = 2; },
    'drain bonded item': (tr) => { tr.turn.freeCast = true; },
    'prepare to aid': (tr) => { tr.states.aidReady = true; },
    'aid': (tr) => { tr.states.aidReady = false; },
    'uplifting overture': (tr) => { tr.states.aidReady = true; },      // counts as having prepared to Aid
    'harmonize': (tr) => { tr.turn.harmonize = true; },
    'arcane cascade': (tr, x) => { enterCascade(tr, x); },
    // in the stance already: +2 to it until the end of your next turn
    'capture magic': (tr, x) => { if (tr.states.cascade) tr.cascadeUp = isMyTurn(tr) ? 2 : 1; else enterCascade(tr, x); },
    'raise the walls': (tr, x) => { if (x.ch && loadout(x.ch, heldOf(tr, x.ch)).shield) tr.states.shieldRaised = true; },
    'brandish the gorgon\'s gaze': (tr, x) => { if (x.ch && loadout(x.ch, heldOf(tr, x.ch)).shield) tr.states.shieldRaised = true; },
    'shielding strike': (tr, x) => { if (x.ch && loadout(x.ch, heldOf(tr, x.ch)).shield) tr.states.shieldRaised = true; },
    // A readied Strike keeps the multiple attack penalty you had when you used Ready.
    'ready': (tr) => { tr.readied = { attacks: tr.turn.attacks || 0, round: tr.round || 1 }; }
  };

  function enterCascade(tr, x) {
    if (x.ch && stanceOf(x.ch, tr)) Object.assign(tr, setStance(tr, x.ch, null));
    const types = cascadeTypes(x.o, tr) || ['force'], type = x.pick && x.pick.type;
    tr.states.cascade = true;
    tr.cascadeType = types.includes(type) ? type : 'force';
  }

  /** Spends an option: actions or the reaction, the attack count, the flourish, its frequency, and what ON_USE says.
   * actions: how many a spell cast with a choice of actions (Heal: 1 to 3) is cast with.
   * more: { character, castRank }: with the character, a spell also spends its slot (of castRank, for a spontaneous
   * caster casting it higher), Focus Point or prepared copy. Nothing left: the actions are still spent, nothing else.
   * It is also the roll a switched-on effect (Guidance) is used up by, unless more.fixed (Assurance) says nothing was rolled;
   * more.skillPick as contextOf's.
   * Returns a new tracker; the old one is left alone so the screen can undo. */
  function use(tracker, o, actions, more) {
    const tr = useInTurn(tracker, o, actions, more);
    return exploring(tracker) ? offTheClock(tracker, tr, more && more.character) : tr;
  }
  function useInTurn(tracker, card, actions, more) {
    const o = asItStands(card, tracker);
    if (o.pet) return usePet(tracker, o, more && more.character);
    const tr = JSON.parse(JSON.stringify(tracker));
    const ch = more && more.character;
    const slots = !(more && more.keepSlots);      // keepSlots, keepItems: the player counts those (Settings, Automation)
    const amp = ch && ampOf(o, ch, tr.spells, more.thrallPick);
    if (slots && amp && amp.left) tr.spells = adjustSpell(tr, amp.pool, 1).spells;
    if (tr.turn.freeCast && fromSlot(o)) delete tr.turn.freeCast;      // the bonded item's: no slot
    else if (slots && ch && o.spell && !o.spell.cantrip) {
      const info = spellUse(ch, tr.spells).byOption[o.id];
      const next = info && spendSpell(tr.spells, info, more.castRank);
      if (next && info.kind === 'focus') countFocus(tr, 1, (focusPool(ch, tr.spells) || {}).used);
      if (next) tr.spells = next;
    }
    if (slots && ch && (o.staff || o.wand)) SV.spend(tr, o, ch);
    // the spell a Spellstrike carries is cast with it (more.spell: { id, rank })
    const carried = ch && more.spell && (ch.options || []).find((x) => x.id === more.spell.id);
    if (slots && carried && !carried.spell.cantrip) {
      const info = spellUse(ch, tr.spells).byOption[carried.id], next = info && spendSpell(tr.spells, info, more.spell.rank);
      if (next && info.kind === 'focus') countFocus(tr, 1, (focusPool(ch, tr.spells) || {}).used);
      if (next) tr.spells = next;
    }
    // what was cast, for what follows it this turn (Arcane Cascade's damage type, Sustaining Steel)
    const casts = [o.spell && { s: o, rank: more && more.castRank }, carried && carriesSpell(o) && { s: carried, rank: more.spell.rank }].filter(Boolean);
    if (casts.length) tr.turn.casts = (tr.turn.casts || []).concat(casts.map(({ s, rank }) => ({ name: s.name, rank: Number(rank) || Number(s.spell.castRank) || Number(s.spell.rank) || 1, slot: !s.spell.cantrip && !s.traits.includes('focus') && !s.staff && !s.wand,
      types: [...new Set(spellEntries(s, rank).map((d) => damageType(d.type)).filter((t) => t && t !== 'untyped'))] })));
    // a composition ends your last one, unless it is harmonized (then only the last harmonized one)
    if (isComposition(o)) {
      const harmonized = !!tr.turn.harmonize;
      if (!harmonized && isMyTurn(tr)) tr.turn.composition = true;
      tr.effects = (tr.effects || []).filter((e) => !ownSong(e) || !!e.harmonized !== harmonized);
      if (!harmonized) delete tr.fast;
      const fast = ch && fastOf(o, ch, more.castRank);
      if (fast) tr.fast = { name: o.name, n: fast, left: 4 };
    }
    delete tr.turn.encore;
    delete tr.turn.harmonize;
    if (spendsSpellstrike(o)) tr.states = Object.assign({}, tr.states, { spellstrikeSpent: true });
    else if (ch && rechargesSpellstrike(o, ch)) tr.states = Object.assign({}, tr.states, { spellstrikeSpent: false });
    const turn = tr.turn;
    const paid = channelled(o, turn, actions);
    const n = (more && more.free) || paid ? 'free' : o.costs && o.costs.includes(actions) ? actions : o.cost;      // more.free: another action pays for it
    const tu = ch && thrallUse(o, ch, tr, more.thrallPick, more.castRank);
    if (tu) {
      tr.thralls = Math.max(0, tu.have - tu.kill) + tu.make;
      if (tu.kill) turn.thrallsLost = (turn.thrallsLost || 0) + tu.kill;
      if (tu.extra) turn.extraThrall = true;
      const pool = (o.thralls.focus || (o.thralls.refill && tu.kill >= 3 && has1(ch, C.key(o.thralls.refill)))) && focusPool(ch, tr.spells);
      if (pool && pool.used) tr.spells = adjustSpell(tr, pool, -(o.thralls.focus || pool.used)).spells;
    }
    if (typeof n === 'number') turn.actionsUsed += n;
    if (o.cost === 'reaction') turn.reactionUsed = true;
    const times = o.attackBy && o.variants ? (variantOf(o, more && more.thrallPick) || {}).times : 0;      // up to three targets, an attack each (Magnetic Pinions)
    turn.attacks += more && Number.isFinite(more.attacks) ? more.attacks : times || attackCount(o);   // more.attacks: Whirlwind Strike's targets
    if (o.traits.includes('flourish')) turn.flourish = true;
    if (o.traits.includes('finisher')) { tr.states.panache = false; delete tr.panacheEnds; }
    if (o.on) tr.extras = extraOn(tr, o.on).extras;
    if (o.panache) Object.assign(tr, gainPanache(tr, true));
    if (frequencyOf(o.frequency)) tr.uses[o.id] = (tr.uses[o.id] || 0) + 1;
    if (clockPeriod(o)) tr.usedAt = Object.assign({}, tr.usedAt, { [o.id]: clockOf(tr).at });
    turn.used.push(o.id);
    if (Array.isArray(turn.spent)) turn.spent.push(typeof n === 'number' ? n : 0);
    turn.last = o.id;
    const cmd = commandOf(o, ch);
    if (cmd) { const p = petTurn(turn, cmd); p.commands += 1; p.after = turn.actionsUsed; turn.pets = Object.assign({}, turn.pets, { [cmd]: p }); }
    // the weapons attacked with, and at whom (more.weapons: an activity's Strikes)
    const weapons = o.strike ? [o] : (more && more.weapons) || [];
    if (ch && (tr.effects || []).length && !more.fixed) {
      const at = weapons.length ? null : rollStat(o, { character: ch, skillPick: more.skillPick });
      const damages = weapons.length ? weapons : o.spell ? [o] : [];
      tr.effects = spent(tr.effects, weapons.map(strikeStat).concat(at ? [at.target] : [], damages.map(damageStat)), whoOf(ch, tr));
    }
    if (weapons.length) turn.struck = (turn.struck || []).concat(weapons.map((w) => ({ id: w.id, name: w.name, target: tr.targetId || null, by: o.id })));
    if (ch) Object.assign(tr, useVial(tr, o, ch, more.thrallPick, more.keepItems));
    if (tr.stratagem && stratagemFits(o.strike ? o : (more.weapons || [])[0], tr)) dropStratagem(tr);
    if (turn.freeImpulse && !(o.traits || []).includes('infusion')) delete turn.freeImpulse;
    if (ch) Object.assign(tr, useIkon(useImpulse(tr, o, ch, more.keepStance), o, ch, more.thrallPick, more.keepStance));
    const fx = ON_USE[C.key(o.name)];
    if (fx) fx(tr, { o, ch, pick: more && more.thrallPick, keep: !!(more && more.keepStance) });
    if (o.endsForm) tr.effects = (tr.effects || []).filter((e) => !e.form);
    if (o.leaves && o.leaves !== 'stance') tr.states[o.leaves] = false;
    if (ch && o.leaves === 'stance' && !more.keepStance) { const st = setStance(tr, ch, null); tr.states = Object.assign(st.states, { cascade: false }); tr.effects = st.effects; }
    if (ch && isStance(o) && !more.keepStance) { const st = setStance(tr, ch, o); tr.states = st.states; tr.effects = st.effects; }
    if (o.item && o.item.ammo) turn.ammo = o.item.key;      // goes with the next shot this turn, and is counted then
    else if (o.item && ch && !(more && more.keepItems)) {
      const after = usedUp(tr, ch, o.item.key);
      if (after !== tr) Object.assign(tr, { gear: after.gear, held: after.held, dropped: after.dropped }, more && more.useId ? { takenOff: (tr.takenOff || []).slice(-29).concat(more.useId) } : null);      // which uses have come off a count (the log's "Put 1 back"), here so Undo covers it
    }
    if (ch && weapons.length) Object.assign(tr, spendShots(tr, ch, weapons, more));
    // A thrown weapon (a bola, a javelin) leaves the hand and lands near the target.
    if (o.strike && !o.strike.bomb && o.strike.attackType === 'ranged' && o.traits.some((t) => /^thrown/.test(t)) && (tr.held || []).some((h) => h.id === o.id)) {
      tr.held = tr.held.filter((h) => h.id !== o.id);
      tr.dropped = (tr.dropped || []).concat(o.id);
    }
    return tr;
  }

  /** The spell a Spellstrike's view (activityStrikes) casts, as use() takes it, or undefined. */
  const spellOf = (av) => (av && av.spell && av.strikes.length ? { id: av.spell.o.id, rank: av.spell.rank } : undefined);

  const crashSpell = (cr) => (cr && cr.spell ? { id: cr.spell.o.id, rank: cr.spell.rank } : undefined);

  /* ---------- Bombs and ammunition ----------
   * A bomb is a Strike and an item in one: thrown, it is gone. Special ammunition is loaded by its own card (turn.ammo) and goes with the next
   * shot of the turn; the ordinary kind is counted only when the player wants it (countAmmo). */
  const shoots = (o, i) => !!(o.strike && o.strike.ammo && i.kind === 'ammo' && U.shotBy(i, o.strike.ammo));
  const ammoKnown = (a) => !/magazine|^dart$/.test(a);             // a magazine holds several shots, so its count says little
  const gearList = (tracker, ch) => (ch && ch.gear ? G.itemsOf(ch, tracker) : []);
  const plainAmmo = (tracker, ch, o) => (ammoKnown(o.strike.ammo) ? gearList(tracker, ch).filter((i) => shoots(o, i) && !U.isSpecialAmmo(i) && (i.per > 1 || /^Rounds \(/.test(i.name)) && !/^in:/.test(i.place)) : []);
  /** The special ammunition loaded, when this Strike shoots it: its item, or null. */
  function loadedFor(tracker, ch, o) {
    const k = tracker.turn && !tracker.turn.ended && tracker.turn.ammo, i = k && gearList(tracker, ch).find((x) => x.key === k);
    return i && i.n && shoots(o, i) ? i : null;
  }
  /** What each of these Strikes uses up, in order: [{ key, name, kind: 'bomb' | 'special' | 'ammo' } | null]. opts: countAmmo. */
  function shotsOf(tracker, ch, weapons, opts) {
    const left = {}, has = (i) => (left[i.key] === undefined ? i.n : left[i.key]) > 0, take = (i, kind) => { left[i.key] = (left[i.key] === undefined ? i.n : left[i.key]) - 1; return { key: i.key, name: i.name, kind }; };
    let loaded = true;
    return weapons.map((o) => {
      if (!o.strike) return null;
      if (o.strike.bomb) { const i = gearList(tracker, ch).find((x) => x.card === o.id); return i ? (has(i) ? take(i, 'bomb') : null) : null; }
      if (!o.strike.ammo) return null;
      const s = loaded && loadedFor(tracker, ch, o);
      if (s) { loaded = false; return take(s, 'special'); }
      const i = opts && opts.countAmmo && plainAmmo(tracker, ch, o).find(has);
      return i ? take(i, 'ammo') : null;
    });
  }
  /** The tracker's gear, hands and turn with those Strikes' bombs and ammunition gone: { gear, held, dropped, turn, takenOff }. keepItems: the
   * player lowers the counts. useId: the log entry's ('…:0' for the first Strike), so each can be put back. */
  function spendShots(tracker, ch, weapons, more) {
    const m = more || {}, used = shotsOf(tracker, ch, weapons, m);
    let tr = tracker, off = tracker.takenOff || [];
    used.forEach((u, k) => {
      const w = weapons[k];
      if (w.strike && w.strike.bomb) tr = Object.assign({}, tr, { held: heldOf(tr, ch).filter((h) => h.id !== w.id) });
      if (!u) return;
      if (u.kind === 'special') { tr = Object.assign({}, tr, { turn: Object.assign({}, tr.turn) }); delete tr.turn.ammo; }
      if (m.keepItems) return;
      tr = setGearCount(tr, ch, u.key, G.itemsOf(ch, tr).find((i) => i.key === u.key).n - 1);
      if (m.useId) off = off.slice(-29).concat(m.useId + ':' + k);
    });
    return Object.assign({ gear: tr.gear, held: tr.held, dropped: tr.dropped, turn: tr.turn }, off.length ? { takenOff: off } : null);
  }

  /** For a consumable or a bomb that only has to be drawn first: { id, hands, cost: the Draw's actions, error: why it can't be, or '' }; else null.
   * view: its card's (assess). free: "Change without spending actions" is on. */
  function drawFirst(o, view, ctx, free) {
    const bomb = o.strike && o.strike.bomb;
    if ((!bomb && (!o.item || o.item.affixed)) || !view || view.reasons.length !== 1 || !/^(?:Not in hand|On the ground|In your )/.test(view.reasons[0])) return null;
    const id = bomb ? o.id : 'gear:' + o.item.key, thing = itemsOf(ctx.character).find((i) => i.id === id), lo = loadout(ctx.character, ctx.held || defaultLoadout(ctx.character));
    if (!thing) return null;
    const down = (ctx.dropped || []).includes(id), way = down ? { bag: null, actions: 1 } : G.reach(ctx.character, { gear: ctx.gear }, id), cost = free ? 0 : way.actions;
    const total = cost + (typeof o.cost === 'number' ? o.cost : 0), left = actionPool(ctx.conditions || [], ctx.turn && !ctx.turn.ended ? ctx.turn : null).total - (ctx.turn && !ctx.turn.ended ? ctx.turn.actionsUsed : 0);      // an ended turn: this starts the next
    const error = way.bag && !free && lo.free < 2 ? 'Getting it out of your ' + way.bag + ' takes both hands free.' : lo.free < thing.hold ? (thing.hold > 1 ? 'Needs both hands free.' : 'Needs a hand free.') : total > left ? 'Needs ' + total + ' actions with the draw; ' + Math.max(0, left) + ' left.' : '';
    return { id, hands: thing.hold, cost, error };
  }
  /** One of a consumable used up: one fewer, and the one in hand is gone. */
  function usedUp(tracker, ch, key) {
    const own = gearFor(tracker, ch, 'gear:' + key);
    if (!own || !own.n) return tracker;
    const tr = setGearCount(tracker, ch, key, own.n - 1);
    tr.held = heldOf(tr, ch).filter((h) => h.id !== 'gear:' + key);
    return tr;
  }

  /** What assess needs, from a tracker. castRank: { option id: slot rank } and skillPick: { option id: skill } picked on
   * the cards. */
  function contextOf(tracker, ch, castRank, skillPick) {
    const held = tracker.held || defaultLoadout(ch);
    return { character: ch, conditions: tracker.conditions, effects: tracker.effects || [], states: tracker.states, turn: turnOf(tracker), exploring: exploring(tracker), uses: tracker.uses, held, targetId: tracker.targetId || null, thralls: thrallsOf(tracker), stratagem: tracker.stratagem, onCase: tracker.onCase, vialsUsed: tracker.vialsUsed, folio: tracker.folio,
      dropped: tracker.dropped || [], gear: tracker.gear, staff: tracker.staff, wands: tracker.wands, spells: tracker.spells, spellUse: spellUse(ch, tracker.spells), castRank: castRank || {}, skillPick: skillPick || {} };
  }
  /** A change of what is held, as a This turn step plans it: { what: draw|stow|drop|regrip, id, hands? }. */
  function handChange(tracker, ch, hand, free) {
    const tr = tracker.held ? tracker : Object.assign({}, tracker, { held: defaultLoadout(ch), dropped: tracker.dropped || [] });
    return hand.what === 'draw' ? draw(tr, ch, hand.id, hand.hands, free)
      : hand.what === 'stow' ? stow(tr, ch, hand.id, free)
      : hand.what === 'drop' ? drop(tr, ch, hand.id)
      : regrip(tr, ch, hand.id, hand.hands, free);
  }
  /** Whether a hand change is an Interact (one action) or a Release (free), given what is held before it. */
  function handIsInteract(tracker, ch, hand) {
    if (hand.what === 'drop') return false;
    if (hand.what === 'regrip') { const h = heldOf(tracker, ch).find((x) => x.id === hand.id); return !h || hand.hands > h.hands; }
    return true;
  }
  /** The step a hand change makes, shown like an option: { id, name, cost, traits, source, hand }. */
  function handOption(tracker, ch, hand, free) {
    const item = itemsOf(ch).find((i) => i.id === hand.id) || { name: 'it' };
    const interactIt = handIsInteract(tracker, ch, hand);
    const dropped = (tracker.dropped || []).includes(hand.id);
    const way = hand.what === 'stow' || (hand.what === 'draw' && !dropped) ? G.reach(ch, tracker, hand.id) : { bag: null, actions: 1 };
    const name = item.kind === 'object' ? { draw: dropped ? 'Pick up the object' : 'Draw an object', stow: 'Stow the object', drop: 'Drop the object' }[hand.what] || 'Object'
      : hand.what === 'draw' ? (dropped ? 'Pick up ' : item.buckler ? 'Strap on ' : 'Draw ') + item.name + (hand.hands === 2 && item.hold !== 2 ? ' in both hands' : '')
      : hand.what === 'stow' ? (item.buckler ? 'Unstrap ' : 'Stow ') + item.name
      : hand.what === 'drop' ? 'Drop ' + item.name
      : hand.hands === 2 ? 'Both hands on ' + item.name : 'One hand off ' + item.name;
    return { id: 'hand:' + hand.what + ':' + hand.id, name: name + (way.bag ? (hand.what === 'draw' ? ' from your ' : ' in your ') + way.bag : ''), cost: interactIt && !free ? way.actions : 'free', traits: interactIt ? ['manipulate'] : [],
      source: interactIt ? 'Interact' + (free ? ', no action (Settings)' : '') : 'Release', hand: true };
  }
  /**
   * A planned turn, played out in order from where the turn stands now: each step is assessed as it would be after the
   * ones before it (Press is blocked until an attack comes before it; the third action of three is the last one).
   * plan: [{ key, id, actions?, done? }] for an option, or [{ key, hand: { what, id, hands? }, done? }] for a change of
   * what is held. Done steps are already in the tracker, so they are skipped. A step that can't be done is still played
   * out as written (a Press before any attack still counts as an attack; a blocked Draw still puts it in hand), so the
   * steps after it are seen as the plan has them.
   * opts: { castRank, skillPick, freeHands, picks } (picks: { option id: an activity's weapons and targets }).
   * A Strike activity's view also has act (activityStrikes then).
   * Returns { steps: [{ entry, o, view }], end }: view null for a done step or an option the character no longer has;
   * a Strike's view also has sv (its strikeView then) and lo (the loadout then). end: the tracker after every step.
   */
  function planTurn(tracker, ch, plan, opts) {
    const o2 = opts || {}, castRank = o2.castRank || {};
    const byId = new Map((ch.options || []).map((o) => [o.id, o]));
    let sim = tracker;
    const ready = () => ({ status: 'ready', reasons: [], checks: [], unlockedBy: null, roll: null });
    const SWAP = 'Swap: one Interact with the step ';
    const swappedIn = new Set();   // a Stow already done with the Draw before it (a Swap the other way round)
    const steps = [];
    (plan || []).forEach((entry, i) => steps.push(step(entry, i)));
    return { steps, end: sim };

    function step(entry, i) {
      if (entry.hand) {
        let o = handOption(sim, ch, entry.hand, o2.freeHands);
        if (entry.done) return { entry, o, view: null };
        if (swappedIn.has(entry.key)) return { entry, o: Object.assign({}, o, { cost: 'free', source: SWAP + 'before', swap: true }), view: ready() };
        const res = handChange(sim, ch, entry.hand, o2.freeHands);
        // A Draw with no hand free for it, then a Stow: the Swap frees the hand first.
        const next = plan[i + 1];
        if (res.error && entry.hand.what === 'draw' && !o2.freeHands && next && next.hand && !next.done && next.hand.what === 'stow') {
          const sw = swapHands(sim, ch, entry.hand, next.hand.id, false);
          if (sw.tracker) { sim = sw.tracker; swappedIn.add(next.key); return { entry, o: Object.assign({}, o, { source: SWAP + 'after', swap: true }), view: ready() }; }
        }
        if (res.tracker) {
          sim = res.tracker;
          if (res.swap) {
            o = Object.assign({}, o, { cost: 'free', source: SWAP + 'before', swap: true });
            const prev = steps[i - 1];
            if (prev && prev.o) prev.o = Object.assign({}, prev.o, { source: SWAP + 'after', swap: true });
          }
          return { entry, o, view: ready() };
        }
        const forced = handChange(sim, ch, entry.hand, true);
        if (forced.tracker) { sim = forced.tracker; if (typeof o.cost === 'number') { sim.turn.actionsUsed += o.cost; sim.turn.used.push('core:interact'); if (Array.isArray(sim.turn.spent)) sim.turn.spent.push(o.cost); } }
        return { entry, o, view: { status: 'blocked', reasons: [res.error], checks: [], unlockedBy: null, roll: null } };
      }
      const o = asItStands(byId.get(entry.id) || null, sim);
      if (!o || entry.done) return { entry, o, view: null };
      const view = assess(o, Object.assign(contextOf(sim, ch, castRank, o2.skillPick), { countAmmo: o2.countAmmo, picks: o2.picks }));
      if (o.strike) { view.lo = loadout(ch, heldOf(sim, ch)); view.sv = strikeView(o, ch, sim, view.lo); }
      const act = activityStrikes(o, ch, sim, (o2.picks || {})[o.id]);
      if (act) view.act = act;
      view.tu = thrallUse(o, ch, sim, (o2.picks || {})[o.id], castRank[o.id]);
      sim = use(sim, o, entry.actions, { character: ch, keepSlots: o2.keepSlots, keepItems: o2.keepItems, keepStance: o2.keepStance, countAmmo: o2.countAmmo, castRank: castRank[o.id], skillPick: o2.skillPick, attacks: act && act.strikes.length ? act.mapAdd : undefined, weapons: act ? act.strikes.map((x) => x.weapon) : undefined, spell: spellOf(act) || crashSpell(crashUse(o, ch, sim.spells, (o2.picks || {})[o.id])), thrallPick: (o2.picks || {})[o.id] });
      if (o.strike) sim = afterStrike(sim, ch, o, loadout(ch, heldOf(sim, ch)), null);
      return { entry, o, view };
    }
  }

  /** A spent action given back (a pip clicked): the last thing used this turn goes with it, and so does its attack, so the
   * multiple attack penalty doesn't count an attack that was taken back. */
  function giveBackAction(tracker, ch) {
    if (!(tracker.turn.actionsUsed > 0)) return tracker;
    const tr = JSON.parse(JSON.stringify(tracker));
    const turn = tr.turn, used = turn.used || (turn.used = []);
    const byId = new Map((ch.options || []).map((x) => [x.id, x]));
    // A turn saved before turn.spent existed: each option's own cost (an Interact for hands is 1).
    const spent = Array.isArray(turn.spent) && turn.spent.length === used.length ? turn.spent.slice()
      : used.map((id) => { const x = byId.get(id); return x ? (typeof x.cost === 'number' ? x.cost : 0) : 1; });
    turn.actionsUsed -= 1;
    // The last thing that cost an action, not a free action or reaction used after it; a 2-action activity goes only
    // once both its actions are back.
    let k = spent.length - 1;
    while (k >= 0 && !(spent[k] > 0)) k--;
    if (k >= 0 && --spent[k] === 0) {
      const last = used[k];
      used.splice(k, 1);
      spent.splice(k, 1);
      if (turn.struck) { const s = turn.struck.map((x) => x.by).lastIndexOf(last); if (s >= 0) turn.struck = turn.struck.filter((x, i) => i < s || x.by !== last); }
      const o = byId.get(last);
      if (o) turn.attacks = Math.max(0, turn.attacks - attackCount(o));
      const cmd = o && commandOf(o, ch);
      if (cmd) { const p = petTurn(turn, cmd); p.commands = Math.max(0, p.commands - 1); turn.pets = Object.assign({}, turn.pets, { [cmd]: p }); }
    }
    turn.spent = spent;
    turn.last = used[used.length - 1] || null;
    turn.lastHand = null;
    return tr;
  }
  /** The plan with step `key` moved to index `to`. */
  function movePlanned(plan, key, to) {
    const list = (plan || []).slice();
    const from = list.findIndex((p) => p.key === key);
    if (from < 0) return list;
    const [step] = list.splice(from, 1);
    list.splice(Math.max(0, Math.min(to, list.length)), 0, step);
    return list;
  }

  /** Forgets uses that come back at this point: 'turn', 'encounter' (also clears the turn ones) or 'day' (all). */
  function resetUses(uses, character, upTo) {
    const order = ['turn', 'encounter', 'day'];
    const cut = order.indexOf(upTo);
    const byId = new Map((character.options || []).map((o) => [o.id, o]));
    const out = {};
    for (const [id, n] of Object.entries(uses || {})) {
      const f = byId.get(id) && frequencyOf(byId.get(id).frequency);
      if (f && order.indexOf(f.resets) > cut) out[id] = n;
    }
    return out;
  }

  /**
   * The start of the character's next turn. Ends the shield's raise, refreshes the reaction and per-round uses, takes off
   * the actions stunned cost (stunned goes down by what it took), and lists what the player should know.
   * opts.gmCounts: the GM Aid counts the effects' rounds, so they don't run down here. Returns { tracker, notes }.
   */
  function newTurn(tracker, character, opts) {
    // New turn without End turn first ends the turn too, as it always has.
    const ended = tracker.turn && tracker.turn.ended ? { tracker, notes: [] } : endTurn(tracker, opts);
    const tr = JSON.parse(JSON.stringify(ended.tracker));
    const notes = ended.notes.slice();
    tr.turn = freshTurn();
    dropStratagem(tr);
    tr.extras = supportOff(tr.extras);                // a companion's Support lasts until the start of your next turn
    delete tr.readied;                                // a readied action not used by now is lost
    // A preparation to Aid is lost too, and a raised shield comes down (a tracker without states gets them here).
    tr.states = Object.assign({}, tr.states, { aidReady: false, shieldRaised: false });
    const t = tick(tr.conditions, 'start'), ef = opts && opts.gmCounts ? { effects: tr.effects, notes: [] } : EF.tick(tr.effects, 'start');
    tr.conditions = t.conditions;
    const had = tr.effects;
    tr.effects = ef.effects;
    tr.extras = dropSwitches(tr, had).extras;
    notes.push(...t.notes, ...ef.notes);
    tickTargets(tr, 'start', notes);
    if (tr.psycheTurns > 0 && --tr.psycheTurns === 0) {
      delete tr.psycheTurns;
      if (tr.states.psyche) { tr.states.psyche = false; notes.push('Your psyche subsides: you are stupefied 1 for 2 rounds (its button is on Unleash Psyche in the rolls).'); }
    }
    if (tr.fast && --tr.fast.left <= 0) delete tr.fast;      // a Hymn of Healing: 4 rounds at most
    tr.uses = resetUses(tr.uses, character, 'turn');
    tr.round = (Number.isInteger(tr.round) ? tr.round : 1) + 1;      // 0: initiative is rolled, and this is the first turn
    const stunned = val(tr.conditions, 'stunned'), took = Math.min(3, stunned);
    if (stunned > 0) {
      tr.turn.stunned = took;      // the condition goes down, the actions stay lost (actionPool)
      tr.conditions = setConditionValue(tr.conditions, 'stunned', stunned - took);
      notes.push('Stunned took ' + took + ' action' + (took === 1 ? '' : 's') + (stunned - took > 0 ? '; stunned ' + (stunned - took) + ' left.' : ' and is gone.'));
    }
    // Slowed, quickened and the like are not repeated here: actionPool's notes describe them for as long as they last.
    if (val(tr.conditions, 'dying') > 0) notes.push('Dying ' + val(tr.conditions, 'dying') + ': roll a recovery check (DC ' + R.recoveryDc(val(tr.conditions, 'dying')) + ').');
    return { tracker: tr, notes };
  }

  /** The next turn as it will start, to plan it while the others act: the tracker itself while the turn hasn't ended. */
  function nextTurn(tracker, character, opts) { return tracker.turn && tracker.turn.ended ? newTurn(tracker, character, opts).tracker : tracker; }

  /** Timers on the targets' conditions count the player's turns too (a Feint's off-guard, a Grapple's grabbed). */
  function tickTargets(tr, at, notes) {
    if (!tr.targets) return;
    tr.targets = tr.targets.map((t) => {
      const r = tick(t.conditions || [], at);
      for (const n of r.notes) notes.push(t.name + ': ' + n);
      return Object.assign({}, t, { conditions: r.conditions });
    });
  }
  /** The end of the character's turn: frightened goes down by 1, and timers that end with your turn run down. Until
   * New turn it is not their turn (turn.ended), which is what "your next turn" is counted from. Ending a turn that has
   * already ended changes nothing. Returns { tracker, notes }. */
  function endTurn(tracker, opts) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const notes = [];
    if (tr.turn && tr.turn.ended) return { tracker: tr, notes };
    tr.turn = Object.assign(tr.turn || freshTurn(), { ended: true });
    const t = tick(tr.conditions, 'end'), ef = opts && opts.gmCounts ? { effects: tr.effects, notes: [] } : EF.tick(tr.effects, 'end');
    tr.conditions = t.conditions;
    const had = tr.effects;
    tr.effects = ef.effects;
    tr.extras = dropSwitches(tr, had).extras;
    notes.push(...t.notes, ...ef.notes);
    tickTargets(tr, 'end', notes);
    if (tr.cascadeUp > 0) tr.cascadeUp--;
    if (tr.panacheEnds > 0 && --tr.panacheEnds === 0) { delete tr.panacheEnds; if (tr.states && tr.states.panache) { tr.states = Object.assign({}, tr.states, { panache: false }); notes.push('Panache is gone.'); } }
    const fr = val(tr.conditions, 'frightened');
    // frightDone: the GM lowered it already, as this turn ended in the GM Aid
    if (fr > 0 && !tr.turn.frightDone) { tr.conditions = setConditionValue(tr.conditions, 'frightened', fr - 1); notes.push(fr > 1 ? 'Frightened down to ' + (fr - 1) + '.' : 'Frightened is gone.'); }
    if (has(tr.conditions, 'sickened')) notes.push('Sickened stays until you retch it away (Fortitude save as an action).');
    return { tracker: tr, notes };
  }

  /** The encounter is over: per-minute uses come back, the turn starts clean, panache and rage end, and so do the timed
   * conditions and effects that last under 10 minutes. */
  const lastsLong = (x) => !!(x.until && x.until.length >= EF.LONG);
  function endEncounter(tracker, character) {
    const tr = JSON.parse(JSON.stringify(tracker));
    for (const c of (tr.conditions || []).filter((x) => x.until && !lastsLong(x))) tr.conditions = c.auto ? setUntil(tr.conditions, c.key, null) : removeCondition(tr.conditions, c.key);
    const had = tr.effects;
    tr.effects = EF.endEncounter(tr.effects);
    tr.extras = dropSwitches(tr, had).extras;
    // The fight is over: its targets go, and so do the cards dimmed for it.
    tr.targets = [];
    tr.targetId = null;
    tr.thralls = 0;      // they last a minute
    if (tr.init) delete tr.init.total;
    delete tr.endAsk;
    delete tr.readied;
    tr.dimmed = [];
    tr.turn = freshTurn();
    dropStratagem(tr);
    delete tr.onCase;      // the next fight's creatures are others
    tr.extras = supportOff(tr.extras);
    if (tr.extras && tr.extras.on) tr.extras = Object.assign({}, tr.extras, { on: tr.extras.on.filter((x) => !/^overdrive/.test(x)) });      // it lasts a minute
    tr.round = 1;
    delete tr.panacheEnds; delete tr.psycheTurns;
    tr.states = Object.assign({}, tr.states, { shieldRaised: false, panache: false, psyche: false, rage: false, aidReady: false, spellstrikeSpent: false, cascade: false });
    for (const k of Object.keys(tr.states)) if (/^stance:/.test(k)) tr.states[k] = false;
    delete tr.cascadeType; delete tr.cascadeUp; delete tr.fast;
    tr.uses = resetUses(tr.uses, character, 'encounter');
    return tr;
  }

  /* ---------- Encounter and Exploration ----------
   * tracker.mode: 'encounter' (also when a saved tracker has none) or 'exploration', where nothing is counted in actions.
   * The turn is left as it was while exploring, so a look at the exploration cards in the middle of a fight costs nothing.
   * tracker.liveSeen: the live encounter at the table has been answered already, so a mode picked by hand during it stays.
   * tracker.endAsk: an encounter was left without ending it; the page offers to, since ending it clears effects. */
  const exploring = (tracker) => !!tracker && tracker.mode === 'exploration';
  /** The turn the cards are read against: a clean one while exploring (special ammunition stays loaded). */
  function turnOf(tracker) {
    if (!exploring(tracker)) return tracker.turn;
    return Object.assign(freshTurn(), tracker.turn && tracker.turn.ammo ? { ammo: tracker.turn.ammo } : null);
  }
  /** What using a card while exploring leaves behind: no actions, attacks or reaction spent, and what comes back within
   * a minute is back at once. */
  function offTheClock(before, tr, ch) {
    const turn = JSON.parse(JSON.stringify(before.turn || freshTurn()));
    delete turn.ammo;
    if (tr.turn.ammo) turn.ammo = tr.turn.ammo;
    const uses = Object.assign({}, tr.uses);
    for (const o of (ch && ch.options) || []) {
      const f = uses[o.id] && frequencyOf(o.frequency);
      if (f && /\b(?:round|turn|minute)$/i.test(f.label)) delete uses[o.id];
    }
    return Object.assign(tr, { turn, uses });
  }
  /** The mode changed by hand. Leaving an encounter this way ends nothing: if there is something to end, it asks,
   * unless the table's encounter is still live (only a look at the other cards). */
  function setMode(tracker, mode, ch, live) {
    if (exploring(tracker) === (mode === 'exploration')) return tracker;
    const tr = Object.assign({}, tracker, { mode });
    delete tr.endAsk;
    if (mode === 'exploration' && !live && unfinished(tracker, ch)) tr.endAsk = true;
    return tr;
  }
  /** A new encounter: turns from round 1. What is on you stays. opts: { character, carry (what you were doing while
   * exploring goes on: Defend's shield), total (your initiative: your first turn is still to come) }. */
  function startEncounter(tracker, opts) {
    const o = opts || {}, plan = (tracker.explorePlan || []).filter((p) => !p.done), next = Object.assign({}, tracker.init);
    delete next.total;
    if (Number.isFinite(o.total)) next.total = o.total;
    const begun = Object.assign({}, begin(tracker), { explorePlan: plan, init: next, clockGone: [] });
    const tr = o.carry ? carryIn(begun, o.character) : begun;
    return Number.isFinite(o.total) ? beforeTurn(tr) : tr;
  }
  /** Your first turn is still to come: it starts (round 1) with the first thing you do on it, or with Owlbear's turn order. */
  function beforeTurn(tr) { return Object.assign({}, tr, { round: 0, turn: Object.assign({}, tr.turn, { ended: true }) }); }
  /** What Defend gives when a fight breaks out: the shield in your hand is raised until your first turn. */
  function carryIn(tr, ch) {
    if (!(tr.ongoing || []).includes('defend') || !ch || !loadout(ch, heldOf(tr, ch)).shield) return tr;
    return beforeTurn(Object.assign({}, tr, { states: Object.assign({}, tr.states, { shieldRaised: true }) }));
  }
  function begin(tracker) {
    const tr = Object.assign(JSON.parse(JSON.stringify(tracker)), { mode: 'encounter', turn: freshTurn(), round: 1 });
    if (tracker.turn && tracker.turn.ammo) tr.turn.ammo = tracker.turn.ammo;
    delete tr.endAsk;
    return closeTime(tr);
  }
  /** What ending the encounter would take off you, by name. */
  function encounterEnds(tracker, ch) {
    const after = endEncounter(tracker, ch || { options: [] }), left = new Set((after.effects || []).map((e) => e.id)), conds = new Set(after.conditions.map((c) => c.key));
    return (tracker.effects || []).filter((e) => !left.has(e.id)).map((e) => e.label).concat((tracker.conditions || []).filter((c) => !conds.has(c.key)).map(conditionLabel));
  }
  /** Whether there is an encounter to end: turns taken in it, or something that ends with it. */
  function unfinished(tracker, ch) {
    const t = tracker.turn || {}, s = tracker.states || {};
    return (tracker.round || 1) > 1 || !!t.ended || !!(t.used && t.used.length) || !!(s.rage || s.panache || s.shieldRaised || s.cascade) || encounterEnds(tracker, ch).length > 0;
  }
  /** The mode as the table's encounter starts or ends. at: { live (someone's turn in Owlbear, or live targets), over
   * (linked, and no encounter running), auto (the page may switch by itself) }. Returns a new tracker, or null for no
   * change. A dropped link is neither live nor over, so it changes nothing. */
  function modeStep(tracker, at) {
    if (at.live && !tracker.liveSeen) {
      const tr = Object.assign({}, tracker, { liveSeen: true }, at.auto ? { mode: 'encounter' } : null);
      delete tr.endAsk;
      tr.clockGone = [];
      if (!exploring(tracker)) return closeTime(tr);      // begun by hand already, perhaps with initiative rolled
      if (tr.init) { tr.init = Object.assign({}, tr.init); delete tr.init.total; }
      return closeTime(at.carry ? carryIn(tr, at.character) : tr);
    }
    if (at.over && tracker.liveSeen) {
      const tr = Object.assign({}, tracker, { liveSeen: false });
      if (unfinished(tracker)) tr.endAsk = true;
      if (at.auto) tr.mode = 'exploration';
      return tr;
    }
    return null;
  }

  /* ---------- The exploration clock ----------
   * tracker.clock: { total: minutes spent exploring since it was last started over, log: [{ min, what }], at: every minute
   * ever counted, which usedAt is measured by }. tracker.usedAt: { option id: clock.at when it was last used }, for what
   * comes back after 10 minutes or an hour. It is no time of day: only what the party's activities add up to. */
  const CLOCK_LOG = 60;
  function clockOf(tracker) { const c = (tracker && tracker.clock) || {}; return { total: c.total || 0, at: c.at || 0, log: c.log || [] }; }
  /** The minutes after which a card's uses come back, or 0 (sooner, or at daily preparations). */
  function clockPeriod(o) { const f = frequencyOf(o && o.frequency); return !f ? 0 : /10 minutes$/i.test(f.label) ? 10 : /hour$/i.test(f.label) ? 60 : 0; }
  /** What would run out in this many minutes: { long, short } by name. long: what lasts 10 minutes or more, worth asking about. */
  function timeEnds(tracker, minutes, skip) {
    const over = (x) => x.until && x.until.left <= minutes * 10, out = { long: [], short: [] };
    for (const e of (tracker.effects || []).filter((x) => over(x) && !(skip && skip(x)))) out[lastsLong(e) ? 'long' : 'short'].push(e.label);
    for (const c of (tracker.conditions || []).filter(over)) out[lastsLong(c) ? 'long' : 'short'].push(conditionLabel(c));
    return out;
  }
  /** Durations run down by this many minutes. keep: what lasts 10 minutes or more and would run out stays, with the time it had.
   * Frightened goes too (1 less each turn), and so do thralls, Rage, a hymn's healing (a minute)
   * and a raised shield (a round). skip(effect): not run down here (the GM Aid does). Returns { tracker, ended: [names], gone: [{ effect } or { condition }, as it was] }. */
  function passTime(tracker, minutes, keep, skip) {
    const tr = JSON.parse(JSON.stringify(tracker)), rounds = minutes * 10, had = tr.conditions || [];
    const stays = (x) => !!keep && lastsLong(x) && x.until.left <= rounds;
    tr.conditions = tick(had, 'any', rounds, stays).conditions.map((c) => { const was = c.until && had.find((x) => x.key === c.key); return !was || !was.until || was.until.left === c.until.left ? c : Object.assign({}, c, { until: Object.assign({}, c.until, { ahead: (c.until.ahead || 0) + rounds }) }); });
    if (minutes >= 10) tr.conditions = removeCondition(tr.conditions, 'frightened');
    const left = (tr.effects || []).filter((e) => !skip || !skip(e)), fx = EF.pass(left, rounds, stays), now = new Map(fx.effects.map((e) => [e.id, e])), ended = fx.ended.map((e) => e.label).concat(had.filter((c) => !tr.conditions.some((x) => x.key === c.key)).map(conditionLabel));
    tr.effects = (tr.effects || []).map((e) => (skip && skip(e) ? e : now.get(e.id))).filter(Boolean);
    if (tr.thralls) { tr.thralls = 0; ended.push('Your thralls'); }
    delete tr.fast;
    for (const [k, name] of [['shieldRaised', 'Your raised shield'], ['rage', 'Rage']]) if (tr.states && tr.states[k]) { tr.states[k] = false; ended.push(name); }
    if (tr.states) tr.states.aidReady = false;
    return { tracker: tr, ended, gone: fx.ended.map((effect) => ({ effect })).concat(had.filter((c) => !tr.conditions.some((x) => x.key === c.key)).map((condition) => ({ condition }))) };
  }
  /** Uses whose 10 minutes or hour have passed come back. Returns { tracker, back: [names] }. */
  function usesBack(tracker, ch) {
    const tr = Object.assign({}, tracker, { uses: Object.assign({}, tracker.uses), usedAt: Object.assign({}, tracker.usedAt) }), at = clockOf(tracker).at, back = [];
    for (const o of (ch && ch.options) || []) {
      const p = tr.uses[o.id] && clockPeriod(o);
      if (!p) continue;
      if (tr.usedAt[o.id] === undefined) tr.usedAt[o.id] = at;       // used before there was a clock: from now on
      else if (at - tr.usedAt[o.id] >= p) { delete tr.uses[o.id]; delete tr.usedAt[o.id]; back.push(o.name); }
    }
    return { tracker: tr, back };
  }
  /** Time added to the clock. opts: { what, durations, uses, keep }: whether durations run down and uses come back with it
   * (Settings, Automation), and passTime's keep. Returns { tracker, ended, back }. */
  function addTime(tracker, ch, minutes, opts) {
    const o = opts || {}, min = Math.max(0, Math.round(Number(minutes) || 0));
    if (!min) return { tracker, ended: [], back: [] };
    let tr = usesBack(tracker, ch).tracker, ended = [], back = [];
    tr = Object.assign({}, tracker, { usedAt: tr.usedAt });            // only the ones with no time yet get one
    const c = clockOf(tr);
    tr.clock = { total: c.total + min, at: c.at + min, log: c.log.concat({ min, what: String(o.what || '').trim().slice(0, 80) }).slice(-CLOCK_LOG) };
    let gone = [];
    if (o.durations) { const r = passTime(tr, min, o.keep, o.skip); tr = r.tracker; ended = r.ended; gone = r.gone; }
    if (o.uses) {
      const r = usesBack(tr, ch), was = tr;
      gone = gone.concat(Object.keys(was.uses || {}).filter((id) => !(id in r.tracker.uses)).map((id) => ({ use: id, n: was.uses[id], used: was.usedAt[id] })));
      tr = r.tracker; back = r.back;
    }
    if (gone.length) tr = Object.assign({}, tr, { clockGone: (tr.clockGone || []).concat(gone.map((g) => Object.assign({ at: c.at }, g))).slice(-CLOCK_LOG) });
    return { tracker: tr, ended, back };
  }
  /** The clock wound back, for time that wasn't spent after all. What is running gets back the time the clock took from it
   * (until.ahead), and what that time ended or brought back is as it was (tracker.clockGone, since the last fight): but not a
   * raised shield, Rage or thralls. An activity wound back whole no longer counts as a treatment. Rolls and healing stay.
   * opts: { durations, uses } as for addTime. Returns { tracker, min: what it went back by, again: [names back on you] }. */
  function windBack(tracker, ch, minutes, opts) {
    const o = opts || {}, c = clockOf(tracker), min = Math.min(c.total, Math.max(0, Math.round(Number(minutes) || 0)));
    if (!min) return { tracker, min: 0, again: [] };
    const at = c.at - min, tr = JSON.parse(JSON.stringify(tracker)), log = c.log.slice(), again = [], rest = [];
    for (let n = min; n > 0 && log.length;) {
      const x = log.pop();
      if (x.min > n) log.push(Object.assign({}, x, { min: x.min - n }));
      n -= x.min;
    }
    tr.clock = { total: c.total - min, at, log };
    // by: rounds to go back; less than none runs it on
    const wound = (x, by) => {
      if (!x.until) return x;
      const give = by > 0 ? Math.min(by, x.until.ahead || 0) : by, until = Object.assign({}, x.until, { left: x.until.left + give, ahead: (x.until.ahead || 0) - give });
      if (!until.ahead) delete until.ahead;
      return Object.assign({}, x, { until });
    };
    if (o.durations) {
      tr.effects = (tr.effects || []).map((e) => (o.skip && o.skip(e) ? e : wound(e, min * 10)));
      tr.conditions = (tr.conditions || []).map((x) => wound(x, min * 10));
    }
    for (const g of tr.clockGone || []) {
      const x = g.effect || g.condition, by = (g.at - at) * 10;
      if (x) {
        if (!o.durations || (x.until ? x.until.left + by <= 0 : by < 0)) { rest.push(g); continue; }
        const list = g.effect ? tr.effects : tr.conditions;
        if (list.some((y) => (g.effect ? y.id === x.id : y.key === x.key))) continue;
        list.push(wound(x, by));
        again.push(g.effect ? x.label : conditionLabel(x));
      } else {
        const card = ((ch && ch.options) || []).find((y) => y.id === g.use);
        if (!o.uses || !card || at - g.used >= clockPeriod(card)) { rest.push(g); continue; }
        if (!(tr.uses || {})[g.use]) { tr.uses = Object.assign({}, tr.uses, { [g.use]: g.n }); tr.usedAt = Object.assign({}, tr.usedAt, { [g.use]: g.used }); }
      }
    }
    if (tr.clockGone) tr.clockGone = rest;
    for (const id of Object.keys(tr.usedAt || {})) tr.usedAt[id] = Math.min(tr.usedAt[id], at);
    for (const id of Object.keys(tr.treated || {})) if (tr.treated[id].start >= at) delete tr.treated[id];
    return { tracker: tr, min, again };
  }

  /* ---------- Activities on the clock ----------
   * An activity takes its minutes from time you already added and left open (the last entries of clock.log with no
   * "what": 30 minutes are three blocks to fill), then adds what is still missing. Its entry carries act: true. Two can
   * share the same time (share), never three: Refocusing while tending wounds. Only 10 minutes up to an hour are counted: shorter ones
   * don't move the clock, and an hour or more is the player's to add. */
  const ACTIVITY_MINUTES = { 'treat wounds': 10, refocus: 10, repair: 10, 'identify magic': 10, 'identify alchemy': 10, 'affix a talisman': 10, impersonate: 10 };
  const FASTER = { repair: 'quick repair', 'identify magic': 'quick identification', 'identify alchemy': 'alchemical assessment' };
  /** The minutes a card takes on the clock, or 0: a known activity's, a spell's or an item's own time, or what its text says. */
  function activityTime(o, ch) {
    if (!o || o.cost !== null || o.strike || o.pet || o.group === 'passive') return 0;
    const k = C.key(o.name), said = (t) => { const m = /^(\d+) minutes?$/i.exec(String(t || '').trim()); return m ? Number(m[1]) : 0; };
    let min = 0;
    if (o.spell) min = said(o.spell.time);
    else if (o.item) min = said(o.item.time);
    else if (ACTIVITY_MINUTES[k]) min = FASTER[k] && has1(ch, FASTER[k]) ? 0 : ACTIVITY_MINUTES[k];
    else for (const s of String(o.text || '').split(/(?<=[.!?])\s+|\n+/)) {
      const m = /^(?:Effect )?(?:You (?:can )?)?spend (\d+) minutes\b/i.exec(s);
      if (m && !/daily preparations/i.test(s)) { min = Number(m[1]); break; }
    }
    return min >= 10 && min < 60 ? min : 0;
  }
  const TOLD_MINUTES = { 'learn a spell': 60, 'gather information': 120 };
  /** For an exploration activity whose time the GM says: the minutes to start from (the rules' usual ones, else 10), or 0
   * for every other card: one with a time of its own, and downtime, which takes days. */
  function toldTime(o, ch) {
    const k = o ? C.key(o.name) : '';
    if (!o || o.group !== 'exploration' || o.cost !== null || o.spell || o.item || isDowntime(o) || ACTIVITY_MINUTES[k] || activityTime(o, ch)) return 0;
    const m = /\bspend (\d+|an?|one) (minute|hour)s?\b/i.exec(o.text || '');
    return TOLD_MINUTES[k] || (m && !OTHER_TIMES[k] ? (Number(m[1]) || 1) * (/hour/i.test(m[2]) ? 60 : 1) : 10);
  }
  const TOLD_MOST = 1440;
  /** The minutes a card moves the clock by. told: what the GM said, for one with a toldTime; under 10 the clock stays. */
  function minutesOf(o, ch, told) {
    const usual = toldTime(o, ch);
    if (!usual) return activityTime(o, ch);
    const min = Number.isFinite(told) ? Math.min(TOLD_MOST, Math.max(0, Math.round(told))) : usual;
    return min >= 10 ? min : 0;
  }
  const isDowntime = (o) => (o.traits || []).includes('downtime') && !o.traits.includes('exploration');
  /** The activities of the strip under This exploration, as cards: the ones pinned to the favorites, then every one that
   * takes 10 minutes and needs no skill or one you are trained in. */
  function activityChips(cards, ch, ids) {
    const at = new Map((ids || []).map((id, i) => [id, i]));
    const pinned = (cards || []).filter((c) => at.has(c.o.id) && isActivity(c.o, ch)).sort((a, b) => at.get(a.o.id) - at.get(b.o.id));
    const trained = (o) => !o.skill || [o.skill].concat(skillChoices(o, ch)).some((s) => trainedIn(ch, s));
    return pinned.concat((cards || []).filter((c) => !at.has(c.o.id) && !c.o.spell && !c.o.item && isActivity(c.o, ch) && minutesOf(c.o, ch) === 10 && trained(c.o)));
  }
  /** Where the open time starts in the clock's list. */
  function openFrom(log) { let i = log.length; while (i && !log[i - 1].what) i--; return i; }
  const minutesIn = (list) => list.reduce((n, x) => n + x.min, 0);
  /** Minutes added and not filled by an activity yet. */
  function openTime(tracker) { const log = clockOf(tracker).log; return minutesIn(log.slice(openFrom(log))); }
  /** The last activity, which another can share its time with: { what, min } or null. */
  function shareable(tracker) { const log = clockOf(tracker).log, x = log[openFrom(log) - 1]; return x && x.act ? x : null; }
  /** Open time is over (a fight starts, or the player says so), and nothing shares time with what came before. */
  function closeTime(tracker) {
    if (!tracker.clock || !(tracker.clock.log || []).length) return tracker;
    return Object.assign({}, tracker, { clock: Object.assign({}, tracker.clock, { log: tracker.clock.log.map((x) => ({ min: x.min, what: x.what || 'Exploring' })) }) });
  }
  /** How an activity of min minutes fits: { add: minutes the clock moves, start: clock.at when it began, shared: what it
   * shares its time with, or null }. */
  function fitTime(tracker, min, share) {
    const c = clockOf(tracker), i = openFrom(c.log), with1 = share ? shareable(tracker) : null;
    if (with1) return { add: Math.max(0, min - with1.min), start: c.at - minutesIn(c.log.slice(i - 1)), shared: with1.what };
    const open = minutesIn(c.log.slice(i));
    return { add: Math.max(0, min - open), start: c.at - open, shared: null };
  }
  /** An activity done: its time on the clock. opts: { share, party (the GM runs the clock) } and addTime's. Returns { tracker, add, start, shared, ended, back }. */
  function spendActivity(tracker, ch, name, min, opts) {
    const o = opts || {}, fit = fitTime(tracker, min, o.share), log = clockOf(tracker).log, i = openFrom(log), open = minutesIn(log.slice(i));
    const r = fit.add ? addTime(tracker, ch, fit.add, Object.assign({}, o, { what: name })) : { tracker, ended: [], back: [] };
    const mine = fit.shared ? log.slice(0, i - 1).concat({ min: Math.max(min, log[i - 1].min), what: (fit.shared + ' + ' + name).slice(0, 80) }, log.slice(i))
      : log.slice(0, i).concat({ min, what: name, act: true }, open > min ? { min: open - min, what: '' } : []);
    const tr = Object.assign({}, r.tracker, { clock: Object.assign({}, clockOf(r.tracker), { log: mine.slice(-CLOCK_LOG) }) });
    if (o.party && tr.gmClock && fit.add) tr.gmClock = Object.assign({}, tr.gmClock, { ahead: (tr.gmClock.ahead || 0) + fit.add });
    return Object.assign({ tracker: tr, ended: r.ended, back: r.back }, fit);
  }

  /** Whether a card is an activity, which the This exploration bar plans: an exploration one, or one that takes minutes. */
  function isActivity(o, ch) { return !!o && (o.group === 'exploration' || activityTime(o, ch) > 0); }
  const OTHER_TIMES = { 'learn a spell': '1 hour for each rank of the spell', 'gather information': 'usually 2 hours', coerce: 'at least 1 minute', 'make an impression': 'at least 1 minute', 'treat disease': 'at least 8 hours', 'decipher writing': 'usually 1 minute a page, an hour for a cipher', 'sense direction': 'usually a minute or so', squeeze: '1 minute for each 5 feet' };
  /** What an activity that doesn't move the clock says of its time. */
  function timeNote(o, ch) {
    const k = C.key(o.name), t = (o.spell && o.spell.time) || (o.item && o.item.time);
    if (activityTime(o, ch)) return '';
    return FASTER[k] && has1(ch, FASTER[k]) ? 'under 10 minutes' : t ? 'takes ' + t : OTHER_TIMES[k] || (isDowntime(o) ? 'downtime' : 'the GM says how long');
  }
  /**
   * The This exploration plan played out: each step not done yet as things will stand by then. plan: [{ key, id, share, patients,
   * min (what the GM said it takes), done }]. opts: { castRank, skillPick, keepSlots, keepItems, durations, uses, name (a patient's key to its name) }.
   * Returns { steps: [{ entry, o, view, min, add (what the clock moves by), shared, shareWith (what it could share its time
   * with), open (minutes of open time it fills), note, ends: [long effects it would end], waits: treatedNow then }], add, start, end }.
   */
  function planExplore(tracker, ch, plan, opts) {
    const o2 = opts || {}, byId = new Map((ch.options || []).map((o) => [o.id, o])), start = clockOf(tracker).total;
    let sim = tracker, add = 0;
    const steps = (plan || []).map((entry) => {
      const o = byId.get(entry.id) || null;
      if (!o || entry.done) return { entry, o, view: null };
      const view = assess(o, contextOf(sim, ch, o2.castRank, o2.skillPick)), min = minutesOf(o, ch, entry.min), can = min ? shareable(sim) : null;
      const fit = min ? fitTime(sim, min, entry.share) : { add: 0, start: clockOf(sim).at, shared: null };
      const step = { entry, o, view, min, add: fit.add, shared: fit.shared, shareWith: can && can.what, open: fit.shared ? 0 : min - fit.add, note: timeNote(o, ch), ends: o2.durations ? timeEnds(sim, fit.add).long : [], waits: treatedNow(sim) };
      if (fit.shared) step.open = 0;
      const back = o.id === 'core:refocus' ? refocus(sim, ch) : null;
      sim = back ? back.tracker || sim : use(sim, o, undefined, { character: ch, keepSlots: o2.keepSlots, keepItems: o2.keepItems, castRank: (o2.castRank || {})[o.id], skillPick: o2.skillPick });
      if (min) sim = spendActivity(sim, ch, o.name, min, { share: entry.share, durations: o2.durations, uses: o2.uses }).tracker;
      if ((entry.patients || []).length && healingCheck(o, ch, NaN)) sim = treat(sim, o, ch, entry.patients.map((key) => ({ key, name: key })), fit.start);
      add += fit.add;
      return step;
    });
    return { steps, add, start, end: sim };
  }

  /* ---------- Ongoing activities and initiative ----------
   * tracker.ongoing: the keys of what you do while the party travels (ch.tactics): one, or two with a feat that says so.
   * tracker.init: { skill (picked), ally (an ally's Scout: 1 or 2), on: [the feats that only count sometimes, switched on],
   * total (rolled for this encounter) }. */
  const SCOUT_TOO = ['ambush hunter', 'wary skulker', 'scout dedication'];
  /** The feat that lets you do both at once, or null. */
  function togetherBy(ch, a, b) {
    const both = (x, y) => (a === x && b === y) || (a === y && b === x), feat = (n) => { const x = ch.options.concat(ch.passives || []).find((o) => C.key(o.name) === n); return x ? x.name : null; };
    if (both('scout', 'avoid notice')) for (const n of SCOUT_TOO) if (feat(n)) return feat(n);
    return (both('detect magic', 'search') && feat('peer past the hedge')) || ([a, b].includes('investigate') && feat('ongoing investigation'))
      || ([a, b].includes('track') && C.skillRank(ch, 'survival') === 'L' && feat('swift tracker')) || null;
  }
  function toggleOngoing(tracker, ch, key) {
    const on = tracker.ongoing || [], next = on.includes(key) ? on.filter((k) => k !== key) : on.length === 1 && togetherBy(ch, on[0], key) ? on.concat(key) : [key];
    return Object.assign({}, tracker, { ongoing: next });
  }
  // (and the free actions for the moment you roll initiative: a switch there, since using one is your choice)
  const atInit = (o) => o.cost === 'free' && /\broll initiative\b/i.test(o.trigger || '');
  const textLines = (ch, fn) => { for (const o of ch.options.concat(ch.passives || [])) if (o.cost === null || o.cost === undefined || atInit(o)) String(o.text || '').split(/(?<=[.!?])\s+|\n+/).forEach((s, i, all) => fn(o, s, all[i + 1] || '')); };
  /** The bonus your Scout gives the party's initiative, you included: { value, from }. */
  function scoutBonus(ch) {
    const out = { value: 1, from: null };
    textLines(ch, (o, s) => { if (/\bScout(?:ing)?\b/i.test(s) && /\binitiative\b/i.test(s) && /\+2\b.*\binstead of\b/i.test(s)) Object.assign(out, { value: 2, from: o.name }); });
    return out;
  }
  /** What your feats and features add to initiative: [{ id, from, type, value, skill (only with that one), when (the sentence,
   * for one that only counts sometimes) }]. */
  function initiativeBonuses(ch) {
    const out = [];
    textLines(ch, (o, s, next) => {
      const m = /^(.*?)\byou gain a \+(\d+) (?:(circumstance|status|item) )?bonus (?:to|on) (.*?)\binitiative\b(?: rolls?| checks?)?(.*)$/i.exec(s.replace(/\s+/g, ' ').trim());
      if (!m) return;
      const [, before, n, type, what, after] = m;
      const skill = /\bPerception\b/.test(what) || /^ when (?:using|you roll) Perception\b/i.test(after) ? 'perception' : (/^ when you roll (\w+) for\b/i.exec(after) || [])[1];
      const always = !atInit(o) && /^(?:in addition, |additionally, )?$/i.test(before) && !/\b(?:when|if|while|made in|against(?! hazards))\b/i.test(what.replace(/\b(?:and )?when using Perception for\b/i, '')) && (!!skill || /^\.?$/.test(after)) ;
      let value = Number(n);
      const up = /^At (\d+)\w+ level, this \w+ bonus increases to \+(\d+)(?:, and at (\d+)\w+ level, to \+(\d+))?/i.exec(next);
      if (up) value = up[3] && ch.level >= Number(up[3]) ? Number(up[4]) : ch.level >= Number(up[1]) ? Number(up[2]) : value;
      out.push({ id: C.key(o.name), from: o.name, type: (type || 'untyped').toLowerCase(), value, skill: skill ? skill.toLowerCase() : null, when: always ? null : s.trim() });
    });
    const p = ch.options.concat(ch.passives || []).find((o) => C.key(o.name) === 'perpetual scout');
    if (p) out.push({ id: 'perpetual scout', from: p.name, type: 'circumstance', value: scoutBonus(ch).value, skill: null, when: C.skillRank(ch, 'survival') === 'L' ? null : 'In your favored terrain, you always gain the benefits of Scout.' });
    return out;
  }
  /** Your initiative roll now: { skill, base, bonus, mods, target, choices: [{ skill, bonus }], sometimes: [bonuses to switch
   * on, with on], notes }. Avoid Notice rolls Stealth; any other skill is the GM's word, so it is picked. */
  function initiative(tracker, ch, opts) {
    const init = tracker.init || {}, on = tracker.ongoing || [], who = whoOf(ch, tracker), all = initiativeBonuses(ch), mine = scoutBonus(ch);
    const scout = Math.max(on.includes('scout') ? mine.value : 0, init.ally || 0);
    const at = (skill) => {
      const base = skill === 'perception' ? ch.sheet.perception.mod : C.skillBonus(ch, skill), target = skill === 'perception' ? R.perceptionTarget() : R.skillTarget(skill);
      if (!Number.isFinite(base)) return null;
      const extra = all.filter((b) => (!b.skill || b.skill === skill) && (!b.when || (init.on || []).includes(b.id))).map((b) => ({ label: b.from, type: b.type, value: b.value }));
      if (scout) extra.push({ label: 'Scout', type: 'circumstance', value: scout });
      const r = statWith(base, target, who, extra.concat(skill === 'perception' ? [] : RC.armorCheck(ch, skill)));
      return { skill, base, bonus: r.value, mods: r.mods, target };
    };
    const skills = ['perception'].concat(C.SKILLS, Object.keys(ch.sheet.skills || {}).filter((k) => !C.SKILLS.includes(k)));
    const usual = on.includes('avoid notice') ? 'stealth' : 'perception', now = at(init.skill || usual) || at('perception');
    const notes = [];
    if (now.skill === 'stealth' && on.includes('avoid notice')) notes.push('Avoid Notice: the same roll against each enemy\'s Perception DC says whether it notices you.');
    if (on.includes('defend')) notes.push(loadout(ch, heldOf(tracker, ch)).shield ? opts && opts.byHand ? 'Defend: raise your shield in States, until your first turn.' : 'Defend: your shield is raised until your first turn.' : 'Defend: no shield in hand to raise.');
    if (on.includes('scout')) notes.push('Scout: everyone in your party gets +' + mine.value + ' circumstance to initiative' + (mine.from ? ' (' + mine.from + ')' : '') + '.');
    if (on.length && has(tracker.conditions, 'fatigued')) notes.push('Fatigued: you can\'t use exploration activities while travelling.');
    if (on.includes('repeat a spell')) notes.push('Repeat a Spell: the spell you repeat is running.');
    const free = ch.options.filter((o) => /\binitiative\b/i.test(o.trigger || '')).map((o) => o.name);
    if (free.length) notes.push('When you roll initiative: ' + free.join(', ') + '.');
    return Object.assign(now, { usual, choices: skills.map(at).filter(Boolean).map((x) => ({ skill: x.skill, bonus: x.bonus })), sometimes: all.filter((b) => b.when && (!b.skill || b.skill === now.skill)).map((b) => Object.assign({ on: (init.on || []).includes(b.id) }, b)), notes });
  }

  /* ---------- Who was treated ----------
   * tracker.treated: { 'treat wounds:<patient>': { what, name, until: clock.at, or 'day' } }. A patient is 'me' or a name
   * in small letters, so it is the same one with or without the Owlbear link. tracker.party: names typed in. */
  const patientKey = (name) => String(name || '').trim().toLowerCase();
  /** How many patients one check can treat (Ward Medic). */
  function patientsMax(o, ch) {
    if (C.key(o.name) !== 'treat wounds' || !has1(ch, 'ward medic')) return 1;
    return { M: 4, L: 8 }[C.skillRank(ch, 'medicine')] || 2;
  }
  /** Patients treated, from clock.at start on. who: [{ key, name }]. Treat Wounds: again after an hour from its start (10
   * minutes with Continual Recovery). Battle Medicine: a day, until daily preparations here (an hour on you with Godless Healing). */
  function treat(tracker, o, ch, who, start) {
    const k = C.key(o.name), treated = Object.assign({}, tracker.treated);
    for (const p of who) {
      const min = k === 'treat wounds' ? (has1(ch, 'continual recovery') ? 10 : 60) : p.key === 'me' && has1(ch, 'godless healing') ? 60 : null;
      treated[k + ':' + p.key] = { what: o.name, name: p.name, until: min ? start + min : 'day', start };
    }
    return Object.assign({}, tracker, { treated });
  }
  /** Who can't be treated yet: [{ id, key, what, name, left: minutes, or 'day' }]. */
  function treatedNow(tracker) {
    const at = clockOf(tracker).at;
    return Object.entries((tracker && tracker.treated) || {}).map(([id, t]) => ({ id, key: id.slice(id.indexOf(':') + 1), what: t.what, name: t.name, left: t.until === 'day' ? 'day' : t.until - at }))
      .filter((t) => t.left === 'day' || t.left > 0);
  }
  function untreat(tracker, id) { const treated = Object.assign({}, tracker.treated); delete treated[id]; return Object.assign({}, tracker, { treated }); }

  /* ---------- The party's clock ----------
   * With the GM Aid linked the GM runs the clock (PS.EXPLORE): its minutes open here, for your activities to fill. tracker.gmClock:
   * { id, at, total, ran: what was last taken from it, ahead: minutes you used before the GM gave them }. */
  /** The GM's clock as it is now, c: { id, at, total }, taken in. The first time only its place is noted. opts: addTime's, and
   * skip(effect): the ones the GM Aid runs down itself (late: its new count of them is in here already). Time given covers what you are ahead by first; time taken back comes off
   * what is still open, then puts you ahead. Returns null for no change, else { tracker, add, back, ended, uses, again }. */
  function partyTime(tracker, ch, c, opts) {
    const o = opts || {}, seen = tracker.gmClock, mark = (tr, ahead) => Object.assign({}, tr, { gmClock: { id: c.id, at: c.at, total: c.total, ran: c.ran || 0, ahead } }), none = { add: 0, back: 0, ended: [], uses: [], again: [] };
    if (!seen || seen.id !== c.id) return Object.assign(none, { tracker: mark(tracker, 0) });
    const d = c.at - seen.at, over = c.total !== Math.max(0, seen.total + d);
    if (!d && !over) return null;
    const tr = over ? clearClock(tracker) : tracker, had = over ? 0 : seen.ahead || 0;      // the GM started it over
    // the GM Aid's own count of an effect has caught up with what your clock took (or fallen behind it) by this many minutes
    const settle = (t, min) => (!min || !o.skip ? t : Object.assign({}, t, { effects: (t.effects || []).map((e) => {
      if (!e.until || !o.skip(e)) return e;
      const until = Object.assign({}, e.until, { ahead: Math.max(0, (e.until.ahead || 0) - min * 10) });
      if (o.late) until.left += (e.until.ahead || 0) - until.ahead;
      if (!until.ahead) delete until.ahead;
      return Object.assign({}, e, { until });
    }) }));
    if (d >= 0) {
      const used = Math.min(d, had), r = addTime(settle(tr, over ? seen.ahead || 0 : used), ch, d - used, o);
      return Object.assign(none, { tracker: mark(r.tracker, had - used), add: d, ended: r.ended, uses: r.back });
    }
    const open = Math.min(openTime(tr), -d), r = windBack(tr, ch, open, o), rest = -d - open;
    return Object.assign(none, { tracker: mark(settle(r.tracker, -rest), had + rest), back: -d, again: r.again });
  }
  /** What the GM's clock would do now, before it is taken in: null when nothing changed, else { d, over, first, long: [the effects of 10
   * minutes or more it would end] }. first: this clock is new here, so only its place is noted. */
  function partyDue(tracker, c, skip) {
    const seen = tracker.gmClock;
    if (!c) return null;
    if (!seen || seen.id !== c.id) return { d: 0, over: false, first: true, long: [] };
    const d = c.at - seen.at, over = c.total !== Math.max(0, seen.total + d), min = d - (over ? 0 : seen.ahead || 0);
    return !d && !over ? null : { d, over, first: false, long: min > 0 ? timeEnds(tracker, min, skip).long : [] };
  }
  /** What the GM hears of your exploring (PS.DOING, without its id): what goes on, what filled the time, and what is planned. */
  function doingNow(tracker, ch) {
    const names = new Map((ch.tactics || []).map((t) => [t.key, t.name])), byId = new Map(ch.options.map((o) => [o.id, o])), log = clockOf(tracker).log;
    return { ongoing: (tracker.ongoing || []).map((k) => names.get(k)).filter(Boolean), did: log.filter((x) => x.what).slice(-12).map((x) => ({ what: x.what, min: Math.min(1440, x.min) })),
      plan: (tracker.explorePlan || []).filter((p) => !p.done && byId.get(p.id)).slice(0, 12).map((p) => ({ what: byId.get(p.id).name, min: minutesOf(byId.get(p.id), ch, p.min) })),
      open: openTime(tracker), ahead: (tracker.gmClock && tracker.gmClock.ahead) || 0 };
  }

  /** The clock back to nothing. What was used keeps its time. */
  function clearClock(tracker) { return Object.assign({}, tracker, { clock: { total: 0, at: clockOf(tracker).at, log: [] }, clockGone: [] }); }

  const TEN_MINUTES = /\b(?:(?:[1-9]\d+) minutes?|hours?|days?|weeks?|months?|years?|daily|unlimited)\b/i;
  const TURN_ONLY = new Set(['delay', 'ready', 'prepare to aid', 'interact', 'release']);      // about turns, or free outside them
  /** Where a card goes on the Exploration page: 'heal', 'exploration', 'downtime', 'skill', 'spell' (minutes to cast, or lasting 10
   * minutes or more), 'item', 'utility', or null: a fight's (All and a search still have it). */
  function exploreSection(o, ch) {
    if (!o || o.strike || o.pet || o.cost === 'reaction' || o.group === 'reaction' || o.group === 'passive') return null;
    if (healingCheck(o, ch, NaN) || vitalKind(o) === 'heal' || healSpell(o, ch) || abilityHeal(o) || (o.item && o.traits.includes('healing'))) return 'heal';
    if (o.group === 'exploration') return isDowntime(o) ? 'downtime' : 'exploration';
    if (o.spell) return TEN_MINUTES.test(o.spell.duration || '') || /minute|hour|day/i.test(o.spell.time || '') ? 'spell' : null;
    if (o.item) return o.item.ammo ? null : 'item';
    if (o.traits.includes('attack') || TURN_ONLY.has(C.key(o.name))) return null;
    if (o.skill && ['skill', 'move', 'utility'].includes(o.group)) return 'skill';
    return o.group === 'utility' || (o.group === 'feat' && o.cost === null) ? 'utility' : null;
  }

  /** Daily preparations: every use, slot and Focus Point back. Pool sizes set by hand stay, and
   * so do effects that last until taken off. */
  function newDay(tracker) {
    const tr = clearClock(endEncounter(tracker, { options: [] }));
    for (const c of (tr.conditions || []).filter((x) => x.until)) tr.conditions = c.auto ? setUntil(tr.conditions, c.key, null) : removeCondition(tr.conditions, c.key);
    return Object.assign(tr, { states: Object.assign({}, tr.states, { aura: false }), uses: {}, usedAt: {}, treated: {}, focusSpent: 0, vialsUsed: 0, explorePlan: (tr.explorePlan || []).filter((p) => !p.done), spells: SU.rest(tracker.spells), effects: EF.newDay(tracker.effects) });
  }

  /** The filter beside the search: basic actions everyone has, what comes from gear (Strikes, items), and the rest (class
   * features, feats, spells). */
  const KINDS = [
    { key: 'all', label: 'All', tip: 'Every option' },
    { key: 'class', label: 'Class', tip: 'Your class features, feats and spells' },
    { key: 'standard', label: 'Standard', tip: 'The basic actions everyone has (Stride, Trip, Demoralize...)' },
    { key: 'gear', label: 'Gear', tip: 'Strikes with your weapons, and items' }
  ];
  function kindOf(o) {
    if (o.core) return 'standard';
    if ((o.strike && !o.strike.thrall) || o.item || o.source === 'Item') return 'gear';
    return 'class';
  }

  /** A card dimmed for this encounter (right-click), or brought back. Dimmed cards are kept in tracker.dimmed until the
   * encounter ends. Returns a new tracker. */
  function toggleDim(tracker, id) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const list = tr.dimmed || [];
    tr.dimmed = list.includes(id) ? list.filter((x) => x !== id) : list.concat(id);
    return tr;
  }

  /** What is typed in the hit points box: "-7" damage, "+5" healing, "30" or "=30" sets it, "t5" (or "5t", "temp 5")
   * temporary HP. Returns { kind: 'damage' | 'heal' | 'set' | 'temp', n } or null. */
  function parseHp(text) {
    const s = String(text === null || text === undefined ? '' : text).trim().toLowerCase().replace(/\s+/g, '');
    let m;
    if ((m = /^(?:t|temp)(\d+)$/.exec(s)) || (m = /^(\d+)(?:t|temp)$/.exec(s))) return { kind: 'temp', n: Number(m[1]) };
    if ((m = /^-(\d+)$/.exec(s))) return { kind: 'damage', n: Number(m[1]) };
    if ((m = /^\+(\d+)$/.exec(s))) return { kind: 'heal', n: Number(m[1]) };
    if ((m = /^=?(\d+)$/.exec(s))) return { kind: 'set', n: Number(m[1]) };
    return null;
  }
  /** Hit points after a change: damage comes off temporary HP first, healing stops at the maximum, a set value is kept
   * between 0 and the maximum, and of two temporary HP the higher stays. hp: { current, temp }. Returns a new one. */
  function applyHp(hp, max, kind, n) {
    const out = { current: hp ? hp.current : max, temp: (hp && hp.temp) || 0 };
    if (kind === 'damage') { const fromTemp = Math.min(out.temp, n); out.temp -= fromTemp; out.current = Math.max(0, out.current - (n - fromTemp)); }
    else if (kind === 'heal') out.current = Math.min(max, out.current + n);
    else if (kind === 'set') out.current = Math.max(0, Math.min(max, n));
    else if (kind === 'temp') out.temp = Math.max(out.temp, n);
    else if (kind === 'setTemp') out.temp = Math.max(0, n);           // typed into the temp box: what it says, 0 too
    return out;
  }

  /* ---------- Dying, wounded and hero points ----------
   * The road to death, worked out whenever your HP change (typed, or from the GM through Owlbear), at the start of your
   * turn (the recovery check) and when you spend hero points to cheat death. Each returns
   * { conditions, notes, dying, dead } and leaves the conditions it was given alone. */
  const bumpWounded = (list) => (has(list, 'wounded') ? setConditionValue(list, 'wounded', val(list, 'wounded') + 1) : addCondition(list, 'wounded', 1));
  const deathCheck = (list, notes) => {
    const dying = val(list, 'dying'), at = R.deathAt(list);
    if (dying >= at) notes.push('Dying ' + dying + (at < 4 ? ' (doomed ' + val(list, 'doomed') + ')' : '') + ': dead.');
    return { conditions: list, notes, dying, dead: dying >= at };
  };
  /** HP from before to after. opts.hurt: damage got through to your HP (hit again at 0 HP); opts.crit: a critical hit.
   * Down to 0: dying 1 plus wounded (2 on a critical), or dying 1 more (2) when already dying, and unconscious. Hit at 0
   * HP while stable: the same as going down. Back above 0: dying goes and wounded goes up by 1, and you wake. */
  function afterHp(conds, before, after, opts) {
    let list = (conds || []).slice();
    const notes = [], crit = !!(opts && opts.crit);
    if (after === 0 && (before > 0 || (opts && opts.hurt))) {
      const was = val(list, 'dying'), d = R.dyingOnDown(list, crit);
      list = was > 0 ? setConditionValue(list, 'dying', d) : addCondition(list, 'dying', d);
      if (!has(list, 'unconscious')) list = addCondition(list, 'unconscious');
      notes.push(was > 0 ? 'Hit while dying: dying ' + d + '.' : 'Down: dying ' + d + (val(list, 'wounded') ? ' (wounded ' + val(list, 'wounded') + ')' : '') + ', unconscious.');
    } else if (before === 0 && after > 0) {
      if (val(list, 'dying') > 0) { list = bumpWounded(removeCondition(list, 'dying')); notes.push('Back up: no longer dying; wounded ' + val(list, 'wounded') + '.'); }
      if (has(list, 'unconscious')) { list = removeCondition(list, 'unconscious'); notes.push('Awake.'); }
    }
    return deathCheck(list, notes);
  }
  /** A recovery check's degree on dying: it goes down by 2 (critical success) or 1, or up by 1 or 2. At 0 you are stable:
   * no longer dying, wounded up by 1, still unconscious at 0 HP. Null when not dying. */
  function recover(conds, degree) {
    const d = val(conds, 'dying');
    if (!(d > 0)) return null;
    const next = R.afterRecovery(d, degree), notes = [];
    let list = (conds || []).slice();
    if (next === 0) { list = bumpWounded(removeCondition(list, 'dying')); notes.push('Stable: no longer dying; wounded ' + val(list, 'wounded') + '. Still unconscious at 0 HP.'); }
    else { list = setConditionValue(list, 'dying', next); notes.push('Dying ' + d + ' → ' + next + '.'); }
    return deathCheck(list, notes);
  }
  /** Heroic Recovery (all your hero points, at least 1): no longer dying, stable at 0 HP, and wounded doesn't go up. */
  function heroicRecovery(conds) {
    if (!(val(conds, 'dying') > 0)) return null;
    return { conditions: removeCondition(conds, 'dying'), notes: ['Heroic Recovery: no longer dying, stable at 0 HP (still unconscious). Wounded stays as it was.'], dying: 0, dead: false };
  }
  /** Hero points on a tracker: 1 to start with (as at the start of a session), 0 to 3. */
  const heroPoints = (tr) => (tr && Number.isInteger(tr.heroPoints) ? Math.max(0, Math.min(3, tr.heroPoints)) : 1);

  /* ---------- Sorting and grouping the cards ---------- */
  const SORTS = [{ key: 'modifier', label: 'Modifier' }, { key: 'alpha', label: 'A–Z' }, { key: 'level', label: 'Level' }];
  /** The number a card sorts by under "Modifier": its roll's bonus (attack, skill, spell attack), or a save spell's DC
   * less 10, so a DC 22 spell sits with a +12 attack. null for a card with nothing to roll. */
  function modifierOf(c) {
    if (c.view && c.view.roll) return c.view.roll.bonus;
    const s = c.o.spell;
    return s && s.save && Number.isFinite(s.dc) ? s.dc - 10 : null;
  }
  /* ---------- Good third actions: what to do with an action once your next Strike would take a big penalty ----------
   * By name (lower case), then by trait; nothing with the attack trait (the multiple attack penalty is the point), and
   * no reaction but Aid, whose preparing is the action. The text says what the action does for you or the party. */
  const THIRD_ACTIONS = {
    'raise a shield': 'Your shield\'s bonus to AC (usually +2) until your next turn, and Shield Block is ready for the hit that gets through.',
    'shield': 'The spell: +1 AC until your next turn, and you can Shield Block with it.',
    'take cover': 'Behind cover, it becomes greater cover: +4 AC, Reflex and Stealth until you move, attack or end it.',
    'hide': 'With cover or concealment: hidden from those who fail, so their attacks need a DC 11 flat check, and they are off-guard to your next attack.',
    'sneak': 'Move while staying hidden, to start next turn against foes who are off-guard to you.',
    'step': 'Five feet without triggering reactions: into a flanking spot (the target is off-guard, −2 AC, to you and your ally), or out of its reach, so it spends an action coming back.',
    'stride': 'Into flanking (the target is off-guard, −2 AC, to you and your ally), out of reach so the enemy spends an action moving, or to a better place for next turn.',
    'tumble through': 'Move through an enemy\'s space: to a flanking spot, or past it out of reach.',
    'stand': 'Get up while you can: prone, you are off-guard and take −2 on your attacks.',
    'demoralize': 'Frightened 1 (2 on a critical success): −1 to all its checks and DCs, AC included, for the whole party\'s attacks and spells.',
    'feint': 'On a success it is off-guard (−2 AC) against your next melee Strike before the end of your next turn: next turn\'s first, strongest attack.',
    'create a diversion': 'Hidden from those it fools until your turn ends: mostly worth it as a bravado action (panache) or to make a ranged Strike next.',
    'bon mot': '−2 to its Will saves and Perception (−3 on a critical success), so your casters\' Will spells land.',
    'recall knowledge': 'Learn its weaknesses, resistances or weakest save, so next turn\'s attacks and spells go where it hurts.',
    'seek': 'Find hidden or undetected foes, so you and your allies know where to strike.',
    'point out': 'Shows your allies where an undetected creature is, so they can target it.',
    'prepare to aid': 'Spend this action getting ready, then your Aid reaction gives an ally +1 on that check (more on a critical success).',
    'ready': 'Pick a trigger and one action to take with your reaction then: step away as it closes in, raise a shield as it swings. A readied Strike keeps the penalty you have now.',
    'interact': 'Draw a potion, a scroll or the weapon you need next turn, or open the door, so next turn\'s actions go further.',
    'sustain': 'Keeps a sustained spell going for another round.',
    'command an animal': 'Your companion gets two actions: its attacks have their own multiple attack penalty, not yours.',
    'administer first aid': 'Stabilize a dying ally or stop a bleed before it takes them down.',
    'battle medicine': 'Heals an ally in the middle of the fight.',
    'avert gaze': '+2 to your saves against visual effects (a gaze, a flash) until your next turn.',
    'hunt prey': 'Mark your prey now, so next turn starts with your edge on it.',
    'exploit vulnerability': 'Find its weakness and make your Strikes hit it, ready for next turn.'
  };
  /** Why an option is a good third action (thirdAction(o)), or '' when it isn't one. */
  function thirdAction(o) {
    if (!o || o.pet || (o.traits || []).includes('attack')) return '';
    const name = String(o.name || '').toLowerCase();
    if (THIRD_ACTIONS[name]) return o.cost === 'reaction' ? '' : THIRD_ACTIONS[name];
    if (o.cost !== 1 && o.cost !== 'free') return '';
    const tr = o.traits || [];
    if (tr.includes('bravado')) return 'Bravado: a success gives you panache for a finisher next turn (a failure gives it until the end of your next turn).';
    if (tr.includes('stance')) return 'A stance: take it now, and next turn starts with its benefits.';
    if (o.group === 'defense' && o.cost === 1) return 'A defensive action, for the action that would only hit on a high roll.';
    return '';
  }

  /** A card's level for sorting: a feat's level, a spell's rank (cantrips 0), else 0. */
  function levelOf(o) {
    if (o.spell) return o.spell.cantrip ? 0 : Number(o.spell.castRank || o.spell.rank) || 0;
    return Number(o.level) || 0;
  }
  /** Cards ({ o, view }) in an order: 'modifier' (highest first, nothing to roll last), 'alpha' or 'level' (lowest first),
   * each tied by name. statusFirst keeps the Now view's order (unlocked, ready, check, blocked) above it. */
  function sortCards(list, by, statusFirst) {
    const name = (a, b) => a.o.name.localeCompare(b.o.name);
    const cmp = by === 'alpha' ? name
      : by === 'level' ? (a, b) => levelOf(a.o) - levelOf(b.o) || name(a, b)
      : (a, b) => { const x = modifierOf(a), y = modifierOf(b); return (x === null) - (y === null) || (y || 0) - (x || 0) || name(a, b); };
    return list.slice().sort((a, b) => (statusFirst ? STATUS_ORDER[a.view.status] - STATUS_ORDER[b.view.status] : 0) || cmp(a, b));
  }
  /** Card sections ({ cards, hidden }) with the ones whose every card is hidden after those with a card on screen, each
   * part keeping its order: a row that shows only its "n hidden" count is out of the way below the ones you can use. */
  function hiddenLast(sections) {
    const empty = (s) => !s.cards.length && s.hidden > 0;
    return sections.filter((s) => !empty(s)).concat(sections.filter(empty));
  }
  /** Where a spell card goes in the Spells section: { key, label, order }: cantrips, each rank, then focus spells. */
  function spellRankOf(o) {
    const s = o.spell || {};
    if (s.cantrip) return { key: 'cantrip', label: 'Cantrips', order: 0 };
    if (s.type === 'focus') return { key: 'focus', label: 'Focus spells', order: 20 };
    const r = Number(s.castRank || s.rank) || 1;
    return { key: 'r' + r, label: 'Rank ' + r, order: r };
  }

  /* ---------- Off your turn: reactions and a readied Strike ---------- */
  /** Whether a reaction makes a Strike (Reactive Strike, Opportune Riposte...). */
  function reactionStrikes(o) { return o.cost === 'reaction' && MAKES_STRIKES.test(o.text || ''); }
  /** The Strikes you could make off your turn: [{ o, roll }] for each weapon in hand (and unarmed attacks), rolled with
   * no multiple attack penalty, which applies only during your turn; or, for a readied Strike (readied: { attacks }),
   * with the penalty you had when you used Ready. ctx as assess's. */
  function offTurnStrikes(ch, ctx, readied) {
    const lo = loadout(ch, ctx.held || defaultLoadout(ch));
    const turn = Object.assign({}, ctx.turn || freshTurn(), { attacks: readied ? readied.attacks || 0 : 0 });
    return (ch.options || []).filter((o) => o.strike && !o.strike.thrall && !o.strike.pet && !o.strike.vial && !(o.strike.stance && !(ctx.states || {})[o.strike.stance]) && (!o.strike.hands || !o.strike.hands.hold || lo.weapons.some((w) => w.id === o.id)))
      .map((o) => ({ o, roll: rollFor(o, Object.assign({}, ctx, { turn })) }));
  }

  /** Options in the order the "Now" view shows them: unlocked first, then ready, then needing a check, blocked last. */
  const STATUS_ORDER = { unlocked: 0, ready: 1, check: 2, blocked: 3 };
  function rank(list) { return list.slice().sort((a, b) => STATUS_ORDER[a.view.status] - STATUS_ORDER[b.view.status]); }

  return { recharging, rechargeKey, hurtsOf, spellPower, spellDamage, noteText, ampOf, extraOn, dropSwitches, buffsOf, isStance, stanceKey, stanceOf, setStance, variantOf, lineOf, applyPut, gainPanache, bravado, guardText, givesOf, pickedCard, choiceOf, resultLine, EF, statWith, modLine, whoOf, offersFor, addEffect, removeEffect, toggleEffect, spendEffects, spellDc, classDc, damageWith, damageStat, effectReport, cardEffect, rollTargets, hasFeat, shieldMods, turnStart, petStatus, petTurn, commandOf, companionOf, PET_ACTIONS, skillChoices, EXTRA_CONDITIONS, CONDITION_LIST, TARGET_ONLY_CONDITIONS, TARGET_CONDITION_TIPS, addCondition, removeCondition, setConditionValue, conditionLabel, actionPool,
    UNTIL_CHOICES, untilFor, untilText, setUntil, isMyTurn, tick, frequencyOf, REQUIREMENT_RULES,
    timeText, clockOf, clockPeriod, timeEnds, passTime, usesBack, addTime, windBack, clearClock, partyTime, partyDue, doingNow,
    activityTime, openTime, shareable, closeTime, fitTime, spendActivity, patientKey, patientsMax, treat, treatedNow, untreat, refocusGain,
    isActivity, toldTime, minutesOf, isDowntime, activityChips, timeNote, planExplore, togetherBy, toggleOngoing, scoutBonus, initiativeBonuses, initiative,
    exploring, turnOf, setMode, startEncounter, encounterEnds, modeStep, exploreSection,
    freshTurn, freshTracker, statesFor, mapPenalty, rollFor, assess, use, resetUses, newTurn, nextTurn, endTurn, endEncounter, newDay, rank, costNumber,
    itemsOf, OBJECT_ID, setGearCount, drawFirst, shotsOf, spendShots, loadedFor, thirdAction, loadout, defaultLoadout, draw, stow, drop, regrip, swapHands, strikeDamage, KINDS, kindOf, toggleDim, parseHp, applyHp, afterHp, recover, heroicRecovery, heroPoints, SORTS, modifierOf, levelOf, sortCards, hiddenLast, spellRankOf, reactionStrikes, offTurnStrikes,
    spellUse, spellLeft, adjustSpell, resizePool, refocus,
    extrasOf, extrasOn, strikeView, toggleExtra, afterStrike, afterHit,
    contextOf, planTurn, movePlanned, handChange, handOption, giveBackAction, attackCount,
    strikeActivity, activityWeapons, activityBlock, activityStrikes, activityOutcome,
    isDevise, onCase, setOnCase, asItStands, sharedStratagem, setStratagem, dropStratagem, stratagemFits, vialMax, vialsLeft, adjustVials, inFolio, toggleFolio, setAura, channelled, impulseItem, junctionDice, ikonsOf, sparkOf, setSpark, sparkTo, ikonWeapon, weaponEntries, CRIT_SPEC, CRIT_SPEC_EFFECT, critSpecEffect, applyCritSpec, critSpecSources, critSpec, ATTACK_LABEL, SAVE_LABEL, isSpellAttack, attackOutcome, spellEntries, saveDc, abilityHeal, riders, usesThralls, thrallsOf, thrallUse, loseThralls, thrallsLost, tempOf, regainOf, fastOf, putsOf, cascadeTypes, cascadeResists, turnRows, speedBonus, crashUse, crashSpell, isComposition, performDc, performed, encoreFor, encored, extendAnthem, confluxStrike, saveConditions, putOnTarget, DRAIN, carriesSpell, spendsSpellstrike, rechargesSpellstrike, carriedSpells, carriedLine, spellOf, vitalKind, vitalCast, textOf, saveResults, rollSpellDamage, damageType, damageParts, damageAfterSave,
    DEGREES, skillAction, versusText, outcomeOf, applyOutcome, applyConds, healingCheck, healTier, healFormula, healOutcome,
    TARGET_STATS, newTarget, currentTarget, addTarget, updateTarget, removeTarget, pickTarget, targetConditions, hurtTarget,
    targetTurnEnded, vsOf, targetDc, targetSave, needed, targetEffects, applyToTarget, numbersHidden, favoriteChips, isTurnMark, dealtDamage, damageBreakdown, sentDamage, healSpell, rollParts };
});
