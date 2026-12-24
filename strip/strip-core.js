/* The overhead strip: an Owlbear Rodeo extension that shows the turn order across the top of the map as portraits, with
 * how hurt each one is, and changes a token's Hit Points, name and initiative from there. A test version. It keeps nothing of
 * its own on the shared map: it reads and writes what is on the tokens already, so it works with the PF2e GM Aid and the Bone Ledger as
 * they are, and with neither:
 *   - Owlbear's Initiative Tracker's { count, active }: who is in the order and whose turn it is;
 *   - Stat Bubbles for D&D's { health, 'max health', 'temporary health', hide };
 *   - the GM Aid's link, target and turn data, when there: whose side a token is on, who is dead, and the round.
 * (player/src/owlbear.js reads all of these.) The names it puts under the tokens are on one's own screen only (map-names.js), and a
 * token picked on the map has its portrait lit up. Everyone runs their own copy. What a GM sets for the whole table is in the
 * room's metadata (ROOM).
 *
 * The background page (start) is the only one that listens to Owlbear, which sends every item on the map with each change.
 * It works out the tiles, opens the strip's panel over the map and hands them to it; the panel only draws.
 *
 * Only a GM's strip changes tokens. A player's asks for the change (ASK, a broadcast in the room), the GM's shows it in a panel
 * under the strip, and the GM applies it or says no (ANSWER).
 *
 * A GM has the keys ] and [ for the next turn and the one before (KEYS). While the GM Aid runs the fight it is asked to pass the
 * turn (STEP), since it counts the rounds and puts back a turn changed on the map; else the strip does.
 * No Owlbear calls here (given as obr), so it can be tested in Node; strip.js wires it up. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../player/src/owlbear'), require('./map-names'));
  else root.OverheadStrip = factory(root.BLOwlbear, root.OverheadNames);
})(typeof self !== 'undefined' ? self : this, function (OB, MN) {
  const MARK = 'com.pf2e-gm-aid/mark';           // the GM Aid's grey cover on the dead: { token, kind: 'dead' }
  const POPOVER = 'com.pf2e-toolkit.strip/strip';
  const ROOM = 'com.pf2e-toolkit.strip/room';     // ours, on the room: { v, bars }, what the GM set for everybody (roomOf)
  const ASK = 'com.pf2e-toolkit.strip/ask';       // a player's strip to the GMs': { v, id, act, token, value } (askOf)
  const ANSWER = 'com.pf2e-toolkit.strip/answer'; // a GM's back: { v, id, got } (the GM has it), { v, id, ok, text }, or { v, hello } (a GM's strip has just started)
  const ASKS = 'com.pf2e-toolkit.strip/asks';     // the panel of what players ask for, on a GM's screen
  const STEP = 'com.pf2e-gm-aid/turn-step';       // to the GM Aid's bridge in this same tab: { v, id, dir }, and back: { v, id, status, message } (its sync.js stepRequest)
  const MAX_TILES = 60, MAX_ASKS = 20;
  /* The turn keys, as Owlbear has them: each belongs to a button beside a tool, and works while that tool is the one in hand and
   * the map has the keyboard. The strip's own pages listen for the same keys (strip.js). They are the GM Aid's own. */
  const TOOLS = ['rodeo.owlbear.tool/move', 'rodeo.owlbear.tool/select'];
  const KEYS = [
    { id: 'com.pf2e-toolkit.strip/turn-before', dir: -1, shortcut: 'BracketLeft', label: 'Turn before', icon: 'turn-before.svg' },
    { id: 'com.pf2e-toolkit.strip/next-turn', dir: 1, shortcut: 'BracketRight', label: 'Next turn', icon: 'next-turn.svg' }
  ];

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const metaOf = (item) => (isObj(item && item.metadata) ? item.metadata : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  const within = (v, lo, hi, usual) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : usual);

  /* ----- what each person set for their own screen ----- */
  const SIZE = { min: 40, max: 110, usual: 64 }, TOP = { min: 0, max: 400, usual: 0 }, OLD_TOP = 56, PREFS_V = 2;
  /** The settings, whatever was saved: { v, on, size (a portrait's width), top (from the top of the map), health ('fill': wounds rise over the
   * portrait, 'bar': a bar along its foot), names (one under every portrait, not only under the one whose turn it is),
   * mapNames (and under their tokens on the map), keys (a GM's turn keys), folded, asPlayer }.
   * The first version began 56 px down and saved that with any other setting, so there it counts as never set. */
  function prefsOf(raw) {
    const p = isObj(raw) ? raw : {}, top = p.v === undefined && p.top === OLD_TOP ? undefined : p.top;
    return { v: PREFS_V, on: p.on !== false, size: within(p.size, SIZE.min, SIZE.max, SIZE.usual), top: within(top, TOP.min, TOP.max, TOP.usual), health: p.health === 'bar' ? 'bar' : 'fill', names: p.names !== false, mapNames: p.mapNames !== false, keys: p.keys !== false, folded: p.folded === true, asPlayer: p.asPlayer === true };
  }
  /** What the GM set for the whole table, from the room's metadata: { bars: players see how hurt a token is whose Hit Points
   * the GM hides, without the numbers }. */
  function roomOf(metadata) {
    const r = isObj(metadata) && isObj(metadata[ROOM]) ? metadata[ROOM] : {};
    return { bars: r.bars === true };
  }

  /* ----- who may change what ----- */
  /** Whether this person may change a token from the strip, or for a player: ask for it. who: { gm, id (their player id), can: [the
   * room's permissions] }. A GM any; a player what Owlbear lets them change, but of tokens that aren't their own no GM Aid
   * creature and none whose Hit Points are hidden from them. */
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
   * at the top. items: the whole map. { updates: [...] }. */
  function dropInit(items, item) {
    if (!OB.initOf(item)) return { updates: [] };
    const updates = [write(item, OB.INIT, undefined).update], order = OB.turnOrder((items || []).map((i) => Object.assign({}, i, { visible: true })));
    const at = order.findIndex((e) => e.id === item.id && e.active), next = at >= 0 && order.length > 1 ? items.find((i) => i.id === order[(at + 1) % order.length].id) : null;
    if (next) updates.push(write(next, OB.INIT, Object.assign({}, metaOf(next)[OB.INIT], { active: true })).update);
    return { updates };
  }

  /** The turn one on (dir 1) or one back (-1), for a GM: hidden tokens have theirs, the dead are passed over. With nobody's turn yet
   * it begins at the top, or going back at the bottom. items: the whole map. { updates: [...], to: the token's id }, or { error }. */
  function stepTurn(items, dir) {
    const covered = coveredIn(items), byId = new Map((items || []).filter(OB.isToken).map((i) => [i.id, i])), all = orderFor(Array.from(byId.values()), true);
    const order = all.filter((e) => e.active || !isDead(byId.get(e.id), covered)), at = order.findIndex((e) => e.active);
    if (!order.length) return { error: 'Nobody in the turn order can take a turn.' };
    const to = order[at < 0 ? (dir > 0 ? 0 : order.length - 1) : (at + dir + order.length) % order.length].id;
    return { to, updates: all.filter((e) => e.active !== (e.id === to)).map((e) => write(byId.get(e.id), OB.INIT, Object.assign({}, metaOf(byId.get(e.id))[OB.INIT], { active: e.id === to })).update) };
  }

  /* The GM Aid keeps its own tokens as it has them: one from before its bridge 29 (or with its setting off) puts an initiative changed here back a moment
   * later. What a token holds of what can be changed, to notice that and say so rather than let the change just vanish. */
  const KEPT = { hp: 'Hit Points', max: 'maximum Hit Points', temp: 'temporary Hit Points', init: 'initiative' };
  function kept(item) {
    const b = OB.bubblesOf(item), i = OB.initOf(item);
    return { hp: num(b.health), max: num(b['max health']), temp: num(b['temporary health']) || 0, init: i ? i.count : null };
  }

  /* ----- what a player asks for ----- */
  const ACTS = ['hp', 'name', 'init', 'drop'];
  /** A request as it came, put right: { v, id, act, token, value (what was typed) }, or null when it isn't one. Who asks is
   * never in it: Owlbear says whose connection it came from. */
  function askOf(m) {
    if (!isObj(m) || m.v !== 1 || !ACTS.includes(m.act) || [m.id, m.token].some((k) => typeof k !== 'string' || !k || k.length > 100)) return null;
    const value = m.act === 'drop' || (typeof m.value !== 'string' && typeof m.value !== 'number') ? '' : String(m.value).slice(0, 80).trim();
    return { v: 1, id: m.id, act: m.act, token: m.token, value: m.act === 'name' ? value.replace(/\s+/g, ' ').slice(0, 60) : value.replace(/\s+/g, '') };
  }
  /** The change itself: { act, value } on a token as it is now. As changeHp and the others. */
  function changeOf(item, m, items) {
    return m.act === 'hp' ? changeHp(item, m.value) : m.act === 'name' ? changeName(item, m.value) : m.act === 'init' ? changeInit(item, m.value) : m.act === 'drop' ? dropInit(items, item) : {};
  }
  const partly = (value) => ['damage', 'heal', 'temp'].includes((parseHp(value) || {}).kind);
  /** A request in short, for the player who made it: "-7", "initiative 12". */
  function brief(a) {
    return a.act === 'hp' ? a.value + (partly(a.value) ? '' : ' HP') : a.act === 'init' ? 'initiative ' + a.value : a.act === 'name' ? 'the name "' + a.value + '"' : 'out of initiative';
  }
  /** What it would do to the token as it is now, for the GM: "Hit Points 51/60 \u2192 44/60 (-7)". */
  function wouldDo(item, a, items) {
    const now = kept(item), r = changeOf(item, a, items), says = (k) => (k.max === null ? 'none' : (k.hp === null ? k.max : k.hp) + '/' + k.max + (k.temp ? ' +' + k.temp : ''));
    if (a.act === 'name') return 'the name "' + a.value + '"';
    if (a.act === 'drop') return 'out of initiative' + (now.init === null ? '' : ' (now ' + now.init + ')');
    if (a.act === 'init') return 'initiative ' + (now.init === null ? '' : now.init + ' \u2192 ') + a.value;
    return 'Hit Points ' + says(now) + (r.update ? ' \u2192 ' + says(kept(Object.assign({}, item, r.update))) : ', no change') + (partly(a.value) ? ' (' + a.value + ')' : '');
  }

  /* ----- the tiles ----- */
  /** What a token is called: its label on the map if it has one, as the Initiative Tracker does. */
  function nameOf(item) {
    const label = isObj(item.text) && typeof item.text.plainText === 'string' ? item.text.plainText.trim() : '';
    return (label || String(item.name || '').trim() || 'Unnamed').slice(0, 60);
  }
  /** The number or letter that tells a name from the others like it ("Goblin Warrior 2", "Guard B"), or ''. Under a small portrait
   * the rest of a name may be cut short, this never. */
  function tailOf(name) {
    const m = /\s(#?\d{1,3}|[A-Z])$/.exec(name);
    return m ? m[1] : '';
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
  /* The dead: the GM Aid says so of a creature, and covers a dead PC's token. */
  function coveredIn(items) {
    const covered = new Set();
    for (const i of items || []) { const m = metaOf(i)[MARK]; if (isObj(m) && m.kind === 'dead' && typeof m.token === 'string') covered.add(m.token); }
    return covered;
  }
  function isDead(item, covered) {
    const t = metaOf(item)[OB.TARGET];
    return covered.has(item.id) || (isObj(t) && Array.isArray(t.conditions) && t.conditions.some((c) => c && c.key === 'dead'));
  }
  /* The order is the Bone Ledger's (the GM Aid's for ties). It leaves out what players can't see, which a GM should have. */
  const orderFor = (tokens, gm) => OB.turnOrder(gm ? tokens.map((i) => (i.visible === false ? Object.assign({}, i, { visible: true }) : i)) : tokens);
  /**
   * What this person may see of the turn order. gm: whether they are a GM (anything else counts as a player). opts: { bars (as
   * roomOf), who (as mayEdit; without it nothing may be changed) }. Returns { round (a number, or null when nothing says), tiles, defeated: [names] }. A tile: { id, name, tail (tailOf), url, init, side,
   * active, acted (its turn has been this round), hidden (the players can't see the token), hp ({ now, max, temp }, or null: it
   * has none or the GM hides it), hurt (0 to 100, or null), down (at 0 HP), dead, edit (this person may change it) }.
   * Players get no hidden token at all, and of a token whose numbers are hidden only its name and turn: the panel is never
   * given what they shouldn't see. With bars they get how hurt it is too, to the nearest 5, so that damage dealt doesn't give the
   * total away; 0 and 100 stay for unhurt and down. The dead come out of the row, as in the GM Aid, but for one whose turn it is.
   */
  function view(items, gm, opts) {
    const bars = !!(opts && opts.bars), who = opts && opts.who;
    const list = (items || []).filter((i) => OB.isToken(i) && (gm || i.visible !== false)), byId = new Map(list.map((i) => [i.id, i]));
    const covered = coveredIn(items), order = orderFor(list, gm);
    const at = order.findIndex((e) => e.active), tiles = [], defeated = [];
    order.forEach((e, n) => {
      const item = byId.get(e.id), b = OB.bubblesOf(item), side = sideOf(item);
      const max = num(b['max health']), now = num(b.health), has = max !== null && max > 0 && now !== null, told = has && (gm || b.hide !== true), bar = told || (has && bars);
      const dead = isDead(item, covered), active = n === at;
      if (dead && !active) { defeated.push(nameOf(item)); return; }
      const count = parseFloat(e.count);
      tiles.push({ id: e.id, name: nameOf(item), tail: tailOf(nameOf(item)), url: pictureOf(item), init: Number.isFinite(count) ? count : null, side, active, acted: at >= 0 && n < at,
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
  const GAP = 6, PAD = 8, ROUND = 52, FOLD = 32, NAME_H = 34, TALL = 1.56, LOW = 1.17, WIDE = 1.2, LEAST = 34, SHARE = 0.8;
  // What two lines of a name need under a portrait, past the few pixels there are anyway above the name and Hit Points at the foot.
  // The one whose turn it is stands lower than the others, so there is room beside it, but for small portraits.
  const TWO_LINES = 20;
  const NAME_W = 200;                            // room for a name and what is typed, under a portrait or two
  const FOLDED = { width: 240, height: 32 };
  /** { tile (a portrait's width), width, height } for a view, on a map `across` pixels wide. Portraits shrink to fit before the
   * row has to scroll. */
  function layout(v, prefs, across) {
    const room = Math.max(260, Math.floor((across > 0 ? across : 1280) * SHARE));
    if (prefs.folded) return { tile: prefs.size, width: Math.min(FOLDED.width, room), height: FOLDED.height };
    const n = v.tiles.length + (v.defeated.length ? 1 : 0), slack = PAD * 2 + (v.round ? ROUND : 0) + FOLD + (n - 1) * GAP;
    const wide = v.tiles.some((t) => t.active) ? WIDE - 1 : 0;
    const tile = Math.max(LEAST, Math.min(prefs.size, Math.floor((room - slack) / (n + wide))));
    const under = prefs.names ? Math.max(0, TWO_LINES - tile * (TALL - LOW)) : 0;
    return { tile, width: Math.min(room, Math.max(NAME_W, Math.ceil(tile * (n + wide) + slack))), height: Math.ceil(tile * TALL + under) + NAME_H + PAD };
  }

  /** The panel of what players ask for: a row each, and past ASK_ROWS it scrolls. */
  const ASK_ROW = 34, ASK_ROWS = 5, ASK_WIDE = 460;
  const asksLayout = (n, across) => ({ width: Math.min(ASK_WIDE, Math.max(260, Math.floor((across > 0 ? across : 1280) * 0.9))), height: Math.min(n, ASK_ROWS) * ASK_ROW + PAD });

  /* ----- the background page ----- */
  const RESIZE_MS = 2000, RETRY_MS = 3000, WATCH_MS = 8000, ASK_MS = 5000, STEP_MS = 1500, HELD_MS = 80, DEAF_MS = 60000;
  /**
   * Keeps the strip over the map while there is a turn order. opts:
   *   obr: { player: { getRole, getId, onChange }, local: { getAll, add, remove }, room: { getMetadata, setMetadata, onMetadataChange, getPermissions, onPermissionsChange },
   *        items: { getAll, get, update, getBounds, onChange }, scene: { isReady, onReadyChange }, popover: { open, close },
   *        broadcast: { send, on }, party: { getPlayers },
   *        tool: { createAction, removeAction, onAction }, notify(text, variant),
   *        viewport: { getWidth, getHeight, getScale, animateTo } } (promises, as the Owlbear client gives them);
   *   url: the panel's page;  asksUrl: the page of what players ask for;  readPrefs(): the saved settings;
   *   send(state): to the panels and the extension's window: { view, look (layout), prefs, gm (what the view is for), role, room (roomOf), error,
   *     unnamed: why Owlbear wouldn't have the names on the map, or '', unkeyed: why not the turn keys, or '', picked: [the ids of tiles whose token this person has picked on the map],
   *     asks: [{ id, by (the player's name), name (the token's), text (wouldDo), error }] (a GM's), waiting: { token id: what this player asked for } };
   *   say({ id, ok, text }): how a change to a token went, for the panel: when it didn't go, was put back, or was asked for;
   *   resizeMs: how often to look whether the browser window changed size (Owlbear doesn't say);
   *   askMs: how long a request may go without a GM's strip having it;  stepMs: how long the GM Aid has to pass the turn;
   *   heldMs: a turn key this soon after the last is one held down.
   * Returns { settings() (they were changed), again() (somebody wants the state), stop(), and what the pages ask for:
   *   act({ act: 'go' | 'hp' | 'name' | 'init' | 'drop', id (the token's), value (what was typed) }), table({ bars }),
   *   decide({ id (a request's), yes }) and step(1 | -1) (a GM's: the turn on, or back). }
   */
  function start(opts) {
    const obr = opts.obr;
    let items = [], role = null, ready = false, across = 0, shown = '', error = '', stopped = false;
    let busy = null, again = false, retry = null, me = '', can = [], room = roomOf(null), watched = null, asks = [], selection = [], unnamed = '';
    let bound = false, unkeyed = '', binding = Promise.resolve(), passing = Promise.resolve(), steps = 0, pressed = 0, stepAsked = null, deaf = 0, turnSet = null;
    const open = {};                             // the panels that are open, by id: as they were asked for
    const names = MN.createNames({ obr, playerId: () => me, uuid: opts.uuid, failed: (why) => { if (unnamed !== why) { unnamed = why; tell(false); } } });
    const waiting = new Map();                   // what this player asked for and hasn't been answered, by the request's id
    const seesAll = (prefs) => role === 'GM' && !prefs.asPlayer;
    /* A GM looking at it as the players do may do what a player with no token of their own may. */
    const whoIs = (prefs) => (seesAll(prefs) ? { gm: true } : { gm: false, id: role === 'GM' ? '' : me, can });
    function state() {
      const prefs = prefsOf(opts.readPrefs()), gm = seesAll(prefs), v = view(ready ? items : [], gm, { bars: room.bars, who: whoIs(prefs) });
      const mine = {};
      for (const a of waiting.values()) mine[a.token] = (mine[a.token] ? mine[a.token] + ', ' : '') + brief(a);
      return { view: v, look: layout(v, prefs, across), prefs, gm, role, room, error, unnamed, unkeyed, picked: v.tiles.filter((t) => selection.includes(t.id)).map((t) => t.id), asks: asks.map(asking).filter(Boolean), waiting: mine };
    }
    const itemOf = (id) => (ready ? items.find((i) => i.id === id) : null);
    const asking = (a) => { const item = itemOf(a.token); return item ? { id: a.id, by: a.by, name: nameOf(item), text: wouldDo(item, a, items), error: a.error || '' } : null; };
    /* Tells the pages when something they show is different: not when a token was only moved. */
    function tell(force) {
      const s = state(), json = JSON.stringify(s);
      if (force || json !== shown) { shown = json; opts.send(s); }
      return s;
    }
    /* One panel as it should be: open or not (want is null), how big and where. */
    async function panel(id, url, want) {
      const is = open[id];
      if (!want) { if (is) { delete open[id]; await obr.popover.close(id); } return; }
      if (is && ['top', 'left', 'width', 'height'].every((k) => is[k] === want[k])) return;
      // Owlbear can't move a panel. Opened again with the same id and address it is put right where it stands; were
      // only its width changed, it might not stay in the middle.
      await obr.popover.open({ id, url, width: want.width, height: want.height, anchorReference: 'POSITION', anchorPosition: { left: want.left, top: want.top },
        anchorOrigin: { horizontal: 'CENTER', vertical: 'TOP' }, transformOrigin: { horizontal: 'CENTER', vertical: 'TOP' }, disableClickAway: true, hidePaper: true, marginThreshold: 0 });
      open[id] = want;
    }
    /* Both panels. What players ask for is under the strip, and there with the strip folded or off too: somebody waits for an
     * answer. One change at a time, and the newest state last. */
    function place() {
      if (busy) { again = true; return busy; }
      busy = (async () => {
        await null;                              // so busy is set before the end of this clears it, even with nothing to do
        do {
          again = false;
          const s = tell(false), left = Math.round((across || 1280) / 2), top = s.prefs.top;
          if (ready && !stopped) names.see(s.prefs.on && s.prefs.mapNames ? s.view.tiles : [], items, s.gm);
          bind(!stopped && ready && role === 'GM' && s.prefs.keys && shows(s.view));
          const strip = !stopped && s.prefs.on && shows(s.view) ? { width: s.look.width, height: s.look.height, top, left } : null;
          const box = !stopped && s.asks.length ? Object.assign(asksLayout(s.asks.length, across), { top: top + (strip ? strip.height + GAP : 0), left }) : null;
          try {
            await panel(POPOVER, opts.url, strip);
            await panel(ASKS, opts.asksUrl, box);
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
    /* The turn keys, there while there is a turn order. The panels don't wait for them, and refused they are left alone till that
     * changes: the strip's own pages take the keys without Owlbear. */
    function bind(want) {
      if (bound === want) return;
      bound = want;
      binding = binding.then(async () => {
        const was = unkeyed;
        try {
          for (const k of KEYS) await (want ? obr.tool.createAction({ id: k.id, shortcut: k.shortcut, icons: [{ icon: k.icon, label: k.label, filter: { activeTools: TOOLS, roles: ['GM'] } }] }) : obr.tool.removeAction(k.id));
          unkeyed = '';
        } catch (e) { unkeyed = want ? String((e && e.message) || e || 'No reason given').slice(0, 200) : ''; }
        if (unkeyed !== was) tell(false);
      });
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
    const say = (id, text, ok) => { if (opts.say) opts.say({ id, ok: !!ok, text }); return { ok: !!ok, text }; };
    const inOrder = (id, gm) => typeof id === 'string' && view(ready ? items : [], gm).tiles.some((t) => t.id === id);
    const refused = (e) => 'Owlbear didn\'t take that: ' + String((e && e.message) || e || 'no reason given').slice(0, 120);
    async function act(m) {
      const id = m && m.id;
      if (!inOrder(id, seesAll(prefsOf(opts.readPrefs())))) return say(id, 'That token isn\'t in the turn order any more.');
      let r;
      if (m.act === 'go') { try { r = await go(id); } catch (e) { r = { ok: false, text: refused(e) }; } }
      else r = await (role === 'GM' ? change : ask)({ act: m.act, token: id, value: m.value }, whoIs(prefsOf(opts.readPrefs())));
      return r.ok ? r : say(id, r.text);
    }
    /* A token as it is now, not as last heard, and what { act, value } does to it for this person: { item, updates } or { text: why not }. */
    async function weigh(m, who) {
      const item = (await obr.items.get([m.token]))[0];
      if (!item) return { text: 'That token has gone.' };
      if (!mayEdit(item, who)) return { text: 'Only the GM can change that one.' };
      const r = changeOf(item, m, items);
      return r.error ? { text: r.error } : { item, updates: r.updates || (r.update ? [r.update] : []) };
    }
    /* Writes a change: a GM's own, or one a player asked for. { ok: true }, or { ok: false, text, again: Owlbear refused, so it may work later }. */
    async function change(m, who) {
      try {
        const { item, updates, text } = await weigh(m, who);
        if (text) return { ok: false, text };
        if (updates.length) {
          const after = kept(Object.assign({}, item, updates[0])), was = kept(item);
          watched = OB.linkOf(item) ? { id: item.id, was, keys: Object.keys(was).filter((k) => was[k] !== after[k]), seen: false, until: Date.now() + (opts.watchMs || WATCH_MS) } : null;
          await obr.items.update(updates);
        }
        return { ok: true };
      } catch (e) {
        watched = null;
        return { ok: false, again: true, text: refused(e) };
      }
    }

    /* ----- the turn, on or back: a GM's keys ----- */
    /* The GM Aid runs a fight in this room: its creatures are live, or its round is on the PCs. */
    const running = () => items.some((i) => OB.isToken(i) && OB.linkOf(i) && (OB.roundOf(i) || (isObj(metaOf(i)[OB.TARGET]) && metaOf(i)[OB.TARGET].off !== true)));
    const turnOf = (list) => { const i = list.find((x) => OB.isToken(x) && (OB.initOf(x) || {}).active); return i ? i.id : null; };
    /* Under the one whose turn it is, or where the strip is folded or off: in Owlbear's own words at the foot of the map. */
    function sayTurn(text) {
      const p = prefsOf(opts.readPrefs());
      if (open[POPOVER] && !p.folded) return say(turnOf(items), text);
      obr.notify(text, 'WARNING').catch(() => { /* nowhere to say it */ });
      return { ok: false, text };
    }
    /* The GM Aid's bridge is in this tab, so the question never leaves it, and nobody else can know what it is to answer it.
     * null: no answer. */
    function askApp(dir) {
      return new Promise((done) => {
        const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
        const end = (m) => { clearTimeout(timer); stepAsked = null; done(m); }, timer = setTimeout(() => end(null), opts.stepMs || STEP_MS);
        stepAsked = { id, end };
        obr.broadcast.send(STEP, { v: 1, id, dir }, 'LOCAL').catch(() => end(null));
      });
    }
    function heardStep(ev) {
      const m = ev && ev.data;
      if (stepAsked && isObj(m) && m.id === stepAsked.id && typeof m.status === 'string') stepAsked.end(m);
    }
    /* One after the other, and at most one waiting its turn: a key held down must not run through the whole round, effects and all.
     * Owlbear doesn't say that it is held, but no finger is that quick. */
    function step(dir) {
      const held = Date.now() - pressed < (opts.heldMs === undefined ? HELD_MS : opts.heldMs);
      pressed = Date.now();
      if (role !== 'GM' || !ready || !bound || (dir !== 1 && dir !== -1) || held || steps > 1) return Promise.resolve({ ok: false });
      steps++;
      const done = passing.then(() => pass(dir)).then((r) => { steps--; return r; });
      passing = done;
      return done;
    }
    async function pass(dir) {
      if (stopped || !ready) return { ok: false };
      try {
        const was = turnOf(items), app = running(), asked = app && Date.now() >= deaf, a = asked ? await askApp(dir) : null;
        // One that is gone may have left its marks on the tokens: it isn't waited for at every press.
        if (asked) deaf = a ? 0 : Date.now() + DEAF_MS;
        if (a && a.status === 'applied') return { ok: true };
        if (a && a.status !== 'left') return sayTurn((typeof a.message === 'string' && a.message.slice(0, 160)) || 'The GM Aid didn\'t pass the turn.');
        // No answer: the GM Aid is closed, or too old to know these keys, and then it puts the turn back (lookBack). It may also have been slow and done it by now.
        const now = await obr.items.getAll();
        if (app && !a && turnOf(now) !== was) return { ok: true };
        const r = stepTurn(now, dir);
        if (r.error) return sayTurn(r.error);
        turnSet = app && !a ? { to: r.to, was, seen: false, until: Date.now() + (opts.watchMs || WATCH_MS) } : null;
        if (r.updates.length) await obr.items.update(r.updates);
        return { ok: true };
      } catch (e) {
        turnSet = null;
        return sayTurn(refused(e));
      }
    }

    /* ----- a player asks, a GM answers -----
     * Owlbear says whose connection a message came from, and its list of players who that is: a request or an answer is only
     * ever taken from there, never from what the message says. */
    const person = async (connection) => { try { return (await obr.party.getPlayers() || []).find((p) => p && p.connectionId === connection) || null; } catch (e) { return null; } };
    const fromGm = async (ev) => ((await person(ev.connectionId)) || {}).role === 'GM';
    const sendOut = (channel, data) => obr.broadcast.send(channel, data, 'REMOTE');
    const forget = (a) => { clearTimeout(a.timer); waiting.delete(a.id); };
    async function ask(m, who) {
      const a = askOf(Object.assign({ v: 1, id: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10) }, m));
      if (!a) return { ok: false, text: 'That can\'t be asked for.' };
      try {
        const { item, updates, text } = await weigh(a, who);
        if (text) return { ok: false, text };
        if (!updates.length) return { ok: true };
        // A second name or initiative for it takes the place of the first; damage and healing add up.
        if (a.act !== 'hp') for (const w of Array.from(waiting.values())) if (w.act === a.act && w.token === a.token) forget(w);
        if (waiting.size >= MAX_ASKS) return { ok: false, text: 'The GM has a lot to answer first.' };
        const w = Object.assign({}, a, { name: nameOf(item), got: false });
        waiting.set(a.id, w);
        w.timer = setTimeout(() => { if (!w.got && waiting.has(w.id)) { forget(w); tell(false); say(w.token, 'No GM with the strip is here to ask, so nothing was changed.'); } }, opts.askMs || ASK_MS);
        tell(false);
        try { await sendOut(ASK, a); } catch (e) { forget(w); tell(false); throw e; }
        return { ok: true };
      } catch (e) { return { ok: false, text: refused(e) }; }
    }
    const answer = (a, more) => sendOut(ANSWER, Object.assign({ v: 1, id: a.id }, more)).catch(() => { /* the player's strip goes on waiting */ });
    const settled = (a) => { asks = asks.filter((x) => x !== a); place(); };
    /* A GM's: a request comes in. */
    async function heardAsk(ev) {
      const a = role === 'GM' ? askOf(ev && ev.data) : null, p = a && await person(ev.connectionId);
      if (!p) return;
      const had = asks.find((x) => x.id === a.id), who = { gm: p.role === 'GM', id: p.id, can }, item = itemOf(a.token);
      if (had) { if (had.player === p.id) answer(a, { got: true }); return; }
      if (!item || !inOrder(a.token, false) || !mayEdit(item, who)) return answer(a, { ok: false, text: 'Only the GM can change that one.' });
      const r = changeOf(item, a, items);
      if (r.error) return answer(a, { ok: false, text: r.error });
      asks = asks.filter((x) => a.act === 'hp' || x.player !== p.id || x.act !== a.act || x.token !== a.token);
      if (asks.length >= MAX_ASKS) return answer(a, { ok: false, text: 'The GM has a lot to answer first.' });
      asks.push(Object.assign({}, a, { player: p.id, by: String(p.name || '').trim().slice(0, 40) || 'A player' }));
      place();
      return answer(a, { got: true });
    }
    /* The GM's answer to it. One Owlbear wouldn't take stays, to be tried again; one that can't be done any more is refused, with why. */
    async function decide(m) {
      const a = role === 'GM' && m ? asks.find((x) => x.id === m.id) : null;
      if (!a || a.busy) return { ok: false };
      a.busy = true;
      const r = m.yes === true ? await change(a, { gm: true }) : { ok: false };
      a.busy = false;
      if (r.again) { a.error = r.text; tell(false); return r; }
      answer(a, r.ok ? { ok: true } : { ok: false, text: r.text || '' });
      settled(a);
      return r;
    }
    /* An answer comes: to this player's request, or another GM's to one that is here too. */
    async function heardAnswer(ev) {
      const m = ev && ev.data;
      if (!isObj(m) || m.v !== 1 || !(waiting.size || asks.length) || !(await fromGm(ev))) return;
      if (m.hello === true) { for (const w of waiting.values()) sendOut(ASK, askOf(w)).catch(() => { /* it was asked before */ }); return; }
      const w = waiting.get(m.id), here = asks.find((x) => x.id === m.id);
      if (here && typeof m.ok === 'boolean' && !here.busy) settled(here);
      if (!w) return;
      if (m.got === true) { if (!w.got) { w.got = true; say(w.token, 'Asked the GM: ' + brief(w) + ' for ' + w.name + '.', true); } return; }
      if (typeof m.ok !== 'boolean') return;
      forget(w);
      tell(false);
      const why = typeof m.text === 'string' ? m.text.slice(0, 160) : '';
      say(w.token, m.ok ? 'The GM applied it: ' + brief(w) + ' for ' + w.name + '.' : 'The GM said no: ' + brief(w) + ' for ' + w.name + '.' + (why ? ' ' + why : ''), m.ok);
    }
    /* A token asked about has gone, or left the order: there is nothing left to say yes to. (Leaving it may be what was asked for,
     * and another GM's doing.) */
    function sift() {
      for (const a of asks.slice()) if (!a.busy && !inOrder(a.token, false)) { asks = asks.filter((x) => x !== a); answer(a, a.act === 'drop' ? { ok: true } : { ok: false, text: 'It isn\'t in the turn order any more.' }); }
    }
    const closed = () => { ready = false; items = []; asks = []; for (const w of Array.from(waiting.values())) forget(w); };       // the map: every strip in the room sees that itself
    /* The map moves so the token is in the middle, as near or far as it was. */
    async function go(id) {
      const [b, w, h, scale] = await Promise.all([obr.items.getBounds([id]), obr.viewport.getWidth(), obr.viewport.getHeight(), obr.viewport.getScale()]);
      await obr.viewport.animateTo({ scale, position: { x: w / 2 - (b.min.x + b.max.x) / 2 * scale, y: h / 2 - (b.min.y + b.max.y) / 2 * scale } });
      return { ok: true };
    }
    /* Whether a change just made here shows, and then the old number, or the old turn, is there again. */
    function lookBack() {
      if (turnSet) {
        const t = turnSet, now = turnOf(items);
        if (Date.now() > t.until) turnSet = null;
        else if (!t.seen) t.seen = now === t.to;
        else if (now === t.was && now !== t.to) { turnSet = null; deaf = 0; sayTurn('The GM Aid put the turn back. Press it again, or pass the turn there.'); }
      }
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

    obr.items.onChange((list) => { items = list; ready = true; lookBack(); sift(); place(); });
    obr.broadcast.on(ASK, heardAsk);
    obr.broadcast.on(ANSWER, heardAnswer);
    obr.broadcast.on(STEP, heardStep);
    obr.tool.onAction((id) => { const k = KEYS.find((x) => x.id === id); if (k) step(k.dir); });
    obr.room.onMetadataChange((m) => { room = roomOf(m); place(); });
    obr.room.onPermissionsChange((p) => { can = p || []; place(); });
    obr.scene.onReadyChange((r) => { names.newScene(); selection = []; if (r) load(); else { closed(); place(); } });
    obr.player.onChange((p) => { selection = Array.isArray(p.selection) ? p.selection : []; tell(false); });
    const watch = setInterval(async () => { if (Object.keys(open).length && await measure()) place(); }, opts.resizeMs || RESIZE_MS);
    // A GM who reloaded has lost what was asked: the players' strips ask again.
    const started = load().then(() => { if (role === 'GM' && !stopped) sendOut(ANSWER, { v: 1, hello: true }).catch(() => { /* nobody to tell */ }); });
    return {
      started,
      settings: () => place(),
      again: () => { tell(true); },
      act, table, decide, step,
      stop() { stopped = true; if (stepAsked) stepAsked.end({ status: 'applied' }); clearInterval(watch); clearTimeout(retry); for (const w of Array.from(waiting.values())) forget(w); return Promise.all([place().then(() => binding), names.stop()]); }
    };
  }

  return { POPOVER, ASKS, ASK, ANSWER, STEP, KEYS, ROOM, SIZE, TOP, prefsOf, roomOf, mayEdit, parseHp, changeHp, changeName, changeInit, dropInit, stepTurn, askOf, brief, wouldDo, view, layout, asksLayout, start };
});
