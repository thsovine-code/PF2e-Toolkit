/* The overhead strip's three Owlbear pages. background.html (loaded for the whole time the room is open) runs strip-core.js;
 * strip.html is the strip it opens over the map; window.html (the extension's button) has the settings. The two others only
 * show what the background page tells them and ask it for changes, over a BroadcastChannel: they share an origin inside the
 * Owlbear tab. */
import { createOwlbear } from '../player/owlbear/obr-client.js?v=9861a5bb';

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
    if (m.type === 'act') strip.act(m);
    if (m.type === 'table') strip.table(m);
  };
  obr.onReady(() => {
    strip = CORE.start({ obr, url: new URL('strip.html', window.location.href).href, readPrefs: () => prefs, send: (state) => bc.postMessage({ type: 'state', state }), say: (m) => bc.postMessage(Object.assign({ type: 'said' }, m)) });
  });
}

/* The other two: shown is what the background page said last. */
let shown = null;
function follow(draw, said) {
  bc.onmessage = (ev) => { const m = ev.data || {}; if (m.type === 'state') { shown = m.state; draw(shown); } if (m.type === 'said' && said && shown) said(m); };
  bc.postMessage({ type: 'state?' });
}
const change = (part) => { if (shown) bc.postMessage({ type: 'settings', prefs: Object.assign({}, shown.prefs, part) }); };

