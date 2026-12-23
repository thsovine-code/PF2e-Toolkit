/* The overhead strip's three Owlbear pages. background.html (loaded for the whole time the room is open) runs strip-core.js;
 * strip.html is the strip it opens over the map; window.html (the extension's button) has the settings. The two others only
 * show what the background page tells them, over a BroadcastChannel: they share an origin inside the Owlbear tab. */
import { createOwlbear } from '../player/owlbear/obr-client.js?v=2350e0db';

// On this computer the stand-in room (dev-room.html, same origin) may play Owlbear too.
const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
const obr = createOwlbear(local ? ['https://www.owlbear.rodeo', 'https://owlbear.rodeo', window.location.origin] : undefined);
const mode = document.body.dataset.mode;
const bc = new BroadcastChannel('overhead-strip:' + obr.roomId);
const KEY = 'overhead-strip.prefs';
const $ = (id) => document.getElementById(id);

if (mode === 'background') {
  const CORE = window.OverheadStrip;
  let prefs = {}, strip = null;
  try { prefs = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* none saved, or storage blocked: the usual ones */ }
  bc.onmessage = (ev) => {
    const m = ev.data || {};
    if (!strip) return;
    if (m.type === 'state?') strip.again();
    if (m.type === 'settings') {
      prefs = CORE.prefsOf(m.prefs);
      try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* kept for this session only */ }
      strip.settings();
    }
  };
  obr.onReady(() => {
    strip = CORE.start({ obr, url: new URL('strip.html', window.location.href).href, readPrefs: () => prefs, send: (state) => bc.postMessage({ type: 'state', state }) });
  });
}

/* The other two: shown is what the background page said last. */
let shown = null;
function follow(draw) {
  bc.onmessage = (ev) => { const m = ev.data || {}; if (m.type === 'state') { shown = m.state; draw(shown); } };
  bc.postMessage({ type: 'state?' });
}
const change = (part) => { if (shown) bc.postMessage({ type: 'settings', prefs: Object.assign({}, shown.prefs, part) }); };

