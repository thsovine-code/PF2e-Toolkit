/* The tutorial (src/tour.js): which steps show for a page as it is set up, how it moves between them, and where its box goes. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const T = require('../src/tour.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

/* The page as it is with the defaults and a character; and before there is one. */
const page = (more) => Object.assign({ character: true, demo: false, choices: false, exploring: false, panels: 'top', planOn: true, quick: true, reactions: true, highlight: true,
  log: true, favStrip: true, hideBlocked: true, row: true }, more);
const blank = page({ character: false, planOn: false, quick: false, reactions: false, highlight: false, favStrip: false, row: false });
const keys = (c) => T.steps(c).map((s) => s.key);
const words = (s) => s.text.map((p) => p.map((x) => x.t).join('')).join(' ');
/** Every step from this one on, as Next goes through them. */
const walk = (c, key) => { const out = [key]; for (let k = T.move(c, key, 1); k; k = T.move(c, k, 1)) out.push(k); return out; };

test('tour: with a character it goes through getting one in, a turn, and the page\'s space', () => {
  assert.deepStrictEqual(walk(page(), 'hello'), ['hello', 'load', 'chars', 'check', 'bar', 'you', 'cards', 'plan', 'roll', 'react', 'end', 'layout', 'look', 'edges', 'pins', 'colours', 'settings', 'done']);
  assert.deepStrictEqual([...new Set(T.steps(page()).map((s) => s.part))], T.PARTS.map((p) => p.key), 'part by part, in order');
  for (const s of T.STEPS) {
    const r = T.step(page({ demo: true, choices: true }), s.key);
    assert.ok(r && r.title && r.text.length, s.key + ' says something');
    assert.ok(r.n >= 1 && r.n <= r.of, s.key + ' has its place in its part');
  }
});

test('tour: without a character it stops at loading one, and going back never leaves the start', () => {
  assert.deepStrictEqual(walk(blank, 'hello'), ['hello', 'load']);
  assert.strictEqual(T.move(blank, 'hello', -1), null);
  assert.strictEqual(T.move(page(), 'load', -1), 'hello');
  assert.strictEqual(T.move(page(), 'done', 1), null);
  // the count is the one it will have once a character is in, so it doesn't jump from "of 2" to "of 4"
  assert.strictEqual(T.step(blank, 'load').of, T.step(page(), 'load').of);
  assert.strictEqual(T.step(blank, 'bar'), null, 'a step that needs a character isn\'t there');
});

test('tour: from a part, and from the start of the whole', () => {
  assert.strictEqual(T.first(page()), 'hello');
  assert.strictEqual(T.first(page(), 'start'), 'load');
  assert.strictEqual(T.first(page(), 'turn'), 'bar');
  assert.strictEqual(T.first(page(), 'space'), 'layout');
  assert.strictEqual(T.first(blank, 'space'), 'load', 'with no character, every part starts with one');
});

test('tour: what is switched off isn\'t shown, and a step points at where things are now', () => {
  assert.ok(!keys(page({ planOn: false })).includes('plan'));
  assert.ok(!keys(page({ reactions: false })).includes('react'));
  assert.ok(!keys(page({ highlight: false, log: false })).includes('roll'));
  assert.ok(!keys(page({ row: false })).includes('edges'));
  assert.ok(!keys(page({ panels: 'none' })).includes('you'), 'nothing of the hit points to point at');
  assert.deepStrictEqual(T.step(page({ panels: 'side' }), 'you').at, ['.side']);
  assert.deepStrictEqual(T.step(page({ panels: 'bottom' }), 'you').at, ['.foot-bar']);
  assert.deepStrictEqual(T.step(page({ panels: 'none' }), 'layout').at, []);
  assert.deepStrictEqual(T.step(page({ highlight: false }), 'roll').at, ['.log']);
  assert.deepStrictEqual(T.step(page({ favStrip: false }), 'pins').at, ['.fav-tab']);
});

test('tour: while exploring it speaks of the clock, not of actions', () => {
  const c = page({ exploring: true, reactions: false, quick: false, favStrip: false });
  assert.ok(keys(c).includes('plan'), 'This exploration is planned too');
  assert.match(words(T.step(c, 'plan')), /moves the clock on/);
  assert.doesNotMatch(words(T.step(c, 'plan')), /spends the actions|Strike \| Stride/);
  assert.match(words(T.step(c, 'bar')), /You are in Exploration/);
  assert.ok(!keys(c).includes('end'), 'End turn isn\'t there');
});

test('tour: **bold** is what is written on the page, and it is written there', () => {
  assert.deepStrictEqual(T.pieces('**Import** takes it'), [{ b: true, t: 'Import' }, { b: false, t: ' takes it' }]);
  const source = html + app + fs.readFileSync(path.join(__dirname, '..', 'src', 'options.js'), 'utf8');
  const said = new Set();
  for (const c of [page({ demo: true, choices: true }), page({ exploring: true }), page({ favStrip: false, quick: false }), blank])
    for (const s of T.STEPS) for (const p of (T.step(c, s.key) || { text: [] }).text) for (const x of p) if (x.b) said.add(x.t);
  assert.ok(said.size > 20);
  // Pathbuilder's own menu, what a player types, and chips that stand apart on the page
  for (const t of ['Menu', 'Export JSON', '-7', '+5', '30', '+', 'Strike | Stride | Step']) assert.ok(said.delete(t), t + ' is no longer in the tour: take it off this list');
  for (const t of said) assert.ok(source.includes(t), '"' + t + '" is nowhere on the page');
});

