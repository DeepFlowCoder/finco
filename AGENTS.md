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

## Áreas: reglas por tema (detalle en docs/agentes/)

Cada área lleva su detalle en `docs/agentes/`. Para una regla de un área, abrí ese archivo; el título de cada sección es el índice.

### Tablero y pagos

Detalle: docs/agentes/tablero-y-pagos.md (20 secciones).

- Tablero (SPEC-tablero)
- La compuerta de confianza tiene TRES estados, no dos
- Pagos y deuda (`SPEC-tablero§14`)
- La puerta PERMANENTE del teléfono (`SPEC-tablero§14-J`)
- El DÍA DE PAGO de préstamo y gasto fijo (D4 de `SPEC-tablero§14-H`, E6 del asesor)
- El PRESUPUESTO del hogar (PR-1 del plan de salida de deudas)
- El MODO AHORRO en el `ModeloPagos` (PR-2)
- El atajo del PRESUPUESTO (`ops/presupuesto.sh`)
- El seguimiento INTRA-MES: actividad PROVISIONAL
- El «Tablero del hogar» (`/tablero` de la app local + compacto en el teléfono)
- «Ya lo pagué» (`SPEC-finanzas§pago-hecho`, recibo 0275)
- Lo que vence en CADA corte: `calendario-pagos --cortes`
- Lado del ingreso: entidad `ingreso` + `prestacion` (SPEC-PL fase E)
- La proyección de caja LEE el registro (SPEC-PL fase C)
- Abono para saldar TODA la deuda (`abono-deuda`, §P9)
- El dial de REPARTOS en `abono-deuda --repartos` (§P10)
- Un gasto fijo dice QUÉ LE PASA AL DINERO (`clase_flujo`)
- Formulario: gastos fijos, compromisos, y la lista que impide olvidar
- Las METAS: `set-meta` es la ÚNICA puerta (`SPEC-finanzas§horizontes-H2`, recibo 0286)
- El orden de payoff: avalancha sobre TODO + la deuda MARCADA va primero

### App local y registro

Detalle: docs/agentes/app-local.md (23 secciones).

- La APP LOCAL del capitán (`SPEC-app-local`)
- El plan de huecos: pegable y con la fuente honesta
- «Confirmar un dato» es un PASO de Tu registro (ex «Los Huecos», D-8 recibo 0319; FIC-100)
- EL ICONO DEL ESCRITORIO: `ops/instalar-icono.sh` («finco»; «Los Huecos» ya no se construye, 0319)
- Formulario de ingreso: la superficie de ENTRADA de §N1
- Quitar una entidad del modelo: una BAJA en el store, no un `DELETE`
- El JUICIO de un `set-*` es PURO: `juzgarSet` (Altas PR 1, recibo 0310)
- La FICHA es el acto `registro` (`acciones/registro.mjs`): `set-*` SIN fuente + un `marcar` por papel
- «Salud de tus datos» NO es una pantalla: sus bloques viven donde se actúa (FIC-48, recibo 0462)
- Una sola PUESTA A PUNTO: «Tu registro» dice dos cifras y el tablero y la pantalla las comparten
- Una re-proyección NO vacía un valor declarado
- Un dato entre dos fuentes se RESUELVE (I5 préstamo, recibo 0400; I6 tarjeta y cuenta, recibo 0401)
- Los registros locales sobreviven al modelo
- The window offers the update next to the version (FINC-28)
- La app dice si corre código SIN VERSIÓN, y el icono sólo sale de una carpeta de uso (FIC-38)
- «Aparatos» y la identidad instalable (FIC-38, recibo 0450)
- Lo que se RENDERIZA habla claro: la lista cerrada vive en `lenguaje-claro.mjs` (FIC-38)
- El CFO hace SOLO dos actos reversibles, y cada uno se deshace (FIC-91)
- El INSTALADOR `finco.dmg`: el paquete no se escribe, y lo que entra es una LISTA BLANCA (FIC-149)
- Versiones desde el paquete: se consulta SÓLO al presionar, y `data/` no se toca (FIC-149)
- «Lo que corre solo»: avisos, CFO and junta turn on and off from «Tu registro», and nothing turns on by itself
- The household is ONE unit: `hogares/<id>/` behind a pointer, and what stays with the installation
- «Tus datos»: exportar e importar viven en la VENTANA, jamás en una ruta HTTP (SCR-849)
- «Por decidir»: the open matters as cards above the Tablero (FC-Entry 096)

