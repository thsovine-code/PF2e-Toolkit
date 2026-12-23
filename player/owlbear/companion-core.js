/* The Bone Ledger companion inside an Owlbear Rodeo room: it watches the room's tokens and passes them to the player's
 * Bone Ledger page through the relay, and puts the HP the Bone Ledger sends on the player's own token. It also rolls the
 * Bone Ledger's damage with Dice+ (companion-dice.js), and passes damage the player sends to a creature on to the GM
 * Aid's bridge, which applies it if the GM lets it (DAMAGE_CHANNEL), and the same for conditions the player put on a
 * creature (CONDITION_CHANNEL), changes to the player's own PC, healing and effects for allies (pc-sync.js), and End turn pressed on their own turn (TURN_CHANNEL). It shows nothing of the Bone Ledger in Owlbear (only the
 * pulse of the GM Aid's turn ring, turn-pulse.js): the page stays in its own tab or on another device.
 * Here without the Owlbear calls (given as obr), so it can be tested in Node; companion.js wires it to Owlbear. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../src/owlbear'), require('../src/link'), require('./companion-dice'), require('../../shared/src/pc-sync'), require('./turn-pulse'));
  else root.BLCompanion = factory(root.BLOwlbear, root.BLLink, root.BLCompanionDice, root.PF2EPcSync, root.BLTurnPulse);
})(typeof self !== 'undefined' ? self : this, function (OB, LK, CD, PS, TP) {
  // The GM Aid bridge listens here for damage, conditions and turn ends from players' Bone Ledgers, and answers all of
  // them on DAMAGE_RESULT (named before the others).
  const DAMAGE_CHANNEL = 'com.pf2e-gm-aid/damage', DAMAGE_RESULT = 'com.pf2e-gm-aid/damage-result';
  const CONDITION_CHANNEL = 'com.pf2e-gm-aid/condition', TURN_CHANNEL = 'com.pf2e-gm-aid/end-turn';
  const ID_RE = /^[\w-]{1,64}$/, TYPE_RE = /^[a-z][a-z-]{0,29}$/, COND_RE = /^[a-z][a-z-]{0,39}$/, TOKEN_RE = /^[\w-]{1,80}$/;
  const clean = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, n).trim();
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
  /** Conditions the Bone Ledger put on a creature, checked: { id, tokenId, conditions: [{ key, value }], title, from }
   * (up to 8; values 1 to 20, or null for one without), or null. */
  function conditionMessage(msg) {
    if (!msg || !ID_RE.test(String(msg.id)) || typeof msg.tokenId !== 'string' || !TOKEN_RE.test(msg.tokenId)) return null;
    const conditions = (Array.isArray(msg.conditions) ? msg.conditions : []).slice(0, 8)
      .filter((c) => c && COND_RE.test(String(c.key)) && (c.value === null || c.value === undefined || (Number.isInteger(c.value) && c.value >= 1 && c.value <= 20)))
      .map((c) => ({ key: c.key, value: Number.isInteger(c.value) ? c.value : null }));
    if (!conditions.length) return null;
    return { id: String(msg.id), tokenId: msg.tokenId, conditions, title: clean(msg.title, 80), from: clean(msg.from, 60) };
  }
  /** End turn pressed on the player's own turn: { id, tokenId (their token), from }, or null. */
  function turnMessage(msg) {
    if (!msg || !ID_RE.test(String(msg.id)) || typeof msg.tokenId !== 'string' || !TOKEN_RE.test(msg.tokenId)) return null;
    return { id: String(msg.id), tokenId: msg.tokenId, from: clean(msg.from, 60) };
  }
  /**
   * Starts the companion. opts:
   *   obr: { player: { getId, getName, getRole }, items: { getAll, get, update, onChange }, scene: { isReady, onReadyChange } }
   *        (promises, as the Owlbear client gives them);
   *   relay, code: where to meet the Bone Ledger;  connect: BLLink.connect (or a stand-in for tests);
   *   onStatus(status): told whenever something the popover shows changes;  debounceMs: wait before sending (250);
   *   pulse: false leaves the turn ring's pulse out (a computer set to reduce motion).
   * Returns { status(), stop() }.
   */
  function start(opts) {
    const obr = opts.obr, wait = opts.debounceMs === undefined ? 250 : opts.debounceMs;
    let items = [], player = null, lastSent = '', timer = null, link = null, stopped = false, ledgers = 0, roller = null, pulse = null;
    const sent = new Set(), offs = [];        // ids of what this companion passed on, for the GM Aid's answers
    let status = { relay: opts.relay ? 'connecting' : 'off', ledgers: 0, tokens: 0, player: '', error: '' };
    const tell = (patch) => { status = Object.assign({}, status, patch); if (opts.onStatus) opts.onStatus(status); };

    function sendRoom(force) {
      if (!link) return;
      const tokens = OB.roomTokens(items);
      const json = JSON.stringify(tokens);
      tell({ tokens: tokens.length });
      if (!ledgers) return;                        // nobody to read it: the relay's free allowance isn't spent on it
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
        remember(msg.id);
        reply(true, 'sent', t.mode === 'auto' ? 'Sent: the GM Aid applies it.' : 'Sent: waiting for the GM.');
      } catch (e) { reply(false, 'refused', 'Owlbear did not pass the damage on.'); }
    }
    function remember(id) {
      sent.add(id);
      if (sent.size > 50) sent.delete(sent.values().next().value);
    }
    /* Conditions for a creature: passed on only for one whose token says the GM takes them. */
    async function sendConditions(raw) {
      const msg = conditionMessage(raw);
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!msg) return reply(false, 'refused', 'Bad message.');
      if (!obr.broadcast) return reply(false, 'refused', 'This Owlbear page cannot pass conditions on.');
      let item;
      try { item = (await obr.items.get([msg.tokenId]))[0]; } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const t = item && OB.conditionTarget(item);
      if (!t) return reply(false, 'refused', 'The GM is not taking conditions from the Bone Ledger for that creature.');
      try {
        await obr.broadcast.send(CONDITION_CHANNEL, Object.assign({}, msg, { key: t.key, player: (player && player.name) || '' }), 'ALL');
        remember(msg.id);
        reply(true, 'sent', t.mode === 'auto' ? 'Sent: the GM Aid puts them on.' : 'Sent: waiting for the GM.');
      } catch (e) { reply(false, 'refused', 'Owlbear did not pass the conditions on.'); }
    }
    /* End turn on the player's own turn: passed on for their PC's token (the GM Aid checks whose turn it is). */
    async function endTurn(raw) {
      const msg = turnMessage(raw);
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!msg || !obr.broadcast) return reply(false, 'refused', 'The GM passes the turn.');
      let item;
      try { item = (await obr.items.get([msg.tokenId]))[0]; } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const key = item && OB.isToken(item) ? OB.linkOf(item) : null;
      if (!key || !key.startsWith('pc:')) return reply(false, 'refused', 'Your token isn\'t linked to your character in the GM Aid: the GM passes the turn.');
      try {
        await obr.broadcast.send(TURN_CHANNEL, Object.assign({}, msg, { key, player: (player && player.name) || '' }), 'ALL');
        remember(msg.id);
        reply(true, 'sent', 'Asking the GM Aid to pass the turn.');
      } catch (e) { reply(false, 'refused', 'Owlbear did not pass it on: the GM passes the turn.'); }
    }
    /* A change to the player's own PC, or healing and effects for allies: passed on for tokens whose GM Aid takes them. The
     * keys come off the tokens here, never from the page. raw: { id, tokenId (theirs), ... }, targets as token ids. */
    async function sendShared(raw, ally) {
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!obr.broadcast || typeof raw.tokenId !== 'string') return reply(false, 'refused', 'This Owlbear page cannot pass that on.');
      const want = ally && Array.isArray(raw.targets) ? raw.targets.filter((x) => typeof x === 'string').slice(0, 12) : [];
      let found;
      try { found = await obr.items.get([raw.tokenId].concat(want)); } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const mine = found.find((i) => i.id === raw.tokenId), pc = mine && OB.pcOf(mine);
      if (!pc || !(ally ? pc.ally : pc.sync)) return reply(false, 'refused', ally ? 'The GM is not taking healing or effects for allies.' : 'The GM is not sharing conditions and effects.');
      const can = new Map(OB.allies(found, null).map((a) => [a.id, a.key]));
      const data = Object.assign({}, raw, { player: (player && player.name) || '' }, ally ? { by: OB.linkOf(mine), targets: want.filter((id) => can.has(id)).map((id) => ({ tokenId: id, key: can.get(id) })) } : { key: OB.linkOf(mine) });
      const msg = ally ? PS.allyRequest(data) : PS.changeRequest(data);
      if (!msg) return reply(false, 'refused', ally ? 'None of them can be helped through the GM Aid now.' : 'Bad message.');
      try {
        remember(msg.id);
        await obr.broadcast.send(ally ? PS.ALLY : PS.CHANGE, msg, 'ALL');
        reply(true, 'sent', ally ? 'Sent to the GM Aid.' : '');
      } catch (e) { reply(false, 'refused', 'Owlbear did not pass it on.'); }
    }
    /* What the player's PC is doing while exploring, or the initiative they rolled: passed on when their token says the GM
     * Aid takes it. */
    async function sendDoing(raw) {
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!obr.broadcast || typeof raw.tokenId !== 'string') return reply(false, 'refused', 'This Owlbear page cannot pass that on.');
      let item;
      try { item = (await obr.items.get([raw.tokenId]))[0]; } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const at = item && OB.exploreOf(item), msg = PS.doingRequest(Object.assign({}, raw, { key: item && OB.linkOf(item), player: (player && player.name) || '' }));
      if (!at || !msg || !(msg.kind === 'init' ? at.init : at.clock)) return reply(false, 'refused', 'The GM Aid isn\'t taking that.');
      try { remember(msg.id); await obr.broadcast.send(PS.DOING, msg, 'ALL'); reply(true, 'sent', ''); } catch (e) { reply(false, 'refused', 'Owlbear did not pass it on.'); }
    }
    /* Something bought from a shop the GM has open (BUY), or a loot container's business (LOOTING): passed on for the player's own
     * PC while that shop or container is there. That gifts are in their gear is always passed on. */
    async function sendMarket(raw, loot) {
      const reply = (ok, status, message) => link && link.send({ type: 'damage-result', id: raw && String(raw.id || '').slice(0, 64), ok, status, message });
      if (!obr.broadcast || typeof raw.tokenId !== 'string') return reply(false, 'refused', 'This Owlbear page cannot pass that on.');
      let all;
      try { all = await obr.items.getAll(); } catch (e) { return reply(false, 'refused', 'The map is not open.'); }
      const item = all.find((i) => i.id === raw.tokenId), data = Object.assign({}, raw, { key: item && OB.linkOf(item), player: (player && player.name) || '' }), msg = loot ? PS.lootRequest(data) : PS.buyRequest(data);
      if (!msg) return reply(false, 'refused', 'Your token isn\'t linked to your character in the GM Aid.');
      if (!loot && !OB.shopsOf(all).some((s) => s.id === msg.shop)) return reply(false, 'refused', 'That shop has closed.');
      if (loot && msg.kind !== 'got' && !OB.lootOf(all).some((b) => b.id === msg.box)) return reply(false, 'refused', 'That container has been put away.');
      try { remember(msg.id); await obr.broadcast.send(loot ? PS.LOOTING : PS.BUY, msg, 'ALL'); reply(true, 'sent', ''); } catch (e) { reply(false, 'refused', 'Owlbear did not pass it on.'); }
    }
    function onMessage(msg) {
      // Whoever speaks is there, though the relay may have left out a page that slept for a while.
      const back = msg.type !== 'peers' && !ledgers;
      if (back) ledgers = 1;
      if (back || msg.type === 'hello') sendRoom(true);
      if (msg.type === 'hello') return;
      if (msg.type === 'hp') putHp(msg);
      else if (msg.type === 'roll') { if (roller) roller.roll(msg); else link && link.send({ type: 'rolled', id: String(msg.id || '').slice(0, 64), error: 'This Owlbear page cannot roll with Dice+.' }); }
      else if (msg.type === 'damage') sendDamage(msg);
      else if (msg.type === 'condition') sendConditions(msg);
      else if (msg.type === 'end-turn') endTurn(msg);
      else if (msg.type === 'pc-change') sendShared(msg, false);
      else if (msg.type === 'ally') sendShared(msg, true);
      else if (msg.type === 'doing') sendDoing(msg);
      else if (msg.type === 'buy') sendMarket(msg, false);
      else if (msg.type === 'looting') sendMarket(msg, true);
      else if (msg.type === 'peers') {
        const had = ledgers;
        ledgers = msg.ledger | 0;
        if (ledgers > had) sendRoom(true);      // a Bone Ledger came in: it needs the room
      }
    }

    async function loadItems() {
      try { items = (await obr.scene.isReady()) ? await obr.items.getAll() : []; } catch (e) { items = []; }
      sendRoom(false);
      if (pulse) pulse.see(items);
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
        // The GM Aid's word on what this companion passed on: passed back to the Bone Ledger.
        offs.push(obr.broadcast.on(DAMAGE_RESULT, (event) => {
          const d = event && event.data;
          if (!d || !sent.has(d.id) || !link) return;
          link.send({ type: 'damage-result', id: d.id, ok: d.ok !== false, status: ['applied', 'asked', 'dismissed', 'refused'].includes(d.status) ? d.status : 'sent', message: String(d.message || '').slice(0, 200) });
        }));
      }
      // A GM has the GM Aid bridge's own pulse on this screen.
      if (obr.local && TP && opts.pulse !== false && !(player && player.role === 'GM')) pulse = TP.createPulse({ obr, playerId: player ? player.id : '' });
      if (opts.relay) {
        link = opts.connect({ relay: opts.relay, code: opts.code, role: 'owlbear', onMessage,
          onStatus: (s) => {
            if (s.state !== 'open') ledgers = 0;   // the relay says who is there once it is back, and they get the room as it is then
            tell({ relay: s.state, ledgers: s.peers.ledger });
          } });
      }
      obr.items.onChange((list) => { items = list; soon(); if (pulse) pulse.see(list); });
      obr.scene.onReadyChange(() => { if (pulse) pulse.newScene(); loadItems(); });
      await loadItems();
    })();

    return {
      status: () => status,
      stop() {
        stopped = true; clearTimeout(timer);
        if (roller) roller.stop();
        if (pulse) pulse.stop();
        for (const off of offs) { try { if (typeof off === 'function') off(); } catch (e) { /* gone */ } }
        if (link) link.close(); link = null;
      }
    };
  }

  return { start, damageMessage, conditionMessage, turnMessage, DAMAGE_CHANNEL, DAMAGE_RESULT, CONDITION_CHANNEL, TURN_CHANNEL };
});
