/* The Bone Ledger companion's two Owlbear pages. background.html (loaded for the whole time the room is open) runs the
 * companion (companion-core.js); popover.html (the extension's button) shows how the link stands and the link that
 * opens the Bone Ledger. The two talk over a BroadcastChannel: they share an origin inside the Owlbear tab.
 * The channel code is kept in this browser for each room, so the same Bone Ledger link works every session. */
import { createOwlbear } from './obr-client.js?v=a0c40369';

const OB = window.BLOwlbear, LK = window.BLLink, CORE = window.BLCompanion;
const RELAY = (window.BL_LINK_CONFIG && window.BL_LINK_CONFIG.relay) || '';
// On this computer the stand-in room (dev-room.html, same origin) may play Owlbear too.
const local = /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
const trusted = local ? ['https://www.owlbear.rodeo', 'https://owlbear.rodeo', window.location.origin] : undefined;
const obr = createOwlbear(trusted);
const mode = document.body.dataset.mode;
const LEDGER_URL = new URL('../', window.location.href).href;
const CHANNEL = 'bone-ledger-companion:' + obr.roomId;
const KEY = 'bone-ledger.companion.code:' + obr.roomId;

function storedCode(fresh) {
  let code = null;
  try { code = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  if (fresh || !LK.CODE_RE.test(code || '')) {
    code = LK.newCode();
    try { localStorage.setItem(KEY, code); } catch (e) { /* kept for this session only */ }
  }
  return code;
}

if (mode === 'background') {
  const bc = new BroadcastChannel(CHANNEL);
  let code = storedCode(false), companion = null, status = {};
  const post = () => bc.postMessage({ type: 'status', status, code, link: LK.ledgerLink(LEDGER_URL, code), relay: !!RELAY });
  const still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const run = () => {
    companion = CORE.start({ obr, pulse: !still, relay: RELAY, code, connect: LK.connect, onStatus: (s) => { status = s; post(); } });
  };
  bc.onmessage = (ev) => {
    const m = ev.data || {};
    if (m.type === 'status?') post();
    if (m.type === 'new-code') {
      // A new link: the old one stops working (for a link shared by mistake).
      if (companion) companion.stop();
      code = storedCode(true);
      run();
      post();
    }
  };
  obr.onReady(run);
}

if (mode === 'popover') {
  const $ = (id) => document.getElementById(id);
  const bc = new BroadcastChannel(CHANNEL);
  let link = '';
  const RELAY_TEXT = { open: 'Relay: connected', connecting: 'Relay: connecting...', closed: 'Relay: not reachable, trying again', off: 'Relay: not set up on this site' };
  function show(m) {
    link = m.link;
    $('link').value = link;
    if (link) { $('open').href = link; $('open').removeAttribute('aria-disabled'); }
    else { $('open').removeAttribute('href'); $('open').setAttribute('aria-disabled', 'true'); }
    const s = m.status || {};
    $('relay').textContent = m.relay ? (RELAY_TEXT[s.relay] || RELAY_TEXT.connecting) : RELAY_TEXT.off;
    $('relay').className = s.relay === 'open' ? 'ok' : 'warn';
    $('ledger').textContent = s.ledgers ? 'Bone Ledger: linked' + (s.ledgers > 1 ? ' (' + s.ledgers + ' windows)' : '') : 'Bone Ledger: not open yet';
    $('ledger').className = s.ledgers ? 'ok' : 'muted';
    $('tokens').textContent = s.tokens ? s.tokens + ' linked token' + (s.tokens === 1 ? '' : 's') + ' on the map' : 'No GM Aid tokens on the map yet';
    $('error').textContent = s.error || '';
  }
  bc.onmessage = (ev) => { if (ev.data && ev.data.type === 'status') show(ev.data); };
  bc.postMessage({ type: 'status?' });
  // No answer: the background page isn't running (the extension was only just added). The stored code still shows.
  setTimeout(() => { if (!link) { const code = storedCode(false); show({ link: LK.ledgerLink(LEDGER_URL, code), status: { relay: 'connecting' }, relay: !!RELAY }); } }, 800);

  $('copy').addEventListener('click', async () => {
    const box = $('link');
    box.focus(); box.select();
    let ok = false;
    try { await navigator.clipboard.writeText(link); ok = true; } catch (e) { try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } }
    $('copied').textContent = ok ? 'Copied.' : 'Selected: press Ctrl+C (Cmd+C) to copy.';
  });
  $('new').addEventListener('click', () => {
    if (!confirm('Make a new link? The Bone Ledger pages linked now stop getting updates until you open them from the new link.')) return;
    link = '';
    bc.postMessage({ type: 'new-code' });
  });
}
