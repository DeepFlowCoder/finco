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
Su `novedad:` va a «What's new» o, con el prefijo `arreglo:`, a «Fixes» (las notas nuevas van en inglés).
Sin esa línea va a «Under the hood», con su enlace. Se listan las FC-Entry citadas por los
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

Hasta que exista el tag, el borrador cubre su tramo hasta `hasta`, que debe estar en la
historia de HEAD. Un recibo añadido o modificado después lo deja desactualizado: `auditar`
lo dice como aviso, sin rojo, y `auditar vX.Y` sale rojo, porque esa versión ya no se puede
etiquetar en HEAD. **Un PR que añade un recibo no toca el borrador:** regenerado en la rama,
su `hasta` sería un commit que el squash deja fuera de `main` (`notas-commit-ajeno` después
de fusionar). Antes de etiquetar hay dos caminos:

- Regenerar desde `main` en un cambio que lleve sólo las notas: los recibos nuevos entran en
  esta versión. Sobre `main`, sin commits propios, retira el borrador con `git rm` y escribe
  el nuevo con `--escribir` antes del commit: así `hasta` es un commit de `main`. No se
  edita el archivo generado a mano.
- Etiquetar el commit que trajo el borrador, si `auditar vX.Y` sale OK en un checkout de ese
  commit: los recibos nuevos van a la versión siguiente.

Después de etiquetar, compara con el commit del tag: las notas históricas no envejecen
cuando se añaden recibos a `main`. El tag debe ser anotado y descender del SHA del tramo.
`self-audit` usa el mismo auditor; CI ejecuta además `version.mjs auditar`.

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

## Instalar una versión aprobada (V3)

Esto lo corre el capitán en su checkout de uso, después de que el PR haya aterrizado.
No se instala nada al fusionar ni al publicar un tag. `main` sirve al desarrollo; la
Mac de uso queda en un checkout separado del tag aprobado. Antes, cierra la app local
y termina cualquier escritura. Necesitas Git con historia completa, Node, poppler,
launchctl y lsof, además de tus datos y los esperados de regresión ya bendecidos.
Trae previamente el tag aprobado mediante tu flujo habitual: el instalador no hace
red ni intenta resolver credenciales. No admite `--force` ni banderas que omitan controles.

```sh
sh ops/version.sh estado
sh ops/version.sh instalar v1.0
sh ops/version.sh volver
```

`instalar` exige árbol limpio, tag anotado con sus notas y herramientas de vuelta,
app local cerrada y servicios que apunten al mismo checkout. Bajo los candados de
escritura crea un punto local V2 verificado y anota el diario antes de cambiar el
código. Ejecuta con el código nuevo: notas auditadas, tanda rápida, regresión de
estados (sin bendecir ni rebendecir) y `self-audit --no-reexec`. Los errores de los
procesos se resumen por categoría, sin copiar su salida privada.

Sólo después reinicia los jobs ya cargados de teléfono, avisos y hogar. No instala
jobs ni modifica sus plists o permisos de red. El canary mantiene su programación.
Si falla la validación o el reinicio, recupera código y catálogo de datos desde el
punto anterior. El registro final `data/version-instalada.json` fija los SHA y el
punto de vuelta; éste queda fuera de la poda mientras esté referenciado.

`volver` ofrece la versión anterior fijada por SHA. Con un sí cambia sólo el código
si no hubo migraciones y conserva tus cambios de datos. Si cambió el esquema, dice
cuántas escrituras registra el historial desde la instalación y exige un segundo sí
para restaurar libro, JSON y store del modelo. Si el historial es antiguo, truncado o
ilegible, declara que no puede contar la pérdida. Antes conserva un punto adicional
del estado abandonado. Comentarios, historial, documentos y sesiones de acceso no
pertenecen al catálogo restaurable y sobreviven. No se ejecutan migraciones inversas.

