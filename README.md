# PF2e Toolkit

One folder for the Pathfinder 2e rules code that the GM Aid and the Bone Ledger player app share, and the rebuilt
Bone Ledger itself.

- `shared/`: the rules core: modifiers and conditions, degrees of success, dice, spells, Pathbuilder import, the rules
  reference lists, Strike extras, skill actions, and the scripts that build the data from Foundry's pf2e files.
- `player/`: **Bone Ledger (rebuild)**, the player's app: every option your character has, and which ones you can use
  right now.

The older versions are untouched and still work: the single-file Bone Ledger builds under
`Action Tracker\Bone Ledger - Build 2\`, and the GM Aid under `Monster Templates\Claude Builds\Refactored\`.

## Run it

Needs Node.js (any recent version) and nothing else: no `npm install`.

```powershell
npm run serve      # then open http://localhost:8770/player/
npm run relay      # only for the Owlbear Rodeo link, on this computer
npm test           # every shared, player and relay test
```

The page has to be opened through `npm run serve`, not by double-clicking `index.html`, because it reads the rules
data from `shared/data` next to it.

## Bone Ledger (rebuild)

**The tour.** On a first visit, a short tour starts by itself: getting a character in (or a demo), playing a turn, and
setting the page up. It points at each thing on the page, which works while the tour is open, so you can try what it
says; the layout, the cards' look and the colours can be picked right in its box. **×** or Esc leaves it. Play it again from
Settings, **Tutorial** (all of it, or from one of its three parts), or with **Take the tour** on the opening screen.

**The top of the page.** **⌂ Home** goes to the opening screen (your characters, importing one, the demos and the tour),
and back; the turn you were in waits as it was. **Characters ▾** opens to everything about loading and keeping them:
switching, **Import**, **Export**, **Pathbuilder 2e ↗** (opens Pathbuilder in a new tab) and removing the one on screen.

**Getting a character in.** In Pathbuilder 2e, choose Menu, Export JSON: it shows a **JSON ID**, a number. Click
**Characters**, **Import** here (or **Import a character** on the opening screen), type the number and press Enter. Or
click **Choose a file** there for the JSON or the PDF stat block, or pick a demo on the opening screen.
Characters and their turn state are saved in the browser and are there next time.
- **The JSON ID** needs a connection, and Pathbuilder has to answer: your browser asks it for that one character when you
  click Import, and never otherwise. If it can't be reached, click View JSON in Pathbuilder, copy all of its text and
  paste that in the same box. After changing the character in Pathbuilder, export it again and use the number it shows
  then. Conditions ticked in Pathbuilder don't come along.
Importing the same character again, from either kind of file, updates it and keeps its turn state.
- **Saving.** Each change is kept in the browser twice, in its local storage and its IndexedDB (which has far more
  room), and the newer copy is read back. So a full local storage doesn't lose anything. On your first import the app
  asks the browser to keep the data rather than clear it when space runs low (Firefox asks you). Settings, **Saving &
  backups** says how much is kept, and whether it is kept for good (**Keep it** asks again).
- **Room.** Each save holds the file a character came from and its turn state (5 to 45 KB), not its cards (some
  130 KB), so local storage has room for a hundred characters or more. The cards are kept once, in IndexedDB. If the
  browser clears those, the app builds them again from the file; should that fail (no connection), a note at the top
  names the characters, still saved, with **Try again**.
- **Backups.** **Characters**, **Export** saves a backup file (`bone-ledger-2026-12-21.json`): every character with its turn state
  and portrait, and your settings. **Import**, **Choose a file** brings one back, here or in another browser: **Add to this browser**
  (its characters join, or replace the ones of the same name; yours and your settings stay) or **Replace everything**
  (the browser becomes the backup). **Undo restore** in Settings puts back what was there, until you reload. With no
  characters yet, a backup goes straight in. Settings, Saving & backups also exports the character on screen alone
  (no settings), to move one character. Older Export files (from before) restore too.
- **Reminder.** With characters of your own (not the demos), a dot on Characters, and on Export in it, says it's been two
  weeks since the last backup, or there's never been one.
- **If something breaks:** a notice at the top of the page says so, with **Reload** and **Export backup** (which works
  even when the rest of the page doesn't) and the details to copy when you report it. Nothing is sent anywhere.
- **After an update:** the file a character came from is kept with it, so when a new version of the app builds
  characters differently, saved ones are built again by themselves.
- **Older imports:** characters imported before the file was kept show a note at the top asking you to import them
  once more.

A PDF works, but a JSON knows more, so use the JSON when you have it:
- A PDF prints the feats and actions you use in full, and only names the rest ("Additional Feats"). The app looks those
  up by name. One the rules lists don't have keeps the PDF's own text, marked "From your PDF".
- A PDF prints rules text as one run, so for a feat the lists lack, the app can't split off its trigger or requirements.
- Items with an activation (potions, wands, worn items) become cards marked "Item".
- The only shields it finds are the ones in the Items line.
- A pet's PDF (an animal companion's, a familiar's) adds the pet to its character instead: see **Companions** below.
- The header says "from a PDF" so you know which kind of file you used.
- The PDF is read in the browser. Nothing is uploaded anywhere.

**What it shows.** Every option the character has, as cards:
- one Strike per weapon, with its traits from the gear list (agile, finesse, deadly...);
- class and feat actions, including ones a class feature hands out ("You gain the Rage action"), by their Remaster
  names (Attack of Opportunity shows as Reactive Strike, Power Attack as Vicious Swing);
- spells, with their cast time as the cost, heightened damage, range, area and save DC;
- the basic actions everyone has, with the skill that rolls them;
- passive feats and features, and anything the rules data doesn't have, listed by name.

**Class features the file leaves out.** A Pathbuilder file names only some of a class's features, and a PDF names your
class choice in brackets ("Hunter's Edge (Precision)"). The app fills in the rest from the class's own list (Foundry's):
- every class feature up to your level, so a Ranger 15 gets Natural Reflexes, Warden's Endurance and the rest even when
  the PDF lists five features. One you have under its older name (Evasion, Juggernaut) isn't added a second time;
- the option you chose for your class's choice (Hybrid Study, Hunter's Edge, Rogue's Racket, Bloodline, Grim
  Fascination...), as a card with its own rules. It is read from "Hunter's Edge (Precision)", "Hunter's Edge: Flurry",
  "Thief Racket", "Gymnast Style" or the option's own name;
- when the file doesn't say which you chose, a line under the header asks ("Your file doesn't say which you chose:
  Hybrid Study [Pick one...]"). Your pick is kept with the character, through rebuilds and importing the file again;
- rules Foundry has no feature for, from `player/data/class-extras.json`: a necromancer's **Thralls** (what a thrall
  is, with what your Grim Fascination and Fatal Method change) and a **Thrall Strike** card, rolled with your spell
  attack, in Offense.

Choices Pathbuilder keeps to itself (a fighter's weapon group, the save a monk's Path to Perfection improves) aren't
asked: they stay on the card for you to read. An exemplar picks three ikons; the app asks for one.

Each card's rules text, trigger, requirements and frequency come from the shared reference lists.

**What changes as you play.** Each card is worked out live:
- **Ready**: you can use it.
- **Unlocked** (gold, and listed under "Opened up by this turn"): something this turn made it possible. Stand and Crawl
  when you're prone, Escape when you're grabbed, press actions after an attack, finishers once you have panache, Shield
  Block once your shield is raised, Aid once you've used Prepare to Aid.
- **Check** (amber): a requirement the app can't know, such as being adjacent to an enemy. It's shown for you to
  decide. Requirements about the target ("your target can't be more than one size larger") stay on the card without
  turning it amber.
- **Blocked** (red, hidden in the Now view unless you untick "Hide what I can't use"): with the reason. Not enough
  actions left, reaction used, prone or grabbed, a flourish already used, open after an attack, used up for the
  round/day, not trained, no free hand, weapon not in hand, no shield, no panache.

The rules it applies:
- **Actions:** three pips. Stunned and slowed take some away (stunned is paid off when the turn starts, and what it took stays lost for that turn), and quickened
  adds one. Paralyzed or unconscious means no actions; stunned or confused means no reaction.
- **Multiple attack penalty:** every attack-trait action counts, Trip and Grapple included, and agile weapons take less.
  The bonus on every attack card already includes it.
- **Conditions:** frightened, sickened, clumsy, enfeebled, prone and the rest change your numbers through the shared
  rules, with the usual stacking. Prone, grabbed and restrained bring off-guard along.
- **Timed conditions:** a condition can have a timer, and it comes off by itself when the time is up.
  - Set one with the ⏱ on the condition's chip. The choices are until your turn ends, until your next turn starts,
    until the end of your next turn, 2 or 3 rounds, or 1 minute. A list under the chips says how long is left ("for 3
    more rounds").
  - Outcomes set their own timers. A critically failed Feint leaves you off-guard until the end of your next turn. A
    critically failed Disarm leaves you off-guard until your next turn starts.
  - "Your next turn" counts from whether it's your turn now. After **End turn**, the coming turn is your next one.
  - A timed off-guard you get while prone outlasts standing up. If its time runs out while you're still prone, prone's
    own off-guard stays.
  - When a condition ends, the turn notes and the log say so ("Off-Guard (Feint) has ended.").
  - **End encounter** takes off every timed condition. Conditions without a timer stay until you take them off.
- **States:** Shield raised (AC goes up by the shield's bonus), Panache, Raging. Only the ones your character can have
  are offered.
- **Frequency:** "once per round" comes back on your next turn and "once per minute" when the encounter ends. "Once per 10
  minutes" and "once per hour" come back with the exploration clock (see Exploration), "once per day" at daily preparations.

**The five tabs** sit above the cards. This turn, the reactions and the rolls stay where they are on all of them.

- **Actions** has every card, with its own row of tabs and filters. A search there goes through everything, your passive abilities too.
- **Gear** is what you carry (below).
- **Spells** shows your spells as rows, with a tab for each list you cast from, then innate spells, staves and wands, focus spells and
  rituals. Each list has its DC, attack and slots. **With your spells** at the top holds the feats you use with a spell (spellshapes and
  the like) and the features to remember; what a feat says about one spell is a chip on that spell's row.
- **Skills** lists Perception, every skill and your Lores: pips and a letter for the proficiency (U, T, E, M, L), and the modifier as it is
  now. Click the modifier to roll it. That costs no action, and is checked against the DC typed at the top. The name opens the actions
  that use the skill. A PDF doesn't say how far a skill is trained (**T+**): open it to set the rank yourself.
- **Details** has your attributes, class DC, Speeds, languages, senses and resistances, and all your passive abilities.

**Staves and wands** (Spells, Staves & wands). They use your own spell DC and attack, and have to be in hand. A spell from one has to be on
your spell list: the app doesn't check that.

- **A staff** in your gear brings the spells on its list. The first one you carry counts as prepared, with charges equal to your highest rank
  of slot; **Prepare this staff** changes it. A spell costs charges equal to its rank, a cantrip none. A spontaneous caster can switch on
  **Pay 1 charge and a slot**. Use + for the charges a prepared caster adds by giving up a slot. **New day** brings them back.
- **A wand** needs to be told its spell once: type it in. It is cast once a day. Casting it again is an overcharge, and a button rolls the DC
  10 flat check that breaks the wand or destroys it.
- Pathbuilder's own "Other Spells (Staves etc)" list stays below, uncounted: the file doesn't say which item each is from.
- Settings, Automation has the switch that spends charges and wands with your slots.

**Gear.** The Gear tab lists everything the character carries: in hand, worn, carried, and in each bag. It is what the
import says, with your changes over it:

- **Counts:** − and +, or type a number. An item at 0 stays in the list, faded, so + brings it back.
- **Where it is:** drag an item onto a bag, another place or In hand, or use its menu (on a phone, the menu). Dragging to
  or from your hands is a Draw or a Stow, and costs what those cost; moving between bags costs nothing. What's in hand follows the Hands panel, and
  Draw and Stow here are the same buttons as there.
- **Bulk:** ten light items make 1, arrows and bolts weigh by the ten, armor carried instead of worn is 1 more, and the
  first 2 Bulk in a worn backpack don't count. Over 5 + Strength, a button puts Encumbered on you. Every 1,000 coins
  weigh 1 Bulk (Settings → Gear turns that off). Hefty Hauler and a Lifting Belt count.
- **Invested:** out of 10. Pathbuilder's JSON marks every item "Invested", so the tab starts with what can be invested and
  is on you: correct it there. What that does to your numbers is under Worn items below.
- **Coins:** type them in. A PDF gives no coins, bags or worn items beyond what the item itself says.
- **Weapon and armor bonuses from:** Level (Automatic Bonus Progression, where potency, striking and resilient bonuses come with
  your level) or Runes. It is read from your file. Pick it yourself if that is wrong, or for a PDF below level 3, which
  can't tell. Weapons you add and armor you put on go by it; the numbers from
  your file stay as they are.
- **An item's name** opens its rules text, price and level. One the item list doesn't have says so, and you can set its Bulk.
- **A change is marked** ("Import says 2"), and the open item has a button to go back. Undo works on all of it.
- **Importing the file again** keeps your changes, and what you didn't touch follows the new file. A window lists where the two
  differ, the ones the file changed too first: pick **Yours** or **File** for each, or the file's for all. Something you
  added that the file has now can also be **Both**, added up. Coins are in the list as well.
  An item upgraded in Pathbuilder is still the same item, so your runes on it are kept and the window shows both. One you gave runes that the
  file no longer has is in the window too.
- **With a PDF** the app asks once for what it doesn't print (your proficiency with a kind of weapon or armor), gives no check penalties back,
  and leaves a number alone when it can be read two ways. A JSON export has none of these limits.

- **Add items** opens the whole item list: search by name, kind or trait, and narrow it by kind, level or common only. A name
  opens its text. **Add** puts it in your gear for free; **Buy** takes the price off your coins too, making change from a
  bigger coin. Arrows and the like are sold by the ten. More of something you have joins it.
- **Paying another price:** type over the price beside Buy (3 gp 5 sp, or 3.5 for gold): it is for all you buy of it at once, and works for
  items with no list price. **Pay … % of the price** at the top does it for the whole window: 90 for a tenth off, 120 for a markup.
- **Paste an Archives of Nethys link** in that same search box (2e.aonprd.com, an item's own page) and the window shows the item, with
  every version that page covers, to add or buy like any other. Where the Archives have an old and a remastered page, it says which
  one the link is for and which one the items here are. About 5,200 of the 6,006 items can be found this way. For a link it can't
  match (treasure, services, some of the newest books) it says so, adds nothing, and offers a search by name.
- **View on Archives**, in an open item here or in your gear, opens its page there in a new tab, or a search for its name when the
  app doesn't know the page. The app itself never contacts the site.
- **An added item** is marked "Added" and works like the rest: a potion or a bomb gets its card, a bag holds things. Open it to
  take it off the list. Importing your file again keeps it.
- **The armor you wear sets your AC.** Put on another suit, or take yours off, and AC, Speed and the check penalty follow; **Your
  armor**, at the top of the tab, says where each number comes from. You wear one suit at a time. Runes on it count while it is
  invested, or come from your level (above). Until you change something, every number is the one in your file. A PDF doesn't give
  proficiencies, so another category of armor asks for yours. The app leaves some things to you, and says so there: bulwark on a
  Reflex save against damage, and ponderous armor on initiative. It can't work out a change from armor the item list doesn't have.
- **Runes:** open a weapon, a suit of armor or handwraps and press **Change runes**. Pick potency, striking or resilient, and any
  property runes that fit; the box shows the new attack, damage, AC or saves before you save. **Save for free**, or **Pay**: an
  upgrade costs the difference between the two runes, and one you take off gives nothing back. Of several of an item, one gets the runes
  and becomes an item of its own. With Automatic Bonus Progression only property runes are offered, as many as you like; without it the
  box warns when there are more than the potency rune has room for, but doesn't stop you.
- **What property runes do:** the ones that add damage to every hit (Flaming, Frost, Wounding...) are in the damage. Anything else, such as
  a critical hit's extra or damage only against some creatures, is yours to apply: the box shows the rune's text.
- **Handwraps** put their runes on your unarmed attacks while you wear them and they are invested.
- **Worn items** add their item bonuses to skills, Perception, saves, AC and Speed while you wear them and they are invested, and stop
  when you take them off. Only your best item bonus to a number counts. **What you wear**, at the top of the tab, lists what differs
  from your file; the open item says what each bonus does. With Automatic Bonus Progression bonuses to rolls and DCs don't count, and
  only Speed changes.
- **A bonus that only counts sometimes** (to Climb, say), or while you hold the item, isn't added by itself. **Put a switch on my rolls**
  gives the rolls it can help a switch, like any other effect.
- **What the app can't tell:** whether your file's Speed has an item in it (it stays when you take the item off), and a PDF's number that
  can be read two ways. It says so there.
- **A shield you add** can be drawn and raised, with its AC, Hardness and HP on the item. A heavy one slows you while you hold it.
- **The GM Aid keeps the AC and saves from your file.** Your AC shows a ≠ when the two differ; the saves don't, so tell your GM.
- **To keep the numbers in your file,** turn off "My gear changes my numbers" in Settings, Automation. The tab then says what would change.
- **A weapon you add gets its Strike:** attack, damage, traits, hands, ammunition and critical specialization, worked out from your
  proficiency, abilities, level and the weapon's own runes. Open the item, or its Strike card, to see where each number comes from.
  Weapon familiarity feats count. A combination weapon gets a Strike for each half. Draw it before you use it, like any other.
- **Your proficiency** comes from a JSON export. A PDF doesn't give it, so the item asks once for each kind of weapon (simple, martial,
  advanced), and marks the answer as your pick. "With this weapon alone" sets one weapon apart: a deity's favored weapon, say, or a
  fighter's weapon group when the file doesn't show it.

**Items.** The potions, elixirs, talismans and other consumables you carry have cards of their own, in the **Items** tab
(the ones that wait for a trigger are with the reactions).

- **Draw and use:** a potion has to be in hand, so its card offers both at once and spends the actions of both. With This
  turn planning on, they are two steps. A talisman or fulu that is affixed needs no hand. An item that takes a minute or
  more is only drawn, then used with a button of its own.
- **The count goes down** as you use it, and the item leaves your hand. Used by accident? Its line in the rolls has **Put 1
  back**. Undo works too.
- **Healing:** Roll healing, then give it to yourself or an ally. Temporary Hit Points have a button as well.
- **Bonuses:** a mutagen or another effect the app knows goes on you in one click, at the item's grade. For any other, the
  app reads the bonus from the item's text and fills in the effect window: check it, then put it on you or an ally.
- **Something that only lasts** (a potion of flying): a button puts it on you to keep its time.
- **Damage and saves:** an item with one save of its own (a horn of black powder, a dragon's breath potion) shows its DC and
  results, and rolls its damage, as a spell does. The DC is the item's, whoever uses it.
- **Bombs** are Strikes, with their splash and what keeps burning. A critical hit doesn't double the splash. Thrown, one
  comes off the count. A bomb that is only in the equipment gets a Strike from a JSON export, not from a PDF.
- **Special ammunition** (an antler arrow): its card activates it, and it goes with your next shot that turn. Only then is it
  used up, and its text, save and conditions show in the rolls. Not shot before your turn ends, you keep it.
- **Ordinary arrows, bolts and rounds** never run out, unless you turn off "Don't count ordinary ammunition" in Settings,
  Automation. Then each shot takes one. Magazines and darts aren't counted.
- **What it can't do yet** is marked with a pencil and the item's words: poisons, drugs, and damage with no save, mostly.
  Scrolls, wands, snares and catalysts have no card: their text is in Gear.

**Hands.** The Hands panel shows what is in each hand and every weapon and shield the character carries, and an
**Object** for anything your gear list doesn't have: Draw it and it fills a hand, as a weapon would, until you Stow or
Drop it. Each item is as wide as what it says, side by side as they fit. Right-click (or long-press) an item to hide it from the list; **Show hidden** brings
it back (an item in hand always shows). A new
character starts with their first weapon ready (a bow or two-handed weapon in both hands) and a shield in the other hand
if one is free; a buckler is strapped on.
- **Draw**, **Stow** and **Pick up** are an Interact (one action). **Drop** is a Release (free). Tick "Change without
  spending actions" to set up before a fight.
- **Swap:** a Draw and a Stow of another item straight after each other are one Interact (Player Core: Interact). The
  second one costs nothing, and the log says "Swap". It works either way round:
  - Stow the sword, then Draw the bow: the Draw is free.
  - In This turn, Draw the bow, then Stow the sword, even with both hands on the sword: the planner frees the hand
    first. Both steps are marked "Swap", and "Do it" on the Draw does both.
  - Anything done in between (a Stride, a Drop) makes them two Interacts. So does Picking up something off the ground,
    and taking the same weapon back out.
- **Draw from your gear** lists the rest of what you carry (potions, scrolls, tools), by where it is; the Gear tab has the
  same buttons. What you draw shows in the list while it is in hand or on the ground. This turn plans it like a weapon.
- **Out of a bag** takes both hands free. Out of a backpack on your back it is two actions, since the pack comes off first
  (Player Core: Changing Equipment); move the Backpack to Carried in the Gear tab when it is off already. Stowing puts an
  item back where it was, for the same: to keep it at hand, pick another place for it in the Gear tab.
- Of several of an item, you hold one, and the rest stay where they were. You can't hold two of the same line at once.
- A weapon with none left, or packed in a bag, says so here and on its Strike.
- A Strike needs its weapon in hand. A bow is carried in one hand, but your other hand must be free to fire it.
- A weapon with two-hand (the bastard sword) has **Both hands** / **One hand**. In both, its card shows and rolls the
  bigger dice.
- A thrown weapon you Strike with (a bola) lands on the ground and has to be picked up again.
- Hands open and close options:
  - Grapple, Shove, Disarm and the other maneuvers need a free hand, unless the weapon has the trait of that name (a
    guisarme can Trip).
  - Climb needs both hands free.
  - Feats know when you hold a weapon in two hands (Brutish Shove, Hammer Quake), or two weapons (Twin Takedown).
  - A shield has to be in hand to raise it. A buckler can be raised only while that hand holds no weapon.
    Putting a shield away lowers it.

**Skill action outcomes.** Trip, Grapple, Shove, Disarm, Escape, Feint, Demoralize, Create a Diversion, Hide, Sneak,
Seek, Recall Knowledge and the other skill actions aimed at someone know what each result does:
- The card says what the roll is against ("vs the target's Will DC"), and which ones the GM usually rolls in secret.
- With a DC typed in, the log shows the outcome under the roll: "Success: The target is frightened 1. The target is then
  immune to your Demoralize for 10 minutes."
- With no DC (the GM keeps it to themselves), the log asks "How did it go?" with four buttons. Pick the result the GM
  announces.
- What happens to you is put on your conditions, and the cards follow:
  - a critically failed Trip or Shove leaves you prone;
  - a successful Escape frees you;
  - a critically failed Feint or Disarm leaves you off-guard.
  The log says what was put on ("On you now: Prone"). Undo takes it back.
- What happens to the target is told, not tracked. A critical Trip has a button to roll its 1d6.
- **Roll only** shows the outcome but puts nothing on you.

**Healing checks: Treat Wounds and Battle Medicine.** Their cards roll Medicine against a DC you pick, not a target's:
- **Against** on the card lists the DCs your Medicine rank allows: DC 15; DC 20 (+10 HP) as an expert; DC 30 (+30) as a
  master; DC 40 (+50) as legendary. Medic Dedication adds its 5, 10 or 15 HP. Each shows the healing it gives on
  average with your bonus as it stands, and the best of them (★) is picked until you choose another.
- The roll goes to Dice+ as "Battle Medicine (Medicine, DC 20)". The log and the roll highlight show the result, and
  **Roll healing 2d8+10** rolls the healing (with Dice+ when it is on, as "Battle Medicine healing"). It tumbles green
  under the check, "HP healed". Give it to whoever you treated with the buttons under it.
- While exploring, pick **who** is treated on the card: you, your allies in the room, or a name you type. The page remembers
  when each can be treated again: Treat Wounds an hour from its start (10 minutes with Continual Recovery), Battle Medicine
  the next day. Ward Medic lets you pick more than one.
- A critical failure has a button for the 1d8 the patient takes. Neither counts as damage you dealt this turn.
- Battle Medicine leaves the wounded condition; Treat Wounds removes it. Feats that change them (Risky Surgery, Mortal
  Healing) show as reminders on the card.

**Abilities that roll.** A feat or class action whose rules give a set amount of damage and a save (Bone Burst, Mind
Shards, most kineticist blasts) works like a save spell: its card shows the save, your DC and the damage at your level,
and using it puts the target's results in the log, with the damage to roll and send.
- The DC is your spell DC, your class DC or the higher of the two, as the ability says. With a Pathbuilder PDF, which gives
  no class DC, or an ability that uses another class's DC, the badge shows the save alone: ask the GM.
- An ability that heals a set amount (Nudge the Scales, Rallying Banner) has its healing to roll and give, like a spell.
- An ability with a choice of damage has a list for it, and most damage on top of a Strike is a switch on your Strikes. What the app
  can't work out is marked *By hand*.

**Feats that add to Harm and Heal.** With **Sap Life**, a Harm that does damage offers "Heal me" for the spell's rank: click it
if a living creature was hurt. With **Communal Healing**, a Heal on one creature offers the spell's rank to another: you, or
an ally in Owlbear. An undead character isn't offered healing meant for the living.

**This turn: planning a turn.** A bar at the top of the cards column holds the turn you're planning, step by step.
The Rolls column stays where it is beside it.
- With it on, a card's action button (Plan, or a spell's ◆ buttons) adds the card to the bar instead of using it.
  That includes free actions. Each copy in the bar is the full card, with its rolls, extras, damage buttons and rules
  text.
- The Hands panel's buttons add steps too: "One hand off Bastard Sword" (Release ◇), "Both hands on Bastard Sword"
  (Interact ◆), Draw, Stow, Drop. So "One hand off > Trip > Both hands on > Strike" and "Stride > Strike > One hand
  off > Grapple" can be planned and done in order.
- Each step is worked out as the turn would stand after the steps before it:
  - Put Brutish Shove (press) first and it's greyed out with "Press: make an attack first". Drag Trip in front, and
    Brutish Shove lights up as unlocked.
  - A Trip with both hands on a weapon is greyed out with "No free hand" until a step before it frees one.
  - A fourth action is greyed out with "No actions left".
  - A later attack shows its multiple attack penalty.
  - A Strike shows its damage with the grip it will have then (d12s in both hands).
  - A greyed-out step still counts as written, so the steps after it see it (a Press still counts as an attack).
- While the bar has steps to do, **the cards below and the Hands panel show the turn after them**, so each card says
  what it would do as the next step. The panel's title says "after your plan".
- Drag the steps to reorder them, or use ← and →. × takes a step off, and Clear empties the bar.
- Using a step from the bar works as it does on the grid, against the turn as it really stands, and marks it Done.
- **End turn clears the bar** and turns it into **Next turn**: every action is back (fewer while you are slowed or stunned), with no
  attack penalty, so you can plan while the others act. The cards show that turn too, while your reactions, and a shield you raised,
  stay as they are now. Steps you hadn't done go as well (Undo brings them back). What you plan is there when your turn starts. Settings, Automation turns this off:
  then the steps stay until your next turn starts, which takes the done ones off and keeps the rest.
- The summary line says how many actions are planned, plus free actions and attacks: "3 of 3 actions left planned ·
  1 free · 2 attacks planned, 2 this turn in all (next −10)".
- Reactions are used straight away, since they happen on someone else's turn.
- The plan is saved with the character, and Undo takes plan changes back too.

**Companions.** Import a pet's Pathbuilder PDF (its stat block, with the minion trait) the way you import a character.
It joins the character whose JSON lists it as a pet; otherwise the app asks to add it to the character on screen.
Importing it again updates it; it is kept with the character, so it comes back when the character is rebuilt.
- **Its cards** are in a **Companion** section of their own, each with a small paw before its name; the pet's own
  cards (not Command, which is your action) have a dashed amber border: **Command <name>**, its Strikes (with its own attack
  bonus and damage), Stride (and Fly, Swim, Climb or Burrow with that Speed), Step, **Support** when its stat block has
  a Support Benefit, its own actions, and **Another action** for anything else you tell it to do.
- **Command** is one of your actions (auditory, concentrate) and gives it 2, once per turn: a minion acts once a turn,
  with only 2 actions. Command again asks first, and so does Command after a mature companion acted on its own. The
  basic **Command an Animal** card does the same when you have one animal companion.
- **Its actions come straight after the Command.** One of your own actions in between ends them: what was left is
  lost (crossed diamonds in its lane), and its cards say so. Free actions and reactions don't break the chain. Planned
  in This turn, its steps go in straight after the Command or its last step.
- **A mature companion** (Pathbuilder names it "Mature Bear", "Nimble Bear"...) can use 1 action on your turn without a
  command, to Stride or Strike. Its cards say so, in amber. Once it has, it does nothing else that round, and
  Command is greyed: "no command this round".
- **Its own multiple attack penalty.** Its Strikes take −5 then −10 (−4 then −8 with an agile one), counted apart from
  yours: Bruno's Jaws don't make your next Strike worse.
- **Support** has to be its first action, and only moves come after it. Using it switches its Support damage on for
  your Strikes ("Support: Bruno +1d8 slashing"), until the start of your next turn.
- **Its lane.** A line at the top of This turn (or at the top of the Companion cards, with planning off) shows its
  actions as diamonds: filled for spent, hollow for left, dotted for lost, red for any past what its Command gave it,
  dashed for a mature companion's one action on its own. It says what it can still do, and has a **Command** button,
  its AC, saves and Perception, and its HP (type -7, +5 or 30 there, as in your own HP box). × takes the pet off.
  Click its name to unfold its skills, Speeds, senses and ability modifiers. Its saves, Perception and skills roll
  when clicked ("Bruno: Intimidation", with Dice+ when on), without spending an action.
- **Planning.** Its steps go in This turn between yours, and each is worked out as the turn would stand by then. Its
  steps don't count toward your actions in the summary line. A step it can't take shows greyed with the reason, and
  can still be used.

**Targets.** The Targets panel (right column, above the rolls; in the side column when the Rolls column is off) keeps the enemies you're fighting, with what the GM has told you about
them: AC, Fortitude, Reflex, Will and Perception modifiers, and HP. Anything left blank stays unknown. **+** by the
panel's name adds one. Each target's AC and saves stay out of sight until you click its **AC** button (Settings,
Your turn: Targets' AC and saves, to always show them).
- **Picking a target:** click a name, or use the Target box at the top. Each roll is then made against that target's
  number for it: AC for a Strike, an activity's Strikes or a spell attack; Reflex DC for a Trip; Will DC for Demoralize;
  and so on. A DC typed in the DC box still wins over the target's.
- **Its conditions count:** prone or off-guard takes 2 off its AC, frightened lowers its DCs and saves. Lowered numbers
  show in gold in the panel. Each card with a roll shows the line "vs Ogre AC 15 (17, off-guard): hit on 7+, critical
  on 17+".
- **Results go on it:** a skill action rolled at a target puts its result there, and the log says "On Ogre now: Prone".
  - Trip puts on prone, Demoralize frightened, Grapple grabbed or restrained, Feint off-guard.
  - A frightened value is raised, never lowered.
  - Grabbed and a Feint's off-guard last until the end of your next turn, and come off by themselves.
  - Its frightened drops when you press "Its turn ended" on it.
- **Its conditions show as chips** under its numbers: the GM's dashed (you can't change those), yours plain.
  Right-click (or long-press) one of yours to take it off. There is no menu to add conditions by hand: they come from
  your rolls (a Trip's prone) and from the GM.
- **Off-guard to me** is a switch on the picked target, for flanking and the like: its AC is 2 lower for your rolls
  only. It is greyed out when the GM already has the creature off-guard.
- **Damage:** each damage roll in the log has "Apply N to Ogre", and the target's own box takes damage or healing
  typed in. Resistances and weaknesses are still up to the GM.
- **Save spells:** the log has "Roll Wolf's save (Will +5)". It rolls the target's save, with its conditions, against
  your spell DC, and highlights the result row. Once damage is rolled, "Apply 16 to Wolf" takes that result's damage
  off. A live creature's save is the GM's to roll (below).
- **Critical specialization:** a critical hit's effect gets a button on its log entry. It goes on the target the
  Strike was rolled against.
  - **Condition effects:** sword (off-guard until your next turn), spear (clumsy 1 until your next turn), and hammer
    and flail (prone) get "Put ... on Ogre".
  - **Bow:** the button says "If it is beside a surface: put immobilized on Ogre".
  - **Saves:** brawling, firearm and sling get "Roll Ogre's Fortitude vs DC 20". It rolls against your class DC, and
    on a failure puts on slowed 1 (until the end of your next turn) or stunned 1. "It failed: put ... on" is there for
    when the GM rolls.
  - **Why it's a button:** the feat that grants it may only cover some weapons, so it isn't put on by itself. Forced
    movement, splash, bleed and the pick's extra damage stay as text.
- **The end of the fight:** End encounter clears the targets. Undo brings them back.

**Strike activities.** An action that makes Strikes rolls them from its own card: Vicious Swing, Brutish Shove,
Felling Strike, Whirlwind Strike, Avenge Ally, Confident Finisher, Twin Takedown, Double Slice and the like. What
each does is read from its rules text, so ones the demos don't have work too.
- **The weapon:** the card shows each Strike with a weapon picker, its attack bonus and its damage.
  - Only weapons the activity allows are offered: melee for "a melee Strike", a two-handed weapon in both hands for
    Brutish Shove, a different weapon for each Strike for Twin Takedown.
  - Weapons in hand come first. One that isn't is marked "(not in hand)", and the card is blocked when nothing that
    fits is in hand.
- **The penalty:**
  - Each Strike has its multiple attack penalty: the normal one for Twin Takedown, the same one for all of them for
    Whirlwind Strike, and Double Slice's −2 for a second weapon that isn't agile.
  - Vicious Swing counts as two attacks, or one with Furious Focus when the weapon is in both hands.
  - Whirlwind Strike has an "Enemies in reach" box, with one Strike for each.
- **The damage:** Vicious Swing adds its extra weapon dice (two at 10th level, three at 18th). A finisher uses the
  Finisher's damage.
- **Fortune:** Avenge Ally rolls two d20s and uses the higher, and the log shows both.
- **The log:** each Strike is a log entry of its own, with its damage buttons and critical specialization. It also
  shows the activity's own lines: Brutish Shove's failure effect, Felling Strike's "If the attack is a critical hit…".
- **The planner:** an activity planned in This turn shows its Strikes as they'd be at that point in the turn.

**Thralls (Necromancer).** The bar at the top counts your thralls. It is only a count: where they stand stays with you and the
GM.
- **By itself:** Create Thrall, Inevitable Return and the like add to it (with the Puppeteer's extra thrall once a round); grave spells
  and feats that destroy one take from it. Each card says what it does and how many you have, and is blocked when you have too few.
  End encounter clears it.
- **By hand:** − and + beside the count, for one an enemy destroys or one that has lasted its minute (the app doesn't time them).
- **A choice of how many** (Reclaim Power, Bony Barrage, Create Thrall's "make one and command it") is a list on the card. The
  commanded thrall's Strike is a button in the log, with no action to pay.
- **When a thrall is destroyed,** what your features do about it shows in the log. Blood's healing is one click.
- **Draining Strike** adds a die of spirit damage for each thrall. They go when you roll its damage, so a miss keeps them, and the
  spirit damage has its **Heal me** button. **Thrall Charge**'s switch takes a thrall as well.
- **Life Tap:** pick the save's result and type the creature's level for the healing. **Reclaim Power** and **Muscle Barrier** give
  their amount in one click. **Consume Thrall** gives back its Focus Point by itself.
- **Blood Infusion** shows the bleed for each result; tell the GM, since persistent damage isn't sent.

**Conditions from a save.** When you know how the target's save went, the log offers what that result puts on it ("Put Frightened
2 on Goblin"), for any class's spells and abilities. One click puts it on your target; its Send button passes it to the GM. What the result only might
do stays in the text.

**Fighter, Gunslinger, Ranger, Rogue, Swashbuckler and Thaumaturge.**
- **Conditions from a Strike or a check** have a button on the log entry, by the result: Intimidating Strike offers Frightened 1 on a hit
  and 2 on a critical hit. With no DC known, every one is offered and says when it applies. Some go on you (Overwhelming Blow's Stunned).
- **Bonuses and extra damage** are in the activity's own numbers: Hunter's Aim, Deadly Aim, Advantageous Assault, Stab and Blast's second
  Strike. Where it depends on something only you know, the card has a list (United Assault, Cover Fire, Alchemical Shot's bomb).
- **An off-guard target for one Strike** (Twin Feint, Parting Shot) counts as +2 to hit, and switches Sneak Attack on for it.
- **A save after a hit** (Stunning Finisher, Dazing Blow, Lethal Finisher) has a log entry of its own.
- **Dodges** say the AC or save they give against that attack (Nimble Dodge, Charmed Life). **Parries** have a Put on me button.
- **Panache** comes by itself from a bravado action's success, and until the end of your next turn from a failure. Finishers spend it. Its
  Speed is on your move cards. Where it hangs on an enemy's miss, there is a Gain panache button. The switch in States still works.
- **Switches that come on by themselves:** Slinger's Precision, Sly Striker (a target picked that isn't off-guard), Poison Weapon and Analyze
  Weakness once used, until a hit.
- **Thaumaturge:** Exploit Vulnerability rolls Esoteric Lore, and its result switches the weakness on. The chalice has a button for a sip and one for a
  drain. Fling Magic has a list for the damage type and a box for the boosted dice.

**Stances.** Using a stance puts you in it: its bonuses go on, the attacks it gives (Crane Wing, Wolf Jaw, Dragon Tail) can be
used, and the one before ends. **States** shows the stance you are in and switches it by hand. End encounter ends it. An
attack that belongs to a stance says which one to enter first.

**Monk, Barbarian, Champion and Guardian.** Their cards show their numbers and apply their results like the classes above.
- A card with more than one version has a **list** for it: Lay on Hands heals the living or hurts the undead. Qi Blast's damage goes
  by the number of actions you use.
- A card that gives you a bonus has a **Put on me** button in the log once you use it (Smite, Lay on Hands on an ally). Extra damage
  that lasts a while is a switch on your Strikes, and goes off when the effect ends.
- A feature that does something when its moment comes (Stunning Blows, Resilient Touch, Stumbling Stance) has an **It happens** button.
  In an encounter those features are with Reactions & free actions.
- Rage gives its temporary Hit Points with one click, and your instinct's damage while you rage. The temporary Hit Points stay when Rage
  ends: take them off in the Temp box.

**Cleric, Druid, Oracle and Animist.** Domain, order, revelation and vessel spells and the feats around them work the same way.
- A **penalty on an enemy** that is no condition (Parch's -1 to all its checks and DCs) goes on your target with one click, as a chip with its
  timer. Your rolls against it count it. For the creature's own rolls, tell the GM. A penalty that only counts sometimes shows on the chip and isn't in the numbers.
- Feats that go by the rank of the spell you use them with (Martyr, Healing Transformation, Explosive Metamorphosis) have a list of ranks.
- A form's attacks (Untamed Claws, the Tentacle) are cards of their own, which remind you when the form isn't on you.
- Extra weapon damage after a spell (Prayer-Touched Weapon, Bespell Strikes, Weapon Surge) is a switch on your Strikes.

**Sorcerer, Wizard, Witch and Psychic.**
- **Sorcerous Potency** is in the damage and healing of what you cast from a slot.
- **Blood magic:** your bloodline is with Reactions & free actions. After a spell that brings it out, pick the spell's rank and press *It happens*: the damage to roll, and the
  bonus or penalty to put on, wait in the rolls. A witch's familiar works the same way when you cast or Sustain a hex.
- **Drain Bonded Item** makes the next prepared spell you cast this turn cost no slot, also one you have already cast.
- **Psi cantrips** have an *Amped* version in their list. It shows the amped numbers and spends a Focus Point as you cast it.
- **Unleash Psyche** switches on Psyche unleashed in States: twice the spell's rank more damage, and your psyche actions open up. It ends by itself after 2 rounds. Stupefied afterwards is a button.

**Kineticist, Exemplar and Runesmith.**
- **Elemental Blast** has a version for each element, damage type and range of yours. Its attack is your class DC less 10. With 2 actions your Constitution goes on the damage.
- **Kinetic aura** (States): Channel Elements switches it on and makes a 1-action blast or stance impulse right after it free. Your impulses need it. An overflow impulse ends it, once a round.
- **Fire impulse junction** (States) makes the fire dice of your 2-action impulses one size bigger: switch it on when you have it. Your gates' other junctions are with the reactions, under *It happens*.
- **Divine spark** (States): Shift Immanence moves it to the ikon you pick, with its bonus, or its damage on that one weapon. Each ikon's transcendence is a card of its own; pick there where your spark goes next.
- **Spirit Striking** is a switch on your Strikes: leave it off if your file's damage has it already.
- **Runes** you trace aren't in the app's lists, so their own effects are up to you. Trace Rune, Invoke Rune and your feats have cards.

**Alchemist, Inventor, Investigator, Commander and Summoner.**

- **Versatile vials**: a counter beside the multiple attack penalty, with − and +. Quick Alchemy asks whether it makes a consumable (one vial) or a quick vial (none), and the Versatile Vial card throws one with its damage, splash and item bonus for your level. A new day fills them up; the 2 that come back every 10 minutes of exploration are added by hand.
- **Overdrive** is a Crafting check against the DC of your level, and its result switches the extra damage on. Explode has its damage and save. Whether an unstable action keeps working is your flat check: the app doesn't track it.
- **Devise a Stratagem** rolls its d20 and keeps it (States shows it). The next Strike it fits against that creature uses it, with Intelligence when that is better and Strategic Strike on. Settings, Automation turns this off.
- **In my investigation: free**, on the Devise a Stratagem card, makes it a free action against the creature you have picked. Switch it on when you know that creature could help answer the question of one of your active investigations, or it is your Person of Interest: the app can't tell. It is kept for that creature until the encounter ends, and works with no target picked too.
- **Shared Stratagem**: when a Strike with the stratagem's d20 hits, its log entry has a button that marks the creature *Off-guard to one ally* until your next turn starts. It is a reminder on the target: your own rolls don't count it, and it isn't sent to the GM. In a linked room, *Give to allies* gives the ally you pick a +2 to switch on for that attack. With Didactic Strike it is for up to 10 allies. If you roll the stratagem's d20 yourself, the feat's own *It happens* button (with the reactions) does the same.
- **Tactics prepared** (in the States panel): pick the tactics you prepared today; only those are among your cards, and a search finds the rest.
- **Your eidolon's own actions** are cards from the level it gets them, with your spell DC. Its attack and damage numbers aren't in the file, so its Strikes are rolled by hand.

**The classes done first, and some spells.**

- **Champion:** your cause's reaction (Retributive Strike, Liberating Step, Selfish Shield and the rest) has its card, with the resistance it gives worked out.
- **Gunslinger:** your way's reload and deeds have their cards, at levels 1, 9 and 15.
- **Initiative:** a free action used as you roll initiative (Ten Paces, Swaggering Initiative) is a switch where you roll it, off until you turn it on.
- **Necromancer:** the extra dice Thrall Charge gets with a greater thrall are switches on its card.
- **Spells of 1 to 3 actions** (Force Barrage, Force Rain, Concordant Choir, Rip the Spirit and others) deal the damage of the number of actions you use.

**Battle forms.** Animal Form, Dragon Form, Untamed Form, Avatar, Animal Rage, Dragon Transformation and the other
polymorph battle forms (26 spells, 165 shapes).
- **Pick the shape on the card.** Untamed Form lists the shapes your feats open, an Animist's or a deity's Avatar is
  yours. Under it is what the shape gives at the rank you cast it: AC, temporary Hit Points, Speeds.
- **Use it, then Take the form** in its line in the rolls. With Form Control there is a second button, two ranks lower,
  for an hour.
- **In the form** your AC, Speeds, Athletics and Strikes are the form's. Its breath, aura or Trample has a card with its
  damage and save. A chip under your conditions shows the form and its time; click it for size, senses, resistances
  and weaknesses.
- **Your own attack modifier** is used when it is higher than the form's, and Untamed Form then adds its +2. The card
  says which one counts. Only status and circumstance bonuses, and penalties, change the form's own numbers. Sneak Attack,
  runes and other extra damage of yours don't count, but Rage does in Dragon Transformation.
- **Spells and gear** wait: you can't cast, and your gear is part of you. A form without hands asks you to check
  with your GM where a free hand is needed.
- **A breath that recharges** rolls its 1d4 rounds as you use it and waits that long. Settings, Automation has the switch.
- **Dismiss** has a card, and removing the chip does the same. You are yourself again, with what you held. Temporary Hit
  Points left over stay: clear them yourself.
- **By hand:** resistances and weaknesses are shown, not taken off the damage you type. The GM Aid isn't told your
  form's AC, so tell your GM. Humanoid Form is no battle form, so it changes no numbers.

**Arcane Cascade (Magus).** Using it, or the switch in States, puts you in the stance: your melee Strikes get its damage by themselves,
until the encounter ends. If you cast a spell first that turn, the card has a list for the damage type. The log says the resistance
to spells it gives.
- **Your hybrid study:** Laughing Shadow's bigger damage comes on against an off-guard target with a hand free (switch it on yourself
  when you flank), and its speed is on your move cards. Inexorable Iron's temporary HP is a button when you take the stance and at the start of each
  turn. Aloof Firmament's extra damage is still yours to add.
- **Conflux spells** roll their Strike from the card (Dimensional Assault, Thunderous Strike, Spinning Staff...), spend the Focus
  Point and recharge your Spellstrike. Thunderous Strike's cone has a log entry of its own. Shielding Strike raises your shield.
- **Spell Crash** has a list of your prepared spells: its rank sets the damage, and the spell is spent. **Capture Magic** enters the
  stance, or adds its 2 until your next turn ends. **Sustaining Steel** heals by the slot you just cast.

**Compositions (Bard).** One a turn, and casting one ends your last on you, unless you Harmonize it.
- **Lingering and Fortissimo Composition** roll Performance as you cast them. The DC is the standard one for your level, or your own
  Will DC; type a higher one in the DC box for a higher ally. The next composition's **Put on me** then has the longer time or bigger bonus,
  and so does what you give to allies. On a failure the Focus Point comes back.
- **Martial Performance** adds its round when you roll a Strike's damage.
- **Hymn of Healing** has buttons for its temporary HP and fast healing, there again at the start of your next turns.
- **Dirge of Doom, Emotional Push** and other cards with no save put their condition on your target with a button. **Triple Time** is
  on your move cards. With **Versatile Performance**, Demoralize and the like offer Performance.

**Spellstrike.** The card has a second list under the weapon, for the spell it carries: your spells with a spell attack or a
save that take 1 or 2 actions, cantrips first.
- **A spell with a spell attack** uses the Strike's result. Its damage is rolled with the weapon's, and a critical hit doubles
  both.
- **A spell with a save** gets a log entry of its own: the target saves whether or not the Strike hits. A critical miss with
  the Strike disrupts the spell. When you roll the Strike's damage first, the spell's Send button sends both as one total, by
  type, so a resistance or weakness counts once.
- **The slot** is spent as you use it, hit or miss. A spontaneous caster picks the slot beside the spell. A spell with none left
  is marked, but the app doesn't stop you.
- **Charged or spent:** using it spends it, and its card says so until you recharge. The **Recharge Spellstrike** card (1 action), a
  conflux spell, and feats like Magus's Analysis or Running Recharge bring it back. So do End encounter and New day. **Spellstrike
  charged** in States changes it by hand. The Spellstriker archetype has only the switch, since its recharge takes a minute.
- Feats that make one Spellstrike (Devastating, Lunging, Meteoric) have the same lists; what they add stays in their
  text. The ones with two Strikes or two spells (Spell Swipe, Split Spellstrike, Double Spellstrike) spend it, and the rest is by hand.
- Starlit Span adds ranged weapons, Volatile Spark firearms.

**Multiple attack penalty.** The count at the top ("2 attacks made") is what you've really done this turn.
- Clicking a spent action pip gives back the last thing that cost an action (free actions and reactions used after it
  stay), and its attack if it was one. A 2-action activity is given back once both its pips are.
- − and + beside the count put it right by hand.
- Actions that make Strikes without the attack trait count too: Brutish Shove, Vicious Swing, Felling Strike,
  Confident Finisher, Avenge Ally, Whirlwind Strike (one each), and Twin Takedown (two). Reactive Strike doesn't count,
  since it happens on someone else's turn.

**Hit points and conditions.** The panel above This turn (Settings, Layout moves it) shows HP large, in a darker box you type into,
with a bar that turns gold at half and red at a quarter. Type and press Enter (Esc clears it):
- **-7** takes 7 damage (temporary HP first);
- **+5** heals 5 (up to your maximum);
- **30** (or **=30**) sets them to 30;
- **t5** gives 5 temporary HP (the higher amount stays).
The **Temp** box on the right sets temporary HP to what you type (0 clears it). With Layout set to None, HP shows in
the header.

**Dying and wounded** follow your HP, whether you type them or the GM changes your token in Owlbear:
- Down to 0: **dying 1** plus your wounded value, and unconscious. The log entry has **It was a critical hit: dying
  +1**, since only you know that. Hit again while dying: dying 1 more (use the button for a critical).
- **Your turn starting** while dying rolls your **recovery check** for you (DC 10 + dying, with Dice+ when
  on): dying goes down by 1 or 2, or up. At dying 0 you're stable: wounded goes up by 1, still unconscious at 0 HP.
  Dying 4 (less doomed) is death, and the page says so.
- Healed above 0: dying goes, wounded goes up by 1, and you wake. **New day** (full HP after a rest) ends wounded.
- The panel shows "Dying 2: dead at 4 · Wounded 1" while any of it is on.

**Hero points:** three pips under HP (you start with 1; click a pip to set how many you have). A check in the rolls has
a **Hero Point** button (with a d20) on its title line, and the roll highlight has one for the check it shows: it rolls
again (with Dice+ when on) and the second result counts. An attack's hit or miss is
worked out again; a skill action's new result is applied, and the log says if the first result put something on
that you should take off by hand. While dying, **Heroic Recovery** spends all of them: no longer dying, stable at 0
HP, and wounded doesn't go up.

Below HP are your conditions, as the GM Aid's bars show them:
- Only the conditions you have show, as small badges ("No conditions" when there are none). **Click** one to raise it
  (frightened 1, 2, 3...). **Right-click** it to lower it or take it off. On a touch screen, a long press (half a
  second) is the right-click.
- **+** opens a palette of every condition, the common ones first. The ones you have are picked out in red, with
  their value. Click one to put it on or raise it, right-click (or long-press) to lower it. A click outside, Esc or a
  scroll closes it.
- Each badge has a ⏱ for its timer (above).

**Effects.** Under the conditions are the effects on you: Bless, a mutagen's bonus, cover, or one of your own. Every
number an effect touches changes: attacks, damage, AC, saves, skills, Perception, and your spell and class DCs. Hover
over a number to see what is in it.
- **+** opens your pinned effects: Aid and Cover to begin with. **Show all** lists every common one; click a ☆ to pin what
  your party uses, a ★ to unpin it. The pins are for every character in this browser. The search looks through all of
  them, by name or by what they help ("stealth"). Heroism has a button per rank, a
  mutagen one per grade. **Make your own** opens a form: name, source, one or more bonuses or penalties with their type
  and what they apply to, "only when" (against fear), and how long it lasts.
- **Shield** has the cantrip and each kind of raised shield: buckler +1, standard or tower +2, and a tower shield you Take
  Cover behind +4. With the Reflexive Shield feat the bonus goes to Reflex saves too, here and with **Shield raised**.
- **Casting a spell** offers its effect in the log: **Put on me**. For a spell that isn't on the list but gives a typed
  bonus, the button opens the form, filled in from its text as well as it can be: check it. Spells cast at enemies don't
  offer theirs; add Bane or Malediction by hand when one is on you.
- **Stacking:** only the highest bonus and the worst penalty of each type count, together with your conditions. A green
  chip counts, an outlined one counts for some numbers, a dashed one doesn't. **Click** it to see why ("Heroism +2 status
  counts instead"). Right-click (or long-press) removes it.
- **One-use bonuses** (Guidance, Aid) count only when you say so: a **+1 Guidance** switch sits on every card it fits, and
  beside your saves. Switch it on, and the next roll it helps uses it up. Leave it off, and it stays until its time runs
  out. A bonus for some rolls only ("against fear") has the same switch, but stays afterwards.
- **Time:** rounds and minutes count down as your turns start (a minute is 10 of them); outside a fight they run down
  with the exploration clock. The same effect again starts its time over. **End encounter** ends what lasts under 10 minutes; Heroism, an elixir
  or Mystic Armor stay, and so does anything set to last until you remove it. **New day** ends the rest.
- **Item bonuses** only add what is above what your gear gives. The app works out that part at import: a JSON export says
  it, a PDF's is worked out from its totals, runes and armor. Where a PDF can be read two ways (some skills from about
  level 9), the effect's details say to check your sheet.
- **Not counted yet:** Speed, resistances, temporary Hit Points, extra damage dice (Runic Weapon), Drakeheart Mutagen, the
  Serene Mutagen's damage penalty, and your animal companion's numbers. The effect's details say what is left to you.

**Finding cards.**
- **Search** looks in names, traits and sources.
- **Sort:** Modifier (the default: the best roll first, a save spell sitting with its DC less 10, cards with nothing
  to roll last), A–Z, or Level (a feat's level, a spell's rank).
- **Hide what I can't use** and **Hide untrained skills** are switches beside the search. Untrained hides the skill
  actions of skills you aren't trained in (Command an Animal for a fighter with no Nature). The section heading says
  how many are hidden.
- **Rank letters:** a skill action's name has the skill's proficiency after it: U, T, E, M or L (Seek **E**). A PDF
  import knows only trained or not, so it shows U for skills the sheet leaves out and nothing for the rest.
- **Spells** are grouped by rank: Cantrips, Rank 1, Rank 2... then Focus spells. A save spell shows its save big
  under its name (**Reflex DC 22**, basic or not), coloured by save. **Rows** in the Spells heading (or Settings)
  lays them out as one line each, with the same buttons; **Cards** goes back.
- **Class / Standard / Gear**, beside the search, narrow the cards down. Class is your class features, feats and spells.
  Standard is the basic actions everyone has (Stride, Trip, Demoralize). Gear is your weapons' Strikes and items.
- **Right-click a card** (a long press on a touch screen) for its menu: **Pin to favorites** (or Unpin), **Dim for
  this encounter** (or Bring it back), and the rules text (or, with Line cards, the whole card).
  Shift+right-click still opens the browser's own menu.
- **Offense** holds your Strikes first, then the other attacks and maneuvers (Trip, Grapple, Feint...).
- **Exploration** and **Downtime** are sections of their own in Exploration mode, and out of the way in an encounter. A
  search still finds those cards.
- **Aid** needs an action on your turn first: **Prepare to Aid** (1 action, under Other actions) opens the Aid reaction
  until your next turn or until you use it. Aid's card has a **Roll with** list of every skill you're trained in, best
  first: the GM says which check fits, usually against DC 15. Escape has the same list, for Athletics or Acrobatics.
- **★ Favorites**, after All, shows the cards you pinned, all in one section (each keeps its group's colour). Nothing
  is hidden there, blocked or not, so you see why. A pinned card has a small ★ by its name. Favorites are kept per character, in this browser.
- **Favorites as chips** (Settings, Your turn: on by default): your pinned cards sit along This turn's bottom left corner as names
  with their action cost, the way Strike | Stride | Step sits in the right. Click one to add it to This turn (a spell
  cast with 1 to 3 actions asks how many). Reactions stay in their column, and cards with no cost stay off. When there
  are more than fit, arrows (and the mouse wheel) scroll them. The ★ at the start takes the place of the Favorites
  tab: it shows their whole cards below, and back.
- **Dimming:** a card dimmed from its menu fades and moves to the end of its section. Bring it back from its menu,
  or use "Bring back" beside the filters. End encounter brings them all back.
- **3rd action**, after Favorites, lists good things to do with an action once your next Strike would only hit on a
  high roll: Raise a Shield, Take Cover, Hide, Step or Stride into flanking, Demoralize, Feint, Recall Knowledge,
  Prepare to Aid, Interact for a potion, your bravado and stance actions... Each card says what it does for
  you or the party. The tab lights up once you've made two attacks. Nothing leaves the other tabs for it.
- On a card, the d20 button rolls it without spending anything (Roll only), and **Damage | Crit** are one joined chip.
  At the top, the three saves are one joined chip, as in the GM Aid.
- **Saves that change a result.** A ▲ on a save chip means one of your features changes that save's result: Evasion,
  Juggernaut, Resolve, Bravery... Hover it to see which. When you roll the save with a DC typed in, one that always
  applies changes the result itself ("Juggernaut: the success is a critical success."). One that depends on the effect
  (Bravery: against fear) or on a choice your sheet doesn't record (Path to Perfection) is a gold line under the roll
  for you to read. Without a DC, every one is a line. A hero point reroll gets the same treatment.
- Move actions show how far they take you beside their name, from your Speeds: Stride 35 ft, Step and Crawl 5 ft,
  Sneak half your Speed, Leap 10 or 15 ft, Climb and Swim at their own Speed if you have one (else the check's 5 or
  10 ft), Fly and Burrow at theirs. Encumbered takes 10 ft off (the distance turns amber; its tooltip says why), and
  immobilized, grabbed or restrained leave 0 ft.
- Weapons are named as the GM Aid's roller names them: "+1 Striking Cold Iron Flail" is the **Flail** (a PDF's names
  carry the runes; a Pathbuilder JSON's already don't).
- Feats and features the rules data doesn't have are listed in a bar under the cards.
- **"3 hidden"** beside a section's name says why on hover (can't use now, untrained, niche); click it to show them
  there, and again to hide them.
- **Line cards** (Settings, Cards, Card style: **Line**): one line a card: its cost, name, the numbers that matter
  and its traits, with the button that uses (or plans) it. A Strike reads **◆ Fist | +11 2d4+4b (attack, agile...)**,
  Stride **◆ Stride | 35 ft (move)**, a skill action its bonus and what it goes against, a spell its save, range,
  damage and slots left. Reminders from your feats still show under it. Click the name for the whole card; its ⌃
  goes back to the line (it opens in its own column, not across the row). The This turn bar keeps whole cards.
- In the **This turn** bar every card is as tall as the tallest one, with its buttons along the bottom.

**Reactions column.** Your **favorite** reactions (right-click one, Pin to favorites) sit as one-line cards (click a
name for the whole card) in a column to the right of This turn, so they're there while
others act (Settings, Your turn: on by default). It lights up when it isn't your turn. It comes with the This turn bar:
with the bar off, your reactions are back among the other cards.
- Its head shows whether your reaction is **Ready** or **Used**; click it to put that right by hand.
- **Strike as a reaction** lists the Strikes you could make with what's in your hands, with no multiple attack
  penalty: the penalty is for your own turn.
- **Readied:** after you use **Ready**, the readied Strike keeps the multiple attack penalty you had when you Readied
  (two Strikes, then Ready: the third-attack penalty). Rolling it uses up your reaction. A readied action lasts until
  your next turn; × drops it.
- The favorite reaction cards (Reactive Strike, Shield Block...) follow. Every reaction is still among the cards
  below too.
- Drag its left edge to make it wider or narrower, and the grip under it to make it taller (This turn grows with it);
  double-click either for the default. Both are saved. Its scroll bar, like the side panel's and the rolls', is thin
  and in the theme's colours.

**Automation** (Settings, Automation). What the app does for you, each with a switch. Off, it tells you what to do instead.

- On by default: counting items as you use them, letting ordinary ammunition never run out, drawing an item as you use it, spending spell slots and Focus Points,
  putting a skill action's result on, dying and wounded following your Hit Points, keeping track of your stance, End turn clearing This turn for the next one, and recovery checks when your turn starts.
- Off by default: rolling healing straight away, giving the healing rolled to whoever it is for, and putting a listed effect
  on you when you use its card.

**Settings** (⚙ in the top right): the pages down the left, the page's switches on the right (as the GM Aid's). A dot
beside a page means something on it is changed from the default.
- **Your turn:** the This turn bar on or off (it is always across the whole page, above the columns); the Reactions
  column; **Strike | Stride | Step**, a quiet joined chip in This turn's
  bottom right corner that adds those three without finding their cards (Strike uses the weapon in your hand, and
  asks which when you hold two); **favorites as chips** (above); the **roll highlight** (below); hand changes without
  spending actions. All but the last are on by default. Switches that only matter with another one on
  (the ones that need the This turn bar, the portrait's strength, spells as rows) show only then.
- **Hide niche actions** (Cards): Avert Gaze, Maneuver in Flight, Treat Poison, Conceal an Object, Point Out, Mount,
  Dismiss, High Jump and Drop Prone leave the cards. A search still finds them, and a favorite stays.
- **This turn's height:** the line under the This turn row (This turn, the Reactions column and the roll highlight) is
  a divider: drag it for the row's height, double-click for the default. It's there whichever of them are on.
- **Done steps** in This turn keep what they rolled, dimmed: the d20, the total and result, what went into it, and the damage once
  rolled.
- **Cards:** hide what you can't use; hide untrained skills; spells as rows; feat reminders, and **reminders as chips**
  (only the feats' names, below); traits; rules text open on
  every card; the **card style**: Full, Compact or Line (above); and sliders for the cards' **width**, **text size**
  and **padding** (↻ puts one back; the defaults, 360 px, 110% and 140%, are mid-slider).
- **Layout:** where Hit points, Hands, States and Spells go: **Top** (the default), the same bar as the bottom
  one but in the page just above This turn (it scrolls with the page, and ▴ minimizes it the same way); the **Side
  panel**; a **Bottom bar** fixed along the
  bottom of the window (more width for the cards; your AC and saves move there too, beside your HP, and the
  conditions palette opens upwards over the cards; each hand is as wide as what it holds; ▾ in its top right
  corner minimizes it to one slim line of your HP (and how many conditions) and what is in each hand, handy on a
  narrow screen; click the HP for the whole bar), or **None** (your HP shows
  at the top). And the Rolls column
  (with Targets above the rolls). Drag the thin dividers between the
  columns to make them wider or narrower (or focus one and use the arrow keys); double-click one for its default.
  The widths are saved.
- **Portrait:** choose a picture of your character, and it shows faintly behind the page (as the GM Aid's background
  portrait), with a slider for how strongly. It's scaled down and kept in this browser, for that character.
- **Owlbear Rodeo:** the link, your token, the turn border, rolling with Dice+ and who sees those rolls, **only my
  turn's rolls in a fight** (below), and
  rolling the GM's creatures' saves (below).
- **Colours:** Bone (the original), and the GM Aid's six: Midnight, Ember, Frost, Verdant, Crimson and Parchment
  (light).
- **Tutorial:** plays the tour again (above).
- **Back to the defaults** resets them all except the colours, favorites and your Owlbear token. Settings are saved
  in this browser.
- **From before 24 December 2026:** Top, the chips under This turn and the roll highlight weren't the defaults then. If you
  never changed any of them you have them now, and a line at the top says so once, with **Side panel back** for the page as it
  was. If you did change one, your page stays as you set it.

**Reminders from your feats.** A card shows what your other feats and features say about it:
- A feat or feature that names the action changes how it works for you. The card shows the sentence that says how.
  "Intimidating Glare: You can Demoralize with a mere glare." Titan Wrestler shows on Trip, Grapple, Shove, Reposition
  and Disarm.
- An action that names it shows as **See also**: You're Next on Demoralize, Opportune Riposte on Disarm. Click it for
  the sentence.
- Left out on purpose:
  - a feat that names more than five actions (Direct Follower names eleven), because it's about actions in general;
  - a sentence that only hands an action out ("You gain the Reactive Strike reaction");
  - a name inside a longer one ("Magic Hide" isn't Hide, "Brutish Shove" isn't Shove).
- **Assurance:** a card that rolls that skill gets an **Assurance** button with your fixed result (10 + your
  proficiency bonus), next to Roll. The log shows the result against the DC with no die, so no natural 20 or 1, and
  the outcome follows as usual. A PDF doesn't give the skill's rank, so there the card shows a note instead of the
  button.
- Reminders are worked out each time from the character, so saved characters have them. Assurance needs the character
  imported again.
- **Reminders as chips** (Settings, Cards): only the names show, as small chips under the card ("Titan Wrestler",
  "Assurance (Athletics)", a See also's dashed). Click one for what it says, and again to fold it.

**What you do by hand.** Some abilities do more than the app works out so far. Such a card says so, **✎ By hand:
conditions** (or damage, healing, bonuses, the spell), and pointing at it shows the sentence it means. The card still
works as before: its actions are spent and its text is there to read. On one-line cards and spell rows it is just the
✎. The basic actions everyone has aren't marked. The marks come from reading the rules text, so one can be missing or
too many. Settings, Cards, **Mark what I do by hand** turns them off.

Numbers that grow with your level or a spell's rank read as numbers in the rules text and the log ("3d10 piercing
damage"), not as a formula.

**Roll highlight** (Settings, Your turn: on by default). A panel at the right of This turn (the Reactions column moves to its left),
as wide as the Targets and Rolls column, with your latest attack or check, big:
- The d20 tumbles like a slot reel, blurred, while the roll is out (with Dice+, until Owlbear answers), then slows over
  about a second and lands on the die. The modifier pops up beside it ("+10"), and the number bounces to the total.
  It flashes green for a hit or success, gold for a critical, red for a miss; then the result shows, and **needs 9+**
  once the target's numbers are known. The reel's window is the dark of your colours (a dark sepia with Parchment).
- Under the result is what went into it: the number on your sheet, then each bonus and penalty with its type and where it
  came from ("+1 Guidance status, from Kyra", "-1 Frightened 1 status"). One that didn't count is struck through, with
  why ("Only the highest status bonus applies"). If the target's conditions lowered its DC, that is there too.
- **Damage | Crit** under an attack rolls its damage, the result's button lit; after a miss both stay, dimmed.
- A healing spell puts its **Roll healing** there, then who gets it. A skill check's own roll goes under it: **Roll healing** after Treat Wounds or Battle Medicine (it lands green), or a
  result's damage (a critical Trip's 1d6).
- The Strikes of one activity (Double Slice, Flurry of Blows) land side by side. An attack's damage tumbles right
  under it (each Strike of a Double Slice its own) and lands with a white flash; damage from elsewhere (a save spell)
  goes at the foot.
- Under the word damage, a grey line breaks it down: the dice in brackets, then the bonuses, "[8+4]+7"; a critical
  hit doubled after, "([8+4]+7)×2"; deadly and fatal dice after that, "+[9] deadly"; and with more than one damage
  type, each with its type, "[8+4]+7 slashing · [3] fire".
- **Send 26 to Goblin** under the damage sends it to the GM Aid, as the log's button does (or **Apply** for a target
  you typed in). Once sent or applied it folds to one thin line: "26 damage · Goblin: waiting for the GM".
- **End turn** puts the damage you dealt this turn there, added up (each attack's last damage roll, none for a miss,
  a save spell's for the result you picked), and how much of it was sent to the GM.
- **Hero Point** in its corner rerolls the check it shows, and the reel tumbles again to the new total.
- **Next:** at its foot, your next Strike with the multiple attack penalty as it stands ("Bladed Scarf +9 · needs 9+").
- With reduced motion asked for in Windows or the browser, the numbers land at once.

**Critical specialization.** On a critical hit with a Strike, the log adds the weapon group's effect: "Critical
specialization (flail): The target is knocked prone."
- It shows only when something gives you the effect. That can be a feature such as Weapon Expertise, Mauler Dedication
  or Weapon Tricks, or a grievous rune on the weapon. Below the effect, the log shows the sentence that gives it, so
  you can check that its condition is met (expert proficiency, the hunted prey, an off-guard target).
- Numbers are filled in: your class DC for brawling, firearm and sling saves, the potency rune on knife, dart and
  crossbow bleed, and 2 per damage die for picks.
- A PDF doesn't give the class DC, so there the save says "your class DC". The weapon group comes from the reference
  gear list. A weapon it doesn't know (a custom one) gets no effect.

**Strike and spell outcomes.**
- **Strikes and spell attacks:** with a DC (the target's AC) typed in, the log says what the roll did: "Critical hit:
  Double damage, plus 1d10 (deadly)." Only that result's damage button is shown, and a miss shows none.
- With no DC, the log asks "Hit or miss?". Pick what the GM says. A hit picked there also switches off extras that last
  until a hit, such as a ranger's precision edge.
- A spell attack with result lines of its own shows them.
- **Save spells:** casting one puts a table in the log of what each of the target's save results does, against your
  spell DC:
  - A basic save gives none, half, full or double damage.
  - Any other save gives the spell's own lines ("Failure The target is Frightened 2.").
  - **Roll damage** rolls once and shows what each result takes. That suits an area spell, where every target saves
    on its own. Half rounds down, but is at least 1.
  - Persistent damage is shown after the roll, as each result leaves it: half, full, doubled or none.
  - A spell whose only damage is persistent shows it straight away, with nothing to roll.
- **Roll only** on a Strike shows the outcome, but picking Hit then doesn't spend anything.

**Strike extras.** Damage that only applies sometimes shows as switches on the Strike cards that can deal it. Which
ones a character has comes from their class, level and feats:
- Sneak Attack, Precise Strike, Finisher, Rage by instinct, a ranger's precision edge, Strategic Strike, Arcane Cascade,
  Implement's Empowerment, Exploit Vulnerability, One Shot One Kill, and more.
- Switched on, the extra joins the card's damage line ("2d4+4 bludgeoning + 3 precision") and the Damage roll.
- Some follow a state instead of a switch: Precise Strike is on while you have panache, Rage while you're raging.
- A Finisher's dice replace Precise Strike's for one attack, then the switch goes off.
- A precision edge goes off when an attack hits (with a DC typed in).
- Sneak Attack comes on by itself when your picked target is off-guard (on agile, finesse and ranged attacks).
  Otherwise it's a switch that stays as you set it, for when the target is off-guard in a way the app doesn't know.
- An attack in the log has its own **Damage** and **Crit** buttons. They roll the damage the Strike had when it was
  made, so a Finisher's dice are still there after its switch goes off. Crit is highlighted on a critical hit.
- If Pathbuilder has Sneak Attack typed into a weapon's extra damage, the switch replaces it, so it isn't counted twice.
- Weapon traits: **Backstabber** adds 1 precision damage (2 with a +3 weapon) by itself when your picked target is
  off-guard, and is a switch on the card otherwise. **Forceful** adds 1 damage per weapon die on your second attack of
  the turn and 2 per die after. **Twin** adds 1 per weapon die once you've attacked with another weapon of the same
  type this turn. **Sweep** gives +1 to the attack once this weapon has attacked a different target this turn (with
  targets picked, so the app knows who you attacked). **Deadly** and **fatal** dice are added on a critical hit.

Vicious Swing, Double Slice, Flurry of Blows and Spellstrike aren't switches: they're action cards of their own.

**Spells.** The Spells panel shows what's left of the day's magic:
- A spontaneous caster's slots for each rank (the counts come from Pathbuilder).
- Focus Points, with a **Refocus** button (10 minutes, one point back, or more with a feat that says so). While exploring it
  moves the clock.
- Click a full pip to spend it by hand, or a spent one to get it back.
- Where Pathbuilder gave no count, set it with − and +. The Focus pool can be resized the same way.

Each spell card says what it draws on:
- "Rank 1 slots 2/3", "Focus Points 1/1", or "Once a day" for prepared, innate and staff spells. A spell prepared twice
  counts both copies.
- Cantrips and focus cantrips draw on nothing.
- Casting from the card spends it. With none left the card is blocked, with the reason.
- A spontaneous caster's card has a rank picker for casting in a higher slot. Its damage shows heightened for that rank.
  When a rank's slots run out but higher ones are left, the card turns amber: a higher slot works only for a signature
  spell, which Pathbuilder's export doesn't say.
- **Harm and Heal** have a pair of buttons on the card: heal or harm, and who each is for. The card lists what one, two
  and three actions do (two actions add 8 HP a rank to healing, never to damage). Healing gets a **Roll healing** button
  in the rolls, then **Heal me** if it was for you. Three actions roll once for the whole area: damage for one kind of
  creature and healing for the other. Invert Harm, Overwhelming Harm, Harming Hands and Healing Hands are counted.
- **Thrall Charge** rolls the thrall's Strike with its extra dice. **Destroy the thrall** on the card adds the spell's
  rank to the damage, for that one Strike.
- **New day** brings every slot, Focus Point and daily spell back. **End encounter** doesn't.

**Exploration.** The switch at the top left changes between **Encounter** (turns and actions) and **Exploration** (time in blocks
of 10 minutes). Linked to Owlbear, the page switches by itself when an encounter starts or ends; the switch always wins.
- **The clock** adds up the time spent exploring. It is a total, not a time of day. **+** and **−** add or take back 10 minutes, 30
  minutes or an hour, and you can say what the time was for. **Start over**, or a new day, sets it to nothing.
  - Durations run down with it, all at once. It asks before ending an effect of 10 minutes or more: end it, or keep it.
    − gives the time back, and brings back what that time ended.
  - Time you add is open: activities fill it, 10 minutes each. With none open, an activity moves the clock itself.
  - What takes less than 10 minutes doesn't move it.
- **This exploration** is a bar like This turn: activities go in it first, with the time each will take and what that would
  end, and are done from there. Two can share the same 10 minutes. The 10-minute activities you can do sit under it as chips,
  after any you pinned. Settings turn off the bar or the chips.
- **The GM says how long:** activities with no set time have a box for the minutes. It starts at 10, or at the rules' usual time
  (2 hours to Gather Information).
- **While you travel** lists what you do on the way: Search, Scout, Defend, Avoid Notice and the rest. Pick one (two with a feat that
  allows it). **Stop to** has the activities you stop for.
- **Roll initiative** uses what you were doing: Avoid Notice rolls Stealth, Scout gives its bonus (you too), and Defend raises the
  shield in your hand until your first turn. You can pick another skill, and switch on an ally's Scout or a feat that only counts
  sometimes. It starts the encounter, with your first turn still to come.
- **A shop the GM opens** shows as a bar in Exploration, with **Look around**. It has the GM's prices and what is left of each item, and
  each item's rules text when you click its name. **Buy** asks the GM Aid first; once it says yes, the coins go and the item is in your
  gear, as one Undo step. Type your coins in on the Gear tab first if your file doesn't have them. Needs the Owlbear link.
- Each thing the app does by itself here has a switch in Settings, Automation.

**Turn buttons.**
- **End turn:** press it when your turn is over. Frightened drops by 1 and timers that run "until your turn ends" are
  counted, before the others act. It lights up (gold) once every action is spent and nothing planned is left.
- **Your next turn starts by itself:** actions and reaction back, shield lowered, stunned paid off, and timers that
  run "until your next turn starts" or in rounds counted. Linked to Owlbear, it starts when the turn order reaches
  your token, once a round: the GM Aid puts its round on your token, and the turn bar shows that round. A new
  encounter's first turn always starts, even when its round number matches the last turn you had. Without a
  turn order, it starts the first time you use a card (not a reaction) after End turn. If you skip End turn, it is
  done for you when the next turn starts.
- **End encounter:** per-minute uses come back; panache, rage, and timed conditions and effects under 10 minutes end. The page
  goes to Exploration. When the GM ends the fight in Owlbear, the page lists what would end and waits for you to say so.
- **New day:** every use comes back, HP goes to full, and effects end (except those that last until you remove them).
- **Undo** (Ctrl+Z) takes back the last change. A spent action pip can be clicked to give it back.

**Rolling.**
- Using a card with a roll rolls it and spends it. **Roll only** rolls without spending.
- Type a DC in the bar to see the degree of success.
- Strikes also have **Damage** and **Crit**, which apply deadly and fatal.
- Fort, Ref, Will and Perception in the header roll too.

**Phones and tablets.** Below 1100 px wide the page stacks into one column.

## Owlbear Rodeo link

The Bone Ledger stays its own page (its own tab, or a tablet beside you) and links to your Owlbear room through a
small companion extension in the room. When the GM runs the PF2e GM Aid's Owlbear bridge:

- **Enemies are targets.** The GM Aid's creatures on the map turn up in Targets, marked **live**: enemies first, then
  neutrals and allies. Their AC (and saves and Perception, if the GM shares them: the GM Aid's Owlbear setting "Enemy
  defenses for players' Bone Ledger") are the GM Aid's own numbers, its conditions already counted. Conditions the GM
  put on show dashed. Conditions you put on (a Trip's prone) count until the GM puts the same one on. Their HP shows
  unless the GM hides it. Creatures the GM hides, or hides from players, are not sent at all.
- **The dying and the dead.** A creature the GM gives Dying shows a **Dying 2** chip and is still a target. Once the
  GM Aid has it dead (0 HP, the Dead condition, or dying 4), it shows **Dead**, greyed and crossed out at the bottom of
  Targets, and can't be picked: not in the list, not in the header's Target menu. If it was your target, nothing is
  picked any more ("Bandit is dead: no target picked."). Damage and conditions aren't sent to the dead; the GM Aid
  would refuse them anyway.
- **Their numbers once the GM reveals them.** With the GM Aid's "Enemy numbers in players' Bone Ledger" on **Once I
  reveal them**, a live creature's AC and saves show as "AC and saves not revealed yet" until the GM reveals that kind
  of creature (after a Recall Knowledge check, say). Your rolls against it still say Hit or Miss, Success or Failure,
  but not its AC or DC, cards say "its numbers aren't revealed yet" instead of what you need, the roll highlight leaves
  out **needs**, and the GM rolls its saves. Every creature of that kind is revealed at once.
- **Your HP is on your token.** Damage, healing and temporary HP typed in the Bone Ledger go onto your token's Stat
  Bubbles, and the GM's changes there come back (the log says "HP changed in Owlbear"). The first time the link sees
  your token, the token's HP is taken. Your token is the one named like your character; pick another in Settings.
- **Your companion's HP is on its token** the same way, when the GM Aid has the pet in the party (its token linked
  as a PC). Its token is the one named like it ("Bruno", or "Bruno - Mature Bear"); pick another in Settings. Its
  hits send damage to the GM Aid like yours.
- **Your conditions, effects and raised shield are shared.** Change them here or in the GM Aid and the other follows
  (the log says "From the GM Aid"). Changed on both sides at once, the GM's counts. If the GM Aid is closed you carry on
  alone, and the two catch up when it is back. Undo here is a change like any other, and doesn't undo what the GM did
  since. Effects the GM put on say **GM**. In a live encounter the GM Aid counts the rounds. Conditions it doesn't
  have (quickened, unconscious, immobilized) and conditions' own timers stay here.
- **A small ≠ beside your AC** means the GM Aid has another total for you; point at it to see both. Most often one of
  the two has older numbers for your character.
- **Allies.** Under Targets: the other characters, and living creatures on your side in a live encounter, with their HP
  where the GM shows it. **To heal one**, click their name in Allies, or under **Heals** on the healing card (Heal,
  Soothe, Lay on Hands, Battle Medicine...). Once the healing is rolled, **Heal Kyra 14** in the roll highlight, or in
  Rolls, sends it; **Someone else** lets you change your mind, and an area's healing lets you tick everyone in it. For a
  potion, type the HP in the picked ally's row. After casting Bless, Guidance
  or an anthem, **Give to allies** does the same (an area's starts with everyone ticked); so does **+** in Allies, or an
  effect of your own once you open it. The GM Aid puts it on, at once or after asking the GM. Distance isn't checked. It
  runs down on your turns. Click a chip under an ally, or **Remove from everyone** on yours, to end it early for all.
- **Only while the fight is live.** Creatures are live targets only while the GM Aid has an encounter live in
  Owlbear. When it stops (or the GM Aid is closed for a minute), they drop out of Targets, and the **live** tag with
  them. Creatures of an encounter the GM is still setting up don't show.
- Live enemies' HP is the GM's: there is no Damage box on them, and a damage roll doesn't offer to apply itself.
- **Their saves are the GM's to roll.** A save spell against a live creature has no "Roll its save" button: the GM
  rolls it, and you click the result row they tell you (Success, Failure...). That row is picked, as if you'd rolled,
  and its damage follows. Settings, "Let me roll the GM's creatures' saves" brings the button back.
- **Rolled with Dice+** (Settings, on by default). With the Dice+ extension in the room, your attacks, checks
  (skills, saves, Perception) and damage are rolled by Dice+ in your Owlbear tab, so the table sees the dice. Each is
  titled with what it is: "Flail attack" (1d20+14), "Trip (Athletics)", "Flail damage" (2d6+4), "Fireball · DC 22
  Reflex (basic)". A critical hit doubles its dice and bonuses ("Flail crit (dice doubled)", 4d6+8), so the table sees the total that
  counts (Settings, **Critical hits: double the dice**; off, Dice+ rolls 2d6+4 as "Flail crit ×2" and the Bone Ledger
  doubles the total, as the rules say; on average the same). The Bone Ledger checks the dice and works the rest out as usual (hit or miss, MAP, what the result does);
  the log adds "· Dice+", and the Rolls header says **Rolling…** while Dice+ rolls. A check is used once its die is
  back, so a second click meanwhile doesn't spend twice. If Dice+ isn't there or doesn't answer, the roll is made here
  and the log entry says why ("Rolled here, not with Dice+: ..."): for one, Dice+ may not roll while your Owlbear tab is
  in the background. Dice+ missing turns it off for three minutes (**Dice+ off** in the Rolls header, and **Try again**
  in Settings, turn it back on now). Assurance still takes its result
  without a roll.
- **Who sees your rolls:** the picker in the Rolls header (and in Settings): **Everyone sees**, **The GM and me**, or
  **Only me**. It's Dice+'s own choice, so Dice+ shows the roll only to them.
- **My turn only** (on by default; the dice button beside **● Owlbear** at the top, and in Settings). While Owlbear's
  turn order is running, rolls go to Dice+ only on your own turn, plus your reactions, saves, Perception and flat
  checks (and the damage that follows them). Anything else, an attack tried out on someone else's turn say, is rolled
  here, off the table, and its log entry says so. The button is tinted while it is holding rolls back. Outside a turn
  order every roll goes, as before.
- **Sending damage to the GM.** When the GM lets the GM Aid take damage from the Bone Ledger, a damage roll against a
  live creature has **Send N to Ogre** (a save spell's, once you pick its result: the damage for that result). The GM
  Aid works out the creature's resistances and weaknesses from the damage types and either applies it at once or asks
  the GM first, as the GM chose. The log entry says what happened ("Waiting for the GM", "Ogre takes 12 damage").
  With **Ask me**, the damage waits in a box at the bottom of the GM Aid's window until the GM applies it, and a notice
  pops up in the GM's Owlbear too. While the GM has it Off, the roll says so instead: "tell the GM N".
- **Sending conditions to the GM.** When the GM takes conditions from the Bone Ledger, a live creature you put
  conditions on (prone from a Trip, frightened from Demoralize) has **Send Prone, Frightened 2 to the GM** under its
  chips. The GM Aid puts them on (or asks the GM first); once the GM's own show, yours give way to them. Sent ones are
  dotted until then. Off-guard to you (flanking) is yours alone and isn't sent.
- **End turn passes the turn.** On your turn in Owlbear's turn order, **End turn** also asks the GM Aid to move the
  live encounter to the next turn (if the GM lets players do that), and says who is up. It works even if your turn
  here already counts as ended. The "Turn ended" entry in the log shows the GM Aid's answer, for example "It isn't
  your turn in the GM Aid", or "no answer" when the GM Aid is closed or Owlbear needs the room reloaded. If your token
  isn't in Owlbear's Initiative Tracker, End turn still asks, and the GM Aid's own turn order decides.
- **The turn ring pulses.** The GM Aid rings the token whose turn it is (red for enemies, gold for allies, green for
  characters); with this extension on in the room you also see its soft pulse, as strong and as often as the GM set it.
  A computer set to reduce motion doesn't show it, and the GM can turn it off for everyone.
- **Whose turn it is.** With the GM Aid putting initiative in Owlbear's Initiative Tracker, the turn bar starts with
  a heads-up: **You're up next** (and who is going), **Your turn** (with **Start my turn** if your turn here is still
  ended), or whose turn it is and whether your reaction is ready. The tab's title says "Up next" or "Your turn" too.
  While it isn't your turn, Reactions & free actions move to the top of the cards and are picked out.
  On tied initiative, enemies go before PCs, and PCs before allies and neutrals. With the GM Aid's bridge version 22
  it tells you itself when you're next, so two PCs on the same number and skipped dead creatures come out right too.
- **Turn border** (Settings, on by default): a yellow border round the whole page when you're up next, white on your
  turn, and none otherwise. Turn it off to keep just the heads-up. **Enemy turn border** (Settings, on by default): a
  thin red border while an enemy creature of the GM Aid's live encounter takes its turn.

- **The GM's exploration clock.** With the GM Aid linked, the GM runs the clock once they first add time. Each 10 minutes comes to
  you as a block to fill: 30 minutes is three activities. Do more than you were given and the clock says how far ahead you
  are; the next time the GM adds covers that first. Undo doesn't undo the GM's time. The GM sees what you do while
  travelling, what filled the time and what you plan, and gets the initiative you roll. Settings, Automation has a switch
  for each. Without the link, your own clock works as before.

- **Shops.** The GM pastes a shop into the GM Aid's Exploration view (the Markdown a shop generator such as Shopfinder2e gives) and
  presses **Show to players**. The GM Aid keeps the stock, so two players can't both buy the last one, and tells the GM who bought
  what. To return something, press Undo, and the GM puts it back in the shop. A staff, wand or scroll works as one you added yourself;
  an item the app doesn't know goes in your gear by its name.
- **Loot containers.** The GM can put out a chest, a hoard or a body to search. You see how many slots it has and which are empty, but
  not what is in them unless the GM shows it. Pick any dice and roll: the total is the slot you reach into, and you take what is there
  for free or leave it. Each roll gets one result. With several shops and containers open there is one window, with a tab for each.
  What the GM gives you goes straight into your gear, and coins into your coins.

**Linking.** In Owlbear, click the Bone Ledger extension's button, then **Open Bone Ledger**. The page opens linked,
and stays linked in that browser. For another device, **Copy** the link there, or paste it in Settings, Owlbear Rodeo.
**Unlink** is in Settings too. The header's **Owlbear** chip shows the link: green when linked, amber when waiting.

**What the GM sets up.** In the GM Aid: the Owlbear link on, and "Take HP changes made in Owlbear" on (or players' HP
changes are written over). For players to send damage: "Damage from players' Bone Ledger" set to **Ask me** (each
waits in a box at the bottom of the GM Aid, with Apply, Apply as sent, and ×) or **Apply at once** (logged, and Undo
takes it back). It is Off by default. "Conditions from players' Bone Ledger" works the same way for conditions (Off by
default). "Share PCs' conditions and effects" (on by default) and healing and effects for allies (applied at once by
default; Ask me or Off instead) are there too, and need the GM Aid's bridge version 19. "Share the exploration clock" and
"Take initiative from players" (both on by default) need version 20, shops version 26, and loot containers version 28. "Players end their own turn" (on by default) lets End turn pass the turn; it needs "Show PCs in the
encounter tracker" on, and the live encounter as the open tab. Either way the GM's Owlbear gets a notice for each.
Encounters must be marked live (the tab's menu, Make live in Owlbear) for
players to see their creatures. In Owlbear: the Bone Ledger extension enabled in the room, and players able to change
their own tokens (the GM can make a token a player's, or turn Owner Only off).

**Hosting it for your group.** Step by step in `HOSTING.md`. In short, the page, the companion and a relay have to
be online:
1. The site: the PF2e Toolkit folder on GitHub Pages (a public repository) or Cloudflare Pages (a private one works).
   Leave out `shared/test/fixtures`: it holds real characters' exports. Licence notices for the rules data (ORC and
   OGL) belong on a public site.
2. The relay: a Cloudflare Worker on the free plan. Steps in `relay/README.md`; then its address goes in
   `player/src/link-config.js`.
3. Owlbear: the GM adds the extension from its manifest address,
   `https://<your site>/player/owlbear/manifest.json`, and turns it on in the room.

