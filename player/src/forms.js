/* Battle forms: what a polymorph spell (Animal Form, Dragon Form, Untamed Form, Avatar) makes of the character while it lasts.
 *
 * reference/forms.json has every shape's numbers. A card that takes one holds the shapes it can take (card.forms, put there as the
 * character is built). Taking one is an effect like any other, with the key 'form' and { of: the card's id, shape, rank }, so its time, Undo and taking it off
 * work as they do for the rest. While it is there, shaped() gives the character as it is in the form: its AC, skills, Speeds and Strikes.
 *
 * The rules (the polymorph trait): a form's own numbers change only by circumstance and status bonuses and by penalties; you can't cast spells, speak or, without
 * hands, use most manipulate actions; your gear is part of you, and only its constant abilities go on.
 * Pure: no page, no storage. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./recalc'));
  else root.BLForms = factory(root.BLRecalc);
})(typeof self !== 'undefined' ? self : this, function (RC) {
  'use strict';
  const KEY = 'form';
  const key = (s) => String(s || '').toLowerCase().replace(/[’`]/g, '\'').replace(/\s+/g, ' ').trim();
  const slug = (s) => key(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const signed = (n) => (n < 0 ? '–' + -n : '+' + n);

  /* ---------- The shapes a card can take ----------
   * [{ id, label, name, spell, ranks, say, breath, lasts, rank? (always this one), min (the rank it needs), own?, ... }]
   *   own: { plus } your own attack modifier gets that status bonus when it is used; own 'all': your numbers, only the form's Speeds, senses and size;
   *   own 'attack': your AC and attack modifier. */
  const ONE = '1m';
  function entry(spell, s, more) {
    const breath = s.breath ? ' (' + s.breath.shape + ' of ' + s.breath.type + ', ' + cap(s.breath.save) + ')' : '';
    return Object.assign({ id: slug(spell + ' ' + s.shape), name: s.shape || spell, label: (s.shape || spell) + breath, spell, ranks: s.ranks, lasts: spell === 'Pest Form' ? '10m' : ONE, min: s.ranks[0].rank }, s.say ? { say: s.say } : null, s.breath ? { breath: s.breath } : null, more);
  }
  const allOf = (forms, spell, more, fit) => ((forms && forms[spell]) || []).filter((s) => !fit || fit.includes(s.shape)).map((s) => entry(spell, s, more));
  const KAIJU = ['acid', 'cold', 'electricity', 'fire', 'sonic'];

  /** Untamed Form's list: Pest Form, Animal Form, and what each druid feat adds. */
  function untamed(forms, has) {
    const more = { own: { plus: 2 }, resist: [], mods: [] }, out = [];
    if (has('elemental shape')) more.resist.push(['fire', 5]);
    if (has('plant shape')) more.resist.push(['poison', 5]);
    if (has('dragon shape')) more.resist.push(['bludgeoning or poison (your choice)', 5]);
    // a status bonus to the skill the shape gives a number for
    if (has('ferocious shape')) more.mods.push({ label: 'Ferocious Shape', type: 'status', value: 1, skill: 'athletics' });
    if (has('soaring shape')) more.mods.push({ label: 'Soaring Shape', type: 'status', value: 1, skill: 'acrobatics' });
    const add = (spell, fit, x) => out.push(...allOf(forms, spell, Object.assign({}, more, x), fit).map((f) => (f.name === spell ? f : Object.assign(f, { label: f.label + (x && x.label ? '' : ' – ' + spell) }))));
    add('Pest Form');
    if (has('insect shape')) add('Pest Form', null, { id: 'pest-form-insect', label: 'Pest Form: a non-flying insect (24 hours)', name: 'Insect', lasts: '24h', still: true });
    add('Animal Form');
    if (has('insect shape')) add('Insect Form');
    if (has('ferocious shape')) add('Dinosaur Form');
    if (has('soaring shape')) add('Aerial Form', ['Bat', 'Bird'].concat(has('insect shape') ? 'Wasp' : [], has('ferocious shape') ? 'Pterosaur' : []));
    if (has('elemental shape')) add('Elemental Form');
    if (has('plant shape')) add('Plant Form');
    if (has('dragon shape')) add('Dragon Form');
    if (has('monstrosity shape')) add('Monstrosity Form', ['Cave Worm', 'Sea Serpent'].concat(has('soaring shape') ? 'Phoenix' : []));
    // its numbers are the 9th-rank ones: the feat says so
    if (has('heart of the kaiju')) for (const type of KAIJU) for (const f of allOf(forms, 'Heart of the Kaiju', more)) out.push(Object.assign(f, { id: 'kaiju-' + type, name: 'Kaiju', label: 'Kaiju (' + type + ' breath) – Heart of the Kaiju', min: 9, rank: 9, breath: { shape: 'cone', type, save: 'reflex', kaiju: true } }));
    return out;
  }
  /** The other cards that take a form without being the spell itself, by name. */
  const TAKES = {
    'untamed form': (forms, x) => (x.spell ? untamed(forms, x.has) : []),
    'devouring dark form': (forms, x) => [{ id: 'none', name: '', label: 'Tentacle attack', none: true, min: 1, ranks: [] }].concat(allOf(forms, 'Devouring Dark Form').filter((f) => !/^(?:Cave Worm|Sea Serpent)$/.test(f.name) || x.has('monstrous inclinations'))),
    'darkened forest form': (forms, x) => [].concat(allOf(forms, 'Pest Form'), allOf(forms, 'Animal Form'), allOf(forms, 'Elemental Form'), x.has('monstrous inclinations') ? allOf(forms, 'Monstrosity Form', null, ['Phoenix']) : []).map((f) => Object.assign(f, { lasts: ONE })),
    // your own statistics, temporary Hit Points and attacks: the animal's Speeds, senses and size are what is left
    'animal rage': (forms) => allOf(forms, 'Animal Form', { own: 'all', rank: 3, min: 0, gear: true }),
    'dragon transformation': (forms, x) => allOf(forms, 'Dragon Form', { own: 'attack', rank: 6, min: 0, rage: true, addTemp: true, against: 'class', up: x.level >= 18 }),
    'worm form': (forms) => allOf(forms, 'Worm Form', { min: 0 }).map((f) => (f.name === 'Hybrid' ? Object.assign(f, { cast: 'only spells without somatic or material components' }) : f))
  };
  /** The shapes a card can take, or null for one that takes none. x: { forms (the list), has (a feat or feature by its name, in lower case), level, deity }. */
  function versions(o, x) {
    if (!x.forms || !o) return null;
    const by = TAKES[key(o.name)], spell = !!o.spell, rank = spell ? Number(o.spell.castRank || o.spell.rank) || 1 : 0;
    let list = by ? by(x.forms, Object.assign({ spell }, x)) : spell && x.forms[o.name] ? allOf(x.forms, o.name) : [];
    if (key(o.name) === 'avatar' && spell) {
      const shapes = x.forms.Avatar.filter((s) => !s.needs || x.has(key(s.needs))), god = shapes.filter((s) => key(s.shape) === key(x.deity)), of = shapes.filter((s) => s.needs);
      list = (of.length || god.length ? god.concat(of) : shapes).map((s) => entry('Avatar', s));
    }
    // a focus spell is always cast at its highest rank, so the shapes above it can wait
    if (spell && o.spell.type === 'focus') list = list.filter((f) => f.min <= rank);
    return list.some((f) => !f.none) ? list : null;
  }

  /* ---------- The form you are in ---------- */
  const at = (f, rank) => f.ranks.reduce((n, r) => (r.rank <= rank ? r : n), f.ranks[0]);
  /** The numbers of a shape at a rank, with what the card changes in them (Dragon Transformation's at 18th level). */
  function numbers(f, rank) {
    const n = at(f, f.rank || rank);
    if (!f.up && !f.still) return n;
    const speeds = Object.assign({}, n.speeds);
    if (f.still) delete speeds.fly;
    if (!f.up) return Object.assign({}, n, { speeds });
    return Object.assign({}, n, { speeds: Object.assign(speeds, { fly: speeds.fly + 20 }), strikes: n.strikes.map((s) => Object.assign({}, s, { flat: 12 })) });
  }
  /** The form the character is in: { effect, card, f, rank, n (its numbers) }, or null. */
  function current(ch, effects) {
    const e = (effects || []).find((x) => x.form), card = e && ch && (ch.options || []).find((o) => o.id === e.form.of), f = card && (card.forms || []).find((x) => x.id === e.form.shape);
    return f && !f.none ? { effect: e, card, f, rank: e.form.rank, n: numbers(f, e.form.rank) } : null;
  }

  const abilityOf = (o) => { const t = o.traits || []; return o.strike.attackType === 'ranged' ? 'dex' : t.includes('finesse') ? 'best' : 'str'; };
  /** Your own unarmed attack modifier with an ability, or null when the file doesn't tell it. */
  function unarmed(ch, ability) {
    const mods = Object.assign({ str: 0, dex: 0 }, (ch.sheet || {}).abilityMods), best = Math.max(mods.str, mods.dex), m = ch.maths || {};
    const fist = (ch.options || []).find((o) => o.strike && o.strike.unarmed && /^fist\b/i.test(o.name));
    if (fist) return fist.strike.bonus - best + mods[ability];
    const rank = m.weapons && m.weapons.unarmed;
    if (!Number.isFinite(rank)) return null;
    return RC.weaponStrike({ level: ch.level, mods, special: m.special, thief: m.thief, abp: RC.abp(ch, {}).on }, { damage: { formula: '1d4', type: 'bludgeoning' }, traits: ability === 'dex' ? ['unarmed', 'finesse'] : ['unarmed'], range: null, attackType: 'melee', category: 'unarmed' }, rank, (m.status || {}).unarmed, {}).bonus
      - (ability === 'dex' ? best - mods.dex : 0);
  }
  /** Your own attack modifier for one of the form's Strikes, or null: an unarmed one by your unarmed attacks, a weapon by your Strike with that weapon. */
  function ownAttack(ch, s) {
    const ability = s.dex || s.range ? 'dex' : 'str', mine = (ch.options || []).filter((o) => o.strike && !o.strike.pet && !o.strike.thrall && !o.spell);
    if (s.own) {        // Primal Herd: the proficiency and item bonuses of your best attack, with your Strength
      const mods = Object.assign({ str: 0, dex: 0 }, (ch.sheet || {}).abilityMods), of = { str: mods.str, dex: mods.dex, best: Math.max(mods.str, mods.dex) };
      const all = mine.map((o) => o.strike.bonus - of[abilityOf(o)] + mods.str).concat(unarmed(ch, 'str')).filter(Number.isFinite);
      return all.length ? Math.max(...all) : null;
    }
    if (s.fixed) return null;
    if (s.traits.includes('unarmed')) return unarmed(ch, ability);
    const same = mine.find((o) => (' ' + key(o.name)).endsWith(' ' + key(s.name)));
    return same ? same.strike.bonus : null;
  }
  /** A shape's Strike as a card. */
  function strikeCard(ch, now, s) {
    const { f } = now, own = ownAttack(ch, s), plus = (f.own && f.own.plus) || 0, mine = own !== null && (f.own === 'attack' || s.own || own > s.bonus), id = 'form-' + slug(s.name) + (s.range ? '-far' : '');
    const words = (f.say || []).filter((x) => x.startsWith(s.name + ': ')).map((x) => cap(x.slice(s.name.length + 2)) + '.'), all = (f.say || []).filter((x) => /^On a critical hit with either Strike/.test(x));
    const damage = s.dice ? [{ formula: s.dice + (s.flat ? '+' + s.flat : ''), type: s.type }] : [], sometimes = [], crit = [];
    for (const p of s.plus || []) {
      const d = Object.assign({ formula: p.formula, type: p.type === 'precision' ? s.type : p.type }, p.persistent ? { persistent: true } : null, p.precision ? { precision: true } : null);
      if (p.when === 'on a critical hit') crit.push('Critical hit: ' + p.formula + (p.persistent ? ' persistent ' : ' ') + p.type + ' damage too.');
      else if (p.when) sometimes.push(Object.assign(d, { when: p.when }));
      else damage.push(d);
    }
    if (f.breath && !f.breath.kaiju) for (const d of damage.slice(1)) d.type = f.breath.type;
    const why = mine ? 'Your own attack modifier' + (s.own || f.own === 'attack' ? '' : ' (the form\'s is ' + signed(s.bonus) + ')') + '.' : own === null && !s.fixed && s.bonus !== null ? 'The form\'s attack modifier. Yours isn\'t in the file: use it if it is higher.' : 'The form\'s attack modifier.';
    if (mine ? false : s.bonus === null) return null;
    return { id: 'strike:' + id, name: s.name, cost: 1, traits: [...new Set(['attack'].concat(s.traits))], trigger: '', requirements: '', frequency: '', text: [s.does, why].concat(words, crit, all.map((x) => x + '.')).filter(Boolean).join(' '), source: now.card.name + (f.name === now.card.name ? '' : ': ' + f.name),
      group: 'strike', skill: null, trainedOnly: false, level: now.card.level || 1,
      strike: Object.assign({ id, bonus: mine ? own : s.bonus, damage, attackType: s.range ? 'ranged' : 'melee', agile: s.traits.includes('agile'), hands: { hold: 0, strike: 0, twoHand: null }, weaponGroup: s.traits.includes('unarmed') ? 'brawling' : null, potency: 0, grievous: false, form: mine ? 'own' : 'form' },
        s.traits.includes('unarmed') ? { unarmed: true } : null, s.dex ? { ability: 'dex' } : null, s.range ? { range: s.range } : null, mine && plus ? { formPlus: { label: now.card.name, value: plus } } : null, sometimes.length ? { sometimes } : null, crit.length ? { onCrit: crit.join(' ').replace(/^Critical hit: /, '') } : null) };
  }

  /* ---------- What a form does besides Strikes ----------
   * Each a card while you are in the form. Its words are the form's own (say), its numbers here. */
  const saveOf = (statistic, basic) => ({ statistic, basic: basic !== false });
  const SPECIAL = {
    'Trample': (now) => { const foot = now.n.strikes.find((s) => s.name === 'Foot'); return { cost: 3, traits: [], ability: { damage: [{ formula: foot.dice + '+' + foot.flat, type: foot.type }], save: saveOf('reflex') }, level19: now.f.spell === 'Primal Herd' }; },
    'Spine Rake': () => ({ cost: 2, traits: ['move'], ability: { damage: [{ formula: '4d8+10', type: 'slashing' }], save: saveOf('reflex') } }),
    'Shroud of Flame': () => ({ aura: true, traits: ['aura', 'fire', 'primal'], sure: true, ability: { damage: [{ formula: '2d6', type: 'fire' }] } }),
    'Intense Heat': () => ({ aura: true, traits: ['aura', 'fire'], ability: { damage: [{ formula: '5d6', type: 'fire' }], save: saveOf('reflex') } }),
    'Arcing Electricity': () => ({ aura: true, traits: ['aura', 'electricity', 'metal'], ability: { damage: [{ formula: '2d12', type: 'electricity' }], save: saveOf('reflex') } }),
    'Spike Stones': () => ({ aura: true, traits: ['aura', 'earth'], sure: true, ability: { damage: [{ formula: '5', type: 'piercing' }] } }),
    'Green Caress': () => ({ aura: true, traits: ['aura', 'primal'], ability: { damage: [], save: saveOf('fortitude', false) }, results: { criticalSuccess: 'Unaffected.', success: 'Unaffected.', failure: 'The target is clumsy 1 for 1 round.', criticalFailure: 'The target is clumsy 2 for 1 round.' } })
  };
  const CUBE = /^a creature hit by your cube face/;
  function specials(now, ch) {
    const { f, card } = now, out = [], from = card.name + (f.name === card.name ? '' : ': ' + f.name);
    const make = (name, text, x) => {
      const { aura, level19, ...rest } = x, against = f.against || 'spell';
      const ability = Object.assign({}, x.ability, x.ability.save ? Object.assign({ against }, level19 ? { dc: 19 + ch.level } : null) : null);
      return Object.assign({ id: 'form:' + slug(name), name, cost: aura ? null : x.cost, trigger: '', requirements: '', frequency: '', text, source: from, group: 'offense', skill: null, trainedOnly: false, level: card.level || 1, formCard: true }, aura ? { happens: true } : null, rest, { traits: x.traits, ability });
    };
    for (const l of f.say || []) {
      const name = Object.keys(SPECIAL).find((n) => l.startsWith(n + ' '));
      if (name) out.push(make(name, l.slice(name.length).replace(/^ (?:◆+ )?(?:\([^)]*\) )?/, '') + '.', SPECIAL[name](now)));
      if (CUBE.test(l)) out.push(make('Cube Face: Engulfing Touch', cap(l) + '.', { aura: true, traits: ['incapacitation'], ability: { damage: [], save: saveOf('fortitude', false) }, results: { criticalSuccess: 'Unaffected.', success: 'Unaffected.', failure: 'The target is stunned 1.', criticalFailure: 'The target is paralyzed for 1 round.' } }));
    }
    if (f.breath) {
      const b = f.breath, big = now.rank >= 8 && !f.rank, dice = b.kaiju ? '15d6' : big ? '14d6' : '10d6', dc = f.against === 'class' ? 'class DC' : 'spell DC';
      const area = b.kaiju ? '60-foot cone' : b.shape === 'cone' ? '30-foot cone' : '100-foot line';
      out.push(make(b.kaiju ? 'Breath Weapon' : 'Dragon Breath', 'Each creature in a ' + area + ' takes ' + dice + (f.up ? '+14' : '') + ' ' + b.type + ' damage, with a basic ' + cap(b.save) + ' save against your ' + dc + '. You can\'t use it again for 1d4 rounds.',
        { cost: 2, traits: [b.kaiju ? 'primal' : b.tradition, b.type].filter((t) => t && !/^(?:bludgeoning|piercing|slashing)$/.test(t)), recharge: '1d4', ability: { damage: [{ formula: dice + (f.up ? '+14' : ''), type: b.type }], save: saveOf(b.save) } }));
    }
    out.push({ id: 'form:dismiss', name: 'Dismiss ' + card.name, cost: 1, traits: ['concentrate'].concat(f.rage || f.own === 'all' ? 'rage' : []), trigger: '', requirements: '', frequency: '', text: 'You end your battle form and are yourself again, with your gear as you had it.', source: from, group: 'utility', skill: null, trainedOnly: false, level: 1, endsForm: true, formCard: true });
    return out;
  }

  /** Resistances with the higher of two to the same thing. */
  const highest = (l) => l.filter(([what, n]) => !l.some((x) => x[0] === what && x[1] > n)).filter((x, i, all) => all.findIndex((y) => y[0] === x[0]) === i);
  /* A dragon of the same tradition as the spell gives its resistance too. */
  const TRADITION = { arcane: ['magic', 5], divine: ['spirit, vitality and void', 10], occult: ['mental', 10], primal: ['physical', 5] };
  const list = (l) => highest(l || []).map(([what, n]) => (n ? what + ' ' + n : what)).join(', ');
  const SPEED = { land: '', fly: 'fly ', swim: 'swim ', climb: 'climb ', burrow: 'burrow ' };
  const speedText = (speeds) => Object.keys(SPEED).filter((k) => speeds[k]).map((k) => SPEED[k] + speeds[k] + ' ft').join(', ');
  /** What a form gives, in words: { short (for its button), long (for the effect) }. */
  function words(ch, f, rank, tradition) {
    const n = numbers(f, rank), all = f.own === 'all', ac = n.ac + ch.level, resist = (n.resist || []).concat(all ? [] : f.resist || [], f.breath && tradition && f.breath.tradition === tradition ? [TRADITION[tradition]] : []);
    const short = (all ? [] : [f.own === 'attack' ? 'your own AC' : 'AC ' + ac, n.hp ? n.hp + ' temporary HP' : '']).concat('Speed ' + speedText(n.speeds)).filter(Boolean).join(', ');
    const long = [cap(n.size), short, (n.senses || []).join(', '), !all && resist.length ? 'resistance ' + list(resist) : '', !all && n.weak ? 'weakness ' + list(n.weak) : '', !all && n.immune ? 'immunity to ' + list(n.immune) : '']
      .filter(Boolean).join('; ') + '.' + (all ? '' : (f.say || []).filter((x) => !Object.keys(SPECIAL).some((s) => x.startsWith(s + ' ')) && !CUBE.test(x) && !/^(?:Rocky|Woody) Toughness/.test(x) && !/^[^:]{2,30}: /.test(x)).map((x) => ' ' + cap(x) + '.').join(''));
    return { short, long, hp: all ? 0 : n.hp || 0 };
  }
  /** Taking the form a card is set to, as effects to put on (options.js buffsOf): [{ make, temp, addTemp, text, label }]. at: which of its shapes; rank: what it is cast at. */
  function buffs(o, ch, at1, rank, has) {
    const f = (o.forms || [])[at1] || (o.forms || [])[0];
    if (!f || f.none) return [];
    const one = (r, lasts, label) => {
      const w = words(ch, f, r, key(o.spell && o.spell.tradition));
      const make = { key: KEY, label: o.name + (f.name === o.name ? '' : ': ' + f.name), source: 'Your battle form', mods: [], bare: true, lasts, note: w.long, form: { of: o.id, shape: f.id, rank: f.rank || r } };
      return { make, on: [], allies: false, many: false, form: true, temp: w.hp, addTemp: !!f.addTemp, label, text: w.short };
    };
    if (f.min > rank) return [];
    const out = [one(rank, f.lasts, '')], low = Math.max(1, rank - 2);
    // Form Control: two ranks lower, for an hour (or as long as it lasts anyway)
    if (key(o.name) === 'untamed form' && has('form control') && f.lasts !== '24h' && f.min <= low) out.push(one(low, '1h', 'with Form Control, rank ' + low));
    return out;
  }

  /* ---------- The character in the form ---------- */
  /** The character as it is now: itself, or a copy in its form. ch.form = { name, card, hands, cast, fixed: which numbers are the form's, mods }. */
  function shaped(ch, effects) {
    const now = current(ch, effects);
    if (!now) return ch;
    const { f, n, card } = now, all = f.own === 'all', keep = (o) => !o.strike || o.strike.pet || o.strike.thrall || (all && o.strike.unarmed);
    const sheet = Object.assign({}, ch.sheet, { speeds: Object.keys(SPEED).filter((k) => n.speeds[k]).map((k) => ({ type: k, value: n.speeds[k] })), size: n.size });
    const fixed = { ac: false, skills: {}, strikes: {} }, mods = [];
    if (!all) {
      if (f.own !== 'attack') { sheet.ac = n.ac + ch.level; fixed.ac = true; }
      sheet.skills = Object.assign({}, sheet.skills);
      for (const [k, v] of Object.entries(n.skills)) {
        const own = sheet.skills[k];
        if (Number.isFinite(own) && own >= v && !(n.low || []).includes(k)) continue;
        sheet.skills[k] = v; fixed.skills[k] = true;
      }
      mods.push(...(f.mods || []).filter((m) => n.skills[m.skill] !== undefined));
    }
    const strikes = all ? [] : n.strikes.map((s) => strikeCard(ch, now, s)).filter(Boolean);
    for (const s of strikes) fixed.strikes[s.strike.id] = s.strike.form;
    const form = { name: now.effect.label, card: card.id, shape: f.name, rank: now.rank, id: now.effect.id, size: n.size, hands: !!n.hands, cast: f.cast || '', gear: !!f.gear, rage: !!f.rage, speaks: (f.say || []).some((x) => /can speak|ability to speak/.test(x)), fixed, mods };
    Object.defineProperty(form, 'own', { value: ch });      // yourself, for what goes back to it (your hands)
    // a form's Strikes come first; its other actions with the rest
    return Object.assign({}, ch, { sheet, options: strikes.concat(ch.options.filter(keep), specials(now, ch)), shield: null, shields: [], form });
  }
  /** What says whether shaped() would give another character: for the app to keep the one it made. */
  const signature = (effects) => { const e = (effects || []).find((x) => x.form); return e ? e.id + '|' + e.form.of + '|' + e.form.shape + '|' + e.form.rank : ''; };

  return { KEY, versions, current, shaped, signature, words, buffs, numbers, untamed };
});
