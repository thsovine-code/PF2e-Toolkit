/* The link between the Bone Ledger page and its Owlbear companion, through the relay (relay/). Both ends use this.
 * A channel is named by a code the companion makes; the Bone Ledger gets it from the link the companion shows
 * (…/player/#link=<code>). Messages are JSON objects with a type:
 *   relay   → both:      { type: 'peers', owlbear, ledger }       who is in the channel
 *   ledger  → owlbear:   { type: 'hello' }                         send me the room
 *                        { type: 'hp', tokenId, current, temp }    put my HP on my token
 *                        { type: 'roll', id, notation, rollAs }    roll these dice with Dice+ (companion-dice.js)
 *                        { type: 'damage', id, tokenId, amount, parts, title, from }   damage for a GM Aid creature
 *   owlbear → ledger:    { type: 'room', player, tokens }          the room's tokens (owlbear.js reads them)
 *                        { type: 'hp-result', ok, message }        how putting the HP on went
 *                        { type: 'rolling', id } / { type: 'rolled', id, dice | error }   Dice+ is rolling / its dice
 *                        { type: 'damage-result', id, ok, status, message }   sent, or what the GM Aid did with it
 * The connection comes back by itself after a drop, waiting a little longer each time (up to 30 seconds). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLLink = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;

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
    let ws = null, closed = false, wait = 1000, timer = null;
    let state = { state: 'connecting', peers: { owlbear: 0, ledger: 0 } };
    const setState = (patch) => { state = Object.assign({}, state, patch); if (opts.onStatus) opts.onStatus(state); };
    const url = String(opts.relay).replace(/\/+$/, '') + '/link/' + encodeURIComponent(opts.code) + '?role=' + encodeURIComponent(opts.role);

    function open() {
      if (closed) return;
      setState({ state: 'connecting' });
      try { ws = new WS(url); } catch (e) { return retry(); }
      ws.onopen = () => { wait = 1000; setState({ state: 'open' }); };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch (e) { return; }
        if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
        if (msg.type === 'peers') { setState({ peers: { owlbear: msg.owlbear | 0, ledger: msg.ledger | 0 } }); }
        if (opts.onMessage) opts.onMessage(msg);
      };
      ws.onclose = () => { ws = null; setState({ state: 'closed', peers: { owlbear: 0, ledger: 0 } }); retry(); };
      ws.onerror = () => { /* onclose follows */ };
    }
    function retry() {
      if (closed || timer) return;
      timer = setTimeout(() => { timer = null; open(); }, wait);
      wait = Math.min(30000, wait * 2);
    }
    open();
    return {
      send(msg) {
        if (!ws || ws.readyState !== 1) return false;
        ws.send(JSON.stringify(msg));
        return true;
      },
      close() { closed = true; clearTimeout(timer); timer = null; if (ws) { try { ws.close(1000); } catch (e) { /* gone */ } } },
      status: () => state
    };
  }

  return { CODE_RE, newCode, codeFrom, ledgerLink, connect };
});