On this computer it all runs with `npm run serve` and `npm run relay`. `player/owlbear/dev-room.html` plays an Owlbear
room for trying it without one.

The companion's manifest names its files from the site's root (`/PF2e-Toolkit/player/owlbear/...`), since Owlbear
joins those paths straight onto the site's address; see `HOSTING.md` if the site moves. Checked in a real Owlbear room
on 18 December 2026: the extension loads from GitHub Pages and **Open Bone Ledger** opens a linked tab. Not checked
yet: that players get the extension when the GM turns it on in the room.

### Overhead strip (test version)

`strip/` is a small Owlbear extension of its own: the turn order across the top of the map as portraits, after the GM
Aid's strip. It keeps nothing of its own on the tokens: it reads and changes what Owlbear's Initiative Tracker and Stat
Bubbles keep there, so it works with the GM Aid and the Bone Ledger as they are, and with neither.

- Each portrait has its initiative and a frame in its side's colour (green for PCs, red for enemies, yellow for allies, grey
  for the rest). Its health shows one way or the other, as you choose: red rises over the portrait with its wounds (at
  first), or a health bar runs along its foot. The one whose turn it is stands bigger, those who have acted are dimmed, the ones at 0 HP are grey, and the dead are counted at the end. Without the GM
  Aid there are no sides, rounds or deaths.
