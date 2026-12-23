#!/usr/bin/env node
/* Usage: npm run coverage [-- <class> ...]
 * Which class abilities do something the app leaves to the player: damage, healing, conditions, bonuses. Counts for every class, and
 * for the classes named, each ability with the sentence that says it. The rules are src/abilities.js's, the same that
 * mark the cards. The texts are read by pattern, so the counts are a guide, not exact. */
const fs = require('fs');
const path = require('path');
const A = require('./src/abilities');

const ROOT = path.join(__dirname, '..');
const read = (...p) => JSON.parse(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));
const ref = (n) => read('shared', 'data', 'reference', n + '.json');
const libs = { feats: ref('feats'), features: ref('features'), actions: ref('actions'), classes: ref('classes'), rolls: ref('abilities'), forms: ref('forms'), abilities: require('./data/abilities.json'), spells: read('shared', 'data', 'spells.json') };
const wanted = process.argv.slice(2).map((x) => x.toLowerCase());
const list = A.coverage(libs), unknown = wanted.filter((w) => !list.some((c) => c.name.toLowerCase() === w));
if (unknown.length) { console.error('No class called ' + unknown.join(', ') + '. They are: ' + list.map((c) => c.name).join(', ')); process.exit(1); }

const row = (cells) => cells.map((c, i) => (i ? String(c).padStart(i < 4 ? 8 : 11) : String(c).padEnd(14))).join('');
console.log(row(['Class', 'does', 'in app', 'by hand'].concat(A.KINDS.map((k) => k.label))));
const line = (name, c) => console.log(row([name, c.does, c.done, c.gaps.length].concat(A.KINDS.map((k) => c.gaps.filter((g) => g.gaps.some((x) => x.kind === k.key)).length))));
for (const c of list) line(c.name, c);
console.log('\ndoes: abilities whose text deals damage, heals, or gives a condition or bonus. in app: nothing left by hand.');
for (const c of list.filter((x) => wanted.includes(x.name.toLowerCase()))) {
  console.log('\n' + c.name);
  for (const g of c.gaps) console.log('  ' + g.name + ' (' + g.type + ' ' + g.level + ')' + g.gaps.map((x) => '\n    ' + x.label + ': ' + x.text).join(''));
}
