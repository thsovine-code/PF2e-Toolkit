/* Dice rolled somewhere else (Dice+ in Owlbear Rodeo) fed into the app's own rules. Works in Node (require) and in the
 * browser (window.PF2ERemoteDice). The rules functions take an rng(sides) and never branch on what a die shows, so a
 * dry run with a recording rng tells exactly which dice a roll needs; those go to Dice+ as plain notation ("1d20+14",
 * "2d6+1d4+3"), and the same roll is then run again with an rng that hands out the dice Dice+ rolled. The answer comes
 * from the room, so it is checked hard: the dice must be exactly the ones asked for, each a whole number on the die. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2ERemoteDice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const MAX_DICE = 100, MAX_SIDES = 1000;

  /** The die sizes a roll asks for, in order. `run(rng)` must be free of side effects. */
  function sidesOf(run) {
    const sides = [];
    run((n) => { sides.push(n); return 1; });
    return sides;
  }

  /** { 20: 1, 6: 2 } kept in first-seen order, as [[20, 1], [6, 2]]. */
  function countBySides(sides) {
    const out = [];
    for (const s of sides) {
      const hit = out.find((x) => x[0] === s);
      if (hit) hit[1] += 1; else out.push([s, 1]);
    }
    return out;
  }

  /** Dice+ notation for those dice plus a flat number, or '' when there is nothing to roll or it is too big to send. */
  function notation(sides, flat) {
    if (!sides.length || sides.length > MAX_DICE) return '';
    if (sides.some((s) => !Number.isInteger(s) || s < 2 || s > MAX_SIDES)) return '';
    const f = Number.isFinite(flat) ? Math.round(flat) : 0;
    return countBySides(sides).map(([s, n]) => n + 'd' + s).join('+') + (f ? (f < 0 ? '-' : '+') + Math.abs(f) : '');
  }

  /** The flat numbers in a list of formulas ("2d6+3", "1d4-1" -> 2), read with the app's own dice parser. */
  function flatOf(formulas, dice) {
    let total = 0;
    for (const f of formulas || []) {
      try { for (const t of dice.parse(f)) if (t.flat !== undefined) total += t.sign * t.flat; } catch (e) { /* not a formula */ }
    }
    return total;
  }

  /** Checks rolled dice ([[sides, value], ...]) against the dice asked for. Returns { values: Map sides -> [values] } or { error }. */
  function check(sides, rolled) {
    if (!Array.isArray(rolled) || rolled.length !== sides.length) return { error: 'Dice+ rolled ' + (Array.isArray(rolled) ? rolled.length : 0) + ' dice, not ' + sides.length + '.' };
    const values = new Map();
    for (const pair of rolled) {
      if (!Array.isArray(pair) || pair.length !== 2) return { error: 'Dice+ sent a die the app cannot read.' };
      const [s, v] = pair;
      if (!Number.isInteger(s) || !Number.isInteger(v) || v < 1 || v > s) return { error: 'Dice+ sent a die the app cannot read.' };
      if (!values.has(s)) values.set(s, []);
      values.get(s).push(v);
    }
    for (const [s, n] of countBySides(sides)) {
      if (!values.has(s) || values.get(s).length !== n) return { error: 'Dice+ rolled different dice from the ones asked for.' };
    }
    return { values };
  }

  /** An rng that hands out those values, each die size in the order rolled. */
  function queue(values) {
    const left = new Map([...values].map(([s, list]) => [s, list.slice()]));
    return (s) => {
      const list = left.get(s);
      if (!list || !list.length) throw new Error('No d' + s + ' left from Dice+');
      return list.shift();
    };
  }

  /** "Ghoul 2: Jaws attack", cut to the 40 characters Dice+ shows beside the GM's name. */
  function label(who, title) {
    const text = String([who, title].filter(Boolean).join(': ')).replace(/\s+/g, ' ').trim();
    return text.length > 40 ? text.slice(0, 39) + '…' : text;
  }

  return { sidesOf, countBySides, notation, flatOf, check, queue, label, MAX_DICE };
});
