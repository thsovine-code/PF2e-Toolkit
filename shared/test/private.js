/* node:test's test() for the files that read real characters' exports (shared/test/fixtures), which stay off GitHub.
 * With PF2E_NO_PRIVATE=1 (the GitHub workflow) a test that needs one of those files is skipped, and counted as skipped.
 * Without it (this computer) a missing file fails the test as usual, so none goes unrun unnoticed. */
const nodeTest = require('node:test');

/** Whether an error says that a file in shared/test/fixtures isn't there. */
function missingPrivate(e) {
  return !!e && (e.code === 'ENOENT' || e.code === 'MODULE_NOT_FOUND') && /shared[\\/]+test[\\/]+fixtures[\\/]/.test(String(e.path || e.message));
}

function test(name, fn) {
  return nodeTest(name, async (t) => {
    try { await fn(t); } catch (e) {
      if (process.env.PF2E_NO_PRIVATE === '1' && missingPrivate(e)) { t.skip('needs a private export'); return; }
      throw e;
    }
  });
}

module.exports = test;
module.exports.missingPrivate = missingPrivate;