test('tour: everything a step points at or opens is on the page', () => {
  const at = new Set();
  for (const c of [page(), page({ panels: 'side', highlight: false, favStrip: false }), page({ panels: 'bottom', exploring: true }), blank]) for (const s of T.STEPS) for (const sel of (T.step(c, s.key) || { at: [] }).at) at.add(sel);
  for (const sel of at) for (const cls of sel.match(/\.[\w-]+/g)) assert.match(html, new RegExp('class="(?:[^"]* )?' + cls.slice(1) + '(?: [^"]*)?"'), sel + ' is not in index.html');
  const picks = new Set(T.STEPS.map((s) => s.pick).filter(Boolean));
  for (const p of picks) assert.ok(html.includes("tourStep.pick === '" + p + "'"), 'the box has what "' + p + '" picks');
  for (const s of T.STEPS) if (s.tab) assert.match(app, new RegExp("key: '" + s.tab + "', icon:"), 'a Settings page');
});

/* ---------- Where it goes ---------- */
const view = { w: 1600, h: 1000 }, box = { w: 380, h: 280 };
const covers = (p, b, at) => p.x < at.right && p.x + b.w > at.left && p.y < at.bottom && p.y + b.h > at.top;
const inside = (p, b, v) => p.x >= 0 && p.y >= 0 && p.x + b.w <= v.w && p.y + b.h <= v.h;

test('tour: the box goes beside what it points at, inside the window', () => {
  const spots = { header: { left: 0, top: 0, right: 1600, bottom: 60 }, foot: { left: 0, top: 800, right: 1600, bottom: 1000 }, left: { left: 0, top: 60, right: 250, bottom: 1000 }, right: { left: 1300, top: 60, right: 1600, bottom: 1000 },
    corner: { left: 1500, top: 20, right: 1580, bottom: 50 } };
  for (const [name, at] of Object.entries(spots)) {
    const p = T.place(at, box, view, false);
    assert.ok(inside(p, box, view), name + ' is inside');
    assert.ok(!covers(p, box, at), name + ' isn\'t covered');
  }
  const whole = T.place({ left: 0, top: 0, right: 1600, bottom: 1000 }, box, view, false);
  assert.ok(inside(whole, box, view), 'nowhere beside it: still inside');
  assert.deepStrictEqual(T.place(null, box, view, false), { x: 610, y: 360 }, 'nothing to point at: the middle');
  assert.strictEqual(T.place(spots.left, box, view, true).x, T.place(spots.header, box, view, true).x, 'while the page changes with its buttons, it stays put');
});

test('tour: on a phone the box is at the end where it covers less, and what it points at is scrolled to the top', () => {
  const phone = { w: 375, h: 812 }, wide = { w: 351, h: 280 };
  assert.strictEqual(T.place({ left: 0, top: 10, right: 375, bottom: 300 }, wide, phone, false).y, 812 - 280 - 12, 'at the foot');
  assert.strictEqual(T.place({ left: 0, top: 600, right: 375, bottom: 780 }, wide, phone, false).y, 12, 'at the top');
  assert.strictEqual(T.place({ left: 0, top: 200, right: 375, bottom: 500 }, wide, phone, false).y, 812 - 280 - 12, 'clear of the foot: there, though it is above the middle');
  assert.ok(T.scrollBy({ top: 300, bottom: 600 }, 0, phone) > 0, 'to the top though all of it shows');
});

test('tour: the ring keeps inside the window; the page scrolls only when it has to', () => {
  assert.deepStrictEqual(T.ring({ left: 100, top: 100, right: 200, bottom: 150 }, view), { left: 94, top: 94, right: 206, bottom: 156 });
  const edge = T.ring({ left: 0, top: 0, right: 1600, bottom: 60 }, view);
  assert.ok(edge.left > 0 && edge.top > 0 && edge.right < 1600);
  assert.strictEqual(T.ring({ left: 100, top: 1200, right: 200, bottom: 1300 }, view), null, 'off the screen');
  assert.strictEqual(T.ring(null, view), null);
  assert.strictEqual(T.scrollBy({ top: 200, bottom: 500 }, 120, view), 0);
  assert.strictEqual(T.scrollBy({ top: 50, bottom: 200 }, 120, view), Math.round(125 - (120 + 1000) / 2), 'under the bars: to the middle of what is left');
  assert.ok(T.scrollBy({ top: 1100, bottom: 3000 }, 120, view) < 1100 - 120, 'too tall: its head under the bars');
  assert.strictEqual(T.scrollBy(null, 120, view), 0);
});
