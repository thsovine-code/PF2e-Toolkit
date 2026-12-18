/* Tiny dice roller. Works in Node (require) and in the browser (window.PF2EDice).
 * Supports formulas like "1d20+9", "2d6+1d4+3", "1d8-1". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EDice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const defaultRng = (sides) => Math.floor(Math.random() * sides) + 1;

  function parse(formula) {
    const s = String(formula).replace(/\s+/g, '').toLowerCase();
    if (!s) throw new Error('Empty dice formula');
    const re = /([+-]?)(?:(\d*)d(\d+)|(\d+))/g;
    const terms = [];
    let consumed = 0, m;
    while ((m = re.exec(s)) !== null) {
      if (m.index !== consumed) throw new Error('Cannot parse dice formula: ' + formula);
      consumed = re.lastIndex;
      const sign = m[1] === '-' ? -1 : 1;
      if (m[3]) terms.push({ sign, count: m[2] === '' ? 1 : parseInt(m[2], 10), sides: parseInt(m[3], 10) });
      else terms.push({ sign, flat: parseInt(m[4], 10) });
    }
    if (consumed !== s.length) throw new Error('Cannot parse dice formula: ' + formula);
    return terms;
  }

  function roll(formula, rng = defaultRng) {
    const terms = parse(formula);
    let total = 0;
    const parts = terms.map((t) => {
      if (t.flat !== undefined) {
        total += t.sign * t.flat;
        return { label: (t.sign < 0 ? '-' : '+') + t.flat, flat: t.sign * t.flat };
      }
      const rolls = [];
      for (let i = 0; i < t.count; i++) rolls.push(rng(t.sides));
      const sub = rolls.reduce((a, b) => a + b, 0) * t.sign;
      total += sub;
      return { label: (t.sign < 0 ? '-' : '') + t.count + 'd' + t.sides, rolls, subtotal: sub };
    });
    return { formula: String(formula), total, parts };
  }

  function d20(rng = defaultRng) { return rng(20); }

  /** "3d6+17" with sides 12 -> "3d12+17". Only the first group of dice changes. */
  function withFirstDieSides(formula, sides) {
    let done = false;
    const parts = parse(formula).map((t) => {
      const sign = t.sign < 0 ? '-' : '+';
      if (t.flat !== undefined) return sign + t.flat;
      const n = done ? t.sides : sides;
      done = true;
      return sign + t.count + 'd' + n;
    });
    return parts.join('').replace(/^\+/, '');
  }

  /* "1d8+1d8+1d8" becomes "3d8", "7d10+1d10+1d10+2" becomes "9d10+2". Anything it cannot read is returned unchanged. */
  function merge(formula) {
    let terms;
    try { terms = parse(formula); } catch (e) { return String(formula); }
    const dice = [];
    let flat = 0;
    for (const t of terms) {
      if (t.flat !== undefined) { flat += t.sign * t.flat; continue; }
      const hit = dice.find((d) => d.sides === t.sides && d.sign === t.sign);
      if (hit) hit.count += t.count; else dice.push({ sign: t.sign, sides: t.sides, count: t.count });
    }
    if (!dice.length) return String(flat);                         // "1+1" reads 2
    let out = dice.map((d, i) => (d.sign < 0 ? '-' : (i ? '+' : '')) + d.count + 'd' + d.sides).join('');
    if (flat) out += (flat < 0 ? '-' : '+') + Math.abs(flat);
    return out;
  }

  return { parse, roll, d20, withFirstDieSides, merge };
});
