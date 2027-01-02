# Versiones del producto

V1 del plan de puesta a punto aprobado el 2026-11-18, §5. Las notas son un empaque de
recibos; no acuñan otro recibo por cada versión. Este PR prepara los nombres y las notas.
La primera etiqueta real y la instalación pertenecen a V3; la pantalla Novedades, a V4.

## Preparar notas

Trabaja con la historia completa y los tags actualizados. El comando no usa red ni hace
fetch; si Git no se puede consultar o el clon es superficial, falla cerrado.

```sh
node scripts/version.mjs siguiente
node scripts/version.mjs siguiente parche
node scripts/version.mjs siguiente mayor
node scripts/version.mjs notas
node scripts/version.mjs notas --escribir
node scripts/version.mjs auditar
node scripts/version.mjs auditar --base <commit>
```

Sin tags de producto, propone `v1.0`. Después, el salto predeterminado es minor
(`v1.9` → `v1.10`); `parche` propone `v1.9.1` y `mayor`, `v2.0`. El acceso de la pareja
se publicará como `v2.0` por decisión del capitán; el comando nunca decide ese salto.
Sólo cuentan tags anotados alcanzables desde el commit que se lee, ordenados por sus
componentes numéricos. Los tags de rescate y los de otras ramas no dictan el nombre.

`notas [vX.Y]` muestra el borrador por stdout. `--escribir` crea exclusivamente
`releases/vX.Y.md` y verifica la escritura; se niega a sobrescribir. Un parche en una
rama `release/vX.Y` se prepara pasando explícitamente su nombre `vX.Y.Z`.
`--fecha AAAA-MM-DD` permite fijar la fecha; por defecto usa `hoyLocal`.
`--raiz` permite probar contra un repositorio sintético; no cambia la raíz por defecto.
Las banderas desconocidas o incompletas se rechazan con exit 2.

El tramo sale **sólo de commits**, nunca de cambios sin commit: desde el mayor tag
anotado alcanzable menor que la versión propuesta, hasta el SHA completo de HEAD.
Sin versión previa, incluye todos los recibos. Un hueco entre números es válido.
Un recibo nuevo o modificado se incluye una sola vez; quitar un recibo anterior se niega.
A receipt's `novedad:` goes to «What's new», or with the `arreglo:` prefix to «Fixes» (new notes are written in
English); without that line it goes to «Under the hood», with its link. No other word marks a section: a `novedad:` or
`novedad_es:` that starts with «nuevo:», «new:», «change:», «cambio:», «improvement:» or «mejora:» is refused
(`novedad-class-word`), since the notes would print that word as written. Only receipts 0542 and 0543 keep «improvement:»
and «mejora:», because v1.10 published them (`PUBLICADOS_CON_MEJORA`, a closed list in `scripts/lib/novedad-recibo.mjs`).
Se listan las FC-Entry citadas por los
recibos del tramo; no se infieren decisiones ni se exportan sus cuerpos técnicos.

El texto publicable procede exclusivamente de `novedad:` (contrato en
`receipts/SCHEMA.md`). Nunca se abre `data/comentarios.jsonl`: «Comentar» se retiró
(FC-Entry 052) y su archivo se conserva sin leerse.

## Auditar y revisar

`auditar [vX.Y]` reconstruye las notas desde su tramo y exige igualdad completa:
omitir o duplicar un recibo, alterar el conteo o añadir texto rompe la auditoría.
Comprueba el gate de privacidad antes de informar; el error sólo dice categorías.
Sin notas ni tags de producto dice explícitamente que todavía no hay versiones.
Un tag de producto sin sus notas es alarma.

Until the tag exists, the draft covers its range up to `hasta`, which must be in the history of HEAD. A receipt added or
changed afterwards leaves it out of date: `auditar` says so as a warning, without red, and `auditar vX.Y` is red, because
that version can no longer be tagged at HEAD. **A pull request that adds a receipt does not touch the draft:** regenerated
on the branch, its `hasta` would be a commit the squash leaves out of `main` (`notas-commit-ajeno` after the merge), and
the pull request's `auditar --base` refuses it (`notes-hasta-not-on-base:vX.Y`, below). Before tagging there are two ways:

