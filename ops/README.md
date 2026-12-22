# ops/ — cableado del canary periódico + los atajos de terminal

`ops/` guarda lo que el capitán corre. Las herramientas de desarrollador viven en **`ops/dev/`**
(recibo 0321): `sondeo.sh`, `sondeo-transferencias.sh`, `senalar-ocr.sh`, `oraculo.sh` y `corregir.sh`. Se corren igual,
desde la raíz del repo (`sh ops/dev/corregir.sh …`); sus secciones siguen abajo con la ruta nueva.

> **Si ya mudaste a la carpeta de uso** (`releases/README.md`, «Carpeta de uso»): toda receta de este
> archivo que dice `cd ~/Projects/finanzas-control` se corre en cambio desde `~/Projects/finco`. La
> carpeta vieja queda de respaldo, sin escribirle: un estado cargado ahí entra en un libro que la
> app ya no lee.

> **Single-unit household.** After `sh ops/hogar-unidad.sh migrar`, `data/`, `config/` and `output/` live under `hogares/<id>/`
> and the shortcuts below find them there; a path written as `data/…` in this file means the same file in its new place
> (`sh ops/hogar-unidad.sh ruta data/…` prints it). An interrupted migration is finished with `sh ops/hogar-unidad.sh recuperar`,
> which the launchers also run before they start.

## `ops/cargar.sh` — meter al ledger los estados que ya están en tu disco

La invocación real de la ingesta mide 111 caracteres y tu terminal ~56: al pegarla se parte en
dos comandos. Con eso bloqueado, tus tableros miran una fracción de tu historia. Una línea por
vez:

```sh
cd ~/Projects/finanzas-control
sh ops/cargar.sh                 # qué se puede cargar hoy (NO carga nada)
sh ops/cargar.sh bbva 2025-12    # ese mes de ese emisor
sh ops/cargar.sh todo            # todos los de la lista, uno por uno
sh ops/cargar.sh ocr sant 2026-01 # un PDF de IMAGEN (ver abajo)
sh ops/cargar.sh ocr sant 2026-01 dpi 450
sh ops/cargar.sh ocr todo        # todos los de OCR, cada uno con SU cuadre
sh ops/cargar.sh pagina          # el mismo mapa, para el teléfono (ver abajo)
sh ops/cargar.sh medir           # qué tan cerca está cada pendiente (ver abajo)
```

El **emisor no es la carpeta**: es el alias corto que imprime el plan (`bbva`, `amex2`). Si dos
carpetas derivaran el mismo alias, el plan los alarga en vez de elegir uno — cargar el estado de
la cuenta equivocada no se nota.

`todo` y `ocr todo` avisan cuántos van a intentar y **preguntan antes**. Cada documento es una ingesta
independiente: el que no cuadra se reporta con su motivo y **NO entra**, sin arrastrar a los
demás, y no hay bandera para forzarlo. Al final resume `N ingeridos · M rechazados` y lista los
que quedaron afuera. Para ver el porqué completo de uno, corrélo solo.

**Correrlo dos veces es seguro**: lo ya cargado ni aparece en el plan, y si apareciera el dedup
por hash lo rechaza sin escribir una fila. Después de bajar estados nuevos, `todo` otra vez.

Lo que el plan NO ofrece lo dice con su motivo — y ahora también **con su camino**.

Después de cargar, el mapa: `node scripts/cargar.mjs`.

**Cada cuenta exige hasta SU corte, no hasta el mes calendario** (recibos 0223 y 0233). El
estado de un mes se exige cuando su día de corte (`tarjeta.corte`, ligado por
`tarjeta.institucion` = la carpeta) más **2 días** de publicación ya pasaron — aunque eso caiga en
el mes en curso. Si la cuenta nombra sus estados por el mes CUBIERTO (bbva: el de `P` corta el 1
de `P+1`), el corte es el del mes siguiente, y eso se MIDE en los estados ya cargados. Una cuenta
sin corte ligado (las de débito, o dos tarjetas de la misma carpeta con cortes distintos) exige
desde el cierre de su mes + 2 días, y el renglón lo dice: `(sin corte ligado: cierre de mes + 2
d)`. Debajo, cada cuenta dice lo que todavía NO se le exige: `aún no publicado: … se espera ~…`.

### `sh ops/cargar.sh pagina` — el mapa por cuenta, para leerlo del teléfono

El mismo mapa de arriba —**qué meses de cada tarjeta y cada cuenta están adentro de tus números y
cuáles no**— escrito en `output/cobertura.html` y abierto solo. Una tarjeta por cuenta, una
casilla por mes, y **tres estados que no se confunden** porque cada uno lleva su glifo adentro de
la casilla (el color solo no sobrevive a una captura en gris ni a un teléfono al sol):

- `✓` **cargado a tus movimientos** — ese mes ya está adentro de tus números.
- `⚠` **en tu disco, sin cargar** — el documento está bajado; falta una ingesta.
- `?` **no hay documento** — falta el dato, no es un cero. Ese mes hay que bajarlo del portal.

Los dos últimos piden trabajos distintos, y por eso la página los separa: uno es un viaje al
portal del banco y el otro es pegar una línea. **Debajo de cada cuenta va qué sigue ahí**, con las
mismas líneas pegables que imprime el plan — incluida la del OCR, que sigue pidiéndose a mano.

**No carga nada, no mueve un archivo, y no lleva ni un monto**: cuenta, mes, semáforo y comandos,
igual que la terminal. Es un archivo local sin red y sin JavaScript. Y si no puede leer el ledger
lo **dice** en vez de rendir un 0% tranquilizador: ahí ningún mes puede figurar como cargado, y
eso no significa que no hayas cargado nada.

### `sh ops/cargar.sh medir` — qué tan cerca está cada mes pendiente (una MEDICIÓN)

Para cada mes que está en tu disco sin cargar y que el plan ofrece, lee el documento en
**dry-run**, de a uno, con la lectura de producción de su perfil y —si el perfil la declara— con
la de refuerzo, y guarda **por lado** qué porcentaje del total que el estado declara explica lo que
se leyó de su detalle:

```sh
sh ops/cargar.sh medir                   # todos los pendientes que el plan ofrece
sh ops/cargar.sh medir fiesta 2026-02    # uno solo
sh ops/cargar.sh medir fiesta 2026-02 rehacer   # releerlo aunque ya esté medido
```

Después, el mapa (`node scripts/cargar.mjs`), el plan (`sh ops/cargar.sh`) y la página
(`sh ops/cargar.sh pagina`) muestran debajo de cada mes pendiente algo como

```
⧗ 2026-02  producción             cargos 96% · abonos 100%
           refuerzo (vision 600)  cargos 99% · abonos 100%
           (medido el 2026-10-04)
```

**Es una medición, no una verificación, y no cambia nada.** No carga un mes, no cambia un
veredicto y no toca el ledger: la regla sigue siendo el **cuadre exacto** de la ingesta (y los dos
lados en una cuenta). Un porcentaje alto **no** significa filas bien leídas: un abono leído como
cargo deja los dos lados cerca de 100%, dos errores del mismo lado se compensan, y un mes de una
fila sale 100% sin decir nada. **Más de 100% es un importe inflado**, no «de más». Sirve para
elegir en qué mes gastar la hora contra el papel, nada más. Y el `100%` sólo aparece cuando ese
lado cierra al centavo: 99.7% se escribe 99%.

- Lo único que escribe es el caché, uno por documento y **por su sha**, en
  `data/cache/medicion-lectura/` (gitignored): porcentajes, conteos y motivos, ni la ruta del
  archivo. Correrlo otra vez no relee lo ya medido; un archivo nuevo para el mismo mes sí se lee.
- Si cambia CÓMO lee el perfil (dpi, motor, refuerzo), la medición vieja deja de usarse sola.
  Si cambia el lector sin cambiar eso, no: por eso cada medición dice **cuándo** se midió, y
  `rehacer` existe.
- Un mes que el plan detiene (dos archivos para el mismo mes, perfil sin totales…) **no se mide**:
  el mapa dice `no se mide [motivo]`.
- Si una lectura aborta por tu máquina (falta tesseract o Vision), la medición no se guarda y se
  reintenta la próxima vez.
- El refuerzo sólo se lee cuando la producción no cuadra — el mismo disparo de la ingesta. Si dice
  «la compuerta del refuerzo lo adoptaría», es que esa lectura cuadra exacto por los dos lados; la
  ingesta igual corre después su dedup, aserción y congelado.

### `sh ops/cargar.sh ocr <emisor> <mes>` — los estados que llegan como IMAGEN

Santander y HSBC no mandan un PDF con texto: mandan una foto de la hoja. El lector no ve nada
ahí, así que **43 de tus 47 documentos** salían en el plan como una cifra con un motivo y sin
nada que pegar. Eso ya no: el plan te da la línea de cada uno, igual que la de los demás.

**Por qué el OCR se pide a mano.** Una máquina que mira una foto y decide qué dígito es puede
equivocarse, y un dígito mal leído se vuelve un número equivocado dentro de tus finanzas,
presentado como cierto. Ése es el peor fallo posible acá — peor que un documento sin cargar,
porque un hueco se ve y un número equivocado no. Por eso:

- **Se escribe la palabra `ocr`.** No hay default, no hay respaldo silencioso cuando la capa de
  texto falla, y no hay bandera para forzar nada.
- **`todo` no lo toca.** La lista que consume esa tanda ni siquiera contiene los de imagen: no es
  disciplina, es que no tiene por dónde verlos. El lote OCR exige escribir `ocr todo`; eso quita
  tecleos, no compuertas: lanza una ingesta independiente por documento, con su propio cuadre y
  rechazo, continúa después de cada fallo y termina con un resumen sin montos.
- **Un mes que ya tiene un archivo con capa de texto no se ofrece por OCR**, y pedírselo se
  rechaza: leer el texto siempre gana sobre una lectura.

**Qué sigue juzgando la entrada: lo mismo de siempre, sobre lo leído.** Perfil, aserción de
saldo, **cuadre** contra los totales que declara el propio estado, dedup por hash y mes
congelado. Un documento que no cuadra no entra por OCR tampoco, y te dice por qué. El cuadre es
justamente lo que caza un dígito mal leído: si tesseract confundió un 3 con un 8, la suma de los
movimientos deja de dar contra el total impreso, y el documento rebota.

**Un documento por OCR no vale menos, pero se mira distinto.** Lo que entra es una *lectura* del
estado, no el estado. Por eso su saldo **nunca nace verificado** (`lectura-por-ocr`): queda
pendiente hasta que vos lo confirmes contra el portal. La ingesta además te dice cuántas palabras
dudó y cuál fue la peor — si el cuadre falla, esas son las que hay que mirar, y `--dpi` sube la
resolución.

Si un mes necesita otra resolución, pasala sin escribir la invocación larga:

```sh
sh ops/cargar.sh ocr corriente 2026-01 dpi 450
```