Un punto local no reemplaza una copia: una copia se protege con el export en claro que resguarda el administrador y con la herramienta de respaldo del propio hogar. La restauración conserva
la inversa de cada archivo hasta verificar el conjunto, pero un corte de corriente
puede interrumpir varios reemplazos. `estado` avisa de un diario pendiente o de un
checkout distinto; una instalación nueva se niega. Conserva el diario y todos los
puntos y repite `volver` para recuperar el SHA y los datos anteriores. Un candado
huérfano exige comprobar primero el proceso en la Mac, siguiendo la disciplina A1;
la herramienta no roba ni borra candados por edad. Ante un error de recuperación,
no borres nada para forzar el siguiente intento.

## Carpeta de uso

La carpeta donde se desarrolla corre lo que `main` traiga ese día. Una app abierta desde ahí no
corre una versión: la cabecera y «Novedades» lo dicen («⊘ +38 sin versión»: cuántos commits lleva
el código después de la versión registrada). Se mide una sola vez, al arrancar la app, sin red ni
Git dentro del receptor; para remedirla se reinicia la app. La app que se usa vive en una
**carpeta de uso**: una copia fija en la versión instalada, que sólo cambia con `ops/version.sh`.
Propuesta: `~/Projects/finco`. Después de `mudar`, esa carpeta lleva el registro de versión y los datos del hogar
(lo que `.gitignore` guarda: `data/`, `config/`, `output/`, `_audit/`, `backups/`); el origen no se
borra ni se modifica.

Su fuente de versiones es la carpeta de trabajo, por ruta local: `crear` clona de ahí (`origin` es
esa ruta) y no hay red. Una versión nueva llega a la carpeta de uso con `git fetch origin --tags`:
es una lectura local de las etiquetas de la carpeta de trabajo, no toca datos ni cambia la versión
instalada. Mudar los datos reales y `instalar` siguen siendo pasos del capitán.

El orden es este, en la Mac. Mudar los datos reales, parar y reinstalar los agentes, instalar la versión
y el icono los hace quien usa la app; `crear` y `git fetch origin --tags` no abren ni mueven datos del hogar.

1. Desde la carpeta de trabajo: `sh ops/carpeta-de-uso.sh crear ~/Projects/finco`.
2. Cierra la app (`sh ops/app.sh cerrar`) y **para los agentes que ya estén cargados** (sección
   siguiente). El canary se queda cargado.
3. `git fetch origin --tags` en `~/Projects/finco`: lectura local de las etiquetas de la carpeta de
   trabajo; no toca datos ni cambia la versión instalada.
4. Desde la carpeta de trabajo: `sh ops/carpeta-de-uso.sh mudar ~/Projects/finco`.
5. `cd ~/Projects/finco && sh ops/version.sh estado` debe decir «El checkout coincide». (El registro
   viaja con los datos: antes de `mudar` no hay nada que comparar.)
6. `sh ops/version.sh instalar vX.Y` con la versión aprobada: trae las herramientas nuevas a la
   carpeta de uso. `instalar` corre `self-audit`, que exige el canary cargado: por eso no se quita.
7. `sh ops/instalar-icono.sh` desde la carpeta de uso, y después reinstala los agentes.
8. **Desde entonces, todo sale de la carpeta de uso** (ver «Después de mudar»).

Por qué ese orden: la carpeta queda en la versión que dice el registro (p. ej. `v1.0.4`), y esa
versión aún no trae `ops/carpeta-de-uso.sh comprobar` ni la puerta del instalador; su
`ops/instalar-icono.sh` crea el «Finanzas.app» de antes. Con `instalar` ya hecho, el icono sale
con la puerta y apunta a la carpeta de uso.

- `crear` clona sin enlaces duros, en una carpeta de preparación vecina, la deja fija (sin rama)
  en el commit del registro y sólo entonces la pone en su sitio. Se niega si no hay una versión
  instalada y completa, si el destino ya tiene algo o si está dentro de la carpeta de trabajo
  (también por un enlace simbólico). Sólo retira lo que él mismo preparó.