- Regenerate from `main` in a change that carries only the notes: the new receipts enter this version. On `main`, with no
  commits of your own, remove the draft with `git rm` and write the new one with `--escribir` before the commit: that way
  `hasta` is a commit of `main`. The generated file is not edited by hand.
- Tag the commit that brought the draft, if `auditar vX.Y` is OK in a checkout of that commit: the new receipts go to the
  next version.

Después de etiquetar, compara con el commit del tag: las notas históricas no envejecen
cuando se añaden recibos a `main`. El tag debe ser anotado y descender del SHA del tramo.
`self-audit` usa el mismo auditor; CI ejecuta además `version.mjs auditar`.

**A pull request's lines and notes name commits already on `main`.** `auditar --base <commit>` also requires every
declared line under `releases/lineas/` to name a commit in the history of `<commit>`, the branch a pull request merges
into, and every notes file it judges to take its `hasta` from that history. A line that names a commit the pull request
itself adds is red with `line-commit-not-on-base:<sha7>`; notes written on the pull request's branch are red with
`notes-hasta-not-on-base:vX.Y`. The squash merge replaces those commits, so either would pass on the pull request and
leave `main` red with `linea-commit-ajeno` or `notas-commit-ajeno`. The pull request's `suite` passes its base
(`github.event.pull_request.base.sha`); a push to `main` has none and audits as before. Declare such a line after merge,
in a pull request of its own, as `releases/lineas/<sha12>.md` naming the commit on `main`; regenerate such notes on
`main` as above. Inherited notes (next paragraph) are not judged, with or without a base.

**Inherited notes in a public copy.** A copy (the one with `receipts/registro/INICIO`) is born
with the release notes from before its history: they cite commits outside the history of its HEAD.
The full audit flags them (only the ones the export brought, identical to those in its INICIO commit)
as `nota-de-antes-de-la-copia` instead of judging them. A folder that also keeps the origin's commits
or tags, fetched from the origin's remote, audits them the same way: only a tag in the copy's own
history counts. Asking for one of them by its version (`auditar vX.Y`), one with a tag in the copy's
history, or a note the copy wrote later citing a commit outside its history is still red. The highest
inherited note is the floor: `siguiente` gives the version after it (if the last is v1.4, v1.5) and
its notes cover the copy's receipts from `INICIO`.

The captain reviews the notes in English before authorizing the cut. Only then is the
notes pull request merged, and that merge is what publishes (section «Publishing a version»):
nobody creates or pushes a tag by hand. `scripts/version.mjs` does not tag, publish, install or restart.

**The release page.** `node scripts/version.mjs page vX.Y` prints the notes as the GitHub release shows them,
and `release.yml` publishes exactly that, followed by the install steps and the checksums: without the technical
record and without the receipt links, whose relative paths do not open from a release page. The front matter
stays at the top: every installed finco reads the version there and skips a version whose body lacks it
(`sin-notas`). The command fails when the app would read the page differently from the notes.

## Installing and going back: one engine

The app installs an approved version and goes back to the previous one from its window (Novedades). Both use one
engine: `scripts/lib/actualizar-paquete.mjs`, called by the package's `instalador/ofertas.sh` and `instalador/cambiar.sh`.
An install does not replace the household data. Publishing a release does not install it on anyone's Mac.

- **Install.** Download the `.dmg` of the tag, check it against its published SHA256 and its `.sig` (a signature from a key in `scripts/lib/llaves-firma.json`) before mounting anything, mount it, check version, commit,
  signature and chip; rehearse the new version on a private copy of the ledger (migrations, then its server and «Tu
  registro»), refusing with nothing changed when that fails; copy the running `finco.app` to `.versiones/anterior-nuevo` and take a restore point of the
  ledger. The swap is two renames (the package moves to `.finco-viejo-*`, the new app takes its place). Each rename is
  atomic; the pair is not, so a cut between them leaves the package at its `.finco-viejo-*` name. The copy is promoted
  to `.versiones/anterior` after the swap. The record is written where a cut would matter: before the swap, before the
  ledger is restored, and at the end. The version counts as installed only after the new package opens the household; otherwise the old
  app is put back.
