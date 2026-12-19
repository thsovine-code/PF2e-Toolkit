/* The pages' version stamps (player/stamp.js) match their files: run `npm run stamp` after changing a script or
 * stylesheet, or browsers may mix the new page with old cached files. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { stampAll, PAGES } = require('../stamp.js');

test('stamps: every page\'s own scripts and stylesheets carry their current version', () => {
  assert.deepStrictEqual(stampAll({ write: false }), [], 'stamps out of date: run npm run stamp');
  for (const rel of PAGES) {
    const html = fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8');
    const local = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"#:]+\.(?:js|css)[^"]*)"/g)].map((m) => m[1]);
    assert.ok(local.length > 0, rel);
    for (const src of local) assert.match(src, /\?v=[0-9a-f]{8}$/, rel + ': ' + src);
  }
});
