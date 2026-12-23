#!/usr/bin/env node
/* Usage: npm run import-archives -- <folder> [--report <file>]
 * Makes data/reference/archives.json: which of our items (gear.json) is on which page of the Archives of Nethys. Run by hand; the app never
 * runs it, and it contacts no site. The folder is a copy of PFSRD2-Data's weapons, armor, shields and equipment folders
 * (github.com/devonjones/PFSRD2-Data), whose records have each page's kind, number, name and versions. Only the kind, the number, whether the
 * page is the old or the remastered one of two, and our own item's name are kept.
 *
 * Names must be the same, but for apostrophes and how a grade or a spell rank is written, and the level or the book must be the same too. An item
 * whose name is another one there is in archives-by-hand.json, and one that is one kind of a page's ("Instinct Crown (Animal)" on Instinct Crown)
 * needs both. Nothing is matched by likeness: what doesn't match is
 * left out and counted, and --report writes it all to a file. */
const fs = require('fs');
const path = require('path');

const GRADES = 'minor|lesser|moderate|greater|major|true|supreme|ultimate';
/** A name as it is compared: "Lesser Spider Satchel" and "Spider Satchel (Lesser)", or "(7th-rank)", "(7th-Rank Spell)" and "(7th-Level Spell)", are the same. */
function keyOf(name) {
  const s = String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2018\u2019]/g, '')
    .replace(/\(\s*(\d+)(?:st|nd|rd|th)[ -](?:rank|level)(?: spell)?\s*\)/g, '(rank$1)').replace(/\(\s*rank (\d+)\s*\)/g, '(rank$1)')
    .replace(new RegExp('^(' + GRADES + ') (.+)$'), '$2 ($1)');
  return s.replace(/[^a-z0-9+]+/g, ' ').trim();
}
/* A book as it is compared: both lists shorten the titles in their own way. */
const plain = (s) => String(s || '').toLowerCase().replace(/^pfs guide$/, 'pathfinder society guide').replace(/^pfs scenario/, 'society scenario').replace(/^pathfinder (?!society guide)/, '').replace(/^lost omens /, '').replace(/^adventure(?: path)?:? (?=\D)/, '').replace(/ adventure path$/, '').replace(/\((?:remastered|hardcover)\)/g, '').replace(/^the /, '').replace(/[^a-z0-9]+/g, '');

/** What is needed of a PFSRD2-Data record; null for anything else. */
function pageOf(j) {
  if (!j || !['Equipment', 'Weapons', 'Armor', 'Shields'].includes(j['game-obj']) || !Number.isInteger(j.aonid)) return null;
  const books = (x) => (x.sources || []).map((s) => s.name), block = j.stat_block || {}, alt = j.alternate_link;
  return { at: j['game-obj'] + ' ' + j.aonid, name: j.name, level: block.level, books: books(j), names: (block.variants || []).map((v) => ({ name: v.name, level: v.level, books: books(v) })),
    // of two versions of a page, which one this is; a page alone says nothing, whatever the record calls it
    side: alt ? (alt.alternate_type === 'remastered' ? 'old' : 'new') : '', other: alt ? alt['game-obj'] + ' ' + alt.aonid : '' };
}

/**
 * gear: our items; pages: pageOf's. Gives { list, left }: list is what is written ({ items: [[name, page, 1 when both are the old version]], pages: { page: [item numbers] }, linked, old, new }),
 * left what isn't matched: { refused: [pairs by hand that don't hold], items: [record], levels: [{ name, ours, theirs, page }], twice: [names], pages: [page] }.
 */