- **Go back.** Go-back uses the copy whose version and commit the record names (`anterior-nuevo` or `anterior`); it
  refuses with `version-paquete-invalido` when neither matches. If the recorded migrations differ from the restore
  point's, or the journal requires an interrupted restore to finish, the window asks twice before restoring the saved
  data. It refuses with `version-punto-incompatible` if the earlier code cannot read the resulting migrations.
  Go-back removes the saved copies only after the final record.
  The window starts go-back only when `finco.app` is in place.
- **Interrupted install or go-back.** The record stays pending (`instalando`, `volviendo` or
  `recuperacion-pendiente`). A new install is refused while a record is pending. When the package is in place, go-back
  still finds its copy under either name. A lock left by an interruption blocks go-back until you confirm its cleanup
  (see `ops/README.md`). There is no automatic recovery.

## Running from source

A copy run from source does not update itself. To change its version by hand, follow «Versions and updates» in the
root `README.md`: back up the household, keep a copy of the act (taken from a revision that carries it) outside the
folder, check out the approved tag with git, then record it with the copy: `node <that copy>/scripts/version-registrar.mjs vX.Y`.
That act never installs code.

## The canary stays in the development folder

In the public copy the daily canary is GitHub Actions (`.github/workflows/canary.yml`, once a day, Node 26,
no secrets; a failure opens the `canary-alarma` issue). GitHub disables scheduled workflows in a public repository
after 60 days without activity, so re-enable them from the Actions tab when that happens.

`self-audit`, el canary diario, no viaja en el dmg: necesita el repositorio de git, las pruebas y los recibos
que el paquete no lleva. Sigue corriendo desde la carpeta de desarrollo (`sh ops/canary.sh instalar` desde
ahí) y **mira sólo el código**: sus chequeos de saldos, cajón, pagos y documentos leen
`data/base_datos/ledger.sqlite` de esa carpeta, que no tiene libro, y dicen «omitido (sin ledger en ruta
default; omitido ≠ verde)». Ningún agente vigila los datos de `~/finco`.

## Publishing a version

Publishing means merging the pull request that adds `releases/vX.Y.md`: `.github/workflows/release.yml` starts when
the `suite` of that commit on `main` finishes, and its run ends green only if the version is published and verified (and its iPhone app uploaded, step 8, when the version has one).
Nobody pushes a tag: the workflow creates it, annotated, right before publishing.

```sh
node scripts/version.mjs proponer     # the number and the complete notes, for the version card
node scripts/version.mjs notas vX.Y --escribir
node scripts/version.mjs auditar vX.Y
```

Write the notes on a branch from `main` with no commits of its own: the pull request's audit refuses notes whose `hasta`
is a commit the pull request adds (`notes-hasta-not-on-base`, see «Auditar y revisar»).

**The number rule** (versions after v1.8; earlier ones keep their rule): a `feat` in the range raises the minor, only
`fix` raises the patch, and a range with no `feat` or `fix` has no version (`sin-feat-ni-fix`). The jump comes from the
commit subject (`type(scope): …`); a `!` does not raise the major. **2.0 is reserved**: `MAYORES_APROBADAS`
(`scripts/lib/version.mjs`) holds `v2.0` (the couple's access, the captain's choice); any other major is red (`version-mayor-reservada`) until the maintainer approves it there.

**The notes account for every feat and fix.** One is covered by (a) a receipt of the range whose `code_sha` is that
commit, (b) a receipt the commit itself adds, or (c) a declared line `releases/lineas/<sha12>.md` with `commit:`,
`novedad:` and `novedad_es:` (the `arreglo:` class must match in both). Each line keeps the rules of a receipt's
`novedad` in both languages (`validarLinea` in `scripts/lib/version.mjs`: one line of at most 240 characters, no
figures, markup or class word), and `auditar` refuses one that does not with
`line-breaks-notes-contract:<sha7>:<reason>`, on its own pull request rather than when `notas` cuts the version. If
one is missing the audit is red with `feat-o-fix-sin-nota:<sha7,…>`. These lines, like receipts, must be on `main` before the notes pull request (they are
read at `hasta`), and each names a commit already on `main`: the pull request's audit refuses one naming a commit the
pull request adds (`line-commit-not-on-base`, see «Auditar y revisar»). The Spanish comes from `novedad_es:` and is written into the notes under `## Notas en español`; it is
no longer typed apart (`NOTAS_ES` does not grow). The release page carries the English notes; the app shows the Spanish.

