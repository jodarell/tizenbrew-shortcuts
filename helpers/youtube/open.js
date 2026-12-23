// Runs in TizenBrew's start page, loaded by TizenBrew's service the same way as a module's own script.
// It opens one installed module, as the menu would. See src/shortcut.js.
(function () {
  'use strict';
  if (location.href.indexOf('tizenbrew-ui') === -1 || window.__shortcutOpening) return;
  window.__shortcutOpening = true;

  var LAUNCH = 5, DEBUG_STATUS = 1, MODULES = 4;
  var module = null;
  var socket = new WebSocket('ws://localhost:8081');
  function send(type, payload) { socket.send(JSON.stringify({ type: type, payload: payload })); }

  socket.onopen = function () { send(MODULES); };
  socket.onmessage = function (event) {
    var data = JSON.parse(event.data);
    if (data.type === MODULES && !module) {
      module = (data.payload || []).filter(function (m) {
        return m.fullName === 'npm/@foxreis/tizentube' || m.fullName.indexOf('npm/@foxreis/tizentube@') === 0;
      })[0];
      if (!module || !module.appPath) return;   // the menu stays open
      send(LAUNCH, module);
      send(DEBUG_STATUS);                       // its answer shows that the service has handled the launch
    } else if (data.type === DEBUG_STATUS && module) {
      module.keys.forEach(function (key) { tizen.tvinputdevice.registerKey(key); });
      location.href = module.appPath;
    }
  };
})();
