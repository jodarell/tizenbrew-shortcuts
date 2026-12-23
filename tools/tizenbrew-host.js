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
    .replace(/require\('ws'\)/g, "require('ws-new')")
    .replace(/\/home\/owner\/share\/tizenbrewConfig\.json/g, config.replace(/\\/g, '/')), file);
};
// TizenBrew ignores the answer when it runs a script. If the page is gone by then, that is an unhandled rejection:
// Node 15 and later end the service, older versions only warn. Report which script it was, and which page.
globalThis.__evaluate = (client, options) => client.Runtime.evaluate(options).catch(e => {
  const script = options.expression.includes('__shortcutOpening') ? 'helper' : options.expression.startsWith('alert') ? 'alert' : 'module';
  fetch(`${TV}/late?script=${script}&error=${encodeURIComponent(e.message)}`).catch(() => {});
});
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
