#!/usr/bin/env node
/* Usage: npm run import-spells [-- <folder>]
 * Makes the spell library, data/spells.json, from a folder of Foundry pf2e spell .json files (sub-folders included).
 * With no folder it reads the spells of assets/packs, or assets/spells when there are none. Run it again after adding or
 * changing files there. */
const fs = require('fs');
const path = require('path');
const { normalizeSpell } = require('../src/importer');
const { defaultFolder, readFolder } = require('./foundry-files');

const from = process.argv[2] || (fs.existsSync(defaultFolder) ? defaultFolder : path.join(__dirname, '..', 'assets', 'spells'));
const out = path.join(__dirname, '..', 'data', 'spells.json');
const spells = new Map();
let skipped = 0, failed = 0;
const problem = (file, err) => { failed++; console.warn('Could not import ' + file + ': ' + err.message); };
for (const { file, raw } of readFolder(from, problem).files) {
  try {
    const record = normalizeSpell(raw);
    if (record) spells.set(record.name.toLowerCase(), record); else skipped++;
  } catch (err) { problem(file, err); }
}
if (!spells.size) { console.error('No spell files found in ' + from + '; data/spells.json is left as it was.'); process.exit(1); }
const list = [...spells.values()].sort((a, b) => (a.name < b.name ? -1 : 1));
fs.writeFileSync(out, JSON.stringify(list));
console.log('Wrote ' + list.length + ' spells (' + skipped + ' files skipped, ' + failed + ' failed) -> ' + out);
