/* The Bone Ledger relay's rules, shared by the Cloudflare Worker (worker.js) and the local stand-in (dev-server.js).
 *
 * The relay passes messages between a player's Owlbear companion (role "owlbear", inside the Owlbear room) and their
 * Bone Ledger page (role "ledger", in its own tab or on another device). They meet in a channel named by a code the
 * companion makes: a random string nobody else knows, so only that player's two pages share the channel. The relay
 * reads nothing in the messages and keeps nothing: it only checks their size and rate, passes each one to the other
 * pages in the channel, and tells each page who else is there ({ type: 'peers', owlbear, ledger }). */
'use strict';

const CODE_RE = /^[A-Za-z0-9_-]{20,64}$/;
const ROLES = ['owlbear', 'ledger'];
const MAX_MESSAGE = 64 * 1024;          // a room's state is a few KB; this is far more than one ever needs
const MAX_PEERS = 6;                    // one companion and a Bone Ledger or two, with room for a reload's overlap
const RATE_WINDOW_MS = 10000, RATE_MAX = 60;   // messages a page may send in each window; more are dropped

/** The channel and role a connection asks for, from its URL path and query: /link/<code>?role=<role>.
 * Returns { code, role } or { error }. */
function parseRequest(url) {
  let u;
  try { u = new URL(url, 'http://relay.invalid'); } catch (e) { return { error: 'Bad address.' }; }
  const m = /^\/link\/([^/]+)\/?$/.exec(u.pathname);
  if (!m || !CODE_RE.test(m[1])) return { error: 'No such channel.' };
  const role = u.searchParams.get('role');
  if (!ROLES.includes(role)) return { error: 'Unknown role.' };
  return { code: m[1], role };
}

/** Whether a page from this origin may connect. allowed: a comma-separated list of origins, or empty for any
 * (the code is what keeps a channel private; the list only keeps other sites from using the relay). */
function originAllowed(origin, allowed) {
  const list = String(allowed || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!list.length) return true;
  return !!origin && list.includes(origin);
}

/** Counts a message against its sender's rate: { ok, rate } with the rate to keep. */
function countMessage(rate, now) {
  const r = rate && now - rate.start < RATE_WINDOW_MS ? { start: rate.start, n: rate.n + 1 } : { start: now, n: 1 };
  return { ok: r.n <= RATE_MAX, rate: r };
}

/** Whether a message may be passed on: text, not too big. */
function messageOk(data) {
  if (typeof data !== 'string') return false;
  return data.length <= MAX_MESSAGE;
}

/** The message telling every page in a channel who is there. roles: the roles of the pages connected. */
function peersMessage(roles) {
  return JSON.stringify({ type: 'peers', owlbear: roles.filter((r) => r === 'owlbear').length, ledger: roles.filter((r) => r === 'ledger').length });
}

module.exports = { CODE_RE, ROLES, MAX_MESSAGE, MAX_PEERS, RATE_WINDOW_MS, RATE_MAX, parseRequest, originAllowed, countMessage, messageOk, peersMessage };
