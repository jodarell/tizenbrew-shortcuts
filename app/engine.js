// tizenbrew-shortcuts engine
// Built from src/engine.js and src/page.js by tools/build.js.
var PAGE = "// Runs in the app's start page. Served by the app's own service (src/engine.js).\n(function () {\n  'use strict';\n  var message = document.getElementById('message');\n  var leaving = false, failed = false, waitingSince = 0;\n\n  function exit() { leaving = true; tizen.application.getCurrentApplication().exit(); }\n\n  // The viewer came back here from the opened app: close, instead of opening it again.\n  function cameBack() { try { return sessionStorage.getItem('opened') === '1'; } catch (e) { return false; } }\n  if (cameBack()) return exit();\n  window.addEventListener('pageshow', function (event) { if (event.persisted) exit(); });\n\n  function ask(path, done) {\n    var request = new XMLHttpRequest();\n    request.open('GET', ICON.base + path);\n    request.timeout = 8000;\n    request.onload = function () { var data = null; try { data = JSON.parse(request.responseText); } catch (e) { /* not ready */ } done(data); };\n    request.onerror = request.ontimeout = function () { done(null); };\n    request.send();\n  }\n\n  function open(state) {\n    leaving = true;\n    state.keys.forEach(function (key) { try { tizen.tvinputdevice.registerKey(key); } catch (e) { /* not on this TV */ } });\n    try { sessionStorage.setItem('opened', '1'); } catch (e) { /* the viewer then has to press Back once more */ }\n    location.href = state.url;\n  }\n\n  function poll() {\n    if (leaving || failed) return;\n    ask('/state', function (state) {\n      if (leaving) return;\n      if (state && state.error) {\n        failed = true;\n        message.textContent = state.error + '\\n\\nOK: försök igen    Bakåt: stäng';\n        return;\n      }\n      message.textContent = state && state.tvStarting ? 'TV:n håller på att starta. Appen öppnas av sig själv när den är klar.' : 'Startar …';\n      if (state && state.ready && (!state.needsDebugging || window.__attached)) return open(state);\n      // The service can still believe in its connection to an earlier page for a moment.\n      if (!state || state.phase !== 'attached') waitingSince = 0;\n      else if (!waitingSince) waitingSince = Date.now();\n      var stale = waitingSince && Date.now() - waitingSince > 3000;\n      if (state && state.ready && (state.phase === 'idle' || stale)) {\n        // The service can only add the module's script if the TV starts this app with debugging. It does that\n        // as soon as this page is gone.\n        waitingSince = 0;\n        return ask(stale ? '/restart?stale' : '/restart', function (answer) { if (answer && answer.restarting) exit(); else setTimeout(poll, 150); });\n      }\n      setTimeout(poll, 150);\n    });\n  }\n\n  function retry() {\n    if (!failed) return;\n    failed = false;\n    message.textContent = 'Startar …';\n    ask('/retry', poll);\n  }\n  window.addEventListener('keydown', function (event) { if (event.keyCode === 13) retry(); });\n  // The icon was pressed again: the TV then only shows this page, with its old message.\n  document.addEventListener('visibilitychange', function () { if (!document.hidden) retry(); });\n  poll();\n})();\n";
// The app's service: gets the module from jsDelivr, starts this app with debugging, and adds the module's script to
// every page, the same way as TizenBrew does. ES5 without libraries, because the TV's Node.js may be old.
// Loaded by src/service.js. APP is this app's entry in shortcuts.json. The build adds PAGE, the text of src/page.js.
module.exports = function (APP) {
  'use strict';
  var http = require('http'), https = require('https'), net = require('net'), vm = require('vm'), crypto = require('crypto'), urls = require('url');
  var CDN = 'https://cdn.jsdelivr.net/' + APP.module + '/';
  var APP_ID = APP.package + '.Shortcut';
  var SDB_PORT = 26101;            // the TV's own debugging service, open to the TV itself when Host PC IP is 127.0.0.1
  var ATTACH_MS = 20000;
  var TV_START_MS = 240000;        // a newly started TV needs minutes before its information page answers

  var phase = 'idle';              // idle, starting (the TV is starting the app with debugging), attached
  var error = null;
  var unseen = false;              // the error arose while no page was open
  var info = null;                 // the module's package.json
  var script = null;               // the module's script, for modules that change a website
  var session = 0;                 // a new start makes the callbacks of the old one do nothing
  var servicing = false;
  var tvStarting = 0;              // since when the TV has not answered
  var lines = [], began = Date.now();

  function log(text) {
    lines.push(((Date.now() - began) / 1000).toFixed(1) + ' ' + text);
    if (lines.length > 200) lines.shift();
  }

  function get(url, done) {
    getOnce(url, function (e, body, headers) {
      if (e && !e.status) return getOnce(url, done);      // a lost connection: try once more
      done(e, body, headers);
    });
  }
  function getOnce(url, done) {
    var finished = false, options = urls.parse(url);
    options.agent = false;                                // no reuse: an idle connection may already be closed
    function finish(e, body, headers) { if (!finished) { finished = true; done(e, body, headers); } }
    var request = (options.protocol === 'https:' ? https : http).get(options, function (response) {
      var parts = [];
      response.on('data', function (d) { parts.push(d); });
      response.on('end', function () {
        if (response.statusCode !== 200) { var bad = new Error('HTTP ' + response.statusCode); bad.status = response.statusCode; return finish(bad); }
        finish(null, Buffer.concat(parts), response.headers);
      });
      response.on('error', finish);
    });
    request.setTimeout(10000, function () { request.abort(); finish(new Error('no answer')); });
    request.on('error', finish);
  }

  // --- The module ---

  function loadModule() {
    if (loadModule.busy) return;
    loadModule.busy = true;
    function done(e) {
      loadModule.busy = false;
      if (!e) return log('module ' + APP.module + ' ' + info.version);
      log('module not loaded: ' + e.message);
      if (!ready()) error = 'Kunde inte hämta appen. Kontrollera internetanslutningen.';
    }
    get(CDN + 'package.json', function (e, body) {
      if (e) return done(e);
      var data;
      try { data = JSON.parse(body.toString()); } catch (x) { return done(x); }
      if (data.packageType === 'app') {
        return startModuleService(data, function (e2) { if (!e2) info = data; done(e2); });
      }
      get(CDN + data.main, function (e2, text) {
        if (e2) return done(e2);
        script = text.toString();
        info = data;
        done();
      });
    });
  }
  function ready() { return Boolean(info && (info.packageType === 'app' || script)); }

  // TizenBrew may run the same module's service, and the port can only be used once on the TV.
  function ownPort(text) { return APP.modulePort ? text.split(String(APP.modulePort.from)).join(String(APP.modulePort.to)) : text; }

  function startModuleService(data, done) {
    if (servicing || !data.serviceFile) return done();
    get(CDN + data.serviceFile, function (e, text) {
      if (e) return done(e);
      servicing = true;
      try {
        vm.runInThisContext('(function (require, module, exports) {' + ownPort(text.toString()) + '\n})')(require, { exports: {} }, {});
        log('module service started');
      } catch (x) { log('module service failed: ' + x.message); }
      done();
    });
  }

  // --- Starting this app with debugging ---

  function restart(stale, answer) {
    if (stale && phase === 'attached') { log('that page was not the attached one'); session++; phase = 'idle'; }
    if (phase !== 'idle') return answer(false);
    get('http://127.0.0.1:8001/api/v2/', function (e, body) {
      var device = null;
      try { device = JSON.parse(body.toString()).device; } catch (x) { /* handled below */ }
      if (!device) {
        if (!tvStarting) { tvStarting = Date.now(); log('TV information: ' + (e ? e.message : 'unreadable')); }
        if (Date.now() - tvStarting < TV_START_MS) return setTimeout(function () { answer(false); }, 1000);   // the page then asks again
        tvStarting = 0;
        error = 'TV:n svarade inte. Försök igen.';
        return answer(false);
      }
      if (tvStarting) log('the TV answers after ' + Math.round((Date.now() - tvStarting) / 1000) + ' s');
      tvStarting = 0;
      if (device.developerMode !== '1' || (device.developerIP !== '127.0.0.1' && device.developerIP !== '1.0.0.127')) {
        error = 'Utvecklarläget måste vara på, med Host PC IP 127.0.0.1.\nStarta sedan om TV:n.';
        return answer(false);
      }
      if (phase !== 'idle') return answer(false);
      phase = 'starting';
      var id = ++session;
      answer(true);
      whenClosed(id, function () { debug(id, device.ip); });
    });
  }

  // The start page closes itself. Starting the app before it is gone would only bring the old one back.
  function whenClosed(id, done) {
    var limit = Date.now() + 5000;
    (function check() {
      if (id !== session) return;
      function again() { setTimeout(check, 100); }
      try {
        tizen.application.getAppsContext(function (apps) {
          for (var i = 0; i < apps.length; i++) {
            if (apps[i].appId === APP_ID) {
              if (Date.now() < limit) return again();
              log('the app did not close');
              break;
            }
          }
          done();
        }, function () { setTimeout(done, 1000); });
      } catch (e) { setTimeout(done, 1000); }
    })();
  }

  function giveUp(id, text, reopen) {
    if (id !== session) return;
    session++;
    phase = 'idle';
    error = text;
    log('gave up: ' + text.split('\n')[0]);
    if (!reopen) return;
    unseen = true;
    // The app is closed now, so the message can only be shown by opening it again.
    try { tizen.application.launch(APP_ID); } catch (e) { log('could not reopen: ' + e.message); }
  }

  function debug(id, ip) {
    var answered = false;
    log('asks the TV to start the app with debugging');
    shell('0 debug ' + APP_ID, function (e, text) {
      if (id !== session || answered) return;
      answered = true;
      var port = text && /port:\s*(\d+)/.exec(text);
      log('answer: ' + (e ? e.message : text.trim()));
      if (!port) return giveUp(id, 'TV:n kunde inte starta appen med felsökning.\n' + (e ? e.message : text.trim()).slice(0, 200), true);
      attach(id, ip, Number(port[1]), Date.now() + ATTACH_MS);
    });
  }

  // One command through the TV's debugging service (the adb protocol).
  function shell(command, done) {
    var socket = net.connect(SDB_PORT, '127.0.0.1');
    var received = Buffer.alloc(0), text = '', over = false;
    function finish(e) {
      if (over) return;
      over = true;
      clearTimeout(timer);
      done(e, text);
      setTimeout(function () { socket.destroy(); }, 1000);
    }
    var timer = setTimeout(function () { finish(text ? null : new Error('no answer from the debugging service')); }, 10000);
    function send(name, a, b, content) {
      var data = content ? Buffer.from(content + '\0') : Buffer.alloc(0), head = Buffer.alloc(24), sum = 0;
      for (var i = 0; i < data.length; i++) sum += data[i];
      head.write(name, 0, 4, 'ascii');
      head.writeUInt32LE(a, 4);
      head.writeUInt32LE(b, 8);
      head.writeUInt32LE(data.length, 12);
      head.writeUInt32LE(sum, 16);
      head.writeUInt32LE((0xffffffff - head.readUInt32LE(0)) >>> 0, 20);
      socket.write(Buffer.concat([head, data]));
    }
    socket.on('connect', function () { send('CNXN', 0x01000000, 4096, 'host::'); });
    socket.on('error', finish);
    socket.on('close', function () { finish(text ? null : new Error('the debugging service closed the connection')); });
    socket.on('data', function (d) {
      received = Buffer.concat([received, d]);
      while (received.length >= 24) {
        var length = received.readUInt32LE(12);
        if (received.length < 24 + length) return;
        var name = received.toString('ascii', 0, 4), remote = received.readUInt32LE(4), body = received.slice(24, 24 + length);
        received = received.slice(24 + length);
        if (name === 'CNXN') send('OPEN', 1, 0, 'shell:' + command);
        else if (name === 'WRTE') {
          text += body.toString();
          send('OKAY', 1, remote);
          if (/port:\s*\d+\D/.test(text)) finish(null);
        } else if (name === 'CLSE') finish(null);
      }
    });
  }

  // --- Adding the module's script ---

  function attach(id, ip, port, limit) {
    if (id !== session) return;
    function again(why) {
      if (id !== session) return;
      if (Date.now() > limit) return giveUp(id, 'Appen startade, men gick inte att ansluta till.\n' + why);
      setTimeout(function () { attach(id, ip, port, limit); }, 200);
    }
    getOnce('http://' + ip + ':' + port + '/json', function (e, body) {
      if (e) return again(e.message);
      var page = null;
      try { page = JSON.parse(body.toString()).filter(function (t) { return t.type === 'page' && t.webSocketDebuggerUrl; })[0]; } catch (x) { /* not ready */ }
      if (!page) return again('no page');
      var next = 0, answered = false;
      // Chrome reports its own address, which may lack the host. Only the path matters.
      connect(ip, port, page.webSocketDebuggerUrl.replace(/^ws:\/\/[^\/]*/, ''), function (send, close) {
        if (id !== session) return;
        send(JSON.stringify({ id: ++next, method: 'Runtime.enable' }));
        setTimeout(function () { if (!answered) close('the page did not answer'); }, 4000);
      }, function (message, send) {
        if (id !== session) return;
        var data;
        try { data = JSON.parse(message); } catch (x) { return; }
        if (data.method !== 'Runtime.executionContextCreated') return;
        if (!answered) { answered = true; phase = 'attached'; log('attached'); }
        var context = data.params.context;
        if (context.origin.indexOf('http') !== 0) {
          // The start page. It only opens the module once it has this mark, so never without the module's script.
          return send(JSON.stringify({ id: ++next, method: 'Runtime.evaluate', params: { expression: 'window.__attached = true', contextId: context.id } }));
        }
        send(JSON.stringify({ id: ++next, method: 'Runtime.evaluate', params: { expression: script, contextId: context.id } }));
        log('script added to ' + context.origin);
      }, function (why) {
        if (id !== session) return;
        if (!answered) return again(why);
        log('detached: ' + why);
        session++;
        phase = 'idle';
      });
    });
  }

  // A minimal WebSocket client.
  function connect(host, port, path, onOpen, onMessage, onClose) {
    var opened = false, closed = false;
    function close(why) { if (!closed) { closed = true; onClose(why); } }
    var request = http.request({ host: host, port: port, path: path, headers: {
      Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64')
    } });
    request.on('error', function (e) { close(e.message); });
    request.on('response', function (response) { response.resume(); close('HTTP ' + response.statusCode); });
    request.on('upgrade', function (response, socket, head) {
      opened = true;
      var chunks = [head], size = head.length, parts = [];
      function frame(opcode, data) {
        var mask = crypto.randomBytes(4), start;
        if (data.length < 126) start = Buffer.from([0x80 | opcode, 0x80 | data.length]);
        else if (data.length < 65536) { start = Buffer.from([0x80 | opcode, 0x80 | 126, 0, 0]); start.writeUInt16BE(data.length, 2); }
        else { start = Buffer.alloc(10); start[0] = 0x80 | opcode; start[1] = 0x80 | 127; start.writeUInt32BE(data.length, 6); }
        var masked = Buffer.alloc(data.length);
        for (var i = 0; i < data.length; i++) masked[i] = data[i] ^ mask[i & 3];
        socket.write(Buffer.concat([start, mask, masked]));
      }
      function send(text) { if (!closed) frame(1, Buffer.from(text)); }
      function read() {
        while (size >= 2) {
          var all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, size);
          chunks = [all];
          var length = all[1] & 127, at = 2;
          if (length === 126) { if (size < 4) return; length = all.readUInt16BE(2); at = 4; }
          else if (length === 127) { if (size < 10) return; length = all.readUInt32BE(2) * 4294967296 + all.readUInt32BE(6); at = 10; }
          if (size < at + length) return;
          var opcode = all[0] & 15, last = all[0] & 128, data = all.slice(at, at + length);
          chunks = [all.slice(at + length)];
          size -= at + length;
          if (opcode === 8) { socket.end(); return close('closed by the app'); }
          if (opcode === 9) frame(10, data);
          else if (opcode < 3) {
            parts.push(data);
            if (last) { var message = Buffer.concat(parts).toString(); parts = []; onMessage(message, send); }
          }
        }
      }
      socket.on('data', function (d) { chunks.push(d); size += d.length; read(); });
      socket.on('error', function (e) { close(e.message); });
      socket.on('close', function () { close('connection ended'); });
      onOpen(send, function (why) { close(why); socket.destroy(); });
      read();
    });
    request.setTimeout(5000, function () { if (!opened) { request.abort(); close('no answer'); } });
    request.end();
  }

  // --- The start page's connection to this service ---

  function serveModule(path, response) {
    get(CDN + path, function (e, body, headers) {
      if (e) { response.writeHead(502); return response.end(e.message); }
      var type = headers && headers['content-type'] || 'application/octet-stream';
      if (/\.html?$/.test(path)) type = 'text/html; charset=utf-8';     // jsDelivr sends pages as plain text
      else if (/\.js$/.test(path)) { type = 'text/javascript; charset=utf-8'; body = Buffer.from(ownPort(body.toString())); }
      response.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
      response.end(body);
    });
  }

  function state() {
    return {
      phase: phase, error: error, tvStarting: Boolean(tvStarting), ready: ready(), needsDebugging: Boolean(info && info.packageType !== 'app'),
      keys: info && info.keys || [],
      url: !info ? '' : info.packageType === 'app' ? 'http://127.0.0.1:' + APP.port + '/module/' + info.appPath : APP.website || info.websiteURL
    };
  }

  var server = http.createServer(function (request, response) {
    var path = request.url.split('?')[0];
    function json(value) {
      response.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(value));
    }
    if (path === '/state') return json(state());
    if (path === '/log') return json(lines);
    if (path === '/restart') return restart(request.url.indexOf('stale') > 0, function (yes) { json({ restarting: yes }); });
    if (path === '/retry') { error = null; loadModule(); return json({}); }
    if (path === '/page.js') {
      if (!unseen) error = null;
      tvStarting = 0;
      unseen = false;
      if (phase === 'idle') loadModule();    // a newer version of the module, if there is one
      response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      return response.end(PAGE);
    }
    if (path.indexOf('/module/') === 0) return serveModule(path.slice(8), response);
    response.writeHead(404);
    response.end();
  });
  server.on('error', function (e) { log('server: ' + e.message); });
  server.listen(APP.port, '127.0.0.1');
  process.on('uncaughtException', function (e) { log('error: ' + (e && e.stack || e)); });
};
