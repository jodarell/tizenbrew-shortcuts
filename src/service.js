// The TV starts this file as the app's service. It runs the newest published version of the engine with the same
// first two version numbers, so that faults can be fixed without a new installation. Without internet, or if
// that version does not work, it runs the engine it was installed with.
'use strict';
var https = require('https');
var APP = {{app}};
var MARK = '// tizenbrew-shortcuts engine';
var installed = {{engine}};

function run(text) {
  var module = { exports: {} };
  new Function('module', 'exports', 'require', 'tizen', text)(module, module.exports, require, tizen);
  module.exports(APP);
}

module.exports.onStart = function () {
  var started = false;
  function start(text) {
    if (started) return;
    started = true;
    if (text) { try { return run(text); } catch (e) { /* use the installed one */ } }
    run(installed);
  }
  setTimeout(start, 3000);
  try {
    https.get(APP.engine, function (response) {
      var parts = [];
      response.on('data', function (d) { parts.push(d); });
      response.on('end', function () {
        var text = Buffer.concat(parts).toString();
        start(response.statusCode === 200 && text.indexOf(MARK) === 0 ? text : null);
      });
    }).on('error', function () { start(); });
  } catch (e) { start(); }
};
module.exports.onRequest = function () {};    // the TV calls it every time the app starts its service
module.exports.onStop = function () {};
