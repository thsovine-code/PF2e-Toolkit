/* The overhead strip: an Owlbear Rodeo extension that shows the turn order across the top of the map as portraits, with
 * how hurt each one is. A test version: it only reads. It takes everything from what is on the tokens already, so it works
 * with the PF2e GM Aid and the Bone Ledger as they are, and with neither:
 *   - Owlbear's Initiative Tracker's { count, active }: who is in the order and whose turn it is;
 *   - Stat Bubbles for D&D's { health, 'max health', 'temporary health', hide };
 *   - the GM Aid's link, target and turn data, when there: whose side a token is on, who is dead, and the round.
 * (player/src/owlbear.js reads all of these.) Everyone runs their own copy: nothing is written to the map.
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
  const MAX_TILES = 60;

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const metaOf = (item) => (isObj(item && item.metadata) ? item.metadata : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  const within = (v, lo, hi, usual) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : usual);

  /* ----- what each person set for their own screen ----- */
  const SIZE = { min: 40, max: 110, usual: 64 }, TOP = { min: 0, max: 400, usual: 56 };
  /** The settings, whatever was saved: { on, size (a portrait's width), top (from the top of the map), folded, asPlayer }. */
  function prefsOf(raw) {
    const p = isObj(raw) ? raw : {};
    return { on: p.on !== false, size: within(p.size, SIZE.min, SIZE.max, SIZE.usual), top: within(p.top, TOP.min, TOP.max, TOP.usual), folded: p.folded === true, asPlayer: p.asPlayer === true };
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
   * What this person may see of the turn order. gm: whether they are a GM (anything else counts as a player).
   * Returns { round (a number, or null when nothing says), tiles, defeated: [names] }. A tile: { id, name, url, init, side,
   * active, acted (its turn has been this round), hidden (the players can't see the token), hp ({ now, max, temp }, or null: it
   * has none or the GM hides it), hurt (0 to 100, or null), down (at 0 HP), dead }.
   * Players get no hidden token at all, and of a token whose numbers are hidden only its name and turn: the panel is never
   * given what they shouldn't see. The dead come out of the row, as in the GM Aid, but for one whose turn it is.
   */
  function view(items, gm) {
    const list = (items || []).filter((i) => OB.isToken(i) && (gm || i.visible !== false)), byId = new Map(list.map((i) => [i.id, i]));
    const covered = new Set();
    for (const i of items || []) { const m = metaOf(i)[MARK]; if (isObj(m) && m.kind === 'dead' && typeof m.token === 'string') covered.add(m.token); }
    // The order is the Bone Ledger's (the GM Aid's for ties). It leaves out what players can't see, which a GM should have.
    const order = OB.turnOrder(gm ? list.map((i) => (i.visible === false ? Object.assign({}, i, { visible: true }) : i)) : list);
    const at = order.findIndex((e) => e.active), tiles = [], defeated = [];
    order.forEach((e, n) => {
      const item = byId.get(e.id), b = OB.bubblesOf(item), side = sideOf(item), t = metaOf(item)[OB.TARGET];
      const max = num(b['max health']), now = num(b.health), told = max !== null && max > 0 && now !== null && (gm || b.hide !== true);
      const dead = covered.has(e.id) || (isObj(t) && Array.isArray(t.conditions) && t.conditions.some((c) => c && c.key === 'dead'));
      const active = n === at;
      if (dead && !active) { defeated.push(nameOf(item)); return; }
      const count = parseFloat(e.count);
      tiles.push({ id: e.id, name: nameOf(item), url: pictureOf(item), init: Number.isFinite(count) ? count : null, side, active, acted: at >= 0 && n < at,
        hidden: item.visible === false, hp: told ? { now, max, temp: Math.max(0, num(b['temporary health']) || 0) } : null,
        hurt: told ? Math.round((1 - Math.min(1, Math.max(0, now / max))) * 100) : null, down: told && now <= 0, dead });
    });
    let round = null;
    for (const i of list) { round = OB.roundOf(i); if (round) break; }
    return { round, tiles: tiles.slice(0, MAX_TILES), defeated };
  }
  const shows = (v) => v.tiles.length > 0;

  /* ----- how big the panel is -----
   * The panel takes the clicks meant for the map under it, so it is no bigger than what it shows. */
  const GAP = 6, PAD = 8, SIDE = 52, NAME_H = 34, TALL = 1.56, WIDE = 1.2, LEAST = 34, ROOM = 0.8;
  const FOLDED = { width: 240, height: 32 };
  /** { tile (a portrait's width), width, height } for a view, on a map `across` pixels wide. Portraits shrink to fit before the
   * row has to scroll. */
  function layout(v, prefs, across) {
    const room = Math.max(260, Math.floor((across > 0 ? across : 1280) * ROOM));
    if (prefs.folded) return { tile: prefs.size, width: Math.min(FOLDED.width, room), height: FOLDED.height };
    const n = v.tiles.length + (v.defeated.length ? 1 : 0), slack = PAD * 2 + SIDE * 2 + (n - 1) * GAP;
    const wide = v.tiles.some((t) => t.active) ? WIDE - 1 : 0;
    const tile = Math.max(LEAST, Math.min(prefs.size, Math.floor((room - slack) / (n + wide))));
    return { tile, width: Math.min(room, Math.ceil(tile * (n + wide) + slack)), height: Math.ceil(tile * TALL) + NAME_H + PAD };
  }

  /* ----- the background page ----- */
  const RESIZE_MS = 2000, RETRY_MS = 3000;
  /**
   * Keeps the strip over the map while there is a turn order. opts:
   *   obr: { player: { getRole }, items: { getAll, onChange }, scene: { isReady, onReadyChange }, popover: { open, close },
   *        viewport: { getWidth } } (promises, as the Owlbear client gives them);
   *   url: the panel's page;  readPrefs(): the saved settings;
   *   send(state): to the panel and the extension's window: { view, look (layout), prefs, gm (what the view is for), role, error };
   *   resizeMs: how often to look whether the browser window changed size (Owlbear doesn't say).
   * Returns { settings() (they were changed), again() (somebody wants the state), stop() }.
   */
  function start(opts) {
    const obr = opts.obr;
    let items = [], role = null, ready = false, across = 0, open = null, shown = '', error = '', stopped = false;
    let busy = null, again = false, retry = null;
    const seesAll = (prefs) => role === 'GM' && !prefs.asPlayer;
    function state() {
      const prefs = prefsOf(opts.readPrefs()), gm = seesAll(prefs), v = view(ready ? items : [], gm);
      return { view: v, look: layout(v, prefs, across), prefs, gm, role, error };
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
      try { ready = await obr.scene.isReady(); items = ready ? await obr.items.getAll() : []; } catch (e) { ready = false; items = []; }
      await measure();
      return place();
    }
    obr.items.onChange((list) => { items = list; ready = true; place(); });
    obr.scene.onReadyChange((r) => { if (r) load(); else { ready = false; items = []; place(); } });
    const watch = setInterval(async () => { if (open && await measure()) place(); }, opts.resizeMs || RESIZE_MS);
    const started = load();
    return {
      started,
      settings: () => place(),
      again: () => { tell(true); },
      stop() { stopped = true; clearInterval(watch); clearTimeout(retry); return place(); }
    };
  }

  return { POPOVER, SIZE, TOP, prefsOf, view, layout, start };
});
