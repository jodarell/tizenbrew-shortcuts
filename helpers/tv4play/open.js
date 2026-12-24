// Runs in TizenBrew's start page, loaded by TizenBrew's service the same way as a module's own script.
// It opens one installed module, as the menu would. See src/shortcut.js.
(function () {
  'use strict';
  if (location.href.indexOf('tizenbrew-ui') === -1 || window.__shortcutOpening) return;
  window.__shortcutOpening = true;

  var DEBUG_STATUS = 1, MODULES = 4, LAUNCH = 5, START_SERVICE = 6;
  var module = null;
  var socket = new WebSocket('ws://localhost:8081');
  function send(type, payload) { socket.send(JSON.stringify({ type: type, payload: payload })); }

  // Without debugging, this start page is about to close and start again: leave the module to the next one.
  var ready = false;
  socket.onopen = function () { send(DEBUG_STATUS); };
  socket.onmessage = function (event) {
    var data = JSON.parse(event.data);
    if (data.type === DEBUG_STATUS && !ready) {
      ready = data.payload.tizenDebug;
      if (ready) send(MODULES); else socket.close();
    } else if (data.type === MODULES && !module) {
      module = (data.payload || []).filter(function (m) {
        return m.fullName === 'gh/jodarell/tv4play-tizen' || m.fullName.indexOf('gh/jodarell/tv4play-tizen@') === 0;
      })[0];
      if (!module || !module.appPath) return;   // the menu stays open
      if (module.packageType === 'app') {
        // A whole app, such as Twitch. The usual launch also marks debugging as off. If TizenBrew's start page
        // sees that before the app has opened, it restarts TizenBrew. So start the app's service by itself, and
        // clear the current module, or this script would run again when the viewer comes back to the menu.
        if (module.serviceFile) send(START_SERVICE, module);
        send(LAUNCH, { fullName: '', name: '', appPath: '', moduleType: '', packageType: 'mods', mainFile: '' });
      } else {
        send(LAUNCH, module);
      }
      send(DEBUG_STATUS);                       // its answer shows that the service has handled the launch
    } else if (data.type === DEBUG_STATUS && module) {
      module.keys.forEach(function (key) { tizen.tvinputdevice.registerKey(key); });
      location.href = module.appPath;
    }
  };
})();
