---
receipt: 0531
clauses: [SPEC-app-local§versiones]
code_sha: 3511ebf
verifier: code
novedad: finco now installs an update only if it carries the author's signature, a key kept on the author's Mac and not on the site where versions are published.
novedad_es: finco ahora instala una actualización sólo si trae la firma de su autor, una llave que está en su Mac y no en el sitio donde se publican las versiones.
---

# 0531 — signed versions

## red

The updater compared the package with a `.sha256` published in the same release and checked an ad hoc code signature, so
whoever could publish a release delivered both.

## green

- `node --test scripts/lib/firma-version.test.mjs scripts/lib/firma-lanzamiento.test.mjs scripts/lib/actualizar-paquete.test.mjs scripts/lib/comprobar-publicada.test.mjs scripts/lib/ensayo-publicacion.test.mjs scripts/decisiones-anexo.test.mjs => 73 pass, 0 fail` @ 541936e (kept at that head; the whole batches below ran at ab9206d). Seen failing with the verifier always accepting, with the updater not calling it, with the signed message without the version, and with the offer not asking for the `.sig`, with the key-id filter and the malformed-file check of the key reader removed, with the ceremony allowing a second key of one role, and with the signer not checking its own file against the app's keys (each new test seen failing).
- The release rehearsal signs the new version and refuses one unsigned or signed by a key the previous version does not trust; it also installs the first keyed version over a copy whose engine predates signatures.
- The keys file holds the Secure Enclave and recovery public keys of the ceremony, and the release gate accepts it.
- `ops/dev/firma/prueba-enclave.sh` ran on an Apple silicon Mac with Touch ID: `RESULT sin-huella: ok` and `RESULT con-huella: ok`, helper ad hoc signed.
- Fast batch (`node --test $(node scripts/tandas.mjs rapidas)` => 4086 pass, 0 fail, @ 439652a) and slow batch (`node --test $(node scripts/tandas.mjs lentas)` => 1683 pass, 0 fail, 2 skipped) @ 439652a (the code is that of 3511ebf; the later commits changed only docs and this receipt), after rebasing onto the household journey of main. The daily journey decides from the previous package's keys file: with keys it checks that the unsigned candidate is neither offered nor installed and skips the update rehearsal saying so; without keys it runs the whole rehearsal. Seen failing with the decision disabled (two of the three new `ensayo-publicacion` tests), with the keys-file check ignored (the keyless test fails with `sin-firma-ofrecida`) and with the journey's `modo` branch reversed (the journey test fails).
- Not proved here: the real GitHub release flow (the `firma` job) and the Swift screen text, neither of which runs on this Linux host.

## note

Invented keys and households only; no private key was seen.
