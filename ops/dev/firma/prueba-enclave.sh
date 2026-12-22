#!/bin/sh
# Proof, on a real Apple silicon Mac, that an AD HOC signed helper can make and use a Secure Enclave key, and that what it
# signs verifies with `node:crypto` and nothing else (FINC-70). It uses no keychain item, no release key and no household.
# Run it from the repository root: sh ops/dev/firma/prueba-enclave.sh
# It makes a throwaway key WITHOUT Touch ID (so nobody has to be at the keyboard), signs, verifies, and deletes everything.
# Then, only if you answer yes, it repeats with Touch ID: that step needs your finger.
set -eu
RAIZ="$(cd "$(dirname "$0")/../../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
[ "$(uname -s)" = Darwin ] || { echo "this proof only means something on a Mac"; exit 2; }
echo "chip: $(uname -m)  macOS: $(sw_vers -productVersion)"
swiftc -O "$RAIZ/ops/dev/firma/firmante.swift" -o "$TMP/firmante"
codesign --force -s - "$TMP/firmante"
codesign -dv "$TMP/firmante" 2>&1 | grep -E 'Signature|flags' || true
"$TMP/firmante" disponible || { echo "RESULT: this Mac has no Secure Enclave"; exit 3; }
printf 'finco prueba\n' > "$TMP/mensaje"
paso() {
  # $1 label, $2... flags for crear
  rotulo="$1"; shift
  pub="$("$TMP/firmante" crear "$TMP/handle-$rotulo" "$@")"
  sig="$("$TMP/firmante" firmar "$TMP/handle-$rotulo" "$TMP/mensaje")"
  PUB="$pub" SIG="$sig" MENSAJE="$TMP/mensaje" node -e '
    const { createPublicKey, verify } = require("node:crypto");
    const { readFileSync } = require("node:fs");
    const k = createPublicKey({ key: Buffer.from(process.env.PUB, "base64"), format: "der", type: "spki" });
    const ok = verify("sha256", readFileSync(process.env.MENSAJE), { key: k, dsaEncoding: "der" }, Buffer.from(process.env.SIG, "base64"));
    console.log("node:crypto verifies the enclave signature:", ok);
    process.exit(ok ? 0 : 1);'
  echo "RESULT $rotulo: ok"
}
paso sin-huella --sin-huella
printf 'Now with Touch ID (needs your finger). Type yes to continue, anything else to stop: '
read -r r
[ "$r" = yes ] && paso con-huella
echo "done: nothing was left behind"