**The chain of `release.yml`**, each step behind the previous one:

1. `decidir` refuses if the commit is not on `main`, its `suite` run on `main` did not finish green, the tag exists on
   another commit, or the notes fail `auditar`. The audit runs in a checkout of the notes commit, so later merges do not
   turn a repeat red. A push to `main` with no new notes ends green and builds nothing.
2. `armar` builds the Apple silicon dmg on a `macos-` runner, with a build provenance attestation
   (`gh attestation verify`) that names the run's commit (see «Which commit the build provenance names» below).
3. `borrador` creates the release **as a draft** with the dmg, its `.sha256` and the notes page.
   `firma` then stops the run, red, until the draft carries `finco-X.Y-arm64.dmg.sig`: see «Signing a version».
4. `ensayo` installs the previously published dmg on an invented household, offers it the new one from a local
   server (`FC_VERSIONES_FUENTE`), installs it, opens the household, migrates its ledger and goes back to the previous
   one; it opens the household with all three.
5. `recorrido` (from the first version after v1.9, decided by `ops/dev/publicacion/puerta-recorrido.mjs`; earlier
   versions skip it) runs `recorrido-mac.yml`: the candidate's dmg is installed into an empty usage folder and the
   household journey of `recorrido-hogar.test.mjs` runs against that installed app's own server, bundled node, `pdftotext`
   and `tesseract`, with one image-only statement through OCR. A red journey stops the publication; its screenshots and
   pages are the `recorrido-capturas` artifact. The same workflow runs once a day on `main` (it opens or comments on the
   `recorrido-alarma` issue through `recorrido-alarma.yml` when red) and by `workflow_dispatch` on a branch whose file is
   on `main`; those runs also repeat the update and go-back rehearsal (`ensayar.mjs`) that a release runs in `ensayo`, but only while the
   published version carries no signing keys: from then on the candidate (unsigned, built from `main`) must be refused by it and the
   update and go-back are skipped, saying so. The rehearsal adds one step
   a release does not: the candidate is installed again, its server is broken so it does not open, and going back works with it down.
   Outside a release the dmg is built with `empaquetar.sh`, labelled as the next version, and offered over the latest
   published one.
6. `publicar` compares the draft's bytes with what was rehearsed, creates and pushes the annotated tag and publishes.
7. `verificar` reads the public API with the previous version's reader (it must be offered the new one), builds the
   download page and checks the hash and the attestation, pinned to the commit it names.
8. `testflight` (from the first version after the iPhone app, `docs/iphone.md` «TestFlight») starts `testflight.yml` on the tag
   `publicar` created and waits for its run (`ops/dev/testflight/lanzar.sh`): the iPhone app is built, signed and uploaded
   to TestFlight there, because the key lives in an environment that only version tags may use. It needs `publicar` only,
   so a red `testflight` leaves the version published and verified; re-running that job repeats it.

Before publishing a version that changes `CONTRATO.historial` (`docs/iphone.md` «Versions»), check that no number it drops
was replaced less than 90 days ago: TestFlight updates phones by itself and the Mac can go back, so the door keeps accepting
the numbers of builds a phone may still hold (`contrato-app-puerta.test.mjs` fails otherwise). «Volver» to the previous
release stays safe for phones because the app works with that release's door.

What is rehearsed is the dmg that gets published, not a similar one. A version that fails the rehearsal stays a draft and
nobody receives it. If `verificar` fails, the version is already public (published tags and versions are not rewritten):
fix it with a patch.

