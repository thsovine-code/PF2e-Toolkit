/* The stand-in Owlbear room (dev-room.html): answers the companion's Owlbear messages the way Owlbear's SDK protocol
 * does (see obr-client.js), from a few tokens shaped like the PF2e GM Aid bridge's. */
(function () {
  const B = 'com.owlbear-rodeo-bubbles-extension/metadata', L = 'com.pf2e-gm-aid/link', T = 'com.pf2e-gm-aid/target';
  const SHOP = 'com.pf2e-gm-aid/shop', BUY = 'com.pf2e-gm-aid/buy', RESULT = 'com.pf2e-gm-aid/damage-result';
  const I = 'rodeo.owlbear.initiative-tracker/metadata';
  const tok = (id, name, meta, extra) => Object.assign({ id, type: 'IMAGE', layer: 'CHARACTER', name, visible: true, createdUserId: 'gm', metadata: meta }, extra || {});
  let items = [
    tok('t-bufor', 'Bufor Rutius', { [L]: { key: 'pc:bufor' }, [B]: { health: 68, 'max health': 68, 'temporary health': 0, 'armor class': 22 } }, { createdUserId: 'player-1' }),
    tok('t-ogre', 'Ogre Warrior', { [L]: { key: 'c:ogre1' }, [B]: { health: 50, 'max health': 50, 'temporary health': 0, 'armor class': 17, hide: false },
      [T]: { v: 1, stance: 'enemy', ac: 17, fortitude: 13, reflex: 6, will: 4, perception: 8, conditions: [], damage: 'ask', condSend: 'ask' } }),
    tok('t-gob', 'Goblin Warrior', { [L]: { key: 'c:gob1' }, [B]: { health: 6, 'max health': 6, 'armor class': 16, hide: true },
      [T]: { v: 1, stance: 'enemy', ac: 16, fortitude: null, reflex: null, will: null, perception: null, conditions: [] } }),
    tok('t-wolf', 'Wolf (GM\'s own token)', {}),
    tok('t-map', 'Lantern', {})
  ];
  // Initiative, as the GM Aid puts it in Owlbear's Initiative Tracker. The Ogre goes first.
  const INIT_COUNTS = { 't-ogre': '20', 't-bufor': '14', 't-wolf': '11', 't-gob': '8' };
  items = items.map((i) => (INIT_COUNTS[i.id] ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: { count: INIT_COUNTS[i.id], active: i.id === 't-ogre' } }) }) : i));
  const ref = 'dev-ref';
  const frames = [document.getElementById('background'), document.getElementById('popover')];
  const subs = new Set();       // frames subscribed to item changes
  const obrref = btoa(location.origin + ' dev-room-1');
  frames[0].src = 'background.html?obrref=' + encodeURIComponent(obrref);
  frames[1].src = 'popover.html?obrref=' + encodeURIComponent(obrref);
  for (const f of frames) f.addEventListener('load', () => f.contentWindow.postMessage({ id: 'OBR_READY', data: { ref } }, location.origin));

  const answer = (win, m, data) => win.postMessage({ id: m.id + '_RESPONSE' + m.nonce, data }, location.origin);
  const fail = (win, m, message) => win.postMessage({ id: m.id + '_ERROR' + m.nonce, data: { message } }, location.origin);
  function changed() {
    render();
    for (const w of subs) w.postMessage({ id: 'OBR_SCENE_ITEMS_EVENT_CHANGE', data: { items } }, location.origin);
  }
  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin) return;
    const m = ev.data, win = ev.source;
    if (!m || m.ref !== ref) return;
    switch (m.id) {
      case 'OBR_PLAYER_GET_ID': return answer(win, m, { id: 'player-1' });
      case 'OBR_PLAYER_GET_NAME': return answer(win, m, { name: 'Tess' });
      case 'OBR_PLAYER_GET_ROLE': return answer(win, m, { role: 'PLAYER' });
      case 'OBR_PLAYER_GET_CONNECTION_ID': return answer(win, m, { connectionId: 'conn-1' });
      // Broadcasts: taken and shown in the console. No Dice+ here, so the companion's rolls fall back to the page's
      // own after its 3-second ready check; damage for the GM Aid is logged, as there is no bridge to take it.
      case 'OBR_BROADCAST_SEND_MESSAGE': console.info('Broadcast on', m.data.channel, m.data.data); answer(win, m, {}); if (m.data.channel === BUY) sell(win, m.data.data); return;
      case 'OBR_BROADCAST_SUBSCRIBE': case 'OBR_BROADCAST_UNSUBSCRIBE': return;
      case 'OBR_SCENE_IS_READY': return answer(win, m, { ready: true });
      case 'OBR_SCENE_ITEMS_GET_ALL_ITEMS': return answer(win, m, { items });
      case 'OBR_SCENE_ITEMS_GET_ITEMS': return answer(win, m, { items: items.filter((i) => m.data.ids.includes(i.id)) });
      // No map is drawn here, so there is nothing for the turn ring's pulse to lie on.
      case 'OBR_SCENE_LOCAL_GET_ALL_ITEMS': return answer(win, m, { items: [] });
      case 'OBR_SCENE_LOCAL_ADD_ITEMS': case 'OBR_SCENE_LOCAL_DELETE_ITEMS': return answer(win, m, {});
      case 'OBR_SCENE_ITEMS_SUBSCRIBE': subs.add(win); return;
      case 'OBR_SCENE_ITEMS_UNSUBSCRIBE': subs.delete(win); return;
      case 'OBR_SCENE_ITEMS_UPDATE_ITEMS':
        // A player may change only a token they own (Owlbear's Owner Only).
        for (const u of m.data.updates) { const it = items.find((i) => i.id === u.id); if (!it || it.createdUserId !== 'player-1') return fail(win, m, 'permission'); }
        items = items.map((i) => { const u = m.data.updates.find((x) => x.id === i.id); return u ? Object.assign({}, i, u) : i; });
        answer(win, m, {});
        return changed();
      default: return;
    }
  });

  const edit = (id, fn) => { items = items.map((i) => (i.id === id ? fn(JSON.parse(JSON.stringify(i))) : i)); changed(); };
  document.getElementById('frighten').onclick = () => edit('t-ogre', (i) => { i.metadata[T].conditions = [{ key: 'frightened', value: 1 }]; i.metadata[T].ac = 16; i.metadata[T].will = 3; i.metadata[T].fortitude = 12; i.metadata[T].reflex = 5; i.metadata[T].perception = 7; return i; });
  document.getElementById('hide').onclick = () => edit('t-gob', (i) => { i.visible = !i.visible; return i; });
  // Next turn: the next visible token in the tracker, highest count first, round to the top.
  document.getElementById('next').onclick = () => {
    const order = items.filter((i) => i.metadata[I] && i.visible).sort((a, b) => Number(b.metadata[I].count) - Number(a.metadata[I].count));
    const at = order.findIndex((i) => i.metadata[I].active);
    const nextId = order[(at + 1) % order.length].id;
    items = items.map((i) => (i.metadata[I] ? Object.assign({}, i, { metadata: Object.assign({}, i.metadata, { [I]: { count: i.metadata[I].count, active: i.id === nextId } }) }) : i));
    changed();
  };
  // The live encounter over: no turn order, and the creatures' target data off, as the GM Aid leaves them. Again: back on.
  let kept = null;
  document.getElementById('fight').onclick = () => {
    const now = items;
    items = kept || items.map((i) => { const m = Object.assign({}, i.metadata); delete m[I]; if (m[T]) m[T] = { v: 1, off: true }; return Object.assign({}, i, { metadata: m }); });
    kept = kept ? null : now;
    changed();
  };
  document.getElementById('hurt-pc').onclick = () => edit('t-bufor', (i) => { i.metadata[B].health = Math.max(0, i.metadata[B].health - 5); return i; });
  // A shop as the GM Aid opens it, on a PC's token; what is bought is sold here, as the GM Aid would.
  const WARES = [
    { id: 'i0', name: 'Charm of Resistance (Cold)', level: 6, cp: 24500, left: 1, group: 'Permanent Items', page: 'Equipment 3065' },
    { id: 'i1', name: 'Spellstriker Staff', level: 7, cp: 36000, left: 1, group: 'Permanent Items', page: 'Equipment 2258', for: 'Magus' },
    { id: 'i2', name: 'Wand of Fear', level: 3, cp: 6000, left: 1, group: 'Permanent Items' },
    { id: 'i3', name: 'Scroll of Ice Storm', level: 7, cp: 7000, left: null, group: 'Consumables', page: 'Spells 2001' },
    { id: 'i4', name: 'Healing Potion (Minor)', level: 1, cp: 400, left: 3, group: 'Consumables' },
    { id: 'i5', name: 'Arrows', level: 0, cp: 10, left: null, group: 'Consumables' },
    { id: 'i6', name: "The Baker's Best Pie", level: null, cp: 50, left: null, group: 'Consumables' }
  ];
  document.getElementById('shop').onclick = () => edit('t-bufor', (i) => { if (i.metadata[SHOP]) delete i.metadata[SHOP]; else i.metadata[SHOP] = { v: 1, id: 'dev-shop', name: 'The Gilded Hound', items: JSON.parse(JSON.stringify(WARES)) }; return i; });
  function sell(win, d) {
    const s = (items.find((i) => i.metadata[SHOP]) || { metadata: {} }).metadata[SHOP], x = s && s.items.find((y) => y.id === d.item), ok = !!x && (x.left === null || x.left >= d.n);
    if (ok && x.left !== null) edit('t-bufor', (i) => { i.metadata[SHOP].items.find((y) => y.id === d.item).left -= d.n; return i; });
    setTimeout(() => win.postMessage({ id: 'OBR_BROADCAST_MESSAGE_' + RESULT, data: { data: { id: d.id, ok, status: ok ? 'applied' : 'refused', message: ok ? '' : 'Sold out.' }, connectionId: 'gm' } }, location.origin), 400);
  }
  // Owlbear's own bubble editing: click a token's HP to type a new value, as a player or the GM would.
  function render() {
    document.getElementById('tokens').innerHTML = '';
    for (const i of items) {
      const b = i.metadata[B] || {}, t = i.metadata[T] || {};
      const tr = document.createElement('tr');
      const init = i.metadata[I];
      const cells = [(init && init.active ? '▶ ' : '') + i.name + (i.visible ? '' : ' (hidden)') + (init ? ' · init ' + init.count : ''), b.health === undefined ? '' : b.health + '/' + b['max health'] + (b['temporary health'] ? ' +' + b['temporary health'] : ''), t.ac || b['armor class'] || '', (t.conditions || []).map((c) => c.key + (c.value ? ' ' + c.value : '')).join(', ')];
      for (const c of cells) { const td = document.createElement('td'); td.textContent = c; tr.appendChild(td); }
      const td = document.createElement('td');
      if (b.health !== undefined) {
        const btn = document.createElement('button'); btn.type = 'button'; btn.textContent = 'Set HP';
        btn.onclick = () => { const v = prompt('HP for ' + i.name, b.health); if (v !== null && /^\d+$/.test(v.trim())) edit(i.id, (x) => { x.metadata[B].health = Number(v); return x; }); };
        td.appendChild(btn);
      }
      tr.appendChild(td);
      document.getElementById('tokens').appendChild(tr);
    }
  }
  render();
})();
