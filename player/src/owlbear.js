/* Bone Ledger and Owlbear Rodeo: what the player app reads off the tokens in an Owlbear room, and what it writes back.
 * No Owlbear calls here (the companion extension does the talking), so the rules can be tested in Node.
 *
 * The PF2e GM Aid's Owlbear bridge links tokens to its creatures and PCs and keeps on each linked token:
 *   - Stat Bubbles for D&D: { health, 'max health', 'temporary health', 'armor class', hide };
 *   - com.pf2e-gm-aid/link: { key: 'c:<uid>' for a creature, 'pc:<id>' for a PC };
 *   - com.pf2e-gm-aid/target (creatures only): { v, stance, ac, fortitude, reflex, will, perception, conditions, damage }
 *     as the GM Aid works them out, conditions and effects in (conditions: [{ key, value }], which can carry
 *     { key: 'dying', value: n } and, once the creature is dead, { key: 'dead', value: null }: a dead one is listed but
 *     can't be picked); saves and Perception only when the GM shares them; damage
 *     'ask' or 'auto' when the GM takes damage from Bone Ledgers.
 *   - com.pf2e-gm-aid/turn (PCs only, bridge 18): { v, round, next }: the live encounter's round, so the Bone Ledger counts
 *     rounds as the GM Aid does. Gone outside a live encounter. Just { v, hidden: true } for a creature the GM hides,
 *     and { v, off: true } for one not in a live encounter (the fight is over, or not begun).
 *   - com.pf2e-gm-aid/pc (PCs only, bridge 19): their conditions, effects and raised shield, and whether healing and
 *     effects from allies are taken for them (shared/src/pc-sync.js).
 * A player's change to their own token's health in Owlbear reaches the GM Aid (its "Take HP changes made in Owlbear"). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../shared/src/pc-sync'));
  else root.BLOwlbear = factory(root.PF2EPcSync);
})(typeof self !== 'undefined' ? self : this, function (PS) {
  const BUBBLES = 'com.owlbear-rodeo-bubbles-extension/metadata';
  const LINK = 'com.pf2e-gm-aid/link';
  const TARGET = 'com.pf2e-gm-aid/target';
  const INIT = 'rodeo.owlbear.initiative-tracker/metadata';   // Owlbear's Initiative Tracker: { count, active }
  const TURN = 'com.pf2e-gm-aid/turn';                          // the GM Aid's, on PC tokens: { v, round, next }
  const KEY_RE = /^(c|pc):[\w-]{1,64}$/;
  const COND_KEY_RE = /^[a-z][a-z-]{0,39}$/;
  const STANCE_ORDER = { enemy: 0, neutral: 1, ally: 2 };

  const isToken = (item) => !!item && item.type === 'IMAGE' && (item.layer === 'CHARACTER' || item.layer === 'MOUNT');
  const metaOf = (item) => (item && item.metadata && typeof item.metadata === 'object' ? item.metadata : {});
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  function linkOf(item) {
    const l = metaOf(item)[LINK];
    return l && typeof l.key === 'string' && KEY_RE.test(l.key) ? l.key : null;
  }
  function bubblesOf(item) {
    const b = metaOf(item)[BUBBLES];
    return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  }
  const nameKey = (s) => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');

  /**
   * The GM Aid's creatures on the map, as Bone Ledger targets: [{ id: 'live:<token id>', live: true, tokenId, name,
   * stance, ac, fortitude, reflex, will, perception, hp, maxHp, gmConditions, dead }]. Their numbers are final (the GM Aid
   * counted their conditions), so the engine adds only conditions the player put on that the GM has not.
   * Left out: tokens the players can't see, creatures the GM hides, and anything not linked to a GM Aid creature.
   * HP is null when the GM hides that token's bubbles. Enemies first, then neutrals and allies, each by name; the dead
   * after all of them.
   */
  function liveTargets(items) {
    const out = [];
    for (const item of items || []) {
      if (!isToken(item) || item.visible === false) continue;
      const key = linkOf(item);
      if (!key || !key.startsWith('c:')) continue;
      // Only a creature of the GM Aid's live encounter is a target: one with no target data (an older GM Aid, or a token
      // the bridge no longer looks after) or with off is left out, so a finished fight's creatures stop being "live".
      const t = metaOf(item)[TARGET];
      if (!t || typeof t !== 'object' || t.hidden === true || t.off === true) continue;
      const tg = t;
      const b = bubblesOf(item);
      const hidden = b.hide === true;
      const ac = num(tg.ac) !== null ? num(tg.ac) : num(b['armor class']);
      out.push({
        id: 'live:' + item.id, live: true, tokenId: item.id, key,
        name: String(item.name || 'Creature').slice(0, 60),
        stance: ['enemy', 'neutral', 'ally'].includes(tg.stance) ? tg.stance : 'enemy',
        ac, fortitude: num(tg.fortitude), reflex: num(tg.reflex), will: num(tg.will), perception: num(tg.perception),
        hp: hidden ? null : num(b.health), maxHp: hidden ? null : num(b['max health']),
        // known: whether the GM has revealed its numbers (a GM Aid from before reveals sends none: known)
        known: tg.known !== false,
        damage: ['ask', 'auto'].includes(tg.damage) ? tg.damage : null,
        condSend: ['ask', 'auto'].includes(tg.condSend) ? tg.condSend : null,
        ally: ['ask', 'auto'].includes(tg.ally) ? tg.ally : null, given: PS.records(tg.given || []),
        gmConditions: (Array.isArray(tg.conditions) ? tg.conditions : []).filter((c) => c && COND_KEY_RE.test(String(c.key))).slice(0, 20)
          .map((c) => ({ key: c.key, value: num(c.value) }))
      });
      const lt = out[out.length - 1];
      // dead: the GM Aid's word (0 HP, Dead put on by hand, or dying 4). It stays on the list, greyed, but can't be
      // picked, so nothing is rolled at it or sent to it. Dying alone is still a target.
      lt.dead = lt.gmConditions.some((c) => c.key === 'dead');
    }
    return out.sort((a, b) => (a.dead ? 1 : 0) - (b.dead ? 1 : 0) || STANCE_ORDER[a.stance] - STANCE_ORDER[b.stance] || a.name.localeCompare(b.name));
  }

  /** Whether the GM takes damage from Bone Ledgers for this token: { key, mode: 'ask' | 'auto' }, or null. */
  function damageTarget(item) {
    if (!isToken(item)) return null;
    const key = linkOf(item), t = metaOf(item)[TARGET];
    if (!key || !key.startsWith('c:') || !t || t.hidden === true || t.off === true || !['ask', 'auto'].includes(t.damage)) return null;
    return { key, mode: t.damage };
  }
  /** Whether the GM takes conditions from Bone Ledgers for this token: { key, mode: 'ask' | 'auto' }, or null. */
  function conditionTarget(item) {
    if (!isToken(item)) return null;
    const key = linkOf(item), t = metaOf(item)[TARGET];
    if (!key || !key.startsWith('c:') || !t || t.hidden === true || t.off === true || !['ask', 'auto'].includes(t.condSend)) return null;
    return { key, mode: t.condSend };
  }

  /**
   * The tracker's targets with the live ones replaced by the room's: targets typed in by hand stay as they are. A live
   * target keeps the conditions the player put on it, except ones the GM has now put on too (the GM's count then).
   * One that left the map goes, and if it was picked nothing is; so too when the picked one has died. Returns a new tracker.
   */
  function mergeLive(tracker, live) {
    const tr = JSON.parse(JSON.stringify(tracker));
    const before = new Map((tr.targets || []).filter((t) => t.live).map((t) => [t.id, t]));
    const fresh = (live || []).map((t) => {
      const was = before.get(t.id);
      const gm = new Set(t.gmConditions.map((c) => c.key));
      return Object.assign({}, t, { conditions: was ? (was.conditions || []).filter((c) => !gm.has(c.key)) : [] });
    });
    tr.targets = (tr.targets || []).filter((t) => !t.live).concat(fresh);
    if (tr.targetId && !tr.targets.some((t) => t.id === tr.targetId && !t.dead)) tr.targetId = null;
    return tr;
  }

  /**
   * The player's own token: one the GM Aid links to a PC, named like the character (the token's name, or the GM Aid
   * nickname form "Val" for "Valeros" is not known here, so a first-name match counts too). A token the player owns
   * (created, or given by the GM with Owner Only) wins over one they don't. pickedId: a token picked by hand.
   * Returns the token or null.
   */
  function myToken(items, character, playerId, pickedId) {
    const tokens = (items || []).filter(isToken);
    if (pickedId) { const t = tokens.find((x) => x.id === pickedId); if (t) return t; }
    const full = nameKey(character && character.name), first = full.split(' ')[0];
    if (!full) return null;
    const pcs = tokens.filter((t) => { const k = linkOf(t); return k && k.startsWith('pc:'); });
    const score = (t) => {
      const n = nameKey(t.name);
      const name = n === full ? 3 : n === first || n.split(' ')[0] === first ? 1 : 0;
      return name ? name + (playerId && t.createdUserId === playerId ? 4 : 0) : 0;
    };
    let best = null, bestScore = 0;
    for (const t of pcs) { const s = score(t); if (s > bestScore) { best = t; bestScore = s; } }
    return best;
  }

  /** HP as the token holds it: { current, temp, max } (null where it has none). */
  function tokenHp(item) {
    const b = bubblesOf(item);
    return { current: num(b.health), temp: num(b['temporary health']) || 0, max: num(b['max health']) };
  }

  /** The update that puts the player's HP on their token: { id, type, metadata }, or null when it already holds it.
   * Only health and temporary health: max HP stays the GM Aid's. */
  function hpUpdate(item, hp) {
    if (!item || !hp || !Number.isFinite(hp.current)) return null;
    const b = bubblesOf(item);
    const temp = Number.isFinite(hp.temp) ? Math.max(0, Math.round(hp.temp)) : 0;
    const current = Math.max(0, Math.round(hp.current));
    if (b.health === current && (num(b['temporary health']) || 0) === temp) return null;
    const metadata = Object.assign({}, metaOf(item), { [BUBBLES]: Object.assign({}, b, { health: current, 'temporary health': temp }) });
    return { id: item.id, type: item.type, metadata };
  }

  /**
   * What the companion sends the Bone Ledger of the room: the tokens the GM Aid links, with just the fields and
   * metadata read here. Creature tokens the players can't see are left out, so nothing hidden leaves the room; PC
   * tokens always go (the player's own may be hidden for a moment). At most 100.
   */
  function roomTokens(items) {
    const out = [];
    for (const item of items || []) {
      if (!isToken(item)) continue;
      const key = linkOf(item), m = metaOf(item), init = initOf(item);
      // Linked tokens, and any other token in the Initiative Tracker (the turn order needs every one players see).
      if (!key && !init) continue;
      if (item.visible === false && !(key || '').startsWith('pc:')) continue;
      const metadata = {};
      if (key) metadata[LINK] = m[LINK];
      if (key && m[BUBBLES]) metadata[BUBBLES] = m[BUBBLES];
      if (key && m[TARGET]) metadata[TARGET] = m[TARGET];
      if (key && m[TURN]) metadata[TURN] = m[TURN];
      if (key && m[PS.PC]) metadata[PS.PC] = m[PS.PC];
      if (key && m[PS.EXPLORE]) metadata[PS.EXPLORE] = m[PS.EXPLORE];
      for (const k of [PS.SHOP, PS.LOOT, PS.GIFTS]) if (key && m[k]) metadata[k] = m[k];
      if (init) metadata[INIT] = init;
      out.push({ id: item.id, type: item.type, layer: item.layer, name: String(item.name || '').slice(0, 60), visible: item.visible !== false, createdUserId: item.createdUserId || null, metadata });
      if (out.length >= 100) break;
    }
    return out;
  }

  /** What the GM Aid says of a PC (PS.pcState), or null: not a PC's token, or a GM Aid from before. */
  function pcOf(item) { return isToken(item) && (linkOf(item) || '').startsWith('pc:') ? PS.pcState(metaOf(item)[PS.PC]) : null; }
  /** The GM's party clock, off a PC's token (PS.exploreState), or null: none, or a GM Aid from before. */
  function exploreOf(item) { return isToken(item) && (linkOf(item) || '').startsWith('pc:') ? PS.exploreState(metaOf(item)[PS.EXPLORE]) : null; }
  /** The first PC's token that has it, read: what the GM shows everybody is on one PC's token, whoever's that is. */
  function onPcs(items, read) {
    for (const i of items || []) { const s = isToken(i) && (linkOf(i) || '').startsWith('pc:') ? read(metaOf(i)) : null; if (s) return s; }
    return null;
  }
  /** The shops the GM has open: [{ id, name, items }] (PS.shopsState). A GM Aid from before bridge 28 has one at most. */
  function shopsOf(items) { const s = onPcs(items, (m) => PS.shopsState(m[PS.SHOP])); return s ? [{ id: s.id, name: s.name, items: s.items }].concat(s.more || []) : []; }
  /** The loot containers on show: [{ id, name, each, slots, finds, rolled }] (PS.lootState). */
  function lootOf(items) { return (onPcs(items, (m) => PS.lootState(m[PS.LOOT])) || { boxes: [] }).boxes; }
  /** What the GM Aid has for this PC's gear (PS.giftsState), off their own token: [{ id, from, name, level, cp, page }]. */
  function giftsOf(item) { return ((isToken(item) && (linkOf(item) || '').startsWith('pc:') && PS.giftsState(metaOf(item)[PS.GIFTS])) || { items: [] }).items; }
  /** Those who can be healed or given an effect through the GM Aid: the PCs but yours, then the living creatures on your side in a
   * live encounter. [{ id (token), key, name, pc, hp, maxHp, mode: 'ask' | 'auto', conditions, effects (records) }]. */
  function allies(items, myId) {
    const out = [];
    for (const item of items || []) {
      const pc = item.id !== myId && pcOf(item);
      if (!pc || !pc.ally) continue;
      const hp = tokenHp(item);
      out.push({ id: item.id, key: linkOf(item), name: String(item.name || 'Ally').slice(0, 60), pc: true, hp: hp.current, maxHp: hp.max, mode: pc.ally, conditions: pc.conditions || [], effects: pc.effects || [] });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out.concat(liveTargets(items).filter((t) => t.stance === 'ally' && t.ally && !t.dead)
      .map((t) => ({ id: t.tokenId, key: t.key, name: t.name, pc: false, hp: t.hp, maxHp: t.maxHp, mode: t.ally, conditions: t.gmConditions, effects: t.given })));
  }

  /** The GM Aid's round on a PC's token (a whole number from 1), or null: no live encounter, or an older GM Aid. */
  function roundOf(item) {
    const t = metaOf(item)[TURN];
    const r = t && typeof t === 'object' ? t.round : null;
    return Number.isInteger(r) && r >= 1 && r <= 9999 ? r : null;
  }

  /** A token's place in Owlbear's Initiative Tracker: { count, active }, or null when it isn't in it. */
  function initOf(item) {
    const i = metaOf(item)[INIT];
    if (!i || typeof i !== 'object') return null;
    return { count: String(i.count === undefined || i.count === null ? '' : i.count).slice(0, 12), active: i.active === true };
  }

  /**
   * The turn order: the visible tokens in Owlbear's Initiative Tracker, highest count first. The tracker sorts by the number
   * alone, so equal ones go as the GM Aid runs them: enemies, then PCs, then everyone else (allies, neutrals and the GM's
   * unlinked tokens), each by name with "Goblin 2" before "Goblin 10". [{ id, name, count, active, enemy }].
   */
  function turnOrder(tokens) {
    const list = [];
    for (const t of tokens || []) {
      const i = initOf(t);
      if (!i || t.visible === false) continue;
      const n = parseFloat(i.count);
      // enemy: a creature of the GM Aid's encounter that it marks as an enemy (unlinked tokens are nobody's guess)
      const key = linkOf(t) || '', tg = metaOf(t)[TARGET];
      const enemy = key.startsWith('c:') && !!tg && typeof tg === 'object' && tg.off !== true && (tg.stance || 'enemy') === 'enemy';
      list.push({ id: t.id, name: String(t.name || ''), count: Number.isFinite(n) ? n : -Infinity, active: i.active, enemy, side: enemy ? 0 : key.startsWith('pc:') ? 1 : 2 });
    }
    // (Two with no number are both -Infinity, and those can't be taken from each other.)
    list.sort((a, b) => (a.count === b.count ? 0 : b.count - a.count) || a.side - b.side || a.name.localeCompare(b.name, undefined, { numeric: true }));
    return list.map(({ side, ...e }) => e);
  }

  /**
   * Where the player's token stands in the turn order: { state, current, next, order } where state is 'mine' (their
   * token is the active one), 'next' (it comes straight after the active one, round the end of the order too), 'other'
   * (someone else's turn), or null (no turn running, or the token isn't in the order). current: the active entry.
   * enemy: the active one is a GM Aid creature marked as an enemy.
   * The GM Aid says on a PC's token whether its turn comes next (bridge 22): that is taken over the order worked out here,
   * which can't know who goes first of two PCs on the same number, or that the dead are skipped.
   */
  function turnInfo(tokens, myId) {
    const order = turnOrder(tokens);
    const at = order.findIndex((e) => e.active);
    const mine = myId ? order.findIndex((e) => e.id === myId) : -1;
    if (at < 0 || mine < 0) return { state: null, current: at < 0 ? null : order[at], next: null, order, enemy: false };
    const next = order[(at + 1) % order.length];
    const told = metaOf(tokens.find((t) => t.id === myId))[TURN], known = !!told && typeof told === 'object' && typeof told.next === 'boolean';
    const state = at === mine ? 'mine' : (known ? told.next : next.id === myId) ? 'next' : 'other';
    return { state, current: order[at], next, order, enemy: !!order[at].enemy };
  }

  /** Whether a roll goes to Dice+ in Owlbear, with "rolls on my turn only" (turnOnly) on: always outside Owlbear's turn
   * order (state null), on your own turn, and for what happens on the others' turns anyway (offTurnOk: reactions, saves,
   * Perception, flat checks). The rest is rolled in the Bone Ledger, off the table. */
  function rollsToTable(state, turnOnly, offTurnOk) { return !turnOnly || !state || state === 'mine' || !!offTurnOk; }

  /** Whether the companion may put HP on this token for the Bone Ledger: only a token the GM Aid links to a PC. */
  const hpWritable = (item) => isToken(item) && (linkOf(item) || '').startsWith('pc:');

  return { BUBBLES, LINK, TARGET, INIT, TURN, PC: PS.PC, pcOf, exploreOf, shopsOf, lootOf, giftsOf, allies, roundOf, initOf, turnOrder, turnInfo, isToken, linkOf, bubblesOf, liveTargets, damageTarget, conditionTarget, mergeLive, myToken, tokenHp, hpUpdate, roomTokens, hpWritable, rollsToTable };
});
