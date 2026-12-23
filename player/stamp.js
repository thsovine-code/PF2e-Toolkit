/* Version stamps on the player pages' own files, so a browser never mixes a new page with an old cached script or
 * stylesheet (GitHub Pages lets browsers keep files for 10 minutes). Every local <script src> and stylesheet <link
 * href> in the pages below, and the companion's module imports, get "?v=" and the first 8 hex digits of the file's
 * SHA-1 (line endings ignored): a file's address changes exactly when the file does.
 * Run `npm run stamp` after changing any of these files; `npm test` fails while a stamp is out of date. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const PAGES = ['player/index.html', 'player/owlbear/background.html', 'player/owlbear/popover.html', 'player/owlbear/dev-room.html',
  'strip/background.html', 'strip/strip.html', 'strip/asks.html', 'strip/window.html', 'strip/dev-room.html',
  'gm-bridge/background.html', 'gm-bridge/window.html'];
const MODULES = ['player/owlbear/companion.js', 'strip/strip.js', 'gm-bridge/pages.js'];          // ES modules whose imports are stamped too (before the pages)
const TAG_RE = /(<(?:script|link)\b[^>]*?\b(?:src|href)=")([^"?#:]+\.(?:js|css))(?:\?v=[\w-]*)?(")/g;
const IMPORT_RE = /(\bfrom\s+')(\.{1,2}\/[^'?#]+\.js)(?:\?v=[\w-]*)?(')/g;

const read = (file) => fs.readFileSync(file, 'utf8');
const hashOf = (file) => crypto.createHash('sha1').update(read(file).replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);

function stampText(text, dir, re) {
  return text.replace(re, (all, head, rel, tail) => {
    const file = path.join(dir, rel);
    return fs.existsSync(file) ? head + rel + '?v=' + hashOf(file) + tail : all;
  });
}

/** Stamps the files (write: true) or only reports them. Returns the files whose stamps were, or would be, changed. */
function stampAll(opts) {
  const write = !opts || opts.write !== false;
  const changed = [];
  for (const [list, re] of [[MODULES, IMPORT_RE], [PAGES, TAG_RE]]) {
    for (const rel of list) {
      const file = path.join(ROOT, rel);
      const before = read(file);
      const after = stampText(before, path.dirname(file), re);
      if (after === before) continue;
      changed.push(rel);
      // Only on writing: the pages' stamps of a module come from the module as it will be written.
      if (write) fs.writeFileSync(file, after);
    }
  }
  return changed;
}

if (require.main === module) {
  const changed = stampAll({ write: true });
  console.log(changed.length ? 'Stamped: ' + changed.join(', ') : 'Stamps already up to date.');
}

module.exports = { stampAll, PAGES, MODULES };
