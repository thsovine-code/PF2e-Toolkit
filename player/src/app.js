/* Bone Ledger player app: the screen. It loads a character (Pathbuilder JSON or PDF, or a demo), keeps the turn tracker, and
 * shows every option with what the engine (options.js) says about it right now. The rules live in the shared modules and
 * in character.js / options.js; this file only wires them to the page and saves to the browser's storage. */
(function () {
  const G = window.BLGear;
  const AR = window.BLArchives;
  const T = window.BLTour;
  const PG = window.BLPages;
  const SHP = window.BLShop;
  const PI = window.PF2EPathbuilderId;
  const SV = window.BLStaves;
  const F = window.BLForms;
  const RC = window.BLRecalc;
  const C = window.BLCharacter, O = window.BLOptions, R = window.PF2ERules, Dice = window.PF2EDice, SP = window.PF2ESpells;
  const RD = window.PF2ERemoteDice;
  /* Damage rolls out with Dice+ through the Owlbear companion: { roll id: { finish(answer), restart() } }. */
  const rollWaits = new Map();
  const DICE_WAIT_MS = 40000;
  const DICE_DOWN_MS = 3 * 60 * 1000;     // Dice+ not found: rolls made here this long, then Dice+ is asked again
  /* The flat number in a roll, for Dice+ to show ("2d6+4"): rolled with every die at 1, then every die at its most.
   * The roll is dice plus a fixed number when the total less the dice is the same both times; a critical hit is twice
   * that (total = 2 × (dice + flat)), so Dice+ shows "2d8+7" for the crit as well, titled "crit ×2", and the Bone
   * Ledger doubles it. Anything else (deadly dice on a crit, a minimum of 1) adds nothing (0), so Dice+ never shows a
   * sum that isn't the roll's. */
  function flatOfRun(run, sides) {
    try {
      const low = run(() => 1), high = run((n) => n);
      const lo = low && low.total, hi = high && high.total;
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) return 0;
      const n = sides.length, max = sides.reduce((t, x) => t + x, 0);
      for (const k of [1, 2]) {
        const a = lo - k * n, b = hi - k * max;
        if (a === b && a % k === 0) return a / k;
      }
      return 0;
    } catch (e) { return 0; }
  }    // from the last word from the companion: Dice+ gets 30 s, and dice tumble for a few
  const AB = window.BLAbilities;
  const RL = window.BLReel, EF = window.PF2EEffects, GS = window.BLGmSync, PS = window.PF2EPcSync;
  const GM_WAIT = 8000;          // how long the GM Aid has to take a change to your conditions and effects
  let hlSeq = 0;                          // keys for the roll highlight's reels
  const OB = window.BLOwlbear, LK = window.BLLink, LINK_RELAY = (window.BL_LINK_CONFIG && window.BL_LINK_CONFIG.relay) || '';
  const LINK_STORE = 'bone-ledger.player.owlbear';   // { code }: the Owlbear link, kept apart from Export
  /* Saving (store.js): each save goes to localStorage and to IndexedDB, and a load takes the newer; the page mounts once
   * both are read (PRELOAD). */
  const ST = window.BLStore, STORE = ST.KEYS.store;
  const LS = (() => { try { return window.localStorage; } catch (e) { return null; } })();
  const KV = (() => { try { return ST.idbKv(ST.DB); } catch (e) { return null; } })();
  const BEFORE_RESTORE = 'bone-ledger.player.before-restore';   // IndexedDB: what the browser had before the last restore
  const BUILDS = ST.builds('bone-ledger.player.builds', KV);    // IndexedDB: the characters' cards, kept apart from each save
  let PRELOAD = { store: null, portraits: null, builds: {} };
  const DATA = '../shared/data/';

  /* has: the card groups a section shows, in this order (Offense is the Strikes, then the other attacks and maneuvers). */
  const GROUPS = [
    { key: 'offense', label: 'Offense', encounter: true, has: ['strike', 'offense'] },
    { key: 'companion', label: 'Companion', encounter: true },   // a pet's cards (character.js attachCompanions), and Command
    { key: 'feat', label: 'Class & feat actions', encounter: true },
    { key: 'spell', label: 'Spells', encounter: true },
    { key: 'defense', label: 'Defense', encounter: true },
    { key: 'item', label: 'Items', encounter: true },            // consumables (consumables.js); the ones on a trigger are with the reactions
    { key: 'move', label: 'Movement', encounter: true },
    { key: 'reaction', label: 'Reactions & free actions', encounter: true },
    { key: 'skill', label: 'Skill actions', encounter: true },
    { key: 'utility', label: 'Other actions', encounter: true },
    { key: 'exploration', label: 'Exploration & downtime', encounter: false },
    { key: 'passive', label: 'Passive', encounter: false }
  ];
  /** The section a card group is shown in ('strike' → 'offense'). */
  const sectionOf = (group) => { const g = GROUPS.find((x) => (x.has || [x.key]).includes(group)); return g ? g.key : group; };
  /* The Favorites view: every pinned card in one section, whatever its group (each keeps its group's colour). */
  const FAV_GROUP = { key: 'fav', label: 'Favorites', encounter: true };
  /* The Third action view: what to do with an action once your next Strike would take a big penalty (O.thirdAction). */
  /* The move actions with a distance (moveSpeed): 0 ft while you can't move. */
  /** A character as its gear dresses it (recalc.js). */
  const dressed = (ch, layer, auto) => { const items = G.itemsOf(ch, { gear: layer }); return RC.outfit(RC.dress(RC.reforge(ch, items, layer, auto), items, layer, auto), items, layer, auto); };
  const NO_RUNES = { potency: 0, striking: 0, resilient: 0, property: [] };
  const MOVE_NAMES = new Set(['step', 'crawl', 'stride', 'tumble through', 'balance', 'sneak', 'leap', 'high jump', 'long jump', 'climb', 'swim', 'fly', 'maneuver in flight', 'burrow']);
  /* Hide niche actions (Settings, Cards): ones few characters need in a fight. */
  const NICHE_ACTIONS = new Set(['avert gaze', 'maneuver in flight', 'treat poison', 'conceal an object', 'point out', 'mount', 'dismiss', 'high jump', 'drop prone']);
  /* The major tabs. Actions holds every card with its own row of tabs; the passives are in Details (a search in Actions finds them too). */
  const MAIN_TABS = [
    { key: 'actions', label: 'Actions', tip: 'Everything you can do: Strikes, feats, spells, items, skill actions and the rest' },
    { key: 'gear', label: 'Gear', tip: 'What you carry, wear and have invested, with its Bulk, and your coins' },
    { key: 'spells', label: 'Spells', tip: 'Your spells by list, your slots, Focus Points, staves and wands' },
    { key: 'skills', label: 'Skills', tip: 'Every skill\'s modifier and proficiency, to roll' },
    { key: 'details', label: 'Details', tip: 'Attributes, Speeds, languages and your passive abilities' }
  ];
  /* The Exploration page's sections (O.exploreSection), in order. */
  const EXPLORE_GROUPS = [
    { key: 'exploration', label: 'Exploration' }, { key: 'heal', label: 'Healing' }, { key: 'skill', label: 'Skills' },
    { key: 'spell', label: 'Longer spells' }, { key: 'item', label: 'Items' }, { key: 'utility', label: 'Other actions' },
    { key: 'downtime', label: 'Downtime' }
  ];
  const FIGHT_TABS = ['offense', 'defense', 'reaction'];      // no tab of their own while exploring: All has them
  const THIRD_GROUP = { key: 'third', label: 'Good third actions', encounter: true };
  const STATUS_LABEL = { ready: 'Ready', unlocked: 'Unlocked', check: 'Check', blocked: 'Blocked', draw: 'Draw first' };
  const GLYPH = { 1: '◆', 2: '◆◆', 3: '◆◆◆', reaction: '⟲', free: '◇' };
  const DEGREE_LABEL = R.DEGREE_LABELS;
  const HEAD_RE = /^(Critical Success|Success|Failure|Critical Failure|Special|Heightened \([^)]*\)|Heightened|Amp|Craft Requirements|Activate|Effect|Stage \d+|Saving Throw|Onset|Maximum Duration)\b:?\s*/;

  let libsPromise = null;
  /** The reference lists, fetched once and only when a character is built: imported, or saved by an older version, or
   * its cards are missing from IndexedDB. Otherwise a saved character needs none of them. */
  function loadLibs() {
    if (!libsPromise) {
      const get = (p) => fetch(p).then((r) => { if (!r.ok) throw new Error(p + ': ' + r.status); return r.json(); });
      const names = ['actions', 'feats', 'features', 'heritages', 'gear', 'traits', 'classes'];
      libsPromise = Promise.all(names.map((n) => get(DATA + 'reference/' + n + '.json')).concat([get(DATA + 'spells.json'), get('data/core-actions.json'), get('data/class-extras.json'), get(DATA + 'reference/abilities.json'), get('data/abilities.json'), get(DATA + 'reference/forms.json')]))
        .then((lists) => {
          const libs = {};
          names.forEach((n, i) => { libs[n] = ['actions', 'feats', 'features'].includes(n) ? C.pcLibrary(lists[i]) : lists[i]; });
          libs.spells = lists[names.length];
          libs.core = lists[names.length + 1];
          libs.extras = lists[names.length + 2];
          libs.rolls = lists[names.length + 3];        // what abilities roll, from Foundry
          libs.abilities = lists[names.length + 4];    // and by hand, over it
          libs.forms = lists[names.length + 5];        // the battle forms' numbers
          return libs;
        })
        .catch((e) => { libsPromise = null; throw e; });
    }
    return libsPromise;
  }

  const CATALOG = { list: [], libs: null };      // the gear list and the lists it came with, kept out of Vue: thousands of items it needn't watch
  let pagesPromise = null;
  /** Which items are on which page of the Archives of Nethys, fetched once and only when a link is pasted or an item opened. */
  function loadPages() {
    if (!pagesPromise) pagesPromise = fetch(DATA + 'reference/archives.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((list) => { CATALOG.pages = list; }).catch((e) => { pagesPromise = null; throw e; });
    return pagesPromise;
  }
  function readStore() { return PRELOAD.store; }

  /* The settings, and the view picked. planTurn: action buttons plan the step in the This turn bar instead of using it. */
  /* sortBy: the cards' order in each section (O.SORTS). spellRows: spells as rows, not cards. hideUntrained: skill actions
   * of untrained skills hidden. reactCol: the Reactions column beside This turn.
   * dicePlus: attacks, checks and damage rolled with Dice+ in Owlbear when linked. diceShow: who sees those rolls there
   * (Dice+'s rollTarget: 'everyone', 'dm' the GM and you, 'self' you alone). reactW, reactH: the Reactions column's
   * width and least height (its dividers). targetSaves: roll the GM's creatures' saves here (off:
   * the GM rolls them, and you pick the result they say). cardStyle: 'full', 'compact' or 'line' (one line each:
   * cost, name, the numbers that matter, traits; the name opens the whole card). favorites: { characterId: [option
   * ids] }, the cards pinned from the right-click menu, shown in the Favorites view (and the favorite reactions in the
   * Reactions column). cardWidth (px), cardFont and cardPad (%): the cards' least width, text size and padding (the
   * sliders on the Cards page; their defaults sit mid-slider). panels: where Hit points, Hands, States and Spells go:
   * 'side' (the side panel), 'bottom' (a bar along the bottom of the window) or 'none'. hiddenGear: { characterId:
   * [item ids] } hidden from the Hands panel's list (right-click). footMin: the bottom bar minimized to what is in each hand.
   * quickMoves: Strike | Stride | Step, one joined chip at the bottom right of This turn. hideNiche: the actions few
   * characters need in a fight (NICHE_ACTIONS) left off the cards.
   * targetNumbers: the Targets panel shows each one's AC and saves. portraitOpacity (%): how strong the background
   * portrait is (the picture itself is kept apart, under PORTRAIT_STORE). favStrip: the favorites as chips along the
   * bottom left of This turn (instead of the Favorites tab). reminderChips: a card's reminders as the feats' names
   * only, each opening what it says. critDoubleDice: a critical hit's damage rolled with Dice+ doubles the dice (4d6+8)
   * rather than the total, so the table sees the total that counts. turnRollsOnly: in Owlbear's turn order, only your own turn's rolls (and reactions,
   * saves, Perception and flat checks) go to Dice+; the rest are rolled here. rollHighlight: the latest roll, big, in a
   * panel at the right of This turn (the Reactions column moves left of it). panels may also be 'top': the bar's
   * panels just above This turn. auto...: what the app does by itself (Settings, Automation). coinBulk: 1,000 coins are 1 Bulk (the Gear tab). gapMarks: a card whose text does something the app doesn't says so (abilities.js).
   * tourSeen: the tutorial was played or skipped, so it doesn't start by itself again (Settings, Tutorial). */
  /* fxPins: the effects pinned in the Add an effect window, for every character in this browser; everyone can Aid and take cover. */
  const DEFAULT_PREFS = { fxPins: ['aid', 'cover'], page: 'actions', view: 'now', spellTab: 'all', hideBlocked: true, showText: false, freeHands: false, planTurn: true, planExplore: true, exploreStrip: true, autoOngoing: true, reminders: true, traits: true, cardStyle: 'full', panels: 'top', log: true, theme: 'bone', owlbearTokens: {}, favorites: {},
    turnBorder: true, enemyBorder: true, sideW: 230, logW: 270, sortBy: 'modifier', spellRows: false, hideUntrained: false, reactCol: true,
    dicePlus: true, diceShow: 'everyone', targetSaves: false, reactW: 280, reactH: 250,
    cardWidth: 360, cardFont: 110, cardPad: 140, targetNumbers: false, portraitOpacity: 14, hiddenGear: {}, footMin: false, quickMoves: true, hideNiche: false, coinBulk: true,
    waveAmmo: true, autoMode: true, autoDurations: true, autoClockEnd: false, autoUses: true, autoRecharge: true, autoActivityTime: true, autoStratagem: true, autoPartyClock: true, autoDoing: true, autoInitSend: true, autoTreated: true, autoGear: true, gearTold: {}, autoItemCount: true, autoItemDraw: true, autoStance: true, autoSlots: true, autoHealRoll: false, autoHealApply: false, autoFx: false, autoResults: true, autoLife: true, autoRecovery: true, autoNextPlan: true,
    favStrip: true, reminderChips: false, turnRollsOnly: true, rollHighlight: true, critDoubleDice: true, gapMarks: true, tourSeen: false };
  /* Where the side panels go (Settings → Layout). */
  const PANEL_CHOICES = [{ value: 'top', label: 'Top' }, { value: 'side', label: 'Side panel' }, { value: 'bottom', label: 'Bottom bar' }, { value: 'none', label: 'None' }];
  /* The page's first look: what these were by default until the Top layout, the chips and the roll highlight were. */
  const FIRST_LOOK = { panels: 'side', favStrip: false, quickMoves: false, rollHighlight: false };
  /** Whether saved settings are from before that, with the first look never changed: they give way to the new defaults.
   * Only settings saved back then have turnWide (This turn across the page, which it always is now). */
  const hasFirstLook = (p) => !!p && p.turnWide === false && Object.keys(FIRST_LOOK).every((k) => p[k] === FIRST_LOOK[k]);
  /** Saved settings brought up to date: the side panel and bottom bar switches became one choice (panels), and the card
   * sliders' first defaults (255 px, 100%, 100%), never moved, give way to the new ones, as the first look does. */
  function upgradePrefs(saved) {
    const p = Object.assign({}, saved || {});
    if (p.compact && !p.cardStyle) p.cardStyle = 'compact';
    if (!p.panels && ('side' in p || 'footer' in p)) p.panels = p.footer ? 'bottom' : p.side === false ? 'none' : 'side';
    delete p.side; delete p.footer; delete p.compact;
    if (p.cardWidth === 255 && p.cardFont === 100 && p.cardPad === 100) { delete p.cardWidth; delete p.cardFont; delete p.cardPad; }
    if (hasFirstLook(p)) for (const k of Object.keys(FIRST_LOOK)) delete p[k];
    delete p.turnWide;
    if (p.view === 'strike') p.view = 'offense';     // the Strikes tab became part of Offense
    if (p.view === 'gear' || p.view === 'passive') { p.page = p.view === 'gear' ? 'gear' : 'details'; p.view = 'now'; }     // they became tabs of their own
    return Object.assign({}, DEFAULT_PREFS, p);
  }
  /* The background portraits: { character id: a data: URL }, kept apart from the rest so Export and every save stay small. */
  const PORTRAIT_STORE = ST.KEYS.portraits;
  const SAVER = ST.saver(STORE, LS, KV), PORTRAIT_SAVER = ST.saver(PORTRAIT_STORE, LS, KV);
  const SAVE_WAIT = 300;   // ms: changes this close together are saved once (save())
  const PORTRAIT_MAX = 1100;     // px: an uploaded picture is scaled down to this on its longer side
  /** Saved as { portraits, savedAt }; before IndexedDB, the map itself. */
  function readPortraits() {
    const rec = PRELOAD.portraits;
    if (!rec) return {};
    if (rec.portraits && typeof rec.portraits === 'object') return rec.portraits;
    const map = Object.assign({}, rec);
    delete map.savedAt;
    return map;
  }
  /** A picture file as a data: URL, scaled down to max px on its longer side: WebP where the browser can write it (it
   * keeps a cut-out's see-through background), else PNG, or JPEG when the PNG would be large. */
  function shrinkPicture(file, max) {
    return new Promise((resolve, reject) => {
      const src = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(src);
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        let url = c.toDataURL('image/webp', 0.85);
        if (!url.startsWith('data:image/webp')) { url = c.toDataURL('image/png'); if (url.length > 1500000) url = c.toDataURL('image/jpeg', 0.85); }
        resolve(url);
      };
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('not a picture this browser can show')); };
      img.src = src;
    });
  }
  /* Who sees a Dice+ roll in Owlbear, as Dice+ names it. Not 'gm_only': that rolls on the GM's screen, not the player's. */
  const DICE_SHOW = [{ value: 'everyone', label: 'Everyone sees' }, { value: 'dm', label: 'The GM and me' }, { value: 'self', label: 'Only me' }];
  /* The conditions the Hit points panel always shows as chips; the rest come with More. Ones on you always show. */
  const quickAt = (key) => { const i = QUICK_CONDITIONS.indexOf(key); return i < 0 ? 100 : i; };
  const QUICK_CONDITIONS = ['off-guard', 'frightened', 'sickened', 'prone', 'grabbed', 'clumsy', 'enfeebled', 'stupefied', 'drained', 'fatigued', 'slowed', 'stunned', 'wounded', 'dying', 'doomed'];
  /* Column widths the dividers may set (px): the side panel and the rolls column. */
  const WIDTHS = { sideW: [180, 440], logW: [220, 560], reactW: [200, 640] };
  const REACT_H = [100, 900];   // the This turn row's least height (its bottom divider; the pref keeps its old name, reactH)
  /* Settings: the pages down the left of the panel, and each page's switches (prefs keys). needs: shown only while that
   * other switch is on ('portrait': while there is a portrait, 'spells': for a character with spells; optShown). The Cards page also has the card style, Colours the schemes
   * and Owlbear Rodeo its link (in index.html). */
  const CARD_STYLES = [{ value: 'full', label: 'Full' }, { value: 'compact', label: 'Compact' }, { value: 'line', label: 'Line' }];
  /* An option with type 'range' is a slider (min, max, step, unit); the rest are switches. */
  const SETTINGS_PAGES = [
    { key: 'turn', icon: '⚔', label: 'Your turn', options: [
      { key: 'planTurn', label: 'Plan the turn in a This turn bar', hint: 'The action buttons add a card to the bar instead of using it. Drag the cards into order: each one shows whether it can be used by then.' },
      { key: 'planExplore', label: 'Plan activities in a This exploration bar', hint: 'While exploring, activities (Treat Wounds, Refocus, Repair, longer spells) go in the bar first, with the time they will take and what that would end. Off: they are done at once.' },
      { key: 'exploreStrip', label: 'Your 10-minute activities as chips under This exploration', hint: 'The ones you are trained in or that need no skill, after any you pinned: click one to add it, with no need to find its card.', needs: 'planExplore' },
      { key: 'reactCol', label: 'Reactions column beside This turn', hint: 'Your favorite reactions (right-click one and pin it), as one-line cards, ready for the others\' turns, with the Strikes they can make (no multiple attack penalty off your turn). Every reaction is still with the other cards too.', needs: 'planTurn' },
      { key: 'favStrip', label: 'Favorites as chips under This turn', hint: 'Your pinned cards as names with their action cost, along its bottom left: click one to add it (spells with a choice of actions ask how many). Reactions stay in their column. Arrows show when there are more than fit. The ★ at the start opens the whole Favorites cards, in place of the Favorites tab.', needs: 'planTurn' },
      { key: 'rollHighlight', label: 'Roll highlight', hint: 'Your latest attack or check, big, at the right of This turn (the Reactions column moves left of it): the number tumbles and lands, green for a hit, red for a miss, and the damage under it. What you need to hit shows once the GM has revealed the target\'s numbers.' },
      { key: 'quickMoves', label: 'Strike | Stride | Step under This turn', hint: 'One joined chip in its bottom right corner, to add the three commonest actions without finding their cards. Strike uses the weapon in your hand (it asks which when you hold two).', needs: 'planTurn' },
      { key: 'freeHands', label: 'Changing what\'s in your hands costs no actions' },
      { key: 'targetNumbers', label: 'Targets\' AC and saves', hint: 'Under each one in the Targets panel. Off: its AC button shows them.' }
    ] },
    { key: 'cards', icon: '▤', label: 'Cards', extra: ['cardStyle'], options: [
      { key: 'cardWidth', type: 'range', min: 200, max: 520, step: 5, unit: ' px', label: 'Card width', hint: 'The least width of a card: the cards share each row out above it.' },
      { key: 'cardFont', type: 'range', min: 70, max: 150, step: 5, unit: '%', label: 'Text size', hint: 'Everything on the cards, buttons included.' },
      { key: 'cardPad', type: 'range', min: 40, max: 240, step: 10, unit: '%', label: 'Card padding', hint: 'The space inside each card, round its text.' },
      { key: 'hideBlocked', label: 'Hide what I can\'t use' },
      { key: 'hideUntrained', label: 'Hide skill actions I\'m untrained in' },
      { key: 'hideNiche', label: 'Hide niche actions', hint: 'Avert Gaze, Maneuver in Flight, Treat Poison, Conceal an Object, Point Out, Mount, Dismiss, High Jump and Drop Prone. A search still finds them, and a favorite stays.' },
      { key: 'spellRows', label: 'Spells as rows, not cards', needs: 'spells' },
      { key: 'reminders', label: 'Reminders from my feats', hint: 'What your other feats say about a card, under it.' },
      { key: 'reminderChips', label: 'Reminders as chips', hint: 'Only the feats\' names under a card ("Titan Wrestler", "Assurance (Athletics)"): click one to read what it says.', needs: 'reminders' },
      { key: 'gapMarks', label: 'Mark what I do by hand', hint: 'A card whose text deals damage, heals, or gives a condition or bonus the app doesn\'t work out yet says so: "By hand: conditions".' },
      { key: 'traits', label: 'Traits' },
      { key: 'showText', label: 'Rules text open on every card' }
    ] },
    { key: 'automation', icon: '⚙', label: 'Automation', intro: 'What the app does for you. Switch off what you would rather do by hand: it then shows what to do, with a button where it can.', options: [
      { key: 'autoMode', label: 'Switch between Encounter and Exploration', hint: 'Encounter when one starts at your table in Owlbear, Exploration when it is over or you end it. What ends with it waits for you to say so. Off: only with the switch at the top.' },
      { key: 'autoDurations', label: 'Durations run down with the exploration clock', hint: 'Effects and conditions lose the time you add. Off: the time added has a button for it in the rolls.' },
      { key: 'autoClockEnd', label: 'End effects of 10 minutes or more without asking', hint: 'Off: when added time would end one, you can end it or keep it.', needs: 'autoDurations' },
      { key: 'autoUses', label: 'Uses come back with the exploration clock', hint: 'What you can do once every 10 minutes or once an hour. Off: a button in the rolls.' },
      { key: 'autoRecharge', label: 'Keep track of a breath that has to recharge', hint: 'A battle form\'s Dragon Breath rolls its 1d4 rounds as you use it, and waits that long. Off: a button in the rolls.' },
      { key: 'autoActivityTime', label: 'Activities take their time', hint: 'While exploring, Treat Wounds, Refocus, Repair and the like move the clock 10 minutes, or fill time you added. Off: a button in the rolls.' },
      { key: 'autoOngoing', label: 'Defend raises your shield when a fight starts', hint: 'Until your first turn, with a shield in hand. Off: the app reminds you when you roll initiative.' },
      { key: 'autoPartyClock', label: 'Follow the GM\'s clock', hint: 'Time the GM adds in the GM Aid comes to you to fill with activities, and runs your durations down. Off: a button takes it, and your own clock stays.' },
      { key: 'autoDoing', label: 'Tell the GM what I do while exploring', hint: 'What you do while travelling, your activities and what you plan, for the GM Aid.' },
      { key: 'autoInitSend', label: 'Send my initiative to the GM', hint: 'To the GM Aid, as you roll it. Off: a button in the rolls.' },
      { key: 'autoTreated', label: 'Remember who was treated', hint: 'And when they can be again: Treat Wounds and Battle Medicine. Off: a button in the rolls.' },
      { key: 'autoGear', label: 'My gear changes my numbers', hint: 'Attacks, damage, AC, saves, skills and Speed follow what you wear, wield and invest here. Off: the Gear tab only says what would change.' },
      { key: 'autoItemCount', label: 'Count items as I use them', hint: 'A potion, a talisman, a bomb, a versatile vial or a special arrow comes off its count in Gear as it is used. Its line in the rolls can put it back.' },
      { key: 'waveAmmo', label: 'Don\'t count ordinary ammunition', hint: 'Arrows, bolts, sling bullets and rounds never run out. Off: each shot takes one, and you need some left to shoot. Special ammunition is counted either way.' },
      { key: 'autoItemDraw', label: 'Draw an item when I use it', hint: 'One button draws it and uses it, for the actions of both. Off: draw it first, then use it.' },
      { key: 'autoSlots', label: 'Spend spell slots, Focus Points, staff charges and wands as I cast', hint: 'Off: click them in the Spells panel.' },
      { key: 'autoHealRoll', label: 'Roll healing straight away', hint: 'For healing with no check: potions, spells, abilities. Off: a Roll healing button.' },
      { key: 'autoHealApply', label: 'Give the healing rolled', hint: 'To the ally picked in Allies or on the card, else to you when it is an item of yours or can only heal you. Off: buttons for you and your allies.' },
      { key: 'autoFx', label: 'Put a listed effect on me when I use its card', hint: 'A mutagen, Heroism, a parry. Not while an ally is picked. Bonuses read from an item\'s text always wait for you to check them.' },
      { key: 'autoStance', label: 'Keep track of my stance, kinetic aura, divine spark or unleashed psyche', hint: 'Channel Elements starts your aura and an overflow impulse ends it. Shift Immanence and transcendences move your spark. Using a stance puts you in it, with its bonuses and attacks, and ends the one before. Unleash Psyche is on for 2 rounds. Off: switch them on and off in States.' },
      { key: 'autoStratagem', label: 'Use my stratagem\'s d20 for the next Strike', hint: 'Devise a Stratagem rolls it and keeps it; the next Strike it fits uses it, with Intelligence when that is better and Strategic Strike on. Off: roll it yourself.' },
      { key: 'autoResults', label: 'Put a skill action\'s result on', hint: 'Prone from a Trip, frightened from Demoralize, on your target or on you, once the result is known. Off: a button.' },
      { key: 'autoLife', label: 'Dying and wounded follow my Hit Points', hint: 'Going down, being hit while down, and getting up again. The GM Aid keeps them itself while you are linked to it.' },
      { key: 'autoNextPlan', label: 'End turn clears This turn', hint: 'And shows your next turn, with every action back, to plan while the others act. Off: the steps stay on the bar until your next turn starts.', needs: 'planTurn' },
      { key: 'autoRecovery', label: 'Recovery checks at the start of my turn', hint: 'Rolled for you while you are dying. Off: a button by your Hit Points.' }
    ] },
    { key: 'gear', icon: '⚖', label: 'Gear', options: [
      { key: 'coinBulk', label: 'Coins count towards Bulk', hint: 'Every 1,000 coins, of any kind, weigh 1 Bulk.' }
    ] },
    { key: 'layout', icon: '◫', label: 'Layout', extra: ['panels'], options: [
      { key: 'log', label: 'Rolls column', hint: 'Targets and the log of your rolls.' }
    ] },
    { key: 'colours', icon: '◐', label: 'Colours', extra: ['theme'], options: [] },
    { key: 'portrait', icon: '▣', label: 'Portrait', options: [
      { key: 'portraitOpacity', type: 'range', needs: 'portrait', min: 3, max: 60, step: 1, unit: '%', label: 'Background strength', hint: 'How much of the portrait shows through. The cards are a little see-through while there is one.' }
    ] },
    { key: 'saving', icon: '⛁', label: 'Saving & backups', options: [] },
    { key: 'tutorial', icon: '?', label: 'Tutorial', options: [] },
    { key: 'owlbear', icon: '⬢', label: 'Owlbear Rodeo', extra: ['turnBorder', 'enemyBorder', 'dicePlus', 'diceShow', 'turnRollsOnly', 'critDoubleDice', 'targetSaves'], options: [] }
  ];
  /* Damage types as a Strike's line card writes them: "2d8+7s". */
  const DMG_SHORT = { slashing: 's', piercing: 'p', bludgeoning: 'b' };

  /* Colour schemes: Bone Ledger's own, and the GM Aid's six. The colours are in styles.css (:root[data-theme="..."]).
   * swatch: [background, panel, accent], for the buttons in Settings. */
  const THEMES = [
    { id: 'bone', label: 'Bone', swatch: ['#14131a', '#1e1c24', '#c9a45c'] },
    { id: 'midnight', label: 'Midnight', swatch: ['#141920', '#1c222c', '#4db6c0'] },
    { id: 'ember', label: 'Ember', swatch: ['#1a1512', '#231c17', '#e0913a'] },
    { id: 'frost', label: 'Frost', swatch: ['#101820', '#172430', '#6fc3e8'] },
    { id: 'verdant', label: 'Verdant', swatch: ['#121a15', '#19241d', '#7cc77e'] },
    { id: 'crimson', label: 'Crimson', swatch: ['#1a1215', '#241a1e', '#d9627a'] },
    { id: 'parchment', label: 'Parchment', swatch: ['#e9e1d1', '#f6f0e3', '#2f7f86'] }
  ];
  function applyTheme(id) {
    if (typeof document === 'undefined') return;
    document.documentElement.setAttribute('data-theme', THEMES.some((t) => t.id === id) ? id : 'bone');
  }

  const ROOT = {
    data() {
      const saved = readStore() || {};
      const { characters, unbuilt } = ST.expandAll(saved.characters, PRELOAD.builds);
      return {
        characters,
        unbuilt,               // { id: slim character } whose cards weren't kept: built again from their files (rebuildOld)
        building: false,       // ...while that is under way
        trackers: saved.trackers || {},
        activeId: saved.activeId || null,
        prefs: upgradePrefs(saved.prefs),
        backupAt: saved.backupAt || null,   // when the last whole backup was exported (ISO)
        storeInfo: { persisted: null, usage: null, kv: !!KV },   // Settings, Saving: what the browser says
        importAsk: null,       // the Import window: { text (a JSON ID), error, busy }
        restoreOffer: null,    // a backup file read, waiting for Add or Replace: { b, merge, replace, file }
        beforeRestore: false,  // this session restored a backup: Undo restore is offered
        home: false,           // the opening screen, picked with Home while a character is open
        charsOpen: false,      // the header's Characters menu
        newLook: hasFirstLook(saved.prefs),   // the page looks different from last time (the new defaults): said once, with a way back
        tour: null,            // the tutorial, while it plays: { key: its step, was: { id, home, page, view } to go back to, asked: not started by itself }
        tourParts: T.PARTS,
        settingsOpen: false,
        settingsTab: 'turn',   // the Settings page shown (watched: Saving reads the browser's storage figures)
        settingsPages: SETTINGS_PAGES,
        cardStyles: CARD_STYLES,
        panelChoices: PANEL_CHOICES,
        cardMenu: null,        // a card's right-click menu: { o, x, y } while it is open
        portraits: readPortraits(),   // { character id: data: URL }: the background portraits (Settings, Portrait)
        fxOpen: '',            // the effect whose details show (Hit points panel)
        fxAdd: null,           // the Add an effect window: { search, form (the custom form's fields, or null) } while it is open
        condPalette: null,     // the + palette of every condition (Hit points panel): its place on screen while open
        quickPick: false,      // the Strike | Stride | Step chip's list of Strikes, while open
        favPick: null,         // the favorite chip whose action count is being picked (a spell cast with 1 to 3)
        favPickLeft: 0,        // ...and where its list opens (px from the strip's left)
        favScroll: { l: false, r: false },   // whether the favorites strip has more to its left or right
        // The roll highlight: { key, checks: [slot], damage: slot | null }. A check slot is { key, label, lo, hi, entryId
        // (its log entry; null while the dice are out), n (raised to land it again), landed }; the damage slot has total.
        hl: null,
        pagesIn: false,                       // the list of Archives pages is here (CATALOG.pages)
        catalog: null,                        // the catalogue window: { search, kind, level, common, shown, n: { name: count }, open: name, ready, error }
        shopWin: null,                        // the GM's shops and loot, open: { tab: the shop's or container's id, n: { item id: count }, open: item id or slot, search, dice: { container id: { sides: count } }, ready, error, note }
        shopBuys: {},                         // what the GM Aid was asked to sell: { request id: { who (character id), x (the shop's item), is (SHP.resolve's), n, cp, shop } }
        shopWait: '',                         // the request still waiting for its answer
        lootAsk: null,                        // a roll, take or leave the GM Aid hasn't put on the map yet: { id, box, was: lootSig before it }
        lootSaid: {},                         // { request id: what to say before the GM Aid's answer to it }
        giftsGot: saved.giftsGot || [],       // ids of what the GM Aid sent for your gear that is in it (or was: Undo), so none goes in twice
        gearDiff: null,                       // after importing a file again: { id, name, rows (G.differences), picks, before: the tracker, full: the character }
        gearBook: saved.gearBook || {},       // what is kept of each item added from the catalogue (C.bookEntry), by name
        gearDrag: null,                       // an item being dragged in the Gear tab: { key, over }
        dragKey: null,         // the This turn step being dragged
        dropAt: null,          // where it would land
        search: '',
        kindFilter: 'all',     // the Class / Standard / Gear filter beside the search
        kinds: O.KINDS,
        themes: THEMES,
        dc: null,
        log: [],
        open: {},
        undoStack: [],
        notes: [],
        message: '',
        busy: false,
        condPick: '',
        castRank: {},          // { spell option id: the slot rank picked on its card }
        timeTold: {},          // { option id: the minutes the GM said it takes, typed on its card }
        skillPick: {},         // { option id: the skill picked on its card (Aid, Escape) }
        spellMode: {},         // { Harm or Heal's option id: 'heal' | 'harm', picked on its card }
        clockWhat: '',         // what the time added to the exploration clock was for
        clockAsk: null,        // { min, what, names }: it would end effects of 10 minutes or more, waiting for the answer (go)
        clockShare: false,     // the next activity shares the last one's time
        patients: [],          // who your next Treat Wounds or Battle Medicine is for: 'me' and names in small letters
        healPick: {},          // { healing check's option id: the DC picked on its card (Treat Wounds, Battle Medicine) }
        activityPick: {},      // { Strike activity id: { weapons: [Strike option ids], targets } picked on its card }
        targetForm: null,      // the Targets panel's add or edit form: { id?, name, ac, fortitude, reflex, will, perception, maxHp }
        targetHp: '',
        targetStats: O.TARGET_STATS,
        hpInput: '',
        tempInput: '',
        sorts: O.SORTS,
        demos: [{ key: 'bard', label: 'Bard 5' }, { key: 'ranger', label: 'Ranger 5' }, { key: 'rogue', label: 'Rogue 5' }, { key: 'swashbuckler', label: 'Swashbuckler 5' }],
        groups: GROUPS,
        conditionList: O.CONDITION_LIST,
        untilChoices: O.UNTIL_CHOICES,
        storeError: '',
        // The Owlbear link (link.js, owlbear.js): the channel code, how the connection stands, and the room as the
        // companion last sent it. linkSynced: { token id: the HP that token and this page last agreed on }.
        linker: null,          // the relay link (markRaw): data, so diceOn and the rest see it come and go
        linkCode: null,
        linkState: { state: 'closed', peers: { owlbear: 0, ledger: 0 } },
        linkPaste: '',
        linkError: '',
        room: null,
        linkSynced: {},
        // Your conditions and effects in the GM Aid (gm-sync.js). gmBase: { character id: { key, state } }, what the two
        // last agreed on: saved, but never part of Undo. gmPending: { id, state } while a change is on its way.
        gmBase: saved.gmBase || {},
        gmPending: null,
        gmSilent: false,       // the last change got no answer: said once, tried again with the next
        gearSearch: '',        // the Gear tab's own search
        spellNames: [],        // every spell's name, for the one in a wand (loaded when asked for)
        spellSearch: '',       // and the Spells and Details tabs' own
        detailSearch: '',
        mainTabs: MAIN_TABS,
        skillRankChoices: PG.RANKS.map((r) => ({ key: r, label: PG.RANK_NAME[r] })),
        healFor: '',           // who your next healing is for, picked in Allies or on a healing card: 'me', an ally's id, or ''
        healAmount: '',        // the HP typed in the picked ally's row
        give: null,            // the window that gives healing or an effect to allies: { kind, effect | amount, title, picked, entry }
        linkRelay: LINK_RELAY,
        rolling: 0,            // rolls out with Dice+
        checkWait: false,      // a check's d20 is out with Dice+: no other check until it is back
        turnSendId: null,      // End turn, sent to the GM Aid to pass the turn: its answer goes on the log entry
        turnSendMine: false,   // ...sent on your turn in Owlbear's order (a refusal is flashed only then)
        diceShowChoices: DICE_SHOW,
        diceDown: '',          // why Dice+ is off for now (it didn't answer), or ''
        diceDownTimer: null,
        runeEdit: null,        // the rune picker: { key, potency, second, property, ready, error }
        diceMiss: null         // { text, at }: the last roll that was meant for Dice+ but made here, and why
      };
    },
    computed: {
      /** The active character as built from its file. */
      baseCharacter() { return this.activeId ? this.characters[this.activeId] || null : null; },
      /** The character in play: in a battle form while one is on (forms.js), else as the player has it. */
      character() {
        const ch = this.ownCharacter, effects = ch && this.trackers[this.activeId] && this.trackers[this.activeId].effects, sig = F.signature(effects), was = this._formed;
        if (!sig) return ch;
        if (!was || was.of !== ch || was.sig !== sig) this._formed = { of: ch, sig, ch: F.shaped(ch, effects) };
        return this._formed.ch;
      },
      /** The character as the player has it: its gear, and the skill ranks its file didn't tell. */
      ownCharacter() {
        const ch = this.gearedCharacter, t = ch && this.trackers[this.activeId], ranks = t && t.skillRanks, wands = t && t.wands;
        if (!ranks && !wands) return ch;
        // (a wand's card goes by its item, so how many are left counts)
        const book = this.gearBook, sig = JSON.stringify([ranks, wands && SV.wands(ch, t).map((w) => [w.key, w.spell, w.rank])]), was = this._mine;
        if (!was || was.of !== ch || was.sig !== sig || was.book !== book) this._mine = { of: ch, sig, book, ch: PG.withRanks(wands ? C.withWands(ch, t, book) : ch, ranks) };
        return this._mine.ch;
      },
      /** With what the player added to its gear: the same object until one of those changes, as most of the screen is worked out from it. */
      gearedCharacter() {
        const base = this.baseCharacter, own = base && base.gear && this.trackers[this.activeId] && this.trackers[this.activeId].gear, added = (own && own.added) || [];
        if (!own || (!added.length && !own.items)) return base;
        // what an added weapon's Strike goes by: your proficiencies, runes or level, whether any is left, and the switch
        // (and what your runes, armor and handwraps change: the runes of each item, and where a suit is, and whether it is invested)
        const layer = own, runes = Object.entries(layer.items || {}).filter((e) => e[1].runes).map((e) => [e[0], e[1].runes, e[1].n]);
        const suits = base.gear.items.filter((i) => i.armor || i.wraps || i.bonuses).map((i) => i.key).concat(added.map((a) => a.key)).map((k) => { const m = (layer.items || {})[k]; return m ? [k, m.n > 0 || m.n === undefined, m.place, m.invested] : 0; });
        const auto = this.prefs.autoGear !== false, left = added.map((a) => !!((layer.items || {})[a.key] || {}).n);
        const book = this.gearBook, sig = JSON.stringify([added, left, suits, runes, layer.prof, layer.abp, auto]), was = this._withGear;
        if (was && was.base === base && was.sig === sig && was.book === book) return was.ch;
        this._withGear = { base, sig, book, ch: dressed(C.withGear(base, added, book, { layer, auto }), layer, auto) };
        return this._withGear.ch;
      },
      /** The added items, of every character, whose record isn't kept or is from an older version. */
      bookWants() {
        const names = new Set(Object.values(this.trackers).flatMap((t) => ((t && t.gear && t.gear.added) || []).map((a) => a.name).concat(Object.values((t && t.wands) || {}).filter((w) => w.spell).map((w) => 'spell:' + w.spell))));
        return [...names].filter((n) => !this.gearBook[n] || this.gearBook[n].build !== C.BUILD).join('\n');
      },
      shelves() { return G.SHELVES; },
      /** The catalogue window's list: what fits its search, and as many of it as are shown. */
      catalogFound() { return !this.catalog || !this.catalog.ready ? [] : !this.catalogLink ? G.browse(CATALOG.list, this.catalog) : this.linkFound ? this.linkFound.rows : []; },
      /** What the search is when a link was pasted in it: { page, id } or { error }; null for words. */
      catalogLink() { return this.catalog ? AR.read(this.catalog.search) : null; },
      /** What the pasted link leads to (AR.find), once both lists are here; null for nothing. */
      linkFound() { const l = this.catalogLink; return l && l.page && this.catalog.ready && this.catalog.pages === 'ready' ? AR.find(CATALOG.pages, CATALOG.list, l) : null; },
      catalogRows() {
        const cat = this.catalog, coins = this.gearView && this.gearView.coins;
        if (!cat || !coins) return [];
        const have = this.gearView.coinsKnown ? G.worth(coins) : null;
        return this.catalogFound.slice(0, cat.shown).map((r) => {
          const p = G.priceOf(r), n = cat.n[r.name] || (p ? p.per : 1), list = G.costOf(r, n), typed = cat.price[r.name], set = typed !== undefined && typed !== '', cost = set ? G.readMoney(typed) : G.costAt(r, n, cat.percent), own = G.sameAs(this.character, this.tracker, r);
          return { r, n, per: p ? p.per : 1, cost, list, set, bad: set && cost === null, priceText: set ? typed : cost === null ? '' : G.moneyText(cost), have: own ? own.n : 0, short: cost === null ? (set ? 'Type a price such as 3 gp 5 sp' : 'No price in the list: type what you pay') : have === null ? 'Type your coins in first' : cost > have ? 'You have ' + G.moneyText(have) : '' };
        });
      },
      /* ----- the shops and loot containers the GM opened (pc-sync.js SHOP and LOOT, shop.js): one window, with a tab for each ----- */
      shops() { return this.linkStatus.level !== 'off' && this.room ? OB.shopsOf(this.room.tokens) : []; },
      boxes() { return this.linkStatus.level !== 'off' && this.room ? OB.lootOf(this.room.tokens) : []; },
      stalls() {
        return this.shops.map((s) => ({ id: s.id, loot: false, name: s.name, note: s.items.length + ' item' + (s.items.length === 1 ? '' : 's') }))
          .concat(this.boxes.map((b) => ({ id: b.id, loot: true, name: b.name, note: b.slots.filter((x) => x !== 0).length + ' of ' + b.slots.length + ' left' })));
      },
      /** The tab shown: the one picked, or the first when that has closed. */
      stall() { const w = this.shopWin; return w ? this.stalls.find((s) => s.id === w.tab) || this.stalls[0] || null : null; },
      shop() { return this.stall && !this.stall.loot ? this.shops.find((s) => s.id === this.stall.id) : null; },
      box() { return this.stall && this.stall.loot ? this.boxes.find((b) => b.id === this.stall.id) : null; },
      stallKey() { return JSON.stringify(this.character ? this.stalls.map((s) => [s.id, s.loot, s.name]) : []); },
      /** What each thing in it is ({ item id, or slot: SHP.resolve's }), once the lists are here. Worked out again only when its items change, not with every move on the map. */
      shopItems() {
        const items = this.shop ? this.shop.items : this.box ? this.box.slots.map((x, i) => (x && x !== 1 ? Object.assign({ id: String(i + 1) }, x) : null)).filter(Boolean) : [];
        if (!items.length || !this.shopWin.ready) return {};
        const sig = JSON.stringify([this.pagesIn, items.map((x) => [x.id, x.name, x.level, x.cp, x.page])]);
        if (!this._shopItems || this._shopItems.sig !== sig) this._shopItems = { sig, is: SHP.resolve(items, CATALOG.libs, this.pagesIn ? CATALOG.pages : null) };
        return this._shopItems.is;
      },
      /** The loot container shown, for you: SHP.lootView's, with about (what you found, or the known item you opened) and stop (why you can't roll). */
      loot() {
        const b = this.box, w = this.shopWin;
        if (!b) return null;
        const v = SHP.lootView(b, this.myToken && OB.linkOf(this.myToken), w.dice[b.id]), n = v.find ? v.find.slot : Number(w.open), c = v.cells[n - 1], is = this.shopItems[n] || null;
        return Object.assign(v, { picked: w.dice[b.id] || {}, known: v.cells.some((x) => x.x), busy: !!this.lootAsk,
          about: c && c.x ? { n, x: c.x, is, url: SHP.urlOf(c.x), text: is && is.spell ? SHP.spellText(is) : '' } : null,
          stop: this.shopStop || (v.left === 0 ? 'You have no rolls left here' : this.lootAsk ? 'Waiting for the GM Aid' : !v.dice.text ? 'Pick your dice first' : '') });
      },
      lootDice() { return SHP.DICE; },
      /** Your part of the container a request is out for, as text: once it changes, the GM Aid has done it. */
      lootSig() { return this.lootAsk ? this.lootSigOf(this.lootAsk.box) : ''; },
      /** What the GM Aid has for your gear, with whether it can be told: '' for nothing. */
      giftKey() { const t = this.character && this.tracker ? this.myToken : null, ids = t ? OB.giftsOf(t).map((g) => g.id) : []; return ids.length ? [this.activeId, this.linkStatus.level].concat(ids).join(' ') : ''; },
      /** Why nothing can be bought now, or ''. */
      shopStop() { return this.linkStatus.level !== 'ok' ? this.linkStatus.text : !this.myToken ? 'No token of yours is linked in this room: the GM links it, or pick it in Settings, Owlbear Rodeo.' : ''; },
      shopGroups() {
        const s = this.shop, v = this.gearView, w = this.shopWin;
        if (!s || !w || !v) return [];
        const have = v.coinsKnown ? G.worth(v.coins) : null, words = w.search.trim().toLowerCase().split(/\s+/).filter(Boolean), out = [], cls = String(this.character.className || '').toLowerCase();
        for (const x of s.items) {
          if (!words.every((q) => (x.name + ' ' + (x.for || '') + ' ' + (x.group || '')).toLowerCase().includes(q))) continue;
          const is = this.shopItems[x.id] || null, most = x.left === null ? 999 : x.left, n = Math.max(1, Math.min(most, w.n[x.id] || 1)), cost = x.cp === null ? null : x.cp * n, own = is && G.sameAs(this.character, this.tracker, { name: is.name });
          const short = this.shopStop || (!is ? 'Loading the item list' : x.left === 0 ? 'Sold out' : cost === null ? 'No price: ask the GM' : have === null ? 'Type your coins in first (Gear tab)' : cost > have ? 'You have ' + G.moneyText(have) : this.shopWait ? 'Waiting for the GM Aid' : '');
          const label = x.group || '';
          let g = out.find((y) => y.label === label);
          if (!g) out.push(g = { label, rows: [] });
          g.rows.push({ x, is, n, most, cost, short, have: own ? own.n : 0, mine: !!x.for && !!cls && x.for.toLowerCase() === cls, url: SHP.urlOf(x), text: w.open === x.id && is && is.spell ? SHP.spellText(is) : '', poor: have !== null && cost !== null && cost > have });
        }
        return out;
      },
      tracker() { return this.character ? this.trackers[this.activeId] || null : null; },   // none while its character is unbuilt
      /** The actions of the turn shown (the next one, once yours has ended). */
      pool() { return this.tracker ? O.actionPool(this.planFrom.conditions, this.planFrom.turn) : O.actionPool([]); },
      /** The same as you stand now: whether you have a reaction, and what your conditions do to your turns. */
      poolNow() { return O.actionPool(this.tracker ? this.tracker.conditions : []); },
      actionsLeft() { return this.tracker ? Math.max(0, this.pool.total - this.planFrom.turn.actionsUsed) : 0; },
      pips() {
        const out = [];
        if (!this.tracker) return out;
        const used = this.planFrom.turn.actionsUsed;
        for (let i = 0; i < Math.max(this.pool.total, used); i++) out.push({ used: i < used, extra: i >= this.pool.total - this.pool.extra && i < this.pool.total && this.pool.extra > 0, over: i >= this.pool.total });
        for (let i = 0; i < this.pool.lost && out.length < 3 + this.pool.extra; i++) out.push({ lost: true });
        return out;
      },
      /** Whether the This turn plan has steps still to do: then the cards and the Hands panel show the turn as it will
       * stand after them, so what you pick next is seen as the next step. */
      /** Exploration mode: no turns, so nothing is planned and no action is counted. */
      exploring() { return O.exploring(this.tracker); },
      planOn() { return this.prefs.planTurn && !this.exploring; },
      /** The bar of planned steps: This turn, or while exploring This exploration. */
      stepsOn() { return this.exploring ? this.prefs.planExplore : this.planOn; },
      /** The exploration plan played out (O.planExplore). */
      exploreResult() {
        if (!this.character || !this.exploring || !this.prefs.planExplore) return { steps: [], add: 0, start: 0 };
        return O.planExplore(this.tracker, this.character, this.plan, { castRank: this.castRank, skillPick: this.skillPick, keepSlots: !this.prefs.autoSlots, keepItems: !this.prefs.autoItemCount, keepStance: !this.prefs.autoStance, durations: this.prefs.autoDurations, uses: this.prefs.autoUses });
      },
      /** Initiative as it stands (O.initiative), and what you do while the party travels. */
      initNow() { return this.tracker && this.character ? O.initiative(this.tracker, this.character, { byHand: !this.prefs.autoOngoing }) : null; },
      /** A fight that started by itself, with initiative still to roll. */
      initOpen() { return !!this.tracker && !this.exploring && this.liveEncounter && (this.tracker.round || 1) <= 1 && !Number.isFinite((this.tracker.init || {}).total); },
      ongoingRows() {
        if (!this.character) return [];
        const on = this.tracker.ongoing || [], ch = this.character, trained = C.isTrained(ch, 'survival') ? '' : 'Needs training in Survival.';
        // all of them, the ones you lack something for dimmed with why
        const lacks = { defend: (ch.shields || []).length ? '' : 'You have no shield to raise.', track: trained, 'cover tracks': trained, 'detect magic': ch.options.some((o) => C.key(o.name) === 'detect magic') ? '' : 'Needs the Detect Magic spell.' };
        return (ch.tactics || []).map((t) => Object.assign({ lacks: lacks[t.key] || '', on: on.includes(t.key), text1: t.text.split('\n')[0], both: on.length === 1 && !on.includes(t.key) ? O.togetherBy(ch, on[0], t.key) : null }, t));
      },
      /** The other exploration activities, done once instead of going on: the cards that aren't in ongoingRows. */
      onceRows() {
        if (!this.character || !this.exploring) return [];
        const ongoing = new Set((this.character.tactics || []).map((t) => t.key));
        return this.cards.filter((c) => c.o.group === 'exploration' && !O.isDowntime(c.o) && !ongoing.has(C.key(c.o.name)));
      },
      /** Hands change for free: the setting, or no turn to spend actions in. */
      handsFree() { return this.prefs.freeHands || this.exploring; },
      /** What watches the table for an encounter starting or ending (O.modeStep). */
      modeKey() { return [this.activeId, this.liveEncounter, this.encounterOver, !!(this.tracker && this.tracker.liveSeen)].join(':'); },
      clock() { return O.clockOf(this.tracker); },
      openTime() { return O.openTime(this.tracker); },
      /** The clock's list, without the open time at its end, which has a row of its own. */
      clockRows() { const l = this.clock.log; let i = l.length; while (i && !l[i - 1].what) i--; return l.slice(0, i); },
      shareable() { return O.shareable(this.tracker); },
      /** What can fill open time: the cards that take minutes and can be used now. */
      fillers() { return this.exploring && this.openTime ? this.cardsNow.filter((c) => c.view.status !== 'blocked' && O.activityTime(c.o, this.character)) : []; },
      waiting() { return this.tracker ? O.treatedNow(this.tracker) : []; },
      /** An encounter left without ending it: what ending it clears, or null when there is nothing to ask. */
      endAsk() { return this.tracker && this.tracker.endAsk ? O.encounterEnds(this.tracker, this.character) : null; },
      planPending() { return !!(this.planOn && this.tracker && this.plan.some((p) => !p.done)); },
      /** Your turn has ended, so what is planned is the next one (Settings, Automation). */
      nextUp() { return !!(this.planOn && this.prefs.autoNextPlan && this.tracker && this.tracker.turn.ended); },
      /** The turn the plan starts from: the turn as it stands, or once it has ended the next one as it will start. Only
       * for showing and planning: the tracker itself stays between turns until the next one really starts. */
      planFrom() { return this.nextUp ? O.nextTurn(this.tracker, this.character, { gmCounts: this.gmCounts }) : this.tracker; },
      /** The plan played out: { steps, end } (O.planTurn). */
      planResult() {
        if (!this.character || !this.tracker || !this.planOn) return { steps: [], end: this.tracker };
        return O.planTurn(this.planFrom, this.character, this.plan, { castRank: this.castRank, skillPick: this.skillPick, freeHands: this.prefs.freeHands, picks: this.activityPick, keepSlots: !this.prefs.autoSlots, keepItems: !this.prefs.autoItemCount, keepStance: !this.prefs.autoStance, countAmmo: !this.prefs.waveAmmo });
      },
      unbuiltNames() { return Object.values(this.unbuilt).map((ch) => ch.name); },
      /** Saved characters an older version built, with no file kept to build them again from. */
      // (before builds were numbered: one with no class DC was built before weapon groups and class DC came in)
      /** The class choices the file didn't name, and the ones picked here: [{ feature, options, picked, by }]. The ones the
       * file names (by 'sheet') aren't asked about. */
      classChoicesShown() { return ((this.character && this.character.classChoices) || []).filter((c) => c.by !== 'sheet'); },
      staleNames() { return Object.values(this.characters).filter((ch) => !ch.source && (ch.built ? ch.built !== C.BUILD : !('classDc' in ch))).map((ch) => ch.name); },
      targets() { return (this.tracker && this.tracker.targets) || []; },
      /** The picked target, or null. */
      target() { return O.currentTarget(this.tracker); },
      /* ---------- The Owlbear link ---------- */
      /** The tokens the GM Aid links to PCs in the room, for picking your own. */
      pcTokens() { return ((this.room && this.room.tokens) || []).filter((t) => (OB.linkOf(t) || '').startsWith('pc:')); },
      /** Your token in the room: the one picked in Settings, else the one named like the character. */
      myToken() {
        if (!this.room || !this.character) return null;
        const picked = (this.prefs.owlbearTokens || {})[this.activeId];
        return OB.myToken(this.room.tokens, this.character, this.room.player && this.room.player.id, picked);
      },
      /** Each pet's token: { pet id: token or null }: the one picked in Settings, else the one named like the pet (not yours). */
      petTokens() {
        const out = {};
        if (!this.room || !this.character) return out;
        const mine = this.myToken && this.myToken.id;
        for (const c of this.character.companions || []) {
          const picked = (this.prefs.owlbearTokens || {})[this.activeId + ':' + c.id];
          const t = OB.myToken((this.room.tokens || []).filter((x) => x.id !== mine), c, this.room.player && this.room.player.id, picked);
          out[c.id] = t || null;
        }
        return out;
      },
      /** Changes to the pets' HP that go to their tokens, watched (as hpSignature). */
      petHpSignature() {
        if (!this.character || !this.tracker) return '';
        return (this.character.companions || []).map((c) => { const t = this.petTokens[c.id], hp = this.petHp(c.id); return t ? t.id + ':' + hp.current + ':' + hp.temp : ''; }).join('|');
      },
      /** The pets' lanes in This turn: [{ id, name, species, max, hp, token, st (O.petStatus), cmd (its Command card),
       * pips ['used'|'left'|'over'|'mature'|'mature-used'], text }], as the turn stands after the plan. */
      petLanes() {
        if (!this.character || !this.tracker) return [];
        const turn = (this.shown || this.tracker).turn;
        return (this.character.companions || []).map((c) => {
          const st = O.petStatus(this.character, turn, c.id), cmd = this.cards.find((x) => x.o.command === c.id) || null;
          const pips = [];
          for (let i = 0; i < Math.max(st.granted, st.used); i++) pips.push(i >= st.granted ? 'over' : i < st.used ? 'used' : st.open ? 'left' : 'lost');
          if (!st.granted && st.mature) pips.push(st.matureUsed ? 'mature-used' : 'mature');
          const text = st.matureUsed ? 'Acted on its own: done this round'
            : st.lost ? st.lost + ' lost: you acted before it used ' + (st.lost === 1 ? 'it' : 'them')
            : st.granted ? st.left + ' of ' + st.granted + ' actions left' + (st.left ? ', straight after the Command' : '') + (st.over ? ' · ' + st.over + ' past what it was given' : '')
            : st.mature ? 'Not commanded · it can Stride or Strike once on its own' : 'Not commanded';
          const sh = c.sheet || {}, sv = sh.saves || {}, num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
          const words = (t) => String(t || '').replace(/-/g, ' ');
          return { id: c.id, name: c.name, species: c.species, max: c.hpMax, hp: this.petHp(c.id), token: this.petTokens[c.id] || null, st, cmd, pips,
            text: text + (st.supported ? ' · Support on' : ''),
            ac: num(sh.ac), perception: num(sh.perception && sh.perception.mod),
            saves: [['fortitude', 'Fort'], ['reflex', 'Ref'], ['will', 'Will']].map(([key, short]) => ({ key, short, label: this.cap(key) + ' save', bonus: num(sv[key]) })),
            skills: Object.entries(sh.skills || {}).map(([key, bonus]) => ({ key, label: key.replace(/\b\w/g, (m) => m.toUpperCase()), bonus: num(bonus) })).sort((a, b) => a.label.localeCompare(b.label)),
            speedText: (sh.speeds || []).map((x) => (x.type === 'land' ? '' : this.cap(x.type) + ' ') + x.value + ' ft').join(', ') || '–',
            senses: ((sh.perception && sh.perception.senses) || []).map(words).join(', '),
            mods: ['str', 'dex', 'con', 'int', 'wis', 'cha'].map((k) => ({ key: k, label: this.cap(k), value: num((sh.abilityMods || {})[k]) })),
            about: ['Level ' + c.level, sh.size, (sh.traits || []).filter((t) => t !== 'minion').map(words).join(', '), c.species].filter(Boolean).join(' · ') };
        });
      },
      /** What the header and Settings say about the link: { level: 'ok' | 'wait' | 'off', text }. */
      linkStatus() {
        if (!this.linkCode) return { level: 'off', text: 'Not linked' };
        const s = this.linkState;
        if (s.state !== 'open') return { level: 'wait', text: s.state === 'connecting' ? 'Reaching the relay...' : 'Relay not reachable: trying again' };
        if (!s.peers.owlbear) return { level: 'wait', text: 'Waiting for Owlbear: open the room with the Bone Ledger extension on' };
        return { level: 'ok', text: 'Linked to Owlbear' + (this.myToken ? ' · your token: ' + this.myToken.name : ' · no token of yours found') };
      },
      /** Damage is rolled with Dice+: the setting on, linked to Owlbear, and Dice+ answering. */
      diceOn() { return !!(this.linkStatus.level === 'ok' && this.prefs.dicePlus && this.linker && !this.diceDown); },
      /** Changes to HP that go to your token: "<token id>:<current>:<temp>", watched. */
      hpSignature() {
        if (!this.myToken || !this.tracker) return '';
        return this.myToken.id + ':' + this.hpNow + ':' + ((this.tracker.hp && this.tracker.hp.temp) || 0);
      },
      /** What the GM Aid says of your character, off your token (OB.pcOf), or null. */
      gmPc() { return this.linkStatus.level === 'ok' && this.myToken ? OB.pcOf(this.myToken) : null; },
      /** The GM's exploration clock and whether they take initiative, off your token (OB.exploreOf), or null. */
      partyState() { return this.linkStatus.level === 'ok' && this.myToken ? OB.exploreOf(this.myToken) : null; },
      partyClock() { return this.partyState && this.partyState.clock; },
      /** The GM runs the clock: they have started theirs, and you follow it. */
      gmRuns() { return !!(this.partyClock && this.partyClock.at > 0 && this.prefs.autoPartyClock); },
      gmAhead() { const g = this.tracker && this.tracker.gmClock; return (this.gmRuns && g && g.ahead) || 0; },
      /** What of the GM's clock isn't taken in here yet: O.partyDue's, with ask (effects of 10 minutes or more would end). */
      partyDue() {
        const due = this.tracker && this.partyClock ? O.partyDue(this.tracker, this.partyClock, this.partySkip()) : null;
        return due && Object.assign(due, { ask: due.long.length > 0 && this.prefs.autoDurations && !this.prefs.autoClockEnd });
      },
      /** Watched: something of it to take in, as after an Undo (time the GM gave isn't undone). */
      partyKey() { const d = this.partyDue; return d ? [this.activeId, this.partyClock.id, this.partyClock.at, this.partyClock.total, d.d, d.over, d.first, d.ask, this.prefs.autoPartyClock].join(' ') : ''; },
      /** Watched: what the GM hears of your exploring. */
      doingKey() { return this.partyClock && this.prefs.autoDoing && this.tracker && this.character ? this.myToken.id + ' ' + this.partyClock.id + JSON.stringify(O.doingNow(this.tracker, this.character)) : ''; },
      gmSynced() { return !!(this.gmPc && this.gmPc.sync); },
      /** The GM Aid runs down your effects' rounds: it has your PC in a live encounter. */
      gmCounts() { return !!(this.gmSynced && this.gmPc.counts && this.turn.state); },
      /** Watched: your conditions, effects and shield, as the GM Aid would hear of them. */
      gmSignature() { return this.gmSynced && this.tracker ? this.activeId + this.myToken.id + GS.signature(this.tracker) : ''; },
      /** Your AC here and in the GM Aid, when they differ with nothing on its way: { here, gm }, or null. */
      acDiffers() {
        if (!this.gmSynced || this.gmPending || !this.defenses || !this.gmBase[this.activeId]) return null;
        const gm = OB.bubblesOf(this.myToken)['armor class'], here = this.defenses.ac.value;
        return Number.isFinite(gm) && gm !== here ? { here, gm } : null;
      },
      /** The allies you can heal or give an effect to through the GM Aid (OB.allies). */
      allies() { return this.gmPc && this.gmPc.ally ? OB.allies(this.room.tokens, this.myToken.id) : []; },
      /** The one picked for your healing: { id, name }, or null (nobody, or no longer there). */
      healTo() {
        if (this.healFor === 'me') return { id: 'me', name: 'you' };
        const a = this.allies.find((x) => x.id === this.healFor);
        return a ? { id: a.id, name: a.name } : null;
      },
      /** Each with the effects it has from you: [{ ...ally, given: [{ group, label }] }]. */
      allyRows() {
        const me = this.myToken && OB.linkOf(this.myToken);
        return this.allies.map((a) => {
          const given = new Map();
          for (const r of a.effects) if (r.by === me) given.set(PS.groupOf(r), GS.unpack([r]).label);
          return Object.assign({ given: [...given].map(([group, label]) => ({ group, label })) }, a);
        });
      },
      /** The border round the page: 'mine', 'next', or 'enemy' (an enemy's turn, a thin red one), or ''. */
      turnFrame() {
        const s = this.turn.state;
        if (this.prefs.turnBorder && (s === 'mine' || s === 'next')) return s;
        return this.prefs.enemyBorder && s === 'other' && this.turn.enemy ? 'enemy' : '';
      },
      /** Whether an encounter is live at the table: someone's turn in Owlbear's turn order, or a live target from the GM
       * Aid (which marks its targets off outside a live encounter). Always false without the Owlbear link. */
      liveEncounter() {
        return !!((this.turn && this.turn.current) || (this.tracker && (this.tracker.targets || []).some((t) => t.live)));
      },
      /** Where you are in Owlbear's turn order: OB.turnInfo, state null when not linked or not in it. */
      turn() {
        if (!this.room || !this.myToken || this.linkStatus.level !== 'ok') return { state: null, current: null, next: null, order: [] };
        return OB.turnInfo(this.room.tokens, this.myToken.id);
      },
      /** The GM Aid's round, off your token (bridge 18), or null: no live encounter, or an older GM Aid. */
      roomRound() { return this.turn.state && this.myToken ? OB.roundOf(this.myToken) : null; },
      /** Watched: a change of whose turn it is (or of the round) may start yours. */
      turnKey() { return (this.turn.state || '') + ':' + (this.roomRound === null ? '' : this.roomRound) + ':' + (this.activeId || '') + (this.encounterOver ? ':over' : ''); },
      /** The GM Aid has no encounter running: linked, your token in the room, no turn order and no round on it. */
      encounterOver() {
        return !this.turn.state && this.linkStatus.level === 'ok' && !!this.room && !!this.myToken && !this.turn.current && OB.roundOf(this.myToken) === null;
      },
      /** Your actions are spent and nothing planned is left to do: End turn lights up. */
      turnDone() { return !!this.tracker && !this.tracker.turn.ended && this.actionsLeft <= 0 && !this.plan.some((p) => !p.done); },
      /** Someone else's turn (or yours is next): reactions are what you can use, so they go first and stand out. */
      reactionTime() { return !this.exploring && (this.turn.state === 'other' || this.turn.state === 'next'); },
      /** The card sections, the reactions first while it isn't your turn, and the ones with every card hidden last. */
      shownSections() {
        if (!this.reactionTime || this.reactColOn) return O.hiddenLast(this.sections);   // the column has them
        const r = this.sections.filter((s) => s.group.key === 'reaction');
        return O.hiddenLast(r.concat(this.sections.filter((s) => s.group.key !== 'reaction')));
      },
      /* ---------- The tutorial (tour.js) ---------- */
      /** The page as it is set up, for the steps that go by it. */
      tourCtx() {
        const ch = this.character;
        return { character: !!ch, demo: !!ch && !!ch.demo, choices: this.classChoicesShown.some((c) => !c.picked), exploring: !!ch && this.exploring, panels: this.prefs.panels, planOn: !!ch && !!this.stepsOn,
          quick: this.planOn && !!this.prefs.quickMoves, reactions: !!this.reactColOn, highlight: !!this.hlOn, log: this.prefs.log, favStrip: !!ch && this.favStripOn, hideBlocked: this.prefs.hideBlocked,
          row: !!ch && !!(this.stepsOn || this.reactColOn || this.hlOn) };
      },
      tourStep() { return this.tour ? T.step(this.tourCtx, this.tour.key) : null; },
      tourNext() { return this.tour ? T.move(this.tourCtx, this.tour.key, 1) : null; },
      tourPrev() { return this.tour ? T.move(this.tourCtx, this.tour.key, -1) : null; },
      /** The Cards page's sliders that matter most, in the tutorial's box. */
      tourSliders() { return SETTINGS_PAGES.find((p) => p.key === 'cards').options.filter((o) => ['cardWidth', 'cardFont'].includes(o.key)); },
      /** The opening screen shows: with no character yet, and from Home. */
      onHome() { return !this.character || this.home; },
      /** Where Hit points, Hands, States and Spells are: the side panel, or the bar along the bottom (or neither). */
      sideOn() { return this.prefs.panels === 'side'; },
      footOn() { return this.prefs.panels === 'bottom'; },
      /** The bar's panels just above This turn (Settings → Layout: Top). barOn: in the bar, at the top or the bottom. */
      topOn() { return this.prefs.panels === 'top'; },
      barOn() { return this.footOn || this.topOn; },
      /** Whether rolls are being kept off the table now: "My turn only" on, and someone else's turn in Owlbear. */
      holdDice() { return !!(this.diceOn && !OB.rollsToTable(this.turn.state, this.prefs.turnRollsOnly, false)); },
      /** The favorites strip under This turn (Settings: Your turn), and its chips (O.favoriteChips), as the grid shows them. */
      favStripOn() { return !!(this.prefs.favStrip && this.planOn); },
      /** The strip along the bar's bottom: the favorites, or while exploring your 10-minute activities (O.activityChips). */
      actStripOn() { return !!(this.exploring && this.prefs.planExplore && this.prefs.exploreStrip); },
      favChips() { return this.actStripOn && this.character ? O.activityChips(this.cards, this.character, (this.prefs.favorites || {})[this.activeId]) : this.favStripOn && this.character ? O.favoriteChips(this.cards, (this.prefs.favorites || {})[this.activeId]) : []; },
      favPicked() { return this.favPick ? this.favChips.find((c) => c.o.id === this.favPick) || null : null; },
      /* ---------- The roll highlight ---------- */
      hlOn() { return !!(this.prefs.rollHighlight && this.character); },
      /** The highlight as it shows: each reel's number (null while it spins), its colour and the line under it. */
      hlView() {
        const h = this.hl;
        if (!h) return null;
        const entry = (id) => (id === null ? null : this.log.find((x) => x.id === id) || null);
        const checks = h.checks.map((s) => {
          const e = entry(s.entryId), bits = [];
          if (e && e.natural) bits.push('d20 ' + e.natural);
          if (e && e.needs) bits.push('needs ' + (e.needs >= 21 ? 'a 20' : e.needs + '+'));
          else if (e && e.dcHidden && e.targetName) bits.push('vs ' + e.targetName);
          // mod: the check's modifier, so the reel lands on the d20 first (none for Assurance, which has no die)
          const parts = e && e.mods ? { base: e.base, mods: e.mods, against: e.against } : null;
          const mod = e && Number.isFinite(e.natural) && Number.isFinite(e.total) ? e.total - e.natural : null;
          return { parts, slot: s, key: s.key, label: s.label, lo: s.lo, hi: s.hi, n: s.n, entry: e, total: e ? e.total : null, mod,
            tone: e ? this.hlTone(e.degree) : 'plain', result: e ? ((e.attack && e.outcome && e.outcome.label) || e.degreeLabel || '') : '', note: bits.join(' · '),
            // an attack with damage: Damage | Crit under it (dimmed once it missed)
            dmg: e && e.attack && e.damage && e.damage.length ? { hit: !!(e.outcome && e.outcome.hit && !e.outcome.crit), crit: !!(e.outcome && e.outcome.crit), missed: !!(e.outcome && !e.outcome.hit) } : null,
            // a check that isn't an attack: what its result rolls (a healing check's healing, a critical Trip's damage)
            out: e && !e.attack && e.outcome ? (e.outcome.heal ? (e.healed !== undefined ? null : { heal: true, text: 'Roll healing ' + e.outcome.heal.formula }) : e.outcome.damage ? { heal: false, text: 'Roll ' + e.outcome.damage.formula + ' ' + e.outcome.damage.type + (e.heal ? ' (to the patient)' : '') } : null) : null };
        });
        // what shows, in order: each check with its own damage under it, then damage from elsewhere, then the turn's total
        const rows = [];
        checks.forEach((c) => { rows.push(Object.assign({ kind: 'check' }, c)); if (c.slot.damage) rows.push(this.hlDamageRow(c.slot.damage, true)); });
        // a healing spell just cast: its healing to roll, then (a set amount, or a save spell's area) who gets it
        const c = h.cast ? entry(h.cast) : null;
        if (c && !h.damage && !this.spellDisrupted(c)) rows.push({ kind: 'cast', key: 'c' + c.id, entry: c, amount: this.healAmountOf(c), heal: !c.withStrike,
          text: c.outcome && c.outcome.heal ? (/^\d+$/.test(c.outcome.heal.formula) ? 'Heal ' : 'Roll healing ') + c.outcome.heal.formula : c.withStrike ? 'Roll its damage' : 'Roll it' });
        if (h.damage) rows.push(this.hlDamageRow(h.damage, false));
        return { key: h.key, checks, rows, turn: h.turn || null };
      },
      /** The This turn row's sizes: the Reactions column's width, the row's least height (its bottom divider), and the
       * roll highlight's width, the same as the Targets and Rolls column's. */
      turnRowStyle() {
        return { '--react-w': this.prefs.reactW + 'px', '--react-h': this.prefs.reactH + 'px', '--hl-w': (this.prefs.log ? this.prefs.logW : DEFAULT_PREFS.logW) + 'px' };
      },
      /** The check in the highlight a hero point could reroll, once it has landed. */
      hlHeroEntry() {
        const c = this.hlView && this.hlView.checks[0], e = c && c.entry;
        return e && c.slot.landed && e.check && !e.rerolled && e.natural && this.heroPoints > 0 ? e : null;
      },
      /** The next Strike, under the highlight: "Longsword +11 · needs 7+" (needs once the target's numbers are known). */
      hlNext() {
        const c = this.quickMoves && this.quickMoves.strikes[0];
        if (!c || !c.view.roll) return '';
        const b = c.view.roll.bonus, typed = this.manualDc();
        const d = typed ? { dc: typed } : this.target && !O.numbersHidden(this.target) ? O.targetDc(this.target, 'ac') : null;
        const n = d ? O.needed(b, d.dc).hit : null;
        return c.o.name + ' ' + this.signed(b) + (n ? ' · needs ' + (n >= 21 ? 'a 20' : n + '+') : '');
      },
      /** Several attacks made: the Third action tab stands out. */
      thirdHot() { return !!(this.tracker && this.planFrom.turn.attacks >= 2); },
      /** The Hands panel's list, less what was hidden from it (right-click), which still shows while it is in hand. */
      /* ---------- The Gear tab (gear.js) ---------- */
      /** { on, by, file, text } for the Gear tab; null for a character built before this with no file to build it again from. */
      abpView() {
        if (!this.character || !this.character.maths || !this.tracker) return null;
        const a = RC.abp(this.character, this.tracker), is = (on) => (on ? 'level' : 'runes');
        const text = a.by === 'file' ? 'Read from your file.' : a.by === 'you' ? 'Your choice.' + (a.file === null ? '' : ' The file says ' + is(a.file) + '.') : this.character.level < 2 ? 'No difference before level 2.' : 'The file doesn\'t say: pick one.';
        return Object.assign(a, { text });
      },
      /** What the armor you wear now changes from your file (recalc.js dress), in words; null while it is the file's. */
      wear() {
        const w = this.character && this.character.wear;
        if (!w) return null;
        const mine = ((this.tracker.gear || {}).prof || {}).cats || {}, cat = (c) => (c === 'unarmored' ? 'no armor' : c + ' armor'), lines = [];
        const head = (w.now ? 'You wear ' + w.now : 'You wear no armor') + ', ' + (w.same ? 'the one in your file, with other runes or investing' : 'not ' + (w.was || 'without armor') + ' as in your file') + '.';
        if (w.ac) lines.push('AC ' + w.ac.value + ' (your file: ' + w.ac.was + '): ' + w.ac.parts.map((p) => p.label + ' ' + (p.label === 'Base' ? p.value : this.signed(p.value)) + (p.label === 'Proficiency' ? ' (' + RC.RANKS[w.rank] + ', ' + cat(w.category) + (w.by === 'you' ? ', your pick' : '') + ')' : '')).join(', ') + (w.rank > 0 ? '' : ', untrained in ' + cat(w.category)) + '.');
        if (w.saves) lines.push('Saves ' + this.signed(w.saves.value) + ': resilient rune.');
        if (w.speed) lines.push('Speed ' + w.speed.value + ' ft (your file: ' + w.speed.was + ').');
        const checks = Object.entries(w.checks);
        if (checks.length) lines.push('Check penalty: ' + checks.map(([s, n]) => this.cap(s) + ' ' + this.signed(n)).join(', ') + '. Not on attacks (Grapple, Trip...).');
        if (w.ask) lines.push('Your file doesn\'t give proficiencies. Pick yours with ' + cat(w.ask) + ', and your AC follows. Until then it stays ' + this.character.sheet.ac + '.');
        if (w.cant) lines.push(w.cant);
        const differs = !w.off && w.ac && (w.ac.value !== w.ac.was || w.saves);
        return { head, lines: lines.concat(w.notes), off: w.off && !!w.ac, asks: w.asks || null, askLabel: w.asks ? 'Your proficiency with ' + cat(w.asks) : '', pick: w.asks && mine[w.asks] !== undefined ? mine[w.asks] : '',
          gm: differs && this.gmSynced ? 'The GM Aid still has your file\'s AC' + (w.saves ? ' and saves' : '') + ': tell your GM.' : '', short: w.off || !w.ac ? '' : 'AC ' + w.ac.value + (w.speed ? ', Speed ' + w.speed.value + ' ft' : ''), title: w.off || !w.ac ? '' : 'From the armor you wear in Gear. Your file says ' + w.ac.was + '.' };
      },
      /** What the items you wear change from your file (recalc.js outfit), in words; null while they change nothing. */
      wornView() {
        const w = this.character && this.character.worn;
        if (!w) return null;
        const name = (k) => (/-speed$/.test(k) ? (k === 'land-speed' ? 'Speed' : k === 'all-speed' ? 'Every Speed' : this.cap(k.replace('-speed', '')) + ' Speed') : k === 'ac' ? 'AC' : this.cap(k)), ft = (k) => (/-speed$/.test(k) ? ' ft' : '');
        const lines = Object.entries(w.stats).map(([k, x]) => name(k) + ' ' + this.signed(x.gain) + ft(k) + ': ' + [x.from.length ? x.from.join(', ') : '', x.lost.length ? 'without ' + x.lost.join(', ') : ''].filter(Boolean).join(', ')
          + (x.now === undefined ? ' (untrained)' : ' (' + (/-speed$/.test(k) || k === 'ac' ? x.now : this.signed(x.now)) + ft(k) + ' in all)') + '.');
        const gm = ['ac', 'fortitude', 'reflex', 'will', 'perception'].some((k) => w.stats[k]);
        return { lines, notes: w.notes.map((n) => this.cap(n)), off: w.off, short: w.off || !lines.length ? '' : Object.entries(w.stats).map(([k, x]) => name(k) + ' ' + this.signed(x.gain) + ft(k)).join(', '),
          gm: gm && !w.off && this.gmSynced ? 'The GM Aid still has the numbers from your file: tell your GM.' : '' };
      },
      gearShort() { return [this.wear && this.wear.short, this.wornView && this.wornView.short].filter(Boolean).join(', '); },
      /** The rune picker as it stands: what can go on, what it would come to and what that costs. null while it is closed. */
      runeView() {
        const e = this.runeEdit, i = e && this.gearView && this.gearView.items.find((x) => x.key === e.key);
        if (!i || !i.runes) return null;
        const two = i.armor ? 'resilient' : 'striking', on = this.abpView.on, runes = { potency: Number(e.potency) || 0, [two]: Number(e.second) || 0, property: e.property.slice() };
        const out = { i, on, two, runes, changed: !RC.sameRunes(i.runes, runes), name: RC.runedName(runes, i.plain || i.name, !!i.armor), choices: [], picked: [], notes: [], lines: [], cost: null, short: '' };
        if (!e.ready) return out;
        const lists = CATALOG.list, find = (n) => lists.find((r) => r.name === n) || lists.find((r) => /^etched/.test(r.usage || '') && RC.runeKey(r.name) === RC.runeKey(String(n).replace(/\s+-\s+.*$/, ''))), price = (n) => { const r = find(n), p = r && G.priceOf(r); return p ? p.cp : null; };
        const rec = lists.find((r) => r.kind === 'weapon' && r.name === (i.of || i.fileName)), what = i.armor ? { armor: i.armor.category } : { rec, wraps: i.wraps };
        out.choices = lists.filter((r) => RC.runeFits(r, what) && !e.property.some((p) => RC.runeKey(p) === RC.runeKey(r.name))).sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ name: r.name, label: r.name + ' · level ' + (r.level || 0) + (r.price ? ' · ' + r.price : '') }));
        out.picked = e.property.map((n) => { const r = find(n); return { name: n, text: r ? String(r.text || '').split('\n\n')[0] : '' }; });
        if (!on && runes.property.length > runes.potency) out.notes.push(runes.potency ? 'A +' + runes.potency + ' potency rune makes room for ' + runes.potency + ' property rune' + (runes.potency > 1 ? 's' : '') + '.' : 'Property runes need a potency rune.');
        if (rec && rec.runes && !i.wraps && runes.property.length > (i.fileRunes.property || []).length) out.notes.push('By the rules a named magic weapon can\'t take more property runes.');
        if (i.n > 1 && i.known) out.notes.push('One of your ' + i.n + ' gets them, and becomes an item of its own.');
        if (!out.changed) return out;
        out.cost = G.runesCost(i.runes, runes, !!i.armor, price);
        const have = this.gearView.coinsKnown ? G.worth(this.gearView.coins) : null;
        out.short = out.cost === null ? 'No price' : have === null ? 'Type your coins in first' : out.cost > have ? 'You have ' + G.moneyText(have) : '';
        // the numbers with these runes, worked out as if they were on
        const res = G.setRunes(this.tracker, this.character, i.key, runes);
        if (res.error) return out;
        const layer = res.tracker.gear, book = Object.assign({}, this.gearBook), base = this.baseCharacter;
        for (const a of layer.added || []) if (!book[a.name]) book[a.name] = { rec, runes: RC.readRunes(a.name, [], rec, !!i.armor).runes, plain: a.name };
        const ch = dressed(C.withGear(base, layer.added || [], book, { layer, auto: true }), layer, true), at = G.itemsOf(ch, { gear: layer }).find((x) => x.key === res.key);
        if (at) out.lines = this.runeLines(ch, at);
        if (i.armor) {
          const worn = at && at.place === 'worn', lit = on || (at && at.invested), d = (a, b) => (a === b ? '' : ' (now ' + b + ')'), was = this.character.sheet;
          out.lines = [{ name: '', attack: !worn ? 'It counts once you wear it.' : 'AC ' + ch.sheet.ac + d(ch.sheet.ac, was.ac) + (ch.sheet.saves.will !== was.saves.will ? ', saves ' + this.signed(ch.sheet.saves.will - was.saves.will) : '') + '.', damage: worn && !lit && RC.anyRunes(runes) ? 'Invest it for its runes to count.' : '' }];
        }
        if (i.wraps && !out.lines.length) out.lines = [{ name: '', attack: 'It counts on your unarmed attacks once you wear it and it is invested.', damage: '' }];
        return out;
      },
      gearView() { return this.character && this.tracker ? G.view(this.character, this.tracker, { coinBulk: this.prefs.coinBulk, held: this.loadout ? this.loadout.held.map((h) => h.id) : [], dropped: (this.shown && this.shown.dropped) || [] }) : null; },
      /** The tab's groups with the search on them: an empty group stays only while nothing is searched. */
      gearGroups() {
        if (!this.gearView) return [];
        const q = this.gearSearch.trim().toLowerCase();
        if (!q) return this.gearView.groups;
        const fits = (i) => [i.name, i.category, i.kind].concat(i.traits || []).join(' ').toLowerCase().includes(q);
        return this.gearView.groups.map((g) => Object.assign({}, g, { items: g.items.filter(fits) })).filter((g) => g.items.length);
      },
      isEncumbered() { return !!this.tracker && this.tracker.conditions.some((c) => c.key === 'encumbered'); },
      gearHidden() { return new Set((this.prefs.hiddenGear && this.prefs.hiddenGear[this.activeId]) || []); },
      /** The Hands panel's list: weapons, shields and the object, and the rest of the gear only while it is in hand or on the ground. */
      handRows() { return this.gearRows.filter((g) => g.kind !== 'item' || g.held !== null || g.dropped); },
      shownGear() { return this.handRows.filter((g) => !this.gearHidden.has(g.id) || g.held !== null); },
      hiddenGearCount() { return this.handRows.length - this.shownGear.length; },
      /** What else can be drawn, by where it is, for the Hands panel's menu: [{ key, label, rows }]. What is worn isn't drawn. */
      drawGroups() {
        const rows = this.gearRows.filter((g) => g.kind === 'item' && g.held === null && !g.dropped && g.n > 0 && g.place !== 'worn');
        return (this.gearView ? this.gearView.places : []).map((p) => ({ key: p.key, label: p.label, rows: rows.filter((r) => r.place === p.key) })).filter((g) => g.rows.length);
      },
      /** The columns, with the widths the dividers set. */
      layoutStyle() {
        const cols = [];
        if (this.sideOn) cols.push(this.prefs.sideW + 'px', '16px');
        cols.push('minmax(0, 1fr)');
        if (this.prefs.log) cols.push('16px', this.prefs.logW + 'px');
        return { '--cols': cols.join(' ') };
      },
      /** Your token's max HP when Owlbear's differs from this page's (the GM Aid keeps its own). */
      tokenMaxNote() {
        const hp = this.myToken && OB.tokenHp(this.myToken);
        return hp && hp.max !== null && hp.max !== this.hpMax ? 'Owlbear shows max ' + hp.max + ' HP' : '';
      },
      /** Each Strike activity's Strikes as the grid shows them (after the plan, when there is one): { option id: view }. */
      activityViews() {
        const out = {};
        if (!this.character || !this.shown) return out;
        for (const o of this.character.options) {
          const v = O.activityStrikes(o, this.character, this.shown, this.activityPick[o.id]);
          if (v) out[o.id] = v;
        }
        return out;
      },
      /** The tracker the cards and the Hands panel show: after the plan, or as it stands. */
      shown() { return this.planPending ? this.planResult.end : this.planFrom; },
      /** What is in hand; a tracker saved before hands were tracked starts with the default loadout. */
      held() { return this.shown ? this.shown.held || O.defaultLoadout(this.character) : []; },
      loadout() { return this.character ? O.loadout(this.character, this.held) : null; },
      /** The same, as the turn really stands (for doing things, not for showing the next step). */
      heldNow() { return this.tracker ? this.tracker.held || O.defaultLoadout(this.character) : []; },
      loadoutNow() { return this.character ? O.loadout(this.character, this.heldNow) : null; },
      /** Each Strike's damage, with its grip and extras, and the extras' switches: { option id: view }. */
      strikeViews() { return this.strikeViewsOf(this.shown, this.loadout); },
      strikeViewsNow() { return this.strikeViewsOf(this.tracker, this.loadoutNow); },
      /** What each spell draws on (slots, Focus Points, copies), worked out once for all the cards. */
      /** What the character's other feats say about each card: { optionId: [reminders] }. */
      // (worked out without the pets' cards: your feats are about your own actions, not your companion's Stride)
      reminders() { return this.character ? C.reminders(Object.assign({}, this.character, { options: this.character.options.filter((o) => o.group !== 'companion' && O.inFolio(o, this.tracker)) })) : {}; },
      /** The marks on the cards whose text does something the app doesn't, by card id. */
      cardGaps() {
        const out = {}, ch = this.character;
        for (const o of ch ? ch.options.concat(ch.passives) : []) {
          const list = AB.gaps(o, ch);
          if (list.length) out[o.id] = { text: list.map((g) => g.label).join(', '), tip: 'The app doesn\'t do this part yet:\n' + list.map((g) => '• ' + g.text).join('\n') };
        }
        return out;
      },
      /** The features that change a save's result (Evasion, Juggernaut, Bravery...): { fortitude, reflex, will }. */
      saveUps() { return C.saveUpgrades(this.character); },
      hasThralls() { return O.usesThralls(this.character); },
      thrallCount() { return O.thrallsOf(this.tracker); },
      spellUse() { return this.character && this.tracker ? O.spellUse(this.character, this.tracker.spells) : { tracked: [], byOption: {} }; },
      /** The castings with something to count, for the Spells panel: [{ name, pools: [{ key, kind, rank, max, used, guess, use }] }]. */
      spellPanels() {
        return this.spellUse.tracked.filter((en) => (en.pools || []).length).map((en) => ({ name: en.name, pools: en.pools.map((p) => Object.assign({ use: p }, p)) }))
          .concat(this.staffNow && this.staffNow.pool ? [{ name: this.staffNow.list.find((x) => x.prepared).name, pools: [Object.assign({ use: this.staffNow.pool }, this.staffNow.pool)] }] : []);
      },
      ctxNow() { return this.tracker ? { character: this.character, conditions: this.tracker.conditions, effects: this.tracker.effects || [], states: this.tracker.states, turn: O.turnOf(this.tracker), exploring: this.exploring, uses: this.tracker.uses, held: this.heldNow, targetId: this.tracker.targetId || null, thralls: O.thrallsOf(this.tracker), stratagem: this.tracker.stratagem, onCase: this.tracker.onCase, vialsUsed: this.tracker.vialsUsed, folio: this.tracker.folio, dropped: this.tracker.dropped || [], gear: this.tracker.gear, staff: this.tracker.staff, wands: this.tracker.wands, spells: this.tracker.spells, spellUse: this.spellUse, castRank: this.castRank, skillPick: this.skillPick, picks: this.activityPick, countAmmo: !this.prefs.waveAmmo } : null; },
      ctx() { return this.planPending || this.nextUp ? Object.assign(O.contextOf(this.shown, this.character, this.castRank, this.skillPick), { countAmmo: !this.prefs.waveAmmo, picks: this.activityPick }) : this.ctxNow; },
      /** The two hands, for the picture at the top of the Hands panel: what each holds, or nothing. */
      handSlots() {
        const out = [];
        for (const h of this.loadout ? this.loadout.held : []) for (let i = 0; i < h.hands; i++) out.push({ name: h.name, both: h.hands === 2, kind: h.kind });
        while (out.length < 2) out.push(null);
        return out.slice(0, 2);
      },
      /** Every weapon and shield with where it is now and what can be done with it. */
      gearRows() { return this.gearRowsOf(this.loadout, this.shown); },
      gearRowsNow() { return this.gearRowsOf(this.loadoutNow, this.tracker); },
      /** Every option as the screen shows it: with a plan, as the next step after it. */
      allCards() {
        if (!this.character || !this.ctx) return [];
        // between turns a reaction is for now, and everything else for the next turn
        return this.character.options.map((o) => { const at = this.nextUp && !this.planPending && o.cost === 'reaction' ? this.ctxNow : this.ctx; return { o: O.asItStands(o, at), view: O.assess(o, at) }; });
      },
      /** The ones to show: a used-up item's card goes (its line in Gear stays, to add more). */
      cards() {
        const none = new Set(((this.gearView && this.gearView.items) || []).filter((i) => !i.n).map((i) => i.key));
        const bombs = new Set(((this.gearView && this.gearView.items) || []).filter((i) => !i.n && i.card).map((i) => i.card));
        return this.allCards.filter((c) => (c.o.staff || c.o.wand ? !none.has((c.o.staff || c.o.wand).key) : c.o.item ? !none.has(c.o.item.key) : !(c.o.strike && c.o.strike.bomb && bombs.has(c.o.id))));
      },
      /** Every option as the turn really stands. */
      cardsNow() {
        if (!this.planPending && !this.nextUp) return this.allCards;
        return this.character.options.map((o) => ({ o: O.asItStands(o, this.ctxNow), view: O.assess(o, this.ctxNow) }));
      },
      /** The passives that do something when their moment comes, as cards. */
      moments() { return this.character ? this.character.passives.filter((o) => o.happens).map((o) => ({ o, view: { status: 'ready', reasons: [], checks: [], roll: null } })) : []; },
      counts() {
        const out = {};
        for (const g of GROUPS) out[g.key] = { all: 0, open: 0 };
        for (const c of this.cards) if (O.inFolio(c.o, this.tracker)) { const k = sectionOf(c.o.group), n = out[k] || (out[k] = { all: 0, open: 0 }); n.all++; if (this.lookOf(c) !== 'blocked') n.open++; }
        if (out.reaction && !this.exploring) { out.reaction.all += this.moments.length; out.reaction.open += this.moments.length; }
        if (this.character) out.passive = { all: this.character.passives.length, open: this.character.passives.length };
        return out;
      },
      unlocked() { return this.cards.filter((c) => c.view.status === 'unlocked'); },
      /** The This turn plan: [{ key, id, actions?, done? }], kept on the tracker so Undo takes plan changes back too. */
      plan() { return (this.tracker && this.tracker[this.planField]) || []; },
      planField() { return this.exploring ? 'explorePlan' : 'plan'; },
      /** Each planned step with its card as the turn would stand by then: [{ entry, o, view, c: { o, view } | null }];
       * a hand change has o.hand and no card. */
      planned() {
        if (this.exploring) return this.exploreResult.steps.map((s) => ({ entry: s.entry, o: s.o, view: s.view, time: s.view && s, c: s.o && s.view ? { o: s.o, view: s.view } : null }));
        return this.planResult.steps.map((s) => ({ entry: s.entry, o: s.o, view: s.view, c: s.o && s.view && !s.o.hand ? { o: s.o, view: s.view } : null }));
      },
      /** "2 of 3 actions left planned · 2 attacks (next −10)", and whether the plan asks for more than the turn has. */
      planSummary() {
        if (this.exploring) {
          const r = this.exploreResult, todo = r.steps.filter((s) => s.view), n = todo.length, open = todo.reduce((x, s) => x + s.open, 0), done = r.steps.length - n;
          const own = todo.filter((s) => !s.min).length;
          return { over: false, text: [n ? O.timeText(r.add) + ' planned' : 'nothing planned', r.add ? 'the clock goes from ' + O.timeText(r.start) + ' to ' + O.timeText(r.start + r.add) : '', open ? 'fills ' + O.timeText(open) + ' of your open time' : '', own ? own + ' off the clock' : '', done ? done + ' done' : ''].filter(Boolean).join(' · ') };
        }
        const left = this.actionsLeft;
        let n = 0, free = 0;
        for (const s of this.planned) {
          if (!s.view || s.o.pet) continue;   // a pet's step is spent from its own actions (its lane shows them)
          const cost = typeof s.entry.actions === 'number' ? s.entry.actions : s.o.cost;
          if (typeof cost === 'number') n += cost; else if (cost === 'free' && !s.o.swap) free++;   // a Swap's second half is no free action of its own
        }
        const end = this.planResult.end, attacks = end && this.tracker ? end.turn.attacks - this.planFrom.turn.attacks : 0;
        const done = this.plan.filter((p) => p.done).length;
        const bits = [n + ' of ' + left + ' action' + (left === 1 ? '' : 's') + ' left planned'];
        if (free) bits.push(free + ' free');
        if (attacks) bits.push(attacks + ' attack' + (attacks === 1 ? '' : 's') + ' planned, ' + end.turn.attacks + ' this turn in all (next ' + this.signed(O.mapPenalty(end.turn, false)) + ')');
        if (done) bits.push(done + ' done');
        if (n > left) bits.push('more than you have');
        return { over: n > left, text: bits.join(' · ') };
      },
      /** The cards dimmed for this encounter (right-click): a Set of option ids. */
      dimmed() { return new Set((this.tracker && this.tracker.dimmed) || []); },
      dimmedCount() { return this.character ? this.character.options.concat(this.character.passives).filter((o) => this.dimmed.has(o.id)).length : 0; },
      /** This character's favorites (pinned from a card's right-click menu): a Set of option ids. */
      favSet() { return new Set((this.prefs.favorites && this.prefs.favorites[this.activeId]) || []); },
      favCount() { return this.character ? this.character.options.concat(this.character.passives).filter((o) => this.favSet.has(o.id)).length : 0; },
      /** This character's background portrait (a data: URL), or ''. */
      portraitUrl() { return (this.activeId && this.portraits[this.activeId]) || ''; },
      /** The card sliders as CSS variables on the page: the least width, the text size (a zoom) and the padding. */
      cardVars() {
        const p = this.prefs;
        return { '--card-w': p.cardWidth + 'px', '--card-zoom': String(p.cardFont / 100), '--cp': String(p.cardPad / 100), '--portrait-opacity': String(p.portraitOpacity / 100) };
      },
      hpNow() { return this.tracker && this.tracker.hp ? this.tracker.hp.current : this.hpMax; },
      dying() { return this.tracker ? R.condValue(this.tracker.conditions, 'dying') : 0; },
      /** The road to death, for the Hit points panel: "Dying 2 of 4 · Wounded 1", or '' when none of it is on. */
      lifeLine() {
        if (!this.tracker) return '';
        const c = this.tracker.conditions, d = this.dying, w = R.condValue(c, 'wounded'), at = R.deathAt(c);
        const parts = [];
        if (d > 0) parts.push(d >= at ? 'Dead (dying ' + d + ')' : 'Dying ' + d + ': dead at ' + at);
        else if (this.hpNow === 0) parts.push('Stable at 0 HP, unconscious');
        if (w > 0) parts.push('Wounded ' + w);
        return parts.join(' · ');
      },
      heroPoints() { return O.heroPoints(this.tracker); },
      /** The sections on screen, for the view, the search and the kind filter. Dimmed cards go to the end of their section. */
      sections() {
        const q = this.search.trim().toLowerCase();
        const kind = this.kindFilter;
        const match = (o) => (kind === 'all' || O.kindOf(o) === kind) && (!!q || O.inFolio(o, this.tracker))
          && (!q || o.name.toLowerCase().includes(q) || o.traits.some((t) => t.includes(q)) || (o.source || '').toLowerCase().includes(q));
        const dimLast = (list) => list.filter((c) => !this.dimmed.has(c.o.id)).concat(list.filter((c) => this.dimmed.has(c.o.id)));
        // Hide niche actions (Settings, Cards): off the cards unless searched for or pinned to the favorites
        const niche = (c) => this.prefs.hideNiche && !q && NICHE_ACTIONS.has(c.o.name.toLowerCase()) && !this.favSet.has(c.o.id);
        // A section's hidden cards: why each is hidden ({ blocked, untrained, niche }), and all of them back on screen
        // while its count has been clicked (open['hid:' + key]).
        const hide = (list, key, why) => {
          const reveal = !!this.open['hid:' + key], count = { blocked: 0, untrained: 0, niche: 0 };
          const keep = list.filter((c) => { const r = why(c); if (r) count[r]++; return !r || reveal; });
          return { keep, why: count, hidden: count.blocked + count.untrained + count.niche, reveal, key };
        };
        const view = this.prefs.view;
        const out = [];
        // Good third actions: a list of its own, beside the others (nothing leaves them for it).
        if (view === 'third') {
          const list = O.sortCards(this.cards.filter((c) => O.thirdAction(c.o) && match(c.o)), this.prefs.sortBy, true);
          const h = hide(list, 'third', (c) => (this.prefs.hideBlocked && !q && c.view.status === 'blocked' ? 'blocked' : niche(c) ? 'niche' : ''));
          if (list.length) out.push(Object.assign({ group: THIRD_GROUP, cards: dimLast(h.keep) }, h));
          return out;
        }
        // Favorites: the pinned cards, all in one section, blocked or not (they were picked, so none is hidden).
        if (view === 'fav') {
          const passives = this.character ? this.character.passives.map((o) => ({ o, view: { status: 'ready', reasons: [], checks: [], roll: null } })) : [];
          const list = this.cards.concat(passives).filter((c) => this.favSet.has(c.o.id) && match(c.o));
          if (list.length) out.push({ group: FAV_GROUP, cards: dimLast(O.sortCards(list, this.prefs.sortBy, false)), hidden: 0 });
          return out;
        }
        // Exploring: its own sections (O.exploreSection). A search looks through every card, as it does in an encounter.
        if (view === 'now' && this.exploring && !q) {
          for (const g of EXPLORE_GROUPS) {
            const list = O.sortCards(this.cards.filter((c) => match(c.o) && O.exploreSection(c.o, this.character) === g.key), this.prefs.sortBy, true);
            const h = hide(list, g.key, (c) => (this.prefs.hideBlocked && this.lookOf(c) === 'blocked' ? 'blocked' : this.prefs.hideUntrained && c.o.skill && this.rankOf(c) === 'U' ? 'untrained' : niche(c) ? 'niche' : ''));
            if (list.length) out.push(Object.assign({ group: g, cards: dimLast(h.keep) }, h));
          }
          return out;
        }
        // While exploring, its section is two: Exploration, then Downtime.
        const groups = !this.exploring ? GROUPS : [].concat(...GROUPS.map((g) => (g.key !== 'exploration' ? [g] : [{ key: g.key, label: 'Exploration' }, { key: 'downtime', label: 'Downtime', has: [g.key] }])));
        for (const g of groups) {
          if (view === 'now' && !g.encounter && !q) continue;      // a search goes through everything
          if (g.key === 'passive' && !q) continue;                 // in Details
          if (view !== 'now' && view !== 'all' && view !== g.key && !(g.key === 'downtime' && view === 'exploration')) continue;
          const part = (o) => !this.exploring || o.group !== 'exploration' || O.isDowntime(o) === (g.key === 'downtime');
          // In an encounter exploration and downtime are out of the way; a search still finds them.
          if (g.key === 'exploration' && !this.exploring && !q) continue;
          if (g.key === 'passive') {
            const list = this.character ? this.character.passives.filter((o) => match(o) && !(o.happens && !this.exploring)).map((o) => ({ o, view: { status: 'ready', reasons: [], checks: [], roll: null } })) : [];
            if (list.length) out.push({ group: g, cards: dimLast(list), hidden: 0 });
            continue;
          }
          // (every reaction stays here, the ones in the Reactions column too)
          // each of the section's groups sorted on its own, in the section's order (the Strikes first in Offense)
          const list = [].concat(...(g.has || [g.key]).map((k) => O.sortCards(this.cards.filter((c) => c.o.group === k && match(c.o) && part(c.o)), this.prefs.sortBy, view === 'now')));
          // the passives with a button for their moment (Stunning Blows, Resilient Touch) are used like a free action
          if (g.key === 'reaction' && !this.exploring) list.push(...this.moments.filter((c) => match(c.o)));
          const hideBlocked = this.prefs.hideBlocked && !q;
          const untrained = (c) => this.prefs.hideUntrained && !q && c.o.skill && !c.o.strike && !c.o.spell && this.rankOf(c) === 'U';
          const h = hide(list, g.key, (c) => (hideBlocked && this.lookOf(c) === 'blocked' ? 'blocked' : untrained(c) ? 'untrained' : niche(c) ? 'niche' : ''));
          if (!h.keep.length && !h.hidden) continue;
          const sec = Object.assign({ group: g, cards: dimLast(h.keep) }, h);
          // Spells by rank: cantrips, each rank, focus spells.
          if (g.key === 'spell') {
            const subs = new Map();
            for (const c of sec.cards) {
              const r = O.spellRankOf(c.o);
              if (!subs.has(r.key)) subs.set(r.key, Object.assign({ cards: [] }, r));
              subs.get(r.key).cards.push(c);
            }
            sec.subs = [...subs.values()].sort((a, b) => a.order - b.order);
          }
          out.push(sec);
        }
        return out;
      },
      /** Why the move distances are what they are: "Encumbered: 10 ft off your Speeds", or ''. */
      speedNote() {
        const conds = (this.ctx && this.ctx.conditions) || [], is = (k) => conds.some((c) => c.key === k);
        const stuck = ['restrained', 'grabbed', 'immobilized'].find(is);
        return stuck ? this.cap(stuck) + ': you can\'t move' : is('encumbered') ? 'Encumbered: 10 ft off your Speeds' : '';
      },
      /** The Strike | Stride | Step chip under This turn: { strikes, stride, step } as cards. strikes: the Strikes of
       * the weapons in hand (after the plan), or the unarmed ones when the hands hold no weapon. */
      quickMoves() {
        if (!this.character) return null;
        const by = (n) => this.cards.find((c) => !c.o.strike && !c.o.pet && c.o.name.toLowerCase() === n) || null;
        const held = new Set(this.loadout ? this.loadout.held.map((h) => h.id) : []), strikes = this.cards.filter((c) => c.o.strike && !c.o.strike.thrall && !c.o.pet);
        const inHand = strikes.filter((c) => held.has(c.o.id) || held.has(c.o.strike.modeOf));
        return { strikes: inHand.length ? inHand : strikes.filter((c) => c.o.traits.includes('unarmed')), stride: by('stride'), step: by('step') };
      },
      /** Every condition with how it stands on you: [{ key, label, valued, tip, value, on, auto, until, cond }], the
       * common ones first (in their order), then the rest by name. The + palette in the Hit points panel. */
      condPaletteList() {
        const conds = this.tracker ? this.tracker.conditions : [];
        return O.CONDITION_LIST
          .map((d) => { const c = conds.find((x) => x.key === d.key); return Object.assign({}, d, { on: !!c, value: c ? c.value || 1 : 0, auto: !!(c && c.auto), until: c ? c.until || null : null, cond: c || null }); })
          .sort((a, b) => quickAt(a.key) - quickAt(b.key));
      },
      /** The badges in the Hit points panel: only the conditions on you (as the GM Aid's bars show them). */
      condChips() { return this.condPaletteList.filter((c) => c.on); },
      /** Conditions with a timer, for the line under the chips. */
      timedConds() { return this.tracker ? this.tracker.conditions.filter((c) => c.until) : []; },
      /* ---------- Off your turn: the Reactions column ---------- */
      /** Whether the Reactions column is shown (it sits beside This turn, or alone where This turn is off). */
      /* Only with the This turn bar on: without it, the reactions stay with the other cards. */
      reactColOn() { return !!(this.prefs.reactCol && this.planOn && this.character && this.allReactions.length + (this.tracker && this.tracker.readied ? 1 : 0)); },
      /** Your reactions, as the turn really stands (they are used straight away, never planned). */
      allReactions() { return this.character ? O.sortCards(this.cardsNow.filter((c) => c.o.cost === 'reaction'), 'alpha', false) : []; },
      /** The ones in the Reactions column: your favorites (pinned from a card's menu). */
      reactionCards() { return this.allReactions.filter((c) => this.favSet.has(c.o.id)); },
      /** Whether it is your turn: Owlbear's turn order when linked, else whether you have ended your turn here. */
      myTurnNow() { return this.turn.state ? this.turn.state === 'mine' : !(this.tracker && this.tracker.turn.ended); },
      /** The Strikes a reaction could make off your turn (no multiple attack penalty), and a readied Strike's (the
       * penalty you had when you used Ready): { strikes: [{ o, roll }], readied: [{ o, roll }] | null }. */
      offTurn() {
        const out = { strikes: [], readied: null };
        if (!this.character || !this.ctxNow) return out;
        if (this.reactionCards.some((c) => O.reactionStrikes(c.o))) out.strikes = O.offTurnStrikes(this.character, this.ctxNow, null).filter((s) => s.roll);
        if (this.tracker.readied) out.readied = O.offTurnStrikes(this.character, this.ctxNow, this.tracker.readied).filter((s) => s.roll);
        return out;
      },
      states() { return this.character ? O.statesFor(this.character, this.tracker) : []; },
      /** A commander's tactics, for the panel: the ones prepared, and the rest to pick from. */
      tactics() {
        const all = this.character ? this.character.options.filter((o) => o.tactic) : [], by = (a, b) => a.name.localeCompare(b.name);
        return { mine: all.filter((o) => O.inFolio(o, this.tracker)).sort(by), rest: all.filter((o) => !O.inFolio(o, this.tracker)).sort(by) };
      },
      vials() { const max = O.vialMax(this.character); return max ? { max, left: O.vialsLeft(this.character, this.tracker) } : null; },
      conditionMods() { return this.tracker ? this.tracker.conditions : []; },
      /** AC, saves and Perception with conditions, effects and the raised shield. */
      defenses() {
        if (!this.character) return null;
        const s = this.character.sheet, who = O.whoOf(this.character, this.tracker);
        const adj = (base, target) => {
          const res = O.statWith(base, target, who, O.shieldMods(this.character, this.tracker, target));
          return { value: res.value, delta: res.delta, mods: O.modLine(res.mods), list: res.mods };
        };
        return {
          ac: adj(s.ac, R.acTarget()),
          fortitude: adj(s.saves.fortitude, R.saveTarget('fortitude')),
          reflex: adj(s.saves.reflex, R.saveTarget('reflex')),
          will: adj(s.saves.will, R.saveTarget('will')),
          perception: adj(s.perception.mod, R.perceptionTarget())
        };
      },
      /** The major tab shown. */
      page() { return MAIN_TABS.some((t) => t.key === this.prefs.page) ? this.prefs.page : 'actions'; },
      /** The Skills tab's rows (PG.skillRows), each with its switches and the actions that use it. */
      skillRows() {
        if (!this.character || !this.tracker || this.page !== 'skills') return [];
        const who = O.whoOf(this.character, this.tracker), file = (this.baseCharacter.skillRanks || {});
        return PG.skillRows(this.character, this.tracker).map((r) => Object.assign(r, { offers: O.offersFor(r.target, who), ask: file[r.key] === null, open: !!this.open['skill:' + r.key],
          cards: this.open['skill:' + r.key] ? O.sortCards(this.cards.filter((c) => c.o.group !== 'companion' && !c.o.strike && !c.o.spell && this.usesSkill(c, r)), 'alpha', false) : [] }));
      },
      spellLists() { return this.character && this.tracker ? PG.spellLists(this.character, this.tracker) : []; },
      spellTabs() { return PG.spellTabs(this.spellLists, !!(this.staffNow && this.staffNow.list.length) || this.wandsNow.length > 0); },
      spellTab() { return this.spellTabs.some((t) => t.key === this.prefs.spellTab) ? this.prefs.spellTab : 'all'; },
      staffNow() { return this.character && this.tracker ? SV.staves(this.character, this.tracker) : null; },
      wandsNow() { return this.character && this.tracker ? SV.wands(this.character, this.tracker) : []; },
      /** The Spells tab's staves and wands, each with its charges or its spell. */
      staffPage() {
        if (this.page !== 'spells' || !['all', 'item'].includes(this.spellTab)) return [];
        const q = this.spellSearch.trim().toLowerCase(), st = this.staffNow;
        const of = (what, x) => Object.assign({}, x, { key: what + ':' + x.key, item: x.key, what, subs: this.byRank(this.cards.filter((c) => c.o[what] && c.o[what].key === x.key && PG.fits(c.o, q))) });
        return st.list.map((x) => Object.assign(of('staff', x), { pool: st.pool && Object.assign({ use: st.pool }, st.pool), spontaneous: st.spontaneous, slot: st.slot }))
          .concat(this.wandsNow.map((x) => of('wand', x))).filter((l) => l.subs.length || !q);
      },
      /** The Spells tab: each list with its slots and its spells by rank. */
      spellPage() {
        if (this.page !== 'spells') return [];
        const q = this.spellSearch.trim().toLowerCase();
        return this.spellLists.filter((l) => PG.inTab(l, this.spellTab)).map((l) => {
          const en = this.spellUse.tracked[l.ci] || {};
          return Object.assign({}, l, { pools: (en.pools || []).map((p) => Object.assign({ use: p }, p)), subs: this.byRank(this.cards.filter((x) => x.o.spell && x.o.spell.ci === l.ci && PG.fits(x.o, q))) });
        }).filter((l) => l.subs.length || !q);
      },
      /** What your feats do with spells, above the lists: the ones to use, as cards, and the ones to remember. */
      spellFeats() {
        if (this.page !== 'spells') return { shapes: [], notes: [] };
        const f = PG.spellFeats(this.character), ids = new Set(f.shapes.map((o) => o.id));
        return { shapes: this.cards.filter((c) => ids.has(c.o.id)), notes: f.notes };
      },
      /** The Details tab. */
      details() {
        const ch = this.character;
        if (!ch || !this.tracker || this.page !== 'details') return null;
        const dc = O.classDc(ch, this.tracker), names = { land: 'Speed' };
        return { about: PG.about(ch, this.baseCharacter.source), attributes: PG.attributes(ch), traits: PG.traitsOf(ch), classDc: dc && { value: dc.value, delta: dc.delta, mods: O.modLine(dc.mods) },
          speeds: ((ch.sheet || {}).speeds || []).map((s) => ({ type: s.type, label: names[s.type] || this.cap(s.type), now: this.speedNow(s.type), plain: Number(s.value) || 0 })).filter((s) => s.plain),
          passives: PG.passives(ch, this.detailSearch).map((g) => ({ key: g.key, label: g.label, cards: g.list.map((o) => ({ o, view: { status: 'ready', reasons: [], checks: [], roll: null } })) })) };
      },
      /** The switches (Guidance, "against fear") that fit AC, a save or Perception, beside them. */
      statOffers() {
        if (!this.character || !this.tracker) return [];
        const who = O.whoOf(this.character, this.tracker), seen = new Set();
        return [].concat(...[R.acTarget(), R.saveTarget('fortitude'), R.saveTarget('reflex'), R.saveTarget('will'), R.perceptionTarget()].map((t) => O.offersFor(t, who)))
          .filter((f) => !seen.has(f.id) && seen.add(f.id));
      },
      /** The effects on you, each with what counts and why not (O.effectReport), for the Hit points panel. */
      fxReport() { return O.effectReport(this.character, this.tracker); },
      /** The Add an effect window's list: the pinned ones, all of them once asked for, or what its search finds. */
      fxList() {
        return EF.browse(this.prefs.fxPins, this.fxAdd && this.fxAdd.all, this.fxAdd && this.fxAdd.search);
      },
      fxLasts() { return EF.LASTS; },
      fxCount() { return EF.LIST.length; },
      /** The character with its class DC as conditions and effects leave it: for what is rolled against it. */
      characterNow() { const d = O.classDc(this.character, this.tracker); return d && d.delta ? Object.assign({}, this.character, { classDc: d.value }) : this.character; },
      hpMax() {
        if (!this.character) return 0;
        return Math.max(1, this.character.sheet.hp - R.drainedHpLoss(this.conditionMods, this.character.level));
      },
      characterList() { return Object.values(this.characters).sort((a, b) => a.name.localeCompare(b.name)); },
      /** { days, due }: since the last whole backup; due after ST.BACKUP_DAYS with characters of your own (not demos). */
      backupInfo() {
        const own = Object.values(this.characters).filter((ch) => !ch.demo && !/^example-/.test(ch.id)).length;
        return ST.backupDue(this.backupAt, own);
      },
      backupText() {
        const d = this.backupInfo.days;
        return d === null ? 'Never backed up' : d === 0 ? 'Backed up today' : d === 1 ? 'Backed up yesterday' : 'Backed up ' + d + ' days ago';
      },
      storeSize() { return ST.sizeText(this.storeInfo.usage); },
      mapLine() {
        if (!this.tracker) return '';
        const turn = this.planFrom.turn, n = turn.attacks;
        return n === 0 ? 'No attacks yet' : n + ' attack' + (n === 1 ? '' : 's') + ' made · next ' + O.mapPenalty(turn, false) + ' (agile ' + O.mapPenalty(turn, true) + ')';
      }
    },
    watch: {
      bookWants() { this.fillBook(); },
      catalogLink(l) { if (l && l.page) this.readPages(); },
      prefs: { deep: true, handler() { this.save(); } },
      turnKey() { this.autoTurn(); },
      settingsTab(t) { if (t === 'saving') this.refreshStoreInfo(); },
      /* One of the header's two menus at a time. */
      settingsOpen(on) { if (on) this.charsOpen = false; },
      charsOpen(on) { if (on) this.settingsOpen = false; },
      /* What a step is about went (its character removed, the mode changed): the next one that shows. */
      tourStep(s) { if (this.tour && !s) this.tourGo(this.character ? T.move(this.tourCtx, this.tour.key, 1) : 'load'); },
      'prefs.theme': { immediate: true, handler(id) { applyTheme(id); } },
      modeKey: { immediate: true, handler() { this.followTable(); } },
      /* A page left on a tab the other mode doesn't have goes back to its first one. */
      exploring: { immediate: true, handler(on) { if (this.tracker && (on ? FIGHT_TABS.concat('third') : ['exploration']).includes(this.prefs.view)) this.prefs.view = 'now'; } },
      /* The first time a character's gear moves its numbers (it may be from before the app did that), say so once. */
      gearShort: { immediate: true, handler(v) {
        const id = this.activeId;
        if (!v || !id || (this.prefs.gearTold || {})[id]) return;
        this.prefs.gearTold = Object.assign({}, this.prefs.gearTold, { [id]: true });
        this.$nextTick(() => this.flash('Your numbers follow what you wear in Gear now: ' + v + '. The Gear tab says why; Settings, Automation turns it off.'));
      } },
      cardVars: { immediate: true, handler(v) { if (typeof document !== 'undefined') for (const k of Object.keys(v)) document.documentElement.style.setProperty(k, v[k]); } },
      /* The portrait goes on the page as a CSS variable, once, rather than in a style binding each render. */
      portraitUrl: {
        immediate: true,
        handler(url) {
          if (typeof document === 'undefined') return;
          const root = document.documentElement;
          if (url) root.style.setProperty('--portrait', 'url("' + url + '")'); else root.style.removeProperty('--portrait');
          root.classList.toggle('has-portrait', !!url);
        }
      },
      /* Your turn, or next: the tab's title says so too, for when the Bone Ledger is behind Owlbear. */
      'turn.state': {
        immediate: true,
        handler(s) {
          if (typeof document === 'undefined') return;
          document.title = (s === 'mine' ? '▶ Your turn · ' : s === 'next' ? '◆ Up next · ' : '') + 'Bone Ledger';
        }
      },
      /* Another character picked, imported or loaded: the room's targets and its token's HP for that one. */
      activeId() { this.runeEdit = null; this.clockAsk = null; this.clockShare = false; this.timeTold = {}; this.patients = []; this.linkSynced = {}; this.gmPending = null; this.give = null; this.healFor = ''; this.hl = null; this.favPick = null; this.$nextTick(() => this.syncFromRoom()); },
      /* The bar moved between the top and the bottom: the page leaves room for it only at the bottom. */
      'prefs.panels'() { this.$nextTick(() => { if (this._footSet) this._footSet(); if (this.tour) this.scrollTour(); }); },
      /* Chips added or taken off: whether the strip's arrows are needed. */
      favChips() { this.$nextTick(() => this.favScrollCheck()); },
      /* HP changed here (typed, a new day, undo): onto your token, unless it is what the token already holds. */
      petHpSignature(sig) {
        if (!sig || !this.linker) return;
        for (const c of (this.character && this.character.companions) || []) {
          const tok = this.petTokens[c.id], last = tok && this.linkSynced[tok.id];
          if (!last) continue;                              // not agreed yet: the room's next message does that
          const mine = this.petHp(c.id);
          if (mine.current === last.current && mine.temp === last.temp) continue;
          if (this.linker.send({ type: 'hp', tokenId: tok.id, current: mine.current, temp: mine.temp })) this.linkSynced = Object.assign({}, this.linkSynced, { [tok.id]: { current: mine.current, temp: mine.temp } });
        }
      },
      gmSignature() { this.sendToGm(); },
      partyKey(v) { if (v) this.followParty(); },
      stallKey(v, was) {
        const now = JSON.parse(v), old = JSON.parse(was), fresh = now.filter((s) => !old.some((o) => o[0] === s[0])), gone = this.shopWin && old.find((o) => o[0] === (this.shopWin.tab || old[0][0]) && !now.some((s) => s[0] === o[0]));
        if (gone) { this.flash(gone[2] + (gone[1] ? ' has been put away.' : ' has closed.')); if (now.length) this.pickStall(now[0][0]); }
        if (!now.length) this.shopWin = null;
        else if (fresh.length && this.exploring) this.flash('The GM opened ' + fresh.map((s) => (s[1] ? 'something to loot: ' : 'a shop: ') + s[2]).join(', ') + '.');
      },
      lootSig(v) { if (this.lootAsk && v !== this.lootAsk.was) this.lootAsk = null; },
      giftKey: { immediate: true, handler() { this.takeGifts(); } },
      doingKey: { immediate: true, handler(v) { clearTimeout(this._doing); if (v) this._doing = setTimeout(() => this.sendDoing({ kind: 'doing' }, O.doingNow(this.tracker, this.character)), 600); } },
      hpSignature(sig) {
        if (!sig || !this.linker) return;
        const tok = this.myToken, last = this.linkSynced[tok.id];
        if (!last) return;                                  // not agreed yet: the room's next message does that
        const mine = { current: this.hpNow, temp: (this.tracker.hp && this.tracker.hp.temp) || 0 };
        if (mine.current === last.current && mine.temp === last.temp) return;
        if (this.linker.send(Object.assign({ type: 'hp', tokenId: tok.id }, mine))) this.linkSynced = Object.assign({}, this.linkSynced, { [tok.id]: mine });
      }
    },
    mounted() {
      this.rebuildOld();
      this.fillBook();
      this.startLink();
      if (navigator.storage && navigator.storage.persisted) navigator.storage.persisted().then((v) => { this.storeInfo.persisted = v; }, () => {});
      this.watchBars();
      this.watchFoot();
      this.watchFavRow();
      // the first visit: the tutorial plays by itself, once
      if (!this.prefs.tourSeen && !Object.keys(this.savedCharacters()).length) this.startTour(null, true);
      document.addEventListener('click', () => { this.settingsOpen = false; this.charsOpen = false; this.condPalette = null; this.cardMenu = null; this.quickPick = false; this.favPick = null; });
      // the palette and a card's menu float where they were opened: a scroll elsewhere (or a resize) closes them
      const shut = (e) => {
        if (this.condPalette && !(e.target && e.target.closest && e.target.closest('.cond-palette'))) this.condPalette = null;
        this.cardMenu = null;
      };
      // IndexedDB too slow to be read before the page opened, and newer than what it opened with: offered as a restore.
      SAVER.late().then((rec) => { if (rec) this.offerLate(rec); });
      // A save waiting (save()) is written before the tab goes: hidden first on a phone, closed or reloaded on a desktop.
      window.addEventListener('pagehide', () => this.flushSave());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flushSave();
        // While this page slept the relay may have told the companion nobody was here, and it sends the room only to somebody.
        else if (this.linker && this.linkState.state === 'open') this.linker.send({ type: 'hello' });
      });
      window.addEventListener('scroll', shut, true);
      window.addEventListener('resize', shut);
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.tour && !(this.importAsk || this.restoreOffer || this.fxAdd || this.catalog || this.shopWin || this.gearDiff || this.give || this.cardMenu || this.condPalette)) this.endTour();
        if (e.key === 'Escape') { this.importAsk = null; this.restoreOffer = null; this.fxAdd = null; this.catalog = null; this.shopWin = null; this.gearDiff = null; this.settingsOpen = false; this.condPalette = null; this.cardMenu = null; this.quickPick = false; this.favPick = null; }
        if (e.target && /input|textarea|select/i.test(e.target.tagName)) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !this.onHome) { e.preventDefault(); this.undo(); }
      });
    },
    /* The bottom bar comes and goes with the character: its height is watched again when it does. */
    updated() { this.watchBars(); this.watchFoot(); this.watchFavRow(); },
    methods: {
      sectionOf,
      /** Whether a section's tab shows: it has cards, and belongs to the mode. */
      tabShown(g) { return g.key !== 'passive' && !!(this.counts[g.key] && this.counts[g.key].all) && !(this.exploring ? FIGHT_TABS.includes(g.key) : g.key === 'exploration'); },
      glyph(cost) { return GLYPH[cost] || ''; },
      statusLabel(s) { return STATUS_LABEL[s]; },
      signed(n) { return (n >= 0 ? '+' : '') + n; },
      cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; },
      conditionLabel(c) { return O.conditionLabel(c); },
      /** mods: a penalty's own (O.penaltyOf). One that only counts sometimes isn't in your rolls. */
      conditionTip(key, mods) { if (/^fx:/.test(key)) return mods && mods.every((m) => m.when) ? 'A reminder: your own rolls don\'t count it, and the GM isn\'t sent it.' : 'Yours: your rolls count it. For the target\'s own rolls, tell the GM.'; const c = O.CONDITION_LIST.find((x) => x.key === key); return O.TARGET_CONDITION_TIPS[key] || (c ? c.tip : ''); },
      traitTip(t) { return (this.character && this.character.traitInfo && this.character.traitInfo[t]) || ''; },
      /** Rules text in paragraphs, with "Critical Success", "Heightened (+1)" and the like picked out. */
      paragraphs(text) {
        return String(text || '').split(/\n+/).map((p) => p.trim()).filter(Boolean).map((p) => {
          if (/\|/.test(p) && p.split('|').length > 2) return { table: true, body: p };
          const m = HEAD_RE.exec(p);
          return m ? { head: m[1], body: p.slice(m[0].length) } : { body: p };
        });
      },
      strikeViewsOf(tr, lo) {
        const out = {};
        if (!this.character || !tr) return out;
        for (const o of this.character.options) if (o.strike) out[o.id] = O.strikeView(o, this.character, tr, lo);
        return out;
      },
      gearRowsOf(lo, tr) {
        if (!lo) return [];
        const dropped = (tr && tr.dropped) || [], own = new Map(G.itemsOf(this.character, tr).map((i) => [G.idOf(i), i]));
        return lo.items.map((it) => {
          const h = lo.held.find((x) => x.id === it.id);
          const tag = it.kind === 'object' ? 'anything not listed' : it.buckler ? 'strapped to the arm' : it.kind === 'shield' ? '1 hand' : it.hold === 2 ? '2 hands' : it.strike === 2 ? '1 hand, fired with 2' : it.twoHand ? '1 or 2 hands (d' + it.twoHand + ')' : '1 hand';
          // how many there are and where, for what the gear list knows; cost: a Draw's or Stow's actions
          const g = own.get(it.id), way = g && /^in:/.test(g.place) ? G.reach(this.character, tr, it.id) : null, down = dropped.includes(it.id);
          return Object.assign({}, it, { tag: g && !g.n ? 'none left' : way && !down && !h ? 'in your ' + way.bag : tag, held: h ? h.hands : null, dropped: down, n: g ? g.n : 1, place: g ? g.place : null, bag: way && way.bag, cost: way ? way.actions : 1 });
        });
      },
      /** A Strike's view on a card: the This turn step's own (its grip and extras then), or the grid's. */
      svOf(o, view) { return (view && view.sv) || this.strikeViews[o.id]; },
      /** "2d6+4 bludgeoning + 3 precision": the weapon's damage with its grip and the extras switched on. */
      damageText(o, view) {
        const v = o.strike && this.svOf(o, view);
        return v ? v.damage.map((d) => d.formula + ' ' + (d.precision ? 'precision' : d.type) + (d.single ? ' (not doubled)' : '')).join(' + ') : '';
      },
      /** "In both hands" on a Strike card whose weapon is gripped in two for bigger dice. */
      gripNote(o, view) {
        const lo = (view && view.lo) || this.loadout;
        const h = o.strike && o.strike.hands && o.strike.hands.twoHand && lo && lo.held.find((x) => x.id === o.id);
        return h ? (h.hands === 2 ? 'In both hands: d' + o.strike.hands.twoHand + ' dice' : 'In one hand; both hands for d' + o.strike.hands.twoHand) : '';
      },
      /** "vs the target's Will DC" on a skill action's card, with a note for the ones the GM rolls in secret. */
      versus(o) {
        const a = O.skillAction(o);
        return a ? 'vs ' + O.versusText(a) + (a.secret ? ' · usually rolled in secret by the GM' : '') : '';
      },
      degreeChoices() { return O.DEGREES.map((d) => ({ key: d, label: DEGREE_LABEL[d] })); },
      spellLine(o) {
        const s = o.spell, bits = [];
        if (s.range) bits.push('Range ' + s.range);
        if (s.area) bits.push('Area ' + s.area);
        if (s.target) bits.push('Targets ' + s.target);
        if (s.duration) bits.push('Duration ' + s.duration);
        return bits.join(' · ');           // the save has its own badge (saveBadge)
      },
      /** A save spell's badge, or an ability's with a save: "Reflex DC 22 · basic", coloured by the save. null for a card with no save. */
      saveBadge(o) {
        if (o.variants) o = O.pickedCard(o, this.activityPick[o.id]);
        const sv = (o.spell || o.ability || {}).save;
        if (!sv || !sv.statistic) return null;
        const stat = String(sv.statistic).toLowerCase();
        const now = O.saveDc(o, this.character, this.shown), dc = now ? ' DC ' + now.value : '', why = now && now.delta ? '\nDC ' + now.base + ' on your sheet: ' + O.modLine(now.mods) : '';
        return { stat, text: this.cap(stat) + dc + (sv.basic ? ' · basic' : ''),
          tip: 'The target rolls a ' + (sv.basic ? 'basic ' : '') + this.cap(stat) + ' save' + (dc ? ' against' + dc : '') + (sv.basic ? ': full damage on a failure, half on a success, double on a critical failure, none on a critical success.' : '.') + why, tone: now ? Math.sign(now.delta) : 0 };
      },
      /** Harm or Heal: whether its card heals or harms: its This turn step's own pick, else the card's. */
      vitalMode(o, step) { return (step && step.mode) || this.spellMode[o.id] || O.vitalKind(o); },
      setVitalMode(o, step, mode) {
        if (step) this.planWith((p) => p.map((x) => (x.key === step.key ? Object.assign({}, x, { mode }) : x)));
        else this.spellMode = Object.assign({}, this.spellMode, { [o.id]: mode });
      },
      /** Its two choices, with who each is for; null for other cards. */
      vitalModes(o) {
        const v = O.vitalCast(o, this.character);
        return v && [{ key: 'heal', label: 'Heal ' + v.heals }, { key: 'harm', label: 'Harm ' + v.harms }].sort((a, b) => (b.key === v.kind ? 1 : 0) - (a.key === v.kind ? 1 : 0));
      },
      /** What it does with each number of actions: [{ n, where, text }]. */
      vitalRows(o, step) {
        const mode = this.vitalMode(o, step), dmg = this.spellDamage(o, { mode: 'harm' });
        return o.costs.map((n) => {
          const v = O.vitalCast(o, this.character, { mode, actions: n, castRank: this.castRank[o.id] });
          return { n, where: v.where, text: v.both ? dmg + ' to ' + v.harms + ', and heals ' + v.heals + ' as much' : v.heal ? 'heals ' + v.heal : dmg };
        });
      },
      vitalTip(o, step, n) { const r = O.vitalKind(o) && this.vitalRows(o, step).find((x) => x.n === n); return r ? ': ' + r.where + ', ' + r.text : ''; },
      spellDamage(o, step, pick) {
        const at = this.castRank[o.id];
        // by the number of actions (Qi Blast): each one's
        if (!pick && o.variants && o.variants[0].actions) return o.variants.map((v, i) => this.spellDamage(o, step, { variant: i })).join(' / ');
        let d = o.spell && Array.isArray(o.spell.damage) ? o.spell.damage : [];
        const p = o.variants ? O.pickedCard(o, pick || this.activityPick[o.id]) : o;
        if (p.cast) d = O.spellEntries(p, at);
        else if (at && o.spell.base && at !== Number(o.spell.rank)) d = SP.damageAt(o.spell.base, at);    // heightened in a higher slot
        const mends = O.healSpell(p, this.character, { castRank: at });
        if (mends) return Dice.merge(mends.heal) + ' healing';
        if (O.vitalKind(o) && this.vitalMode(o, step) === 'heal') return d.map((x) => Dice.merge(x.formula)).join(' + ') + ' healing';
        if (o.spell) d = O.spellDamage(p, this.character, this.shown, at, d).damage;
        return d.map((x) => Dice.merge(x.formula) + (x.persistent ? ' persistent ' : ' ') + x.type).join(' + ');
      },
      /** What an ability rolls (abilities.json): "5d6 mental", "4d6 healing"; '' for a card with nothing to roll. */
      abilityRoll(o) {
        if (!o.ability) return '';
        o = o.crash ? this.crashOf(o).o : O.pickedCard(o, this.activityPick[o.id]);
        if (!o.ability.heal && !(o.ability.damage || []).length && !o.weaponDamage) return '';
        if (o.ability.heal) return Dice.merge(o.ability.heal) + ' HP';
        return O.spellDamage(o, this.character, this.shown).damage.map((x) => Dice.merge(x.formula) + (x.persistent ? ' persistent ' : ' ') + x.type).join(' + ');
      },
      /** "Rank 1 slots 2/3", "Focus Points 0/1", "Once a day: cast" for a spell card. */
      spellCount(v) {
        if (!v.spell) return '';
        const s = v.spell, n = s.left + '/' + s.max;
        if (s.kind === 'staff') return 'Costs ' + s.cost + ' of the staff\'s charges' + (s.slot ? ' and a rank ' + s.rank + ' slot' : '') + ' · ' + n + ' left';
        return s.kind === 'slots' ? 'Rank ' + s.rank + ' slots ' + n + (s.guess ? ' (a guess: set it in the Spells panel)' : '')
          : s.kind === 'focus' ? 'Focus Points ' + n
          : s.max > 1 ? 'Prepared ' + s.max + ' times · ' + s.left + ' left' : s.left ? 'Once a day · not cast yet' : 'Once a day · cast';
      },
      /** The slot ranks a spontaneous caster could cast this spell with: its own, then higher ones (signature spells). */
      castRanks(o) {
        const info = this.spellUse.byOption[o.id];
        return info && info.kind === 'slots' && info.pools.length > 1 ? info.pools.map((p) => p.rank) : [];
      },
      /** The skills a card can roll with, best first, for its picker (Aid: every trained skill). */
      skillChoices(o) { return O.skillChoices(o, this.character); },
      skillBonusOf(skill) { const b = C.skillBonus(this.character, skill); return O.statWith(Number.isFinite(b) ? b : 0, R.skillTarget(skill), O.whoOf(this.character, this.shown), RC.armorCheck(this.character, skill)).value; },
      setSkillPick(o, skill) { this.skillPick = Object.assign({}, this.skillPick, { [o.id]: skill }); },
      /** A healing check (Treat Wounds, Battle Medicine) as it stands: O.healingCheck with the bonus now, and the tier
       * rolled for (the DC picked on the card, else the one that heals the most on average). null for other cards. */
      healNow(o) {
        if (!this.character || !O.healingCheck(o, this.character)) return null;
        const r = this.tracker ? O.rollFor(o, this.ctxNow) : null;
        const hc = O.healingCheck(o, this.character, r ? r.bonus : null);
        return Object.assign(hc, { tier: O.healTier(hc, this.healPick[o.id]) });
      },
      healFormula(t, crit) { return O.healFormula(t, crit); },
      setHealPick(o, dc) { this.healPick = Object.assign({}, this.healPick, { [o.id]: Number(dc) }); },
      healTierText(t, best) { return 'DC ' + t.dc + (t.add + t.medic ? ' (+' + (t.add + t.medic) + ' HP)' : '') + (t.avg !== null ? ' · avg ' + t.avg : '') + (t.dc === best ? ' ★' : ''); },
      setCastRank(o, r) { this.castRank = Object.assign({}, this.castRank, { [o.id]: Number(r) === Number(o.spell.rank) ? undefined : Number(r) }); },

      /* ---------- Saving ---------- */
      /* A save writes every character's file and turn state, so a run of changes (a slider dragged, the room's updates,
       * clicks in a row) makes one save a moment later. The page flushes it as it is
       * hidden or closed (mounted). */
      save() { (this._saveLater || (this._saveLater = ST.later(() => this.saveNow(), SAVE_WAIT))).call(); },
      flushSave() { if (this._saveLater) this._saveLater.flush(); },
      /* Characters are saved slim (store.js), with their cards in IndexedDB. Where those can't be kept, whole ones are
       * saved so the page needn't build them at each visit, until local storage has no room for that. */
      saveNow() {
        const all = this.savedCharacters();
        const write = (characters) => SAVER.save({ characters, trackers: this.trackers, activeId: this.activeId, prefs: this.prefs, backupAt: this.backupAt, gmBase: this.gmBase, gearBook: this.gearBook, giftsGot: this.giftsGot });
        BUILDS.save(this.characters, C.BUILD);
        let r = write(BUILDS.ok() ? ST.slimAll(all, C.BUILD) : all);
        if (!r.ls && !BUILDS.ok()) r = write(ST.slimAll(all, C.BUILD));
        const fail = (e) => 'Could not save in this browser (' + ((e && e.name) || 'no room') + '). Export a backup before closing (Settings, Saving).';
        this.storeError = r.ok ? '' : fail(r.error);
        // localStorage full: IndexedDB holds it, as long as its write works
        if (r.ok && !r.ls) SAVER.idle().then(() => { const st = SAVER.state(); if (!st.ls && !st.kv) this.storeError = fail(st.kvError); });
      },
      /** Every character, with the ones still to be built as they were saved: nothing may drop those. */
      savedCharacters() { return Object.assign({}, this.unbuilt, this.characters); },
      setTracker(tr) {
        this.undoStack.push(JSON.parse(JSON.stringify(this.tracker)));
        if (this.undoStack.length > 60) this.undoStack.shift();
        this.trackers = Object.assign({}, this.trackers, { [this.activeId]: tr });
        this.save();
      },
      undo() {
        if (!this.undoStack.length || !this.activeId) return;
        this.trackers = Object.assign({}, this.trackers, { [this.activeId]: this.undoStack.pop() });
        this.save();
        this.flash('Undone.');
      },
      flash(msg) { this.message = msg; clearTimeout(this._flash); this._flash = setTimeout(() => { this.message = ''; }, 4000); },

      /* ---------- Loading characters ---------- */
      addFromJson(json, label) { return this.addCharacter((libs, picks) => C.buildCharacter(json, libs, picks), label, { json }); },
      /* make(libs) builds the character from a JSON or a PDF's lines, or returns { error }. source ({ json } or
       * { pdf: lines }) is kept with it, so a newer version of the app can build it again. */
      async addCharacter(make, label, source) {
        this.busy = true;
        try {
          const libs = await loadLibs();
          let ch = make(libs);
          if (ch.error) { this.flash(ch.error); return; }
          // Importing the file again keeps the class choices picked here for this character.
          const was = this.characters[ch.id] || this.unbuilt[ch.id], picks = was && was.source && was.source.picks, pets = was && was.source && was.source.pets;
          if (picks) { ch = make(libs, picks); if (source) source = Object.assign({}, source, { picks }); }
          // and its pets
          if (pets && pets.length) { ch = this.withPets(ch, pets); if (source) source = Object.assign({}, source, { pets }); }
          ch.importedAt = new Date().toISOString();
          if (source) ch.source = source;
          if (label === 'the demo') ch.demo = true;
          else this.keepStorage();
          // (one saved without its cards has its gear only once it is built from its file)
          let before = was;
          if (was && !was.gear && was.source) try { before = this.buildFrom(was.source, libs); } catch (e) { /* then the gear's names have to do */ }
          const old = G.carry(this.trackers[ch.id], before, ch);
          let tr = old || this.newTracker(ch);
          // Where the gear here and the new file differ: yours is kept, and a window lets the player take the file's.
          const full = old && old.gear && C.withGear(ch, old.gear.added, this.gearBook), rows = full ? G.differences(full, old, before) : [];
          if (full && full.gear) tr = G.settle(old, full, rows);
          this.gearDiff = rows.length ? { id: ch.id, name: ch.name, rows, picks: {}, before: old, full } : null;
          this.characters = Object.assign({}, this.characters, { [ch.id]: ch });
          if (this.unbuilt[ch.id]) { const u = Object.assign({}, this.unbuilt); delete u[ch.id]; this.unbuilt = u; }
          this.trackers = Object.assign({}, this.trackers, { [ch.id]: tr });
          this.activeId = ch.id;
          this.home = false;
          this.undoStack = [];
          this.log = [];
          this.save();
          this.tourLoaded();
          this.flash((old ? 'Updated ' : 'Loaded ') + ch.name + (label ? ' from ' + label : '') + ': ' + ch.options.length + ' options.');
        } catch (e) {
          this.flash('Could not load the rules data (' + e.message + '). Open the page through `npm run serve`, not as a file.');
        } finally { this.busy = false; }
      },
      openImport() {
        this.importAsk = { text: '', error: '', busy: false };
        this.$nextTick(() => { const el = document.getElementById('import-id'); if (el) el.focus(); });
      },
      /* The character under the JSON ID typed in the Import window. Closing the window while Pathbuilder answers calls it off. */
      async importById() {
        const a = this.importAsk;
        if (!a || a.busy) return;
        a.error = '';
        a.busy = true;
        const r = await PI.get(a.text, (url, o) => fetch(url, o));
        a.busy = false;
        if (this.importAsk !== a) return;
        if (r.error) { a.error = r.error; return; }
        this.importAsk = null;
        await this.addFromJson(r.json, 'Pathbuilder');
      },
      async importFile(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
          // Read first, so a PDF the reader cannot handle says so in its own words.
          let lines;
          this.busy = true;
          try { lines = await window.PF2EPdfText.extractLinesAsync(await file.arrayBuffer()); }
          catch (e) { this.flash(e.message); return; }
          finally { this.busy = false; }
          // A pet's stat block (the minion trait) joins a character instead.
          const pet = C.companionFromPdf(lines);
          if (!pet.error) { this.addPet(pet, lines); return; }
          await this.addCharacter((libs, picks) => C.characterFromPdf(lines, libs, picks), file.name, { pdf: lines });
          return;
        }
        let json;
        try { json = JSON.parse(await file.text()); } catch (e) { this.flash('That file is not JSON: ' + e.message); return; }
        const backup = ST.readBackup(json);   // a Bone Ledger backup (Export), not a Pathbuilder file
        if (backup) { this.offerRestore(backup, file.name); return; }
        await this.addFromJson(json, file.name);
      },
      async loadDemo(key) {
        if (!key) return;
        try { await this.addFromJson(await (await fetch('data/examples/' + key + '.json')).json(), 'the demo'); }
        catch (e) { this.flash('Could not load the demo: ' + e.message); }
      },
      /** Saved characters built by an older version of character.js, or whose cards weren't kept (unbuilt), built again
       * from the file they came from; their turn state stays. Ones saved before the file was kept are listed (staleNames)
       * to import again. An unbuilt one that can't be built now (no connection) stays saved, and is listed with Try again. */
      async rebuildOld() {
        const isOld = (ch) => ch.built !== C.BUILD && ch.source;
        if (this.building || !(Object.keys(this.unbuilt).length || Object.values(this.characters).some(isOld))) return;
        this.building = true;
        try {
          // IndexedDB may have been too slow as the page opened, and have the cards after all
          if (Object.keys(this.unbuilt).length) {
            const kept = await BUILDS.load();
            this.addBuilt(ST.expandAll(this.unbuilt, kept).characters);
          }
          const todo = () => Object.values(this.unbuilt).concat(Object.values(this.characters).filter(isOld));
          if (todo().length) {
            const libs = await loadLibs(), built = {};
            for (const ch of todo()) {
              try {
                const n = this.buildFrom(ch.source, libs);
                if (!n.error && n.id === ch.id) built[ch.id] = ST.keepOwn(n, ch);
              } catch (e) { /* keep the old build, or the slim one */ }
            }
            this.addBuilt(built);
          }
          this.save();
        } catch (e) { /* no rules data: as they were */ }
        finally {
          this.building = false;
          if (!this.character && Object.keys(this.characters).length) this.activeId = Object.keys(this.characters)[0];
        }
      },
      /** Characters built again: in place of what was there, and no longer unbuilt. */
      addBuilt(built) {
        const ids = Object.keys(built);
        if (!ids.length) return;
        const unbuilt = Object.assign({}, this.unbuilt), trackers = Object.assign({}, this.trackers);
        for (const id of ids) {
          delete unbuilt[id];
          if (!trackers[id]) trackers[id] = this.newTracker(built[id]);
        }
        this.trackers = trackers;
        this.characters = Object.assign({}, this.characters, built);
        this.unbuilt = unbuilt;
      },
      newTracker(ch) { return Object.assign(O.freshTracker(ch), { hp: { current: ch.sheet.hp, temp: 0 } }); },
      /** The character built again from what it was imported from ({ json } or { pdf }), with its class picks. */
      buildFrom(source, libs) {
        const ch = source.json ? C.buildCharacter(source.json, libs, source.picks) : C.characterFromPdf(source.pdf, libs, source.picks);
        return this.withPets(ch, source.pets);
      },
      /** The character with its pets (source.pets: [{ id, pdf: lines }]) read again from their PDFs. */
      withPets(ch, pets) { return pets && pets.length ? C.attachCompanions(ch, pets.map((p) => C.companionFromPdf(p.pdf))) : ch; },
      /** A class choice the file doesn't name (Hybrid Study: Laughing Shadow), picked here: kept with the character's source
       * and built in at once, so its feature's card and actions show. */
      async setClassPick(feature, option) {
        const ch = this.character;
        if (!ch || !ch.source) { this.flash('Import the Pathbuilder file again to pick this.'); return; }
        let libs;
        try { libs = await loadLibs(); } catch (e) { this.flash('Could not load the rules data (' + e.message + ').'); return; }
        const picks = Object.assign({}, ch.source.picks || {});
        if (option) picks[feature] = option; else delete picks[feature];
        const source = Object.assign({}, ch.source, { picks });
        const n = this.buildFrom(source, libs);
        if (n.error || n.id !== ch.id) { this.flash(n.error || 'Could not build the character again.'); return; }
        this.characters = Object.assign({}, this.characters, { [ch.id]: Object.assign(n, { importedAt: ch.importedAt, source }) });
        this.save();
        this.flash(option ? feature + ': ' + option + '. Its rules are on your cards now.' : feature + ': not picked.');
      },
      /** A pet's PDF: it joins the character whose file names it as a pet, else (asked first) the one on screen. Kept
       * with that character's source, so a rebuild reads it again; importing it again updates it. */
      addPet(pet, lines) {
        const chars = Object.values(this.characters);
        if (!chars.length) { this.flash('That is ' + pet.name + '\'s stat block: load ' + pet.name + '\'s character first, then import it again.'); return; }
        let ch = chars.find((c) => C.petOf(c, pet)) || null;
        if (!ch) {
          ch = this.baseCharacter;
          if (!ch || !confirm('Add ' + pet.name + (pet.species ? ' (' + pet.species + ')' : '') + ' to ' + ch.name + ' as a companion?')) return;
        }
        const source = Object.assign({}, ch.source || {}), had = (source.pets || []).some((p) => p.id === pet.id);
        source.pets = (source.pets || []).filter((p) => p.id !== pet.id).concat({ id: pet.id, pdf: lines });
        const n = C.attachCompanions(Object.assign({}, ch, { companions: [] }), source.pets.map((p) => C.companionFromPdf(p.pdf)));
        this.characters = Object.assign({}, this.characters, { [ch.id]: Object.assign(n, { source: ch.source ? source : undefined }) });
        if (!ch.source) this.flash('Import ' + ch.name + '\'s file again too, or ' + pet.name + ' goes when the app next rebuilds them.');
        const tr = JSON.parse(JSON.stringify(this.trackers[ch.id] || O.freshTracker(n)));
        tr.petHp = Object.assign({}, tr.petHp);
        if (!tr.petHp[pet.id] || !had) tr.petHp[pet.id] = { current: pet.hpMax, temp: 0 };
        this.trackers = Object.assign({}, this.trackers, { [ch.id]: tr });
        if (this.activeId !== ch.id) this.pick(ch.id);
        this.save();
        if (ch.source) this.flash((had ? 'Updated ' : 'Added ') + pet.name + ' to ' + ch.name + ': its cards are under Companion.');
      },
      /** Takes a pet off the character on screen. */
      removePet(id) {
        const ch = this.baseCharacter, c = ch && (ch.companions || []).find((x) => x.id === id);
        if (!c || !confirm('Remove ' + c.name + ' from ' + ch.name + '?')) return;
        const source = ch.source ? Object.assign({}, ch.source, { pets: (ch.source.pets || []).filter((p) => p.id !== id) }) : ch.source;
        const rest = (ch.companions || []).filter((x) => x.id !== id);
        const n = Object.assign({}, ch, { companions: rest, options: ch.options.filter((o) => o.pet !== id && o.command !== id) });
        if (source) n.source = source;
        this.characters = Object.assign({}, this.characters, { [ch.id]: n });
        if (this.tracker && this.tracker.petHp && this.tracker.petHp[id]) {   // its HP goes with it
          const petHp = Object.assign({}, this.tracker.petHp); delete petHp[id];
          this.writeTracker(Object.assign({}, this.tracker, { petHp }));
        }
        this.save();
        this.flash(c.name + ' removed.');
      },
      /** A pet's HP: { current, temp }, full when nothing was kept. */
      petHp(id) {
        const c = this.character && (this.character.companions || []).find((x) => x.id === id);
        const h = this.tracker && this.tracker.petHp && this.tracker.petHp[id];
        return { current: h && Number.isFinite(h.current) ? h.current : c ? c.hpMax : 0, temp: (h && h.temp) || 0 };
      },
      /** The lane's HP box: -7 damage, +5 healing, 30 to set it (as your own HP box). */
      applyPetHp(id, ev) {
        const typed = String(ev.target.value || '').trim(), change = O.parseHp(typed);
        const c = (this.character.companions || []).find((x) => x.id === id);
        if (!change || !c) { if (typed) this.flash('Type -7 for damage, +5 to heal, or 30 to set it.'); return; }
        if (change.kind !== 'set' && change.n <= 0) return;
        const tr = JSON.parse(JSON.stringify(this.tracker)), before = this.petHp(id);
        tr.petHp = Object.assign({}, tr.petHp, { [id]: O.applyHp(before, c.hpMax, change.kind, change.n) });
        ev.target.value = '';
        this.setTracker(tr);
        const now = tr.petHp[id];
        this.addLog({ title: c.name + ': ' + { damage: 'took ' + change.n + ' damage', heal: 'healed ' + change.n, temp: change.n + ' temporary HP', set: 'HP set to ' + now.current }[change.kind],
          sub: 'HP ' + now.current + '/' + c.hpMax + (now.temp ? ' (+' + now.temp + ' temp)' : '') + (now.current === 0 ? ' · down' : '') });
      },
      /** One of a pet's checks from its lane (a save, Perception, a skill), with Dice+ when it is on. No action is spent. */
      rollPet(p, label, bonus) {
        const title = p.name + ': ' + label;
        this.withD20s([{ label: title, bonus }], (pre) => { this.rollCheck(title, { bonus, mods: [], skill: null }, null, false, null, false, pre && pre[0]); }, { ok: true, hl: true });
      },
      /** Settings: which token is a pet's ('' for the one named like it). */
      setPetToken(id, tokenId) {
        const map = Object.assign({}, this.prefs.owlbearTokens || {}), k = this.activeId + ':' + id;
        if (tokenId) map[k] = tokenId; else delete map[k];
        this.prefs.owlbearTokens = map;
        this.linkSynced = {};
        this.syncFromRoom();
      },
      /** A character picked in the Characters menu or on the opening screen. The one already open keeps its rolls and Undo. */
      openCharacter(id) { if (id !== this.activeId) this.pick(id); this.home = false; this.charsOpen = false; },
      /** The look the page had before the new defaults, for whoever had never changed it. */
      firstLook() { Object.assign(this.prefs, FIRST_LOOK); this.newLook = false; },
      pick(id) { this._sawOther = false; this.activeId = id; this.undoStack = []; this.log = []; this.notes = []; this.save(); },
      removeCharacter() {
        if (!this.character || !confirm('Remove ' + this.character.name + ' from this browser? Its turn state goes too.')) return;
        const chars = Object.assign({}, this.characters), trs = Object.assign({}, this.trackers);
        delete chars[this.activeId]; delete trs[this.activeId];
        this.characters = chars; this.trackers = trs;
        this.activeId = Object.keys(chars)[0] || null;
        if (!this.activeId) this.home = false;
        this.save();
      },
      /* ---------- Backups (store.js): a file that Import restores ---------- */
      /** Every character, its turn state and portrait, and the settings; only: one character's id (no settings). */
      exportBackup(only) {
        const now = new Date(), ch = only && this.characters[only];
        if (only && !ch) return;
        const data = ST.makeBackup(this.storeState(), only || null, now);
        const name = ST.backupName(now, ch ? ch.name : null);
        ST.download(window, data, name);
        if (!only) { this.backupAt = now.toISOString(); this.save(); }
        this.flash((ch ? ch.name : 'Every character') + ' saved to ' + name + '. Import it to bring ' + (ch ? 'it' : 'them') + ' back, here or in another browser.');
      },
      exportAll() { this.exportBackup(null); },
      /** A backup file read (ST.readBackup): straight in when the browser has no characters, else Add or Replace is asked. */
      offerRestore(b, file) {
        if (b.error) { this.flash(b.error); return; }
        const cur = this.storeState();
        if (!Object.keys(cur.characters).length) { this.restoreFrom(b, 'replace'); return; }
        this.settingsOpen = false;
        this.restoreOffer = { b, file, merge: ST.applyBackup(cur, b, 'merge'), replace: b.kind === 'all' ? ST.applyBackup(cur, b, 'replace') : null };
      },
      /** A newer save that IndexedDB gave up only after the page had opened (SAVER.late()): offered like a backup file
       * (straight in when the page opened with no characters). It is kept in IndexedDB under `<store>.late` as well. */
      offerLate(rec) {
        const b = ST.readBackup({ app: ST.APP, v: ST.VERSION, kind: 'all', savedAt: new Date(Number(rec.savedAt) || Date.now()).toISOString(),
          characters: rec.characters, trackers: rec.trackers, activeId: rec.activeId, prefs: rec.prefs, portraits: this.portraits });   // portraits are saved apart: keep this page's
        if (!b || b.error) return;
        if (this.tour && !this.tour.asked) this.endTour();      // not a first visit after all
        this.offerRestore(b, 'A newer save in this browser, read late');
      },
      storeState() { return { characters: this.savedCharacters(), trackers: this.trackers, activeId: this.activeId, prefs: this.prefs, portraits: this.portraits }; },
      /** Restores a backup: mode 'merge' (added to what is here) or 'replace'. What was here is kept for Undo restore. */
      async restoreFrom(b, mode) {
        this.restoreOffer = null;
        const was = this.storeState(), r = ST.applyBackup(was, b, mode);
        if (Object.keys(was.characters).length) {
          this.beforeRestore = JSON.stringify(was);
          if (KV) KV.put(BEFORE_RESTORE, this.beforeRestore).catch(() => {});
        }
        this.setStore(r.state);
        this.gmBase = {};        // a backup's turn state was never agreed with the GM Aid
        const n = r.added.length + r.updated.length;
        this.flash('Restored ' + n + ' character' + (n === 1 ? '' : 's') + (b.savedAt ? ' from a backup of ' + new Date(b.savedAt).toLocaleDateString() : '') + '.'
          + (r.removed.length ? ' Removed: ' + r.removed.join(', ') + '.' : '') + (b.skipped ? ' ' + b.skipped + ' could not be read.' : '') + (this.beforeRestore ? ' Settings, Saving has Undo restore.' : ''));
        this.keepStorage();
        await this.rebuildOld();   // built by an older version, or slim: built again from their files
      },
      /** The browser's characters, turn states, settings and portraits set at once (a restore, or its undo). */
      setStore(st) {
        const trackers = Object.assign({}, st.trackers), { characters, unbuilt } = ST.expandAll(st.characters, null);
        for (const [id, ch] of Object.entries(characters)) if (!trackers[id]) trackers[id] = this.newTracker(ch);
        this.characters = characters;
        this.unbuilt = unbuilt;   // the caller builds these (rebuildOld)
        this.trackers = trackers;
        this.prefs = upgradePrefs(st.prefs);
        this.activeId = st.characters[st.activeId] ? st.activeId : (Object.keys(st.characters)[0] || null);
        this.undoStack = [];
        this.log = [];
        this.savePortraits(st.portraits || {});
        this.save();
        if (this.activeId) this.tourLoaded();
      },
      undoRestore() {
        if (!this.beforeRestore || !confirm('Put back the characters and settings this browser had before the restore?')) return;
        try { this.setStore(JSON.parse(this.beforeRestore)); } catch (e) { this.flash('Could not undo the restore: ' + e.message); return; }
        this.beforeRestore = false;
        this.rebuildOld();
        this.flash('Back as it was before the restore.');
      },
      /** Ask the browser to keep this site's data when space runs low (Firefox asks the player). Done on an import. */
      keepStorage() {
        const s = navigator.storage;
        if (!s || !s.persist || this.storeInfo.persisted) return;
        s.persist().then((v) => { this.storeInfo.persisted = v; }, () => {});
      },
      /** Settings, Saving: how much is kept, and whether it is kept for good. */
      refreshStoreInfo() {
        const s = navigator.storage;
        this.storeInfo.kv = SAVER.state().kv;
        if (!s) return;
        if (s.estimate) s.estimate().then((e) => { this.storeInfo.usage = e.usage; }, () => {});
        if (s.persisted) s.persisted().then((v) => { this.storeInfo.persisted = v; }, () => {});
      },

      /* ---------- Consumables ---------- */
      /** What a consumable's card needs first (O.drawFirst), or null: { id, hands, cost, error }. */
      drawOf(c) { return c.o.item || (c.o.strike && c.o.strike.bomb) ? O.drawFirst(c.o, c.view, this.ctx, this.handsFree) : null; },
      /** How a card looks: its status, or 'draw' for an item that only has to be drawn. */
      lookOf(c) { const d = this.drawOf(c); return d && !d.error ? 'draw' : c.view.status; },
      /** Whether one button draws it and uses it. Not what waits for a trigger, or takes minutes: those are only drawn. */
      drawsAndUses(o) { return this.prefs.autoItemDraw && o.cost !== 'reaction' && o.cost !== null && !(o.cost === 'free' && o.trigger); },
      /** "2 left, in hand", "1 left, affixed to armor" on its card. */
      itemLine(o) {
        const i = this.gearView && this.gearView.items.find((x) => x.key === o.item.key);
        if (!i) return '';
        return i.n + ' left' + (o.item.affixed ? (i.usage ? ', ' + i.usage : '') : i.held ? ', in hand' : i.ground ? ', on the ground' : /^in:/.test(i.place) ? ', in your ' + (this.gearView.places.find((p) => p.key === i.place) || { label: 'bag' }).label : '');
      },
      /** The card's button when it isn't in hand: draws it, and uses it too with that on (Settings, Automation). */
      drawAndUse(c) {
        const d = this.drawOf(c), row = d && this.gearRows.find((r) => r.id === d.id);
        if (!row) return;
        if (d.error) { this.flash(d.error); return; }
        const both = this.drawsAndUses(c.o), plans = this.planOn;
        if (plans) {
          this.changeHands('draw', row, d.hands);
          if (both) this.act({ o: c.o, view: c.view });
          return;
        }
        this.startIfEnded(c.o);
        this.changeHands('draw', this.gearRowsNow.find((r) => r.id === d.id), d.hands, { now: true });
        if (both && this.heldNow.some((h) => h.id === d.id)) this.act(this.cardsNow.find((x) => x.o.id === c.o.id));
      },
      /** A used item on its log entry (e.item): how many are left, and whether this use has come off the count (itemBack changes that). */
      itemTaken(e) { return ((this.tracker && this.tracker.takenOff) || []).includes(e.item.use); },
      /** What the Strikes just made used up (O.shotsOf), on their log entries: the count, and what special ammunition does. */
      noteShots(before, weapons, entries, useId) {
        O.shotsOf(before, this.character, weapons, { countAmmo: !this.prefs.waveAmmo }).forEach((u, k) => {
          const e = entries[k];
          if (!u || !e) return;
          e.item = { key: u.key, name: u.name, use: useId + ':' + k };
          if (u.kind === 'special') this.shotLands(e, this.character.options.find((x) => x.item && x.item.key === u.key));
        });
      },
      /** Special ammunition shot: an entry of its own with its text, the save it asks for, and what it puts on the target. */
      shotLands(shot, o) {
        if (!o) return;
        const e = this.addLog({ title: o.name, sub: 'shot with ' + shot.strikeName + ' · if it hits', planKey: shot.planKey || null });
        e.outcome = { label: 'On a hit', cls: 'success', text: o.text, applied: [] };
        this.addPuts(e, o, shot.degree || undefined);
        if (o.item.shot) { const w = this.withDcNow(Object.assign({}, o, { ability: o.item.shot })), save = O.saveResults(w); if (save) this.putSave(e, w, undefined, save, true); }
      },
      /** What a Strike shoots, on its card: "Viper Arrow loaded", or how many arrows are left when they are counted. */
      ammoLine(o) {
        if (!o.strike || !(o.strike.ammo || o.strike.bomb) || !this.character.gear) return '';
        if (o.strike.bomb) { const i = this.gearView.items.find((x) => x.card === o.id); return i ? i.n + ' left' : ''; }
        const at = this.shown || this.tracker, s = O.loadedFor(at, this.character, o);
        if (s) return s.name + ' loaded';
        const u = this.prefs.waveAmmo ? null : O.shotsOf(at, this.character, [o], { countAmmo: true })[0];
        return u ? this.gearView.items.find((x) => x.key === u.key).n + ' ' + u.name.toLowerCase() + ' left' : '';
      },
      itemLeft(e) { const i = this.gearView && this.gearView.items.find((x) => x.key === e.item.key); return i ? i.n : null; },
      itemBack(e) {
        const n = this.itemLeft(e), back = this.itemTaken(e);
        if (n === null || (!back && !n)) return;
        const tr = O.setGearCount(this.tracker, this.character, e.item.key, n + (back ? 1 : -1)), uses = tr.takenOff || [];
        this.setTracker(Object.assign({}, tr, { takenOff: back ? uses.filter((u) => u !== e.item.use) : uses.concat(e.item.use) }));
      },
      /** What Settings, Automation has the app do with a card just used: roll its healing, put its listed effect on. */
      doForMe(e) {
        if (this.prefs.autoFx && e.effect && e.effect.key && !e.effect.allies && !e.effect.done && (!this.healTo || this.healTo.id === 'me')) this.putFromLog(e);
        if (this.prefs.autoHealRoll && e.outcome && e.outcome.heal && e.healed === undefined) this.rollHealing(e);
      },
      /** The healing just rolled, given out when that is on: to whoever is picked, or you when it is yours. */
      giveHealed(e) {
        if (!this.prefs.autoHealApply || e.healMany || e.healedMe || e.healSent || !(e.healed > 0)) return;
        if (this.healTo && (this.healTo.id !== 'me' || e.canHealMe)) this.healPicked(e.healed, e);
        else if (!this.healTo && e.healMine && e.canHealMe) this.healMe(e, e.healed);
      },
      /* ---------- This turn: the planned turn ---------- */
      /** Whether a card's action button plans the step: planning on, and not a reaction, which happens on someone
       * else's turn, nor an item that takes minutes. Free actions are planned like the rest. */
      plansIt(o) { return this.exploring ? this.prefs.planExplore && O.isActivity(o, this.character) : this.planOn && o.cost !== 'reaction' && !(o.item && o.cost === null); },
      /** A card's action button. step: the This turn step the card is a copy of (then it does it); else it plans the
       * step or, with planning off (or a reaction), does it. Doing it is always as the turn really stands. */
      act(card, actions, opts, step) {
        if (step || !this.plansIt(card.o)) {
          if (!this.exploring && this.tracker.turn.ended && !this.turn.state && card.o.cost !== 'reaction') { this.startIfEnded(card.o); card = this.cardsNow.find((x) => x.o.id === card.o.id) || card; }
        }
        const now = this.cardsNow.find((x) => x.o.id === card.o.id) || card;
        if (step && this.exploring) { this.setPatients(step.patients || []); this.clockShare = !!step.share; this.tellTime(card.o, step.min); }
        if (step) { this.use(now, actions !== undefined ? actions : step.actions, Object.assign({}, opts, { planKey: step.key, mode: step.mode })); return; }
        // Harm or Heal keeps whether it heals or harms on its step, so picking the other for the next one leaves it alone.
        if (this.plansIt(card.o)) { this.addStep(Object.assign({ id: card.o.id, actions }, this.exploring && this.healNow(card.o) && this.patients.length ? { patients: this.patients } : null, this.exploring && this.timeTold[card.o.id] !== undefined ? { min: this.timeTold[card.o.id] } : null, O.vitalKind(card.o) ? { mode: this.vitalMode(card.o) } : null), card.o.name); this.tellTime(card.o); return; }
        this.use(now, actions, opts);
      },
      stepDone(tr, key) { for (const f of ['plan', 'explorePlan']) if (tr[f]) tr[f] = tr[f].map((p) => (p.key === key ? Object.assign({}, p, { done: true }) : p)); },
      planWith(fn) { const tr = JSON.parse(JSON.stringify(this.tracker)); tr[this.planField] = fn(tr[this.planField] || []); this.setTracker(tr); },
      /** step: { id, actions? } for an option, { hand } for a change of what is held. */
      addStep(step, name) {
        const s = Object.assign({ key: 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) }, step);
        if (s.actions === undefined) delete s.actions;
        // A pet's step goes straight after its Command (or its last step after that), since its actions follow the Command.
        const o = s.id && this.optionOf(s.id), pet = o && o.pet;
        const mine = (p) => { const x = p.id && this.optionOf(p.id); return !!x && (x.pet === pet || O.commandOf(x, this.character) === pet); };
        this.planWith((p) => {
          let at = -1;
          if (pet) for (let i = p.length - 1; i >= 0; i--) if (mine(p[i])) { at = i; break; }
          return at < 0 || at === p.length - 1 ? p.concat(s) : p.slice(0, at + 1).concat(s, p.slice(at + 1));
        });
        this.flash(name + ' added to ' + (this.exploring ? 'This exploration' : this.nextUp ? 'Next turn' : 'This turn') + '.');
      },
      /** The chip's Strike: the one weapon in hand straight away, else the list of them to pick from. */
      quickStrike() {
        const list = this.quickMoves ? this.quickMoves.strikes : [];
        if (list.length === 1) this.act(list[0]); else this.quickPick = !this.quickPick;
      },
      /* ---------- The favorites strip under This turn ---------- */
      /** A chip: plans the card (or does it, as its card's button would); a spell cast with 1 to 3 actions asks how many. */
      favAct(c, n, ev) {
        if (this.drawOf(c)) { this.drawAndUse(c); return; }
        if (n === undefined && c.o.costs && c.o.costs.length > 1) {
          // the list opens over the chip clicked
          const strip = ev && ev.currentTarget.closest('.fav-strip');
          this.favPickLeft = strip ? Math.max(0, ev.currentTarget.getBoundingClientRect().left - strip.getBoundingClientRect().left) : 0;
          this.favPick = this.favPick === c.o.id ? null : c.o.id;
          return;
        }
        this.favPick = null;
        this.act(c, n !== undefined ? n : c.o.costs ? c.o.costs[0] : undefined);
      },
      favCost(o) { return o.costs && o.costs.length > 1 ? this.glyph(o.costs[0]) + '–' + this.glyph(o.costs[o.costs.length - 1]) : this.glyph(o.costs ? o.costs[0] : o.cost); },
      favTitle(c) {
        const v = c.view;
        return c.o.name + ': ' + (this.plansIt(c.o) ? 'add it to This ' + (this.exploring ? 'exploration' : 'turn') : 'use it now') + (v.status === 'blocked' ? '. Blocked: ' + v.reasons.join(' ') : v.status === 'check' ? '. Check: ' + v.checks.join(' ') : '');
      },
      scrollFavs(dir) { const el = this.$refs.favRow; if (el) el.scrollBy({ left: dir * Math.max(80, el.clientWidth * 0.7), behavior: 'smooth' }); },
      /** A mouse wheel over the strip scrolls it sideways. */
      favWheel(ev) {
        const el = this.$refs.favRow;
        if (!el || Math.abs(ev.deltaX) > Math.abs(ev.deltaY) || el.scrollWidth <= el.clientWidth) return;
        ev.preventDefault();
        el.scrollLeft += ev.deltaY;
      },
      favScrollCheck() {
        const el = this.$refs.favRow || null;
        const l = !!el && el.scrollLeft > 2, r = !!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
        if (l !== this.favScroll.l || r !== this.favScroll.r) this.favScroll = { l, r };
      },
      /** The strip's size is watched (as the bottom bar's is), so the arrows come and go as the window changes. */
      watchFavRow() {
        const el = this.$refs.favRow || null;
        if (el === this._favEl || typeof ResizeObserver === 'undefined') return;
        if (this._favRO) this._favRO.disconnect();
        this._favEl = el;
        if (!el) { this.favScrollCheck(); return; }
        this._favRO = new ResizeObserver(() => this.favScrollCheck());
        this._favRO.observe(el);
        this.favScrollCheck();
      },
      quickTitle(c, what) { return c ? (this.plansIt(c.o) ? 'Add ' + what + ' to This turn' : what + ' now') + (this.moveSpeed(c.o) ? ' (' + this.moveSpeed(c.o) + ')' : '') : ''; },
      /** Whether a Settings switch matters now: one that needs another on (needs), a portrait or spells. */
      optShown(o) {
        if (!o.needs) return true;
        if (o.needs === 'portrait') return !!this.portraitUrl;
        if (o.needs === 'spells') return !!(this.character && this.character.options.some((x) => x.spell));
        return !!this.prefs[o.needs];
      },
      /** A planned hand change, done from its step in the bar. */
      runHandStep(entry) {
        const row = this.gearRowsNow.find((r) => r.id === entry.hand.id);
        if (row) this.changeHands(entry.hand.what, row, entry.hand.hands, { now: true, planKey: entry.key });
      },
      moveStep(entry, to) { this.planWith((p) => O.movePlanned(p, entry.key, to)); },
      removeStep(entry) { this.planWith((p) => p.filter((x) => x.key !== entry.key)); },
      clearPlan(doneOnly) { this.planWith((p) => (doneOnly ? p.filter((x) => !x.done) : [])); },
      dragStart(entry, ev) {
        this.dragKey = entry.key;
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', entry.key); }
      },
      dropOn(i) {
        const key = this.dragKey;
        this.dragKey = null; this.dropAt = null;
        if (key) this.moveStep({ key }, i);
      },
      isOpen(id) { return !!this.open[id] !== !!this.prefs.showText; },
      resetPrefs() { this.prefs = Object.assign({}, DEFAULT_PREFS, { page: this.prefs.page, view: this.prefs.view, theme: this.prefs.theme, owlbearTokens: this.prefs.owlbearTokens, favorites: this.prefs.favorites, fxPins: this.prefs.fxPins, hiddenGear: this.prefs.hiddenGear, tourSeen: this.prefs.tourSeen }); },
      thirdWhy(o) { return O.thirdAction(o); },
      /* ---------- The Hands panel: right-click an item to take it off the list ---------- */
      hideGear(ev, g) {
        if (ev.shiftKey) return;
        ev.preventDefault();
        const all = Object.assign({}, this.prefs.hiddenGear || {});
        all[this.activeId] = ((all[this.activeId] || []).filter((id) => id !== g.id)).concat(g.id);
        this.prefs.hiddenGear = all;
        this.flash(g.name + ' hidden from the Hands panel' + (g.held !== null ? ' once it is out of your hands' : '') + ': "Show hidden" there brings it back.');
      },
      unhideGear() { const all = Object.assign({}, this.prefs.hiddenGear || {}); delete all[this.activeId]; this.prefs.hiddenGear = all; },
      defaultOf(key) { return DEFAULT_PREFS[key]; },
      /* ---------- The header and the turn bar, which stay on screen: their heights, as --top-h and --turn-h, so each thing
       * that sticks does so just under the one above, however many rows the header takes ---------- */
      watchBars() {
        const els = [this.$refs.head || null, this.$refs.turnbar || null];
        if (typeof ResizeObserver === 'undefined' || (this._barEls && els.every((el, i) => el === this._barEls[i]))) return;
        if (this._barRO) this._barRO.disconnect();
        this._barEls = els;
        // rounded down: a part of a pixel under the bar above, rather than a gap the page shows through
        const set = () => ['--top-h', '--turn-h'].forEach((name, i) =>
          document.documentElement.style.setProperty(name, (els[i] ? Math.floor(els[i].getBoundingClientRect().height) : 0) + 'px'));
        this._barRO = new ResizeObserver(set);
        els.forEach((el) => { if (el) this._barRO.observe(el); });
        set();
      },
      /* ---------- The bottom bar (Settings → Layout): its height, as --foot-h, so the page leaves room for it ---------- */
      watchFoot() {
        const el = this.$refs.foot || null;
        if (el === this._footEl || typeof ResizeObserver === 'undefined') return;
        if (this._footRO) this._footRO.disconnect();
        this._footEl = el;
        // at the top the bar is part of the page, so nothing needs room left for it
        const set = () => document.documentElement.style.setProperty('--foot-h', (el && !this.topOn ? el.offsetHeight : 0) + 'px');
        this._footSet = set;
        if (!el) { document.documentElement.style.setProperty('--foot-h', '0px'); return; }
        this._footRO = new ResizeObserver(set);
        this._footRO.observe(el);
        set();
      },
      /* ---------- The tutorial (tour.js has its steps) ---------- */
      /** Plays it: whole, or from a part of it ('start', 'turn', 'space'). byItself: on a first visit. */
      startTour(part, byItself) {
        const was = this.tour ? this.tour.was : { id: this.activeId, home: this.home, page: this.prefs.page, view: this.prefs.view };
        this.newLook = false;
        this.tour = { key: '', was, asked: !byItself };
        this.tourGo(T.first(this.tourCtx, part));
      },
      /** To a step: what it is about is opened, scrolled to and ringed. Nothing in it touches a character or its turn. */
      tourGo(key) {
        if (!key) { this.endTour(); return; }
        this.tour.key = key;
        const s = this.tourStep;
        if (!s) return;                       // (the watcher moves on)
        this.home = s.shows === 'home';
        this.charsOpen = s.shows === 'chars';
        this.settingsOpen = s.shows === 'settings';
        if (s.tab) this.settingsTab = s.tab;
        if (s.cards && this.character) { this.prefs.page = 'actions'; this.prefs.view = 'now'; this.search = ''; this.kindFilter = 'all'; }
        this.$nextTick(() => {
          if (!this.tour || this.tour.key !== key) return;
          this.scrollTour();
          this._tourGlide = performance.now() + 240;
          const main = this.$refs.tourBox && this.$refs.tourBox.querySelector('.tour-foot .gold');
          if (main) main.focus({ preventScroll: true });
          this.followTour();
        });
      },
      /** Scrolls the page to what the step points at. What is in the bars at the top is there anyway: the page goes to its top with them. */
      scrollTour() {
        const at = this.tourTarget();
        if (at) window.scrollBy({ top: at.closest('header.top, .turnbar') ? -window.scrollY : T.scrollBy(at.getBoundingClientRect(), this.barsHeight(), { w: window.innerWidth, h: window.innerHeight }), behavior: REDUCED && REDUCED.matches ? 'auto' : 'smooth' });
      },
      /** The header and the turn bar's height, where they stay on screen. */
      barsHeight() { return [this.$refs.head, this.$refs.turnbar].reduce((n, el) => n + (el && getComputedStyle(el).position === 'sticky' ? el.offsetHeight : 0), 0); },
      /** What the step points at: the first of its places that is on the page. */
      tourTarget() {
        for (const sel of (this.tourStep && this.tourStep.at) || []) {
          const el = document.querySelector(sel), r = el && el.getBoundingClientRect();
          if (r && r.width && r.height) return el;
        }
        return null;
      },
      /** Keeps the ring and the box in place while the page scrolls, or its columns and cards change size. */
      followTour() {
        cancelAnimationFrame(this._tour);
        if (!this.tour) return;
        this.placeTour();
        this._tour = requestAnimationFrame(() => this.followTour());
      },
      /* Straight onto the elements, not through Vue: this runs with every frame, and the page is large. */
      placeTour() {
        const ring = this.$refs.tourRing, box = this.$refs.tourBox, s = this.tourStep;
        if (!ring || !box || !s) return;
        const el = this.tourTarget(), at = el && el.getBoundingClientRect(), view = { w: document.documentElement.clientWidth, h: window.innerHeight };
        const r = T.ring(at, view), p = T.place(r, { w: box.offsetWidth, h: box.offsetHeight }, view, s.clear);
        const now = [r ? [r.left, r.top, r.right - r.left, r.bottom - r.top].map(Math.round) : null, Math.round(p.x), Math.round(p.y), s.key].join();
        if (now === this._tourAt && ring.style.opacity) return;
        this._tourAt = now;
        // They glide from step to step; put there at once the first time, and while the page scrolls, or the ring would trail behind it.
        ring.style.transition = box.style.transition = box.style.opacity && performance.now() < this._tourGlide ? '' : 'none';
        // with nothing to point at, a ring of no size: the page is only darkened
        Object.assign(ring.style, { left: (r ? r.left : view.w / 2) + 'px', top: (r ? r.top : view.h / 2) + 'px', width: (r ? r.right - r.left : 0) + 'px', height: (r ? r.bottom - r.top : 0) + 'px', opacity: r || !s.clear ? 1 : 0, borderColor: r ? '' : 'transparent' });
        Object.assign(box.style, { left: p.x + 'px', top: p.y + 'px', opacity: 1 });
      },
      /** A character arrived while the tutorial asked for one: on to the next step. */
      tourLoaded() { if (this.tour && this.tour.key === 'load') this.$nextTick(() => { if (this.tour && this.tour.key === 'load') this.tourGo(this.tourNext); }); },
      /** Done or skipped: the page as it was before, and it doesn't start by itself again. */
      endTour() {
        if (!this.tour) return;
        const was = this.tour.was;
        cancelAnimationFrame(this._tour);
        this.tour = null;
        this.charsOpen = false;
        this.settingsOpen = false;
        this.home = was.home && this.activeId === was.id;
        this.prefs.page = was.page;
        this.prefs.view = was.view;
        this.prefs.tourSeen = true;
      },
      /* ---------- The background portrait (Settings → Portrait): scaled down, kept in this browser, per character ---------- */
      async pickPortrait(ev) {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = '';
        if (!file || !this.activeId) return;
        if (!/^image\//.test(file.type)) { this.flash('That is not a picture.'); return; }
        let url;
        try { url = await shrinkPicture(file, PORTRAIT_MAX); }
        catch (e) { this.flash('Could not read that picture (' + e.message + ').'); return; }
        this.savePortraits(Object.assign({}, this.portraits, { [this.activeId]: url }));
      },
      removePortrait() {
        const next = Object.assign({}, this.portraits);
        delete next[this.activeId];
        this.savePortraits(next);
      },
      savePortraits(next) {
        const r = PORTRAIT_SAVER.save({ portraits: next });
        if (!r.ok) { this.flash('No room in this browser for that picture (' + ((r.error && r.error.name) || 'no room') + '): try a smaller one.'); return; }
        this.portraits = next;
      },
      /** A Settings page with a setting changed from its default (a dot beside it). */
      pageChanged(p) { return p.options.concat((p.extra || []).map((key) => ({ key }))).some((o) => this.prefs[o.key] !== DEFAULT_PREFS[o.key]); },
      /* ---------- Column dividers (as in the GM Aid): drag, arrow keys, double-click for the default ---------- */
      setWidth(key, px) {
        const [lo, hi] = WIDTHS[key];
        this.prefs[key] = Math.round(Math.max(lo, Math.min(hi, px)));
      },
      startResize(key, event) {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        const x0 = event.clientX, base = this.prefs[key], sign = key === 'sideW' ? 1 : -1;   // the rolls and Reactions columns grow leftwards
        const move = (e) => this.setWidth(key, base + sign * (e.clientX - x0));
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          document.body.classList.remove('resizing');
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        document.body.classList.add('resizing');
      },
      nudgeWidth(key, dir) { this.setWidth(key, this.prefs[key] + dir * 16 * (key === 'sideW' ? 1 : -1)); },
      resetWidth(key) { this.prefs[key] = DEFAULT_PREFS[key]; },
      /* The Reactions column's bottom edge: drag for its least height (This turn's row grows with it), arrow keys,
       * double-click for the default. */
      setReactH(px) { this.prefs.reactH = Math.round(Math.max(REACT_H[0], Math.min(REACT_H[1], px))); },
      startResizeH(event) {
        if (event.button !== undefined && event.button !== 0) return;
        event.preventDefault();
        const y0 = event.clientY, base = this.prefs.reactH;
        const move = (e) => this.setReactH(base + e.clientY - y0);
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
          document.body.classList.remove('resizing-h');
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        document.body.classList.add('resizing-h');
      },
      themeSwatch(t) {
        const [bg, panel, accent] = t.swatch;
        return { background: 'linear-gradient(135deg, ' + bg + ' 0 40%, ' + panel + ' 40% 68%, ' + accent + ' 68%)' };
      },

      /* ---------- A card's right-click menu: favorites, and dimming the ones not wanted this encounter ---------- */
      isDimmed(id) { return this.dimmed.has(id); },
      isFav(id) { return this.favSet.has(id); },
      /** A card's right-click (or long-press): its menu, where it was clicked. Shift+right-click keeps the browser's own. */
      cardMenuAt(ev, o) {
        if (ev.shiftKey) return;
        ev.preventDefault();
        const W = 230, H = 150;
        const x = Math.max(4, Math.min(ev.clientX, window.innerWidth - W - 8)), y = Math.max(4, Math.min(ev.clientY, window.innerHeight - H - 8));
        this.condPalette = null;
        this.cardMenu = { o, x, y };
      },
      toggleFav(o) {
        const all = Object.assign({}, this.prefs.favorites || {});
        const mine = (all[this.activeId] || []).slice();
        const i = mine.indexOf(o.id);
        if (i >= 0) mine.splice(i, 1); else mine.push(o.id);
        all[this.activeId] = mine;
        this.prefs.favorites = all;
        this.cardMenu = null;
      },
      toggleDim(o) {
        this.cardMenu = null;
        if (!this.tracker) return;
        this.setTracker(O.toggleDim(this.tracker, o.id));
        this.flash(this.dimmed.has(o.id) ? o.name + ' dimmed for this encounter (End encounter, or its menu, brings it back).' : o.name + ' is back.');
      },
      /** A line card opened to the whole card (or back to its line). */
      isExpanded(id) { return !!this.open['x:' + id]; },
      expand(id) { this.toggle('x:' + id); this.cardMenu = null; },
      /** The numbers on a line card: "+13 2d8+7s" for a Strike, "30 ft" for Stride, a spell's save, range, damage and
       * slots, a skill action's bonus and what it goes against. */
      cardSummary(c) {
        const o = c.o, v = c.view, bits = [];
        if (o.strike) {
          const sv = this.svOf(o, v);
          const dmg = sv && sv.damage.length ? sv.damage.map((d) => d.formula + (d.precision ? ' precision' : DMG_SHORT[d.type] || ' ' + d.type)).join(' + ') : '';
          const line = [v.roll ? this.signed(v.roll.bonus) : '', dmg].filter(Boolean).join(' ');
          if (line) bits.push(line);
        } else if (o.spell) {
          const b = this.saveBadge(o), d = this.spellDamage(o);
          if (v.roll) bits.push(this.signed(v.roll.bonus));
          if (b) bits.push(b.text);
          if (o.spell.range) bits.push(o.spell.range); else if (o.spell.area) bits.push(o.spell.area);
          if (d) bits.push(d);
          if (v.spell) bits.push(v.spell.left + '/' + v.spell.max);
        } else {
          const speed = this.moveSpeed(o), av = this.actView(c), a = O.skillAction(o);
          if (speed) bits.push(speed);
          if (o.item) bits.push(this.itemLine(o));
          if (o.ability) { const b = this.saveBadge(o); if (b) bits.push(b.text); bits.push(this.abilityRoll(o)); }
          if (av && av.strikes.length) bits.push(this.signed(av.strikes[0].bonus) + (av.strikes.length > 1 ? ' ×' + av.strikes.length : '') + ' ' + this.damageLine(av.strikes[0].damage) + (av.spell ? ' with ' + av.spell.o.name : ''));
          else if (v.roll) bits.push(this.signed(v.roll.bonus) + (v.roll.skill ? ' ' + this.cap(v.roll.skill) : ''));
          if (a) bits.push(a.vs === 'recall' ? 'vs the GM\'s DC' : 'vs ' + O.versusText(a).replace(/^the target's /, '').replace(/ DC$/, ''));
        }
        if (v.frequency && this.tracker && this.tracker.uses[o.id]) bits.push('used ' + this.tracker.uses[o.id] + '/' + v.frequency.limit);
        return bits.join(' · ');
      },
      /** One of your Speeds as it is now, with effects and encumbered counted (plain: without the condition); 0 for none. */
      speedNow(type, plain) {
        const s = ((this.character && this.character.sheet && this.character.sheet.speeds) || []).find((x) => x.type === type), v = s ? Number(s.value) || 0 : 0;
        const more = this.tracker ? O.speedBonus(this.character, this.shown).delta : 0;      // Triple Time, Laughing Shadow
        const enc = !plain && ((this.ctx && this.ctx.conditions) || []).some((c) => c.key === 'encumbered');
        return v ? Math.max(5, v + more - (enc ? 10 : 0)) : v;
      },
      /** How far a move action takes you, as the rules (actions.json) say, with this character's Speeds: "30 ft" for
       * Stride, "5 ft" for Step and Crawl, half your Speed for Sneak, a Climb or Swim at its own Speed or the check's
       * 5 or 10 feet (more at a land Speed of 40 or more); '' for anything else. Encumbered takes 10 feet off every Speed
       * (to no less than 5); immobilized, grabbed or restrained leave 0 ft (speedNote says why). plain: without them. */
      moveSpeed(o, plain) {
        if (o.pet) return o.speed ? o.speed + ' ft' : o.name === 'Step' ? '5 ft' : '';
        const conds = (!plain && this.ctx && this.ctx.conditions) || [], is = (k) => conds.some((c) => c.key === k);
        const sp = (type) => this.speedNow(type, plain);
        const land = sp('land'), ft = (n) => (n ? n + ' ft' : ''), more = land >= 40 ? Math.floor((land - 20) / 20) * 5 : 0;
        const name = o.name.toLowerCase();
        if (MOVE_NAMES.has(name) && (is('immobilized') || is('grabbed') || is('restrained'))) return '0 ft';
        switch (name) {
          case 'step': case 'crawl': return '5 ft';
          case 'stride': case 'tumble through': case 'balance': return ft(land);
          case 'sneak': return ft(land && Math.max(5, Math.floor(land / 10) * 5));
          case 'leap': return land >= 30 ? '15 ft (or 3 ft up)' : land >= 15 ? '10 ft (or 3 ft up)' : '3 ft up';
          case 'high jump': return '5 ft up';
          case 'long jump': return land ? 'up to ' + land + ' ft' : '';
          case 'climb': return sp('climb') ? ft(sp('climb')) : ft(5 + more);
          case 'swim': return sp('swim') ? ft(sp('swim')) : ft(10 + more);
          case 'fly': case 'maneuver in flight': return ft(sp('fly'));
          case 'burrow': return ft(sp('burrow'));
          default: return '';
        }
      },
      /** Whether a condition cuts a move's distance (Step, say, stays 5 ft while encumbered). */
      distCut(o) { return !!this.speedNote && this.moveSpeed(o) !== this.moveSpeed(o, true); },
      /** The count of hidden cards beside a section's name: what hides them, and that a click shows them. */
      hiddenTip(s) {
        const w = s.why || {}, bits = [];
        if (w.blocked) bits.push(w.blocked + ' you can\'t use now');
        if (w.untrained) bits.push(w.untrained + ' untrained');
        if (w.niche) bits.push(w.niche + ' niche');
        return (bits.join(', ') || s.hidden + ' hidden') + '. Click to ' + (s.reveal ? 'hide them again.' : 'show them.');
      },
      /** A line card's tooltip: why it is blocked or what to check, else how to open it. */
      lineTip(c) {
        const why = c.view.reasons.concat(c.view.checks);
        if (c.view.unlockedBy) why.push(c.view.unlockedBy);
        return (why.length ? why.join(' ') + ' ' : '') + 'Click the name for the whole card; right-click for its menu.';
      },
      undimAll() { const tr = JSON.parse(JSON.stringify(this.tracker)); tr.dimmed = []; this.setTracker(tr); },

      /* ---------- The turn ---------- */
      /* ---------- Strike activities ---------- */
      /** A card's activity Strikes: its This turn step's own, or the grid's. */
      actView(c) { return (c.view && c.view.act) || this.activityViews[c.o.id] || null; },
      /** A weapon picked for Strike i on an activity's card (all of them, unless it is one with each weapon). */
      setActWeapon(c, i, id) {
        const v = this.actView(c);
        const ws = v.strikes.map((s) => s.weapon.id);
        if (v.activity.eachWeapon || v.activity.seq) ws[i] = id; else ws.fill(id);
        this.activityPick = Object.assign({}, this.activityPick, { [c.o.id]: Object.assign({}, this.activityPick[c.o.id], { weapons: ws }) });
      },
      /** The spell picked for a Spellstrike, and the slot to cast it in. */
      setActSpell(c, id, rank) { this.activityPick = Object.assign({}, this.activityPick, { [c.o.id]: Object.assign({}, this.activityPick[c.o.id], { spell: id, spellRank: Number(rank) || undefined }) }); },
      /** "Shocking Grasp · rank 1, 2/3" in its list. */
      carriedText(s) { return s.o.name + (s.cantrip ? ' · cantrip' : s.kind === 'focus' ? ' · focus' : ' · rank ' + s.rank) + (s.left !== null && s.left <= 0 ? ' (none left)' : ''); },
      setActTargets(o, n) {
        this.activityPick = Object.assign({}, this.activityPick, { [o.id]: Object.assign({}, this.activityPick[o.id], { targets: Math.max(1, Math.min(12, parseInt(n, 10) || 1)) }) });
      },
      damageLine(damage) { return (damage || []).map((d) => d.formula + ' ' + (d.precision ? 'precision' : (d.persistent && d.type !== 'bleed' ? 'persistent ' : '') + d.type)).join(' + '); },
      /** An activity made: its actions and attacks spent, then each Strike rolled in the log with its own damage, and
       * what the activity adds on a hit, a critical hit or a failure. */
      useActivity(card, av, actions, opts, pre) {
        const o = this.nowOf(card.o), a = av.activity, ch = this.character, n = av.strikes.length, useId = Date.now() + Math.random(), before = this.tracker, made = [];
        let tr = O.use(this.tracker, o, actions, { character: ch, keepSlots: !this.prefs.autoSlots, attacks: av.mapAdd, weapons: av.strikes.map((s) => s.weapon), spell: O.spellOf(av), thrallPick: { thralls: 0, spark: (this.activityPick[o.id] || {}).spark }, keepItems: !this.prefs.autoItemCount, keepStance: !this.prefs.autoStance, countAmmo: !this.prefs.waveAmmo, useId });
        const sp = av.spell, tu = O.thrallUse(o, ch, this.tracker, this.activityPick[o.id]);
        if (opts && opts.planKey) this.stepDone(tr, opts.planKey);
        const counts = av.mapAdd;
        const main = this.addLog({ title: o.name, sub: this.glyph(o.cost) + ' used' + (o.spell && card.view.spell ? (card.view.spell.left > 0 ? ' · 1 Focus Point' : ' · nothing left to spend') : '') + ' · ' + n + ' Strike' + (n === 1 ? '' : 's') + ' · counts as ' + counts + ' attack' + (counts === 1 ? '' : 's') + (av.lowered ? ' (' + av.lowered + ')' : '') + this.carriedCost(sp) + (a.samePenalty && n > 1 ? ', all at the same penalty' : '') });
        this.addPuts(main, o, null, 'main');
        this.addBuffs(main, o, null, null);
        if (!o.fx) this.addFx(main, o);
        const chosen = O.choiceOf(o, this.activityPick[o.id]), temp = O.tempOf(o, ch);
        if (chosen) main.sub += ' · ' + chosen.item.label;
        main.sub += this.sparkLine(before, tr);
        if (temp) main.riders = [{ rider: true, title: 'Temporary HP', text: temp + ', for you' + (/\ballies\b/i.test(o.text) ? ' and, on a hit, your allies.' : '.'), n: 0, temp }];
        av.strikes.forEach((s, k) => {
          const e = this.rollCheck(o.name + ': ' + s.weapon.name + (n > 1 ? ' (' + (s.i + 1) + ')' : ''), { bonus: s.bonus, mods: s.mods, skill: null }, s.weapon, false, null, a.rollTwice, pre && pre[k]);
          if (tu && tu.drain && tu.kill) e.drains = tu.kill;      // destroyed on a hit: when its damage is rolled
          if (sp) e.carried = { id: sp.o.id, attack: sp.attack, rank: sp.cantrip ? undefined : sp.rank };
          Object.assign(e, { damage: s.damage, damageWhy: O.modLine(s.damageMods), addTraits: s.addTraits, attack: true, activityId: o.id, strikeName: s.weapon.name, planKey: (opts && opts.planKey) || null });
          made.push(e);
          e.lastStrike = k === n - 1;
          this.addPuts(e, o, e.degree, 'result', e.lastStrike);
          if (o.fx) this.addFx(e, o, undefined, e.degree);
          if (e.degree) this.attackResult(e, s.weapon, e.degree);
          tr = O.afterStrike(tr, ch, s.weapon, this.loadoutNow, e.degree ? ['success', 'criticalSuccess'].includes(e.degree) : null);
          // A spell with a save: the target rolls it whatever the Strike does, so it has an entry of its own, tied to the Strike's.
          if (sp && !sp.attack) this.castInStrike(e, sp, o);
        });
        this.setTracker(tr);
        this.noteShots(before, av.strikes.map((s) => s.weapon), made, useId);
        if (o.item && made[0] && !made[0].item) made[0].item = { key: o.item.key, name: o.name, use: useId };      // a fear gem's Strike
        // The save it asks for beside its Strike: Thunderous Strike's of everyone near, Stunning Finisher's of the target it hit.
        const save = (a.conflux || o.ability) && O.saveResults(this.withDcNow(o));
        if (save) this.putSave(this.addLog({ title: o.name + (save.none ? ': its damage' : ': the save'), sub: a.conflux ? 'each creature in its area' : 'if the Strike hit', planKey: (opts && opts.planKey) || null }), o, undefined, save);
      },
      /** " · Shocking Grasp, rank 1 slot": what a Spellstrike cast. */
      carriedCost(sp) { return !sp ? '' : ' · ' + sp.o.name + ', ' + (sp.cantrip ? 'a cantrip' : sp.left !== null && sp.left <= 0 ? 'nothing left to spend' : sp.kind === 'focus' ? '1 Focus Point' : sp.kind === 'slots' ? 'rank ' + sp.rank + ' slot' : 'cast for the day'); },
      /** A save spell in a Spellstrike: its log entry, with the target's save and its damage to roll. */
      castInStrike(strike, sp, by) {
        const rank = sp.cantrip ? undefined : sp.rank, only = sp.o.spell.area ? (O.hasFeat(this.character, 'Expansive Spellstrike') ? ' · its area must include the target' : ' · only the Strike\'s target, not its area') : '';
        const save = O.saveResults(this.withDcNow(sp.o), rank);
        if (!save) return;
        const e = this.addLog({ title: by.name + ': ' + sp.o.name, sub: 'cast in the Strike' + only, withStrike: strike.id, planKey: strike.planKey });
        this.putSave(e, sp.o, rank, save, true);
        if (this.hlOn && this.hl && e.rollable) this.hl.cast = e.id;
      },
      /** The Strike a save spell went with critically failed, so the spell did nothing. */
      spellDisrupted(e) { const s = e.withStrike && this.log.find((x) => x.id === e.withStrike); return !!(s && s.outcome && s.outcome.cls === 'critical-failure'); },
      /** The Strike's damage a save spell's goes with, rolled and not sent yet: its log entry, or null. */
      strikeDamageOf(e) { return (e.withStrike && this.log.find((x) => x.damage === true && x.src === e.withStrike && !x.sentTo && !x.appliedTo)) || null; },
      strikeShare(e) { const d = this.strikeDamageOf(e); return d ? d.total : 0; },
      /** A save spell's damage to the GM Aid. A Spellstrike's goes with its Strike's, in one: they count once against a resistance or weakness. */
      sendSave(e) {
        const t = this.targets.find((x) => x.id === e.targetRoll.id), n = this.saveRowFor(e).after.total, d = this.strikeDamageOf(e);
        this.sendDamage(t, n + (d ? d.total : 0), e, this.savePartsFor(e).concat(d ? d.parts : []));
        if (d && e.sentTo) Object.assign(d, { sentTo: e.sentTo, sendNote: 'sent with the spell\'s damage' });
      },

      /** opts.fixed: a result taken instead of rolling (Assurance). opts.planKey: the This turn step it does.
       * The d20s are rolled first (by Dice+ in Owlbear when it is on), then the card is used with them. */
      use(card, actions, opts) {
        const o = card.o;
        if (o.id === 'core:refocus') { this.refocus(opts); return; }
        // A second Command, or one after a mature companion acted on its own: against the rules, so asked first.
        const cmd = O.commandOf(o, this.character), cs = cmd && O.petStatus(this.character, this.tracker.turn, cmd);
        if (cs && (cs.commands || cs.matureUsed) && !confirm(cs.matureUsed
          ? cs.name + ' already used its one action on its own this round, so it can\'t be commanded. Command it anyway?'
          : cs.name + ' has already been commanded this turn, and a minion acts once per turn. Command it again anyway?')) return;
        // Its minutes would end a long effect: asked before anything is rolled or spent.
        const min = this.prefs.autoActivityTime && !(opts && opts.timed) ? this.timeOf(o) : 0;
        if (min && this.askTime(O.fitTime(this.tracker, min, this.clockShare).add, o.name, (keep) => this.use(this.cardsNow.find((x) => x.o.id === o.id) || card, actions, Object.assign({}, opts, { timed: { keep } })))) return;
        // A Strike activity rolls its Strikes, as the turn really stands, with the weapons picked on the card.
        const av = O.activityStrikes(o, this.character, this.tracker, this.activityPick[o.id]);
        if (av && av.strikes.length) {
          const n = av.strikes.length;
          const checks = av.strikes.map((s) => ({ label: o.name + ': ' + s.weapon.name + (n > 1 ? ' ' + (s.i + 1) : ''), bonus: s.bonus, twice: av.activity.rollTwice }));
          this.strikeD20s(av.strikes[0].weapon, checks, (pre) => this.useActivity(card, av, actions, opts, pre), { ok: o.cost === 'reaction', hl: true });
          return;
        }
        const view = card.view.roll, fixed = opts && opts.fixed;
        // Devise a Stratagem: its d20 is rolled now, and kept for the Strike.
        if (O.isDevise(o) && this.prefs.autoStratagem) {
          this.withD20s([{ label: o.name, bonus: 0 }], (pre) => {
            const n = (pre && pre[0] && pre[0].dice[0]) || Dice.d20();
            this.useNow(card, view, actions, opts, null);
            const t = this.target;
            this.writeTracker(O.setStratagem(this.tracker, n, t && !t.dead ? t.id : ''));
            if (this.log[0]) this.log[0].sub += ' · d20 ' + n + ', for your next Strike' + (t && !t.dead ? ' against ' + t.name : '');
          }, { hl: false });
          return;
        }
        const times = (view && O.isSpellAttack(o) && (O.pickedCard(o, this.activityPick[o.id], actions).times)) || 1;      // an attack against each of up to three targets (Magnetic Pinions)
        this.strikeD20s(o, view && !fixed ? Array.from({ length: times }, () => ({ label: this.checkLabel(o, view), bonus: view.bonus })) : [], (pre) => this.useNow(card, view, actions, opts, pre && pre[0], times, pre), { ok: o.cost === 'reaction', hl: true });
      },
      /** A card as it works when used: what comes at a later moment (a stance's, an aura's) waits for its own button. */
      nowOf(o) { return o.later ? Object.assign({}, o, { ability: null, variants: null, cast: null, sure: null, put: null, gives: null, temp: null, regain: null }) : o; },
      useNow(card, view, actions, opts, pre, times, pres) {
        const timed = this.timeOf(card.o), who = this.healNow(card.o) ? this.patientRows(card.o).filter((p) => p.on).map((p) => ({ key: p.key, name: p.name })) : [];
        const o = this.nowOf(card.o), useId = o.item || o.strike ? Date.now() + Math.random() : null;
        let roll = null;
        if (view) roll = this.rollCheck(o.name, view, o, false, opts && opts.fixed, false, pre);
        const castRank = this.castRank[o.id], crash = O.crashUse(o, this.character, this.tracker.spells, this.activityPick[o.id]), rolled = crash ? crash.o : O.pickedCard(o, this.activityPick[o.id], actions);
        let tr = O.use(this.tracker, o, actions, { character: this.character, keepSlots: !this.prefs.autoSlots, keepItems: !this.prefs.autoItemCount, keepStance: !this.prefs.autoStance, countAmmo: !this.prefs.waveAmmo, useId, castRank, skillPick: this.skillPick, fixed: opts && opts.fixed, free: opts && opts.free, thrallPick: this.activityPick[o.id], spell: O.crashSpell(crash) });
        const before = this.tracker, tu = O.thrallUse(o, this.character, before, this.activityPick[o.id], castRank);
        if (o.strike) {
          // The damage as it was for this attack goes with the log entry, so Damage there still has a Finisher's dice after
          // the switch goes off. Extras that last until a hit go only when the DC says it hit.
          if (roll) Object.assign(roll, { damage: this.strikeViewsNow[o.id].damage, damageWhy: O.modLine(this.strikeViewsNow[o.id].mods || []), strikeName: o.name, attack: true });
          tr = O.afterStrike(tr, this.character, o, this.loadoutNow, roll && roll.degree ? ['success', 'criticalSuccess'].includes(roll.degree) : null);
        }
        // A spell attack: the damage at the rank it was cast, for the log's buttons.
        if (roll && O.isSpellAttack(o)) Object.assign(roll, Object.assign({ spellId: o.id, attack: true }, this.spellDamageNow(rolled, castRank)));
        if (roll && roll.attack && roll.degree) this.attackResult(roll, o, roll.degree);
        for (let i = 1; roll && i < (times || 1); i++) {
          const e = this.rollCheck(o.name + ' (' + (i + 1) + ')', view, o, false, false, false, pres && pres[i]);
          Object.assign(e, { spellId: o.id, attack: true, planKey: (opts && opts.planKey) || null }, this.spellDamageNow(rolled, castRank));
          if (e.degree) this.attackResult(e, o, e.degree);
        }
        if (roll && opts && opts.planKey) roll.planKey = opts.planKey;   // its This turn step shows the result once done
        if (roll && !o.strike) this.addPuts(roll, rolled, roll.degree);
        if (roll && this.hasResult(o)) roll.cardId = o.id;
        if (roll) this.addBuffs(roll, rolled, castRank, null);
        if (roll && rolled.variant) roll.sub += ' · ' + rolled.variant.label;
        if (roll && O.channelled(o, before.turn, o.costs ? actions || 1 : undefined)) roll.sub += ' · free with Channel Elements';
        if (roll && rolled.gives) roll.riders = (roll.riders || []).concat(this.giveRows(rolled, castRank));
        // A skill action: what the result does, and on the player what it does to them.
        const act = O.skillAction(o);
        if (act && roll) {
          roll.skillAction = act.id;
          if (roll.degree) tr = this.resolve(roll, act, roll.degree, tr);
        }
        if (opts && opts.planKey) this.stepDone(tr, opts.planKey);
        const took = this.takeTime(tr, o.name, timed, opts && opts.timed && opts.timed.keep);
        tr = took.tr;
        this.tellTime(o);      // the next time is the GM's to say again
        if (who.length && this.prefs.autoTreated) tr = O.treat(tr, o, this.character, who, took.start);
        if (roll) Object.assign(roll, took.entry, who.length ? { treat: { id: o.id, who, start: took.start, due: !this.prefs.autoTreated }, healMany: who.length > 1 } : null);
        this.setTracker(tr);
        if (roll && rolled.variant && rolled.note) roll.note = this.noteText(o);
        if (roll && o.strike) this.noteShots(before, [o], [roll], useId);
        if (roll && roll.cardId && roll.degree) this.cardResult(roll, roll.degree);
        if (roll && o.perform) { roll.perform = o.id; if (roll.degree) this.performResult(roll, roll.degree); }
        const s = card.view.spell;
        const amped = rolled.variant && rolled.variant.amp;
        const spent = amped ? (this.prefs.autoSlots ? ' · 1 Focus Point' : ' · mark its Focus Point in the Spells panel') : !s ? '' : before.turn.freeCast && !this.tracker.turn.freeCast && o.spell ? ' · from your bonded item, no slot' : !this.prefs.autoSlots && s.left > 0 ? ' · mark what it spends in the Spells panel' : s.kind === 'wand' && s.left <= 0 && card.view.status !== 'blocked' ? ' · overcharged: roll its flat check in the Spells tab' : s.left <= 0 ? ' · nothing left to spend' : s.kind === 'slots' ? ' · rank ' + s.rank + ' slot' : s.kind === 'focus' ? ' · 1 Focus Point' : s.kind === 'staff' ? ' · ' + s.cost + ' charge' + (s.cost === 1 ? '' : 's') + (s.slot ? ' and a rank ' + s.rank + ' slot' : '') : ' · cast for the day';
        if (!roll) {
          const e = this.addLog({ title: o.name + (castRank ? ' (rank ' + castRank + ')' : ''), sub: this.glyph(actions || o.cost) + ' used' + spent, planKey: (opts && opts.planKey) || null });
          Object.assign(e, took.entry);
          if (timed) e.sub = spent.replace(/^ · /, '') || undefined;
          // A save spell: what each of the target's results does, and its damage to roll once for every target.
          // Harm and Heal: healing one creature has no save, only the healing to roll; in an area the one roll does both.
          const vital = O.vitalCast(o, this.character, { mode: this.vitalMode(o, opts), actions, castRank });
          if (vital) {
            e.canHealMe = vital.self;
            if (vital.both) e.alsoHeals = this.cap(vital.heals) + ' creatures in the ' + vital.where + ' regain the amount rolled, with no save.';
            else if (vital.heal) e.outcome = { label: 'Healing', cls: 'success', text: 'One willing creature (' + vital.heals + '), ' + (vital.where === 'touch' ? 'by touch' : 'within ' + vital.where) + ', regains ' + vital.heal + ' HP.', applied: [], heal: { formula: vital.heal } };
          }
          // What your feats add to it (Sap Life, Communal Healing): each its own healing to give, one click.
          const adds = O.riders(this.character, vital);
          if (adds.length) e.riders = adds.map((r) => ({ rider: true, title: r.name, text: r.text, n: r.n, canHealMe: r.me, others: r.others }));
          // The other healing spells, and abilities that heal: the same healing to roll.
          const mends = vital ? null : O.healSpell(rolled, this.character, { actions, castRank }) || O.abilityHeal(rolled);
          if (tu && tu.heal) {
            Object.assign(e, { canHealMe: true, healed: tu.heal, outcome: { label: 'Healing', cls: 'success', text: 'You regain ' + tu.heal + ' HP.' + (tu.kill >= 3 ? ' You can also lower your clumsy, enfeebled, frightened, sickened or stupefied by 1.' : ''), applied: [], heal: { formula: String(tu.heal) } } });
          }
          if (tu && tu.command) e.freeStrike = true;
          const temp = O.tempOf(o, this.character, castRank);
          if (temp) e.riders = (e.riders || []).concat({ rider: true, title: 'Temporary HP', text: temp + ', on ' + (o.cost === 'reaction' || !/\b(?:ally|allies|target|creature)\b/i.test(o.text || '') ? 'you.' : 'you or an ally.'), n: 0, temp });
          const fast = O.fastOf(o, this.character, castRank), regain = O.regainOf(o, this.character, this.tracker);
          if (fast) e.riders = e.riders.concat({ rider: true, title: 'Fast healing', text: fast + ' HP at the start of the target\'s turn, for up to 4 rounds while you Sustain it.', n: fast, canHealMe: true, others: true });
          if (regain) e.riders = (e.riders || []).concat({ rider: true, title: o.name, text: 'You regain ' + regain + ' HP.', n: regain, canHealMe: true, others: false });
          else if (o.regain) e.sub += ' · no spell cast from a slot this turn';
          if (crash && crash.spell) e.sub += ' · ' + crash.spell.o.name + ', rank ' + crash.spell.rank + ', spent';
          if (o.item && !o.item.ammo) e.item = { key: o.item.key, name: o.name, use: useId };
          if (o.item && o.item.ammo) e.sub += ' · goes with your next shot, before your turn ends';
          this.addPuts(e, rolled, null);
          this.addBuffs(e, rolled, castRank, null);
          if (rolled.variant) e.sub += ' · ' + rolled.variant.label;
          if (o.recharge) { e.recharge = { id: o.id, dice: o.recharge, done: '' }; if (this.prefs.autoRecharge) this.startRecharge(e); }
          if (o.ikonOf !== undefined) e.sub += this.sparkLine(before, tr);
          if (rolled.variant && rolled.note) e.note = this.noteText(o);
          if (o.guard) e.sub += ' · ' + O.guardText(o, this.character, before);
          if (rolled.gives) e.riders = (e.riders || []).concat(this.giveRows(rolled, castRank));
          // Taking the stance: its damage and resistance, and what your study gives with it.
          if (this.tracker.states.cascade && O.cascadeTypes(o, before)) {
            e.sub += ' · ' + (this.tracker.cascadeType || 'force') + ' damage, resistance ' + O.cascadeResists(this.character, this.tracker) + ' to spells';
            e.riders = (e.riders || []).concat(this.gainRows(O.turnRows(this.character, this.tracker, true)));
          }
          const enc = O.encoreFor(o, before.turn.encore), harmonized = O.isComposition(o) && !!before.turn.harmonize;
          if (enc) e.sub += enc.rounds ? ' · lasts ' + enc.rounds + ' rounds' : ' · +' + enc.bonus;
          if (o.tap) Object.assign(e, { tap: o.tap, canHealMe: true });
          if (mends) {
            Object.assign(e, { canHealMe: mends.self, healMany: mends.many, healMine: mends.only || !!o.item });
            e.outcome = { label: 'Healing', cls: 'success', text: (mends.only ? 'You regain ' : o.item ? 'Whoever it is used on regains ' : mends.many ? 'Each target regains ' : 'The target regains ') + mends.heal + ' HP.', applied: [], heal: { formula: mends.heal } };
          }
          if (this.hlOn && (e.outcome && e.outcome.heal || e.alsoHeals)) this.hl = { key: ++hlSeq, checks: [], damage: null, cast: e.id };
          const save = vital && vital.heal && !vital.both ? null : O.saveResults(this.withDcNow(rolled), castRank);
          if (save) this.putSave(e, rolled, castRank, save, !!(vital && vital.both));
          // An effect the card gives: a button on its log entry puts it on you.
          this.addFx(e, o, castRank, null, enc, harmonized);
          this.noteThralls(e, before);
          this.doForMe(e);
        } else {
          if (spent) roll.sub += spent;
          this.noteThralls(roll, before);
        }
      },
      /** A save spell's save and damage on its log entry (an ability's too): what each result does, and the damage to roll once for every target. */
      putSave(e, o, castRank, save, plain) {
        // plain, with no damage bonus: Harm and Heal in an area (the one roll heals as well), a Spellstrike's spell (the Strike has it)
        const { damage, damageWhy } = plain ? { damage: O.damageWith(O.spellEntries(o, castRank), O.damageStat(o), {}, O.spellPower(o, this.character, null, castRank)).damage, damageWhy: '' } : this.spellDamageNow(o, castRank);
        if (o.results) e.lines = o.results;      // the version used can have results of its own
        if (save.none && this.target && !this.target.dead) e.targetRoll = { id: this.target.id, name: this.target.name, degree: 'failure', told: true, sure: true };
        Object.assign(e, { spellId: o.id, castRank, save, damage, damageWhy, rollable: damage.some((d) => !d.persistent), targetId: this.target ? this.target.id : null, offTurnOk: o.cost === 'reaction' });
        // only persistent damage: nothing to roll now, so each result shows what it leaves straight away
        if (damage.length && !e.rollable) save.results.forEach((r) => { r.after = O.damageAfterSave({ total: 0, persistent: damage.map((d) => ({ formula: d.formula, type: d.type })) }, r, save.onSuccess); });
      },
      /** A spell's damage at the rank cast with what conditions and effects add, and what those are. */
      spellDamageNow(o, castRank) {
        const r = O.spellDamage(o, this.character, this.tracker, castRank);
        return { damage: r.damage, damageWhy: O.modLine(r.mods) };
      },
      /** The card with the DC of its save as it is now. */
      withDcNow(o) {
        const d = O.saveDc(o, this.character, this.tracker), of = o.ability ? 'ability' : 'spell';
        return d && (o.ability || d.delta) ? Object.assign({}, o, { [of]: Object.assign({}, o[of], { dc: d.value }) }) : o;
      },
      /** What changes a card's roll (or its first Strike's), in words for its button's tooltip: '' when nothing does. */
      whyRoll(c) {
        const av = this.actView(c), r = c.view.roll || (av && av.strikes[0]), line = r ? O.modLine(r.mods) : '';
        return line ? '\n' + this.signed(r.bonus) + ': ' + line : '';
      },
      /** 1 when conditions and effects raise a card's roll, -1 when they lower it (the multiple attack penalty aside). */
      rollTone(c) {
        const av = this.actView(c), r = c.view.roll || (av && av.strikes[0]);
        return r ? Math.sign(r.mods.reduce((n, m) => n + (m.applied && !/^Multiple attack/i.test(m.label) ? m.value : 0), 0)) : 0;
      },
      damageWhy(o, view) { const v = o.strike && this.svOf(o, view); return v ? O.modLine(v.mods || []) : ''; },

      /* ---------- Effects ---------- */
      fxLeft(e, short) { return EF.leftText(e, short); },
      modText(m) { return EF.modText(m); },
      fxStateText(s) { return { on: 'Counts', part: 'Counts in part', off: 'Doesn\'t count', switch: 'Switched off' }[s]; },
      offerText(f) { return this.signed(f.value) + ' ' + f.label + (f.when ? ' (' + f.when + ')' : ''); },
      offerTip(f) {
        return (f.on ? 'On: ' : 'Off: ') + this.signed(f.value) + ' ' + f.type + (f.when ? ', ' + f.when : '') + '. ' + (f.once ? 'Switch it on to use it on your next roll it fits; that roll uses it up.' : 'Switch it on when it applies; it goes off after the roll, and the effect stays.')
          + (f.on && !f.gain ? ' It changes nothing here (something else gives as much), so this roll won\'t use it up.' : '');
      },
      toggleFx(id) { this.setTracker(O.toggleEffect(this.tracker, id)); },
      removeFx(e) { this.setTracker(O.removeEffect(this.tracker, e.id)); this.fxOpen = ''; this.flash(e.label + ' removed. Undo brings it back.'); },
      openFxAdd(form) {
        this.fxAdd = { search: '', all: false, allies: !!(this.fxAdd && this.fxAdd.allies), form: form ? Object.assign(this.blankFx(), form) : null };
        this.$nextTick(() => { const el = document.querySelector(form ? '.fx-box .fx-name' : '.fx-box .fx-search'); if (el) el.focus(); });
      },
      blankFx() { return { label: '', source: '', mods: [this.blankMod()], unit: 'm', count: 1, once: false, error: '' }; },
      blankMod() { return { type: 'status', value: 1, targets: [], when: '' }; },
      fxVersionText(v) { return EF.versionMods(v, (feat) => O.hasFeat(this.character, feat)).map(EF.modText).join('; '); },
      isFxPinned(key) { return (this.prefs.fxPins || []).includes(key); },
      toggleFxPin(key) { const pins = this.prefs.fxPins || []; this.prefs.fxPins = pins.includes(key) ? pins.filter((k) => k !== key) : pins.concat(key); },
      /** Puts a listed effect on: at is its version (rank or grade). */
      addListedFx(entry, at, source, x) { this.putFx(O.encored(EF.fromList(entry, at, { source, inTurn: O.isMyTurn(this.tracker), has: (feat) => O.hasFeat(this.character, feat) }), x)); },
      putFx(effect) {
        if (this.fxAdd && this.fxAdd.allies) { const entry = EF.LIST.find((x) => x.key === effect.key); this.fxAdd = null; this.openGive({ kind: 'effect', effect, title: effect.label, many: !!(entry && entry.many) }); return; }
        const had = (this.tracker.effects || []).some((e) => (effect.key ? e.key === effect.key : e.label === effect.label));
        this.setTracker(O.addEffect(this.tracker, effect));
        this.fxAdd = null;
        this.flash(effect.label + (had ? ' started over.' : ' is on you, ' + EF.leftText(effect) + '.'));
      },
      addCustomFx() {
        const f = this.fxAdd.form, counted = EF.LASTS.find((x) => x.key === f.unit && x.count);
        const count = Math.trunc(Number(f.count));
        if (counted && !(count >= 1)) { f.error = 'Give the duration a number of 1 or more.'; return; }
        const made = EF.make(Object.assign({}, f, { lasts: counted ? count + f.unit : f.unit }), { inTurn: O.isMyTurn(this.tracker) });
        if (made.error) { f.error = made.error; return; }
        this.putFx(made.effect);
      },
      toggleFxTarget(m, t) { m.targets = m.targets.includes(t) ? m.targets.filter((x) => x !== t) : m.targets.concat(t); },
      targetWord(t) { const w = EF.targetWord(t); return w.charAt(0).toUpperCase() + w.slice(1); },
      /** The log's Put on me: a listed effect straight on; one read from the card's text opens the form, filled in. */
      putFromLog(e) {
        const x = e.effect;
        if (x.key) { const entry = EF.LIST.find((y) => y.key === x.key); this.addListedFx(entry, x.at, e.item ? 'Item' : 'Your ' + (entry.kind === 'spell' ? 'spell' : 'action'), x); x.done = 'On you now'; return; }
        const m = /^(\d+)([rmh])$/.exec(x.form.lasts), f = JSON.parse(JSON.stringify(x.form));
        if (f.bare) { this.putFx(EF.make(f, { inTurn: O.isMyTurn(this.tracker) }).effect); x.done = 'On you now'; return; }
        this.openFxAdd({ label: f.label, source: f.source, mods: f.mods.map((y) => Object.assign(this.blankMod(), y)), unit: m ? m[2] : f.lasts, count: m ? Number(m[1]) : 1 });
      },
      /** After a roll outside use(): the switched-on effects it took go. */
      spendFx(targets) {
        const tr = O.spendEffects(this.tracker, targets, this.character);
        if (tr !== this.tracker) this.setTracker(tr);
      },
      /** An attack's result on its log entry: from the DC, or picked when the GM says how it went. */
      attackResult(e, o, degree) {
        const out = O.attackOutcome(o, degree, this.characterNow);
        const act = e.activityId && this.optionOf(e.activityId);
        // the hit or miss is known now: only its own conditions stay (one already put on is left)
        if (act && act.put && !(e.puts || []).some((p) => p.done)) this.addPuts(e, act, degree, 'result', e.lastStrike);
        if (act && act.fx) this.addFx(e, act, undefined, degree);
        if (act) this.addBuffs(e, act, null, degree);
        e.outcome = { label: out.label, text: out.text, applied: [], cls: degree.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), hit: out.hit, crit: out.crit, spec: out.spec || null,
          activity: (act ? O.activityOutcome(act, degree, this.character) : []).concat(e.carried ? O.carriedLine(this.optionOf(e.carried.id), e.carried.attack, degree, e.carried.rank) || [] : []) };
        this.addShared(e, out.hit, degree);
      },
      /** A Strike with your stratagem's d20 that hit, with Shared Stratagem: its target is off-guard to an ally, as buttons beside the Strike's own. One that
       * turns out a miss takes them away again, but for what was put on already. */
      addShared(e, hit, degree) {
        const o = O.sharedStratagem(this.character);
        if (!o || !e.stratagem) return;
        for (const [k, list] of [['puts', O.putsOf(o, degree, this.character)], ['buffs', O.buffsOf(o, this.character)]]) {
          const had = (e[k] || []).filter((x) => x.from !== o.id || x.done), done = had.some((x) => x.from === o.id);
          e[k] = hit && !done ? had.concat(list.map((x) => Object.assign({ from: o.id }, x))) : had;
        }
      },
      /** Assurance's result for a card's skill, or null. */
      assuranceFor(o) {
        const a = this.character && this.character.assurance;
        return a && o.skill && Number.isFinite(a[o.skill]) ? a[o.skill] : null;
      },
      /** A card's reminders; Assurance's only where its button can't show (a PDF that doesn't give the skill's rank). */
      /** What a card leaves to the player, for its mark: { text: "damage, healing", tip } or null. */
      gapsOf(o) { return (this.prefs.gapMarks && this.cardGaps[o.id]) || null; },
      textOf(o) { return O.textOf(o, this.castRank[o.id]); },
      cardReminders(c) {
        const list = this.reminders[c.o.id] || [];
        return list.filter((r) => r.kind !== 'assurance' || !(c.view.roll && this.assuranceFor(c.o)));
      },
      optionOf(id) { return this.character && (this.character.options.find((x) => x.id === id) || this.character.passives.find((x) => x.id === id && x.happens) || null); },
      /** No DC was typed: the GM says hit or miss. A hit spends what lasts until one (a ranger's precision edge). */
      pickAttack(e, degree) {
        const o = this.optionOf(e.strikeId || e.spellId);
        if (!o || e.outcome) return;
        this.attackResult(e, o, degree);
        if (e.outcome.hit && o.strike && !e.rollOnly) { const tr = O.afterHit(this.tracker, this.character, o, this.loadoutNow); if (tr !== this.tracker) this.setTracker(tr); }
      },
      attackChoices() { return O.DEGREES.map((d) => ({ key: d, label: O.ATTACK_LABEL[d] })); },
      /** A spell attack's damage from its log entry, doubled on a critical hit. */
      spellAttackDamage(e, crit) {
        const entries = e.damage, dd = crit && this.critDice(e.offTurnOk);
        return this.rollWith(e.title + (crit ? (dd ? ' crit (dice doubled)' : ' crit ×2') : ' damage'), (rng) => O.rollSpellDamage(entries, crit, Dice, rng, dd), undefined, { ok: e.offTurnOk, src: e }).then((r) => {
          e.dealt = r.total;
          this.addLog({ title: e.title + (crit ? ' critical damage' : ' damage'), sub: this.piecesText(r) + (e.damageWhy ? ' (' + e.damageWhy + ')' : '') + (r.dicePlus ? ' · Dice+' : ''), total: r.total, damage: true, parts: r.byType, src: e.id });
        });
      },
      /** A save spell's damage, rolled once: each of the target's results then shows what it takes. With Dice+, the
       * roll's title names the save and DC, for the table to see. */
      rollSaveDamage(e) {
        const entries = e.damage, sv = e.save;
        const label = e.title + ' · ' + (sv.dc ? 'DC ' + sv.dc + ' ' : '') + this.cap(sv.statistic) + (sv.basic ? ' (basic)' : '');
        return this.rollWith(label, (rng) => O.rollSpellDamage(entries, false, Dice, rng), undefined, { ok: e.offTurnOk, src: e }).then((r) => {
          e.rolled = { total: r.total, text: this.piecesText(r) + (e.damageWhy ? ' (' + e.damageWhy + ')' : '') + (r.dicePlus ? ' · Dice+' : ''), persistent: r.persistent, byType: r.byType };
          e.save.results.forEach((res) => { res.after = O.damageAfterSave(r, res, e.save.onSuccess); });
        });
      },
      piecesText(r) {
        return r.pieces.map((p) => p.formula + ' ' + p.type + (p.rolls ? ' [' + p.rolls + ']' : '')).join(' + ')
          + (r.persistent.length ? ' · then ' + r.persistent.map((p) => p.formula + ' persistent ' + p.type).join(' + ') : '');
      },
      afterText(a) {
        if (!a) return '';
        const pers = a.persistent.map((p) => (p.half ? 'half of ' : '') + p.formula + ' persistent ' + p.type);
        if (!a.total && !pers.length) return 'no damage';
        return (a.total || !pers.length ? a.total + ' damage' : '') + (pers.length ? (a.total ? ', then ' : '') + pers.join(' + ') : '');
      },
      /** A pip in the Spells panel: a full one spends it, a spent one gives it back. */
      tapPool(p, i) { this.setTracker(O.adjustSpell(this.tracker, p.use, i < p.max - p.used ? 1 : -1)); },
      resizePool(p, by) { this.setTracker(O.resizePool(this.tracker, p.use, by)); },
      refocus(opts) {
        const min = this.exploring ? 10 : 0;
        const res = O.refocus(this.tracker, this.character);
        if (res.error) { this.flash(res.error); return; }
        if (min && this.prefs.autoActivityTime && !(opts && opts.timed) && this.askTime(O.fitTime(this.tracker, min, this.clockShare).add, 'Refocus', (keep) => this.refocus(Object.assign({}, opts, { timed: { keep } })))) return;
        const took = this.takeTime(res.tracker, 'Refocus', min, opts && opts.timed && opts.timed.keep);
        if (opts && opts.planKey) { took.tr = Object.assign({}, took.tr); this.stepDone(took.tr, opts.planKey); }
        this.setTracker(took.tr);
        this.addLog(Object.assign({ title: 'Refocus', planKey: (opts && opts.planKey) || null, sub: (min ? '' : '10 minutes · ') + res.n + ' Focus Point' + (res.n === 1 ? '' : 's') + ' back' + (res.from ? ' (' + res.from + ')' : '') }, took.entry));
      },
      rollOnly(card) {
        const view = card.view.roll;
        if (!view) return;
        this.withD20s([{ label: this.checkLabel(card.o, view), bonus: view.bonus }], (pre) => this.rollOnlyNow(card, view, pre && pre[0]), { ok: card.o.cost === 'reaction', hl: true });
      },
      rollOnlyNow(card, view, pre) {
        const e = this.rollCheck(card.o.name, view, card.o, true, null, false, pre);
        if (card.o.strike) Object.assign(e, { damage: this.svOf(card.o, card.view).damage, damageWhy: this.damageWhy(card.o, card.view), attack: true });
        if (O.isSpellAttack(card.o)) Object.assign(e, { spellId: card.o.id, attack: true }, this.spellDamageNow(O.pickedCard(card.o, this.activityPick[card.o.id]), this.castRank[card.o.id]));
        this.spendFx(O.rollTargets(card.o, this.ctxNow));     // nothing is spent but a one-use bonus it took
        if (e.attack) { e.rollOnly = true; if (e.degree) this.attackResult(e, card.o, e.degree); }
        const act = O.skillAction(card.o);
        // Roll only: the outcome is told, but nothing is put on the player.
        if (act) { e.skillAction = act.id; e.rollOnly = true; if (e.degree) this.resolve(e, act, e.degree, null); }
      },
      /** Puts a skill action's outcome on its log entry; with a tracker, also what it does to the player, and returns
       * the tracker with that on. */
      resolve(e, act, degree, given, asked) {
        const out = O.outcomeOf(act, degree, this.character.name);
        const wait = !!given && !asked && !this.prefs.autoResults;      // told, with a button to put it on
        let tr = wait ? null : given;
        let applied = [], onTarget = [];
        if (tr && out.self.length) { const res = O.applyOutcome(tr, out); tr = res.tracker; applied = res.applied; }
        // and what it does to the target it was rolled against
        if (tr && e.targetId) { const res = O.applyToTarget(tr, e.targetId, act, degree); tr = res.tracker; onTarget = res.applied; }
        e.outcome = { label: DEGREE_LABEL[degree], text: out.text, applied, onTarget, notApplied: !tr && !wait && (out.self.length > 0 || O.targetEffects(act, degree).length > 0), damage: out.damage };
        if (wait && (out.self.length || (e.targetId && O.targetEffects(act, degree).length))) e.outcome.waits = degree;
        return wait ? given : tr;
      },
      /** "Put it on", for a result that waited (Settings, Automation). */
      putResult(e) {
        const a = window.PF2ESkillActions.ACTIONS.find((x) => x.id === e.skillAction);
        if (a && e.outcome && e.outcome.waits) this.setTracker(this.resolve(e, a, e.outcome.waits, this.tracker, true));
      },
      /** The GM says how it went (no DC typed): pick the degree on the log entry. */
      pickOutcome(e, degree) {
        const a = window.PF2ESkillActions.ACTIONS.find((x) => x.id === e.skillAction);
        if (!a || e.outcome) return;
        if (e.rollOnly) { this.resolve(e, a, degree, null); return; }
        const tr = this.resolve(e, a, degree, this.tracker);
        if (tr !== this.tracker) this.setTracker(tr);
      },
      /** A healing check's result on its log entry (from its DC, which is always known): the healing to roll, or a
       * critical failure's damage to the patient. */
      healResult(e, degree) {
        if (!e.heal || !degree) return;
        const out = O.healOutcome(e.heal, e.heal.tier, degree);
        e.canHealMe = true;
        e.outcome = { label: out.label, text: out.text, applied: [], cls: degree.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), heal: out.heal, damage: out.damage };
      },
      /** A healing check's healing, rolled (with Dice+ when it is on, so the table sees it) and landing in the roll
       * highlight under its check. Nobody is targeted: the player says who it went to. */
      rollHealing(e) {
        const h = e.outcome && e.outcome.heal;
        if (!h) return Promise.resolve(null);
        if (/^\d+$/.test(h.formula)) { e.healed = Number(h.formula); this.giveHealed(e); return Promise.resolve(null); }   // Lay on Hands: nothing to roll
        const title = /\bheal/i.test(e.title) ? e.title : e.title + ' healing';
        return this.rollWith(title, (rng) => Dice.roll(h.formula, rng), undefined, { ok: e.offTurnOk, src: e, heal: true }).then((r) => {
          e.healed = r.total;
          this.addLog({ title, sub: h.formula + ' [' + r.parts.filter((x) => x.rolls).map((x) => x.rolls.join(', ')).join('; ') + ']' + (r.dicePlus ? ' · Dice+' : ''), total: r.total, healing: true, src: e.id });
          this.giveHealed(e);
          return r;
        });
      },
      /** Healing you rolled, on yourself. It is one creature's healing, so once from an entry. */
      healMe(e, n) {
        if (e.healedMe || !(n > 0)) return;
        const typed = this.hpInput;
        this.hpInput = String(n);
        this.applyHp('heal');
        this.hpInput = typed;
        e.healedMe = true;
      },
      rollOutcomeDamage(e) {
        const d = e.outcome.damage;
        // a healing check's critical failure hurts the patient: not damage dealt this turn, and not for the target
        return this.rollWith(e.title + ' damage', (rng) => Dice.roll(d.formula, rng), undefined, { ok: e.offTurnOk, src: e, ally: !!e.heal }).then((r) => {
          if (!e.heal) e.dealt = r.total;
          this.addLog({ title: e.title + ' damage', sub: d.formula + ' ' + d.type + ' [' + r.parts.filter((x) => x.rolls).map((x) => x.rolls.join(', ')).join('; ') + ']' + (r.dicePlus ? ' · Dice+' : ''), total: r.total, damage: true, parts: [{ type: d.type, amount: r.total }], src: e.id });
        });
      },
      /* There is no New turn button: your turn starts by itself (autoTurn) when Owlbear's turn order comes to your token,
       * or, with no turn order to go by, when you next use something after End turn (startIfEnded). End turn is what
       * makes frightened drop, and "until your turn ends" effects stop, before the others act. */
      /** Starts your turn when Owlbear says it is yours. With the GM Aid's round on your token: once for each round
       * (tracker.turnRound). Without it (an older GM Aid, no live encounter): when you ended your last turn, or someone
       * else's turn was seen since; so reloading the page in the middle of your turn doesn't start it again. Between
       * encounters turnRound is 0, so the next encounter's first turn starts whatever its round (O.turnStart). */
      autoTurn() {
        if (!this.tracker || !this.character) return;
        const d = O.turnStart({ state: this.turn.state, round: this.roomRound, turnRound: this.tracker.turnRound,
          ended: this.tracker.turn.ended, sawOther: this._sawOther, over: this.encounterOver });
        if (this.turn.state === 'mine') this._sawOther = false;
        if (!d) return;
        if (d.saw) this._sawOther = true;
        else if (d.reset) this.writeTracker(Object.assign({}, this.tracker, { turnRound: 0 }));
        else if (d.mark) this.writeTracker(Object.assign({}, this.tracker, { turnRound: d.mark, round: d.mark }));
        else if ('start' in d) this.newTurn(d.start === null ? undefined : d.start);
      },
      /** With no turn order of Owlbear's to go by, using something after End turn starts your next turn first. */
      startIfEnded(o) {
        if (this.tracker && !this.exploring && this.tracker.turn.ended && !this.turn.state && (!o || o.cost !== 'reaction')) this.newTurn();
      },
      endTurn() {
        const state = this.turn.state;
        this.hlTurnEnd(this.turnDamage());
        let entry;
        if (!this.tracker.turn.ended) {
          const end = O.endTurn(this.tracker, { gmCounts: this.gmCounts });
          this.notes = end.notes;
          if (this.planOn && this.prefs.autoNextPlan) end.tracker.plan = [];      // the bar is for the next turn now
          this.setTracker(end.tracker);
          entry = this.addLog({ title: 'Turn ended', sub: end.notes.join(' ') || 'Waiting for your next turn', divider: true });
        } else entry = this.addLog({ title: 'Passing the turn', divider: true });   // ended here already, but it's still yours in Owlbear
        // Linked to Owlbear: the GM Aid is asked to pass the turn on. It checks the turn is yours (and that the GM lets
        // players do this). Sent on your turn in Owlbear's order, or when Owlbear has no turn of yours to go by (your
        // token not in its Initiative Tracker): the GM Aid's own turn is what counts.
        if ((state === 'mine' || state === null) && this.linker && this.linkStatus.level === 'ok' && this.myToken) {
          const id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          if (this.linker.send({ type: 'end-turn', id, tokenId: this.myToken.id, from: this.character.name })) {
            this.turnSendId = id;
            this.turnSendMine = state === 'mine';
            Object.assign(entry, { sentTo: 'GM Aid', sendNote: 'asking it to pass the turn...', turnSend: id });
            setTimeout(() => {
              const e = this.log.find((x) => x.turnSend === id);
              if (e && /^asking|^Asking/.test(e.sendNote)) {
                e.sendNote = 'no answer: the GM Aid may be closed, or its Owlbear extension needs the room reloaded. The GM passes the turn.';
                if (this.turnSendMine) this.flash('No answer from the GM Aid: the GM passes the turn.');
              }
              if (this.turnSendId === id) this.turnSendId = null;
            }, 8000);
          }
        } else if (state === 'mine' && this.linker && !this.myToken) entry.sub = (entry.sub ? entry.sub + ' ' : '') + 'Your token isn\'t found in Owlbear, so the GM passes the turn.';
      },
      /** The damage that rolls' entries since the turn began hold (O.dealtDamage): { total, count }. */
      turnDamage() {
        const since = [];
        for (const e of this.log) { if (O.isTurnMark(e)) break; since.push(e); }
        const row = (e) => this.saveRowFor(e);
        return Object.assign(O.dealtDamage(since, row), { sent: O.sentDamage(since, row) });
      },
      /** A done This turn step's rolls: its d20 and total, the result, and the damage it dealt. */
      stepRolls(key) {
        return this.log.filter((e) => e.planKey === key).reverse().map((e) => {
          const d = O.dealtDamage([e], (x) => this.saveRowFor(x));
          return { id: e.id, mods: e.mods ? this.partsLine(e) : '', heal: this.healAmountOf(e) || null, natural: Number.isFinite(e.natural) ? e.natural : null, total: Number.isFinite(e.total) ? e.total : null,
            tone: this.hlTone(e.degree), result: (e.attack && e.outcome && e.outcome.label) || e.degreeLabel || '', dmg: d.count ? d.total : null };
        }).filter((r) => r.natural !== null || r.total !== null || r.dmg !== null || r.heal !== null);
      },
      /** round: the GM Aid's round, when it sent one. */
      newTurn(round) {
        const next = O.newTurn(this.tracker, this.character, { gmCounts: this.gmCounts });
        if (Number.isInteger(round)) Object.assign(next.tracker, { round, turnRound: round });
        // What was done last turn comes off the bar; steps not done yet stay, as the plan for this one.
        if (next.tracker.plan) next.tracker.plan = next.tracker.plan.filter((p) => !p.done);
        // Dying: the recovery check is rolled straight after, so its reminder isn't needed.
        this.notes = next.notes.filter((n) => !/^Dying \d+: roll a recovery check/.test(n));
        this.setTracker(next.tracker);
        this.addLog({ title: 'New turn', sub: 'Round ' + next.tracker.round + (this.notes.length ? ' · ' + this.notes.join(' ') : ''), divider: true });
        const rows = this.gainRows(O.turnRows(this.character, this.tracker));
        if (rows.length) this.addLog({ title: 'Start of your turn', riders: rows });
        if (this.prefs.autoRecovery) this.recoveryCheck();
      },
      /** The table's encounter started or ended (Owlbear's turn order, the GM Aid's live targets): the page follows. Not an
       * Undo step; a mode picked by hand stays until the next one starts. */
      followTable() {
        if (!this.tracker || !this.character) return;
        const tr = O.modeStep(this.tracker, { live: this.liveEncounter, over: this.encounterOver && !this.liveEncounter, auto: this.prefs.autoMode, carry: this.prefs.autoOngoing, character: this.character });
        if (!tr) return;
        const was = this.exploring;
        this.writeTracker(tr);
        if (was !== this.exploring) this.flash(this.exploring ? 'The encounter is over: Exploration.' : 'An encounter started.');
      },
      timeText(min) { return O.timeText(min); },
      /** Asks before added minutes end an effect of 10 minutes or more; go(keep) does it once answered (keep: it stays).
       * True when it is asking. */
      askTime(min, what, go) {
        const names = min ? O.timeEnds(this.tracker, min).long : [];
        this.clockAsk = null;
        if (!this.prefs.autoDurations || this.prefs.autoClockEnd || !names.length) return false;
        this.clockAsk = { min, what, names, go };
        this.$nextTick(() => { const el = document.querySelector('.clock-ask'); if (el) el.scrollIntoView({ block: 'center' }); });
        return true;
      },
      answerTime(keep) { const go = this.clockAsk.go; this.clockAsk = null; go(keep); },
      timeSwitches(keep) { return { durations: this.prefs.autoDurations, uses: this.prefs.autoUses, keep: !!keep }; },
      /** What of added time is still to do by hand, for its line in the rolls. */
      timeByHand(min) { return min ? { min, durations: !this.prefs.autoDurations, uses: !this.prefs.autoUses } : null; },
      /** Minutes on the exploration clock. With no words for them they are open: the next activities fill them. */
      addTime(min, what, keep) {
        if (keep === undefined && this.askTime(min, what, (k) => this.addTime(min, what, k))) return;
        const r = O.addTime(this.tracker, this.character, min, Object.assign({ what }, this.timeSwitches(keep)));
        this.setTracker(r.tracker);
        this.clockWhat = '';
        this.addLog({ title: (what || 'Exploring') + ': ' + O.timeText(min), sub: this.timeSub(r) || undefined, clock: this.timeByHand(min) });
      },
      /** Time taken back off the clock (O.windBack). */
      windBack(min) {
        const r = O.windBack(this.tracker, this.character, min, this.timeSwitches());
        if (!r.min) return;
        this.clockAsk = null;
        this.setTracker(r.tracker);
        this.addLog({ title: 'Clock back ' + O.timeText(r.min), sub: r.again.length ? r.again.join(', ') + (r.again.length === 1 ? ' is' : ' are') + ' on you again.' : undefined });
      },
      /** The minutes a card moves the clock by, here and now: none in an encounter. */
      timeOf(o) { return this.exploring ? O.minutesOf(o, this.character, this.timeTold[o.id]) : 0; },
      /** The time box of an activity the GM times: what is in it (typed, or the usual), or null for a card without one.
       * step: the planned step it is for; without one, the card's own. */
      toldFor(o, step) {
        const usual = o && this.exploring ? O.toldTime(o, this.character) : 0, said = !usual ? null : step ? step.min : this.timeTold[o.id];
        return usual ? (said !== undefined ? said : usual) : null;
      },
      /** What the GM said it takes, in minutes; empty (or not a number) is back to the usual. */
      tellTime(o, value, step) {
        const n = value === '' || value === undefined ? NaN : Math.round(Number(value)), min = Number.isFinite(n) ? Math.min(1440, Math.max(0, n)) : undefined;
        if (step) { this.planWith((p) => p.map((x) => { if (x.key !== step.key) return x; const y = Object.assign({}, x, { min }); if (min === undefined) delete y.min; return y; })); return; }
        const next = Object.assign({}, this.timeTold);
        if (min === undefined) delete next[o.id]; else next[o.id] = min;
        this.timeTold = next;
      },
      timeHint(o) { return O.timeNote(o, this.character); },
      /** A planned step's time, as the steps before it leave things. */
      stepTime(s) {
        const t = s.time;
        return !t.min ? (this.toldFor(s.o, s.entry) !== null ? 'the clock stays' : t.note) : t.shared ? 'in the same time as ' + t.shared : t.add === t.min ? '+' + O.timeText(t.min) : t.add ? 'fills ' + t.open + ' min, and +' + O.timeText(t.add) : 'fills ' + O.timeText(t.min) + ' of your open time';
      },
      shareStep(entry, on) { this.planWith((p) => p.map((x) => (x.key === entry.key ? Object.assign({}, x, { share: on }) : x))); },
      timeLine(o) {
        const min = this.timeOf(o);
        if (!min) return '';
        const f = O.fitTime(this.tracker, min, this.clockShare);
        return !this.prefs.autoActivityTime ? 'takes ' + min + ' min' : f.shared ? 'in the same time as ' + f.shared : f.add === min ? 'takes ' + min + ' min' : f.add ? 'fills your open time, and ' + f.add + ' min more' : 'fills ' + min + ' of your ' + O.timeText(O.openTime(this.tracker));
      },
      /** An activity's time, put on the tracker given. Returns { tr, start (clock.at when it began), entry: what its line in the
       * rolls says of it }. */
      takeTime(tr, name, min, keep) {
        const start = O.clockOf(tr).at;
        if (!min) return { tr, start, entry: {} };
        if (!this.prefs.autoActivityTime) return { tr, start, entry: { timeDue: { min, what: name } } };
        const r = O.spendActivity(tr, this.character, name, min, Object.assign({ share: this.clockShare, party: this.gmRuns }, this.timeSwitches(keep)));
        this.clockShare = false;
        const note = r.shared ? 'In the same time as ' + r.shared + '.' : r.add < min ? 'Filled ' + O.timeText(min - r.add) + ' of your open time' + (r.add ? ', and ' + r.add + ' min more' : '') + '.' : 'Took ' + O.timeText(min) + '.';
        return { tr: r.tracker, start: r.start, entry: { took: [note, this.timeSub(r)].filter(Boolean).join(' '), clock: this.timeByHand(r.add) } };
      },
      /** An activity's time added by hand from its line in the rolls, while the app doesn't. */
      addDue(e, keep) {
        const d = e.timeDue, fit = O.fitTime(this.tracker, d.min, this.clockShare);
        if (keep === undefined && this.askTime(fit.add, d.what, (k) => this.addDue(e, k))) return;
        const r = O.spendActivity(this.tracker, this.character, d.what, d.min, Object.assign({ share: this.clockShare, party: this.gmRuns }, this.timeSwitches(keep)));
        this.clockShare = false;
        this.setTracker(r.tracker);
        Object.assign(e, { timeDue: null, took: ['Time added.', this.timeSub(r)].filter(Boolean).join(' '), clock: this.timeByHand(r.add) });
      },
      leaveOpen() { this.setTracker(O.closeTime(this.tracker)); },

      /* ---------- Who is treated ---------- */
      /** The patients a healing check can be for: you, your allies in the room, and names typed in; with how long until each
       * can be treated again. */
      patientRows(o, step) {
        const at = step && this.exploreResult.steps.find((s) => s.entry.key === step.key), picked = step ? step.patients || [] : this.patients;
        const rows = [{ key: 'me', name: 'You' }], waits = (at && at.waits || O.treatedNow(this.tracker)).filter((t) => t.what === o.name);
        const put = (name, more) => { const key = O.patientKey(name); if (key && !rows.some((r) => r.key === key)) rows.push(Object.assign({ key, name }, more)); };
        for (const a of this.allies) put(a.name, { ally: a.id });
        for (const n of this.tracker.party || []) put(n, { typed: true });
        for (const r of rows) { const w = waits.find((t) => t.key === r.key); r.left = w ? w.left : 0; r.on = picked.includes(r.key); }
        return rows;
      },
      patientsMax(o) { return O.patientsMax(o, this.character); },
      waitText(left) { return left === 'day' ? 'again tomorrow' : 'again in ' + O.timeText(left); },
      setPatients(keys) {
        this.patients = keys;
        const a = keys.length === 1 && this.allies.find((x) => O.patientKey(x.name) === keys[0]);
        this.healFor = keys.length !== 1 ? '' : keys[0] === 'me' ? 'me' : a ? a.id : '';
      },
      pickPatient(o, key, step) {
        const max = this.patientsMax(o), on = step ? step.patients || [] : this.patients;
        const next = on.includes(key) ? on.filter((x) => x !== key) : max === 1 ? [key] : on.concat(key).slice(-max);
        if (step) this.planWith((p) => p.map((x) => (x.key === step.key ? Object.assign({}, x, { patients: next }) : x))); else this.setPatients(next);
      },
      addPatient(o, ev, step) {
        const name = ev.target.value.trim().slice(0, 40), key = O.patientKey(name);
        ev.target.value = '';
        if (!key) return;
        if (!this.patientRows(o).some((r) => r.key === key)) this.setTracker(Object.assign({}, this.tracker, { party: (this.tracker.party || []).concat(name) }));
        if (!(step ? step.patients || [] : this.patients).includes(key)) this.pickPatient(o, key, step);
      },
      dropPatient(p) {
        if (!p.typed) return;
        this.setPatients(this.patients.filter((x) => x !== p.key));
        this.setTracker(Object.assign({}, this.tracker, { party: this.tracker.party.filter((n) => O.patientKey(n) !== p.key) }));
      },
      untreat(id) { this.setTracker(O.untreat(this.tracker, id)); },
      /** Notes the treated by hand from the log, while the app doesn't. */
      markTreated(e) { this.setTracker(O.treat(this.tracker, this.optionOf(e.treat.id), this.character, e.treat.who, e.treat.start)); e.treat = Object.assign({}, e.treat, { due: false }); },
      timeSub(r) { return [(r.ended || []).length ? r.ended.join(', ') + ' ended.' : '', (r.back || []).length ? r.back.join(', ') + (r.back.length === 1 ? ' is' : ' are') + ' back.' : ''].filter(Boolean).join(' '); },
      /** What added time does, by hand from its line in the rolls ('durations' or 'uses'), while the app doesn't. */
      clockByHand(e, what) {
        const r = what === 'uses' ? O.usesBack(this.tracker, this.character) : O.passTime(this.tracker, e.clock.min);
        this.setTracker(r.tracker);
        e.clock = Object.assign({}, e.clock, { [what]: false });
        e.sub = [e.sub, this.timeSub(r) || (what === 'uses' ? 'Nothing to bring back yet.' : 'Durations run down.')].filter(Boolean).join(' ');
      },
      clearClock() { this.setTracker(O.clearClock(this.tracker)); },
      setMode(mode) { const tr = O.setMode(this.tracker, mode, this.character, this.liveEncounter); if (tr !== this.tracker) { this.notes = []; this.setTracker(tr); } },
      startEncounter() {
        this.notes = [];
        this.setTracker(Object.assign(O.startEncounter(this.tracker, { character: this.character, carry: this.prefs.autoOngoing }), { liveSeen: this.liveEncounter }));
        this.addLog({ title: 'Encounter started', divider: true });
      },
      /* ---------- Ongoing activities and initiative ---------- */
      toggleOngoing(key) { this.setTracker(O.toggleOngoing(this.tracker, this.character, key)); },
      setInit(patch) { this.setTracker(Object.assign({}, this.tracker, { init: Object.assign({}, this.tracker.init, patch) })); },
      toggleInitBonus(id) { const on = (this.tracker.init && this.tracker.init.on) || []; this.setInit({ on: on.includes(id) ? on.filter((x) => x !== id) : on.concat(id) }); },
      /** Rolls initiative, which starts the encounter when it hasn't: your first turn is still to come. */
      rollInitiative() {
        const i = this.initNow;
        this.withD20s([{ label: 'Initiative', bonus: i.bonus }], (pre) => {
          const e = this.rollCheck('Initiative', { bonus: i.bonus, mods: i.mods, skill: i.skill, noDc: true }, null, false, null, false, pre && pre[0]);
          Object.assign(e, { initiative: true, initSkill: this.cap(i.skill), took: i.notes.join(' ') });
          if (this.partyState && this.partyState.init) { if (this.prefs.autoInitSend) this.sendInit(e); else e.initOffer = true; }
          this.spendFx([i.target]);
          this.notes = [];
          this.setTracker(this.exploring ? Object.assign(O.startEncounter(this.tracker, { character: this.character, carry: this.prefs.autoOngoing, total: e.total }), { liveSeen: this.liveEncounter })
            : Object.assign({}, this.tracker, { init: Object.assign({}, this.tracker.init, { total: e.total }) }));
        }, { ok: true, hl: true });
      },
      /** "Keep them" on the offer to end the encounter: nothing is cleared, and it doesn't ask again. */
      keepAfterEncounter() { const tr = Object.assign({}, this.tracker); delete tr.endAsk; this.setTracker(tr); },
      endEncounter() {
        this.notes = [];
        const before = this.tracker.effects || [], tr = Object.assign(O.endEncounter(this.tracker, this.character), { turnRound: 0, liveSeen: this.liveEncounter });
        if (this.prefs.autoMode) tr.mode = 'exploration';
        const over = before.filter((e) => !tr.effects.some((x) => x.id === e.id)).map((e) => e.label);
        this.setTracker(tr);
        this.addLog({ title: 'Encounter over', sub: over.length ? over.join(', ') + ' ended' + (tr.effects.length ? '; ' + tr.effects.map((e) => e.label).join(', ') + ' stayed' : '') : undefined, divider: true });
      },
      newDay() {
        const tr = O.newDay(this.tracker);
        // A night's rest and full HP: up from 0 if you were down, and wounded ends.
        tr.conditions = O.removeCondition(O.afterHp(tr.conditions, this.hpNow, this.hpMax, {}).conditions, 'wounded');
        tr.hp = { current: this.hpMax, temp: 0 };
        this.notes = [];
        this.setTracker(tr);
        this.castRank = {};
        this.addLog({ title: 'New day', sub: 'Uses, spell slots and Focus Points back, HP to full', divider: true });
      },
      /** A spent pip clicked: the action back, and the attack with it when the last thing used was an attack. */
      giveBackAction() { const tr = O.giveBackAction(this.tracker, this.character); if (tr !== this.tracker) this.setTracker(tr); },
      /** The − and + by the attack count: put it right by hand (an attack made outside the app, or one taken back). */
      adjustVials(n) { this.setTracker(O.adjustVials(this.tracker, this.character, n)); },
      toggleFolio(id) { if (id) this.setTracker(O.toggleFolio(this.tracker, id)); },
      /** One thrall more or fewer, by hand: made outside the app, or destroyed by an enemy (which your features may care about). */
      adjustThralls(by) {
        this.setTracker(O.loseThralls(this.tracker, -by));
        const rows = by < 0 ? this.lostRows(1) : [];
        if (rows.length) this.addLog({ title: 'A thrall destroyed', sub: O.thrallsOf(this.tracker) + ' left', riders: rows });
      },
      /** What your features do about n thralls destroyed, as rows on a log entry: Blood's healing is one click. */
      lostRows(n) { return O.thrallsLost(this.character, n).map((r) => ({ rider: true, title: r.name, text: r.text, n: r.n, canHealMe: r.n > 0, others: false })); },
      /** A log entry told what its action did to your thralls. before: the tracker before it. */
      noteThralls(e, before) {
        const n = ((this.tracker.turn || {}).thrallsLost || 0) - ((before.turn || {}).thrallsLost || 0), have = O.thrallsOf(this.tracker), made = have - O.thrallsOf(before) + n;
        if (!(n > 0) && !(made > 0)) return;
        e.sub = (e.sub ? e.sub + ' · ' : '') + [n > 0 ? n + (n === 1 ? ' thrall' : ' thralls') + ' destroyed' : '', made > 0 ? made + (made === 1 ? ' thrall' : ' thralls') + ' made' : ''].filter(Boolean).join(', ') + ' (' + have + ' now)';
        const rows = this.lostRows(n);
        if (rows.length) e.riders = (e.riders || []).concat(rows);
      },
      /** Draining Strike's damage rolled, so it hit: its thralls are destroyed (once), and what they added heals you. */
      drained(src, entry, out) {
        const n = out.pieces.filter((p) => p.label === O.DRAIN).reduce((t, p) => t + p.total, 0), before = this.tracker;
        entry.riders = [{ rider: true, title: src.title.split(':')[0], text: 'You regain the spirit damage dealt: ' + n + ' HP, or less if the target resisted it.', n, canHealMe: true, others: false }];
        if (src.drainDone) return;
        src.drainDone = true;
        this.setTracker(O.loseThralls(this.tracker, Math.min(src.drains, O.thrallsOf(this.tracker))));
        this.noteThralls(entry, before);
      },
      /** What a card does to your thralls, as it stands in its step or on the grid (O.thrallUse). */
      thrallView(c) { return c.view.tu || O.thrallUse(c.o, this.character, this.shown, this.activityPick[c.o.id], this.castRank[c.o.id]); },
      /** Conditions a card puts on your target, as buttons on its log entry (O.putsOf). */
      /** which: 'result' for a Strike's own, 'main' for what the activity does whatever it hits. last: its last Strike. */
      addPuts(e, o, degree, which, last) {
        if (o.put) e.puts = O.putsOf(o, degree, this.character).filter((p) => (!which || !!(p.result && !p.me) === (which === 'result')) && (!p.last || last));
      },
      /** Whether a card's check has a result of its own to show: what its text says, a condition, panache or an effect. */
      hasResult(o) { return !!(o && !o.strike && !o.spell && (o.put || o.fx || o.results || o.hurts || (o.buff || []).some((b) => b.on) || o.traits.includes('bravado') || O.resultLine(o.text, 'success') || O.resultLine(o.text, 'criticalSuccess'))); },
      /** A check's result on its card's own terms, beside a skill action's: its text, its conditions, panache, its effect. */
      cardResult(e, degree) {
        const o = this.optionOf(e.cardId);
        if (!o || !degree) return;
        const act = O.skillAction(o);
        if (!act && !e.heal) e.outcome = { label: DEGREE_LABEL[degree], cls: degree.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), text: O.lineOf(o, degree) || (degree === 'criticalSuccess' && O.lineOf(o, 'success')) || (/ail/.test(degree) ? 'No effect.' : 'It works: see the card.'), applied: [] };
        const hurts = O.hurtsOf(o, degree, this.character);
        if (hurts && e.outcome) e.outcome.damage = hurts;
        this.addPuts(e, o, degree);
        if (o.fx) this.addFx(e, o, undefined, degree);
        this.addBuffs(e, o, null, degree);
        if (e.rollOnly) return;
        const b = O.bravado(o, this.character, this.tracker, degree);
        if (b) { this.setTracker(b.tracker); if (e.outcome) e.outcome.text = (e.outcome.text + ' ' + b.text).trim(); }
      },
      pickResult(e, degree) {
        if (e.skillAction) this.pickOutcome(e, degree);
        if (e.cardId) this.cardResult(e, degree);
      },
      /** The button that puts a card's listed effect on you or an ally. degree: a check's or a Strike's, for one that goes by it (o.fx). */
      addFx(e, o, castRank, degree, enc, harmonized) {
        const fx = O.cardEffect(o, this.character, castRank);
        if (fx && fx.form && fx.form.bare) { e.effect = { form: fx.form, text: 'Keep its time on me: ' + EF.lastsText(fx.form.lasts) }; return; }
        if (fx && o.fx && fx.entry && degree) { if (o.fx[degree] === undefined) { e.effect = null; return; } fx.at = o.fx[degree]; }
        if (fx && !o.forms) e.effect = fx.form ? { form: Object.assign(fx.form, { source: o.source || fx.form.source }), text: 'Put on me…' }
          : { key: fx.entry.key, at: fx.at, encore: enc, harmonized: !!harmonized, allies: !!fx.entry.allies, text: 'Put on me: ' + O.encored({ mods: fx.entry.versions[fx.at].mods }, { encore: enc }).mods.map(EF.modText).join('; ') + (enc && enc.rounds ? ', ' + enc.rounds + ' rounds' : '') };
      },
      /** The effects a card gives by hand (O.buffsOf), a button each. degree: of its check or Strike, once known. A stance's are on already, with the stance. */
      addBuffs(e, o, castRank, degree) {
        if ((!o.buff && !o.forms) || (O.isStance(o) && this.prefs.autoStance)) return;
        const had = (e.buffs || []).filter((b) => b.done), list = O.buffsOf(o, this.character, degree, castRank).filter((b) => !had.some((h) => h.make.key === b.make.key));
        e.buffs = had.concat(list);
        // the only one, and yours: on by itself, as a listed effect is (Settings, Automation)
        if (this.prefs.autoFx && !e.rollOnly && list.length === 1 && !had.length && !list[0].allies && !o.happens && (!this.healTo || this.healTo.id === 'me')) this.putBuff(e, e.buffs[e.buffs.length - 1]);
      },
      putBuff(e, b) {
        const made = EF.make(b.make, { inTurn: O.isMyTurn(this.tracker) });
        if (!made.effect) return;
        let tr = b.on.reduce((t, id) => O.extraOn(t, id), O.addEffect(this.tracker, made.effect));
        // a battle form comes with its temporary Hit Points, and your shield is part of you
        if (b.form) tr = Object.assign({}, tr, { states: Object.assign({}, tr.states, { shieldRaised: false }) }, b.temp ? { hp: b.addTemp ? O.applyHp(tr.hp, this.hpMax, 'setTemp', ((tr.hp && tr.hp.temp) || 0) + b.temp) : O.applyHp(tr.hp, this.hpMax, 'temp', b.temp) } : null);
        this.setTracker(tr);
        b.done = (b.form ? 'You are in the form: ' : 'On you now: ') + b.text.replace(/\.$/, '') + ', ' + EF.leftText(made.effect) + '.';
      },
      /** A breath weapon's wait, rolled now: an effect that keeps its time, and blocks the card until it is over. */
      startRecharge(e) {
        const o = this.optionOf(e.recharge.id), n = Dice.roll(e.recharge.dice).total;
        if (!o) return;
        this.setTracker(O.recharging(this.tracker, o, n));
        e.recharge.done = 'Back in ' + n + (n === 1 ? ' round.' : ' rounds.');
      },
      giveBuff(e, b) {
        const made = EF.make(b.make, { inTurn: O.isMyTurn(this.tracker) });
        if (made.effect) this.openGive({ kind: 'effect', many: b.many, title: e.title, entry: e, effect: made.effect });
      },
      /** A passive ability whose moment has come: what it does, in the rolls, for no action. */
      happen(o) {
        const picked = O.pickedCard(o, this.activityPick[o.id]), e = this.addLog({ title: o.name, sub: picked.variant ? picked.variant.label : undefined }), temp = O.tempOf(o, this.character), regain = O.regainOf(o, this.character, this.tracker);
        const mends = O.healSpell(picked, this.character, { castRank: this.castRank[o.id] }) || O.abilityHeal(picked);
        e.riders = (temp ? [{ rider: true, title: 'Temporary HP', text: temp + ', for you.', n: 0, temp }] : []).concat(regain ? [{ rider: true, title: o.name, text: 'You regain ' + regain + ' HP.', n: regain, canHealMe: true, others: false }] : [], picked.gives ? this.giveRows(picked, this.castRank[o.id]) : []);
        if (mends) Object.assign(e, { canHealMe: mends.self, healMany: mends.many, healMine: mends.only, outcome: { label: 'Healing', cls: 'success', text: (mends.only ? 'You regain ' : 'The target regains ') + mends.heal + ' HP.', applied: [], heal: { formula: mends.heal } } });
        const rank = this.castRank[o.id], save = O.saveResults(this.withDcNow(picked), rank);
        if (save) this.putSave(e, picked, rank, save);
        this.addPuts(e, picked, null);
        if (!o.later) this.addBuffs(e, picked, null, null);      // (a card with a later moment gave them when it was used)
        this.doForMe(e);
        this.flash(o.name + ' is in the rolls.');
      },
      /** Where the divine spark went, for a line in the log. */
      sparkLine(before, tr) {
        const from = O.sparkOf(this.character, before), to = O.sparkOf(this.character, tr);
        return from === to ? '' : ' · your spark: ' + (to ? to.name : 'back in your soul');
      },
      /** Where the spark goes after this transcendence: the other ikons, or null for another card. */
      sparkTo(o) { return O.sparkTo(o, this.character, this.shown); },
      /** What the battle form picked on a card gives ("AC 37, 15 temporary HP, Speed 40 ft, fly 120 ft"), or ''. */
      formLine(o) {
        if (!o.forms || !this.ownCharacter) return '';
        const b = O.buffsOf(O.pickedCard(o, this.activityPick[o.id]), this.ownCharacter, null, this.castRank[o.id])[0];
        return b && b.form ? b.text : '';
      },
      variantsOf(o) { return o.variants && o.variants.length > 1 && !(o.costs && o.variants[0].actions) ? o.variants : null; },
      /** Devise a Stratagem's switch: whether the creature you are fighting is part of an investigation of yours, which makes it free. null for another card. */
      caseSwitch(o) {
        if (!O.isDevise(o) || !this.tracker) return null;
        const t = this.target, on = O.onCase(this.tracker), who = t ? t.name : 'the creature';
        return { on, tip: 'On when you know ' + who + ' could help answer the question of one of your active investigations, or it is your Person of Interest: Devise a Stratagem is then a free action against it. ' + (t ? 'Kept for ' + t.name + ' until the encounter ends.' : 'Kept until the encounter ends, or you pick a target.') };
      },
      toggleCase() { this.setTracker(O.setOnCase(this.tracker, !O.onCase(this.tracker))); },
      guardText(o) { return O.guardText(o, this.character, this.tracker); },
      /** What a card gives, when it is dice: rolled here as it is given (a few points, so not at the table with Dice+). */
      rolledGive(g) { const n = Dice.roll(g.dice).total; return { name: g.name, text: n + (g.isTemp ? ' temporary HP (' : ' HP (') + g.dice + ').', [g.isTemp ? 'temp' : 'n']: n }; },
      noteText(o) { return O.noteText(o, this.character, this.activityPick[o.id], this.castRank[o.id]); },
      givesOf(o) { return O.givesOf(O.pickedCard(o, this.activityPick[o.id]), this.character, this.shown, this.castRank[o.id]); },
      choiceOf(o) { return O.choiceOf(o, this.activityPick[o.id]); },
      giveRows(o, castRank) { return O.givesOf(o, this.character, this.tracker, castRank).map((g) => (g.dice ? this.rolledGive(g) : g)).map((g) => ({ rider: true, title: g.name, text: g.text, n: g.n || 0, temp: g.temp, canHealMe: true, others: true })); },
      putText(p) {
        const to = p.label ? ' (' + p.label + ')' : '';
        return p.state ? 'Gain panache' + to : p.extra ? 'Switch on ' + p.name + to : 'Put ' + this.condsText(p.list) + ' on ' + (p.me ? 'me' : this.target.name) + to;
      },
      /** The ones to show: those for a target only with one picked. */
      putsShown(e) { return (e.puts || []).filter((p) => p.done || p.me || p.state || p.extra || (this.target && !this.target.dead)); },
      putOnMyTarget(e, p) {
        const r = O.applyPut(this.tracker, p);
        if (!r) return;
        this.setTracker(r.tracker);
        p.done = r.done;
      },
      /** Hit Points and temporary ones the turn gives, as rows on a log entry (O.turnRows). */
      gainRows(rows) { return rows.map((r) => ({ rider: true, title: r.name, text: r.text, n: r.n || 0, temp: r.temp, canHealMe: true, others: true })); },
      /** The damage type picked for Arcane Cascade, and the spell and type for Spell Crash. */
      cascadeTypes(c) { const l = O.cascadeTypes(c.o, c.step ? this.tracker : this.shown); return l && l.length > 1 ? l : null; },
      pickOf(o) { return this.activityPick[o.id] || {}; },
      setPick(o, x) { this.activityPick = Object.assign({}, this.activityPick, { [o.id]: Object.assign({}, this.activityPick[o.id], x) }); },
      crashOf(o) { return O.crashUse(o, this.character, this.shown && this.shown.spells, this.activityPick[o.id]); },
      performText(o) {
        const d = O.performDc(o, this.character, this.tracker);
        return 'Performance' + (d ? ', DC ' + (this.manualDc() || d.dc) + (this.manualDc() ? ' (typed)' : ' (' + d.why + ')') : '');
      },
      /** Lingering or Fortissimo Composition's check: what the next composition gets, or the Focus Point back. */
      performResult(e, degree) {
        const o = this.optionOf(e.perform), r = O.performed(o, this.character, this.tracker, degree, e.refunded);
        e.refunded = r.refunded;
        if (!r.text) return;
        this.setTracker(r.tracker);
        e.outcome = { label: DEGREE_LABEL[degree], cls: degree.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase()), text: r.text, applied: [] };
      },
      tempOf(o) { return O.tempOf(o, this.character, this.castRank[o.id]); },
      thrallText(t) {
        const some = (n) => n + (n === 1 ? ' thrall' : ' thralls');
        return [t.kill ? 'destroys ' + some(t.kill) + (t.onHit ? ' on a hit' : '') : '', t.make ? 'makes ' + some(t.make) : '', !t.kill && !t.make && t.need ? 'uses one' : ''].filter(Boolean).join(', ') + (t.heal ? ', and you regain ' + t.heal + ' HP' : '');
      },
      setThrallPick(c, n) { this.activityPick = Object.assign({}, this.activityPick, { [c.o.id]: Object.assign({}, this.activityPick[c.o.id], { thralls: Number(n) }) }); },
      /** Create Thrall's Command: the new thrall Strikes at once, for no action of its own. */
      thrallStrikeFree(e) {
        const c = this.cardsNow.find((x) => x.o.id === 'thrall:strike');
        if (!c) return;
        e.freeStrike = false;
        this.use(c, undefined, { free: true });
      },
      /** The conditions the save result picked puts on the target, in one click; the target's Send passes them to the GM. */
      saveCondsOf(e) {
        const o = e.targetRoll && !e.condsOn && this.optionOf(e.spellId);
        return o && this.targets.some((t) => t.id === e.targetRoll.id && !t.dead) ? O.saveConditions(e.lines ? Object.assign({}, o, { results: e.lines }) : o, e.targetRoll.degree, e.castRank) : [];
      },
      condsText(list) { return list.map((c) => this.conditionLabel(c.penalty ? { mods: c.penalty, label: c.label } : { key: c.add, value: c.value })).join(', '); },
      putSaveConds(e) {
        const list = this.saveCondsOf(e);
        if (!list.length) return;
        const res = O.putOnTarget(this.tracker, e.targetRoll.id, list);
        this.setTracker(res.tracker);
        e.condsOn = (res.applied.length ? res.applied.join(', ') : 'Already') + ' on ' + e.targetRoll.name;
      },
      /** Life Tap: the Hit Points drained takes (its value for each of the creature's levels), times the card's tap. */
      tapOf(e) {
        const d = e.tap && e.targetRoll && (O.saveConditions(this.optionOf(e.spellId), e.targetRoll.degree, e.castRank).find((c) => c.add === 'drained') || {}).value;
        return d ? { drained: d, n: Math.max(0, parseInt(e.tapLevel, 10) || 0) * d * e.tap } : null;
      },
      takeTemp(r) {
        const typed = this.hpInput;
        this.hpInput = String(r.temp);
        this.applyHp('temp');
        this.hpInput = typed;
        r.took = true;
      },
      adjustAttacks(by) {
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.turn.attacks = Math.max(0, (tr.turn.attacks || 0) + by);
        this.setTracker(tr);
      },
      /** A skill's proficiency rank on a skill action's card: 'U', 'T', 'E', 'M', 'L', or null when not known. */
      rankOf(c) {
        const skill = (c.view && c.view.roll && c.view.roll.skill) || c.o.skill;
        return skill && !c.o.strike && !c.o.spell ? C.skillRank(this.character, skill) : null;
      },
      rankTip(r) { return { U: 'Untrained', T: 'Trained', E: 'Expert', M: 'Master', L: 'Legendary' }[r] || ''; },
      /** A Strike off your turn, from the Reactions column: spends your reaction and rolls with no multiple attack penalty,
       * or with a readied Strike's. */
      rollOffTurn(s, readied) {
        this.strikeD20s(s.o, [{ label: s.o.name + (readied ? ' readied Strike' : ' reaction Strike'), bonus: s.roll.bonus }], (pre) => this.rollOffTurnNow(s, readied, pre && pre[0]), { ok: true, hl: true });
      },
      rollOffTurnNow(s, readied, pre) {
        const o = s.o;
        const e = this.rollCheck(o.name + (readied ? ' (readied Strike)' : ' (reaction)'), s.roll, o, false, null, false, pre);
        Object.assign(e, { damage: this.strikeViewsNow[o.id].damage, damageWhy: O.modLine(this.strikeViewsNow[o.id].mods || []), strikeName: o.name, attack: true, offTurnOk: true });
        if (e.degree) this.attackResult(e, o, e.degree);
        let tr = JSON.parse(JSON.stringify(this.tracker));
        tr = O.spendEffects(tr, O.rollTargets(o, this.ctxNow), this.character);
        tr.turn.reactionUsed = true;
        if (readied) delete tr.readied;
        if (O.stratagemFits(o, tr)) O.dropStratagem(tr);
        const before = this.tracker, useId = Date.now() + Math.random();
        Object.assign(tr, O.spendShots(tr, this.character, [o], { keepItems: !this.prefs.autoItemCount, keepStance: !this.prefs.autoStance, countAmmo: !this.prefs.waveAmmo, useId }));
        this.setTracker(tr);
        this.noteShots(before, [o], [e], useId);
      },
      dropReadied() { const tr = JSON.parse(JSON.stringify(this.tracker)); delete tr.readied; this.setTracker(tr); },
      toggleReaction() { const tr = JSON.parse(JSON.stringify(this.tracker)); tr.turn.reactionUsed = !tr.turn.reactionUsed; this.setTracker(tr); },

      /* ---------- Conditions and states ---------- */
      addCond() {
        if (!this.condPick) return;
        const tr = JSON.parse(JSON.stringify(this.tracker));
        const existing = tr.conditions.find((c) => c.key === this.condPick);
        const def = O.CONDITION_LIST.find((c) => c.key === this.condPick);
        tr.conditions = existing && def.valued ? O.setConditionValue(tr.conditions, existing.key, existing.value + 1) : O.addCondition(tr.conditions, this.condPick, 1);
        this.condPick = '';
        this.setTracker(tr);
      },
      bumpCond(c, d) {
        const def = O.CONDITION_LIST.find((x) => x.key === c.key);
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.conditions = def && def.valued ? O.setConditionValue(tr.conditions, c.key, (c.value || 1) + d) : d < 0 ? O.removeCondition(tr.conditions, c.key) : tr.conditions;
        this.setTracker(tr);
      },
      /** A condition's timer, from the picker on its row. "Your next turn" counts from whether it is your turn now. */
      setUntil(c, choice) {
        const tr = JSON.parse(JSON.stringify(this.tracker));
        const keep = c.until && c.until.from;
        tr.conditions = O.setUntil(tr.conditions, c.key, O.untilFor(choice, O.isMyTurn(this.tracker), keep));
        this.setTracker(tr);
      },
      untilText(u) { return O.untilText(u); },
      /** A condition chip: a click puts it on or raises it by 1; a right-click (a long press on a touch screen) lowers it
       * by 1 or takes it off. */
      quickCond(key, lower) {
        const def = O.CONDITION_LIST.find((x) => x.key === key);
        const had = this.tracker.conditions.find((c) => c.key === key);
        if (lower && !had) return;
        if (!lower && had && !(def && def.valued)) return;
        const tr = JSON.parse(JSON.stringify(this.tracker));
        if (lower) tr.conditions = def && def.valued && (had.value || 1) > 1 ? O.setConditionValue(tr.conditions, key, had.value - 1) : O.removeCondition(tr.conditions, key);
        else tr.conditions = had ? O.setConditionValue(tr.conditions, key, (had.value || 1) + 1) : O.addCondition(tr.conditions, key, 1);
        this.setTracker(tr);
      },
      /** Opens the palette over the page, under the conditions (above them if there isn't room), as wide as the panel:
       * the side column scrolls, and would cut it off. */
      toggleCondPalette(ev) {
        if (this.condPalette) { this.condPalette = null; return; }
        const box = ev.currentTarget.closest('.cchips').getBoundingClientRect(), btn = ev.currentTarget.getBoundingClientRect();
        const width = Math.max(box.width + 24, 250), left = Math.max(6, Math.min(box.left, window.innerWidth - width - 6));
        const tall = Math.ceil(O.CONDITION_LIST.length / Math.max(1, Math.floor((width - 20) / 100))) * 24 + 16;
        const below = window.innerHeight - btn.bottom - 8, above = btn.top - 12;
        // below if it fits there, else above if it fits there, else the roomier side (it scrolls); from the bottom bar,
        // always above, over the cards
        const up = !!ev.currentTarget.closest('.foot-bar:not(.top)');
        this.condPalette = !up && (below >= tall || (above < tall && below >= above))
          ? { left: left + 'px', width: width + 'px', top: btn.bottom + 4 + 'px', maxHeight: below - 4 + 'px' }
          : { left: left + 'px', width: width + 'px', bottom: window.innerHeight - btn.top + 4 + 'px', maxHeight: btn.top - 12 + 'px' };
      },
      condChipTip(ch) {
        const how = ch.on ? (ch.valued ? 'Click to raise it, right-click or long-press to lower it.' : 'Right-click or long-press to take it off.') : 'Click to put it on.';
        return (ch.auto ? 'Brought on by another condition. ' : '') + ch.tip + ' ' + how;
      },
      dropCond(c) { const tr = JSON.parse(JSON.stringify(this.tracker)); tr.conditions = O.removeCondition(tr.conditions, c.key); this.setTracker(tr); },
      toggleState(key) {
        if (key === 'shieldRaised' && !this.tracker.states.shieldRaised && !this.loadoutNow.shield) {
          this.flash(this.loadoutNow.buckler ? 'Your buckler hand is holding a weapon: free it to raise the buckler.' : 'Draw your shield first (Hands panel).');
          return;
        }
        if (key === 'stratagem') { this.setTracker(O.dropStratagem(JSON.parse(JSON.stringify(this.tracker)))); return; }
        if (key === 'aura') { this.setTracker(O.setAura(this.tracker, this.character, !this.tracker.states.aura)); return; }
        if (/^spark:/.test(key)) { this.setTracker(O.setSpark(this.tracker, this.character, this.tracker.states[key] ? '' : key.slice(6))); return; }
        if (/^stance:/.test(key)) { this.setTracker(O.setStance(this.tracker, this.character, this.tracker.states[key] ? null : this.optionOf(key.slice(7)))); return; }
        const tr = JSON.parse(JSON.stringify(key === 'cascade' && !this.tracker.states.cascade ? O.setStance(this.tracker, this.character, null) : this.tracker)); tr.states[key] = !tr.states[key]; this.setTracker(tr);
      },

      /* ---------- The Gear tab: every change goes in the layer over the import, with Undo ---------- */
      bulkText: G.bulkText,
      gearChange(tr) { if (tr !== this.tracker) this.setTracker(tr); },
      setGearCount(i, n, ev) {
        const typed = ev ? ev.target.value : n;
        if (typed === '' || !Number.isFinite(Number(typed))) { if (ev) ev.target.value = i.n; return; }
        this.gearChange(O.setGearCount(this.tracker, this.character, i.key, typed));
        // the box keeps what was typed when that comes to the same count ("-3" at 0)
        if (ev) { const now = G.itemsOf(this.character, this.tracker).find((x) => x.key === i.key); ev.target.value = now.n; }
      },
      /* ---------- Your gear and a file imported again ---------- */
      diffPick(r) { return this.gearDiff.picks[r.id] || 'mine'; },
      /** Closing the window keeps yours, which is already so; Done puts in what was picked (one Undo takes it back). */
      settleGear(all) {
        const d = this.gearDiff, picks = all ? Object.fromEntries(d.rows.map((r) => [r.id, all])) : d.picks, n = d.rows.filter((r) => (picks[r.id] || 'mine') !== 'mine').length;
        this.gearDiff = null;
        if (!n || this.activeId !== d.id) return;
        const s = G.settle(d.before, d.full, d.rows, picks);
        this.setTracker(Object.assign({}, this.tracker, { gear: s.gear, held: s.held, dropped: s.dropped, turn: Object.assign({}, this.tracker.turn, { ammo: (s.turn || {}).ammo }) }));
        this.flash('Gear settled: ' + n + ' as the file has ' + (n === 1 ? 'it' : 'them') + '. Undo goes back to yours.');
      },
      /* ---------- The catalogue ---------- */
      async openCatalog() {
        this.catalog = { search: this.gearSearch.trim(), kind: '', level: '', common: false, shown: 40, n: {}, price: {}, percent: 100, open: '', ready: false, error: '', pages: '' };
        this.$nextTick(() => { const el = document.querySelector('.cat-box .fx-search'); if (el) el.focus(); });
        try {
          CATALOG.list = (await loadLibs()).gear;
          if (this.catalog) this.catalog.ready = true;
        } catch (e) { if (this.catalog) this.catalog.error = 'Could not load the item list (' + e.message + '). Close this and try again.'; }
      },
      /** Gets the list of Archives pages for a pasted link. catalog.pages: 'loading', 'ready' or 'failed'. */
      async readPages() {
        const cat = this.catalog;
        if (!cat || cat.pages === 'loading' || cat.pages === 'ready') return;
        cat.pages = 'loading';
        try { await loadPages(); this.pagesIn = true; cat.pages = 'ready'; } catch (e) { cat.pages = 'failed'; }
      },
      /** Adds the row's item to your gear, paid for from your coins or not. */
      async addGear(row, paid) {
        let book;
        try { book = C.bookEntry(row.r.name, await loadLibs()); } catch (e) { this.flash('Could not load the item list (' + e.message + ').'); return; }
        const before = G.sameAs(this.character, this.tracker, row.r), res = paid ? G.buy(this.tracker, this.character, row.r, row.n, row.cost) : G.add(this.tracker, this.character, row.r, row.n);
        if (res.error || !res.key) { this.flash(res.error || 'Nothing added.'); return; }
        // the record first, so the item is whole as it appears
        if (!before) this.gearBook = Object.assign({}, this.gearBook, { [row.r.name]: book });
        this.setTracker(res.tracker);
        const i = this.gearView.items.find((x) => x.key === res.key), at = this.gearView.places.find((p) => p.key === i.place);
        this.flash((paid ? 'Bought ' : 'Added ') + (row.n > 1 ? row.n + ' ' : '') + row.r.name + (paid ? ' for ' + G.moneyText(res.cost) : '') + ': ' + (before ? 'you have ' + i.n + ' now.' : at.label.toLowerCase() + '.'));
      },
      /* ---------- The GM's shops and loot containers ---------- */
      async openShopWin(id) {
        this.shopWin = { tab: id || (this.stalls[0] || {}).id || '', n: {}, open: '', search: '', dice: {}, ready: false, error: '', note: '' };
        this.$nextTick(() => { const el = document.querySelector('.shop-box .fx-search, .shop-box .stall-tabs .on'); if (el) el.focus(); });
        try {
          CATALOG.libs = await loadLibs();
          // the Archives' pages only help to tell items apart: without them the names do
          try { await loadPages(); this.pagesIn = true; } catch (e) { /* by name */ }
          if (this.shopWin) this.shopWin.ready = true;
        } catch (e) { if (this.shopWin) this.shopWin.error = 'Could not load the item list (' + e.message + '). Close this and try again.'; }
      },
      pickStall(id) { Object.assign(this.shopWin, { tab: id, n: {}, open: '', search: '', note: '' }); },
      /** The arrow keys on the tabs. */
      nextStall(by) {
        const n = this.stalls.length, i = this.stalls.findIndex((s) => s.id === this.stall.id);
        this.pickStall(this.stalls[(i + by + n) % n].id);
        this.$nextTick(() => { const el = document.querySelector('.stall-tabs .on'); if (el) el.focus(); });
      },
      /** A line for the window, or a passing one when it is closed. */
      tellMarket(text) { if (this.shopWin) this.shopWin.note = text; else if (text) this.flash(text); },
      setShopCount(r, ev) { const n = Math.max(1, Math.min(r.most, Math.trunc(Number(ev.target.value)) || 1)); this.shopWin.n[r.x.id] = n; ev.target.value = n; },
      /** Asks the GM Aid, which keeps the stock. The coins go, and the item comes, once it says yes (shopAnswer). */
      buyFromShop(r) {
        if (r.short) return;
        const id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!this.linker.send({ type: 'buy', id, tokenId: this.myToken.id, shop: this.shop.id, item: r.x.id, n: r.n, cp: r.x.cp, from: this.character.name })) { this.shopWin.note = 'Not linked just now: nothing was bought.'; return; }
        this.shopBuys[id] = { who: this.activeId, x: r.x, is: r.is, n: r.n, cp: r.x.cp, shop: this.shop.name };
        this.shopWait = id;
        this.shopWin.note = '';
        setTimeout(() => {
          if (this.shopWait !== id) return;
          this.shopWait = '';
          if (this.shopWin) this.shopWin.note = 'No answer from the GM Aid about ' + r.x.name + ', so nothing was bought. If it says yes later, you get it then: ask the GM before trying again.';
        }, GM_WAIT);
      },
      async shopAnswer(m, said) {
        if (m.ok !== false && m.status !== 'applied') return;              // on its way
        const b = this.shopBuys[m.id], what = (b.n > 1 ? b.n + ' ' : '') + b.is.name;
        delete this.shopBuys[m.id];
        const done = () => { if (this.shopWait === m.id) this.shopWait = ''; };
        if (m.ok === false) { done(); this.tellMarket('Not bought: ' + (said || 'the GM Aid said no.')); return; }
        const book = await this.bookFor(b.is);
        done();
        const res = b.who !== this.activeId || !this.tracker ? { error: 'another character was shown.' } : SHP.buy(this.tracker, this.character, b.is, b.n, b.cp);
        if (res.error) {
          // sold there and not taken in here: the player has to know, as the GM's list says they have it
          this.addLog({ title: 'The shop sold you ' + what, sub: 'It isn\'t in your gear yet: ' + res.error + ' Add it in the Gear tab, and take ' + G.moneyText(b.cp * b.n) + ' off your coins.' });
          this.flash('The shop sold you ' + what + ', but it isn\'t in your gear: see the rolls.');
          return;
        }
        this.keepItem(res, b.is, book);
        this.addLog({ title: 'Bought ' + what, sub: G.moneyText(b.cp * b.n) + ' at ' + b.shop + '. It is in your gear. To return it, press Undo and tell the GM, who puts it back in the shop.' });
        if (this.shopWin) delete this.shopWin.n[b.x.id];
        this.tellMarket('Bought ' + what + ' for ' + G.moneyText(b.cp * b.n) + '.');
      },
      /** What gearBook keeps of an item from the GM (SHP.resolve's), and of the spell in a wand: { name: record }, or null while the lists can't be had (fillBook gets it later). */
      async bookFor(is) {
        try { const libs = await loadLibs(), names = [is.name].concat(this.isWand(is) ? 'spell:' + is.spell.name : []); return Object.fromEntries(names.map((n) => [n, C.bookEntry(n, libs)])); } catch (e) { return null; }
      },
      isWand(is) { return !!is.spell && /^Wand /.test(is.name); },
      /** Puts it in your gear for good: the record first, so the item is whole as it appears. res: SHP.buy's or SHP.take's. */
      keepItem(res, is, book) {
        if (book) this.gearBook = Object.assign({}, this.gearBook, book);
        this.setTracker(this.isWand(is) && res.key ? SV.setWand(res.tracker, res.key, is.spell.name, is.rank) : res.tracker);
      },
      /* ---------- Loot: you roll, the GM Aid says what is in that slot ---------- */
      lootSigOf(boxId) {
        const b = this.boxes.find((x) => x.id === boxId), key = this.myToken && OB.linkOf(this.myToken);
        return b ? JSON.stringify([b.finds.filter((f) => f.key === key).map((f) => f.id), b.rolled.filter((r) => r.key === key).map((r) => r.n)]) : '';
      },
      pickDie(d, by) { const w = this.shopWin, id = this.box.id; w.dice = Object.assign({}, w.dice, { [id]: SHP.addDie(w.dice[id], d, by) }); },
      async rollLoot() {
        const l = this.loot, b = this.box;
        if (!l || l.stop || l.find) return;
        const dice = l.dice.text, tokenId = this.myToken.id, wait = this.lootAsk = { id: '', box: b.id, was: this.lootSigOf(b.id) };
        this.tellMarket('');
        let r;
        try { r = await this.rollWith('Loot: ' + b.name, (rng) => Dice.roll(dice, rng), 0, { ok: true }); } catch (e) { this.lootAsk = null; this.flash('The roll went wrong: ' + e.message); return; }
        this.addLog({ title: 'Loot roll: ' + b.name, sub: dice + ' [' + r.parts.map((p) => p.rolls.join(', ')).join('; ') + ']' + (r.dicePlus ? ' \u00b7 Dice+' : ''), total: r.total });
        this.askLoot({ kind: 'roll', dice, total: r.total }, wait, tokenId, 'You rolled ' + r.total + '. ');
      },
      /** what: 'take' or 'leave'. Taken, it comes with the GM Aid's next word (takeGifts). */
      decideLoot(what) {
        const f = this.loot && this.loot.find, b = this.box;
        if (!f || this.lootAsk) return;
        this.askLoot({ kind: what, find: f.id }, { box: b.id, was: this.lootSigOf(b.id) }, this.myToken.id, what === 'leave' ? 'You left ' + f.x.name + ' where it was.' : '');
      },
      askLoot(what, wait, tokenId, said) {
        const id = 'l' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!this.linker || !this.linker.send(Object.assign({ type: 'looting', id, tokenId, box: wait.box, from: this.character ? this.character.name : '' }, what))) { this.lootAsk = null; this.tellMarket(said + 'Not linked just now: tell the GM.'); return; }
        this.lootAsk = { id, box: wait.box, was: wait.was };
        this.lootSaid = Object.assign({}, this.lootSaid, { [id]: said });
        setTimeout(() => {
          if (this.lootAsk && this.lootAsk.id === id) this.lootAsk = null;
          if (this.lootSaid[id] === undefined) return;
          delete this.lootSaid[id];
          this.tellMarket((what.kind === 'roll' ? said : '') + 'No answer from the GM Aid: tell the GM.');
        }, GM_WAIT);
      },
      lootAnswer(m, said) {
        if (m.ok !== false && m.status !== 'applied') return;              // on its way
        const first = this.lootSaid[m.id];
        delete this.lootSaid[m.id];
        if (m.ok === false && this.lootAsk && this.lootAsk.id === m.id) this.lootAsk = null;
        this.tellMarket((m.ok === false && !/^You rolled/.test(first) ? '' : first) + (m.ok === false ? said || 'The GM Aid said no.' : said));
      },
      /** What waits on your token for your gear, taken from a container or given by the GM: in, each once, and the GM Aid told. */
      async takeGifts() {
        const key = this.giftKey;
        if (!key || this._gifts) return;
        this._gifts = true;
        try {
          const who = this.activeId, tok = this.myToken, gifts = OB.giftsOf(tok), fresh = gifts.filter((g) => !this.giftsGot.includes(g.id));
          if (fresh.length) {
            const libs = await loadLibs();
            try { await loadPages(); this.pagesIn = true; } catch (e) { /* by name */ }
            const is = SHP.resolve(fresh, libs, this.pagesIn ? CATALOG.pages : null), books = {};
            for (const g of fresh) books[g.id] = SHP.coinsIn(g.name) ? null : await this.bookFor(is[g.id]);
            if (this.activeId !== who || !this.tracker) return;            // (another character now: this one's wait till they are shown again)
            for (const g of fresh) this.putGift(g, is[g.id], books[g.id]);
          }
          this.tellGifts(gifts.map((g) => g.id), tok.id, 0);
        } catch (e) { this.flash('Something from the GM waits for your gear: the item list could not be loaded (' + e.message + '). Reload the page to try again.'); }
        finally { this._gifts = false; if (this.giftKey !== key) this.takeGifts(); }
      },
      putGift(g, is, book) {
        const what = (is.per > 1 ? is.per + ' ' : '') + is.name, res = SHP.take(this.tracker, this.character, is), from = g.from ? 'From ' + g.from + '. ' : '';
        this.giftsGot = this.giftsGot.concat(g.id).slice(-300);
        if (res.error) { this.addLog({ title: 'You got ' + what, sub: from + 'It isn\'t in your gear: ' + res.error + ' Write it down.' }); this.tellMarket('You got ' + what + ', but it isn\'t in your gear: ' + res.error); this.save(); return; }
        this.keepItem(res, is, book);
        this.addLog({ title: 'You got ' + what, sub: from + (res.key ? 'It is in your gear.' : 'It is with your coins.') + ' To give it back, press Undo and tell the GM.' });
        this.tellMarket('You got ' + what + ': it is ' + (res.key ? 'in your gear.' : 'with your coins.'));
      },
      /** Tells the GM Aid those are in, again while they still wait on the token. */
      tellGifts(gifts, tokenId, tries) {
        if (this.linker) this.linker.send({ type: 'looting', kind: 'got', id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), tokenId, gifts, from: this.character ? this.character.name : '' });
        clearTimeout(this._giftTimer);
        this._giftTimer = setTimeout(() => { const t = this.myToken; if (tries < 5 && t && t.id === tokenId && OB.giftsOf(t).some((g) => gifts.includes(g.id))) this.tellGifts(gifts, tokenId, tries + 1); }, GM_WAIT);
      },
      setCatalogCount(row, ev) { const n = Math.max(1, Math.min(999, Math.trunc(Number(ev.target.value)) || row.per)); this.catalog.n[row.r.name] = n; delete this.catalog.price[row.r.name]; ev.target.value = n; },
      /** What the player pays for a row, typed over the list's price: for the whole count. Emptied, it is the list's again. */
      setCatalogPrice(row, ev) { this.catalog.price[row.r.name] = ev.target.value.trim(); this.$nextTick(() => { const x = this.catalogRows.find((y) => y.r === row.r); if (x) ev.target.value = x.priceText; }); },
      moneyText(cp) { return G.moneyText(cp); },
      /** After a link that led nowhere: an empty search, ready to type in. */
      searchInstead() { Object.assign(this.catalog, { search: '', shown: 40 }); this.$nextTick(() => { const el = document.querySelector('.cat-box .fx-search'); if (el) el.focus(); }); },
      /** An item's page on the Archives of Nethys (AR.urlFor), looked up without the runes in its name. Until the list is here, and where it can't be had, a search. */
      archivesUrl(i) { return AR.urlFor(this.pagesIn ? CATALOG.pages : null, [i.plain || i.name, i.of, i.name]); },
      /** An item was opened: its link wants the list. */
      wantPages() { if (!this.pagesIn) loadPages().then(() => { this.pagesIn = true; }).catch(() => {}); },
      /** Takes an added item off the list, out of your hands first. */
      removeGear(i) {
        this.gearChange(G.remove(O.setGearCount(this.tracker, this.character, i.key, 0), this.character, i.key));
        this.flash(i.name + ' is off your list. Undo brings it back.');
      },
      /** Gets the records of added items that aren't kept here (a backup from another browser) or are an older version's. */
      async fillBook() {
        const wants = this.bookWants ? this.bookWants.split('\n') : [];
        if (!wants.length) return;
        try {
          const libs = await loadLibs(), got = {};
          for (const n of wants) got[n] = C.bookEntry(n, libs);
          this.gearBook = Object.assign({}, this.gearBook, got);
          this.save();
        } catch (e) { this.flash('Could not load the rules data (' + e.message + '): the items you added show only their names.'); }
      },
      /* Dragging in the Gear tab: gearDrag = { key, over } while an item is on its way to a place, a bag or your hands. A phone has the menus. */
      gearDragStart(i, ev) {
        if (/^(?:INPUT|SELECT)$/.test((document.activeElement || {}).tagName) && ev.currentTarget.contains(document.activeElement)) document.activeElement.blur();
        this.gearDrag = { key: i.key, over: null };
        if (ev.dataTransfer) { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', i.name); }
      },
      dragged() { return this.gearDrag && this.gearView ? this.gearView.items.find((i) => i.key === this.gearDrag.key) : null; },
      /** Whether the dragged item can go there: a place its menu offers, your hands, or from them to the ground. */
      canDrop(to) {
        const i = this.dragged();
        if (!i) return false;
        const r = this.gearRowFor(i);
        if (to === 'held') return !!r && i.n > 0 && r.held === null;
        if (to === 'ground') return !!r && r.held !== null && !r.buckler;
        return !i.ground && (i.held || i.place !== to) && this.placesFor(i).some((p) => p.key === to);
      },
      gearOver(to, ev) {
        if (!this.canDrop(to)) return;
        ev.preventDefault(); ev.stopPropagation();
        if (this.gearDrag.over !== to) this.gearDrag.over = to;
      },
      gearDrop(to, ev) {
        const i = this.dragged(), ok = this.canDrop(to);
        if (!ok) return;
        ev.preventDefault(); ev.stopPropagation();
        this.gearDrag = null;
        const r = this.gearRowFor(i);
        if (to === 'held') { this.changeHands('draw', r, r.hold); return; }
        if (to === 'ground') { this.changeHands('drop', r); return; }
        if (i.place !== to) this.moveGear(i, to);
        if (i.held) this.changeHands('stow', this.gearRowFor(i) || r);
      },
      /** A button's action cost for a hand change: nothing with "Change without spending actions" on. */
      handCost(g, pickUp) { return this.handsFree ? '' : this.glyph(pickUp ? 1 : g.cost); },
      drawTip(g) { return (g.dropped ? 'Pick it up: Interact' : g.bag ? 'Get it out of your ' + g.bag + ': both hands free' + (g.cost > 1 ? ', and the pack comes off first (two Interacts)' : ', an Interact') : 'Draw it: Interact'); },
      stowTip(g) { return g.bag ? 'Put it back in your ' + g.bag + ': your other hand too' + (g.cost > 1 ? ', and the pack comes off first (two Interacts)' : ', an Interact') : 'Put it away: Interact'; },
      /** Draws what was picked in the Hands panel's menu, which goes back to its first line. */
      drawPicked(ev) {
        const g = this.gearRows.find((r) => r.id === ev.target.value);
        ev.target.value = '';
        if (g) this.changeHands('draw', g, g.hold);
      },
      /** Where this character's weapon, armor and save bonuses come from: their level (Automatic Bonus Progression) or runes. */
      setAbp(on) { this.gearChange(RC.setAbp(this.tracker, this.character, on)); },
      moveGear(i, place) {
        if (!i.armor || place !== 'worn' || i.place === 'worn') { this.gearChange(G.move(this.tracker, this.character, i.key, place)); return; }
        const w = G.wear(this.tracker, this.character, i.key);
        this.gearChange(w.tracker);
        this.flash('You wear ' + i.name + (w.off.length ? ' in place of ' + w.off.join(' and ') : '') + '. Putting armor on takes ' + (i.armor.category === 'medium' || i.armor.category === 'heavy' ? '5 minutes.' : i.armor.category === 'light' ? '1 minute.' : 'a moment.'));
      },
      /** What an armor or a shield you added does, for the open item. */
      suitLine(i) {
        const a = i.armor, s = i.shield, n = (x) => this.signed(x);
        if (s) return n(s.ac) + ' AC while raised' + (s.hardness ? ', Hardness ' + s.hardness : '') + (s.hp ? ', ' + s.hp + ' HP (broken at ' + Math.floor(s.hp / 2) + ')' : '') + (s.speedPenalty ? ', ' + n(s.speedPenalty) + ' ft to your Speed while you hold it' : '') + '.';
        const str = ((this.character.sheet || {}).abilityMods || {}).str || 0;
        return n(a.ac) + ' AC' + (a.dexCap !== undefined ? ', at most ' + n(a.dexCap) + ' Dexterity' : '') + (a.checkPenalty ? ', check penalty ' + n(a.checkPenalty) : '') + (a.speedPenalty ? ', ' + n(a.speedPenalty) + ' ft to your Speed' : '')
          + (Number.isFinite(a.strength) && (a.checkPenalty || a.speedPenalty) ? '. Strength ' + n(a.strength) + ' takes the check penalty off and 5 ft of the Speed penalty: you have ' + n(str) : '') + '.';
      },
      investGear(i) {
        const r = G.invest(this.tracker, this.character, i.key, !i.invested);
        if (r.error) this.flash(r.error); else this.gearChange(r.tracker);
      },
      setGearBulk(i, v) { this.gearChange(G.setBulk(this.tracker, this.character, i.key, v === '' ? null : Number(v))); },
      resetGear(i) { this.gearChange(G.reset(this.tracker, i.key)); this.flash(i.name + ' is as your import has it.'); },
      setCoin(k, ev) {
        if (ev.target.value !== '') this.gearChange(G.setCoin(this.tracker, this.character, k, ev.target.value));
        ev.target.value = this.gearView.coins[k];
      },
      /** The item as the hands know it (its buttons are the Hands panel's), or null for what isn't held: armor. */
      gearRowFor(i) { return this.gearRows.find((r) => r.id === G.idOf(i)) || null; },
      /** Where an item can go: a bag doesn't go in a bag. */
      placesFor(i) { return this.gearView.places.filter((p) => !/^in:/.test(p.key) || !this.character.gear.bags.some((b) => b.id === i.key)); },
      importTip(i) {
        const at = (this.gearView.places.find((p) => p.key === i.imported.place) || { label: 'elsewhere' }).label;
        return 'Your import has ' + i.imported.n + ', ' + (/^in:/.test(i.imported.place) ? 'in ' : '') + at.toLowerCase() + (i.imported.invested ? ', invested' : '') + '. Open the item to go back to that.';
      },
      gearFacts(i) {
        return [i.kind && this.cap(i.kind === 'backpack' ? 'container' : i.category || i.kind), i.level ? 'level ' + i.level : '', i.rarity, i.price, i.usage, (i.traits || []).join(', ')].filter(Boolean).join(' \u00b7 ');
      },
      /** Where an added weapon's numbers come from: [{ name, attack, damage }] in words, for the open item and its Strike card. */
      howText(name, bonus, damage, how) {
        const sum = (parts, prof) => parts.map((p) => p.label + ' ' + this.signed(p.value) + (prof && p.label === 'Proficiency' ? ' (' + this.profText(prof) + ')' : '')).join(', ');
        const dice = damage.map((d) => d.formula + ' ' + (d.persistent && d.type !== 'bleed' ? 'persistent ' : '') + d.type + (d.label ? ' (' + d.label + ')' : '')).join(' + ');
        const from = [how.dice > 1 && /^\d+d/.test((damage[0] || {}).formula || '') ? how.dice + ' dice from ' + (how.abp ? 'your level (ABP)' : 'its striking rune') : '', sum(how.flat)].filter(Boolean);
        const p = how.prof, untrained = p.rank === 0 ? 'untrained, so no proficiency' : '';
        return { name, attack: p.rank === null ? '' : 'Attack ' + this.signed(bonus) + ': ' + ([untrained, sum(how.attack, p)].filter(Boolean).join(', ') || 'nothing added') + '.',
          damage: 'Damage ' + (p.rank === null ? dice.replace(/^(\d+d\d+)[+-]\d+/, '$1') + ', before your modifiers.' : dice + (from.length ? ': ' + from.join(', ') + '.' : '.')) };
      },
      /** The lines under an item about its Strikes: an added weapon's own, or what other runes make of the file's (recalc.js reforge). */
      runeLines(ch, i) {
        const now = (ch.gear.items.find((x) => x.key === i.key) || i).numbers;
        if (i.added && now) return now.map((n) => this.howText(now.length > 1 ? n.name : '', n.bonus, n.damage, n.how));
        return ((ch.runed || {})[i.key] || []).map((n) => this.runedText(n.name, n.bonus, n.damage, n.was));
      },
      runedText(name, bonus, damage, was) {
        const dice = (list) => list.map((d) => d.formula + ' ' + (d.persistent && d.type !== 'bleed' ? 'persistent ' : '') + d.type + (d.label ? ' (' + d.label + ')' : '')).join(' + ');
        const a = dice(damage), b = dice(was.damage), hit = Number.isFinite(bonus);
        return { name, attack: hit ? 'Attack ' + this.signed(bonus) + (bonus !== was.bonus ? ' (your file: ' + this.signed(was.bonus) + ')' : ', as in your file') + '.' : '', damage: a ? 'Damage ' + a + (a !== b ? ' (your file: ' + b + ')' : ', as in your file') + '.' : '' };
      },
      /** What a Strike's rolls start from, for the taken-apart bonus. */
      baseSays(e) {
        const id = e.strikeId || '', o = id && this.character && this.character.options.find((x) => x.id === id);
        const w = this.character && this.character.worn, x = e.stat && w && !w.off && w.stats[e.stat];
        if (x) return 'your sheet\'s, with ' + this.signed(x.gain) + ' ' + (x.from.length ? 'from ' + x.from.join(', ') : 'for ' + x.lost.join(', ') + ' taken off');
        return /^gear:/.test(id) ? 'worked out from your gear' : o && o.strike && o.strike.runed && o.strike.runed.up ? 'your sheet\'s, with its new rune' : 'on your sheet';
      },

      /* ---------- Worn items' bonuses ---------- */
      /** An item's bonuses, for the open item: [{ text, sub }]. */
      bonusLines(i) {
        const says = { on: '', off: i.investable && !i.invested ? 'counts once you wear it and it is invested' : 'counts once you wear it', abp: 'doesn\'t count: your level gives these (Automatic Bonus Progression)', when: 'only sometimes: its text says when', hand: 'only while you use it, so add it yourself', told: 'the app has no number for this' };
        const words = (t) => this.cap(t.replace(/^lore-(.+)$/, '$1-lore').replace(/-check$/, '').replace('saving-throw', 'saves').replace(/^choice$/, 'your choice').replace(/-/g, ' ')), best = this.character.itemBonuses || {};
        return RC.bonusesOn(this.character, i, this.abpView.on).map((b) => {
          let sub = says[b.state];
          if (b.state === 'on' && !this.prefs.autoGear && (i.added || i.changed)) sub = 'would count, but "My gear changes my numbers" is off';
          else if (b.state === 'on') {
            const has = b.to.filter((k) => !/-speed$/.test(k)).map((k) => (k === 'ac' || k === 'perception' || /^(fortitude|reflex|will)$/.test(k) ? best[k] : (best.skills || {})[k]) || 0), top = Math.max(0, ...has);
            sub = b.value < 0 ? 'counted' : has.length && top > b.value ? 'your +' + top + ' from something else is better' : has.length && has.every((n) => n < b.value) ? 'your file\'s numbers don\'t have it' : !has.length && !i.added && !i.changed ? 'as in your file' : 'counted';
          }
          return { text: [...new Set(b.raw.map(words))].join(', ') + ' ' + this.signed(b.value) + (b.to.some((k) => /-speed$/.test(k)) ? ' ft' : ''), sub };
        });
      },
      /** An item's bonuses that only count sometimes, as an effect with a switch on the rolls they are for; null when there are none to switch. */
      sometimesOf(i) {
        const mods = [], as = { ac: 'ac', perception: 'perception', fortitude: 'fortitude', reflex: 'reflex', will: 'will' };
        for (const b of RC.bonusesOn(this.character, i, this.abpView.on)) {
          if (b.state !== 'when' && b.state !== 'hand') continue;
          const targets = b.raw.includes('saving-throw') ? ['saves'] : b.raw.includes('skill-check') ? ['skills'] : [...new Set(b.to.map((k) => as[k] || (/-speed$/.test(k) ? 'speed' : 'skill:' + k)))];
          if (b.raw.includes('attack-roll')) targets.push('attack');
          if (targets.length) mods.push({ type: 'item', value: b.value, targets, when: b.state === 'hand' ? 'while you use it' : 'when its text says so' });
        }
        return mods.length ? { label: i.name, source: 'Your gear', mods } : null;
      },
      hasSwitch(i) { return (this.tracker.effects || []).some((e) => e.label === i.name && e.source === 'Your gear'); },
      putSwitch(i) {
        const on = (this.tracker.effects || []).find((e) => e.label === i.name && e.source === 'Your gear');
        if (on) { this.setTracker(O.removeEffect(this.tracker, on.id)); return; }
        const made = EF.make(this.sometimesOf(i), { inTurn: O.isMyTurn(this.tracker) });
        if (made.error) { this.flash(made.error); return; }
        this.setTracker(O.addEffect(this.tracker, made.effect));
        this.flash(i.name + ': the rolls it can help have a switch for it now.');
      },

      /* ---------- Runes ---------- */
      /** Whether the app can change an item's runes: a weapon with a Strike here, armor, or handwraps. */
      canRune(i) { return !!i.runes && i.n > 0 && !!(i.armor || i.wraps || i.strikes || (i.added && (i.numbers || i.prof))); },
      runeWords(i) {
        const r = i.runes, on = this.abpView && this.abpView.on, two = i.armor ? 'resilient' : 'striking', grade = ['', '', ' (greater)', ' (major)'];
        const base = [r.potency ? '+' + r.potency : '', r[two] ? two + grade[r[two]] : ''].filter(Boolean).join(' ');
        return [base && base + (on ? ' (your level gives this)' : '')].concat(r.property || []).filter(Boolean).join(', ') || 'none';
      },
      async openRunes(i) {
        const r = Object.assign({}, NO_RUNES, i.runes);
        this.runeEdit = { key: i.key, potency: r.potency || 0, second: (i.armor ? r.resilient : r.striking) || 0, property: (r.property || []).slice(), ready: false, error: '' };
        try {
          CATALOG.list = (await loadLibs()).gear;
          if (this.runeEdit) this.runeEdit.ready = true;
        } catch (e) { if (this.runeEdit) this.runeEdit.error = 'Could not load the item list (' + e.message + '). Close this and try again.'; }
      },
      addRune(ev) {
        const n = ev.target.value, e = this.runeEdit;
        ev.target.value = '';
        if (!n) return;
        // a better or lesser grade takes the other's place
        e.property = e.property.filter((p) => RC.runeFamily(p) !== RC.runeFamily(n)).concat(n);
      },
      dropRune(n) { this.runeEdit.property = this.runeEdit.property.filter((p) => p !== n); },
      async etchRunes(paid) {
        const v = this.runeView;
        if (!v || !v.changed) return;
        const res = G.setRunes(this.tracker, this.character, v.i.key, v.runes, paid ? v.cost : null);
        if (res.error) { this.flash(res.error); return; }
        const own = ((res.tracker.gear || {}).added || []).find((a) => a.key === res.key);
        if (own && !this.gearBook[own.name]) { try { this.gearBook = Object.assign({}, this.gearBook, { [own.name]: C.bookEntry(own.name, await loadLibs()) }); } catch (e) { this.flash('Could not load the item list (' + e.message + ').'); return; } }
        this.runeEdit = null;
        this.gearChange(res.tracker);
        if (res.split) this.open['gear:' + res.key] = true;
        this.flash(v.name + (paid ? ' for ' + G.moneyText(v.cost) : '') + (res.split ? ': one of your ' + v.i.n + ', on a line of its own now.' : '.') + ' Undo takes it back.');
      },
      profText(p) { return RC.RANKS[p.rank] + ', ' + (p.by === 'you' ? 'your pick' : p.cat) + (p.why.length ? '; ' + p.why.join('; ') : ''); },
      weaponLines(i) { return (i.numbers || []).map((n) => this.howText(i.numbers.length > 1 ? n.name : '', n.bonus, n.damage, n.how)); },
      strikeLines(o) { const s = o.strike, t = s.how ? this.howText('', s.bonus, s.damage, s.how) : this.runedText('', s.bonus, s.damage, s.runed.was); return [t.attack, t.damage]; },
      /** The picks on an added weapon: the category a PDF doesn't tell, and this weapon alone. */
      profPicks(i) {
        const mine = ((this.tracker.gear || {}).prof) || {}, p = i.prof, name = (i.of || i.name), own = (mine.named || {})[C.key(name)], out = [];
        if (p.ask || (p.by === 'you' && own === undefined)) { const cat = p.ask || p.cat, v = (mine.cats || {})[cat]; out.push({ key: 'cat', label: 'Your proficiency with ' + (cat === 'unarmed' ? 'unarmed attacks' : cat + ' weapons'), what: { cat }, value: v === undefined ? '' : v, none: 'Pick yours' }); }
        out.push({ key: 'one', label: 'With this weapon alone', what: { name }, value: own === undefined ? '' : own, none: 'Like the rest' });
        return out;
      },
      rankChoices() { return Object.entries(RC.RANKS).map(([v, l]) => ({ v: Number(v), l: this.cap(l) })); },
      setArmorProf(v) { this.setProf({ cat: this.wear.asks }, v); },
      setProf(what, v) { this.gearChange(RC.setProficiency(this.tracker, what, v === '' ? null : Number(v))); },
      /** What the app doesn't do for this item, or ''. */
      gearGap(i) {
        if (i.wraps) return !i.n ? '' : i.place === 'worn' && i.invested ? '' : 'Its runes go on your unarmed attacks while you wear it and it is invested.';
        if (i.runes && !i.added && !this.prefs.autoGear && (this.character.runed || {})[i.key]) return 'The runes you changed would do this, but "My gear changes my numbers" is off (Settings, Automation), so your Strikes stay as in your file.';
        if (i.shield && i.n && !this.prefs.autoGear) return 'You can\'t raise it: "My gear changes my numbers" is off (Settings, Automation).';
        if (i.added && i.kind === 'weapon' && !i.card) {
          if (i.prof && i.prof.rank === null) return 'Your file doesn\'t give proficiencies. Pick yours below, and this weapon gets its Strike.';
          if (i.numbers) return i.n && !this.prefs.autoGear ? 'It has no Strike: "My gear changes my numbers" is off (Settings, Automation). With it on, it would have these numbers.' : '';
          return 'Carried only: it has no damage in the item list, so it gets no Strike.';
        }
        if (['weapon', 'shield'].includes(i.kind) && !i.card) return 'Carried only: it isn\'t among your sheet\'s ' + (i.kind === 'shield' ? 'shields' : 'weapons') + ', so it has no numbers here.';
        return i.kind === 'consumable' && !this.character.options.some((o) => o.item && o.item.key === i.key) ? 'It has no card: follow its text, and lower the count.' : '';
      },

      /* ---------- Hands ---------- */
      /** Runs a loadout change (O.draw, stow, drop, regrip) and logs it, or says why it can't be done. With This turn on,
       * the Hands panel's buttons plan it instead (opts.now: do it, from its step in the bar, which opts.planKey names). */
      changeHands(what, row, hands, opts) {
        const free = this.handsFree;
        if (this.planOn && !(opts && opts.now)) {
          const hand = { what, id: row.id };
          if (hands !== undefined) hand.hands = hands;
          this.addStep({ hand }, O.handOption(this.shown, this.character, hand, free).name);
          return;
        }
        let res = O.handChange(this.tracker, this.character, { what, id: row.id, hands }, free);
        // A planned Draw with no hand free, and a Stow planned straight after it: a Swap, done as one.
        const plan = this.plan, at = opts && opts.planKey ? plan.findIndex((p) => p.key === opts.planKey) : -1;
        const next = at >= 0 ? plan[at + 1] : null;
        let partner = null;
        if (res.error && what === 'draw' && !free && next && next.hand && !next.done && next.hand.what === 'stow') {
          const sw = O.swapHands(this.tracker, this.character, { id: row.id, hands }, next.hand.id, false);
          if (!sw.error) { res = sw; partner = this.gearRowsNow.find((r) => r.id === next.hand.id); }
        }
        if (res.error) { this.flash(res.error); return; }
        const doneKeys = [opts && opts.planKey, partner && next.key].filter(Boolean);
        if (doneKeys.length) res.tracker.plan = (res.tracker.plan || []).map((p) => (doneKeys.includes(p.key) ? Object.assign({}, p, { done: true }) : p));
        this.setTracker(res.tracker);
        if (partner) { this.addLog({ title: 'Swapped: stowed ' + (partner.kind === 'object' ? 'the object' : partner.name) + ', drew ' + (row.kind === 'object' ? 'an object' : row.name), sub: 'Interact ◆ (one action for both)' }); return; }
        const spent = what === 'drop' || (what === 'regrip' && hands < row.held) ? 'Release ◇' : free ? 'no action' : row.cost > 1 && !row.dropped && what !== 'regrip' ? 'Interact twice ◆◆ (' + row.bag + ' off first)' : res.swap ? 'Swap: no more actions (one Interact with the ' + (what === 'draw' ? 'Stow' : 'Draw') + ' before)' : 'Interact ◆';
        const verb = { draw: row.dropped ? 'Picked up' : 'Drew', stow: 'Stowed', drop: 'Let go of', regrip: hands === 2 ? 'Gripped in both hands:' : 'Took a hand off' }[what];
        const name = row.kind !== 'object' ? row.name + (row.bag && !row.dropped && what === 'draw' ? ' from your ' + row.bag : row.bag && what === 'stow' ? ' in your ' + row.bag : '') : what === 'draw' && !row.dropped ? 'an object' : 'the object';
        this.addLog({ title: verb + ' ' + name, sub: spent });
      },

      /* ---------- Hit points ---------- */
      /** The hit points box. kind: a button's (Damage, Heal, Temp), which takes the number typed whatever its sign; none
       * (Enter): what was typed says, as O.parseHp reads it ("-7", "+5", "30", "t5"). */
      applyHp(kind) {
        const typed = String(this.hpInput || '').trim();
        let change;
        if (kind) { const m = /(\d+)/.exec(typed); change = m ? { kind, n: Number(m[1]) } : null; }
        else change = O.parseHp(typed);
        if (!change) { if (typed) this.flash('Type -7 for damage, +5 to heal, or 30 to set it.'); return; }
        const n = change.n;
        if (change.kind !== 'set' && n <= 0) return;
        const tr = JSON.parse(JSON.stringify(this.tracker));
        const before = tr.hp ? tr.hp.current : this.hpMax, tempBefore = (tr.hp && tr.hp.temp) || 0;
        tr.hp = O.applyHp(tr.hp, this.hpMax, change.kind, n);
        // Down, hit while down, or back up: dying, wounded and unconscious follow.
        const life = this.lifeAfter(tr.conditions, before, tr.hp.current, { hurt: change.kind === 'damage' && n > tempBefore });
        tr.conditions = life.conditions;
        this.hpInput = '';
        this.setTracker(tr);
        const title = { damage: 'Took ' + n + ' damage', heal: 'Healed ' + n, temp: n + ' temporary HP', set: 'HP set to ' + tr.hp.current + ' (was ' + before + ')' }[change.kind];
        this.logLife({ title, sub: 'HP ' + tr.hp.current + '/' + this.hpMax + (tr.hp.temp ? ' (+' + tr.hp.temp + ' temp)' : '') }, life);
      },
      /** O.afterHp, or nothing changed while the player keeps dying and wounded by hand (Settings, Automation). */
      lifeAfter(conds, before, after, how) { return this.prefs.autoLife ? O.afterHp(conds, before, after, how) : { conditions: conds, notes: [], dead: false }; },
      /** A log entry for an HP change, with what it did to dying ("Down: dying 1"); going down offers to make it a
       * critical hit's (dying 1 more), as only the player knows that. */
      logLife(entry, life) {
        const down = life.notes.some((x) => /^(Down|Hit while dying)/.test(x));
        const e = this.addLog(Object.assign(entry, { sub: entry.sub + (life.notes.length ? ' · ' + life.notes.join(' ') : '') }, down && !life.dead ? { downCrit: true } : {}));
        if (life.dead) this.flash(this.character.name + ' has died.');
        return e;
      },
      /** "It was a critical hit": dying 1 more than going down gave (Player Core: dying 2, or 2 more). */
      critDown(e) {
        if (!e.downCrit || !(this.dying > 0)) { e.downCrit = false; return; }
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.conditions = O.setConditionValue(tr.conditions, 'dying', this.dying + 1);
        e.downCrit = false;
        this.setTracker(tr);
        const dead = this.dying >= R.deathAt(tr.conditions);
        e.sub += ' · Critical hit: dying ' + this.dying + (dead ? ': dead.' : '.');
        if (dead) this.flash(this.character.name + ' has died.');
      },
      /** The start of your turn while dying: the recovery check, a flat check against DC 10 + dying (with Dice+ when on). */
      recoveryCheck() {
        const d = this.dying;
        if (!(d > 0)) return;
        const dc = R.recoveryDc(d);
        this.withD20s([{ label: 'Recovery check (DC ' + dc + ')', bonus: 0 }], (pre) => {   // (a flat check: always to the table)
          const natural = pre ? pre[0].dice[0] : Dice.d20();
          const degree = R.degreeOfSuccess(natural, dc, natural);
          const r = O.recover(this.tracker.conditions, degree);
          if (!r) return;
          const tr = JSON.parse(JSON.stringify(this.tracker));
          tr.conditions = r.conditions;
          this.setTracker(tr);
          this.addLog({ title: 'Recovery check', sub: 'Flat check d20 ' + natural + ' vs DC ' + dc + (pre && pre[0].dicePlus ? ' · Dice+' : '') + ' · ' + r.notes.join(' '), total: natural, natural, degree, degreeLabel: DEGREE_LABEL[degree], dc });
          if (r.dead) this.flash(this.character.name + ' has died.');
        }, { ok: true });
      },
      /** Hero points: the pips in the Hit points panel (click one to have that many; the lit last one again for one fewer). */
      setHeroPoints(n) {
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.heroPoints = Math.max(0, Math.min(3, n));
        this.setTracker(tr);
      },
      /** Heroic Recovery: every hero point, to stop dying (stable at 0 HP, wounded doesn't go up). */
      heroicRecovery() {
        const r = this.heroPoints > 0 && O.heroicRecovery(this.tracker.conditions);
        if (!r) return;
        const spent = this.heroPoints;
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.conditions = r.conditions;
        tr.heroPoints = 0;
        this.setTracker(tr);
        this.addLog({ title: 'Heroic Recovery', sub: spent + ' hero point' + (spent === 1 ? '' : 's') + ' spent · ' + r.notes.join(' ') });
      },
      /** A hero point to reroll a check from the log: the second result is the one that counts (a fortune effect). The
       * entry takes the new die, total and result; a skill action's new result is applied, but what the first one put on
       * stays (it says so), since only the player knows what to take back. */
      heroReroll(e) {
        if (!(this.heroPoints > 0) || !e.check || e.rerolled) return;
        this.withD20s([{ label: e.check.label + ' (hero point)', bonus: e.check.bonus }], (pre) => {
          if (!(this.heroPoints > 0) || e.rerolled) return;
          const natural = pre ? pre[0].dice[0] : Dice.d20();
          const total = natural + e.check.bonus;
          const degree = e.dc ? R.degreeOfSuccess(total, e.dc, natural) : null;
          const was = { total: e.total, natural: e.natural, degree: e.degree, outcome: e.outcome };
          Object.assign(e, { rerolled: true, natural, total, degree, degreeLabel: degree ? DEGREE_LABEL[degree] : '',
            rerollNote: 'Hero point reroll: d20 ' + natural + ' ' + this.signed(e.check.bonus) + (pre && pre[0].dicePlus ? ' · Dice+' : '') + ' (first roll ' + was.total + ', d20 ' + was.natural + ')' });
          if (e.saveStat) this.applySaveUps(e);     // Evasion and the like on the new result
          this.hlLand(e);                           // the highlight's reel tumbles again to the new total
          this.setHeroPoints(this.heroPoints - 1);
          if (e.initiative && this.tracker.init) this.setInit({ total });
          if (e.initSend) this.sendInit(e);
          if (!degree) { e.outcome = null; return; }                  // no DC: the GM says how it went, as before
          if (was.degree === degree) return;
          const o = this.optionOf(e.strikeId || e.spellId);
          if (e.attack && o) {
            this.attackResult(e, o, degree);
            const hitNow = ['success', 'criticalSuccess'].includes(degree), hitBefore = ['success', 'criticalSuccess'].includes(was.degree);
            if (hitNow && !hitBefore && o.strike && !e.rollOnly) { const tr = O.afterHit(this.tracker, this.character, o, this.loadoutNow); if (tr !== this.tracker) this.setTracker(tr); }
          }
          if (e.heal) this.healResult(e, degree);
          if (e.perform) this.performResult(e, degree);
          const act = e.skillAction && window.PF2ESkillActions.ACTIONS.find((x) => x.id === e.skillAction);
          if (act) {
            const firstPut = was.outcome && ((was.outcome.applied || []).length || (was.outcome.onTarget || []).length);
            const tr = this.resolve(e, act, degree, e.rollOnly ? null : this.tracker);
            if (tr && tr !== this.tracker) this.setTracker(tr);
            if (firstPut) e.rerollNote += '. What the first result put on (' + was.outcome.applied.concat(was.outcome.onTarget).join(', ') + ') stays: take it off by hand if it shouldn\'t.';
          }
          if (e.cardId) this.cardResult(e, degree);
        }, { ok: e.offTurnOk, hl: true });
      },
      /** The temp box beside the hit points: the number typed becomes your temporary HP (0 clears them). */
      applyTemp() {
        const m = /^\s*[t+]?\s*(\d+)\s*$/i.exec(String(this.tempInput || ''));
        if (!m) { if (String(this.tempInput || '').trim()) this.flash('Type the temporary HP you have, like 5 (0 to clear them).'); return; }
        const n = Number(m[1]);
        const tr = JSON.parse(JSON.stringify(this.tracker));
        tr.hp = O.applyHp(tr.hp, this.hpMax, 'setTemp', n);
        this.tempInput = '';
        this.setTracker(tr);
        this.addLog({ title: n ? n + ' temporary HP' : 'Temporary HP cleared', sub: 'HP ' + tr.hp.current + '/' + this.hpMax + (tr.hp.temp ? ' (+' + tr.hp.temp + ' temp)' : '') });
      },
      hpClass() {
        const f = this.hpNow / this.hpMax;   // no hp kept yet: at full
        return f <= 0 ? 'down' : f <= 0.25 ? 'low' : f <= 0.5 ? 'mid' : 'high';
      },

      /* ---------- The Owlbear link ----------
       * The companion extension in the Owlbear room sends the room's GM Aid tokens through the relay; this page turns
       * the creatures into live targets and keeps your HP and your token's in step, both ways. The link comes in the
       * address (#link=<code>, from the companion's Open Bone Ledger) or pasted in Settings, and is kept in this browser. */
      startLink() {
        const fromAddress = LK.codeFrom(window.location.hash);
        if (fromAddress) {
          try { localStorage.setItem(LINK_STORE, JSON.stringify({ code: fromAddress })); } catch (e) { /* this session only */ }
          history.replaceState(null, '', window.location.pathname + window.location.search);   // not shared by copying the address
        }
        let code = fromAddress;
        if (!code) { try { code = (JSON.parse(localStorage.getItem(LINK_STORE)) || {}).code || null; } catch (e) { code = null; } }
        if (code) this.connectLink(code);
      },
      connectLink(code) {
        if (this.linker) this.linker.close();
        this.linker = null;
        this.linkCode = code;
        this.linkError = '';
        this.linkSynced = {};
        if (!LINK_RELAY) { this.linkError = 'The Owlbear link is not set up on this site yet (no relay address in link-config.js).'; return; }
        this.linker = Vue.markRaw(LK.connect({ relay: LINK_RELAY, code, role: 'ledger',
          onStatus: (s) => {
            const came = s.peers.owlbear && !this.linkState.peers.owlbear;
            this.linkState = s;
            if (s.state === 'open' && came) this.linker && this.linker.send({ type: 'hello' });
          },
          onMessage: (m) => this.onLinkMessage(m) }));
      },
      linkFromPaste() {
        const code = LK.codeFrom(this.linkPaste);
        if (!code) { this.flash('That is not a Bone Ledger link: copy it from the Bone Ledger button in Owlbear.'); return; }
        try { localStorage.setItem(LINK_STORE, JSON.stringify({ code })); } catch (e) { /* this session only */ }
        this.linkPaste = '';
        this.connectLink(code);
      },
      unlink() {
        if (this.linker) this.linker.close();
        this.linker = null;
        this.linkCode = null;
        this.room = null;
        this.linkSynced = {};
        this.linkState = { state: 'closed', peers: { owlbear: 0, ledger: 0 } };
        try { localStorage.removeItem(LINK_STORE); } catch (e) { /* nothing kept */ }
        if (this.tracker && this.targets.some((t) => t.live)) this.writeTracker(OB.mergeLive(this.tracker, []));
      },
      onLinkMessage(m) {
        if (m.type === 'room' && Array.isArray(m.tokens)) { this.room = { player: m.player || null, tokens: m.tokens }; this.syncFromRoom(); }
        else if (m.type === 'hp-result') this.linkError = m.ok ? '' : String(m.message || 'Owlbear did not take the HP change.');
        else if (m.type === 'rolled') { const w = rollWaits.get(String(m.id)); if (w) w.finish(m); }
        else if (m.type === 'rolling') { const w = rollWaits.get(String(m.id)); if (w) w.restart(); }
        else if (m.type === 'damage-result') {
          // The GM Aid's word on damage, conditions or a turn end sent through Owlbear.
          const said = String(m.message || '').slice(0, 200);
          const te = this.log.find((x) => x.turnSend && x.turnSend === m.id);
          if (this.gmPending && this.gmPending.id === m.id) {
            // your own conditions and effects: taken once the token says so (syncGm); a refusal is worth a word
            if (m.ok === false) { this.gmPending = null; this.gmTrouble(said || 'The GM Aid didn\'t take your change.'); }
            return;
          }
          if (te) {
            te.sendNote = m.ok === false ? (said || 'refused') : said || 'passed on.';
            // a refusal is news only when Owlbear said it was your turn
            if (m.status === 'applied' || (m.ok === false && (this.turnSendMine || m.status !== 'refused'))) this.flash(said);
            if (m.status === 'applied' || m.status === 'refused') this.turnSendId = null;
            return;
          }
          if (this.shopBuys[m.id]) { this.shopAnswer(m, said); return; }
          if (this.lootSaid[m.id] !== undefined) { this.lootAnswer(m, said); return; }
          const e = this.log.find((x) => x.sendId === m.id);
          if (e) e.sendNote = m.ok === false ? 'Not sent: ' + (said || 'refused') : said || 'Sent to the GM.';
          const t = this.targets.find((x) => (x.conditions || []).some((c) => c.sent === m.id));
          if (t && m.ok === false) {
            // refused: the conditions can be sent again
            this.writeTracker(O.targetConditions(this.tracker, t.id, (list) => list.map((c) => (c.sent === m.id ? Object.assign({}, c, { sent: null }) : c))));
            this.flash('Not sent: ' + (said || 'refused'));
          } else if (t && m.status !== 'sent') this.flash(said);
          if (e && (m.status === 'applied' || m.status === 'dismissed')) this.flash(said);
        }
      },
      /** A change that came from the room: saved, but not on the undo list (undoing it would only fight the GM). */
      writeTracker(tr) {
        this.trackers = Object.assign({}, this.trackers, { [this.activeId]: tr });
        this.save();
      },
      /** The room's latest: live targets in, and your token's HP if it changed there (the GM's damage, or a player
       * editing the bubble). The first time a token is seen its HP counts, since the GM Aid keeps the table's. */
      syncFromRoom() {
        if (!this.room || !this.tracker) return;
        let tr = OB.mergeLive(this.tracker, OB.liveTargets(this.room.tokens));
        const tok = this.myToken, hp = tok && OB.tokenHp(tok);
        let log = null;
        if (hp && hp.current !== null) {
          const last = this.linkSynced[tok.id];
          const mine = { current: this.hpNow, temp: (this.tracker.hp && this.tracker.hp.temp) || 0 };
          const theirs = { current: hp.current, temp: hp.temp };
          if (!last || last.current !== theirs.current || last.temp !== theirs.temp) {
            if (mine.current !== theirs.current || mine.temp !== theirs.temp) {
              let life = this.lifeAfter(tr.conditions, mine.current, theirs.current, { hurt: theirs.current < mine.current });
              // Synced, dying and wounded come with the GM Aid's conditions: only unconscious, which it doesn't have, is this side's.
              if (this.gmSynced) {
                const out = (list) => list.some((c) => c.key === 'unconscious'), before = out(tr.conditions), after = out(life.conditions);
                life = { conditions: before === after ? tr.conditions : after ? O.addCondition(tr.conditions, 'unconscious') : O.removeCondition(tr.conditions, 'unconscious'), notes: [], dead: false };
              }
              tr = Object.assign({}, tr, { hp: theirs, conditions: life.conditions });
              log = { entry: { title: last ? 'HP changed in Owlbear' : 'HP from Owlbear', sub: 'HP ' + mine.current + ' → ' + theirs.current + (theirs.temp ? ' (+' + theirs.temp + ' temp)' : '') + ' · ' + tok.name }, life };
            }
            this.linkSynced = Object.assign({}, this.linkSynced, { [tok.id]: theirs });
          }
        }
        // each pet's HP from its token, the same way
        const petLogs = [];
        for (const c of (this.character && this.character.companions) || []) {
          const pt = this.petTokens[c.id], php = pt && OB.tokenHp(pt);
          if (!php || php.current === null) continue;
          const last = this.linkSynced[pt.id], mine = this.petHp(c.id), theirs = { current: php.current, temp: php.temp };
          if (last && last.current === theirs.current && last.temp === theirs.temp) continue;
          if (mine.current !== theirs.current || mine.temp !== theirs.temp) {
            tr = Object.assign({}, tr, { petHp: Object.assign({}, tr.petHp, { [c.id]: theirs }) });
            petLogs.push({ title: c.name + ': ' + (last ? 'HP changed in Owlbear' : 'HP from Owlbear'), sub: 'HP ' + mine.current + ' → ' + theirs.current + (theirs.temp ? ' (+' + theirs.temp + ' temp)' : '') + ' · ' + pt.name });
          }
          this.linkSynced = Object.assign({}, this.linkSynced, { [pt.id]: theirs });
        }
        // the picked creature died (mergeLive let it go): say so, or rolls would quietly stop being judged
        const was = this.tracker.targetId && !tr.targetId && (tr.targets || []).find((t) => t.id === this.tracker.targetId && t.dead);
        // the GM's clock before their count of your effects, so what you had used already is squared first
        const took = this.partyDue && (this.partyDue.first || (this.prefs.autoPartyClock && !this.partyDue.ask)) ? this.takeParty(tr) : null;
        if (took) tr = took.tracker;
        const gm = this.syncGm(tr);
        const diedNow = gm.tracker !== tr && this.dying < R.deathAt(this.tracker.conditions) && R.condValue(gm.tracker.conditions, 'dying') >= R.deathAt(gm.tracker.conditions);
        tr = gm.tracker;
        if (JSON.stringify(tr) !== JSON.stringify(this.tracker)) this.writeTracker(tr);
        if (took) this.logParty(took);
        if (gm.on.length || gm.off.length) this.addLog({ title: 'From the GM Aid', sub: [gm.on.join(', '), gm.off.length ? 'gone: ' + gm.off.join(', ') : ''].filter(Boolean).join(' · ') });
        if (diedNow) this.flash(this.character.name + ' has died.');
        this.sendToGm();
        if (was) this.flash(was.name + ' is dead: no target picked.');
        if (log) this.logLife(log.entry, log.life);
        for (const e of petLogs) this.addLog(e);
      },
      /* ---------- The GM's exploration clock (O.partyTime) ---------- */
      /** Which effects the GM Aid ran down with its clock, so they aren't run down here too: a function, or null for none. */
      partySkip() {
        const c = this.partyClock, seen = this.tracker.gmClock, base = this.gmBase[this.activeId];
        return c && seen && seen.id === c.id && this.gmSynced && base && c.at !== seen.at && c.ran - (seen.ran || 0) === c.at - seen.at ? (e) => !!base.state.effects[e.id] : null;
      },
      takeParty(tr, keep, late) { return O.partyTime(tr, this.character, this.partyClock, Object.assign(this.timeSwitches(keep), { skip: this.partySkip(), late })); },
      logParty(r) {
        if (r.back) { this.addLog({ title: 'The GM took back ' + O.timeText(r.back), sub: r.again.length ? r.again.join(', ') + (r.again.length === 1 ? ' is' : ' are') + ' on you again.' : undefined }); return; }
        if (!r.add) return;
        this.addLog({ title: 'The GM\'s clock: ' + O.timeText(r.add), sub: this.timeSub({ ended: r.ended, back: r.uses }) || undefined, clock: this.timeByHand(r.add) });
        this.flash('The GM gave ' + O.timeText(r.add) + '.');
      },
      /** Taken in outside a room message: after an Undo, a switch, or your answer about what it would end (keep). Not an Undo step. */
      followParty(keep, asked) {
        const due = this.partyDue;
        if (!due || (!asked && !due.first && (!this.prefs.autoPartyClock || due.ask))) return;
        const r = this.takeParty(this.tracker, keep, true);
        if (!r) return;
        this.writeTracker(r.tracker);
        this.logParty(r);
      },
      /** The GM's time let go by: noted, with nothing of yours changed. */
      skipParty() { const g = this.tracker.gmClock, c = this.partyClock; this.writeTracker(Object.assign({}, this.tracker, { gmClock: { id: c.id, at: c.at, total: c.total, ran: c.ran, ahead: g.ahead || 0 } })); },
      /** Tells the GM Aid what you do, or your initiative (PS.DOING). Returns the message's id, or '' when it can't go. */
      sendDoing(kind, what) {
        const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        return this.partyState && this.linker && this.linker.send(Object.assign({ type: 'doing', id, tokenId: this.myToken.id, from: this.character.name }, kind, what)) ? id : '';
      },
      /** The initiative on this line of the rolls, to the GM. */
      sendInit(e) {
        const id = this.sendDoing({ kind: 'init' }, { total: e.total, skill: e.initSkill });
        Object.assign(e, { initSend: true, sendId: id || null, sendNote: id ? 'sending...' : 'Not linked just now: tell the GM.' });
        if (id) setTimeout(() => { if (e.sendId === id && e.sendNote === 'sending...') e.sendNote = 'No answer: tell the GM.'; }, GM_WAIT);
      },

      /* ---------- Your conditions and effects in the GM Aid (gm-sync.js) ---------- */
      /** The GM Aid's state off your token, merged into tr: { tracker, on, off }. While a change of yours is on its way the
       * token is still behind it, so it waits until the token says the change is in (ack). Undo's older states get the GM's
       * changes too, so undoing something of yours doesn't undo the GM's. */
      syncGm(tr) {
        const none = { tracker: tr, on: [], off: [] }, pc = this.gmPc;
        if (!pc || !pc.sync) return none;
        const pending = this.gmPending, key = OB.linkOf(this.myToken), was = this.gmBase[this.activeId];
        if (pending && !pc.ack.includes(pending.id)) return none;
        if (pending) this.gmSilent = false;
        this.gmPending = null;
        const base = pending ? pending.state : was && was.key === key ? was.state : null, theirs = GS.theirState(pc);
        if (base && !pending && JSON.stringify(base) === JSON.stringify(theirs)) return none;
        const opts = { notMyTurn: this.turn.state === 'other' };
        if (base) this.undoStack = this.undoStack.map((old) => GS.merge(base, theirs, old).tracker);
        const out = GS.merge(base, theirs, tr, opts);
        this.gmBase = Object.assign({}, this.gmBase, { [this.activeId]: { key, state: theirs } });
        this.save();
        return out;
      },
      /** Tells the GM Aid what changed here since the two agreed, one change at a time. */
      sendToGm() {
        const base = this.gmBase[this.activeId];
        if (!this.gmSynced || this.gmPending || !this.tracker || !base || base.key !== OB.linkOf(this.myToken)) return;
        const d = GS.diff(base.state, this.tracker, { mine: PS.gear(this.baseCharacter.itemBonuses), theirs: this.gmPc.gear });
        if (!d) return;
        const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!this.linker.send(Object.assign({ type: 'pc-change', id, tokenId: this.myToken.id, from: this.character.name }, d))) return;
        const sent = GS.sent(base.state, d, this.tracker);
        if (sent !== this.tracker) this.writeTracker(sent);
        this.gmPending = { id, state: Object.assign(GS.stateOf(this.tracker), base.state.shield === null ? { shield: null } : null) };
        setTimeout(() => {
          if (!this.gmPending || this.gmPending.id !== id) return;
          this.gmPending = null;
          this.gmTrouble('No answer from the GM Aid: your conditions and effects may differ there until it is back.');
        }, GM_WAIT);
      },
      gmTrouble(text) { if (!this.gmSilent) this.flash(text); this.gmSilent = true; },

      /* ---------- Healing and effects for allies ---------- */
      /** Opens the window that picks who gets it. what: { kind: 'heal', amount } or { kind: 'effect', effect }, title, entry
       * (its log entry). many: an area's effect, so everyone starts ticked. */
      openGive(what) {
        if (!this.allies.length) { this.flash('No allies to help: they need tokens linked in the GM Aid, and the GM to allow it.'); return; }
        const mine = what.kind === 'effect' && (this.tracker.effects || []).some((e) => e.id === what.effect.id);
        const t = what.entry && what.entry.treat, names = t && t.who.map((p) => p.key);
        this.give = Object.assign({ picked: what.many ? ['me'].concat(this.allies.filter((a) => !names || names.includes(O.patientKey(a.name))).map((a) => a.id)).filter((x) => x !== 'me' || !names || names.includes('me')) : [], mine }, what);
        if (mine || (what.kind === 'heal' && (what.entry.healedMe || !what.entry.canHealMe))) this.give.picked = this.give.picked.filter((x) => x !== 'me');
      },
      toggleGive(id) { const p = this.give.picked; this.give.picked = p.includes(id) ? p.filter((x) => x !== id) : p.concat(id); },
      /** Picks who your healing is for (again: nobody). */
      pickHeal(id) { this.healFor = this.healFor === id ? '' : id; this.healAmount = '';
        const a = this.allies.find((x) => x.id === this.healFor);
        this.patients = this.healFor === 'me' ? ['me'] : a ? [O.patientKey(a.name)] : [];
      },
      /** Whether a card heals someone you can pick here (an area's spell asks once it is rolled), so it shows who. */
      healsOne(o, step) {
        if (!this.allies.length) return false;
        if (O.vitalKind(o)) return this.vitalMode(o, step) === 'heal';
        const h = O.healSpell(o, this.character) || O.abilityHeal(o);
        return !!h && !h.many && !h.only;      // Treat Wounds and Battle Medicine have their own list of patients
      },
      /** Healing sent to the one picked: n HP, from a log entry (null: typed in by hand). */
      healPicked(n, e) {
        const to = this.healTo;
        if (!to || !(n > 0)) return;
        if (to.id === 'me') { this.healMe(e, n); return; }
        if (!this.sendAlly({ kind: 'heal', amount: n, targets: [to.id], title: e ? e.title : 'Healing' }, n + ' healing to ' + to.name)) return;
        if (e) { e.healSent = true; e.healedWho = to.name; }
        this.healAmount = '';
      },
      giveNow() {
        const g = this.give, others = this.allies.filter((a) => g.picked.includes(a.id)), me = g.picked.includes('me');
        if (!others.length && !me) return;
        if (others.length) {
          const what = g.kind === 'heal' ? { amount: g.amount } : { put: GS.gift(g.effect) };
          const title = g.kind === 'heal' ? g.amount + ' healing' : g.effect.label;
          if (!this.sendAlly(Object.assign({ kind: g.kind, targets: others.map((a) => a.id), title: g.title }, what), title + ' to ' + others.map((a) => a.name).join(', '))) return;
        }
        this.give = null;
        if (me && g.kind === 'heal') this.healMe(g.entry, g.amount);
        if (me && g.kind === 'effect') this.putFx(g.effect);
        if (g.entry && g.kind === 'heal' && others.length) Object.assign(g.entry, { healSent: true, healedWho: others.map((a) => a.name).join(', ') });
        if (g.entry && g.entry.effect && g.kind === 'effect') g.entry.effect.done = me ? 'On you now' : 'Sent';
      },
      /** Sends it, with a line in the rolls that says what the GM Aid did with it. False when it couldn't go. */
      sendAlly(msg, title) {
        const id = 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        if (!this.gmPc || !this.linker || !this.linker.send(Object.assign({ type: 'ally', id, tokenId: this.myToken.id, from: this.character.name }, msg))) { this.flash('Not linked to the GM Aid just now: tell the GM.'); return false; }
        const entry = this.addLog({ title, allySend: id, sendId: id, sendNote: 'sending...' });
        setTimeout(() => { if (entry.sendNote === 'sending...') entry.sendNote = 'No answer: tell the GM.'; }, GM_WAIT);
        return true;
      },
      /** An effect you gave, off everyone who has it from you (and off you, with own). */
      endGiven(group, label, own) {
        if (!this.sendAlly({ kind: 'end', group, targets: [] }, label + ' ended')) return;
        if (own) { this.setTracker(O.removeEffect(this.tracker, group)); this.fxOpen = ''; }
      },
      /** The allies who have this effect from you. */
      givenTo(group) { return this.allyRows.filter((a) => a.given.some((g) => g.group === group)); },
      /** The effect a log entry offers, made ready to give. */
      giveFromLog(e) {
        if (!e.effect.key) { this.putFromLog(e); this.fxAdd.allies = true; return; }      // read from a text: checked first
        const entry = EF.LIST.find((y) => y.key === e.effect.key);
        this.openGive({ kind: 'effect', many: !!entry.many, title: e.title, entry: e, effect: O.encored(EF.fromList(entry, entry.give === undefined ? e.effect.at : entry.give, { source: e.item ? 'Item' : entry.kind === 'spell' ? 'Spell' : 'Action', inTurn: O.isMyTurn(this.tracker) }), e.effect) });
      },

      /** Settings: which token is yours ('' for the one named like the character). */
      setMyToken(id) {
        const map = Object.assign({}, this.prefs.owlbearTokens || {});
        if (id) map[this.activeId] = id; else delete map[this.activeId];
        this.prefs.owlbearTokens = map;
        this.linkSynced = {};
        this.syncFromRoom();
      },

      /* ---------- Rolls ---------- */
      /* fixed: Assurance's result, taken instead of a roll; no die, so no natural 20 or 1, and no modifiers. */
      /* twice: a fortune effect's two d20s, the higher one used (Avenge Ally). */
      /* pre: the d20s already rolled, { dice: [d20] or [d20, d20], dicePlus } (withD20s); without it they are rolled here. */
      /** A save or Perception from the header: with Dice+ when it's on, as every other check. */
      rollStat(s) {
        const title = this.cap(s) + (s === 'perception' ? '' : ' save'), bonus = this.defenses[s].value, mods = this.defenses[s].list;
        this.withD20s([{ label: title, bonus }], (pre) => {
          const e = this.rollCheck(title, { bonus, mods, skill: null }, null, false, null, false, pre && pre[0]);
          this.spendFx([s === 'perception' ? R.perceptionTarget() : R.saveTarget(s)]);
          e.stat = s;
          if (s !== 'perception') { e.saveStat = s; this.applySaveUps(e); }
        }, { ok: true, hl: true });
      },
      /** A skill rolled on its own, off the Skills tab: no action, no card. fixed: Assurance's result. */
      rollSkill(r, fixed) {
        const roll = { bonus: r.value, base: r.value - r.delta, mods: r.list, skill: r.key };
        if (fixed) { this.rollCheck(r.label, roll, null, false, fixed); return; }
        this.withD20s([{ label: r.label, bonus: r.value }], (pre) => {
          this.rollCheck(r.label, roll, null, false, null, false, pre && pre[0]);
          this.spendFx([r.target]);
        }, { ok: true, hl: true });
      },
      /** Whether a card is one of a skill's: it rolls it, or could. */
      usesSkill(c, r) {
        const o = c.o, all = [o.skill].concat(o.alt || [], o.choice || []);
        return all.includes(r.key) || (r.lore && all.includes('lore')) || (!!c.view.roll && c.view.roll.skill === r.key);
      },
      /** Spell cards by rank: [{ key, label, order, cards }]. */
      byRank(cards) {
        const ranks = new Map();
        for (const c of O.sortCards(cards, 'alpha', false)) {
          const r = O.spellRankOf(c.o);
          if (!ranks.has(r.key)) ranks.set(r.key, Object.assign({ cards: [] }, r));
          ranks.get(r.key).cards.push(c);
        }
        return [...ranks.values()].sort((a, b) => a.order - b.order);
      },
      prepareStaff(l) { this.setTracker(SV.prepare(this.tracker, l.item)); },
      payStaffSlot(on) { this.setTracker(SV.paySlot(this.tracker, on)); },
      mendWand(l) { this.setTracker(SV.mendWand(this.tracker, l.item)); },
      wandBack(l) { this.setTracker(O.adjustSpell(this.tracker, { key: l.key, max: l.n + 1, used: l.used }, -1)); },
      async loadSpellNames() {
        if (this.spellNames.length) return;
        try { this.spellNames = (await loadLibs()).spells.filter((s) => !s.cantrip && !(s.traits || []).includes('focus')).map((s) => s.name).sort(); } catch (e) { this.flash('Could not load the spell list (' + e.message + ').'); }
      },
      /** The spell typed for a wand. It has to be a spell the rules data has, of the wand's rank or lower. */
      async setWandSpell(l, ev) {
        const el = ev.target, text = el.value.trim();
        if (!text) { this.setTracker(SV.setWand(this.tracker, l.item, null)); return; }
        const back = (why) => { el.value = l.spell; this.flash(why); };
        let libs;
        try { libs = await loadLibs(); } catch (e) { back('Could not load the spell list (' + e.message + ').'); return; }
        const sp = libs.spells.find((s) => s.name.toLowerCase() === text.toLowerCase()), rank = l.fixed || (sp && sp.rank);
        if (!sp || sp.cantrip || (sp.traits || []).includes('focus')) { back('No spell by that name that a wand can hold.'); return; }
        if (sp.rank > rank) { back(sp.name + ' is rank ' + sp.rank + ': too high for this wand.'); return; }
        this.gearBook = Object.assign({}, this.gearBook, { ['spell:' + sp.name]: C.bookEntry('spell:' + sp.name, libs) });
        this.setTracker(SV.setWand(this.tracker, l.item, sp.name, rank));
      },
      /** The flat check an overcharged wand owes. */
      wandCheck(l) {
        this.withD20s([{ label: 'Overcharge ' + l.name + ' (DC 10)', bonus: 0 }], (pre) => {
          const e = this.rollCheck('Overcharge: ' + l.name, { bonus: 0, base: 0, mods: [], skill: null, noDc: true }, null, false, null, false, pre && pre[0]);
          const res = SV.overcharged(this.tracker, this.character, l.item, e.natural);
          this.setTracker(res.broken ? res.tracker : O.setGearCount(res.tracker, this.character, l.item, l.n - 1));
          this.flash(l.name + (res.broken ? ' is broken: it can be repaired.' : ' is destroyed.'));
        }, { ok: true, hl: true });
      },
      setSkillRank(r, v) { this.setTracker(PG.setRank(this.tracker, r.key, v)); },
      rankWord(r) { return r ? PG.RANK_NAME[r] : 'Trained or better: the file doesn\'t say how far'; },
      /** Opens the Actions tab on one of its views. */
      showActions(view) { this.prefs.page = 'actions'; this.prefs.view = view; },
      /** The favorites strip's star: your favorites as cards, or back. */
      starView() { this.showActions(this.page === 'actions' && this.prefs.view === 'fav' ? 'now' : 'fav'); },
      /** A save chip's line about the features that change its result, for its tooltip: '' when there are none. */
      saveUpTip(stat) {
        return (this.saveUps[stat] || []).map((u) => u.from + ': ' + this.saveUpWords(u)).join('\n');
      },
      /** "a success is a critical success (against a fear effect)". */
      saveUpWords(u) {
        const d = (k) => DEGREE_LABEL[k].toLowerCase();
        return 'a ' + d(u.fromDegree) + ' is a ' + d(u.toDegree) + (u.against ? ' against ' + u.against : '') + (u.chosen ? ' (on the save you chose for it)' : '');
      },
      /** A save in the log with what the character's features do to it. With a DC, one that always applies (Juggernaut:
       * a success on a Fortitude save) changes the result itself; one that depends on the effect (Bravery: against fear)
       * or on a choice the sheet doesn't record (Path to Perfection) is a line to read. Without a DC every one is a line. */
      applySaveUps(e) {
        const ups = this.saveUps[e.saveStat] || [], rolled = e.degree, notes = [];
        const always = rolled ? ups.find((u) => !u.against && !u.chosen && u.fromDegree === rolled) : null;
        if (always) {
          notes.push(always.from + ': the ' + DEGREE_LABEL[rolled].toLowerCase() + ' is a ' + DEGREE_LABEL[always.toDegree].toLowerCase() + '.');
          Object.assign(e, { degree: always.toDegree, degreeLabel: DEGREE_LABEL[always.toDegree] });
        }
        for (const u of ups) {
          if (u === always || (rolled && u.fromDegree !== rolled)) continue;
          notes.push(u.from + ': ' + (rolled && u.against ? 'if this is against ' + u.against + ', it is a ' + DEGREE_LABEL[u.toDegree].toLowerCase()
            : rolled && u.chosen ? 'if this is the save you chose, it is a ' + DEGREE_LABEL[u.toDegree].toLowerCase() : this.saveUpWords(u)) + '.');
        }
        e.saveNotes = notes;
      },
      rollCheck(title, roll, o, rollOnly, fixed, twice, pre) {
        const got = pre && Array.isArray(pre.dice) ? pre.dice : [];
        const pair = !fixed && twice ? [got[0] || Dice.d20(), got[1] || Dice.d20()] : null;
        const natural = fixed ? null : pair ? Math.max(pair[0], pair[1]) : got[0] || Dice.d20();
        const total = fixed || natural + roll.bonus;
        const against = roll.noDc ? null : this.dcFor(o);
        const dc = against ? against.dc : NaN;
        const degree = Number.isFinite(dc) && dc > 0 ? R.degreeOfSuccess(total, dc, natural) : null;
        const mods = roll.mods.filter((m) => m.applied).map((m) => m.label + ' ' + this.signed(m.value)).join(', ');
        const how = fixed ? 'Assurance: ' + fixed + ', no roll and no other bonuses or penalties'
          : (pair ? 'd20 ' + pair[0] + ' and ' + pair[1] + ', the higher ' + natural : 'd20 ' + natural) + ' ' + this.signed(roll.bonus) + (mods ? ' (' + mods + ')' : '');
        // A live creature whose GM hasn't revealed its numbers: the result shows, its AC or DC doesn't (nor what was needed).
        const heal = against && against.heal;
        const hidden = !!degree && !heal && !against.own && !this.manualDc() && O.numbersHidden(this.target);
        const parts = fixed ? null : O.rollParts(roll, this.tracker.effects);
        const entry = { title, stat: roll.skill || undefined, base: parts ? parts.base : undefined, mods: parts ? parts.mods : null, against: degree && !hidden && !heal && against.why || '', sub: (roll.skill ? this.cap(roll.skill) + ' ' : '') + how + (pre && pre.dicePlus && !fixed ? ' · Dice+' : '') + (rollOnly ? ' · not spent' : ''),
          total, natural, degree, degreeLabel: degree ? DEGREE_LABEL[degree] : '', dc: degree ? dc : null, strikeId: o && o.strike ? o.id : null,
          vsText: degree && against.label ? (against.name + ' ' + against.label) : '', dcHidden: hidden,
          needs: degree && !fixed && !hidden ? O.needed(roll.bonus, dc).hit : null,
          // saves, Perception and reactions are rolled on the others' turns anyway: they (and their damage) go to Owlbear then too
          offTurnOk: !o || o.cost === 'reaction',
          check: fixed ? null : { bonus: roll.bonus, label: o ? this.checkLabel(o, roll) : title } };
        // Rolled with a target picked: what the result does is put on that target.
        // (A healing check is on an ally: no target.)
        if (this.target && !roll.noDc && !heal && !(o && o.perform) && !this.manualDc() && (!rollOnly || hidden)) Object.assign(entry, { targetId: rollOnly ? null : this.target.id, targetName: this.target.name });
        if (pre && pre.stratagem) entry.stratagem = true;      // for what a hit with it does (addShared)
        if (heal) entry.heal = { name: heal.name, wounded: heal.wounded, immune: heal.immune, tier: heal.tier };
        const e = this.addLog(entry);
        if (heal) this.healResult(e, degree);
        this.hlLand(e);
        return e;
      },

      /** A check's modifiers in one line: "sheet +9, Guidance +1 (from Val)". */
      partsLine(e) {
        return ['sheet ' + this.signed(e.base)].concat(e.mods.filter((m) => m.applied).map((m) => m.label + ' ' + this.signed(m.value) + (/^from /.test(m.from) ? ' (' + m.from + ')' : ''))).join(', ');
      },

      /* ---------- Targets ---------- */
      manualDc() { const n = Number(this.dc); return Number.isFinite(n) && n > 0 && this.dc !== '' && this.dc !== null ? n : null; },
      /** The DC a roll with option o is made against: the DC typed at the top, else the picked target's for it (its AC
       * for an attack, its Reflex DC for a Trip...). { dc, name, label } or null. */
      dcFor(o) {
        const heal = this.healNow(o);
        if (heal) return { dc: heal.tier.dc, name: '', label: '', heal };
        const typed = this.manualDc();
        if (typed) return { dc: typed, name: '', label: '' };
        const own = o && O.performDc(o, this.character, this.tracker);
        if (own) return { dc: own.dc, name: '', label: '', own: true };
        const d = O.targetDc(this.target, O.vsOf(o));
        return d ? { dc: d.dc, name: this.target.name, label: d.label, why: d.mods.length ? d.label + ' ' + d.dc + ': ' + d.base + ', ' + O.modLine(d.mods.map((m) => Object.assign({ applied: true }, m))) : '' } : null;
      },
      /** A card's line about its target: "vs Ogre AC 13 (17, off-guard, frightened 2): hit on 7+, critical on 17+". */
      targetLine(c) {
        if (!this.target || this.manualDc()) return '';
        const av = this.actView(c);
        const o = av && av.strikes.length ? av.strikes[0].weapon : c.o;
        const bonus = av && av.strikes.length ? av.strikes[0].bonus : c.view.roll ? c.view.roll.bonus : null;
        if (!O.vsOf(o)) return '';        // not rolled against the target (Treat Wounds, Recall Knowledge, Aid)
        if (O.numbersHidden(this.target)) return bonus === null ? '' : 'vs ' + this.target.name + ': its numbers aren\'t revealed yet';
        const d = O.targetDc(this.target, O.vsOf(o));
        if (!d || bonus === null) return '';
        const n = O.needed(bonus, d.dc), at = (x) => (x >= 21 ? 'only a 20' : x + '+');
        const word = O.vsOf(o) === 'ac' ? ['hit', 'critical'] : ['success', 'critical'];
        return 'vs ' + this.target.name + ' ' + d.label + ' ' + d.dc + (d.mods.length ? ' (' + d.base + ', ' + d.mods.map((m) => m.label.toLowerCase()).join(', ') + ')' : '')
          + ': ' + word[0] + ' on ' + at(n.hit) + ', ' + word[1] + ' on ' + at(n.crit);
      },
      /** A target's number in its panel: { text, lowered, tip }. */
      targetStat(t, s) {
        if (O.numbersHidden(t)) return { text: s.label + ' ?', lowered: false, tip: 'The GM hasn\'t revealed it yet' };
        if (t[s.key] === null || t[s.key] === undefined) return { text: s.label + ' ?', lowered: false, tip: 'Not known yet: edit the target to add it' };
        if (s.key === 'ac') { const d = O.targetDc(t, 'ac'); return { text: 'AC ' + d.dc, lowered: d.dc !== d.base, tip: d.mods.map((m) => m.label + ' ' + this.signed(m.value)).join(', ') || 'AC ' + d.base }; }
        const sv = O.targetSave(t, s.key) || { bonus: t[s.key], mods: [] };
        return { text: s.label + ' ' + this.signed(sv.bonus), lowered: sv.bonus !== t[s.key], tip: (sv.mods.map((m) => m.label + ' ' + this.signed(m.value)).join(', ') || s.label + ' ' + this.signed(t[s.key])) + ' · DC ' + (10 + sv.bonus) };
      },
      numbersHidden(t) { return O.numbersHidden(t); },
      openTargetForm(t) {
        this.targetForm = t ? Object.assign({}, t) : { name: 'Enemy ' + (this.targets.length + 1), ac: '', fortitude: '', reflex: '', will: '', perception: '', maxHp: '' };
      },
      saveTargetForm() {
        const f = this.targetForm;
        if (!f) return;
        if (f.id) {
          const t = this.targets.find((x) => x.id === f.id);
          const patch = { name: f.name, maxHp: f.maxHp };
          for (const s of O.TARGET_STATS) patch[s.key] = f[s.key];
          // a new maximum with no damage taken yet: full HP
          if (t && (t.hp === null || t.hp === t.maxHp)) patch.hp = f.maxHp;
          this.setTracker(O.updateTarget(this.tracker, f.id, patch));
        } else this.setTracker(O.addTarget(this.tracker, f));
        this.targetForm = null;
      },
      pickTarget(id) {
        const t = id && this.targets.find((x) => x.id === id);
        if (t && t.dead) { this.flash(t.name + ' is dead.'); return; }
        this.setTracker(O.pickTarget(this.tracker, id));
      },
      dropTarget(t) { this.setTracker(O.removeTarget(this.tracker, t.id)); },
      /** A condition a roll put on a target (Trip, Demoralize), taken off by its chip's right-click or long press. */
      /** The conditions you put on a live creature that the GM hasn't got yet (not off-guard to you, nor ones another
       * brings). None for a dead one: the GM Aid refuses conditions on the dead. */
      unsentConds(t) { return t.live && t.condSend && !t.dead ? (t.conditions || []).filter((c) => c.key !== 'off-guard' && !c.auto && !c.sent && !c.mods) : []; },
      /** Sends them to the GM Aid through Owlbear (the GM applies them, or is asked first). The GM's own then replace
       * yours on the target (OB.mergeLive). */
      sendTargetConds(t) {
        const list = this.unsentConds(t);
        if (!list.length) return;
        if (!this.linker || this.linkStatus.level !== 'ok') { this.flash('Not linked to Owlbear just now: tell the GM.'); return; }
        const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const conditions = list.map((c) => ({ key: c.key, value: (O.CONDITION_LIST.find((x) => x.key === c.key) || {}).valued ? c.value || 1 : null }));
        const from = list.map((c) => c.until && c.until.from).filter(Boolean)[0] || '';
        if (!this.linker.send({ type: 'condition', id, tokenId: t.tokenId, conditions, title: from, from: this.character.name })) { this.flash('The link to Owlbear is down: tell the GM.'); return; }
        const keys = new Set(list.map((c) => c.key));
        // each sent condition keeps the request's id (the room's updates rebuild live targets but keep their conditions)
        this.writeTracker(O.targetConditions(this.tracker, t.id, (cs) => cs.map((c) => (keys.has(c.key) ? Object.assign({}, c, { sent: id }) : c))));
        this.flash('Sent ' + list.map((c) => this.conditionLabel(c)).join(', ') + ' on ' + t.name + ' to the GM.');
      },
      dropTargetCond(t, c) { this.setTracker(O.targetConditions(this.tracker, t.id, (list) => O.removeCondition(list, c.key))); this.flash(this.conditionLabel(c) + ' taken off ' + t.name + '.'); },
      /** The target is off-guard to you (flanked, say): the one condition a player puts on a target by hand. */
      toggleOffGuard(t) {
        const on = (t.conditions || []).some((c) => c.key === 'off-guard');
        this.setTracker(O.targetConditions(this.tracker, t.id, (list) => (on ? O.removeCondition(list, 'off-guard') : O.addCondition(list, 'off-guard', 1))));
      },
      targetOffGuard(t) { return (t.conditions || []).some((c) => c.key === 'off-guard'); },
      gmOffGuard(t) { return !!(t.live && (t.gmConditions || []).some((c) => c.key === 'off-guard')); },
      targetTurnEnded(t) {
        const r = O.targetTurnEnded(this.tracker, t.id);
        if (r.tracker !== this.tracker) this.setTracker(r.tracker);
        this.flash(t.name + "'s turn ended" + (r.note ? ': ' + r.note + '.' : '.'));
      },
      /** Damage (or healing, kind 'heal') to a target: from its HP box, or a damage roll in the log. */
      hurtTarget(t, amount, kind, e) {
        const n = parseInt(amount, 10);
        if (!t || !Number.isFinite(n) || n <= 0) return;
        if (t.live) { this.flash(t.name + "'s HP is kept by the GM: tell them " + n + (kind === 'heal' ? ' healing.' : ' damage.')); return; }
        const r = O.hurtTarget(this.tracker, t.id, kind === 'heal' ? -n : n);
        if (r.before === null) { this.flash(t.name + ' has no HP set: edit it to add them.'); return; }
        this.setTracker(r.tracker);
        this.targetHp = '';
        if (e) e.appliedTo = t.name;
        this.addLog({ title: t.name + (kind === 'heal' ? ' healed ' : ' takes ') + n, sub: 'HP ' + r.before + ' → ' + r.after + (r.after === 0 ? ' (down)' : '') });
      },
      /** A save spell's target rolls its save, with its modifier and conditions, against the spell's DC. */
      rollTargetSave(e) {
        const t = this.target, sv = t && O.targetSave(t, e.save.statistic);
        if (!sv || !Number.isFinite(e.save.dc)) return;
        const natural = Dice.d20(), total = natural + sv.bonus;
        e.targetRoll = { name: t.name, id: t.id, natural, total, bonus: sv.bonus, degree: R.degreeOfSuccess(total, e.save.dc, natural) };
      },
      /* A critical hit's specialization effect, put on the target from its log entry: the one it was rolled against, else
       * the picked one. A button, not done by itself: what gives the effect may only cover some weapons. */
      specTarget(e) { return this.targets.find((t) => t.id === e.targetId) || this.target || null; },
      specEffect(e) { return e.outcome && e.outcome.spec && !e.rollOnly ? O.critSpecEffect(e.outcome.spec.group, this.characterNow) : null; },
      /** The target's Fortitude against your class DC; a failure puts the effect on. */
      rollSpecSave(e) {
        const t = this.specTarget(e), fx = this.specEffect(e), sv = t && fx && O.targetSave(t, fx.save);
        if (!sv || !fx.dc) return;
        const natural = Dice.d20(), total = natural + sv.bonus, degree = R.degreeOfSuccess(total, fx.dc, natural);
        // (its save modifier stays unsaid while the GM hasn't revealed its numbers)
        const roll = t.name + ' rolled ' + (O.numbersHidden(t) ? 'its save' : total + ' (d20 ' + natural + ' ' + this.signed(sv.bonus) + ')') + ' vs DC ' + fx.dc + ': ' + DEGREE_LABEL[degree];
        this.applySpec(e, degree, roll);
      },
      applySpec(e, saveDegree, roll) {
        const t = this.specTarget(e);
        if (!t) return;
        const r = O.applyCritSpec(this.tracker, t.id, e.outcome.spec.group, this.characterNow, saveDegree);
        if (r.tracker !== this.tracker) this.setTracker(r.tracker);
        e.specDone = (roll ? roll + '. ' : '') + (r.resisted ? 'Nothing happens.' : r.applied.length ? 'On ' + t.name + ' now: ' + r.applied.join(', ') : t.name + ' already has it.');
      },
      /** A save spell's log entry against a live creature whose save the GM rolls (the setting is off), not yet told. */
      gmRollsSave(e) {
        const t = this.targets.find((x) => x.id === e.targetId) || null;
        return !!(t && t.live && (!this.prefs.targetSaves || O.numbersHidden(t)) && !e.targetRoll && this.target && this.target.id === t.id);
      },
      saveRowFor(e) { return e.targetRoll ? e.save.results.find((r) => r.degree === e.targetRoll.degree) : null; },
      /** Damage for a Strike: its damage now (from the card), or as it was at the attack (entries, from the log). */
      /* src: the attack's log entry: the damage is kept on it (dealt; a second roll replaces it), for its This turn step
       * and the turn's total. */
      rollStrikeDamage(o, crit, entries, ok, src) {
        const list = entries || this.strikeViews[o.id].damage;          // conditions and effects are in it (O.strikeView)
        const why = src ? src.damageWhy : this.damageWhy(o);
        const dd = crit && this.critDice(ok);
        const run = (rng) => R.rollWeaponDamage({ entries: list, evaluation: { modifierTotal: 0 }, crit, traits: o.traits.concat((src && src.addTraits) || []), rng, dice: Dice, doubleDice: dd });
        return this.rollWith(o.name + (crit ? (dd ? ' crit (dice doubled)' : ' crit ×2') : ' damage'), run, undefined, { ok, src }).then((out) => {
          const parts = out.pieces.map((p) => (p.label ? p.label + ' ' : '') + p.rolledFormula + ' ' + p.type + ' [' + p.rolled.parts.filter((x) => x.rolls).map((x) => x.rolls.join(', ')).join('; ') + ']').concat(out.extras.map((x) => x.label + ' ' + x.count + 'd' + x.sides + ' [' + x.rolls.join(', ') + ']'), out.persistent.map((p) => 'then ' + p.formula + ' persistent ' + p.type));
          if (src) src.dealt = out.total;
          const entry = this.addLog({ title: o.name + (crit ? ' critical damage' : ' damage'), sub: parts.join(' + ') + (why ? ' (' + why + ')' : '') + (out.dicePlus ? ' · Dice+' : ''), total: out.total, damage: true, parts: out.byType, src: src ? src.id : null });
          if (src && src.drains) this.drained(src, entry, out);
          const longer = src && !o.strike.pet && !o.strike.thrall && O.extendAnthem(this.tracker, this.character);
          if (longer) { this.setTracker(longer); entry.sub += ' · Martial Performance: your anthem lasts 1 round longer'; }
        });
      },
      /* A roll that may go to Dice+: run(rng) rolls it with no side effects. With Dice+ on, a dry run finds the dice it
       * needs, the companion has Dice+ roll them in Owlbear (titled label, for the table), and run is played again with
       * those dice (checked first). Whatever goes wrong, the roll still happens here, and says why. Returns a promise of
       * run's result, marked dicePlus when the dice came from Dice+. */
      /* opts.ok: a roll that goes to the table even on someone else's turn (rollsToTable). A damage roll (no flat given)
       * also tumbles in the roll highlight, landing when its dice are known. */
      rollWith(label, run, flat, opts) {
        const dmg = flat === undefined ? this.hlDamageBegin(label, run, opts && opts.src, opts) : null;
        const land = (r) => { if (dmg) this.hlDamageLand(dmg, r); return r; };
        if (!this.diceOn) return Promise.resolve(run()).then(land);
        if (!this.toTable(opts)) { this.keptHere(); return Promise.resolve(run()).then(land); }
        const sides = RD.sidesOf(run);
        const notation = RD.notation(sides, flat === undefined ? flatOfRun(run, sides) : flat || 0);
        if (!notation) return Promise.resolve(run()).then(land);
        const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
        return new Promise((resolve) => {
          let timer = null;
          const finish = (answer) => {
            if (!rollWaits.has(id)) return;
            clearTimeout(timer);
            rollWaits.delete(id);
            this.rolling = rollWaits.size;
            const ok = answer && !answer.error ? RD.check(sides, answer.dice) : { error: String((answer && answer.error) || 'Dice+ did not answer.') };
            if (!ok.error) { try { resolve(Object.assign(run(RD.queue(ok.values)), { dicePlus: true })); return; } catch (e) { ok.error = 'Dice+ dice did not fit the roll.'; } }
            // Dice+ not running in the Owlbear tab: off for a few minutes, so every roll doesn't wait for it, then tried again.
            if (/not running/i.test(ok.error)) {
              this.diceDown = ok.error;
              clearTimeout(this.diceDownTimer);
              this.diceDownTimer = setTimeout(() => { this.diceDown = ''; }, DICE_DOWN_MS);
            }
            this.flash(ok.error + ' Rolled here instead.');
            this.diceMiss = { text: ok.error, at: Date.now() };     // the log entry this roll makes says why
            resolve(run());
          };
          const restart = () => { clearTimeout(timer); timer = setTimeout(() => finish({ error: 'The Owlbear companion did not reply.' }), DICE_WAIT_MS); };
          rollWaits.set(id, { finish, restart });
          this.rolling = rollWaits.size;
          restart();
          if (!this.linker.send({ type: 'roll', id, notation, rollAs: RD.label('', label), target: this.prefs.diceShow })) finish({ error: 'The link to Owlbear is down.' });
        }).then(land);
      },
      /** Whether a roll goes to Dice+ now, with "My turn only" (OB.rollsToTable). */
      /** A critical hit's damage doubles its dice (prefs.critDoubleDice) when it goes to Dice+, so the table sees the total. */
      critDice(ok) { return !!(this.prefs.critDoubleDice && this.diceOn && this.toTable({ ok })); },
      toTable(opts) { return OB.rollsToTable(this.turn.state, this.prefs.turnRollsOnly, opts && opts.ok); },
      /** A roll kept off the table: its log entry says so (as a Dice+ fallback's does). */
      keptHere() { this.diceMiss = { text: 'not your turn in Owlbear, so it stayed off the table (My turn only)', at: Date.now() }; },
      /* The d20s for checks [{ label, bonus, twice }], rolled one after another by Dice+ (shown as "1d20+7", titled
       * label), then done(pre): pre[i] = { dice: [d20] (two with twice), dicePlus }. With Dice+ off, done(null) at once
       * and rollCheck rolls them itself. One check at a time while Dice+ rolls, so a second click doesn't spend twice. */
      /* opts.ok: to the table off your turn too (reactions, saves, flat checks); opts.hl: the roll highlight spins for
       * them while Dice+ rolls (the log entries land them). */
      /** The d20s of Strikes; the first is your stratagem's, when it fits. first: that Strike's card. */
      strikeD20s(first, checks, done, opts) {
        if (!checks.length || !O.stratagemFits(first, this.tracker)) { this.withD20s(checks, done, opts); return; }
        const n = { dice: [this.tracker.stratagem.d20], dicePlus: false, stratagem: true }, rest = checks.slice(1);
        if (rest.length) this.withD20s(rest, (pre) => done([n].concat(pre || rest.map(() => null))), opts); else done([n]);
      },
      withD20s(checks, done, opts) {
        if (!checks.length || !this.diceOn) { done(null); return; }
        if (!this.toTable(opts)) { this.keptHere(); done(null); return; }
        if (this.checkWait) { this.flash('Still waiting for your last roll in Owlbear.'); return; }
        this.checkWait = true;
        if (opts && opts.hl) this.hlBegin(checks);
        const one = (c, label) => this.rollWith(label, (rng) => [Dice.d20(rng)], c.bonus, { ok: true });
        (async () => {
          const pre = [];
          for (const c of checks) {
            const a = await one(c, c.twice ? c.label + ' (1 of 2)' : c.label);
            const dice = [a[0]];
            let dicePlus = !!a.dicePlus;
            if (c.twice) { const b = await one(c, c.label + ' (2 of 2)'); dice.push(b[0]); dicePlus = dicePlus && !!b.dicePlus; }
            pre.push({ dice, dicePlus });
          }
          return pre;
        })().then((pre) => { this.checkWait = false; done(pre); this.hlCancel(); }, (err) => { this.checkWait = false; this.hlCancel(); console.error(err); this.flash('The roll went wrong: ' + err.message); });
      },

      /* ---------- The roll highlight (Settings: Your turn) ----------
       * Checks: hlBegin puts spinning reels up while Dice+ rolls; each log entry rollCheck makes lands the next one
       * (or, rolled here, puts up a new set: the Strikes of one activity land together). Damage: rollWith begins and
       * lands it. The reel component does the tumbling (reel.js). */
      hlSlot(label, bonus, entryId, total) {
        const [lo, hi] = Number.isFinite(bonus) ? [1, 20] : [total, total];   // a check tumbles d20s; Assurance has none
        return { key: ++hlSeq, label, lo, hi, entryId, n: 0, landed: false, damage: null };
      },
      hlBegin(checks) {
        if (!this.hlOn) return;
        this.hl = { key: ++hlSeq, checks: checks.map((c) => this.hlSlot(c.label, c.bonus, null)), damage: null };
        this.hlBatch();
      },
      /** A check's log entry: it lands the reel waiting for it, tumbles again if it is up already (a hero point), or
       * starts a new set (joined by the others rolled in the same moment). */
      hlLand(e) {
        if (!this.hlOn || !e) return;
        const h = this.hl;
        const slot = h && (h.checks.find((s) => s.entryId === null) || h.checks.find((s) => s.entryId === e.id));
        if (slot) { slot.entryId = e.id; slot.n++; slot.landed = false; return; }
        const s = this.hlSlot(e.check ? e.check.label : e.title, e.check ? e.check.bonus : null, e.id, e.total);
        s.n = 1;
        if (h && this._hlBatch) h.checks.push(s);
        else this.hl = { key: ++hlSeq, checks: [s], damage: null };
        this.hlBatch();
      },
      hlBatch() {
        this._hlBatch = true;
        clearTimeout(this._hlBatchT);
        this._hlBatchT = setTimeout(() => { this._hlBatch = false; }, 0);
      },
      /** Reels still spinning once the rolls are done (no log entry came: a roll that went wrong) come down. */
      hlCancel() {
        const h = this.hl;
        if (!h || !h.checks.some((s) => s.entryId === null)) return;
        h.checks = h.checks.filter((s) => s.entryId !== null);
        if (!h.checks.length && !h.damage) this.hl = null;
      },
      /** A damage roll begins: its reel spins between the least and the most the dice can give. Returns the slot. src:
       * the entry it was rolled from: an attack up in the highlight gets it right under it (each Strike of a Double
       * Slice its own). */
      /* opts.heal: healing (green, nothing to send); opts.ally: damage to an ally (a healing check's critical failure). */
      hlDamageBegin(label, run, src, opts) {
        if (!this.hlOn) return null;
        let lo = 1, hi = 12;
        try { const a = run(() => 1), b = run((n) => n); if (Number.isFinite(a.total) && Number.isFinite(b.total)) { lo = a.total; hi = b.total; } } catch (e) { /* a roll that can't be dry-run: a plain range */ }
        const slot = { key: ++hlSeq, label, lo, hi, total: null, n: 0, landed: false, srcId: src ? src.id : null, logId: null, brk: '', heal: !!(opts && opts.heal), ally: !!(opts && opts.ally) };
        const check = src && this.hl && !this.hl.turn ? this.hl.checks.find((s) => s.entryId === src.id) : null;
        if (check) { check.damage = slot; return check.damage; }
        if (!this.hl || this.hl.turn) this.hl = { key: ++hlSeq, checks: [], damage: slot };
        else this.hl.damage = slot;
        return this.hl.damage;
      },
      /** It lands: the total and its breakdown; the log entry made next is its own (for Send). */
      hlDamageLand(slot, r) {
        if (!slot || !r || !Number.isFinite(r.total)) return;
        slot.total = r.total;
        slot.brk = O.damageBreakdown(r);
        slot.n++;
        this._hlDmgFor = slot;
      },
      /** A damage reel as it shows: its log entry (once rolled), and what can be done with it: Send to a live creature
       * (when the GM takes it), Apply to a target typed in, or tell the GM; once sent or applied, one thin line. */
      hlDamageRow(slot, under) {
        const e = slot.logId === null ? null : this.log.find((x) => x.id === slot.logId) || null;
        const t = this.target, n = e ? e.total : 0, src = slot.srcId ? this.log.find((x) => x.id === slot.srcId) || null : null;
        const act = !e || !(n > 0) || !t || slot.heal || slot.ally ? '' : t.live ? (t.damage ? 'send' : 'tell') : t.hp !== null ? 'apply' : '';
        const done = e && e.sentTo ? e.sentTo + ': ' + e.sendNote : e && e.appliedTo ? 'applied to ' + e.appliedTo : '';
        return { kind: 'dmg', key: slot.key, slot, under, entry: e, label: slot.label, lo: slot.lo, hi: slot.hi, n: slot.n, total: slot.total, brk: slot.brk, act, done, target: t, heal: slot.heal,
          // healing: the entry it came from, for who gets it; damage: the conditions and effects in it
          src, from: src && this.healAmountOf(src) > 0 ? src : null, why: slot.heal || !src ? '' : src.damageWhy || '' };
      },
      /** Damage or Crit under a check in the highlight: as the log's buttons. */
      hlDamage(e, crit) { if (e.strikeId) this.damageFromLog(e, crit); else this.spellAttackDamage(e, crit); },
      /** The roll under a check that isn't an attack: a healing check's healing, or what its result deals. */
      /** The healing an entry's roll came to, to give out: 0 until it is rolled. */
      healAmountOf(e) { return e.healed > 0 ? e.healed : e.alsoHeals && e.rolled ? e.rolled.total : 0; },
      hlCast(e) { if (e.outcome && e.outcome.heal) this.rollHealing(e); else if (e.save) this.rollSaveDamage(e); },
      hlOut(e) { if (e.outcome && e.outcome.heal) this.rollHealing(e); else if (e.outcome && e.outcome.damage) this.rollOutcomeDamage(e); },
      /** End turn: the damage rolled this turn, tumbling to its total in the highlight. */
      hlTurnEnd(sum) {
        if (!this.hlOn) return;
        this.hl = { key: ++hlSeq, checks: [], damage: null, turn: { key: ++hlSeq, total: sum.total, count: sum.count, sent: sum.sent || 0, hi: Math.max(10, sum.total * 2), n: 1, landed: false } };
      },
      hlTone(degree) { return { criticalSuccess: 'crit', success: 'hit', failure: 'miss', criticalFailure: 'fumble' }[degree] || 'plain'; },
      /** What Dice+ shows beside your name for a check: "Longsword attack", "Trip (Athletics)", "Reflex". */
      checkLabel(o, roll) {
        const attack = o.strike || O.isSpellAttack(o);
        const skill = roll && roll.skill ? this.cap(roll.skill) : '';
        const heal = !attack && this.healNow(o);
        if (heal) return o.name + ' (' + (skill || 'Medicine') + ', DC ' + heal.tier.dc + ')';
        return o.name + (attack ? ' attack' : skill && skill.toLowerCase() !== String(o.name).toLowerCase() ? ' (' + skill + ')' : '');
      },
      /** Damage to a live creature, sent to the GM Aid through Owlbear (when the GM takes it). parts: the damage by type,
       * for the GM Aid's resistances and weaknesses. */
      sendDamage(t, amount, e, parts) {
        const n = parseInt(amount, 10);
        if (!t || !t.live || !t.damage || !(n > 0)) return;
        // the GM Aid refuses damage to the dead too ("<name> is dead."): said here without asking
        if (t.dead) { this.flash(t.name + ' is dead.'); return; }
        if (!this.linker || this.linkStatus.level !== 'ok') { this.flash('Not linked to Owlbear just now: tell the GM ' + n + ' damage.'); return; }
        const id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const typed = O.damageParts(parts && parts.length ? parts : [{ type: 'untyped', amount: n }]);
        if (!this.linker.send({ type: 'damage', id, tokenId: t.tokenId, amount: n, parts: typed, title: e ? e.title : '', from: this.character.name })) { this.flash('The link to Owlbear is down: tell the GM ' + n + ' damage.'); return; }
        if (e) Object.assign(e, { sentTo: t.name, sendId: id, sendNote: 'Sending...' });
      },
      /** A save spell's damage after the target's save, by type, for sending to the GM Aid. */
      savePartsFor(e) {
        const row = this.saveRowFor(e);
        return row && e.rolled ? O.damageParts(e.rolled.byType, row.share) : [];
      },
      /** The GM rolled the creature's save and said how it went: that result's row is picked, as a roll here would. */
      pickSaveResult(e, r) {
        const t = this.targets.find((x) => x.id === e.targetId) || this.target;
        if (!t || e.targetRoll) return;
        e.targetRoll = { name: t.name, id: t.id, degree: r.degree, told: true };
      },
      /** Damage or Crit on an attack in the log: the damage the Strike had when it was made. */
      damageFromLog(e, crit) {
        const o = this.character && this.character.options.find((x) => x.id === e.strikeId);
        if (o) this.rollStrikeDamage(o, crit, e.damage, e.offTurnOk, e);
      },
      toggleExtra(x) {
        if (x.auto) { this.flash(x.label.replace(/ \+.*$/, '') + ' is on ' + x.auto + ': it follows the state, not a switch.'); return; }
        this.setTracker(O.toggleExtra(this.tracker, this.character, x.id));
      },
      /** Puts an entry at the top of the log and returns it as the log holds it, so later changes to it show. */
      addLog(entry) {
        // a roll meant for Dice+ but made here (just now): its entry says why
        if (this.diceMiss && Date.now() - this.diceMiss.at < 3000 && !entry.divider) { entry = Object.assign({ diceNote: this.diceMiss.text }, entry); this.diceMiss = null; }
        this.log.unshift(Object.assign({ id: Date.now() + Math.random(), time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }, entry));
        if (this.log.length > 80) this.log.pop();
        // a damage roll that just landed in the roll highlight: this entry is its own (Send there sends it)
        if ((entry.damage === true || entry.healing === true) && this._hlDmgFor && entry.src === this._hlDmgFor.srcId) { this._hlDmgFor.logId = this.log[0].id; this._hlDmgFor = null; }
        return this.log[0];
      },
      toggle(id) { this.open = Object.assign({}, this.open, { [id]: !this.open[id] }); }
    }
  };
  const app = Vue.createApp(ROOT);
  /* An error in the app's own code (drawing the page, a click, a watcher): the notice in oops.js says so. */
  const OOPS = window.BLOops;
  app.config.errorHandler = (err) => OOPS.report(err, 'the app');
  OOPS.setVersion((/[?&]v=(\w+)/.exec((document.currentScript && document.currentScript.src) || '') || [])[1] || '');

  /* The card. It reads everything from the app: each of the app's methods, computed values and the data below is here
   * under the same name, so its template reads like the app's own. Its action buttons call act(), which plans or does
   * the step. */
  const ROOT_DATA = ['open', 'healFor', 'castRank', 'spellMode', 'skillPick', 'timeTold', 'healPick', 'prefs', 'activityPick'];
  const forwarded = { computed: {}, methods: {} };
  for (const k of Object.keys(ROOT.computed).concat(ROOT_DATA)) forwarded.computed[k] = function () { return this.$root[k]; };
  for (const k of Object.keys(ROOT.methods)) forwarded.methods[k] = function (...a) { return this.$root[k](...a); };
  delete forwarded.methods.act;
  /* v-hold="fn": a right-click, or a long press on a touch screen (which has no right-click), calls fn(event). fn calls
   * preventDefault itself when the browser's menu should not open. The click that ends a long press is swallowed, so it
   * doesn't count as a click too, and so is a touch browser's own contextmenu for the same press. */
  const HOLD_MS = 500, HOLD_SLACK = 900;
  app.directive('hold', {
    mounted(el, binding) {
      el._hold = binding.value;
      let timer = null, x = 0, y = 0;
      const cancel = () => { clearTimeout(timer); timer = null; };
      const recent = () => el._holdAt && Date.now() - el._holdAt < HOLD_SLACK;
      el.addEventListener('contextmenu', (e) => {
        if (recent()) { e.preventDefault(); return; }       // the long press already did it
        const touch = !!timer;
        cancel();
        if (touch) el._holdAt = Date.now();                   // a touch browser's long press: swallow the click after it
        if (el._hold) el._hold(e);
      });
      el.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'touch') return;
        x = e.clientX; y = e.clientY;
        cancel();
        timer = setTimeout(() => { timer = null; el._holdAt = Date.now(); if (el._hold) el._hold(e); }, HOLD_MS);
      });
      el.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel(); });
      for (const t of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(t, cancel);
      el.addEventListener('click', (e) => { if (recent()) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);
    },
    updated(el, binding) { el._hold = binding.value; }
  });
  /* AC, the three saves (one joined chip, as the GM Aid's) and Perception: in the header, or in the bottom bar's Hit
   * points panel. hp: the HP stat too (the header's, with no panel for Hit points). */
  app.component('stat-chips', {
    template: '#stat-chips',
    props: { hp: { type: Boolean, default: false } },
    computed: forwarded.computed,
    methods: forwarded.methods
  });
  /* Who gets the healing just rolled: under its log entry and in the roll highlight. e: the log entry; n: the HP;
   * many: an area's, so everyone in it can be ticked. */
  app.component('heal-btns', {
    template: '#heal-btns',
    props: { e: { type: Object, required: true }, n: { type: Number, required: true }, many: { type: Boolean, default: false } },
    computed: forwarded.computed,
    methods: forwarded.methods
  });
  /* What your feats add to the Harm or Heal of a log entry (O.riders), each with its own healing buttons. */
  app.component('rider-rows', {
    template: '#rider-rows',
    props: { e: { type: Object, required: true } },
    computed: forwarded.computed,
    methods: forwarded.methods
  });
  /* What an item in the GM's shops and loot is: its page, and its rules or its spell's. r: { x, is, url, text }; none: said when the app has no rules for it. */
  app.component('ware-about', {
    template: '#ware-about',
    props: { r: { type: Object, required: true }, none: { type: String, default: '' } },
    computed: forwarded.computed,
    methods: forwarded.methods
  });
  /* A check's bonus taken apart: the sheet's number, then each modifier with where it came from. */
  app.component('roll-parts', {
    template: '#roll-parts',
    props: { e: { type: Object, required: true } },
    computed: forwarded.computed,
    methods: forwarded.methods
  });
  /* The pets' lanes: each pet's actions this turn (pips), what it can still do, Command, and its HP. */
  app.component('pet-lanes', {
    template: '#pet-lanes',
    computed: forwarded.computed,
    methods: Object.assign({}, forwarded.methods, { command(p) { if (p.cmd) this.$root.act(p.cmd); } })
  });
  app.component('option-card', {
    template: '#option-card',
    props: { c: { type: Object, required: true }, step: { type: Object, default: null }, row: { type: Boolean, default: false }, line: { type: Boolean, default: false } },
    computed: Object.assign({}, forwarded.computed, {
      /** The grid's action button plans the step (only off the bar). */
      planning() { return !this.step && this.$root.plansIt(this.c.o); },
      /** One line (the Line card style, and always in the Reactions column: line), until its name is clicked; never This turn's. */
      lined() { return !this.step && (this.line || this.prefs.cardStyle === 'line'); },
      asLine() { return this.lined && !this.$root.isExpanded(this.c.o.id); }
    }),
    methods: Object.assign({}, forwarded.methods, {
      act(actions, opts) { this.$root.act(this.c, actions, opts, this.step); },
      actTitle(t) { return this.planning ? 'Add it to This ' + (this.$root.exploring ? 'exploration' : 'turn') : t; }
    })
  });
  /* The roll highlight's reel: while value is null (the dice are out) a blurred number tumbles at full speed; once it is
   * known the reel slows for about a second (RL.landing) and lands on it, with a flash in its tone (hit, miss, crit,
   * fumble, dmg). mod: a check's modifier: the reel tumbles d20s and lands on the die (value - mod), the modifier pops
   * up beside it, then the number bounces to the total and flashes. run: raised to land it again (a hero point's
   * reroll). still: it has landed before (the page came back from Home or another layout), so it is just shown.
   * With reduced motion asked for, it lands on the total at once. */
  const REDUCED = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  app.component('roll-reel', {
    template: '#roll-reel',
    props: { value: { type: Number, default: null }, mod: { type: Number, default: null }, lo: { type: Number, default: 1 }, hi: { type: Number, default: 20 }, tone: { type: String, default: 'plain' }, run: { type: Number, default: 0 }, still: { type: Boolean, default: false } },
    emits: ['landed'],
    data() { return { shown: null, tick: 0, dur: RL.SPIN_MS, blur: 0, phase: 'spin', flash: '', modShown: '', summed: false }; },
    watch: { run() { this.go(); } },
    mounted() { if (this.still && this.value !== null) this.rest(); else this.go(); },
    beforeUnmount() { this.stop(); },
    methods: {
      /** Landed already: the total, with its modifier beside it, and nothing moving. */
      rest() {
        if (Number.isFinite(this.mod)) { this.modShown = RL.modText(this.mod); this.summed = true; }
        this.phase = 'done';
        this.shown = this.value;
        this.blur = 0;
      },
      stop() { clearTimeout(this.timer); clearTimeout(this.flashTimer); },
      show(n, d) { this.shown = n; this.dur = d; this.blur = RL.blurFor(d); this.tick++; },
      go() {
        this.stop();
        this.flash = '';
        this.modShown = '';
        this.summed = false;
        if (this.value === null || this.value === undefined) { this.phase = 'spin'; this.spin(); return; }
        if (REDUCED && REDUCED.matches) { this.land(); return; }
        this.phase = 'slow';
        const steps = RL.landing(RL.LAND_MS);
        const withMod = Number.isFinite(this.mod);
        let i = 0;
        const next = () => {
          if (i >= steps.length - 1) { if (withMod) this.landDie(); else this.land(); return; }
          const d = steps[i++];
          this.show(RL.between(this.lo, this.hi, this.shown), d);
          this.timer = setTimeout(next, d);
        };
        next();
      },
      spin() {
        this.show(RL.between(this.lo, this.hi, this.shown), RL.SPIN_MS);
        this.timer = setTimeout(() => this.spin(), RL.SPIN_MS);
      },
      /** A check: the die lands and rests, its modifier pops up, then the total. */
      landDie() {
        this.phase = 'nat';
        this.show(this.value - this.mod, RL.SLOW_MS);
        this.blur = 0;
        this.timer = setTimeout(() => {
          this.phase = 'mod';
          this.modShown = RL.modText(this.mod);
          this.timer = setTimeout(() => { this.summed = true; this.land(); }, RL.MOD_MS);
        }, RL.NAT_HOLD_MS);
      },
      land() {
        this.phase = 'done';
        this.show(this.value, RL.SLOW_MS);
        this.blur = 0;
        this.flash = this.tone;
        this.flashTimer = setTimeout(() => { this.flash = ''; }, 900);
        this.$emit('landed');
      }
    }
  });
  // Mounted once the saved data is read from localStorage and IndexedDB (store.js), whichever is newer.
  Promise.all([SAVER.load(), PORTRAIT_SAVER.load(), BUILDS.load()])
    .then(([store, portraits, builds]) => { PRELOAD = { store, portraits, builds }; }, () => {})
    .then(() => {
      const vm = app.mount('#app');
      OOPS.setExport(() => { if (!Object.keys(vm.savedCharacters()).length) return false; vm.exportAll(); return true; });
    })
    .catch((e) => OOPS.report(e, 'starting the app'));
})();
