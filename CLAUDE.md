# PF2e Toolkit: working notes for Claude

The user's Pathfinder 2e tools, rebuilt around one shared rules core. Started 16 December 2026 as the rebuild of the
Bone Ledger player app. `README.md` is the user-facing manual; update it when behaviour changes.

**Leave the older versions alone** unless the user asks: the single-file Bone Ledger builds in
`..\Action Tracker\Bone Ledger - Build 2\*` and the GM Aid in `..\Monster Templates\Claude Builds\Refactored\*` (the
live one, `pf2e-gm-aid`, has its own CLAUDE.md). Read them for reference; never write there. The user wants to be able to go
back to them.

## Commands

```powershell
npm test           # node --test over shared/test, player/test, relay/test, strip/test and gm-bridge/test. Must stay green.
npm run serve      # player/serve.js: static server for the toolkit folder, http://localhost:8770/player/
npm run relay      # relay/dev-server.js: the Owlbear link's relay on ws://localhost:8771
npm run stamp      # player/stamp.js: version stamps (?v=<hash>) on the pages' own scripts and stylesheets
npm run coverage   # player/coverage.js [-- <class> ...]: abilities the app leaves to the player, by class
```

After changing any script or stylesheet a page loads, run `npm run stamp` before committing (`npm test` fails
while a stamp is stale). Without it a browser can mix a new page with an old cached file from GitHub Pages: a
new template on old CSS once put the Reactions column on a row of its own.

GitHub runs `npm test` on every push and pull request (`.github/workflows/test.yml`). It only reports: Pages publishes
`main` whatever the result. After a push, check it with `gh run list`. The private exports aren't on GitHub, so tests
that read `shared/test/fixtures` take `test` from `shared/test/private.js`: with `PF2E_NO_PRIVATE=1` they are skipped,
without it a missing file fails. Read a fixture inside a test, never at the top of a file, or the whole file fails there.

No dependencies to install, no bundler, no build step. The player page loads `shared/vendor/vue.global.prod.js` and
the modules with plain `<script>` tags; Vue compiles the in-DOM template.

## Layout

- `shared/src/*.js`: copied from the GM Aid. UMD modules: `require` in Node, `window.PF2E*` in the
  page. Keep them free of anything app-specific, so the GM Aid can later load them from here. Their tests are in
  `shared/test`. When changing one, remember the GM Aid's copy is separate until it is switched over.
- `shared/data/`: `spells.json`, `creatures.json`, `reference/*.json` (generated from Foundry pf2e by the scripts in
  `shared/scripts`).
- `player/src/character.js` (`BLCharacter`): a Pathbuilder export to the player's character, with every option as a
  card object: `{ id, name, cost: 1|2|3|'reaction'|'free'|null, costs?, traits, trigger, requirements, frequency, text,
  source, group, skill, trainedOnly, strike?, spell? }`. Groups: strike, offense, companion, feat, spell, defense, move,
  reaction, skill, utility, exploration, passive. The app's `GROUPS` are its sections: a section's `has` lists the card groups it
  shows, in order (Offense is strike then offense; `sectionOf(group)`). The exploration and
  downtime sections are `EXPLORE_GROUPS`, in Exploration mode (a search always finds them). `liveEncounter`: Owlbear's turn order or a live target.
- Ability framework, part 1: `player/src/abilities.js` (`BLAbilities`, on top of character.js and options.js). `does(text)` reads
  what a text does ({ damage, healing, condition, bonus, spell }: the sentence); `handles(o, ch, kind)` asks the engine
  whether the app does it (**when a feature starts doing a kind of thing, make handles say so**, and the mark goes);
  `gaps(o, ch)` is the card's mark (app `cardGaps`, `gapsOf`, prefs.gapMarks); `coverage(libs)` is the report. Decided
  with the user: costs, slots, recharge and thrall counts change by themselves, with a small way to change them by
  hand; healing, damage and conditions are one click; no positions on the map; one simple thrall count.
