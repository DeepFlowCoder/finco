---
receipt: 0511
clauses: [SPEC-app-local§registro]
code_sha: fab98ec
verifier: code
novedad: Finco keeps one update engine, the package engine that installs and goes back from the app. A copy run from source now changes version by hand with git, and the phone accepts it only after an explicit recorded act.
novedad_es: finco conserva un solo motor de versiones, el del paquete que instala y vuelve desde la app. Una copia corrida desde el código cambia de versión a mano con git, y el teléfono la acepta sólo después de un acto explícito que la registra.
---

# 0511 — one update engine: the package engine

## red

Two update engines ran side by side: the folder-of-use engine (install and go-back by git checkout, its icon installer and its window commands) and the package engine that installs `finco.app`. Their promises could drift apart, and the folder engine's tests reached into the git checkout. The shared core (the installed-version record and its reader) lived in the folder engine's files.

## green

- The breaks below were each made once in a scratch copy of the tree (the worktree untouched), and the named test file was run there; each log is in the task's evidence folder (`sabotage-finc80-<id>.log`) with the summary `sabotage-finc80-resumen.txt`. A break counts as caught when its test file fails.
  - Recorded act: the judge's refusal ignored (`juez-del-acto`) → registrar test, 1 fail; the record written under the household unit's folder (`registro-hogar-carpeta`) → registrar test, 5 fail; the record written under the household folder in the phone path (`recorrido-registro-en-hogar`) → phone test, 1 fail; the tag not annotated (`registro-tag-anotado`) and HEAD off the tag (`registro-head`) → 1 fail each; the previous record not put back after a refusal (`registro-reversion`) → 3 fail; a git-era record refused (`registro-git-heredado`) → 2 fail; the data folder created without the private helper (`registro-privado`) → 1 fail; the checkout root read from the script's folder (`registro-cli-raiz`) → 2 fail.
  - Phone path: the judge bypassed in the act (`recorrido-juez-acepta-sin-acto`) → the phone test alone still passes (0 fail); the bypass is caught by the registrar test (`juez-del-acto`, 1 fail). The phone test checks the real path, not the act's refusal.
  - Package engine: the cut after the journal taking the copy from `anterior` only (`corte-tras-diario`) → 3 fail; the copy lookup by phase instead of record (`copia-promovida`) → 2 fail; the lock not taken (`candado`) → 1 fail; the retention protection removed (`retencion`) → 1 fail; the inverse steps (`inversa`) → 1 fail; the recovery refusal removed (`recuperacion`) → 2 fail; the cleanup error sent to the undo (`limpieza-tras-confirmar`) → 1 fail; the copy beside the app not on the private folder (`registro-carpeta-publica`) → 1 fail.
  - Offers and routes: the Volver flag not tied to the record (`oferta-volver-registro`) → 1 fail; the offer of the retired engine shown (`oferta-modo-paquete`) → 1 fail; a pending install reads the saved offer (`oferta-pendiente-decide-registro`) → 2 fail; an «a medias» offer kept after a finished install (`oferta-a-medias-tras-fin`) → 1 fail; a change route accepted by the local app (`rutas-local`) → 1 fail; a change route accepted by the phone gate (`rutas-telefono`) → 1 fail.
  - Screens and contracts: a menu destination changed (`contrato-destinos`) → 1 fail; the retired icon command put back in the Aparatos message (`aparatos-icono`) → 1 fail; the search control drawn in a copy run from source (`cabecera-copia-sin-buscar`) → 1 fail.
- Recorded act tests: `node --test scripts/lib/version-registrar-tag.test.mjs => 11 pass` was run on the code at `1f8b3d6`; see the gate lines below for the final commit.
- End-to-end phone path (`node --test scripts/lib/version-recorrido-telefono.test.mjs => 1 pass`; ten runs in a row passed): built from tracked code only, with a destination tag without the act, the act run from a copy kept outside the checkout, and the phone's own configuration path.
- Fast gate (`node --test` over the `rapidas` tanda) at `fab98ec`: 3989 tests, 3989 pass, 0 fail, exit 0.
- Slow gate (`lentas`) at `fab98ec`: 1610 tests, 1608 pass, 0 fail, 2 skipped, exit 0. The page test that failed on the old base is fixed on main (FINC-115, 7dbc8b4), which this branch now carries.

## note

The package engine's promises are unchanged. Its tests pin the lock, the cut states it leaves at each step, the interrupted install, the retention and the inverse steps. A copy run from source changes version by hand with git: it closes the app, backs up the whole household, keeps a copy of `scripts/` outside the checkout, checks out the approved tag, and records it with that copy's `version-registrar.mjs`. Old code still cannot write a newer ledger (`scripts/lib/guardia-esquema.mjs`).

Not proven by this receipt: the Swift window changes (no Swift compiler on this machine); a live install and go-back on a Mac, which needs its own run and the captain's permission, not yet requested; the scenario registry of the live validation, which sits in the task record and not in this repository; and the rebase onto the current `main`, still to do.
