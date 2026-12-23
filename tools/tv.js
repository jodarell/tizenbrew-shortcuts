// A simulated TV: starts, hides and closes "apps", each in its own Chrome, and answers TizenBrew's sdb and web requests.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..');
const CDP = require(path.join(ROOT, '.tizenbrew/service/node_modules/chrome-remote-interface'));
const { files, helper } = require('./build.js');
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));
// The modules on the simulated TV. Twitch is a whole app with a service of its own, served by TizenBrew's service.
// The others are scripts for a website.
const MODULES = {
  youtube: { fullName: 'npm/@foxreis/tizentube' },
  twitch: { fullName: 'gh/jodarell/twitch-tizen@1', app: true },
  tv4play: { fullName: 'gh/jodarell/tv4play-tizen@v0.1.3' }
};

module.exports = async function tv(options) {
  const o = { modules: Object.values(MODULES).map(m => m.fullName), listDelay: 100, debugRestarts: true, suspend: false, developerMode: true, ...options };
  const base = 20000 + o.slot * 100;
  const port = base, servicePort = base + 1;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tbshortcut-'));
  const config = path.join(dir, 'config.json');
  fs.writeFileSync(config, JSON.stringify({ modules: o.modules, autoLaunchServiceList: [], autoLaunchModule: '' }));
  const log = [], started = Date.now();
  const note = text => log.push(`${((Date.now() - started) / 1000).toFixed(1)} ${text}`);
  const apps = {};                     // running apps: shortcut, tizenbrew
  let front = null, service = null, crashes = 0, nextPort = base + 10, lists = 0, target = 'youtube';

  function startService() {
    if (service) return;
    note('service starts');
    const child = service = spawn(process.execPath, [path.join(__dirname, 'tizenbrew-host.js'), servicePort, port, config], { stdio: ['ignore', 'ignore', 'pipe'] });
    let error = '';
    child.stderr.on('data', d => { error += d; });
    child.on('exit', code => {
      if (service === child) service = null;
      if (code) { crashes++; note('SERVICE CRASHED: ' + (error.match(/\w*Error: .*/) || [''])[0]); }
    });
  }

  async function setHidden(app, hidden) {
    if (!app || app.closed || app.hidden === hidden) return;
    app.hidden = hidden;
    const client = await app.client.catch(() => null);
    if (!client) return;
    if (!hidden && o.suspend) await client.Page.setWebLifecycleState({ state: 'active' }).catch(() => {});
    await client.Runtime.evaluate({ expression: `window.__hidden=${hidden};document.dispatchEvent(new Event('visibilitychange'))` }).catch(() => {});
    if (hidden && o.suspend) await client.Page.setWebLifecycleState({ state: 'frozen' }).catch(() => {});
  }
  function toFront(name) {
    front = name;
    for (const [n, app] of Object.entries(apps)) setHidden(app, n !== name);
  }
  function close(name) {
    const app = apps[name];
    if (!app) return;
    note(name + ' closes');
    delete apps[name];
    app.closed = true;
    app.gone = new Promise(r => app.process.once('exit', r));
    app.process.kill();
    if (front === name) toFront(Object.keys(apps)[0] || null);
    return app.gone;
  }
  function open(name, page) {
    const debug = nextPort++;
    const profile = path.join(dir, 'p' + debug);
    note(`${name} opens`);
    const app = apps[name] = { debug, launches: 1 };
    app.process = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--mute-audio', `--remote-debugging-port=${debug}`,
      '--remote-allow-origins=*', `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/${page}`], { stdio: 'ignore' });
    app.client = (async () => {
      for (let i = 0; i < 100 && !app.closed; i++) {
        try { const c = await CDP({ port: debug, host: '127.0.0.1', local: true }); await c.Runtime.enable(); await c.Page.enable(); return c; } catch { await sleep(100); }
      }
      throw new Error(name + ' did not open');
    })();
    app.client.catch(() => {});
    toFront(name);
    return app;
  }

  const MOCK = name => `<script>
    window.__hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => window.__hidden });
    const tv = path => fetch('http://127.0.0.1:${port}/' + path);
    const RealSocket = WebSocket;
    window.WebSocket = class extends RealSocket {
      constructor(u) {
        super(u.replace('8081', '${servicePort}'));
        if ('${name}' !== 'shortcut') return;
        tv('note?text=connecting');
        this.addEventListener('open', () => tv('note?text=connected'));
        const send = this.send.bind(this);
        this.send = text => {
          const type = JSON.parse(text).type;
          if (type === 3) tv('note?text=asks for the start');
          if (type === 5 && window.__hidden) tv('note?text=asks for the helper after the start');
          send(text);
        };
        this.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.type === 4) tv('note?text=module list ' + (m.payload ? 'received' : 'not ready')); });
      }
    };
    const realFetch = fetch;
    window.fetch = (u, x) => realFetch(String(u).replace('127.0.0.1:8001', '127.0.0.1:${port}'), x);
    window.webapis = { network: { getIp: () => '127.0.0.1' } };
    window.tizen = {
      ApplicationControl: function () {},
      tvinputdevice: { registerKey() {} },
      application: {
        launch: (id, ok, bad) => tv('launch?id=' + id).then(() => ok && ok(), () => bad && bad({ name: 'UnknownError' })),
        launchAppControl: (c, id, ok) => tv('start-service').then(() => setTimeout(ok, 700)),
        getCurrentApplication: () => ({
          appInfo: { packageId: 'xvvl3S1bvH' },
          exit: () => tv('exit?app=${name}'),
          getRequestedAppControl: () => ({ appControl: { data: window.__data || [] } })
        })
      }
    };</script>`;
  // TizenBrew's start page: startService() from app.jsx around the real connection code.
  const tizenbrewPage = data => `<body>TizenBrew${MOCK('tizenbrew')}<script>window.__data=${JSON.stringify(data)}</script><script>${
    fs.readFileSync(path.join(ROOT, '.tizenbrew/WebSocketClient.js'), 'utf8').replace(/^export .*$/gm, '')}
    const state = { sharedData: { debugStatus: {}, error: {} } };
    const test = new WebSocket('ws://localhost:8081');
    test.onerror = () => tizen.application.launchAppControl(null, 'service', () => location.reload());
    test.onopen = () => { window.client = new Client({ state, dispatch: a => { if (a.payload === 'service.connected') window.connected = true; } }); };
    </script>`;

  let launchData = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://tv');
    const send = (body, type = 'text/html') => { res.writeHead(200, { 'content-type': type + '; charset=utf-8', 'access-control-allow-origin': '*' }); res.end(body); };
    if (url.pathname === '/api/v2/') return send(JSON.stringify({ device: { ip: '127.0.0.1', developerIP: o.developerMode ? '127.0.0.1' : '10.0.0.2', developerMode: '1' } }), 'application/json');
    if (url.pathname === '/note') { note('shortcut: ' + url.searchParams.get('text')); return send(''); }
    if (url.pathname === '/launch') { note('launch request'); if (apps.tizenbrew) toFront('tizenbrew'); else open('tizenbrew', 'tizenbrew-ui'); return send(''); }
    if (url.pathname === '/late') { note(`late script (${url.searchParams.get('script')}): page already gone`); return send(''); }
    if (url.pathname === '/start-service') { startService(); return send(''); }
    if (url.pathname === '/exit') { send(''); return close(url.searchParams.get('app')); }
    if (url.pathname === '/sdb') {
      note('sdb debug');
      if (o.serviceDiesOnce) { o.serviceDiesOnce = false; note('service is killed'); return service && service.kill(); }
      if (!o.developerMode) return;              // the TV refuses sdb from itself
      if (apps.tizenbrew && !o.debugRestarts) toFront('tizenbrew');
      else { if (apps.tizenbrew) await close('tizenbrew'); launchData = []; open('tizenbrew', 'tizenbrew-ui'); }
      return send(`... successfully launched pid = 1 with debug 0 port: ${apps.tizenbrew.debug} \n`, 'text/plain');
    }
    if (url.pathname.startsWith('/cdn/')) {
      if (url.pathname.endsWith('package.json')) {
        const offline = o.offlineFirst && lists < o.modules.length;
        lists++;
        await sleep(o.listDelay);
        if (offline) return res.destroy();
        const name = Object.keys(MODULES).find(k => url.pathname.includes(MODULES[k].fullName));
        if (MODULES[name].app) return send(JSON.stringify({ packageType: 'app', appName: name, version: '1', appPath: 'app/index.html', serviceFile: 'service.js', keys: ['ColorF0Red'] }), 'application/json');
        return send(JSON.stringify({ packageType: 'mods', appName: name, version: '1', websiteURL: `http://127.0.0.1:${port}/site-${name}?a=b`, main: 'main.js', keys: ['ColorF0Red'] }), 'application/json');
      }
      const wanted = url.pathname.match(/\/helpers\/(\w+)\/open\.js$/);
      if (wanted) return send(helper(wanted[1]).toString(), 'text/javascript');
      if (url.pathname.endsWith('/service.js')) { note('module service loaded'); return send('', 'text/javascript'); }
      if (url.pathname.endsWith('/app/index.html')) return send('<title>app</title>');
      return send('window.injected = true;', 'text/javascript');
    }
    if (url.pathname.startsWith('/site-')) return send('<title>site</title>');
    if (url.pathname === '/tizenbrew-ui') return send(tizenbrewPage(launchData));
    const file = files(target).find(f => '/' + f.name === url.pathname);
    if (file) {
      note('page asks for ' + file.name);
      let body = file.data;
      if (file.name === 'index.html') body = body.toString().replace(/<script src="\$WEBAPIS.*?<\/script>/, () => MOCK('shortcut'));
      return send(body, file.name.endsWith('.js') ? 'text/javascript' : 'text/html');
    }
    res.writeHead(404); res.end();
  });
  server.keepAliveTimeout = 120000;   // otherwise Node closes a connection just as TizenBrew's service reuses it
  await new Promise(r => server.listen(port, '127.0.0.1', r));

  return {
    log, sleep, startService, close,
    get crashes() { return crashes; },
    get running() { return Object.keys(apps); },
    get front() { return front; },
    debugs: () => log.filter(l => l.endsWith('sdb debug')).length,
    opened: () => log.filter(l => l.endsWith('tizenbrew opens')).length,
    moduleServices: () => log.filter(l => l.endsWith('module service loaded')).length,
    resent: () => log.filter(l => l.endsWith('asks for the helper after the start')).length,
    openShortcut(key = 'youtube') { target = key; note('user opens the shortcut: ' + key); return open('shortcut', 'index.html'); },
    openTizenBrew(data = []) { note('TizenBrew is opened'); launchData = data; if (apps.tizenbrew) toFront('tizenbrew'); else open('tizenbrew', 'tizenbrew-ui'); },
    async backToMenu() { note('viewer goes back to the menu'); const c = await apps.tizenbrew.client; await c.Runtime.evaluate({ expression: `location.href = 'http://127.0.0.1:${port}/tizenbrew-ui'` }); },
    home() { note('user presses Home'); toFront(null); },
    async page(name) {
      const app = apps[name];
      if (!app) return null;
      try {
        const c = await app.client;
        // Chrome never answers if the page is replaced at the wrong moment.
        const r = await Promise.race([sleep(2000), c.Runtime.evaluate({ returnByValue: true, expression: '({ url: location.pathname, port: location.port, injected: !!window.injected, text: document.body && document.body.innerText })' })]);
        return r ? r.result.value : null;
      } catch { return null; }
    },
    async stop() {
      if (service) { const s = service; service = null; s.kill(); }
      await Promise.all(Object.keys(apps).map(close));
      server.close(); server.closeAllConnections();
      await sleep(300);
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold a file */ }
    }
  };
};
