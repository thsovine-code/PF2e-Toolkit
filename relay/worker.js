/* The Bone Ledger relay on Cloudflare Workers (free plan). One Durable Object per channel code holds that channel's
 * WebSockets, using the hibernation API, so a quiet channel costs nothing while it waits. The rules are in rules.js.
 * Deploy: see relay/README.md. Set ALLOWED_ORIGINS (wrangler.toml [vars]) to the site the Bone Ledger is hosted on. */
import rules from './rules.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') return new Response('Bone Ledger relay', { headers: { 'Content-Type': 'text/plain' } });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket only', { status: 426 });
    if (!rules.originAllowed(request.headers.get('Origin'), env.ALLOWED_ORIGINS)) return new Response('Forbidden', { status: 403 });
    const ask = rules.parseRequest(request.url);
    if (ask.error) return new Response(ask.error, { status: 400 });
    const room = env.ROOMS.get(env.ROOMS.idFromName(ask.code));
    return room.fetch(request);
  }
};

export class Room {
  constructor(state) { this.state = state; }

  async fetch(request) {
    const ask = rules.parseRequest(request.url);
    if (ask.error) return new Response(ask.error, { status: 400 });
    if (this.state.getWebSockets().length >= rules.MAX_PEERS) return new Response('Channel full', { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.state.acceptWebSocket(server, [ask.role]);
    server.serializeAttachment({ role: ask.role, rate: null });
    this.announce();
    return new Response(null, { status: 101, webSocket: client });
  }

  roleOf(ws) { const a = ws.deserializeAttachment(); return a && a.role; }

  announce() {
    const all = this.state.getWebSockets();
    const msg = rules.peersMessage(all.map((ws) => this.roleOf(ws)));
    for (const ws of all) { try { ws.send(msg); } catch (e) { /* closing */ } }
  }

  async webSocketMessage(ws, data) {
    const a = ws.deserializeAttachment() || {};
    const counted = rules.countMessage(a.rate, Date.now());
    ws.serializeAttachment(Object.assign({}, a, { rate: counted.rate }));
    if (!counted.ok || !rules.messageOk(data)) return;
    for (const other of this.state.getWebSockets()) {
      if (other !== ws) { try { other.send(data); } catch (e) { /* closing */ } }
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch (e) { /* already closed */ }
    this.announce();
  }

  async webSocketError() { this.announce(); }
}
