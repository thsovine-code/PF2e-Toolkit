#!/usr/bin/env node
/* Usage: npm run import-forms -- <folder>
 * Makes data/reference/forms.json from a Foundry pf2e packs folder: the battle forms polymorph spells give.
 *   { "Animal Form": [{ shape: "Bear", needs?, say?: [what its text says besides the numbers], ranks: [{ rank, ... }] }] }
 * Each rank stands whole (a higher one that changes nothing is left out): ac (your level comes on top), hp (temporary), size, hands?, senses,
 * speeds { land: 30 }, skills { athletics: 9 }, low? (skills that replace yours even when yours are better), resist, weak, immune ([[what, how much]]) and strikes
 * [{ name, bonus, dice, flat, type, traits, range?, reload?, plus?: [{ formula, type, persistent?, precision?, when? }], fixed? }].
 * The numbers are the spell effects' BattleForm rules. Avatar has none there: its shapes are read from the spell's text and the animist's apparitions.
 * Where the dragons' table in Dragon Form's text and Foundry's own list differ, the text wins. */
const fs = require('fs');
const path = require('path');
const { defaultFolder, readFolder } = require('./foundry-files');

const from = process.argv[2] || defaultFolder, DATA = path.join(__dirname, '..', 'data');
if (!fs.existsSync(path.join(from, 'spell-effects'))) { console.error('There is no spell-effects/ in ' + from + '; forms.json is left as it was.'); process.exit(1); }
const spellList = require(path.join(DATA, 'spells.json')), spells = spellList.spells || spellList, features = require(path.join(DATA, 'reference', 'features.json'));
const textOf = (name) => (spells.find((s) => s.name === name) || {}).text || '';

