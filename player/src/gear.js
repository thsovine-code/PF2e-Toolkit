/* Bone Ledger player: the gear a character carries. Works in Node (require) and in the browser (window.BLGear).
 *
 * The import gives what Pathbuilder says (character.js gearOf, on ch.gear). What the player changes in play is a layer over it, kept in
 * the tracker, so Undo covers it and importing the file again never wipes it:
 *   tracker.gear = { items: { key: { n?, place?, invested?, bulk?, runes?, was } }, coins?, coinsWere?, added?: [{ key, name, place }] }
 * added: items from the catalogue that the import doesn't have. character.js withGear puts them among ch.gear's, none of each, so their
 * count and the rest are a change like any other's.
 * An item's entry holds only what differs from the import; was is what the import said ({ n, place, invested }) as it was first changed,
 * to tell later whether a new import changed the same thing. A change put back to the import's own value goes away again.
 * Every function that changes something returns a new tracker and leaves the one it was given alone. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./recalc'));
  else root.BLGear = factory(root.BLRecalc);
})(typeof self !== 'undefined' ? self : this, function (RC) {
  const COINS = ['pp', 'gp', 'sp', 'cp'], COINS_PER_BULK = 1000, INVEST_MAX = 10;
  const MOST = 9999, MOST_COINS = 9999999;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const whole = (n, most) => Math.max(0, Math.min(most, Math.trunc(Number(n)) || 0));
  const FIELDS = ['n', 'place', 'invested', 'bulk', 'runes'], TOLD = ['n', 'place', 'invested', 'runes'];      // TOLD: what a file says too
  const layerOf = (tracker) => (tracker && tracker.gear) || {};

  /* ---------- The items as they are now ---------- */
  /** The import's items with the player's changes on them: each also has imported ({ n, place, invested }) and changed. */
  function itemsOf(ch, tracker) {
    const gear = ch && ch.gear;
    if (!gear) return [];
    const mine = layerOf(tracker).items || {}, bags = new Set(gear.bags.map((b) => b.id));
    const list = gear.items.map((i) => {
      const m = mine[i.key] || {}, out = Object.assign({}, i, { imported: said(i) });
      for (const k of ['n', 'place', 'invested', 'bulk']) if (m[k] !== undefined) out[k] = m[k];
      if (i.runes) {
        out.fileRunes = i.runes;
        out.fileName = i.name;
        if (m.runes) {
          Object.assign(out, { runes: m.runes, name: RC.runedName(m.runes, i.plain || i.name, !!i.armor) });
          // armor with a rune is magic: it has to be invested, and plain armor doesn't
          if (i.armor) Object.assign(out, { fileArmor: i.armor, armor: Object.assign({}, i.armor, { potency: m.runes.potency || 0, resilient: m.runes.resilient || 0 }), investable: (i.traits || []).includes('invested') || RC.anyRunes(m.runes) });
        }
      }
      out.changed = FIELDS.some((k) => m[k] !== undefined) && !i.added;
      return out;
    });
    // A bag that is gone spills onto you, and so does one a newer import doesn't have. A bag is never inside a bag.
    const there = (id) => bags.has(id) && !list.some((i) => i.key === id && !i.n);
    for (const i of list) {
      if (/^in:/.test(i.place) && (!there(i.place.slice(3)) || bags.has(i.key))) i.place = 'carried';
      if (!i.investable || /^in:/.test(i.place) || !i.n) i.invested = false;
    }
    return list;
  }
  /** An item's id in the player's hands (tracker.held, tracker.dropped): its Strike's or shield's card, else its own. */
  const idOf = (i) => i.card || 'gear:' + i.key;
  /** What it takes to get an item in hand, or put it back where it was: { bag: its name or null, actions, hands: free hands needed (null: only
   * the item's own) }. Something in a bag takes both hands, and a backpack has to come off your back first, with an Interact of its own. */
  function reach(ch, tracker, id) {
    const list = itemsOf(ch, tracker), i = list.find((x) => idOf(x) === id);
    if (!i || !/^in:/.test(i.place)) return { bag: null, actions: 1, hands: null };
    const bag = ch.gear.bags.find((b) => 'in:' + b.id === i.place), own = list.find((x) => x.key === bag.id);
    const onBack = own ? own.usage === 'wornbackpack' && own.place === 'worn' : /backpack/i.test(bag.name);
    return { bag: bag.name, actions: onBack ? 2 : 1, hands: 2 };
  }
  const said = (i) => Object.assign({ n: i.n, place: i.place, invested: !!i.invested }, i.runes ? { runes: i.runes } : null);
  const same = (k, a, b) => (k === 'runes' ? RC.sameRunes(a, b) : a === b);

  /* ---------- Bulk ----------
   * Counted in tenths: a light item is 1, and ten of them make 1 Bulk (what is left over is dropped). */
  /** One item's Bulk where it is, in tenths. Armor you carry instead of wearing is 1 more (light armor is 1); a backpack off your back is light. */
  function tenths(i) {
    let b = Number(i.bulk) || 0;
    if (i.kind === 'armor' && i.place !== 'worn' && b) b = b < 1 ? 1 : b + 1;
    if (i.stowed !== undefined && i.place !== 'worn') b = i.stowed;
    return (b * 10 * i.n) / (i.per || 1);
  }
  /** A number of tenths in words: "2", "L", "3 L", or "-" for nothing that counts. */
  function bulkText(t) {
    const n = Math.floor(t + 1e-6);
    if (n < 1) return '\u2013';
    return n < 10 ? (n === 1 ? 'L' : n + ' L') : Math.floor(n / 10) + (n % 10 ? ' + ' + (n % 10 === 1 ? 'L' : n % 10 + ' L') : '');
  }
  // What raises how much you can carry: feats, and items while they are invested.
  const CARRY_FEATS = { 'Hefty Hauler': 2, 'Hardy Traveler': 1, 'Beast of Burden': 4 }, CARRY_ITEMS = { 'Lifting Belt': 1 };
  /** { limit: over this you are encumbered, max: the most you can carry, from: what raised it }. */
  function limits(ch, items) {
    const str = Number(((ch.sheet && ch.sheet.abilityMods) || {}).str) || 0, from = [];
    let more = 0;
    for (const o of (ch.passives || []).concat(ch.options || [])) if (CARRY_FEATS[o.name]) { more += CARRY_FEATS[o.name]; from.push(o.name); }
    for (const i of items) if (CARRY_ITEMS[i.name] && i.invested) { more += CARRY_ITEMS[i.name]; from.push(i.name); }
    return { limit: 5 + str + more, max: 10 + str + more, from };
  }

  /**
   * All the tab shows, or null for a character with no gear read (one saved before this, with no file to build it from):
   * { items, groups: [{ key, label, items, bulk (tenths), holds?, free?, weightless?, over? }], bulk: { total, limit, max, from, coins, unknown: [names],
   *   encumbered, tooMuch }, invested: { n, max }, coins: { pp, gp, sp, cp }, coinsKnown, places: [{ key, label }] }
   * opts: { coinBulk: false leaves the coins' weight out, held: ids of what is in hand (tracker.held), dropped: what is on the ground }. Of
   * several of an item, one is in hand (or on the ground, where it weighs nothing) and the rest stay where they were.
   */
  function view(ch, tracker, opts) {
    if (!ch || !ch.gear) return null;
    const o = opts || {}, items = itemsOf(ch, tracker), held = new Set(o.held || []), down = new Set(o.dropped || []), gone = new Set(items.filter((i) => !i.n).map((i) => i.key));
    for (const i of items) {
      i.held = i.n > 0 && held.has(idOf(i));
      i.ground = i.n > 0 && !i.held && down.has(idOf(i));
      i.tenths = tenths(i);
      i.one = i.n ? i.tenths / i.n : 0;
      i.out = i.held || i.ground;
    }
    // what weighs in a place: its own items, and the rest of a stack one of which is out
    const inPlace = (key) => items.filter((i) => i.place === key).reduce((n, i) => n + i.tenths - (i.out ? i.one : 0), 0);
    const ones = (list) => list.reduce((n, i) => n + i.one, 0);
    const bags = ch.gear.bags.filter((b) => !gone.has(b.id)).map((b) => {
      const own = items.find((i) => i.key === b.id), inside = items.filter((i) => i.place === 'in:' + b.id && !i.out), bulk = inPlace('in:' + b.id), holds = own ? own.holds : b.holds;
      return { key: 'in:' + b.id, label: b.name, items: inside, bulk, holds: holds || null, free: (own ? own.free : b.free) || 0, weightless: !!b.weightless, over: !!holds && Math.floor(bulk / 10 + 1e-6) > holds, bag: true, worn: !own || own.place === 'worn' };
    });
    const at = (key, label) => ({ key, label, items: items.filter((i) => i.place === key && !i.out), bulk: inPlace(key) });
    const inHand = items.filter((i) => i.held), ground = items.filter((i) => i.ground);
    const groups = [{ key: 'held', label: 'In hand', items: inHand, bulk: ones(inHand) }].concat(ground.length ? { key: 'ground', label: 'On the ground', items: ground, bulk: 0 } : [], at('worn', 'Worn'), at('carried', 'Carried'), bags);
    const coins = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, ch.gear.coins, layerOf(tracker).coins);
    // A backpack's first 2 Bulk are free on your back, and only one can be there.
    let spare = 0, packs = 0;
    for (const g of bags) {
      if (g.weightless) { spare += g.bulk; continue; }
      const pack = g.free && g.free < g.holds;
      if (pack && (!g.worn || packs++)) continue;
      spare += Math.min(g.bulk, g.free * 10);
    }
    const coinBulk = o.coinBulk === false ? 0 : Math.floor(COINS.reduce((n, k) => n + coins[k], 0) / COINS_PER_BULK);
    const total = Math.floor((items.reduce((n, i) => n + i.tenths, 0) - ones(ground) - spare) / 10 + 1e-6) + coinBulk, lim = limits(ch, items);
    return { items, groups, coins, coinsKnown: !!ch.gear.coins || !!layerOf(tracker).coins, from: ch.gear.from,
      bulk: Object.assign(lim, { total, coins: coinBulk, unknown: items.filter((i) => i.n && !i.known && i.bulk === undefined).map((i) => i.name), encumbered: total > lim.limit, tooMuch: total > lim.max }),
      invested: { n: items.filter((i) => i.invested).length, max: INVEST_MAX },
      places: [{ key: 'worn', label: 'Worn' }, { key: 'carried', label: 'Carried' }].concat(bags.map((b) => ({ key: b.key, label: b.label }))) };
  }

  /* ---------- Changing it ---------- */
  function change(tracker, ch, key, fields) {
    const own = ch && ch.gear && ch.gear.items.find((i) => i.key === key);
    if (!own) return tracker;
    const tr = clone(tracker), gear = Object.assign({}, tr.gear), items = Object.assign({}, gear.items), was = said(own);
    const m = Object.assign({ was }, items[key], fields);
    for (const k of TOLD) if (m[k] !== undefined && same(k, m[k], was[k])) delete m[k];
    if (m.bulk === null) delete m.bulk;
    if (FIELDS.some((k) => m[k] !== undefined)) items[key] = m; else delete items[key];
    gear.items = items;
    tr.gear = gear;
    return tr;
  }
  const setCount = (tracker, ch, key, n) => change(tracker, ch, key, { n: whole(n, MOST) });
  /** place: 'worn', 'carried' or 'in:' + a bag's id. Putting it in a bag ends its investing; that is known from the place. */
  const move = (tracker, ch, key, place) => change(tracker, ch, key, { place });
  /** Wearing an armor: { tracker, off: the names of what comes off for it, as you wear one at a time }. */
  function wear(tracker, ch, key) {
    const worn = itemsOf(ch, tracker).filter((i) => i.armor && i.place === 'worn' && i.n && i.key !== key);
    return { tracker: move(worn.reduce((tr, i) => move(tr, ch, i.key, 'carried'), tracker), ch, key, 'worn'), off: worn.map((i) => i.name) };
  }
  /** Investing or not: { tracker } or { error }. */
  function invest(tracker, ch, key, on) {
    const v = view(ch, tracker), i = v && v.items.find((x) => x.key === key);
    if (!i || !i.investable) return { error: 'That can\'t be invested.' };
    if (on && /^in:/.test(i.place)) return { error: 'Take it out of the bag first: you invest what you wear.' };
    if (on && !i.invested && v.invested.n >= INVEST_MAX) return { error: 'You have ' + INVEST_MAX + ' items invested, the most you can have.' };
    return { tracker: change(tracker, ch, key, { invested: !!on }) };
  }
  /**
   * Other runes on a weapon or armor: { tracker, key, split } or { error }. Of several, one gets them and becomes an item of its own (key).
   * cost: copper taken from your coins, or null for free.
   */
  function setRunes(tracker, ch, key, runes, cost) {
    const i = itemsOf(ch, tracker).find((x) => x.key === key);
    if (!i || !i.runes || !i.n) return { error: 'It has no runes to change.' };
    let tr = tracker, at = key;
    const split = i.n > 1 && !!i.known && !RC.sameRunes(i.runes, runes);
    if (split) {
      const mine = (layerOf(tracker).added || []).find((a) => a.key === key), name = mine ? mine.name : i.of || i.fileName, place = i.armor || i.wraps || /^in:/.test(i.place) ? 'carried' : i.place;
      tr = clone(setCount(tracker, ch, key, i.n - 1));
      const entry = { key: freeKey(ch, tr, name), name, place };
      at = entry.key;
      tr.gear.added = (tr.gear.added || []).concat(entry);
      tr.gear.items = Object.assign({}, tr.gear.items, { [at]: { was: { n: 0, place, invested: false }, n: 1, runes } });
    } else tr = change(tracker, ch, key, { runes });
    if (cost) {
      const coins = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, ch.gear.coins, layerOf(tracker).coins), left = pay(coins, cost);
      if (!left) return { error: 'You have ' + moneyText(worth(coins)) + ': ' + moneyText(cost - worth(coins)) + ' too little.' };
      for (const k of COINS) tr = setCoin(tr, ch, k, left[k]);
    }
    return { tracker: tr, key: at, split };
  }
  /** What going from some runes to others costs, in copper: an upgrade is the difference, what comes off gives nothing back. null when a rune
   * has no price. price(name): a record's price in copper, or null. */
  function runesCost(from, to, armor, price) {
    const two = armor ? 'resilient' : 'striking', grade = ['', '', ' (Greater)', ' (Major)'];
    let sum = 0;
    const step = (a, b) => { if (a === null || b === null) sum = null; else if (sum !== null) sum += Math.max(0, b - a); };
    const pot = (n) => (n ? price((armor ? 'Armor' : 'Weapon') + ' Potency (+' + n + ')') : 0), sec = (n) => (n ? price((armor ? 'Resilient' : 'Striking') + grade[n]) : 0);
    if ((to.potency || 0) > (from.potency || 0)) step(pot(from.potency), pot(to.potency));
    if ((to[two] || 0) > (from[two] || 0)) step(sec(from[two]), sec(to[two]));
    const has = (r, p) => (r.property || []).some((q) => RC.runeKey(q) === RC.runeKey(p)), off = (from.property || []).filter((p) => !has(to, p));
    for (const p of (to.property || []).filter((x) => !has(from, x))) {
      const at = off.findIndex((q) => RC.runeFamily(q) === RC.runeFamily(p)), old = at < 0 ? null : off.splice(at, 1)[0];
      step(old ? price(old) || 0 : 0, price(p));
    }
    return sum;
  }
  /** The Bulk of an item the list doesn't have, typed in by the player (null: unknown again). */
  const setBulk = (tracker, ch, key, bulk) => change(tracker, ch, key, { bulk: bulk === null || !Number.isFinite(Number(bulk)) ? null : Math.max(0, Number(bulk)) });
  /** An item as the import has it. */
  function reset(tracker, key) {
    const tr = clone(tracker);
    if (tr.gear && tr.gear.items) delete tr.gear.items[key];
    return tr;
  }
  function setCoin(tracker, ch, coin, n) {
    if (!COINS.includes(coin) || !ch || !ch.gear) return tracker;
    const tr = clone(tracker), own = ch.gear.coins, gear = Object.assign({}, tr.gear), coins = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, own, gear.coins, { [coin]: whole(n, MOST_COINS) });
    if (own && COINS.every((k) => coins[k] === own[k])) { delete gear.coins; delete gear.coinsWere; } else { gear.coins = coins; if (!gear.coinsWere) gear.coinsWere = own; }
    tr.gear = gear;
    return tr;
  }

  /* ---------- Adding from the catalogue ---------- */
  const slugOf = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  /** The item you carry already that more of this would join, or null. A rune-bearing "+1 Dagger" isn't another Dagger. */
  function sameAs(ch, tracker, rec) {
    const name = rec.name.toLowerCase();
    return itemsOf(ch, tracker).find((i) => i.name.toLowerCase() === name || (i.of === rec.name && ['consumable', 'ammo'].includes(i.kind) && !/^(?:scroll|wand) of /i.test(i.name))) || null;     // (a Scroll of Fear isn't one of any 1st-rank spell)
  }
  /** A key for an added item: "a:longsword", or "a:longsword:2" while there is one with runes of its own. */
  function freeKey(ch, tracker, name) {
    const taken = new Set((layerOf(tracker).added || []).map((a) => a.key)), k = 'a:' + slugOf(name);
    let n = 1;
    while (taken.has(n > 1 ? k + ':' + n : k)) n++;
    return n > 1 ? k + ':' + n : k;
  }
  /** n of a catalogue item, with the ones you have or as an item of its own: { tracker, key }. */
  function add(tracker, ch, rec, n) {
    const many = whole(n, MOST);
    if (!ch || !ch.gear || !many) return { tracker, key: null };
    const have = sameAs(ch, tracker, rec);
    if (have) return { tracker: setCount(tracker, ch, have.key, have.n + many), key: have.key };
    const tr = clone(tracker), gear = Object.assign({}, tr.gear), entry = { key: freeKey(ch, tracker, rec.name), name: rec.name, place: /^(?:worn|tattooed|implanted)/.test(rec.usage || '') && !rec.holds ? 'worn' : 'carried' };
    gear.added = (gear.added || []).concat(entry);
    gear.items = Object.assign({}, gear.items, { [entry.key]: { was: { n: 0, place: entry.place, invested: false }, n: many } });
    tr.gear = gear;
    return { tracker: tr, key: entry.key };
  }
  /** An added item off the list altogether. What was in it, if it is a bag, is carried. */
  function remove(tracker, ch, key) {
    let tr = tracker;
    for (const i of ch && ch.gear ? ch.gear.items : []) { const m = (layerOf(tr).items || {})[i.key]; if (m && m.place === 'in:' + key) tr = move(tr, ch, i.key, 'carried'); }
    tr = reset(tr, key);
    if (tr.gear && tr.gear.added) { tr.gear.added = tr.gear.added.filter((a) => a.key !== key); if (!tr.gear.added.length) delete tr.gear.added; }
    return tr;
  }

  /* ---------- Importing the file again ----------
   * Your changes win, and the player is shown where they and the new file part, to pick the file's instead. */
  const sameCoins = (a, b) => COINS.every((k) => (Number(a[k]) || 0) === (Number(b[k]) || 0));
  const coinText = (c) => COINS.filter((k) => c[k]).map((k) => c[k] + ' ' + k).join(' ') || 'none';
  /** What an item is under its runes and its own name: "+1 Striking Longsword" is a longsword. null for one that takes none. */
  const baseOf = (i) => (i.runes ? String(i.of || i.plain || i.name).toLowerCase() : null);
  /** Which item of the old file each one of the new file is: Map(old item, new item). The same name in the same place first, then the same name, then the
   * same weapon or armor with other runes, the most alike first (an upgrade in Pathbuilder changes the name). */
  function pairs(old, ch) {
    const out = new Map(), left = new Set(ch.gear.items.filter((i) => !i.added)), was = old.gear.items.filter((i) => !i.added), name = (i) => i.name.toLowerCase();
    const take = (fits) => { for (const o of was) if (!out.has(o)) { const f = [...left].find((i) => fits(o, i)); if (f) { out.set(o, f); left.delete(f); } } };
    take((o, i) => name(o) === name(i) && o.place === i.place);
    take((o, i) => name(o) === name(i));
    const apart = (a, b) => Math.abs((a.potency || 0) - (b.potency || 0)) + Math.abs((a.striking || a.resilient || 0) - (b.striking || b.resilient || 0))
      + (a.property || []).filter((p) => !(b.property || []).some((q) => RC.runeKey(q) === RC.runeKey(p))).length;
    const near = [];
    for (const o of was) if (!out.has(o) && baseOf(o)) for (const i of left) if (baseOf(i) === baseOf(o)) near.push({ o, i, d: apart(o.runes, i.runes) });
    for (const x of near.sort((a, b) => a.d - b.d)) if (!out.has(x.o) && left.has(x.i)) { out.set(x.o, x.i); left.delete(x.i); }
    return out;
  }
  /** The tracker with your changes, hands and bags on the new file's items: their keys come from their names, and a Strike's id from its place in the
   * file, so both can move. old: the character from the file before; ch: from the new one. First of the three, before differences and settle. */
  function carry(tracker, old, ch) {
    if (!tracker || !old || !old.gear || !ch || !ch.gear) return tracker;
    const at = pairs(old, ch), keys = new Map(), ids = new Map(), layer = layerOf(tracker), now = new Set(ch.gear.items.map((i) => i.key));
    for (const o of old.gear.items) {
      if (o.added) continue;
      const f = at.get(o);
      // one the file no longer has keeps its key for differences to tell of, unless another has that key now
      const k = f ? f.key : now.has(o.key) ? o.key + '~' : o.key;
      keys.set(o.key, k);
      ids.set(idOf(o), f ? idOf(f) : (layer.items || {})[o.key] ? 'gear:' + k : null);
    }
    const place = (p) => (/^in:/.test(p || '') && keys.has(p.slice(3)) ? 'in:' + keys.get(p.slice(3)) : p), tr = clone(tracker);
    const moved = (m) => { if (m.place) m.place = place(m.place); if (m.was && m.was.place) m.was.place = place(m.was.place); return m; };
    if (tr.gear && tr.gear.items) tr.gear.items = Object.fromEntries(Object.entries(tr.gear.items).map(([k, m]) => [keys.get(k) || k, moved(m)]));
    if (tr.gear && tr.gear.added) tr.gear.added.forEach(moved);
    const id = (x) => (ids.has(x) ? ids.get(x) : x);
    if (tr.held) tr.held = tr.held.map((h) => Object.assign({}, h, { id: id(h.id) })).filter((h) => h.id);
    if (tr.dropped) tr.dropped = tr.dropped.map(id).filter(Boolean);
    if (tr.turn && keys.has(tr.turn.ammo)) tr.turn.ammo = keys.get(tr.turn.ammo);
    return tr;
  }
  /**
   * Where the gear here and a new import differ: [{ id, kind, name, mine, file (in words), fileChanged, ... }].
   * ch: the character from the new file, with the added items (character.js withGear); old: the one before it, for the names of what is gone.
   * kind: 'item' you changed; 'both', one you added that the file has too now; 'gone', one whose count or runes you changed that the file no longer has;
   * 'coins'. fileChanged: the file says something else than when you made the change.
   */
  function differences(ch, tracker, old) {
    if (!ch || !ch.gear) return [];
    const layer = layerOf(tracker), rows = [], list = itemsOf(ch, tracker), file = list.filter((i) => !i.added), taken = new Set();
    const at = (p) => { const b = /^in:/.test(p) && ch.gear.bags.find((x) => 'in:' + x.id === p); return b ? 'in ' + b.name : p === 'worn' ? 'worn' : 'carried'; };
    const words = (x, i) => x.n + ', ' + at(x.place) + (i.investable ? (x.invested ? ', invested' : ', not invested') : '') + (i.runes && !same('runes', i.runes, i.imported.runes) ? ', ' + (RC.runedName(x.runes || {}, '', !!i.armor).trim() || 'no runes') : '');
    const bare = (i) => i.name.toLowerCase(), mineToo = list.filter((i) => i.added), pair = new Map(), known = old && old.gear ? new Set([...pairs(old, ch).values()].map((i) => i.key)) : null;
    const meet = (fits) => { for (const a of mineToo) if (!pair.has(a)) { const f = file.find((i) => !taken.has(i.key) && fits(a, i)); if (f) { pair.set(a, f); taken.add(f.key); } } };
    meet((a, i) => bare(i) === bare(a) || (i.of === a.name && ['consumable', 'ammo'].includes(i.kind)));
    // the same weapon or armor with other runes, when it is new in the file (one that was there already is another one)
    meet((a, i) => !!known && !known.has(i.key) && !!baseOf(a) && baseOf(a) === baseOf(i));
    for (const a of mineToo) {
      const f = pair.get(a);
      if (!f) continue;
      rows.push({ id: a.key, kind: 'both', name: a.name, to: f.key, mine: words(a, Object.assign({}, a, { imported: f.imported })), file: words(f.imported, Object.assign({}, f, { runes: a.runes })), sum: a.n + f.imported.n, fileChanged: true });
    }
    for (const i of file) {
      if (!i.changed || taken.has(i.key)) continue;
      if (i.n === i.imported.n && i.place === i.imported.place && !!i.invested === i.imported.invested && same('runes', i.runes, i.imported.runes)) continue;
      const was = ((layer.items || {})[i.key] || {}).was || i.imported;
      rows.push({ id: i.key, kind: 'item', name: i.name, mine: words(i, i), file: words(i.imported, i), fileChanged: TOLD.some((k) => ((layer.items || {})[i.key] || {})[k] !== undefined && was[k] !== undefined && !same(k, was[k], i.imported[k])) });
    }
    for (const [key, m] of Object.entries(layer.items || {})) {
      const o = old && old.gear && old.gear.items.find((i) => i.key === key.replace(/~$/, '')), n = m.n !== undefined ? m.n : m.runes && o ? o.n : 0;
      if (!n || !o || list.some((i) => i.key === key)) continue;
      const runes = m.runes || o.runes, own = RC.anyRunes(runes);
      rows.push({ id: key, kind: 'gone', name: m.runes ? RC.runedName(m.runes, o.plain || o.name, !!o.armor) : o.name, as: (own && o.of) || o.name, runes: own ? runes : null, n, place: m.place || o.place, mine: n + ' left', file: 'not in it any more', fileChanged: true });
    }
    if (layer.coins && ch.gear.coins && !sameCoins(layer.coins, ch.gear.coins)) {
      rows.push({ id: 'coins', kind: 'coins', name: 'Coins', mine: coinText(layer.coins), file: coinText(ch.gear.coins), fileChanged: !layer.coinsWere || !sameCoins(layer.coinsWere, ch.gear.coins) });
    }
    return rows.sort((a, b) => b.fileChanged - a.fileChanged);
  }
  /**
   * The tracker once those are settled. picks: { row id: 'mine' | 'file' | 'sum' }, 'mine' for the rest ('sum' is for 'both': yours and the
   * file's are different ones, so they add up). From then on the changes kept are changes to the new file.
   */
  function settle(tracker, ch, rows, picks) {
    let tr = clone(tracker);
    const list = itemsOf(ch, tracker), pick = (r) => (picks && picks[r.id]) || 'mine';
    tr.gear = Object.assign({}, tr.gear, { items: Object.assign({}, (tr.gear || {}).items) });
    for (const r of rows) {
      const p = pick(r), m = tr.gear.items[r.id];
      if (r.kind === 'coins') { if (p === 'file') delete tr.gear.coins; continue; }
      if (r.kind === 'item') { if (p === 'file') for (const k of TOLD) delete m[k]; continue; }
      if (r.kind === 'gone') {
        delete tr.gear.items[r.id];
        if (p === 'file') continue;
        const place = ch.gear.bags.some((b) => 'in:' + b.id === r.place) || r.place === 'worn' ? r.place : 'carried', key = freeKey(ch, tr, r.as);
        tr.gear.added = (tr.gear.added || []).concat({ key, name: r.as, place });
        tr.gear.items[key] = Object.assign({ was: { n: 0, place, invested: false }, n: r.n }, r.runes ? { runes: r.runes } : null, m && m.invested !== undefined ? { invested: m.invested } : null);
        for (const h of tr.held || []) if (h.id === 'gear:' + r.id) h.id = 'gear:' + key;
        continue;
      }
      // both: the file's item takes over from the added one, in your hands and as a bag too
      const a = list.find((i) => i.key === r.id), f = list.find((i) => i.key === r.to);
      if (p === 'sum' && a.runes && !RC.sameRunes(a.runes, f.imported.runes)) continue;          // two with other runes stay two items
      const swap = (id) => (id === idOf(a) ? idOf(f) : id);
      delete tr.gear.items[r.id];
      tr.gear.added = (tr.gear.added || []).filter((x) => x.key !== r.id);
      if (p === 'mine') tr.gear.items[r.to] = { n: a.n, place: a.place, invested: !!a.invested, ...(a.runes ? { runes: a.runes } : null) };
      else if (p === 'sum') tr.gear.items[r.to] = { n: r.sum };
      else delete tr.gear.items[r.to];
      for (const i of Object.values(tr.gear.items)) if (i.place === 'in:' + r.id) i.place = 'in:' + r.to;
      for (const i of tr.gear.added) if (i.place === 'in:' + r.id) i.place = 'in:' + r.to;
      if (tr.held) tr.held = tr.held.map((h) => Object.assign({}, h, { id: swap(h.id) })).filter((h, x, all) => all.findIndex((y) => y.id === h.id) === x);
      if (tr.dropped) tr.dropped = [...new Set(tr.dropped.map(swap))];
      if (tr.turn && tr.turn.ammo === r.id) tr.turn.ammo = r.to;
    }
    // what is kept is measured against the new file; what says the same as it is no change any more
    const items = {};
    for (const [key, m] of Object.entries(tr.gear.items)) {
      const f = ch.gear.items.find((i) => i.key === key && !i.added);
      if (!f) { if ((tr.gear.added || []).some((a) => a.key === key)) items[key] = m; continue; }
      const was = said(f), out = Object.assign({}, m, { was });
      for (const k of TOLD) if (out[k] !== undefined && same(k, out[k], was[k])) delete out[k];
      if (FIELDS.some((k) => out[k] !== undefined)) items[key] = out;
    }
    tr.gear.items = items;
    if (tr.gear.added && !tr.gear.added.length) delete tr.gear.added;
    if (tr.gear.coins && ch.gear.coins) { if (sameCoins(tr.gear.coins, ch.gear.coins)) delete tr.gear.coins; else tr.gear.coinsWere = Object.assign({}, ch.gear.coins); }
    if (!tr.gear.coins) delete tr.gear.coinsWere;
    // nothing of one left: it isn't in your hands either
    const none = new Set(itemsOf(ch, tr).filter((i) => !i.n).map(idOf));
    if (tr.held) tr.held = tr.held.filter((h) => !none.has(h.id));
    return tr;
  }

  /* ---------- Prices ---------- */
  const CP = { pp: 1000, gp: 100, sp: 10, cp: 1 };
  /** "1 sp for 10" as { cp: 10, per: 10 }; null for no price. */
  function priceOf(rec) {
    const text = String((rec && rec.price) || ''), per = Number((/\bfor (\d+)/.exec(text) || [])[1]) || 1;
    let cp = 0, any = false;
    for (const m of text.replace(/\bfor \d+.*/, '').matchAll(/([\d,]+)\s*(pp|gp|sp|cp)\b/g)) { cp += Number(m[1].replace(/,/g, '')) * CP[m[2]]; any = true; }
    return any && cp ? { cp, per } : null;
  }
  /** What n of it cost, in copper; null for no price. Arrows are sold by the ten, so 11 cost as much as 20. */
  function costOf(rec, n) { const p = priceOf(rec); return p ? Math.ceil(whole(n, MOST) / p.per) * p.cp : null; }
  /** Copper in words, in gold and less: "1 gp 5 sp". */
  function moneyText(cp) {
    const out = [];
    for (const k of ['gp', 'sp', 'cp']) { const n = Math.floor(cp / CP[k]); if (n) out.push(n + ' ' + k); cp -= n * CP[k]; }
    return out.join(' ') || '0 gp';
  }
  const worth = (coins) => COINS.reduce((n, k) => n + (Number(coins[k]) || 0) * CP[k], 0);
  /** The coins left after paying, or null when they don't reach: the biggest that fit first, then one bigger coin broken for change. */
  function pay(coins, cp) {
    if (worth(coins) < cp) return null;
    const left = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, coins);
    for (const k of COINS) { const n = Math.min(left[k], Math.floor(cp / CP[k])); left[k] -= n; cp -= n * CP[k]; }
    if (cp > 0) {
      const k = COINS.slice().reverse().find((x) => left[x] && CP[x] > cp);
      let change = CP[k] - cp;
      left[k]--;
      for (const c of ['gp', 'sp', 'cp']) { const n = Math.floor(change / CP[c]); left[c] += n; change -= n * CP[c]; }
    }
    return left;
  }
  /** A price as typed, in copper: "3 gp 5 sp", "3gp, 5sp", or a bare number, which is gold ("2.5"). null for anything else. */
  function readMoney(text) {
    const s = String(text === null || text === undefined ? '' : text).trim().toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1');
    if (/^\d+(?:\.\d{1,2})?$/.test(s)) return Math.min(1e9, Math.round(Number(s) * CP.gp));
    if (!/^(?:\d+(?:\.\d+)?\s*(?:pp|gp|sp|cp)(?:\s*,\s*|\s*))+$/.test(s)) return null;
    let cp = 0;
    for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(pp|gp|sp|cp)/g)) cp += Number(m[1]) * CP[m[2]];
    return Math.min(1e9, Math.round(cp));
  }
  /** What n of it cost at a percentage of the list price (90: a tenth off), to the nearest copper; null for no price. */
  function costAt(rec, n, percent) {
    const cost = costOf(rec, n), p = Number(percent);
    return cost === null || percent === '' || percent === null || percent === undefined || !Number.isFinite(p) || p < 0 ? cost : Math.round(cost * Math.min(p, 1000) / 100);
  }
  /** As add, paid for from your coins: { tracker, key, cost } or { error }. price: what it costs in all, in copper, when that isn't the list's. */
  function buy(tracker, ch, rec, n, price) {
    const cost = Number.isInteger(price) && price >= 0 ? price : costOf(rec, n);
    if (cost === null) return { error: 'It has no price.' };
    if (!ch || !ch.gear || !whole(n, MOST)) return { error: 'Nothing to buy.' };
    const coins = Object.assign({ pp: 0, gp: 0, sp: 0, cp: 0 }, ch.gear.coins, layerOf(tracker).coins), left = pay(coins, cost);
    if (!left) return { error: 'You have ' + moneyText(worth(coins)) + ': ' + moneyText(cost - worth(coins)) + ' too little.' };
    let out = add(tracker, ch, rec, n), tr = out.tracker;
    for (const k of COINS) tr = setCoin(tr, ch, k, left[k]);
    return { tracker: tr, key: out.key, cost };
  }

  /* ---------- Searching the catalogue ---------- */
  const SHELVES = [{ key: '', label: 'Everything' }, { key: 'consumable', label: 'Consumables' }, { key: 'ammo', label: 'Ammunition' }, { key: 'weapon', label: 'Weapons' }, { key: 'armor', label: 'Armor' }, { key: 'shield', label: 'Shields' },
    { key: 'equipment', label: 'Equipment' }, { key: 'backpack', label: 'Bags' }, { key: 'treasure', label: 'Treasure' }];
  /**
   * The items that fit: every word of the search in the name, or in its kind and traits. Best name first (the whole name, its start, a word's
   * start), then the remastered ones, then by level and name. f: { search, kind, level (at most), common }.
   */
  function browse(list, f) {
    const q = String(f.search || '').trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean), most = f.level === '' || f.level === null || f.level === undefined ? Infinity : Number(f.level);
    const found = [];
    for (const r of list || []) {
      const kind = r.kind === 'kit' ? 'equipment' : r.kind;
      if ((f.kind && kind !== f.kind) || (r.level || 0) > most || (f.common && r.rarity && r.rarity !== 'common')) continue;
      const name = r.name.toLowerCase(), about = words.length ? [name, r.kind, r.category, r.group].concat(r.traits || []).join(' ').toLowerCase() : '';
      if (!words.every((w) => about.includes(w))) continue;
      const rank = !q || name === q ? 0 : name.startsWith(q) ? 1 : (' ' + name).includes(' ' + q) ? 2 : words.every((w) => name.includes(w)) ? 3 : 4;
      found.push({ r, rank });
    }
    return found.sort((a, b) => a.rank - b.rank || !!b.r.remaster - !!a.r.remaster || (a.r.level || 0) - (b.r.level || 0) || a.r.name.localeCompare(b.r.name)).map((x) => x.r);
  }

  return { carry, differences, settle, SHELVES, browse, sameAs, add, remove, buy, pay, priceOf, costOf, costAt, readMoney, moneyText, worth, COINS, INVEST_MAX, idOf, reach, itemsOf, view, limits, bulkText, setCount, move, wear, invest, setRunes, runesCost, setBulk, reset, setCoin };
});
