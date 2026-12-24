'use strict';
const test = require('node:test'), assert = require('node:assert');
const { generateKeyPairSync, createVerify, createHash } = require('crypto');
const { files, engine } = require('../tools/build.js');
const sign = require('../tools/sign.js'), zip = require('../tools/zip.js');
const shortcuts = require('../shortcuts.json');

test('every shortcut has a valid, unique package id and complete files', () => {
  const ids = Object.values(shortcuts).map(s => s.package);
  assert.strictEqual(new Set(ids).size, ids.length);
  for (const id of ids) assert.match(id, /^[0-9A-Za-z]{10}$/);
  // On a real TV, the home screen mixed up TbSc0Twitc and TbSc0Tv4Pl. The reason is not known, so keep ids clearly different.
  assert.strictEqual(new Set(ids.map(id => id.slice(0, 6))).size, ids.length);
  for (const key of Object.keys(shortcuts)) {
    const list = files(key);
    for (const f of list.filter(f => f.name !== 'icon.png')) assert.doesNotMatch(f.data.toString(), /{{/);
    assert.match(list.find(f => f.name === 'config.xml').data.toString(), new RegExp(`id="${shortcuts[key].package}\\.Shortcut"`));
  }
});

test('the published engine matches the source, and is in every app', () => {
  assert.strictEqual(require('fs').readFileSync(`${__dirname}/../app/engine.js`, 'utf8').replace(/\r\n/g, '\n'), engine());
  for (const key of Object.keys(shortcuts)) {
    assert.ok(files(key).find(f => f.name === 'service.js').data.toString().includes(JSON.stringify(engine())));
  }
});

test('ports are unique, and none is used by TizenBrew or its modules', () => {
  const ports = Object.values(shortcuts).flatMap(s => [s.port, ...(s.modulePort ? [s.modulePort.to] : [])]);
  assert.strictEqual(new Set(ports).size, ports.length);
  for (const taken of [8081, 8085, 8095, 8732]) assert.ok(!ports.includes(taken));
});

test('the signature covers every file, and the property digests equal those of Tizen\'s own tools', () => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const who = { key: pair.privateKey, certificates: ['-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----'] };
  const input = files('youtube');
  const signed = sign(input, { author: who, distributor: who });
  assert.deepStrictEqual(signed.map(f => f.name), [...input.map(f => f.name), 'author-signature.xml', 'signature1.xml']);
  const expected = {
    'author-signature.xml': 'aXbSAVgmAz0GsBUeZ1UmNDRrxkWhDUVGb45dZcNRq429wX3X+x6kaXT3NdNDTSNVTU+ypkysPMGvQY10fG1EWQ==',
    'signature1.xml': '/r5npk2VVA46QFJnejgONBEh4BWtjrtu9x/IFeLksjWyGmB/cMWKSJWQl7aU3YRQRZ3AesG8gF7qGyvKX9Snig=='
  };
  for (const [name, prop] of Object.entries(expected)) {
    const xml = signed.find(f => f.name === name).data.toString();
    assert.strictEqual(xml.match(/URI="#prop">.*?<DigestValue>([^<]+)/)[1], prop);
    for (const f of name === 'signature1.xml' ? signed.slice(0, -1) : input) {
      const digest = createHash('sha512').update(f.data).digest('base64');
      assert.ok(xml.includes(`<Reference URI="${f.name}">`) && xml.includes(digest), `${name} should cover ${f.name}`);
    }
    const info = xml.match(/<SignedInfo>.*<\/SignedInfo>/s)[0].replace('<SignedInfo>', '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">');
    assert.ok(createVerify('RSA-SHA512').update(info).verify(pair.publicKey, xml.match(/<SignatureValue>([^<]+)/)[1], 'base64'));
  }
});

test('the package is a readable zip and builds the same every time', () => {
  const a = zip(files('youtube'));
  assert.ok(a.equals(zip(files('youtube'))));
  assert.strictEqual(a.readUInt32LE(0), 0x04034b50);
});
