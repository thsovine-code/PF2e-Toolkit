/* Bone Ledger player: the tutorial. Its steps, which of them show for this page as it is set up, and where its box goes beside
 * what it points at. No screen in it: app.js draws it (startTour) and Settings, Tutorial plays it again.
 * Works in Node (require) and in the browser (window.BLTour). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BLTour = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const PARTS = [
    { key: 'start', label: 'Your character', about: 'Getting one in from Pathbuilder 2e, and where everything about it is.' },
    { key: 'turn', label: 'Playing a turn', about: 'Your hit points, the cards, This turn, rolls and reactions.' },
    { key: 'space', label: 'Your space', about: 'The layout, the cards\' look, favorites, colours and settings.' }
  ];

  /* The steps, in order. c is the page as it stands (app.js tourCtx): { character, demo, choices (a class choice is open),
   * exploring, panels, planOn (steps are planned: This turn, or This exploration), quick, reactions, highlight, log, favStrip, hideBlocked, row (This turn's row shows) }.
   *   text: its paragraphs, **bold** for what is written on the page; one that is false is left out.
   *   at: what it points at, the first of these that is on the page. None: the box stands on its own.
   *   when: only with this. shows: what the app opens for it: 'home', 'chars' (the Characters menu) or 'settings' (on the page tab).
   *   cards: it needs the Actions tab's Now cards. pick: what can be done in its box (index.html).
   *   clear: the rest of the page isn't darkened, as it changes with what is picked; the box then keeps to one side. */
  const STEPS = [
    { key: 'hello', part: 'start', pick: 'parts', title: 'Welcome to the Bone Ledger', text: (c) => [
      'It reads your Pathbuilder 2e character and shows everything you can do, with what you can use right now and why.',
      c.character ? 'Play it all, or go straight to a part.' : 'This tour takes a few minutes: getting your character in, playing a turn, and setting the page up the way you like it.',
      'The page works while the tour is open, so try things as you go.'] },
    { key: 'load', part: 'start', pick: 'load', shows: 'home', at: () => ['.welcome-actions'], title: 'Get your character in', text: (c) => [
      'In Pathbuilder 2e, **Menu**, **Export JSON** shows a number: the JSON ID. **Import** takes that number, or a JSON or PDF file.',
      c.character ? 'After you level up, import it again. Its turn state and your changes stay.' : 'No character at hand? Take the tour with a demo.'] },
    { key: 'chars', part: 'start', when: (c) => c.character, shows: 'chars', at: () => ['.chars-menu', '.chars-btn'], title: 'Characters and Home', text: () => [
      '**Characters** holds what you need between sessions: switching, **Import**, **Export** and a link to Pathbuilder.',
      'Your characters are kept in this browser only. **Export** saves them all to a backup file, which **Import** brings back anywhere.',
      '**Home** goes to the opening screen, and back.'] },
    { key: 'check', part: 'start', when: (c) => c.character, cards: true, at: () => ['.pages'], title: 'Look it over', text: (c) => [
      '**Gear** has what you carry, wear and invest. Change it there and your numbers follow.',
      '**Spells**, **Skills** and **Details** have the rest of your sheet.',
      c.choices && 'Your file doesn\'t name every class choice: pick yours in the line above, and its cards join the rest.'] },

    { key: 'bar', part: 'turn', when: (c) => c.character, at: () => ['.turnbar'], title: 'Where you stand', text: (c) => [
      c.exploring ? 'You are in **Exploration**: a clock, for what you do between fights. **Encounter** has your actions, your reaction and your multiple attack penalty here.'
        : 'Your actions, your reaction and your multiple attack penalty. Click a spent action to get it back.',
      !c.exploring && '**Exploration** has a clock instead, for what you do between fights.',
      '**Undo** (Ctrl+Z) takes back what you did, one step at a time.'] },
    { key: 'you', part: 'turn', when: (c) => c.character && c.panels !== 'none', at: (c) => [c.panels === 'side' ? '.side' : '.foot-bar'], title: 'Hit points and hands', text: () => [
      'Click the big number and type: **-7** is damage, **+5** heals, **30** sets it.',
      '**+** adds a condition or an effect. Your attacks, AC, saves and DCs follow.',
      'What is in your hands decides which Strikes are ready.'] },
    { key: 'cards', part: 'turn', when: (c) => c.character, cards: true, at: () => ['.options .group'], title: 'Everything you can do', text: (c) => [
      'Each card is something you can do, with its numbers as they stand now.',
      !c.exploring && 'A gold card was opened up by your turn. An amber one has something for you to check.',
      c.hideBlocked && 'What you can\'t use yet is hidden. Click the count beside a section\'s name to see it, and why.'] },
    { key: 'plan', part: 'turn', when: (c) => c.character && c.planOn, at: () => ['.turn-row .planbar'], title: 'Plan it, then do it', text: (c) => [
      c.exploring ? 'A card\'s button adds it here as a step, with the time it will take.' : 'A card\'s button adds it here as a step. Drag the steps into order: each says whether you can still use it by then.',
      c.exploring ? 'The step\'s own button does it: that rolls it and moves the clock on.' : 'The step\'s own button does it: that rolls it and spends the actions.',
      c.quick && '**Strike | Stride | Step** in the corner is the quick way. Try one: Undo takes it back.'] },
    { key: 'roll', part: 'turn', when: (c) => c.character && (c.highlight || c.log), at: (c) => [c.highlight ? '.roll-hl' : '.log'], title: 'Your rolls', text: (c) => [
      'Your latest roll lands here, with what went into it, and its damage under it.',
      'Add a target or type a **DC** at the top, and the app says whether you hit. Without one, pick the result the GM tells you.',
      c.highlight && c.log && 'Every roll stays in the **Rolls** column.'] },
    { key: 'react', part: 'turn', when: (c) => c.character && c.reactions, at: () => ['.react-wrap'], title: 'Reactions', text: () => [
      'These are for the others\' turns, and the column lights up then.',
      'To keep one here, right-click it among the cards (or hold it, on a touch screen) and pick **Pin to favorites**.'] },
    { key: 'end', part: 'turn', when: (c) => c.character && !c.exploring, at: () => ['.turn-buttons'], title: 'When it\'s over', text: (c) => [
      '**End turn** ends what lasts until then.' + (c.planOn ? ' The bar is then for your next turn, to plan while the others act.' : ''),
      '**End encounter** brings back what you use once a fight, and ends the likes of rage and panache.',
      '**New day** is your daily preparations: hit points, spells and uses come back.'] },

    { key: 'layout', part: 'space', when: (c) => c.character, clear: true, pick: 'layout', at: (c) => (c.panels === 'none' ? [] : [c.panels === 'side' ? '.side' : '.foot-bar']), title: 'Where things go', text: () => [
      'Your hit points, hands, states and spells can sit at the top, in a side panel, or along the bottom. Try them: the page changes as you click.'] },
    { key: 'look', part: 'space', when: (c) => c.character, clear: true, cards: true, pick: 'cards', at: () => ['.options .group'], title: 'How the cards look', text: () => [
      '**Line** fits the most on a screen. Click a card\'s name there to open it.'] },
    { key: 'edges', part: 'space', when: (c) => c.character && c.row, at: () => ['.turn-hsplit'], title: 'Drag the lines', text: () => [
      'This one sets how tall This turn is. The ones between the columns set their widths.',
      'Double-click a line to put it back.'] },
    { key: 'pins', part: 'space', when: (c) => c.character, cards: true, at: (c) => [c.favStrip ? '.fav-strip' : '.fav-tab'], title: 'Keep your favorites close', text: (c) => [
      'Right-click a card (or hold it, on a touch screen) and pick **Pin to favorites**.',
      c.favStrip ? 'Pinned cards are chips here: click one to add it to your turn. The star shows them as whole cards.' : 'Pinned cards are under **Favorites**.',
      'The same menu dims a card you don\'t want this fight.'] },
    { key: 'colours', part: 'space', clear: true, pick: 'colours', title: 'Pick your colours', text: () => [
      'You can also put a picture of your character behind the page: **Portrait**, in Settings.'] },
    { key: 'settings', part: 'space', shows: 'settings', tab: 'automation', at: () => ['.settings', '.settings-wrap'], title: 'The rest is in Settings', text: () => [
      '**Automation** lists what the app does for you. Switch off what you would rather do by hand.',
      '**Owlbear Rodeo** links this page to your table there: the GM\'s creatures become your targets, and your hit points stay the same in both.',
      'A dot marks a page you changed, and **Back to the defaults** resets them.'] },
    { key: 'done', part: 'space', pick: 'done', title: 'That\'s the tour', text: (c) => [
      c.demo ? 'You have been looking at a demo. Import your own character when you are ready, then remove the demo under **Characters**.' : 'Everything is saved as you go, in this browser.',
      'To see it again: **Settings**, **Tutorial**.'] }
  ];

  const open = (s, c) => !s.when || !!s.when(c);
  /** The steps that show with the page as it is. */
  const steps = (c) => STEPS.filter((s) => open(s, c));

  /** "**Import** takes it" as [{ b: true, t: 'Import' }, { b: false, t: ' takes it' }]. */
  const pieces = (text) => text.split('**').map((t, i) => ({ b: i % 2 === 1, t })).filter((x) => x.t);

  /** One step as it reads now, with its place in its part ({ label, n, of }, counted as with a character, which is on its
   * way); null when it doesn't show. */
  function step(c, key) {
    const s = STEPS.find((x) => x.key === key);
    if (!s || !open(s, c)) return null;
    const part = PARTS.find((p) => p.key === s.part), mates = steps(Object.assign({}, c, { character: true })).filter((x) => x.part === s.part);
    return { key: s.key, title: s.title, text: s.text(c).filter(Boolean).map(pieces), at: s.at ? s.at(c) : [], shows: s.shows || '', tab: s.tab || '', cards: !!s.cards, pick: s.pick || '', clear: !!s.clear,
      label: part.label, n: mates.indexOf(s) + 1, of: mates.length };
  }

  /** The step after this one (dir 1) or before it (-1) that shows; null at either end. Without a character it is never past loading one. */
  function move(c, key, dir) {
    for (let i = STEPS.findIndex((s) => s.key === key) + dir; i >= 0 && i < STEPS.length; i += dir) {
      if (!c.character && dir > 0 && STEPS[i].part !== 'start') return null;
      if (open(STEPS[i], c)) return STEPS[i].key;
    }
    return null;
  }

  /** Where a part starts: without a character, every part starts with loading one. The first part's own start is the welcome, which only a whole tour needs. */
  function first(c, part) {
    if (!part) return 'hello';
    if (!c.character || part === 'start') return 'load';
    const s = steps(c).find((x) => x.part === part);
    return s ? s.key : 'hello';
  }

  /* ---------- Where it goes ---------- (rectangles are { left, top, right, bottom } in the window; view is { w, h }) */
  const GAP = 14, EDGE = 12, PAD = 6, NARROW = 640;

  /** The ring round what it points at: a little wider, and never past the window's edges. null when none of it is on screen. */
  function ring(at, view) {
    if (!at) return null;
    const r = { left: Math.max(3, at.left - PAD), top: Math.max(3, at.top - PAD), right: Math.min(view.w - 3, at.right + PAD), bottom: Math.min(view.h - 3, at.bottom + PAD) };
    return r.right > r.left && r.bottom > r.top ? r : null;
  }

  /** The box's top left corner: under what it points at, else above it, right or left of it; with no room beside it, at the
   * foot, on the side away from it. aside: at the right, whatever it points at (its buttons stay put while the page changes).
   * On a phone it is the window's width, at the end where it covers less of the target. */
  function place(at, box, view, aside) {
    const right = view.w - box.w - EDGE, foot = view.h - box.h - EDGE;
    const x = (n) => Math.max(EDGE, Math.min(right, n)), y = (n) => Math.max(EDGE, Math.min(foot, n));
    if (view.w <= NARROW) return { x: x(0), y: !aside && at && at.bottom - y(foot) > Math.max(0, EDGE + box.h - at.top) ? EDGE : y(foot) };
    if (aside) return { x: x(right), y: y((view.h - box.h) / 2) };
    if (!at) return { x: x((view.w - box.w) / 2), y: y((view.h - box.h) / 2) };
    const midX = (at.left + at.right - box.w) / 2, midY = (at.top + at.bottom - box.h) / 2;
    if (at.bottom + GAP <= foot) return { x: x(midX), y: at.bottom + GAP };
    if (at.top - GAP - box.h >= EDGE) return { x: x(midX), y: at.top - GAP - box.h };
    if (at.right + GAP <= right) return { x: at.right + GAP, y: y(midY) };
    if (at.left - GAP - box.w >= EDGE) return { x: at.left - GAP - box.w, y: y(midY) };
    return { x: (at.left + at.right) / 2 < view.w / 2 ? x(right) : EDGE, y: y(foot) };
  }

  /** How far to scroll the page so what it points at shows between top (the height of the bars that stay up there) and the
   * window's foot: 0 when it does, its head when it is taller than that, else its middle. On a phone always its head, which
   * leaves the foot for the box. */
  function scrollBy(at, top, view) {
    if (at && view.w <= NARROW) return Math.round(at.top - top - GAP);
    if (!at || (at.top >= top && at.bottom <= view.h)) return 0;
    return Math.round(at.bottom - at.top > view.h - top - 2 * GAP ? at.top - top - GAP : (at.top + at.bottom) / 2 - (top + view.h) / 2);
  }

  return { PARTS, STEPS, steps, step, move, first, pieces, ring, place, scrollBy };
});
