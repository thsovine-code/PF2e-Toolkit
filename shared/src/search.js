/* Creature search. Works in Node (require) and in the browser (window.PF2ESearch).
 *
 * Plain matching does the real work, so search never depends on a library loading. Every word you type
 * must match (in any order). Results are ranked by where the match is:
 *   0 name starts with what you typed
 *   1 every word starts a word in the name
 *   2 the name contains the words
 *   3 the words are found in the name or traits
 *   4 ... or in ability and spell names
 * Fuse.js is only used by the app as a typo-tolerant fallback when nothing matches at all.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2ESearch = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /** Lower case, no accents, punctuation turned into single spaces. */
  function normalize(s) {
    return String(s === undefined || s === null ? '' : s)
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function buildIndex(list) {
    return list.map((c) => ({
      c,
      name: normalize(c.name),
      traits: normalize((c.traits || []).join(' ')),
      extra: normalize((c.abilities || []).map((a) => a.name)
        .concat((c.spellcasting || []).reduce((all, e) => all.concat((e.spells || []).map((s) => s.name)), []))
        .join(' '))
    }));
  }

  /** Returns the matching creatures, best first, or null when the query has no words. */
  function search(index, query) {
    const tokens = normalize(query).split(' ').filter(Boolean);
    if (!tokens.length) return null;
    const phrase = tokens.join(' ');
    const hits = [];
    for (const e of index) {
      let tier = -1;
      if (tokens.every((t) => e.name.includes(t))) {
        const words = e.name.split(' ');
        if (e.name.startsWith(phrase)) tier = 0;
        else if (tokens.every((t) => words.some((w) => w.startsWith(t)))) tier = 1;
        else tier = 2;
      } else if (tokens.every((t) => e.name.includes(t) || e.traits.includes(t))) tier = 3;
      else if (tokens.every((t) => e.name.includes(t) || e.traits.includes(t) || e.extra.includes(t))) tier = 4;
      if (tier >= 0) hits.push({ c: e.c, tier });
    }
    hits.sort((a, b) => a.tier - b.tier); // stable: ties keep the list's own order
    return hits.map((h) => h.c);
  }

  return { normalize, buildIndex, search };
});
