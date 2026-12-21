/* Where the Bone Ledger keeps a player's characters (player/src/store.js): localStorage and IndexedDB, the newer one
 * read back, and backup files that Import restores. */
const test = require('node:test');
const assert = require('node:assert');
const ST = require('../src/store');

const fakeLs = (limit) => {
  const m = new Map();
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { if (limit && v.length > limit) { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } m.set(k, v); }, removeItem: (k) => m.delete(k) };
};
const fakeKv = (fail) => {
  const m = new Map();
  return { m, get: async (k) => m.get(k), put: async (k, v) => { if (fail) throw new Error('broken'); m.set(k, v); }, del: async (k) => { m.delete(k); } };
};
const ch = (id, name) => ({ id, name, options: [], sheet: { hp: 20 } });
const tr = () => ({ turn: { actionsUsed: 0 }, hp: { current: 20, temp: 0 } });

test('store: each save goes to both; a load takes the newer, localStorage on a tie', async () => {
  const ls = fakeLs(), kv = fakeKv(), sv = ST.saver('k', ls, kv);
  assert.deepStrictEqual(sv.save({ a: 1 }), { ok: true, ls: true, kv: true, error: null });
  await sv.idle();
  assert.strictEqual(JSON.parse(kv.m.get('k')).a, 1);
  assert.strictEqual(JSON.parse(ls.m.get('k')).a, 1);
  kv.m.set('k', JSON.stringify({ a: 'kv', savedAt: 5 }));
  ls.m.set('k', JSON.stringify({ a: 'ls', savedAt: 9 }));
  assert.strictEqual((await ST.saver('k', ls, kv).load()).a, 'ls');
  kv.m.set('k', JSON.stringify({ a: 'kv', savedAt: 10 }));
  assert.strictEqual((await ST.saver('k', ls, kv).load()).a, 'kv');
  kv.m.set('k', JSON.stringify({ a: 'kv', savedAt: 9 }));
  assert.strictEqual((await ST.saver('k', ls, kv).load()).a, 'ls', 'a tie');
  assert.strictEqual(await ST.saver('none', ls, kv).load(), null);
});

test('store: the first load copies what localStorage had (no savedAt, from before) into IndexedDB', async () => {
  const ls = fakeLs(), kv = fakeKv();
  ls.m.set('k', JSON.stringify({ characters: { a: 1 } }));
  const sv = ST.saver('k', ls, kv);
  assert.deepStrictEqual((await sv.load()).characters, { a: 1 });
  await sv.idle();
  assert.deepStrictEqual(JSON.parse(kv.m.get('k')).characters, { a: 1 });
  // and once IndexedDB has newer, a stale localStorage copy (it ran out of room) loses
  kv.m.set('k', JSON.stringify({ characters: { b: 2 }, savedAt: 1 }));
  assert.deepStrictEqual((await ST.saver('k', ls, kv).load()).characters, { b: 2 });
});

test('store: localStorage full still saves (to IndexedDB); with neither it says so', async () => {
  const kv = fakeKv(), sv = ST.saver('k', fakeLs(10), kv);
  const r = sv.save({ big: 'x'.repeat(50) });
  assert.deepStrictEqual([r.ok, r.ls, r.kv], [true, false, true]);
  await sv.idle();
  assert.strictEqual(JSON.parse(kv.m.get('k')).big.length, 50);
  const none = ST.saver('k', fakeLs(10), null).save({ big: 'x'.repeat(50) });
  assert.deepStrictEqual([none.ok, none.error.name], [false, 'QuotaExceededError']);
  const broken = ST.saver('k', fakeLs(10), fakeKv(true));
  broken.save({ big: 'x'.repeat(50) });
  await broken.idle();
  assert.deepStrictEqual([broken.state().ls, broken.state().kv], [false, false], 'IndexedDB failed too');
  assert.strictEqual(broken.save({ big: 'x'.repeat(50) }).ok, false);
  const noLs = ST.saver('k', null, fakeKv());
  assert.strictEqual(noLs.save({ a: 1 }).ok, true, 'no localStorage at all (a locked-down browser): IndexedDB only');
});

test('store: saves made while IndexedDB is writing end with the last one there', async () => {
  const kv = fakeKv(), sv = ST.saver('k', fakeLs(), kv);
  for (let i = 1; i <= 5; i++) sv.save({ n: i });
  await sv.idle();
  assert.strictEqual(JSON.parse(kv.m.get('k')).n, 5);
});

