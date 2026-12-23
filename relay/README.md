# Bone Ledger relay

A tiny message relay between a player's **Bone Ledger** page and the **Bone Ledger companion** extension in their
Owlbear Rodeo room. Owlbear's room pages keep other tabs from talking to their extensions directly, so both sides
connect here instead and the relay passes messages between them.

- A channel is named by a random code the companion makes (24 characters, not guessable). Only the pages holding that
  code share a channel: in practice one player's companion and their Bone Ledger tabs.
- The relay reads nothing in the messages and stores nothing. It checks their size (64 KB) and rate (60 per 10
  seconds per page), lets six pages into a channel at most, and tells each page who else is there.
- Heartbeat: each page sends the bare text `ping` every 25 seconds and the relay answers `pong`. On Cloudflare the
  answer is an auto-response, so it doesn't wake the channel or cost anything; it's never passed on and doesn't count
  against the rate. A page whose pings stop being answered makes a new connection (a phone that slept, a changed
  network). A full channel makes room by closing connections that pinged once and then went silent for 75 seconds;
  those aren't counted in "who is there" either. Pages from before the heartbeat keep working: they never ping, so
  they're never called stale, and an old relay's silence never makes a new page drop its connection.
- `rules.js` holds those rules, shared by the Cloudflare Worker (`worker.js`) and the local stand-in (`dev-server.js`).

## On this computer

```powershell
npm run relay      # ws://localhost:8771, used by pages served from localhost
```

To try the whole link without Owlbear, also run `npm run serve` and open
`http://localhost:8770/player/owlbear/dev-room.html`. That page plays an Owlbear room with a few GM Aid tokens and runs
the companion in it. Click **Open Bone Ledger** in its popover, load a character, then use the room's buttons.

## On Cloudflare (free plan)

Needs a free Cloudflare account. These are your steps: they create things on your account.

1. In `wrangler.toml`, set `ALLOWED_ORIGINS` to the site the Bone Ledger is hosted on, for example
   `"https://yourname.github.io"` (no path and no slash at the end). Keep `http://localhost:8770` after a comma if
   you also want to test locally against the deployed relay.
2. In this folder, run:
   ```powershell
   npx wrangler login
   ```
   ```powershell
   npx wrangler deploy
   ```
   It prints the Worker's address, such as `https://bone-ledger-relay.yourname.workers.dev`.
3. Put that address in `player/src/link-config.js` as `RELAY`, starting with `wss://` instead of `https://`, and
   publish the site again.

Opening the Worker's address in a browser shows "Bone Ledger relay" when it is up. A table of players stays well within
the free plan: the companion sends the room only when something a Bone Ledger reads changes, and only while a Bone
Ledger is connected.
