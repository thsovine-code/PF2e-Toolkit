/* What the PF2e GM Aid and players' Bone Ledgers tell each other about a PC, through Owlbear: its conditions, effects and
 * raised shield, healing, and effects given to allies. Only the shape of the messages, and the checks each end makes on
 * them (anyone in a room can broadcast). Works in Node (require) and in the browser (window.PF2EPcSync).
 * The GM Aid has the same file as obr-bridge/pc-sync.js: keep the two the same.
 *
 * PC (metadata on a linked PC's token, written by the GM Aid's bridge, 19 and later):
 *   { v, sync, counts, shield, conditions: [{ key, value }], effects: [record], gear, ack: [request ids], ally }
 *   sync: the GM lets the player's Bone Ledger change them. counts: the GM Aid is counting this PC's rounds (it is in the
 *   live encounter). gear: the item bonuses already in the PC's numbers, as their Bone Ledger said. ack: the last changes
 *   that are in here. shield: null when the GM Aid has no shield bonus for that PC. ally: 'ask' or 'auto' when the GM takes healing and effects from players for them.
 *   Players' browsers can read all of it, so the GM Aid leaves out the effects its GM marked "GM only".
 * record: one modifier, as the GM Aid keeps effects: { id, label, type, value, targets, rounds? } and, for one that came
 *   from a Bone Ledger, what that needs to put it back together:
 *   group (records of one effect share it), key, source, note, at: 'end' (rounds run down as turns end, not start), len (the
 *   whole duration in rounds), day, enc (lasts until then), once, when, armed (once and when count only while armed),
 *   by and byName (the PC who cast it: its rounds run down on their turns).
 * CHANGE (broadcast): { id, tokenId, key, conditions: [{ key, value }] (0: off), put: [record], drop: [group], shield?, gear?, from }
 * ALLY (broadcast): { id, by, kind: 'heal' | 'effect' | 'end', targets: [{ tokenId, key }], amount | put | group, title, from }
 * Both are answered on the GM Aid's damage-result channel. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EPcSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PC = 'com.pf2e-gm-aid/pc', CHANGE = 'com.pf2e-gm-aid/pc-change', ALLY = 'com.pf2e-gm-aid/ally';
  const V = 1, MAX_RECORDS = 60, MAX_CONDITIONS = 30, MAX_TARGETS = 12, MAX_ROUNDS = 24 * 600;
  const ID_RE = /^[\w-]{1,64}$/, REC_RE = /^[\w:.-]{1,80}$/, KEY_RE = /^(c|pc):[\w-]{1,64}$/, TOKEN_RE = /^[\w-]{1,80}$/;
  const COND_RE = /^[a-z][a-z-]{0,39}$/, TARGET_RE = /^(skill:)?[a-z][a-z0-9' -]{0,50}$/;
  const TYPES = ['status', 'circumstance', 'item', 'untyped'];
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const text = (v, n) => String(v === null || v === undefined ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n).trim();
  const whole = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const listOf = (v, max, fn) => (Array.isArray(v) ? v : []).slice(0, max).map(fn).filter(Boolean);

  /** One effect record, checked, with only the fields above; null when it isn't one. */
  function record(r) {
    if (!isObj(r) || !REC_RE.test(String(r.id)) || !TYPES.includes(r.type) || !whole(r.value, -30, 30) || r.value === 0) return null;
    const targets = listOf(r.targets, 40, (t) => (TARGET_RE.test(String(t)) ? String(t) : null));
    if (!targets.length) return null;
    const out = { id: String(r.id), label: text(r.label, 80) || 'Effect', type: r.type, value: r.value, targets };
    if (whole(r.rounds, 1, MAX_ROUNDS)) out.rounds = r.rounds;
    if (r.group !== undefined && REC_RE.test(String(r.group))) out.group = String(r.group);
    if (r.key !== undefined && COND_RE.test(String(r.key))) out.key = String(r.key);
    for (const [k, n] of [['source', 80], ['note', 240], ['when', 100], ['byName', 60]]) { const s = text(r[k], n); if (s) out[k] = s; }
    if (r.at === 'end') out.at = 'end';
    if (whole(r.len, 1, MAX_ROUNDS)) out.len = r.len;
    for (const k of ['day', 'enc', 'once', 'armed']) if (r[k] === true) out[k] = true;
    if (typeof r.by === 'string' && r.by.startsWith('pc:') && KEY_RE.test(r.by)) out.by = r.by;
    return out;
  }
  const records = (v) => listOf(v, MAX_RECORDS, record);
  const groupOf = (r) => r.group || r.id;
  /** Conditions as { key, value }; one without a value has 1. zero: 0 is allowed (take it off). */
  const conditions = (v, zero) => listOf(v, MAX_CONDITIONS, (c) => {
    if (!isObj(c) || !COND_RE.test(String(c.key))) return null;
    const n = c.value === null || c.value === undefined ? 1 : c.value;
    return whole(n, zero ? 0 : 1, 20) ? { key: String(c.key), value: n } : null;
  });

  /** The item bonuses gear already gives: { ac, fortitude, ..., skills: { athletics }, strikes: { id } }, only the ones
   * above 0 and always in the same order, so two can be compared as text. Null when it isn't an object. */
  function gear(g) {
    if (!isObj(g)) return null;
    const out = {}, up = (n) => whole(n, 1, 20);
    for (const k of ['ac', 'fortitude', 'reflex', 'will', 'perception']) if (up(g[k])) out[k] = g[k];
    for (const k of ['skills', 'strikes']) {
      if (!isObj(g[k])) continue;
      const own = Object.keys(g[k]).filter((x) => x.length <= 80 && up(g[k][x])).sort().slice(0, 60);
      if (own.length) { out[k] = {}; for (const x of own) out[k][x] = g[k][x]; }
    }
    return out;
  }

  /** A PC's state for its token, or as read off one: every field checked. Null when there is none. */
  function pcState(d) {
    if (!isObj(d) || (d.v !== undefined && d.v !== V)) return null;
    const out = { v: V, sync: d.sync === true, counts: d.counts === true, ally: ['ask', 'auto'].includes(d.ally) ? d.ally : null };
    if (!out.sync) return out;
    return Object.assign(out, { shield: typeof d.shield === 'boolean' ? d.shield : null, conditions: conditions(d.conditions), effects: records(d.effects), gear: gear(d.gear), ack: listOf(d.ack, 8, (x) => (ID_RE.test(String(x)) ? String(x) : null)) });
  }

  /** A player's change to their own PC, checked, or null (also when it changes nothing). */
  function changeRequest(d) {
    if (!isObj(d) || !ID_RE.test(String(d.id)) || !TOKEN_RE.test(String(d.tokenId)) || !KEY_RE.test(String(d.key)) || !String(d.key).startsWith('pc:')) return null;
    const out = { id: String(d.id), tokenId: String(d.tokenId), key: String(d.key), conditions: conditions(d.conditions, true), put: records(d.put),
      drop: listOf(d.drop, MAX_RECORDS, (x) => (REC_RE.test(String(x)) ? String(x) : null)), from: text(d.from, 60), player: text(d.player, 60) };
    if (typeof d.shield === 'boolean') out.shield = d.shield;
    const g = gear(d.gear);
    if (g) out.gear = g;
    return out.conditions.length || out.put.length || out.drop.length || 'shield' in out || g ? out : null;
  }

  /** Healing or an effect for allies, or the end of an effect given to them, checked, or null. */
  function allyRequest(d) {
    if (!isObj(d) || !ID_RE.test(String(d.id)) || !KEY_RE.test(String(d.by)) || !String(d.by).startsWith('pc:')) return null;
    const out = { id: String(d.id), by: String(d.by), kind: d.kind, targets: listOf(d.targets, MAX_TARGETS, (t) => (isObj(t) && TOKEN_RE.test(String(t.tokenId)) && KEY_RE.test(String(t.key)) ? { tokenId: String(t.tokenId), key: String(t.key) } : null)),
      title: text(d.title, 80), from: text(d.from, 60), player: text(d.player, 60) };
    if (d.kind === 'end') return REC_RE.test(String(d.group)) ? Object.assign(out, { group: String(d.group) }) : null;
    if (!out.targets.length) return null;
    if (d.kind === 'heal') return whole(d.amount, 1, 9999) ? Object.assign(out, { amount: d.amount }) : null;
    if (d.kind !== 'effect') return null;
    out.put = records(d.put);
    return out.put.length ? out : null;
  }

  return { PC, CHANGE, ALLY, V, record, records, groupOf, conditions, gear, pcState, changeRequest, allyRequest };
});