- `mudar` exige la raíz de una carpeta de uso en el commit del registro, la app cerrada y los
  candados de escritura del hogar. Sólo mira la app local (8096): los demás escritores se paran
  antes, a mano. Copia `data/`, `config/`, `output/`, `_audit/` y `backups/` a un lugar de paso y
  compara **cantidad y tamaño de archivos, sin abrir su contenido**; si algo no coincide, retira
  sólo lo que copió. Rechaza enlaces simbólicos y no pisa datos que ya haya.
- Los datos mudados pueden venir de código posterior a esa versión (libro migrado de más): la
  carpeta no abrirá ese libro para escribir hasta que `instalar` la lleve a una versión que lo
  conozca.
- `ops/carpeta-de-uso.sh comprobar` dice si una carpeta está en su versión instalada;
  `ops/instalar-icono.sh` lo corre y **se niega** si no (no hay forma de saltarlo).

### Los agentes

Se mueven sólo los que ya estaban activados; ninguno se activa de nuevo si no lo estaba. Mira
`estado` de cada uno (`sh ops/tablero.sh estado`, `ops/avisos.sh`, `ops/hogar.sh`, `ops/cfo.sh`, `ops/canary.sh`).

**Antes de `mudar` (paso 2), desde la carpeta de trabajo y sólo los cargados:**
`sh ops/tablero.sh apagar`, `sh ops/hogar.sh apagar` (confirma que el 8094 queda libre) y
`sh ops/avisos.sh quitar` (antes de quitarlo, anota los días que dice `sh ops/avisos.sh estado`). `apagar` conserva el plist y las sesiones; **no uses `desinstalar`**
de tablero ni de hogar, que revocan todas las sesiones. Parados, ya no escriben en el origen
mientras se copia. Si `sh ops/cfo.sh estado` dice «launchd: cargado», `sh ops/cfo.sh quitar`: su plist trae la carpeta de código y, sin quitarlo, seguiría corriendo el código viejo contra los datos viejos. El canary sigue cargado.

**Después del paso 7, desde la carpeta de uso, los mismos que paraste:**
`sh ops/tablero.sh instalar`, `sh ops/hogar.sh instalar`, `sh ops/avisos.sh instalar` (con los
mismos días que anotaste), `sh ops/cfo.sh instalar` (si lo quitaste) y `sh ops/canary.sh instalar`. Cada plist toma la ruta de la carpeta
desde la que se instala (el del canary la sustituye en el plist trackeado y recarga el job). Las
sesiones de tablero y hogar y su configuración viven en `data/` y `config/`, que `mudar` ya copió;
los días de avisos viven sólo en su plist, por eso se anotan.

`sh ops/version.sh instalar` sale de la carpeta de uso. Desde una carpeta de trabajo adelantada
del registro se niega con `version-checkout-difiere`; `ops/carpeta-de-uso.sh` es el camino fuera de
ese estado, sin tocar el motor de versiones.

### Instalar y volver desde la ventana de finco

En la Mac, la ventana de finco ofrece lo mismo que `ops/version.sh instalar` y `volver`, con las mismas
comprobaciones y confirmaciones, sin pasar por la terminal. No cambia el motor: es otra puerta hacia él.

- **Qué ofrece.** Al abrirse y con «Buscar versión nueva» (menú Ir, ⇧⌘U) la ventana corre `ofertas`
  (`scripts/version-ofertas.mjs`), que lee la `origin` de la carpeta de uso **sólo si es una carpeta de
  esta Mac** (jamás abre red) y ofrece la versión más alta que sea etiqueta anotada, esté en `main` de esa
  fuente, traiga `ops/version.sh` y `releases/vX.md`, y pase `version.mjs auditar`. Las demás se omiten.
  Si la fuente no es local o no hay, «Novedades» lo dice y deja el camino de la terminal de arriba.
- **Dónde queda.** La oferta se guarda en `data/version-oferta.json`; «Novedades» sólo la lee y la
  descarta si ya no corresponde a la versión instalada. Ninguna ruta HTTP de la app local ni del hogar
  instala o vuelve: los enlaces `finco-ventana:` los atiende sólo la ventana, ante un clic de la persona.
