---
receipt: 0511
clauses: [SPEC-app-local§registro]
code_sha: f2db443
verifier: code
novedad: Finco keeps one update engine, the package engine that installs and goes back from the app. A copy run from source now changes version by hand with git, and the phone accepts it only after an explicit recorded act.
novedad_es: finco conserva un solo motor de versiones, el del paquete que instala y vuelve desde la app. Una copia corrida desde el código cambia de versión a mano con git, y el teléfono la acepta sólo después de un acto explícito que la registra.
---

# 0511 — one update engine: the package engine

## red

Two update engines ran side by side: the folder-of-use engine (install and go-back by git checkout, its icon installer and its window commands) and the package engine that installs `finco.app`. Their promises could drift apart, and the folder engine's tests reached into the git checkout. The shared core (the installed-version record and its reader) lived in the folder engine's files.

## green

`node --test scripts/lib/actualizar-paquete.test.mjs scripts/lib/version-oferta-lectura.test.mjs scripts/lib/ventana-mac-contratos.test.mjs scripts/lib/version-recorrido-telefono.test.mjs scripts/lib/version-registrar-tag.test.mjs => 46 pass` on `f2db443`. All households, releases and temporary checkouts in these tests are invented.

Each fault below was introduced separately in a disposable copy. The unmodified code passed. In the first group the lock, recovery, retention and inverse cases now run against the package engine or its restore primitive:

| Introduced fault | Observation that failed |
| --- | --- |
| Acquire no household write locks | Install reached the package lookup and reported `version-sin-paquete` instead of refusing the existing writer with `escritura-en-curso`. |
| Ignore a pending install | The engine did not refuse the new install with `version-recuperacion-pendiente`. |
| Prune the restore point named by the version record | The protected point no longer verified after a newer backup. |
| Skip an inverse rename after a failed restore | The live household no longer matched its state before the attempt. |
| Look only under `anterior`, or pick a copy by phase alone | A cut before promotion or before the final record lost the matching saved version. |
| Undo a completed go-back on a cleanup error | The finished package and record did not survive that error. |
| Create the reconciled record's data folder with ordinary directory permissions | The created data folder did not have mode 0700. |
| Write the manual confirmation under the migrated household rather than the installation | The destination phone gate did not find the newly recorded version. |
| Ignore the destination gate's refusal inside the registrar | The registrar's refusal test failed. The successful phone journey alone did **not** catch this fault. |

Six further faults each failed its own targeted assertion on `f2db443`:

- Treat go-back as successful with no app between the two renames: the missing-app refusal test failed. On intact code it also checks the old and new packages, both saved copies and the unchanged journal.
- Trust the cached permission to go back when there is no previous copy: the offer reader incorrectly offered `Volver`.
- Change the Mac menu's `Novedades` destination: the route contract differed from the one served by the app. This checks the declared route, not a running Swift window.
- Let the package use a matching cached offer instead of a pending journal: its offline offer reported `al-dia` instead of `a-medias`. The separate page reader is tested independently.
- Tell a reader without a window to go back: the pending-change page no longer explained that the action was unavailable.
- Blame a tag when the package is missing: the displayed reason for skipping a release no longer matched the package reader's reason.

## note

A checkout now changes version manually. The instructions in `README.md` cover the backup, obtaining the registrar from a revision that contains it, checking out the destination tag and asking the destination's own phone gate to accept it. Old code still cannot write a newer ledger (`scripts/lib/guardia-esquema.mjs`).

The fixture checks disk state and recovery; it substitutes for downloading, mounting and signing a disk image. It does not demonstrate a native install and go-back in a running Mac window.
