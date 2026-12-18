#!/usr/bin/env node
/* Usage: npm run import-spell-slots [-- <folder>]
 * Makes data/reference/spell-slots.json from a folder of Foundry pf2e creature .json files: how many slots each spontaneous
 * caster has by rank, and which prepared spells are prepared more than once. With no folder it reads assets/packs. The app
 * uses it for creatures that were imported before it kept slots. */
const fs = require('fs');
const path = require('path');
const { spellSlots } = require('../src/importer');
const { defaultFolder } = require('./foundry-files');

const from = process.argv[2] || defaultFolder, out = path.join(__dirname, '..', 'data', 'reference', 'spell-slots.json'), made = new Map();
if (!fs.existsSync(from)) { console.error('There is no folder ' + from + '; ' + out + ' is left as it was.'); process.exit(1); }
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'sf2e') walk(file); continue; }
    if (!/\.json$/i.test(e.name)) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
      if (!raw || raw.type !== 'npc') continue;
      const slots = spellSlots(raw), d = raw.system.details, source = (d && d.publication && d.publication.title) || '';
      if (slots) made.set((raw.name + '~' + source).toLowerCase(), [raw.name, source, slots]);
    } catch (err) { console.warn('Could not read ' + file + ': ' + err.message); }
  }
})(from);
if (!made.size) { console.error('No creatures with spell slots were found in ' + from + '; ' + out + ' is left as it was.'); process.exit(1); }
fs.writeFileSync(out, JSON.stringify([...made.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1])));
console.log('Wrote ' + made.size + ' creatures to ' + out);
