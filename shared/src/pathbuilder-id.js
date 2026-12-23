/* A character straight from Pathbuilder 2e by its JSON ID, the number its Export JSON window shows. Works in Node
 * (require) and in the browser (window.PF2EPathbuilderId). The GM Aid's src/pathbuilder-id.js is the same file: change
 * both.
 *
 * The page itself has to ask: Pathbuilder lets web pages of other sites read its exports, but its bot check turns
 * servers and scripts away. So never send this through the relay or Electron's main process, and never dress the
 * request up as something else: when it is refused, the player is told, and can paste the JSON's text instead. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EPathbuilderId = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SITE = 'https://pathbuilder2e.com';
  const WAIT = 15000;                      // ms for an answer
  const PASTE = 'You can also click View JSON in Pathbuilder, copy all of its text and paste it here, or choose a file.';

  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  const address = (id) => SITE + '/json.php?id=' + encodeURIComponent(id);

  /** What was typed: { id }, { json } for the export's own text, or { error }. The export's whole address will do too,
   *  since View JSON opens it and that is what gets copied. */
  function read(text) {
    const t = String(text == null ? '' : text).trim();
    if (!t) return { error: 'Type the JSON ID that Pathbuilder shows after Export JSON.' };
    if (/^[{[]/.test(t)) {
      try { return { json: JSON.parse(t) }; } catch (e) { return { error: 'That looks like a JSON, but not all of it is here. Copy the whole text and paste it again.' }; }
    }
    const link = /^(?:https?:\/\/)?(?:www\.)?pathbuilder2e\.com\/json\.php\?(?:[^#]*&)?id=(\d+)(?:[&#].*)?$/i.exec(t);
    const id = link ? link[1] : (/^#?\s*(\d+)$/.exec(t) || [])[1];
    if (!id || id.length > 12 || !Number(id)) return { error: 'That is not a JSON ID. It is a number, such as 123456.' };
    return { id: String(Number(id)) };
  }

  /** The export for what was typed: { json, id? } or { error }. fetchIt is the page's fetch. */
  async function get(text, fetchIt, wait) {
    const r = read(text);
    if (!r.id) return r;
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), wait || WAIT);
    try {
      const res = await fetchIt(address(r.id), { signal: stop.signal });
      if (res.status === 404) return { error: 'Pathbuilder has no export with the ID ' + r.id + '. Check the number, or export the character again.' };
      if (!res.ok) return { error: 'Pathbuilder did not give the character (error ' + res.status + '). Try again in a while. ' + PASTE };
      let json;
      try { json = JSON.parse(await res.text()); } catch (e) {
        if (stop.signal.aborted) throw e;
        return { error: 'Pathbuilder\'s answer was not a character. ' + PASTE };
      }
      if (!isObj(json) || !isObj(json.build)) return { error: 'Pathbuilder has no character under the ID ' + r.id + '. Check the number, or export the character again.' };
      return { json, id: r.id };
    } catch (e) {
      // A refusal by the bot check looks the same as no connection from here: the browser keeps the answer from the page.
      return { error: (stop.signal.aborted ? 'Pathbuilder took too long to answer. ' : 'Pathbuilder could not be reached, or it turned the request away. ') + PASTE };
    } finally { clearTimeout(timer); }
  }

  return { read, get, address, SITE };
});