`dpi` tiene que ser un entero positivo y la ingesta imprime la resolución que usó. Sin esa palabra
se conserva el comportamiento actual. Si también hace falta un día de corte, va antes:
`sh ops/cargar.sh ocr corriente 2026-01 19 dpi 450`. Las dos líneas caben en una terminal de 56
columnas.

Para *señalar* un dato suelto (una tasa, un saldo) dentro de uno de esos PDFs sin ingerirlo
entero, el atajo sigue siendo `ops/dev/senalar-ocr.sh`.

## `ops/dev/corregir.sh` — arreglar un estado que no entra (máquina primero, vos después)

```sh
cd ~/Projects/finanzas-control
sh ops/dev/corregir.sh ver    sant 2026-01   # qué filas acusa (NO escribe nada)
sh ops/dev/corregir.sh ver corriente 2026-01 dpi 450
sh ops/dev/corregir.sh auto   sant 2026-01   # que lo intente un 2º lector + la cadena de saldo
sh ops/dev/corregir.sh fila   sant 2026-01   # vos tecleás el importe de UNA fila
sh ops/dev/corregir.sh manual sant 2026-01   # vos corregís contra el papel, con 5 causas cerradas
sh ops/dev/corregir.sh manual likeu 2026-03 refuerzo   # lo mismo, desde la lectura de refuerzo
sh ops/dev/corregir.sh resumen [--por-perfil] [--glifos]   # qué aprendió el sistema
```

Hay DOS clases de herramienta acá, y no confundirlas es el punto entero:

- **DIAGNÓSTICO / reintento de la MÁQUINA** — `ver` y `auto`. Un **segundo lector** (otra
  segmentación del mismo ráster) relee **sólo las filas sospechosas**, y la **cadena de saldo
  corrido** propone aparte. `ver` no escribe un byte; `auto` ingiere **sólo si con sus propuestas
  el mes cuadra exacto**. Empezá siempre por `auto`: casi siempre alcanza y no te pide nada.
  Si la página sugiere un **renglón ausente** entre dos filas, `auto` no propone nada y rechaza
  el mes con `[renglon-ausente-sospechado]`: la salida es `manual`, causa `fila-ausente`.
- **ESCRITURA del CAPITÁN** — `fila` y `manual`. Vos tenés el papel delante y tecleás la
  corrección. La evidencia de ENTRADA es tu revisión contra el estado; el juez de SALIDA es el
  MISMO de siempre: `asercionSeriaPosible`, `verificarContraTotales` con tolerancia CERO y los dos
  lados de la composición. **TODO O NADA**: si el conjunto no cuadra exacto, no entra nada.

**`fila` es compatibilidad**: equivale a entrar al flujo manual con `importe-mal-leido`
preseleccionado. Es para lo que la máquina no pudo —sobre todo una **tarjeta de crédito**, que NO
imprime saldo corrido y por eso la cadena no puede acusar una fila— y también para el débito. Se
teclea el importe **como está impreso, sin signo** (la columna ya dice si entra o sale).

**`manual` deja elegir entre las CINCO causas cerradas** (el contrato vive en SPEC-F2§MANUAL), y
la causa se pregunta ANTES de los valores:

- `fila-ausente` — la fila no está; das fecha, descripción, importe y dirección (cargo/abono).
- `importe-mal-leido` — la fila está y su importe miente, **o aparece como `PERDIDA` porque sólo
  su importe fue ilegible**; corregís el token y la dirección se hereda de la fila o de su columna.
  Usá la misma ref `pN:N` que lista el detalle. Una ref que no figure ni entre capturadas ni entre
  `PERDIDA` se rechaza como `fila-inexistente`.
- `fecha-mal-leida` — la fila está y su fecha miente; corregís la fecha (debe ser válida y caer en
  el periodo o su mes anterior).
- `sin-asercion` — el documento imprimió un componente de la aserción que el OCR no leyó; lo
  transcribís del papel. **NO** es la bandera histórica `--sin-asercion`: corrige una LECTURA, no
  renuncia a la red de saldo ni inventa una aserción.
- `direccion-mal-leida` — la fila está, su importe y su fecha son buenos, y su DIRECCIÓN miente:
  un abono impreso con `-` en su celda de signo que entró como cargo (o al revés). Das **sólo la
  fila**; se le invierte la dirección y se conserva todo lo demás.

Las causas se **combinan** en la misma sesión (un mes puede necesitar `fila-ausente` y
`direccion-mal-leida`), y desde `fila` también: después del importe vuelve a preguntar la causa.
Si el conjunto no cuadra, el rechazo dice qué LADO quedó fuera (`lados: cargos=… · pagos=…`): una
dirección mal leída deja uno `sobra` y el otro `falta`. No hay motivo libre: si ninguna causa
aplica, termina en `modo-no-soportado` sin escribir nada.

**`refuerzo` (4ª palabra, sólo con `manual` o `fila`)** arranca el carril desde la lectura del
REFUERZO del detalle que declara el perfil (`refuerzoDetalleOcr`; hoy Vision 600 en las tarjetas
Santander) en vez de la de producción, que en esa familia infla más importes. El motor y el dpi
salen del perfil, no se teclean; un perfil sin refuerzo se rechaza (`perfil-sin-refuerzo`) sin
escribir nada. Es una lectura OCR pesada: no la corras en paralelo con otra.

Si el diagnóstico o la corrección necesitan otra resolución, agregá `dpi N`, con un entero
positivo: `sh ops/dev/corregir.sh ver corriente 2026-01 dpi 450`. La ingesta imprime la resolución
usada. Sin `dpi` se conserva el default. `dpi N` y `refuerzo` no se combinan: el refuerzo toma su
motor y su resolución del perfil. Sobre un documento con capa de texto `dpi` se rechaza
(`dpi sin OCR`): ahí no hay resolución que usar.

**CONTRATO DE PRIVACIDAD.** Los montos que tecleás van directo al ledger y **no salen de tu
máquina**: ni al reporte, ni a la huella, ni al acuse resumido, ni viajan en argumentos (todo se
pregunta por la terminal). El sistema guarda un **registro de aprendizaje** (`aprendizaje_ingesta`,
dentro del ledger privado) con la CAUSA y la FORMA del error, para orientar el próximo arreglo de
OCR — y **sólo eso**: no tiene columnas de importe, descripción, fecha de movimiento, token ni
motivo libre. Para un importe o una fecha guarda únicamente el **glifo que cambió** (un carácter
por lado o la marca de ausencia), jamás el token completo ni su contexto: es imposible reconstruir
el número desde lo que queda. Para una dirección invertida guarda hacia dónde se corrigió y si la
fila traía ancla de clase en la tabla de composición del perfil. Ingesta, aserción y aprendizaje se escriben en **UNA transacción**,
así que un fallo a mitad no deja un libro a medias.

**`resumen` agrupa por causa** para que una frecuencia global no mande a tocar el lector equivocado:
`--por-perfil` cruza causa y perfil, `--glifos` muestra las transiciones unitarias. Incluye los
ceros, declara el empate, dice `sin-datos` cuando no hay registros, y cuenta **sólo** las
correcciones que decidiste vos (la doble lectura y la reconstrucción automática no contaminan la
medición).

**Y una fila que se perdió ENTERA también vuelve, si el documento la puede sostener.** Cuando el
lector no pudo con el importe de un renglón, la fila se descarta y al mes le falta un movimiento:
eso deja un **hueco**. `auto` la reinstala uniendo **dos mitades que ya existen**: el importe que
implica el salto del saldo corrido de tu estado, y el resto de la fila —fecha y descripción— que el
lector **sí** había leído. Nunca se inventa un movimiento: si falta cualquiera de las dos mitades,
no se reinstala y te dice por qué (dos filas perdidas seguidas, por ejemplo, no se pueden repartir).

Esa fila queda **marcada** en el ledger como reconstruida, con de dónde salió cada mitad, para que
más adelante se pueda preguntar cuáles de tus movimientos no se leyeron sino que se dedujeron. Y el
mes tampoco auto-certifica su saldo: nadie leyó ese monto. Un mes corregido a mano tampoco
auto-certifica su saldo — el cuadre exacto es su aval, pero el saldo queda pendiente de que vos lo
confirmes.

## `ops/descargas.sh` — qué falta BAJAR y cuándo se espera el próximo

```sh
cd ~/Projects/finanzas-control
sh ops/descargas.sh                 # la vista en la terminal
sh ops/descargas.sh pagina          # la misma vista, para el teléfono
```

La cobertura documental ya sabía **qué** meses faltan (`sh ops/cargar.sh`) y el calendario ya
sabía **cuándo** corta cada tarjeta (`node scripts/calendario-pagos.mjs`). Lo que faltaba era
verlas **juntas**, más la señal que ninguna daba: **qué está VENCIDO**. Un estado está vencido
cuando su corte pasó hace ≥ **7 días** y sigue sin bajar — el margen se dice en la vista, no
queda enterrado en el código.

**Una cuenta sin día de corte se dice y no se le predice fecha.** Las cuentas de débito
(captación, corriente) no tienen `tarjeta.corte`, y el nombre de archivo de Santander trae la
fecha de **descarga**, no el corte. Adivinar ahí es un verde falso: la vista prefiere decir
«no establecido». **Ciego no es verde.**

Sólo lectura: no mueve archivos, no ingiere, no toca el ledger. Lo único que escribe es
`output/descargas.html` (gitignored) en `pagina`, y lleva adentro lo mismo que la terminal:
cuenta, mes, fecha, día de corte y conteos — **ni un monto, ni un número de cuenta, ni una
línea de un documento**. El archivo es local, sin red y sin JavaScript.

## `ops/cortes.sh` — qué vence en CADA corte, y si te alcanza ese mes

```sh
cd ~/Projects/finanzas-control
sh ops/cortes.sh                 # qué vence y si cabe, SIN pesos
sh ops/cortes.sh montos          # lo mismo con los pesos, en TU terminal
sh ops/cortes.sh declarar        # pregunta tarjeta por tarjeta y corre
```

El calendario ya sabía **cuándo** vence cada tarjeta (`node scripts/calendario-pagos.mjs`) y la
proyección razona por **mes**. Lo que faltaba era **cuánto vence en cada fecha** — y si eso entra
en lo que tenés libre ese mes. Un plan que sólo mira el total dice que podés con algo que no cabe
en el mes que viene, y un plan que promedia el mes esconde el corte que no cabe adentro del que sí.

**DEUDA TOTAL ≠ PAGO DEL CORTE.** En una tarjeta con meses sin intereses, parte del saldo está
**diferido**: no vence de golpe, va en parcialidades. La vista los rinde como **dos cifras
distintas**, con el diferido al lado. Y **no lo supone**: sin una medición del diferido, esa
tarjeta sale sin monto y su mes queda **sin veredicto** — nunca en verde, y nunca con el saldo
entero puesto como si venciera todo.