if (mode === 'panel') {
  const row = $('row'), name = $('name'), tiles = new Map();
  let over = null;                               // the tile pointed at, till another one is or the pointer leaves the strip
  let editing = null;                            // { id, what: 'name' | 'hp' | 'init' } while something is typed
  const act = (what, id, value) => bc.postMessage({ type: 'act', act: what, id, value });
  const point = (id) => { if (over !== id) { over = id; label(); } };
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const hpText = (t) => (t.hp ? t.hp.now + '/' + t.hp.max + (t.hp.temp ? ' +' + t.hp.temp : '') : '');

  /* One portrait. Kept from one drawing to the next, so its picture doesn't blink and it can grow into its turn. */
  function tileFor(t) {
    let li = tiles.get(t.id);
    if (!li) {
      li = make('li', 'tile');
      const bar = make('div', 'bar'), hit = make('button', 'hit');
      bar.append(make('i', ''));
      hit.type = 'button';
      li.append(make('span', 'letter'), make('div', 'hurt'), bar, make('span', 'init'), make('span', 'skull', '\u2620\uFE0E'), hit);
      li.addEventListener('mouseenter', () => point(t.id));
      hit.addEventListener('focus', () => point(t.id));
      hit.addEventListener('click', () => act('go', t.id));
      li.addEventListener('contextmenu', (ev) => { ev.preventDefault(); openMenu(t.id, ev); });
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
    li.className = ['tile', 's-' + t.side, t.active && 'active', t.acted && 'acted', t.hidden && 'hidden-one', (t.down || t.dead) && 'down', t.hurt !== null && 'has-bar'].filter(Boolean).join(' ');
    li.querySelector('.letter').textContent = t.name.slice(0, 1).toUpperCase();
    li.querySelector('.hurt').style.height = (t.hurt || 0) + '%';
    const bar = li.querySelector('.bar');
    bar.hidden = t.hurt === null;
    bar.className = 'bar' + (t.hurt > 75 ? ' low' : t.hurt > 50 ? ' half' : '');
    bar.firstChild.style.width = (100 - (t.hurt || 0)) + '%';
    li.querySelector('.init').textContent = t.init === null ? '' : t.init;
    li.querySelector('.init').hidden = t.init === null;
    li.querySelector('.skull').hidden = !t.dead;
    li.querySelector('.hit').setAttribute('aria-label', [t.name, t.init !== null && 'initiative ' + t.init, t.hp ? t.hp.now + ' of ' + t.hp.max + ' hit points' : t.hurt !== null && 'about ' + (100 - t.hurt) + '% health', t.dead ? 'dead' : t.down && 'down', t.hidden && 'hidden from players', t.acted && 'has acted'].filter(Boolean).join(', '));
    if (t.active) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');
    return li;
  }
  function defeatedTile(names) {
    let li = tiles.get('defeated');
    if (!li) {
      li = make('li', 'tile gone');
      li.append(make('span', 'skull', '\u2620\uFE0E'), make('span', 'count'));
      li.addEventListener('mouseenter', () => point('defeated'));
      li.addEventListener('contextmenu', (ev) => ev.preventDefault());
      tiles.set('defeated', li);
    }
    li.querySelector('.count').textContent = names.length;
    li.setAttribute('aria-label', 'Defeated: ' + names.join(', '));
    return li;
  }

  /* One name at a time, under its portrait: the one pointed at, else the one whose turn it is. Drawn again only when it says
   * something else, so a button is never swapped under a click. */
  let labelled = '';
  function label() {
    if (!shown || shown.prefs.folded) return;
    const v = shown.view, t = v.tiles.find((x) => x.id === over) || (over === 'defeated' && v.defeated.length ? null : v.tiles.find((x) => x.active));
    const id = t ? t.id : over, says = JSON.stringify(t ? [t.id, t.name, t.hp, t.hidden, t.edit, t.active] : [id, v.defeated]);
    if (says !== labelled) {
      labelled = says;
      name.textContent = '';
      name.classList.toggle('turn', !!t && t.active);
      if (t) {
        const part = (what, cls, text, tip) => {
          const e = make(t.edit ? 'button' : 'span', cls, text);
          if (t.edit) { e.type = 'button'; e.title = tip; e.onclick = () => edit(t.id, what); }
          name.append(e);
        };
        part('name', '', t.name, 'Change the name');
        if (t.hp) part('hp', 'more', hpText(t), 'Change the Hit Points');
        else if (t.edit && t.hurt === null) part('hp', 'more', '+ HP', 'Give it Hit Points');
        if (t.hidden) name.append(make('span', 'more', 'hidden'));
      } else if (tiles.has(id)) name.append(make('span', '', 'Defeated: ' + v.defeated.join(', ')));
    }
    name.hidden = !!editing || !$('said').hidden || !tiles.has(id);
    under(name, id);
    if (editing) under($('edit'), editing.id);
  }
  /* Under a portrait, and inside the panel. */
  function under(e, id) {
    const li = tiles.get(id);
    if (!li || e.hidden) return;
    const a = li.getBoundingClientRect(), wide = e.offsetWidth, room = document.documentElement.clientWidth;
    e.style.left = Math.max(4, Math.min(room - wide - 4, a.left + a.width / 2 - wide / 2)) + 'px';
  }

  /* ----- typing: Enter or clicking away keeps it, Esc doesn't ----- */
  const typed = $('typed');
  function edit(id, what) {
    const t = shown.view.tiles.find((x) => x.id === id);
    if (!t || !t.edit) return;
    hush();
    editing = { id, what, was: what === 'name' ? t.name : what === 'init' && t.init !== null ? String(t.init) : '' };
    $('edit-what').textContent = what === 'name' ? 'Name' : t.name + (what === 'init' ? ' initiative' : t.hp ? ' ' + hpText(t) : ' HP');
    typed.className = what === 'name' ? '' : 'short';
    typed.placeholder = what === 'hp' ? (t.hp ? '-7 +5 30 t5' : '30 or 20/60') : '';
    typed.value = editing.was;
    $('edit').hidden = false;
    label();
    typed.focus();
    typed.select();
  }
  function done(keep) {
    if (!editing) return;
    const e = editing, value = typed.value.trim();
    editing = null;                              // first: hiding the box takes its focus, which asks for this again
    $('edit').hidden = true;
    if (keep && value && value !== e.was) act(e.what, e.id, value);
    label();
  }
  $('edit').addEventListener('submit', (ev) => { ev.preventDefault(); done(true); });
  typed.addEventListener('blur', () => done(true));
  typed.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); done(false); } });

  /* ----- a right-click on a portrait ----- */
  let menuFor = null;
  function openMenu(id, ev) {
    const t = shown.view.tiles.find((x) => x.id === id), menu = $('menu');
    if (!t || !t.edit) return closeMenu();
    done(true);
    menuFor = id;
    menu.hidden = false;
    const at = tiles.get(id).getBoundingClientRect(), x = ev.clientX || at.left, y = ev.clientY || at.top;        // (from the keyboard there is no place)
    menu.style.left = Math.max(4, Math.min(document.documentElement.clientWidth - menu.offsetWidth - 4, x)) + 'px';
    menu.style.top = Math.max(4, Math.min(document.documentElement.clientHeight - menu.offsetHeight - 4, y)) + 'px';
    $('menu-init').focus();
  }
  function closeMenu() { menuFor = null; $('menu').hidden = true; }
  $('menu-init').onclick = () => { const id = menuFor; closeMenu(); edit(id, 'init'); };
  $('menu-drop').onclick = () => { const id = menuFor; closeMenu(); act('drop', id); };
  $('menu').addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { const li = tiles.get(menuFor); closeMenu(); if (li) li.querySelector('.hit').focus(); }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); (document.activeElement === $('menu-init') ? $('menu-drop') : $('menu-init')).focus(); }
  });
  $('menu').addEventListener('contextmenu', (ev) => ev.preventDefault());
  document.addEventListener('pointerdown', (ev) => { if (!$('menu').contains(ev.target)) closeMenu(); });
  window.addEventListener('blur', closeMenu);    // a click on the map

  /* ----- how a change went, when it didn't ----- */
  let saidTimer = null;
  function hush() { clearTimeout(saidTimer); $('said').hidden = true; $('said').textContent = ''; }
  function told(m) {
    if (shown.prefs.folded) return;
    $('said').textContent = m.text;
    $('said').hidden = false;
    clearTimeout(saidTimer);
    saidTimer = setTimeout(() => { hush(); label(); }, 6000);
    label();
    under($('said'), tiles.has(m.id) ? m.id : (shown.view.tiles.find((x) => x.active) || {}).id);
  }
  $('said').hidden = true;
  $('open').addEventListener('mouseleave', () => { if (menuFor === null) point(null); });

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
    document.body.classList.toggle('flush', s.prefs.top === 0);
    if (editing && (folded || !v.tiles.some((t) => t.id === editing.id && t.edit))) done(false);
    if (menuFor !== null && (folded || !v.tiles.some((t) => t.id === menuFor && t.edit))) closeMenu();
    if (!folded) { toTurn(); label(); }
  }, told);
  $('fold').onclick = () => change({ folded: true });
  $('folded').onclick = () => change({ folded: false });
  row.addEventListener('scroll', () => { closeMenu(); label(); });
  row.addEventListener('wheel', (ev) => { if (row.scrollWidth > row.clientWidth) { ev.preventDefault(); row.scrollLeft += ev.deltaY || ev.deltaX; } }, { passive: false });
  window.addEventListener('resize', label);
}

