/* The pulse of the GM Aid's turn ring, on this player's own screen. The GM Aid rings the token whose turn it is (an item
 * on the shared map), but Owlbear takes a moving effect only as a local item, one screen at a time; so the ring's mark
 * says how it pulses, and each player's companion draws the wave: one small shader the graphics card runs from its own
 * clock, made once a turn. The mark comes from the room, where anyone may write: only its side and its numbers are used,
 * and those are kept within bounds. The GM's screen has the GM Aid bridge's own pulse.
 * MARK, INK and shader() are the GM Aid's (obr-bridge/sync.js, pulseShader and RING): keep them the same. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/owlbear'));
  else root.BLTurnPulse = factory(root.BLOwlbear);
})(typeof self !== 'undefined' ? self : this, function (OB) {
  const MARK = 'com.pf2e-gm-aid/mark';                 // the GM Aid's, on the ring: { token, kind: 'turn', tone, size, pulse: { strength, rate } }
  const OURS = 'bone-ledger/turn-pulse';               // on the local items drawn here
  const INK = { enemy: '#e5484d', ally: '#ffcf3f', pc: '#3fbf6f', neutral: '#aeb7c4' };
  const LASTS = 1.6, REACH = 0.25;                     // a wave's seconds; how far it goes, of the ring's width
  const within = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

  /** The waves this map should show: [{ token, tone, strength, rate, size, x, y, z }], (x, y) the ring's middle. A hidden ring has none. */
  function wanted(items) {
    const tokens = new Set(items.filter(OB.isToken).map((i) => i.id)), out = new Map();
    for (const i of items) {
      const m = i && i.metadata && i.metadata[MARK];
      if (!m || m.kind !== 'turn' || !m.pulse || i.visible === false || !tokens.has(i.attachedTo) || out.has(i.attachedTo) || out.size >= 12) continue;
      const strength = within(m.pulse.strength, 10, 100), rate = within(m.pulse.rate, 5, 30), size = within(m.size, 10, 20000);
      const p = i.position || {}, s = i.scale || {}, sx = within(s.x, -100, 100) || 1, sy = within(s.y, -100, 100) || 1, a = (within(i.rotation, -3600, 3600) || 0) * Math.PI / 180;
      if (strength === null || rate === null || size === null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      const hx = size * sx / 2, hy = size * sy / 2;    // the ring turns (and flips: a scale below 0) with its token, about its own corner
      out.set(i.attachedTo, { token: i.attachedTo, tone: Object.prototype.hasOwnProperty.call(INK, m.tone) ? m.tone : 'enemy', strength, rate, size: size * Math.max(Math.abs(sx), Math.abs(sy)),
        x: p.x + hx * Math.cos(a) - hy * Math.sin(a), y: p.y + hx * Math.sin(a) + hy * Math.cos(a), z: Number.isFinite(i.zIndex) ? i.zIndex - 1 : 0 });
    }
    return [...out.values()];
  }
  const keyOf = (w) => [w.tone, w.strength, w.rate, Math.round(w.size)].join(' ');

  function shader(r, reach, ink, strength, every) {
    const f = (n) => n.toFixed(3), rgb = [1, 3, 5].map((i) => f(parseInt(ink.slice(i, i + 2), 16) / 255)).join(', ');
    return `uniform float time;
uniform vec2 size;

half4 main(float2 coord) {
  float t = mod(time, ${f(every)}) / ${f(LASTS)};
  if (t >= 1.0) return vec4(0.0);
  float out1 = 1.0 - (1.0 - t) * (1.0 - t);
  float wide = ${f(reach)} * (0.12 + 0.16 * t) * ${f(0.6 + 0.8 * strength)};
  float away = abs(length(coord - size * 0.5) - (${f(r)} + ${f(reach)} * 0.7 * out1));
  float a = (1.0 - smoothstep(0.0, wide, away)) * (1.0 - t) * ${f(strength)};
  return vec4(vec3(${rgb}) * a, a);
}`;
  }
  /** The local item for one wave: attached to the token, under the ring, and clicks go through it. */
  function waveItem(w, id, playerId, now) {
    const reach = w.size * REACH, all = w.size + reach * 2;
    return {
      id, type: 'EFFECT', name: 'Current turn pulse', layer: 'ATTACHMENT', attachedTo: w.token, locked: true, disableHit: true, visible: true,
      position: { x: w.x - all / 2, y: w.y - all / 2 }, rotation: 0, scale: { x: 1, y: 1 }, zIndex: w.z,
      createdUserId: playerId, lastModifiedUserId: playerId, lastModified: new Date(now).toISOString(), metadata: { [OURS]: true },
      width: all, height: all, effectType: 'STANDALONE', blendMode: 'SRC_OVER', uniforms: [], sksl: shader(w.size / 2, reach, INK[w.tone], w.strength / 100, 60 / w.rate)
    };
  }

  /** Keeps the waves in step with the map. opts: { obr: { local: { getAll, add, remove } }, playerId, uuid }.
   * see(items): the map as it is now; newScene(): another map is open; stop(). It is decoration: three failures running
   * and it leaves off until the next map. */
  function createPulse(opts) {
    const local = opts.obr.local, uuid = opts.uuid || (() => crypto.randomUUID());
    let drawn = new Map(), fresh = true, fails = 0, latest = [], busy = false, again = false, stopped = false, scene = 0;
    async function step() {
      const mine = scene;
      if (fresh) {
        // Waves a companion before this one left (the extension was reloaded).
        const left = (await local.getAll()).filter((i) => i.metadata && i.metadata[OURS]).map((i) => i.id);
        await local.remove(left);
        if (mine !== scene) return;
        fresh = false; drawn = new Map();
      }
      const want = new Map((stopped ? [] : latest).map((w) => [w.token, w]));
      const gone = [...drawn].filter(([token, d]) => !want.has(token) || keyOf(want.get(token)) !== d.key);
      if (gone.length) { await local.remove(gone.map(([, d]) => d.id)); for (const [token] of gone) drawn.delete(token); }
      const add = [...want.values()].filter((w) => !drawn.has(w.token)).map((w) => ({ w, item: waveItem(w, uuid(), opts.playerId, Date.now()) }));
      if (!add.length) return;
      await local.add(add.map((a) => a.item));
      if (mine === scene) for (const a of add) drawn.set(a.w.token, { id: a.item.id, key: keyOf(a.w) });
    }
    async function run() {
      if (busy) { again = true; return; }
      busy = true;
      do {
        again = false;
        if (fails > 2) break;
        try { await step(); fails = 0; } catch (e) { fails++; fresh = true; }      // what is on the screen is not known now: look again
      } while (again);
      busy = false;
    }
    const differs = () => fresh || latest.length !== drawn.size || latest.some((w) => !drawn.has(w.token) || drawn.get(w.token).key !== keyOf(w));
    return {
      see(items) { if (stopped) return; latest = wanted(items); if (busy || differs()) run(); },
      newScene() { scene++; drawn = new Map(); fresh = true; fails = 0; },
      stop() { stopped = true; latest = []; run(); }
    };
  }
  return { MARK, OURS, INK, wanted, shader, waveItem, createPulse };
});
