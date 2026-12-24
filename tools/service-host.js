// Runs one app's service.js on the PC as the TV would. The internet, the TV's own services and tizen are simulated.
// Like the real TV, it blocks connections to other apps.
'use strict';
const net = require('net'), http = require('http'), https = require('https');
const [, , file, tvPort, sdbPort, ownPort] = process.argv;
const TV = `http://127.0.0.1:${tvPort}`;
const tell = path => new Promise(r => http.request(TV + path, res => { let t = ''; res.on('data', d => { t += d; }); res.on('end', () => r(t)); }).on('error', () => r('')).end());

const allowed = new Set([Number(tvPort), Number(sdbPort), Number(ownPort)]);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : typeof args[0] === 'object' ? args[0] : { port: args[0] };
  if (Number(o.port) === 26101) o.port = Number(sdbPort);
  if (!allowed.has(Number(o.port)) && !(o.port >= Number(tvPort) + 50 && o.port < Number(tvPort) + 100)) {
    tell('/note?text=' + encodeURIComponent('BLOCKED connection to port ' + o.port));
    process.nextTick(() => this.destroy(new Error('blocked by the TV')));
    return this;
  }
  return connect.call(this, o, typeof args[args.length - 1] === 'function' ? args[args.length - 1] : undefined);
};
const get = http.get, urls = require('url');
const redirect = (options, from, to) => { const url = typeof options === 'string' ? options : urls.format(options);
  return url.startsWith(from) ? { ...urls.parse(url.replace(from, to)), agent: false } : options; };
https.get = (options, ...rest) => get(redirect(options, 'https://cdn.jsdelivr.net', TV + '/cdn'), ...rest);
http.get = (options, ...rest) => get(redirect(options, 'http://127.0.0.1:8001', TV), ...rest);

global.tizen = { application: {
  getAppsContext: done => tell('/apps').then(t => done(JSON.parse(t || '[]').map(appId => ({ appId })))),
  launch: id => { tell('/launch?by=service&id=' + id); }
} };
require(file).onStart();