if (mode === 'window') {
  /* The window is as high as what it shows, which is more for a GM. */
  let high = 0, open = false;
  function fit() {
    const h = Math.ceil(document.body.getBoundingClientRect().height);
    if (open && h && h !== high) { high = h; obr.action.setHeight(h).catch(() => { /* it scrolls */ }); }
  }
  obr.onReady(() => { open = true; fit(); });
  follow((s) => {
    const p = s.prefs, n = s.view.tiles.length + s.view.defeated.length;
    $('on').checked = p.on;
    for (const k of ['size', 'top']) { if (document.activeElement !== $(k)) $(k).value = p[k]; $(k + '-says').textContent = p[k] + ' px'; }
    $('as-player-row').hidden = s.role !== 'GM';
    $('as-player').checked = p.asPlayer;
    $('table').hidden = s.role !== 'GM';
    $('bars').checked = s.room.bars;
    fit();
    $('says').textContent = !n ? 'Nobody is in the turn order. The strip comes up once somebody is in Owlbear\'s Initiative Tracker.'
      : !p.on ? 'Off. There are ' + n + ' in the turn order.' : n + ' in the turn order' + (p.folded ? ', folded away.' : '.');
    $('error').textContent = s.error ? 'Owlbear didn\'t take that (' + s.error + ').' : '';
  });
  $('bars').onchange = (ev) => bc.postMessage({ type: 'table', bars: ev.target.checked });
  $('on').onchange = (ev) => change({ on: ev.target.checked });
  $('as-player').onchange = (ev) => change({ asPlayer: ev.target.checked });
  for (const k of ['size', 'top']) $(k).oninput = (ev) => change({ [k]: Number(ev.target.value) });
}
