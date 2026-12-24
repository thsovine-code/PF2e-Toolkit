/* The overhead strip's Owlbear pages. background.html (loaded for the whole time the room is open) runs strip-core.js;
 * strip.html is the strip it opens over the map, asks.html what players ask the GM for; window.html (the extension's button) has
 * the settings. The others only show what the background page tells them and ask it for changes, over a BroadcastChannel: they
 * share an origin inside the Owlbear tab. */
import { createOwlbear } from '../player/owlbear/obr-client.js?v=2ed08331';

// On this computer the stand-in room (dev-room.html, same origin) may play Owlbear too.
const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
const obr = createOwlbear(local ? ['https://www.owlbear.rodeo', 'https://owlbear.rodeo', window.location.origin] : undefined);
const mode = document.body.dataset.mode;
const KEY = 'overhead-strip.prefs';
const $ = (id) => document.getElementById(id);

/* A channel for this tab alone. A BroadcastChannel reaches every tab of the browser, and with the room open in two, each would do
 * what was typed in the other: damage twice. sessionStorage is the tab's own and its frames share it; the background page puts a
 * new name there each time it starts, and the frames already there hear of it. Without that storage it is the room's, as before. */
const TAB = 'overhead-strip.tab';
let bc = null, heard = null;
const post = (m) => bc.postMessage(m);
function join() {
  let tab = '';
  try {
    if (mode === 'background') sessionStorage.setItem(TAB, Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
    tab = sessionStorage.getItem(TAB) || '';
  } catch (e) { /* storage blocked */ }
  if (bc) bc.close();
  bc = new BroadcastChannel('overhead-strip:' + obr.roomId + ':' + tab);
  bc.onmessage = (ev) => { if (heard) heard(ev.data || {}); };
}
join();

if (mode === 'background') {
  const CORE = window.OverheadStrip;
  let prefs = {}, strip = null;
  try { prefs = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* none saved, or storage blocked: the usual ones */ }
  heard = (m) => {
    if (!strip) return;
    if (m.type === 'state?') strip.again();
    if (m.type === 'settings') {
      prefs = CORE.prefsOf(m.prefs);
      try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { /* kept for this session only */ }
      strip.settings();
    }
    if (m.type === 'act') strip.act(m);
    if (m.type === 'table') strip.table(m);
    if (m.type === 'decide') strip.decide(m);
    if (m.type === 'step') strip.step(m.dir);
  };
  obr.onReady(() => {
    strip = CORE.start({ obr, url: new URL('strip.html', window.location.href).href, asksUrl: new URL('asks.html', window.location.href).href, readPrefs: () => prefs, send: (state) => post({ type: 'state', state }), say: (m) => post(Object.assign({ type: 'said' }, m)) });
  });
}

/* The others: shown is what the background page said last. */
let shown = null;
function follow(draw, said) {
  heard = (m) => { if (m.type === 'state') { shown = m.state; draw(shown); } if (m.type === 'said' && said && shown) said(m); };
  post({ type: 'state?' });
  window.addEventListener('storage', (ev) => { if (ev.key === TAB) { join(); post({ type: 'state?' }); } });
}
const change = (part) => { if (shown) post({ type: 'settings', prefs: Object.assign({}, shown.prefs, part) }); };

/* The turn keys, while one of these pages has the keyboard: a click here takes it from the map, and Owlbear only hears its own. */
if (mode !== 'background') window.addEventListener('keydown', (ev) => {
  const dir = ev.key === ']' || ev.code === 'BracketRight' ? 1 : ev.key === '[' || ev.code === 'BracketLeft' ? -1 : 0;
  if (!dir || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey || !shown || shown.role !== 'GM' || !shown.prefs.keys) return;
  if (ev.target.matches && ev.target.matches('input:not([type=checkbox], [type=radio], [type=range])')) return;        // typed in a name
  ev.preventDefault();
  post({ type: 'step', dir });
});

if (mode === 'panel') {
  const row = $('row'), name = $('name'), tiles = new Map();
  let over = null;                               // the tile pointed at, till another one is or the pointer leaves the strip
  let editing = null;                            // { id, what: 'name' | 'hp' | 'init' } while something is typed
  const act = (what, id, value) => post({ type: 'act', act: what, id, value });
  const asks = () => shown.role !== 'GM';        // a player's change is asked of the GM first
  const point = (id) => { if (over !== id) { over = id; label(); } };
  const make = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const SIDES = { pc: 'Hero', enemy: 'Enemy', ally: 'Ally', neutral: 'Neutral' };       // those with a symbol in strip.html, in the GM Aid's words
  const hpText = (t) => (t.hp ? t.hp.now + '/' + t.hp.max + (t.hp.temp ? ' +' + t.hp.temp : '') : '');

  /* One portrait, with its name under it. Kept from one drawing to the next, so its picture doesn't blink and it can grow into its turn. */
  function tileFor(t) {
    let li = tiles.get(t.id);
    if (!li) {
      li = make('li', 'tile');
      const face = make('div', 'face'), bar = make('div', 'bar'), hit = make('button', 'hit'), cap = make('div', 'cap');
      bar.append(make('i', ''));
      hit.type = 'button';
      face.append(make('span', 'letter'), make('div', 'hurt'), bar, make('span', 'init'), make('span', 'skull', '\u2620\uFE0E'), hit);
      cap.append(make('span', 'cap-name'), make('span', 'cap-tail'));
      cap.setAttribute('aria-hidden', 'true');     // the portrait's button says it
      cap.addEventListener('click', () => edit(t.id, 'name'));
      li.append(face, cap);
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
    const asked = shown.waiting[t.id];
    const barred = shown.prefs.health === 'bar' && t.hurt !== null;       // else its wounds rise over the portrait: one or the other
    const picked = shown.picked.includes(t.id);
    li.className = ['tile', 's-' + t.side, picked && 'picked', asked && 'asked', t.active && 'active', t.acted && 'acted', t.hidden && 'hidden-one', (t.down || t.dead) && 'down', barred && 'has-bar', t.edit && 'may-edit'].filter(Boolean).join(' ');
    li.querySelector('.letter').textContent = t.name.slice(0, 1).toUpperCase();
    li.querySelector('.cap').hidden = !shown.prefs.names;
    li.querySelector('.hurt').style.height = (barred ? 0 : t.hurt || 0) + '%';
    const bar = li.querySelector('.bar');
    bar.hidden = !barred;
    bar.className = 'bar' + (t.hurt > 75 ? ' low' : t.hurt > 50 ? ' half' : '');
    bar.firstChild.style.width = (100 - (t.hurt || 0)) + '%';
    li.querySelector('.init').textContent = t.init === null ? '' : t.init;
    li.querySelector('.init').hidden = t.init === null;
    li.querySelector('.skull').hidden = !t.dead;
    li.querySelector('.hit').setAttribute('aria-label', [t.name, t.init !== null && 'initiative ' + t.init, t.hp ? t.hp.now + ' of ' + t.hp.max + ' hit points' : t.hurt !== null && 'about ' + (100 - t.hurt) + '% health', t.dead ? 'dead' : t.down && 'down', t.hidden && 'hidden from players', picked && 'picked on the map', t.acted && 'has acted', asked && 'asked the GM: ' + asked].filter(Boolean).join(', '));
    if (t.active) li.setAttribute('aria-current', 'true'); else li.removeAttribute('aria-current');
    return li;
  }
  /* The name under a portrait, once it is in the row. The number at the end stands by its word as long as the whole name fits; in one
   * cut short it is set apart, so that it still shows. */
  function fitName(li, t) {
    const key = [t.name, shown.look.tile, t.active].join('|'), text = li.querySelector('.cap-name'), tail = li.querySelector('.cap-tail');
    if (li.dataset.fitted === key) return;
    li.dataset.fitted = key;
    text.textContent = t.name;
    tail.textContent = '';
    if (!t.tail || text.scrollHeight <= text.clientHeight + 1) return;
    text.textContent = t.name.slice(0, -t.tail.length).trim();
    tail.textContent = t.tail;
  }
  function defeatedTile(names) {
    let li = tiles.get('defeated');
    if (!li) {
      li = make('li', 'tile gone');
      const face = make('div', 'face');
      face.append(make('span', 'skull', '\u2620\uFE0E'), make('span', 'count'));
      li.append(face);
      li.addEventListener('mouseenter', () => point('defeated'));
      li.addEventListener('contextmenu', (ev) => ev.preventDefault());
      tiles.set('defeated', li);
    }
    li.querySelector('.count').textContent = names.length;
    li.setAttribute('aria-label', 'Defeated: ' + names.join(', '));
    return li;
  }

  /* The whole name with the Hit Points, for one at a time, at the foot of the panel under its portrait: the one pointed at, else the
   * one whose turn it is. Drawn again only when it says something else, so a button is never swapped under a click. */
  let labelled = '';
  function label() {
    if (!shown || shown.prefs.folded) return;
    const v = shown.view, t = v.tiles.find((x) => x.id === over) || (over === 'defeated' && v.defeated.length ? null : v.tiles.find((x) => x.active));
    const id = t ? t.id : over, asked = t && shown.waiting[t.id], says = JSON.stringify(t ? [t.id, t.name, t.hp, t.hidden, t.edit, t.active, asks(), asked] : [id, v.defeated]);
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
        part('name', '', t.name, asks() ? 'Ask the GM for another name' : 'Change the name');
        if (t.hp) part('hp', 'more', hpText(t), asks() ? 'Ask the GM to change the Hit Points' : 'Change the Hit Points');
        else if (t.edit && t.hurt === null) part('hp', 'more', '+ HP', asks() ? 'Ask the GM to give it Hit Points' : 'Give it Hit Points');
        if (t.hidden) name.append(make('span', 'more', 'hidden'));
        if (asked) name.append(make('span', 'more wait', 'asked: ' + asked));
      } else if (tiles.has(id)) name.append(make('span', '', 'Defeated: ' + v.defeated.join(', ')));
    }
    name.hidden = !!editing || !$('said').hidden || !tiles.has(id);
    under(name, id);
    if (editing) under($('edit'), editing.id);
    aside();
  }
  /* The one whose turn it is stands so low that its own name is where that one is shown, or what is typed: it makes way for it. */
  function aside() {
    const li = row.querySelector('.active'), cap = li && li.querySelector('.cap');
    if (!cap || cap.hidden) return;
    const a = cap.getBoundingClientRect(), covers = (e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left < a.right && b.right > a.left; };
    cap.classList.toggle('aside', [name, $('edit'), $('said')].some(covers));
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
    $('menu-init').textContent = asks() ? 'Ask to set initiative' : 'Set initiative';
    $('menu-drop').textContent = asks() ? 'Ask to leave initiative' : 'Remove from initiative';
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

  /* ----- how a change went, when it didn't, or was asked for ----- */
  let saidTimer = null;
  function hush() { clearTimeout(saidTimer); $('said').hidden = true; $('said').textContent = ''; }
  function told(m) {
    if (shown.prefs.folded) return;
    $('said').textContent = m.text;
    $('said').classList.toggle('good', m.ok === true);
    $('said').hidden = false;
    clearTimeout(saidTimer);
    saidTimer = setTimeout(() => { hush(); label(); }, 6000);
    label();
    under($('said'), tiles.has(m.id) ? m.id : (shown.view.tiles.find((x) => x.active) || {}).id);
    aside();
  }
  $('said').hidden = true;
  $('open').addEventListener('mouseleave', () => { if (menuFor === null) point(null); });

  /* The turn stays in sight in a row too long for the panel, and so does the one just picked on the map. */
  let turnWas = null, pickedWas = null;
  function toTurn() {
    const t = shown.view.tiles.find((x) => x.active), id = t ? t.id : null, picked = shown.picked[0] || null;
    if (picked !== pickedWas) { pickedWas = picked; if (picked) bring(picked); }
    if (id === turnWas) return;
    turnWas = id;
    bring(id);
  }
  function bring(id) {
    const li = tiles.get(id);
    if (li && row.scrollWidth > row.clientWidth) row.scrollLeft = li.offsetLeft - row.offsetLeft - (row.clientWidth - li.offsetWidth) / 2;
  }

  follow((s) => {
    const v = s.view, folded = s.prefs.folded, active = v.tiles.find((t) => t.active);
    $('open').hidden = folded;
    $('folded').hidden = !folded;
    $('folded-round').textContent = v.round ? 'Round ' + v.round + ' \u00b7' : '';
    $('folded-round').hidden = !v.round;
    $('folded-name').textContent = active ? active.name : 'Turn order';
    // Whose turn it is at a glance. Nothing says so for a token the GM Aid doesn't know: no symbol then.
    const side = active && SIDES[active.side], mark = $('folded-side');
    mark.toggleAttribute('hidden', !side);
    mark.setAttribute('class', 'side s-' + (side ? active.side : 'other'));
    mark.setAttribute('aria-label', side || '');
    mark.firstElementChild.setAttribute('href', side ? '#side-' + active.side : '');
    document.documentElement.style.setProperty('--tile', s.look.tile + 'px');
    $('round').textContent = '';
    if (v.round) $('round').append('Round', make('b', '', v.round));
    const now = v.tiles.map(tileFor);
    if (v.defeated.length) now.push(defeatedTile(v.defeated));
    const keep = new Set(now);
    for (const [id, li] of tiles) if (!keep.has(li)) { li.remove(); tiles.delete(id); if (over === id) over = null; }
    now.forEach((li, i) => { if (row.children[i] !== li) row.insertBefore(li, row.children[i] || null); });
    if (!folded && s.prefs.names) for (const t of v.tiles) fitName(tiles.get(t.id), t);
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

if (mode === 'asks') {
  const rows = new Map();
  /* One request. Kept from one drawing to the next, so a button is never swapped under a click. */
  function rowFor(a) {
    let li = rows.get(a.id);
    if (!li) {
      li = document.createElement('li');
      const text = document.createElement('span');
      li.append(text);
      for (const [yes, label] of [[true, 'Apply'], [false, 'No']]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.className = yes ? 'yes' : '';
        // The next request moves up under the pointer: a double click must not answer that one as well.
        b.onclick = (ev) => { if (ev.detail < 2) post({ type: 'decide', id: a.id, yes }); };
        li.append(b);
      }
      rows.set(a.id, li);
    }
    const says = a.name + ': ' + a.text, text = li.firstChild;
    text.textContent = '';
    const by = document.createElement('b');
    by.textContent = a.by;
    text.append(by, a.error ? ' ' + a.error : ' asks for ' + says);
    text.classList.toggle('bad', !!a.error);
    text.title = a.by + ' asks for ' + says + (a.error ? '\n' + a.error : '');
    for (const b of li.querySelectorAll('button')) b.setAttribute('aria-label', b.textContent + ': ' + a.by + ', ' + says);
    return li;
  }
  follow((s) => {
    const now = s.asks.map(rowFor), keep = new Set(now);
    for (const [id, li] of rows) if (!keep.has(li)) { li.remove(); rows.delete(id); }
    now.forEach((li, i) => { if ($('asks').children[i] !== li) $('asks').insertBefore(li, $('asks').children[i] || null); });
  });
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
    $('health-' + p.health).checked = true;
    $('names').checked = p.names;
    $('map-names').checked = p.mapNames;
    $('as-player-row').hidden = s.role !== 'GM';
    $('as-player').checked = p.asPlayer;
    $('keys-row').hidden = $('keys-help').hidden = s.role !== 'GM';
    $('keys').checked = p.keys;
    $('table').hidden = s.role !== 'GM';
    $('bars').checked = s.room.bars;
    $('asks-gm').hidden = s.role !== 'GM';
    $('asks-player').hidden = s.role === 'GM';
    fit();
    $('says').textContent = !n ? 'Nobody is in the turn order. The strip comes up once somebody is in Owlbear\'s Initiative Tracker.'
      : !p.on ? 'Off. There are ' + n + ' in the turn order.' : n + ' in the turn order' + (p.folded ? ', folded away.' : '.');
    $('error').textContent = s.error ? 'Owlbear didn\'t take that (' + s.error + ').' : s.unnamed && p.mapNames ? 'Owlbear didn\'t take the names on the map (' + s.unnamed + ').' : s.unkeyed && p.keys ? 'Owlbear didn\'t take the turn keys (' + s.unkeyed + '). They still work after a click on the strip.' : '';
  });
  $('bars').onchange = (ev) => post({ type: 'table', bars: ev.target.checked });
  $('on').onchange = (ev) => change({ on: ev.target.checked });
  for (const k of ['fill', 'bar']) $('health-' + k).onchange = () => change({ health: k });
  $('names').onchange = (ev) => change({ names: ev.target.checked });
  $('map-names').onchange = (ev) => change({ mapNames: ev.target.checked });
  $('as-player').onchange = (ev) => change({ asPlayer: ev.target.checked });
  $('keys').onchange = (ev) => change({ keys: ev.target.checked });
  for (const k of ['size', 'top']) $(k).oninput = (ev) => change({ [k]: Number(ev.target.value) });
}
