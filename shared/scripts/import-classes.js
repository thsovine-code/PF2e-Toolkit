#!/usr/bin/env node
/* Usage: npm run import-classes [-- <folder>]
 * Makes data/reference/classes.json from a Foundry pf2e packs folder (the one holding classes/ and class-features/):
 * each class with the features it gains at each level, and the choices it makes (a magus's Hybrid Study, a ranger's
 * Hunter's Edge) with the features to choose from. A Pathbuilder PDF names only some of a character's class features,
 * so the player app fills in the rest from this list. With no folder it reads assets/packs, as import-reference does. */
const fs = require('fs');
const path = require('path');
const { defaultFolder } = require('./foundry-files');

const from = process.argv[2] || defaultFolder;
const out = path.join(__dirname, '..', 'data', 'reference', 'classes.json');
const classDir = path.join(from, 'classes'), featureDir = [path.join(from, 'class-features'), path.join(from, 'classfeatures')].find((d) => fs.existsSync(d));
if (!fs.existsSync(classDir) || !featureDir) { console.error('There is no classes/ and class-features/ in ' + from + '; classes.json is left as it was.'); process.exit(1); }

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const jsonFiles = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.json')).map((f) => path.join(dir, String(f)));

// The class features, by name, and the ones each Foundry tag gathers (a ChoiceSet offers "item:tag:magus-hybrid-study").
const features = new Map(), byTag = new Map();
for (const file of jsonFiles(featureDir)) {
  const raw = readJson(file);
  if (!raw || !raw.system) continue;
  features.set(raw.name, raw);
  for (const tag of (raw.system.traits && raw.system.traits.otherTags) || []) {
    if (!byTag.has(tag)) byTag.set(tag, []);
    byTag.get(tag).push(raw.name);
  }
}

const classes = [];
for (const file of jsonFiles(classDir)) {
  const raw = readJson(file);
  if (!raw || raw.type !== 'class' || !raw.system) continue;
  const list = Object.values(raw.system.items || {}).filter((i) => i && i.name).map((i) => ({ level: Number(i.level) || 1, name: i.name }))
    .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const choices = [], seen = new Set();
  for (const f of list) {
    // A kineticist's thresholds choose between widening a gate and forking it, not one of the gates the tag lists.
    if (/threshold$/i.test(f.name)) continue;
    const rec = features.get(f.name);
    for (const rule of (rec && rec.system.rules) || []) {
      if (rule.key !== 'ChoiceSet') continue;
      // Only choices among class features (a tag): a deity or a weapon group is the player's own to name.
      const tag = (JSON.stringify(rule.choices || '').match(/item:tag:([a-z0-9-]+)/) || [])[1];
      const options = tag ? (byTag.get(tag) || []).slice().sort() : [];
      if (!options.length || seen.has(f.name + '|' + tag)) continue;
      seen.add(f.name + '|' + tag);
      choices.push({ feature: f.name, level: f.level, options });
    }
  }
  const pub = raw.system.publication || {};
  classes.push({ name: raw.name, source: pub.title || '', remaster: !!pub.remaster, features: list, choices });
}
if (!classes.length) { console.error('No classes found in ' + classDir + '; classes.json is left as it was.'); process.exit(1); }
classes.sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(out, JSON.stringify(classes));
console.log('classes ' + classes.length + ', ' + classes.reduce((n, c) => n + c.features.length, 0) + ' features by level, ' + classes.reduce((n, c) => n + c.choices.length, 0) + ' choices');
console.log('Wrote ' + out);
