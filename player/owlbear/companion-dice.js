/* Rolling the Bone Ledger's damage with Dice+ in the player's own Owlbear tab, so the table sees the player's dice. The
 * Bone Ledger works out which dice a roll needs (shared/src/remote-dice.js) and sends plain notation through the relay;
 * this asks Dice+ for it and sends back only the dice, which the Bone Ledger checks before using.
 * The Dice+ protocol is the GM Aid bridge's (obr-bridge/dice-plus.js): a request on the room's broadcast channel
 * "dice-plus/roll-request" naming the player who rolls, answered on "<source>/roll-result" (or "<source>/roll-error").
 * Every player's companion uses the same source, and broadcasts reach the whole room, so an answer only counts when it
 * comes from this tab's own connection and names a roll this companion asked for.
 * Here without the Owlbear calls (given as obr), so it can be tested in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLCompanionDice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const SOURCE = 'bone-ledger';
  const CHANNEL = { ready: 'dice-plus/isReady', roll: 'dice-plus/roll-request', result: SOURCE + '/roll-result', error: SOURCE + '/roll-error' };
  const NOTATION_RE = /^\d{1,3}d\d{1,4}(\+\d{1,3}d\d{1,4}){0,9}([+-]\d{1,4})?$/;
  const ID_RE = /^[\w-]{1,64}$/;
  // Who sees the roll, as Dice+ names it: the room, the GM and the player ('dm'), or the player alone. Not 'gm_only',
  // which Dice+ rolls on the GM's screen: its answer would not come from this tab.
  const TARGETS = ['everyone', 'dm', 'self'];
  const WAIT_MS = 30000, RETRY_MS = 700, READY_MS = 4000, READY_PING_MS = 1500, READY_KEEP_MS = 60000, MAX_QUEUE = 20;

  /** The Dice+ request for a Bone Ledger message { id, notation, rollAs, target }, or null when the message is not right. */
  function request(msg, player, rollId, now) {
    if (!msg || !ID_RE.test(String(msg.id)) || !NOTATION_RE.test(String(msg.notation))) return null;
    const rollAs = String(msg.rollAs || '').replace(/[\u0000-\u001f]/g, '').slice(0, 40).trim();
    const out = { rollId, playerId: player.id, playerName: player.name, rollTarget: TARGETS.includes(msg.target) ? msg.target : 'everyone', diceNotation: msg.notation, showResults: true, timestamp: now, source: SOURCE };
    if (rollAs) out.rollAs = rollAs;
    return out;
  }

  /** The dice in a roll-result as [[sides, value], ...], or { error }; null when it is for another roll. */
  function readResult(data, rollId) {
    if (!data || typeof data !== 'object' || data.rollId !== rollId) return null;
    const r = data.result;
    if (!r || typeof r !== 'object' || !Array.isArray(r.groups)) return { error: 'Dice+ sent a result the app cannot read.' };
    const dice = [];
    for (const g of r.groups) {
      const m = g && typeof g.diceType === 'string' ? /^d(\d{1,4})$/.exec(g.diceType) : null;
      if (!m || g.isCondensed || g.isNegative || !Array.isArray(g.dice)) return { error: 'Dice+ sent a result the app cannot read.' };
      const sides = parseInt(m[1], 10);
      for (const d of g.dice) {
        if (!d || d.kept === false) continue;
        if (!Number.isInteger(d.value) || d.value < 1 || d.value > sides) return { error: 'Dice+ sent a die the app cannot read.' };
        dice.push([sides, d.value]);
        if (dice.length > 100) return { error: 'Dice+ sent too many dice.' };
      }
    }
    return { dice };
  }
  const isBusy = (data) => !!data && typeof data.error === 'string' && /roll(ing)? in progress|already rolling|busy/i.test(data.error);

  /**
   * Starts listening for Dice+ answers. opts: { obr (with broadcast.send/on and player.getId/getName/getConnectionId),
   * reply(msg) (to the Bone Ledger: { type: 'rolled', id, dice | error } or { type: 'rolling', id }), uuid(), now() }.
   * Returns { roll(msg), stop() }. Dice+ takes one roll at a time and refuses another while dice tumble, so rolls go
   * one after another and a refused one is asked again until Dice+ is free.
   */
  function createRoller(opts) {
    const obr = opts.obr, reply = opts.reply;
    const uuid = opts.uuid || (() => crypto.randomUUID());
    const now = opts.now || (() => Date.now());
    const hidden = opts.hidden || (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
    let me = null, readyAt = 0, readyAsk = null, busy = null, stopped = false, everReady = false;
    const queue = [], rolls = new Map(), offs = [];

    const setup = (async () => {
      me = { id: await obr.player.getId(), name: await obr.player.getName(), connectionId: await obr.player.getConnectionId() };
      const mine = (event) => !!(event && me.connectionId && event.connectionId === me.connectionId);
      offs.push(obr.broadcast.on(CHANNEL.result, (event) => {
        const d = event && event.data;
        if (!d || !rolls.has(d.rollId) || !mine(event)) return;
        const r = readResult(d, d.rollId);
        if (r) finish(d.rollId, r);
      }));
      offs.push(obr.broadcast.on(CHANNEL.error, (event) => {
        const d = event && event.data;
        if (!d || !rolls.has(d.rollId) || !mine(event) || d.warning) return;
        if (isBusy(d)) retry(d.rollId);
        else finish(d.rollId, { error: 'Dice+: ' + String(d.error || 'the roll failed').slice(0, 200) });
      }));
      offs.push(obr.broadcast.on(CHANNEL.ready, (event) => {
        const d = event && event.data;
        if (d && d.ready === true && readyAsk && d.requestId === readyAsk.requestId && mine(event)) readyAsk.resolve(true);
      }));
    })();

    /* Whether Dice+ is in this tab: asked (twice, in case the first is missed) and kept for a minute. Once it has
     * answered, a later silence (Dice+ busy, the tab in the background) isn't taken as Dice+ gone: the roll is asked
     * for anyway, and its own wait covers it. */
    function ready() {
      if (now() - readyAt < READY_KEEP_MS) return Promise.resolve(true);
      if (readyAsk) return readyAsk.promise;
      const ask = { requestId: uuid() };
      const ping = () => obr.broadcast.send(CHANNEL.ready, { requestId: ask.requestId, timestamp: now() }, 'ALL').catch(() => {});
      ask.promise = new Promise((resolve) => {
        const again = setTimeout(ping, READY_PING_MS);
        const timer = setTimeout(() => { clearTimeout(again); readyAsk = null; resolve(everReady); }, READY_MS);
        ask.resolve = () => { clearTimeout(timer); clearTimeout(again); readyAsk = null; readyAt = now(); everReady = true; resolve(true); };
      });
      readyAsk = ask;
      ping();
      return ask.promise;
    }
    function send(req) {
      obr.broadcast.send(CHANNEL.roll, Object.assign({}, req, { timestamp: now() }), 'ALL').catch(() => finish(req.rollId, { error: 'Owlbear did not pass the roll on.' }));
    }
    function retry(rollId) {
      const w = rolls.get(rollId);
      if (!w) return;
      clearTimeout(w.retry);
      w.retry = setTimeout(() => { if (rolls.has(rollId)) send(w.req); }, RETRY_MS);
    }
    function finish(rollId, out) {
      const w = rolls.get(rollId);
      if (!w) return;
      rolls.delete(rollId);
      clearTimeout(w.timer);
      clearTimeout(w.retry);
      reply(Object.assign({ type: 'rolled', id: w.id }, out.error ? { error: out.error } : { dice: out.dice }));
      if (busy === rollId) { busy = null; setTimeout(pump, 150); }
    }
    function pump() {
      if (stopped || busy || !queue.length) return;
      const next = queue.shift();
      busy = next.req.rollId;
      const w = { id: next.id, req: next.req, hidden: hidden() };
      w.timer = setTimeout(() => finish(next.req.rollId, { error: 'Dice+ did not answer the roll in time' + (w.hidden || hidden() ? ' (your Owlbear tab was in the background: Dice+ may wait until you look at it).' : '.') }), WAIT_MS);
      rolls.set(busy, w);
      reply({ type: 'rolling', id: next.id });
      send(next.req);
    }

    async function roll(msg) {
      const id = String((msg && msg.id) || '').slice(0, 64);
      const fail = (error) => reply({ type: 'rolled', id, error });
      try { await setup; } catch (e) { return fail('The companion could not read who you are in Owlbear.'); }
      if (!(await ready())) return fail('Dice+ is not running in your Owlbear tab.');
      const req = request(msg, me, uuid(), now());
      if (!req) return fail('That roll is not one the companion sends.');
      if (queue.length >= MAX_QUEUE) return fail('Too many rolls are waiting for Dice+.');
      queue.push({ id, req });
      if (busy) reply({ type: 'rolling', id, queued: true });
      pump();
    }

    return {
      roll,
      stop() { stopped = true; for (const off of offs) { try { if (typeof off === 'function') off(); } catch (e) { /* gone */ } } for (const w of rolls.values()) { clearTimeout(w.timer); clearTimeout(w.retry); } rolls.clear(); }
    };
  }

  return { SOURCE, CHANNEL, TARGETS, request, readResult, isBusy, createRoller };
});
