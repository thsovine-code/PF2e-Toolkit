/* Bone Ledger player: spells cast from staves and wands. No screen in it. Works in Node (require) and in the browser (window.BLStaves).
 *
 * The rules (GM Core): a staff is prepared at daily preparations and gets as many charges as your highest rank of spell slot. A spell from it costs
 * charges equal to its rank; a spontaneous caster may pay 1 charge and a slot of that rank instead. A wand is cast once a day, and once more by
 * overcharging it: a DC 10 flat check then breaks it (success) or destroys it (failure).
 *
 * What is spent today is in the shared spell state (tracker.spells), under 'staff:<item key>' and 'wand:<item key>', so a night's rest brings it back.
 * tracker.staff = { key, slot }: the staff prepared (the first one carried until one is picked), and whether to pay with a slot.
 * tracker.wands = { item key: { spell, rank, broken?, over? } }: the spell in it, which the item list can't know. over: a flat check is owed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/spells.js'), require('../../shared/src/spell-use.js'), require('./gear.js'));
  else root.BLStaves = factory(root.PF2ESpells, root.PF2ESpellUse, root.BLGear);
})(typeof self !== 'undefined' ? self : this, function (SP, SU, G) {
  const LINE = /^\W*(cantrips?|(\d+)(?:st|nd|rd|th))\s+(.+)$/i;

  /** A staff's list from its text: [{ rank (0: cantrip), name }]. Names are separated by commas in some items and by nothing in others, so find(name),
   * which gives the spell or null, tells where one ends. A name it doesn't know is left out. */
  function readStaff(rec, find) {
    if (!rec || !/expend a number of charges/i.test(rec.text || '')) return [];
    const out = [], put = (rank, name) => { if (!out.some((x) => x.rank === rank && x.name === name)) out.push({ rank, name }); };
    for (const line of String(rec.text).split(/\n+/)) {
      const m = LINE.exec(line.trim());
      if (!m) continue;
      for (const part of m[3].split(/[,;]/)) {
        const w = part.replace(/\([^)]*\)/g, ' ').trim().split(/\s+/).filter(Boolean);
        for (let i = 0; i < w.length;) {
          let n = w.length;
          while (n > i && !find(w.slice(i, n).join(' '))) n--;
          if (n === i) { i++; continue; }
          put(m[2] ? Number(m[2]) : 0, find(w.slice(i, n).join(' ')).name);
          i = n;
        }
      }
    }
    return out;
  }
  const isWand = (i) => (i.traits || []).includes('wand');
  /** The rank in a wand's name ("Magic Wand (2nd-Rank Spell)", "Arboreal Wand (Rank 3)"), or null. */
  function wandRank(i) {
    const m = /(\d+)(?:st|nd|rd|th)[- ](?:rank|level)|\brank (\d+)/i.exec((i.of || '') + ' ' + i.name);
    return m ? Number(m[1] || m[2]) : null;
  }

  const slotKinds = (ch, kinds) => ((ch && ch.sheet && ch.sheet.spellcasting) || []).filter((en) => kinds.includes(SP.kindOf(en)));
  /** The casting a staff or wand goes by: the best DC among those with slots, else any. */
  function ownCasting(sheet) {
    const all = ((sheet && sheet.spellcasting) || []).filter((en) => Number.isFinite(en.dc)), slots = all.filter((en) => ['prepared', 'spontaneous'].includes(SP.kindOf(en)));
    return (slots.length ? slots : all).slice().sort((a, b) => b.dc - a.dc)[0] || null;
  }
  /** Your highest rank of spell slot; 0 for none. */
  const topSlot = (ch) => Math.max(0, ...slotKinds(ch, ['prepared', 'spontaneous']).flatMap((en) => (en.spells || []).filter((s) => !s.cantrip).map((s) => Number(s.rank) || 0).concat(Object.keys(en.slots || {}).filter((r) => Number(en.slots[r]) > 0).map(Number))));

  const itemsOf = (ch, t) => (ch && ch.gear ? G.itemsOf(ch, { gear: t.gear }).filter((i) => i.n > 0) : []);
  const useOf = (t, key, max) => { const s = SU.state(t.spells), m = s.max[key] === undefined ? max : s.max[key]; return { key, max: m, used: Math.min(m, s.used[key] || 0) }; };
  /** The staves carried: { list: [{ key, name, prepared }], pool: the prepared one's charges ({ key, kind: 'staff', max, used }) or null, spontaneous, slot }. */
  function staves(ch, t) {
    const own = new Set(((ch && ch.options) || []).filter((o) => o.staff).map((o) => o.staff.key)), list = itemsOf(ch, t).filter((i) => own.has(i.key)), said = t.staff || {};
    const on = list.find((i) => i.key === said.key) || list[0] || null, spontaneous = slotKinds(ch, ['spontaneous']).length > 0;
    return { list: list.map((i) => ({ key: i.key, name: i.name, prepared: i === on })), pool: on && Object.assign(useOf(t, 'staff:' + on.key, topSlot(ch)), { kind: 'staff' }), spontaneous, slot: spontaneous && !!said.slot };
  }
  /** The wands carried: [{ key, name, n, fixed (the rank its name gives), rank, spell, used, broken, over }]. rank is null when neither its name nor its spell tells. */
  function wands(ch, t) {
    return itemsOf(ch, t).filter(isWand).map((i) => { const w = (t.wands || {})[i.key] || {}; return { key: i.key, name: i.name, n: i.n, fixed: wandRank(i), rank: wandRank(i) || w.rank || null, spell: w.spell || '', used: SU.state(t.spells).used['wand:' + i.key] || 0, broken: !!w.broken, over: !!w.over }; });
  }
  function change(tracker, key, more) {
    const at = Object.assign({}, (tracker.wands || {})[key], more);
    for (const k of Object.keys(at)) if (!at[k]) delete at[k];
    const all = Object.assign({}, tracker.wands, { [key]: at });
    if (!Object.keys(at).length) delete all[key];
    return Object.assign({}, tracker, { wands: all });
  }
  /** The spell in a wand (null takes it out). */
  const setWand = (tracker, key, spell, rank) => change(tracker, key, { spell: spell || null, rank: spell ? rank : null });
  const mendWand = (tracker, key) => change(tracker, key, { broken: false });
  /** The overcharge's flat check: a 10 or more breaks the wand, anything less destroys it. Returns { tracker, broken }. */
  function overcharged(tracker, ch, key, natural) {
    if (natural >= 10) return { tracker: change(tracker, key, { over: false, broken: true }), broken: true };
    const i = itemsOf(ch, tracker).find((x) => x.key === key), last = !i || i.n <= 1;
    return { tracker: last ? setWand(change(tracker, key, { over: false, broken: false }), key, null) : change(tracker, key, { over: false }), broken: false };
  }
  /** Prepares a staff, with all its charges. slot stays as it was. */
  function prepare(tracker, key) {
    const s = SU.state(tracker.spells);
    delete s.used['staff:' + key];
    return Object.assign({}, tracker, { spells: s, staff: Object.assign({}, tracker.staff, { key }) });
  }
  const paySlot = (tracker, on) => Object.assign({}, tracker, { staff: Object.assign({}, tracker.staff, { slot: !!on }) });

  /** The slot a spontaneous caster would pay with: a pool of the spell's rank with one left, else null. */
  function slotFor(ch, t, rank) {
    const pools = SU.track((ch.sheet && ch.sheet.spellcasting) || [], t.spells || {}).filter((en) => SP.kindOf(en) === 'spontaneous').flatMap((en) => en.pools || []);
    return pools.find((p) => p.rank === rank && p.used < p.max) || null;
  }
  /**
   * Casting a card from its staff or wand: { reasons, checks, spell: { kind, left, max, rank, cost, slot }, spend: [[use, by]], over } or null for any other card.
   * t: { gear, held, dropped, spells, staff, wands }, a tracker or assess's ctx.
   */
  function casting(o, ch, t) {
    const from = o.staff || o.wand;
    if (!from || !ch) return null;
    const reasons = [], checks = [], i = itemsOf(ch, t).find((x) => x.key === from.key), word = o.staff ? 'staff' : 'wand', rank = Number(o.spell.rank);
    if (!i) return { reasons: ['You have no such ' + word + ' left (Gear).'], checks, spell: null, spend: [] };
    if (!(t.held || []).some((h) => h.id === G.idOf(i))) reasons.push((t.dropped || []).includes(G.idOf(i)) ? 'The ' + word + ' is on the ground: pick it up first.' : 'The ' + word + ' isn\'t in hand: draw it first.');
    if (o.staff) {
      const s = staves(ch, t), mine = s.list.find((x) => x.key === from.key);
      if (!mine || !mine.prepared) return { reasons: reasons.concat('Not the staff you prepared today.'), checks, spell: null, spend: [] };
      if (o.spell.cantrip) return { reasons, checks, spell: null, spend: [] };
      const left = s.pool.max - s.pool.used, pool = s.slot ? slotFor(ch, t, rank) : null, cost = s.slot ? 1 : rank;
      if (s.slot && !pool) reasons.push('No rank ' + rank + ' slot left to pay with.');
      if (left < cost) reasons.push('Needs ' + cost + ' charge' + (cost === 1 ? '' : 's') + '; ' + left + ' left.');
      return { reasons, checks, spell: { kind: 'staff', left, max: s.pool.max, rank, cost, slot: s.slot }, spend: left < cost || (s.slot && !pool) ? [] : [[s.pool, cost]].concat(pool ? [[pool, 1]] : []) };
    }
    const w = wands(ch, t).find((x) => x.key === from.key), use = { key: 'wand:' + from.key, max: w.n + 1, used: w.used }, over = w.used === w.n;
    if (w.broken) reasons.push('The wand is broken: repair it first.');
    else if (w.used > w.n) reasons.push('Overcharged today already: once more destroys it, and nothing is cast.');
    else if (over) checks.push('Cast today already. Again is an overcharge: a DC 10 flat check breaks the wand, or destroys it.');
    return { reasons, checks, spell: { kind: 'wand', left: Math.max(0, w.n - w.used), max: w.n, rank }, spend: w.broken || w.used > w.n ? [] : [[use, 1]], over };
  }
  /** Spends it, on a tracker that may be changed (options.js use). */
  function spend(tr, o, ch) {
    const c = casting(o, ch, tr);
    if (!c || !c.spend.length) return tr;
    for (const [use, by] of c.spend) tr.spells = SU.spend(tr.spells, use, by);
    if (c.over) tr.wands = change(tr, o.wand.key, { over: true }).wands;
    return tr;
  }

  return { readStaff, isWand, wandRank, ownCasting, topSlot, staves, wands, setWand, mendWand, overcharged, prepare, paySlot, casting, spend };
});