- **Everybody's name is under their portrait**, in two lines at most. One too long for that is cut short, but never the number
  at its end ("Goblin Warrior 2"). The whole name, with the Hit Points if you may see them, shows under the one whose turn it
  is, or the one you point at.
- **The same names are under the tokens on the map**, gold for the one whose turn it is. Change a name on the strip and it changes
  there too. They are on your own screen only, move with their tokens and let clicks through. A token with a label of its own in
  Owlbear shows that instead, and one that isn't in the turn order has none. (Stat Bubbles can show names too: use one or the other.)
- **Click a token on the map** and its portrait lights up, for as long as the token is picked. Only you see that.
- Players don't get tokens they can't see, or the health of a token whose numbers the GM hides. The GM sees both, a hidden
  token with a dashed frame, and can look at it as the players do.
- **Click a portrait** and the map moves to its token. **Right-click** it to set its initiative or take it out of the
  order; taken out on its own turn, the turn goes to the next one.
- **Turn keys, for the GM: `]` is the next turn and `[` the one before**, as in the GM Aid. They work on the map with Owlbear's
  Move or Select tool in hand, where each has a button too, and after a click on the strip; not while you type in a field. While
  the GM Aid runs the fight (its bridge version 32 or later, with the live encounter as its open tab), it passes the turn, so
  rounds, effects and reminders go along; with an older one the strip says the turn was put back. Without it the strip passes the
  turn itself, over the dead, and counts no rounds. A key held down counts as one press. A switch in the strip's window turns the
  keys and their buttons off, and with nobody in the turn order they aren't there.
