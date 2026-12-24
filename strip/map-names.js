/* The strip's names on the map: under each token that has a portrait, the name its portrait has. They are Owlbear's local items,
 * which only this browser sees, so nothing is written to the shared map and everybody sets them for their own screen. A token with a
 * label of its own shows its name already and gets none.
 *
 * A name is a dark pill and a text for each line, in map units (a square is 150), so it keeps its size beside the token at any zoom;
 * Owlbear's LABEL items don't (the GM Aid's obr-bridge/sync.js found that out, and textWidth and pill are its own). The pieces are
 * attached to the token: Owlbear moves them with it and takes them away with it. They ignore clicks.
 * No Owlbear calls here but through obr, so it can be tested in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OverheadNames = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const OURS = 'com.pf2e-toolkit.strip/name';     // on the local items drawn here
  const LOOK = { fill: '#12171e', opacity: 0.8, ink: '#e8edf3', turn: '#ffcf3f', faint: 0.55, away: 10, pad: 8, line: 1.2, font: [18, 34], share: 0.145, least: 120 };
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  /** About how wide a text is in Owlbear's Roboto: nothing here can measure it, and the pill's padding covers the rest. */
  function textWidth(text, size) {
    let w = 0;
    for (const c of text) w += c.codePointAt(0) >= 0x2e80 ? 1 : /[ijlI.,:;|!' ]/.test(c) ? 0.26 : /[frt()\-]/.test(c) ? 0.36 : /[mwMW%]/.test(c) ? 0.87 : /[A-Z]/.test(c) ? 0.65 : 0.56;
    return Math.ceil(w * size);
  }
  /** A name in two lines at most, as under the portraits: one too long is cut short, but not the number at its end (tail).
   * fits(text): whether a line has room for it. */
  function linesOf(name, tail, fits) {
    const cut = (text, end) => {
      const rest = end ? ' ' + end : '';
      let body = Array.from(text);
      while (body.length > 1 && !fits(body.join('').trim() + '\u2026' + rest)) body = body.slice(0, -1);
      return body.join('').trim() + '\u2026' + rest;
    };
    if (fits(name)) return [name];
    const words = name.split(' ');
    let first = words.shift();
    while (words.length && fits(first + ' ' + words[0])) first += ' ' + words.shift();
    // The number doesn't stand on a line of its own if the word before it can come down with it.
    const last = first.lastIndexOf(' ');
    if (tail && last > 0 && words.join(' ') === tail && fits(first.slice(last + 1) + ' ' + tail)) { words.unshift(first.slice(last + 1)); first = first.slice(0, last); }
    if (!fits(first)) first = cut(first, '');
    if (!words.length) return [first];
    const rest = words.join(' ');
    return [first, fits(rest) ? rest : cut(tail && rest !== tail ? rest.slice(0, -tail.length).trim() : rest, tail && rest !== tail ? tail : '')];
  }
  // Owlbear's path commands by number: 0 move, 1 line, 4 cubic curve, 5 close.
  function pill(w, h, r) {
    const k = r * 0.5523;
    return [[0, r, 0], [1, w - r, 0], [4, w - r + k, 0, w, r - k, w, r], [1, w, h - r], [4, w, h - r + k, w - r + k, h, w - r, h], [1, r, h], [4, r - k, h, 0, h - r + k, 0, h - r], [1, 0, r], [4, 0, r - k, r - k, 0, r, 0], [5]];
  }

  /** Whether a token shows a label of its own on the map. */
  function labelled(item) {
    const t = item.text;
    if (!isObj(t)) return false;
    return (typeof t.plainText === 'string' && t.plainText.trim() !== '') || (t.type === 'RICH' && /"text":"[^"]/.test(JSON.stringify(t.richText || [])));
  }
  const placeOf = (item) => { const p = isObj(item.position) ? item.position : {}; return p.x + ',' + p.y; };
  /** The names this screen's map should show. tiles: the strip's (strip-core.js view), so nobody's name is here that isn't there.
   * Returns [{ id (the token's), name, tail, active, hidden, at (where the token stands), key (what the look depends on) }]. */
  function wanted(tiles, items) {
    const byId = new Map((items || []).map((i) => [i.id, i])), out = [];
    for (const t of tiles || []) {
      const item = byId.get(t.id);
      if (!item || labelled(item)) continue;
      const image = isObj(item.image) ? item.image : {};
      out.push({ id: t.id, name: t.name, tail: t.tail || '', active: !!t.active, hidden: !!t.hidden, at: placeOf(item),
        key: JSON.stringify([t.name, !!t.active, !!t.hidden, item.scale, item.rotation, image.width, image.height, item.grid]) });
    }
    return out;
  }

  /** The local items of one name. o: { want (as wanted gives it), box (the token's { min, max }), gm, playerId, now, newId }. */
  function nameItems(o) {
    const w = o.want, wide = o.box.max.x - o.box.min.x, mid = (o.box.min.x + o.box.max.x) / 2, top = o.box.max.y + LOOK.away;
    const font = Math.round(Math.min(LOOK.font[1], Math.max(LOOK.font[0], wide * LOOK.share))), row = Math.round(font * LOOK.line);
    const room = Math.max(LOOK.least, wide) - LOOK.pad, width = (text) => textWidth(text, font);        // two side by side don't cover each other's
    const lines = linesOf(w.name, w.tail, (text) => width(text) <= room), across = Math.max(...lines.map(width)) + LOOK.pad * 2, high = lines.length * row + 4;
    const see = w.hidden ? LOOK.faint : 1, ink = w.active ? LOOK.turn : LOOK.ink;
    /* It stands straight under a turned token, and is made again for one that grows. For a player, Owlbear itself hides it with its
     * token, before this hears of that; a GM goes on seeing it. */
    const loose = ['ROTATION', 'SCALE', 'LOCKED', 'COPY'].concat(o.gm ? ['VISIBLE'] : []);
    const base = (x, y, z) => ({
      id: o.newId(), name: 'Name: ' + w.name, layer: 'TEXT', attachedTo: w.id, disableAttachmentBehavior: loose, locked: true, disableHit: true, visible: true,
      position: { x, y }, rotation: 0, scale: { x: 1, y: 1 }, zIndex: o.now + z,
      createdUserId: o.playerId, lastModifiedUserId: o.playerId, lastModified: new Date(o.now).toISOString(), metadata: { [OURS]: { token: w.id } }
    });
    const slack = 40;                             // so a line a little wider than was reckoned isn't broken in two
    return [Object.assign(base(mid - across / 2, top, 0), {
      type: 'PATH', commands: pill(across, high, Math.min(8, high / 2)), fillRule: 'nonzero',
      style: { fillColor: LOOK.fill, fillOpacity: LOOK.opacity * see, strokeColor: LOOK.fill, strokeOpacity: 0, strokeWidth: 0, strokeDash: [] }
    })].concat(lines.map((text, i) => Object.assign(base(mid - across / 2 - slack, top + 2 + i * row, i + 1), {
      type: 'TEXT',
      text: {
        richText: [{ type: 'paragraph', children: [{ text }] }], plainText: text,
        style: { padding: 0, fontFamily: 'Roboto', fontSize: font, fontWeight: w.active ? 700 : 400, textAlign: 'CENTER', textAlignVertical: 'MIDDLE', fillColor: ink, fillOpacity: see, strokeColor: ink, strokeOpacity: 1, strokeWidth: 0, lineHeight: LOOK.line },
        type: 'PLAIN', width: across + slack * 2, height: row
      }
    })));
  }

  /** Keeps the names in step with the strip. opts: { obr: { local: { getAll, add, remove }, items: { getBounds } }, playerId(), uuid,
   * failed(why): it has left off ('' once it goes on) }.
   * see(tiles, items, gm): the strip and the map as they are now; newScene(): another map is open; stop(). It is decoration: three
   * failures running and it leaves off until the next map. */
  function createNames(opts) {
    const obr = opts.obr, local = obr.local, uuid = opts.uuid || (() => crypto.randomUUID());
    const failed = opts.failed || (() => { /* nobody to tell */ });
    let want = new Map(), drawn = new Map(), gm = false, fresh = true, fails = 0, scene = 0, busy = null, again = false, stopped = false;
    const right = (w) => drawn.has(w.id) && drawn.get(w.id).key === keyOf(w);
    const keyOf = (w) => (gm ? 'gm ' : '') + w.key;
    const idsOf = (tokens) => tokens.flatMap((id) => drawn.get(id).ids);
    async function step() {
      const mine = scene;
      if (fresh) {
        // Those a strip before this one left (the extension was reloaded).
        const left = (await local.getAll()).filter((i) => i.metadata && i.metadata[OURS]).map((i) => i.id);
        if (left.length) await local.remove(left);
        if (mine !== scene) return;
        fresh = false; drawn = new Map();
      }
      // First those to go: one may be of a token the players shouldn't see any more.
      const gone = [...drawn.keys()].filter((id) => !want.has(id));
      if (gone.length) { await local.remove(idsOf(gone)); if (mine !== scene) return; for (const id of gone) drawn.delete(id); }
      const late = [...want.values()].filter((w) => !right(w));
      if (!late.length) return;
      let why = null;
      const boxes = await Promise.all(late.map((w) => obr.items.getBounds([w.id]).catch((e) => { why = e; return null; })));
      if (mine !== scene) return;
      if (why && !boxes.some(Boolean)) throw why;      // one alone may just have gone
      const still = (w) => want.has(w.id) && want.get(w.id).at === w.at;         // one that moved meanwhile is looked at again: its moving asks for that
      const made = late.map((w, i) => ({ w, box: boxes[i], key: keyOf(w) })).filter((m) => m.box && m.box.min && m.box.max && still(m.w));
      if (!made.length) return;
      for (const m of made) m.items = nameItems({ want: m.w, box: m.box, gm, playerId: opts.playerId ? opts.playerId() : '', now: Date.now(), newId: uuid });
      await local.add(made.flatMap((m) => m.items));
      if (mine !== scene) return;
      const old = idsOf(made.map((m) => m.w.id).filter((id) => drawn.has(id)));
      for (const m of made) drawn.set(m.w.id, { key: still(m.w) ? m.key : '', ids: m.items.map((i) => i.id) });
      if (old.length) await local.remove(old);    // after the new ones are there, so a name doesn't blink
    }
    function run() {
      if (busy) { again = true; return busy; }
      busy = (async () => {
        await null;
        do {
          again = false;
          if (fails > 2) break;
          try { await step(); fails = 0; } catch (e) {
            fresh = true;                         // what is on the screen is not known now: look again, but not for ever
            if (++fails > 2) failed(String((e && e.message) || e || 'No reason given').slice(0, 200)); else again = !stopped;
          }
        } while (again);
        busy = null;
      })();
      return busy;
    }
    const differs = () => fresh || drawn.size !== want.size || [...want.values()].some((w) => !right(w));
    return {
      see(tiles, items, isGm) { if (stopped) return; gm = !!isGm; want = new Map(wanted(tiles, items).map((w) => [w.id, w])); if (busy || differs()) run(); },
      newScene() { scene++; drawn = new Map(); fresh = true; fails = 0; failed(''); },
      stop() { stopped = true; want = new Map(); return drawn.size || busy ? run() : Promise.resolve(); }
    };
  }
  return { OURS, LOOK, textWidth, linesOf, labelled, wanted, nameItems, createNames };
});
