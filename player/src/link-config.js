/* Where the Bone Ledger's Owlbear link finds its relay (relay/README.md). On this computer (localhost) it is the local
 * stand-in, `npm run relay`. On the hosted site it is the Cloudflare Worker: put its address in RELAY below once it is
 * deployed, as wss://bone-ledger-relay.<your-account>.workers.dev (no slash at the end). Empty: the link is off there. */
(function (root) {
  const RELAY = 'wss://bone-ledger-relay.thsovine-code.workers.dev';
  const local = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  root.BL_LINK_CONFIG = { relay: local ? 'ws://localhost:8771' : RELAY };
})(typeof self !== 'undefined' ? self : this);
