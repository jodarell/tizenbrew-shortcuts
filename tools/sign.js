// Signs the files of a Tizen web app: W3C widget signatures by an author and by a distributor.
// The XML is written in canonical form from the start, so no canonicalisation library is needed.
'use strict';
const { createHash, createSign } = require('crypto');

const DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const sha512 = data => createHash('sha512').update(data).digest('base64');
const uri = name => encodeURIComponent(name).replace(/%2F/g, '/');

function properties(id, role, namespace) {
  const ns = namespace ? ` xmlns="${DSIG}"` : '';
  return `<Object${ns} Id="prop"><SignatureProperties xmlns:dsp="http://www.w3.org/2009/xmldsig-properties">` +
    `<SignatureProperty Id="profile" Target="#${id}"><dsp:Profile URI="http://www.w3.org/ns/widgets-digsig#profile"></dsp:Profile></SignatureProperty>` +
    `<SignatureProperty Id="role" Target="#${id}"><dsp:Role URI="http://www.w3.org/ns/widgets-digsig#role-${role}"></dsp:Role></SignatureProperty>` +
    `<SignatureProperty Id="identifier" Target="#${id}"><dsp:Identifier></dsp:Identifier></SignatureProperty>` +
    '</SignatureProperties></Object>';
}

function signature(id, role, files, { key, certificates }) {
  const reference = (target, digest, transform) => `<Reference URI="${target}">` +
    (transform ? '<Transforms><Transform Algorithm="http://www.w3.org/2006/12/xml-c14n11"></Transform></Transforms>' : '') +
    `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha512"></DigestMethod><DigestValue>${digest}</DigestValue></Reference>`;
  const signedInfo = namespace => `<SignedInfo${namespace ? ` xmlns="${DSIG}"` : ''}>` +
    '<CanonicalizationMethod Algorithm="http://www.w3.org/2001/10/xml-exc-c14n#"></CanonicalizationMethod>' +
    '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha512"></SignatureMethod>' +
    files.map(f => reference(uri(f.name), sha512(f.data))).join('') +
    reference('#prop', sha512(properties(id, role, true)), true) + '</SignedInfo>';
  const value = createSign('RSA-SHA512').update(signedInfo(true)).sign(key, 'base64');
  const bare = pem => pem.replace(/-----[^-]+-----|\s/g, '');
  return Buffer.from(`<Signature xmlns="${DSIG}" Id="${id}">${signedInfo(false)}<SignatureValue>${value}</SignatureValue>` +
    `<KeyInfo><X509Data>${certificates.map(c => `<X509Certificate>${bare(c)}</X509Certificate>`).join('')}</X509Data></KeyInfo>` +
    `${properties(id, role, false)}</Signature>`);
}

module.exports = function sign(files, { author, distributor }) {
  const byAuthor = [...files, { name: 'author-signature.xml', data: signature('AuthorSignature', 'author', files, author) }];
  return [...byAuthor, { name: 'signature1.xml', data: signature('DistributorSignature', 'distributor', byAuthor, distributor) }];
};
