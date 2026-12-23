/* Bone Ledger player: the shop the GM opened in the GM Aid (pc-sync.js SHOP), and which of the app's items each thing in it is. No screen in
 * it. Works in Node (require) and in the browser (window.BLShop).
 *
 * The shop is a list somebody pasted: it gives each item a name, a level, a price and maybe its page on the Archives of Nethys. The name counts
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
  /** Its page on the Archives, from the page the shop says; '' when it says none. The site is always the Archives' own. */
  function urlOf(x) { const m = /^([A-Za-z]+) (\d+)$/.exec(x.page || ''); return m ? 'https://2e.aonprd.com/' + m[1] + '.aspx?ID=' + m[2] : ''; }

  /** What the spell in a scroll or wand says, with its numbers for that rank. */
  const spellText = (is) => SP.atRank(is.spell.text, is.rank);

  return { resolve, buy, urlOf, spellText };
});
