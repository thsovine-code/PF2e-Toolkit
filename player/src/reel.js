/* The roll highlight's slot reel: how its numbers tumble before they land. A number spins at a steady fast pace while
 * the roll is out (with Dice+, until Owlbear answers), then slows on an ease-out curve for about a second and lands on
 * the result. A check lands on its d20 first; the modifier then pops up beside it, and the number bounces to the total. Only the timing and the stand-in numbers are here, so they can be tested in Node; the reel component in
 * app.js draws them. A UMD module, like the others. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLReel = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SPIN_MS = 45;       // one number while it spins
  const LAND_MS = 1000;     // the slowing down, from the moment the result is known
  const SLOW_MS = 260;      // the last numbers before it lands
  const BLUR_PX = 2.6;      // the blur at full speed
  const NAT_HOLD_MS = 320;  // a check's d20, at rest, before its modifier shows
  const MOD_MS = 480;       // the modifier up, before the number bounces to the total

  /** How long each number stays up while the reel slows: [ms], growing on an ease-out curve, adding up to about
   * total (the last one is the result). */
  function landing(total, fast, slow) {
    const t = total || LAND_MS, a = fast || SPIN_MS, b = slow || SLOW_MS;
    const out = [];
    let sum = 0;
    while (sum < t && out.length < 60) {
      const k = Math.min(1, sum / t);
      const d = Math.round(a + (b - a) * k * k);
      out.push(d);
      sum += d;
    }
    return out;
  }

  /** The blur for a number shown for d ms: strong at full speed, none once it has slowed right down. */
  function blurFor(d, fast, slow) {
    const a = fast || SPIN_MS, b = slow || SLOW_MS;
    const k = Math.max(0, Math.min(1, (d - a) / (b - a)));
    return Math.round(BLUR_PX * (1 - k) * (1 - k) * 10) / 10;
  }

  /** A stand-in number between lo and hi (whole numbers, both included), never the one just shown, so each tick
   * visibly changes. rng() gives [0, 1). */
  function between(lo, hi, last, rng) {
    const r = rng || Math.random;
    let a = Math.round(Number.isFinite(lo) ? lo : 1), b = Math.round(Number.isFinite(hi) ? hi : a + 19);
    if (b < a) [a, b] = [b, a];
    if (a === b) return a;
    let n = a + Math.floor(r() * (b - a + 1));
    if (n === last) n = n === b ? a : n + 1;
    return n;
  }

  /** A check's modifier as it pops up beside the d20: "+10", "+0", "−2" (a real minus sign). */
  const modText = (mod) => (Number.isFinite(mod) ? (mod < 0 ? '\u2212' + Math.abs(mod) : '+' + mod) : '');

  /** The range a check's total can take: bonus + 1 to bonus + 20. */
  const checkRange = (bonus) => (Number.isFinite(bonus) ? [bonus + 1, bonus + 20] : [1, 20]);

  return { SPIN_MS, LAND_MS, SLOW_MS, BLUR_PX, NAT_HOLD_MS, MOD_MS, landing, blurFor, between, modText, checkRange };
});
