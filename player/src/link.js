/* The link between the Bone Ledger page and its Owlbear companion, through the relay (relay/). Both ends use this.
 * A channel is named by a code the companion makes; the Bone Ledger gets it from the link the companion shows
 * (…/player/#link=<code>). Messages are JSON objects with a type:
 *   relay   → both:      { type: 'peers', owlbear, ledger }       who is in the channel
 *   ledger  → owlbear:   { type: 'hello' }                         send me the room
 *                        { type: 'hp', tokenId, current, temp }    put my HP on my token
 *                        { type: 'roll', id, notation, rollAs }    roll these dice with Dice+ (companion-dice.js)
 *                        { type: 'damage', id, tokenId, amount, parts, title, from }   damage for a GM Aid creature
 *                        { type: 'pc-change', id, tokenId, conditions, put, drop, shield?, gear?, from }   my PC changed (pc-sync.js)
 *                        { type: 'ally', id, tokenId (mine), kind, targets: [token id], amount | put | group, title, from }
 *                        { type: 'buy', id, tokenId (mine), shop, item, n, cp, from }   buy from one of the GM's shops (pc-sync.js BUY)
 *                        { type: 'looting', id, tokenId (mine), kind, ..., from }   a loot container: roll, take, leave; or gifts I have (pc-sync.js LOOTING)
 *   owlbear → ledger:    { type: 'room', player, tokens }          the room's tokens (owlbear.js reads them)
 *                        { type: 'hp-result', ok, message }        how putting the HP on went
 *                        { type: 'rolling', id } / { type: 'rolled', id, dice | error }   Dice+ is rolling / its dice
 *                        { type: 'damage-result', id, ok, status, message }   sent, or what the GM Aid did with it
 * The connection comes back by itself after a drop, waiting a little longer each time (up to 30 seconds).
 * Heartbeat: the bare text "ping" every 25 seconds, which the relay answers "pong" (relay/rules.js). Once the relay has
 * answered one, a connection that stops answering is dropped and made again, so a phone that slept or a changed network
 * doesn't leave the link silently dead. A relay from before the heartbeat never answers, and nothing is dropped. When
 * the page is shown again or comes back online, it pings at once, or reconnects at once if the link is down. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLLink = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;
  const PING = 'ping', PONG = 'pong';      // relay/rules.js
  const PING_MS = 25000, PONG_WAIT = 10000;

  /** A new channel code: 24 random characters (144 bits), so nobody can guess one. */
  function newCode(cryptoImpl) {
    const c = cryptoImpl || (typeof crypto !== 'undefined' ? crypto : null);
    const bytes = new Uint8Array(18);
    c.getRandomValues(bytes);
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64')).replace(/\+/g, '-').replace(/\//g, '_');
  }

  /** The code in a Bone Ledger link or a bare code pasted in: the code, or null. */
  function codeFrom(text) {
    const s = String(text || '').trim();
    const m = /[#&?]link=([A-Za-z0-9_-]+)/.exec(s);
    const code = m ? m[1] : s;
    return CODE_RE.test(code) ? code : null;
  }

  /** The Bone Ledger link for a code: ledgerUrl (…/player/) with #link=<code>. */
  function ledgerLink(ledgerUrl, code) { return String(ledgerUrl).replace(/#.*$/, '') + '#link=' + code; }

  /**
   * Connects to the relay and keeps the connection. opts: { relay (ws:// or wss:// address), code, role ('owlbear' or
   * 'ledger'), onMessage(msg), onStatus({ state: 'connecting' | 'open' | 'closed', peers }), WebSocket (for tests) }.
   * Returns { send(msg), close(), status() }. send drops messages while the connection is down: each end sends its
   * whole state again when the other turns up, so nothing needs queueing.
   */
  function connect(opts) {
    const WS = opts.WebSocket || (typeof WebSocket !== 'undefined' ? WebSocket : null);
    const pingMs = opts.pingMs || PING_MS, pongWait = opts.pongWait || PONG_WAIT;
    let ws = null, closed = false, wait = 1000, timer = null;
    let beat = null, check = null, answers = false, pinged = 0, ponged = 0;
    let state = { state: 'connecting', peers: { owlbear: 0, ledger: 0 } };
    const setState = (patch) => { state = Object.assign({}, state, patch); if (opts.onStatus) opts.onStatus(state); };
    const url = String(opts.relay).replace(/\/+$/, '') + '/link/' + encodeURIComponent(opts.code) + '?role=' + encodeURIComponent(opts.role);

    function open() {
      if (closed) return;
      setState({ state: 'connecting' });
      let sock;
      try { sock = ws = new WS(url); } catch (e) { return retry(); }
      answers = false;
      sock.onopen = () => { wait = 1000; setState({ state: 'open' }); ping(); beat = setInterval(ping, pingMs); };
      sock.onmessage = (ev) => {
        const text = typeof ev.data === 'string' ? ev.data : String(ev.data);
        if (text === PONG) { answers = true; ponged = Date.now(); return; }
        let msg;
        try { msg = JSON.parse(text); } catch (e) { return; }
        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
        if (msg.type === 'peers') { setState({ peers: { owlbear: msg.owlbear | 0, ledger: msg.ledger | 0 } }); }
        if (opts.onMessage) opts.onMessage(msg);
      };
      sock.onclose = () => { if (ws === sock) lost(); };
      sock.onerror = () => { /* onclose follows */ };
    }
    /* The connection is gone (closed, or silent): forget it and make another. A silent one may take minutes to say it
     * has closed, so it is let go of here rather than waited for. */
    function lost() {
      const sock = ws;
      ws = null;
      clearInterval(beat); clearTimeout(check); beat = check = null;
      if (sock) { sock.onopen = sock.onmessage = sock.onclose = null; try { sock.close(); } catch (e) { /* gone */ } }
      setState({ state: 'closed', peers: { owlbear: 0, ledger: 0 } });
      retry();
    }
    function ping() {
      if (!ws || ws.readyState !== 1) return;
      try { ws.send(PING); } catch (e) { return; }
      pinged = Date.now();
      clearTimeout(check);
      // Only a relay that has answered before is expected to answer this one.
      check = setTimeout(() => { check = null; if (answers && ponged < pinged) lost(); }, pongWait);
    }
    function retry() {
      if (closed || timer) return;
      timer = setTimeout(() => { timer = null; open(); }, wait);
      wait = Math.min(30000, wait * 2);
    }
    /* Back from sleep or offline: find out now rather than at the next beat. */
    function wake() {
      if (closed) return;
      if (ws && ws.readyState === 1) { ping(); return; }
      if (!ws) { clearTimeout(timer); timer = null; wait = 1000; open(); }
    }
    const doc = typeof document !== 'undefined' && document.addEventListener ? document : null;
    const win = typeof window !== 'undefined' && window.addEventListener ? window : null;
    const onVisible = () => { if (doc.visibilityState === 'visible') wake(); };
    if (doc) doc.addEventListener('visibilitychange', onVisible);
    if (win) win.addEventListener('online', wake);
    open();
    return {
      send(msg) {
        if (!ws || ws.readyState !== 1) return false;
        ws.send(JSON.stringify(msg));
        return true;
      },
      close() {
        closed = true;
        clearTimeout(timer); clearInterval(beat); clearTimeout(check); timer = beat = check = null;
        if (doc) doc.removeEventListener('visibilitychange', onVisible);
        if (win) win.removeEventListener('online', wake);
        if (ws) { try { ws.close(1000); } catch (e) { /* gone */ } }
      },
      wake,
      status: () => state
    };
  }

  return { CODE_RE, PING, PONG, PING_MS, newCode, codeFrom, ledgerLink, connect };
});
