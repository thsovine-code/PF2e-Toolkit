/* Reads a folder of Foundry pf2e .json files for the import-*.js scripts. Some texts only point at another text: @Embed at
 * an item's description and @Localize at an entry of Foundry's lang/en.json. Those are put in place, so a record says
 * it all by itself. */
const fs = require('fs');
const path = require('path');

const packs = path.join(__dirname, '..', 'assets', 'packs');
/* Newer downloads keep Pathfinder in packs/pf2e, with Starfinder next to it. */
const defaultFolder = fs.existsSync(path.join(packs, 'pf2e')) ? path.join(packs, 'pf2e') : packs;

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));

/** The English texts, from the folder, its lang folder, or the folder above. null when they are nowhere. */
function findLanguage(from) {
  const at = [from, path.join(from, 'lang'), path.dirname(from), path.join(path.dirname(from), 'lang')].map((d) => path.join(d, 'en.json')).find((p) => fs.existsSync(p));
  return at ? readJson(at) : null;
}

/** Every .json file under a folder -> [{ file, raw }], with the texts they point at put in place. */
function readFolder(from, onProblem) {
  const out = [], texts = new Map(), en = findLanguage(from);
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'sf2e') walk(file); continue; }
      if (!/\.json$/i.test(e.name) || e.name === 'en.json') continue;
      try {
        const raw = readJson(file);
        out.push({ file, raw });
        if (raw && raw._id && raw.system && raw.system.description) texts.set(raw._id, raw.system.description.value || '');
      } catch (err) { onProblem(file, err); }
    }
  })(from);
  const localized = (key) => { const v = key.split('.').reduce((o, p) => (o ? o[p] : undefined), en); return typeof v === 'string' ? v : ''; };
  const fill = (s, depth) => (depth > 4 || !/@(?:Embed|Localize)\[/.test(s) ? s : fill(s
    .replace(/@Localize\[([^\]]+)\]/g, (m, key) => (en ? localized(key) : m))
    .replace(/@Embed\[([^\s\]]+)[^\]]*\](?:\{[^}]*\})?/g, (m, uuid) => texts.get(uuid.split('.').pop()) || ''), depth + 1));
  const each = (v) => {
    if (typeof v === 'string') return fill(v, 0);
    if (v && typeof v === 'object') for (const k of Object.keys(v)) v[k] = each(v[k]);
    return v;
  };
  return { files: out.map((x) => ({ file: x.file, raw: each(x.raw) })), en };
}

module.exports = { defaultFolder, readFolder };
