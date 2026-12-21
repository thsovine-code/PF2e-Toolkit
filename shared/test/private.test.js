/* Skipping the tests that need the private exports (private.js): only for those files, never for another failure. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { missingPrivate } = require('./private');

const caught = (fn) => { try { fn(); } catch (e) { return e; } return null; };

test('private exports: only a missing file in shared/test/fixtures counts, read or required', () => {
  assert.strictEqual(missingPrivate(caught(() => fs.readFileSync(path.join(__dirname, 'fixtures', 'no-such.pdf')))), true);
  assert.strictEqual(missingPrivate(caught(() => require(path.join(__dirname, 'fixtures', 'no-such.json')))), true);
  assert.strictEqual(missingPrivate(caught(() => fs.readFileSync(path.join(__dirname, 'no-such.json')))), false, 'another missing file is a failure');
  assert.strictEqual(missingPrivate(caught(() => assert.ok(false, 'shared/test/fixtures/x'))), false);
  assert.strictEqual(missingPrivate(null), false);
});
