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
 * EXPLORE (metadata on a linked PC's token, bridge 20 and later): { v, clock: { id, at, total, ran } or null, init }
 *   The party's exploration clock, which the GM advances. at: every minute it ever counted (less what was wound back), total:
 *   since it was last started over, ran: of those in at, the minutes the GM Aid also ran the PCs' effects down by. id: another
 *   campaign's clock has another. init: the GM takes initiative from players.
 * DOING (broadcast): { id, tokenId, key, kind: 'doing', ongoing: [text], did: [{ what, min }], plan: [{ what, min }], open, ahead, from }
 *   what a player's PC does: while travelling, with the time given, and still to do; open: minutes not used yet, ahead: minutes
 *   used before the GM gave them. Or { ..., kind: 'init', total, skill }: the initiative they rolled.
 * SHOP (metadata on one linked PC's token, whichever comes first: every player's page reads it off that; bridge 26 and later):
 *   { v, id, name, items: [{ id, name, level, cp, left, group, for, page }] } while the GM has a shop open. cp: the price in
 *   copper, the shop's own percentage counted (null: no price); left: how many there are (null: as many as anybody wants);
 *   for: a class it suits; page: its page on the Archives of Nethys as 'Equipment 2309', never a link.
 *   more: [{ id, name, items }]: the other shops open at the same time (bridge 28; a Bone Ledger from before sees the first).
 * BUY (broadcast): { id, tokenId, key, shop, item, n, cp, from }: a player buys n of an item at cp each. The GM Aid keeps
 *   the stock, so it says yes or no before the player's page takes the coins.
 * LOOT (metadata on the same token as SHOP, bridge 28 and later): { v, boxes: [{ id, name, each, slots, finds, rolled }] }, the
 *   loot containers the players can roll for. slots, the first is slot 1: 0 (empty), 1 (something the GM hasn't shown: players'
 *   browsers can read all of this, so its name never leaves the GM Aid) or { name, level, cp, group, for, page }. each: how many
 *   rolls a PC has there (null: any number); rolled: [{ key, n }], the ones used. finds: [{ id, key, slot, dice, total }], what a
 *   PC rolled and hasn't taken or left yet.
 * LOOTING (broadcast): { id, tokenId, key, kind, from } and, by kind: 'roll' { box, dice: '3d4', total }: the slot rolled;
 *   'take' or 'leave' { box, find: the roll's id }; 'got' { gifts: [id] }: those are in the player's gear.
 * GIFTS (metadata on a PC's own token, bridge 28 and later): { v, items: [{ id, from (the container), name, level, cp, page }] },
 *   what the PC took or the GM gave them. It stays until their Bone Ledger says 'got', so nothing is lost while it is closed.
 * All are answered on the GM Aid's damage-result channel. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EPcSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PC = 'com.pf2e-gm-aid/pc', CHANGE = 'com.pf2e-gm-aid/pc-change', ALLY = 'com.pf2e-gm-aid/ally';
  const EXPLORE = 'com.pf2e-gm-aid/explore', DOING = 'com.pf2e-gm-aid/doing', MAX_MINUTES = 1e7;
  const SHOP = 'com.pf2e-gm-aid/shop', BUY = 'com.pf2e-gm-aid/buy', MAX_ITEMS = 100, MAX_COPPER = 1e9, PAGE_RE = /^[A-Z][A-Za-z]{2,24} [1-9]\d{0,6}$/;
  const LOOT = 'com.pf2e-gm-aid/loot', LOOTING = 'com.pf2e-gm-aid/looting', GIFTS = 'com.pf2e-gm-aid/gifts', MAX_OPEN = 20, MAX_GIFTS = 40, DICE_RE = /^\d{1,2}d\d{1,3}(?:\+\d{1,2}d\d{1,3}){0,9}$/;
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

  /** The party clock and what goes with it, as on a PC's token, checked; null when there is none. */
  function exploreState(d) {
    if (!isObj(d) || (d.v !== undefined && d.v !== V)) return null;
    const c = d.clock, min = (n) => whole(n, 0, MAX_MINUTES);
    const clock = isObj(c) && ID_RE.test(String(c.id)) && min(c.at) && min(c.total) && min(c.ran) ? { id: String(c.id), at: c.at, total: c.total, ran: c.ran } : null;
    return clock || d.init === true ? { v: V, clock, init: d.init === true } : null;
  }

  /** What a player's PC is doing, or the initiative they rolled, checked, or null. */
  function doingRequest(d) {
    if (!isObj(d) || !ID_RE.test(String(d.id)) || !TOKEN_RE.test(String(d.tokenId)) || !KEY_RE.test(String(d.key)) || !String(d.key).startsWith('pc:')) return null;
    const out = { id: String(d.id), tokenId: String(d.tokenId), key: String(d.key), kind: d.kind, from: text(d.from, 60), player: text(d.player, 60) };
    if (d.kind === 'init') return whole(d.total, -20, 200) ? Object.assign(out, { total: d.total, skill: text(d.skill, 40) }) : null;
    if (d.kind !== 'doing') return null;
    const line = (x) => (isObj(x) && text(x.what, 80) && whole(x.min, 0, 1440) ? { what: text(x.what, 80), min: x.min } : null), n = (v) => (whole(v, 0, MAX_MINUTES) ? v : 0);
    return Object.assign(out, { ongoing: listOf(d.ongoing, 4, (x) => (typeof x === 'string' ? text(x, 40) : '')), did: listOf(d.did, 12, line), plan: listOf(d.plan, 12, line), open: n(d.open), ahead: n(d.ahead) });
  }

  /** What an item is, of the fields a shop and a loot container share; null when it isn't one. id and left are a shop's own. */
  function wareOf(x, own) {
    if (!isObj(x) || !text(x.name, 80)) return null;
    const out = Object.assign({}, own, { name: text(x.name, 80), level: whole(x.level, 0, 30) ? x.level : null, cp: whole(x.cp, 0, MAX_COPPER) ? x.cp : null });
    for (const k of ['group', 'for']) { const s = text(x[k], 40); if (s) out[k] = s; }
    if (PAGE_RE.test(String(x.page))) out.page = String(x.page);
    return out;
  }
  /** One open shop, checked; null when it isn't one (or has nothing in it). */
  function shopState(d) {
    if (!isObj(d) || (d.v !== undefined && d.v !== V) || !ID_RE.test(String(d.id))) return null;
    const items = listOf(d.items, MAX_ITEMS, (x) => {
      const w = isObj(x) && ID_RE.test(String(x.id)) ? wareOf(x, { id: String(x.id) }) : null;
      return w && Object.assign(w, { left: whole(x.left, 0, 999) ? x.left : null });
    });
    return items.length ? { v: V, id: String(d.id), name: text(d.name, 60) || 'Shop', items } : null;
  }
  /** Every open shop, as on a token: the first with the others in `more`; null when there is none. */
  function shopsState(d) {
    const first = shopState(d), more = first ? listOf(d.more, MAX_OPEN, shopState).map((s) => ({ id: s.id, name: s.name, items: s.items })) : [];
    return first && more.length ? Object.assign(first, { more }) : first;
  }

  /** The loot containers on show, as on a token, checked; null when there is none. */
  function lootState(d) {
    if (!isObj(d) || (d.v !== undefined && d.v !== V)) return null;
    const boxes = listOf(d.boxes, MAX_OPEN, (b) => {
      if (!isObj(b) || !ID_RE.test(String(b.id)) || !Array.isArray(b.slots) || !b.slots.length) return null;
      const slots = b.slots.slice(0, MAX_ITEMS).map((x) => (x === 0 ? 0 : wareOf(x) || 1)), pc = (x) => isObj(x) && KEY_RE.test(String(x.key)) && String(x.key).startsWith('pc:');
      return { id: String(b.id), name: text(b.name, 60) || 'Loot', each: whole(b.each, 0, 99) ? b.each : null, slots,
        finds: listOf(b.finds, 40, (f) => (pc(f) && ID_RE.test(String(f.id)) && whole(f.slot, 1, slots.length) ? { id: String(f.id), key: f.key, slot: f.slot, dice: DICE_RE.test(String(f.dice)) ? f.dice : '', total: whole(f.total, 1, 9999) ? f.total : f.slot } : null)),
        rolled: listOf(b.rolled, 40, (r) => (pc(r) && whole(r.n, 1, 9999) ? { key: r.key, n: r.n } : null)) };
    });
    return boxes.length ? { v: V, boxes } : null;
  }
  /** What waits for a PC's Bone Ledger to put it in their gear, as on their token, checked; null when nothing does. */
  function giftsState(d) {
    if (!isObj(d) || (d.v !== undefined && d.v !== V)) return null;
    const items = listOf(d.items, MAX_GIFTS, (x) => (isObj(x) && ID_RE.test(String(x.id)) ? wareOf(x, { id: String(x.id), from: text(x.from, 60) }) : null));
    return items.length ? { v: V, items } : null;
  }
  /** What a player does with a loot container, or the gifts their page has put away, checked, or null. */
  function lootRequest(d) {
    if (!isObj(d) || !ID_RE.test(String(d.id)) || !TOKEN_RE.test(String(d.tokenId)) || !KEY_RE.test(String(d.key)) || !String(d.key).startsWith('pc:')) return null;
    const out = { id: String(d.id), tokenId: String(d.tokenId), key: String(d.key), kind: d.kind, from: text(d.from, 60), player: text(d.player, 60) };
    if (d.kind === 'got') { const gifts = listOf(d.gifts, MAX_GIFTS, (x) => (ID_RE.test(String(x)) ? String(x) : null)); return gifts.length ? Object.assign(out, { gifts }) : null; }
    if (typeof d.box !== 'string' || !ID_RE.test(d.box)) return null;
    out.box = d.box;
    if (d.kind === 'roll') return DICE_RE.test(String(d.dice)) && whole(d.total, 1, 9999) ? Object.assign(out, { dice: d.dice, total: d.total }) : null;
    return ['take', 'leave'].includes(d.kind) && typeof d.find === 'string' && ID_RE.test(d.find) ? Object.assign(out, { find: d.find }) : null;
  }

  /** What a player wants to buy, checked, or null. */
  function buyRequest(d) {
    if (!isObj(d) || !ID_RE.test(String(d.id)) || !TOKEN_RE.test(String(d.tokenId)) || !KEY_RE.test(String(d.key)) || !String(d.key).startsWith('pc:')) return null;
    if (typeof d.shop !== 'string' || !ID_RE.test(d.shop) || typeof d.item !== 'string' || !ID_RE.test(d.item) || !whole(d.n, 1, 999) || !whole(d.cp, 0, MAX_COPPER)) return null;
    return { id: String(d.id), tokenId: String(d.tokenId), key: String(d.key), shop: d.shop, item: d.item, n: d.n, cp: d.cp, from: text(d.from, 60), player: text(d.player, 60) };
  }

  return { SHOP, BUY, shopState, shopsState, buyRequest, LOOT, LOOTING, GIFTS, lootState, giftsState, lootRequest, EXPLORE, DOING, exploreState, doingRequest, PC, CHANGE, ALLY, V, record, records, groupOf, conditions, gear, pcState, changeRequest, allyRequest };
});
