/* Bone Ledger player app: the notice shown when something in the app breaks, instead of a page that is quietly blank or
 * frozen. It is plain DOM, outside Vue, and loads before everything else: it has to work when Vue or a script of the
 * app is what broke.
 *
 * It hears of an error three ways: the page's own error events (a script that fails to run or load), promises nobody
 * caught, and Vue's errorHandler (app.js calls report). Errors from browser extensions, and the browser's harmless
 * ResizeObserver one, are left out. Nothing is sent anywhere: the details are there for the player to copy. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.BLOops = factory(); root.BLOops.install(root); }
})(typeof self !== 'undefined' ? self : this, function () {
  const STACK_LINES = 8;

  /** Whether an uncaught error is the app's own. e: { message, filename, error }; origin: the page's. */
  function isOurs(e, origin) {
    if (/ResizeObserver loop/i.test(e.message || '')) return false;
    const from = (e.filename || '') + '\n' + ((e.error && e.error.stack) || '');
    if (/\b(?:chrome|moz|safari(?:-web)?)-extension:/i.test(from)) return false;
    return from.includes(origin);        // "Script error." from another site's script names no file
  }

  /** The details to copy: what broke, where, in which version of the page. */
  function detailsOf(err, where, version) {
    const name = err && err.message ? (err.name || 'Error') + ': ' + err.message : String(err);
    const stack = String((err && err.stack) || '').split('\n').map((l) => l.trim()).filter((l) => l && !name.includes(l) && !l.startsWith(name)).slice(0, STACK_LINES);
    return [name].concat(where ? ['In: ' + where] : [], version ? ['Version: ' + version] : [], stack).join('\n');
  }

  /** Watches a page: { report(err, where), setExport(fn) }. win: the window. */
  function make(win) {
    const doc = win.document, dismissed = new Set();
    let box = null, shown = '', times = 0, exporter = null;

    const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
    const button = (text, cls, fn) => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; };
    const close = () => { if (box) box.remove(); box = null; };

    function show(text) {
      box = el('div', 'oops');
      box.setAttribute('role', 'alert');
      const count = el('span', 'oops-count'), note = el('p', 'oops-note');
      const head = el('p', 'oops-head');
      head.append(el('b', '', 'Something in the Bone Ledger broke.'), count,
        button('×', 'oops-x', () => { dismissed.add(shown); close(); }));
      head.lastChild.setAttribute('aria-label', 'Close');
      const row = el('div', 'oops-row');
      row.append(button('Reload', 'btn gold', () => win.location.reload()));
      row.append(button('Export backup', 'btn', () => {
        note.textContent = '';
        exportNow().then((ok) => { note.textContent = ok ? 'Backup saved to your downloads. Import brings it back.' : 'There is nothing saved to export.'; },
          (e) => { note.textContent = 'Could not make a backup: ' + ((e && e.message) || e); });
      }));
      const more = el('details'), pre = el('pre', '', text);
      more.append(el('summary', '', 'Details, to report it'), pre);
      box.append(head, el('p', '', 'If the page looks wrong or stopped answering, reload it. Your characters stay in this browser. If it keeps happening, export a backup.'), row, note, more);
      box.count = count;
      doc.body.append(box);
    }

    /** The app's own Export; when that fails too (or the app never started), a backup made from what is saved. */
    async function exportNow() {
      if (exporter) { try { if (exporter() !== false) return true; } catch (e) { /* from what is saved, then */ } }
      const ST = win.BLStore;
      if (!ST) throw new Error('the page did not load fully. Reload it and try again.');
      const data = await ST.savedBackup(win);
      if (!data) return false;
      ST.download(win, data, ST.backupName(new Date()));
      return true;
    }

    function report(err, where) {
      if (win.console) win.console.error(err);
      const text = detailsOf(err, where, api.version);
      if (dismissed.has(text)) return;
      if (box) { times++; box.count.textContent = ' (' + times + ' errors)'; return; }   // the first one is the one to report
      if (!doc.body) { doc.addEventListener('DOMContentLoaded', () => { if (!box) { shown = text; times = 1; show(text); } }); return; }
      shown = text; times = 1;
      show(text);
    }

    const api = { report, setExport(fn) { exporter = fn; }, version: '' };
    return api;
  }

  let page = null;
  function install(win) {
    page = make(win);
    const origin = win.location.origin;
    win.addEventListener('error', (e) => {
      const t = e.target;
      if (t && t !== win && t.tagName) {         // a file that didn't load; a picture that didn't isn't a breakage
        if (t.tagName === 'SCRIPT' && String(t.src).startsWith(origin)) page.report(new Error('A part of the page did not load: ' + new URL(t.src).pathname.split('/').pop()), 'loading');
        return;
      }
      if (isOurs(e, origin)) page.report(e.error || new Error(e.message), 'a script');
    }, true);                                    // a file's error doesn't bubble: heard on its way down
    win.addEventListener('unhandledrejection', (e) => {
      const r = e.reason;
      if (r instanceof win.Error && isOurs({ message: r.message, error: r }, origin)) page.report(r, 'something awaited');
    });
    const own = win.document.currentScript;
    if (own) page.version = (/[?&]v=(\w+)/.exec(own.src) || [])[1] || '';
    return page;
  }

  return { isOurs, detailsOf, make, install,
    report: (err, where) => page && page.report(err, where),
    setExport: (fn) => page && page.setExport(fn),
    setVersion: (v) => { if (page) page.version = v; } };
});
