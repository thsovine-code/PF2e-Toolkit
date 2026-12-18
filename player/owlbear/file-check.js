/* Opened straight from the folder (file://), the browser won't run the companion's modules: say so, with the address
 * that works, instead of sitting on "Starting...". A plain script, so it runs even there. */
(function () {
  if (window.location.protocol !== 'file:') return;
  const name = window.location.pathname.split('/').pop() || 'dev-room.html';
  const p = document.createElement('p');
  p.className = 'warn';
  p.style.cssText = 'padding:8px 10px;border:1px solid #e0913a;border-radius:6px;';
  p.textContent = 'This page was opened as a file, so it can\'t run. Start the server (npm run serve, and npm run relay, in the PF2e Toolkit folder) and open http://localhost:8770/player/owlbear/' + name + ' instead.';
  document.body.insertBefore(p, document.body.firstChild);
})();