- **Qué hace al elegir.** «Instalar» pregunta primero y luego apaga finco con el mismo `cerrar` de ⌘Q;
  «Volver» apaga antes de su primera pregunta, porque el motor exige la app cerrada. Corre `cambiar`
  (`sh ops/version.sh instalar vX.Y` o `volver`; «Volver» muestra como diálogos sus confirmaciones: la
  segunda sólo aparece si hay datos que restaurar), vuelve a abrir finco en «Novedades» y dice el resultado. Si algo falla queda la versión de antes.
  ⌘Q espera mientras dura el cambio.
- **El paquete se pone al día solo.** Tras un cambio que salió bien, y con finco todavía apagado, la ventana
  rehace finco.app con el `ops/instalar-icono.sh` de la versión que quedó: la ventana, los guiones y la
  versión de su `Info.plist` («Acerca de finco») pasan a ser los suyos, y finco se vuelve a abrir solo desde el
  paquete rehecho. Si no puede rehacerlo (sin `swiftc`, la ventana no compila, o la versión que quedó no sabe
  hacerlo, como al volver a una anterior a esta mejora), no lo toca: sigue la ventana de antes, que lo dice
  junto con dónde quedó el detalle, y `sh ops/instalar-icono.sh` desde la carpeta de uso lo pone al día. La
  primera versión que trae esta mejora la instala una ventana que todavía no la tiene: esa vez el paquete no
  se rehace y hace falta ese comando una vez.
- **Nada se instala solo**, tampoco al fusionar.

### Después de mudar

La carpeta de trabajo conserva sus datos, pero ya no se escribe en ellos: queda de respaldo. Desde
la mudanza, la app, `ops/*.sh` (incluidas las recetas de `ops/README.md` y `README.md`, que
nombran `~/Projects/finanzas-control`) y el asesor de Claude Desktop se corren desde
`~/Projects/finco`. Un estado cargado desde la carpeta vieja entraría en un libro que la app ya no
lee. El asesor guarda en su configuración un `--db` absoluto: vuelve a correr
`sh ops/asesor.sh conectar` desde la carpeta de uso.

## De la carpeta de uso a la app

La carpeta de uso (arriba) deja de ser el lugar de los datos cuando finco.app, la que se instala con el
dmg, es la que se usa: sus datos viven en `~/finco` (`FINCO_CARPETA` lo cambia), una carpeta sin git
que el primer arranque llena con el código del paquete. `a-la-app` copia ahí el hogar que hoy vive en
la carpeta de uso. Es una herramienta de desarrollo: `ops/carpeta-de-uso.sh` no viaja en el dmg y la
corres tú, **desde `main` de la carpeta de desarrollo**, que recibe la carpeta de uso como origen. La
carpeta de uso queda fija en su versión (no hace falta subirla a una con la herramienta) y no se toca.

```sh
sh ops/carpeta-de-uso.sh a-la-app ~/Projects/finco [--paquete /Applications/finco.app]
```

Mismas reglas que `mudar`:

- **App cerrada y candados.** Se niega con la app local abierta (8096; ciérrala con `sh ops/app.sh cerrar`)
  y toma los candados de escritura del hogar durante la copia; si otro proceso escribe, se niega y no
  espera. Los demás escritores (tablero, hogar, avisos, cfo, cfo-junta) se paran a mano antes, como en «Los agentes».
- **Qué copia.** `data/`, `config/`, `output/` y `_audit/`, a una carpeta de preparación junto a `~/finco`, y
  compara **cantidad, tamaño, permisos y fecha de cada archivo con `lstat`, sin abrir su contenido**. Sólo
  entonces publica `~/finco` **entera, con un solo `rename`**: aparece completa o no aparece, y es privada
  (0700). Si algo no coincide, o el proceso muere a medias, el destino no existe; sólo puede quedar una
  carpeta `.finco-mudanza-*` junto a él, que quitas a mano (y un candado huérfano, con `sh ops/candados.sh
  limpiar`). La herramienta nunca borra el destino ni nada de lo que tenga. El origen no se borra ni se modifica.
