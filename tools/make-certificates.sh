#!/bin/sh
# Creates .signing/ from Tizen's public certificate package (certificate-generator_0.1.4_ubuntu-64.zip, download.tizen.org).
# Usage: tools/make-certificates.sh <folder with the unpacked "certificates" folder>
# Passwords below are Tizen's published ones, the same for everybody. The author key is new and yours: keep it,
# because the TV only accepts an update of an app from the same author.
set -e
from="$1"; out="$(dirname "$0")/../.signing"; pw=tizenpkcs12passfordsigner
[ -e "$out/author.key" ] && { echo ".signing/ already has an author key, nothing changed"; exit 1; }
mkdir -p "$out"; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
printf 'basicConstraints=CA:FALSE\nkeyUsage=digitalSignature,nonRepudiation\nextendedKeyUsage=codeSigning\n' > "$tmp/ext"
printf '[req]\ndistinguished_name=dn\nprompt=no\n[dn]\nCN=tizenbrew-shortcuts\n' > "$tmp/req"
openssl req -new -newkey rsa:2048 -nodes -keyout "$out/author.key" -config "$tmp/req" -out "$tmp/csr" 2>/dev/null
openssl x509 -req -in "$tmp/csr" -CA "$from/developer/tizen-developer-ca.cer" -CAkey "$from/developer/tizen-developer-ca-privatekey.pem" \
  -passin pass:tizencertificatefordevelopercaroqkfwk -set_serial "0x$(openssl rand -hex 8)" -days 3650 -sha256 -extfile "$tmp/ext" -out "$tmp/author" 2>/dev/null
{ openssl x509 -in "$tmp/author"; openssl x509 -in "$from/developer/tizen-developer-ca.cer"; } > "$out/author.pem"
# The older public distributor certificate, which TizenBrew's own release uses too.
openssl pkcs12 -legacy -in "$from/distributor/sdk-public/tizen-distributor-signer.p12" -passin "pass:$pw" -nocerts -nodes 2>/dev/null | openssl pkey > "$out/distributor.key"
{ openssl x509 -in "$from/distributor/sdk-public/tizen-distributor-signer.cer"; openssl x509 -in "$from/distributor/sdk-public/tizen-distributor-ca.cer"; } > "$out/distributor.pem"
echo "created .signing/"
