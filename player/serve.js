/* Serves the toolkit folder on this computer only, so the player page can read the shared code and data next to it.
 * Run with `npm run serve` (or `node player/serve.js [port]`) and open the address it prints. Nothing else is needed. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.argv[2]) || Number(process.env.PORT) || 8770;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

/* Owlbear Rodeo reads an extension's manifest and icon (the companion's, the strip's, the GM Aid's front door's) from its own
 * site, so those say any site may read them; Chromium browsers also ask first whether a public site may reach this computer (OPTIONS). */
const OPEN = new Set(['/player/owlbear/manifest.json', '/player/owlbear/icon.svg', '/strip/manifest.json', '/strip/icon.svg',
  '/gm-bridge/manifest.json', '/gm-bridge/icon.svg']);
const OPEN_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true' };

http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (req.method === 'OPTIONS') {
    if (!OPEN.has(url)) { res.writeHead(403); return res.end(); }
    res.writeHead(204, Object.assign({ 'Access-Control-Allow-Methods': 'GET' }, OPEN_HEADERS));
    return res.end();
  }
  if (url === '/') { res.writeHead(302, { Location: '/player/' }); return res.end(); }
  const file = path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
  // Only files inside the toolkit folder, and never the tests or node_modules.
  if (!file.startsWith(ROOT + path.sep) || /[\\/](node_modules|\.git)[\\/]/.test(file)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found'); }
    // Owlbear puts the manifest's paths straight after the site's address, so they are written from the hosted site's
    // root (/PF2e-Toolkit/player/owlbear/...). Here the toolkit folder is the root: the same files are /player/owlbear/.
    // (The strip's and the GM Aid's front door's the same: /PF2e-Toolkit/strip/... is /strip/ here.)
    if (url === '/player/owlbear/manifest.json') data = Buffer.from(String(data).replace(/"\/[^"]*\/player\/owlbear\//g, '"/player/owlbear/'));
    if (url === '/strip/manifest.json') data = Buffer.from(String(data).replace(/"\/[^"]*\/strip\//g, '"/strip/'));
    if (url === '/gm-bridge/manifest.json') data = Buffer.from(String(data).replace(/"\/[^"]*\/gm-bridge\//g, '"/gm-bridge/'));
    res.writeHead(200, Object.assign({ 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' }, OPEN.has(url) ? OPEN_HEADERS : {}));
    res.end(data);
  });
}).on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  // Most often Bone Ledger is already running in another window, and the page works as it is.
  console.error('Port ' + PORT + ' is already in use. If Bone Ledger is already running, open http://localhost:' + PORT + '/player/\n'
    + 'Otherwise pick another port: npm run serve -- ' + (PORT + 1));
  process.exit(1);
}).listen(PORT, '127.0.0.1', () => console.log('Bone Ledger: http://localhost:' + PORT + '/player/'));