if (mode === 'panel') {
  const row = $('row'), name = $('name'), tiles = new Map();
  let over = null;                               // the tile pointed at
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const hpText = (t) => (t.hp ? t.hp.now + '/' + t.hp.max + (t.hp.temp ? ' +' + t.hp.temp : '') : '');

  /* One portrait. Kept from one drawing to the next, so its picture doesn't blink and it can grow into its turn. */
  function tileFor(t) {
    let li = tiles.get(t.id);
    if (!li) {
      li = make('li', 'tile');
      li.append(make('span', 'letter'), make('div', 'hurt'), make('span', 'init'), make('span', 'skull', '\u2620\uFE0E'));
      li.addEventListener('mouseenter', () => { over = t.id; label(); });
      li.addEventListener('mouseleave', () => { if (over === t.id) over = null; label(); });
      li.addEventListener('transitionend', label);
      tiles.set(t.id, li);
    }
    const url = t.url || '';
    if (li.dataset.url !== url) {
      li.dataset.url = url;
      const was = li.querySelector('img');
      if (was) was.remove();
      if (url) { const img = make('img', ''); img.alt = ''; img.draggable = false; img.onerror = () => img.remove(); img.src = url; li.querySelector('.letter').after(img); }
    }
    li.className = ['tile', 's-' + t.side, t.active && 'active', t.acted && 'acted', t.hidden && 'hidden-one', (t.down || t.dead) && 'down'].filter(Boolean).join(' ');
    li.querySelector('.letter').textContent = t.name.slice(0, 1).toUpperCase();
    li.querySelector('.hurt').style.height = (t.hurt || 0) + '%';
    li.querySelector('.init').textContent = t.init === null ? '' : t.init;
    li.querySelector('.init').hidden = t.init === null;
    li.querySelector('.skull').hidden = !t.dead;
    li.setAttribute('aria-label', [t.name, t.init !== null && 'initiative ' + t.init, t.hp && t.hp.now + ' of ' + t.hp.max + ' hit points', t.dead ? 'dead' : t.down && 'down', t.hidden && 'hidden from players', t.acted && 'has acted'].filter(Boolean).join(', '));
    if (t.active) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');
    return li;
  }
  function defeatedTile(names) {
    let li = tiles.get('defeated');
    if (!li) {
      li = make('li', 'tile gone');
      li.append(make('span', 'skull', '\u2620\uFE0E'), make('span', 'count'));
      li.addEventListener('mouseenter', () => { over = 'defeated'; label(); });
      li.addEventListener('mouseleave', () => { if (over === 'defeated') over = null; label(); });
      tiles.set('defeated', li);
    }
    li.querySelector('.count').textContent = names.length;
    li.setAttribute('aria-label', 'Defeated: ' + names.join(', '));
    return li;
  }

  /* One name at a time, under its portrait: the one pointed at, else the one whose turn it is. */
  function label() {
    if (!shown || shown.prefs.folded) return;
    const v = shown.view, t = v.tiles.find((x) => x.id === over) || (over === 'defeated' && v.defeated.length ? null : v.tiles.find((x) => x.active));
    const li = tiles.get(t ? t.id : over);
    if (!li) { name.textContent = ''; return; }
    name.textContent = t ? t.name : 'Defeated: ' + v.defeated.join(', ');
    name.classList.toggle('turn', !!t && t.active);
    const more = t ? [hpText(t), t.hidden && 'hidden'].filter(Boolean).join(' \u00b7 ') : '';
    if (more) name.append(make('span', '', more));
    const a = li.getBoundingClientRect(), wide = name.offsetWidth, room = document.documentElement.clientWidth;
    name.style.left = Math.max(4, Math.min(room - wide - 4, a.left + a.width / 2 - wide / 2)) + 'px';
  }

  /* The turn stays in sight in a row too long for the panel. */
  let turnWas = null;
  function toTurn() {
    const t = shown.view.tiles.find((x) => x.active), id = t ? t.id : null;
    if (id === turnWas) return;
    turnWas = id;
    const li = tiles.get(id);
    if (li && row.scrollWidth > row.clientWidth) row.scrollLeft = li.offsetLeft - row.offsetLeft - (row.clientWidth - li.offsetWidth) / 2;
  }

  follow((s) => {
    const v = s.view, folded = s.prefs.folded, active = v.tiles.find((t) => t.active);
    $('open').hidden = folded;
    $('folded').hidden = !folded;
    $('folded').textContent = [v.round && 'Round ' + v.round, active ? active.name : 'Turn order'].filter(Boolean).join(' \u00b7 ') + ' \u25be';
    document.documentElement.style.setProperty('--tile', s.look.tile + 'px');
    $('round').textContent = '';
    if (v.round) $('round').append('Round', make('b', '', v.round));
    const now = v.tiles.map(tileFor);
    if (v.defeated.length) now.push(defeatedTile(v.defeated));
    const keep = new Set(now);
    for (const [id, li] of tiles) if (!keep.has(li)) { li.remove(); tiles.delete(id); if (over === id) over = null; }
    now.forEach((li, i) => { if (row.children[i] !== li) row.insertBefore(li, row.children[i] || null); });
    if (!folded) { toTurn(); label(); }
  });
  $('fold').onclick = () => change({ folded: true });
  $('folded').onclick = () => change({ folded: false });
  row.addEventListener('scroll', label);
  row.addEventListener('wheel', (ev) => { if (row.scrollWidth > row.clientWidth) { ev.preventDefault(); row.scrollLeft += ev.deltaY || ev.deltaX; } }, { passive: false });
  window.addEventListener('resize', label);
}

if (mode === 'window') {
  follow((s) => {
    const p = s.prefs, n = s.view.tiles.length + s.view.defeated.length;
    $('on').checked = p.on;
    for (const k of ['size', 'top']) { if (document.activeElement !== $(k)) $(k).value = p[k]; $(k + '-says').textContent = p[k] + ' px'; }
    $('as-player-row').hidden = s.role !== 'GM';
    $('as-player').checked = p.asPlayer;
    $('says').textContent = !n ? 'Nobody is in the turn order. The strip comes up once somebody is in Owlbear\'s Initiative Tracker.'
      : !p.on ? 'Off. There are ' + n + ' in the turn order.' : n + ' in the turn order' + (p.folded ? ', folded away.' : '.');
    $('error').textContent = s.error ? 'Owlbear didn\'t open the strip (' + s.error + '). Trying again.' : '';
  });
  $('on').onchange = (ev) => change({ on: ev.target.checked });
  $('as-player').onchange = (ev) => change({ asPlayer: ev.target.checked });
  for (const k of ['size', 'top']) $(k).oninput = (ev) => change({ [k]: Number(ev.target.value) });
}
