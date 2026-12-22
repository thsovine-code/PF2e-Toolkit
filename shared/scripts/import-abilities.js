#!/usr/bin/env node
/* Usage: npm run import-abilities -- <folder>
 * Makes data/reference/abilities.json from a Foundry pf2e packs folder: what the feats, class features and actions a player uses roll,
 * where Foundry's own data says it for certain. Two kinds:
 *   { damage: { formula, type, persistent? } or a list of them, save: { statistic, basic, dc } }  one amount, one save against it
 *   { heal: formula }                                                                             one amount of healing, no save
 * A formula may hold @level, @str..@cha (modifiers) and @rank.<skill> (0 to 4): character.js works it out for the character.
 * dc: 'class', 'spell', 'class-spell' (the higher), or a class's name. An ability with a choice of amounts, an amount "per" something, or one
 * that goes with a Strike is left out: its card keeps its "by hand" mark until it is written by hand (player/data/abilities.json). */
const fs = require('fs');
const path = require('path');
const { defaultFolder } = require('./foundry-files');

const from = process.argv[2] || defaultFolder;
const out = path.join(__dirname, '..', 'data', 'reference', 'abilities.json');
const folders = ['feats', 'class-features', 'actions'].map((d) => path.join(from, d));
if (!folders.every((d) => fs.existsSync(d))) { console.error('There is no feats/, class-features/ and actions/ in ' + from + '; abilities.json is left as it was.'); process.exit(1); }

const VARS = [[/@actor\.level/g, '@level'], [/@actor\.(?:system\.)?abilities\.(str|dex|con|int|wis|cha)\.mod/g, '@$1'], [/@actor\.(?:system\.)?skills\.(\w+)\.rank/g, '@rank.$1']];
const tags = (html, tag) => [...html.matchAll(new RegExp('@' + tag + '\\[((?:[^\\[\\]]|\\[[^\\]]*\\])*)\\]', 'g'))].map((m) => ({ inner: m[1], end: m.index + m[0].length }));

/** "2d6[fire],1d4[persistent,fire]" -> [{ formula, type, persistent? }], or null when a part can't be worked out. */
function amounts(inner) {
  const list = [], text = inner.split('|')[0].trim();
  const re = /\s*((?:[^\[\],()]|\((?:[^()]|\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\))*\))+)\[([^\]]*)\]\s*(?:,|$)/gy;
  let at = 0, m;
  while (at < text.length && (re.lastIndex = at, m = re.exec(text))) {
    let formula = m[1].trim();
    for (const [a, b] of VARS) formula = formula.replace(a, b);
    if (/@(?!level\b|(?:str|dex|con|int|wis|cha)\b|rank\.)/.test(formula) || /@/.test(m[2])) return null;
    const words = m[2].split(',').map((x) => x.trim()), type = words.find((x) => x !== 'persistent') || 'untyped';
    list.push(Object.assign({ formula, type }, words.includes('persistent') || type === 'bleed' ? { persistent: true } : null));
    at = re.lastIndex;
  }
  return at >= text.length && list.length ? list : null;
}

/** An ability's roll from its Foundry file, or null. */
function abilityOf(raw) {
  const sys = raw.system, html = (sys.description && sys.description.value) || '', kind = sys.actionType && sys.actionType.value;
  if (!['action', 'reaction', 'free'].includes(kind) || ((sys.traits && sys.traits.value) || []).includes('attack')) return null;
  const plain = html.replace(/@\w+\[(?:[^\[\]]|\[[^\]]*\])*\](?:\{([^}]*)\})?/g, ' $1 ').replace(/<[^>]+>/g, ' ');
  if (/\bStrikes?\b/.test(html) && /\b(?:make|making|attempt|Your|the|that|this|next)\b[^.]{0,40}\bStrikes?\b/i.test(plain.replace(/\bStrike\b\s*(?:,|\.)/g, 'Strike'))) return null;
  const damage = tags(html, 'Damage'), checks = tags(html, 'Check').map((c) => c.inner.split('|')).filter((c) => /^(?:type:)?(?:fortitude|reflex|will)$/.test(c[0]));
  if (new Set(damage.map((d) => d.inner.split('|')[0])).size !== 1) return null;
  // "1d6 damage per spell rank", "for each thrall", "or 2d6 if": not the whole amount
  const after = html.slice(damage[0].end, damage[0].end + 90).replace(/<[^>]+>/g, ' ');
  if (/^[^.]*\b(?:per|for each|for every|times|multiplied|instead|or \d)\b/i.test(after)) return null;
  const list = amounts(damage[0].inner);
  if (!list) return null;
  if (list.every((d) => /healing/.test(damage[0].inner)) && !checks.length) return list.length === 1 ? { heal: list[0].formula } : null;
  if (/healing/.test(damage[0].inner) || new Set(checks.map((c) => c[0])).size !== 1) return null;
  const c = checks[0], basic = c.includes('basic'), against = (c.find((x) => /^against:/.test(x)) || '').slice(8)
    || (/class DC or spell DC|spell DC or class DC/i.test(plain) ? 'class-spell' : /\byour spell DC/i.test(plain) ? 'spell' : /\byour class DC/i.test(plain) ? 'class' : '');
  // not basic: its result lines have to give the shares (half, full, double); some name an amount that only comes later
  if (!basic && !/<strong>Success<\/strong>[^<]*\bhalf damage/i.test(html)) return null;
  return { damage: list, save: Object.assign({ statistic: c[0].replace('type:', ''), basic }, against ? { dc: against.replace(/-dc$/, '') } : null) };
}

const found = {}, count = { save: 0, heal: 0 };
for (const dir of folders) for (const f of fs.readdirSync(dir, { recursive: true })) {
  if (!String(f).endsWith('.json') || path.basename(String(f)) === '_folders.json') continue;
  const raw = JSON.parse(fs.readFileSync(path.join(dir, String(f)), 'utf8').replace(/^\uFEFF/, ''));
  if (!raw.system || !raw.name) continue;
  // two abilities of one name that roll differently (Final Spite): the book tells them apart
  const a = abilityOf(raw), book = (raw.system.publication && raw.system.publication.title) || '';
  const list = found[raw.name] || (found[raw.name] = []);
  if (!list.some((x) => x.source === book)) list.push(Object.assign({ source: book }, a || { none: true }));
}
for (const name of Object.keys(found)) { found[name] = found[name].filter((x) => !x.none); if (!found[name].length) delete found[name]; }
const sorted = Object.fromEntries(Object.keys(found).sort().map((k) => [k, found[k]]));
for (const list of Object.values(sorted)) for (const x of list) count[x.save ? 'save' : 'heal']++;
fs.writeFileSync(out, '{\n' + Object.entries(sorted).map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',\n') + '\n}\n');
console.log('Wrote ' + out + ': ' + count.save + ' with damage and a save, ' + count.heal + ' that heal');
