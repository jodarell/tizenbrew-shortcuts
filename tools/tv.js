// A simulated TV: runs the installed apps, each with its own Chrome and its own service, and answers their requests to
// the TV's debugging service, the TV's information page and the internet.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { files, engine, shortcuts } = require('./build.js');
const CDP = require('./cdp.js');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

module.exports = async function tv(options) {
  const o = { slot: 0, developerIP: '127.0.0.1', internet: true, delay: 50, engine: 'missing', sdb: 'works', linger: 0, muteFirst: false, startsIn: 0, ...options };
  // Per simulated TV: +0 web, +1 debugging service, +10.. the apps' services, +50.. Chrome's debugging ports.
  const base = 20000 + o.slot * 100, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tbshortcut-'));
  const log = [], began = Date.now(), apps = {}, services = {};
  const note = text => { log.push(`${((Date.now() - began) / 1000).toFixed(1)} ${text}`); if (process.env.LIVE) console.log(o.slot, log[log.length - 1]); };
  let nextChrome = base + 50;

  const mock = key => `<script>(() => {
    const tv = path => fetch('http://127.0.0.1:${base}' + path).then(r => r.text());
    window.tizen = {
      ApplicationControl: function (operation) { this.operation = operation; },
      tvinputdevice: { registerKey: k => { (window.__keys = window.__keys || []).push(k); } },
      application: {
        launchAppControl: (c, id, ok, bad) => tv('/service?id=' + id).then(t => t === 'ok' ? ok() : bad({ name: 'NotFoundError' })),
        getCurrentApplication: () => ({ exit: () => { tv('/exit?key=${key}'); } })
      }
    };
  })();</script>`;
  const installed = {};
  Object.entries(shortcuts()).forEach(([key, entry], i) => {
    const port = base + 10 + i, home = path.join(dir, key);
    fs.mkdirSync(home);
    for (const f of files(key, { port, website: entry.website && `http://127.0.0.1:${base}/site-${key}`, modulePort: entry.modulePort && { from: entry.modulePort.from, to: base + 20 + i } })) {
      fs.writeFileSync(path.join(home, f.name), f.name === 'index.html' ? f.data.toString().replace('<script>', () => mock(key) + '<script>') : f.data);
    }
    installed[key] = { id: entry.package + '.Shortcut', service: entry.package + '.Service', port, home, module: entry.module };
  });
  const keyOf = id => Object.keys(installed).find(k => installed[k].id === id || installed[k].service === id);

  function startService(key) {
    if (services[key]) return;
    note(`${key}: service starts`);
    const child = services[key] = spawn(process.execPath, [path.join(__dirname, 'service-host.js'), path.join(installed[key].home, 'service.js'), base, base + 1, installed[key].port], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', d => { error += d; });
    child.on('exit', (code, signal) => { if (services[key] === child) delete services[key]; if (code) note(`${key}: SERVICE CRASHED (code ${code} ${signal || ''}) ${error.slice(0, 600)}`); });
  }
  function launch(key, why) {
    if (apps[key]) { note(`${key}: comes to the front (${why})`); return apps[key]; }
    note(`${key}: opens (${why})`);
    const port = nextChrome++;
    const app = apps[key] = { port, gone: null };
    app.process = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      `--remote-debugging-port=${port}`, '--remote-allow-origins=*', `--user-data-dir=${path.join(dir, 'p' + port)}`, pathToFileURL(path.join(installed[key].home, 'index.html')).href], { stdio: 'ignore' });
    app.gone = new Promise(r => app.process.once('exit', r));
    return app;
  }
  function close(key) {
    const app = apps[key];
    if (!app) return;
    note(`${key}: closes`);
    delete apps[key];
    if (o.linger) setTimeout(() => app.process.kill(), o.linger); else app.process.kill();
    lingering.push(app);
  }
  const lingering = [];

  const web = http.createServer(async (request, response) => {
    const url = new URL(request.url, 'http://tv');
    const send = (body, type = 'text/plain', code = 200) => { response.writeHead(code, { 'content-type': type + '; charset=utf-8', 'access-control-allow-origin': '*' }); response.end(body); };
    if (url.pathname === '/note') { note(url.searchParams.get('text')); return send(''); }
    if (url.pathname === '/api/v2/' && Date.now() - began < o.startsIn) return response.destroy();
    if (url.pathname === '/api/v2/') return send(JSON.stringify({ device: { ip: '127.0.0.1', developerIP: o.developerIP, developerMode: '1' } }));
    if (url.pathname === '/apps') return send(JSON.stringify(Object.keys(apps).map(k => installed[k].id)));
    if (url.pathname === '/service') { startService(keyOf(url.searchParams.get('id'))); await sleep(200); return send('ok'); }
    if (url.pathname === '/exit') { send(''); return close(url.searchParams.get('key')); }
    if (url.pathname === '/launch') { launch(keyOf(url.searchParams.get('id')), url.searchParams.get('by')); return send(''); }
    if (url.pathname.startsWith('/site-')) return send(url.pathname.endsWith('-frame') ? 'frame' : `<title>site</title>site<iframe src="${url.pathname}-frame"></iframe>`, 'text/html');
    if (url.pathname.startsWith('/cdn/')) {
      if (!o.internet) return response.destroy();
      await sleep(o.delay);
      if (url.pathname.endsWith('/app/engine.js')) {
        if (o.engine === 'missing') return send("Couldn't find the requested file.", 'text/plain', 404);
        if (o.engine === 'broken') return send('// tizenbrew-shortcuts engine\nthis is not a program', 'text/javascript');
        return send(engine().replace("lines = []", "lines = ['newer engine']"), 'text/javascript');
      }
      const key = Object.keys(installed).find(k => url.pathname.includes(installed[k].module));
      const twitch = key === 'twitch';
      if (url.pathname.endsWith('/package.json')) return send(JSON.stringify(twitch ? { version: '1', packageType: 'app', appPath: 'app/index.html', serviceFile: 'service.js', keys: ['Info'] } :
        { version: '1', packageType: 'mods', main: 'main.js', websiteURL: `http://127.0.0.1:${base}/site-${key}`, serviceFile: 'service.js', keys: ['MediaPlay', 'ColorF3Blue'] }), 'application/json');
      if (url.pathname.endsWith('/main.js')) return send(`window.injected = (window.injected || 0) + 1; // ${'x'.repeat(300000)}`, 'text/javascript');
      if (url.pathname.endsWith('/service.js')) return send("require('http').createServer(function (q, r) { r.setHeader('Access-Control-Allow-Origin', '*'); r.end('proxy'); }).listen(8732, '127.0.0.1');", 'text/javascript');
      if (url.pathname.endsWith('/app/index.html')) return send('<!DOCTYPE html><title>app</title><link rel="stylesheet" href="app.css"><script src="app.js"></script>');           // plain text, as jsDelivr does
      if (url.pathname.endsWith('/app/app.css')) return send('body { color: rgb(1, 2, 3) }', 'text/css');
      if (url.pathname.endsWith('/app/app.js')) return send("fetch('http://127.0.0.1:8732/').then(r => r.text()).then(t => { window.answer = t; });", 'text/javascript');
    }
    send('', 'text/plain', 404);
  });

  // The TV's debugging service: one shell command per connection.
  const sdb = net.createServer(socket => {
    let received = Buffer.alloc(0);
    socket.on('error', () => {});
    const packet = (name, a, b, text = '') => {
      const data = Buffer.from(text), head = Buffer.alloc(24);
      head.write(name, 0, 4, 'ascii'); head.writeUInt32LE(a, 4); head.writeUInt32LE(b, 8); head.writeUInt32LE(data.length, 12);
      head.writeUInt32LE(data.reduce((x, y) => x + y, 0), 16); head.writeUInt32LE((0xffffffff - head.readUInt32LE(0)) >>> 0, 20);
      return Buffer.concat([head, data]);
    };
    socket.on('data', d => {
      received = Buffer.concat([received, d]);
      while (received.length >= 24 && received.length >= 24 + received.readUInt32LE(12)) {
        const length = received.readUInt32LE(12), name = received.toString('ascii', 0, 4), theirs = received.readUInt32LE(4), body = received.subarray(24, 24 + length);
        if (body.reduce((x, y) => x + y, 0) !== received.readUInt32LE(16) || ((0xffffffff - received.readUInt32LE(0)) >>> 0) !== received.readUInt32LE(20)) note('SDB: bad packet');
        received = received.subarray(24 + length);
        if (name === 'CNXN') socket.write(packet('CNXN', 0x01000000, 4096, 'device::'));
        if (name === 'OPEN') {
          const command = body.toString().replace(/\0$/, '');
          note('sdb: ' + command);
          socket.write(packet('OKAY', 7, theirs));
          if (o.sdb === 'silent') return;
          const key = keyOf((command.match(/^shell:0 debug (\S+)$/) || [])[1]);
          if (o.sdb === 'refuses' || !key) { socket.write(packet('WRTE', 7, theirs, 'closed')); return socket.write(packet('CLSE', 7, theirs)); }
          const app = launch(key, 'with debugging');
          const answer = `... successfully launched pid = 1234 with debug 1 port: ${o.muteFirst ? base + 99 : app.port} \n`;
          target = app.port;
          socket.write(packet('WRTE', 7, theirs, answer.slice(0, 30)));      // may arrive in pieces
          setTimeout(() => { if (!socket.destroyed) { socket.write(packet('WRTE', 7, theirs, answer.slice(30))); socket.write(packet('CLSE', 7, theirs)); } }, 30);
        }
      }
    });
  });
  // With muteFirst, the first debugging connection opens but then never says anything.
  let target = 0, muted = false;
  const proxy = net.createServer(client => {
    const chrome = net.connect(target, '127.0.0.1');
    let mute = false, answers = 0;
    client.on('error', () => {}).on('close', () => chrome.destroy());
    chrome.on('error', () => client.destroy()).on('close', () => client.destroy());
    client.on('data', d => { if (!muted && d.toString().startsWith('GET /devtools')) { muted = mute = true; note('first debugging connection is mute'); } if (!mute || !answers) chrome.write(d); });
    chrome.on('data', d => { if (!mute || !answers++) client.write(d); });
  });
  if (o.muteFirst) await new Promise(r => proxy.listen(base + 99, '127.0.0.1', r));
  await Promise.all([new Promise(r => web.listen(base, '127.0.0.1', r)), new Promise(r => sdb.listen(base + 1, '127.0.0.1', r))]);

  return {
    log, sleep, options: o, close,
    press: key => { note(`viewer opens ${key}`); return launch(key, 'icon'); },
    running: key => Boolean(apps[key]),
    serviceRunning: key => Boolean(services[key]),
    killService: key => { note(`${key}: service is killed`); services[key].kill(); delete services[key]; },
    debugs: () => log.filter(l => l.includes('sdb: ')).length,
    async run(key, expression) { try { return await CDP(apps[key].port, expression); } catch { return null; } },
    async serviceLog(key) { try { return await (await fetch(`http://127.0.0.1:${installed[key].port}/log`, { signal: AbortSignal.timeout(1500) })).json(); } catch { return ['(no answer)']; } },
    async stop() {
      for (const k of Object.keys(services)) { const s = services[k]; delete services[k]; s.kill(); }
      const all = [...Object.values(apps), ...lingering];
      all.forEach(a => a.process.kill());
      await Promise.all(all.map(a => a.gone));
      web.close(); web.closeAllConnections(); sdb.close(); if (o.muteFirst) proxy.close();
      await sleep(200);
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold a file */ }
    }
  };
};