- **Click the name or the Hit Points** under a portrait to change them: `-7` damage, `+5` healing, `30` sets them, `t5`
  temporary (`t0` takes them away), `20/60` sets the maximum too. Enter or clicking away keeps it, Esc doesn't. A token
  with no Hit Points yet has **+ HP**. A new name goes on the token's label, if it has one, and on the token itself, except
  a PC with a label, whose player's Bone Ledger finds the token by its own name.
- **The GM's changes count at once; a player's is asked of the GM first.** It shows under the GM's strip (with the strip folded
  or off too) with what it would do, "Alex asks for Kim: Hit Points 51/60 → 41/60 (-10)", and **Apply** or **No**. Until then
  nothing changes, and the player's portrait has a **?**; they are told how it went, or that no GM with the strip is there.
  `-10` counts from the Hit Points at the time the GM applies it. Requests survive the GM reloading the page.
- The GM can change any token; players may ask about their own, and others Owlbear lets them change, but no GM Aid creature
  that isn't theirs and none whose Hit Points are hidden. This is the strip's rule only: what a player changes with Stat
  Bubbles or Owlbear's Initiative Tracker themselves isn't asked.
- **With the GM Aid**, Hit Points changed here reach it (its setting "Take HP changes made in Owlbear"), but not a maximum or
  a creature's temporary ones. From its bridge version 29 it takes initiative too (its setting "Take initiative changes made
  in Owlbear"): a new number moves the creature or PC in its order, with its group, and one taken out goes last there, with no
  initiative. An older one, or one with that off, puts a change back during a live encounter; the strip then says so. Names
  aren't passed on to it.
