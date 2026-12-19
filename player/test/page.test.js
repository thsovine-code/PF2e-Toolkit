/* Checks on the page's own source (player/index.html, src/app.js) for mistakes the unit tests can't see, as the
 * page only runs in a browser. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

test('page: the relay link is reactive data, so "rolled with Dice+" sees it come and go', () => {
  // A plain property set on the instance isn't watched: diceOn, worked out once before the link was made, stayed false.
  assert.match(app, /\n\s+linker: null,/, 'linker is declared in data()');
  assert.match(app, /this\.linker = Vue\.markRaw\(LK\.connect\(/, 'kept raw, so the WebSocket inside is not wrapped');
});

test('page: every check the page rolls goes by withD20s (Dice+ when on), never straight to rollCheck', () => {
  assert.doesNotMatch(html, /rollCheck\(/, 'index.html calls rollCheck directly');
});
