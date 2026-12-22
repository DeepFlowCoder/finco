---
receipt: 0531
clauses: [SPEC-app-local§versiones]
code_sha: cd88fca
verifier: code
novedad: finco now installs an update only if it carries the author's signature, a key kept on the author's Mac and not on the site where versions are published.
novedad_es: finco ahora instala una actualización sólo si trae la firma de su autor, una llave que está en su Mac y no en el sitio donde se publican las versiones.
---

# 0531 — signed versions

## red

The updater compared the package with a `.sha256` published in the same release and checked an ad hoc code signature, so
whoever could publish a release delivered both.

## green

- `node --test scripts/lib/firma-version.test.mjs scripts/lib/firma-lanzamiento.test.mjs scripts/lib/actualizar-paquete.test.mjs scripts/lib/comprobar-publicada.test.mjs => 54 pass, 0 fail` @ cd88fca, ten runs in a row. Seen failing with the verifier always accepting, with the updater not calling it, with the signed message without the version, and with the offer not asking for the `.sig`, with the key-id filter and the malformed-file check of the key reader removed, with the ceremony allowing a second key of one role, and with the signer not checking its own file against the app's keys (each new test seen failing).
- `node --test scripts/lib/ensayo-publicacion.test.mjs => 9 pass, 0 fail` @ cd88fca: the release rehearsal signs the new version and refuses one unsigned or signed by a key the previous version does not trust.
- Fast and slow batches and `self-audit --no-reexec`: run again at the final head, once the keys file is added.
- Not proved here: the Secure Enclave. `ops/dev/firma/prueba-enclave.sh` is the proof for a Mac, and the key ceremony (`ops/dev/firma/ceremonia.mjs`) is the maintainer's; the keys file ships empty until it is done, so no release can be published before.

## note

Invented keys and households only; no private key was seen.