**Which commit the build provenance names.** The attestation `armar` makes names the commit the release run is filed under
(`GITHUB_SHA`), not the release commit the run checks out and builds. GitHub's signed token carries that commit into the
certificate (`SourceRepositoryDigest`) and the provenance (`resolvedDependencies`), so no step of the workflow can make it
name another. A run the suite starts is filed under main's tip when the suite finished, a later commit than the release
commit when something merged during the suite: v1.9 names `6c65621` for `24ba6f2` and v1.11 names `10025c1` for `1bc0e41`,
while v1.10 names its own. A manual repeat is filed under main's tip when it started. Only a run filed under the release
commit could make the two equal, and the release starts from the green end of the suite on purpose (`juez-flujos.mjs`
refuses a push trigger). The bytes still come from the release commit: `armar` refuses a dmg whose
`finco.app/Contents/Resources/commit` is not the commit it checked out. `verificar` checks the public dmg's attestation with
`--source-digest "$GITHUB_SHA"` and is red unless the release commit is that commit or one of its ancestors
(`scripts/lib/release-provenance.test.mjs` runs that step). Versions before v1.9 have no build provenance in this repository.

**Checking a download against its tag.** With `gh` signed in, in a clone of finco with `main` and the tags fetched:

1. `gh attestation verify finco-X.Y-arm64.dmg --repo DeepFlowCoder/finco --signer-workflow DeepFlowCoder/finco/.github/workflows/release.yml --source-ref refs/heads/main --deny-self-hosted-runners --format json --jq '.[].verificationResult.signature.certificate.sourceRepositoryDigest'`
   proves the file was built by `release.yml` on `main` on a GitHub-hosted runner, and prints the commit its provenance
   names (`D` below). Without a sign-in, save the bundles from
   `https://api.github.com/repos/DeepFlowCoder/finco/attestations/sha256:<the dmg's SHA-256>` one per line
   (`jq -c '.attestations[].bundle'`) and add `--bundle <that file>`.
2. `git merge-base --is-ancestor vX.Y D && echo ok` prints `ok` when the tag's commit is `D` or one of its ancestors.
3. The dmg names the commit it was built from in `finco.app/Contents/Resources/commit`, and the attestation covers those
   bytes. On a Mac, `hdiutil attach -readonly -nobrowse -mountpoint /tmp/finco-dmg finco-X.Y-arm64.dmg`, then
   `cat /tmp/finco-dmg/finco.app/Contents/Resources/commit` must print what `git rev-parse 'vX.Y^{commit}'` prints, and
   `hdiutil detach /tmp/finco-dmg` after. Elsewhere 7-Zip reads it:
   `7zz e -so finco-X.Y-arm64.dmg finco.app/Contents/Resources/commit`.

**Repeating or resuming.** The `suite` of a push to `main` is never cancelled by a later merge, so each notes commit gets
its run. To repeat a publication by hand, run `workflow_dispatch` from `main` with `version=vX.Y`: it replaces an orphan
draft and starts again. A tag already on the notes commit (a run that failed between pushing it and publishing, which the
tag ruleset does not let anyone delete) does not stop it: `publicar` sees the tag is there and only publishes the draft.
A tag on any other commit refuses. When `armar` stops because the registry no longer has a pinned reader bottle
(`bottle-gone`, naming the formula and version), repeating does not help: the way out is a pull request that moves
`ops/dev/lectores-fijados.json` to bottles Homebrew still serves (**Pinned PDF readers** below), then a new notes commit
on `main`. When it stops with `bottle-unreachable`, the registry did not serve the bottle in three attempts some seconds
apart: repeat the run.

