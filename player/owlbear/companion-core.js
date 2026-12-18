/* The Bone Ledger companion inside an Owlbear Rodeo room: it watches the room's tokens and passes them to the player's
 * Bone Ledger page through the relay, and puts the HP the Bone Ledger sends on the player's own token. It shows nothing
 * of the Bone Ledger in Owlbear: the page stays in its own tab or on another device.
 * Here without the Owlbear calls (given as obr), so it can be tested in Node; companion.js wires it to Owlbear. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/owlbear'), require('../src/link'));
  else root.BLCompanion = factory(root.BLOwlbear, root.BLLink);
})(typeof self !== 'undefined' ? self : this, function (OB, LK) {
  /**
   * Starts the companion. opts:
   *   obr: { player: { getId, getName, getRole }, items: { getAll, get, update, onChange }, scene: { isReady, onReadyChange } }
   *        (promises, as the Owlbear client gives them);
   *   relay, code: where to meet the Bone Ledger;  connect: BLLink.connect (or a stand-in for tests);
   *   onStatus(status): told whenever something the popover shows changes;  debounceMs: wait before sending (250).
   * Returns { status(), stop() }.
   */
  function start(opts) {
    const obr = opts.obr, wait = opts.debounceMs === undefined ? 250 : opts.debounceMs;
    let items = [], player = null, lastSent = '', timer = null, link = null, stopped = false, ledgers = 0;
    let status = { relay: opts.relay ? 'connecting' : 'off', ledgers: 0, tokens: 0, player: '', error: '' };
    const tell = (patch) => { status = Object.assign({}, status, patch); if (opts.onStatus) opts.onStatus(status); };

    function sendRoom(force) {
      if (!link) return;
      const tokens = OB.roomTokens(items);
      const json = JSON.stringify(tokens);
      tell({ tokens: tokens.length });
      if (!force && json === lastSent) return;     // moving a token changes nothing the Bone Ledger reads
      if (link.send({ type: 'room', player, tokens })) lastSent = json;
    }
    function soon() {
      if (timer) return;
      timer = setTimeout(() => { timer = null; sendRoom(false); }, wait);
    }
    async function putHp(msg) {
      const reply = (ok, message) => link && link.send({ type: 'hp-result', ok, message: message || '' });
      if (typeof msg.tokenId !== 'string' || !Number.isFinite(msg.current)) return reply(false, 'Bad message.');
      let item;
      try { item = (await obr.items.get([msg.tokenId]))[0]; } catch (e) { return reply(false, 'The map is not open.'); }
      if (!item) return reply(false, 'That token is not on the map.');
      if (!OB.hpWritable(item)) return reply(false, 'Only a token the GM Aid links to a character takes HP from the Bone Ledger.');
      const u = OB.hpUpdate(item, { current: msg.current, temp: msg.temp });
      if (!u) return reply(true);
      try { await obr.items.update([u]); reply(true); } catch (e) {
        reply(false, 'Owlbear did not let you change that token. The GM can make it yours (token menu, Owner Only), or turn that permission off.');
      }
    }
    function onMessage(msg) {
      if (msg.type === 'hello') sendRoom(true);
      else if (msg.type === 'hp') putHp(msg);
      else if (msg.type === 'peers') {
        const had = ledgers;
        ledgers = msg.ledger | 0;
        if (ledgers > had) sendRoom(true);      // a Bone Ledger came in: it needs the room
      }
    }

    async function loadItems() {
      try { items = (await obr.scene.isReady()) ? await obr.items.getAll() : []; } catch (e) { items = []; }
      sendRoom(false);
    }

    (async () => {
      try {
        const [id, name, role] = await Promise.all([obr.player.getId(), obr.player.getName(), obr.player.getRole()]);
        player = { id, name, role };
        tell({ player: name });
      } catch (e) { tell({ error: 'Could not read who you are in Owlbear.' }); }
      if (stopped) return;
      if (opts.relay) {
        link = opts.connect({ relay: opts.relay, code: opts.code, role: 'owlbear', onMessage,
          onStatus: (s) => tell({ relay: s.state, ledgers: s.peers.ledger }) });
      }
      obr.items.onChange((list) => { items = list; soon(); });
      obr.scene.onReadyChange(() => loadItems());
      await loadItems();
    })();

    return {
      status: () => status,
      stop() { stopped = true; clearTimeout(timer); if (link) link.close(); link = null; }
    };
  }

  return { start };
});
