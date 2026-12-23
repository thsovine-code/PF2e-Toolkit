/* The PF2e GM Aid's front door in Owlbear: what the hosted extension does before the app's own page takes over.
 *
 * The GM Aid's bridge is served by the app on the GM's computer (http://localhost:41749). Owlbear reads an extension's
 * manifest and opens its pages in the browser of everybody in the room, so with the manifest there too, every player was
 * asked whether owlbear.rodeo may reach their own computer, for a page only the GM has. So the manifest and these small
 * pages are hosted, and only a GM's copy goes on to the app.
 *
 * It can't reach the app by itself: a browser keeps a page inside Owlbear's from this computer unless Owlbear hands on its
 * permission, which its extensions can't ask for. It asks Owlbear to open the app's page instead, as a popover with no size.
 * Then it is Owlbear that opens it, with the permission the GM gave Owlbear, and the page is an extension page like any other.
 *
 * The pages talk over an Owlbear broadcast that stays in this browser ('LOCAL'). Owlbear says which connection sent a
 * message, and only this tab's own are heard, since anybody in the room can send on any channel:
 *   from here:       { type: 'there?' }   is the app's page up?   { type: 'look' }  what does the window show?
 *                    { type: 'again' }    the window's button: try to open it again
 *   the app's page:  { type: 'here', version }                    { type: 'panel', bridges, panel }  (its /obr/panel) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.GMAidDoor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const CHANNEL = 'com.pf2e-gm-aid/door';
  const PAGE = 'http://localhost:41749/obr/door.html';       // the GM Aid's src/obr-link.js; its port is fixed
  const POPOVER = 'pf2e-gm-aid/bridge';
  const TIMES = {
    open: 15000,        // from opening the app's page to wondering whether it came
    answer: 3000,       // how long it gets to answer
    retry: 2000,        // before asking Owlbear again, when it is slow or refuses
    look: 1000          // how often the open window asks what to show
  };

  /* Asks until Owlbear answers; undefined once it no longer matters. */
  async function until(job, ms, stopped) {
    while (!stopped()) {
      try { return await job(); } catch (e) { /* slow, or too much at once */ }
      await new Promise((resolve) => setTimeout(resolve, ms));
    }
    return undefined;
  }
  const say = (obr, type) => obr.broadcast.send(CHANNEL, { type }, 'LOCAL').catch(() => { /* asked again, or the next look */ });

  /* The background page. o: { obr, known: { get, set }, times }. known: whether the app has ever answered in this browser.
   *
   * Once it has, the browser's permission is given, so the page is tried again for as long as it takes: the app may be
   * started after Owlbear. Before that it is tried once. The browser may be asking the GM right then, and closing the page
   * would take the question away; asked and taken away a few times, a browser stops asking and refuses by itself. The
   * window has a button for it. */
  function start(o) {
    const { obr, known } = o, t = Object.assign({}, TIMES, o.times);
    let mine = null, here = false, timer = null, over = false;
    const stopped = () => over;
    const later = (fn, ms) => { clearTimeout(timer); if (!over) timer = setTimeout(fn, ms); };

    async function open() {
      const popover = { id: POPOVER, url: PAGE, width: 0, height: 0, hidePaper: true, disableClickAway: true, anchorReference: 'POSITION', anchorPosition: { left: 0, top: 0 } };
      await until(() => obr.popover.open(popover), t.retry, stopped);
      if (!here) later(() => check(false), t.open);
    }
    /* Asked before it is closed: one that is up and only slow to say so must not be taken away in the middle of a fight. */
    function check(asked) {
      here = false;
      say(obr, 'there?');
      later(async () => {
        if (here || !(asked || known.get())) return;
        await obr.popover.close(POPOVER).catch(() => { /* it was not open */ });
        open();
      }, t.answer);
    }
    function hear(event) {
      const type = event && event.connectionId === mine && event.data && event.data.type;
      if (type === 'here') { here = true; clearTimeout(timer); known.set(); }
      if (type === 'again') check(true);
    }

    const started = (async () => {
      const role = await until(() => obr.player.getRole(), t.retry, stopped);
      if (role !== 'GM') return false;                       // a player's copy stops here: nothing of theirs is asked or opened
      mine = await until(() => obr.player.getConnectionId(), t.retry, stopped);
      if (over) return false;
      obr.broadcast.on(CHANNEL, hear);
      await open();
      return true;
    })();
    return { started, stop() { over = true; clearTimeout(timer); } };
  }

  /* The extension's window. Owlbear loads it with the room and keeps it, open or not, so it asks only while it is open.
   * draw(got): what the app's page answered ({ bridges, panel }), or null when no page answers; draw.player() for a player. */
  function watch(o) {
    const { obr, draw } = o, t = Object.assign({}, TIMES, o.times);
    let mine = null, open = false, timer = null, heardAt = 0, over = false;
    const stopped = () => over;

    function look() {
      clearTimeout(timer);
      if (!open || over) return;
      if (Date.now() - heardAt > t.answer) draw(null);
      say(obr, 'look');
      timer = setTimeout(look, t.look);
    }
    function turned(isOpen) {
      if (open === !!isOpen) return;
      open = !!isOpen;
      if (open) heardAt = Date.now();                        // time to answer before it is said that nobody does
      look();
    }

    const started = (async () => {
      const role = await until(() => obr.player.getRole(), t.retry, stopped);
      if (over) return false;
      if (role !== 'GM') { draw.player(); return false; }
      mine = await until(() => obr.player.getConnectionId(), t.retry, stopped);
      if (over) return false;
      obr.broadcast.on(CHANNEL, (event) => {
        if (!event || event.connectionId !== mine || !event.data || event.data.type !== 'panel') return;
        heardAt = Date.now();
        draw({ bridges: Number(event.data.bridges) || 0, panel: event.data.panel || null });
      });
      let told = false;                                      // a change while the question is out is newer than its answer
      obr.action.onOpenChange((isOpen) => { told = true; turned(isOpen); });
      const now = await obr.action.isOpen().catch(() => true);
      if (!told) turned(now);
      return true;
    })();
    return { started, again: () => say(obr, 'again'), stop() { over = true; clearTimeout(timer); } };
  }

  return { CHANNEL, PAGE, POPOVER, TIMES, start, watch };
});
