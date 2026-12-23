/* What an ability's text does (damage, healing, conditions, bonuses), and which of it the app leaves to the player. It is
 * the base of the ability framework: a card whose text does something the app can't is marked, and coverage.js counts
 * them by class. It reads what the engine already knows (options.js: Strike activities, healing spells, Harm and Heal,
 * skill actions, effects, strike extras), and keeps no list of its own beside it. Works in Node (require) and in the
 * browser (window.BLAbilities). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./character'), require('./options'), require('../../shared/src/strike-extras'), require('../../shared/src/spells'), require('./forms'));
  else root.BLAbilities = factory(root.BLCharacter, root.BLOptions, root.PF2EStrikeExtras, root.PF2ESpells, root.BLForms);
})(typeof self !== 'undefined' ? self : this, function (C, O, SE, SP, F) {
  const KINDS = [{ key: 'damage', label: 'damage' }, { key: 'healing', label: 'healing' }, { key: 'condition', label: 'conditions' }, { key: 'bonus', label: 'bonuses' }, { key: 'spell', label: 'the spell' }];
  /* A Strike that carries a spell (Spellstrike, and what builds on it). */
  const CARRIES = /\bYou cast a spell that takes\b|\bYou Spellstrike\b|\bMake a Spellstrike\b/;
  /* An attack the feat gives is a Strike card of its own, and a changed damage die is in that card's numbers. */
  const OWN_STRIKE = /\bunarmed attacks? that deals?\b|\bdamage die\b/i;

  /* A die, also one worked out from the level: "(ternary(...))d10". */
  const DICE = /(?:\d|\))d(?:4|6|8|10|12|20)\b/;
  const TYPES = 'acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void|bleed|persistent|precision|holy|unholy';
  const FLAT = new RegExp('\\b(?:deals?|dealing|takes?|taking)\\b[^.]*?(?:\\d|\\))\\s+(?:(?:additional|extra)\\s+)?(?:' + TYPES + ')\\b[^.]*\\bdamage', 'i');
  const HEALS = /\b(?:regains?|restores?|recovers?|heals?)\b[^.]*\b(?:Hit Points|HP)\b|\bgains?\b[^.]*\btemporary (?:Hit Points|HP)\b/i;
  const COND = 'blinded|clumsy|concealed|confused|controlled|dazzled|deafened|doomed|drained|enfeebled|fascinated|fatigued|fleeing|frightened|grabbed|hidden|immobilized|invisible|off-guard|flat-footed|paralyzed|petrified|prone|quickened|restrained|sickened|slowed|stunned|stupefied|unconscious|undetected';
  /* Someone gets a condition ("becomes frightened 1", "is off-guard to you", "knocked prone"). */
  const GETS = new RegExp('\\b(?:becomes?|becoming|is|are|falls?|knock(?:s|ed)?|makes?|making|remains?|also|and|or|be)\\b(?:\\s+(?:also|then|instead|it|them|the target|both|either|only|automatically|and))*\\s+(?:' + COND + ')\\b', 'i');
  /* ...unless the sentence only asks whether someone has it. */
  const ASKS = new RegExp('\\b(?:if|when|whenever|while|against|unless|who|that|which|until|already|must be|following conditions?|requirements?|trigger)\\b[^,.;]*\\b(?:' + COND + ')\\b', 'ig');
  const NEGATED = new RegExp('\\b(?:not|never|no longer|isn\'t|aren\'t|can\'t be|don\'t become)\\s+(?:' + COND + ')\\b', 'ig');
  const BONUS = /\b(?:gains?|gets?|grants?|granting|giving|gives?|takes?|taking|gaining|have|has|provides?|imposes?|with)\b[^.]*?[+\-–−]\s?\d+ (?:status|circumstance|item) (?:bonus|penalty)/i;

  const sentences = (text) => String(text || '').split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  /* Foundry's texts write a condition that counts with a capital ("becomes Frightened 1"); without one it can be a figure of speech. */
  const CAPITAL = new RegExp('\\b(?:' + COND.replace(/(^|\||-)([a-z])/g, (m, a, b) => a + b.toUpperCase()) + ')\\b');
  /** What the text does: { damage: sentence, healing, condition, bonus, spell }, only the kinds it does. Heightened
   * lines are left out: they say how the rest grows. */
  function does(text) {
    const out = {};
    const put = (k, s) => { if (!out[k]) out[k] = s; };
    for (const s of sentences(text)) {
      if (/^(?:Heightened|Amp)\b/.test(s)) continue;
      const heals = HEALS.test(s) && !/\bcan't regain\b/i.test(s), dice = DICE.test(s);
      if (heals) put('healing', s);
      if (!OWN_STRIKE.test(s) && (FLAT.test(s) || (dice && !heals && (/\bdamage\b/i.test(s) || new RegExp('\\)?d\\d+\\s+(?:' + TYPES + ')\\b', 'i').test(s))))) put('damage', s);
      if (GETS.test(s.replace(ASKS, ' ').replace(NEGATED, ' ')) && (!out.condition || (CAPITAL.test(s) && !CAPITAL.test(out.condition)))) out.condition = s;
      if (BONUS.test(s)) put('bonus', s);
      if (CARRIES.test(s)) put('spell', s);
    }
    return out;
  }

  /* Features whose dice the character's cards or switches already have, under another name or worked out on import. */
  const COUNTED = { damage: ['sorcerous potency', 'unleash psyche', 'harming hands', 'healing hands', 'precision', 'exploit vulnerability', 'thralls', 'sly striker', 'masterful hunter', 'masterful hunter (precision)'], healing: ['sorcerous potency', 'healing hands', 'medic dedication'] };
  /* Actions whose effect the app keeps as a state of its own (options.js ON_USE). */
  const STATES = { condition: ['drop prone', 'stand'], bonus: ['raise a shield', 'aid', 'prepare to aid', 'rage', 'capture magic'] };
  const inList = (map, kind, name) => (map[kind] || []).includes(name);

  /** Whether the app does this kind of thing for a card. */
  function handles(o, ch, kind) {
    const name = C.key(o.name);
    if (o.attackBy && kind === 'damage') return true;         // an impulse attack, with its damage
    if (inList(COUNTED, kind, name) || inList(STATES, kind, name)) return true;
    if (o.forms) return true;                 // a battle form: its numbers, attacks and time (forms.js)
    if (o.item && o.item.byHand) return true;               // written by hand: what it does is on its effect, or left to its words on purpose
    // a Strike's own damage; what else its text does (a thrall's, an item's) isn't told apart
    if (kind === 'spell') return !!o.by || !!O.carriesSpell(o);
    const th = o.thralls || {};      // what the thralls it destroys give (options.js thrallUse)
    if (kind === 'damage' && th.drain) return true;
    if (kind === 'healing' && (th.drain || th.heal || (th.lost && th.lost.heal) || o.temp || o.tap || o.regain || o.fast)) return true;
    // what an entry by hand gives (abilities.json): effects, Strike switches, attacks of its own, a check's damage
    if (kind === 'bonus' && (o.buff || o.penalties || (o.put || []).some((p) => p.penalty))) return true;
    if (o.amps && kind === 'damage') return true;             // the psi cantrips' own cards do it
    if (o.perRank && kind === 'healing' && o.perRank.gives) return true;
    if (o.perRank && o.perRank[kind === 'healing' ? 'heal' : kind]) return true;
    if (kind === 'damage' && o.buff && o.buff.some((b) => (b.mods || []).some((m) => /damage\b/.test(m)))) return true;
    if (kind === 'damage' && (o.extras || (o.hurts && !o.attacks))) return true;
    if (kind === 'damage' && o.attacks) return !ch || !ch.maths || (ch.options || []).some((x) => x.strike && x.strike.from === o.name);
    if (kind === 'healing' && (o.variants || []).some((v) => v.heal)) return true;
    if (kind === 'condition' && ((o.put || []).some((p) => !p.penalty) || o.strikeBy || o.gives)) return true;
    // what one of its versions gives
    if ((o.variants || []).some((v, i) => (v.put || v.buff || v.gives || v.results || v.save) && handles(Object.assign({}, O.pickedCard(o, { variant: i }), { variants: null }), ch, kind))) return true;
    if (o.by) return true;                                   // another card does it
    if (kind === 'healing' && o.gives) return true;
    if (kind === 'damage' && (o.extra || o.on || (o.choose && o.choose.some((x) => x.damage)))) return true;
    if (kind === 'bonus' && (o.guard || o.check || o.choose || (o.strikeBy && o.strikeBy.attack))) return true;
    if ((kind === 'bonus' || kind === 'damage') && o.strikeBy && (o.strikeBy.damage || (kind === 'damage' && o.strikeBy.more))) return true;
    // what each save result puts on the target, and damage each result names for itself (Blood Infusion's bleed)
    const results = (o.spell || o.ability) && O.saveResults(o);
    if (kind === 'condition' && results && results.results.some((r) => O.saveConditions(o, r.degree).length)) return true;
    if (kind === 'damage' && results && results.results.some((r) => new RegExp('\\d(?:d\\d+)?\\)? (?:persistent )?(?:' + TYPES + ')\\b', 'i').test(r.text))) return true;
    if (o.strike) return kind !== 'healing';
    if (kind === 'damage') {
      if (o.weaponDamage) return true;
      if (o.ability && o.ability.damage && (o.ability.damage.length || !o.sure)) return true;
      if (o.cast || (o.variants || []).some((v) => (v.damage || []).length)) return true;
      if (o.spell && (o.spell.damage || []).length) return true;
      if (O.healingCheck(o, ch, 0)) return true;
      const a = O.strikeActivity(o, ch);
      if (a && a.extraDice) return true;
      if (SE.known((ch && ch.sheet) || {}, (ch && ch.companions) || []).some((x) => C.key(x.name) === name)) return true;
    }
    if (kind === 'healing' && ((o.ability && o.ability.heal) || o.rider || O.vitalKind(o) || O.healSpell(o, ch, {}) || O.healingCheck(o, ch, 0))) return true;
    if (kind === 'bonus' && O.initiativeBonuses({ level: 1, options: [o], passives: [] }).length) return true;      // on Roll initiative
    if (O.skillAction(o)) return true;
    if (kind === 'bonus' && O.cardEffect(o, ch || {}, o.spell && o.spell.rank)) return true;
    return false;
  }

  /** What the player does by hand on a card: [{ kind, label, text (the sentence that says it) }]. A passive is only asked about damage and
   * healing: its bonuses are in Pathbuilder's numbers, or in the reminders. Two sorts of card are left out: the basic
   * actions everyone has, and a companion's, whose text is its stat block. */
  function gaps(o, ch) {
    if (!o || o.pet || !o.text || /^core:/.test(o.id)) return [];
    // misses: what the text says without a number the report can see, so it is still marked (Thrash)
    const found = Object.assign(does(O.textOf(o)), o.misses), passive = o.cost === null && !o.spell;
    return KINDS.filter((k) => found[k.key] && !(passive && (k.key === 'condition' || k.key === 'bonus')) && !(o.mentions || []).includes(k.key) && ((o.misses || {})[k.key] || !handles(o, ch, k.key)))
      .map((k) => ({ kind: k.key, label: k.label, text: found[k.key] }));
  }

  /* ---------- The report by class ---------- */

  /** A card from a reference record, with no character behind it. */
  function recordCard(rec, libs) {
    const whole = ownCard(rec, libs), half = C.ikonAction(whole);
    // an ikon's transcendence is a card of its own (character.js): its gaps are the ikon's too
    return half ? Object.assign(whole, { text: half.immanence, also: Object.assign({}, half.card, abilityOf(half.card, libs), C.handFor(half.card.name, libs)) }) : whole;
  }
  const abilityOf = (o, libs) => { const e = libs && C.abilityEntry(o.name, { raw: libs }, ' '); return { ability: e && !e.rider ? e : null, rider: null }; };
  /** The battle forms a card could take, whoever has it. */
  const formsOf = (o, libs) => { const list = libs && libs.forms && F.versions(o, { forms: libs.forms, has: () => true, level: 20 }); return list ? { forms: list } : null; };
  function ownCard(rec, libs) {
    const parts = C.splitText(rec.text), cost = C.costOf(rec);
    // what it rolls, with its formulas not worked out: enough to know that the app rolls it
    const e = libs && C.abilityEntry(rec.name, { raw: libs }, rec.source || ' ');
    return Object.assign({ ability: e && !e.rider && (cost !== null || (libs.abilities || {})[rec.name]) ? e : null, rider: (e && e.rider) || null, id: 'rec:' + rec.name, name: rec.name, cost, traits: (rec.traits || []).map(C.key), trigger: parts.trigger, requirements: parts.requirements,
      frequency: parts.frequency, text: parts.text, level: rec.level || 1, source: '', group: 'feat', skill: C.skillIn(parts.text) }, C.handFor(rec.name, libs), formsOf({ name: rec.name }, libs));
  }
  /** A spell of the spell list as a card. */
  function spellCard(sp, libs) {
    const own = formsOf({ name: sp.name, spell: { rank: 10 } }, libs), parts = C.splitText(sp.text), time = String(sp.time || ''), range = /^([123]) (?:to|or) ([123])$/.exec(time), base = { rank: sp.rank, damage: sp.damage || {}, heighten: sp.heighten || null };
    return Object.assign({ id: 'rec:' + sp.name, name: sp.name, cost: Number(time[0]) || time || null, costs: range ? [Number(range[1]), Number(range[2])] : null, traits: (sp.traits || []).map(C.key),
      trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text, level: sp.rank, source: '', group: 'spell',
      spell: { rank: sp.rank, castRank: sp.rank, save: sp.save, damage: SP.damageAt(base, sp.rank), target: sp.target, area: sp.area, duration: sp.duration, time, base } }, own, C.handFor(sp.name, libs), (((libs || {}).abilities || {})[sp.name] || {}).cast ? { cast: libs.abilities[sp.name].cast.damage } : null);
  }
  /** Every class's abilities (feats, features, actions such as Spellstrike, and its own spells): [{ name, total, does, done, gaps: [{ name, level, type: feat|feature|action|spell,
   * gaps }] }]. total: all of them; does: those whose text does something; done: those with nothing left by hand. */
  function coverage(libs) {
    const once = (list) => [...new Map(list.map((r) => [C.key(r.name), r])).values()];
    const feats = once(C.pcRecords(libs.feats).filter((f) => f.category === 'class')), features = once(C.pcRecords(libs.features).filter((f) => f.category === 'classfeature'));
    const actions = once(C.pcRecords(libs.actions));
    return libs.classes.map((c) => {
      const trait = c.name.toLowerCase(), names = new Set((c.features || []).map((f) => C.key(f.name)));
      for (const x of c.choices || []) for (const n of x.options || []) names.add(C.key(n));
      const mine = (r) => (r.traits || []).includes(trait);
      const items = feats.filter(mine).map((r) => ({ type: 'feat', o: recordCard(r, libs) }))
        .concat(features.filter((r) => mine(r) || names.has(C.key(r.name))).map((r) => ({ type: 'feature', o: recordCard(r, libs) })))
        .concat(actions.filter((r) => mine(r) && !feats.some((f) => f.name === r.name)).map((r) => ({ type: 'action', o: recordCard(r, libs) })))
        .concat(once(libs.spells).filter((s) => mine(s)).map((r) => ({ type: 'spell', o: spellCard(r, libs) })));
      // someone of the class at level 20, for the strike extras its class features give
      const ch = { level: 20, options: [], passives: [], sheet: { level: 20, description: c.name + ' 20', abilities: [], abilityMods: { int: 4 } } };
      const acts = (o) => { const d = Object.assign(does(o.text), o.misses); for (const k of o.mentions || []) delete d[k]; return !!(o.cost === null ? d.damage || d.healing : Object.keys(d).length) || !!(o.also && acts(o.also)); };
      const doing = items.filter((x) => acts(x.o));
      const left = items.map((x) => ({ name: x.o.name, level: x.o.level, type: x.type, gaps: gaps(x.o, ch).concat(x.o.also ? gaps(x.o.also, ch) : []) })).filter((x) => x.gaps.length);
      return { name: c.name, total: items.length, does: doing.length, done: doing.length - left.length, gaps: left.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name)) };
    });
  }

  return { KINDS, does, gaps, handles, recordCard, spellCard, coverage };
});
