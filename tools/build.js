// Builds helpers/ (published, loaded by TizenBrew), dist/<shortcut>/ and, when .signing/ holds the certificates, dist/<shortcut>.wgt for the TV.
'use strict';
const fs = require('fs'), path = require('path');
const zip = require('./zip.js'), sign = require('./sign.js');
const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p));

function filler(key) {
  const entry = JSON.parse(read('shortcuts.json'))[key];
  if (!entry) throw new Error('Unknown shortcut: ' + key);
  // The helper is loaded from this repository's release with the same version, one folder per shortcut:
  // TizenBrew remembers scripts by folder name.
  const values = { key, helper: `gh/jodarell/tizenbrew-shortcuts@v${entry.version}/helpers/${key}`, ...entry };
  const fill = name => Buffer.from(read('src', name).toString('utf8').replace(/\r\n/g, '\n').replace(/{{(\w+)}}/g, (_, k) => {
    if (!(k in values) || /[<>&"'\\]/.test(values[k])) throw new Error(`Bad value for ${k} in ${key}`);
    return values[k];
  }));
  return fill;
}

const helper = key => filler(key)('open.js');

function files(key) {
  const fill = filler(key);
  return [
    { name: 'config.xml', data: fill('config.xml') },
    { name: 'icon.png', data: read('icons', key + '.png') },
    { name: 'index.html', data: fill('index.html') },
    { name: 'shortcut.js', data: fill('shortcut.js') }
  ];
}

function certificates() {
  const file = n => path.join(ROOT, '.signing', n);
  if (!['author.key', 'author.pem', 'distributor.key', 'distributor.pem'].every(n => fs.existsSync(file(n)))) return null;
  const load = who => ({
    key: fs.readFileSync(file(who + '.key'), 'utf8'),
    certificates: fs.readFileSync(file(who + '.pem'), 'utf8').match(/-----BEGIN CERTIFICATE-----[^-]+-----END CERTIFICATE-----/g)
  });
  return { author: load('author'), distributor: load('distributor') };
}

function build(key, target) {
  const out = path.join(target, key);
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(path.join(ROOT, 'helpers', key), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'helpers', key, 'open.js'), helper(key));
  const list = files(key);
  for (const f of list) fs.writeFileSync(path.join(out, f.name), f.data);
  const keys = certificates();
  if (keys) fs.writeFileSync(out + '.wgt', zip(sign(list, keys)));
  return { out, signed: Boolean(keys) };
}

module.exports = { files, helper, build };
if (require.main === module) {
  for (const key of Object.keys(JSON.parse(read('shortcuts.json')))) {
    const { signed } = build(key, path.join(ROOT, 'dist'));
    console.log(signed ? `dist/${key}.wgt` : `dist/${key}/ (not packaged: no certificates in .signing/)`);
  }
}