test('store: a slow IndexedDB is never written over before it is read; a newer copy there comes back from late()', async () => {
  // localStorage ran out of room earlier, so it holds an older record than IndexedDB
  let release;
  const gate = new Promise((r) => { release = r; });
  const kv = fakeKv(), ls = fakeLs();
  ls.m.set('k', JSON.stringify({ who: 'old', savedAt: 5 }));
  kv.m.set('k', JSON.stringify({ who: 'new', savedAt: 9 }));
  const slowKv = Object.assign({}, kv, { get: async (k) => { await gate; return kv.m.get(k); } });
  const sv = ST.saver('k', ls, slowKv, { openWait: 10 });
  assert.strictEqual((await sv.load()).who, 'old', 'too slow: localStorage\'s for now');
  assert.strictEqual(sv.save({ who: 'edit' }).ok, true);
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(JSON.parse(kv.m.get('k')).who, 'new', 'nothing written over it while it is unread');
  assert.strictEqual(JSON.parse(ls.m.get('k')).who, 'edit', 'localStorage still saves');
  release();
  const late = await sv.late();
  assert.strictEqual(late.who, 'new', 'the newer copy is handed back');
  assert.strictEqual(JSON.parse(kv.m.get('k.late')).who, 'new', 'and kept aside');
  await sv.idle();
  assert.strictEqual(JSON.parse(kv.m.get('k')).who, 'edit', 'then the held save goes in');

  // slow but older (or the same): nothing to offer
  const kv2 = fakeKv(), ls2 = fakeLs();
  ls2.m.set('k', JSON.stringify({ who: 'ls', savedAt: 9 }));
  kv2.m.set('k', JSON.stringify({ who: 'kv', savedAt: 9 }));
  const sv2 = ST.saver('k', ls2, Object.assign({}, kv2, { get: (k) => new Promise((r) => setTimeout(() => r(kv2.m.get(k)), 30)) }), { openWait: 5 });
  await sv2.load();
  assert.strictEqual(await sv2.late(), null);
  assert.strictEqual(kv2.m.has('k.late'), false);
  // quick: late() is null at once
  assert.strictEqual(await ST.saver('k', fakeLs(), fakeKv()).late(), null);
});

test('store: a run of saves makes one, and flush makes a waiting one now', () => {
  const waiting = [];
  const timers = { set: (fn) => { waiting.push(fn); return waiting.length; }, clear: (id) => { waiting[id - 1] = null; } };
  let n = 0;
  const l = ST.later(() => { n++; }, 300, timers);
  l.call(); l.call(); l.call();
  assert.deepStrictEqual([n, waiting.length, l.pending()], [0, 1, true], 'one timer for the three');
  waiting[0]();
  assert.deepStrictEqual([n, l.pending()], [1, false]);
  l.call();
  l.flush();
  assert.strictEqual(n, 2, 'flushed at once');
  l.flush();
  assert.strictEqual(n, 2, 'nothing waiting: nothing to do');
});

/* Just enough of IndexedDB for idbKv: one database, its 'kv' store, and a connection the browser can close. */
function fakeIndexedDb() {
  const data = new Map();
  const later = (fn) => setTimeout(fn, 0);
  const api = { opens: 0, conns: [] };
  api.open = () => {
    const req = {};
    api.opens++;
    later(() => {
      const db = { closed: false, objectStoreNames: { contains: () => true }, close() { db.closed = true; },
        transaction() {
          if (db.closed) { const e = new Error('closed'); e.name = 'InvalidStateError'; throw e; }
          const tx = {};
          const op = (fn) => { const r = {}; later(() => { r.result = fn(); later(() => tx.oncomplete && tx.oncomplete()); }); return r; };
          tx.objectStore = () => ({ get: (k) => op(() => data.get(k)), put: (v, k) => op(() => { data.set(k, v); }), delete: (k) => op(() => { data.delete(k); }) });
          return tx;
        } };
      api.conns.push(db);
      req.result = db;
      req.onsuccess();
    });
    return req;
  };
  return api;
}

