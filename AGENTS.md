# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

- Add durable project-specific notes here as they are discovered through real work.
- **Formato:** una regla por lección, el porqué en una línea, la evidencia como puntero. La narrativa
  de medición vive en el recibo. No repitas lo que el código ya muestra; apuntá al archivo o comando autoritativo.
- **Punteros «archivo privado»:** este repositorio nació sin la historia del repo de origen, que quedó
  archivado y privado. Un puntero a un recibo («recibo NNNN (archivo privado)»), a una `SPEC-…`, a una
  `FC-Entry` anterior a la primera de `decisions.md` o a un `docs/` que no está aquí cita ese archivo
  privado: la regla se sostiene sola, y su porqué está en una línea al lado.
- **Lo medido sobre datos reales no se versiona.** Una medición sobre los estados de cuenta, el libro o
  la configuración reales de quien usa finco se anota en su Mac, en una carpeta que git ignora
  (`data/`, `config/`, `output/` o una propia añadida a `.gitignore`), **jamás** en un archivo
  rastreado, un recibo, un PR, un issue ni un mensaje de commit. Un recibo o un PR dice qué se midió y con
  qué fixture sintética; la cifra real se queda en la Mac. El detector (`scripts/privacy-gate.mjs`) y el
  pre-push (`.githooks/pre-push`, abajo) son el piso mecánico, no el criterio.

## Limits from the Vision, and the test commands

