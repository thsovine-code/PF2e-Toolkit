/* Checks on the page's own source (player/index.html, src/app.js) for mistakes the unit tests can't see, as the
 * page only runs in a browser. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, '..', 'src', 'styles.css'), 'utf8');

test('page: the relay link is reactive data, so "rolled with Dice+" sees it come and go', () => {
  // A plain property set on the instance isn't watched: diceOn, worked out once before the link was made, stayed false.
  assert.match(app, /\n\s+linker: null,/, 'linker is declared in data()');
  assert.match(app, /this\.linker = Vue\.markRaw\(LK\.connect\(/, 'kept raw, so the WebSocket inside is not wrapped');
});

test('page: every check the page rolls goes by withD20s (Dice+ when on), never straight to rollCheck', () => {
  assert.doesNotMatch(html, /rollCheck\(/, 'index.html calls rollCheck directly');
});

test('page: Hero Point sits on the roll\'s title line and in the roll highlight, with the d20 drawing', () => {
  assert.match(html, /<div class="lt"><b>\{\{ e\.title \}\}<\/b>\s*<button class="hero-btn"[^\n]*@click="heroReroll\(e\)"[^\n]*>Hero Point <svg class="d20"/);
  assert.match(html, /<button class="hero-btn" v-if="hlHeroEntry" @click="heroReroll\(hlHeroEntry\)"[^>]*>Hero Point <svg class="d20"/);
  assert.doesNotMatch(html, /Reroll \(hero point\)/);
});

test('page: My turn only sits beside the Owlbear chip; every check and damage roll passes whether it may go off-turn', () => {
  assert.match(html, /&#9679; Owlbear<\/button>\s*<!--[^>]*-->\s*<button class="link-chip turn-only"/);
  // the rolls made on others' turns anyway go to the table: reactions, saves and Perception, flat checks, readied Strikes
  assert.match(app, /rollStat\(s\) \{[\s\S]*?\}, \{ ok: true, hl: true \}\);/);
  assert.match(app, /this\.rollOffTurnNow\(s, readied, pre && pre\[0\]\), \{ ok: true, hl: true \}\);/);
  assert.match(app, /rollsToTable\(this\.turn\.state, this\.prefs\.turnRollsOnly, opts && opts\.ok\)/);
  assert.match(app, /if \(!this\.toTable\(opts\)\) \{ this\.keptHere\(\); done\(null\); return; \}/);
});

test('page: the bar goes above This turn with Layout: Top, and the panels follow it', () => {
  assert.match(html, /<teleport defer to="#bar-top" :disabled="!topOn">\s*(?:<!--[^>]*-->\s*)?<footer class="foot-bar"/);
  assert.match(html, /<div id="bar-top"><\/div>[^\n]*\n(?:\s*<!--[^>]*-->\n)?\s*<div id="turn-slot"[^>]*><\/div>/);
  for (const p of ['hp', 'hands', 'spells', 'states']) assert.match(html, new RegExp(`:to="barOn \\? '#foot-${p}' : '#side-${p}'"`));
  assert.match(app, /\{ value: 'top', label: 'Top' \}/);
});

test('page: favorites strip, reminder chips and the roll highlight are wired', () => {
  assert.match(html, /<div class="fav-strip" v-if="favStripOn \|\| actStripOn"/);
  assert.match(html, /<button class="fav-tab" v-if="!favStripOn"/);
  assert.equal((html.match(/class="rem-chips/g) || []).length, 2, 'on full cards and line cards');
  assert.equal((html.match(/v-if="prefs\.reminders && !prefs\.reminderChips && cardReminders\(c\)\.length"/g) || []).length, 2);
  assert.match(html, /<aside class="roll-hl" v-if="hlOn"/);
  assert.match(html, /<template id="roll-reel">/);
  assert.match(html, /<script src="src\/reel\.js[^"]*"><\/script>\s*<script src="src\/tour\.js[^"]*"><\/script>\s*<script src="src\/app\.js/);
  assert.match(app, /app\.component\('roll-reel'/);
});

test('page: the highlight\'s reel lands on the d20 and adds the modifier; Damage | Crit under an attack; the turn total', () => {
  assert.match(html, /<roll-reel :value="s\.total" :mod="s\.mod"/);
  assert.match(html, /<span class="reel-mod" v-if="modShown"/);
  assert.match(html, /<div class="hl-dmg-btns" v-if="s\.dmg && s\.slot\.landed" :class="\{ dim: s\.dmg\.missed \}"/);
  assert.match(html, /@click="hlDamage\(s\.entry, false\)"[^>]*>Damage<\/button>/);
  assert.match(html, /@click="hlDamage\(s\.entry, true\)"[^>]*>Crit<\/button>/);
  assert.match(html, /<div class="hl-check hl-dmg hl-turn" v-if="hlView\.turn"/);
  assert.match(app, /endTurn\(\) \{\s*const state = this\.turn\.state;\s*this\.hlTurnEnd\(this\.turnDamage\(\)\);/);
});

test('page: done steps show their rolls; the rolls sit on a darker ground; the row\'s divider is under the whole row', () => {
  assert.match(html, /<div class="done-rolls" v-if="stepRolls\(s\.entry\.key\)\.length">/);
  assert.match(html, /<section class="log-well">[\s\S]*?<\/ul>\s*<\/section>\s*<\/aside>/);
  // the divider is the row's own (after the highlight), not the Reactions column's
  assert.match(html, /<\/aside>\s*<!--[^>]*-->\s*<div class="hsplit turn-hsplit"/);
  assert.doesNotMatch(html, /<div class="hsplit" role="separator"/);
  assert.match(app, /'--hl-w': \(this\.prefs\.log \? this\.prefs\.logW : DEFAULT_PREFS\.logW\) \+ 'px'/);
});

test('page: the highlight\'s damage sits under its Strike, with its breakdown, Send or Apply, and a thin line once done', () => {
  assert.match(html, /<template v-for="s in hlView\.rows" :key="s\.key">/);
  assert.match(html, /<div class="hl-check hl-dmg hl-thin" v-else-if="s\.done"/);
  assert.match(html, /<span class="hl-brk" v-if="s\.slot\.landed && s\.brk">/);
  assert.match(html, /v-if="s\.act === 'send'" @click="sendDamage\(s\.target, s\.entry\.total, s\.entry, s\.entry\.parts\)"/);
  assert.match(html, /v-else-if="s\.act === 'apply'" @click="hurtTarget\(s\.target, s\.entry\.total, 'damage', s\.entry\)"/);
  assert.match(app, /const check = src && this\.hl && !this\.hl\.turn \? this\.hl\.checks\.find\(\(s\) => s\.entryId === src\.id\) : null;/);
  // every damage roll says where it came from, so it lands under it
  for (const call of ['{ ok, src }', '{ ok: e.offTurnOk, src: e }']) assert.ok(app.includes(call), call);
});

test('page: critical hits double the dice with Dice+ (a switch); the header links to Pathbuilder, with no demo picker', () => {
  assert.match(html, /v-model="prefs\.critDoubleDice"/);
  assert.match(app, /critDice\(ok\) \{ return !!\(this\.prefs\.critDoubleDice && this\.diceOn && this\.toTable\(\{ ok \}\)\); \}/);
  assert.match(html, /<a class="chars-do pb-link" href="https:\/\/pathbuilder2e\.com\/" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(html, /<select class="demo"/);
  assert.match(css, /\.foot-bar\.top \{ backdrop-filter: none;/);
});

test('page: the header (and the Settings panel in it) and the sticky turn bar stay above the bar in layout Top', () => {
  const z = (sel) => { const m = new RegExp('(^|\\n)' + sel.replace(/\./g, '\\.') + ' \\{[^}]*z-index: (\\d+)').exec(css); return m ? Number(m[2]) : null; };
  const bar = [...css.matchAll(/\n\.foot-bar\.top \{[^}]*z-index: (\d+)/g)].map((m) => Number(m[1]));
  assert.ok(z('header.top') > Math.max(...bar), 'header.top z-index ' + z('header.top') + ' vs the Top bar\'s ' + bar.join(', '));
  assert.ok(z('.turnbar') > Math.max(...bar), 'the turn bar\'s z-index ' + z('.turnbar') + ' vs the Top bar\'s ' + bar.join(', '));
  assert.ok(z('header.top') > z('.turnbar'), 'the header is above the turn bar');
});

test('page: the turn bar and the side columns stick under the header, however tall it is', () => {
  assert.match(html, /<header class="top" ref="head">/);
  assert.match(html, /<section class="turnbar" ref="turnbar"/);
  assert.match(app, /updated\(\) \{ this\.watchBars\(\);/);
  assert.match(css, /\n\.turnbar \{ position: sticky; top: var\(--top-h, 61px\);/);
  assert.match(css, /\n\.side, \.log \{ position: sticky; top: calc\(var\(--top-h, 61px\) \+ var\(--turn-h, 51px\) \+ 8px\);/);
});

test('page: effects have their section, their switches on every card style, the add window and the log\'s button', () => {
  assert.match(html, /<script src="\.\.\/shared\/src\/effects\.js[^"]*"><\/script>\s*<script src="src\/consumables\.js[^"]*"><\/script>\s*<script src="src\/recalc\.js[^"]*"><\/script>\s*<script src="src\/gear\.js[^"]*"><\/script>\s*<script src="src\/staves\.js[^"]*"><\/script>\s*<script src="src\/forms\.js[^"]*"><\/script>\s*<script src="src\/character\.js/);
  assert.match(html, /<div class="cchips fx-chips"/);
  assert.equal((html.match(/v-if="c\.view\.offers && c\.view\.offers\.length"/g) || []).length, 3, 'full, line and row');
  assert.match(html, /v-for="f in statOffers"/);
  assert.match(html, /@click="putFromLog\(e\)"/);
  // damage carries its conditions and effects already: nothing adds them again as it is rolled
  assert.match(app, /evaluation: \{ modifierTotal: 0 \}/);
  assert.doesNotMatch(app, /R\.conditionModifiers\(/);
});

test('page: Import asks for the JSON ID, and the page may ask Pathbuilder and nobody else on the web', () => {
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /connect-src 'self' ws:\/\/localhost:8771 wss: https:\/\/pathbuilder2e\.com$/);
  assert.strictEqual((html.match(/@click="openImport"/g) || []).length, 2, 'the opening screen and the tutorial');
  assert.match(html, /class="chars-do" @click="charsOpen = false; openImport\(\)"/, 'and the Characters menu');
  assert.match(html, /<form class="restore-box import-box"[^>]*@submit\.prevent="importById">/);
  assert.match(html, /<label class="import-label" for="import-id">Pathbuilder 2e JSON ID<\/label>/);
  assert.match(html, /@change="importFile\(\$event\); importAsk = null"/, 'files still work, from the same window');
  assert.ok(html.indexOf('shared/src/pathbuilder-id.js') < html.indexOf('src/app.js'), 'loaded before the app');
  // closed while Pathbuilder answers: nothing is imported behind the player's back
  assert.match(app, /if \(this\.importAsk !== a\) return;\s*if \(r\.error\)/);
});

/** The settings as saved, brought up to date by app.js's own upgradePrefs. */
function settings(saved) {
  const from = app.indexOf('  const DEFAULT_PREFS = {'), to = app.indexOf('  /* The background portraits: {');
  assert.ok(from > 0 && to > from, 'the settings\' part of app.js');
  const part = new Function(app.slice(from, to) + '\nreturn { DEFAULT_PREFS, hasFirstLook, upgradePrefs };')();
  return { prefs: part.upgradePrefs(saved), told: part.hasFirstLook(saved), defaults: part.DEFAULT_PREFS };
}
const LOOK = ['panels', 'favStrip', 'quickMoves', 'rollHighlight'];
const lookOf = (p) => LOOK.map((k) => p[k]);