**«No se pudo decidir» NO es «cabe».** Un mes tiene tres respuestas posibles: `CABE`, `⚠ NO CABE`
(con cuánto falta) y `· sin veredicto`. Falta el monto de un solo corte, o falta declarar lo
disponible, y el mes entero se queda sin veredicto **aunque sobre el dinero**: media suma es la
forma de no sumar.

**Lo disponible se DECLARA, acá no se deriva.** Repartir tu neto del mes entre los cortes sería
exactamente el promedio que esta vista existe para no hacer. `declarar` te lo pregunta (y no pasa
los montos por argumento, así no quedan en el historial del shell).

**Lo que no tiene fecha sale nombrado, arriba.** Un préstamo no guarda día de pago en el modelo, así
que su pago no está sumado en ninguna ventana — y la vista lo dice antes de cualquier veredicto, con
un `CABE (parcial)` en vez de un verde liso.

Sólo lectura: no escribe nada, no mueve dinero y **no cambia el orden de pago** (ése es el de
`SPEC-finanzas§estrategia-deuda`; acá manda la fecha). Exit `5` cuando algún mes no cabe, para que
se entere quien lo encadene.

## `ops/pagos.sh` — lo que sólo vos sabés, GUARDADO y fechado

```sh
cd ~/Projects/finanzas-control
sh ops/pagos.sh declarar         # pregunta y lo guarda en el ledger, con la fecha de hoy
```

Lo disponible para deuda de cada mes, el abono extra mensual y —tarjeta por tarjeta— el diferido
a meses y la parcialidad del corte siguiente: lo que ningún estado de cuenta imprime. `ops/cortes.sh
declarar` lo pregunta **para una corrida**; esto lo **guarda** (D2, recibo 0248) y lo leen solos
`sh ops/cortes.sh` y `node scripts/pagos.mjs` — declarado una vez, dicho igual en los dos.

- **Re-declarar reemplaza** (y re-fecha). Enter vacío = no lo declaro: queda lo que había.
- **Los montos viajan por stdin**, nunca por argumento: no quedan ni en el historial ni en `ps`.
- **El diferido y la parcialidad caducan con el saldo** (35 días): una declaración de hace dos
  estados de cuenta ya no es la de este corte, y la vista lo dice (`⏰ … CADUCÓ`) en vez de usarla.
- **Una bandera de `calendario-pagos` sigue ganando** para esa corrida y se anuncia
  `≠ declarado`; lo guardado no se toca.

## `ops/presupuesto.sh` — el camino a libre de deuda

Compone la foto del presupuesto y el modo ahorro de «Pagos y deuda» sin estrenar cálculos. Por
default las cifras salen ocultas; sólo la bandera explícita las muestra en esa terminal:

```sh
sh ops/presupuesto.sh
sh ops/presupuesto.sh --montos
sh ops/presupuesto.sh declarar
sh ops/presupuesto.sh ver
```

`declarar` pregunta el nivel de ajuste y qué porcentaje de lo mixto y de lo sin categoría cuenta
como necesario. Los tres porcentajes viajan por **stdin** al mismo `set-declaracion` que usa el
resto del sistema; no se aceptan cifras por argumentos. `ver` reutiliza la app local y abre el
tablero del hogar (sus cuatro figuras): sigue siendo sólo `127.0.0.1`, con su cookie y su apagado habitual.

## `ops/actividad.sh` — el gasto del mes en curso, antes de que llegue el estado

```sh
sh ops/actividad.sh ~/Downloads/actividad.csv
```

Carga el export de actividad de la tarjeta (el mismo CSV que lee `oraculo-csv`) como una foto
**PROVISIONAL**: lo posterior al ÚLTIMO CORTE ingerido de cada tarjeta hasta hoy (sin corte, el mes
en curso), sin importar el mes calendario. Vive en su propia tabla (`actividad_provisional`), jamás
en `transaccion`, no entra al cuadre ni a las aserciones, y una carga nueva REEMPLAZA la foto de
cada tarjeta que trae. Sólo alimenta el acumulado del mes y el rango diario de HOY de
`sh ops/presupuesto.sh`, de la pestaña «Planear» y de la gráfica del presupuesto en la app,
rotulados `PROVISIONAL`. Al ingerir un estado se descarta sola lo que ese estado CUBRE (hasta su
último movimiento); lo posterior sigue contando y se puede volver a cargar. La salida sólo dice
carpetas y conteos.

**Cada tarjeta del export se ata SOLA a su carpeta** (titular, adicionales y la tarjeta de otra
persona incluidas): primero por la terminación que imprimen los estados ya ingeridos de cada
carpeta, y si no, por el historial del propio export contra los movimientos ya ingeridos (las
mismas operaciones aparecen en el estado de la carpeta correcta). Se imprime así:
`3 cuentas atadas: 2 a amex (titular + 1 adicional), 1 a amex/Amex2 (titular)`. Una tarjeta que
casa con dos carpetas, con ninguna, o a la que las dos fuentes atan distinto **niega la carga**
diciendo cuántas quedaron sin atar (nunca cuáles). Si `config/oraculo-cuentas.json` existe como
lista, sigue siendo la lista de tarjetas admitidas; si es el mapa
`{"cuentas": {"<valor>": "amex", "<valor>": "amex/Amex2"}}`, **el mapa gana** sobre lo derivado.

```sh
sh ops/actividad.sh rellenar      # una vez: qué tarjetas imprimen los estados YA ingeridos (dry-run)
sh ops/actividad.sh rellenar ya   # …y guardarlas en el libro (sólo la terminación)
```

`rellenar` relee en sólo lectura los PDF de los estados ya ingeridos —sin reingerir nada— y dice,
por carpeta, cuántos tienen su PDF, cuántos declaran titular y cuántas adicionales distintas. Si en
una carpeta que tiene adicionales sale `adicionales_distintas=0`, el patrón no reconoce cómo las
imprime ese banco: no pasa nada malo, esa tarjeta se ata por historial (o la carga se niega).
Los estados que se ingieran de aquí en adelante guardan sus terminaciones solos.

## `ops/dev/sondeo.sh` — por qué las tarjetas Santander no cuadran: las CUATRO mediciones

```sh
cd ~/Projects/finanzas-control
sh ops/dev/sondeo.sh                   # qué carpetas hay (no mide nada)
sh ops/dev/sondeo.sh santander/likeu   # las cuatro mediciones de esa carpeta
```

Tus 17 estados de tarjeta Santander no entran, y el recibo 0131 midió por qué: del lado de los
**abonos** el lector cierra EXACTO en 10 de 17 —o sea que el ancla, la lectura, la silueta y el
alcance están bien calibrados— y del lado de los **cargos** cierra en **0 de 17**, fallando en las
dos direcciones. El recibo 0146 cerró nombrando las cuatro preguntas que podrían separar las
causas, y una frase: **hasta que alguna se mida, cualquier cambio a la captura es adivinar.** Esto
las mide.

- **(a) cuántos renglones de PIE imprime cada estado.** El alcance corta en el PRIMERO. Si un
  estado trae dos pies, las filas de la segunda sección salen como `fuera-del-detalle-cuadrable` y
  a `cargos` le faltan — **sin un solo síntoma**.
- **(b) de las filas fechadas con importe que la silueta NO captura, cuántas tienen su importe en
  la columna que el encabezado llama IMPORTE y un token después.** La silueta exige que el último
  token sea el importe; un resto del filete de la celda leído como tinta descarta la fila entera.
- **(c) cuántas filas capturadas traen más de dos tokens-fecha** — dos renglones visuales que se
  juntaron. El lector lee UN importe por fila, así que el otro movimiento desaparece.
- **(d) si hay filas fechadas ARRIBA del primer encabezado del detalle.** El perfil tiene borde de
  abajo y no de arriba: una fila de ahí entra al cuadre por sobre-captura.

**No arregla nada, y es deliberado.** No ingiere, no escribe en el ledger, no mueve un archivo, no
abre una base de datos, no toca el perfil ni el cuadre. Lee PDFs y cuenta. Aplicar el arreglo antes
de tener el número es el arreglo especulativo que después nadie puede falsar.

**El camino (texto vs OCR) no se elige a mano: se mide** sobre los archivos, como en
`ops/dev/senalar-ocr.sh`. Una carpeta MIXTA se rechaza en vez de elegir por mayoría: leer por OCR un
PDF que trae texto cambia una lectura exacta por una aproximada, y sumar conteos de dos lecturas
distintas en un agregado no da un número.

**La salida se le puede pasar al agente ENTERA.** Salen conteos, posiciones (`p2:7`), coordenadas y
formas de token — ni un importe, ni una descripción, ni un folio, ni una fecha de fila, ni un
nombre, **ni el nombre de los archivos**: cada estado se rotula con su periodo. Y un cero es una
medición («se miró y no hay»); un `⚠` es ceguera («no se pudo mirar»). No son lo mismo y salen con
nombres distintos.

## `ops/dev/sondeo-transferencias.sh` — ¿tu estado dice A DÓNDE fue cada transferencia?

```sh
cd ~/Projects/finanzas-control
sh ops/dev/sondeo-transferencias.sh            # qué carpetas hay
sh ops/dev/sondeo-transferencias.sh _cuentas/santander/captacion
```

Las transferencias de salida que quedan «por declarar» sólo dicen `PAGO TRANSFERENCIA SPEI HORA …`:
POR DÓNDE salió el dinero, no A DÓNDE. El lector toma un renglón por movimiento y tira los renglones
sin fecha ni importe. Si el banco imprime debajo `ENVIADO A …`, `A LA CUENTA …`, `AL CLIENTE …` o
`CONCEPTO …`, ese dato está en el PDF y la ingesta lo tira. Esto **cuenta** cuántas transferencias de
salida traen esos renglones y qué forma tienen (`a la cuenta #`, `al cliente ·`), y lo mismo para los
demás movimientos como CONTROL. La línea «LO QUE DECIDE D4» es la que importa (recibo 0325).

Misma doctrina que `sondeo.sh`: no ingiere, no escribe, no abre una base, no toca una categoría; el
camino (texto u OCR) se mide; cada estado se rotula con su periodo. **La salida son sólo conteos y
formas sobre un vocabulario cerrado: se le puede pasar al agente entera.**

## `ops/transferencias.sh` — A DÓNDE fue cada transferencia y QUIÉN te pagó (recibos 0327 y 0332)

```sh
sh ops/transferencias.sh rellenar      # una vez: cuántas trae (no escribe)
sh ops/transferencias.sh rellenar ya   # …y guardarlas en el libro
```