### Categorización, grupos y ledger

Detalle: docs/agentes/categorizacion.md (8 secciones).

- Categorización v4: el LADO es un contrato, lo del hogar vive LOCAL
- La vivienda es un TOTAL por mes, no una lista de importes
- La SESIÓN DE GRUPOS (P2)
- Las ETIQUETAS: beneficiario y atribución manuales, ORTOGONALES a la categoría (recibo 0346)
- La MEMORIA de lo ya confirmado: `memoria-categoria.mjs`
- La BODA: una categoría de override que NO se suma con su tabla
- Una regla puede GANAR y no ALCANZAR: el guard de ambigüedad
- El PUENTE a beancount: Fava es la SUPERFICIE, jamás el modelo

### Ingesta de estados y documentos

Detalle: docs/agentes/ingesta-y-estados.md (12 secciones).

- El ASESOR por Claude Desktop: el único transmisor del sobre
- La ingesta de DOCUMENTOS (`SPEC-finanzas§documentos`)
- La cobertura por cuenta como PÁGINA: `cargar.mjs pagina`
- El exigible es POR CUENTA: corte + 2 días
- El FILL RATE es un INSTRUMENTO, no una compuerta
- La vista de DESCARGAS
- Cargar estados: el plan es de LECTURA, el que ingiere es `ops/cargar.sh`
- Una carpeta por CUENTA
- La ingesta aporta el saldo de la tarjeta (observación, no sello)
- La institución de una tarjeta nace en el modelo
- Una rota de LECTURA se nombra, y el anterior se encadena AL INGERIR (R3)
- El CAT (`tarjeta.cat` + `tarjeta.cat_supuesto`, §CAT)

### Lectores de PDF y OCR

Detalle: docs/agentes/lectores-pdf.md (36 secciones).

