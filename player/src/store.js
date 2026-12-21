/* Bone Ledger player app: where a player's characters are kept, and their backup files. No page here, so it is tested
 * in Node.
 *
 * Keeping: each save goes to localStorage (written at once, so closing the tab straight after an action loses nothing)
 * and to IndexedDB (far more room; written a moment later). Every record carries savedAt (ms), and loading takes the
 * newer of the two, localStorage on a tie. So a browser whose localStorage is full keeps saving to IndexedDB, and one
 * without IndexedDB (or with it blocked) keeps working as before. The first load after this change copies what
 * localStorage holds into IndexedDB.
 *
 * What is kept of a character: its cards (some 130 KB) all come from the file it was imported from (5 to 45 KB), so a
 * save holds the file and a few facts only: a slim character (slim). The cards go in a record of their own in
 * IndexedDB (builds), written only when a character changes, so opening the page needs neither the rules data nor a
 * rebuild. That record is only a copy to save time: with it gone, the app builds the characters again from their files.
 * A character with no file kept, or built by an older version, is saved whole.
 *
 * Backups: Export writes { app: 'bone-ledger-player', v: 2, kind: 'all' | 'character', savedAt (ISO), characters,
 * trackers, activeId, prefs, portraits }; a 'character' file has one character and no prefs. readBackup checks a file
 * (v 1 files, from before, had only characters and trackers) and applyBackup merges it into what the browser has, or
 * replaces it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const APP = 'bone-ledger-player';
  const DB = 'bone-ledger';        // the IndexedDB database
  const KEYS = { store: 'bone-ledger.player.v1', portraits: 'bone-ledger.player.portraits' };   // the two saved records
  const VERSION = 2;
  const DAY = 864e5;
  const BACKUP_DAYS = 14;          // a reminder to back up after this many days without one
  const OPEN_WAIT = 2000;          // ms: IndexedDB slower than this to open (blocked, say) is left out of this load

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  function parse(text) {
    if (typeof text !== 'string' || !text) return null;
    try { const v = JSON.parse(text); return isObj(v) ? v : null; } catch (e) { return null; }
  }
  /** The newer of two saved records (savedAt, ms); a on a tie or when neither says. */
  function newer(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return (Number(b.savedAt) || 0) > (Number(a.savedAt) || 0) ? b : a;
  }

  /* ---------- IndexedDB, as a key-value store of strings ---------- */
  /** { get(key), put(key, text), del(key) }, each a promise, on the database `name`; null where there is no IndexedDB.
   * The database opens on first use. A value is kept as JSON text, as in localStorage (Vue's proxies can't be cloned). */
  function idbKv(name, idb) {
    idb = idb || (typeof indexedDB !== 'undefined' ? indexedDB : null);
    if (!idb) return null;
    let opening = null;
    const open = () => opening || (opening = new Promise((resolve, reject) => {
      let req;
      try { req = idb.open(name, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains('kv')) req.result.createObjectStore('kv'); };
      req.onsuccess = () => {
        const db = req.result;
        // The browser can close the connection (storage cleared, another tab upgrading): the next use opens it again
        // rather than failing every save until the page is reloaded.
        const forget = () => { if (opening && opening.db === db) opening = null; };
        db.onclose = forget;
        db.onversionchange = () => { try { db.close(); } catch (e) { /* gone */ } forget(); };
        opening.db = db;
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error('IndexedDB would not open'));
      req.onblocked = () => reject(new Error('IndexedDB is blocked by another tab'));
    }).catch((e) => { opening = null; throw e; }));
    const run = (mode, fn) => open().then((db) => new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode), req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = tx.onabort = () => reject(tx.error || new Error('IndexedDB failed'));
    }));
    return {
      get: (key) => run('readonly', (s) => s.get(key)),
      put: (key, text) => run('readwrite', (s) => s.put(text, key)).then(() => undefined),
      del: (key) => run('readwrite', (s) => s.delete(key)).then(() => undefined)
    };
  }

  /* ---------- Keeping one record in both ---------- */
  /** A saver for one record under `key`: ls is localStorage (or null), kv an idbKv (or null).
   *   load(): the newer saved record, or null. It also copies a record found only in localStorage into IndexedDB.
   *   save(record): writes { ...record, savedAt } to both; returns { ok, ls, kv, error } as far as is known now
   *     (ok: kept somewhere: localStorage took it, or IndexedDB is there and hasn't failed).
   *   idle(): resolves once IndexedDB has every save made so far (for tests, and before reading it back).
   *   late(): resolves to IndexedDB's record when it was too slow for load() and turned out newer than what load()
   *     gave (localStorage had run out of room, say), else null. That record is also copied to `<key>.late`.
   *   state(): { ls: last localStorage write worked, kv: IndexedDB in use, kvError }.
   * While a slow IndexedDB is still being read, saves go to localStorage only: written to IndexedDB then, they could
   * put an older record over a newer one before anyone saw it. They follow once the read is in. */
  function saver(key, ls, kv, opts) {
    const wait = (opts && opts.openWait) || OPEN_WAIT;
    let lsOk = true, kvError = null, pending = null, writing = null, holding = false, lateRead = null;
    const flush = () => {
      if (holding || writing || pending === null) return writing;
      const text = pending;
      pending = null;
      writing = kv.put(key, text).then(() => { kvError = null; }, (e) => { kvError = e || new Error('IndexedDB failed'); })
        .then(() => { writing = null; return flush(); });
      return writing;
    };
    return {
      async load() {
        let lsText = null;
        try { lsText = ls ? ls.getItem(key) : null; } catch (e) { lsText = null; }
        let kvText = null, slow = false;
        if (kv) {
          let timer = null;
          const get = Promise.resolve().then(() => kv.get(key));
          try {
            kvText = await Promise.race([get, new Promise((resolve, reject) => { timer = setTimeout(() => { slow = true; reject(new Error('IndexedDB is slow to open')); }, wait); })]);
          } catch (e) { kvText = null; if (!slow) kvError = e; }
          clearTimeout(timer);
          if (slow) {
            holding = true;
            lateRead = get.then((text) => {
              const rec = parse(text), had = parse(lsText);
              if (!rec || !((Number(rec.savedAt) || 0) > (Number(had && had.savedAt) || 0))) return null;
              return kv.put(key + '.late', text).then(() => rec, () => rec);
            }, (e) => { kvError = e; return null; })
              .then((rec) => { holding = false; flush(); return rec; });
          }
        }
        const fromLs = parse(lsText), fromKv = parse(kvText);
        if (kv && !kvError && !slow && fromLs && !fromKv) { pending = lsText; flush(); }   // the first time: copy it over
        return newer(fromLs, fromKv);
      },
      late() { return lateRead || Promise.resolve(null); },
      save(record) {
        const text = JSON.stringify(Object.assign({}, record, { savedAt: Date.now() }));
        let error = null;
        if (ls) {
          try { ls.setItem(key, text); lsOk = true; } catch (e) { lsOk = false; error = e; }
        } else lsOk = false;
        if (kv) { pending = text; flush(); }
        const kvUp = !!kv && !kvError;
        return { ok: lsOk || kvUp, ls: lsOk, kv: kvUp, error: lsOk || kvUp ? null : (error || kvError) };
      },
      idle() { return Promise.resolve(lateRead).then(() => flush()).then(() => (pending !== null ? flush() : undefined)); },
      state() { return { ls: lsOk, kv: !!kv && !kvError, kvError }; }
    };
  }

  /* ---------- Slim characters, and their cards kept apart ---------- */
  /** A short fingerprint of a text (cyrb53), to tell whether kept cards came from this very file. */
  function hash(text) {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  const hasFile = (ch) => isObj(ch.source) && (isObj(ch.source.json) || Array.isArray(ch.source.pdf));
  /** A saved character without its cards. */
  const isSlim = (ch) => isObj(ch) && typeof ch.slim === 'string' && typeof ch.id === 'string' && typeof ch.name === 'string' && hasFile(ch);
  /* The fingerprint of each source, worked out once: a source is never changed in place, only replaced (a class picked,
   * a pet added). */
  const prints = new WeakMap();
  /** What a character's cards were built from: its file, picks and pets, and the version of character.js. */
  function stampOf(ch) {
    let p = prints.get(ch.source);
    if (!p) prints.set(ch.source, p = hash(JSON.stringify(ch.source)));
    return p + ':' + ch.built;
  }
  /** Whether a character can be saved slim: its file is kept and this version (build: C.BUILD) built it, so building it
   * again gives the same one. One an older version built is still here because it couldn't be built again: kept whole. */
  const canSlim = (ch, build) => isObj(ch) && !ch.slim && hasFile(ch) && ch.built === build;
  /** The character as saved: slim when it can be, else as it is. No `built`, so a page from before slim saves, still in
   * some browser's cache, takes it for an old one and builds it again. */
  function slim(ch, build) {
    if (!canSlim(ch, build)) return ch;
    const out = { id: ch.id, name: ch.name, level: ch.level, className: ch.className, importedAt: ch.importedAt, source: ch.source, slim: stampOf(ch) };
    if (ch.demo) out.demo = true;
    return out;
  }
  function slimAll(characters, build) {
    const out = {};
    for (const [id, ch] of Object.entries(characters || {})) out[id] = slim(ch, build);
    return out;
  }
  /** What is the player's rather than built, put back on a built character: when it was imported, its file. */
  function keepOwn(built, ch) {
    const out = Object.assign({}, built, { importedAt: ch.importedAt, source: ch.source });
    if (ch.demo) out.demo = true;
    return out;
  }
  /** Saved characters with their cards put back from kept ones: { characters, unbuilt }. unbuilt: the slim ones with no
   * cards kept (or cards from another file), for the app to build again. */
  function expandAll(saved, kept) {
    const characters = {}, unbuilt = {};
    for (const [id, ch] of Object.entries(isObj(saved) ? saved : {})) {
      if (!isSlim(ch)) { characters[id] = ch; continue; }
      const k = isObj(kept) ? kept[id] : null;
      if (isObj(k) && k.stamp === ch.slim && looksBuilt(id, k.ch)) characters[id] = keepOwn(k.ch, ch);
      else unbuilt[id] = ch;
    }
    return { characters, unbuilt };
  }
  /** The kept cards, one record under `key` in IndexedDB (kv, or null):
   *   load(): { id: { stamp, ch } }, or {} when there are none or it is slow.
   *   save(characters, build): writes those of the characters saved slim, when any changed since the last write.
   *   ok(): whether they are being kept. When not, the app saves its characters whole while there is room.
   *   idle(): resolves once they are written. */
  function builds(key, kv, opts) {
    const wait = (opts && opts.openWait) || OPEN_WAIT;
    const sv = saver(key, null, kv);
    let last = null;
    return {
      async load() {
        if (!kv) return {};
        let timer = null, text = null;
        try {
          text = await Promise.race([Promise.resolve().then(() => kv.get(key)), new Promise((resolve) => { timer = setTimeout(() => resolve(null), wait); })]);
        } catch (e) { text = null; }
        clearTimeout(timer);
        const rec = parse(text), kept = rec && isObj(rec.builds) ? rec.builds : {};
        if (rec) last = signature(Object.entries(kept).map(([id, k]) => [id, k && k.stamp]));
        return kept;
      },
      save(characters, build) {
        if (!kv) return;
        const mine = Object.entries(characters || {}).filter(([, ch]) => canSlim(ch, build)).map(([id, ch]) => [id, stampOf(ch), ch]);
        const now = signature(mine);
        if (now === last && sv.state().kv) return;
        last = now;
        const out = {};
        for (const [id, stamp, ch] of mine) out[id] = { stamp, ch: Object.assign({}, ch, { source: undefined }) };
        sv.save({ builds: out });
      },
      ok: () => sv.state().kv,
      idle: () => sv.idle()
    };
  }
  const signature = (list) => list.map(([id, stamp]) => id + '=' + stamp).sort().join('\n');

  /* ---------- Saving a moment later ---------- */
  /** Runs fn once, ms after the first call() since it last ran, however many calls come in between: a slider dragged or
   * a run of clicks makes one save, not one each (a save writes every character). flush() runs a
   * waiting one now (the page calls it as it is hidden or closed, so nothing is lost). timers: { set, clear } for tests. */
  function later(fn, ms, timers) {
    const set = (timers && timers.set) || setTimeout, clear = (timers && timers.clear) || clearTimeout;
    let t = null;
    const run = () => { t = null; fn(); };
    return {
      call() { if (t === null) t = set(run, ms); },
      flush() { if (t !== null) { clear(t); run(); } },
      pending: () => t !== null
    };
  }

  /* ---------- Backup files ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const day = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'character';
  /** "bone-ledger-2026-12-21.json", or "bone-ledger-valeros-2026-12-21.json" for one character. */
  function backupName(now, name) { return 'bone-ledger-' + (name ? slug(name) + '-' : '') + day(now || new Date()) + '.json'; }

  /** The backup file's contents. state: { characters, trackers, activeId, prefs, portraits }; only: one character's id. */
  function makeBackup(state, only, now) {
    const pick = (map) => {
      if (!isObj(map)) return {};
      if (!only) return map;
      return map[only] !== undefined ? { [only]: map[only] } : {};
    };
    const out = { app: APP, v: VERSION, kind: only ? 'character' : 'all', savedAt: (now || new Date()).toISOString(),
      characters: pick(state.characters), trackers: pick(state.trackers), portraits: pick(state.portraits) };
    if (!only) Object.assign(out, { activeId: state.activeId || null, prefs: state.prefs || null });
    return out;
  }

  /** A backup made from what is saved, with no help from the app (oops.js, when the app broke): null with nothing saved.
   * Its characters are slim, which readBackup takes. */
  async function savedBackup(win, now) {
    let ls = null, kv = null;
    try { ls = win.localStorage; } catch (e) { /* locked down */ }
    try { kv = idbKv(DB, win.indexedDB); } catch (e) { /* none */ }
    const read = (key) => saver(key, ls, kv).load();
    const [rec, pics] = await Promise.all([read(KEYS.store), read(KEYS.portraits)]);
    if (!rec || !isObj(rec.characters) || !Object.keys(rec.characters).length) return null;
    return makeBackup(Object.assign({}, rec, { portraits: pics && isObj(pics.portraits) ? pics.portraits : pics }), null, now);
  }
  /** Hands the player a file of data as JSON. */
  function download(win, data, name) {
    const url = win.URL.createObjectURL(new win.Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    const a = win.document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
  }

  /** A character as the app keeps one: enough of it to be shown, the rest is built again when it is old (rebuildOld). */
  const looksBuilt = (id, ch) => isObj(ch) && typeof ch.id === 'string' && ch.id === id && typeof ch.name === 'string' && Array.isArray(ch.options) && isObj(ch.sheet);
  /** A portrait is a picture's data: URL; anything else (a web address, a script) is left out. */
  const looksPicture = (url) => typeof url === 'string' && /^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(url);

  /** A file's JSON read as a backup: null when it isn't one of ours (a Pathbuilder export, say), { error } when it is
   * but has nothing to restore, else { kind, savedAt, characters, trackers, prefs, portraits, activeId, names, skipped }.
   * Characters that don't look like the app's are skipped (counted); portraits that aren't pictures are dropped. */
  function readBackup(json) {
    if (!isObj(json) || json.app !== APP) return null;
    if (Number(json.v) > VERSION) return { error: 'That backup is from a newer Bone Ledger: reload the page to update it, then try again.' };
    const characters = {}, trackers = {}, portraits = {};
    let skipped = 0;
    for (const [id, ch] of Object.entries(isObj(json.characters) ? json.characters : {})) {
      if (!looksBuilt(id, ch) && !(isSlim(ch) && ch.id === id)) { skipped++; continue; }
      characters[id] = ch;
      const tr = isObj(json.trackers) ? json.trackers[id] : null;
      if (isObj(tr) && isObj(tr.turn)) trackers[id] = tr;
      const pic = isObj(json.portraits) ? json.portraits[id] : null;
      if (looksPicture(pic)) portraits[id] = pic;
    }
    const ids = Object.keys(characters);
    if (!ids.length) return { error: skipped ? 'None of the characters in that backup could be read.' : 'That backup has no characters in it.' };
    const kind = json.kind === 'character' ? 'character' : 'all';
    return { kind, savedAt: typeof json.savedAt === 'string' ? json.savedAt : null, characters, trackers, portraits,
      prefs: kind === 'all' && isObj(json.prefs) ? json.prefs : null,
      activeId: typeof json.activeId === 'string' && characters[json.activeId] ? json.activeId : ids[0],
      names: ids.map((id) => characters[id].name), skipped };
  }

  /** What restoring a backup does to the browser's state ({ characters, trackers, activeId, prefs, portraits }).
   * mode 'merge': the backup's characters are added, or replace the ones with the same id (with their turn state and
   * portrait); the others and the settings stay. 'replace' (a whole backup only): the browser's characters become the
   * backup's, and its settings too when it has them. Returns { state, added, updated, removed } (names). */
  function applyBackup(current, backup, mode) {
    const cur = { characters: current.characters || {}, trackers: current.trackers || {}, portraits: current.portraits || {} };
    const replace = mode === 'replace' && backup.kind === 'all';
    const added = [], updated = [], removed = [];
    for (const [id, ch] of Object.entries(backup.characters)) (cur.characters[id] ? updated : added).push(ch.name);
    if (replace) for (const [id, ch] of Object.entries(cur.characters)) if (!backup.characters[id]) removed.push(ch.name);
    const base = (map) => (replace ? {} : Object.assign({}, map));
    const characters = Object.assign(base(cur.characters), backup.characters);
    const trackers = base(cur.trackers);
    for (const id of Object.keys(backup.characters)) {
      if (backup.trackers[id]) trackers[id] = backup.trackers[id];
      else if (replace || !cur.characters[id]) delete trackers[id];   // the app gives it a fresh one
    }
    const portraits = Object.assign(base(cur.portraits), backup.portraits);
    if (replace) for (const id of Object.keys(portraits)) if (!characters[id]) delete portraits[id];
    const prefs = replace && backup.prefs ? backup.prefs : current.prefs;
    return { state: { characters, trackers, portraits, prefs, activeId: backup.activeId }, added, updated, removed };
  }

  /** Days since the last backup (whole days), or null for never; due when there are characters of the player's own
   * (not the demos) and none was made in BACKUP_DAYS. */
  function backupDue(backupAt, ownCount, now) {
    const t = backupAt ? Date.parse(backupAt) : NaN;
    const days = Number.isFinite(t) ? Math.max(0, Math.floor(((now || new Date()).getTime() - t) / DAY)) : null;
    return { days, due: ownCount > 0 && (days === null || days >= BACKUP_DAYS) };
  }

  /** "0.4 MB", "820 KB". */
  function sizeText(bytes) {
    if (!Number.isFinite(bytes)) return '';
    return bytes >= 1048576 ? (bytes / 1048576).toFixed(bytes >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  return { APP, VERSION, DB, KEYS, savedBackup, download, BACKUP_DAYS, newer, idbKv, saver, later, isSlim, slim, slimAll, keepOwn, expandAll, builds, backupName, makeBackup, readBackup, applyBackup, backupDue, sizeText };
});