- **Lo que no viaja.** `backups/` se queda en la carpeta de uso y la herramienta lo dice al terminar.
  Un hash de contenido no se calcula: la copia se acepta por cantidad, tamaño, permisos y fecha. **No quites la
  carpeta de uso hasta que `~/finco` abra bien y `backups/` y todo lo excluido tengan otra copia que hayas
  verificado aparte.**
- **La carpeta de uso, exactamente en su versión.** Corre `juzgarCarpeta` sobre ella y se niega si tiene
  commits o ediciones después de la versión registrada, o si no se puede comparar. Lo que no es de la versión
  (las reglas que «Confirmar un dato» aprende en `perfiles.json`, por ejemplo) no viaja con el hogar y el
  primer arranque de la app lo reemplaza por lo del paquete: descártalo o súbelo a una versión y repite.
  Si la carpeta de uso real se niega con `carpeta-con-cambios`, quien hace la mudanza no descarta esos
  cambios ni publica una regla personal por su cuenta: te pregunta a ti qué hacer con ellos antes de repetir.
- **Sin enlaces y sin pisar.** Rechaza, sin imprimir el nombre del archivo, un enlace simbólico o un archivo
  que no es regular (socket, tubería, dispositivo) en el origen, una carpeta de la app que es o cuelga de un enlace, y
  una carpeta de la app dentro de la de uso (o que la contenga). `~/finco` debe no existir o estar vacía: si ya
  tiene algo (el primer arranque de la app deja código y un libro), se niega, porque abrir la app reemplazaría
  lo que haya. Muévelo tú a la Papelera si de verdad sobra.
- **El registro de versión.** `data/version-instalada.json` se concilia en la copia, antes de ponerla en su
  sitio, con la versión y el commit de finco.app (`Resources/version` y `Resources/commit`), de modo que la
  app no cree que corre otra versión. Si la versión guardada era otra, la «versión anterior» del motor de
  git se suelta: la app vuelve con el dmg. Se niega si el registro de la carpeta de uso está a medias o si
  finco.app es más vieja que la versión registrada, porque su código no abriría ese libro.

Orden en la Mac:

1. Instala finco.app (arrastrarla a Aplicaciones) **sin abrirla todavía**.
2. Cierra la app local y para los agentes cargados, como en «Los agentes» (`apagar`/`quitar`, nunca
   `desinstalar`), incluido `sh ops/cfo-junta.sh quitar` si estaba cargado.
3. `sh ops/carpeta-de-uso.sh a-la-app ~/Projects/finco` desde la carpeta de desarrollo. Dice cuántos archivos y
   bytes coinciden y cómo quedó el registro de versión.
4. Abre finco.app: su primer arranque copia el código a `~/finco` sin tocar `data/` ni `config/`. Antes de
   guardar nada, crea el punto de restauración con `node scripts/restauracion.mjs crear` desde `~/finco`: si
   el libro viene de una versión anterior a la de la app, el primer escritor lo migra, y ese punto es la
   vuelta (`node scripts/restauracion.mjs listar` lo muestra verificado).
5. Reinstala los agentes que parabas desde `~/finco` (`ops/tablero.sh`, `ops/hogar.sh`, `ops/avisos.sh`,
   `ops/cfo.sh`, `ops/cfo-junta.sh`: cada plist toma la carpeta desde la que se instala) y corre
   `sh ops/asesor.sh conectar` desde ahí para que el asesor guarde el `--db` nuevo.

La carpeta de uso no se borra sola: queda de respaldo hasta que la quites tú (a la Papelera) y ya no
se escribe en ella.

### El canary se queda en la carpeta de desarrollo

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
the `suite` of that commit on `main` finishes, and its run ends green only if the version is published and verified.
Nobody pushes a tag: the workflow creates it, annotated, right before publishing.

