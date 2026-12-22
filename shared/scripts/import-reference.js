#!/usr/bin/env node
/* Usage: npm run import-reference [-- <folder> [--only <list>]]
 * --only gear: writes that list alone, and keeps the records of it the folder doesn't have.
 * Makes the reference data, data/reference/*.json (feats, features, heritages, gear, actions, hazards, conditions), from a
 * folder of Foundry pf2e .json files (sub-folders included), and traits and the glossary of standard monster abilities from
 * Foundry's en.json, in that folder or the one above. With no folder it reads assets/packs. Creatures and spells in the folder
 * are left to their own scripts, and anything the app has no use for (effects, macros, characters) is left out. */
const fs = require('fs');
const path = require('path');
const { normalizeReference, normalizeLanguage, REFERENCE_LISTS } = require('../src/importer');
const { traitKey } = require('../src/reference');
const { defaultFolder, readFolder } = require('./foundry-files');

const args = process.argv.slice(2), at = args.indexOf('--only'), only = at >= 0 ? args.splice(at, 2)[1] : null;
const from = args[0] || defaultFolder;
const out = path.join(__dirname, '..', 'data', 'reference');
const lists = Object.fromEntries(REFERENCE_LISTS.map((k) => [k, new Map()]));
let total = 0, skipped = 0, failed = 0;
if (!fs.existsSync(from)) { console.error('There is no folder ' + from + '; data/reference is left as it was.'); process.exit(1); }
const problem = (file, err) => { failed++; console.warn('Could not import ' + file + ': ' + err.message); };
const { files, en } = readFolder(from, problem);
for (const { file, raw } of files) {
  try {
    const made = normalizeReference(raw);
    // the same thing from the same book is kept once (a hazard used twice in an adventure, say)
    if (made) { lists[made.list].set([made.record.name, made.record.source, made.record.level].join('|').toLowerCase(), made.record); total++; } else skipped++;
  } catch (err) { problem(file, err); }
}
if (en) {
  // en.json also explains Starfinder's traits: only those something in the folder has are kept
  const used = new Set();
  for (const { raw } of files) for (const x of [raw].concat((raw && raw.items) || [])) for (const t of (x && x.system && x.system.traits && x.system.traits.value) || []) used.add(traitKey(t));
  for (const [name, records] of Object.entries(normalizeLanguage(en))) for (const r of records) if (name !== 'traits' || used.has(traitKey(r.name))) lists[name].set(r.name.toLowerCase(), r);
}
else { console.warn('There is no en.json: traits and the glossary of standard abilities are left as they were.'); delete lists.traits; delete lists.glossary; }
if (!total) { console.error('Nothing to import was found in ' + from + '; data/reference is left as it was.'); process.exit(1); }
if (only && !lists[only]) { console.error('There is no list called ' + only + '.'); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
for (const [name, records] of Object.entries(lists)) {
  if (only && name !== only) continue;
  if (only) {
    const have = new Set([...records.values()].map((r) => r.name)), file = path.join(out, name + '.json');
    for (const r of fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []) if (!have.has(r.name)) records.set('kept|' + r.name + '|' + r.source, r);
  }
  // by name; where two books have the same one, the remastered one comes first and is what a lookup by name finds
  const list = [...records.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : (b.remaster ? 1 : 0) - (a.remaster ? 1 : 0) || (a.source || '').localeCompare(b.source || '')));
  const text = JSON.stringify(list);
  fs.writeFileSync(path.join(out, name + '.json'), text);
  console.log(name.padEnd(11) + String(list.length).padStart(6) + (text.length / 1e6).toFixed(2).padStart(7) + ' MB');
}
console.log('Wrote ' + out + ' (' + skipped + ' files not needed, ' + failed + ' failed)');