const read = (d) => { const r = readFolder(path.join(from, d), (file, err) => console.error(file + ': ' + err.message)); return Array.isArray(r) ? r : r.files; };
const files = read('spell-effects').concat(read('feat-effects').filter((f) => /worm-form\.json$/.test(f.file)));
const title = (s) => String(s).replace(/-/g, ' ').replace(/(^|[ (])(\w)/g, (x, a, c) => a + c.toUpperCase()).replace(/ (Of|From|The|Into) /g, (x) => x.toLowerCase());
const plainKey = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');

/** A number or one of Foundry's small formulas, at a rank. Only its own functions and plain arithmetic are let through. */
function amount(v, rank) {
  if (typeof v === 'number') return v;
  const s = String(v).replace(/@item\.level/g, rank).replace(/@actor\.level/g, '0');
  if (!/^(?:[\d\s+\-*/(),.]|ternary|gte|lte|btwn|match|when|floor|ceil)+$/.test(s)) throw Error('Unknown amount: ' + v);
  const none = Symbol('none');
  return Function('ternary', 'gte', 'lte', 'btwn', 'when', 'match', 'floor', 'ceil', 'return ' + s)((c, a, b) => (c ? a : b), (a, b) => a >= b, (a, b) => a <= b, (a, b, c) => a >= b && a <= c,
    (c, a) => (c ? a : none), (...l) => { const m = l.find((x) => x !== none); return m === undefined ? 0 : m; }, Math.floor, Math.ceil);
}
/** Whether a predicate holds: true, false, or null for one that depends on the target or the moment. */
function holds(p, ctx) {
  if (Array.isArray(p)) { const all = p.map((x) => holds(x, ctx)); return all.includes(false) ? false : all.includes(null) ? null : true; }
  if (typeof p === 'string') return ctx.options.has(p) ? true : ctx.known.some((k) => p.startsWith(k + ':')) || /^(?:self|feat|feature|parent):/.test(p) ? false : null;
  if (p.or) { const all = p.or.map((x) => holds(x, ctx)); return all.includes(true) ? true : all.includes(null) ? null : false; }
  if (p.and) return holds(p.and, ctx);
  if (p.nor) { const r = holds({ or: p.nor }, ctx); return r === null ? null : !r; }
  if (p.not) { const r = holds(p.not, ctx); return r === null ? null : !r; }
  if (p.gte) return p.gte[0] === 'parent:level' ? ctx.rank >= p.gte[1] : null;
  return null;
}
const WHEN = [[/off-guard.*enfeebled/, 'if the target is off-guard, enfeebled, immobilized or restrained'], [/off-guard/, 'if the target is off-guard'], [/target:trait:animal/, 'if the target is an animal']];
const deep = (a, b) => { const out = Object.assign({}, a); for (const k of Object.keys(b || {})) out[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? deep(a[k], b[k]) : b[k]; return out; };
const listOf = (l, rank) => [].concat(...(l || []).map((x) => [].concat(x.type).map((t) => (x.value === undefined ? [t] : [t, amount(x.value, rank)]))));
const senseName = (k, v) => k.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase().replace('low-light-vision', 'low-light vision').replace(/^scent$/, (v && v.acuity ? v.acuity + ' ' : '') + 'scent') + (v && v.range ? ' ' + v.range + ' feet' : '');

/** One shape at one rank, or null when none of the effect's rules is for it. */
function shapeAt(rules, ctx) {
  const bf = rules.find((r) => r.key === 'BattleForm' && holds(r.predicate || [], ctx) !== false);
  if (!bf) return null;
  const bracket = (bf.brackets || []).filter((b) => (b.start || 0) <= ctx.rank && (!b.end || b.end >= ctx.rank)).pop();
  if (bf.brackets && !bracket && !(bf.overrides || {}).armorClass) return null;
  const f = deep(bf.overrides || {}, bracket && bracket.value);
  if (!f.armorClass) { console.log('  no AC: ' + [...ctx.options].join()); return null; }
  const out = { rank: ctx.rank, ac: amount(f.armorClass.modifier, ctx.rank), hp: f.tempHP || 0, size: f.size || 'med' };
  if (bf.hasHands || f.hasHands) out.hands = true;
  out.senses = Object.entries(f.senses || {}).map(([k, v]) => senseName(k, v));
  out.speeds = {};
  for (const [k, v] of Object.entries(f.speeds || {})) { const n = v && typeof v === 'object' ? v.value : v; if (n) out.speeds[k] = n; }
  out.skills = {};
  for (const [k, v] of Object.entries(f.skills || {})) { out.skills[k] = v.modifier; if (v.ownIfHigher === false) (out.low = out.low || []).push(k); }
  for (const [to, k] of [['resist', 'resistances'], ['weak', 'weaknesses'], ['immune', 'immunities']]) { const l = listOf(f[k], ctx.rank); if (l.length) out[to] = l; }
  out.strikes = Object.entries(f.strikes || {}).filter(([, s]) => holds(s.predicate || [], ctx) !== false).map(([slug, s]) => {
    const traits = (s.traits || []).slice(), d = s.damage || {};
    const st = { slug, name: title(slug), bonus: s.modifier, dice: d && d.dice ? d.dice + d.die : null, flat: d.modifier || 0, type: d.damageType, traits: traits.filter((t) => t !== 'magical' && !/^reload/.test(t)) };
    if (!st.traits.includes('unarmed') && s.category === 'unarmed') st.traits.push('unarmed');
    if (s.ability === 'dex' && !s.range) st.dex = true;
    if (s.range) st.range = s.range.increment || s.range.max || s.range;
    return st;
  });
  for (const r of rules) {
    const yes = holds(r.predicate || [], ctx);
    if (yes === false) continue;
    if (r.key === 'Resistance') out.resist = (out.resist || []).concat(listOf([r], ctx.rank));
    const to = [].concat(r.selector || []);
    if (r.key === 'FlatModifier' && to[0] === 'fly-speed' && out.speeds.fly) out.speeds.fly += amount(r.value, ctx.rank);
    const damage = to.filter((x) => /-damage$/.test(x) && x !== 'spell-damage').map((x) => x.replace(/-damage$/, ''));
    if (!['DamageDice', 'FlatModifier'].includes(r.key) || !damage.length) continue;
    const plus = { formula: r.key === 'DamageDice' ? amount(r.diceNumber, ctx.rank) + r.dieSize : String(amount(r.value, ctx.rank)), type: r.damageType || r.category };
    if (r.category === 'persistent' || r.damageType === 'bleed') plus.persistent = true;
    if (r.category === 'precision') plus.precision = true;
    const said = JSON.stringify(r.predicate || '');
    if (r.critical) plus.when = 'on a critical hit';
    else if (yes === null) plus.when = (WHEN.find(([re]) => re.test(said)) || [0, 'sometimes: see its text'])[1];
    for (const s of out.strikes) if (damage.some((x) => x === 'strike' || /^\{item/.test(x) || x === s.slug || plainKey(x) === plainKey(s.slug))) (s.plus = s.plus || []).push(plus);
  }
  for (const s of out.strikes) delete s.slug;
  return out;
}
/* ---------- The rules text ----------
 * Foundry's rules and the spell's own text differ here and there (a daemon's temporary Hit Points, a stegosaurus's Speed). Every number that the text gives is read from it
 * and wins; what differed is printed. */
const linesOf = (text) => text.split('\n').map((l) => l.replace(/^• /, '').trim()).filter(Boolean);
const STRIKE = /^(Melee|Ranged) ◆ ([^,(]+?),? ?(?:\(([^)]*)\))?,? Damage \(?(\d+d\d+)(?:\+(\d+))?\)? (\w+)(.*)$/;
/** "Melee ◆ claw (agile, reach 10 feet), Damage 2d6 slashing plus 1d6 cold", or null. rest: what follows the damage. */
function strikeLine(line) {
  const s = STRIKE.exec(line);
  if (!s) return null;
  const st = { name: title(s[2]), dice: s[4], flat: s[5] ? Number(s[5]) : null, type: s[6], traits: [], say: [] };
  for (const t of (s[3] || '').split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean)) {
    const r = /^range (?:increment )?(\d+) feet$/.exec(t), thrown = /^thrown (\d+) feet$/.exec(t);
    if (r) st.range = Number(r[1]);
    else if (/^reload \d$/.test(t) || /^damages|^versatile .* or /.test(t)) st.say.push(st.name + ': ' + t);
    else if (t !== 'magical') st.traits.push(t.replace(/ feet$/, '').replace(/^versatile (bludgeoning|piercing|slashing)$/, (x, k) => 'versatile ' + k[0]).replace(/ /g, '-'));
    if (thrown && s[1] === 'Ranged') st.range = Number(thrown[1]);
  }
  if (s[1] === 'Ranged' && !st.range) st.range = 20;
  st.plus = [...s[7].replace(/\ball melee Strikes.*/i, '').matchAll(/(\d+d\d+|\b\d+) (persistent )?(bleed|fire|cold|acid|electricity|sonic|poison|spirit|force|void|vitality)\b(?: on a critical hit)?/g)]
    .map((m) => Object.assign({ formula: m[1], type: m[3] }, m[2] || m[3] === 'bleed' ? { persistent: true } : null, / on a critical hit$/.test(m[0]) ? { when: 'on a critical hit' } : null));
  const more = s[7].replace(/ ?\(Monster Core \d+\)/g, "").replace(/^[;.]$/, '').replace(/[;.]$/, '').replace(/^,? ?(?:plus )?(?:and )?/, '');
  if (more && !/^(?:(?:\d+d\d+|\d+) (?:persistent )?\w+(?:,? (?:and|plus) )?)+(?: on a critical hit)?$/.test(more)) st.say.push(st.name + ': ' + more);
  return st;
}
/** The Speeds in a line, and what else it says: { speeds, rest: [] }, or null for a line about something else. */
function speedLine(line) {
  if (!/\b(?:Speed|(?:fly|swim|climb|burrow) \d+ feet)\b/.test(line) || /^(?:Melee|Ranged)|\bSpeed and\b|your Speed\b|◆/.test(line)) return null;
  const speeds = {}, rest = [];
  for (const p of line.replace(/[;.]+$/, '').split(/[,;] /)) {
    const land = /^Speed (\d+) feet$/i.exec(p), other = /^(?:Speed )?(fly|swim|climb|burrow) (?:Speed )?(\d+) feet$/i.exec(p);
    if (land) speeds.land = Number(land[1]);
    else if (other) speeds[other[1].toLowerCase()] = Number(other[2]);
    else if (p === 'fly') speeds.fly = speeds.land;
    else if (!/^no land Speed$/i.test(p)) rest.push(p);
  }
  return { speeds, rest };
}
/** What a shape's text says, without the numbers the form already has. */
const tidy = (say) => say.map((x) => x.replace(/ ?\(Monster Core \d+\)/g, '').replace(/^([^:]{2,30}): ; /, '').replace(/^([^:]{2,30}): (?:\d+d\d+ \w+,? )?(?:and )?;?/, '$1: ').replace(/[;.\s]+$/, '').replace(/^[;\s]+/, '').replace(/: +/g, ': ').trim())
  .filter((x) => x && !/^[^:]*:$/.test(x) && !/^the temporary HP gained|^immunity to|^all Strikes have$|Effect grabbing trunk|^web \(/.test(x));
const TOLD = /^(?:.*\b(?:resistance|weakness)\b.*\d.*|.*\b(?:darkvision|scent|tremorsense)\b.*|Size \w+|Resistance .*)$/i;      // the form's own fields say it
/** One shape's lines: { speeds, strikes, say }. */
function shapeText(lines) {
  const out = { speeds: null, strikes: [], say: [], size: null };
  for (const l of lines) {
    const st = strikeLine(l), sp = st ? null : speedLine(l), size = /^Size (\w+)$/.exec(l);
    if (st) { out.strikes.push(st); out.say.push(...st.say); }
    else if (sp) { out.speeds = sp.speeds; out.say.push(...sp.rest.filter((x) => !TOLD.test(x))); }
    else if (size) out.size = { Tiny: 'tiny', Small: 'sm', Medium: 'med', Large: 'lg', Huge: 'huge', Gargantuan: 'grg' }[size[1]];
    else if (!TOLD.test(l)) out.say.push(l.replace(/ ?\(Monster Core \d+\)/g, "").replace(/^(?:Melee|Ranged) ◆ /, '').replace(/[;.]$/, ''));
  }
  return out;
}
/** A spell's text: { base, heights: { rank: ... }, shapes: Map(name, shapeText) }. names: the shapes to look for ('' for a form without any). */
function readText(text, names) {
  const all = linesOf(text).filter((l) => !/^Spell Effect:/.test(l)), end = all.findIndex((l) => /^Heightened /.test(l)), body = end < 0 ? all : all.slice(0, end), shapes = new Map();
  const heads = [];
  body.forEach((l, i) => { const n = names.filter(Boolean).filter((x) => l === x || (l.startsWith(x + ' ') && /^(?:Elemental )?Speed\b/.test(l.slice(x.length + 1))) || l === x + ' Elemental').sort((x, y) => y.length - x.length)[0]; if (n && !heads.some((h) => h.n === n)) heads.push({ n, i }); });
  heads.forEach((h, k) => { const rest = body[h.i].slice(h.n.length).replace(/^ Elemental/, '').trim(); shapes.set(h.n, shapeText((rest ? [rest] : []).concat(body.slice(h.i + 1, k + 1 < heads.length ? heads[k + 1].i : body.length)))); });
  const top = body.slice(0, heads.length ? heads[0].i : body.length).join('\n');
  if (!heads.length) shapes.set('', shapeText(body.filter((l) => /^(?:Melee|Ranged|Speed) /.test(l) || /^Grabbing Trunk|^Trample ◆|◆◆/.test(l))));
  const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : undefined; };
  const stats = (s) => ({ ac: num(/\bAC = (\d+) \+ /, s) || num(/\bAC is (\d+) \+ /, s), hp: num(/\b(\d+) temporary (?:HP|Hit Points)/, s), bonus: num(/attack modifier (?:with the sacred armament )?(?:is |of )?\+(\d+)/i, s), flat: num(/damage bonus (?:is |of )?\+(\d+)/i, s),
    skill: num(/\b(?:Athletics|Acrobatics)\b[^.;•\n]*?\+(\d+)/, s), times: /\bdouble (?:the )?(?:number of )?damage dice/i.test(s) ? 2 : 1, dice: /by one damage die/i.test(s) ? 1 : 0 });
  const heights = {};
  for (const l of all) { const m = /^Heightened \((\d+)(?:st|nd|rd|th)\) (.*)$/.exec(l); if (m) heights[m[1]] = stats(m[2]); }
  return { base: stats(top), heights, shapes };
}
const NAMES = { Vine: 'Vines', Longsword: 'Flaming Sword', 'Moon Fist': 'Fist', 'Sun Fist': 'Fist' }, sameName = (a, b) => plainKey(a).replace(/s$/, '') === plainKey(b).replace(/s$/, '');
/** Puts what the text says over a shape's ranks. told(what, was, is): something differed. */
function overText(ranks, read, shape, told) {
  const t = read.shapes.get(shape);
  if (!t) return false;
  let now = read.base;
  const at = (rank) => { let s = Object.assign({}, read.base); for (const h of Object.keys(read.heights).map(Number).sort((a, b) => a - b)) if (h <= rank) s = Object.assign({}, s, Object.fromEntries(Object.entries(read.heights[h]).filter(([, v]) => v !== undefined))); return s; };
  for (const r of ranks) {
    now = at(r.rank);
    const set = (o, k, v, what) => { if (v !== undefined && v !== null && o[k] !== v) { told(r.rank + ' ' + (what || k), o[k], v); o[k] = v; } };
    set(r, 'ac', now.ac); set(r, 'hp', /increases to (\d+)/.test(t.say.join()) ? undefined : t.say.some((x) => /You gain 40 temporary/.test(x)) ? 40 : now.hp);
    if (t.size && r === ranks[0]) set(r, 'size', t.size);
    const skill = Object.keys(r.skills)[0];
    if (skill && Object.keys(r.skills).length === 1) set(r.skills, skill, now.skill, skill);
    if (t.speeds) for (const k of new Set(Object.keys(t.speeds).concat(Object.keys(r.speeds)))) if (!(k === 'fly' && t.speeds.fly && r.speeds.fly > t.speeds.fly)) { if (t.speeds[k]) set(r.speeds, k, t.speeds[k]); else { told(r.rank + ' ' + k, r.speeds[k], 'none'); delete r.speeds[k]; } }
    for (const st of r.strikes) st.name = t.strikes.some((x) => sameName(x.name, NAMES[st.name] || '')) ? NAMES[st.name] : st.name;
    for (const x of t.strikes) {
      const ranged = !!x.range, had = r.strikes.find((st) => sameName(st.name, x.name) && !!st.range === ranged) || r.strikes.find((st) => sameName(st.name, x.name) && !st.told);
      const n = /^(\d+)(d\d+)$/.exec(x.dice), dice = (Number(n[1]) * now.times + now.dice) + n[2], more = Number(now.times);
      const st = had && !had.told ? had : null;
      const flat = x.flat !== null ? x.flat : now.flat;
      if (!st) { told(r.rank + ' ' + x.name, 'missing', x.dice); r.strikes.push(Object.assign({ name: x.name, bonus: now.bonus, dice, flat: flat || 0, type: x.type, traits: x.traits, told: true }, ranged ? { range: x.range } : null, x.plus.length ? { plus: x.plus } : null)); continue; }
      st.told = true; st.name = x.name;
      set(st, 'bonus', now.bonus, x.name); set(st, 'dice', dice, x.name); set(st, 'type', x.type, x.name); set(st, 'flat', x.flat !== null && r.rank !== ranks[0].rank && now.flat !== read.base.flat ? now.flat : flat, x.name);
      if (ranged && !st.range) { told(r.rank + ' ' + x.name, 'no range', x.range); st.range = x.range; st.traits = st.traits.filter((y) => !/^reach/.test(y)); }
      const reach = st.traits.find((y) => /^reach/.test(y));
      st.traits = [...new Set(x.traits.filter((y) => !/^reach/.test(y)).concat(reach && !ranged ? [reach === 'reach' ? 'reach-10' : reach] : x.traits.filter((y) => /^reach/.test(y)), st.traits.includes('unarmed') ? 'unarmed' : []))];
      // the extra dice: the text's, as often as the spell doubles them; what goes by the target is Foundry's
      const plus = x.plus.map((q) => { const d = /^(\d+)(d\d+)$/.exec(q.formula), same = (st.plus || []).find((y) => y.type === q.type && !!y.persistent === !!q.persistent); return same || Object.assign({}, q, { formula: d ? d[1] * more + d[2] : q.formula }); });
      const kept = (st.plus || []).filter((y) => y.when && !plus.includes(y)), was = JSON.stringify(st.plus || []);
      if (JSON.stringify(plus.concat(kept)) !== was && plus.concat(kept).length !== (st.plus || []).length) told(r.rank + ' ' + x.name + ' plus', was, JSON.stringify(plus.concat(kept)));
      if (plus.concat(kept).length) st.plus = plus.concat(kept); else delete st.plus;
    }
    for (const st of r.strikes) { if (!st.told && t.strikes.length && st.dice) told(r.rank + ' ' + st.name, 'only in Foundry', ''); delete st.told; }
  }
  return t;
}

const forms = {}, put = (name, shape) => { (forms[name] = forms[name] || []).push(shape); };
const wide = (list) => list.filter((r, i) => !i || JSON.stringify(Object.assign({}, r, { rank: 0 })) !== JSON.stringify(Object.assign({}, list[i - 1], { rank: 0 })));
const table = new Map(textOf('Dragon Form').split('\n').filter((l) => l.split(' | ').length === 5).map((l) => l.split(' | ').map((x) => x.trim())).map((r) => [r[0], r]));
const variants = {};
for (const { raw } of files) { const m = /^(?:Spell )?Effect: (.+?) \((.+)\)$/.exec(raw.name); if (m) (variants[m[1]] = variants[m[1]] || []).push(m[2]); }
for (const { raw } of files.sort((a, b) => a.raw.name.localeCompare(b.raw.name))) {
  const m = /^(?:Spell )?Effect: (.+?)(?: \((.+)\))?$/.exec(raw.name), rules = raw.system.rules || [];
  if (!m || !rules.some((r) => r.key === 'BattleForm')) continue;
  const [, name, variant] = m, set = rules.find((r) => r.key === 'ChoiceSet'), text = textOf(name) + (name === 'Worm Form' ? (require(path.join(DATA, 'reference', 'feats.json')).find((f) => f.name === name) || {}).text : '');
  const choices = set && Array.isArray(set.choices) ? set.choices.map((c) => c.value).filter((v, i, l) => l.findIndex((x) => JSON.stringify(x) === JSON.stringify(v)) === i) : [null];
  for (const c of choices) {
    const dragon = c && typeof c === 'object' ? c : null, shape = dragon ? title(dragon.dragonType) : c ? title(c) : variant || '';
    let use = rules, breath = null;
    if (dragon) {
      const row = table.get(shape), said = row && /^(Cone|Line) of (\w+)$/.exec(row[3]);
      const was = [dragon.breathShape, dragon.damageType, dragon.saveType].join();
      if (said) Object.assign(dragon, { breathShape: said[1].toLowerCase(), damageType: said[2], saveType: row[4].toLowerCase(), tradition: row[1].toLowerCase() });
      if (was !== [dragon.breathShape, dragon.damageType, dragon.saveType].join()) console.log('  ' + shape + ': Foundry has ' + was + ', the text ' + row.slice(3).join(', '));
      use = JSON.parse(JSON.stringify(rules).replace(/"@item\.flags\.system\.rulesSelections\.dragonForm\.speeds\.(\w+)"/g, (x, k) => JSON.stringify(dragon.speeds[k])).replace(/\{item\|flags\.system\.rulesSelections\.dragonForm\.(\w+)\}/g, (x, k) => dragon[k]));
      breath = { shape: dragon.breathShape, type: dragon.damageType, save: dragon.saveType, tradition: dragon.tradition };
    }
    const known = [set && set.rollOption, 'dragon-form', 'dragon-form-tradition'].filter(Boolean), options = new Set(c && !dragon ? [set.rollOption + ':' + c] : dragon ? ['dragon-form:' + dragon.dragonType] : []);
    const ranks = wide((raw.system.level.value > 10 ? [raw.system.level.value] : [...Array(11).keys()].filter((r) => r >= (name === 'Insect Form' ? 3 : raw.system.level.value))).map((rank) => shapeAt(use, { rank, options, known })).filter(Boolean));
    if (!ranks.length) { console.log('  no numbers: ' + name + ' ' + shape); continue; }
    // a shape the text doesn't name is from an older printing: its numbers can't be checked
    const read = /^(?:Dragon Form|Devouring Dark Form|Pest Form|Sacred Form)$/.test(name) || (variant === 'Kaiju' && name === 'Monstrosity Form') ? null : readText(name === 'Elephant Form' ? textOf('Dinosaur Form').split('• Ankylosaurus')[0].replace(/You also gain[^\n]*/, '') + text : text, choices.map((x) => (x ? title(x) : '')).concat(variants[name] || []));
    const over = read && overText(ranks, read, shape, (what, was, is) => { if (!options.quiet) console.log('  ' + name + ' ' + shape + ' ' + what + ': ' + was + ' -> ' + is); });
    if (read && !over) { console.log('  not in the text: ' + name + ' ' + shape); continue; }
    const say = tidy(over ? over.say : []);
    const hands = /[Yy]ou have hands/.test(text) && !(name === 'Fey Form' && /Elananx|Unicorn/.test(shape));
    for (const r of ranks) if (!!r.hands !== hands && name !== 'Worm Form') { if (r === ranks[0]) console.log('  ' + name + ' ' + shape + ' hands: ' + !!r.hands + ' -> ' + hands); if (hands) r.hands = true; else delete r.hands; }
    // two that Foundry gives no damage for: they still hit
    for (const r of ranks) for (const st of r.strikes) {
      if (st.name === 'Trunk' && !st.dice) Object.assign(st, { does: 'The target is grabbed, if it is up to two sizes smaller than you.' });
      if (st.name === 'Web') Object.assign(st, { does: 'The target is immobilized for 1 round or until it Escapes.' });
      if (st.name === 'Sacred Armament') st.type = 'bludgeoning';
      if (name === 'Primal Herd') Object.assign(st, { bonus: null, own: true });
      if (!st.dice) { delete st.dice; delete st.flat; delete st.type; }
      if (st.reload === undefined) delete st.reload;
    }
    put(variant === 'Kaiju' && name === 'Monstrosity Form' ? 'Heart of the Kaiju' : name, Object.assign({ shape: variant === 'Kaiju' && name === 'Monstrosity Form' ? '' : shape }, breath ? { breath } : null, say.length ? { say } : null, { ranks }));
  }
}

/* ---------- Avatar ---------- */

function avatar(shape, lines, needs) {
  const t = shapeText(lines), strikes = t.strikes.map((x) => { const { say, plus, ...st } = x; return Object.assign(st, { bonus: 33, fixed: true, flat: x.flat || 0 }, plus.length ? { plus } : null); });
  return Object.assign({ shape }, needs ? { needs } : null, tidy(t.say).length ? { say: tidy(t.say) } : null, { ranks: [{ rank: 10, ac: 25, hp: 30, size: 'huge', hands: true, senses: ['darkvision'], speeds: t.speeds, skills: { athletics: 35 }, strikes }] });
}
{
  const lines = textOf('Avatar').split('\n'), start = lines.findIndex((l) => /for your deity below/.test(l));
  // what the lines don't say of themselves is left out: only words about the shape stay
  let god = null, of = [];
  for (const l of lines.slice(start + 1).concat('• End')) {
    const t = l.replace(/^• /, '').trim();
    if (/^[A-Z][A-Za-z' -]+$/.test(t)) { if (god) put('Avatar', avatar(god, of)); god = t; of = []; } else of.push(t);
  }
  for (const f of features) {
    const m = /(?:^|\n)Avatar ([^\n]+(?:\n+[^\n]+)*)/.exec(f.text || '');
    if (!m || !(f.traits || []).includes('animist')) continue;
    const all = m[1].split(/\n+/), at = all[0].search(/\b(?:no land Speed|(?:fly |swim |burrow |climb )?Speed)\b/);
    put('Avatar', avatar(all[0].slice(0, at).trim().replace(/^Avatar /, ''), [all[0].slice(at)].concat(all.slice(1)).map((x) => x.trim()), f.name));
  }
}
// "All melee Strikes deal an additional 2d6 precision damage to animals": every melee Strike has it, as the text says it (Foundry ties it to one).
for (const l of Object.values(forms)) for (const s of l) for (const t of s.say || []) {
  const m = /all melee Strikes deal an additional (\d+d\d+) (\w+) damage to (.+)$/i.exec(t);
  if (m) for (const r of s.ranks) for (const st of r.strikes) if (!st.range) st.plus = (st.plus || []).filter((p) => !p.when || p.formula !== m[1]).concat({ formula: m[1], type: m[2], precision: m[2] === 'precision', when: 'against ' + m[3] });
}
const SIZE = { sm: 'small', med: 'medium', lg: 'large', grg: 'gargantuan' };
for (const l of Object.values(forms)) for (const s of l) for (const r of s.ranks) r.size = SIZE[r.size] || r.size;
fs.writeFileSync(path.join(DATA, 'reference', 'forms.json'), '{\n' + Object.entries(forms).map(([k, l]) => JSON.stringify(k) + ': [\n' + l.map((x) => '  ' + JSON.stringify(x)).join(',\n') + '\n]').join(',\n') + '\n}\n');
console.log(Object.keys(forms).length + ' spells, ' + Object.values(forms).reduce((n, l) => n + l.length, 0) + ' shapes');
