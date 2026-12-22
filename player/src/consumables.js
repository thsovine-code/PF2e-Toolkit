/* Bone Ledger player: consumables as cards. Reads an item's rules text (the gear list's): how it is activated, what it heals, and
 * the bonuses it gives. No screen and no character in it. Works in Node (require) and in the browser (window.BLConsumables).
 *
 * What it reads is only offered, never put on by itself: a bonus opens the effect form filled in, for the player to check. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/rules'));
  else root.BLConsumables = factory(root.PF2ERules);
})(typeof self !== 'undefined' ? self : this, function (R) {
  const GLYPHS = { '\u25c6': 1, '\u25c6\u25c6': 2, '\u25c6\u25c6\u25c6': 3 };
  /* Drunk or eaten: one Interact, also where the text forgets to say so (some potions). */
  const TAKEN = new Set(['potion', 'elixir', 'mutagen', 'oil']);
  /* Used with something else: a spell being cast (scroll, wand, catalyst), or set up over time (snare). No card of their own. */
  const NO_CARD = new Set(['scroll', 'wand', 'catalyst', 'snare']);

  /** How an item is activated: { cost: 1|2|3|'free'|'reaction'|null, time ("10 minutes") }, or null when it isn't an action of its own. */
  function activation(item) {
    if (!item || item.kind !== 'consumable' || NO_CARD.has(item.category)) return null;
    const line = /(?:^|\n)Activat(?:e|ion)\b([^\n]*)/.exec(item.text || '');
    if (!line) return TAKEN.has(item.category) && !/^Refill for|^You rig\b/i.test(item.text || '') ? { cost: 1, time: '' } : null;
    const rest = line[1], g = /\u25c6+/.exec(rest), time = /\b(\d+ (?:minutes?|hours?))\b/.exec(rest);
    if (/^\s*Cast a Spell/i.test(rest)) return null;
    if (g && GLYPHS[g[0]]) return { cost: GLYPHS[g[0]], time: '' };
    if (/\(free action\)/i.test(rest)) return { cost: 'free', time: '' };
    if (/\(reaction\)/i.test(rest)) return { cost: 'reaction', time: '' };
    return time ? { cost: null, time: time[1] } : null;
  }
  /** Affixed to something (a talisman, a fulu): it isn't held when it is used. */
  const affixed = (item) => !/^held/.test(item.usage || '') && !TAKEN.has(item.category);

  /** The text without what the card shows elsewhere: how it is activated and worn, the Foundry effect's name, how it is made. */
  function body(text) {
    return String(text || '').split(/\n+/).map((p) => p.replace(/^Usage\s[^\n]*$/, '').replace(/^Activat(?:e|ion)\b.*?(?=(?:Trigger|Requirements?|Frequency)\s|$)/, '').trim())
      .filter((p) => p && !/^(?:Effect: |Craft Requirements )/.test(p)).join('\n\n');
  }
  const sentences = (text) => body(text).split(/(?<=[.!?])\s+|\n+/).filter(Boolean);

  /** The healing it gives when it is used ("3d8+10", "75"), or ''. Healing that waits for something, goes on over time, or mends an object isn't it. */
  function healing(item) {
    for (const s of sentences(item.text)) {
      const m = /\b(?:regains?|recovers?|restores?) \(?(\d+(?:d\d+)?(?:\s*\+\s*\d+)?)\)? (?:healing )?Hit Points\b/i.exec(s);
      if (m && !/\b(?:first|next) time\b|\bevery\b|\bfor each\b|\ban item\b|\bitems you\b|\bif you (?:have|would)\b/i.test(s)) return m[1].replace(/\s/g, '');
    }
    return '';
  }
  /** Temporary Hit Points it gives you as you use it, or 0. */
  function temp(item) {
    if (!TAKEN.has(item.category)) return 0;
    for (const s of sentences(item.text)) { const m = /\bgain\b[^.]*?\b(\d+) temporary Hit Points\b/i.exec(s); if (m && !/\bbattle form\b/i.test(s)) return Number(m[1]); }
    return 0;
  }

  /* ---------- Bonuses ---------- */
  const DURATION = /\b(?:for|lasts?(?: for)?|Duration|next) (?:up to )?(\d+) (round|minute|hour|day)s?\b/i;
  /** How long it lasts, as effects.js writes it ('10m'), or ''. */
  function lasts(text) {
    const m = DURATION.exec(text);
    if (m) return m[2].toLowerCase() === 'day' ? Number(m[1]) * 24 + 'h' : m[1] + m[2].charAt(0).toLowerCase();
    return /\bfor (?:the next|an) hour\b/i.test(text) ? '1h' : /daily preparations/i.test(text) ? 'day' : '';
  }
  const SKILLS = Object.keys(R.SKILL_ABILITY);
  /** What a bonus applies to: { targets, when }, from the words after "bonus to". None it knows: any skill check, when it is one. */
  function appliesTo(words) {
    const said = words.replace(DURATION, '').replace(/\s+/g, ' ').trim(), cut = said.search(/\s(?:against|when|while|if|made|that|to|as long as)\s/i);
    const about = (cut > 0 ? said.slice(0, cut) : said).toLowerCase(), when = cut > 0 ? said.slice(cut).trim().replace(/[,;]?\s*(?:and|but)?\s*(?:you|a)?$/i, '') : '', targets = [];
    if (/\bunarmed attack/.test(about)) targets.push('unarmed'); else if (/\battacks?\b/.test(about)) targets.push('attack');
    if (/\bdamage\b/.test(about)) targets.push('damage');
    if (/\bac\b|armor class/.test(about)) targets.push('ac');
    const saves = ['fortitude', 'reflex', 'will'].filter((s) => new RegExp('\\b' + s + '\\b').test(about));
    if (saves.length) targets.push(...saves); else if (/\bsav(?:e|es|ing)\b/.test(about)) targets.push('saves');
    if (/\bperception\b/.test(about)) targets.push('perception');
    if (/\bspeeds?\b/.test(about)) targets.push('speed');
    const skills = SKILLS.filter((s) => new RegExp('\\b' + s + '\\b').test(about));
    targets.push(...skills.map((s) => 'skill:' + s));
    if (/\blore\b/.test(about)) targets.push('lore');
    if (/\bskill checks?\b/.test(about)) targets.push('skills');
    if (targets.length) return { targets, when };
    return /\bchecks?\b/i.test(said) ? { targets: ['skills'], when: said } : null;
  }
  /** Every typed bonus, and penalty, the item gives whoever uses it, as a form for the effect window: { label, source, mods, lasts }, or null. */
  function bonuses(item) {
    if (['poison', 'snare', 'gadget', 'catalyst', 'drug'].includes(item.category)) return null;   // (a drug's go by its stages)
    const mods = [], text = body(item.text), length = lasts(text);
    if (!length && !TAKEN.has(item.category)) return null;                      // for one check only: said on the card
    for (const s of sentences(item.text)) {
      if (/\b(?:targets?|creatures?|enem(?:y|ies)|foes?|victims?|allies|ally)\b[^.]*\b(?:takes?|gains?)\b/i.test(s) && !/\byou (?:also )?(?:gain|take)\b/i.test(s)) continue;
      const found = [...s.matchAll(/([+-]|\u2212)(\d+)(?:-foot|-feet)? (?:(item|status|circumstance) )?(bonus|penalty) (?:to|on) /gi)];
      found.forEach((m, i) => {
        if (m[4].toLowerCase() === 'bonus' && !m[3]) return;                    // an untyped "bonus" is a slip in the text: left to the player
        const to = appliesTo(s.slice(m.index + m[0].length, found[i + 1] ? found[i + 1].index : undefined).replace(/[.,;]?\s*(?:and|but)?\s*(?:an?|you take an?|you gain an?)?\s*$/i, ''));
        if (!to) return;
        const mod = Object.assign({ type: (m[3] || 'untyped').toLowerCase(), value: (m[1] === '+' ? 1 : -1) * Number(m[2]), targets: to.targets }, to.when ? { when: to.when } : null);
        if (!mods.some((x) => JSON.stringify(x) === JSON.stringify(mod))) mods.push(mod);
      });
    }
    return mods.some((m) => m.value > 0) ? { label: item.name, source: 'Item', mods, lasts: length } : null;
  }

  /** An item of the character's gear (character.js gearOf) as a card, or null for one that has none. splitText and key are character.js's. */
  function card(i, splitText, key) {
    const act = activation(i);
    if (!act) return null;
    const parts = splitText(body(i.text)), away = affixed(i), heal = healing(i), n = temp(i), fx = bonuses(i), does = (/Activat(?:e|ion)\b[^\n]*/.exec(i.text) || [''])[0];
    const traits = (i.traits || []).map(key);
    for (const t of ['concentrate', 'manipulate']) if (!traits.includes(t) && (new RegExp(t, 'i').test(does) || (t === 'manipulate' && /interact/i.test(does)) || (t === 'concentrate' && /envision/i.test(does)))) traits.push(t);
    return Object.assign({ id: 'use:' + i.key, name: i.name, cost: act.cost, traits, trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text, level: i.level,
      source: (i.category && i.category !== 'other' ? i.category.charAt(0).toUpperCase() + i.category.slice(1) : 'Item') + (i.level ? ' ' + i.level : ''), skill: null, trainedOnly: false,
      group: act.cost === 'reaction' || (act.cost === 'free' && parts.trigger) ? 'reaction' : 'item', item: Object.assign({ key: i.key, usage: i.usage || '', affixed: away }, act.time ? { time: act.time } : null, fx ? { fx } : null) },
      // whoever drinks it, or has it put on them, is healed; what is affixed is yours
      heal ? { ability: { heal, to: away || traits.includes('talisman') ? 'me' : 'any' } } : null, n ? { temp: String(n) } : null);
  }

  return { TAKEN, card, activation, affixed, body, healing, temp, lasts, bonuses };
});