Lo que el sondeo midió (D4 = a), ya leído: desde el recibo 0327, la ingesta de `santander-débito` guarda
lo que el estado imprime DEBAJO de cada transferencia —el banco, los **últimos 4 dígitos**
de la cuenta, a quién y el concepto— en una tabla aparte (`transferencia_detalle`); desde el 0332
también la de las ENTRADAS SPEI (QUIÉN te pagó: el renglón `DEL CLIENTE`), y cada fila dice su
`lado`. La descripción
del movimiento no cambia, así que tus reglas y overrides siguen casando igual. **No se guarda** la
cuenta entera, el RFC ni la clave de rastreo (sólo si había una). `rellenar` lo lee de los estados
YA ingeridos sin re-ingerir nada (texto u OCR, como la ingesta) y ata cada detalle a su movimiento;
`ya` escribe, y correrlo otra vez no duplica.
**La salida son sólo conteos: se le puede pasar al agente entera.**

## `ops/ordenar.sh` — repartir los PDFs a la carpeta de su banco

```sh
cd ~/Projects/finanzas-control
sh ops/ordenar.sh              # vacía _bandeja/ a la carpeta de cada banco
sh ops/ordenar.sh ver          # lo mismo, pero sólo MUESTRA
sh ops/ordenar.sh separar      # MUESTRA qué cuentas bajarían a su carpeta
sh ops/ordenar.sh separar ya   # las baja de verdad
```

### `separar` — un viaje de una sola vez

Tus dos cuentas de débito de Santander vivían en la MISMA carpeta: a una tarjeta se le
conservaba su nombre en la ruta y a una cuenta se le tiraba. Con las dos juntas, cada mes tenía
dos archivos para el mismo (carpeta, mes), y el plan de carga —que con razón **no elige cuál**—
los detenía a todos. **No eran dos archivos peleando por un mes: eran dos cuentas compartiendo
carpeta.** `separar` baja cada una a su carpeta y la ambigüedad deja de existir; lo nuevo ya se
archiva así solo.

**Nadie elige y nada se abre.** A qué cuenta pertenece cada documento lo dice su propio NOMBRE,
que es metadato: separar tus documentos no abre ninguno. Lo que el nombre no nombra no se mueve,
y se te dice cuántos y por qué. `separar` sin la palabra `ya` no toca un byte.

**No es un re-acomodo del árbol, a propósito.** Sólo baja un nivel, sólo dentro de
`_cuentas/<banco>/`, y sólo si el nombre nombra una cuenta de ESE banco. Las carpetas de tarjeta
no se mueven: para Amex son las referencias que permiten distinguir, en memoria y sin imprimir
el identificador, la principal de `Amex2`. Si ese cruce no es único, `ordenar` deja el PDF en la
bandeja y nombra el rechazo.

Después: `sh ops/cargar.sh` — vas a ver una línea por mes y por cuenta, en vez de la cifra
detenida.

## `ops/documentos.sh` — pólizas y contratos al registro (SPEC-finanzas§documentos-2)

```sh
cd ~/Projects/finanzas-control
sh ops/documentos.sh             # qué hay y qué sigue (no escribe)
sh ops/documentos.sh ordenar     # bandeja → carpeta → registro
sh ops/documentos.sh registrar   # lo que ya pusiste en su carpeta
sh ops/documentos.sh retirar 3   # saca el #3 del registro
sh ops/documentos.sh vencidos    # qué venció, por sujeto
sh ops/documentos.sh leer 3      # lee el #3, campo por campo
sh ops/documentos.sh leer 3 ocr  # ídem, si es un escaneo
```

Tirá las pólizas y los contratos en `data/documentos/_bandeja/` sin renombrar (es una bandeja
APARTE de la de estados de cuenta, a propósito: el mapa de cobertura contaría una póliza como un
estado que no cuadra). `ordenar` te **propone** el tipo de cada uno por lo que dice el papel —en
todas sus páginas— y te pregunta; si confirmás el tipo y de qué seguro, préstamo, renta, tarjeta o
ingreso es (un seguro nuevo lo podés dar de alta ahí mismo), lo mueve a su carpeta
(`seguros/<etiqueta>/`, `prestamos/…`, `renta/…`, `tarjetas/<carpeta-de-sus-estados>/`, `nomina/…`)
y lo registra por su huella. **Lo que no clasifica con certeza se queda en la bandeja y te dice
por qué**: dos tipos o ninguno, sin capa de texto, sin sujeto. Si lo pusiste vos en su carpeta,
`registrar` lo toma de ahí (la carpeta dice de quién es; el tipo lo confirmás o lo elegís).

**Los nombres de archivo salen sólo en tu pantalla** (pueden llevar un folio): por eso `ordenar` y
`registrar` no corren sin terminal. `retirar` deja huella, borra las marcas de verificación que
citaban ese documento y **no toca el archivo**. El checklist y `verificar --plan` (sección D) te
cuentan los registrados «sin leer», con su `#`.

**`leer <#>`** (PR 4) lee un documento registrado: por cada campo de su tipo (la prima, la vigencia,
la suma asegurada…; la tasa, el plazo y el día de pago de un crédito; la renta, su día y el fin del
contrato) te **muestra en tu pantalla** el valor que propone el papel y vos contestás `s`; si el
papel trae varios candidatos te da la lista numerada y elegís (`0` = no lo trae). Lo confirmado se
escribe por las mismas puertas que si lo teclearas (`set-*` y `verificar marcar`), queda
**verificado con la fuente del papel** (`poliza` o `contrato`) y la marca se fecha con el
**documento** (inicio de vigencia, disposición o firma), no con hoy. Un PDF de imagen se lee sólo
si lo pedís: `leer <#> ocr` (y `dpi 400` si sale dudoso); un valor que el OCR leyó con duda te lo
pregunta dos veces. Lo que no confirmás queda como hueco y se cierra tecleándolo
(`sh ops/verificar.sh`). Ningún valor sale de tu pantalla y no se aprende nada en `perfiles.json`.

## `ops/perfil.sh` — registrar el lado del INGRESO (SPEC-PL fase E)

La invocación real no cabe en una terminal de ~56 columnas (sólo
`node scripts/onboarding-mantenimiento.mjs` son 41 caracteres) y al pegarla se parte en dos.
Este guion pregunta campo por campo — así los montos tampoco quedan en el historial del shell.
Una línea por vez:

```sh
cd ~/Projects/finanzas-control
git pull
ops/perfil.sh migrar
ops/perfil.sh ingreso
ops/perfil.sh prestacion
ops/perfil.sh ver
```

`migrar` corre una vez (crea las tablas). `ingreso` y `prestacion` se repiten: una corrida por
persona y una por prestación. `ver` es la lista leak-safe (etiquetas y marcas, ni un peso) — es
lo único de acá que puede volver entero al agente.

**Qué conviene tener a mano antes de empezar** (Enter vacío = "no lo declaro", y un campo no
declarado queda AUSENTE, nunca en cero):

- *ingreso*: una etiqueta por persona · si el número que tenés es el BRUTO (modalidad `modelo`)
  o el NETO de un recibo real (modalidad `observado`) · día de pago · fecha de ingreso al
  trabajo · días de aguinaldo · días de vacaciones · % de prima vacacional · qué % del aguinaldo
  va al préstamo · de qué papel salió (`recibo-nomina`, `carta-oferta` o `declarado`).
- *prestación*: etiqueta · de quién es · tipo (`fondo_ahorro`, `vales`, `prima_vacacional`,
  `bono`) · qué le hace al dinero (`entrada-real`, `transferencia-interna`, `reduce-vida`,
  `latente`) · monto o porcentajes · cadencia · desde qué mes · a qué cuenta acumula (tiene que
  existir ya en el modelo) · y para un fondo de ahorro, si el neto que declaraste YA descuenta
  el aporte o lo incluye.

Las tres primeras (etiqueta, modalidad y el monto que corresponde) son obligatorias; el resto se
puede completar después, corriendo el mismo comando otra vez.

## `ops/metas.sh` — tus metas de ahorro (SPEC-finanzas§horizontes-H2)

```sh
cd ~/Projects/finanzas-control
sh ops/metas.sh ver     # qué metas hay, en qué orden y estado
sh ops/metas.sh nueva   # crear una, o cambiar una que ya existe
```

- Pregunta campo por campo; **Enter vacío = no lo declaro** (o, sobre una meta que ya existe, no lo
  cambio). Una meta sin objetivo es válida: se dice «sin objetivo», nunca se rellena con cero.
- **El objetivo no va en la línea de comandos**: el guion lo manda por STDIN (no queda en el
  historial ni en `ps`).
- `depende de` y `cuenta` tienen que EXISTIR ya (`ver` las lista); una meta nueva nace `activa`;
  `estado` acepta `activa | pausada | cerrada`; dos metas no comparten el mismo lugar (`orden`).
- `ver` es leak-safe: del objetivo sólo dice si está declarado, jamás cuánto.

## `ops/gasto.sh` — decir qué le pasa al dinero de un gasto fijo (SPEC-FINANZAS§2)

El hermano de `ops/perfil.sh`, del lado del EGRESO. Una línea por vez:

```sh
cd ~/Projects/finanzas-control
sh ops/gasto.sh ver     # qué gastos fijos hay y qué declaró cada uno
sh ops/gasto.sh fijo    # dar de alta o completar uno
```

**Para qué sirve, en una frase**: para que tu plan de retiro no se registre igual que la
manutención de un dependiente. Los dos SALEN de la cuenta del mes, pero el primero **sigue
siendo tuyo** y el segundo no. Eso lo dice `clase de flujo`:

- `gasto-real` — sale y **se consume** (renta, manutención, colegiatura, servicios).
- `transferencia-interna` — sale y **acumula** en una cuenta tuya (PPR, ahorro programado).
  Pide además a qué cuenta: tiene que EXISTIR ya en el modelo (`sh ops/gasto.sh ver` te las
  lista). Acumular en una cuenta inventada crea patrimonio que ninguna otra salida suma, así
  que se rechaza.

La última pregunta es el **día de pago** (1-31, D4 de `SPEC-tablero§14-H`): con él, el gasto fijo
aparece en la agenda de «Pagos y deuda» en su fecha en vez de quedar «sin fecha». Enter vacío = no
lo declarás. El de un préstamo va por `set-prestamo --dia-pago` (con él, su mensualidad entra al
veredicto del mes).

`ver` es leak-safe (etiquetas, clases y nombres de cuenta; ni un peso) y es lo único de acá que
puede volver entero al agente. Imprime SIEMPRE el efecto de cada fila, **incluida la negativa**:
una fila que no declaró su clase no se lee «gasto-real por default», se lee «no lo dijo».

Si `ver` se queja de que faltan tablas, corré `ops/perfil.sh migrar` una vez.

### De dónde te va a llegar este comando

`node scripts/categorizar.mjs` te lo va a nombrar solo. Cuando un movimiento diga «retiro» sin
nada que lo corrobore, **no se cuenta como retiro de cajero**: en español la misma palabra
nombra el cajero y el plan personal de retiro, y cuál de las dos es depende del DESTINO del
dinero, que no está en la descripción. Queda pendiente, se te dice cuántos son, y la línea de
arriba es la puerta. Lo declarás **una vez** y vale para todos los meses.