- `santander-débito`: el importe que el OCR PARTIÓ se RECOMPONE (§SD1)
- LAS FILAS NO SON DE ALTO UNIFORME
- El refuerzo Vision llega a `santander-débito`: dpi DEFAULT y SÓLO bajo rechazo
- Dos lectores para la fila sospechosa, y el carril para corregirla (§DL)
- La fila PERDIDA entera vuelve: DOS MITADES, nunca una invención (§DL-R)
- El carril MANUAL: CINCO causas cerradas, el mismo juez (§MANUAL)
- Carril OCR (los PDFs de IMAGEN)
- Un glifo confundido NO se adivina: se relee bajo el alcance que lo acusó
- El MOTOR de lectura es un parámetro: Vision detrás de la MISMA puerta
- Una página, VARIAS lecturas de OCR: la combinación es una PARTICIÓN
- El FILETE no era tinta: era una CAPA VECTORIAL (§H1)
- El lector de fila de HSBC: la columna de MONTO es ASIMÉTRICA
- HSBC: los DOS bloques, y por qué §B10 no puede tipificarlo
- HSBC: la compra NUEVA a meses que el pie cuenta y la tabla C no imprime (C3)
- HSBC: el rótulo de CIERRE partido del bloque se une a su `=`+importe (C4)
- Las TRES palancas de OCR local: MEDIDAS. Ninguna abre, y una ya estaba hecha
- HSBC: qué falta exactamente (enmendado por 0142)
- Subir el DPI puede EMPEORAR: `_cuentas/santander` a 450
- El mes SIN movimientos de una cuenta: el documento lo DECLARA dos veces (§SD2)
- La llave del dedup difuso se DESFASA en días, y el traslape es una BANDA (§B2-DESFASE)
- El LECTOR de `santander-débito`: la columna es el signo (§A2)
- DÓNDE ESTÁ LA TABLA se INFIERE de la página, no se busca por un literal (§B11-EST)
- LA TABLA QUE EL BANCO DIBUJA: la capa vectorial NO pasa por el OCR (§B11-GEO)
- Las TARJETAS de crédito Santander: el juez es el PIE de su propio detalle (§B11)
- `santander-crédito`: una fila con la FECHA dañada sale OMITIDA, no desaparece
- `santander-crédito`: la DIRECCIÓN la imprime el banco en la celda de signo (§B11-SIGNO)
- El PIE del detalle y el RESUMEN del periodo son DOS bloques (§B10 · §D1)
- El lado del ACTIVO: cuenta de débito (§A2)
- Perfil HSBC: el bloque SÍ, el lector de filas NO (§H1)
- Perfil BBVA (§D1)
- E1/E2 de un emisor de DOS bloques llevan el TÉRMINO DE ALCANCE (migración 0030)
- El pie CIERRA el detalle: lo que viene después va al CAJÓN (§D1)
- Perfil amex / Amex2 (§B3b)
- Aprender un LECTOR sin mirar un valor, y el ⊘ SIN ANCLA
- El refuerzo Vision 600 del DETALLE: segunda lectura sólo bajo rechazo y con dos jueces
- `pdf-estado.mjs` is a FACADE: the code lives per bank in `pdf-estado/` (FIC-172)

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
de un commit con la `suite` de main verde**: `node scripts/etiquetar.mjs crear vX.Y` lo comprueba y
el job `verde-de-main` lo repite sobre el tag. SIN filtro de `paths:` (un check filtrado no corre y se lee como verde). Node
major FIJO (`26`, jamás `latest`). NO hay `package.json` en la raíz (cero dependencias npm al correr). The ONLY exception is
`.github/tipos/` (FIC-173): `typescript` and `@types/node` pinned with integrity hashes, used only by the "tipos (tsc,
sólo CI)" step of `rapidas`; it is not installed on the Mac and does not enter `finco.dmg`. tsc only judges files that open with
`// @ts-check`: the list is `VERIFICADOS` in `tipos-verificados.test.mjs`, with no directive that turns it off. El runner NUNCA ve
datos reales (data/ gitignored, fixtures sintéticas). El gate corre en el PR; forward-only vía
`git reset --soft`. **Un recibo cita la corrida por COMMIT, jamás por su ID** (11 dígitos = forma de
`account`, el gate lo bloquea). **Una migración nueva se numera con
`node scripts/migracion.mjs siguiente`** (`migraciones.test.mjs` niega dos con el mismo `NNNN`). →
recibo 0124 (archivo privado), recibo 0273 (archivo privado). Notas generadas: `releases/README.md` (0373).
## El canary diario: se INSTALA, no se instala solo
El plist trackeado no carga en launchd por existir: `sh ops/canary.sh instalar` es acción del
capitán. **El guard contra el silencio vive en `self-audit`** (`canary cargado en launchd`;
`lib/canary-cargado.mjs`); el wrapper vivo es `scripts/self-audit-cron.sh` (lo invoca el plist). →
`ops/canary.sh`, `ops/README.md`. **`self-audit --no-reexec` es la puerta del instalador y corre en el
CI**: el `green` cita `comando => resultado` DENTRO de un mismo par de backticks («`cmd` => …» sale INVALID);
los viejos en prosa o con la flecha fuera viven en las listas CERRADAS de `recibos-heredados.mjs`, que sólo se achican (0386, 0482).
## The public copy's daily canary runs on GitHub Actions
`.github/workflows/canary.yml` runs `node scripts/self-audit.mjs` (full, with re-execution) on `main` once a day
(cron in the file) and on `workflow_dispatch`, with Node pinned to 26 and no secrets (only the run's `GITHUB_TOKEN`,
with `issues: write`). A failed audit fails the run and opens or comments on the `canary-alarma` issue. Without a
development folder (no `receipts/` history) `self-audit` no longer asks for a launchd job: it requires this flow
(`veredictoFlujoCanary` in `scripts/lib/canary-cargado.mjs`). `ops/canary.sh` is unchanged and still serves the
development folder. GitHub disables scheduled workflows in a public repository after 60 days without activity:
re-enable them from the Actions tab, then dispatch a run to confirm.

