---
receipt: 0501
clauses: [SPEC-app-local§identidad]
code_sha: 82efc96
verifier: code
novedad: You can export your data to one .zip from Tu registro and import a folder or .zip, with checks before anything is written.
---

# 0501 — Tus datos: export and import

## red

Before the change there was no way to move a household between Macs: copying `~/finco` by hand could take a ledger mid-write, a pairing, or an older ledger the new code would refuse.

## green

- `node --test scripts/lib/datos.test.mjs => 50 pass, 0 fail @ 82efc96`, ten consecutive runs run at that commit (`repeticiones-4.txt`), no retries. Synthetic households only: identical round trip, an exported folder, learned profiles, each rejection (absolute and `..` paths, links, pipes, macOS-declared links, changed fingerprint, missing fingerprint list, oversized entry, damaged, foreign-key-broken or newer ledger, newer format), the confirmation seal, recovery after a failed restore, the single lock, unique saved zips, and the real program run end to end.
- The "older ledger" fixture is the current schema cut at its first 30 migrations (there is no published earlier tag with a different schema to anchor to); the test checks rows and that the restore point holds the ledger as it arrived.
- Mutations, each restored afterwards (`mutaciones.txt` in the task evidence): break the behavior, see the named test fail.

| Break | Test that fails |
| --- | --- |
| phone access (`data/hogar`) no longer excluded | `phone access and the local history stay where they are…`, the exclusion list, the round trip |
| seal no longer compared | `what was confirmed is what is imported…`, the end-to-end program test |
| pointer change not the only commit point | `datos.test.mjs` `an import killed after the pointer changed…` and `an import killed before the pointer changed…` (a real process stopped on each side), and `datos-unidad.test.mjs` for an injected failure before the pointer, which leaves the old household and no generation |
| saved zip name not unique | `…two saved zips never collide`, the recovery test |
| fingerprint list optional | `a zip without finco's fingerprint list is refused…` |
| export reread ignores extra live files | `the export's own reread catches a new file…` |
| names not canonicalised | `names are judged as the volume knows them…`, the exclusion list |
| links followed | `a pipe is refused as the source, and a zip made on macOS that declares a link…` |
| size bound off | `a zip without finco's fingerprint list is refused, and so is one that is too large…` |
| lock released before the pointer change | `…under ONE lock…`, pointer and phone-access tests |

- Second-round mutations (`mutaciones-2.txt` in the task evidence), each restored: undo that leaves a new folder installed, recovery that deletes lookalike folders, a seal that ignores the preview, an unconditional ledger check, backslash conversion in names, a sync-check failure read as «not synced», a linked backup folder followed, an unbounded central directory, pairing judged from `personas.json`. Each turned exactly the test named for it red.
- Window: the `datos` scenario of `tests/herramientas/ventana-mac/main.swift` drives the REAL `scripts/datos.mjs` on a synthetic tree made under the system temp folder (`preparar-datos.mjs`, `datos-real.sh`; the preparer only writes inside a tree it marked), run by hand because `falsar-ventana-mac.sh` is not in this repository. It shows a request that is not a click on the main frame asking for nothing, a synced folder asking first, no export when the sync check fails, importing over data needing two yes answers with finco shut down first, and a damaged source shutting nothing down. Stand-ins: `aviso-destino` failing, `lsof` answering «nobody on 8096», and a synthetic HOME.
- Rapid and slow lanes of `scripts/tandas.mjs` at 82efc96: rapidas 3859 pass, 0 fail; lentas 1476 pass, 0 fail. Earlier runs at older commits do not count for this one; the code changed after them.
- Third-round mutations (`mutaciones-4.txt` in the task evidence), each restored: unreadable journal treated as empty, exporter claiming a temporary it did not create, a path read through a linked folder, a seal that ignores whether the source brought its fingerprint list; each fails the test named for it. Fourth round (`mutaciones-5.txt`): a temporary never claimed (so never removed), no destination recheck before publishing, a sum that is not bounded, a descriptor identity that is not compared.
- Bounds: the per-file limit is exercised with a sparse file handed to `exportarDatos` (`datos.test.mjs`, the exporter's own check, not the importer's); the exporter's total and per-file checks are exercised on synthetic sizes (`exigirTamanos`), not with gigabytes. The exporter's check on the ledger's own size, and the identity check that holds the ledger while sqlite opens it, are not exercised by the suite.
- Window scenarios (`tests/herramientas/ventana-mac/main.swift`, run by hand against the real `datos.mjs` on a synthetic tree; `falsar-ventana-mac.sh` is not in this repository and `ventana-mac.test.mjs` does not run it). Observed there: a click that is not the person's asks for nothing; export to a free folder (service argument `-`); export to a syncing folder, refused and accepted (service argument is the service); a failing warning check writes nothing; an export that fails says the program's sentence; import from a .zip and from a folder with its fingerprint list, each requiring the preview, a single «sí» and a program answer that says it imported (`importoDeVerdad`, `importoCarpetaDeVerdad`); the second «sí» when data exists, on an install with no pointer (a second «no» leaves it without `hogar-actual`, the «sí» makes it a unit); the settings-only backup with «No trae libro», its second «no» and its second «sí»; an unreadable source. Not observed there, only by `datos.test.mjs` or by nobody: the distributed launcher, a normal reopen after an interrupted import, concurrent local changes while copying, exclusions and learned profiles through the window, and every cloud outcome beyond the cases above.

## note

Measured on synthetic data only; no real household was read. Every import is one rename of the pointer (FC-Entry 093 and 094; FC-Entry 091 and 092 describe the folder swap this replaced). The journal only names which generation to keep; nothing is undone after the pointer changes. An install without a pointer is migrated only after the seal and the disk space passed.
- v1.4 provenance: `releases/v1.4.md` names commit 0ee1535; its `db/migrations/` (52 files, code only) is identical to the tree of tag v1.4. `datos.test.mjs` pins each of those 52 files by the first 16 hex digits of its sha256, imports a synthetic v1.4 household FOLDER built from exactly them, and compares the known rows and the 52 migration names in both the installed ledger and the restore point; a migration is expected only if newer ones exist. Mutation: removing the restore point from the import fails that test (50 pass, 2 fail), restored. The 30-migration test is named generic and claims no published version. Lanes were not rerun for this test-only change.
- Restore of a settings-only backup: a finco zip or exported folder WITH its fingerprint list and WITHOUT `data/` (the importer's own safety copy of a home with only config or output) is accepted; its preview says there is no ledger and the second yes still applies when the destination is in use. A source without the list and without `data/` is still refused (`datos-sin-datos`). `datos.test.mjs` restores such a safety copy and compares both folders; mutation: restoring the old `data/`-only check fails that test (restored).
- Mutations at the pointer design (`mutaciones-60f6792.txt` in the task evidence, each restored, each failing the test it names): recovery that ignores a pointer already on the new generation and one that puts the old pointer back fail `an import killed after the pointer changed opens as the new household…`; importing without migrating first fails the install-without-pointer test and both killed-process tests; publishing the restore point before the pointer fails `an import killed before the pointer changed…` and both `fails before the pointer changes` tests; migrating before the seal fails `an import refused for a stale seal leaves an install without a pointer…`.
