/* The two pages of the GM Aid's hosted extension (door.js has the rules). background.html runs while the room is open and
 * opens the app's own page for a GM. window.html is the extension's button in Owlbear: it shows what the app sends, and
 * changes nothing. How it is drawn follows the window the app itself serves (the GM Aid's obr-bridge/popover.js). */
import { createOwlbear } from '../player/owlbear/obr-client.js?v=2ed08331';

const DOOR = window.GMAidDoor;
const obr = createOwlbear();
const at = (id) => document.getElementById(id);

if (document.body.dataset.mode === 'background') {
  const KEY = 'pf2e-gm-aid.door';
  let known = false;                             // kept here too: some browsers forget what a page inside another one saves
  try { known = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }
  obr.onReady(() => DOOR.start({
    obr,
    known: { get: () => known, set() { if (known) return; known = true; try { localStorage.setItem(KEY, '1'); } catch (e) { /* for this visit only */ } } }
  }));
}

if (document.body.dataset.mode === 'window') {
  const MIN_H = 150, MAX_H = 900;
  const SWITCH = 'Settings > Owlbear > Owlbear link';
  const SAYS = { on: 'On', off: 'Off', wait: 'On, but waiting' };
  let drawn = '', height = 0;

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const write = (id, text, cls) => {
    const e = at(id);
    if (e.textContent !== text) e.textContent = text;        // unchanged words are left alone, or a screen reader says them again
    e.className = cls || '';
    e.hidden = !text;
  };

  /* One setting: its name, then a switch, or for a choice the words of what was chosen. */
  function rowEl(r) {
    const state = SAYS[r.state] ? r.state : 'off', li = el('li', 'row ' + state + (r.sub ? ' sub' : '')), name = el('span', 'name', String(r.label));
    if (r.why) name.append(el('span', 'why', String(r.why)));
    li.append(name);
    if (r.text) li.append(el('span', 'value', String(r.text)));
    if (!r.text || /^\d/.test(r.text)) {                     // a switch with sliders has their values beside it ("60%, 15 a minute")
      const s = el('span', 'switch');
      s.append(el('span', 'unseen', SAYS[state]));
      li.append(s);
    }
    return li;
  }
  function groupEl(g) {
    const box = el('section', 'group'), head = el('h2', '', String(g.label)), list = el('ul');
    if (g.of) head.append(el('span', 'count', g.on + ' of ' + g.of + ' on' + (g.waiting ? ', ' + g.waiting + ' waiting' : '')));
    list.append(...(g.rows || []).map(rowEl));
    box.append(head, list);
    return box;
  }

  /* As tall as what it shows, up to a part of the screen; past that it scrolls. If Owlbear won't, it just scrolls. */
  function fit() {
    const most = Math.min(MAX_H, Math.round((window.screen.availHeight || 1000) * 0.65));
    const h = Math.min(most, Math.max(MIN_H, Math.ceil(at('window').getBoundingClientRect().height)));
    if (h === height) return;
    height = h;
    obr.action.setHeight(h).catch(() => { /* it scrolls */ });
  }

  /* got: null when the app's page isn't there; with no bridges the page is there and waits for the app, which it finds by
   * itself. The last settings stay in view, faded, while the link is down. */
  function draw(got) {
    const linked = !!got && got.bridges > 0, p = got && got.panel;
    write('status', linked ? 'Linked' : 'Waiting for the app', linked ? 'ok' : 'wait');
    write('detail', linked ? (p && p.note) || '' : got ? 'Open the app and turn on ' + SWITCH + '.' : 'Open the app on this computer and turn on ' + SWITCH + ', then look again. If your browser asks whether owlbear.rodeo may reach this computer, allow it.', linked ? 'wait' : 'muted');
    at('again').hidden = !!got;
    at('window').classList.toggle('stale', !linked);
    if (p) {
      document.documentElement.dataset.theme = String(p.theme);
      write('scene', [p.name || 'Encounter', p.live ? 'Live' : 'Not live', p.live ? 'Round ' + p.round : ''].filter(Boolean).join(' \u00b7 '), p.live ? 'live' : '');
      const text = JSON.stringify(p.groups);
      if (text !== drawn) { drawn = text; at('groups').replaceChildren(...(p.groups || []).map(groupEl)); }
      at('foot').hidden = false;
    }
    fit();
  }
  draw.player = () => { write('status', 'For the GM only', 'wait'); write('detail', 'It links the GM\'s app to this room. You need nothing from it.', 'muted'); fit(); };

  obr.onReady(() => {
    const w = DOOR.watch({ obr, draw });
    at('again').onclick = () => {
      w.again();
      at('again').disabled = true;                           // it takes a few seconds, and pressing again starts it over
      setTimeout(() => { at('again').disabled = false; }, 6000);
    };
  });
}
