# Putting the Bone Ledger online

Three parts, in this order: the site on GitHub Pages, the relay on Cloudflare, then Owlbear.
In the addresses below, replace `USERNAME` with your GitHub user name and `REPO` with the repository's name.

## 1. GitHub Pages: the site

1. Open your repository on github.com.
2. **Check it is public.** Free GitHub Pages needs a public repository: *Settings*, *General*, at the bottom
   *Danger Zone*, *Change visibility*.
3. **Check where the files are.** The repository's front page should list `player`, `shared`, `relay`, `README.md`
   and so on directly. If they sit inside a folder of their own (`PF2e Toolkit/player/...`), the addresses below get
   that folder in them too; it is simpler to have them at the top.
4. **Take out `shared/test`.** `shared/test/fixtures` holds real characters' Pathbuilder exports, and a public
   repository shows them to anyone. Open the `shared/test` folder, click the **...** menu at the top right of the file
   list, **Delete directory**, then **Commit changes**. (The site doesn't need the tests.)
5. **Turn Pages on:** *Settings*, *Pages* (left side). Under *Build and deployment*: Source **Deploy from a branch**,
   Branch **main** and **/ (root)**, then **Save**.
6. Wait a minute or two and reload that page. It says **Your site is live at** `https://USERNAME.github.io/REPO/`.
7. Check two addresses in your browser:
   - `https://USERNAME.github.io/REPO/player/`: the Bone Ledger. It works on its own already; only the Owlbear link
     waits for the relay.
   - `https://USERNAME.github.io/REPO/player/owlbear/manifest.json`: a short block of text starting `{ "name": "Bone
     Ledger"`. This is the address Owlbear will need.

GitHub Pages addresses are case-sensitive: `REPO` must match the repository name exactly (this one is
`https://thsovine-code.github.io/PF2e-Toolkit/`).

`player/owlbear/manifest.json` names its files as whole paths that start with the repository's folder,
`/PF2e-Toolkit/player/owlbear/...`: Owlbear puts them straight after the site's address, so a plain `popover.html`
would not work. If the repository is ever renamed, or the site moves (Cloudflare Pages puts it at the root, so the
paths become `/player/owlbear/...`), change those four paths to match.

## 2. Cloudflare: the relay

Needs Node.js (you have it) and your Cloudflare account. Wrangler is Cloudflare's own tool for this; `npx`
downloads it the first time.

1. In `relay/wrangler.toml`, change the `ALLOWED_ORIGINS` line to your site's address *without* the repository
   part, plus the local one for testing:
   ```toml
   ALLOWED_ORIGINS = "https://USERNAME.github.io,http://localhost:8770"
   ```
   (all lowercase, no slash at the end).
2. Open PowerShell in the relay folder:
   ```powershell
   cd "E:\Games\RPGs\Pathfinder\Custom Tools\PF2e Toolkit\relay"
   ```
3. Sign Wrangler in to Cloudflare:
   ```powershell
   npx wrangler login
   ```
   If it asks to install `wrangler`, answer `y`. A browser page from Cloudflare opens: sign in and click **Allow**.
   Back in PowerShell it says you are logged in.
4. Deploy:
   ```powershell
   npx wrangler deploy
   ```
   The first time, it may ask you to register a **workers.dev subdomain**: pick a name (letters, numbers, dashes).
   It finishes with an address like `https://bone-ledger-relay.YOURNAME.workers.dev`. Keep it.
5. Open that address in a browser: it shows **Bone Ledger relay**.
6. Put the relay's address in `player/src/link-config.js`, starting `wss://` instead of `https://`:
   ```js
   const RELAY = 'wss://bone-ledger-relay.YOURNAME.workers.dev';
   ```
7. Upload that changed file to GitHub: open the `player/src` folder in the repository, **Add file**, **Upload files**,
   drop `link-config.js` in, **Commit changes**. GitHub Pages updates itself within a minute or two.

The relay only needs deploying again if `relay/` itself changes, or to change `ALLOWED_ORIGINS`.

## 3. Owlbear Rodeo

1. **The GM adds the extension:** in Owlbear, the profile page, **Extensions**, **Add Extension** (the + button), and
   paste `https://USERNAME.github.io/REPO/player/owlbear/manifest.json`.
2. **In the room:** the extensions menu (puzzle-piece icon), turn on **Bone Ledger**, along with **Stat Bubbles for
   D&D** and **Initiative Tracker**, and the GM Aid's bridge (below).
3. **Each player:** the Bone Ledger icon at the top left of the room, **Open Bone Ledger**. Their Bone Ledger opens in
   a new tab, linked. (If nothing opens, **Copy** the link and paste it in a new tab.)
4. In the GM Aid, keep **Take HP changes made in Owlbear** on, and make sure players can change their own tokens.

Try it on your own first: the room as GM in one browser, and as a player in another browser (or a private window).

**If Owlbear keeps an old copy.** Owlbear and the browser keep the manifest they first read (GitHub lets browsers
keep files for 10 minutes, and Owlbear keeps its own). After changing `manifest.json`, remove the extension and add it
again with something new on the end of the address, such as `manifest.json?v=3`: it changes nothing on the site, but
makes both read it fresh. Then reload the room.

**The overhead strip** (the turn order as portraits; README, "Overhead strip") is an extension of its own in the same
repository, added the same way: `https://USERNAME.github.io/REPO/strip/manifest.json`. It needs no relay. Its manifest names
its four files as whole paths too (`/PF2e-Toolkit/strip/...`), to be changed if the repository is renamed or the site moves.

**The GM Aid's bridge** (README, "The GM Aid's front door") is added the same way:
`https://USERNAME.github.io/REPO/gm-bridge/manifest.json`. Its manifest has whole paths as well, and the GM Aid shows this
address in its Owlbear settings (`DOOR` in its `src/obr-link.js`), so change both if the site moves.

## Later updates

When files change, upload the changed ones to GitHub the same way (*Add file*, *Upload files*, into the right
folder). Players get them on their next reload; reload the Owlbear room too.
