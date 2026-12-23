// Opens one TizenBrew module directly, then closes itself.
//
// TizenBrew (2.0.5) can open a module for another app, but its normal route has two faults:
//  1. If the request arrives before TizenBrew's service has loaded its module list, the service crashes.
//  2. The "open the module" event goes to whichever connection was opened last. TizenBrew's start page opens
//     two in a row, so the event is sometimes lost, and TizenBrew stops at its menu.
// So this app does not use that event. It asks TizenBrew's service to load a small helper script
// (src/open.js) into TizenBrew's start page, as if the helper were a module. The helper opens the real module.
(function () {
  'use strict';

  var TIZENBREW = 'xvvl3S1bvH.TizenBrewStandalone';
  var SERVICE = 'ws://localhost:8081';
  var TV_INFO = 'http://127.0.0.1:8001/api/v2/';

  // Event numbers in TizenBrew's service (utils/wsCommunication.js).
  var DEBUG_STATUS = 1, RELAUNCH = 3, MODULES = 4, LAUNCH = 5;

  var RETRY_MS = 300;
  var POLL_MS = 100;
  var COLD_START_MS = 40000;   // TizenBrew's service can take long to start after the TV has been off
  var LIST_MS = 15000;         // the module list is loaded from the internet
  var START_MS = 25000;        // from the request until TizenBrew has started

  var message = document.getElementById('message');
  var state = 'idle';          // idle, working, done, failed
  var run = 0;                 // a new run makes the callbacks of the old one do nothing
  var deadline = 0;
  var retried = false;

  function fail(text) {
    state = 'failed';
    run++;
    message.textContent = text + '\n\nOK: försök igen    Bakåt: stäng';
  }

  function exit() {
    tizen.application.getCurrentApplication().exit();
  }

  // The installed module may have a version after the name, such as gh/user/name@v1.
  function findModule(modules, wanted) {
    for (var i = 0; i < modules.length; i++) {
      var name = modules[i].fullName;
      if (name === wanted || name.indexOf(wanted + '@') === 0) return modules[i];
    }
    return null;
  }

  function connect(id, onOpen, onMessage, onFail) {
    var opened = false;
    var socket = new WebSocket(SERVICE);
    socket.onopen = function () {
      opened = true;
      if (id === run) onOpen(socket); else socket.close();
    };
    socket.onmessage = function (event) {
      if (id !== run) return;
      var data = JSON.parse(event.data);
      onMessage(data.type, data.payload, socket);
    };
    socket.onclose = function () {
      if (id === run) onFail(opened);
    };
  }

  function send(socket, type, payload) {
    socket.send(JSON.stringify({ type: type, payload: payload }));
  }

  function tvAddress(done) {
    try {
      var ip = webapis.network.getIp();
      if (ip) return done(ip);
    } catch (e) { /* ask the TV's own information page instead */ }
    fetch(TV_INFO).then(function (r) { return r.json(); }).then(function (info) {
      done(info.device.ip);
    }).catch(function () { done(null); });
  }

  function start() {
    var id = ++run;
    state = 'working';
    deadline = 0;
    message.textContent = 'Startar …';
    readModules(id, false, 0);
  }

  // Step 1: the module list. started: we had to start TizenBrew first, because its service was not running.
  function readModules(id, started, coldLimit) {
    var ready = false;
    var reloaded = false;
    var limit = Date.now() + LIST_MS;
    var step2 = null;
    connect(id, function (socket) {
      send(socket, MODULES);
    }, function (type, payload, socket) {
      if (ready) return type === DEBUG_STATUS ? step2(payload) : undefined;
      if (type !== MODULES) return;
      if (!payload) {
        if (Date.now() > limit) return fail('TizenBrew kunde inte läsa sina moduler. Kontrollera internetanslutningen.');
        setTimeout(function () { if (id === run && socket.readyState === 1) send(socket, MODULES); }, RETRY_MS);
        return;
      }
      var module = findModule(payload, SHORTCUT.module);
      if (!module) return fail('Modulen finns inte i TizenBrew. Lägg till den där först:\n' + SHORTCUT.module);
      if (!module.appPath) {
        // TizenBrew had no internet when it read the list. Ask it to read the list again, once.
        if (reloaded) return fail('TizenBrew kunde inte läsa modulen. Kontrollera internetanslutningen.');
        reloaded = true;
        return send(socket, MODULES, true);
      }
      ready = true;
      step2 = opener(id, socket, started);
    }, function (opened) {
      if (ready) {
        if (state === 'done') return;
        // The service stopped while it was opening the module. Try once more before asking the viewer to.
        if (!retried && !document.hidden) { retried = true; return start(); }
        return fail('TizenBrew slutade svara. Försök igen.');
      }
      if (!started) {
        started = true;
        coldLimit = Date.now() + COLD_START_MS;
        return tizen.application.launch(TIZENBREW, function () {
          setTimeout(function () { if (id === run) readModules(id, true, coldLimit); }, RETRY_MS);
        }, function (e) {
          if (id === run) fail('TizenBrew kunde inte startas (' + e.name + '). Är det installerat?');
        });
      }
      if (Date.now() > coldLimit) return fail('TizenBrew svarar inte. Öppna TizenBrew en gång och försök sedan igen.');
      setTimeout(function () { if (id === run) readModules(id, true, coldLimit); }, RETRY_MS);
    });
  }

  // Step 2: ask for the helper, and start TizenBrew unless it is already starting itself.
  // The service forgets the helper when an open TizenBrew closes, so repeat the request until its new
  // start page is connected (webDebug). Stop there: from then on the helper sets the real module.
  function opener(id, socket, starting) {
    var asked = false;       // for the helper
    var requested = false;   // the start
    deadline = Date.now() + START_MS;
    function poll() { if (id === run && socket.readyState === 1) send(socket, DEBUG_STATUS); }
    poll();
    return function (status) {
      if (!status.webDebug) {
        send(socket, LAUNCH, {
          fullName: SHORTCUT.helper, name: 'shortcut', mainFile: 'open.js', moduleType: 'gh', packageType: 'mods', appPath: '', keys: []
        });
        asked = true;
      } else if (asked) {
        state = 'done';
        socket.close();
        return setTimeout(exit, 1000);
      }
      // Start TizenBrew once, and only once: every request closes it and starts it again. If it was starting
      // itself but got connected before the helper was asked for, it also has to start once more.
      if (!requested && (!starting || (status.webDebug && !asked))) {
        requested = true;
        tvAddress(function (ip) {
          if (id !== run) return;
          if (!ip) return fail('TV:ns nätverksadress kunde inte läsas. Kontrollera nätverket.');
          send(socket, RELAUNCH, { tvIP: ip });
        });
      }
      if (Date.now() > deadline && document.hidden) return exit();   // another module came back instead
      if (Date.now() > deadline) return fail('TizenBrew startade inte. Kontrollera att utvecklarläget är på och att Host PC IP är 127.0.0.1.');
      setTimeout(poll, POLL_MS);
    };
  }

  // The TV may have paused this page while TizenBrew was open. Do not come back as a start screen then.
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && (state === 'done' || (state === 'working' && deadline && Date.now() > deadline))) exit();
  });

  window.addEventListener('keydown', function (event) {
    if (event.keyCode === 10009 || event.keyCode === 27) exit();
    else if (event.keyCode === 13 && state === 'failed') { retried = false; start(); }
  });

  window.__shortcut = { state: function () { return state; }, findModule: findModule };
  start();
})();
