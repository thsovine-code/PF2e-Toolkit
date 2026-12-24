/* A small client for the messages an Owlbear Rodeo extension exchanges with Owlbear, used in place of the
 * @owlbear-rodeo/sdk package so the companion runs no code from anywhere else. It follows the message names and shapes
 * of that package's version 3.1.0 (MIT licence, Owlbear Rodeo) and covers only what the companion, the strip and the GM Aid's
 * front door (gm-bridge) use. A trimmed copy of the PF2e GM Aid bridge's client (obr-bridge/obr-client.js).
 * Owlbear opens the page with ?obrref=<base64 "origin roomId">, then posts OBR_READY with a ref that every request
 * carries. A request posts { id, data, ref, nonce } to the parent; the answer comes back as <id>_RESPONSE<nonce> (or
 * _ERROR<nonce>). Messages are only taken from the parent window, and only when it is Owlbear Rodeo itself. */
const OWLBEAR_ORIGINS = ['https://www.owlbear.rodeo', 'https://owlbear.rodeo'];

function readRef() {
  const ref = new URLSearchParams(window.location.search).get('obrref');
  if (!ref) return { origin: '', roomId: '' };
  let text = '';
  try { text = atob(ref); } catch (e) { return { origin: '', roomId: '' }; }
  const parts = text.split(' ');
  return parts.length === 2 ? { origin: parts[0], roomId: parts[1] } : { origin: '', roomId: '' };
}

function makeNonce() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return '_' + window.crypto.randomUUID();
  return '_' + Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/* origins: the parents trusted to be Owlbear (the tests' stand-in page passes its own). */
