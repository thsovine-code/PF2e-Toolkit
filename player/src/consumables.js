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

  /** Ammunition that does something of its own, as a viper arrow; not arrows by the ten, rounds or magazines. */
  const isSpecialAmmo = (i) => !!i && i.kind === 'ammo' && !(i.per > 1) && !/^Rounds \(|\bMagazine\b/.test(i.name) && (i.level > 0 || (i.traits || []).includes('magical'));
  /** Thrown and gone: a bomb, or a vial of holy water. */
  const isBomb = (i) => !!i && i.kind === 'weapon' && (i.traits || []).includes('consumable') && (i.group === 'bomb' || (i.traits || []).includes('splash'));
  /** What a bomb does on a hit: its damage, what it leaves burning, and its splash, which a critical hit doesn't double. */
  function bombDamage(i, flat) {
    const t = String(i.text || ''), says = /\b(\d+) (\w+) splash damage/.exec(t), out = [];
    const splash = i.splash ? { n: i.splash, type: (i.damage && i.damage.type) || (i.persistent && i.persistent.type) || '' } : says ? { n: Number(says[1]), type: says[2] } : null;
    if (i.damage) out.push({ formula: i.damage.formula + (flat ? (flat > 0 ? '+' : '') + flat : ''), type: i.damage.type });
    if (i.persistent) out.push({ formula: i.persistent.formula, type: i.persistent.type, persistent: true });
    if (splash) out.push({ formula: String(splash.n), type: splash.type, single: true, splash: true, label: 'Splash' });
    return out;
  }
  /** Whether a weapon that shoots this (Foundry's name: 'arrows', 'rounds-jezail') can shoot the item. */
  function shotBy(item, ammo) {
    const same = (x) => x === ammo || 'magazine-' + x.replace(/-magazine$/, '') === ammo;
    if ((item.fits || []).length) return item.fits.some(same);
    const said = (/(?:^|\n)Ammunition ([^\n]*)/i.exec(item.text || '') || [])[1] || 'any';
    return /any/i.test(said) || (/round/i.test(said) && /^rounds-/.test(ammo)) || (/pellet/i.test(said) && /pellets/.test(ammo));
  }

  /* ---------- Damage and saves at the item's own DC ---------- */
  const KINDS = 'acid|bludgeoning|cold|electricity|fire|force|mental|piercing|poison|slashing|sonic|spirit|vitality|void';
  /**
   * What it does to others: { damage: [{ formula, type, persistent? }], save: { statistic, basic }, dc, said }, or null. Only where the text has
   * one save, that the user doesn't make: an affliction's stages, a choice of several, and damage with no save are left to the player.
   * said: the sentence that asks for the save, for the results the text gives no lines of their own.
   */
  function harm(item) {
    if (['poison', 'drug'].includes(item.category)) return null;
    const text = body(item.text), all = [...text.matchAll(/\bDC (\d+) (basic )?(Fortitude|Reflex|Will)\b/gi)];
    if (/\bStage 1\b/.test(text) || all.length !== 1) return null;
    const list = sentences(item.text), at = list.findIndex((s) => /\bDC \d+ (?:basic )?(?:Fortitude|Reflex|Will)\b/i.test(s)), said = list[at];
    if (/\byou (?:must|can|have to|immediately|also|then)\b[^.]*\b(?:attempt|succeed|save)\b|\byou drink from\b/i.test(said) && !/\bcreatures?\b[^.]*\b(?:attempt|succeed)/i.test(said)) return null;
    const basic = !!all[0][2] || /\bbasic (?:Fortitude|Reflex|Will)/i.test(said), found = [];
    if (basic) {
      const near = [said].concat(list.slice(Math.max(0, at - 2), at).reverse(), list.slice(at + 1, at + 2)).find((s) => new RegExp('\\d+d\\d+[^.]*\\b(?:' + KINDS + ')\\b', 'i').test(s)) || '';
      if (/\bor \d+d\d+\b|\bon a critical\b[^.]*\d+d\d+/i.test(near)) return null;
      for (const m of near.matchAll(new RegExp('\\b(\\d+d\\d+(?:\\s*\\+\\s*\\d+)?) (persistent )?(' + KINDS + ')\\b', 'gi'))) found.push(Object.assign({ formula: m[1].replace(/\s/g, ''), type: m[3].toLowerCase() }, m[2] ? { persistent: true } : null));
      if (!found.length || found.length > 3) return null;
    }
    return { damage: found, save: { statistic: all[0][3].toLowerCase(), basic }, dc: Number(all[0][1]), said };
  }

  /** How an item is activated: { cost: 1|2|3|'free'|'reaction'|null, time ("10 minutes") }, or null when it isn't an action of its own. */
  function activation(item) {
    if (isSpecialAmmo(item)) {      // activated, then shot before the turn ends; one with nothing to activate is only loaded
      const a = /(?:^|\n)Activate\b[^\n]*?(\u25c6+)/.exec(item.text || '');
      return { cost: a ? GLYPHS[a[1]] : 'free', time: '' };
    }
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
    if (item.kind === 'ammo') return null;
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
    if (mods.some((m) => m.value > 0)) return { label: item.name, source: 'Item', mods, lasts: length };
    // no numbers, but it lasts (a potion of flying): an effect that only keeps the time
    if (!mods.length && length && TAKEN.has(item.category) && !harm(item)) return { label: item.name, source: 'Item', mods, lasts: length, bare: true, note: sentences(item.text).filter((s) => DURATION.test(s) || /\byou (?:gain|become|can)\b/i.test(s)).slice(0, 2).join(' ') };
    return null;
  }

  /** An item of the character's gear (character.js gearOf) as a card, or null for one that has none. splitText and key are character.js's. */
  function card(i, splitText, key) {
    const act = activation(i);
    if (!act) return null;
    const ammo = isSpecialAmmo(i), hurts = !ammo && harm(i), shot = ammo && harm(i);
    const parts = splitText(body(i.text).replace(/^Ammunition [^\n]*\n+/, '')), away = ammo || affixed(i), heal = healing(i), n = temp(i), fx = bonuses(i), does = (/Activat(?:e|ion)\b[^\n]*/.exec(i.text) || [''])[0];
    const traits = (i.traits || []).map(key);
    for (const t of ['concentrate', 'manipulate']) if (!traits.includes(t) && (new RegExp(t, 'i').test(does) || (t === 'manipulate' && /interact/i.test(does)) || (t === 'concentrate' && /envision/i.test(does)))) traits.push(t);
    return Object.assign({ id: 'use:' + i.key, name: i.name, cost: act.cost, traits, trigger: parts.trigger, requirements: parts.requirements, frequency: parts.frequency, text: parts.text, level: i.level,
      source: ammo ? 'Ammunition' + (i.level ? ' ' + i.level : '') : (i.category && i.category !== 'other' ? i.category.charAt(0).toUpperCase() + i.category.slice(1) : 'Item') + (i.level ? ' ' + i.level : ''), skill: null, trainedOnly: false,
      group: act.cost === 'reaction' || (act.cost === 'free' && parts.trigger) ? 'reaction' : 'item', item: Object.assign({ key: i.key, usage: i.usage || '', affixed: away }, act.time ? { time: act.time } : null, fx ? { fx } : null, ammo ? { ammo: true, fits: i.fits || [], text: i.text } : null, shot ? { shot } : null) },
      // whoever drinks it, or has it put on them, is healed; what is affixed is yours
      heal ? { ability: { heal, to: away || traits.includes('talisman') ? 'me' : 'any' } } : null, n ? { temp: String(n) } : null, hurts && !heal ? { ability: hurts } : null);
  }

  return { TAKEN, card, harm, isBomb, isSpecialAmmo, bombDamage, shotBy, activation, affixed, body, healing, temp, lasts, bonuses };
});
