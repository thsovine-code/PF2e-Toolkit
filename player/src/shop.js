/* Bone Ledger player: the shops and loot containers the GM opened in the GM Aid (pc-sync.js SHOP, LOOT), and which of the app's items each
 * thing in them is. No screen in it. Works in Node (require) and in the browser (window.BLShop).
 *
 * A shop is a list somebody pasted: it gives each item a name, a level, a price and maybe its page on the Archives of Nethys. The name counts
 * first, since a page often has several grades of an item. One the app doesn't know can still be bought: it is its name in your gear. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./character'), require('./archives'), require('./gear'), require('../../shared/src/spells'));
  else root.BLShop = factory(root.BLCharacter, root.BLArchives, root.BLGear, root.PF2ESpells);
})(typeof self !== 'undefined' ? self : this, function (C, AR, G, SP) {
  /** The one item a page of the Archives has at this level (and, among several, this price); null when that isn't one. */
  function onPage(x, gear, pages) {
    const m = /^(\S+) (\d+)$/.exec(x.page || ''), f = m && pages ? AR.find(pages, gear, { page: m[1], id: Number(m[2]) }) : null;
    let rows = f ? f.rows.filter((r) => x.level === null || (r.level || 0) === x.level) : [];
    if (rows.length > 1) rows = rows.filter((r) => (G.priceOf(r) || {}).cp === x.cp);
    return rows.length === 1 ? rows[0] : null;
  }
  /**
   * What each thing in the shop is: { item id: { name (what it is called in your gear), rec (its record, or null), per (how many come for its
   * price: 10 arrows), spell?, rank? } }. A scroll or wand is named for the spell in it, with the rank when that is above the spell's own.
   * pages: archives.json, or null while it isn't here.
   */
  function resolve(items, libs, pages) {
    const find = C.itemFinder(libs), out = {};
    for (const x of items) {
      const s = find.spellItem(x.name, x.level);
      if (s) { out[x.id] = Object.assign({ per: 1 }, s); continue; }
      const own = find.exact(x.name), page = own ? null : onPage(x, libs.gear, pages), near = own ? null : find.near(x.name), rec = own || page || near;
      // the shop's own name says more when both ways lead to the same item: "Charm of Resistance (Cold)" is a Charm of Resistance
      out[x.id] = { name: own || !page || page === near ? x.name : page.name, rec, per: (rec && G.priceOf(rec) || {}).per || 1 };
    }
    return out;
  }
  /** Buys n of it at cp each: { tracker, key } or { error }. is: resolve's; the wand's spell is put in it by the caller. */
  function buy(tracker, ch, is, n, cp) { return G.buy(tracker, ch, Object.assign({}, is.rec, { name: is.name }), n * is.per, n * cp); }
  /** The item for free, from a loot container or the GM: { tracker, key } or { error }. Coins ("50 gp") go in with your coins. */
  function take(tracker, ch, is) {
    if (!ch || !ch.gear) return { error: 'this character has no gear list.' };
    const cp = coinsIn(is.name);
    if (!cp) { const r = G.add(tracker, ch, Object.assign({}, is.rec, { name: is.name }), is.per); return r.key ? r : { error: 'you have as many of it as the list can hold.' }; }
    let tr = tracker, left = cp;
    for (const [k, n] of [['gp', 100], ['sp', 10], ['cp', 1]]) { const more = Math.floor(left / n); left -= more * n; if (more) tr = G.setCoin(tr, ch, k, (G.view(ch, tr).coins[k] || 0) + more); }
    return { tracker: tr, key: null };
  }
  /** What a name that is only money is worth, in copper; 0 for an item. */
  const coinsIn = (name) => (/[a-z]/i.test(name) && G.readMoney(name)) || 0;

  /* ---------- Rolling for loot ---------- */
  const DICE = [4, 6, 8, 10, 12, 20, 100], MOST_DICE = 20;
  /** The dice picked, { sides: count }: { text ('3d4+1d6', '' for none), lo, hi }. */
  function diceOf(picked) {
    const own = DICE.filter((d) => (picked || {})[d] > 0), sum = (fn) => own.reduce((n, d) => n + fn(d), 0);
    return { text: own.map((d) => picked[d] + 'd' + d).join('+'), lo: sum((d) => picked[d]), hi: sum((d) => picked[d] * d) };
  }
  /** A die more or fewer: a new { sides: count }. */
  function addDie(picked, d, by) {
    const out = Object.assign({}, picked), n = (out[d] || 0) + by;
    if (n > MOST_DICE || !DICE.includes(d)) return out;
    if (n > 0) out[d] = n; else delete out[d];
    return out;
  }
  /**
   * A loot container for its player (key: their PC's, 'pc:...', or null): { cells: [{ n, full, x (what is there, when it is known), hit (these dice can
   * reach it) }], full, dice (diceOf's), hits: how many of the slots they can reach have something, find: what they rolled and haven't taken or left
   * ({ id, slot, total, dice, x }), left: rolls they have (null: any number), rolled }.
   */
  function lootView(box, key, picked) {
    const dice = diceOf(picked), f = key ? box.finds.find((y) => y.key === key) : null, rolled = (box.rolled.find((r) => r.key === key) || { n: 0 }).n;
    const cells = box.slots.map((s, i) => ({ n: i + 1, full: s !== 0, x: s && s !== 1 ? s : null, hit: !!dice.text && i + 1 >= dice.lo && i + 1 <= dice.hi }));
    return { cells, full: cells.filter((c) => c.full).length, dice, hits: cells.filter((c) => c.hit && c.full).length, find: f ? Object.assign({ x: cells[f.slot - 1].x }, f) : null, left: box.each === null ? null : Math.max(0, box.each - rolled), rolled };
  }

  /** Its page on the Archives, from the page the shop says; '' when it says none. The site is always the Archives' own. */
  function urlOf(x) { const m = /^([A-Za-z]+) (\d+)$/.exec(x.page || ''); return m ? 'https://2e.aonprd.com/' + m[1] + '.aspx?ID=' + m[2] : ''; }

  /** What the spell in a scroll or wand says, with its numbers for that rank. */
  const spellText = (is) => SP.atRank(is.spell.text, is.rank);

  return { resolve, buy, take, coinsIn, DICE, diceOf, addDie, lootView, urlOf, spellText };
});
