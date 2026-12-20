/* Checks on the page's own source (player/index.html, src/app.js) for mistakes the unit tests can't see, as the
 * page only runs in a browser. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const app = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');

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
  assert.match(html, /<teleport defer :to="prefs\.turnWide && prefs\.planTurn \? '#bar-top-wide' : '#bar-top-inline'" :disabled="!topOn">\s*(?:<!--[^>]*-->\s*)?<footer class="foot-bar"/);
  assert.match(html, /<div id="bar-top-inline"><\/div>[^\n]*\n\s*<div id="turn-inline"><\/div>/);
  for (const p of ['hp', 'hands', 'spells', 'states']) assert.match(html, new RegExp(`:to="barOn \\? '#foot-${p}' : '#side-${p}'"`));
  assert.match(app, /\{ value: 'top', label: 'Top' \}/);
});

test('page: favorites strip, reminder chips and the roll highlight are wired', () => {
  assert.match(html, /<div class="fav-strip" v-if="favStripOn"/);
  assert.match(html, /<button class="fav-tab" v-if="!favStripOn"/);
  assert.equal((html.match(/class="rem-chips/g) || []).length, 2, 'on full cards and line cards');
  assert.equal((html.match(/v-if="prefs\.reminders && !prefs\.reminderChips && cardReminders\(c\)\.length"/g) || []).length, 2);
  assert.match(html, /<aside class="roll-hl" v-if="hlOn"/);
  assert.match(html, /<template id="roll-reel">/);
  assert.match(html, /<script src="src\/reel\.js[^"]*"><\/script>\s*<script src="src\/app\.js/);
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
