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

  /**
   * What a link read above leads to: { rows, side, says }, or null when the list has nothing for it. list: archives.json (import-archives.js);
   * gear: our items. rows are their records, lowest level first. side: 'old' or 'new' when the Archives have the page in two versions, '' when
   * the list doesn't know of another. says: which version the link is for, and which one the items here are.
   */
  function find(list, gear, link) {
    const at = link.page + ' ' + link.id, own = (list.pages || {})[at] || [], other = (list.linked || {})[at] || [];
    const names = new Set(own.concat(other).map((i) => (list.items[i] || [])[0])), rows = gear.filter((r) => names.has(r.name));
    if (!rows.length) return null;
    rows.sort((a, b) => (a.level || 0) - (b.level || 0) || (a.name < b.name ? -1 : 1));
    const side = (list.old || []).includes(at) ? 'old' : (list.new || []).includes(at) ? 'new' : '', n = rows.filter((r) => r.remaster).length, is = rows.length > 1 ? 'items here are' : 'item here is';
    const says = !side ? '' : 'This link is for the ' + (side === 'old' ? 'old' : 'remastered') + ' version. '
      + (n && n < rows.length ? 'Each item here says which one it is.' : 'The ' + is + ((side === 'new') === !!n ? ' that version too.' : n ? ' the remastered version.' : ' the old version.'));
    return { rows, side, says };
  }

  /**
   * Where an item is on the Archives: its own page when the list has it under one of the names, else a search for the first. An old page sends
   * you on to the remastered one unless its link says not to, which it does when our item is the old version. No list yet: the search.
   */
  function urlFor(list, names) {
    const is = names.filter(Boolean);
    if (list) {
      if (!list.byName) Object.defineProperty(list, 'byName', { value: new Map(list.items.map((x) => [x[0].toLowerCase(), x])) });
      for (const n of is) {
        const x = list.byName.get(n.toLowerCase()), m = x && /^([A-Za-z]+) (\d+)$/.exec(x[1]);
        if (m && PAGES.includes(m[1])) return SITE + m[1] + '.aspx?ID=' + m[2] + (x[2] ? '&NoRedirect=1' : '');
      }
    }
    return searchUrl(is[0]);
  }

  return { PAGES, read, find, searchUrl, urlFor };
});
