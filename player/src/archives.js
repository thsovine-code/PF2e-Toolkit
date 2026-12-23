/* Bone Ledger player: links to the Archives of Nethys. No screen in it, and it never contacts the site. Works in Node (require) and in
 * the browser (window.BLArchives).
 *
 * A pasted link is somebody else's text: only the Archives' own address counts, and only the kind of page and its number are read from it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLArchives = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SITE = 'https://2e.aonprd.com/';
  /* The pages items are on. Each has its own numbers: Weapons 8 and Armor 8 are different things. */
  const PAGES = ['Equipment', 'Weapons', 'Armor', 'Shields'];

  /**
   * What a text typed or pasted in the search is: null when it is no link (an ordinary search), { page, id } for an item's page on the
   * Archives, or { error } in words for any other link.
   */
  function read(text) {
    const s = String(text || '').trim();
    if (!s || /\s/.test(s) || !/^(?:[a-z][a-z0-9+.-]*:\/\/|www\.|[a-z0-9.-]*aonprd\.com(?:[/:?#]|$))/i.test(s)) return null;
    let u;
    try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : 'https://' + s); } catch (e) { return { error: 'That link can\'t be read.' }; }
    const host = u.hostname.toLowerCase();
    if (host === 'aonprd.com' || host === 'www.aonprd.com' || host === 'legacy.aonprd.com') return { error: 'That link is for Pathfinder\'s first edition. Item links here start with 2e.aonprd.com.' };
    if (!/^https?:$/.test(u.protocol) || host !== '2e.aonprd.com' || u.port || u.username || u.password) return { error: 'That isn\'t an Archives of Nethys link. Item links start with 2e.aonprd.com.' };
    const name = (/^\/([a-z]+)\.aspx$/i.exec(u.pathname) || [])[1] || '', page = PAGES.find((p) => p.toLowerCase() === name.toLowerCase());
    if (!page) return { error: 'That Archives page isn\'t an item\'s.' };
    const ids = [...u.searchParams].filter(([k]) => k.toLowerCase() === 'id').map(([, v]) => v);
    if (!ids.length) return { error: 'That link is for a list of items. Open the item itself on the Archives and copy its link.' };
    if (ids.length > 1 || !/^[1-9]\d{0,6}$/.test(ids[0])) return { error: 'That link has no item number the app can read.' };
    return { page, id: Number(ids[0]) };
  }

  /** The Archives' search for a name. */
  const searchUrl = (name) => SITE + 'Search.aspx?q=' + encodeURIComponent(String(name || '').trim());

  return { PAGES, read, searchUrl };
});