test('store: IndexedDB opens again after the browser closes the connection', async () => {
  const idb = fakeIndexedDb(), kv = ST.idbKv('t', idb);
  await kv.put('k', 'one');
  assert.strictEqual(await kv.get('k'), 'one');
  const db = idb.conns[0];
  db.closed = true;
  db.onclose();
  await kv.put('k', 'two');
  assert.deepStrictEqual([await kv.get('k'), idb.opens], ['two', 2]);
  idb.conns[1].onversionchange();
  assert.strictEqual(idb.conns[1].closed, true, 'another tab upgrading: this one lets go');
  assert.strictEqual(await kv.get('k'), 'two');
  assert.strictEqual(idb.opens, 3);
});

test('backup: the whole file, or one character\'s, named by the day', () => {
  const state = { characters: { a: ch('a', 'Valeros'), b: ch('b', 'Kyra') }, trackers: { a: tr(), b: tr() }, activeId: 'b', prefs: { theme: 'ember' }, portraits: { a: 'data:image/png;base64,AAAA' } };
  const now = new Date(2026, 11, 21, 15, 0);
  const all = ST.makeBackup(state, null, now);
  assert.deepStrictEqual([all.app, all.v, all.kind, Object.keys(all.characters), all.activeId, all.prefs.theme], ['bone-ledger-player', 2, 'all', ['a', 'b'], 'b', 'ember']);
  const one = ST.makeBackup(state, 'a', now);
  assert.deepStrictEqual([one.kind, Object.keys(one.characters), Object.keys(one.trackers), Object.keys(one.portraits), 'prefs' in one], ['character', ['a'], ['a'], ['a'], false]);
  assert.strictEqual(ST.backupName(now), 'bone-ledger-2026-12-21.json');
  assert.strictEqual(ST.backupName(now, 'Valeros the Bold!'), 'bone-ledger-valeros-the-bold-2026-12-21.json');
});

test('backup: Import knows its own files, old ones too; Pathbuilder\'s are not backups', () => {
  assert.strictEqual(ST.readBackup({ success: true, build: { name: 'Valeros' } }), null, 'a Pathbuilder export');
  assert.strictEqual(ST.readBackup(null), null);
  const v1 = ST.readBackup({ app: 'bone-ledger-player', v: 1, characters: { a: ch('a', 'Valeros') }, trackers: { a: tr() } });
  assert.deepStrictEqual([v1.kind, v1.names, v1.prefs, v1.activeId, Object.keys(v1.trackers)], ['all', ['Valeros'], null, 'a', ['a']]);
  const odd = ST.readBackup({ app: 'bone-ledger-player', v: 2, characters: { a: ch('a', 'Valeros'), b: { id: 'x', name: 'Wrong id' }, c: 'nope' }, trackers: { a: 'nope' },
    portraits: { a: 'javascript:alert(1)' }, prefs: { theme: 'ember' }, activeId: 'zzz' });
  assert.deepStrictEqual([odd.names, odd.skipped, odd.trackers, odd.portraits, odd.activeId, odd.prefs.theme], [['Valeros'], 2, {}, {}, 'a', 'ember']);
  assert.match(ST.readBackup({ app: 'bone-ledger-player', v: 2, characters: {} }).error, /no characters/);
  assert.match(ST.readBackup({ app: 'bone-ledger-player', v: 2, characters: { b: { id: 'x' } } }).error, /None of the characters in that backup could be read/);
  assert.match(ST.readBackup({ app: 'bone-ledger-player', v: 99, characters: {} }).error, /newer Bone Ledger/);
  const one = ST.readBackup({ app: 'bone-ledger-player', v: 2, kind: 'character', characters: { a: ch('a', 'Valeros') }, prefs: { theme: 'x' } });
  assert.deepStrictEqual([one.kind, one.prefs], ['character', null], 'a one-character file brings no settings');
});

