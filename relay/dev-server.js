/* The Bone Ledger relay on this computer, for trying the Owlbear link out before the Cloudflare one is deployed, and
 * for the tests. Same rules (rules.js) and the same messages as worker.js. Plain Node, no packages: it speaks just
 * enough of the WebSocket protocol for the pages (text messages, ping, close).
 * Run: node relay/dev-server.js [port]   (8771 unless given). Listens on 127.0.0.1 only. */
'use strict';
const http = require('http');
const crypto = require('crypto');
const rules = require('./rules');

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

/* One WebSocket connection over a raw socket: sends text frames, reads the client's (masked) frames. */
function wrap(socket, onText, onClose) {
  let buf = Buffer.alloc(0), closed = false;
  const frame = (opcode, payload) => {
    const len = payload.length;
    const head = len < 126 ? Buffer.from([0x80 | opcode, len])
      : len < 65536 ? Buffer.from([0x80 | opcode, 126, len >> 8, len & 255])
        : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
    return Buffer.concat([head, payload]);
  };
  const conn = {
    send(text) { if (!closed) socket.write(frame(1, Buffer.from(String(text), 'utf8'))); },
    close(code) {
      if (closed) return;
      closed = true;
      const p = Buffer.alloc(2); p.writeUInt16BE(code || 1000);
      try { socket.end(frame(8, p)); } catch (e) { /* gone */ }
      onClose();
    }
  };
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0, opcode = buf[0] & 0x0f, masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (len > rules.MAX_MESSAGE + 16) { conn.close(1009); return; }
      if (!masked) { conn.close(1002); return; }               // a client must mask what it sends
      if (buf.length < at + 4 + len) return;
      const mask = buf.slice(at, at + 4), data = Buffer.from(buf.slice(at + 4, at + 4 + len));
      for (let i = 0; i < data.length; i++) data[i] ^= mask[i % 4];
      buf = buf.slice(at + 4 + len);
      if (!fin || opcode === 0) { conn.close(1003); return; }  // the pages never split a message
      if (opcode === 1) onText(data.toString('utf8'));
      else if (opcode === 8) { conn.close(1000); return; }
      else if (opcode === 9) socket.write(frame(10, data));
    }
  });
  socket.on('close', () => { if (!closed) { closed = true; onClose(); } });
  socket.on('error', () => { if (!closed) { closed = true; onClose(); } });
  return conn;
}

/** Starts the relay. opts: { port, allowedOrigins }. Resolves { port, close(), peers(code) } (peers: for tests). */
function startRelay(opts) {
  const o = opts || {};
  const channels = new Map();                 // code -> Set of { role, conn, rate }
  const announce = (code) => {
    const set = channels.get(code);
    if (!set) return;
    const now = Date.now(), live = [...set].filter((p) => !rules.isStale(p.lastPing, now));
    const msg = rules.peersMessage(live.map((p) => p.role));
    for (const p of live) p.conn.send(msg);
  };
  const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('Bone Ledger relay (local)'); });
  server.on('upgrade', (req, socket) => {
    const refuse = (code, text) => { socket.end('HTTP/1.1 ' + code + ' ' + text + '\r\n\r\n'); };
    if (String(req.headers.upgrade).toLowerCase() !== 'websocket' || !req.headers['sec-websocket-key']) return refuse(400, 'Bad Request');
    if (!rules.originAllowed(req.headers.origin, o.allowedOrigins)) return refuse(403, 'Forbidden');
    const ask = rules.parseRequest(req.url);
    if (ask.error) return refuse(400, 'Bad Request');
    const set = channels.get(ask.code) || new Set();
    // Full: dead connections left behind make room (as worker.js does)
    const now = Date.now();
    for (const p of rules.evictFor([...set].map((x) => ({ id: x, lastPing: x.lastPing })), now)) p.conn.close(1001);
    if ([...set].filter((x) => !rules.isStale(x.lastPing, now)).length >= rules.MAX_PEERS) return refuse(429, 'Too Many Requests');
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + GUID).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
    channels.set(ask.code, set);
    const peer = { role: ask.role, rate: null, lastPing: null };
    peer.conn = wrap(socket, (text) => {
      // the heartbeat, answered as Cloudflare's auto-response does: not passed on, not counted
      if (text === rules.PING) { peer.lastPing = Date.now(); peer.conn.send(rules.PONG); return; }
      const counted = rules.countMessage(peer.rate, Date.now());
      peer.rate = counted.rate;
      if (!counted.ok || !rules.messageOk(text)) return;
      for (const p of set) if (p !== peer) p.conn.send(text);
    }, () => {
      set.delete(peer);
      if (!set.size) channels.delete(ask.code); else announce(ask.code);
    });
    set.add(peer);
    announce(ask.code);
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(o.port === undefined ? 8771 : o.port, '127.0.0.1', () => {
      resolve({ port: server.address().port, peers: (code) => [...(channels.get(code) || [])], close: () => new Promise((r) => { for (const set of channels.values()) for (const p of set) p.conn.close(1001); server.close(() => r()); }) });
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2]) || 8771;
  startRelay({ port }).then((r) => console.log('Bone Ledger relay (local): ws://localhost:' + r.port + '/link/<code>'))
    .catch((e) => { console.error(e.code === 'EADDRINUSE' ? 'Port ' + port + ' is already in use.' : e.message); process.exit(1); });
}

module.exports = { startRelay };
