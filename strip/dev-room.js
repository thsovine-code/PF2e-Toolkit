/* The stand-in Owlbear room (dev-room.html): answers the strip's Owlbear messages the way Owlbear's SDK protocol does (see
 * player/owlbear/obr-client.js). ?role=GM or PLAYER. A panel is put where it is asked for when it is opened, and only then.
 * Everyone in it is made up. */
(function () {
  const B = 'com.owlbear-rodeo-bubbles-extension/metadata', L = 'com.pf2e-gm-aid/link', T = 'com.pf2e-gm-aid/target', TURN = 'com.pf2e-gm-aid/turn';
  const I = 'rodeo.owlbear.initiative-tracker/metadata';
  const role = new URLSearchParams(location.search).get('role') === 'PLAYER' ? 'PLAYER' : 'GM';
  const face = (colour, hair) => 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 120"><rect width="100" height="120" fill="' + colour + '"/><path d="M10 120a40 44 0 0 1 80 0z" fill="#2c2f3a"/><circle cx="50" cy="48" r="24" fill="#d9b08c"/><path d="M24 46a26 28 0 0 1 52 0c-10-12-40-12-52 0z" fill="' + hair + '"/></svg>');
  const tok = (id, name, count, meta, url, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, position: { x: 0, y: 0 }, image: { url: url || '' },
    metadata: Object.assign({}, meta, count === null ? {} : { [I]: { count: String(count), active: false } }) }, extra || {});
  const pc = (id, hp, max, temp) => ({ [L]: { key: 'pc:' + id }, [B]: { health: hp, 'max health': max, 'temporary health': temp || 0, 'armor class': 20 }, [TURN]: { v: 1, round: 1, next: false } });
  const npc = (id, stance, hp, max, hide) => ({ [L]: { key: 'c:' + id }, [B]: { health: hp, 'max health': max, 'temporary health': 0, 'armor class': 17, hide: !!hide }, [T]: { v: 1, stance, conditions: [] } });
  let items = [
    tok('kim', 'Kim', 24, pc('kim', 51, 60, 5), face('#41618c', '#30231c')),
    tok('ogre', 'Ogre Warrior', 21, npc('ogre', 'enemy', 50, 50, true), face('#6b4a3a', '#1d1a17')),
    tok('tamsin', 'Tamsin Underhill', 18, pc('tamsin', 22, 48), face('#5d7a4c', '#b0622a')),
    tok('wolf', 'Wolf', 15, npc('wolf', 'ally', 20, 31), face('#7a7f87', '#c8ccd2')),
    tok('spy', 'Spy', 12, npc('spy', 'enemy', 30, 30, true), face('#443a5c', '#111111'), { visible: false }),
    tok('gob1', 'Goblin Warrior 1', 11, npc('gob1', 'enemy', 6, 6, true), 'https://localhost.invalid/no-such-picture.webp'),
    tok('gob2', 'Goblin Warrior 2', 11, npc('gob2', 'enemy', 6, 6, true)),
    tok('rook', 'Rook', 7, pc('rook', 0, 55), face('#7c5a86', '#ece3cf')),
    tok('hand', 'token-7', 5, {}, '', { text: { plainText: 'Merchant' } }),
    tok('barrel', 'Barrel', null, {})
  ];
  let round = 1;
  const setActive = (id) => { items = items.map((i) => { const m = JSON.parse(JSON.stringify(i.metadata)); if (m[I]) m[I].active = i.id === id; if (m[TURN]) m[TURN].round = round; return Object.assign({}, i, { metadata: m }); }); };
  setActive('ogre');

  const ref = 'dev-ref', obrref = encodeURIComponent(btoa(location.origin + ' dev-room-1'));
  const src = (url) => url + (url.includes('?') ? '&' : '?') + 'obrref=' + obrref;
  const ready = (f) => f.addEventListener('load', () => f.contentWindow.postMessage({ id: 'OBR_READY', data: { ref } }, location.origin));
  for (const id of ['background', 'window']) { const f = document.getElementById(id); ready(f); f.src = src(id + '.html'); }

  const subs = new Set(), panels = new Map(), seen = {};
  const log = (what) => { seen[what] = (seen[what] || 0) + 1; document.getElementById('log').textContent = 'You are ' + (role === 'GM' ? 'the GM' : 'a player') + '. Asked of Owlbear: ' + Object.entries(seen).map(([k, n]) => k + ' ' + n).join(', '); };
  function openPanel(p) {
    let f = panels.get(p.id);
    if (!f) { f = document.createElement('iframe'); f.className = 'popover'; f.title = p.id; ready(f); f.src = src(p.url); document.body.appendChild(f); panels.set(p.id, f); }
    f.style.width = p.width + 'px'; f.style.height = p.height + 'px';
    f.style.left = (p.anchorPosition.left - (p.transformOrigin.horizontal === 'CENTER' ? p.width / 2 : 0)) + 'px';
    f.style.top = p.anchorPosition.top + 'px';
  }
  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin) return;
    const m = ev.data, win = ev.source;
    if (!m || m.ref !== ref) return;
    const answer = (data) => win.postMessage({ id: m.id + '_RESPONSE' + m.nonce, data }, location.origin);
    log(m.id.replace(/^OBR_/, '').toLowerCase().replace(/_/g, ' '));
    switch (m.id) {
      case 'OBR_PLAYER_GET_ROLE': return answer({ role });
      case 'OBR_SCENE_IS_READY': return answer({ ready: true });
      case 'OBR_SCENE_ITEMS_GET_ALL_ITEMS': return answer({ items });
      case 'OBR_SCENE_ITEMS_SUBSCRIBE': subs.add(win); return;
      case 'OBR_VIEWPORT_GET_WIDTH': return answer({ width: window.innerWidth });
      case 'OBR_POPOVER_OPEN': openPanel(m.data); return answer({});
      case 'OBR_POPOVER_CLOSE': { const f = panels.get(m.data.id); if (f) { f.remove(); panels.delete(m.data.id); } return answer({}); }
      default: return;
    }
  });

  const changed = () => { for (const w of subs) w.postMessage({ id: 'OBR_SCENE_ITEMS_EVENT_CHANGE', data: { items } }, location.origin); };
  const edit = (id, fn) => { items = items.map((i) => (i.id === id ? fn(JSON.parse(JSON.stringify(i))) : i)); changed(); };
  const active = () => items.find((i) => i.metadata[I] && i.metadata[I].active);
  const isDead = (i) => ((i.metadata[T] || {}).conditions || []).some((c) => c.key === 'dead');
  const button = (id, fn) => { document.getElementById(id).onclick = fn; };
  button('next', () => {
    const order = items.filter((i) => i.metadata[I] && !isDead(i)).sort((a, b) => Number(b.metadata[I].count) - Number(a.metadata[I].count));
    const at = order.findIndex((i) => i.metadata[I].active);
    if (at === order.length - 1) round++;
    setActive(order[(at + 1) % order.length].id);
    changed();
  });
  button('hurt', () => { const a = active(); if (a && a.metadata[B]) edit(a.id, (i) => { const b = i.metadata[B]; b.health = Math.max(0, b.health - Math.ceil(b['max health'] / 4)); return i; }); });
  button('kill', () => { const a = active(); if (a && a.metadata[T]) edit(a.id, (i) => { i.metadata[B].health = 0; i.metadata[T].conditions = [{ key: 'dead', value: null }]; return i; }); });
  button('hide', () => edit('spy', (i) => { i.visible = !i.visible; return i; }));
  button('crowd', () => {
    const more = items.some((i) => i.id.startsWith('crowd'));
    items = more ? items.filter((i) => !i.id.startsWith('crowd')) : items.concat(Array.from({ length: 12 }, (_, n) => tok('crowd' + n, 'Skeleton Guard ' + (n + 1), 10 - n / 2, npc('crowd' + n, 'enemy', 4, 4, true))));
    changed();
  });
  button('move', () => { items = items.map((i) => Object.assign({}, i, { position: { x: i.position.x + 50, y: i.position.y } })); changed(); });
  let kept = null;
  const swap = (without) => { const now = items; items = kept || items.map((i) => { const m = Object.assign({}, i.metadata); for (const k of without) delete m[k]; return Object.assign({}, i, { metadata: m }); }); kept = kept ? null : now; changed(); };
  button('fight', () => swap([I]));
  button('plain', () => swap([L, T, TURN]));
  button('role', () => { location.search = '?role=' + (role === 'GM' ? 'PLAYER' : 'GM'); });
  let clicks = 0;
  document.getElementById('map').onclick = () => { document.getElementById('clicks').textContent = 'Click the map: ' + (++clicks); };
})();
