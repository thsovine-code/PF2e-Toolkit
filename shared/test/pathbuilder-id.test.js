/* A character by its Pathbuilder JSON ID: what may be typed, and what each answer comes to. Nothing here goes online. */
const test = require('node:test');
const assert = require('node:assert');
const PI = require('../src/pathbuilder-id.js');

const answer = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const asked = [];
const site = (res) => async (url) => { asked.push(url); if (res instanceof Error) throw res; return res; };

test('the JSON ID as Pathbuilder shows it is enough', () => {
  assert.deepStrictEqual(PI.read('123456'), { id: '123456' });
  assert.deepStrictEqual(PI.read('  123456\n'), { id: '123456' });
  assert.deepStrictEqual(PI.read('#123456'), { id: '123456' });
  assert.strictEqual(PI.address('123456'), 'https://pathbuilder2e.com/json.php?id=123456');
});

test('its whole address works too, and nobody else\'s', () => {
  for (const a of ['https://pathbuilder2e.com/json.php?id=123456', 'http://www.pathbuilder2e.com/json.php?id=123456', 'pathbuilder2e.com/json.php?id=123456&x=1', 'https://pathbuilder2e.com/json.php?x=1&id=123456#top']) {
    assert.deepStrictEqual(PI.read(a), { id: '123456' }, a);
  }
  for (const a of ['https://example.com/json.php?id=123456', 'https://pathbuilder2e.com.example.com/json.php?id=123456', 'https://pathbuilder2e.com/launch.html?build=123456']) {
    assert.ok(PI.read(a).error, a);
  }
});

test('anything else says what an ID looks like', () => {
  assert.match(PI.read('').error, /Type the JSON ID/);
  assert.match(PI.read(null).error, /Type the JSON ID/);
  for (const t of ['Seoni', '12 34', '-5', '12.5', '0', '1234567890123']) assert.match(PI.read(t).error, /a number, such as 123456/, t);
});

test('the export\'s own text can be pasted instead', async () => {
  assert.deepStrictEqual(PI.read(' {"success":true,"build":{"name":"A"}} '), { json: { success: true, build: { name: 'A' } } });
  assert.match(PI.read('{"success":true,"build":{"na').error, /not all of it/);
  const r = await PI.get('{"build":{"name":"A"}}', () => assert.fail('nothing to fetch'));
  assert.strictEqual(r.json.build.name, 'A');
});

test('a good answer is the export, asked for at the one address', async () => {
  asked.length = 0;
  const r = await PI.get('123456', site(answer(200, { success: true, build: { name: 'A' } })));
  assert.deepStrictEqual(r, { json: { success: true, build: { name: 'A' } }, id: '123456' });
  assert.deepStrictEqual(asked, ['https://pathbuilder2e.com/json.php?id=123456']);
});

test('each thing that goes wrong has its own words', async () => {
  const err = async (res) => (await PI.get('123456', site(res))).error;
  assert.match(await err(answer(404, { success: false, error: 'Build not found.' })), /no export with the ID 123456/);
  assert.match(await err(answer(200, { success: false })), /no character under the ID 123456/);
  assert.match(await err(answer(503, '')), /error 503.*View JSON/);
  assert.match(await err(answer(403, '<!DOCTYPE html>')), /error 403.*View JSON/);
  assert.match(await err(answer(200, '<!DOCTYPE html>')), /was not a character/);
  assert.match(await err(new TypeError('Failed to fetch')), /could not be reached, or it turned the request away.*View JSON/);
});

test('no answer is given up on', async () => {
  const never = (url, o) => new Promise((ok, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
  assert.match((await PI.get('123456', never, 20)).error, /took too long/);
});

test('what was typed never goes into the address unread', async () => {
  asked.length = 0;
  await PI.get('1&x=2', site(answer(200, {})));
  await PI.get('../app', site(answer(200, {})));
  assert.deepStrictEqual(asked, []);
});
