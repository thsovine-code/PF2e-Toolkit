/* Shared by the command-line importer and the in-app "Import folder" button. Node only. */
const fs = require('fs');
const path = require('path');
const { normalizeCreature } = require('./importer');

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (entry.name !== 'sf2e') yield* walk(full); }           // Starfinder, which newer Foundry downloads keep next to Pathfinder
    else if (entry.isFile() && entry.name.endsWith('.json')) yield full;
  }
}

function importFolders(dirs) {
  const creatures = [];
  const seen = new Set();
  const problems = [];
  let skipped = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (raw.type !== 'npc' || !raw.system) { skipped++; continue; }
        let slug = path.basename(file, '.json');
        while (seen.has(slug)) slug += '-2';
        seen.add(slug);
        creatures.push(normalizeCreature(raw, slug));
      } catch (err) {
        problems.push(file + ': ' + err.message);
      }
    }
  }
  creatures.sort((a, b) => a.name.localeCompare(b.name));
  return { creatures, skipped, problems };
}

/* Two creatures are "the same" when name and book match. A match keeps the existing id (so saved
 * encounters still point at it) and takes the freshly imported data. Anything else is added.
 * One exception: when the incoming set is a whole Foundry download (many books), a creature that is in it under another
 * book and no longer under its old one has moved there (Bestiary 2 to Monster Core 2, say). It is refreshed too, or
 * the list would have it twice. A single book is never read that way: it may be meant to stand beside the old one. */
const WHOLE_DOWNLOAD = 25;   // books
const keyOf = (c) => String(c.name).trim().toLowerCase() + '|' + String(c.source || '').trim().toLowerCase();

function mergeCreatures(existing, incoming) {
  const byKey = new Map();
  const usedIds = new Set();
  const result = [];
  for (const c of existing) {
    result.push(c);
    byKey.set(keyOf(c), result.length - 1);
    usedIds.add(c.id);
  }
  const moved = new Map();
  if (new Set(incoming.map((c) => c.source)).size >= WHOLE_DOWNLOAD) {
    const nameOf = (c) => String(c.name).trim().toLowerCase(), has = new Set(incoming.map(keyOf)), fresh = new Map();
    for (const c of incoming) if (!byKey.has(keyOf(c))) fresh.set(nameOf(c), (fresh.get(nameOf(c)) || []).concat([c]));
    existing.forEach((c, i) => {
      const to = has.has(keyOf(c)) ? [] : fresh.get(nameOf(c)) || [];
      if (to.length === 1 && !moved.has(keyOf(to[0]))) moved.set(keyOf(to[0]), i);       // (only when it is clear which one it became)
    });
  }
  let added = 0, updated = 0;
  for (const c of incoming) {
    const at = byKey.has(keyOf(c)) ? byKey.get(keyOf(c)) : moved.get(keyOf(c));
    if (at !== undefined) {
      result[at] = Object.assign({}, c, { id: result[at].id });
      updated++;
      continue;
    }
    let id = c.id, n = 2;
    while (usedIds.has(id)) id = c.id + '-' + n++;
    usedIds.add(id);
    result.push(Object.assign({}, c, { id }));
    byKey.set(keyOf(c), result.length - 1);
    added++;
  }
  result.sort((a, b) => a.name.localeCompare(b.name));
  return { creatures: result, added, updated };
}

/* Read folders and add what they hold to a current list. */
function addFolders(current, dirs) {
  const { creatures, skipped, problems } = importFolders(dirs);
  if (!creatures.length) return { creatures: [], added: 0, updated: 0, skipped, problems };
  const merged = mergeCreatures(current, creatures);
  return Object.assign(merged, { skipped, problems });
}

module.exports = { importFolders, mergeCreatures, addFolders };