## `ops/quitar.sh` — sacar del modelo una tarjeta que nunca debió entrar (recibo 0252)

```sh
cd ~/Projects/finanzas-control
sh ops/quitar.sh tarjeta <etiqueta>      # MUESTRA qué tocaría; no escribe nada
sh ops/quitar.sh tarjeta <etiqueta> ya   # la quita de verdad
```

**Quitar no es retirar.** `retirar` (`onboarding-mantenimiento retirar`) deja la tarjeta en el
modelo y la esconde: es reversible y es para una tarjeta REAL que cancelaste. Quitar la **saca**:
es para un registro de prueba. Por eso es más estricto y se NIEGA, sin escribir un byte, si:

- de ella cuelgan **estados, aserciones o movimientos** (por su institución) o una **declaración**
  tuya — eso es una tarjeta, no un residuo;
- el **store tiene cambios sin materializar**: quitarla re-proyecta y los aplicaría también. Te
  dice cuáles (`pendiente en el store: tarjeta/<x> [columna]`); materializalos con
  `node scripts/onboarding-modelo.mjs` y repetí.

La vista dice qué slots del store deja de leer y de qué sesiones venían, cuántas tarjetas quedan,
qué marcas de verificado y qué baja de `retirar` borra, y cuántos snapshots la nombran (ésos NO se
tocan: son historia). El store sigue **append-only**: la baja es una sesión nueva.

## `ops/categorias.sh` — enseñarle a la categorización lo que sólo vos sabés (recibo 0236)

La taxonomía (`taxonomy.json`) sólo sabe lo genérico. Lo de TU hogar —con qué importes pagás la
renta, cómo se llama a quién le transferís— no puede ir a un archivo trackeado. Va a
`data/categorizacion-local.json` (gitignored, 0600), que se evalúa ANTES de la taxonomía. Una
línea por vez:

```sh
cd ~/Projects/finanzas-control
sh ops/categorias.sh ver          # tus reglas y cuántos movimientos captura cada una
sh ops/categorias.sh renta        # las tandas FIJAS de retiro sin tarjeta → vivienda
sh ops/categorias.sh manten       # el mantenimiento por transferencia, por su importe
sh ops/categorias.sh regla        # cualquier otra (una contraparte, una cuenta tuya)
sh ops/categorias.sh cuenta-propia # una CUENTA TUYA, por su terminación → traspaso
sh ops/categorias.sh quitar       # borrar una regla (c2 = la cuenta propia #2)
sh ops/categorias.sh grupos       # LO QUE FALTA, por grupos, el que más pesa primero
sh ops/categorias.sh medir        # cuánto subiría la cobertura con los primeros grupos
sh ops/categorias.sh sueltas      # las transferencias que ningún grupo junta, de a una
sh ops/categorias.sh pendientes   # gastos sin categoría, incluidos los de tarjeta
sh ops/categorias.sh formas       # QUÉ FORMA tienen las transferencias por declarar (conteos)
sh ops/categorias.sh liquidacion  # marcar la liquidación como ingreso extraordinario
sh ops/categorias.sh finiquito    # marcar el finiquito como ingreso extraordinario
sh ops/categorias.sh probar       # cuánto cubre todo, SIN escribir
sh ops/categorias.sh aplicar      # escribir la categorización en el ledger
```

- **Cada regla se SIMULA antes de guardarse**: cuántos movimientos capturaría, de qué categoría
  se los quita y cuántos por mes. Una regla de renta o de mantenimiento tiene que dar ~uno o dos
  por mes; si da cero o da treinta, no la guardes. Se guarda sólo si contestás `s`.
- **Los importes los tecleás vos y no quedan en el historial del shell** (el guion los pregunta).
  Un retiro sin tarjeta de OTRO importe sigue siendo efectivo para gastar.
- **Contrato de lado**: una regla no puede mandar un cargo a una categoría de ingreso ni un abono a
  una de gasto; se rechaza al escribirla.
- `liquidacion` y `finiquito` no escriben reglas: escriben UN override por movimiento
  (`data/reclasificaciones.json`, por `linea_hash`) con `scripts/reclasificar.mjs`. Ahí sí salen
  descripciones, a TU terminal.
- `ver` es leak-safe (categorías, lados, carpetas y conteos; ni el texto de una regla ni un peso).
- **`formas` (recibo 0326) sólo cuenta**: los cargos POR DECLARAR (`lado-contradicho:
  ingreso.transferencia`, el mismo número de `probar`), sus gemelas OCR (`SPEl`, `SPE|`…) y los
  `pago transf` sin spei; su forma (vocabulario cerrado, `#` = número, `·` = otra palabra), sus
  señales y qué camino las absorbe (`grupos` o `sueltas`). `formas abonos`, lo mismo de lo que entra.
  Sólo lectura, sin una descripción ni un importe: la salida se le puede pasar al agente.
  La plantilla sintética de lo que podés declarar está en `docs/categorizacion-local.ejemplo.json`.
- **`grupos` es la sesión de grupos (P2)**: lo que quedó sin categoría, juntado por la primera
  palabra que NOMBRA algo (el comercio, o el beneficiario después de `transferencia a`) o, si el
  banco no imprime a nadie, por el IMPORTE que se repite en la misma cuenta. Ves cuánto pesa,
  ejemplos, la regla que se escribiría y qué capturaría hoy; contestás con el NÚMERO de la
  categoría (nunca hay una sugerida), Enter salta, `x` parte el grupo por la palabra que sigue,
  `q` sale. Si la regla le quitaría movimientos a otra categoría, te pregunta antes de guardar.
  Cada respuesta queda escrita en el acto (la regla en el archivo local; lo saltado y lo partido
  en `data/categorizacion-grupos.json`, que guarda huellas, no nombres): salís cuando quieras y
  `grupos` sigue donde quedó. `grupos montos` muestra importes; `grupos todos` vuelve a mostrar
  lo saltado. Al terminar, `aplicar` lleva tus reglas al ledger.
- **El DESTINO de una transferencia de salida (recibo 0328).** Lo que el estado imprime debajo
  (`sh ops/transferencias.sh rellenar ya`, recibo 0327) decide solo, sin que escribas nada: si la
  terminación es de una de TUS TARJETAS (la imprimen sus estados) es pago a deuda; si es de una
  cuenta que declaraste con `cuenta-propia` es traspaso; si no, el CONCEPTO que tecleaste se lee con
  la taxonomía (`RENTA` → vivienda). En los dos primeros casos la entrada del mismo pago en la otra
  carpeta deja de contarse como ingreso. **Nunca pisa lo tuyo**: una regla local o una corrección
  ganan siempre. Lo que va a un TERCERO sigue por declarar: la sesión de grupos lo junta por
  DESTINATARIO, pero sólo en la pantalla de la app (`sh ops/app.sh abrir` → categorizar), que es
  donde se ve el nombre; ahí contestar marca cada movimiento (una corrección por fila, no una
  regla). La terminal sólo cuenta esos grupos.
- **`cuenta-propia`** pregunta la terminación (los 4 dígitos de «CUENTA» en el detalle) y, si esa
  cuenta está en el ledger, su carpeta (así la entrada del traspaso también se mueve; sin carpeta
  es una cuenta fuera del ledger). Simula qué cambiaría, sólo en conteos, y guarda con `s`. `ver`
  la lista sin la terminación (`ver --textos`, en TU terminal, sí la dice).

## `ops/etiquetas.sh` — para quién fue y quién lo hizo, sin tocar la categoría (recibo 0346)

La categoría dice QUÉ fue un gasto; estas dos etiquetas dicen PARA QUIÉN (beneficiario, hoy
`padres`) y QUIÉN lo hizo (atribución: `propia` o `hermano`). Son ORTOGONALES: marcar una no
mueve la otra ni la categoría, y el total de la tarjeta no cambia — los totales filtrados son un
subconjunto que vos asignás a mano, con la base intacta impresa al lado. Viven en
`data/etiquetas.json` (gitignored, 0600), por `linea_hash`, con el mismo acto protegido
(simular → token → guardar) que las correcciones. La MISMA pantalla está en la app
(`sh ops/app.sh abrir` → «etiquetas» desde la portada), con la misma simulación antes de guardar:

```sh
cd ~/Projects/finanzas-control
sh ops/etiquetas.sh              # la cola: todas las filas, las de mayor peso primero
sh ops/etiquetas.sh padres       # sólo las marcadas para padres
sh ops/etiquetas.sh hermano      # sólo las atribuidas al hermano
sh ops/etiquetas.sh mias         # sólo las tuyas
sh ops/etiquetas.sh sin-asignar  # las que aún no tienen etiqueta (siempre visibles)
sh ops/etiquetas.sh estado       # qué hay, sin preguntar nada
sh ops/etiquetas.sh quitar <hash> # saca todas las etiquetas de una fila
```

- En la cola, por fila: `p` = padres · `m` = mía · `h` = hermano · `p h` = ambas · `x` = sin
  asignar · ENTER salta · `q` sale. Los nombres son un catálogo CERRADO: otra palabra no entra.
- **El rol «adicional» de una tarjeta NO atribuye nada**: esas filas nacen SIN ASIGNAR hasta que
  vos lo digás. El export trae una columna de titular por fila que la ingesta DESCARTA
  (`scripts/lib/ingesta-adaptador.mjs`): la atribución automática es trabajo futuro, no de esta
  vía. Nada de esto infiere un reembolso, una deuda del hermano ni un gasto neto.

## `ops/formulario.sh` — que ELLA lo llene desde su teléfono (SPEC-PL§N1)

Lo mismo que pregunta `ops/perfil.sh`, pero en una página que se abre en su teléfono. Una línea
por vez:

```sh
cd ~/Projects/finanzas-control
ops/formulario.sh abrir pareja     # publica, escucha, y limpia al salir
ops/formulario.sh estado           # ¿está encendido? ¿está publicado?
ops/formulario.sh cerrar           # por si quedó algo vivo
ops/formulario.sh papel            # regenera docs/form-nomina.md para imprimir
```

`abrir` imprime la dirección que le pasás a ella (`http://titulars-macbook-air:8099`, sólo dentro
de tu tailnet). **Se apaga solo en cuanto ella envía**, y también solo tras una hora SIN señales de
vida (cargar la página cuenta como señal; el techo son 2 h). Ctrl-C también lo cierra y despublica. Mientras corre, tu terminal te va diciendo qué
campos entraron — nombres de campo, nunca montos.

Lo que ella no ve: ningún id del modelo. La etiqueta (`pareja`) la fijás vos al encender.
Lo que entra queda con `fuente=declarado` (se registra, **no** verifica): es su palabra. Cuando
tengas el recibo de nómina al lado, repetí el campo por `ops/perfil.sh` con
`--fuente recibo-nomina`, que sí verifica.