test('page: Top, the chips under This turn and the roll highlight are on for a new player; This turn is always across the page', () => {
  const { prefs, told, defaults } = settings(null);
  assert.deepStrictEqual(lookOf(prefs), ['top', true, true, true]);
  assert.ok(!told, 'nothing to tell a new player');
  assert.ok(!('turnWide' in defaults));
  assert.doesNotMatch(html, /turnWide|turn-inline|turn-wide/);
  assert.match(html, /<teleport defer to="#turn-slot" v-if="stepsOn \|\| reactColOn \|\| hlOn">/);
});

test('page: saved settings from before the new look get it once, only where the old look was never changed', () => {
  const old = { turnWide: false, panels: 'side', favStrip: false, quickMoves: false, rollHighlight: false, sideW: 300 };
  const never = settings(old);
  assert.ok(never.told, 'said on the page, with a way back');
  assert.deepStrictEqual(lookOf(never.prefs), ['top', true, true, true]);
  assert.strictEqual(never.prefs.sideW, 300, 'the rest stays');
  assert.ok(!('turnWide' in never.prefs));
  // one of them changed: the player set the page up, and it stays that way
  for (const mine of [{ panels: 'bottom' }, { favStrip: true }, { quickMoves: true }, { rollHighlight: true }, { turnWide: true }]) {
    const s = settings(Object.assign({}, old, mine)), want = Object.assign({}, old, mine);
    assert.ok(!s.told, JSON.stringify(mine));
    assert.deepStrictEqual(lookOf(s.prefs), LOOK.map((k) => want[k]), JSON.stringify(mine));
  }
  // the old look put back by its button: saved without turnWide, so it is the player's now
  const back = settings({ panels: 'side', favStrip: false, quickMoves: false, rollHighlight: false });
  assert.ok(!back.told);
  assert.deepStrictEqual(lookOf(back.prefs), ['side', false, false, false]);
});