test('backup: Add puts the backup\'s characters in and keeps the rest; Replace makes the browser the backup', () => {
  const current = { characters: { a: ch('a', 'Valeros'), c: ch('c', 'Seoni') }, trackers: { a: { turn: { actionsUsed: 2 } }, c: tr() }, activeId: 'c',
    prefs: { theme: 'bone' }, portraits: { c: 'data:image/png;base64,CCCC' } };
  const b = ST.readBackup({ app: 'bone-ledger-player', v: 2, characters: { a: ch('a', 'Valeros'), b: ch('b', 'Kyra') }, trackers: { b: tr() },
    portraits: { b: 'data:image/png;base64,BBBB' }, prefs: { theme: 'ember' }, activeId: 'b' });
  const m = ST.applyBackup(current, b, 'merge');
  assert.deepStrictEqual([m.added, m.updated, m.removed], [['Kyra'], ['Valeros'], []]);
  assert.deepStrictEqual(Object.keys(m.state.characters).sort(), ['a', 'b', 'c']);
  assert.deepStrictEqual(m.state.trackers.a, { turn: { actionsUsed: 2 } }, 'the backup has no turn state for it: the one here stays');
  assert.deepStrictEqual([m.state.prefs.theme, Object.keys(m.state.portraits).sort(), m.state.activeId], ['bone', ['b', 'c'], 'b']);
  const r = ST.applyBackup(current, b, 'replace');
  assert.deepStrictEqual([r.added, r.updated, r.removed], [['Kyra'], ['Valeros'], ['Seoni']]);
  assert.deepStrictEqual(Object.keys(r.state.characters).sort(), ['a', 'b']);
  assert.deepStrictEqual([Object.keys(r.state.trackers), r.state.prefs.theme, Object.keys(r.state.portraits)], [['b'], 'ember', ['b']], 'Valeros gets a fresh tracker from the app');
  assert.ok(current.characters.c && current.trackers.a.turn.actionsUsed === 2, 'what was here is not changed');
  const one = ST.readBackup({ app: 'bone-ledger-player', v: 2, kind: 'character', characters: { b: ch('b', 'Kyra') } });
  assert.deepStrictEqual(Object.keys(ST.applyBackup(current, one, 'replace').state.characters).sort(), ['a', 'b', 'c'], 'one character never replaces everything');
});

test('backup: a reminder after two weeks, or none ever, with characters of your own', () => {
  const now = new Date('2026-12-21T12:00:00Z');
  assert.deepStrictEqual(ST.backupDue(null, 1, now), { days: null, due: true });
  assert.deepStrictEqual(ST.backupDue(null, 0, now), { days: null, due: false }, 'only demos');
  assert.deepStrictEqual(ST.backupDue('2026-12-10T12:00:00Z', 2, now), { days: 11, due: false });
  assert.deepStrictEqual(ST.backupDue('2026-12-07T11:00:00Z', 2, now), { days: 14, due: true });
  assert.strictEqual(ST.sizeText(420000), '410 KB');
  assert.strictEqual(ST.sizeText(5.5 * 1048576), '5.5 MB');
});

/* A real character as the app keeps one, from a demo's file. */
const H = require('./helpers');
const C = require('../src/character');
const json = (o) => JSON.parse(JSON.stringify(o));
function kept(name, more) {
  const source = { json: require('../data/examples/' + name + '.json') };
  return json(Object.assign({}, C.buildCharacter(source.json, H.getLibs()), { importedAt: '2026-12-21T10:00:00.000Z', source }, more));
}

test('slim: a save holds the file, not the cards, and is a fraction of the size', () => {
  const full = kept('bard', { demo: true }), s = ST.slim(full, C.BUILD);
  assert.ok(ST.isSlim(s) && !ST.isSlim(full));
  assert.deepStrictEqual(['options' in s, 'sheet' in s, 'built' in s], [false, false, false], 'no built: a page from before takes it for an old one and builds it again');
  assert.ok(JSON.stringify(s).length * 10 < JSON.stringify(full).length);
  // building it again from the slim save gives the very same character
  const back = json(ST.keepOwn(C.buildCharacter(s.source.json, H.getLibs(), s.source.picks), s));
  assert.deepStrictEqual(back, full);
  assert.strictEqual(ST.slim(s, C.BUILD), s, 'already slim');
});

test('slim: saved whole when it could not be built again: no file kept, or an older version built it', () => {
  const noFile = kept('bard'); delete noFile.source;
  assert.strictEqual(ST.slim(noFile, C.BUILD), noFile);
  const petOnly = kept('bard', { source: { pets: [] } });
  assert.strictEqual(ST.slim(petOnly, C.BUILD), petOnly);
  const old = kept('bard', { built: C.BUILD - 1 });
  assert.strictEqual(ST.slim(old, C.BUILD), old);
});

