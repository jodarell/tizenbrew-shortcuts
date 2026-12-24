// Runs in the app's start page. Served by the app's own service (src/engine.js).
(function () {
  'use strict';
  var message = document.getElementById('message');
  var leaving = false, failed = false, waitingSince = 0;

  function exit() { leaving = true; tizen.application.getCurrentApplication().exit(); }

  // The viewer came back here from the opened app: close, instead of opening it again.
  function cameBack() { try { return sessionStorage.getItem('opened') === '1'; } catch (e) { return false; } }
  if (cameBack()) return exit();
  window.addEventListener('pageshow', function (event) { if (event.persisted) exit(); });

  function ask(path, done) {
    var request = new XMLHttpRequest();
    request.open('GET', ICON.base + path);
    request.timeout = 8000;
    request.onload = function () { var data = null; try { data = JSON.parse(request.responseText); } catch (e) { /* not ready */ } done(data); };
    request.onerror = request.ontimeout = function () { done(null); };
    request.send();
  }

  function open(state) {
    leaving = true;
    state.keys.forEach(function (key) { try { tizen.tvinputdevice.registerKey(key); } catch (e) { /* not on this TV */ } });
    try { sessionStorage.setItem('opened', '1'); } catch (e) { /* the viewer then has to press Back once more */ }
    location.href = state.url;
  }

  function poll() {
    if (leaving || failed) return;
    ask('/state', function (state) {
      if (leaving) return;
      if (state && state.error) {
        failed = true;
        message.textContent = state.error + '\n\nOK: försök igen    Bakåt: stäng';
        return;
      }
      message.textContent = state && state.tvStarting ? 'TV:n håller på att starta. Appen öppnas av sig själv när den är klar.' : 'Startar …';
      if (state && state.ready && (!state.needsDebugging || window.__attached)) return open(state);
      // The service can still believe in its connection to an earlier page for a moment.
      if (!state || state.phase !== 'attached') waitingSince = 0;
      else if (!waitingSince) waitingSince = Date.now();
      var stale = waitingSince && Date.now() - waitingSince > 3000;
      if (state && state.ready && (state.phase === 'idle' || stale)) {
        // The service can only add the module's script if the TV starts this app with debugging. It does that
        // as soon as this page is gone.
        waitingSince = 0;
        return ask(stale ? '/restart?stale' : '/restart', function (answer) { if (answer && answer.restarting) exit(); else setTimeout(poll, 150); });
      }
      setTimeout(poll, 150);
    });
  }

  function retry() {
    if (!failed) return;
    failed = false;
    message.textContent = 'Startar …';
    ask('/retry', poll);
  }
  window.addEventListener('keydown', function (event) { if (event.keyCode === 13) retry(); });
  // The icon was pressed again: the TV then only shows this page, with its old message.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) retry(); });
  poll();
})();
