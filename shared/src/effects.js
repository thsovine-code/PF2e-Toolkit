/* Effects on a character: Bless, Guidance, a mutagen, or one the player makes up. Works in Node (require) and in the
 * browser (window.PF2EEffects).
 *
 * effect = { id, key?, label, source, mods: [{ type, value, targets, when? }], once?, armed?, until?, day?, encounter?, note? }
 *   key: which of LIST it is (casting it again restarts it). mods: each is one of the GM Aid's effects (type, value and
 *   targets, by the same names: rules.js EFFECT_TARGETS), so flatten() gives what the GM Aid keeps for a PC.
 *   when: only sometimes ("against fear"); such a modifier counts only while armed. once: a one-use bonus (Guidance): none
 *   of it counts until armed, and the roll it is used on takes it off.
 *   until: { at: 'start' | 'end', left, length }, in the character's turns, as a condition's timer; length: the whole
 *   duration in rounds. day: until the next daily preparations. encounter: until the encounter ends. None of the three: until taken off.
 *   Through the GM Aid (player/src/gm-sync.js) an effect can also have by and byName, the PC who cast it on you (its rounds run
 *   down on their turns), and gm, one the GM put on.
 * Every function returns new lists and leaves the ones it was given alone. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules'));
  else root.PF2EEffects = factory(root.PF2ERules);
})(typeof self !== 'undefined' ? self : this, function (R) {
  const MINUTE = 10, LONG = 10 * MINUTE;    // rounds; an effect of 10 minutes or more outlives the encounter
  const signed = (n) => (n > 0 ? '+' : '') + n;
  const clean = (s) => String(s == null ? '' : s).trim();
  const nameKey = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/\s*\([^)]*\)\s*$/, '');

  /* ---------- Durations ----------
   * As picked: '' (until taken off), 'end-turn', 'end-next', 'day', 'encounter', or a number with r (rounds), m (minutes)
   * or h (hours): '1r', '10m'. A round ends as your turn starts. */
  const LASTS = [
    { key: '', label: 'Until I remove it' }, { key: 'end-turn', label: 'Until my turn ends' }, { key: '1r', label: 'Until my next turn starts' },
    { key: 'end-next', label: 'Until the end of my next turn' }, { key: 'r', label: 'Rounds', count: true }, { key: 'm', label: 'Minutes', count: true },
    { key: 'h', label: 'Hours', count: true }, { key: 'encounter', label: 'Until the encounter ends' }, { key: 'day', label: 'Until my next daily preparations' }
  ];
  /** A duration's fields on the effect. inTurn: it is the character's turn now (so "my next turn" is the one after). */
  function duration(lasts, inTurn) {
    const m = /^(\d+)([rmh])$/.exec(lasts || '');
    if (m) { const n = Math.max(1, Number(m[1])) * { r: 1, m: MINUTE, h: 60 * MINUTE }[m[2]]; return { until: { at: 'start', left: n, length: n } }; }
    if (lasts === 'end-turn') return { until: { at: 'end', left: 1, length: 1 } };
    if (lasts === 'end-next') return { until: { at: 'end', left: inTurn ? 2 : 1, length: 2 } };
    return lasts === 'day' ? { day: true } : lasts === 'encounter' ? { encounter: true } : {};
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  /** How long it has left, in words. short: for a chip ("9 min"). */
  function leftText(e, short) {
    if (e.day) return short ? 'day' : 'until your next daily preparations';
    if (e.encounter) return short ? '' : 'until the encounter ends';
    const u = e.until, your = e.byName ? e.byName + '\'s' : 'your';
    if (!u) return short ? '' : e.once ? 'until used' : 'until you remove it';
    if (u.at === 'end') return short ? 'turn' : u.left <= 1 ? 'until ' + your + ' turn ends' : 'until the end of ' + your + ' next turn';
    if (u.left < MINUTE) return short ? plural(u.left, 'rd') : u.left === 1 ? 'until ' + your + ' next turn starts' : plural(u.left, 'round') + ' left';
    if (u.left < 60 * MINUTE) { const n = Math.ceil(u.left / MINUTE); return short ? n + ' min' : plural(n, 'minute') + ' left'; }
    const h = Math.ceil(u.left / (60 * MINUTE));
    return short ? h + ' h' : plural(h, 'hour') + ' left';
  }

  /** An effect from its parts, checked: { effect } or { error } in plain words. lasts: a duration as above. */
  function make(fields, opts) {
    const f = fields || {}, o = opts || {};
    const mods = (f.mods || []).map((m) => Object.assign({ type: R.MODIFIER_TYPES.includes(m.type) ? m.type : 'untyped', value: Math.trunc(Number(m.value)), targets: (m.targets || []).slice() },
      clean(m.when) ? { when: clean(m.when) } : null));
    // bare: only something to keep the time of (a potion of flying), with no numbers
    if ((!mods.length && !f.bare) || mods.some((m) => !Number.isFinite(m.value) || m.value === 0)) return { error: 'Give it a bonus or penalty other than 0.' };
    if (mods.some((m) => !m.targets.length)) return { error: 'Choose what it applies to.' };
    const effect = Object.assign({ id: o.id || newId(), label: clean(f.label) || 'Custom effect', source: clean(f.source), mods }, f.key ? { key: f.key } : null,
      f.once ? { once: true } : null, f.note ? { note: f.note } : null, f.fast ? { fast: f.fast } : null, f.form ? { form: f.form } : null, duration(f.lasts, o.inTurn));
    return { effect };
  }
  let made = 0;
  function newId() { return 'fx-' + Date.now().toString(36) + (made++).toString(36) + Math.random().toString(36).slice(2, 5); }

  /** Puts an effect on. The same one again (by its key, or a custom one by its name) starts over instead of adding a copy. */
  function add(list, effect) {
    const same = (e) => (effect.key ? e.key === effect.key : !e.key && nameKey(e.label) === nameKey(effect.label));
    const at = (list || []).findIndex(same);
    if (at < 0) return (list || []).concat(effect);
    return list.map((e, i) => (i === at ? effect : e)).filter((e, i) => i <= at || !same(e));
  }
  const remove = (list, id) => (list || []).filter((e) => e.id !== id);
  /** Its switch: a one-use bonus taken on the next roll, or a "when" that is so for it. */
  function toggle(list, id) {
    return (list || []).map((e) => { if (e.id !== id) return e; const n = Object.assign({}, e); if (n.armed) delete n.armed; else n.armed = true; return n; });
  }

  /** '10m' in words: "10 minutes". */
  function lastsText(l) {
    const m = /^(\d+)([rmh])$/.exec(l || '');
    return m ? plural(Number(m[1]), { r: 'round', m: 'minute', h: 'hour' }[m[2]]) : l === 'day' ? 'until your next daily preparations' : 'until you remove it';
  }

  /* ---------- What counts ---------- */
  const gated = (e, m) => !!(e.once || m.when);
  const applies = (m, target) => m.targets.some((t) => R.effectApplies(t, target));
  /** Whether an effect has a switch at all. */
  const hasSwitch = (e) => e.mods.some((m) => gated(e, m));
  /** The effects' modifiers to one statistic (rules.js target), for resolveModifiers. all: the switched-off ones too. */
  function modifiers(list, target, all) {
    const out = [];
    for (const e of list || []) for (const m of e.mods) {
      if ((all || !gated(e, m) || e.armed) && applies(m, target)) out.push({ label: e.label, type: m.type, value: m.value, fx: e.id });
    }
    return out;
  }
  /** The switches that fit a roll: [{ id, label, value, when, once, on }]. */
  function offers(list, target) {
    const out = [];
    for (const e of list || []) for (const m of e.mods) {
      if (gated(e, m) && applies(m, target)) out.push({ id: e.id, label: e.label, type: m.type, value: m.value, when: m.when || '', once: !!e.once, on: !!e.armed });
    }
    return out;
  }
  /** After a roll of this statistic: a one-use bonus that was switched on is used up, and a "when" goes off again. One that
   * doesn't fit the roll stays on for the next, and so does one that added nothing to it (counted(effect) false: something else
   * gave as much). Returns the same list when nothing changed. */
  function spend(list, target, counted) {
    const used = (e) => e.armed && e.mods.some((m) => gated(e, m) && applies(m, target)) && (!counted || counted(e));
    if (!(list || []).some(used)) return list;
    return list.filter((e) => !(e.once && used(e))).map((e) => { if (!used(e)) return e; const n = Object.assign({}, e); delete n.armed; return n; });
  }

  /* ---------- Time ---------- */
  /** One of the character's turns starting or ending (at). Returns { effects, notes }. */
  function tick(list, at) {
    const notes = [];
    const effects = (list || []).map((e) => (e.until && e.until.at === at ? Object.assign({}, e, { until: Object.assign({}, e.until, { left: e.until.left - 1 }) }) : e))
      .filter((e) => { const over = e.until && e.until.left <= 0; if (over) notes.push(e.label + ' has ended.'); return !over; });
    return { effects, notes };
  }
  /** Time passing outside a fight, in rounds. keep(effect): true for one that would run out but stays as it is. until.ahead is
   * how many rounds went by here that the GM Aid, which only counts turns, doesn't know of (player/src/gm-sync.js). */
  function pass(list, rounds, keep) {
    const ended = [];
    const effects = (list || []).map((e) => {
      if (!e.until) return e;
      if (e.until.left - rounds > 0) return Object.assign({}, e, { until: Object.assign({}, e.until, { left: e.until.left - rounds, ahead: (e.until.ahead || 0) + rounds }) });
      if (keep && keep(e)) return e;
      ended.push(e);
      return null;
    }).filter(Boolean);
    return { effects, ended };
  }
  const switchedOff = (list) => list.map((e) => { if (!e.armed) return e; const n = Object.assign({}, e); delete n.armed; return n; });
  /** The encounter is over: what lasts under 10 minutes goes, by its whole duration (a Heroism with 8 minutes left stays). */
  function endEncounter(list) { return switchedOff((list || []).filter((e) => !e.encounter && !(e.until && e.until.length < LONG))); }
  /** Daily preparations: only what lasts until taken off (or used) stays. */
  function newDay(list) { return switchedOff((list || []).filter((e) => !e.encounter && !e.day && !e.until)); }

  /** The effect as the GM Aid keeps them, one record per modifier: [{ id, label, type, value, targets, rounds? }]. */
  function flatten(e) {
    return e.mods.map((m, i) => Object.assign({ id: e.id + (i ? ':' + i : ''), label: e.label + (m.when ? ' (' + m.when + ')' : ''), type: m.type, value: m.value, targets: m.targets.slice() },
      e.until ? { rounds: e.until.left } : null));
  }

  /* ---------- Words ---------- */
  const TARGET_WORDS = { all: 'all checks and DCs', attack: 'attack rolls', damage: 'damage', ac: 'AC', saves: 'saves', fortitude: 'Fortitude', reflex: 'Reflex', will: 'Will', perception: 'Perception',
    skills: 'skill checks', spell: 'spell attacks and DCs', dcs: 'spell and class DCs', strikes: 'weapon and unarmed attacks', strikedamage: 'Strike damage', unarmed: 'unarmed attacks', dexattack: 'Dexterity attacks', lore: 'Lore', spelldc: 'spell DCs', speed: 'Speeds, in feet' };
  const targetWord = (t) => TARGET_WORDS[t] || (/^skill:/.test(t) ? t.slice(6).replace(/\b\w/g, (c) => c.toUpperCase()) : t);
  /** "+1 status to attack rolls, damage (against fear)" */
  function modText(m) { return signed(m.value) + (m.type === 'untyped' ? '' : ' ' + m.type) + ' to ' + m.targets.map(targetWord).join(', ') + (m.when ? ' (' + m.when + ')' : ''); }

  /* ---------- The common ones ----------
   * { key, name, also (older names), kind: 'spell' | 'action' | 'item', foe (cast at enemies: not offered to the caster),
   *   many (an area's: every ally starts ticked when it is given to them),
   *   versions: [{ label, rank? | grade?, mods, lasts, source?, note? }] }. A modifier's needs is a feat only its owner gets it with. A spell's version is the highest rank it was cast at least at;
   * an item's is its grade, which is also its name in the gear list ("Bestial Mutagen (Lesser)"). A test reads the
   * bonuses against the spell and gear lists. */
  const mod = (type, value, targets, when) => Object.assign({ type, value, targets: targets.split(' ').map((t) => t.replace(/^@/, 'skill:')) }, when ? { when } : null);
  const st = (v, t, when) => mod('status', v, t, when), ci = (v, t, when) => mod('circumstance', v, t, when), it = (v, t, when) => mod('item', v, t, when), un = (v, t, when) => mod('untyped', v, t, when);
  const one = (lasts, mods, rank) => [{ label: '', rank: rank || 1, lasts, mods }];
  const ranks = (lasts, by) => Object.entries(by).map(([r, mods]) => ({ label: 'Rank ' + r, rank: Number(r), lasts, mods }));
  const GRADES = ['Lesser', 'Moderate', 'Greater', 'Major'];
  const grades = (lasts, values, fn) => GRADES.map((g, i) => ({ label: g, grade: g, lasts: Array.isArray(lasts) ? lasts[i] : lasts, mods: fn(values[i], i) }));
  const MUTAGEN = ['1m', '10m', '1h', '1h'];
  const LIST = [
    { key: 'bless', many: true, name: 'Bless', kind: 'spell', versions: one('1m', [st(1, 'attack')]) },
    { key: 'guidance', name: 'Guidance', kind: 'spell', once: true, versions: one('1r', [st(1, 'attack perception saves skills')]) },
    { key: 'courageous-anthem', many: true, composition: true, name: 'Courageous Anthem', also: ['Inspire Courage'], kind: 'spell', versions: one('1r', [st(1, 'attack damage'), st(1, 'saves', 'against fear')]) },
    { key: 'rallying-anthem', many: true, composition: true, name: 'Rallying Anthem', also: ['Inspire Defense'], kind: 'spell', note: 'Also resistance to physical damage, half the spell\'s rank.', versions: one('1r', [st(1, 'ac saves')], 2) },
    { key: 'song-of-strength', many: true, composition: true, name: 'Song of Strength', kind: 'spell', note: 'Also +1 to your DCs against Disarm, Reposition, Shove, Trip and other Athletics actions.', versions: one('1r', [st(1, '@athletics')]) },
    { key: 'triple-time', many: true, composition: true, name: 'Triple Time', kind: 'spell', versions: one('1r', [st(10, 'speed')], 2) },
    { key: 'inspiring-resilience', many: true, allies: true, name: 'Inspiring Resilience', kind: 'action', versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'will', 'against that effect')] }, { label: '+2, from an undead', lasts: '1r', mods: [ci(2, 'will', 'against that effect')] }] },
    { key: 'educate-allies', many: true, name: 'Educate Allies', kind: 'action', start: 1, give: 0, note: 'The auditory, illusion, linguistic, sonic and visual traits.', versions: [{ label: 'Allies', lasts: '1r', mods: [ci(1, 'saves', 'against auditory, visual and like effects')] },
      { label: 'You', lasts: '1r', mods: [ci(2, 'saves', 'against auditory, visual and like effects')] }] },
    { key: 'pirouette', name: 'Pirouette', kind: 'action', versions: one('1r', [ci(2, 'ac', 'against that attack')]) },
    { key: 'spell-parry', name: 'Spell Parry', kind: 'action', note: 'While you have a hand free.', versions: one('1r', [ci(1, 'ac'), ci(1, 'saves', 'against spells that target you')]) },
    { key: 'preternatural-parry', name: 'Preternatural Parry', kind: 'action', versions: one('1r', [ci(2, 'ac saves', 'against what triggered it')]) },
    { key: 'dueling-parry', name: 'Dueling Parry', kind: 'action', versions: one('1r', [ci(2, 'ac')]) },
    { key: 'twin-parry', name: 'Twin Parry', kind: 'action', note: 'The bigger one with a parry weapon.', versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'ac')] }, { label: '+2, parry weapon', lasts: '1r', mods: [ci(2, 'ac')] }] },
    { key: 'extravagant-parry', name: 'Extravagant Parry', kind: 'action', start: 1, versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'ac')] }, { label: '+2, free hand or parry', lasts: '1r', mods: [ci(2, 'ac')] }] },
    { key: 'living-fortification', name: 'Living Fortification', kind: 'action', versions: [{ label: '+1', lasts: 'end-turn', mods: [ci(1, 'ac')] }, { label: '+2, parry weapon', lasts: 'end-turn', mods: [ci(2, 'ac')] }] },
    { key: 'siegebreaker', name: 'Siegebreaker', kind: 'action', versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'ac')] }, { label: '+2, parry weapon', lasts: '1r', mods: [ci(2, 'ac')] }] },
    { key: 'devoted-guardian', allies: true, name: 'Devoted Guardian', kind: 'action', note: 'While your shield is raised and it stays next to you.', versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'ac')] }, { label: '+2, tower shield', lasts: '1r', mods: [ci(2, 'ac')] }] },
    { key: 'assisting-shot', allies: true, once: true, name: 'Assisting Shot', kind: 'action', note: 'For the next one to attack the same target.', versions: [{ label: '+1', lasts: '1r', mods: [ci(1, 'attack')] }, { label: '+2, critical hit', lasts: '1r', mods: [ci(2, 'attack')] }] },
    { key: 'point-blank-stance', name: 'Point Blank Stance', kind: 'action', versions: one('encounter', [ci(2, 'damage', 'at close range, no volley')]) },
    { key: 'disarming-stance', name: 'Disarming Stance', kind: 'action', note: 'Also +2 to your Reflex DC against Disarm.', versions: one('encounter', [ci(1, '@athletics', 'to Disarm')]) },
    { key: 'pistoleros-challenge', name: "Pistolero's Challenge", kind: 'action', note: 'The foe has it against you too.', versions: [2, 3, 4].map((n, i) => ({ label: '+' + n + ['', ', master', ', legendary'][i], lasts: 'encounter', mods: [st(n, 'damage', 'against that foe')] })) },
    { key: 'predictable', name: 'Predictable!', kind: 'action', note: 'The save part is for the next one only.', versions: [['Critical success', 2], ['Success', 1], ['Critical failure', -1]].map(([label, n]) => ({ label, lasts: '1r', mods: [ci(n, 'ac saves', 'against that creature')] })) },
    { key: 'corpse-killers-defiance', many: true, allies: true, name: "Corpse-Killer's Defiance", kind: 'action', versions: [{ label: '+1', lasts: '1r', mods: [st(1, 'attack damage', 'against undead')] }, { label: '+2, your level or higher', lasts: '2r', mods: [st(2, 'attack damage', 'against undead')] }] },
    { key: 'resounding-bravery', name: 'Resounding Bravery', kind: 'action', note: 'Also temporary HP: half your level, or your level against fear.', versions: [{ label: '+1', lasts: '1m', mods: [st(1, 'saves')] }, { label: '+2, against fear', lasts: '1m', mods: [st(2, 'saves')] }] },
    { key: 'bullseye', name: 'Bullseye', kind: 'action', once: true, versions: one('end-turn', [ci(1, 'attack')]) },
    { key: 'heroism', name: 'Heroism', kind: 'spell', versions: ranks('10m', { 3: [st(1, 'attack perception saves skills')], 6: [st(2, 'attack perception saves skills')], 9: [st(3, 'attack perception saves skills')] }) },
    { key: 'protection', name: 'Protection', kind: 'spell', versions: one('1m', [st(1, 'ac saves')]) },
    { key: 'forbidding-ward', name: 'Forbidding Ward', kind: 'spell', versions: ranks('1m', { 1: [st(1, 'ac saves', 'against the warded enemy')], 6: [st(2, 'ac saves', 'against the warded enemy')] }) },
    { key: 'benediction', many: true, name: 'Benediction', kind: 'spell', versions: one('1m', [st(1, 'ac')]) },
    // the cantrip, and a raised shield: a buckler +1, others +2, a tower shield +4 once you Take Cover behind it
    { key: 'shield', name: 'Shield', kind: 'spell', versions: [{ label: 'Spell', lasts: '1r', note: 'You can Shield Block with it.', mods: [ci(1, 'ac')] }]
      .concat([['Buckler', 1], ['Standard', 2], ['Tower', 2], ['Tower + Take Cover', 4]].map(([label, n]) => ({ label, lasts: '1r', source: 'Raised shield', mods: [ci(n, 'ac'), Object.assign(ci(n, 'reflex'), { needs: 'Reflexive Shield' })] }))) },
    { key: 'mystic-armor', name: 'Mystic Armor', also: ['Mage Armor'], kind: 'spell', note: 'For unarmored defense; it doesn\'t add to armor\'s own bonus.',
      versions: ranks('day', { 1: [it(1, 'ac')], 4: [it(1, 'ac saves')], 6: [it(2, 'ac'), it(1, 'saves')], 8: [it(2, 'ac saves')], 10: [it(3, 'ac saves')] }) },
    { key: 'death-ward', name: 'Death Ward', kind: 'spell', note: 'Also void resistance 10, and doomed has no effect.', versions: one('10m', [st(4, 'saves', 'against death and void effects')], 5) },
    { key: 'impeccable-flow', name: 'Impeccable Flow', kind: 'spell', note: 'A critical failure turns it into a -1 status penalty to all checks.',
      versions: ranks('1m', { 2: [st(1, 'perception saves skills')], 5: [st(2, 'perception saves skills')], 8: [st(3, 'perception saves skills')] }) },
    { key: 'bind-heroic-spirit', many: true, name: 'Bind Heroic Spirit', kind: 'spell', versions: one('1m', [st(1, 'attack saves')], 3) },
    { key: 'bane', name: 'Bane', kind: 'spell', foe: true, versions: one('1m', [st(-1, 'attack')]) },
    { key: 'malediction', name: 'Malediction', kind: 'spell', foe: true, versions: one('1m', [st(-1, 'ac')]) },
    { key: 'aid', name: 'Aid', kind: 'action', once: true, foe: true, versions: [1, 2, 3, 4].map((n) => ({ label: '+' + n, lasts: '1r', mods: [ci(n, 'attack perception skills')] })) },
    { key: 'cover', name: 'Cover', also: ['Take Cover'], kind: 'action', start: 1, note: 'Until you move, attack or fall unconscious.', versions: [
      { label: 'Lesser', lasts: 'encounter', mods: [ci(1, 'ac')] },
      { label: 'Standard', lasts: 'encounter', mods: [ci(2, 'ac'), ci(2, 'reflex', 'against area effects'), ci(2, '@stealth', 'to Hide, Sneak or avoid notice')] },
      { label: 'Greater', lasts: 'encounter', mods: [ci(4, 'ac'), ci(4, 'reflex', 'against area effects'), ci(4, '@stealth', 'to Hide, Sneak or avoid notice')] }] },
    { key: 'antidote', name: 'Antidote', kind: 'item', versions: grades('6h', [2, 3, 4, 4], (n) => [it(n, 'fortitude', 'against poisons')]) },
    { key: 'antiplague', name: 'Antiplague', kind: 'item', versions: grades('24h', [2, 3, 4, 4], (n) => [it(n, 'fortitude', 'against diseases')]) },
    { key: 'bravos-brew', name: 'Bravo\'s Brew', kind: 'item', versions: grades('1h', [1, 2, 3], (n) => [it(n, 'will'), it(n + 1, 'will', 'against fear')]).slice(0, 3) },
    { key: 'eagle-eye-elixir', name: 'Eagle Eye Elixir', kind: 'item', versions: grades('1h', [1, 2, 3, 3], (n) => [it(n, 'perception'), it(n + 1, 'perception', 'to find secret doors and traps')]) },
    { key: 'bestial-mutagen', name: 'Bestial Mutagen', kind: 'item', note: 'Its claw and jaws attacks aren\'t added.', versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, '@athletics unarmed'), un(-2, 'reflex @acrobatics @stealth')]) },
    { key: 'cognitive-mutagen', name: 'Cognitive Mutagen', kind: 'item', note: 'You can carry 2 less Bulk before you are encumbered, 4 less at most.',
      versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, '@arcana @crafting lore @occultism @society'), it(n, 'skills', 'to Recall Knowledge'), un(-2, 'strikes @athletics @acrobatics')]) },
    { key: 'juggernaut-mutagen', name: 'Juggernaut Mutagen', kind: 'item', note: 'Its temporary Hit Points (5, 10, 30 or 45 by grade) are yours to add.', versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, 'fortitude'), un(-2, 'will perception')]) },
    { key: 'quicksilver-mutagen', name: 'Quicksilver Mutagen', kind: 'item', note: 'The Speed bonus, and the damage it does you (twice your level), are yours to apply.',
      versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, '@acrobatics @stealth @thievery reflex dexattack'), un(-2, 'fortitude')]) },
    { key: 'serene-mutagen', name: 'Serene Mutagen', kind: 'item', note: 'Your weapon and spell damage also takes -1 per die: take it off by hand.',
      versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, 'will perception @medicine @nature @religion @survival')].concat(n < 4 ? [it(n + 1, 'will', 'against mental effects')] : [], [un(-1, 'attack spelldc')])) },
    { key: 'silvertongue-mutagen', name: 'Silvertongue Mutagen', kind: 'item', note: 'You also count as untrained in one skill you choose.',
      versions: grades(MUTAGEN, [1, 2, 3, 4], (n) => [it(n, '@deception @diplomacy @intimidation @performance'), it(-2, '@arcana @crafting lore @occultism @society')]) }
  ];
  const KIND_LABEL = { spell: 'Spells', action: 'Actions', item: 'Items' };
  /** The listed effect a spell, action or item gives, by its name ("Inspire Courage", "Bestial Mutagen (Lesser)"), or null. */
  function find(name) { const k = nameKey(name); return LIST.find((x) => [x.name].concat(x.also || []).some((n) => nameKey(n) === k)) || null; }
  /** Which version a spell cast at this rank gives (its place in versions). */
  function versionAt(entry, rank) {
    let at = entry.start || 0;
    entry.versions.forEach((v, i) => { if (v.rank && v.rank <= (Number(rank) || 0)) at = i; });
    return at;
  }
  /** A version's modifiers for a character: has(feat name) says whether they have the feat one needs. */
  function versionMods(v, has) { return v.mods.filter((m) => !m.needs || (has && has(m.needs))); }
  /** The list as the Add window shows it: [{ kind, label, entries }]. pins: the pinned keys, in order; they come first, and
   * alone until all is asked for. A search looks through everything. */
  function browse(pins, all, search) {
    const q = clean(search).toLowerCase(), open = all || !!q;
    const fits = (x) => !q || [x.name].concat(x.also || [], x.versions.map((v) => v.label + ' ' + v.mods.map(modText).join(' '))).join(' ').toLowerCase().includes(q);
    const pinned = [...new Set(pins || [])].map((k) => LIST.find((x) => x.key === k)).filter((x) => x && fits(x));
    return [{ kind: 'pinned', label: 'Pinned', entries: pinned }].concat(!open ? [] : Object.keys(KIND_LABEL).map((kind) => ({ kind, label: KIND_LABEL[kind], entries: LIST.filter((x) => x.kind === kind && !pinned.includes(x) && fits(x)) })))
      .filter((g) => g.entries.length);
  }
  /** A listed effect ready to add. at: its version's place. opts: { source, inTurn, id, has }. */
  function fromList(entry, at, opts) {
    const o = opts || {}, v = entry.versions[at || 0] || entry.versions[0];
    return make({ key: entry.key, label: entry.name + (v.grade || (v.label && !v.rank) ? ' (' + v.label + ')' : ''), source: o.source || v.source || KIND_LABEL[entry.kind].replace(/s$/, ''), once: entry.once, note: v.note || entry.note, mods: versionMods(v, o.has), lasts: v.lasts }, o).effect;
  }

  /** For a spell that isn't listed: the first typed bonus its text gives, to start the form with: { label, source, mods,
   * lasts }, or null when it gives none (or it is a penalty for whoever fails its save). */
  function guess(name, text, durationText) {
    const m = /\+(\d+) (status|circumstance|item) bonus (?:to|on) ([^.;]*)/i.exec(String(text || ''));
    if (!m) return null;
    const about = m[3].toLowerCase(), targets = [];
    if (/\battack/.test(about)) targets.push('attack');
    if (/\bdamage\b/.test(about)) targets.push('damage');
    if (/\bac\b|armor class/.test(about)) targets.push('ac');
    const saves = ['fortitude', 'reflex', 'will'].filter((s) => new RegExp('\\b' + s + '\\b').test(about));
    if (saves.length) targets.push(...saves); else if (/\bsav(?:e|es|ing)\b/.test(about)) targets.push('saves');
    if (/\bperception\b/.test(about)) targets.push('perception');
    const skills = Object.keys(R.SKILL_ABILITY).filter((s) => new RegExp('\\b' + s + '\\b').test(about));
    if (skills.length) targets.push(...skills.map((s) => 'skill:' + s)); else if (/\bskill checks?\b/.test(about)) targets.push('skills');
    const d = /(\d+) (round|minute|hour)/i.exec(String(durationText || ''));
    const lasts = d ? d[1] + d[2].charAt(0).toLowerCase() : /daily preparations/i.test(durationText || '') ? 'day' : /start of your next turn/i.test(durationText || '') ? '1r' : /end of your turn/i.test(durationText || '') ? 'end-turn' : '';
    return { label: name, source: 'Spell', mods: [{ type: m[2].toLowerCase(), value: Number(m[1]), targets }], lasts };
  }

  return { LASTS, LIST, KIND_LABEL, LONG, duration, leftText, lastsText, make, add, remove, toggle, hasSwitch, gated, applies, modifiers, offers, spend, tick, pass, endEncounter, newDay, flatten, targetWord, modText, find, versionAt, versionMods, browse, fromList, guess };
});
