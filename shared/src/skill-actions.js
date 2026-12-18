/* Skill actions aimed at someone: which ones a skill has, the DC each is rolled against, and what every result does. No
 * screen or state in it; app.js rolls the check and puts the conditions on. Works in Node and as window.PF2ESkillActions. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PF2ESkillActions = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  /* vs: a save, 'perception', a skill, or 'recall' (the Recall Knowledge DC of a creature).
   * attack: it has the attack trait, so the multiple attack penalty counts and moves on. secret: only the GM sees the roll.
   * aimed: it needs the target itself, so a concealed or hidden one takes a flat check first. traits: what immunity stops it.
   * out: for each degree { text, and what it changes: on (conditions), off (conditions ended), effect (off-guard for a number
   * of their turns), damage }. who is 'target' or 'self'. A degree left out does nothing. {a} is who acts, {t} the target. */
  const on = (who, cond, value) => ({ who, cond, value: value || 1 });
  const falls = { text: '{a} loses balance, falls and lands prone.', on: [on('self', 'prone')] };
  const free = { text: '{a} gets free: no longer grabbed or restrained.', off: [{ who: 'self', conds: ['grabbed', 'restrained'] }] };
  const offGuard = (who, rounds, from) => ({ who, rounds, label: 'Off-guard (' + from + ')' });
  const ACTIONS = [
    { id: 'grapple', name: 'Grapple', skills: ['athletics'], vs: 'fortitude', attack: true, aimed: true, out: {
      criticalSuccess: { text: '{t} is restrained until the end of {a}\'s next turn, unless {a} moves or {t} Escapes.', on: [on('target', 'restrained')] },
      success: { text: '{t} is grabbed until the end of {a}\'s next turn, unless {a} moves or {t} Escapes.', on: [on('target', 'grabbed')] },
      failure: { text: 'No hold. If {a} already had {t} grabbed or restrained, that ends.' },
      criticalFailure: { text: 'If {a} already had hold of {t}, it breaks free. {t} can grab {a}, or make {a} fall prone.' } } },
    { id: 'trip', name: 'Trip', skills: ['athletics'], vs: 'reflex', attack: true, aimed: true, out: {
      criticalSuccess: { text: '{t} falls prone and takes 1d6 bludgeoning damage.', on: [on('target', 'prone')], damage: { formula: '1d6', type: 'bludgeoning' } },
      success: { text: '{t} falls prone.', on: [on('target', 'prone')] },
      criticalFailure: falls } },
    { id: 'shove', name: 'Shove', skills: ['athletics'], vs: 'fortitude', attack: true, aimed: true, out: {
      criticalSuccess: { text: '{t} is pushed up to 10 feet. {a} can Stride after it, the same way and as far.' },
      success: { text: '{t} is pushed 5 feet. {a} can Stride after it, the same way and as far.' },
      criticalFailure: falls } },
    { id: 'reposition', name: 'Reposition', skills: ['athletics'], vs: 'fortitude', attack: true, aimed: true, out: {
      criticalSuccess: { text: '{a} moves {t} up to 10 feet, staying within reach.' },
      success: { text: '{a} moves {t} up to 5 feet, staying within reach.' },
      criticalFailure: { text: '{t} can move {a} up to 5 feet.' } } },
    { id: 'disarm', name: 'Disarm', skills: ['athletics'], vs: 'reflex', attack: true, aimed: true, out: {
      criticalSuccess: { text: 'The item falls to the ground in {t}\'s space.' },
      success: { text: 'The grip weakens: +2 circumstance to further attempts to Disarm it, and {t} has a -2 circumstance penalty with the item until it uses an Interact action to change its grip.' },
      criticalFailure: { text: '{a} is off-guard until the start of their next turn.', effect: offGuard('self', 1, 'Disarm') } } },
    { id: 'escape', name: 'Escape', skills: ['athletics', 'acrobatics'], vs: 'athletics', attack: true, out: {
      criticalSuccess: Object.assign({}, free, { text: free.text + ' {a} can Stride up to 5 feet.' }),
      success: free,
      criticalFailure: { text: '{a} does not get free, and cannot try to Escape again until their next turn.' } } },
    { id: 'tumble-through', name: 'Tumble Through', skills: ['acrobatics'], vs: 'reflex', out: {
      criticalSuccess: { text: '{a} moves through {t}\'s space, as difficult terrain.' },
      success: { text: '{a} moves through {t}\'s space, as difficult terrain.' },
      failure: { text: '{a}\'s movement ends, and triggers reactions as if leaving the square it started in.' },
      criticalFailure: { text: '{a}\'s movement ends, and triggers reactions as if leaving the square it started in.' } } },
    { id: 'feint', name: 'Feint', skills: ['deception'], vs: 'perception', aimed: true, traits: ['mental'], out: {
      criticalSuccess: { text: '{t} is off-guard against {a}\'s melee attacks until the end of {a}\'s next turn.', effect: offGuard('target', 2, 'Feint') },
      success: { text: '{t} is off-guard against {a}\'s next melee attack this turn.', effect: offGuard('target', 1, 'Feint') },
      criticalFailure: { text: '{a} is off-guard against {t}\'s melee attacks until the end of {a}\'s next turn.', effect: offGuard('self', 2, 'Feint') } } },
    { id: 'diversion', name: 'Create a Diversion', skills: ['deception'], vs: 'perception', traits: ['mental'], out: {
      criticalSuccess: { text: '{a} is hidden from {t} until the end of the turn, or until doing anything but Step, Hide or Sneak.' },
      success: { text: '{a} is hidden from {t} until the end of the turn, or until doing anything but Step, Hide or Sneak.' },
      failure: { text: '{t} is not diverted, and knows {a} tried.' },
      criticalFailure: { text: '{t} is not diverted, and knows {a} tried.' } } },
    { id: 'lie', name: 'Lie', skills: ['deception'], vs: 'perception', secret: true, traits: ['mental'], out: {
      criticalSuccess: { text: '{t} believes it.' },
      success: { text: '{t} believes it.' },
      failure: { text: '{t} does not believe it, and has a +4 circumstance bonus against {a}\'s lies for the rest of the conversation.' },
      criticalFailure: { text: '{t} does not believe it, and has a +4 circumstance bonus against {a}\'s lies for the rest of the conversation.' } } },
    { id: 'demoralize', name: 'Demoralize', skills: ['intimidation'], vs: 'will', aimed: true, traits: ['mental', 'emotion', 'fear', 'fear-effects'],
      after: '{t} is then immune to {a}\'s Demoralize for 10 minutes.', out: {
        criticalSuccess: { text: '{t} is frightened 2.', on: [on('target', 'frightened', 2)] },
        success: { text: '{t} is frightened 1.', on: [on('target', 'frightened', 1)] } } },
    { id: 'coerce', name: 'Coerce', skills: ['intimidation'], vs: 'will', traits: ['mental', 'emotion'], out: {
      criticalSuccess: { text: '{t} does as it is told, for up to a day, and is too scared to retaliate.' },
      success: { text: '{t} does as it is told, for up to a day, but may act against {a} later.' },
      failure: { text: '{t} refuses, and becomes unfriendly.' },
      criticalFailure: { text: '{t} refuses, becomes hostile, and cannot be Coerced by {a} for a week.' } } },
    { id: 'impression', name: 'Make an Impression', skills: ['diplomacy'], vs: 'will', traits: ['mental'], out: {
      criticalSuccess: { text: '{t}\'s attitude to {a} improves by two steps.' },
      success: { text: '{t}\'s attitude to {a} improves by one step.' },
      criticalFailure: { text: '{t}\'s attitude to {a} gets worse by one step.' } } },
    { id: 'request', name: 'Request', skills: ['diplomacy'], vs: 'will', traits: ['mental'], out: {
      criticalSuccess: { text: '{t} agrees.' },
      success: { text: '{t} agrees, perhaps with conditions.' },
      failure: { text: '{t} refuses, but may offer something less.' },
      criticalFailure: { text: '{t} refuses, and its attitude to {a} gets worse by one step.' } } },
    { id: 'hide', name: 'Hide', skills: ['stealth'], vs: 'perception', secret: true, out: {
      criticalSuccess: { text: '{a} is hidden from {t}.' },
      success: { text: '{a} is hidden from {t}.' },
      failure: { text: '{t} still sees {a}.' },
      criticalFailure: { text: '{t} still sees {a}.' } } },
    { id: 'sneak', name: 'Sneak', skills: ['stealth'], vs: 'perception', secret: true, out: {
      criticalSuccess: { text: '{a} is undetected by {t}.' },
      success: { text: '{a} is undetected by {t}.' },
      failure: { text: '{a} is hidden from {t}, not undetected.' },
      criticalFailure: { text: '{t} spots {a}.' } } },
    { id: 'steal', name: 'Steal', skills: ['thievery'], vs: 'perception', out: {
      criticalSuccess: { text: '{a} takes the item and {t} does not notice.' },
      success: { text: '{a} takes the item and {t} does not notice.' },
      failure: { text: '{t} notices before {a} can take it.' },
      criticalFailure: { text: '{t} notices before {a} can take it.' } } },
    { id: 'palm', name: 'Palm an Object', skills: ['thievery'], vs: 'perception', out: {
      criticalSuccess: { text: '{t} does not notice.' },
      success: { text: '{t} does not notice.' },
      failure: { text: '{t} notices.' },
      criticalFailure: { text: '{t} notices.' } } },
    { id: 'seek', name: 'Seek', skills: ['perception'], vs: 'stealth', secret: true, out: {
      criticalSuccess: { text: '{a} finds {t}: observed, whether it was hidden or undetected.', off: [{ who: 'target', conds: ['hidden'] }] },
      success: { text: '{a} finds {t}: observed if it was hidden, or hidden if it was undetected.', off: [{ who: 'target', conds: ['hidden'] }] },
      failure: { text: '{a} does not find {t}.' },
      criticalFailure: { text: '{a} does not find {t}.' } } },
    { id: 'sense-motive', name: 'Sense Motive', skills: ['perception'], vs: 'deception', secret: true, out: {
      criticalSuccess: { text: '{a} knows {t}\'s true intentions, and has a good idea of any mental magic on it.' },
      success: { text: '{a} can tell whether {t} is behaving normally.' },
      failure: { text: '{a} believes what {t} wants believed.' },
      criticalFailure: { text: '{a} gets a false sense of {t}\'s intentions.' } } },
    { id: 'recall', name: 'Recall Knowledge', skills: ['arcana', 'crafting', 'medicine', 'nature', 'occultism', 'religion', 'society'], vs: 'recall', secret: true, out: {
      criticalSuccess: { text: 'A true answer, with more detail or a follow-up question.' },
      success: { text: 'A true answer.' },
      criticalFailure: { text: 'A false answer (or none).' } } }
  ];
  const VS_LABEL = { recall: 'Recall Knowledge' };
  const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const isLore = (skill) => /\blore\b/i.test(skill);
  const vsLabel = (vs) => VS_LABEL[vs] || cap(vs);

  /** The actions a skill (or 'perception') can be used for on someone; any Lore can Recall Knowledge. */
  function actionsFor(skill) {
    const key = String(skill || '').toLowerCase();
    return ACTIONS.filter((a) => a.skills.includes(key) || (a.id === 'recall' && isLore(key)));
  }
  /** The same skill against a plain DC, for anything that is not on the list. */
  const PLAIN = ['fortitude', 'reflex', 'will', 'perception'].map((vs) => ({ id: 'dc-' + vs, name: '', vs, plain: true, out: {} }));

  /** What a result does, with the names filled in: { text, on, off, effect, damage }. */
  function outcome(action, degree, actor, target) {
    const o = action.out[degree] || {};
    const fill = (s) => s.replace(/\{([at])\}/g, (m, k) => (k === 'a' ? actor : target));
    const text = action.plain ? '' : [o.text || 'Nothing happens.', action.after || ''].filter(Boolean).map(fill).join(' ');
    return { text, on: o.on || [], off: o.off || [], effect: o.effect || null, damage: o.damage || null };
  }
  return { ACTIONS, PLAIN, actionsFor, outcome, vsLabel, isLore };
});
