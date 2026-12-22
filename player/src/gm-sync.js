/* Your conditions, effects and raised shield, kept the same here and in the PF2e GM Aid (shared/src/pc-sync.js has the
 * messages; owlbear.js reads the token). Rules only, so they can be tested in Node; app.js does the sending.
 *
 * Three states are compared: what both last agreed on (base), what the GM Aid says now (theirs), and what is here (mine).
 * Something changed on one side only is taken from that side, whenever that was; changed on both, the GM Aid's counts. With
 * nothing agreed yet (the first link), both lists are joined, and the GM Aid's counts for what is on both.
 * A state: { conditions: { key: value }, effects: { group: { sig, left, records } }, shield: true | false | null (the GM Aid has no
 * shield for you) }. sig is the effect without its rounds left: those run down on both sides, so they are never sent, only
 * taken from the GM Aid when it counted. Conditions the GM Aid doesn't know (unconscious, quickened...) stay here. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/pc-sync'), require('../../shared/src/rules'), require('../../shared/src/effects'), require('./options'));
  else root.BLGmSync = factory(root.PF2EPcSync, root.PF2ERules, root.PF2EEffects, root.BLOptions);
})(typeof self !== 'undefined' ? self : this, function (PS, R, EF, O) {
  const shared = (key) => !!R.CONDITIONS[key];
  const listed = (key) => (key ? EF.LIST.find((x) => x.key === key) : null);

  /* ---------- Effects to records and back ---------- */
  /** An effect as the GM Aid's records. One the GM made goes back as it came. A listed effect's own note isn't sent. */
  function pack(e) {
    const own = e.gm ? {} : { group: e.id, key: e.key, source: e.source, note: listed(e.key) ? undefined : e.note, len: e.until && e.until.length };
    return EF.flatten(e).map((r, i) => PS.record(Object.assign({}, r, own, { when: e.mods[i].when, at: e.until && e.until.at, day: e.day, enc: e.encounter, once: e.once, armed: e.armed, by: e.by, byName: e.byName }))).filter(Boolean);
  }
  /** Records of one group as an effect here. */
  function unpack(records) {
    const a = records[0], entry = listed(a.key), out = { id: PS.groupOf(a), label: a.when ? a.label.replace(' (' + a.when + ')', '') : a.label, source: a.group ? a.source || '' : 'GM',
      mods: records.map((r) => Object.assign({ type: r.type, value: r.value, targets: r.targets.slice() }, r.when ? { when: r.when } : null)) };
    if (!a.group) out.gm = true;
    if (a.key) out.key = a.key;
    const note = a.note || (entry && ((entry.versions.find((v) => v.note && a.label.includes('(' + v.label + ')')) || {}).note || entry.note));
    if (note) out.note = note;
    if (a.rounds) out.until = { at: a.at === 'end' ? 'end' : 'start', left: a.rounds, length: a.len || a.rounds };
    for (const [k, v] of [['day', a.day], ['encounter', a.enc], ['once', a.once], ['armed', a.armed], ['by', a.by], ['byName', a.byName]]) if (v) out[k] = v;
    return out;
  }
  const effectState = (records) => ({ sig: JSON.stringify(records.map((r) => Object.assign({}, r, { rounds: undefined }))), left: records[0].rounds || 0, records });

  /* ---------- States ---------- */
  function stateOf(tracker) {
    const conditions = {}, effects = {};
    for (const c of tracker.conditions || []) if (shared(c.key)) conditions[c.key] = Number(c.value) || 1;
    for (const e of tracker.effects || []) { const rs = pack(e); if (rs.length) effects[e.id] = effectState(rs); }
    return { conditions, effects, shield: !!(tracker.states && tracker.states.shieldRaised) };
  }
  /** The GM Aid's side, from the token (PS.pcState). */
  function theirState(pc) {
    const conditions = {}, groups = {};
    for (const c of pc.conditions) if (shared(c.key)) conditions[c.key] = c.value;
    for (const r of pc.effects) { const g = PS.groupOf(r); (groups[g] = groups[g] || []).push(r); }
    const effects = {};
    for (const g of Object.keys(groups)) effects[g] = effectState(groups[g]);
    return { conditions, effects, shield: pc.shield };
  }
  const sigAt = (s, g) => (s && s.effects[g] ? s.effects[g].sig : '');
  const union = (...maps) => [...new Set(maps.flatMap((m) => Object.keys(m)))];

  /** The tracker with the GM Aid's changes in. base: what was agreed (null: nothing yet). opts.notMyTurn: it is someone
   * else's turn in Owlbear (a frightened lowered then was lowered for the turn that just ended, so ending it here mustn't lower it again).
   * Returns { tracker (the same one when nothing changed), on: [labels], off: [labels] }. */
  function merge(base, theirs, tracker, opts) {
    const mine = stateOf(tracker), on = [], off = [];
    let conds = tracker.conditions || [], effects = tracker.effects || [], tr = tracker;
    const label = (key, value) => O.conditionLabel({ key, value });
    const want = {};
    for (const k of union(mine.conditions, theirs.conditions, base ? base.conditions : {})) {
      const t = theirs.conditions[k] || 0, m = mine.conditions[k] || 0, b = base ? base.conditions[k] || 0 : 0;
      want[k] = base ? (t !== b ? t : m) : t || m;
    }
    for (const k of Object.keys(want)) {
      const m = mine.conditions[k] || 0;
      if (want[k] === m) continue;
      if (!want[k]) { conds = O.removeCondition(conds, k); if (conds.some((c) => c.key === k)) conds = conds.filter((c) => c.key !== k); off.push(label(k, m)); }
      else if (m) { conds = O.setConditionValue(conds, k, want[k]); on.push(label(k, want[k])); }
      else { conds = O.addCondition(conds, k, want[k]); if (O.conditionLabel({ key: k, value: want[k] })) on.push(label(k, want[k])); }
    }
    // what a condition brought or took along here, where the GM Aid says otherwise
    for (const k of Object.keys(want)) if (!want[k] && conds.some((c) => c.key === k)) conds = conds.filter((c) => c.key !== k);
    // The GM Aid's rounds left, less what the exploration clock took here (until.ahead). more: it gave it more time, so its number counts.
    const take = (had, left, more) => {
      const ahead = more ? 0 : had.until.ahead || 0, now = left - ahead;
      if (now === had.until.left && !(more && had.until.ahead)) return;
      if (left && now <= 0) { effects = effects.filter((e) => e !== had); off.push(had.label); return; }
      effects = effects.map((e) => { if (e !== had) return e; const n = timed(e, now); if (more && n.until.ahead) { n.until = Object.assign({}, n.until); delete n.until.ahead; } return n; });
    };
    for (const g of union(theirs.effects, base ? base.effects : {})) {
      const t = theirs.effects[g], at = effects.findIndex((e) => e.id === g), had = at >= 0 ? effects[at] : null;
      const changed = base ? sigAt(theirs, g) !== sigAt(base, g) : !!t;
      if (changed) {
        if (sigAt(theirs, g) === sigAt(mine, g)) { if (t && had && had.until) take(had, t.left); continue; }
        if (!t) { if (had) { effects = effects.filter((e) => e !== had); off.push(had.label); } continue; }
        const e = unpack(t.records);
        if (had && had.until && e.until && had.until.ahead && e.until.left > had.until.ahead) Object.assign(e.until, { left: e.until.left - had.until.ahead, ahead: had.until.ahead });
        if (had && had.until && e.until && !t.records[0].len) e.until.length = Math.max(had.until.length, e.until.length);
        on.push(e.label);
        effects = had ? effects.map((x) => (x === had ? e : x)) : effects.filter((x) => !e.key || x.key !== e.key).concat(e);
      } else if (t && had && had.until && base && base.effects[g] && t.left !== base.effects[g].left) take(had, t.left, t.left > base.effects[g].left);
    }
    const shield = theirs.shield !== null && (!base || theirs.shield !== base.shield) ? theirs.shield : mine.shield;
    const lowered = !!(opts && opts.notMyTurn && base && !(tracker.turn && tracker.turn.ended) && (base.conditions.frightened || 0) - (theirs.conditions.frightened || 0) === 1);
    if (conds !== (tracker.conditions || []) || effects !== (tracker.effects || []) || shield !== mine.shield || lowered) {
      tr = Object.assign({}, tracker, { conditions: conds, effects });
      if (shield !== mine.shield) { tr.states = Object.assign({}, tr.states, { shieldRaised: shield }); (shield ? on : off).push('Shield raised'); }
      if (lowered) tr.turn = Object.assign({}, tr.turn, { frightDone: true });
    }
    return { tracker: tr, on, off };
  }
  const timed = (e, left) => (left ? Object.assign({}, e, { until: Object.assign({}, e.until, { left }) }) : e);

  /** What the GM Aid has to be told so that its side (theirs) is as mine: { conditions, put, drop, shield?, gear? }, or null.
   * gear: { mine, theirs }, the item bonuses in the sheet's numbers (PS.gear). */
  function diff(theirs, tracker, gear) {
    const mine = stateOf(tracker), out = { conditions: [], put: [], drop: [] };
    for (const k of union(mine.conditions, theirs.conditions)) if ((mine.conditions[k] || 0) !== (theirs.conditions[k] || 0)) out.conditions.push({ key: k, value: mine.conditions[k] || 0 });
    out.conditions.sort((a, b) => a.value - b.value);          // taken off first, so what they brought is gone before the rest goes on
    for (const g of union(mine.effects, theirs.effects)) {
      if (sigAt(mine, g) === sigAt(theirs, g)) continue;
      if (mine.effects[g]) out.put.push(...mine.effects[g].records); else out.drop.push(g);
    }
    if (theirs.shield !== null && mine.shield !== theirs.shield) out.shield = mine.shield;
    if (gear && gear.mine && JSON.stringify(gear.mine) !== JSON.stringify(gear.theirs || {})) out.gear = gear.mine;
    return out.conditions.length || out.put.length || out.drop.length || 'shield' in out || out.gear ? out : null;
  }
  /** What changes here that the GM Aid should hear of, as text to watch (rounds left don't count). */
  function signature(tracker) {
    const s = stateOf(tracker);
    return JSON.stringify([Object.entries(s.conditions).sort(), Object.keys(s.effects).sort().map((g) => s.effects[g].sig), s.shield]);
  }
  /** An effect's records to give to allies: not switched on, whatever it is here. */
  function gift(effect) { const e = Object.assign({}, effect); delete e.armed; delete e.gm; delete e.by; delete e.byName; return pack(e); }

  /** The tracker once these changes (diff's) are sent. An effect the GM Aid gets for the first time goes with the time it has left
   * now, so nothing the clock took before counts against it. */
  function sent(base, d, tracker) {
    const fresh = new Set(d.put.map(PS.groupOf).filter((g) => !(base && base.effects[g])));
    if (!(tracker.effects || []).some((e) => fresh.has(e.id) && e.until && e.until.ahead)) return tracker;
    return Object.assign({}, tracker, { effects: tracker.effects.map((e) => { if (!fresh.has(e.id) || !e.until) return e; const until = Object.assign({}, e.until); delete until.ahead; return Object.assign({}, e, { until }); }) });
  }

  return { sent, pack, unpack, stateOf, theirState, merge, diff, signature, gift };
});
