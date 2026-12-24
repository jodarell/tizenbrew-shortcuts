// Starts this app's own service, then lets the service's page script (src/page.js) do the rest. Kept minimal:
// this file can only change with a new installation, but the service can load a newer version of everything else.
(function () {
  'use strict';
  var BASE = 'http://127.0.0.1:' + ICON.port;
  var message = document.getElementById('message');
  var began = Date.now();
  window.ICON.base = BASE;

  function exit() { tizen.application.getCurrentApplication().exit(); }
  window.addEventListener('keydown', function (event) {
    if (event.keyCode === 10009 || event.keyCode === 27) exit();
  });

  function loadPage() {
    var script = document.createElement('script');
    script.src = BASE + '/page.js?' + Date.now();
    script.onerror = function () {
      document.head.removeChild(script);
      if (Date.now() - began > 30000) message.textContent = 'Appens tjänst svarar inte. Starta om TV:n.\n\nBakåt: stäng';
      else setTimeout(loadPage, 200);
    };
    document.head.appendChild(script);
  }

  tizen.application.launchAppControl(new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/service'), ICON.service, loadPage, function (e) {
    message.textContent = 'Appens tjänst kunde inte startas (' + e.name + ').\n\nBakåt: stäng';
  });
})();
