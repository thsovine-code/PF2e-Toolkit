/* The overhead strip: an Owlbear Rodeo extension that shows the turn order across the top of the map as portraits, with
 * how hurt each one is, and changes a token's Hit Points, name and initiative from there. A test version. It keeps nothing of
 * its own on the tokens: it reads and writes what is there already, so it works with the PF2e GM Aid and the Bone Ledger as
 * they are, and with neither:
 *   - Owlbear's Initiative Tracker's { count, active }: who is in the order and whose turn it is;
 *   - Stat Bubbles for D&D's { health, 'max health', 'temporary health', hide };
 *   - the GM Aid's link, target and turn data, when there: whose side a token is on, who is dead, and the round.
 * (player/src/owlbear.js reads all of these.) Everyone runs their own copy. What a GM sets for the whole table is in the
 * room's metadata (ROOM).
 *
 * The background page (start) is the only one that listens to Owlbear, which sends every item on the map with each change.
 * It works out the tiles, opens the strip's panel over the map and hands them to it; the panel only draws.
 * No Owlbear calls here (given as obr), so it can be tested in Node; strip.js wires it up. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../player/src/owlbear'));
  else root.OverheadStrip = factory(root.BLOwlbear);
})(typeof self !== 'undefined' ? self : this, function (OB) {
  const MARK = 'com.pf2e-gm-aid/mark';           // the GM Aid's grey cover on the dead: { token, kind: 'dead' }
  const POPOVER = 'com.pf2e-toolkit.strip/strip';
  const ROOM = 'com.pf2e-toolkit.strip/room';     // ours, on the room: { v, bars }, what the GM set for everybody (roomOf)
  const MAX_TILES = 60;

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const metaOf = (item) => (isObj(item && item.metadata) ? item.metadata : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  const within = (v, lo, hi, usual) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : usual);

  /* ----- what each person set for their own screen ----- */
  const SIZE = { min: 40, max: 110, usual: 64 }, TOP = { min: 0, max: 400, usual: 0 }, OLD_TOP = 56, PREFS_V = 2;
  /** The settings, whatever was saved: { v, on, size (a portrait's width), top (from the top of the map), folded, asPlayer }.
   * The first version began 56 px down and saved that with any other setting, so there it counts as never set. */
  function prefsOf(raw) {
    const p = isObj(raw) ? raw : {}, top = p.v === undefined && p.top === OLD_TOP ? undefined : p.top;
    return { v: PREFS_V, on: p.on !== false, size: within(p.size, SIZE.min, SIZE.max, SIZE.usual), top: within(top, TOP.min, TOP.max, TOP.usual), folded: p.folded === true, asPlayer: p.asPlayer === true };
  }
  /** What the GM set for the whole table, from the room's metadata: { bars: players get a health bar, without numbers, for the
   * tokens whose Hit Points the GM hides }. */
  function roomOf(metadata) {
    const r = isObj(metadata) && isObj(metadata[ROOM]) ? metadata[ROOM] : {};
    return { bars: r.bars === true };
  }

  /* ----- who may change what ----- */
  /** Whether this person may change a token from the strip. who: { gm, id (their player id), can: [the room's permissions] }.
   * A GM any; a player what Owlbear lets them change, but of tokens that aren't their own no GM Aid creature and none whose
   * Hit Points are hidden from them. (Owlbear has the last word: it refuses the change.) */
  function mayEdit(item, who) {
    if (who.gm) return true;
    const can = who.can || [], kind = item.layer === 'MOUNT' ? 'MOUNT' : 'CHARACTER', mine = !!who.id && item.createdUserId === who.id;
    if (!can.includes(kind + '_UPDATE')) return false;
    return mine || (!can.includes('CHARACTER_OWNER_ONLY') && !(OB.linkOf(item) || '').startsWith('c:') && OB.bubblesOf(item).hide !== true);
  }

  /* ----- changes -----
   * Each takes the token as it is now and gives { update: what to write, for Owlbear }, { error: why not, in words }, or {} when
   * there is nothing to change. The rest of the token is kept. */
  const write = (item, key, value) => {
    const metadata = Object.assign({}, metaOf(item));
    if (value === undefined) delete metadata[key]; else metadata[key] = value;
    return { update: { id: item.id, type: item.type, metadata } };
  };
  /** What was typed for Hit Points: as in the Bone Ledger "-7" damage, "+5" healing, "30" sets them, "t5" temporary ones;
   * and "20/60" sets the maximum too. { kind: 'damage' | 'heal' | 'set' | 'temp', n } or { kind: 'both', n, max }, or null. */
  function parseHp(text) {
    const s = String(text === null || text === undefined ? '' : text).toLowerCase().replace(/\s+/g, '').replace(/^\u2212/, '-');
    let m;
    if ((m = /^(\d{1,5})\/(\d{1,5})$/.exec(s))) return Number(m[2]) > 0 ? { kind: 'both', n: Number(m[1]), max: Number(m[2]) } : null;
    if ((m = /^(?:t|temp)(\d{1,5})$/.exec(s) || /^(\d{1,5})(?:t|temp)$/.exec(s))) return { kind: 'temp', n: Number(m[1]) };
    if ((m = /^([-+=]?)(\d{1,5})$/.exec(s))) return { kind: { '-': 'damage', '+': 'heal' }[m[1]] || 'set', n: Number(m[2]) };
    return null;
  }
  /** Damage comes off temporary Hit Points first; healing and a set number stop at the maximum; of two lots of temporary Hit
   * Points the higher stays, and "t0" takes them away. A token with none yet gets its maximum from the first number. */
  function changeHp(item, text) {
    const p = parseHp(text), b = OB.bubblesOf(item), had = num(b['max health']);
    if (!p) return { error: 'Type -7, +5, 30, t5 (temporary) or 20/60.' };
    let max = had !== null && had > 0 ? had : null, now = num(b.health), temp = Math.max(0, num(b['temporary health']) || 0);
    if (p.kind === 'both') { max = p.max; now = Math.min(p.n, p.max); }
    else if (max === null) {
      if (p.kind !== 'set' || !p.n) return { error: 'It has no Hit Points yet. Type its maximum first: 30, or 20/60.' };
      max = now = p.n;
    } else {
      if (now === null) now = max;
      if (p.kind === 'damage') { const first = Math.min(temp, p.n); temp -= first; now = Math.max(0, now - (p.n - first)); }
      if (p.kind === 'heal') now = Math.max(now, Math.min(max, now + p.n));
      if (p.kind === 'set') now = Math.min(max, p.n);
      if (p.kind === 'temp') temp = p.n ? Math.max(temp, p.n) : 0;
    }
    if (b.health === now && b['max health'] === max && (num(b['temporary health']) || 0) === temp) return {};
    return write(item, OB.BUBBLES, Object.assign({}, b, { health: now, 'max health': max, 'temporary health': temp }));
  }
  /** A new name: on its label, if it has one (that is what the map shows), and as the token's own name, which the Bone Ledger
   * and the GM Aid read. A PC with a label keeps its own name: their player's Bone Ledger finds the token by it. */
  function changeName(item, text) {
    const name = String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) return { error: 'A token needs a name.' };
    if (name === nameOf(item)) return {};
    const update = { id: item.id, type: item.type }, label = isObj(item.text) && typeof item.text.plainText === 'string' && item.text.plainText.trim() !== '';
    if (label) update.text = Object.assign({}, item.text, { plainText: name, richText: [{ type: 'paragraph', children: [{ text: name }] }] });
    if (!label || !(OB.linkOf(item) || '').startsWith('pc:')) update.name = name;
    return { update };
  }
  function changeInit(item, text) {
    const s = String(text === null || text === undefined ? '' : text).replace(/\s+/g, '').replace(/^\u2212/, '-').replace(',', '.'), cur = OB.initOf(item);
    if (!/^[-+]?\d{1,3}(\.\d{1,2})?$/.test(s)) return { error: 'Initiative is a number.' };
    const count = String(Number(s));
    return cur && cur.count === count ? {} : write(item, OB.INIT, Object.assign({}, metaOf(item)[OB.INIT], { count, active: !!cur && cur.active }));
  }
  /** Out of the turn order. Was it its turn, the turn goes to the next one, or Owlbear's Initiative Tracker would start again
   * at the top; only a GM, who may change that one too. items: the whole map. { updates: [...] }. */
  function dropInit(items, item, who) {
    if (!OB.initOf(item)) return { updates: [] };
    const updates = [write(item, OB.INIT, undefined).update], order = OB.turnOrder((items || []).map((i) => Object.assign({}, i, { visible: true })));
    const at = order.findIndex((e) => e.id === item.id && e.active), next = at >= 0 && order.length > 1 ? items.find((i) => i.id === order[(at + 1) % order.length].id) : null;
    if (next && who.gm) updates.push(write(next, OB.INIT, Object.assign({}, metaOf(next)[OB.INIT], { active: true })).update);
    return { updates };
  }

  /* The GM Aid keeps its own tokens as it has them: one from before its bridge 29 (or with its setting off) puts an initiative changed here back a moment
   * later. What a token holds of what can be changed, to notice that and say so rather than let the change just vanish. */
  const KEPT = { hp: 'Hit Points', max: 'maximum Hit Points', temp: 'temporary Hit Points', init: 'initiative' };
  function kept(item) {
    const b = OB.bubblesOf(item), i = OB.initOf(item);
    return { hp: num(b.health), max: num(b['max health']), temp: num(b['temporary health']) || 0, init: i ? i.count : null };
  }

  /* ----- the tiles ----- */
  /** What a token is called: its label on the map if it has one, as the Initiative Tracker does. */
  function nameOf(item) {
    const label = isObj(item.text) && typeof item.text.plainText === 'string' ? item.text.plainText.trim() : '';
    return (label || String(item.name || '').trim() || 'Unnamed').slice(0, 60);
  }
  /** A token's picture, if it is one a page may show: from a secure address, or in the item itself. */
  function pictureOf(item) {
    const url = isObj(item.image) ? item.image.url : null;
    return typeof url === 'string' && /^(https:\/\/|data:image\/)/i.test(url) ? url : null;
  }
  /** Whose side a token is on: 'pc', 'enemy', 'ally' or 'neutral' where the GM Aid says, else 'other'. */
  function sideOf(item) {
    const key = OB.linkOf(item) || '';
    if (key.startsWith('pc:')) return 'pc';
    const t = metaOf(item)[OB.TARGET];
    if (!key.startsWith('c:') || !isObj(t) || t.off === true || t.hidden === true) return 'other';
    return ['enemy', 'ally', 'neutral'].includes(t.stance) ? t.stance : 'enemy';
  }
  /**
   * What this person may see of the turn order. gm: whether they are a GM (anything else counts as a player). opts: { bars (as
   * roomOf), who (as mayEdit; without it nothing may be changed) }. Returns { round (a number, or null when nothing says), tiles, defeated: [names] }. A tile: { id, name, url, init, side,
   * active, acted (its turn has been this round), hidden (the players can't see the token), hp ({ now, max, temp }, or null: it
   * has none or the GM hides it), hurt (0 to 100, or null), down (at 0 HP), dead, edit (this person may change it) }.
   * Players get no hidden token at all, and of a token whose numbers are hidden only its name and turn: the panel is never
   * given what they shouldn't see. With bars they get how hurt it is too, to the nearest 5, so that damage dealt doesn't give the
   * total away; 0 and 100 stay for unhurt and down. The dead come out of the row, as in the GM Aid, but for one whose turn it is.
   */
  function view(items, gm, opts) {
    const bars = !!(opts && opts.bars), who = opts && opts.who;
    const list = (items || []).filter((i) => OB.isToken(i) && (gm || i.visible !== false)), byId = new Map(list.map((i) => [i.id, i]));
    const covered = new Set();
    for (const i of items || []) { const m = metaOf(i)[MARK]; if (isObj(m) && m.kind === 'dead' && typeof m.token === 'string') covered.add(m.token); }
    // The order is the Bone Ledger's (the GM Aid's for ties). It leaves out what players can't see, which a GM should have.
    const order = OB.turnOrder(gm ? list.map((i) => (i.visible === false ? Object.assign({}, i, { visible: true }) : i)) : list);
    const at = order.findIndex((e) => e.active), tiles = [], defeated = [];
    order.forEach((e, n) => {
      const item = byId.get(e.id), b = OB.bubblesOf(item), side = sideOf(item), t = metaOf(item)[OB.TARGET];
      const max = num(b['max health']), now = num(b.health), has = max !== null && max > 0 && now !== null, told = has && (gm || b.hide !== true), bar = told || (has && bars);
      const dead = covered.has(e.id) || (isObj(t) && Array.isArray(t.conditions) && t.conditions.some((c) => c && c.key === 'dead'));
      const active = n === at;
      if (dead && !active) { defeated.push(nameOf(item)); return; }
      const count = parseFloat(e.count);
      tiles.push({ id: e.id, name: nameOf(item), url: pictureOf(item), init: Number.isFinite(count) ? count : null, side, active, acted: at >= 0 && n < at,
        hidden: item.visible === false, hp: told ? { now, max, temp: Math.max(0, num(b['temporary health']) || 0) } : null,
        hurt: bar ? hurtOf(now, max, !told) : null, down: bar && now <= 0, dead, edit: !!who && mayEdit(item, who) });
    });
    let round = null;
    for (const i of list) { round = OB.roundOf(i); if (round) break; }
    return { round, tiles: tiles.slice(0, MAX_TILES), defeated };
  }
  const shows = (v) => v.tiles.length > 0;
  function hurtOf(now, max, rough) {
    const part = (1 - Math.min(1, Math.max(0, now / max))) * 100;
    return !rough || part <= 0 || part >= 100 ? Math.round(part) : Math.min(95, Math.max(5, Math.round(part / 5) * 5));
  }

  /* ----- how big the panel is -----
   * The panel takes the clicks meant for the map under it, so it is no bigger than what it shows. */
  const GAP = 6, PAD = 8, SIDE = 52, NAME_H = 34, TALL = 1.56, WIDE = 1.2, LEAST = 34, SHARE = 0.8;
  const FOLDED = { width: 240, height: 32 };
  /** { tile (a portrait's width), width, height } for a view, on a map `across` pixels wide. Portraits shrink to fit before the
   * row has to scroll. */
  function layout(v, prefs, across) {
    const room = Math.max(260, Math.floor((across > 0 ? across : 1280) * SHARE));
    if (prefs.folded) return { tile: prefs.size, width: Math.min(FOLDED.width, room), height: FOLDED.height };
    const n = v.tiles.length + (v.defeated.length ? 1 : 0), slack = PAD * 2 + SIDE * 2 + (n - 1) * GAP;
    const wide = v.tiles.some((t) => t.active) ? WIDE - 1 : 0;
    const tile = Math.max(LEAST, Math.min(prefs.size, Math.floor((room - slack) / (n + wide))));
    return { tile, width: Math.min(room, Math.ceil(tile * (n + wide) + slack)), height: Math.ceil(tile * TALL) + NAME_H + PAD };
  }

  /* ----- the background page ----- */
  const RESIZE_MS = 2000, RETRY_MS = 3000, WATCH_MS = 8000;
  /**
   * Keeps the strip over the map while there is a turn order. opts:
   *   obr: { player: { getRole, getId }, room: { getMetadata, setMetadata, onMetadataChange, getPermissions, onPermissionsChange },
   *        items: { getAll, get, update, getBounds, onChange }, scene: { isReady, onReadyChange }, popover: { open, close },
   *        viewport: { getWidth, getHeight, getScale, animateTo } } (promises, as the Owlbear client gives them);
   *   url: the panel's page;  readPrefs(): the saved settings;
   *   send(state): to the panel and the extension's window: { view, look (layout), prefs, gm (what the view is for), role, room (roomOf), error };
   *   say({ id, ok, text }): how a change to a token went, for the panel: only when it didn't go, or was put back;
   *   resizeMs: how often to look whether the browser window changed size (Owlbear doesn't say).
   * Returns { settings() (they were changed), again() (somebody wants the state), stop(), and what the pages ask for:
   *   act({ act: 'go' | 'hp' | 'name' | 'init' | 'drop', id (the token's), value (what was typed) }), table({ bars }) (a GM's). }
   */
  function start(opts) {
    const obr = opts.obr;
    let items = [], role = null, ready = false, across = 0, open = null, shown = '', error = '', stopped = false;
    let busy = null, again = false, retry = null, me = '', can = [], room = roomOf(null), watched = null;
    const seesAll = (prefs) => role === 'GM' && !prefs.asPlayer;
    /* A GM looking at it as the players do may do what a player with no token of their own may. */
    const whoIs = (prefs) => (seesAll(prefs) ? { gm: true } : { gm: false, id: role === 'GM' ? '' : me, can });
    function state() {
      const prefs = prefsOf(opts.readPrefs()), gm = seesAll(prefs), v = view(ready ? items : [], gm, { bars: room.bars, who: whoIs(prefs) });
      return { view: v, look: layout(v, prefs, across), prefs, gm, role, room, error };
    }
    /* Tells the pages when something they show is different: not when a token was only moved. */
    function tell(force) {
      const s = state(), json = JSON.stringify(s);
      if (force || json !== shown) { shown = json; opts.send(s); }
      return s;
    }
    /* The panel as it should be: open or not, how big and where. One change at a time, and the newest state last. */
    function place() {
      if (busy) { again = true; return busy; }
      busy = (async () => {
        await null;                              // so busy is set before the end of this clears it, even with nothing to do
        do {
          again = false;
          const s = tell(false), want = !stopped && s.prefs.on && shows(s.view) ? { width: s.look.width, height: s.look.height, top: s.prefs.top, left: Math.round((across || 1280) / 2) } : null;
          try {
            if (!want) { if (open) { open = null; await obr.popover.close(POPOVER); } }
            else if (!open || ['top', 'left', 'width', 'height'].some((k) => open[k] !== want[k])) {
              // Owlbear can't move a panel. Opened again with the same id and address it is put right where it stands; were
              // only its width changed, it might not stay in the middle.
              await obr.popover.open({ id: POPOVER, url: opts.url, width: want.width, height: want.height, anchorReference: 'POSITION', anchorPosition: { left: want.left, top: want.top },
                anchorOrigin: { horizontal: 'CENTER', vertical: 'TOP' }, transformOrigin: { horizontal: 'CENTER', vertical: 'TOP' }, disableClickAway: true, hidePaper: true, marginThreshold: 0 });
              open = want;
            }
            if (error) { error = ''; tell(false); }
          } catch (e) {
            error = String((e && e.message) || e || 'No reason given').slice(0, 200);
            tell(false);
            clearTimeout(retry);
            if (!stopped) retry = setTimeout(place, opts.retryMs || RETRY_MS);
          }
        } while (again);
        busy = null;
      })();
      return busy;
    }
    async function measure() {
      try { const w = await obr.viewport.getWidth(); if (Number.isFinite(w) && w > 0 && w !== across) { across = w; return true; } } catch (e) { /* the last width, or a usual one, will do */ }
      return false;
    }
    async function load() {
      try { role = await obr.player.getRole(); } catch (e) { role = role || null; }        // not known: a player's view
      try { me = await obr.player.getId(); } catch (e) { /* nothing counts as their own then */ }
      try { can = await obr.room.getPermissions() || []; } catch (e) { /* what they may change isn't known: nothing */ }
      try { room = roomOf(await obr.room.getMetadata()); } catch (e) { /* as not set */ }
      try { ready = await obr.scene.isReady(); items = ready ? await obr.items.getAll() : []; } catch (e) { ready = false; items = []; }
      await measure();
      return place();
    }
    /* ----- what the pages ask for ----- */
    const say = (id, text) => { if (opts.say) opts.say({ id, ok: false, text }); return { ok: false, text }; };
    async function act(m) {
      const id = m && m.id;
      try {
        if (typeof id !== 'string' || !view(ready ? items : [], seesAll(prefsOf(opts.readPrefs()))).tiles.some((t) => t.id === id)) return say(id, 'That token isn\'t in the turn order any more.');
        if (m.act === 'go') return await go(id);
        const item = (await obr.items.get([id]))[0], who = whoIs(prefsOf(opts.readPrefs()));       // as it is now, not as last heard
        if (!item) return say(id, 'That token has gone.');
        if (!mayEdit(item, who)) return say(id, 'Only the GM can change that one.');
        const r = m.act === 'hp' ? changeHp(item, m.value) : m.act === 'name' ? changeName(item, m.value) : m.act === 'init' ? changeInit(item, m.value) : m.act === 'drop' ? dropInit(items, item, who) : {};
        if (r.error) return say(id, r.error);
        const updates = r.updates || (r.update ? [r.update] : []);
        if (updates.length) {
          const after = kept(Object.assign({}, item, updates[0])), was = kept(item);
          watched = OB.linkOf(item) ? { id, was, keys: Object.keys(was).filter((k) => was[k] !== after[k]), seen: false, until: Date.now() + (opts.watchMs || WATCH_MS) } : null;
          await obr.items.update(updates);
        }
        return { ok: true };
      } catch (e) {
        watched = null;
        return say(id, 'Owlbear didn\'t take that: ' + String((e && e.message) || e || 'no reason given').slice(0, 120));
      }
    }
    /* The map moves so the token is in the middle, as near or far as it was. */
    async function go(id) {
      const [b, w, h, scale] = await Promise.all([obr.items.getBounds([id]), obr.viewport.getWidth(), obr.viewport.getHeight(), obr.viewport.getScale()]);
      await obr.viewport.animateTo({ scale, position: { x: w / 2 - (b.min.x + b.max.x) / 2 * scale, y: h / 2 - (b.min.y + b.max.y) / 2 * scale } });
      return { ok: true };
    }
    /* Whether a change just made here shows, and then the old number is there again. */
    function lookBack() {
      if (!watched) return;
      const item = items.find((i) => i.id === watched.id);
      if (!item || Date.now() > watched.until) { watched = null; return; }
      const now = kept(item), back = watched.keys.filter((k) => now[k] === watched.was[k]);
      if (!watched.seen) { watched.seen = !back.length; return; }
      if (back.length) { const id = watched.id; watched = null; say(id, 'The GM Aid put its ' + KEPT[back[0]] + ' back. Change it there.'); }
    }
    async function table(change) {
      if (role !== 'GM') return { ok: false };
      const next = Object.assign({}, room, { bars: !!(change && change.bars) });
      try { await obr.room.setMetadata({ [ROOM]: Object.assign({ v: 1 }, next) }); room = next; error = ''; } catch (e) { error = String((e && e.message) || e || 'No reason given').slice(0, 200); }
      tell(true);
      return { ok: !error };
    }

    obr.items.onChange((list) => { items = list; ready = true; lookBack(); place(); });
    obr.room.onMetadataChange((m) => { room = roomOf(m); place(); });
    obr.room.onPermissionsChange((p) => { can = p || []; place(); });
    obr.scene.onReadyChange((r) => { if (r) load(); else { ready = false; items = []; place(); } });
    const watch = setInterval(async () => { if (open && await measure()) place(); }, opts.resizeMs || RESIZE_MS);
    const started = load();
    return {
      started,
      settings: () => place(),
      again: () => { tell(true); },
      act, table,
      stop() { stopped = true; clearInterval(watch); clearTimeout(retry); return place(); }
    };
  }

  return { POPOVER, ROOM, SIZE, TOP, prefsOf, roomOf, mayEdit, parseHp, changeHp, changeName, changeInit, dropInit, view, layout, start };
});