test('slim: the cards kept in IndexedDB are put back, only when they came from the same file and picks', async () => {
  const kv = fakeKv(), chars = { bard: kept('bard', { id: 'bard' }), rogue: kept('rogue', { id: 'rogue' }) };
  const b = ST.builds('b', kv);
  b.save(chars, C.BUILD);
  await b.idle();
  assert.ok(!kv.m.get('b').includes('"source":{'), 'the file is not kept twice');
  const saved = json(ST.slimAll(chars, C.BUILD));
  let r = ST.expandAll(saved, await ST.builds('b', kv).load());
  assert.deepStrictEqual(json(r.characters), chars);
  assert.deepStrictEqual(r.unbuilt, {});
  // a class picked since: other cards
  const picked = Object.assign({}, chars.bard, { source: Object.assign({}, chars.bard.source, { picks: { Muse: 'Maestro' } }) });
  r = ST.expandAll(ST.slimAll({ bard: picked, rogue: chars.rogue }, C.BUILD), await ST.builds('b', kv).load());
  assert.deepStrictEqual([Object.keys(r.characters), Object.keys(r.unbuilt)], [['rogue'], ['bard']]);
  // none kept (IndexedDB cleared): all to be built again; whole ones, from before, need nothing
  r = ST.expandAll(Object.assign({}, saved, { old: ch('old', 'Old') }), {});
  assert.deepStrictEqual([Object.keys(r.characters), Object.keys(r.unbuilt)], [['old'], ['bard', 'rogue']]);
  assert.deepStrictEqual(ST.expandAll(undefined, undefined), { characters: {}, unbuilt: {} });
});

test('slim: cards are written only when a character changes; a failed write is tried again', async () => {
  let puts = 0, broken = false;
  const m = new Map();
  const kv = { get: async (k) => m.get(k), put: async (k, v) => { puts++; if (broken) throw new Error('full'); m.set(k, v); } };
  const chars = { a: kept('bard', { id: 'a' }) };
  const b = ST.builds('b', kv);
  b.save(chars, C.BUILD); await b.idle();
  b.save(chars, C.BUILD); await b.idle();
  assert.strictEqual(puts, 1);
  const next = ST.builds('b', kv);          // the page opened again
  await next.load();
  next.save(json(chars), C.BUILD); await next.idle();
  assert.strictEqual(puts, 1, 'the same characters: nothing to write');
  next.save({}, C.BUILD); await next.idle();
  assert.deepStrictEqual([puts, JSON.parse(m.get('b')).builds], [2, {}], 'removed: its cards go');
  broken = true;
  next.save(chars, C.BUILD); await next.idle();
  assert.strictEqual(next.ok(), false);
  broken = false;
  next.save(chars, C.BUILD); await next.idle();
  assert.deepStrictEqual([puts, next.ok()], [4, true]);
});

test('slim: no IndexedDB, or a slow one: no cards kept, and the page is not held up', async () => {
  const none = ST.builds('b', null);
  assert.deepStrictEqual([await none.load(), none.ok()], [{}, false]);
  none.save({ a: kept('bard') }, C.BUILD);
  const slow = ST.builds('b', { get: () => new Promise(() => {}), put: async () => {} }, { openWait: 5 });
  assert.deepStrictEqual(await slow.load(), {});
  const bad = ST.builds('b', { get: async () => { throw new Error('no'); }, put: async () => {} });
  assert.deepStrictEqual(await bad.load(), {});
});

test('slim: a backup or a late save with slim characters is read too', () => {
  const s = json(ST.slim(kept('bard'), C.BUILD));
  const b = ST.readBackup({ app: ST.APP, v: 2, characters: { [s.id]: s, wrong: s }, trackers: { [s.id]: tr() } });
  assert.deepStrictEqual([b.names, b.skipped, Object.keys(b.trackers)], [[s.name], 1, [s.id]]);
});

test('page: store.js loads before app.js, and the page mounts only once saved data is read', () => {
  const fs = require('fs'), path = require('path');
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.ok(html.indexOf('src="src/store.js') > 0 && html.indexOf('src="src/store.js') < html.indexOf('src="src/app.js'));
  assert.match(app, /Promise\.all\(\[SAVER\.load\(\), PORTRAIT_SAVER\.load\(\), BUILDS\.load\(\)\]\)[\s\S]*?app\.mount\('#app'\)/);
  assert.doesNotMatch(app, /localStorage\.(get|set)Item\((STORE|PORTRAIT_STORE)\b/, 'saving goes through store.js');
  assert.match(app, /const backup = ST\.readBackup\(json\)/, 'Import restores backup files');
});