export function createOwlbear(origins) {
  const { origin, roomId } = readRef();
  const available = (origins || OWLBEAR_ORIGINS).includes(origin);
  const listeners = new Map();
  let ref = null;
  let ready = false;

  const on = (id, fn) => { if (!listeners.has(id)) listeners.set(id, new Set()); listeners.get(id).add(fn); };
  const off = (id, fn) => { const set = listeners.get(id); if (set) set.delete(fn); };
  const emit = (id, data) => { const set = listeners.get(id); if (set) for (const fn of Array.from(set)) fn(data); };

  if (available) {
    window.addEventListener('message', (event) => {
      if (event.origin !== origin || event.source !== window.parent) return;
      const m = event.data;
      if (!m || typeof m !== 'object' || typeof m.id !== 'string') return;
      if (m.id === 'OBR_READY') { ready = true; ref = m.data && m.data.ref; }
      emit(m.id, m.data);
    });
  }

  function send(id, data, nonce) {
    if (!ref) throw new Error('Owlbear is not ready');
    window.parent.postMessage({ id, data, ref, nonce }, origin);
  }

  function call(id, data, timeout) {
    const nonce = makeNonce();
    return new Promise((resolve, reject) => {
      let timer = null;
      const done = () => { off(id + '_RESPONSE' + nonce, ok); off(id + '_ERROR' + nonce, fail); clearTimeout(timer); };
      const ok = (value) => { done(); resolve(value); };
      const fail = (err) => { done(); reject(err instanceof Error ? err : new Error(String((err && err.message) || err))); };
      on(id + '_RESPONSE' + nonce, ok);
      on(id + '_ERROR' + nonce, fail);
      timer = setTimeout(() => fail(new Error(id + ' took too long')), timeout || 5000);
      try { send(id, data, nonce); } catch (e) { fail(e); }
    });
  }

  function subscribe(subscribeId, eventId, unsubscribeId, pick, callback) {
    const handler = (data) => callback(pick(data));
    send(subscribeId, {});
    on(eventId, handler);
    return () => { try { send(unsubscribeId, {}); } catch (e) { /* gone */ } off(eventId, handler); };
  }

  const absolute = (url) => new URL(url, window.location.href).href;

  return {
    available,
    roomId,
    onReady(callback) {
      if (!available) return;
      if (ready) callback();
      else { const once = () => { off('OBR_READY', once); callback(); }; on('OBR_READY', once); }
    },
    player: {
      getRole: () => call('OBR_PLAYER_GET_ROLE', {}).then((r) => r.role),
      getName: () => call('OBR_PLAYER_GET_NAME', {}).then((r) => r.name),
      getId: () => call('OBR_PLAYER_GET_ID', {}).then((r) => r.id),
      getConnectionId: () => call('OBR_PLAYER_GET_CONNECTION_ID', {}).then((r) => r.connectionId),
      // This person themself, with { selection: [ids] | undefined }: what they have picked on the map.
      onChange: (cb) => subscribe('OBR_PLAYER_SUBSCRIBE', 'OBR_PLAYER_EVENT_CHANGE', 'OBR_PLAYER_UNSUBSCRIBE', (d) => d.player || {}, cb)
    },
    // The others in the room: [{ id, connectionId, role, name, ... }]. Who sent a broadcast is told by its connectionId.
    party: {
      getPlayers: () => call('OBR_PARTY_GET_PLAYERS', {}).then((r) => r.players || [])
    },
    // Messages between extensions in the room (Dice+, and damage for the GM Aid). A listener gets { data,
    // connectionId }: who sent it, set by Owlbear.
    broadcast: {
      send: (channel, data, destination) => call('OBR_BROADCAST_SEND_MESSAGE', { channel, data, options: { destination } }),
      on(channel, callback) {
        const id = 'OBR_BROADCAST_MESSAGE_' + channel;
        send('OBR_BROADCAST_SUBSCRIBE', { channel });
        on(id, callback);
        return () => { try { send('OBR_BROADCAST_UNSUBSCRIBE', { channel }); } catch (e) { /* gone */ } off(id, callback); };
      }
    },
    scene: {
      isReady: () => call('OBR_SCENE_IS_READY', {}).then((r) => r.ready),
      onReadyChange: (cb) => subscribe('OBR_SCENE_READY_SUBSCRIBE', 'OBR_SCENE_EVENT_READY_CHANGE', 'OBR_SCENE_READY_UNSUBSCRIBE', (d) => d.ready, cb)
    },
    // A page of the extension's own over the map (the overhead strip's), and the map's width to place it by.
    popover: {
      open: (popover) => call('OBR_POPOVER_OPEN', Object.assign({}, popover, { url: absolute(popover.url) })),
      close: (id) => call('OBR_POPOVER_CLOSE', { id })
    },
    viewport: {
      getWidth: () => call('OBR_VIEWPORT_GET_WIDTH', {}).then((r) => r.width),
      getHeight: () => call('OBR_VIEWPORT_GET_HEIGHT', {}).then((r) => r.height),
      getScale: () => call('OBR_VIEWPORT_GET_SCALE', {}).then((r) => r.scale),
      animateTo: (transform) => call('OBR_VIEWPORT_ANIMATE_TO', { transform })
    },
    // The extension's own window (its button's), and what is kept for the whole room.
    action: {
      setHeight: (height) => call('OBR_ACTION_SET_HEIGHT', { height }),
      isOpen: () => call('OBR_ACTION_GET_IS_OPEN', {}).then((r) => r.isOpen),
      onOpenChange: (cb) => subscribe('OBR_ACTION_IS_OPEN_SUBSCRIBE', 'OBR_ACTION_IS_OPEN_EVENT_CHANGE', 'OBR_ACTION_IS_OPEN_UNSUBSCRIBE', (d) => d.isOpen, cb)
    },
    room: {
      getMetadata: () => call('OBR_ROOM_GET_METADATA', {}).then((r) => r.metadata || {}),
      setMetadata: (update) => call('OBR_ROOM_SET_METADATA', { update }),
      onMetadataChange: (cb) => subscribe('OBR_ROOM_METADATA_SUBSCRIBE', 'OBR_ROOM_METADATA_EVENT_CHANGE', 'OBR_METADATA_ROOM_UNSUBSCRIBE', (d) => d.metadata || {}, cb),
      getPermissions: () => call('OBR_ROOM_GET_PERMISSIONS', {}).then((r) => r.permissions || []),
      onPermissionsChange: (cb) => subscribe('OBR_ROOM_PERMISSIONS_SUBSCRIBE', 'OBR_ROOM_PERMISSIONS_EVENT_CHANGE', 'OBR_PERMISSIONS_ROOM_UNSUBSCRIBE', (d) => d.permissions || [], cb)
    },
    // A button of ours beside one of Owlbear's own tools, which is how an extension gets a key (the strip's turn keys).
    tool: {
      createAction: (a) => call('OBR_TOOL_ACTION_CREATE', { id: a.id, shortcut: a.shortcut, icons: a.icons.map((i) => Object.assign({}, i, { icon: absolute(i.icon) })), disabled: a.disabled }),
      removeAction: (id) => call('OBR_TOOL_ACTION_REMOVE', { id }),
      onAction: (cb) => on('OBR_TOOL_ACTION_EVENT_CLICK', (d) => cb(d && d.id))
    },
    notify: (message, variant) => call('OBR_NOTIFICATION_SHOW', { message, variant }),
    items: {
      getAll: () => call('OBR_SCENE_ITEMS_GET_ALL_ITEMS', {}).then((r) => r.items || []),
      get: (ids) => call('OBR_SCENE_ITEMS_GET_ITEMS', { ids }).then((r) => r.items || []),
      getBounds: (ids) => call('OBR_SCENE_ITEMS_GET_ITEM_BOUNDS', { ids }).then((r) => r.bounds),
      update: (updates) => (updates.length ? call('OBR_SCENE_ITEMS_UPDATE_ITEMS', { updates }) : Promise.resolve()),
      onChange: (cb) => subscribe('OBR_SCENE_ITEMS_SUBSCRIBE', 'OBR_SCENE_ITEMS_EVENT_CHANGE', 'OBR_SCENE_ITEMS_UNSUBSCRIBE', (d) => d.items || [], cb)
    },
    // Items only this browser sees (the turn pulse, the strip's names). Owlbear takes effects (shaders) here and nowhere else.
    local: {
      getAll: () => call('OBR_SCENE_LOCAL_GET_ALL_ITEMS', {}).then((r) => r.items || []),
      add: (items) => (items.length ? call('OBR_SCENE_LOCAL_ADD_ITEMS', { items }) : Promise.resolve()),
      remove: (ids) => (ids.length ? call('OBR_SCENE_LOCAL_DELETE_ITEMS', { ids }) : Promise.resolve())
    }
  };
}