Antes de encenderlo conviene que `pareja` ya exista como participante del modelo — si no, el
receptor te avisa: las tarjetas entrarían sin dueño.

`ops/formulario.sh huecos` **se retiró** (D-8, recibo 0319): publicaba en la tailnet una página de
huecos. Hoy los huecos se cierran en UNA superficie, el paso «Confirmar un dato» de Tu registro (abajo); el subcomando
sólo te dice eso y sale con 2.

## `ops/huecos.sh` — atajo a «Confirmar un dato», un paso de Tu registro

Confirmar un dato es un paso de «Tu registro» en la app local (FIC-100: `/huecos` ya no existe y redirige ahí).
Este guion abre la app y te dice dónde está el paso; encender, no levantar dos, apagar comprobando y negarse ante el
puerto de otro lo hace `ops/app.sh`, el mismo de siempre:

```sh
cd ~/Projects/finanzas-control
sh ops/huecos.sh abrir     # abre la app; el paso está en «Tu registro»
sh ops/huecos.sh estado    # lo mismo que sh ops/app.sh estado
sh ops/huecos.sh cerrar    # lo mismo que sh ops/app.sh cerrar
```

Lo que la pantalla hace: arriba, **en qué puedes confiar hoy** (un renglón por panel, con su
nombre, y cada uno filtra la lista); abajo, los datos por confirmar agrupados por cosa, la marca
más vieja primero, con su edad, por qué se piden y qué paneles sostienen. Cada uno se cierra por
su camino —**confirmar** el valor que ya está (lo ves y eliges de qué papel sale; no se re-teclea),
**escribir** el que falta, o **leerlo de un estado de cuenta** (eliges el documento y el renglón)—
y **todo se simula antes de guardarse**: ves qué se escribiría y cuánto cambia la cuenta de
verificados, y sólo entonces «Guardar». Si el libro o el documento cambiaron entre simular y
guardar, no se escribe nada y te lo dice. Los guards son los de `sh ops/verificar.sh` (el mismo
carril de escritura).

Los montos se ven en esa pantalla (la cookie de la app es el permiso); tu terminal no ve ninguno.
`abrir montos` se sigue aceptando, pero ya no hace falta.

## `ops/app.sh` — la app local: categorizar con pantalla (SPEC-app-local, recibos 0256 y 0335)

Las tareas de `sh ops/categorias.sh` que hoy se teclean, con pantalla: la **sesión de grupos** y
sus **colas** (pendientes, sueltas, liquidación, finiquito, boda), la **vivienda** (el total del mes y el mes
ambiguo), **tus reglas** y **aplicar al libro** (probar y aplicar; la portada dice si queda algo
pendiente de aplicar, recibo 0335). Escribe por
las MISMAS funciones que la terminal —hay pruebas que contestan lo mismo por los dos lados y
comparan los bytes—, así que es la misma escritura con otra cara. Una línea por vez:

```sh
cd ~/Projects/finanzas-control
sh ops/app.sh abrir     # levanta, entra y abre el navegador
sh ops/app.sh estado    # ¿está encendida? ¿es la nuestra?
sh ops/app.sh cerrar    # apagarla
```

**Se entra UNA vez por la URL que abre `abrir`.** Esa URL lleva una entrada de un solo uso que te
deja una cookie de sesión; sin la cookie, **toda** página contesta 403 —también la portada—, así
que un `curl` cualquiera o un programa que «mire qué dice la app» no ve nada. Si cerraste el
navegador, `sh ops/app.sh abrir` otra vez: reconoce la app encendida y te da una entrada nueva sin
levantar un segundo servidor.

**Abre en el Tablero del hogar** (recibo 0303), que ya trae sus cuatro gráficas (la vieja
`/graficas` se retiró y lleva al tablero, recibo 0318). Las tareas de categorizar y «ya lo pagué»
están a un enlace, arriba a la izquierda; el botón «apagar la app» sigue arriba a la
derecha.

**Los montos están a la vista en ESA pantalla** (decisión D2): fecha, hora, importe y descripción
completa en cada fila, porque reconocer una transferencia es eso. La portada no lleva cifras, y la
terminal donde corre la app tampoco: ve `método ruta → código` y nada más.

**Nada se guarda sin simularse antes.** Tocar una categoría simula la regla sobre el ledger entero
(cuántos movimientos gana, a quién se los quita, cómo queda la cobertura); el botón de guardar
aparece recién ahí y está atado a lo que viste: si el ledger o tus archivos cambian antes de
apretarlo, se niega (409) y no escribe nada. Si la regla le quita movimientos a otra categoría, el
único botón es **«guardar igual (segundo sí)»**. El sistema nunca sugiere una categoría.

**Es sólo de esta Mac**: `127.0.0.1`, sin tailnet, sin teléfono, sin JavaScript, sin API. Se apaga
de tres formas —Ctrl-C, el botón de la página, `cerrar`— y `cerrar` **comprueba** que el puerto
quedó libre. Lo que la app NO hace todavía (corregir un mes, cargar) lo dice su portada con el
comando de siempre. Usala en un navegador sin extensiones.

## `ops/tablero.sh` — el tablero en TU teléfono, siempre (SPEC-tablero§14-J)

La puerta permanente: el MISMO receptor de «Pagos y deuda» (`onboarding-formulario.mjs --tablero`)
en `127.0.0.1:8095`, levantado por **launchd** cuando inicias sesión y relanzado si se cae, y
publicado SÓLO a tu tailnet con `tailscale serve --http` (jamás Funnel). El teléfono lo ve
**mientras la Mac esté encendida**; enrolado una vez, lo reconoce hasta que la sesión caduque
(90 días, o 30 sin uso) o la revoques. **Sólo lectura**: el teléfono mira, no marca nada.

```sh
cd ~/Projects/finanzas-control
sh ops/tablero.sh instalar      # una vez: launchd la levanta y la publica
sh ops/tablero.sh enrolar       # abre 2 min para enrolar TU teléfono
sh ops/tablero.sh estado        # ¿encendida? ¿publicada? ¿algo raro?
sh ops/tablero.sh sesiones      # los teléfonos enrolados
sh ops/tablero.sh revocar 1     # corta una sesión (o: revocar todo)
sh ops/tablero.sh reiniciar     # tras un git pull
sh ops/tablero.sh apagar        # la apaga y despublica, COMPROBADO
sh ops/tablero.sh desinstalar   # apagar + quitar de launchd + revocar
```

**Quién publica.** `instalar` sólo genera el LaunchAgent (desde
`ops/com.finanzas-control.tablero.plist.plantilla`, con la ruta de ESTE checkout) y lo carga. La
regla de `serve` la pone el envoltorio `scripts/tablero-siempre.sh` cuando el receptor ya escucha,
y la quita en su `trap` al apagarse o al caerse. Si `tailscale` no está `Running` con MagicDNS y tu
cuenta, no se publica nada. `estado` sale ≠ 0 si ve una regla COLGANTE (publicada sin nadie
detrás), una regla que no apunta a `127.0.0.1`, el 8095 en manos de otro proceso, o CUALQUIER
entrada de Funnel. `apagar` deja el plist: vuelve al iniciar sesión (`desinstalar` para que no).

**Enrolar** es un acto en dos máquinas: en la Mac, `enrolar` imprime un código que vale 2 minutos
y UNA vez; en el teléfono, abres la URL que dio `instalar` y lo tecleas. La Mac dice
`enrolado: <tu teléfono>`. Tres códigos errados cierran la ventana (la puerta sigue viva). La
sesión queda atada a ESE teléfono: la misma cookie desde otro aparato se niega.

**Si pierdes el teléfono:** `sh ops/tablero.sh revocar todo` en la Mac, y quítalo de la tailnet en la
consola de Tailscale (la palanca más fuerte: el camino muere al instante).

### Lo que haces TÚ, una vez, en tu Mac (en este orden)

1. `cd ~/Projects/finanzas-control && git pull` — con este cambio en `main`.
2. Que `tailscale status` conteste en tu terminal. Si no, instala la CLI desde la app de Tailscale.
3. `sh ops/tablero.sh instalar` — al final imprime la URL del teléfono, `http://<tu-Mac>:8095/`.
4. En el teléfono, con la app de Tailscale encendida, abre esa URL en Safari: tiene que decir
   «Este dispositivo no tiene sesión». (Guárdala en favoritos; la URL no lleva ningún secreto.)
5. En la Mac: `sh ops/tablero.sh enrolar`. Teclea el código en el teléfono antes de 2 minutos. La
   Mac imprime `enrolado: …` y el teléfono muestra el tablero.
6. `sh ops/tablero.sh estado` — tiene que decir `receptor: ENCENDIDO`, `tailnet: PUBLICADA`,
   `funnel: ninguna entrada`, `sesiones vivas: 1`, y salir 0.
7. Lo que las pruebas no pueden medir sin tu Mac (cada uno, una vez):
   - **que se relanza sola:** `kill -9 $(lsof -nP -tiTCP:8095 -sTCP:LISTEN)`, espera ~15 s y
     `sh ops/tablero.sh estado` vuelve a decir ENCENDIDO y PUBLICADA (con otro PID);
   - **que la Mac no duerme con corriente:** `pmset -g assertions | grep -i caffeinate` muestra
     el candado `PreventSystemSleep` mientras la puerta corre.
8. **Energía (D-F):** con corriente no duerme; una laptop con la tapa cerrada y sin pantalla
   externa duerme igual, y entonces el teléfono no la ve. Es conducta, no un guion.

### Las DOS ediciones de tu consola de Tailscale (§14-J-5) — DESPUÉS del paso 6

Las haces tú, en la consola de administración → *Access controls* (el policy file). El repo no las
hace y ningún agente toca Tailscale. Hazlas con el teléfono ya enrolado: si la ACL corta algo, lo
ves enseguida desde el mismo teléfono.

**1 · La ACL del teléfono (D-D).** Las ACL niegan por default y no tienen regla de «negar»: el
8095 se cierra NO ABRIÉNDOLO. Si tu policy file tiene la regla inicial que permite todo
(`"src": ["*"]` → `"dst": ["*:*"]`), reemplázala así (las IP salen de la consola → *Machines*;
nunca por tag: un aparato con tag no trae la identidad de Serve y la puerta lo niega):

```jsonc
"hosts": {
  "mac-tablero": "<IP tailnet de la Mac>",
  "telefono":    "<IP tailnet del teléfono>",
},
"acls": [
  {"action": "accept", "src": ["*"], "dst": ["*:1-8094", "*:8096-65535"]},
  {"action": "accept", "src": ["telefono"], "dst": ["mac-tablero:8095"]},
],
"tests": [
  {"src": "telefono", "accept": ["mac-tablero:8095"]},
  {"src": "<IP tailnet de otro aparato tuyo>", "deny": ["mac-tablero:8095"]},
],
```

