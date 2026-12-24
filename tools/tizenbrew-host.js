// Runs TizenBrew's real service on the PC. Only the TV around it is simulated: tizen, sdb, ports and the module list.
'use strict';
const fs = require('fs'), path = require('path'), Module = require('module');
const { EventEmitter } = require('events');
const [, , servicePort, tvPort, config] = process.argv;
const SERVICE = path.join(__dirname, '..', '.tizenbrew', 'service');
const TV = `http://127.0.0.1:${tvPort}`;

const compile = Module._extensions['.js'];
Module._extensions['.js'] = function (module, file) {
  if (!file.startsWith(SERVICE) || file.includes('node_modules')) return compile(module, file);
  module._compile(fs.readFileSync(file, 'utf8')
    .replace(/listen\(8081/g, `listen(${servicePort}`)
    .replace(/http:\/\/127\.0\.0\.1:8001/g, TV)
    .replace(/http:\/\/127\.0\.0\.1:8081/g, `http://127.0.0.1:${servicePort}`)
    .replace(/https:\/\/cdn\.jsdelivr\.net/g, TV + '/cdn')
    .replace(/client\.Runtime\.evaluate\(/g, 'globalThis.__evaluate(client, ')
    .replace('const { type, payload } = msg;', 'const { type, payload } = msg; globalThis.__received(type, payload);')
    .replace("client.on('disconnect', () => {", "globalThis.__connected(client); client.on('disconnect', () => { globalThis.__log('debugging disconnected');")
    .replace(/require\('ws'\)/g, "require('ws-new')")
    .replace(/\/home\/owner\/share\/tizenbrewConfig\.json/g, config.replace(/\\/g, '/')), file);
};
// TizenBrew ignores the answer when it runs a script. If the page is gone by then, that is an unhandled rejection:
// Node 15 and later end the service, older versions only warn. Report which script it was, and which page.
// For the log: launches (5) and services (6) that the service is asked for, except the shortcut's repeated request.
globalThis.__log = text => fetch(`${TV}/service?text=${encodeURIComponent(text)}`).catch(() => {});
let latest = '';
globalThis.__received = (type, payload) => {
  const text = type === 5 ? `launch "${payload.name}"` : type === 6 ? `start the service of ${payload.name}` : '';
  if (text && text !== latest) fetch(`${TV}/service?text=${encodeURIComponent(text)}`).catch(() => {});
  if (text) latest = text;
  if (type === 3) globalThis.__log('asked for a restart');
};
// TizenBrew can run a remembered script before the page's own first script, which stands in for the TV's functions.
let tvFunctions = '';
fetch(`${TV}/tizenbrew-functions`).then(r => r.text()).then(t => { tvFunctions = t; });
globalThis.__evaluate = (client, options) => client.Runtime.evaluate({
  ...options,
  expression: !options.expression.includes('__shortcutOpening') ? options.expression :
    `if (location.pathname === '/tizenbrew-ui' && !window.__tvReady) { ${tvFunctions} fetch('${TV}/early'); }\n${options.expression}\n;location.href + ' ' + !!window.__shortcutOpening`
}).then(r => {
  if (options.expression.includes('__shortcutOpening')) fetch(`${TV}/service?text=${encodeURIComponent('ran the helper in ' + (r.exceptionDetails ? JSON.stringify(r.exceptionDetails) : r.result.value))}`).catch(() => {});
}).catch(e => {
  const script = options.expression.includes('__shortcutOpening') ? 'helper' : options.expression.startsWith('alert') ? 'alert' : 'module';
  fetch(`${TV}/late?script=${script}&error=${encodeURIComponent(e.message)}`).catch(() => {});
});
// DROP_AT=1: the first debugging connection is lost right after it opened.
// LATE_AT=2: when the second one has been open for a second, the end of the first is noticed.
let connections = 0, before = null;
globalThis.__connected = client => {
  globalThis.__log('debugging connected');
  if (++connections === Number(process.env.DROP_AT)) setTimeout(() => client._ws.terminate(), 150);
  if (connections === Number(process.env.LATE_AT)) { const old = before; setTimeout(() => old.emit('disconnect'), 1000); }
  before = client;
};
const load = Module._load;
Module._load = function (name, ...rest) {
  if (name !== 'adbhost') return load.call(this, name, ...rest);
  return {
    createConnection() {
      fetch(`${TV}/note?text=service+opens+sdb`).catch(() => {});
      const stream = new EventEmitter();
      stream.end = () => stream.emit('close');
      setTimeout(() => stream.emit('connect'), 50);
      return {
        _stream: stream,
        createStream(command) {
          const shell = new EventEmitter();
          fetch(`${TV}/sdb?command=${encodeURIComponent(command)}`).then(r => r.text()).then(t => shell.emit('data', Buffer.from(t)));
          return shell;
        }
      };
    }
  };
};
global.tizen = {
  systeminfo: { getCapability: () => '6.5' },
  application: { getAppInfo: () => ({ packageId: 'xvvl3S1bvH' }) }
};
require(path.join(SERVICE, 'index.js')).onStart();