function match(gear, pages, byHand) {
  const byName = new Map(gear.map((r) => [r.name, r])), byKey = new Map(), twice = [];
  for (const r of gear) { const k = keyOf(r.name); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(r); }
  for (const rs of byKey.values()) if (rs.length > 1) twice.push(rs.map((r) => r.name));
  // the same page is in the data once for each book it is in
  const at = new Map();
  for (const p of pages) { const have = at.get(p.at); if (!have) at.set(p.at, Object.assign({}, p, { names: p.names.slice(), books: p.books.slice() })); else { have.names.push(...p.names); have.books.push(...p.books); if (!have.side) { have.side = p.side; have.other = p.other; } } }
  const booksOf = (p) => p.books.concat(...p.names.map((v) => v.books || [])), inBook = (p, r) => !!r.source && booksOf(p).some((b) => plain(b) === plain(r.source));
  // the same name, and nothing that speaks against it: the level, or where that differs (a record without one, errata) the book
  const fits = (p, level, r) => !Number.isFinite(level) || level === (r.level || 0) || inBook(p, r);
  const own = new Map(), levels = [], full = new Set();
  for (const p of at.values()) {
    const found = new Set(), names = [{ name: p.name, level: p.level, whole: true }].concat(p.names);
    let missed = 0;
    for (const v of names) {
      const same = byKey.get(keyOf(v.name)) || [], r = byName.get(v.name) || (same.length === 1 ? same[0] : null);
      if (!r) { if (!v.whole || !p.names.length) missed++; continue; }
      if (!fits(p, v.level, r)) { levels.push({ name: r.name, ours: r.level || 0, theirs: v.level, page: p.at }); if (!v.whole || !p.names.length) missed++; continue; }
      found.add(r.name);
    }
    if (found.size) own.set(p.at, [...found]);
    if (found.size && !missed) full.add(p.at);
  }
  // one kind of a page's item, which the page tells of without naming each
  const placed = new Set([...own.values()].flat()), byPage = new Map();
  for (const p of at.values()) { const k = keyOf(p.name); if (!byPage.has(k)) byPage.set(k, []); byPage.get(k).push(p); }
  let kinds = 0;
  const hasLevel = (p, r) => [p.level].concat(p.names.map((v) => v.level)).includes(r.level || 0), refused = [];
  const put = (p, r) => { const have = own.get(p.at) || []; own.set(p.at, have.concat(r.name)); placed.add(r.name); };
  // by hand: the book and the level are checked all the same, unless the pair says why one differs
  for (const h of (byHand || []).filter((x) => x.ours)) {
    const p = at.get(h.page), rs = gear.filter((r) => new RegExp('^(?:' + h.ours + ')$').test(r.name) && !placed.has(r.name) && (!h.pack || new RegExp('for ' + h.pack + '$').test(r.price || '')));
    if (!p || !rs.length) refused.push(h.ours + ' on ' + h.page + (p ? ': no such item left' : ': no such page'));
    for (const r of rs) if (p) { if ((h.book || inBook(p, r)) && (h.level || hasLevel(p, r))) put(p, r); else refused.push(r.name + ' on ' + h.page + ': another ' + (inBook(p, r) ? 'level' : 'book, ' + r.source + ' and ' + p.books.join(', '))); }
  }
  for (const r of gear) {
    const base = r.name.replace(/\s*\(.*$/, '');
    if (placed.has(r.name) || base === r.name) continue;
    const ps = (byPage.get(keyOf(base)) || []).filter((p) => inBook(p, r) && hasLevel(p, r));
    for (const p of ps) put(p, r);
    if (ps.length) kinds++;
  }
  // an old page whose items were renamed leads to the remastered page's, and the other way round
  const linked = new Map();
  for (const p of at.values()) if (p.other && !full.has(p.at)) { const have = own.get(p.at) || [], more = (own.get(p.other) || []).filter((n) => !have.includes(n)); if (more.length) linked.set(p.at, more); }
  // each item's own page: the version ours is, then the one in its book, then the newest
  const best = new Map();
  for (const [a, names] of own) for (const n of names) {
    const p = at.get(a), r = byName.get(n), score = [p.side === (r.remaster ? 'old' : 'new') ? 0 : 1, inBook(p, r) ? 1 : 0, Number(a.split(' ')[1])];
    const was = best.get(n), d = was ? score.map((x, i) => x - was.score[i]).find((x) => x) : 1;
    if (d > 0) best.set(n, { page: a, score });
  }
  const items = [...best].map(([n, b]) => (at.get(b.page).side === 'old' && !byName.get(n).remaster ? [n, b.page, 1] : [n, b.page])).sort((a, b) => (a[0] < b[0] ? -1 : 1)), num = new Map(items.map(([n], i) => [n, i]));
  const order = (a, b) => a.split(' ')[0].localeCompare(b.split(' ')[0]) || a.split(' ')[1] - b.split(' ')[1];
  const table = (m) => Object.fromEntries([...m.keys()].sort(order).map((a) => [a, m.get(a).map((n) => num.get(n)).sort((x, y) => x - y)]));
  const known = (side) => [...at.values()].filter((p) => p.side === side && (own.has(p.at) || linked.has(p.at))).map((p) => p.at).sort(order);
  return { list: { items, pages: table(own), linked: table(linked), old: known('old'), new: known('new') },
    left: { refused, items: gear.filter((r) => !best.has(r.name)), levels, twice, pages: [...at.values()].filter((p) => !own.has(p.at) && !linked.has(p.at)) }, total: at.size, kinds };
}

function readFolder(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...readFolder(p));
    else if (e.isFile() && e.name.endsWith('.json')) { let j = null; try { j = JSON.parse(fs.readFileSync(p, 'utf8')); } catch (err) { console.warn('Could not read ' + p + ': ' + err.message); } const page = pageOf(j); if (page) out.push(page); }
  }
  return out;
}

if (require.main === module) {
  const args = process.argv.slice(2), i = args.indexOf('--report'), report = i >= 0 ? args.splice(i, 2)[1] : null, from = args[0], ref = path.join(__dirname, '..', 'data', 'reference');
  if (!from || !fs.existsSync(from)) { console.error('Give the folder with the PFSRD2-Data item folders in it; archives.json is left as it was.'); process.exit(1); }
  const gear = JSON.parse(fs.readFileSync(path.join(ref, 'gear.json'), 'utf8')), pages = readFolder(from);
  if (!pages.length) { console.error('No item records were found in ' + from + '; archives.json is left as it was.'); process.exit(1); }
  const { list, left, total, kinds } = match(gear, pages, require('./archives-by-hand.json')), text = JSON.stringify(list);
  fs.writeFileSync(path.join(ref, 'archives.json'), text);
  console.log(list.items.length + ' of ' + gear.length + ' items have a page (' + kinds + ' as one kind of what is on it); ' + left.items.length + ' have none.');
  console.log(Object.keys(list.pages).length + ' of ' + total + ' pages lead to an item, ' + Object.keys(list.linked).length + ' to the other version\'s; ' + left.pages.length + ' lead to nothing. ' + left.levels.length + ' names were left out for another level.');
  console.log('archives.json: ' + (text.length / 1e3).toFixed(0) + ' KB');
  for (const x of left.refused) console.warn('By hand, refused: ' + x);
  if (report) fs.writeFileSync(report, JSON.stringify(left, null, 1));
}

module.exports = { keyOf, pageOf, match };