```sh
node scripts/version.mjs proponer     # the number and the complete notes, for the version card
node scripts/version.mjs notas vX.Y --escribir
node scripts/version.mjs auditar vX.Y
```

**The number rule** (versions after v1.8; earlier ones keep their rule): a `feat` in the range raises the minor, only
`fix` raises the patch, and a range with no `feat` or `fix` has no version (`sin-feat-ni-fix`). The jump comes from the
commit subject (`type(scope): …`); a `!` does not raise the major. **2.0 is reserved**: `MAYORES_APROBADAS`
(`scripts/lib/version.mjs`) is empty and a major is red (`version-mayor-reservada`) until the maintainer approves it there.

**The notes account for every feat and fix.** One is covered by (a) a receipt of the range whose `code_sha` is that
commit, (b) a receipt the commit itself adds, or (c) a declared line `releases/lineas/<sha12>.md` with `commit:`,
`novedad:` and `novedad_es:` (the `arreglo:` class must match in both). If one is missing the audit is red with
`feat-o-fix-sin-nota:<sha7,…>`. These lines, like receipts, must be on `main` before the notes pull request (they are
read at `hasta`). The Spanish comes from `novedad_es:` and is written into the notes under `## Notas en español`; it is
no longer typed apart (`NOTAS_ES` does not grow). The release page carries the English notes; the app shows the Spanish.

**The chain of `release.yml`**, each step behind the previous one:

1. `decidir` refuses if the commit is not on `main`, its `suite` run on `main` did not finish green, the tag exists on
   another commit, or the notes fail `auditar`. The audit runs in a checkout of the notes commit, so later merges do not
   turn a repeat red. A push to `main` with no new notes ends green and builds nothing.
2. `armar` builds the Apple silicon dmg on a `macos-` runner, with a build provenance attestation
   (`gh attestation verify`).
3. `borrador` creates the release **as a draft** with the dmg, its `.sha256` and the notes page.
4. `ensayo` installs the previously published dmg on an invented household, offers it the new one from a local
   server (`FC_VERSIONES_FUENTE`), installs it, opens the household, migrates its ledger and goes back to the previous
   one; it opens the household with all three.
5. `publicar` compares the draft's bytes with what was rehearsed, creates and pushes the annotated tag and publishes.
6. `verificar` reads the public API with the previous version's reader (it must be offered the new one), builds the
   download page and checks the hash and the attestation.

What is rehearsed is the dmg that gets published, not a similar one. A version that fails the rehearsal stays a draft and
nobody receives it. If `verificar` fails, the version is already public (published tags and versions are not rewritten):
fix it with a patch.

**Repeating or resuming.** The `suite` of a push to `main` is never cancelled by a later merge, so each notes commit gets
its run. To repeat a publication by hand, run `workflow_dispatch` from `main` with `version=vX.Y`: it replaces an orphan
draft and starts again. A tag already on the notes commit (a run that failed between pushing it and publishing, which the
tag ruleset does not let anyone delete) does not stop it: `publicar` sees the tag is there and only publishes the draft.
A tag on any other commit refuses.

**Apple silicon only.** There is no dmg for Intel and the download page says so. The window and the installer do not change.

**Pinned Node.** The Node the package carries comes from `ops/dev/node-fijado.json` (version and hash per chip), not
from whatever nodejs.org publishes that day. To raise it, `node ops/dev/descargar-node.mjs --proponer 26.x.y` prints the
JSON to review against the signed `SHASUMS256.txt`, and the file is edited in a pull request.

**Pinned actions.** Every `uses:` in `.github/workflows/` goes by full commit SHA with its version in a comment;
`scripts/lib/pinned-actions.test.mjs` requires it. The repository settings (`v*` tag rules, immutable releases,
requiring pinned actions) do not live in this file.

`etiquetar.mjs` no longer creates tags (only `verificar`); the `verde-de-main` job of the `suite` still leaves red a tag
pushed by hand on a commit without a green `suite` on `main`. Publishing installs nothing on any Mac: installing is
finco's window (V3) or `sh ops/version.sh instalar vX.Y`.