- Ability framework, part 2: what abilities roll. `shared/data/reference/abilities.json` (`npm run import-abilities -- <packs/pf2e>`;
  { name: [{ source, damage, save: { statistic, basic, dc } } | { source, heal }] }, formulas on @level, @str.., @rank.<skill>) takes only
  what Foundry gives for certain. `player/data/abilities.json`, by hand, wins: `rider` (Sap Life, Communal Healing), `to` (me | ally), or
  `false` for a wrong import. libs.rolls and libs.abilities (loadLibs, test helpers, coverage.js). character.js `abilityFor` works
  the formulas out (`SP.fillIn`) into `o.ability` = { damage, save, against } | { heal, to? } and `o.rider` (BUILD 13).
  options.js: `spellEntries` and `saveResults` take `o.ability` as they take `o.spell`; `saveDc` (null when the file doesn't tell);
  `abilityHeal` (as healSpell); `riders(ch, vitalCast)`. App: `putSave`, `abilityRoll`, `e.riders` drawn by the `rider-rows` component (each
  rider is its own entry for `heal-btns`).
- Ability framework, part 3: Spellstrike (options.js). `carriesSpell(o)` = { ranged, slots, hurts } or null: one Strike with one spell.
  `strikeActivity` then has `spell`, and `activityStrikes` returns `spells` / `spell` (`carriedSpells`; the pick is `activityPick[id].spell` and
  `.spellRank`). An attack spell's entries join the Strike's damage; a save spell is an entry of its own (`castInStrike`, `e.withStrike`
  = the Strike's id; `spellDisrupted`, `strikeDamageOf`, `sendSave` sends both as one). `use(..., { spell: O.spellOf(av) })` spends its slot.
  `states.spellstrikeSpent` (never "charged", so an old tracker needs nothing; statesFor's `off: true` draws the switch inverted):
  `spendsSpellstrike`, `rechargesSpellstrike`. character.js adds `action:recharge-spellstrike`, not with Spellstriker. BUILD 14.
- Ability framework, part 4: thralls (options.js). `tracker.thralls` is a count, cleared by endEncounter. `player/data/abilities.json` has
  `thralls` ({ make, create, upTo | kill, most, all, none, onHit, drain, heal, focus, refill | need | lost }), `temp` and `tap`, put on the
  cards by character.js `handFor` with their formulas as written; `thrallUse(o, ch, tracker, pick, castRank)` works them out (pick:
  `activityPick[id].thralls`, given to use and planTurn as `thrallPick` / `picks`; a plan step has `view.tu`). `turn.thrallsLost` counts the
  destroyed, `turn.extraThrall` the Puppeteer's; `thrallsLost(ch, n)` = what passives do about it (app `lostRows`, `noteThralls`, as
  `e.riders`). Draining Strike's go when its damage is rolled (`e.drains`, `drained`). `use(..., { free: true })` spends no action
  (`thrallStrikeFree`). BUILD 15.
- Ability framework, part 5: Magus and Bard (options.js; tests in magus-bard.test.js). `player/data/abilities.json` also has `put`, `vs`, `perform`, `regain`,
  `fast`, `crash`, `extra` (its `_about` says what each is). BUILD 16.
  - Arcane Cascade: `states.cascade`, `tracker.cascadeType`, `tracker.cascadeUp` (Capture Magic). Its extra is in AUTO_EXTRAS; `cascade-shadow` takes its place
    in `extrasOn`. `cascadeTypes(o, tracker)` reads `turn.casts` ([{ name, rank, slot, types }], which `use` keeps). `turnRows` = what the
    start of a turn (or taking the stance) gives. `speedBonus` (effects with the target 'speed', Laughing Shadow) feeds `moveSpeed`.
  - `confluxStrike(o)`: a magus focus spell that makes a Strike is a Strike activity (`activity.conflux`, `only`: its weapon).
  - `crashUse(o, ch, spells, pick)`: Spell Crash, whose `o` has the damage worked out. `activityPick[id]` holds the picks ({ spell, type }).
  - Compositions: `turn.composition`, `turn.harmonize`, `turn.encore` (from `performed`, which also refunds the Focus Point; the app's
    `performResult`, run again by a hero point), `encoreFor` / `encored`, `extendAnthem`. LIST entries with `composition`; `allies`: never for the caster; `give`: the version allies get.
- Ability framework, part 6: Fighter, Gunslinger, Ranger, Rogue, Swashbuckler, Thaumaturge (options.js; tests in martials.test.js). BUILD 17. The entries
  by hand (`_about` lists every key; character.js `handFor` copies them to the card, so **a new key goes in its list too**):
  - `strikeBy`, `seq`, `makes`, `choose`: read by strikeActivity / activityStrikes (`choiceOf`, `activityPick[id].choice`; each strike has its own `choices` of
    weapon). rollFor takes extra modifiers in `ctx.more`.
  - `put`: `putsOf(o, degree, ch)`, put on by `applyPut` (a condition on the target or on you, `state` panache, a strike `extra`). App: `addPuts(e, o, degree,
    'result' | 'main', last)`; attackResult narrows them once hit or miss is known.
  - A card's own check: `e.cardId`, `cardResult` (its result line, puts, `fx`, `bravado`), run by the result buttons (`pickResult`) and a hero point.
    `as` makes skillAction treat it as that action.
  - Panache: `gainPanache(tracker, brief)`, `tracker.panacheEnds`; character.js gives the style's actions the bravado trait (BRAVADO).
  - `guardText`, `givesOf`, `pickedCard` (types, boost). ALWAYS_EXTRAS: extras always on. strike-extras.js reads `st.weaponGroup`.
  - Dazzled, blinded and deafened are in EXTRA_CONDITIONS (the GM Aid doesn't know them).
- Ability framework, part 7: all 29 classes, stage by stage (options.js, character.js; BUILD 31 and up; tests in every-class.test.js, which plays every card of every class at levels 1, 10 and 20,
  elements.test.js for Kineticist, Exemplar, Runesmith, makers.test.js for Alchemist, Inventor, Investigator, Commander, Summoner, arcane.test.js for Sorcerer, Wizard, Witch, Psychic, front-line.test.js for Monk, Barbarian, Champion, Guardian, and divine.test.js for Cleric, Druid, Oracle, Animist). `helpers.js` `made(cls, level, feats, more)` makes up a character: use it, never a real export, for a class with no demo.
  - More keys by hand (`_about` says what each is): `buff`, `attacks`, `extras`, `variants`, `cast`, `results`, `hurts`, `sure`, `later`, `leaves`, `note`, `addTraits`, and for the report `mentions` (kinds the text only
    speaks of) and `misses` ({ kind: why it stays by hand }). **Never use `mentions` to hide something the card does.**
  - Stances: `states['stance:<card id>']`, `setStance` / `stanceOf` / `stanceBlock`; bonuses are ordinary effects (`buffsOf`, key 'card-<name>'). Switch: prefs.autoStance (`more.keepStance`).
  - `extras` are Strike switches with the id 'x:<slug>[:i]' (`sheet.moreExtras`, strike-extras.js); `with: true` ties one to the card's buff, and `dropSwitches` turns it off when that ends.
  - `variantOf(o, pick, actions)` and `pickedCard(o, pick, actions)` give a card its version. `lineOf` is a result's line (`results` first); `saveResults` with `sure` is damage that just lands (`save.none`).
  - A bonus to Strike damage has the target `strikedamage` (rules.js effectApplies), not `damage`, which spells and abilities get too. The GM Aid doesn't know that one and leaves it out.
  - A penalty on a target that is no condition: `penalty` in a put, or `penalties` by a save's result. It is kept among the target's conditions as { key: 'fx:<card>', label, mods, until } (`penaltyOf`), counted by
    `targetMods` in `targetDc` / `targetSave`, and never sent to the GM Aid (`unsentConds`).
  - `perRank`: versions by the rank of the spell it is used with. `strike.needs`: the effect key a form's attack asks for.
  - `spellDamage(o, ch, tracker, castRank)` is a spell's damage as cast now: always use it, not `damageWith`, so `spellPower` (Sorcerous Potency, the psyche) is in it; healing gets it in `vitalCast` / `healSpell`.
  - `amps` on a conscious mind ({ cantrip: version or list }) becomes `amp: true` variants on that cantrip's card (character.js); `ampOf` is its Focus Point. A variant can have its own put, buff, gives, penalties and note.
  - `states.psyche` with `tracker.psycheTurns`; `turn.freeCast` (Drain Bonded Item). `gives` can be dice, rolled as they are given (`rolledGive`); `noteText` works out a note's {formulas}.
  - `grants`: actions a feature hands out by name, for texts `granted` can't read. `costs`: a choice of actions.
  - Kineticist: `states.aura` (`setAura`), `turn.freeImpulse` (Channel Elements, `channelled`), `turn.overflow`, `states.fireJunction` (`junctionDice`). `attackBy: 'class'` is an impulse attack (class DC less 10, `R.impulseTarget`),
    which `isSpellAttack` takes in. Elemental Blast's versions are built in character.js (`kineticBlast`; `twoPlus` is what 2 actions add). A version's `times` = an attack for each target.
  - Exemplar: `ikonAction` splits an ikon's text into its immanence (the passive) and its transcendence (a card 'ikon:<slug>' with `ikonOf`, entered by hand under its own name). `states['spark:<ikon id>']`, one at a time, only
    through `setSpark`; `tracker.ikonWeapons` = the Strike each weapon ikon is (`ikonWeapon`); extras with state 'spark' go with that Strike alone. `useIkon` moves the spark on (`pick.spark`), `turn.transcended` is once a round.
    `weaponDamage` = damage that goes by the weapon's Strike (`weaponEntries`).
  - Alchemist: `vialStrike` (character.js) is the card 'strike:vial' (`strike.vial`, nothing to hold); `tracker.vialsUsed` and `turn.quickVials`, spent in `useVial` (not with `more.keepItems`), `adjustVials` by hand.
  - Investigator: `tracker.stratagem` = { d20, target? } (`setStratagem`, `dropStratagem`, `stratagemFits`, `stratagemGain`); app `strikeD20s` rolls a Strike with it. prefs.autoStratagem.
    `tracker.onCase` = the target ids ('' for none picked) that are in an investigation (`onCase`, `setOnCase`, app `caseSwitch`): devising is free against those. `asItStands(o, at)` is a card with the cost it has now;
    assess, use and planTurn go through it, and so do the app's cards. `e.stratagem` marks a Strike with the stratagem's d20, for `addShared` (Shared Stratagem's put and buff). A put's `name` is a penalty's own label.
  - Commander: every tactic is a card with `o.tactic` (`told`: the file names it); `tracker.folio` = the ids prepared, `inFolio` hides the rest from sections, counts and reminders.
  - Summoner: `eidolonActions` splits an eidolon's "Initial (1st)—Name ◆◆" abilities into cards 'eidolon:<slug>' by level. Cards with the trait eidolon, tandem or tactic make no Strike of yours (strikeActivity); `maps` = what they add to the penalty.
  - `vs: 'level'` = the DC of your level (`performDc`); `skill: false` = the text names a skill it asks no check of; {formulas} in `results` are worked out as the card is built.
  - The nine classes done first, again (BUILD 36, 37; tests in rest.test.js): `grants` for champion causes and gunslinger ways. A version's `actions` (1-3) makes a spell's numbers go by the actions used (Force Barrage). `makes` counts for the
    penalty too (attackCount). `textLines` also reads free actions with the trigger "You roll initiative", as switches (`atInit`). A `choose` list with `dice` says itself whether there is an extra die (Vital Shot).
  - Battle forms (BUILD 38; tests in forms.test.js): `player/src/forms.js` (`BLForms`, `F`, pure; the page loads it after staves.js and before character.js) over `shared/data/reference/forms.json`
    (`npm run import-forms -- <packs/pf2e>`: Foundry's BattleForm rules checked against the spells' own texts, which win; Avatar from the texts). `o.forms` (`F.versions`) are a card's shapes, the same order as `o.variants`.
    `buffsOf` gives a form's buffs (`F.buffs`), an effect with the key 'form' and `form: { of, shape, rank }`. The app's `character` is `F.shaped(ownCharacter, effects)`: **the same object without a form**, else a copy with the form's
    sheet, Strikes (`strike.form` 'own' | 'form', `formPlus`, `sometimes`, `onCrit`), cards (`o.formCard`, `endsForm`, `recharge`) and `ch.form` (`fixed`: the numbers that take only status and circumstance bonuses, `formSets`).
    Never save or rebuild from it; `ch.form.own` is yourself. An own attack modifier counts only when it is higher than the form's. `O.recharging` = a breath's wait (prefs.autoRecharge).
  - `o.happens`: a passive or a `later` card with an "It happens" button (app `happen`, `nowOf`); app `moments` lists those passives with the reactions.
- Exploration, parts 1 to 5 (options.js, BUILD 29; tests in modes, clock, activities, initiative and party-clock.test.js). All its tracker fields are optional.
  - Mode: `tracker.mode` ('exploration' | 'encounter'; app `exploring`). `O.modeStep` follows the table (app `followTable`), `startEncounter`, `beforeTurn` (round 0: the first turn is still to come),
    `tracker.endAsk` (the offer to end, app `endAsk`).
  - Clock: `tracker.clock` = { total, at, log: [{ min, what }] } by `clockOf`. `at` is every minute ever counted and never starts over: `usedAt`, `treated` and `gmClock` measure by it. Log entries with no `what` are open time, which
    activities fill (`openTime`, `fitTime`, `spendActivity`). `addTime` / `windBack` take { durations, uses, keep, skip }; `clockGone` is what added time ended, for windBack. `until.ahead`: rounds run down here that the GM Aid
    hasn't counted (gm-sync.js `merge`).
  - Activities: `activityTime`, `toldTime` (the GM says how long; app `timeTold`), `minutesOf`, `isDowntime`, `activityChips`. `tracker.explorePlan` and `planExplore` are This exploration, as `plan` and `planTurn` are This turn.
    `treat` / `treatedNow` (`tracker.treated`), `patientsMax`.
  - Travelling: `ch.tactics` (names in core-actions.json `_tactics`), `tracker.ongoing`, `initiative(tracker, ch)`, `initiativeBonuses`, `scoutBonus`, `tracker.init`. App: `rollInitiative`, `setInit`.
  - The GM's clock (GM Aid bridge 20, its `src/party-clock.js`): pc-sync.js `EXPLORE` (on the PC's token: { clock: { id, at, total, ran }, init }) and `DOING` (what the player does, or initiative). `O.partyTime` takes it in against
    `tracker.gmClock` ({ id, at, total, ran, ahead }), `partyDue` says what it would do, `doingNow` is what is sent. `ran`: the GM Aid ran the effects down too, so `skip` leaves those to the sync. In syncFromRoom the clock goes before
    `syncGm`; taken later (`followParty`: an Undo, an answer), it needs `late`. App: `gmRuns`, `gmAhead`, `sendDoing`, `sendInit`.
- Shops (tests in shop.test.js; GM Aid bridge 26, its `src/shop.js` reads the pasted list): pc-sync.js `SHOP` (`shopState`: { id, name, items: [{ id, name, level, cp (the shop's percentage in it already), left (null: any
  number), group, for, page }] }) is on **one** PC's token for everybody (`OB.shopsOf`; more than one open shop is in its `more`), and `BUY` (`buyRequest`) is a purchase, passed on by the companion and answered on damage-result.
  - `player/src/shop.js` (`BLShop`, `SHP`, pure; the page loads it after archives.js): `resolve(items, libs, pages)` = what each is in our lists: the exact name, a scroll or wand by its spell (`C.itemFinder`), the page it links to at that
    level, the name without its brackets, else only a name. `C.bookEntry` finds the same record from the name alone, since that is all `gearBook` has.
  - App: `shopWin` (the window), `shopBuys` / `shopWait`, `buyFromShop`, `shopAnswer`: coins and item change only on 'applied', a late one too. The dev room has a shop button.
- Loot containers (tests in shop.test.js; GM Aid bridge 28, its `src/loot.js` has the rules): pc-sync.js `LOOT` (`lootState`: boxes of slots, each 0 empty, 1 something, or the item once it may be seen), `LOOTING`
  (`lootRequest`: roll, take, leave, got) and `GIFTS` (`giftsState`, on the PC's own token). The page never has a hidden item's name. pc-sync.js here and the GM Aid's `obr-bridge/pc-sync.js` are the same file.
  - App: `stalls` = every open shop and container, one tab each in the one window; `lootDice` / `rollLoot` / `decideLoot`. A gift goes in the gear once (`giftsGot` is saved), then 'got' lets the GM Aid take it off the token.
    A PC taking an item gets it as a gift too. The dev room has buttons for a second shop, a chest and a gift.
- Conditions from a save: `saveConditions(o, degree, castRank)` reads them from the result's line (`putOnTarget`; app `saveCondsOf`,
  `putSaveConds`), for every save spell and ability. Persistent damage can't go to the GM Aid: its damage message has none.
- Level and rank formulas in texts: character.js puts the level in with `Ref.textAt` (BUILD 12). A spell's `o.text` keeps
  `@item.rank`, since saveResults reads it at the lowest rank: show it through `O.textOf(o, castRank)`.
- Foundry's source for the data is `..\pf2e-master Data\pf2e-14-dev\pf2e-14-dev\packs\pf2e` (29 classes). `pf2e-master`
  beside it is an older version with no Necromancer.
- Skill picks: `O.skillChoices(o, ch)` (core-actions skill 'trained' = every trained skill, as Aid; `alt` = more
  skills, as Escape), best first. `ctx.skillPick` ({ option id: skill }, the app's `skillPick`, in ROOT_DATA) goes to
  rollFor through contextOf and planTurn's opts. Aid: character.js adds a `core:prepare-to-aid` card (1 action) when
  Aid is there; ON_USE sets/clears `states.aidReady`; the "prepared to help" requirement rule unlocks Aid; newTurn and
  endEncounter end it. BUILD 6.
- `player/src/options.js` (`BLOptions`): the engine. `assess(option, ctx)` gives `{ status: ready|unlocked|check|blocked,
  reasons, checks, unlockedBy, roll, frequency }`. `use`, `newTurn`, `endTurn`, `endEncounter`, `newDay` return new
  trackers and never change the one passed in (the screen keeps old ones for Undo). Tracker: `{ conditions, states,
  turn: { actionsUsed, reactionUsed, attacks, flourish, used, last }, uses, round, hp, held, dropped, spells, extras }`.
- Strike extras: `tracker.extras` is the shared strike-extras state (`{ on: [ids] }`). `extrasOf(ch)` is `SE.known`
  minus activities (kind, d20, group 'activity'), which are cards of their own here. `AUTO_EXTRAS` ties extras to
  states: precise ↔ panache, rage ↔ rage. `strikeView(o, ch, tracker, loadout)` gives the damage with grip and extras
  and the switches. Always roll damage from it: the app's `strikeViews` computed. A typed-in precision entry in the
  base damage is dropped when a precision switch exists. `afterStrike` spends one-attack extras, and until-hit extras
  only when `hit === true`. The app stores the attack's damage on its log entry for the log's Damage/Crit buttons.
- Spells: `tracker.spells` is the shared spell-use state `{ used, max }`, keyed by names. `spellUse(ch, tracker.spells)`
  runs the shared `track()` over `sheet.spellcasting` and maps each spell card (by `spell.ci`, its casting's index) to
  `{ kind: slots|focus|each, uses, pools, rank }`. `assess` returns `spell: { kind, left, max, rank }`. Pass
  `ctx.spellUse` so it is worked out once for all the cards, and `ctx.castRank` for a slot picked on a card.
  `use(tracker, o, actions, { character, castRank })` spends the slot. `newDay` rests the spells; `refocus`,
  `adjustSpell` and `resizePool` are for the panel.
  A spell card's `spell.base.rank` is the spell's own lowest rank (from the spell list), since `sp.rank` on the sheet is the slot it is
  prepared in; heightening counts up from it. `classSpells` (character.js, PDFs only) runs the shared `pcSpells`: class
  spells a PDF only names among the actions (Necrotic Bomb, Force Fang) become focus spells. BUILD 9.
- Harm and Heal: `O.vitalKind(o)`, `O.vitalCast(o, ch, { mode, actions, castRank })` (action rules from the shared
  `SU.version`; Invert Harm, Overwhelming Harm). App: `spellMode` (ROOT_DATA), `vitalMode(o, step)`; a This turn step keeps
  its own `mode`. `useNow` gives a heal an `outcome.heal`, a three-action cast `e.alsoHeals`; `healMe` (`e.canHealMe`).
  Harming / Healing Hands change the dice as the card is built (`biggerDice`).
- Thrall Charge is a spell card with a `strike` (`thrall: true`, `destroy`: the bonus of its switch, extras id
  `thrall-destroy`, in `traitDamage`), so `isSpellAttack` leaves it out. BUILD 10.
- The card is a component now: `<template id="option-card">` in index.html (outside `#app`), registered in app.js.
  It forwards every root method and computed value, plus the data in `ROOT_DATA`, under the same names, so its
  template reads like the root's. Add new data the card reads to `ROOT_DATA`. The component's own `planning` (this
  button plans) shadows nothing: the root's is called `planPending`. Props: `c` ({ o, view }) and `step`
  (a This turn step, or null). Its action buttons call `act(actions, opts)`, which goes to root `act(card, actions,
  opts, step)`: with a step, it does it (using the card as it is now, with `opts.planKey`, which `use` marks done).
  Without one, `plansIt(o)` decides between planning it and doing it.
- This turn: `tracker.plan` = [{ key, id, actions?, done? }], or [{ key, hand: { what, id, hands? }, done? }] for a
  hand change. It is kept on the tracker so Undo covers it.
  - `O.planTurn(tracker, ch, plan, { castRank, freeHands })` returns `{ steps, end }`. It plays the undone steps out in
    order with `assess`/`use` (`handChange` for hands). A blocked step is still applied. Strike views get `sv`/`lo`
    (strikeView and loadout at that step). `O.handOption` names a hand step and gives its cost.
  - The app has two states. `cards`, `held`, `loadout`, `strikeViews` and `gearRows` show `shown`, which is
    `planResult.end` while `planPending`, so the grid and Hands panel are "the next step". `cardsNow`, `heldNow`,
    `loadoutNow`, `strikeViewsNow` and `gearRowsNow` are the real state. Doing anything (`use`, `afterStrike`,
    `afterHit`, shield checks, defenses, real hand changes) must use the Now ones.
  - After End turn (prefs.autoNextPlan, app `nextUp`): the plan is emptied and `planFrom` is the next turn as it will start (`O.nextTurn`), which the plan, the pips and `shown` start from. The tracker stays
    between turns (`turn.ended`) till the turn really starts, so the Now ones, the reactions, AC and the sync are as they were. Tests in next-turn.test.js.
  - `turn.stunned`: what stunned took as the turn started, for `O.actionPool(conds, turn)` (give it the turn too). App: `pool` is the turn shown, `poolNow` you as you stand (reactions, notes).
  - `act()` always does the real card. `changeHands(what, row, hands, { now, planKey })` plans unless `now` is set.
  - `O.movePlanned`; `O.contextOf` builds assess's ctx from a tracker. `newTurn` in app.js drops done steps.
- Rebuilds:
  - `C.BUILD` (character.js) stamps `built` on each character. **Raise it whenever character.js adds or fixes
    something on the built character.**
  - The app keeps `ch.source` ({ json } or { pdf: lines }), and `rebuildOld()` (on mount) builds again any character
    with a source and an old `built`.
  - Characters with no source show in `staleNames`. A missing classDc marks the ones from before BUILD existed.
- Crit spec on targets: `O.CRIT_SPEC_EFFECT` (sword, spear, flail, hammer, bow ask; brawling, firearm and sling save),
  `O.critSpecEffect(group, ch)`, and `O.applyCritSpec(tr, id, group, ch, saveDegree)`. The app uses buttons in the
  log's spec block (`specEffect`, `specTarget`, `rollSpecSave`, `applySpec`, `e.specDone`). Never automatic, since
  the sources can be limited to some weapons.
- Targets: `tracker.targets` = [{ id, name, ac, fortitude, reflex, will, perception (modifiers; null when unknown),
  hp, maxHp, conditions }], plus `tracker.targetId`.
  - Engine helpers: `O.addTarget` / `updateTarget` / `removeTarget` / `pickTarget` / `targetConditions(tr, id, fn)` /
    `hurtTarget` / `targetTurnEnded`.
  - `O.vsOf(o)` gives 'ac' or the skill action's vs. `O.targetDc(t, vs)` gives { dc, base, mods, label }, lowered by
    R.conditionModifiers. `O.targetSave`, `O.needed(bonus, dc)`.
  - `O.applyToTarget(tr, id, skillAction, degree)` uses `targetEffects` and `applyConds`. applyConds is shared with
    applyOutcome; its `against` is the target's wording.
  - Timers: target timers count the player's turns (`tickTargets` in newTurn/endTurn). endEncounter clears the targets.
  - App:
    - `dcFor(o)`: the typed DC (`manualDc()`) wins, else the target's. rollCheck stamps targetId/targetName.
    - `resolve()` applies to `e.targetId`.
    - `targetLine(c)` on cards; `rollTargetSave(e)` on save spells; `hurtTarget(t, n, kind, e)` from the log.
- Strike activities: `O.strikeActivity(o, ch)` reads one from its text (MAKES_STRIKES) and gives count, each,
  mapAdd, samePenalty, secondPenalty, melee/ranged/unarmed, twoHanded, eachWeapon, extraDice, rollTwice, finisher,
  and the hit/crit sentences. It is null for Strikes, spells, skill actions, reactions and options with the attack
  trait.
  - `activityWeapons` gives the fitting Strikes with inHand. `activityBlock` is the assess reason.
  - `activityStrikes(o, ch, tracker, pick)` gives `{ activity, weapons, strikes: [{ i, weapon, bonus, mods, damage }],
    mapAdd, lowered }`. `lowered` names a passive that makes it count as one attack (Furious Focus).
  - `activityOutcome(o, degree, ch)` gives the result line or the hit/crit sentences.
  - App: `activityPick` (in ROOT_DATA), `activityViews`, `actView(c)` (a plan step's `view.act` first), and
    `useActivity`, which `use()` calls first. It passes `attacks: av.mapAdd` to O.use. Log entries carry
    `activityId`, and `attackResult` adds `outcome.activity`. `rollCheck`'s 6th argument rolls twice for fortune.
- MAP: `O.attackCount(o)`: 1 for the attack trait, the Strikes an activity makes ("Make two Strikes" → 2), 0 for
  reactions. `use` adds it; `O.giveBackAction` (spent pip clicked) takes one action off the last option that cost one
  (`turn.spent`, beside `turn.used`; worked out from costs for an old turn) and its count once all its actions are back. The app's
  `adjustAttacks(±1)` drives the − and + by the count.
- Settings: `DEFAULT_PREFS` in app.js (planTurn, reminders, traits, cardStyle, side, log, showText, hideBlocked,
  freeHands, theme, sortBy, spellRows, hideUntrained, reactCol, dicePlus, diceShow, targetSaves,
  reactW, reactH, enemyBorder, favorites, cardWidth, cardFont, cardPad, panels, targetNumbers, portraitOpacity,
  hiddenGear, favStrip, reminderChips, turnRollsOnly, rollHighlight, quickMoves, tourSeen). `upgradePrefs` brings saved ones up to date (compact → cardStyle, side/footer → panels, the first
  slider defaults → the new ones). `FIRST_LOOK` is what panels, favStrip, quickMoves and rollHighlight were by default before 24 December 2026: `hasFirstLook`
  (settings with `turnWide: false`, a pref that is gone, and all four as they were) gives way to the new ones, and `newLook` says so once, with `firstLook()` to go back.
  A new default for something players can already see needs the same care.
  reactColOn needs planTurn too. Options with `type: 'range'` (min, max, step, unit) are sliders; `defaultOf(key)`.
  The card sliders reach the CSS through `cardVars` (watched onto `<html>`): `--card-w` (grid minmax, plan step
  width), `--card-zoom` (`zoom` on .card / .card-line / .spell-row, so the text grows while the card keeps its
  column) and `--cp` (padding multiplier). The panel is the GM Aid's shape: pages
  (`SETTINGS_PAGES`: key, icon, label, options [{ key, label, hint, needs, off }], extra = prefs the page's own
  markup sets, for `pageChanged`) down the left (`settingsTab`), switches on the right. Cards, Colours and Owlbear
  Rodeo add their own markup in index.html. `cardStyle` is 'full' | 'compact' | 'line' (an old saved `compact: true`
  becomes 'compact').
- Dying: `O.afterHp(conds, before, after, { hurt, crit })`, `O.recover(conds, degree)`, `O.heroicRecovery` (pure, on
  R.dyingOnDown / deathAt / recoveryDc / afterRecovery). app.js runs afterHp in `applyHp` and `syncFromRoom` (logLife
  logs it, with a downCrit button: critDown), `recoveryCheck()` after newTurn (withD20s), and up from 0 in newDay.
  Hero points: `tracker.heroPoints` (`O.heroPoints`, 1 by default); `heroReroll(e)` uses `e.check` ({ bonus, label },
  stored by rollCheck) and changes the entry in place.
  `isOpen(id)` flips the card's open state when showText is on.
- Cards: `sections()` filters (blocked, untrained skills via `C.skillRank`) and sorts
  with `O.sortCards` (modifier / alpha / level). Spell sections carry `subs` by `O.spellRankOf`. `ch.skillRanks` is
  built in character.js (`skillRanksOf`; raise `BUILD` when what a character holds changes, so saved ones rebuild).
  The card component's `row` prop draws a spell as `.spell-row`. `v-hold` (app.js directive) is right-click plus a
  touch long-press; use it instead of `@contextmenu`.
- HP and conditions panel: `.hp-in` (parseHp: -n damage, +n heal, n set, tn temp) and `.temp-box` (`applyHp`
  'setTemp'); conditions as the GM Aid's bars: badges for the ones on you (`condChips`) and a + palette of every
  one (`condPaletteList`, `QUICK_CONDITIONS` first; `toggleCondPalette` places it position: fixed, since the side
  column scrolls), both through `quickCond(key, lower)`.
- This turn, the Reactions column and the roll highlight are one `<teleport defer>` to `#turn-slot`, across the whole page above the columns (always; there is no switch for it).
  `.react-col` uses `contain: size` so it takes the bar's height and scrolls. Off-turn Strikes: `O.offTurnStrikes`
  (no MAP, or `tracker.readied.attacks` after Ready; ON_USE 'ready' sets it, newTurn/endEncounter drop it).
- Colour schemes: `THEMES` in app.js (bone, and the GM Aid's midnight, ember, frost, verdant, crimson, parchment).
  The watcher on `prefs.theme` sets `data-theme` on `<html>`. The colours are `:root[data-theme=...]` blocks in
  styles.css, on this app's own variable names (--ink is the page, --surface the panels, --bone the text, --gold the
  accent). Don't hard-code colours: use a variable (--gold-ink, --amber-dim, --garnet-text, --top-bg, --plan-bg were
  added for that), or parchment (light) breaks.
- Swap (Player Core Interact): `interact(tr, free, hand)` in options.js remembers the last Draw or Stow in
  `turn.lastHand` ({ what, id, at }). A Draw after a Stow (or the reverse) of another item, with `turn.last` still
  'core:interact' and no action spent since, costs nothing; `draw`/`stow` then return `swap: true`. Drop and
  giveBackAction clear lastHand; picking up off the ground makes no Swap. `swapHands(tr, ch, drawHand, stowId)` does
  a Draw-then-Stow with no free hand (Stow first). planTurn marks both steps' `o.swap` and source; the app's
  `changeHands` does both steps on "Do it" for that case.
- Kind filter and dimming: `O.KINDS` / `O.kindOf(o)` (core → standard, Strike or Item → gear, else class); the app's
  `kindFilter` (not saved). `tracker.dimmed` = [option ids], toggled by `O.toggleDim` (app `toggleDim`), cleared by
  endEncounter; `sections` puts dimmed cards last.
- A card's right-click (v-hold) calls `cardMenuAt(ev, o)`, which opens `cardMenu` ({ o, x, y }, position: fixed, in
  the root template; a click elsewhere, a scroll or Esc closes it): Pin to favorites (`toggleFav`), Dim
  (`toggleDim`), and the rules text, or with Line cards the whole card (`expand`).
- Favorites: `prefs.favorites` = { characterId: [option ids] } (in prefs, so not undone and kept by resetPrefs);
  `favSet`, `favCount`, `isFav`. View 'fav' in `sections` lists them in one `FAV_GROUP` section with no hiding;
  each card carries `gc-<group>` (`--gc`) so `.g-fav` keeps its group colour. The Reactions column shows only the
  favorite reactions (`reactionCards`); `allReactions` decides whether the column shows, and the grid keeps every
  reaction.
- Line cards (cardStyle 'line'): the card component's `asLine` draws `.card-line` (grid and Reactions column, never a
  This turn step). `cardSummary(c)` gives the numbers ("+11 2d4+4b", "35 ft" by `moveSpeed` from `sheet.speeds`,
  a skill's bonus and vs, a spell's save, range, damage, slots); `open['x:' + id]` (`isExpanded`/`expand`) shows the
  whole card, with a ⌃ in its header to go back. `.grid.lines` is the narrower grid; an expanded card stays in its
  column (it grows down).
- Effects: `shared/src/effects.js` (`PF2EEffects`, `O.EF`), kept in `tracker.effects` (older trackers have none: use `|| []`).
  - Record: `{ id, key?, label, source, mods: [{ type, value, targets, when? }], once?, armed?, until?: { at, left, length },
    day?, encounter?, note? }`. Targets are the GM Aid's names (rules.js `effectApplies`; the narrower strikes, unarmed,
    dexattack, lore, spelldc, dcs are only here). `flatten(e)` gives the GM Aid's one-modifier records, for syncing.
    A `once` effect or a `when` modifier counts only while `armed`; `spend` takes it after a roll it counted on.
    `length` (the whole duration, in rounds) of 100 or more outlives endEncounter.
  - `LIST` is the built-in ones (versions by rank or grade); its test reads the values against spells.json and gear.json.
  - Every number of the character's own goes through `O.statWith(base, target, { character, conditions, effects }, extra)`
    (rollFor, defenses, `spellDc`, `classDc`, `damageWith`): don't call `R.conditionModifiers` for the player elsewhere.
    `strikeView`'s damage already has conditions and effects in it (`mods` says what); never add them at roll time.
  - `O.use` spends switched-on effects (not with `more.fixed`), so planTurn shows it; Roll only, rollStat and off-turn
    Strikes call `spendFx` / `spendEffects` with `O.rollTargets`. `assess` gives `offers` (the switches); `effectReport` is
    the panel's (state on / part / off / switch, with why). `O.cardEffect` is the log's Put on me (`e.effect`).
  - Item bonuses: `ch.itemBonuses` (character.js `itemBonusesOf`, BUILD 11): what gear already put in each number, and
    `unsure`. statWith counts only what an item effect gives above it.
  - App: `fxReport`, `fxList`, `fxAdd` (the window: { search, form }), `fxOpen`, `putFx`, `statOffers`. The window shows `prefs.fxPins` until `fxAdd.all` or a
    search (`EF.browse`). `O.shieldMods` is what a raised shield gives AC (and Reflex with Reflexive Shield, `m.needs` in LIST).
- Gear, part 1 (BUILD 18; tests in gear.test.js): `ch.gear` = { from, items, bags, coins } is the import's (character.js `gearOf`, `itemRecord`
  with `GEAR_NAMES` for older names). `tracker.gear` = { items: { key: { n?, place?, invested?, bulk?, was } }, coins?, coinsWere? } is the player's
  layer over it (`player/src/gear.js`, `BLGear`): only what differs, with `was` = what the import said when it was changed, for the
  differences on a re-import. `G.view(ch, tracker, { coinBulk, held })` is all the tab shows. An item's `place` is 'worn', 'carried' or 'in:<bag id>'; `card` ties
  a weapon or shield to its id in `tracker.held` ("in hand" is never stored here). A JSON's "Invested" is on every item: ignore it. Decided with the user:
  their change wins over a new import, which they confirm; attacks use up bombs and ammunition, with a setting (on by default) that leaves mundane ammunition out.
- Gear, part 2 (tests in gear-hands.test.js): `itemsOf` also gives the rest of the gear (kind 'item', id `G.idOf(i)` = 'gear:' + key; a card's item keeps the
  card's id), so draw / stow / drop / planTurn work on it. `G.reach(ch, tracker, id)` = { bag, actions, hands }: a bag takes both hands, a worn
  backpack (usage 'wornbackpack') two actions, and neither makes a Swap. An item in hand keeps its `place` (Stow puts it back there). Change a count with
  `O.setGearCount`, not `G.setCount`: at none it leaves the hands. assess reads `ctx.gear`. options.js needs gear.js, so the page loads that first.
  App: `handRows` (the panel's list), `drawGroups` (its menu), `handCost`, `gearRowFor`.
- Gear, part 3: consumables (BUILD 19; tests in consumables.test.js). `player/src/consumables.js` (`BLConsumables`, `U` in character.js; the page loads it first) is pure:
  `activation`, `healing`, `temp`, `bonuses` (a form for the effect window) and `card(i, splitText, key)`. Cards are in `ch.options`: id 'use:' + gear key, group 'item' ("Items"; 'gear' is the
  Gear tab's view) or 'reaction', `o.item` = { key, usage, affixed, time?, fx? }, `o.ability.to` 'any' (you or an ally) or 'me'.
  - assess blocks one that is used up or not in hand; `O.drawFirst(o, view, ctx, free)` is what a Draw needs when that is all that's missing. `use` takes one off the count
    (not with `more.keepItems`) and puts `more.useId` in `tracker.takenOff`, which the log's Put 1 back reads (so Undo covers it).
  - App: `allCards` is every card, `cards` leaves out the used-up items; `lookOf(c)` ('draw'), `drawAndUse`, `drawsAndUses`, `itemBack`.
- Gear, part 4: item damage, bombs, ammunition, dragging (BUILD 20; tests in munitions.test.js). gear.json weapons have `ammo` (Foundry's base type), ammunition `fits`, bombs `splash`,
  `persistent`, `attackBonus`.
  - `U.harm(item)` = { damage, save, dc, said }: only a text with one save the user doesn't make. It is the card's `o.ability`; `saveDc` gives an item's DC as it is.
  - Bombs: a Strike with `strike.bomb` (character.js `thrownOrShot`, or `bombStrike` for one only in the equipment, JSON only), damage from `U.bombDamage`. Its gear item has `card`.
  - Ammunition: `strike.ammo`, `U.shotBy`. A special one's card (`o.item.ammo`, its save in `o.item.shot`) sets `turn.ammo`; the next fitting shot spends it. `O.shotsOf(tracker, ch,
    weapons, { countAmmo })` says what the Strikes use up, `O.spendShots` takes it (`use` calls it; the app does for off-turn Strikes), each as `useId:<n>` in `takenOff`. `countAmmo` = !prefs.waveAmmo.
    App: `noteShots`, `shotLands`, `ammoLine`.
  - By hand in player/data/abilities.json: `effect` ({ lasts, mods, note, bare, fast }). An effect with no `mods` (`bare`) only keeps time: it isn't sent to the GM Aid or to allies.
  - Dragging in the tab: `gearDrag`, `canDrop(to)`, `gearOver`, `gearDrop`; `to` is a group's key ('held', 'ground', 'worn', 'carried', 'in:<bag>').
- Gear, part 5: adding from the catalogue (BUILD 21, `ch.weaponRanks`; tests in catalogue.test.js). `tracker.gear.added` = [{ key: 'a:<slug>', name, place }], its count in `tracker.gear.items`.
  - `C.withGear(ch, added, book)` puts them (none of each) and their cards on a copy of the character. The app's `character` is that copy; `baseCharacter` is the one built from the file.
    **Save or rebuild from `baseCharacter`** (or `characters`), never from `character`, or added items end up in the import.
  - `gearBook` ({ name: C.bookEntry }, saved with the store, outside Undo) holds their records, so the page opens without loading gear.json. `fillBook` gets the missing ones and an older BUILD's.
  - gear.js: `add`, `buy`, `remove`, `sameAs`, `priceOf`, `costOf`, `pay`, `browse`. App: `catalog` (the window), `catalogRows`, `addGear(row, paid)`, `removeGear`.
- Archives of Nethys links (tests in archives.test.js and shared/test/archives-list.test.js). `player/src/archives.js` (`BLArchives`, `AR`, pure): `read(text)` = null (words) | { page, id } | { error }; `find(list, gear, link)` =
  { rows, side, says } | null; `urlFor(list, names)` (an old item on an old page gets `&NoRedirect=1`). Page types number separately, so a page is always 'Equipment 2943'. The page contacts nothing.
  - `shared/data/reference/archives.json` = { items: [[our name, page, 1 when both are the old version]], pages: { page: [item numbers] }, linked (the other version's items, for a renamed one), old, new }. App: `loadPages` fetches it only when a
    link is pasted or an item opened (`catalog.pages`, `pagesIn`, `CATALOG.pages`); `catalogLink`, `linkFound`. **Ship only page types, numbers, old/new and our names**: no text from the Archives.
  - Made by `npm run import-archives -- <folder> [--report <file>]` from the weapons, armor, shields and equipment folders of github.com/devonjones/PFSRD2-Data (as of 22 December 2026; no licence stated for the dataset). Run it again after
    gear.json changes or the dataset grows. On Windows its checkout fails (a file name with a line break): clone with `--filter=blob:none --no-checkout`, then `git archive HEAD:<folder>` for each. It matches the same name and (level or book), never by likeness;
    names that differ go in `shared/scripts/archives-by-hand.json`, whose book and level are checked too.
  - The user's choice: nothing is collected from the Archives themselves (they publish no terms on it). Known gap: the newest books, and reprints with new page numbers (Impossible Magic, Season of Ghosts) whose new links don't match.
- Gear, part 6: importing again (tests in gear-reimport.test.js). `G.differences(ch with its added items, tracker, the character before)` = rows of kind 'item', 'both' (added here, in the file now), 'gone'
  or 'coins'; `G.settle(tracker, ch, rows, picks)` applies 'mine' (the default), 'file' or 'sum' and measures what is kept against the new file (`was`). addCharacter settles with yours at once and
  opens `gearDiff`; `settleGear` puts in the picks as one Undo step. A rebuild (`rebuildOld`, a class pick) asks nothing.
- Gear recalculation, part 1 (BUILD 22; tests in recalc.test.js): `player/src/recalc.js` (`BLRecalc`, `RC`, pure; the page loads it before character.js) rebuilds attack, flat damage, AC and
  saves from their parts. A changed number is to be imported + (maths with the new gear - maths with the imported gear), so a file's oddities stay.
  - `ch.maths` = { abp, weapons, armor, saves (proficiency without the level; null from a PDF: never guess), named, status, special, thief } (`factsOf`).
  - Automatic Bonus Progression (`RC.abp(ch, tracker)`; the user's characters have it): potency, striking, armor and save bonuses come from the level (`abpAt`), not runes, and items' own item bonuses don't
    count. The file tells (`abpIn`: a JSON's "Potency Bonus", a PDF's "ABP Skill"); `tracker.gear.abp` is the player's own answer.
  - gear.json has an armor's `strength`, an item's built-in `runes`, and `bonuses` ([{ to, value (a number or a formula on @actor.level), when: true if it doesn't always count }]).
  - A JSON's `speedBonus` has the armor's Speed penalty in it already (seen on one character).
- Gear recalculation, part 2: Strikes for added weapons (BUILD 23; tests in new-weapons.test.js). `C.withGear(ch, added, book, { layer: tracker.gear, auto: prefs.autoGear })` calls `weaponStrikes`; the
  app's `character` cache must know everything that goes in (added, any left, `prof`, `abp`, the switch).
  - The card's id is 'gear:' + the item's key, the id it has in `tracker.held` anyway, so it stays in hand when its card comes or goes (the switch, an older save). `strike.how` = { prof, attack, flat, dice,
    abp } is where its numbers come from; `i.numbers` / `i.prof` on the item are there with no card too. A combination weapon's melee half has `strike.modeOf`: not a thing to hold, but in `loadout().weapons` (`of`).
  - `RC.proficiency(facts, rec, tracker.gear.prof)` = { rank | null, by, cat, why, ask }. `prof` = { cats (a PDF's, by category), named (one weapon, over anything) } is the player's (`RC.setProficiency`). Feats'
    `familiar` and weapons' `base` in the reference lists are Foundry's (importer.js `familiarOf`). `ch.maths` also has `familiar`, `groups` (a fighter's, told from the weapon the file names), `guns`, `bombs`, `hint`.
  - The GM Aid is sent `baseCharacter.itemBonuses`, never the ones with added weapons. Handwraps wait for part 4.
- Gear recalculation, part 3: armor and shields (BUILD 24; tests in armor.test.js). An armor item has `i.armor` (`RC.armorFacts`: category, ac, dexCap, penalties, strength, potency, resilient), from the import too.
  - `RC.dress(ch, G.itemsOf(...), tracker.gear, prefs.autoGear)` runs after withGear in the app's `character` (`dressed`). Wearing what the file has returns **the same object**. Otherwise a copy with new sheet.ac, saves,
    speeds, `itemBonuses`, `unarmored`, and `ch.wear` (its header lists the fields; app `wear` puts it in words). The cache signature has each suit's count, place and investing in it.
  - A rank is the file's; from a PDF the same category's is what its AC leaves over, another category's is asked (`wear.ask`, `tracker.gear.prof.cats`). `wear.cant`: the file's armor isn't in the item list.
  - Check penalties are modifiers (`RC.armorCheck` in rollFor), never with the attack trait, and never given back: the import's skill numbers don't have them. `G.wear` puts one suit on and the others off.
  - An added shield is in `ch.shields` (id 'gear:' + key, `speedPenalty`: options.js `shieldSpeed`). `prefs.gearTold`: which characters have had the one-time notice.
- Gear recalculation, part 4: runes (BUILD 25; tests in runes.test.js). A weapon or armor item has `i.runes` ({ potency, striking | resilient, property: [names] }) and `i.plain` (its name without them), from `RC.readRunes` (the file's own list, the
  name, or a listed magic item's), also in `gearBook` for added ones. The player's are `tracker.gear.items[key].runes`; itemsOf then gives `fileRunes`, `fileName`, `fileArmor` and the new name. Compare runes with `RC.sameRunes`, names with `RC.runeKey`.
  - `RC.reforge(ch, items, layer, auto)` runs before dress (app `dressed`): the file's Strikes moved by the difference (`restrike`, `strike.runed`), `ch.runed` for the tab. `i.strikes` = the Strike cards of an item. Handwraps are `i.wraps`; unarmed Strikes have
    `strike.unarmed` and the file's `strike.runes` (Pathbuilder keeps the handwraps' runes on the Fist).
  - `G.setRunes(tracker, ch, key, runes, cost)` splits one off a stack (an added item, `freeKey`: 'a:bola:2'), `G.runesCost`, `RC.runeFits`. App: `runeEdit` (the picker), `runeView`, `etchRunes`. `gear.js` needs recalc.js.
  - A file whose rune changed gives the item another key, so a change on it is lost at a re-import: part 6 matches by the base name.
- Gear recalculation, part 5: worn items (BUILD 26, `i.bonuses` on gear items; tests in worn.test.js). `RC.outfit(ch, items, layer, auto)` runs last in the app's `dressed`: sheet skills, perception, saves, ac, speeds and `itemBonuses` moved, and
  `ch.worn` = { stats: { key: { value, was, now, gain, from, lost } }, notes, loose (untrained skills, read by `C.skillBonus`), off }. What the file wears stays as the file has it (counted or not); only what changed is weighed.
  - `RC.bonusesOn(ch, i, abpOn)` gives each bonus a state: on, off, abp, when, hand, told. App: `bonusLines`, `wornView`, `sometimesOf` / `putSwitch` (an ordinary effect with `when`, source 'Your gear'), `e.stat` on log entries for `baseSays`.
- Gear recalculation, part 6: importing again (tests in gear-reimport.test.js). `G.carry(tracker, the character before, the new one)` comes first (addCharacter, before differences and settle): it moves the layer's keys, bags,
  hands and `turn.ammo` to the new file's items, matched by `pairs` (same name and place, same name, then the same weapon or armor under its runes, the most alike first). An orphan whose key another item has now ends in '~'
  until settle. Weapon cards are `strike:s<n>`, their place in the file, so what is in hand needs it as well. A 'gone' row also comes for an item with the player's runes.
- The major tabs (tests in pages.test.js): `prefs.page` ('actions' | 'gear' | 'spells' | 'skills' | 'details', app `page`, `MAIN_TABS`); `prefs.view` is only the Actions tab's own row. Passives have no tab
  there: `sections` lists them only for a search. `player/src/pages.js` (`BLPages`, `PG`, pure) works out what Spells, Skills and Details show; their computeds are empty while their tab is closed.
  - `tracker.skillRanks`: ranks the player gave where the file (a PDF) doesn't tell, put on the app's `character` by `PG.withRanks` (`gearedCharacter` is the one before that).
  - Another price: `G.buy(..., price)` in copper, `G.costAt` (a percentage), `G.readMoney`; app `catalog.price`, `catalog.percent`.
- Staves and wands (BUILD 30; tests in staves.test.js): `player/src/staves.js` (`BLStaves`, `SV`; the page loads it after gear.js and before character.js). Cards are `o.staff` / `o.wand` = { key: the item's }, ids
  'staff:<item key>:<rank>:<spell>', no `spell.ci`, so `spellUse` leaves them out: `SV.casting` is what assess and use go by. Charges and castings are in `tracker.spells.used` under 'staff:<key>' and 'wand:<key>'
  (a night's rest clears them); `tracker.staff` = { key, slot }, `tracker.wands` = { key: { spell, rank, broken, over } }. A staff's list is read from its item text (`readStaff`), at import or into `gearBook` (`staff`);
  a wand's spell record is in `gearBook` as 'spell:<name>' (`C.withWands`). Not for a Spellstrike (`carriedSpells`).
- Automation (the user asked, 22 December 2026): **whatever the app does by itself gets a switch on Settings' Automation page** (`SETTINGS_PAGES` 'automation', prefs `auto...`), so a
  player picks what to do by hand. Off, the app still says what to do, with a button where it can. Damage, healing and effects start off; counts and bookkeeping start on.
  `more.keepSlots` / `keepItems` (use, planTurn), `doForMe`, `giveHealed`, `e.outcome.waits` + `putResult`, `lifeAfter`. No switch yet: thrall counts, the automatic turn start.
- The gear list alone from Foundry: `npm run import-reference -- <packs/pf2e> --only gear` (the whole pf2e folder: some texts come from other packs).
- Sharing with the GM Aid: `shared/src/pc-sync.js` (`PF2EPcSync`: the messages and their checks; the GM Aid's
  `obr-bridge/pc-sync.js` must stay the same file) and `player/src/gm-sync.js` (`BLGmSync`, pure).
  - `GS.merge(base, theirs, tracker)` is a three-way merge against `gmBase[character id]` = `{ key, state }`, what the two
    last agreed on (saved with the store, outside Undo). `syncGm` merges the room's state into the undo list too.
  - `GS.diff` gives what to send; `sendToGm` has one `gmPending` at a time, and the token's PC state is ignored until its
    `ack` has that id. The `gmSignature` watcher starts it.
  - An effect's rounds left are never compared or sent (`gmCounts`: newTurn / endTurn don't tick effects). `turn.frightDone`:
    the GM lowered frightened already. While `gmSynced`, syncFromRoom takes dying and wounded from the GM Aid, not afterHp.
  - Effects gain `gm`, `by`, `byName`. Only `R.CONDITIONS` keys are sent; EXTRA_CONDITIONS stay here.
  - Allies: `OB.allies`, `allyRows`, `openGive` / `giveNow` / `sendAlly` / `endGiven`; LIST's `many` starts everyone ticked. The
    companion fills in the keys from the tokens (`sendShared`), never from the page.
- Healing: `O.healSpell(o, ch, { castRank, actions })` is every healing spell but Harm and Heal (`vitalCast`). `healFor` (data,
  in ROOT_DATA: 'me' or an ally's id) is who it is for, picked in Allies or on a card (`healsOne`). `healAmountOf(e)` is what an
  entry's roll came to; the `heal-btns` component gives it out (`healPicked`, `healMe`, `openGive`). `hl.cast` puts a healing
  spell just cast in the highlight (row kind 'cast').
- What went into a check: `O.rollParts(roll, effects)` → `{ base, mods: [{ label, value, type, from, applied, why }] }`; rollCheck
  keeps `base`, `mods` and `against` (a target's DC lowered by its conditions) on the entry. Shown by the `roll-parts` component
  in the highlight and by `partsLine` on done This turn steps.
- Hit points: `O.parseHp(text)` ("-7", "+5", "30", "=30", "t5") and `O.applyHp(hp, max, kind, n)`. The side panel's
  Hit points box shows them; the header's HP stat only shows with the side panel and the bottom bar off.
- Panels (prefs.panels 'side' | 'bottom' | 'none'; computeds `sideOn`, `footOn`): Hit points, States, Hands and
  Spells are `<teleport defer>`s to `#foot-*` (in `footer.foot-bar`, always in the page, `v-show`) or `#side-*` in
  the side panel. `watchFoot` (mounted, updated) keeps the bar's height in `--foot-h`, which the layout's padding,
  the sticky columns' max-height and the toast allow for. No backdrop-filter on the bar: it would trap the condition
  palette (position: fixed), which opens upwards from the bar. AC, saves and Perception are the `stat-chips`
  component (forwarded like option-card): in the header, or in the bar's Hit points panel when footOn.
- Hands panel: `shownGear` drops what `prefs.hiddenGear[activeId]` hides (`hideGear` on right-click, `unhideGear`),
  unless it is in hand. `.hands-head` holds the title and hand slots (one line in the bar). `prefs.footMin`
  (`.foot-bar.min`, the ▾ `.foot-min` button) hides all but `.hands-head`, and shows `.foot-hp-mini`.
- `watchBars` (mounted, updated) keeps the heights of the header and the turn bar in `--top-h` and `--turn-h`: the turn bar and the sticky
  columns stick under them. Use those, never a fixed offset (the header wraps on narrower windows). Order: header 30, turn bar 15, the Top bar 14.
- option-card's `line` prop: one line whatever the card style (the Reactions column's cards).
- `moveSpeed(o)`: how far a move action goes (actions.json's distances, the sheet's Speeds), on line cards and in the
  card header (`.dist`); conditions from `ctx` (encumbered −10, immobile 0 ft), `speedNote`/`distCut` colour it.
- sections(): `hide()` gives each section `why` ({ blocked, untrained, niche }), `hidden`, `reveal`
  (`open['hid:' + key]`, toggled by the count button). `shownSections` puts a section with every card hidden last
  (`O.hiddenLast`).
- Quick chip (prefs.quickMoves, `.quick-moves` in the planbar): `quickMoves` (cards for the held weapons' Strikes,
  Stride, Step), `quickStrike` (`quickPick` lists the Strikes when there are two). Settings switches with `needs` show
  only when `optShown(o)` ('portrait', 'spells' or another pref on). prefs.hideNiche: NICHE_ACTIONS left out of
  sections() unless searched or a favorite.
- Strike names go through the shared `combat.js` `shortWeaponName` (character.js; index.html loads combat.js before
  it). BUILD 5. `O.strikeView` adds `traitDamage`: backstabber (precision, on by itself against an off-guard
  `currentTarget`, else an extras switch 'backstabber'), forceful (`turn.attacks`, on your turn) and twin.
  `turn.struck` ([{ id, name, target, by }], from `O.use`, `more.weapons` for an activity's Strikes; giveBackAction
  drops the last option's) feeds twin and sweep (`sweeps`, a +1 circumstance mod in `rollFor`; ctx.targetId).
  OFF_GUARD_EXTRAS: Sneak Attack on in `extrasOn` while `targetOffGuard(tracker)`.
- 3rd action view ('third'): `O.thirdAction(o)` (options.js: THIRD_ACTIONS by name, then bravado / stance / 1-action
  defense; never the attack trait) picks the cards and gives the `.why.third` line; `thirdHot` (2+ attacks) lights
  the tab. Trait tooltips: character.js looks a trait up without its die ("deadly-d10" → Deadly); BUILD 4.
- Hands: `O.itemsOf` always ends with the generic object (`O.OBJECT_ID` 'item:object', kind 'object', one hand), so
  every character can Draw / Stow / Drop one; `handOption` names its steps ("Draw an object").
- Saving (`player/src/store.js`, `BLStore`, tested in store.test.js): `saver(key, ls, kv)` writes each save to
  localStorage and (queued) to IndexedDB (`idbKv('bone-ledger')`, store 'kv', JSON text), records carry `savedAt`, and
  `load()` takes the newer (localStorage on a tie) and copies a localStorage-only record over. IndexedDB slower than
  OPEN_WAIT: its writes are held until the read is in, and a newer record there comes from `late()` (also kept as
  `<key>.late`); app `offerLate` puts it through offerRestore. app.js mounts once
  `SAVER.load()` and `PORTRAIT_SAVER.load()` are read (`PRELOAD`; data() reads it via readStore/readPortraits).
  `save()` waits SAVE_WAIT (ST.later; flushed on pagehide and a hidden tab) and calls `saveNow()`, which shows storeError only when neither took it. Backups: `makeBackup` / `readBackup` / `applyBackup`
  ('merge' | 'replace'); app `exportBackup(only)`, importFile sends `app: 'bone-ledger-player'` files to
  `offerRestore` (the `.restore-veil` dialog; straight in with no characters) and `restoreFrom` (before-restore state
  kept for `undoRestore`, this session; also in IndexedDB under `bone-ledger.player.before-restore`), then
  rebuildOld. `backupAt` (saved with the store) and `backupInfo` (`backupDue`: 14 days, own = not `ch.demo` /
  `example-*`) put the dot on Characters and on Export in it. `keepStorage()` (navigator.storage.persist) on a non-demo import and a restore.
  Settings page 'saving' (refreshStoreInfo on opening it). The Owlbear link code stays in localStorage only.
- Error notice: `player/src/oops.js` (`BLOops`), the page's first script, plain DOM outside Vue. It hears of the window's
  errors, unhandled rejections and scripts that don't load; `app.config.errorHandler` and the mount's catch call
  `OOPS.report(err, where)`. One notice at a time, extensions' errors left out. Its Export calls the app's `exportAll`,
  else `ST.savedBackup` (from what is saved, slim). The saved records' names are `ST.KEYS`.
- Slim saves (store.js): `saveNow` writes `ST.slimAll(savedCharacters(), C.BUILD)`: `{ id, name, level, className,
  importedAt, demo, source, slim: stamp }`, no cards. stamp = hash of `source` + ':' + `built`, so never change a
  `ch.source` in place (its hash is remembered per object): replace it. A character with no source or an old `built` is
  saved whole. The cards are in IndexedDB under `bone-ledger.player.builds` (`BUILDS = ST.builds`), written only when
  a stamp changes, and only a copy: `ST.expandAll` puts them back at load; the ones it can't are `unbuilt` (data), which
  `rebuildOld` builds from their files (`unbuiltNames` notice, Try again). Use `savedCharacters()` / `storeState()`
  for anything saved, exported or restored, so unbuilt ones aren't dropped. Anything the app puts on a character that
  character.js doesn't build must be in `slim` and `keepOwn`, or a reload loses it. BUILDS not working: characters are
  saved whole until localStorage is full. Export files stay whole; `readBackup` takes slim ones too.
- Background portrait: `portraits` ({ character id: data: URL }) saved by PORTRAIT_SAVER as `{ portraits, savedAt }` under `bone-ledger.player.portraits`,
  apart from the main store; `pickPortrait` scales it (`shrinkPicture`, PORTRAIT_MAX px, WebP) and `savePortraits`
  catches a full store. The `portraitUrl` watcher sets `--portrait` and `html.has-portrait` (body goes see-through,
  cards a little); `.portrait-bg` is fixed at z-index -1.
- Reminders: `character.js reminders(ch)` gives `{ optionId: [{ from, fromId, kind: feat|related|assurance, cost,
  text, value }] }`. It is worked out at runtime (the app's `reminders` computed), not stored. A name counts through
  `mentionRe`: a capitalised word before it makes it part of a longer name unless the word is in `PLAIN_CAPS`
  ("You", "When"...). `GRANT` sentences are skipped, and so are sources naming more than `MAX_NAMED` (5) actions.
  `ch.assurance` (`{ skill: value | null }`) is stored at import, from feats `["Assurance", "Athletics", ...]` and
  specials "Assurance (X)". The value is 10 + level + `build.proficiencies[skill]`. The app's Assurance button calls
  `use(card, undefined, { fixed })`, and `rollCheck` takes `fixed` in place of a d20.
- Class fill-in: `shared/data/reference/classes.json` (`npm run import-classes -- <packs/pf2e>`, from Foundry's classes/
  and class-features/): [{ name, source, features: [{ level, name }], choices: [{ feature, level, options }] }] (choices
  are ChoiceSets over an item tag; thresholds skipped). `assemble` takes `picks` (buildCharacter / characterFromPdf 3rd
  argument): `addFeature` (the specials loop's lookup), then `fillClass`: each choice from `choiceNamed(choice,
  specials, names)` or picks (the file wins), then every feature up to the level not seen and not a rename (all its
  sentences after the first already in a card). `ch.classChoices` = [{ feature, options, picked, by: sheet|pick|null }];
  cards carry `choiceOf` / `fromLevel`. App: `classChoicesShown`, `setClassPick` (rebuilds now; picks live in
  `ch.source.picks`, kept by `buildFrom`, rebuildOld and a re-import). libs.classes and libs.extras (loadLibs, helpers).
- Class extras: `player/data/class-extras.json` { Class: [{ level, name, text | from }] }; `addExtras` in character.js.
  from 'thralls' uses `shared/src/thralls.js` (index.html loads it before character.js): the Thralls passive and a
  `thrall:strike` card (group strike, `strike.thrall`, hold 0). `offTurnStrikes`, `activityWeapons` and `quickMoves`
  leave it out. BUILD 7.
- Pets (companions; "companion" alone in the code often means the Owlbear companion extension, so its tests are in
  `player/test/pet.test.js`): `C.companionFromPdf(lines)` gives `{ id: 'pet-<slug>', name, species, level, mature,
  hpMax, sheet }` from a stat block with the minion trait (characterFromPdf refuses one with `{ error, pet: true }`).
  `C.attachCompanions(ch, comps)` puts `ch.companions` and their cards (group 'companion') on a character: the
  character's own `Command <name>` card (`command: id`) and the pet's (`pet: id`; Strikes with `strike.pet`, hold 0;
  moves with `speed` and `matureOk`; Support with `support`). `ch.petNames` (convertBuild's `pets`) lets the app match a
  pet to its owner (`C.petOf`). The app keeps the PDFs as `ch.source.pets` [{ id, pdf }]; `buildFrom` / `withPets`
  attach them on every build, and addCharacter keeps them on a re-import. BUILD 8.
- Pet turns (options.js): `assess` and `use` hand a pet's card to `assessPet` / `usePet`. `turn.pets[id]` =
  `{ commands, after, used, mature, attacks, acted }`; `O.petStatus(ch, turn, id)` sums it up for the lane (`open`,
  `left`, `lost`, `over`). Minion rules: once per turn, 2 actions (PET_ACTIONS), used straight after the Command:
  `after` is `turn.actionsUsed` when it was given, and the actions are open only while actionsUsed still equals it
  (free actions and reactions don't move it). `commandOf(o, ch)`: a Command card's pet (also the basic Command an
  Animal with one animal companion); `use` sets a command, `giveBackAction` takes it back, `assess` blocks a second
  Command and one after the mature action; app.js `use` asks (confirm) before either, and `addStep` puts a pet step
  after that pet's last step or Command. Cards: `.paw` before every companion card's name, `.pet-card` (dashed border)
  on `o.pet` ones. The lane shows AC, saves, Perception from `comp.sheet`, unfolds (`open['pet:' + id]`) to skills,
  Speeds, senses and mods; `rollPet(p, label, bonus)` rolls them (no action). A pet's attacks count in its own
  `attacks`, not `turn.attacks`; `strikeView` gives a pet Strike its own damage; `afterStrike`/`afterHit`,
  `strikeActivity`, `thirdAction`, `offTurnStrikes`, `activityWeapons` and `quickMoves` leave pets out. Support turns on
  SE extra `support:<id>` (`extrasOf`, `SE.apply` and `SE.toggle` get `ch.companions`); `supportOff` in newTurn and
  endEncounter. App: `petLanes` / the `pet-lanes` component, `petHp` (tracker.petHp), `applyPetHp`, `addPet`,
  `removePet`; `petTokens` (OB.myToken by the pet's name, minus your token; Settings pick under
  `prefs.owlbearTokens[activeId + ':' + id]`), `petHpSignature` watched, syncFromRoom reads its token's HP. The app's
  `reminders` leave the pets' cards out (the owner's feats are about the owner's actions).
- Save upgrades: `C.saveUpgrades(ch)` gives `{ fortitude, reflex, will }` of `{ from, fromDegree, toDegree, against,
  chosen, text }`, read by `C.readSaveUpgrade(sentence)` from passives and feats (worked out at runtime, like
  reminders). The app's `saveUps`, `saveUpTip` (the chips' ▲ and tooltip) and `applySaveUps(e)` in rollStat and
  heroReroll (`e.saveStat`): an unconditional one changes `e.degree`; the rest go in `e.saveNotes`.
- Critical specialization: a Strike option's `strike` carries `weaponGroup` (gear record's group; unarmed is
  'brawling'), `potency` and `grievous` (`weaponFacts` in character.js); the character carries `classDc` (JSON only,
  else null). `options.js CRIT_SPEC` holds one short text per group. `critSpecSources(ch)` finds sentences matching
  `CRIT_SPEC_GRANT`. `critSpec(o, ch)` returns null unless there is a source or a grievous rune. `attackOutcome(o,
  degree, ch)` adds `spec` on a critical hit; the app passes the character and shows `e.outcome.spec`.
  Saved characters need importing again to get the weapon groups.
- Strike and spell outcomes: options.js now also takes the shared spells (SP) and damage-text (DT) modules, and the page
  loads `damage-text.js`. `attackOutcome(o, degree)` works for Strikes and spell attacks (`isSpellAttack`).
  `saveResults(o)` gives `{ basic, statistic, dc, onSuccess, results: [{ degree, label, text, share }] }`, using
  `SP.saveScale` for a non-basic save and `DT.SAVE_MULTIPLIER` for a basic one. `rollSpellDamage` uses
  `R.rollWeaponDamage` with no traits. `damageAfterSave` uses `DT.persistentAfterSave`. `afterHit` spends extras that
  last until a hit when the hit is picked after the roll. Log entries carry `attack`, `strikeId`/`spellId`, `damage`
  (entries), `outcome` (with `cls`, `hit`, `crit`), `save`, `rollable` and `rolled`.
- Timed conditions: a condition may carry `until: { at: 'start'|'end', left, from }`. `tick(conds, at)` runs it down;
  `newTurn` ticks 'start' and `endTurn` ticks 'end'. `endTurn` sets `turn.ended` and does nothing a second time.
  `newTurn` calls `endTurn` first when the turn hasn't ended. The page has no New turn button: app.js `autoTurn`
  (watching `turnKey`) starts it when `turn.state` becomes 'mine', once per GM Aid round (`roomRound` =
  `OB.roundOf(myToken)`, the bridge-18 `com.pf2e-gm-aid/turn` metadata; `tracker.turnRound` remembers it; the first
  round ever seen (turnRound undefined) only starts an ended turn; `encounterOver` (no turn order, no round on your
  token, linked) and End encounter set turnRound 0, so a new encounter's round 1 always starts; the decision is
  `O.turnStart`, tested), or without a round after End turn or after seeing another's turn
  (`_sawOther`). Not in a turn order: `act` calls `startIfEnded` before a non-reaction card. `turnDone` lights End turn. `isMyTurn(tracker)` is `!turn.ended`, and
  `untilFor(choice, inTurn)` uses it: "end of your next turn" is `left: 2` in your turn and 1 outside it.
  `removeCondition` keeps an auto (brought) condition that has a timer. When a timer runs out while something still
  brings the condition, `tick` makes it auto again instead of removing it. `outcomeOf` turns a skill action's `effect`
  (rounds 1 or 2) into `self: [{ add, until: 'start-next'|'end-next', from }]`. `endEncounter` removes timed
  conditions.
- Import by JSON ID: `shared/src/pathbuilder-id.js` (`PF2EPathbuilderId`, `PI` in app.js; the GM Aid's `src/pathbuilder-id.js` is the same file: change both). `read(text)` = { id } | { json } (the export's pasted text) | { error };
  `get(text, fetch)` = { json, id } | { error }. App: `importAsk` (the window; it has the file button too), `openImport`, `importById`. **Only the page itself may ask**: `pathbuilder2e.com/json.php` lets other sites' pages read it
  (`Access-Control-Allow-Origin: *`), but Cloudflare's bot check turns servers and scripts away (curl gets a 403), so never through the relay, and never with a made-up user agent. Checked live on 23 December 2026, both apps. There is no
  official API: the file import stays. A JSON ID is somebody's character: never write a real one in a test, a comment or a note.
- PDF import: `shared/src/pdf-text.js` is UMD now (`window.PF2EPdfText`). In Node, `extractLines(buffer)` uses zlib.
  In the browser, `extractLinesAsync(arrayBuffer)` first unpacks every compressed stream except images with
  DecompressionStream, then runs the same sync reader with a lookup in place of zlib (`openPdf(buf, inflate)`).
  `character.js characterFromPdf(lines, libs)` and `buildCharacter(json, libs)` both end in `assemble(build, conv, L,
  own)`. For a PDF, `pdfBuild` makes a stand-in build from the converted sheet: class from `sheet.source`, feats and
  specials from the description's "Additional ..." notes (cut at the player's "Notes:"), and shields from "Items".
  `own` is the PDF's printed abilities. Each is matched to the feats, features or actions list; if none has it, the
  card is `own:` with the PDF's text. `gearRecord(gear, name)` drops leading words ("+1 Striking") until a gear
  record matches, for hands and shields. The test `player/test/pdf-import.test.js` runs the file in a `vm` context
  with no require or Buffer, to check the browser path.
- Hands: `held` is `[{ id, hands }]` (a Strike's option id or a shield's `shield:N`); `dropped` lists ids on the ground.
  A tracker with no `held` (saved before hands existed, or `freshTracker()` with no character) gets
  `defaultLoadout(character)`. `loadout(ch, held)` works out free hands, weapons in hand and the shield that can be
  raised. `draw`, `stow`, `drop`, `regrip` return `{ tracker }` or `{ error }`. A Strike option's `strike.hands` is
  `{ hold, strike, twoHand }`, from the gear list's `usage` (character.js `handsFor`).
- Skill outcomes: `skillAction(o)` matches a card to the shared skill-actions list by name. `outcomeOf(action, degree,
  name)` gives `{ text, self, damage }`, where `self` is only what happens to the player. `applyOutcome(tracker,
  outcome)` puts it on. The app keeps the outcome on the roll's log entry: `addLog` returns the entry as the log holds
  it, so change that object, not the one you passed in.
- Requirements are checked sentence by sentence. A rule's `check` returns null (met), a reason (blocked), or
  `{ check }` (the app knows part of it and leaves the rest to the player). A sentence about the target is left on the
  card and not turned into a check.
- `player/src/app.js`: the Vue app. Screen wiring and saving (through store.js: `bone-ledger.player.v1`); rules go in
  character.js / options.js so they can be tested.
- `player/data/core-actions.json`: which basic actions everyone has, their group, skill and whether training is
  needed. Text, cost and traits come from `shared/data/reference/actions.json`. A test checks that every name resolves.
- `player/data/examples/`: demo characters (copied from the old Bone Ledger).
- The Owlbear Rodeo link (README "Owlbear Rodeo link"). Owlbear rooms send `Cross-Origin-Opener-Policy: same-origin`
  and its extension frames are storage-partitioned, so a separate Bone Ledger tab can't talk to an extension directly:
  both connect to a relay instead.
  - `player/src/owlbear.js` (`BLOwlbear`): reads the PF2e GM Aid bridge's token metadata (Stat Bubbles,
    `com.pf2e-gm-aid/link`, `com.pf2e-gm-aid/target`). `liveTargets`, `mergeLive` (live targets have id
    `live:<token id>`, `live: true`, `gmConditions`, `damage`), `damageTarget`, `myToken`, `tokenHp`, `hpUpdate`,
    `roomTokens` (what the companion sends: linked tokens only, hidden creatures never). A creature is live only
    with TARGET data that isn't `{ off: true }` (the GM Aid writes off outside a live encounter; bridge version 15). options.js `countedConditions`: a live target's
    numbers already count the GM's conditions, so only the player's others are added.
    Dead and dying: the GM Aid's conditions carry `{ key: 'dying', value: n }` and, once it's dead, `{ key: 'dead' }`.
    `liveTargets` sets `dead` (sorted last); `mergeLive` and `O.pickTarget` never leave a dead one picked
    (`removeTarget` falls back to a living one); app.js `pickTarget`, `sendDamage`, `unsentConds` refuse it and
    `syncFromRoom` flashes when the picked one dies. Labels: `O.TARGET_ONLY_CONDITIONS` (Dead, kept out of the picker)
    and `O.TARGET_CONDITION_TIPS`; the row gets `.dead`.
  - `player/src/link.js` (`BLLink`): the relay client for both ends, reconnecting. Message types are in its header.
    `link-config.js` holds the relay address (localhost: the dev relay; hosted: `RELAY`, empty until deployed).
  - `player/owlbear/`: the companion extension (background + popover pages). Owlbear joins the site's origin and the
    manifest's paths as plain strings, so the paths are whole paths from the hosted root, `/PF2e-Toolkit/player/
    owlbear/...` (the user's GitHub Pages repository, case-sensitive); serve.js rewrites them to `/player/owlbear/`
    locally. A renamed repository means editing manifest.json. A test checks the paths' shape.
    `companion-core.js` (`BLCompanion`) is the logic with Owlbear passed in, so it is tested in Node;
    `companion.js` wires it to `obr-client.js` (a trimmed copy of the GM Aid bridge's SDK-protocol client).
    It sends the room only while a Bone Ledger is there (`ledgers`, from the relay's peers or anything a ledger says), so the relay
    isn't used for nobody; a page shown again says `hello`, since one that slept may have been left out of the count.
    `turn-pulse.js` (`BLTurnPulse`): the pulse of the GM Aid's turn ring (its bridge 25), read off the ring's
    `com.pf2e-gm-aid/mark` `{ kind: 'turn', tone, size, pulse: { strength, rate } }` and drawn as a LOCAL Owlbear EFFECT
    item (Owlbear refuses effects on the shared map). Never for a GM (the bridge draws theirs) or with reduced motion.
    `shader` and `INK` are copies of the GM Aid's `pulseShader` and `RING.ink`: change both.
    `dev-room.html` plays an Owlbear room on localhost (companion.js trusts its own origin only there).
    `companion-dice.js` (`BLCompanionDice`) rolls the ledger's `roll` messages with Dice+ (source `bone-ledger`,
    answers from this tab's own connection only, one roll at a time). The companion forwards `damage` on
    `com.pf2e-gm-aid/damage` only for a token whose TARGET has `damage` 'ask'/'auto', and relays the bridge's
    `com.pf2e-gm-aid/damage-result` back. Conditions (`condition`, TARGET `condSend` ask/auto, OB.conditionTarget) go on
    `com.pf2e-gm-aid/condition` and End turn (`end-turn`, the player's pc: token) on `com.pf2e-gm-aid/end-turn`; the
    GM Aid answers all three on damage-result (ids in the companion's `sent` set). app.js: `sendTargetConds` marks
    each sent condition `sent: <id>` (mergeLive keeps conditions, not target fields); `turnSendId` for End turn: sent on 'mine' or a null turn state, the answer
    written on the log entry (`turnSend`, `sendNote`), "no answer" after 8 s. Dice+: the companion asks isReady twice
    and, once Dice+ has answered, never fails on a later silence; a roll's timeout says if the tab was hidden.
    `diceDown` lasts DICE_DOWN_MS; a fallen-back roll's log entry gets `diceNote` (`diceMiss`, picked up by addLog).
    `OB.turnInfo` has `enemy` (the active token is a GM Aid creature marked enemy): `turnFrame` 'enemy'. Changing companion files means players reload the Owlbear room.
  - Dice+ in app.js: checks go through `withD20s(checks, done)` (each d20 via `rollWith` with the bonus as the
    notation's flat number, one after another; `checkWait` blocks a second check meanwhile), then the sync
    `useNow` / `useActivity` / `rollOnlyNow` / `rollOffTurnNow` run with `pre`, which `rollCheck` uses instead of
    rolling. With Dice+ off `done(null)` runs at once. `prefs.diceShow` goes out as `target`; the companion maps it
    to Dice+'s rollTarget (everyone / dm / self; not gm_only, which rolls on the GM's screen).
    Damage notation gets its flat number from `flatOfRun` (all dice at 1, then at max: the same total less dice both
    times; or half the total less twice the dice for a crit, so Dice+ shows the roll before doubling; else 0). Damage: `rollWith(label, run, flat)` dry-runs `run(rng)` for its dice (`shared/src/remote-dice.js`, a
    copy of the GM Aid's: keep them the same), asks the companion, checks the answer, and replays `run` with
    `RD.queue`; anything wrong rolls here. `rollWaits` holds the pending rolls. `sendDamage(t, amount, e, parts)` uses
    `O.damageParts` (weapon letters written out, a save's share applied). `gmRollsSave(e)` / `pickSaveResult`: a live
    target's save is the GM's unless `prefs.targetSaves`.
  - `relay/`: `rules.js` shared by `worker.js` (Cloudflare Worker + one Durable Object per channel, hibernating
    WebSockets) and `dev-server.js` (plain Node WebSocket server, also used by the tests). Tests need Node 22+.
    Heartbeat: link.js sends text `ping` (rules.PING_MS), answered `pong` (worker: setWebSocketAutoResponse; dev
    server: by hand); a link drops a silent connection only once its relay has answered (`answers`), and `wake()`
    runs on visibilitychange / online. `rules.isStale` / `evictFor` (lastPing from getWebSocketAutoResponseTimestamp)
    free a full channel; `announce(gone)` leaves the closing socket and stale ones out of peers.
  - app.js: room changes go through `writeTracker` (saved, not on the undo list). `linkSynced` holds the HP each
    token and the page last agreed on; the `hpSignature` watcher sends local changes, `syncFromRoom` takes the
    token's when it changed there. Live targets have no HP controls (the GM's HP).
  - Turn order: ties go enemies, PCs, others, as in the GM Aid; `next` on your token's `com.pf2e-gm-aid/turn` (bridge
    22) wins over the order worked out here. `OB.turnInfo(tokens, myTokenId)` from Owlbear's Initiative Tracker metadata
    (`rodeo.owlbear.initiative-tracker/metadata`, which `roomTokens` also sends for unlinked tokens). app.js `turn`,
    `reactionTime` (reactions section first, `react-now`), `.turn-frame` (prefs.turnBorder), the tab title.
- The overhead strip (`strip/`, tests in strip/test/strip.test.js): an Owlbear extension of its own after the GM Aid's portrait strip, a test version. Pages serves it at `.../PF2e-Toolkit/strip/manifest.json`, so a push to `main` publishes it to everybody in the room. Owlbear refuses a
  manifest description of more than 128 characters (a test checks both). It keeps nothing of its own on the tokens (it changes Stat Bubbles'
  and Initiative Tracker's metadata, and names) and never contacts the relay.
  - `strip-core.js` (`OverheadStrip`, on `BLOwlbear`): `view(items, gm, { bars, who })` (the tiles; what a player may not see never leaves it), `mayEdit(item, who)`, the changes `changeHp`, `changeName`, `changeInit`, `dropInit`
    (each gives { update(s) } or { error }), `layout` (the panel's size: it takes the map's clicks and has no ground of its own to show it, so no bigger than its tiles) and `start` (the background page: `act` does what the panel asks, reading the token afresh
    and checking `mayEdit` again; `table` is the GM's setting, in the room's metadata under `ROOM`).
  - **Only a GM's strip writes to tokens** (`change`). A player's `act` is an `ask`: a broadcast `ASK` { v, id, act, token, value }, kept in `waiting` (the `?` on the tile) till the GM's `ANSWER` ({ got }, then { ok, text }; { hello } from a GM's
    strip just started makes players ask again). The GM's `heardAsk` checks it (`mayEdit` for the asker) into `asks`; `decide` applies or refuses. Who sent either is `party.getPlayers` by the broadcast's connectionId, never the message.
    No { got } within ASK_MS: the player is told no GM is there. `asks.html` is the GM's panel of them, a second popover (`ASKS`) under the strip, so one coming in never touches what is being typed there.
  - The GM Aid takes initiative changed here from its bridge 29 (its app.js `applyOwlbearInit`; it holds back its own writes meanwhile, so `dropInit` may pass the turn on). An older bridge, or its setting off, puts it back during a live encounter,
    and a maximum always: `lookBack` notices within WATCH_MS and says so.
  - `strip.js` wires its four pages (background, the panel over the map, the requests, the settings window) over a BroadcastChannel of the tab's own (its name is in sessionStorage: two tabs of one room would each do what was typed in either); it uses the companion's `obr-client.js`, which has `popover`, `viewport`, `action`, `room`, `tool` and `notify` for it. Owlbear
    can't move a panel, so any change of size or place opens it again with the same id. No `color-scheme` in strip.css, or the panel may not be see-through.
    A tile is its `.face` (the portrait) with `.cap` (its name; prefs.names) hanging under it; `#name` at the foot has one whole name with the Hit Points and is where they are changed, and the active one's `.cap` makes way for it (`aside`).
    `state.picked` = the tiles whose token this person has picked on the map (`obr.player.onChange`, its `selection`), drawn as `.picked`.
    `prefs.health` ('fill' | 'bar') is how health shows, never both. The folded strip's side symbols (strip.html `side-...`) are copies of the GM Aid's `icon-side-...`: change both.
  - The turn keys (a GM's, prefs.keys): `KEYS` are buttons beside Owlbear's tools (`bind`, there while there is a turn order), the only way an extension gets a key: `shortcut` is a key's code ('BracketRight'), as another published
    extension has it. Owlbear hears only its own page, so strip.js listens for them on the strip's pages too. `step(dir)`: with signs of a live GM Aid on the tokens (`running`) it asks the bridge on `STEP` (`com.pf2e-gm-aid/turn-step`, 'LOCAL': the same tab) and only it writes; answered
    'left', or not at all, `stepTurn` does it here. No answer isn't waited for again within DEAF_MS, and `turnSet` / `lookBack` say when the turn was put back. The GM Aid's side is `stepRequest`, `listenForSteps` and `onTurnStep`.
  - `map-names.js` (`OverheadNames`, tests in strip/test/map-names.test.js): the tiles' names under their tokens (prefs.mapNames), as LOCAL items attached to them: a PATH pill and a TEXT a line, in map units (a LABEL item is one size at any
    zoom). It is only ever given the view's tiles, and a player's pieces keep Owlbear's VISIBLE attachment, so a hidden token's name can't stay behind. Not for a token with a label (`labelled`). A change makes a name's pieces again (`key`);
    moving doesn't. Three failures and it leaves off till the next map; the settings window says why (`state.unnamed`). `textWidth` is the GM Aid's, by eye: nothing can measure Owlbear's text.
  - `strip/dev-room.html` is its stand-in room (?role=PLAYER; two tabs of it are one room; "GM Aid runs the turns" plays the putting back). Later steps, only when the user asks: health bars on the tokens and adding to the
    order (in place of Stat Bubbles and Initiative Tracker), taking in the companion.
- The GM Aid's front door (`gm-bridge/`, tests in gm-bridge/test/door.test.js; GM Aid bridge 30): the extension the room has in place of the GM Aid's own on localhost, which made every player's browser ask about their local network. Hosted with the rest, so
  a push to `main` publishes it. **Nothing a player's copy loads or asks for may name localhost** (a test checks that the address is in door.js alone).
  - `door.js` (`GMAidDoor`, Owlbear passed in): `start` (background.html) has Owlbear open `http://localhost:41749/obr/door.html` as a 0x0 popover, for a GM only. It can't fetch or frame localhost itself: Chrome wants the permission handed on by Owlbear's page, and
    Owlbear's manifests can't ask for that. The page Owlbear opens is the GM Aid's real bridge (its background.html under a new name, so an older GM Aid's isn't opened for ever). `watch` is the window.
  - They talk on the broadcast `com.pf2e-gm-aid/door`, always 'LOCAL' and only from this tab's own connection; the messages are in door.js's header. The GM Aid's side is `answerDoor` and `oneToATab` (one bridge if the room has both extensions) in its obr-bridge/bridge.js.
  - Opened again and again only where the app has answered before (localStorage `pf2e-gm-aid.door`): closing it while the browser is asking takes the question away, and a few of those make a browser refuse by itself. Else it is once, and the window's Look again.
  - `window.css` and the drawing in `pages.js` are copies of the GM Aid's `obr-bridge/bridge.css` and `popover.js`: change both. The browser pane blocks localhost inside a public page, so an end-to-end check needs a real Chrome.
- Favorites strip (prefs.favStrip, needs planTurn: `favStripOn`): `O.favoriteChips(cards, ids)` (pinned order, no
  reactions or costless cards) in `.fav-strip` at This turn's bottom left; `favAct(c, n, ev)` (a `costs` spell opens
  `favPick` over the chip, `favPickLeft`), arrows from `favScroll` (`favScrollCheck`, `watchFavRow` ResizeObserver,
  `favWheel`). The ★ toggles `prefs.view` 'fav'; the Favorites tab hides while the strip is on.
- Reminder chips (prefs.reminderChips): `.rem-chips` on full and line cards, opening `open['rem:' + id + ':' + from]`.
- Layout 'top' (`topOn`, `barOn` = top or bottom): the same `footer.foot-bar` is a `<teleport defer :disabled="!topOn">`
  to `#bar-top` (above #turn-slot), class `top` (in flow; on a phone its panels are one under the other, with no scrolling of its own). The panel teleports target `#foot-*` whenever barOn. `watchFoot`'s `_footSet` gives `--foot-h` 0 at
  the top. The condition palette opens upwards only from `.foot-bar:not(.top)`.
- My turn only (prefs.turnRollsOnly): `OB.rollsToTable(turn.state, on, ok)`; `withD20s(checks, done, opts)` and
  `rollWith(label, run, flat, opts)` take `opts.ok` (reactions, rollStat, recovery, reaction Strikes; damage follows its
  entry's `offTurnOk`, set in rollCheck as `!o || o.cost === 'reaction'`). Held rolls are made here with `keptHere()`'s
  log note. `holdDice` tints the header's `.turn-only` chip.
- Roll highlight (prefs.rollHighlight, `hlOn`): `hl` = { key, checks: [{ key, label, lo, hi, entryId, n, landed }],
  damage: { label, lo, hi, total, n, landed } }. `withD20s` with `opts.hl` calls `hlBegin` (spinning reels while Dice+
  rolls); `rollCheck` calls `hlLand(entry)` (fills a waiting reel, re-lands the same entry after a hero point, or
  starts a set; `hlBatch` joins an activity's Strikes); `rollWith` with no flat is damage: `hlDamageBegin` (range from
  dry runs) and `hlDamageLand`. `hlView` reads the log entries. The `roll-reel` component (`<template id="roll-reel">`)
  runs `player/src/reel.js` (`BLReel`: landing, blurFor, between). Grid: `.turn-row.with-hl`, the panel in the last
  column (`grid-column: -2 / -1`).
- The header (`header.top`): `home` (data; computed `onHome`, also true with no character) shows the opening screen (`section.welcome`) in place of the character, whose tracker, log, Undo and highlight stay;
  `openCharacter(id)` is how a character is opened from a list (`pick` clears the log and Undo, so not for the one already open). `charsOpen` is the Characters menu (`.chars-menu`): one menu at a time with Settings (watchers).
  On a phone both menus hang from the header itself, so it must stay positioned (`position: relative`, not static), or the Top bar is drawn over them. `roll-reel`'s `still`: a roll that had landed before the reel was drawn
  (back from Home) is just shown.
- The tutorial (tests in tour.test.js): `player/src/tour.js` (`BLTour`, `T`, pure; the page loads it after reel.js) has the steps in three `PARTS`, which of them show for a page set up like this (`tourCtx` → `T.step`, `T.move`, `T.first`), and
  where the ring and the box go (`T.ring`, `T.place`, `T.scrollBy`). **A feature that moves, or changes a name on the page, may need its step changed**: the tests check that what a step points at and writes in **bold** is still on the page.
  - App: `tour` (data: { key, was, asked }), `startTour(part)`, `tourGo(key)` (opens what the step `shows`), `endTour` (puts back the page as it was), `tourLoaded` (a character arrived: on to the next step). `followTour` places both every frame,
    straight onto the elements (refs tourRing, tourBox), not through Vue. The ring's giant shadow darkens the page and takes no clicks, so the page works behind it. It starts by itself only with no characters and `prefs.tourSeen` not set.
- The reel lands a check on its die first: `roll-reel`'s `mod` (hlView: total - natural) gives the phases slow, nat,
  mod (`.reel-mod`, RL.modText), done (`summed`). Check slots tumble 1 to 20. Under an attack, `.hl-dmg-btns`
  (`hlDamage`). End turn: `hlTurnEnd(turnDamage())` puts `hl.turn` up: `O.dealtDamage` over the log back to the last
  `O.isTurnMark` divider. A damage roll keeps its total on its source entry (`dealt`; damage entries carry `src`).
  Done This turn steps: rollCheck entries (and a save spell's) carry `planKey`; `stepRolls(key)`. `--hl-w` is logW
  (turnRowStyle). The row's divider `.turn-hsplit` is the row's own (grid-column 1 / -1); prefs.reactH is the row's
  least height now (REACT_H 100-900), on the planbar, the highlight and the Reactions column. The rolls sit in
  `.log-well` (`--log-bg`); the reel's colours are `--reel-*` (Parchment has its own dark).
- Highlight damage: `rollWith(..., { src })` → `hlDamageBegin(label, run, src)` puts the slot on the check whose
  `entryId` is src's (`check.damage`), else `hl.damage`. `hlDamageLand` sets `brk` (`O.damageBreakdown`) and
  `_hlDmgFor`; addLog then links the damage entry (`logId`) when its `src` matches. `hlView.rows` (check, its damage,
  then the rest) and `hlDamageRow` (act: send, apply, tell; done: the thin line). Turn total adds `O.sentDamage`.
- Healing checks: `O.healingCheck(o, ch, bonus)` (HEALING_CHECKS by name: Treat Wounds, Battle Medicine) gives the DC
  tiers by Medicine rank with Medic Dedication's bonus and `avg`, and `best`; `healTier`, `healFormula`, `healOutcome`.
  App: `healPick` (ROOT_DATA), `healNow(o)` (with `.tier`), `dcFor` returns the tier's DC (never the target's or the
  typed one), rollCheck stores `e.heal` and calls `healResult`; `rollHealing(e)` (rollWith `heal: true`, entry
  `healing: true`, `e.healed`); a crit fail's 1d8 goes through rollOutcomeDamage with `ally` (no `dealt`, no Send).
  hlView's check `out` (`hlOut`) is the roll under a non-attack check (healing, or `outcome.damage`). `targetLine` is
  empty for a card with no `vsOf`.
- Crits with Dice+ (prefs.critDoubleDice): `critDice(ok)`; R.rollDamage / rollWeaponDamage / O.rollSpellDamage take
  `doubleDice` (roll `doubledFormula`, flat ×2; pieces say `doubled` or `doubledDice`).
- Layout Top's bar has no backdrop-filter: a filter makes it the containing block of the fixed conditions palette.
- Revealed numbers: a live target carries `known` (OB.liveTargets: `tg.known !== false`; the GM Aid writes
  `known: false` until the GM reveals that creature kind, bridge 17). `O.numbersHidden(t)`: rollCheck sets `dcHidden`
  and no `needs`, targetLine/targetStat/tstats hide the numbers, gmRollsSave is true, rollSpecSave hides the bonus.
- Layout: `.layout` columns come from the `layoutStyle` computed (`--cols`, prefs.sideW / logW, clamped by `WIDTHS`),
  with `.vsplit` dividers (startResize / nudgeWidth / resetWidth, as in the GM Aid). The Reactions column has its own
  `.vsplit.rsplit` (prefs.reactW, `--react-w` on .turn-row) and a bottom `.hsplit` (startResizeH / setReactH,
  prefs.reactH as `.react-wrap`'s min-height, `--react-h`). The Targets panel is one
  `<teleport defer>` to `#targets-right` (top of the rolls column) or `#targets-left` (side panel) when rolls are off.

## Conventions

- Plain JavaScript, no new dependencies unless the user agrees. Nothing may load from the internet (CSP `<meta>` in
  `player/index.html`); the only outside connections (`connect-src`) are the Owlbear link's WebSocket to the relay and
  Pathbuilder, for a character asked for by its JSON ID.
- Comments are plain sentences explaining why, in the voice of the shared code (British spelling: colour, armour).
- Requirement handling: add a rule to `REQUIREMENT_RULES` in options.js when the app can know the answer for sure; set
  `unlocks: true` when meeting it is a state the turn brought about. Anything else stays a "check" for the player.
- The reference lists hold monster versions of some PC actions under the same names (Reactive Strike, Shield Block).
  Always build lookups with `BLCharacter.pcLibrary`, which drops Bestiary / Monster Core / NPC Core records.
- Edit files with the editing tools, not PowerShell `Get-Content`/`Set-Content`: Windows PowerShell reads them as
  ANSI and writes a byte-order mark.
- Add a test for each fix or feature. Player tests use `player/test/helpers.js`, which builds characters from the
  user's real level 15 fighter (`shared/test/fixtures`) and the demos. The exports there have neutral file names, and
  `names.txt` beside them says what each character is called (`nameOf` in `shared/test/private.js`): never write a real
  character's name in a test, a comment or a note.

## Checking in a browser

Run `npm run serve` in the background, open `http://localhost:8770/player/` in the browser pane at about 1600x1000.
The app instance: `document.getElementById('app').__vue_app__._container._vnode.component.proxy` (e.g.
`vm.loadDemo('bard')`, `vm.addFromJson(json)`). The user's real export can be loaded with
`fetch('../shared/test/fixtures/fighter15-pathbuilder2e.json')`.