**Deleting a test that a `green` cites** requires listing it in `lib/pruebas-retiradas.mjs` in the same PR (recibo 0484 (archivo privado)): without the entry, the daily canary run raises ALARMA, and no PR check catches it.
## Un `⛔` de SPEC-SDD es una afirmación sobre el mundo, y CADUCA
Todo veredicto de spec es una aserción verificable; el `⛔` se DERIVA (`self-audit` +
`sdd-veredicto.test.mjs`) sobre las 12 specs de `SPECS_AUDITADAS` (`sdd-veredicto.mjs`, la única lista;
desde el recibo 0279). Un rojo ahí = la SPEC envejeció (primera hipótesis), no el instrumento. Un `⛔`
NOMBRA su bloqueo (qualifier derivable, `Referente:` o `Depende de:`). Toda inversión de un control se
falsa en el mismo commit. → recibo 0122 (archivo privado).
## El LIBRO se abre dentro del árbol que corre el código (§4)
`openLedger` RECHAZA un libro fuera del árbol del código o del temporal (`confinamiento.mjs`). La
raíz sale de `import.meta.url`, jamás de bandera/cwd/env. NO hay escotilla. **Un chokepoint deja de
serlo en cuanto alguien abre SQLite directo** (test de sintaxis: todo `new DatabaseSync(` sin
`exigirLibroDelArbol(` es rojo). Cierra el accidente, NO al malicioso. → recibo 0157 (archivo privado).
## Todo camino de LECTURA del ledger abre con `abrirLedgerLectura`, JAMÁS `openLedger`
Lectura: `abrirLedgerLectura` (readOnly, no crea ni migra; ausente ⇒ `ledger-ausente`). → recibo 0259 (archivo privado).
Escritura: `openLedger` + `exigirEscrituraSegura` + `migrate`; `guardia-esquema.mjs` niega el libro del futuro.
Volver de código no baja el esquema: `sh ops/version.sh` sólo por acto del capitán; catálogo en `restauracion-disco.mjs` (sin sesiones de acceso/historial), diario y recuperación en `releases/README.md`. Conservar puntos y candados para recuperar código y esquema juntos. → recibos 0376 y 0380.
## La frontera del consejo ya está DECIDIDA: cruzan AGREGADOS (§frontera, §horizontes)
`§frontera-R0` es PERMANENTE («vigila privacidad y seguridad»); lo que se ACOTÓ no se levantó
(`§frontera-R6`). La única salida hacia un modelo es el SOBRE; ensanchar el sobre es su propia
decisión con su propio GO. → `SPEC-finanzas§frontera`, `§horizontes`; recibo 0161 (archivo privado).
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
because the private list is not on the runner. Fixing a commit that already left does not remove it from public
history: that is why the pre-push comes first. See `SECURITY.md` and `CONTRIBUTING.md`.
## Actions are pinned by commit SHA, with the version in a comment
Every `uses:` in `.github/workflows` reads `owner/repo@<full SHA> # vX.Y.Z`: a tag can be moved to other code
after review, a SHA cannot. `scripts/lib/pinned-actions.test.mjs` denies any other form, and the repository's
SHA-pinning setting makes GitHub refuse it too. To update a pin, take the SHA of the new release tag and change
the comment with it. Tags `v*` and the default branch are guarded by rulesets (no update, no deletion, no force
push): see the repository's settings, not this file, for their current state.
## Maintaining this file
Sólo conocimiento útil a casi toda sesión futura; apuntá al archivo/comando autoritativo, podá antes de
agregar, y preservá esta barra de concisión.