test('page: the header has Home, Characters and Settings; Characters holds the switching, Import, Export and Pathbuilder', () => {
  const head = html.slice(html.indexOf('<header class="top"'), html.indexOf('</header>'));
  assert.match(head, /class="btn home-btn"/);
  const menu = head.slice(head.indexOf('id="chars-menu"'), head.indexOf('class="settings-wrap"'));
  for (const what of ['openCharacter(c.id)', 'openImport()', 'exportAll()', 'https://pathbuilder2e.com/', 'removeCharacter()']) assert.ok(menu.includes(what), what + ' is in the menu');
  assert.strictEqual((head.match(/exportAll\(\)|pathbuilder2e\.com/g) || []).length, 2, 'and nowhere else in the header');
  assert.match(html, /<section class="welcome" v-if="onHome">/);
  assert.match(app, /onHome\(\) \{ return !this\.character \|\| this\.home; \}/);
  // one menu at a time
  assert.match(app, /settingsOpen\([^)]*\) \{[^\n]*charsOpen = false/);
  assert.match(app, /charsOpen\([^)]*\) \{[^\n]*settingsOpen = false/);
});

test('page: on a phone the header\'s menus are the page\'s width; the rule comes after the ones it changes', () => {
  const rule = css.search(/\n  \.settings, \.chars-menu \{ left: 10px;/);
  assert.ok(rule > css.indexOf('\n.settings { position: absolute;') && rule > css.indexOf('\n.chars-menu { position: absolute;'), 'after both');
  // a z-index does nothing for a header that isn't positioned: the Top bar would be drawn over its menus
  assert.doesNotMatch(css, /\n\s*\.top \{ position: static/);
});

test('page: the tutorial starts by itself on a first visit only, and Settings plays it again', () => {
  assert.match(app, /if \(!this\.prefs\.tourSeen && !Object\.keys\(this\.savedCharacters\(\)\)\.length\) this\.startTour\(null, true\);/);
  assert.match(app, /key: 'tutorial', icon:/);
  const own = html.slice(html.indexOf("p.key === 'tutorial'"));
  assert.match(own, /@click="startTour\(\)">Play it</);
  assert.match(own, /@click="startTour\(t\.key\)"/);
  assert.match(app, /tourSeen: this\.prefs\.tourSeen \}\); \}/, 'Back to the defaults doesn\'t start it again');
});

test('page: no name is used twice among the app\'s data, computed values and methods', () => {
  // Vue takes the data over a method of the same name without an error: opening an added weapon in Gear stopped the page
  // when the Skills tab's list of ranks took the name of the function that Gear calls (rankChoices).
  const root = app.slice(app.search(/\n  const ROOT = \{/), app.indexOf('Vue.createApp(ROOT)')), found = {};
  let part = null;
  for (const line of root.split(/\r?\n/)) {
    const m = /^    ([a-z]+)\b/.exec(line);
    if (m) { part = m[1]; continue; }
    if (!['data', 'computed', 'methods'].includes(part)) continue;
    const name = new RegExp('^ {' + (part === 'data' ? 8 : 6) + '}(?:async )?([A-Za-z_$][\\w$]*)\\s*[(:,]').exec(line);
    if (name && !['if', 'for', 'while', 'switch', 'return'].includes(name[1])) (found[name[1]] = found[name[1]] || []).push(part);
  }
  for (const [name, where] of [['prefs', 'data'], ['cards', 'computed'], ['rankChoices', 'methods']]) assert.deepEqual(found[name], [where], name);
  assert.deepEqual(Object.entries(found).filter(([, where]) => where.length > 1), []);
});
