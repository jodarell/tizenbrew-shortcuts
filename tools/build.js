// Builds app/engine.js (published, loaded by the installed apps), dist/<shortcut>/ and, when .signing/ holds the
// certificates, dist/<shortcut>.wgt for the TV.
'use strict';
const fs = require('fs'), path = require('path');
const zip = require('./zip.js'), sign = require('./sign.js');
const ROOT = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8').replace(/\r\n/g, '\n');
const shortcuts = () => JSON.parse(read('shortcuts.json'));

const engine = () => `// tizenbrew-shortcuts engine\n// Built from src/engine.js and src/page.js by tools/build.js.\nvar PAGE = ${JSON.stringify(read('src/page.js'))};\n${read('src/engine.js')}`;

function files(key, changes) {
  if (!shortcuts()[key]) throw new Error('Unknown shortcut: ' + key);
  const entry = { ...shortcuts()[key], ...changes };   // changes: other ports, for tests
  const app = { key, ...entry, engine: `https://cdn.jsdelivr.net/gh/jodarell/tizenbrew-shortcuts@${entry.version.replace(/\.\d+$/, '')}/app/engine.js` };
  const line = (tag, attributes) => `    <tizen:${tag} ${attributes}/>\n`;
  const values = {
    ...app, title: entry.name.replace(/ \(.*/, ''),
    microphoneMetadata: !entry.microphone ? '' : line('metadata', 'key="http://samsung.com/tv/metadata/microphone.support" value="1"') +
      line('metadata', 'key="http://samsung.com/tv/metadata/microphone.area" value="open"'),
    microphonePrivileges: !entry.microphone ? '' : line('privilege', 'name="http://tizen.org/privilege/recorder"') + line('privilege', 'name="http://tizen.org/privilege/mediacapture"')
  };
  const fill = (name, extra) => Buffer.from(read('src', name).replace(/{{(\w+)}}/g, (_, k) => {
    const all = { ...values, ...extra };
    if (!(k in all)) throw new Error(`No value for ${k} in ${key}`);
    return all[k];
  }));
  return [
    { name: 'config.xml', data: fill('config.xml') },
    { name: 'icon.png', data: fs.readFileSync(path.join(ROOT, 'icons', key + '.png')) },
    { name: 'index.html', data: fill('index.html') },
    { name: 'service.js', data: fill('service.js', { app: JSON.stringify(app), engine: JSON.stringify(engine()) }) },
    { name: 'start.js', data: fill('start.js') }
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
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const list = files(key);
  for (const f of list) fs.writeFileSync(path.join(out, f.name), f.data);
  const keys = certificates();
  if (keys) fs.writeFileSync(out + '.wgt', zip(sign(list, keys)));
  return { out, signed: Boolean(keys) };
}

module.exports = { files, engine, shortcuts, build };
if (require.main === module) {
  fs.mkdirSync(path.join(ROOT, 'app'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'app', 'engine.js'), engine());
  for (const key of Object.keys(shortcuts())) {
    const { signed } = build(key, path.join(ROOT, 'dist'));
    console.log(signed ? `dist/${key}.wgt` : `dist/${key}/ (not packaged: no certificates in .signing/)`);
  }
}