Si ya tienes reglas propias, el principio es el mismo: **ninguna regla puede cubrir
`mac-tablero:8095` salvo la del teléfono** (con `grants` es igual); el bloque `tests` es el juez y
la consola no guarda si falla. Al guardar, recarga el tablero en el teléfono: tiene que seguir
abriendo. Si no abre, lo primero es que el teléfono hable por su IPv6 de la tailnet: agrégala como
segundo alias en el `src` de la segunda regla y en `tests`.

**2 · Quitar el atributo `funnel` (D-E).** Busca en `nodeAttrs` la entrada
`{"target": ["autogroup:member"], "attr": ["funnel"]}` y quita `"funnel"` de `attr` (si era el
único, quita la entrada entera). Se verifica LEYENDO el policy file —que ningún `attr` nombre
`funnel`—, no corriendo Funnel para ver si falla.

**Opcional:** renombrar la Mac a algo neutro en la consola (la URL lleva su nombre), y dejar puesta
la caducidad de llave del teléfono (180 días): es una segunda caducidad, de la red.

## `ops/instalar-icono.sh` — el icono del Escritorio (lo corres TÚ, una vez)

Pone en tu Escritorio **«finco»** (verde, tres barras): la app local, la misma que `sh ops/app.sh
abrir`. **«Los Huecos» ya no tiene icono propio** (recibo 0319): es un paso de Tu registro en «finco». Si
te quedó el viejo en el Escritorio, sigue funcionando (abre «finco» en Tu registro) y lo
puedes quitar.

**Si tu Escritorio todavía dice «Finanzas»** (el nombre de antes, hasta el 2026-12-01), reinstala
el icono desde la **carpeta de uso**, ya en una versión que traiga este instalador (orden y pasos:
`releases/README.md`, «Carpeta de uso»); quita el `Finanzas.app` viejo y deja `finco.app`:

```sh
cd ~/Projects/finco && sh ops/instalar-icono.sh
```

Desde una carpeta que no esté en una versión instalada el instalador se niega y dice cómo llegar.

Si lo tenías en el Dock, quita el viejo de ahí y vuelve a fijar el nuevo. Sólo cambió el nombre que
ves: los comandos siguen igual y los datos siguen en la carpeta en la que vivan (tras mudar a la carpeta de uso, ahí).

Es lo único de este repo que escribe fuera del proyecto, así que **no se instala solo**: lo corres
tú, a propósito.

```sh
cd ~/Projects/finanzas-control
sh ops/instalar-icono.sh                  # pone «finco»
sh ops/instalar-icono.sh quitar           # lo saca (y el viejo, si está)
sh ops/instalar-icono.sh quitar huecos    # sólo el viejo «Los Huecos»
```

**Para dejarlo en el Dock**: con la app abierta, clic derecho en su icono del Dock → Opciones →
Mantener en el Dock. O arrastrá `finco.app` del Escritorio al Dock.

**Qué es**: por icono, una carpeta `.app` con un guion adentro, un `Info.plist` y un icono. Sin
Automator, sin instalar nada, sin pedirte permisos. Se tira a la papelera y no queda rastro.

**La ventana propia (recibo 0446).** Con `swiftc` (viene con `xcode-select --install`), el
instalador compila `scripts/ventana-mac/` y «finco» se abre en SU ventana, con icono en el Dock y
menú: **Novedades**, **Apagar finco (⌘Q)**, copiar y pegar, Recargar (⌘R), Atrás y Adelante, y
**Ir** con los cuatro destinos de la barra en **⌘1 a ⌘4** y **Buscar versión nueva** (⇧⌘U). Cerrar la ventana la deja en el Dock
con la app encendida; **⌘Q apaga el servidor** (`sh ops/app.sh cerrar`). La ventana recuerda tamaño
y posición. Si el reloj de 60 minutos o de 4 horas apagó el servidor, la
ventana NO lo vuelve a encender sola (los relojes conservan su sentido): lo enciende cuando vuelves,
al activar finco, con ⌘R, ⌘1 a ⌘4 o un clic que falla, y regresa a la misma página (o a la que
pediste). El botón de la página («apagar la app») hace lo mismo que ⌘Q: apaga el servidor y cierra
la ventana. Los enlaces externos abren en tu navegador; subir un PDF, descargar y
guardar usan los paneles de la Mac. El enlace de entrada, de un solo uso, lo lee la ventana de la
salida de `ops/app.sh abrir` y no queda en argumentos ni en el log. El paquete declara la
**versión instalada** (la de `sh ops/version.sh estado`; sin registro dice `0.0.0`). Tras instalar o volver de
versión desde la ventana, ésta rehace el paquete con la versión que quedó y se vuelve a abrir sola; si no
puede compilar la ventana nueva, no toca el paquete y lo dice. **Sin `swiftc`
(o si no compila) el instalador lo dice y deja el lanzador de siempre**, que abre el navegador.
The window also ships `datos` (`scripts/datos.mjs`): «Exportar mis datos» and «Importar» of «Tu registro», from the window only.
Falsador de la ventana: `sh tests/herramientas/falsar-ventana-mac.sh` (sólo en una Mac).

**Doble clic dos veces NO levanta dos servidores.** Si ya está encendida, el icono sólo te abre
la ventana (o el navegador, sin `swiftc`) — es la misma regla de `sh ops/app.sh abrir`, no una copia.

**Para apagarla**: ⌘Q (con la ventana propia) o el botón de la propia página («apagar la app»,
arriba en la portada y el tablero de «finco»). Con el lanzador de navegador, sólo el botón.
`sh ops/app.sh cerrar` sigue siendo el camino desde la terminal.

**Si no arranca, te lo dice** con una ventana de alerta que incluye el motivo y dónde está el
log. Nunca te deja mirando una ventana vacía sin saber qué pasó.

**Montos**: «finco» los muestra en su pantalla (como `ops/app.sh`, decisión D2).

**Si movés el repo de carpeta, reinstalá los iconos**: la ruta va horneada adentro, y si no la
encuentra te lo dice en vez de adivinar. **Lo mismo con node** (recibo 0304): el Finder no ve
el PATH de tu terminal, así que el instalador hornea la carpeta donde está node al instalar; si
node se mueve (p. ej. otra instalación), el icono te lo dice y basta con reinstalarlo. También hornea
la de `tailscale` (y `/usr/local/bin`, donde lo deja Tailscale en macOS). Without it «Aparatos» cannot turn the door
on for you and says it does not find Tailscale's program: reinstall the icon. Con la puerta ya encendida el QR no lo necesita:
el nombre de la Mac sale del `--tailnet-host` del receptor.

El icono se **genera** desde `scripts/lib/icono-finanzas.mjs`
(el dibujo es código, no un archivo de imagen) con `sips` e `iconutil`, las dos herramientas que
ya trae macOS. Falsador del lanzador de navegador: `sh tests/herramientas/falsar-instalar-icono.sh`.

## Canary periódico (SPEC-finanzas§self-audit)

**In the public copy the daily run is GitHub Actions, not launchd.** `.github/workflows/canary.yml` runs
`node scripts/self-audit.mjs` on `main` once a day (cron in the file) and on `workflow_dispatch`, with Node 26
pinned, no secrets and the system packages `suite.yml` installs (poppler and tesseract, which the tests it re-runs
need). A failed audit fails the run and opens or comments on the `canary-alarma` issue. Where
there is no development folder, `self-audit` checks this flow instead of launchd. GitHub disables scheduled
workflows in a public repository after 60 days without activity: re-enable them from the Actions tab. The
launchd steps below apply only to the development folder.

Corre `node scripts/self-audit.mjs` a diario vía **launchd** (nativo macOS, zero-dep,
zero-token). Detecta si un recibo se invalida o si el gate se degrada en silencio.
Loud on failure: escribe `_audit/self-audit.log` (gitignored) y dispara una
notificación macOS si algo falla.

**Requiere instalación, y no se instala solo.** El plist trackeado no carga en launchd por
existir: hay que copiarlo a `~/Library/LaunchAgents` y bootstrapearlo (acción del titular — escribe
fuera del repo). Este paso faltó una vez y el canary pasó **un mes sin correr**, leído como un mes
de salud. Por eso `self-audit` ahora reporta `canary cargado en launchd` en CADA corrida, y el
`estado` de abajo te dice si está vivo.

## Piezas (trackeadas en el repo)
- `scripts/self-audit-cron.sh` — wrapper: corre el harness `--quiet`, log en `_audit/`, notifica en fallo.
- `ops/com.finanzas-control.self-audit.plist.plantilla` — job launchd (diario 09:00); `sh ops/canary.sh instalar` la llena con la carpeta desde la que corre.
- `ops/canary.sh` — instalar / estado / correr / desinstalar en UNA línea corta.
- `scripts/lib/canary-cargado.mjs` — veredicto "¿está cargado en launchd?" (puro, testeado).

## Instalar (acción del titular — escribe en ~/Library, fuera del repo)
```sh
sh ops/canary.sh instalar
```

`instalar` es fail-closed: si no hay un wrapper ejecutable en la carpeta desde la que corre, NO instala
(un job cargado que falla a las 09:00 es el mismo silencio, con plist puesto).

`instalar` hornea en el plist la ruta del wrapper de la carpeta desde la que corre (el plist trackeado
sólo fija una de partida) y recarga un job ya cargado: reinstalarlo desde la carpeta de uso lo
mueve a ella. Se prueba con launchd de descarte en `scripts/lib/traslado-agentes.test.mjs`.

## Ver / correr / desinstalar
```sh
sh ops/canary.sh estado      # ¿cargado en launchd? + última línea del log (leak-safe)
sh ops/canary.sh correr      # corre YA, sin esperar a las 09:00
sh ops/canary.sh desinstalar # bootout + borra el plist
```

## Correr a mano (sin launchd)
```sh
bash scripts/self-audit-cron.sh        # verde → exit 0 + línea OK en el log
node scripts/self-audit.mjs            # reporte completo a stdout
node scripts/self-audit.mjs --no-reexec  # solo canary + forma (más barato/frecuente)
```

Correr a mano sin launchd instalado ahora sale con `ALARMA [canary-no-cargado]` — a propósito:
la ausencia del periódico no es verde.

## Notas
- `node` bajo launchd: el wrapper usa `FC_NODE`, o el primer `node` de `/opt/homebrew/bin`, `/usr/local/bin` o el PATH; sin ninguno, deja ALARMA en el log.
- Frecuencia: editá `StartCalendarInterval` en el plist (p.ej. varias horas con
  `--no-reexec` para un canary más frecuente y barato).
