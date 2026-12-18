/* A necromancer's thralls: the Strikes they make when commanded, worked out from the PC's sheet. Pathbuilder prints none of
 * this and Foundry's files do not have it either, so the numbers below are the class's own rules (Impossible Magic, "Thralls").
 * Works in Node (require) and in the browser (window.PF2EThralls). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2EThralls = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PHYSICAL = ['bludgeoning', 'piercing', 'slashing'];

  /* The names on a sheet: abilities and spells, and the feats and specials a PDF only lists in its description. */
  function has(sheet, name) {
    const is = (x) => String(x.name || '').toLowerCase() === name.toLowerCase();
    return (sheet.abilities || []).some(is) || (sheet.spellcasting || []).some((en) => (en.spells || []).some(is)) || String(sheet.description || '').toLowerCase().includes(name.toLowerCase());
  }
  const hasThralls = (sheet) => !!sheet && (has(sheet, 'Create Thrall') || has(sheet, 'Command a Thrall'));

  /* A thrall attacks with the necromancer's spell attack modifier. Grave spells are focus spells, so that entry is the one;
   * without it, the occult spells, or else whatever the PC casts best. */
  function spellAttack(sheet) {
    const all = (sheet.spellcasting || []).filter((en) => Number.isFinite(en.attack));
    const best = (list) => list.reduce((a, b) => (!a || b.attack > a.attack ? b : a), null);
    const en = all.find((e) => e.type === 'focus') || best(all.filter((e) => e.tradition === 'occult')) || best(all);
    return en ? en.attack : null;
  }

  /** 1d6, and 1d6 more at 5th level and every 4 levels after. */
  const strikeDice = (level) => 1 + Math.max(0, Math.floor((level - 1) / 4));
  /** Thrall Charge's extra dice, by its rank. */
  const chargeDice = (rank) => (rank >= 10 ? 4 : rank >= 6 ? 3 : rank >= 2 ? 2 : 1);

  /** The thrall Strikes for a PC's card: a plain one, and one with Thrall Charge if the PC has it. pick is what was chosen on
   *  the card: { type: the damage type, destroy: the thrall is destroyed by its charge }. Empty for anyone else. */
  function strikes(sheet, pick) {
    const bonus = hasThralls(sheet) ? spellAttack(sheet) : null;
    if (bonus === null) return [];
    const level = Math.max(1, Number(sheet.level) || 1), rank = Math.ceil(level / 2), p = pick || {};
    // a spirit necromancer's thralls can deal these instead
    const types = /grim fascination \(spirit/i.test(sheet.description || '') ? PHYSICAL.concat('spirit', 'void') : PHYSICAL;
    const type = types.includes(p.type) ? p.type : types[0];
    const holy = has(sheet, 'The Hallowed Dead') ? 'holy' : has(sheet, 'The Unholy Dead') ? 'unholy' : '';
    const make = (id, name, dice, flat, more) => Object.assign({
      id, name, attackType: 'melee', bonus, traits: ['unarmed'].concat(holy || []), effects: [], spellAttack: true, types, type,
      damage: [{ formula: dice + 'd6' + (flat ? '+' + flat : ''), type }].concat(holy ? [{ formula: level >= 10 ? '2' : '1', type: 'spirit' }] : [])
    }, more);
    const out = [make('thrall', 'Thrall Strike', strikeDice(level), 0)];
    if (has(sheet, 'Thrall Charge')) out.push(make('thrall-charge', 'Thrall Charge', strikeDice(level) + chargeDice(rank), p.destroy ? rank : 0, { destroyBonus: rank, destroy: !!p.destroy }));
    return out;
  }

  /** What the table needs to know about the thralls themselves, as one ability on the card, with what this PC's fascination
   *  and method (named in a PDF's specials) change. Null for anyone without thralls. */
  function summary(sheet) {
    if (!hasThralls(sheet)) return null;
    const level = Math.max(1, Number(sheet.level) || 1), about = String(sheet.description || ''), chose = (what, which) => new RegExp(what + ' \\(' + which, 'i').test(about);
    const fascination = (which) => chose('grim fascination', which), method = (which) => chose('fatal method', which);
    const lines = [
      'Level -1, mindless, undead, Small or Medium, 1 HP, Speed ' + (fascination('bone') ? 20 : 15) + ' feet. Lasts 1 minute.',
      'Immune to bleed, death effects, disease, mental and poison. It fails every check, and every check against it succeeds. It acts only when commanded.',
      'It can flank. Its space is difficult terrain, and a creature moving through pushes it aside.'
    ];
    if (fascination('blood')) lines.push('Blood: the necromancer regains ' + strikeDice(level) + ' HP whenever a thrall is destroyed.');
    if (fascination('flesh')) lines.push('Flesh: a destroyed thrall can leave difficult terrain in its space for 10 minutes.');
    if (fascination('spirit')) lines.push('Spirit: its Strikes can deal spirit or void damage instead.');
    if (method('puppeteer')) lines.push('Puppeteer: once a round, Create Thrall makes one more thrall.');
    if (method('reaper')) lines.push('Reaper: once a round after Create Thrall, a free melee Strike against a creature in reach that is next to a thrall.');
    return { name: 'Thralls', actionType: 'passive', actions: null, category: '', traits: [], text: lines.join('\n\n') };
  }

  return { summary, hasThralls, spellAttack, strikeDice, chargeDice, strikes };
});