- **Vision limit, data:** "Tests and CI run on invented households; an agent never opens the ledger, the data folder or a real statement on its own." ([STRATEGY.md](STRATEGY.md#vision))
- **Vision limit, approval:** "Before code, the maintainer approves separately only what is costly to get wrong: a new or changed judge, a data exit or a privacy rule, a change to the shape of the ledger, or anything that cannot be undone." ([STRATEGY.md](STRATEGY.md#vision))
- **Test batches:** the fast batch is `node --test $(node scripts/tandas.mjs rapidas)` and the slow one is `node --test $(node scripts/tandas.mjs lentas)`; the CI section below says what each gates.

## Areas: rules by topic (detail in docs/agentes/)

Each area keeps its rules and their reasons in its file. Open the file before you change that area.

- [`docs/agentes/tablero-y-pagos.md`](docs/agentes/tablero-y-pagos.md): open it for the board, payments and debt order, budget, goals and the cut-off calendar.
- [`docs/agentes/app-local.md`](docs/agentes/app-local.md): open it for the local app and its screens, the household registry, the installer, versions and what the CFO may do.
- [`docs/agentes/categorizacion.md`](docs/agentes/categorizacion.md): open it for categories, category rules, groups, labels and the beancount export.
- [`docs/agentes/ingesta-y-estados.md`](docs/agentes/ingesta-y-estados.md): open it for loading statements and documents, account coverage and the advisor's envelope.
- [`docs/agentes/lectores-pdf.md`](docs/agentes/lectores-pdf.md): open it for a bank statement reader, OCR, table detection and the manual correction lane.

## El número de recibo se ACUÑA, no se teclea
**Nunca elijas `NNNN` mirando el último archivo de `main`: corré `node scripts/recibo.mjs nuevo
<slug>`** (deriva el número, crea el stub y escribe el marcador `receipts/registro/NNNN` en un
acto; `siguiente`/`auditar` completan el CLI). Por qué: git no atrapa el choque — `0104-a.md` y
`0104-b.md` fusionan limpio, exit 0. El marcador se llama `NNNN` y nada más, con el slug adentro;
un hueco en la secuencia no es rotura. **`receipts/` nació vacío**: `receipts/registro/INICIO` guarda el último
número del registro de origen y el primero de aquí es el siguiente (`recibo.mjs siguiente`); sin ese marcador
numeraría desde 0001 y chocaría con las citas «recibo NNNN» de estas reglas. → recibo 0105 (archivo privado),
recibo 0159 (archivo privado). La lógica pura vive en `scripts/lib/registro-recibos.mjs`; el armado impuro
una sola vez en `scripts/lib/registro-disco.mjs`.
## «Hoy» es el del calendario LOCAL: `hoyLocal` y nada más
Toda fecha del calendario del capitán («hoy», «este mes», el día de un acto) sale de
`scripts/lib/fecha-local.mjs` (`hoyLocal`/`mesLocal`); una hora que se le MUESTRA, de `horaLocal`.
Por qué: `toISOString().slice(0, 10)` es UTC y de 18:00 a medianoche en la CDMX dice mañana. Las
MARCAS de tiempo internas (`ingerido_en`, registros, sesiones guardadas) siguen en UTC con su `Z`.
`fecha-local.test.mjs` niega sacar el día del reloj fuera de la lib; una prueba de noche usa
`TZ=America/Mexico_City` + `node --import tests/herramientas/reloj-fijo.mjs` (`FC_RELOJ_FIJO`).
→ recibo 0309 (archivo privado).
## Toda vista que rinda cifras DECLARA su cobertura
Las vistas generadas pegan la MISMA tira de `scripts/lib/cobertura-declarada.mjs`. **Sin mapa no se
devuelve cadena vacía: se devuelve la declaración de CEGUERA** (`ciego` ≠ `vacia`). HUECO ≠ CERO y
se dibuja (glifo dentro de la celda). 100% sólo cuando `cargados === exigibles`. →
recibo 0118 (archivo privado).
## Banderas de CLI: lista blanca obligatoria
Todo CLI declara `const BANDERAS = new Set([...])` y RECHAZA lo desconocido (exit 2, mensaje que
nombra la bandera y lista las válidas, vía `mensajeBanderaDesconocida` / `parseArgsCLI`). Por qué:
un parser que se traga `--bd` cae al default y sale exit 0 mintiendo. **No confíes en grepear
"argumento no reconocido": hay que LEER el parser.** → recibo 0099 (archivo privado).
## Mostrarle un valor al capitán: `/dev/tty` y nada más
`scripts/lib/pantalla.mjs` (`escribirEnPantalla`) es la ÚNICA salida legal de un valor del modelo
(abre `/dev/tty` DIRECTO); `textoDeValor` la única que lo convierte en texto. Sin terminal se NIEGA
(exit 3, cero bytes). → recibo 0108 (archivo privado) §3.
## A PDF reader starts through `runReader` and nothing else
`scripts/lib/bounded-reader.mjs` starts every `pdftotext`, `pdfinfo`, `pdftoppm`, `tesseract` and Vision call, with
a `READER_LIMITS` kind: a deadline that ends in SIGKILL, an output cap a caller can only lower, and a watcher that
kills the reader once its Node is gone. Why: one PDF that never finishes held a load, the coverage map or the
self-audit forever, and the app's deadline killed only Node. `reader-call-sites.test.mjs` stops each call site and
rejects a direct start. → receipt 0546.
## Administrar curas de parser y falsar el leak-safe
Toda cura de parser/aserción se ADMINISTRA (retiro + re-ingesta medida) en el MISMO recibo; la medida sobre estados reales se anota sólo en la Mac de quien la hace (regla de arriba) y el recibo cita la fixture sintética. **Antes
de un sabotaje en disco, `git add` los archivos nuevos Y modificados** (el ritual `git checkout --`
restaura desde el ÍNDICE); para un baseline, extraé la otra revisión FUERA del árbol (`git archive
<ref> | tar -x`), no `git checkout <ref> -- .`. `grep` puede declarar binario un fuente (`grep -a`).
Falsador leak-safe antes de confiar en la salida. **Un falsador no escribe a mano un conteo ni un
número de hueco**: el total sale de `CAMPOS` y el hueco de su identidad en `listar --json` (un campo
nuevo dejó rojo para siempre a un falsador viejo, recibo 0293). Tampoco un ANTES fijo (se recalcula con
`merge-base`), un número de menú (lo dice el menú que la terminal imprime) ni un texto que otra
fuente dicta (se deriva de ella). → canon FC-Entry 034; recibo 0293 (archivo privado), recibo 0302 (archivo privado).
## El CI: el verde deja de ser la palabra de un agente
`.github/workflows/suite.yml` corre en PR, `main` y tags `v*`. **En DOS jobs desde el
recibo 0273** (`rapidas` puras · `lentas` procesos hijos e HTTP, tope 15 min), cada uno con la LISTA
EXPLÍCITA de `node scripts/tandas.mjs rapidas|lentas` — la partición vive UNA vez en
`scripts/lib/tandas.mjs` y `tandas.test.mjs` fija que su unión es TODA la suite; no pongas un glob
propio en el workflow. **Una marca `// tanda: rapida` (primeras 30 líneas) gana sobre la
expresión**: sólo con una medida por archivo < 1 s en Linux (recibo 0464); ahí vive
`tope-lineas.test.mjs`, para que el PR atrape lo que antes sólo atrapaba main. **Un tag `v*` sólo sale
de un commit con la `suite` de main verde**: `release.yml` checks it (`etiquetar.mjs verificar`) and
the `verde-de-main` job repeats it on the tag; nobody creates or pushes a tag by hand. SIN filtro de `paths:` (un check filtrado no corre y se lee como verde). Node
major FIJO (`26`, jamás `latest`). NO hay `package.json` en la raíz (cero dependencias npm al correr). The ONLY exception is
`.github/tipos/` (FIC-173): `typescript` and `@types/node` pinned with integrity hashes, used only by the "tipos (tsc,
sólo CI)" step of `rapidas`; it is not installed on the Mac and does not enter `finco.dmg`. tsc only judges files that open with
`// @ts-check`: the list is `VERIFICADOS` in `tipos-verificados.test.mjs`, with no directive that turns it off. El runner NUNCA ve
datos reales (data/ gitignored, fixtures sintéticas). The privacy gate runs on the PR and on every push to `main`, commit by commit. **Un recibo cita la corrida por COMMIT, jamás por su ID** (11 dígitos = forma de
`account`, el gate lo bloquea). **Una migración nueva se numera con
`node scripts/migracion.mjs siguiente`** (`migraciones.test.mjs` niega dos con el mismo `NNNN`). →
recibo 0124 (archivo privado), recibo 0273 (archivo privado). Notas generadas: `releases/README.md` (0373).
## A release publishes itself from the merge of its notes, and nobody pushes a tag
`release.yml` starts after the `suite` of a `main` commit that adds a version's notes file under `releases/` and ends green only when the version is
published and verified (gate, draft, rehearsal on an invented household, from the version after v1.9 the household journey on the installed dmg, publish, live check): see `releases/README.md` «Publishing a
version». Why: a hand-pushed tag skipped every check. Five rules ride with it: every `uses:` is pinned by full commit SHA (a tag
can move; `pinned-actions.test.mjs` judges all workflows); the bundled Node is pinned by version and hash in
`ops/dev/node-fijado.json` (change it only with `descargar-node.mjs --proponer`); the PDF readers by formula version, Homebrew
bottle and file hash in `ops/dev/lectores-fijados.json`, and packaging pours exactly those bottles, fetched by digest
(change it only with `empaquetar.sh --proponer-lectores` or a failed build's proposal); the number is derived (`feat` → minor, only `fix`
→ patch, 2.0 reserved in `MAYORES_APROBADAS`); every `feat`/`fix` in a range is covered by a receipt or a `releases/lineas/<sha12>.md`
line, each with its `novedad_es`, or the audit is red. `node scripts/version.mjs proponer` prints the number and notes. Releases are
Apple silicon only. A tag already on the notes commit does not block a repeat (the ruleset forbids deleting it: `publicar` resumes). Repository settings (tag rules, immutable releases) are not in this repo's files.
## El canary diario: se INSTALA, no se instala solo
El plist trackeado no carga en launchd por existir: `sh ops/canary.sh instalar` es acción del
capitán. **El guard contra el silencio vive en `self-audit`** (`canary cargado en launchd`;
`lib/canary-cargado.mjs`); el wrapper vivo es `scripts/self-audit-cron.sh` (lo invoca el plist). →
`ops/canary.sh`, `ops/README.md`. **`self-audit --no-reexec` is the CI gate**: the `green` cites `command => result` INSIDE one pair of backticks («`cmd` => …» sale INVALID);
los viejos en prosa o con la flecha fuera viven en las listas CERRADAS de `recibos-heredados.mjs`, que sólo se achican (0386, 0482).
## The public copy's daily canary runs on GitHub Actions
`.github/workflows/canary.yml` runs `node scripts/self-audit.mjs` (full, with re-execution) on `main` once a day
(cron in the file) and on `workflow_dispatch`, with Node pinned to 26 and no secrets (only the run's `GITHUB_TOKEN`,
with `issues: write`). A failed audit fails the run and opens or comments on the `canary-alarma` issue. Without a
development folder (no `receipts/` history) `self-audit` no longer asks for a launchd job: it requires this flow
(`veredictoFlujoCanary` in `scripts/lib/canary-cargado.mjs`), including every system package `suite.yml` installs:
the `green` commands it re-runs are suite tests, and the runner image has no poppler. `ops/canary.sh` is unchanged and still serves the
development folder. GitHub disables scheduled workflows in a public repository after 60 days without activity:
re-enable them from the Actions tab, then dispatch a run to confirm.

**Deleting a test that a `green` cites** requires listing it in `lib/pruebas-retiradas.mjs` in the same PR (recibo 0484 (archivo privado)): without the entry, the daily canary run raises ALARMA, and no PR check catches it.
## Inverting a control is falsified in the same commit

Every inversion of a control gets its falsifier in the same commit. → recibo 0122 (archivo privado).

## El LIBRO se abre dentro del árbol que corre el código (§4)
`openLedger` RECHAZA un libro fuera del árbol del código o del temporal (`confinamiento.mjs`). La
raíz sale de `import.meta.url`, jamás de bandera/cwd/env. NO hay escotilla. **Un chokepoint deja de
serlo en cuanto alguien abre SQLite directo** (test de sintaxis: todo `new DatabaseSync(` sin
`exigirLibroDelArbol(` es rojo). Cierra el accidente, NO al malicioso. → recibo 0157 (archivo privado).
Under `node --test` (`NODE_TEST_CONTEXT`) the tree is NOT a root, only the system temp folder: a test that forgets to isolate fails; give it a temp household (`tests/herramientas/hogar-de-prueba.mjs`). → receipt 0510.
## Todo camino de LECTURA del ledger abre con `abrirLedgerLectura`, JAMÁS `openLedger`
Lectura: `abrirLedgerLectura` (readOnly, no crea ni migra; ausente ⇒ `ledger-ausente`). → recibo 0259 (archivo privado).
Escritura: `openLedger` + `exigirEscrituraSegura` + `migrate`; `guardia-esquema.mjs` niega el libro del futuro.
Going back a code version does not lower the schema: going back to an earlier version is only the captain's act, in the app (the package engine).
Catalog in `restauracion-disco.mjs` (no access sessions or history); journal and recovery in `releases/README.md`. Keep restore points and locks so code and schema recover together. → recibos 0376 y 0380.
## The advisor's boundary is already DECIDED: aggregates cross (§frontera, §horizontes)
`§frontera-R0` is PERMANENT («watches privacy and security»); what was NARROWED was not lifted
(`§frontera-R6`). The only exit of the ledger toward a model is the ENVELOPE (plus the text the person
types in a question, which leaves as written); widening the envelope is its own decision with its own GO.
→ `SPEC-finanzas§frontera`, `§horizontes`; receipt 0161 (private archive).
## Material superado
`docs/superado/` guarda lo que dejó de mandar y NO se borra; nada entra sin decir qué lo reemplazó y sin
un puntero `<nombre>.MOVIDO.md` donde estaba (→ `docs/superado/README.md`). **`ops/` es sólo lo que corre el capitán**; lo de desarrollador va en `ops/dev/` (recibo 0321).
## La identidad de una entidad es su etiqueta, y el cotejo NO distingue mayúsculas
`normalizarEtiqueta` (NFC + trim + colapso de espacios + minúsculas) es LA clave de identidad (NO
pliega acentos). Una fusión por identidad JAMÁS adivina un valor (dos que declaran el mismo campo
con valores distintos NO se fusionan: `conflictos`/`evento-duplicado`). →
`docs/identidad-entidad.md`; `identidad-entidad.test.mjs`.
## El canon (`decisions.md`): un GO se acuña en el PR que lo aplica, UNA entry por GO
Desde FC-037 (antes, por tandas); un GO en una spec con «Canon: pendiente» es deuda hasta que su entry
exista. **`decisions.md` de aquí nació con una sola entry** que apunta al canon archivado; las siguientes se
anexan debajo (`decisiones-anexo.test.mjs` niega editar o borrar una). → recibo 0279 (archivo privado).
## Ningún archivo de código pasa de 1000 líneas, y la lista de excepciones SÓLO se achica
`scripts/lib/tope-lineas.mjs` (`EXCEPCIONES`, techo por archivo) + `tope-lineas.test.mjs`: un `.mjs`/`.js`/`.sh`
nuevo o que crece sobre 1000 líneas es rojo; una excepción que baja de 1000 sale de la lista. Partí, no agregues
entradas. El despacho de la app local se parte por pantalla: `app-local/app.mjs` enruta y cada `rutas/X.mjs`
exporta su `RUTEO_X`; una pantalla nueva es una tabla nueva en su archivo. → recibo 0435 (archivo privado).
`scripts/lib/ledger.mjs` keeps the ledger's doors and re-exports the topic modules of `scripts/lib/ledger/`: callers
import from `ledger.mjs`, and a new routine goes into its topic module and that re-export. `scripts/ingesta-pdf.mjs`
runs its steps from `scripts/lib/ingesta-pdf/`; a source-text test reads a step through
`tests/herramientas/fuente-ingesta-pdf.mjs`, and one that says something happens once or never reads the whole family.
## Las FRONTERAS entre capas viven en `scripts/lib/fronteras.mjs`, y la lista de lo que sube sólo se achica
Entrada → pantalla → acciones → dominio (SPEC-app-local§2): un import sólo baja; sin ciclos, sin paquetes npm,
producción no importa pruebas y una carpeta nueva bajo `scripts/lib` entra al mapa (R1–R7). `fronteras.test.mjs` lo
juzga sobre `git ls-files`; los imports que hoy suben están congelados en `SUBEN` con su motivo y una entrada vencida
es rojo. No muevas un módulo para callarla: arreglá el import y quitá su línea. → recibo 0481 (archivo privado).
## This is the public home: what leaves is judged BEFORE it leaves, and publishing cannot be undone
Every commit, PR, comment and CI log of this repository is public from the moment it exists. The initial copy
left a private repository through an allowlist; what is written here passes through no exporter.
**`.githooks/pre-push`** REFUSES a push to a `finco` repository when a commit it adds does not descend from finco's
public root (the roots of the default branch the repository serves, read at push time and never typed: a recreated
repository may start from another root; a tip this clone has not fetched is refused until `git fetch`), when the
privacy detector or the private marker list (`~/.config/finco/marcadores-publicos.txt`, outside every repository)
flags its files or commit messages, or when the author or committer of a commit to the publishing account's
repository is not that account with its GitHub noreply email; without the list it refuses (blind is not green). A
tracking ref only excuses commits when it descends from the public root. **Turn it on from the main checkout with an
ABSOLUTE path**, `git config core.hooksPath "$(git rev-parse --show-toplevel)/.githooks"`: every worktree shares
that setting and a relative `.githooks` resolves in each worktree's own tree, so a branch without the hook runs no
guard at all. A destination that is not a `finco` repository passes untouched, except in a clone whose `origin` is
one (a local gate with an opaque path is judged by the origin); an annotated tag is judged like a commit, and in
someone else's fork the identity rule and the mandatory list do not apply. The **`pr-texto`** check reads each PR's
title and body as DATA (`scripts/texto-pr.mjs`, with `pull_request` and no secrets): it only runs the detector,
because the private list is not on the runner. The recognizer also flags what identifies a person or a machine (`finance-recognizers.mjs`: e-mail addresses,
home-folder paths, `*.ts.net` names), each judged against a CLOSED list of invented values and the noreply
hosts; the only exemptions by pattern are the reserved TLDs, the `@2x.png` image suffix and every account
under `users.noreply.github.com`, and a new legitimate string joins a list on purpose. Fixtures use only
invented data.
**The server judges too, so nothing depends on a hook**: the `privacidad` job runs `scripts/juzgar-commits.mjs` over
every commit a pull request or a push to `main` adds, one by one (a value added and later removed stays in public
history), with the pre-push's own reading (`scripts/lib/leer-commits.mjs`) and no marker list. A binary file outside the closed
list in `scripts/lib/binarios-permitidos.mjs` is refused unread, a git failure refuses naming the commit, and `self-audit`
flags a clone whose `core.hooksPath` is unset, relative or holds no pre-push hook.
Who signed is judged there too, for the account that publishes: author and committer on a pull request from this repository,
the committer alone on `main` (GitHub's own committer is accepted), never on a fork; the private marker list stays local.
The rule on `main` requires the check named `gate de privacidad (forward-only)`
(the `name:` of the `privacidad` job): renaming the job changes the rule.
Fixing a commit that already left does not remove it from public
history: that is why the pre-push comes first. See `SECURITY.md` and `CONTRIBUTING.md`.
## Actions are pinned by commit SHA, with the version in a comment
Every `uses:` in `.github/workflows` reads `owner/repo@<full SHA> # vX.Y.Z`: a tag can be moved to other code
after review, a SHA cannot. `scripts/lib/pinned-actions.test.mjs` denies any other form, and the repository's
SHA-pinning setting makes GitHub refuse it too. To update a pin, take the SHA of the new release tag and change
the comment with it. Tags `v*` and the default branch are guarded by rulesets (no update, no deletion, no force
push): see the repository's settings, not this file, for their current state.
## Household modes: folders 0700, files 0600, from `permisos-hogar.mjs`
Anything that creates household data (`data/`, `config/`, `output/`, `hogares/<id>/`) goes through
`scripts/lib/permisos-hogar.mjs`, never a bare `mkdirSync`/`writeFileSync`: the umask only removes bits and an
existing file keeps its mode, so the helper also `chmod`s. `openLedger` reserves the ledger at 0600 before sqlite
touches it; the app tightens wider modes at start (`apretarAlArrancar`) and `self-audit` reports them.
Temporary copies of household data are `mkdtemp` folders (0700) removed in `finally`. «Tu registro» shows the
FileVault state (`disco-cifrado.mjs`, `fdesetup status`) and never blocks. → `permisos-hogar.test.mjs`.
## Maintaining this file
Sólo conocimiento útil a casi toda sesión futura; apuntá al archivo/comando autoritativo, podá antes de
agregar, y preservá esta barra de concisión.