**Signing a version.** Each release is signed on the maintainer's own Mac, never by GitHub: the key lives in the Secure Enclave and
signs with Touch ID. After `borrador`, the `firma` job fails and says so; the maintainer, in a checkout of the release commit, runs
`node ops/dev/firma/firmar-version.mjs vX.Y`. It downloads the draft's dmg, checks its hash and build attestation, mounts it read-only
and requires its code to be the checkout's (`Resources/commit` is HEAD, `Resources/version` names `vX.Y`, the code manifest holds, and
every manifest file equals the same path in `git archive HEAD` over the files `instalador-lista.mjs` lists, and so do the launchers and programs copied from `instalador/` outside the code folder; the first differing path refuses. The compiled Swift window and `vision-ocr`, Node and the Homebrew tools stay uncompared: the build attestation stands for them),
signs, checks the
signature with the same code the app runs, attaches it to the draft and re-runs the failed jobs of the release run that made the
draft (the same bytes carry on: rehearsal, publication, public check). It finds that run by its title, `release <notes commit>`
(`release vX.Y` on a manual repeat), because a run the suite starts is filed under main's tip when the suite finished, a later
commit when something merged meanwhile. When it re-runs nothing (no such run, the run still going or not failed) it exits 1 and
says why, with the signature already on the draft. `--recuperacion` signs with the recovery key read from standard input, and only
a release whose `scripts/lib/llaves-firma.json` differs from the previous release tag's (the app applies the same rule to the package it
installs, comparing with its own copy: `version-recuperacion-sin-rotacion`). The app trusts only the public keys in that file, minus
the ids in its optional `revocadas` list (`ceremonia.mjs revocar <id>`; a signature by one refuses with `version-firma-revocada`; copies
that predate the list ignore the field). The release flow refuses a commit that does not carry both unrevoked keys. **Replacing a revoked key:** `ceremonia.mjs revocar <id>`, move the old Secure Enclave handle out of `finco-firma` if it was that key, run `ceremonia.mjs enclave` or `recuperacion` for the new one, and merge the file; the release that ships the replacement of the recovery key is signed by the Secure Enclave key (the signer refuses a revoked key), and the one that ships the replacement of the Secure Enclave key is signed by the recovery key.
**Key ceremony (once, the maintainer's):** `node ops/dev/firma/ceremonia.mjs enclave`, then `recuperacion` (its private half
appears only on the terminal's alternate screen: copy it to the password manager and press Enter, which erases it from the screen and the scrollback), then `comprobar`; commit the changed key file in a pull request.
`ops/dev/firma/prueba-enclave.sh` proves on a Mac that an ad hoc signed helper can use a Secure Enclave key. **Transition:** the
first version that carries the keys is installed by older copies the old way (hash only); every later one needs the signature.
To repeat a publication with `workflow_dispatch` replaces the draft, and with it the signature: sign again.

**Apple silicon only.** There is no dmg for Intel and the download page says so. The window and the installer do not change.

**Pinned Node.** The Node the package carries comes from `ops/dev/node-fijado.json` (version and hash per chip), not
from whatever nodejs.org publishes that day. To raise it, `node ops/dev/descargar-node.mjs --proponer 26.x.y` prints the
JSON to review against the signed `SHASUMS256.txt`, and the file is edited in a pull request.

**Pinned PDF readers.** The readers the package carries (poppler's `pdftotext`, `pdftohtml`, `pdfinfo` and `pdftoppm`, `tesseract`
with its language data, and every Homebrew library they load) are pinned in `ops/dev/lectores-fijados.json`: per chip,
each formula's version, its Homebrew bottle (image, tag and SHA-256) and the SHA-256 of each file `empaquetar.sh` copies,
hashed as the bottle holds it. `armar` installs nothing with `brew install`: packaging fetches exactly those bottles from
Homebrew's package registry by their digest, refuses one whose bytes differ, unpacks them into a scratch prefix and copies
the readers from there (`ops/dev/botellas.mjs`). It then compares what it copied with the pin and stops, naming each
difference, so `armar` builds no dmg from a reader nobody reviewed. While the pin is empty, or with
`--proponer-lectores`, it pours the bottles Homebrew offers that day instead: the build then fails and leaves the pin that
would match as the `lectores-fijados-propuesta` artifact, and on a Mac `bash ops/dev/empaquetar.sh --proponer-lectores`
rewrites the file in place. Either way the new readers enter in a pull request. The draft's notes name the pinned reader versions (`node ops/dev/pin-readers.mjs notes`), and
`juez-flujos.mjs` keeps that line in `release.yml`.

**Pinned actions.** Every `uses:` in `.github/workflows/` goes by full commit SHA with its version in a comment;
`scripts/lib/pinned-actions.test.mjs` requires it. The repository settings (`v*` tag rules, immutable releases,
requiring pinned actions) do not live in this file.

`etiquetar.mjs` no longer creates tags (only `verificar`); the `verde-de-main` job of the `suite` still leaves red a tag
pushed by hand on a commit without a green `suite` on `main`. Publishing installs nothing on any Mac: installing is
finco's window (Novedades).
