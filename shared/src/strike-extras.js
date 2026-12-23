/* Extra damage a PC's Strikes only deal sometimes: Sneak Attack against someone off-guard, Rage, Power Attack's extra dice,
 * Exploit Vulnerability's weakness. Pathbuilder leaves it out of a Strike's numbers because it depends on the moment, so the
 * card offers each as a switch. Which ones a PC has comes from their class, level, feats and features; more can be added by
 * hand. Works in Node (require) and in the browser (window.PF2EStrikeExtras). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EStrikeExtras = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const key = (s) => String(s || '').toLowerCase().replace(/[‘’]/g, "'").trim();

  /* ---------- what is saved with a PC ---------- */

  /** An amount as it can be typed: "1d6", "2d6+3" or "4". Null for anything else. */
  function amount(text) {
    const t = String(text === undefined || text === null ? '' : text).replace(/\s+/g, '').replace(/^\+/, '').toLowerCase();
    return t.length <= 20 && /^(?:[1-9]\d?d(?:4|6|8|10|12|20)|[1-9]\d{0,2})(?:\+(?:[1-9]\d?d(?:4|6|8|10|12|20)|[1-9]\d{0,2}))*$/.test(t) ? t : null;
  }
  /** A saved list of weapon names, read safely. */
  const names = (raw) => [...new Set((Array.isArray(raw) ? raw : []).filter((x) => typeof x === 'string' && x && x.length <= 200))].slice(0, 40);
  /** { on: the ids switched on, own: the extras added by hand, spell: what a Spellstrike carries, pair: the second weapon,
   *  twoHand: the names of the weapons held in two hands, stratagem: the d20 of a Devise a Stratagem that is still to be used, or null }. */
  function state(raw) {
    const s = isObject(raw) ? raw : {}, text = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
    return {
      on: [...new Set((Array.isArray(s.on) ? s.on : []).filter((x) => typeof x === 'string' && x && x.length <= 80))].slice(0, 60),
      own: (Array.isArray(s.own) ? s.own : []).filter((x) => isObject(x) && typeof x.id === 'string' && x.id && amount(x.formula)).slice(0, 30)
        .map((x) => ({ id: x.id.slice(0, 60), name: text(x.name, 40).trim() || 'Extra damage', formula: amount(x.formula), type: text(x.type, 20), precision: x.precision === true, single: x.single === true, once: x.once === true })),
      spell: text(s.spell, 160), pair: text(s.pair, 20), twoHand: names(s.twoHand),
      stratagem: Number.isInteger(s.stratagem) && s.stratagem >= 1 && s.stratagem <= 20 ? s.stratagem : null
    };
  }

  /* ---------- weapons that can be held in two hands ---------- */

  /** Strikes with their grip worked out, a PC's or a creature's: a weapon with the two-hand trait gets twoHand { on, die }, and
   *  in two hands (its name is in held) all its weapon dice become that size. */
  function grip(strikes, held) {
    const list = names(held);
    return (strikes || []).map((st) => {
      const trait = (st.traits || []).map((t) => /^two-hand-d(\d+)$/i.exec(t)).find(Boolean), first = (st.damage || [])[0], die = trait && Number(trait[1]);
      const has = die && first && /^\d+d(\d+)/.exec(first.formula || '');
      if (!has || Number(has[1]) >= die) return st;                     // no such trait, or its numbers are already the two-handed ones
      const on = list.includes(st.name), out = Object.assign({}, st, { twoHand: { on, die } });
      if (on) out.damage = [Object.assign({}, first, { formula: first.formula.replace(/^(\d+d)\d+/, '$1' + die) })].concat(st.damage.slice(1));
      return out;
    });
  }
  /** The list with one weapon put in two hands, or back in one. */
  const changeGrip = (held, name) => { const list = names(held); return list.includes(name) ? list.filter((x) => x !== name) : list.concat(name); };

  /* ---------- what a PC has ---------- */

  const classOf = (sheet) => key((/^\s*([A-Za-z]+) \d+\b/.exec(sheet.description || '') || [])[1]);
  /* By name: an ability on the card, or a feat or feature its description lists. Whole names only, so "Rage" is not found in
   * "Storage", and not in what the player wrote under Notes. */
  function hasName(sheet, name) {
    if ((sheet.abilities || []).some((ab) => key(ab.name) === key(name))) return true;
    const listed = key(sheet.description).split(/\bnotes:/)[0];
    return new RegExp('(?:^|[,:.;\\n])\\s*' + key(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*(?=[,.;(\\n]|$)').test(listed);
  }
  const about = (sheet, re) => re.test(key(sheet.description).split(/\bnotes:/)[0]);
  const stepsAt = (level, levels) => levels.filter((l) => level >= l).length;
  const byLevel = (level, at1, at7, at15) => (level >= 15 ? at15 : level >= 7 ? at7 : at1);

  const melee = (st) => st.attackType !== 'ranged';
  const light = (st) => (st.traits || []).some((t) => t === 'agile' || t === 'finesse');
  const lightMelee = (st) => melee(st) && light(st);
  const careful = (st) => !melee(st) || light(st);                     // what Sneak Attack and its like ask for
  const unarmed = (st) => (st.traits || []).includes('unarmed');

  /* Pathbuilder's PDF sums up precision damage in an ability of its own: "One Shot, One Kill 1d6". */
  function printedPrecision(sheet) {
    const ab = (sheet.abilities || []).find((a) => key(a.name) === 'precision damage'), out = [];
    for (const m of String((ab && ab.text) || '').matchAll(/([A-Za-z][^\d;]*?)\s+\+?(\d+d\d+|\d+)(?=\s*(?:[,;.]|$))[,;.\s]*/g)) out.push({ name: m[1].trim(), formula: m[2] });
    return out;
  }

  /* Rage's extra damage by instinct: from 1st, 7th (its specialization) and 15th level (greater weapon specialization). */
  const INSTINCTS = [
    { re: /\bfury instinct\b|instinct \(fury/, dmg: [3, 7, 13] }, { re: /\bdragon instinct\b|instinct \(dragon/, dmg: [4, 8, 16], note: 'If it deals your dragon\'s damage type, add it by hand instead.' },
    { re: /\bgiant instinct\b|instinct \(giant/, dmg: [6, 10, 18], note: 'For the larger weapon.' }, { re: /\banimal instinct\b|instinct \(animal/, dmg: [2, 5, 12], fits: (st) => melee(st) && unarmed(st) },
    { re: /\bspirit instinct\b|instinct \(spirit/, dmg: [3, 7, 13], type: 'spirit' }, { re: /\bsuperstition instinct\b|instinct \(superstition/, dmg: [3, 7, 13] },
    { re: /\belemental instinct\b|instinct \(elemental/, dmg: [4, 6, 12], note: 'It is your element\'s damage type.' }, { re: /\bdecay instinct\b|instinct \(decay/, dmg: [6, 10, 18], type: 'poison', note: 'For Rotting Rage.' },
    { re: /\bligneous instinct\b|instinct \(ligneous/, dmg: [6, 10, 18], note: 'For Wooden Rage, at 10 feet less Speed.' }, { re: /\bbloodrager\b/, dmg: [2, 4, 8], note: 'Half of it more as persistent bleed damage.' }
  ];

  /** The extras a PC has: [{ id, name, tip, formula, type, precision, single, dice, perDie, weakness, until, group, attacks, kind, fits }].
   *  formula: damage of the weapon's type, or of type. dice: more weapon dice. perDie: damage for each weapon die. single: not
   *  doubled on a critical hit. weakness: not damage, but a weakness the target has to the Strike. until: switched off again
   *  after an attack ('attack') or a hit ('hit'). group: only one of a group at a time. attacks: how many attacks it counts
   *  as. kind: 'spell' (Spellstrike) or 'pair' (two Strikes added together). */
  function known(sheet, pets) {
    const out = [], level = Math.max(1, Number(sheet.level) || 1), cls = classOf(sheet), has = (n) => hasName(sheet, n), is = (c) => cls === c;
    const add = (id, name, more) => out.push(Object.assign({ id, name, fits: () => true, tip: '' }, more));
    if (is('rogue') || has('Sneak Attack')) add('sneak', 'Sneak Attack', { formula: 1 + stepsAt(level, [5, 11, 17]) + 'd6', precision: true, fits: careful, tip: 'Against an off-guard target, with an agile, finesse or ranged attack.' });
    else if (has('Sneak Attacker')) add('sneak', 'Sneak Attack', { formula: level >= 6 ? '1d6' : '1d4', precision: true, fits: careful, tip: 'Against an off-guard target, with an agile, finesse or ranged attack.' });
    if (has('Sly Striker')) add('sly', 'Sly Striker', { formula: (level >= 14 && is('rogue') ? 2 : 1) + 'd6', precision: true, fits: careful, tip: 'Against a target that is not off-guard, with an attack that could deal sneak attack damage.' });
    if (has('Precise Debilitations')) add('debilitated', 'Precise Debilitations', { formula: '2d6', precision: true, tip: 'While the target has that debilitation: until the end of your next turn.' });
    if (has('Analyze Weakness')) add('analyze', 'Analyze Weakness', { formula: (level >= 17 ? 4 : level >= 11 ? 3 : 2) + 'd6', precision: true, until: 'hit', fits: careful, tip: 'With sneak attack damage, the next time before the end of your turn. Switches off after a hit.' });
    if (has('Poison Weapon')) add('poison-weapon', 'Poison Weapon', { formula: (has('Deadly Poison Weapon') ? 4 : has('Improved Poison Weapon') ? 2 : 1) + 'd4', type: 'poison', single: true, until: 'hit', tip: 'A simple injury poison on the weapon. Not doubled on a critical hit. Switches off after a hit.' });
    if (is('gunslinger') || has("Slinger's Precision")) {
      const legend = level >= 13 && is('gunslinger'), shoots = (g) => (st) => st.weaponGroup === g && !(st.traits || []).includes('repeating') && !melee(st);
      add('slinger-gun', "Slinger's Precision", { formula: legend ? '1d6' : '1d4', precision: true, fits: shoots('firearm'), tip: 'With a firearm that isn\'t repeating.' });
      add('slinger-bow', "Slinger's Precision", { formula: legend ? '3' : '2', precision: true, fits: shoots('crossbow'), tip: 'With a crossbow that isn\'t repeating.' });
    }
    if (is('swashbuckler') || has('Finishing Precision')) {
      const n = is('swashbuckler') ? 2 + stepsAt(level, [5, 9, 13, 17]) : 1;
      add('precise', 'Precise Strike', { formula: String(n), precision: true, group: 'precise', fits: lightMelee, tip: 'With an agile or finesse melee attack.' });
      add('finisher', 'Finisher', { formula: n + 'd6', precision: true, group: 'precise', until: 'attack', fits: lightMelee, tip: 'Instead of Precise Strike\'s ordinary damage. Switches off after the attack.' });
    }
    if (is('ranger') && about(sheet, /(?:^|[,:.;(])\s*precision\b(?! damage)/)) add('edge', 'Precision edge', { formula: (level >= 19 ? 3 : level >= 11 ? 2 : 1) + 'd8', precision: true, until: 'hit', tip: 'The first hit on your prey each round. Switches off after a hit.' });
    if (is('ranger') && level >= 17 && about(sheet, /(?:^|[,:.;(])\s*precision\b(?! damage)/)) add('edge-second', 'Masterful Hunter', { formula: (level >= 19 ? 2 : 1) + 'd8', precision: true, until: 'hit', tip: 'The second hit on your prey each round, in place of the first hit\'s. Switches off after a hit.' });
    if (is('investigator')) add('strategic', 'Strategic Strike', { formula: 1 + stepsAt(level, [5, 9, 13, 17]) + 'd6', precision: true, until: 'attack', fits: careful, tip: 'On the Strike that uses Devise a Stratagem. Switches off after the attack.' });
    if (is('barbarian') || has('Rage')) {
      const inst = is('barbarian') ? INSTINCTS.find((i) => about(sheet, i.re)) : null, n = inst ? byLevel(level, ...inst.dmg) : 2;
      add('rage', 'Rage', { formula: (st) => String((st.traits || []).includes('agile') ? Math.floor(n / 2) : n), type: inst && inst.type, fits: (inst && inst.fits) || melee, tip: 'On melee Strikes while raging, halved for an agile one.' + (inst && inst.note ? ' ' + inst.note : '') });
    }
    if (is('inventor') || has('Overdrive')) {
      const int = Number((sheet.abilityMods || {}).int) || 0, more = is('inventor') ? stepsAt(level, [3, 7, 15]) : 0, half = Math.max(0, Math.floor(int / 2)) + more;
      if (half) add('overdrive', 'Overdrive', { formula: String(half), group: 'overdrive', tip: 'After a success on Overdrive.' });
      if (int + more > 0) add('overdrive-crit', 'Critical Overdrive', { formula: String(int + more), group: 'overdrive', tip: 'After a critical success on Overdrive.' });
      add('overdrive-fail', 'Overdrive (failed)', { formula: '1', type: 'fire', group: 'overdrive', tip: 'After a failure on Overdrive.' });
    }
    if (is('thaumaturge') || has("Implement's Empowerment")) add('implement', "Implement's Empowerment", { perDie: 2, tip: '2 damage for each weapon die, while you hold an implement and nothing else but a one-handed weapon.' });
    if (is('thaumaturge') || has('Exploit Vulnerability')) add('exploit', 'Exploit Vulnerability', { weakness: 2 + Math.floor(level / 2), tip: 'The target has this weakness to your Strikes (personal antithesis), or its own highest one if that is more (mortal weakness). It is not doubled on a critical hit.' });
    if (is('magus') || has('Arcane Cascade')) {
      const type = 'force';
      add('cascade', 'Arcane Cascade', { formula: String(is('magus') ? byLevel(level, 1, 2, 3) : 1), type, group: 'cascade', fits: melee, tip: 'On melee Strikes in the stance.' });
      if (about(sheet, /laughing shadow/)) add('cascade-shadow', 'Arcane Cascade (off-guard)', { formula: String(byLevel(level, 3, 5, 7)), type, group: 'cascade', fits: melee, tip: 'Laughing Shadow: against an off-guard target, with your other hand free.' });
    }
    if (has('One Shot, One Kill')) add('one-shot', 'One Shot, One Kill', { formula: (level >= 15 ? 3 : level >= 9 ? 2 : 1) + 'd6', precision: true, until: 'hit', fits: (st) => !melee(st), tip: 'The first hit of the encounter with the weapon you drew. Switches off after a hit.' });
    const moreDice = level >= 18 ? 3 : level >= 10 ? 2 : 1;
    const vicious = ['Vicious Swing', 'Power Attack'].find(has);
    if (vicious) add('vicious', vicious, { dice: moreDice, attacks: 2, until: 'attack', group: 'activity', fits: melee, tip: 'Counts as two attacks for the multiple attack penalty. Switches off after the attack.' });
    if (has('Titan Swing')) add('titan', 'Titan Swing', { dice: moreDice, until: 'attack', group: 'activity', fits: melee, tip: 'On a hit it also pushes the target back. Switches off after the attack.' });
    if (is('magus') || has('Spellstrike')) add('spellstrike', 'Spellstrike', { kind: 'spell', attacks: 2, until: 'attack', group: 'activity', fits: melee, tip: 'The Strike carries a spell. One with a spell attack uses the Strike\'s result; for one with a save, the target rolls it unless the Strike critically fails. Counts as two attacks. Switches off after the attack.' });
    if (has('Double Slice')) add('double-slice', 'Double Slice', { kind: 'pair', until: 'attack', group: 'activity', fits: melee, tip: 'Attack a target with this weapon and a second one at the same penalty (2 lower for the second if it is not agile). If both hit, their damage is added together before resistances and weaknesses. Needs a target.' });
    if (is('monk') || has('Flurry of Blows')) add('flurry', 'Flurry of Blows', { kind: 'pair', until: 'attack', group: 'activity', fits: unarmed, tip: 'Two unarmed Strikes against a target. If both hit, their damage is added together before resistances and weaknesses. Needs a target.' });
    // The app's own (a feat's switch, worked out for this character): { id, name, formula, type?, on (which attacks), names?, precision?, single?, until?, tip, state?, while? }.
    const WAYS = { melee, ranged: (st) => !melee(st), unarmed, light: lightMelee, careful };
    for (const x of sheet.moreExtras || []) if (!out.some((y) => y.id === x.id)) add(x.id, x.name, Object.assign({}, x, { hand: true, fits: (st) => (!x.fits || WAYS[x.fits](st)) && (!x.groups || x.groups.includes(st.weaponGroup)) && (!x.names || x.names.some((n) => key(st.name).includes(n))) && (!x.traits || x.traits.some((t) => (st.traits || []).includes(t))) }));
    for (const p of printedPrecision(sheet)) if (!out.some((x) => key(x.name) === key(p.name))) add('printed:' + key(p.name).slice(0, 60), p.name, { formula: p.formula, precision: true, tip: 'From the precision damage on this PC\'s sheet.' });
    for (const pet of pets || []) {
      const ab = ((pet.sheet && pet.sheet.abilities) || []).find((a) => key(a.name) === 'support benefit');
      const m = ab && /\btakes? (\d+d\d+) ([a-z]+) damage\b/i.exec(ab.text || '');
      if (!m) continue;
      const grown = /\b(?:nimble|savage)\b/i.test(pet.name + ' ' + pet.sheet.name + ' ' + (pet.sheet.description || '')) && /increases? to (\d+d\d+)/i.exec(ab.text);
      add('support:' + pet.id, 'Support: ' + pet.name, { formula: grown ? grown[1] : m[1], type: m[2].toLowerCase(), single: true, tip: 'Each hit on a creature in its reach, until the start of your next turn. Not doubled on a critical hit.' });
    }
    return out;
  }
  const ownExtras = (st) => st.own.map((x) => ({ id: 'own:' + x.id, name: x.name, formula: x.formula, type: x.type, precision: x.precision, single: x.single, until: x.once ? 'hit' : undefined, fits: () => true, tip: 'Added by hand.' + (x.once ? ' Switches off after a hit.' : '') }));

  /* ---------- Devise a Stratagem ---------- */

  const canDevise = (sheet) => classOf(sheet) === 'investigator' || hasName(sheet, 'Devise a Stratagem') || hasName(sheet, "Investigator's Stratagem");
  /* A melee or thrown attack must be agile or finesse; any other ranged one will do. */
  const fitsStratagem = (st) => light(st) || (!melee(st) && !(st.traits || []).some((t) => /^thrown\b/.test(t)));
  /** The saved state with a stratagem's d20 in it, switched on (with Strategic Strike, for an investigator). Null: without one. */
  function devise(sheet, raw, natural) {
    const s = state(raw), on = s.on.filter((x) => x !== 'stratagem' && x !== 'strategic');
    if (natural === null) return Object.assign(s, { stratagem: null, on });
    return Object.assign(s, { stratagem: natural, on: on.concat('stratagem', classOf(sheet) === 'investigator' ? 'strategic' : []) });
  }
  /** The saved state once an attack has used the d20. Strategic Strike stays on for that attack's damage. */
  function useStratagem(raw) { const s = state(raw); return Object.assign(s, { stratagem: null, on: s.on.filter((x) => x !== 'stratagem') }); }
  /* What Intelligence adds over the modifier the attack has in it: the player may use it instead, so never less than 0. */
  function intelligenceGain(sheet, st) {
    const mod = (k) => Number((sheet.abilityMods || {})[k]) || 0;
    return Math.max(0, mod('int') - (melee(st) ? ((st.traits || []).includes('finesse') ? Math.max(mod('str'), mod('dex')) : mod('str')) : mod('dex')));
  }

  /** The spells a Spellstrike can carry: a spell attack or a save, with damage, cast with one or two actions. */
  function strikeSpells(sheet) {
    const out = [];
    for (const en of sheet.spellcasting || []) for (const sp of en.spells || []) {
      const attack = (sp.traits || []).includes('attack');
      if (!(sp.damage || []).length || !(attack || (sp.save && Number.isFinite(en.dc))) || (sp.time && !/^[12](?: (?:to|or) [23])?$/.test(String(sp.time).trim()))) continue;
      const id = [en.name, sp.name, sp.castRank].join('|').slice(0, 160);
      if (!out.some((x) => x.id === id)) out.push({ id, label: sp.name + (sp.cantrip ? '' : ' (rank ' + sp.castRank + ')'), sp, en, attack: attack && !(sp.save && Number.isFinite(en.dc)) });
    }
    return out;
  }

  /* ---------- putting them on the Strikes ---------- */

  const mainType = (st) => ((st.damage || [])[0] || {}).type || '';
  const label = (x, st) => x.name + (x.kind || x.d20 ? '' : x.weakness ? ' ' + x.weakness : x.dice ? ' +' + x.dice + (x.dice === 1 ? ' die' : ' dice') : ' +' + formulaOf(x, st) + (x.type ? ' ' + x.type : ''));
  function formulaOf(x, st) {
    if (x.perDie) return String(x.perDie * (Number((/^(\d+)d/.exec(((st.damage || [])[0] || {}).formula || '') || [])[1]) || 0));
    return typeof x.formula === 'function' ? x.formula(st) : x.formula;
  }

  /** A PC's Strikes with a switch for every extra that fits them (st.extras) and what is switched on added to the damage. */
  function apply(sheet, strikes, raw, pets) {
    const s = state(raw), list = known(sheet, pets).concat(ownExtras(s));
    if (s.stratagem && canDevise(sheet)) list.unshift({ id: 'stratagem', name: 'Stratagem: d20 ' + s.stratagem, d20: s.stratagem, fits: fitsStratagem, tip: 'The next attack uses this d20 instead of rolling one. Only the first Strike against the creature you chose; switch it off to attack another.' });
    if (!list.length) return strikes;
    const spells = list.some((x) => x.kind === 'spell') ? strikeSpells(sheet) : [];
    return strikes.map((st) => {
      if (!(st.damage || []).some((d) => !d.persistent)) return st;
      const fit = list.filter((x) => x.fits(st)), on = fit.filter((x) => s.on.includes(x.id)), type = mainType(st);
      const out = Object.assign({}, st, { damage: st.damage.slice() });
      // more weapon dice first: they count for what is dealt per die
      const dice = on.reduce((n, x) => n + (x.dice || 0), 0);
      if (dice) out.damage[0] = Object.assign({}, out.damage[0], { formula: out.damage[0].formula.replace(/^(\d+)(?=d)/, (n) => Number(n) + dice) });
      for (const x of on) {
        const formula = x.formula || x.perDie ? formulaOf(x, out) : '';
        if (formula && formula !== '0') out.damage.push(Object.assign({ formula, type: x.type || type, label: x.name }, x.precision ? { precision: true } : null, x.single ? { single: true } : null, x.persistent ? { persistent: true } : null));
      }
      const planned = on.find((x) => x.d20);
      if (planned) out.planned = { natural: planned.d20, gain: intelligenceGain(sheet, st) };
      const weak = on.find((x) => x.weakness), act = on.find((x) => x.kind);
      if (weak) out.weakness = { value: weak.weakness, name: weak.name };
      if (act && act.kind === 'spell') {
        const pick = spells.find((x) => x.id === s.spell) || spells[0];
        if (pick && pick.attack) for (const d of pick.sp.damage) out.damage.push(Object.assign({}, d, { label: pick.sp.name }));
        if (pick) { out.spellPick = pick.id; if (!pick.attack) out.spell = { sp: pick.sp, en: pick.en }; }
        out.spellChoices = spells.map((x) => ({ id: x.id, label: x.label }));
      }
      if (act && act.kind === 'pair') {
        const others = strikes.filter((o) => act.fits(o) && (o.damage || []).length && (act.id === 'flurry' || o.id !== st.id)), second = others.find((o) => o.id === s.pair) || others.find((o) => o.id !== st.id) || others[0];
        out.pairChoices = others.map((o) => ({ id: o.id, label: o.name }));
        if (second) out.pair = { id: second.id, name: act.name, samePenalty: act.id === 'double-slice' };
      }
      const counts = on.reduce((n, x) => Math.max(n, x.attacks || 1), 1);
      if (counts > 1) out.attacks = counts;
      out.extras = fit.map((x) => ({ id: x.id, label: label(x, x.perDie ? out : st), on: s.on.includes(x.id), tip: x.tip }));
      out.spent = on.filter((x) => x.until).map((x) => ({ id: x.id, until: x.until }));
      return out;
    });
  }

  /** The saved state with one extra switched on or off. Switching one on switches off the others of its group. */
  function toggle(sheet, raw, id, pets) {
    const s = state(raw), list = known(sheet, pets), x = list.find((y) => y.id === id);
    if (s.on.includes(id)) return Object.assign(s, { on: s.on.filter((y) => y !== id) });
    const rivals = x && x.group ? list.filter((y) => y.group === x.group).map((y) => y.id) : [];
    return Object.assign(s, { on: s.on.filter((y) => !rivals.includes(y)).concat(id) });
  }
  /** The saved state after a Strike was made: what lasts for one attack is off, and after a hit what lasts until one. */
  function spend(raw, strike, hit) {
    const gone = (strike.spent || []).filter((x) => x.until === 'attack' || hit).map((x) => x.id), s = state(raw);
    return gone.length ? Object.assign(s, { on: s.on.filter((id) => !gone.includes(id)) }) : null;
  }

  /** A Strike against one target: { damage, defenses, notes }. Precision damage does nothing to what is immune to it, and an
   *  exploited weakness joins the target's own, so only the highest counts. */
  function against(strike, defenses) {
    const def = defenses || {}, notes = [];
    let damage = strike.damage || [], out = def;
    if ((def.immunities || []).some((i) => /^precision(?:[ -]damage)?$/.test(key(i))) && damage.some((d) => d.precision)) {
      damage = damage.filter((d) => !d.precision);
      notes.push('Immune to precision damage');
    }
    if (strike.weakness) {
      const value = Math.max(strike.weakness.value, ...(def.weaknesses || []).map((w) => Number(w.value) || 0));
      out = Object.assign({}, def, { weaknesses: [{ type: mainType(strike), value }].concat(def.weaknesses || []) });
      notes.push(strike.weakness.name + ': weakness ' + value + ' to this Strike');
    }
    return { damage, defenses: out, notes };
  }

  return { amount, state, grip, changeGrip, known, strikeSpells, apply, toggle, spend, against, canDevise, devise, useStratagem };
});
