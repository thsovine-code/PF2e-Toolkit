/* The stand-in Owlbear room (dev-room.html): answers the strip's Owlbear messages the way Owlbear's SDK protocol does (see
 * player/owlbear/obr-client.js). ?role=GM or PLAYER. A panel is put where it is asked for when it is opened, and only then.
 * Tabs of it in one browser are one room: the tokens, the room's settings and broadcasts go from one to the others.
 * Local items are this tab's own: they go along with the token they are attached to, as Owlbear has it. Click a token to pick it.
 * The buttons extensions put beside a tool are at the foot of the map, with their keys, which work while this page has the keyboard.
 * "GM Aid runs the turns" plays its bridge: it passes the turn when the strip asks, and puts back what is changed otherwise.
 * Everyone in it is made up. */
(function () {
  const B = 'com.owlbear-rodeo-bubbles-extension/metadata', L = 'com.pf2e-gm-aid/link', T = 'com.pf2e-gm-aid/target', TURN = 'com.pf2e-gm-aid/turn';
  const I = 'rodeo.owlbear.initiative-tracker/metadata', STEP = 'com.pf2e-gm-aid/turn-step';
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
  // Where they stand on the map, and whose they are.
  items.forEach((i, n) => { i.position = { x: 200 + (n % 4) * 260, y: 330 + Math.floor(n / 4) * 170 }; i.createdUserId = i.id === 'kim' ? 'player-1' : 'gm-1'; });
  let round = 1, camera = { x: 0, y: 0 }, runs = false, room = {};
  try { room = JSON.parse(localStorage.getItem('strip-dev-room')) || {}; } catch (e) { /* none yet */ }
  const setActive = (id) => { items = items.map((i) => { const m = JSON.parse(JSON.stringify(i.metadata)); if (m[I]) m[I].active = i.id === id; if (m[TURN]) m[TURN].round = round; return Object.assign({}, i, { metadata: m }); }); };
  setActive('ogre');

  const ref = 'dev-ref', obrref = encodeURIComponent(btoa(location.origin + ' dev-room-1'));
  const src = (url) => url + (url.includes('?') ? '&' : '?') + 'obrref=' + obrref;
  const ready = (f) => f.addEventListener('load', () => f.contentWindow.postMessage({ id: 'OBR_READY', data: { ref } }, location.origin));
  for (const id of ['background', 'window']) { const f = document.getElementById(id); ready(f); f.src = src(id + '.html'); }

  const self = { id: role === 'GM' ? 'gm-1' : 'player-1', connectionId: role + '-' + Math.random().toString(36).slice(2, 8), role, name: role === 'GM' ? 'The GM' : 'Alex' };
  const others = new Map(), ears = new Map(), wire = new BroadcastChannel('strip-dev-room');
  const deliver = (channel, data, connectionId) => { for (const w of ears.get(channel) || []) w.postMessage({ id: 'OBR_BROADCAST_MESSAGE_' + channel, data: { data, connectionId } }, location.origin); };
  const share = () => wire.postMessage({ type: 'items', items, round });
  wire.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'here') { others.set(m.who.connectionId, m.who); if (m.ask) { wire.postMessage({ type: 'here', who: self }); share(); } }
    if (m.type === 'gone') others.delete(m.id);
    if (m.type === 'items') { items = m.items; round = m.round; changed(true); }
    if (m.type === 'room') { room = m.room; for (const w of rooms) w.postMessage({ id: 'OBR_ROOM_METADATA_EVENT_CHANGE', data: { metadata: room } }, location.origin); }
    if (m.type === 'say') deliver(m.channel, m.data, m.from);
  };
  window.addEventListener('pagehide', () => wire.postMessage({ type: 'gone', id: self.connectionId }));

  let locals = [], stood = new Map(), selection = [];
  const subs = new Set(), rooms = new Set(), players = new Set(), panels = new Map(), tools = new Map(), seen = {};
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
      case 'OBR_VIEWPORT_GET_HEIGHT': return answer({ height: window.innerHeight });
      case 'OBR_VIEWPORT_GET_SCALE': return answer({ scale: 1 });
      case 'OBR_VIEWPORT_ANIMATE_TO': camera = m.data.transform.position; draw(); return answer({});
      case 'OBR_ACTION_SET_HEIGHT': document.getElementById('window').style.height = m.data.height + 'px'; return answer({});
      case 'OBR_PLAYER_GET_ID': return answer({ id: self.id });
      case 'OBR_PARTY_GET_PLAYERS': return answer({ players: [...others.values()] });
      case 'OBR_BROADCAST_SUBSCRIBE': if (!ears.has(m.data.channel)) ears.set(m.data.channel, new Set()); ears.get(m.data.channel).add(win); return;
      case 'OBR_BROADCAST_SEND_MESSAGE':
        if ((m.data.options || {}).destination === 'LOCAL') {
          deliver(m.data.channel, m.data.data, self.connectionId);
          if (m.data.channel === STEP && runs && m.data.data.dir) setTimeout(() => { go(m.data.data.dir); deliver(STEP, { v: 1, id: m.data.data.id, status: 'applied', message: '' }, self.connectionId); }, 60);
          return answer({});
        }
        wire.postMessage({ type: 'say', channel: m.data.channel, data: m.data.data, from: self.connectionId }); return answer({});
      case 'OBR_ROOM_METADATA_SUBSCRIBE': rooms.add(win); return;
      case 'OBR_ROOM_GET_PERMISSIONS': return answer({ permissions: ['CHARACTER_UPDATE', 'CHARACTER_OWNER_ONLY'] });
      case 'OBR_ROOM_GET_METADATA': return answer({ metadata: room });
      // Kept in this browser, so a player's view (the role button) has what the GM set.
      case 'OBR_ROOM_SET_METADATA': room = Object.assign({}, room, m.data.update); localStorage.setItem('strip-dev-room', JSON.stringify(room)); wire.postMessage({ type: 'room', room }); answer({}); win.postMessage({ id: 'OBR_ROOM_METADATA_EVENT_CHANGE', data: { metadata: room } }, location.origin); return;
      case 'OBR_SCENE_ITEMS_GET_ITEMS': return answer({ items: items.filter((i) => m.data.ids.includes(i.id)) });
      case 'OBR_SCENE_ITEMS_GET_ITEM_BOUNDS': { const i = items.find((x) => m.data.ids.includes(x.id)); return answer({ bounds: { min: { x: i.position.x - 35, y: i.position.y - 35 }, max: { x: i.position.x + 35, y: i.position.y + 35 } } }); }
      case 'OBR_SCENE_ITEMS_UPDATE_ITEMS': {
        if (role !== 'GM' && m.data.updates.some((u) => (items.find((i) => i.id === u.id) || {}).createdUserId !== 'player-1')) return win.postMessage({ id: m.id + '_ERROR' + m.nonce, data: { message: 'No permission' } }, location.origin);
        const before = items;
        items = items.map((i) => Object.assign({}, i, m.data.updates.find((u) => u.id === i.id)));
        answer({});
        changed();
        // The GM Aid runs the turns and doesn't take initiative from Owlbear: a moment later it puts its own back.
        if (runs) setTimeout(() => { items = items.map((i) => { const was = before.find((b) => b.id === i.id); return i.metadata[L] && was ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: was.metadata[I] }) }) : i; }); changed(); }, 700);
        return;
      }
      case 'OBR_PLAYER_SUBSCRIBE': players.add(win); return;
      case 'OBR_TOOL_ACTION_CREATE': tools.set(m.data.id, Object.assign({ win }, m.data)); drawTools(); return answer({});
      case 'OBR_TOOL_ACTION_REMOVE': tools.delete(m.data.id); drawTools(); return answer({});
      case 'OBR_NOTIFICATION_SHOW': document.getElementById('notice').textContent = m.data.message; return answer({ id: 'n' });
      case 'OBR_SCENE_LOCAL_GET_ALL_ITEMS': return answer({ items: locals });
      case 'OBR_SCENE_LOCAL_ADD_ITEMS': locals = locals.concat(m.data.items); draw(); return answer({});
      case 'OBR_SCENE_LOCAL_DELETE_ITEMS': locals = locals.filter((i) => !m.data.ids.includes(i.id)); draw(); return answer({});
      case 'OBR_POPOVER_OPEN': openPanel(m.data); return answer({});
      case 'OBR_POPOVER_CLOSE': { const f = panels.get(m.data.id); if (f) { f.remove(); panels.delete(m.data.id); } return answer({}); }
      default: return;
    }
  });

  /* The buttons beside a tool, and their keys. */
  const useTool = (a) => a.win.postMessage({ id: 'OBR_TOOL_ACTION_EVENT_CLICK', data: { id: a.id, context: { activeTool: 'rodeo.owlbear.tool/move', metadata: {} }, elementId: 'x' } }, location.origin);
  function drawTools() {
    const bar = document.getElementById('tools');
    bar.textContent = '';
    for (const a of tools.values()) { const b = document.createElement('button'), img = document.createElement('img'); b.type = 'button'; img.src = a.icons[0].icon; img.alt = ''; b.append(img, a.icons[0].label + ' ' + a.shortcut); b.onclick = () => useTool(a); bar.append(b); }
  }
  window.addEventListener('keydown', (ev) => { for (const a of tools.values()) if (a.shortcut === (ev.code || { '[': 'BracketLeft', ']': 'BracketRight' }[ev.key])) useTool(a); });       // (a press made by a program may have no code)

  /* What Owlbear does with items attached to a token that moved, was hidden or has gone. */
  function attach() {
    const now = new Map(items.map((i) => [i.id, i]));
    locals = locals.filter((l) => now.has(l.attachedTo)).map((l) => {
      const i = now.get(l.attachedTo), was = stood.get(i.id) || i.position, dx = i.position.x - was.x, dy = i.position.y - was.y;
      const visible = (l.disableAttachmentBehavior || []).includes('VISIBLE') ? l.visible : i.visible !== false;
      return dx || dy || visible !== l.visible ? Object.assign({}, l, { visible, position: { x: l.position.x + dx, y: l.position.y + dy } }) : l;
    });
    stood = new Map(items.map((i) => [i.id, i.position]));
  }
  /* A pill or a line of text (strip/map-names.js), at its place on the map. */
  function drawLocal(map, l) {
    if (l.visible === false) return;
    const e = document.createElement('span'), s = l.type === 'TEXT' ? l.text.style : l.style;
    e.className = 'local';
    e.style.left = l.position.x + camera.x + 'px'; e.style.top = l.position.y + camera.y + 'px';
    if (l.type === 'TEXT') {
      e.textContent = l.text.plainText;
      e.style.width = l.text.width + 'px'; e.style.font = s.fontWeight + ' ' + s.fontSize + 'px/' + l.text.height + 'px Roboto, Arial, sans-serif'; e.style.color = s.fillColor; e.style.opacity = s.fillOpacity;
    } else {
      const at = l.commands.flatMap((c) => (c.length > 2 ? [c.slice(-2)] : []));
      e.style.width = Math.max(...at.map((p) => p[0])) + 'px'; e.style.height = Math.max(...at.map((p) => p[1])) + 'px'; e.style.borderRadius = '8px'; e.style.background = s.fillColor; e.style.opacity = s.fillOpacity;
    }
    map.appendChild(e);
  }
  function pick(ids) { selection = ids; for (const w of players) w.postMessage({ id: 'OBR_PLAYER_EVENT_CHANGE', data: { player: Object.assign({}, self, { selection: ids.length ? ids : undefined }) } }, location.origin); draw(); }
  function draw() {
    const map = document.getElementById('map');
    map.style.backgroundPosition = camera.x + 'px ' + camera.y + 'px';
    for (const e of [...map.querySelectorAll('.token, .local')]) e.remove();
    for (const i of items) {
      if (i.visible === false && role !== 'GM') continue;
      const e = document.createElement('span');
      // (The letters are the token's picture. A label of its own stands under it, as in Owlbear.)
      e.className = 'token' + (selection.includes(i.id) ? ' picked' : '') + (i.visible === false ? ' unseen' : ''); e.textContent = i.name.slice(0, 2);
      e.onclick = (ev) => { ev.stopPropagation(); pick([i.id]); };
      if (i.text && i.text.plainText) { const own = document.createElement('i'); own.textContent = i.text.plainText; e.appendChild(own); }
      e.style.left = i.position.x + camera.x + 'px'; e.style.top = i.position.y + camera.y + 'px';
      map.appendChild(e);
    }
    for (const l of locals) drawLocal(map, l);
  }
  const changed = (told) => { attach(); draw(); if (!told) share(); for (const w of subs) w.postMessage({ id: 'OBR_SCENE_ITEMS_EVENT_CHANGE', data: { items } }, location.origin); };
  const edit = (id, fn) => { items = items.map((i) => (i.id === id ? fn(JSON.parse(JSON.stringify(i))) : i)); changed(); };
  const active = () => items.find((i) => i.metadata[I] && i.metadata[I].active);
  const isDead = (i) => ((i.metadata[T] || {}).conditions || []).some((c) => c.key === 'dead');
  const button = (id, fn) => { document.getElementById(id).onclick = fn; };
  function go(dir) {
    const order = items.filter((i) => i.metadata[I] && !isDead(i)).sort((a, b) => Number(b.metadata[I].count) - Number(a.metadata[I].count));
    const at = order.findIndex((i) => i.metadata[I].active);
    if (dir > 0 && at === order.length - 1) round++;
    if (dir < 0 && at === 0) round = Math.max(1, round - 1);
    setActive(order[(at + dir + order.length) % order.length].id);
    changed();
  }
  button('next', () => go(1));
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
  button('runs', () => { runs = !runs; document.getElementById('runs').textContent = 'GM Aid runs the turns: ' + (runs ? 'yes' : 'no'); });
  attach();
  draw();
  wire.postMessage({ type: 'here', who: self, ask: true });
  let clicks = 0;
  document.getElementById('map').onclick = () => { pick([]); document.getElementById('clicks').textContent = 'Click the map: ' + (++clicks); };
})();
