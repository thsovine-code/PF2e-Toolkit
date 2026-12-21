/* The notice shown when the app breaks (player/src/oops.js), on a stand-in page, and the backup it makes from what is
 * saved when the app can't. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const OO = require('../src/oops');
const ST = require('../src/store');

const ORIGIN = 'https://site.test';
/* Just enough of a page: elements that hold their children, and listeners to call. */
function fakePage() {
  const node = (tag) => ({ tagName: tag.toUpperCase(), kids: [], on: {}, attrs: {}, textContent: '', className: '',
    append(...k) { for (const x of k) { x.parent = this; this.kids.push(x); } }, remove() { this.parent.kids = this.parent.kids.filter((x) => x !== this); },
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(k, f) { this.on[k] = f; }, get lastChild() { return this.kids[this.kids.length - 1]; } });
  const win = { on: {}, Error, location: { origin: ORIGIN, reloads: 0, reload() { this.reloads++; } }, console: { error() {} },
    addEventListener(k, f) { win.on[k] = f; }, document: { body: node('body'), createElement: node, currentScript: null } };
  const all = (n) => [n].concat(...n.kids.map(all));
  return { win, notices: () => win.document.body.kids, text: () => all(win.document.body).map((n) => n.textContent).join(' '),
    button: (label) => all(win.document.body).find((n) => n.tagName === 'BUTTON' && n.textContent === label) };
}
const ours = (msg) => { const e = new Error(msg); e.stack = 'Error: ' + msg + '\n    at f (' + ORIGIN + '/player/src/app.js:1:2)'; return e; };

test('oops: an error in the app shows one notice, counts the rest, and once closed stays closed for that error', () => {
  const p = fakePage(), o = OO.install(p.win);
  o.report(ours('first'), 'the app');
  assert.strictEqual(p.notices().length, 1);
  assert.match(p.text(), /Something in the Bone Ledger broke/);
  assert.match(p.text(), /Error: first\nIn: the app\nat f/);
  o.report(ours('second'), 'the app');
  assert.strictEqual(p.notices().length, 1);
  assert.match(p.text(), /\(2 errors\)/);
  p.button('×').on.click();
  assert.strictEqual(p.notices().length, 0);
  o.report(ours('first'), 'the app');
  assert.strictEqual(p.notices().length, 0, 'the same one again');
  o.report(ours('third'), 'the app');
  assert.strictEqual(p.notices().length, 1, 'another one');
  p.button('Reload').on.click();
  assert.strictEqual(p.win.location.reloads, 1);
});

test('oops: errors the page hears of: its own scripts and promises, not an extension\'s or the browser\'s', () => {
  const shows = (kind, ev) => { const p = fakePage(); OO.install(p.win); p.win.on[kind](Object.assign({ target: p.win }, ev)); return p.notices().length === 1; };
  assert.strictEqual(shows('error', { message: 'x', filename: ORIGIN + '/player/src/app.js', error: ours('x') }), true);
  assert.strictEqual(shows('error', { message: 'x', filename: 'chrome-extension://abc/c.js', error: new Error('x') }), false);
  assert.strictEqual(shows('error', { message: 'Script error.', filename: '' }), false);
  assert.strictEqual(shows('error', { message: 'ResizeObserver loop completed with undelivered notifications.', filename: ORIGIN + '/player/' }), false);
  assert.strictEqual(shows('error', { target: { tagName: 'SCRIPT', src: ORIGIN + '/player/src/options.js?v=1' } }), true, 'a script that did not load');
  assert.strictEqual(shows('error', { target: { tagName: 'IMG', src: ORIGIN + '/x.png' } }), false);
  assert.strictEqual(shows('unhandledrejection', { reason: ours('x') }), true);
  assert.strictEqual(shows('unhandledrejection', { reason: 'cancelled' }), false);
});

test('oops: Export uses the app\'s own, and what is saved when that breaks', async () => {
  const saved = { characters: { a: { id: 'a', name: 'Valeros', options: [], sheet: {} } }, trackers: {}, activeId: 'a', prefs: { theme: 'ember' } };
  const run = async (exporter, store) => {
    const p = fakePage(), files = [];
    p.win.BLStore = Object.assign({}, ST, { download: (w, data, name) => files.push({ data, name }) });
    p.win.localStorage = { getItem: (k) => (k === ST.KEYS.store && store ? JSON.stringify(store) : null), setItem() {} };
    const o = OO.install(p.win);
    if (exporter) o.setExport(exporter);
    o.report(ours('x'));
    p.button('Export backup').on.click();
    await new Promise((r) => setTimeout(r, 5));
    return { files, text: p.text() };
  };
  let r = await run(() => true, saved);
  assert.strictEqual(r.files.length, 0, 'the app made it');
  assert.match(r.text, /Backup saved/);
  r = await run(() => { throw new Error('broken'); }, saved);
  const back = ST.readBackup(r.files[0].data);
  assert.deepStrictEqual([back.names, back.prefs.theme, back.kind], [['Valeros'], 'ember', 'all']);
  assert.match(r.files[0].name, /^bone-ledger-\d{4}-\d\d-\d\d\.json$/);
  r = await run(null, null);
  assert.strictEqual(r.files.length, 0);
  assert.match(r.text, /nothing saved to export/);
});

test('page: oops.js is the first script, and Vue\'s errors go to it', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
  assert.match(/<script[^>]*src="([^"?]+)/.exec(html)[1], /^src\/oops\.js$/);
  assert.match(app, /app\.config\.errorHandler = \(err\) => OOPS\.report\(err/);
  assert.match(app, /\.catch\(\(e\) => OOPS\.report\(e, 'starting the app'\)\)/);
});