- Boundary: el repo entrega el template + el script; la instalación en `~/Library` la hacés vos.
- **Los recibos `green-no-parseable` ya no son una razón de ALARMA** (recibo 0386): los de `green`
  en prosa, y desde el 0482 los de la flecha fuera de los backticks, se cuentan como «heredados» en
  listas cerradas, y el CI corre `self-audit --no-reexec` en cada PR. La corrida del canary sí
  re-ejecuta los `green`; un rojo ahí sigue siendo ALARMA. El `blocked-sin-referente` de §1/§2/§4/§7
  tampoco: se cerró el 2026-09-08 re-veredictando la SPEC
  (el repo tiene remote desde el 2026-08-28 y el `⛔ requiere-remote` había dejado de ser cierto).
  Ver `receipts/0122-re-veredicto-sdd-cuatro-clausulas.md`.
- **A test deleted on purpose is not an alarm either** (recibo 0484 (archivo privado)): if a `green` cites a test that a
  change retired and that is listed in `scripts/lib/pruebas-retiradas.mjs`, the command reports "retirada" (neither green
  nor red) and the other routes still run. One that is missing without being on that list, or one that exists and fails,
  is still ALARMA.
- **A command cited by several receipts runs once per run** (recibo 0485 (archivo privado)): the `scripts/lib` suite
  cited by 16 receipts runs once and its exit counts for all 16. The run time before and after is in the receipt.
- **A `node --test` with `--test-concurrency=<n>` re-runs with that flag**; any other flag leaves the command
  shape-only ("omitido"), `--test-name-pattern` included: a pattern that matches no test still exits 0, so the
  re-run could not tell a renamed test from a passing one. The list is `BANDERAS_DE_TEST` in `scripts/lib/self-audit.mjs`.
- **The job runs as `ProcessType` Standard, not Background** (receipt 0489): Background yields the
  CPU to everything else and, on a busy Mac, the run took almost 4 h; the tests' clock limits
  expired and receipts came out red every day without a broken test. A plist installed earlier
  stays on Background until you run `sh ops/canary.sh instalar` again (`launchctl print
  gui/$(id -u)/com.finanzas-control.self-audit` says `spawn type = background (5)` before and
  `spawn type = daemon (3)` after: launchd calls the Standard class "daemon").

## CLI sin atajo — herramientas que se corren directo (del agente)

Estos siete `scripts/*.mjs` no tienen atajo en `ops/` porque no son acciones recurrentes de
la terminal del capitán: son herramientas del agente (o fases que se corren una vez). Se
documentan acá para que no haya que leer el código para saber cuál es cuál. Todos salen
leak-safe por defecto (conteos y categorías, jamás cifras) y todos rechazan banderas fuera
de su lista blanca (exit 2).

- `node scripts/re-veredicto.mjs` — re-etiqueta el veredicto de un mes YA ingerido sin
  re-ingerir, sólo si la regresión §B1 sigue verde y el mes no está congelado
  (SPEC-F2§B10, fork A1 live). Del agente.
- `node scripts/regresion-estados.mjs` — el riel de regresión: cada estado que cuadró deja
  un extract canónico bendecido y en cada corrida se re-extrae y compara (SPEC-F2§B1).
  Del agente.
- `node scripts/retirar-estado.mjs` — saca un estado ingerido nombrándolo por
  (institucion, periodo); DRY-RUN por default, `--confirmar` ejecuta (SPEC-F2§C2). Del agente.
- `node scripts/custodia-ingreso.mjs` — carril de entrada de estados: verifica y registra un
  PDF/CSV depositado a mano; nunca descarga ni mueve el archivo (SPEC-finanzas§custodia-carril).
- `node scripts/onboarding-intake.mjs` — corre el intake guiado sobre un transcript y registra
  la sesión (SPEC-onboarding§intake; fase 1: texto).
- `node scripts/tickets.mjs` — carga un ticket/recibo a nivel ítem (SPEC-finanzas§ingesta-tickets).
- `node scripts/caja-chica.mjs` — declara/consulta la exención deliberada de tracking
  (SPEC-finanzas§caja-chica).

## El CFO de finco (dos actos reversibles)

Lo instala el capitán desde el checkout que conservará. Corre diariamente a las siete y media: carga un estado de
la bandeja si cuadra exacto y vuelve regla lo que confirmaste cinco veces sin corregir; nada más. Instalar no
corre nada. Cada acto se deshace desde «Tu semana».

```sh
sh ops/cfo.sh instalar
sh ops/cfo.sh estado
sh ops/cfo.sh quitar
```

The three agents (CFO, meeting and notices) are turned on and off by «Tu registro › Lo que corre solo» and by these
commands alike: the `ops/` scripts only call `scripts/agentes.mjs`, which uses the same library as the app, so the guards, the
write lock and the recovery are the same. `cambiar` moves an agent that runs from another folder to this one, unless launchd and
the saved file name different folders or one of them cannot be read (it is then refused with a generic message; turn the agent
off and on again from the folder of use); it needs a typed yes even without a terminal. A `FINCO_CARPETA` already set is kept as the folder of use. If a change
cut by SIGKILL left its lock, `sh ops/candados.sh limpiar` shows it and removes it with your yes.

## La junta del CFO, sola cada lunes

Lo instala el capitán, aparte del CFO de reglas. Corre los lunes a las ocho (después de la pasada de las siete y
media) y lanza `claude` por el mismo camino de «Tu semana»: gasta a lo más 8 de los 60 sobres del mes, no sale si
no quedan 8 libres y deja sólo la última junta en `data/asesor/`, que «Tu semana» dibuja arriba del formulario.
Pide el programa `claude` instalado y con sesión iniciada; la carpeta donde está se hornea en el PATH del agente.
Instalar no corre nada y no escribe el libro.

```sh
sh ops/cfo-junta.sh instalar
sh ops/cfo-junta.sh estado
sh ops/cfo-junta.sh quitar
```

## Avisos locales de fechas

Los instala el capitán desde el checkout que conservará. Corre diariamente a
las nueve en la sesión de la Mac; si está dormida, launchd ejecuta al despertar.
No enciende la Mac ni reemplaza revisar el calendario. Instalar no envía avisos.
En Ajustes del Sistema permite las notificaciones de osascript cuando macOS lo
solicite. Comprueba su entrega tú: las pruebas jamás muestran notificaciones.

```sh
sh ops/avisos.sh instalar
sh ops/avisos.sh estado
sh ops/avisos.sh quitar
```

La anticipación predeterminada es tres días. Puedes elegir de uno a catorce:

```sh
sh ops/avisos.sh instalar 7
```

To change it, remove and install again, or use `sh ops/avisos.sh cambiar 7` when it runs from another folder (the app and the terminal both ask for confirmation). La plantilla hornea la ruta de Node y
del checkout (Finder/launchd no heredan tu PATH). Revisa límites de tarjeta,
préstamo con día y primas, también el vencimiento y el corte de hoy. Una fecha
sin confirmar o una lectura fallida se anuncia genéricamente. El mensaje sólo
puede ser miembro exacto del catálogo de `scripts/lib/avisos.mjs`: no lleva
montos, nombres, instituciones, cuentas ni cifras. No se conecta al teléfono.
El texto dice «pronto» para que cualquier anticipación respete esa frontera.

Abre **Tu semana** desde la portada de la app para revisar catorce días, guardar
la foto y responder a su recomendación. **Cargar actividad** permite pegar el
CSV del export, prepararlo y confirmar su carga provisional sin terminal.

## La navegación de la app (recibo 0348)

La barra de cada pantalla trae cuatro destinos persistentes: **Tablero del hogar
· Tu gasto · Plan · Tu registro**, con la sección en curso marcada (FIC-48, recibo 0457).
«Tu semana» y «Cargar actividad» viven en la portada, a un enlace. **Plan** abre en
**Presupuesto** y un selector cambia a **Armar escenario** (`/escenario`); las dos
direcciones siguen y las dos marcan «Plan». **Presupuesto**
(`/presupuesto`) es sólo lectura: el tope del mes, la capacidad por nivel y lo
gastado contra tu referencia por categoría, con los mismos jueces que tu plan.

## Instalar una versión aprobada y volver

`sh ops/version.sh instalar v1.0` fija el código al tag aprobado; `estado` comprueba
el registro y `volver` ofrece el SHA anterior. Lo ejecuta el capitán después de la
fusión, con la app local cerrada. Crea primero un punto local y valida lectores,
pruebas y auditoría antes de reiniciar los servicios de ese checkout.
Si volver necesita restaurar datos por una migración, explica la pérdida y pide
dos confirmaciones. En la Mac, la ventana de finco ofrece lo mismo con un clic («Novedades»: «vX está
lista», «Instalar» y «Volver a la versión anterior»), con el mismo motor y sin red; las confirmaciones
de volver llegan como diálogos. Procedimiento y recuperación: [`releases/README.md`](../releases/README.md).

## `ops/carpeta-de-uso.sh` — la carpeta fija en la versión (lo corres TÚ)

`crear <carpeta>` clona la de trabajo, por ruta local y sin red, y la deja fija en la versión
registrada; `mudar <carpeta>` copia ahí los datos del hogar y compara cantidad y tamaño sin abrir
su contenido; `comprobar` dice si esta carpeta está en su versión instalada. `ops/instalar-icono.sh`
exige esa carpeta. Pasos completos: [`releases/README.md`](../releases/README.md), «Carpeta de uso».

`a-la-app <carpeta-de-uso> [--paquete <finco.app>]`, desde la carpeta de desarrollo, pasa el hogar de esa
carpeta a la app instalada (`~/finco`, `FINCO_CARPETA`) con las mismas reglas, y concilia `data/version-instalada.json` con el paquete. Pasos:
«De la carpeta de uso a la app».

## `ops/candados.sh` — revisar y limpiar candados de escritura huérfanos

`sh ops/candados.sh listar` muestra los candados de escritura entre procesos (en curso ·
huérfano · sin dueño legible) con su acto, persona y pid, sin rutas ni valores. Si una
escritura se negó con `escritura-en-curso` y el proceso dueño ya no existe, `sh
ops/candados.sh limpiar` los muestra, pide tu «sí» y retira ÚNICAMENTE los huérfanos
(dueño con proceso muerto, re-verificado justo antes de borrar). Un candado en curso o
sin dueño legible jamás se toca.

## `ops/dev/empaquetar.sh` — armar `finco.dmg` para otra Mac

`bash ops/dev/empaquetar.sh --salida <folder> [--chip arm64|x86_64] [--version vX.Y] [--origen <Homebrew prefix>]`
writes `finco-<version>-<chip>.dmg` with finco.app inside and a shortcut to Applications. It only reads files git
tracks: it never opens `data/`. It downloads Node from nodejs.org and checks its SHA256. Each chip needs its own
Homebrew programs (`--origen`): without them it refuses. It also refuses if a third-party component lacks its
license text or the address of its source code (they go in `finco.app/Contents/Resources/licenses`). It writes
`Resources/code-manifest.json`, which lets the phone door start from the app's folder: it names the version only when
the build is that annotated tag on a clean tree, so a dmg built from anything else never turns the door on. How it works
and why: `docs/agentes/app-local.md`, «El INSTALADOR».

