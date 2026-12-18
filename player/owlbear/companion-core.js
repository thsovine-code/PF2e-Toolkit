/* The Bone Ledger companion inside an Owlbear Rodeo room: it watches the room's tokens and passes them to the player's
 * Bone Ledger page through the relay, and puts the HP the Bone Ledger sends on the player's own token. It also rolls the
 * Bone Ledger's damage with Dice+ (companion-dice.js), and passes damage the player sends to a creature on to the GM
 * Aid's bridge, which applies it if the GM lets it (DAMAGE_CHANNEL). It shows nothing of the Bone Ledger in Owlbear: the
 * page stays in its own tab or on another device.
 * Here without the Owlbear calls (given as obr), so it can be tested in Node; companion.js wires it to Owlbear. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/owlbear'), require('../src/link'), require('./companion-dice'));
  else root.BLCompanion = factory(root.BLOwlbear, root.BLLink, root.BLCompanionDice);
})(typeof self !== 'undefined' ? self : this, function (OB, LK, CD) {
  // The GM Aid bridge listens here for damage from players' Bone Ledgers, and answers on DAMAGE_RESULT.
  const DAMAGE_CHANNEL = 'com.pf2e-gm-aid/damage', DAMAGE_RESULT = 'com.pf2e-gm-aid/damage-result';
  const ID_RE = /^[\w-]{1,64}$/, TYPE_RE = /^[a-z][a-z-]{0,29}$/;
  /** A damage message from the Bone Ledger, checked and trimmed: { id, tokenId, amount, parts, title, from }, or null. */
  function damageMessage(msg) {
    if (!msg || !ID_RE.test(String(msg.id)) || typeof msg.tokenId !== 'string' || !/^[\w-]{1,80}$/.test(msg.tokenId)) return null;
    const amount = Number(msg.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 9999) return null;
    const parts = (Array.isArray(msg.parts) ? msg.parts : []).slice(0, 10)
      .filter((p) => p && TYPE_RE.test(String(p.type)) && Number.isInteger(p.amount) && p.amount >= 0 && p.amount <= 9999)
      .map((p) => ({ type: p.type, amount: p.amount }));
    const text = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n).trim();
    return { id: String(msg.id), tokenId: msg.tokenId, amount, parts, title: text(msg.title, 80), from: text(msg.from, 60) };
  }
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
    let items = [], player = null, lastSent = '', timer = null, link = null, stopped = false, ledgers = 0, roller = null;
    const sentDamage = new Set(), offs = [];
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
    /* Damage for a creature: passed to the GM Aid's bridge, only for a creature whose token says the GM takes it. */
    async function sendDamage(raw) {
      const msg = damageMessage(raw);
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!msg) return reply(false, 'refused', 'Bad message.');
      if (!obr.broadcast) return reply(false, 'refused', 'This Owlbear page cannot pass damage on.');
      let item;
      try { item = (await obr.items.get([msg.tokenId]))[0]; } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const t = item && OB.damageTarget(item);
      if (!t) return reply(false, 'refused', 'The GM is not taking damage from the Bone Ledger for that creature.');
      try {
        await obr.broadcast.send(DAMAGE_CHANNEL, Object.assign({}, msg, { key: t.key, player: (player && player.name) || '' }), 'ALL');
        sentDamage.add(msg.id);
        if (sentDamage.size > 50) sentDamage.delete(sentDamage.values().next().value);
        reply(true, 'sent', t.mode === 'auto' ? 'Sent: the GM Aid applies it.' : 'Sent: waiting for the GM.');
      } catch (e) { reply(false, 'refused', 'Owlbear did not pass the damage on.'); }
    }
    function onMessage(msg) {
      if (msg.type === 'hello') sendRoom(true);
      else if (msg.type === 'hp') putHp(msg);
      else if (msg.type === 'roll') { if (roller) roller.roll(msg); else link && link.send({ type: 'rolled', id: String(msg.id || '').slice(0, 64), error: 'This Owlbear page cannot roll with Dice+.' }); }
      else if (msg.type === 'damage') sendDamage(msg);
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
      if (obr.broadcast && CD) {
        roller = CD.createRoller({ obr, reply: (m) => link && link.send(m) });
        // The GM Aid's word on damage this companion sent: passed on to the Bone Ledger.
        offs.push(obr.broadcast.on(DAMAGE_RESULT, (event) => {
          const d = event && event.data;
          if (!d || !sentDamage.has(d.id) || !link) return;
          link.send({ type: 'damage-result', id: d.id, ok: d.ok !== false, status: ['applied', 'asked', 'dismissed', 'refused'].includes(d.status) ? d.status : 'sent', message: String(d.message || '').slice(0, 200) });
        }));
      }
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
      stop() {
        stopped = true; clearTimeout(timer);
        if (roller) roller.stop();
        for (const off of offs) { try { if (typeof off === 'function') off(); } catch (e) { /* gone */ } }
        if (link) link.close(); link = null;
      }
    };
  }

  return { start, damageMessage, DAMAGE_CHANNEL, DAMAGE_RESULT };
});