- **Health without numbers** (the GM's setting, for the whole table): players see about how hurt a token is whose Hit
  Points the GM hides, never the numbers.
- The extension's button turns it on and off and sets the portraits' size, how their health shows, whether every portrait has its
  name, whether the tokens on the map do, and how far down the strip sits (the very top at first), for your own screen. The ▴ beside the last portrait folds it away to one line: the round, whose
  turn it is and the GM Aid's symbol for their side (star for a hero, crossed swords for an enemy, shield for an ally). The strip
  has no background but behind the round, and still covers the map between its portraits: clicks there go to the strip.

To use it, the GM adds `https://thsovine-code.github.io/PF2e-Toolkit/strip/manifest.json` in Owlbear (the profile page,
**Extensions**, **Add Extension**) and turns it on in the room; then everybody in the room has it. It never contacts the relay.

To try a change before it is published: `node player/serve.js 8772`, then add `http://localhost:8772/strip/manifest.json`
instead (with both on there are two strips). From this computer only you see it. `http://localhost:8772/strip/dev-room.html`
plays an Owlbear room without one. Open it twice in one browser, as the GM and with `?role=PLAYER`, and the two are in one room.
Tried in a real Owlbear room by the GM on 23 December 2026, when it only read; not yet with the changes above, nor by players.

## The GM Aid's front door

The PF2e GM Aid's bridge runs from the GM's own computer. While Owlbear was given that address, it sent every player's
browser there too, and each player was asked whether owlbear.rodeo may reach their local network. `gm-bridge/` is a small
extension hosted here to add instead. For the GM it has Owlbear open the bridge from their computer, and all the bridge does is as
before. A player's copy asks Owlbear who they are and stops: nothing of theirs is reached or asked for.

- The GM adds `https://thsovine-code.github.io/PF2e-Toolkit/gm-bridge/manifest.json` in Owlbear (the GM Aid's Owlbear settings
  have a **Copy** button for it), turns it on in the room, and takes out the old one with `localhost` in its address. It
  needs the GM Aid's bridge version 30.
- The GM's own browser may still ask once. Allow it.
- Players have its button in Owlbear's bar too; its window only says that it is for the GM.
- The GM Aid can be started after Owlbear. The first time in a browser, press **Look again** in the extension's window once it
  is running; after that it is found by itself, within about 20 seconds.

Checked on 23 December 2026 in Chrome with a stand-in for Owlbear's page. Not yet in a real Owlbear room.

## Shared core

Copied on 16 December 2026 from the GM Aid (then `pf2e-gm-aid-experimental`, now `pf2e-gm-aid`): `src/` modules, their tests
and fixtures, `data/` and the import scripts, plus Vue's browser build in `shared/vendor`. The GM Aid itself still uses
its own copies; it has not been switched over to this folder yet. Two of its tests stay with the GM Aid because they
check that app's own page and installer, not the rules (a note in `combat.test.js` and `reference.test.js` says so).

To rebuild the data from Foundry's pf2e files, the scripts are here (`npm run import-spells`, `import-reference`,
`import-spell-slots`, `import-classes`, `import-abilities`, `import-forms`; `import-archives`, the list of Archives of Nethys pages, reads a copy of PFSRD2-Data's item folders instead). With no folder named they read Foundry's packs from `shared/assets/packs`, which is not copied
(about 290 MB; the GM Aid holds them), so name the folder, for example
`npm run import-spells -- "..\pf2e-master Data\pf2e-14-dev\pf2e-14-dev\packs\pf2e"`. (`pf2e-master` beside it is an older version,
without the Necromancer and other newer classes.)

`npm run coverage` counts, for every class, the abilities that do something the app leaves to the player;
`npm run coverage -- magus bard` lists those classes' abilities, each with the sentence it means.

## What comes next

- Spells, still to come:
  - Signature spells, marked by hand.
  - Prepared casters swapping what they prepared.
- Hands, still to come: Quick Draw (draw and Strike in one action), and reloading crossbows and firearms.
- Strike extras, still to come:
  - Extra damage added by hand (the shared module supports it; the screen has no form for it yet).
- Targets, still to come:
  - Persistent bleed (knife, dart, crossbow critical specialization) on the target.
  - Resistances and weaknesses, and the target's Athletics DC for Escape.
  - Picking creatures from the GM Aid's data instead of typing their numbers (live through Owlbear now).
- Abilities, still to come: your eidolon's own Strikes, conditions put on allies, and healing that goes by the damage dealt.
- Effects, still to come: effects on enemies (Bane), distance checks, and timers for enemies' immunities (Demoralize's 10 minutes).
- Reminders the other way round: a feat's own card listing the actions it changes.
- A single-file build for sharing with players who won't run a server.
- Pointing the GM Aid at `shared/` instead of its own copies.
