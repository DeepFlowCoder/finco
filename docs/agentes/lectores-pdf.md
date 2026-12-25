# Lectores de PDF y OCR: detalle de las reglas

Índice en AGENTS.md (sección «Áreas»). Cada bloque es la sección original, sin cambios de texto.

## `santander-débito`: el importe que el OCR PARTIÓ se RECOMPONE (§SD1)
`importeTrasEtiqueta` salta tokens sin forma de importe; la recomposición ocupa SÓLO el hueco que
deja vacío (dos pases, el orden es la decisión). **Quien autoriza es el DOCUMENTO**: la ecuación del
bloque, EXACTA (0¢), de `ECUACIONES`. `importePartidoEnTokens` impide inventar un dígito (ninguna
pieza puede ser un importe legible). → recibo 0154 (archivo privado).

## LAS FILAS NO SON DE ALTO UNIFORME
El renglón IMPRESO no es la banda de tinta (`reunirFilaPartida`, hook `reunirPartidas`): una
descripción larga deja las piezas de UN renglón en bandas distintas, y `meta.candidatas` no las
cuenta (por eso costó un mes). Dos pases (abajo primero, arriba sólo donde el 1 no encontró). **El
borde lo pone el documento, no una constante**; sólo convierte un no-candidato en candidato; el
cuadre exacto rechaza una reunión equivocada. → recibo 0214 (archivo privado).

## El refuerzo Vision llega a `santander-débito`: dpi DEFAULT y SÓLO bajo rechazo
**SEGUNDO miembro de `refuerzoDetalleOcr`**, con su propia medición: declara SÓLO `{motor:"vision"}`
(sin `dpi`; a 600 el bloque NO se forma). Cambiar la lectura primaria de débito a Vision es
ESTRICTAMENTE PEOR (los 5 que cuadran dejan de cuadrar). El refuerzo dispara SÓLO sobre un mes que
ya falla y adopta sólo si cuadra exacto + dos lados. → recibo 0215 (archivo privado).

## Dos lectores para la fila sospechosa, y el carril para corregirla (§DL)
Hay DOS clases de defecto y sólo una se ve (la fila capturada con importe mal leído no da síntoma).
**Quién acusa: la CADENA DE SALDO CORRIDO** (`filas-sospechosas.mjs`): `saldo[i]−saldo[i−1] ===
monto[i]`. El segundo lector sale del perfil (lista CERRADA) y hereda sus capas; **dos lectores NO
votan: PROPONEN — gana el DOCUMENTO** (`arbitrarPorElCuadre`: exacto, DOS lados, TODO O NADA). El
tercer lector es la cadena (corroborado). El guard `renglon-ausente.mjs` impide fundir un renglón
ausente con su vecino. → recibo 0125 (archivo privado), `0126`, `0127`, `0216`.

## La fila PERDIDA entera vuelve: DOS MITADES, nunca una invención (§DL-R)
Reconstruir = UNIR dos fuentes independientes: el importe que implica el salto del saldo corrido +
el resto de la fila que el extractor sí leyó (`fila-reconstruida.mjs`). Una perdida CON saldo es un
NODO (incógnita) de la cadena y **no sostiene ningún saldo**. El permiso sale del EXTRACTOR (sólo
sobre `omitidas` `importe-no-parseable`). Migración 0021: `reconstruida_importe_por` +
`reconstruida_resto_por` (dos columnas: qué se dedujo y con qué). → recibo 0128 (archivo privado).

## El carril MANUAL: CINCO causas cerradas, el mismo juez (§MANUAL)
`sh ops/dev/corregir.sh manual <emisor> <mes>` (lógica en `correccion-manual.mjs`; aprendizaje en
`aprendizaje-ingesta.mjs` + tabla `aprendizaje_ingesta`). CINCO causas (migración 0028, CHECK):
`direccion-mal-leida` · `importe-mal-leido` · `fila-ausente` (la 5ª, enmienda 2026-10-04) · y las
formas ya cubiertas. El JUEZ NO SE TOCA (cuadre exacto + dos lados, TODO O NADA). El aprendizaje
guarda la FORMA, jamás un valor. → recibo 0213 (archivo privado), recibo 0222 (archivo privado).

## Carril OCR (los PDFs de IMAGEN)
Una sola puerta: `lib/extraer-paginas.mjs` (`extraerPaginas`, `--ocr`), nunca sola. La banda vertical
de una palabra OCR sale de la LÍNEA de tesseract, no del tope de su tinta (un `-` de signo partía la
fila). Material de prueba: se FABRICA (`tests/herramientas/fixture-a-pdf.mjs`). La confianza viaja y
se usa (candidatos <60% marcados, se PREGUNTA). `ops/dev/senalar-ocr.sh` es el atajo; `ver` es lo único
leak-safe para el agente. → recibo 0100 (archivo privado).

## Un glifo confundido NO se adivina: se relee bajo el alcance que lo acusó
`S`↔`5` no abre un mapa general letra→dígito: `parseImporteACentavos` sigue estricto y el motivo
`importe-del-pie-ilegible` pide la segunda lectura que el perfil declara (`refuerzoPieOcr`). Una
confusión con vocabulario propio se normaliza SÓLO dentro de ese vocabulario (`mesPorHomoglifos`
prueba sólo letras declaradas, exactamente UN mes). Misma cara del síntoma ≠ misma causa. →
recibo 0226 (archivo privado).

## El MOTOR de lectura es un parámetro: Vision detrás de la MISMA puerta
`extraerPaginas` acepta `motor` (`tesseract`|`vision`); binding impuro en `vision-ocr.swift`, adaptador PURO en `ocr-vision.mjs`.
**Cambiar de motor cambia QUÉ se leyó, jamás QUIÉN JUZGA** (un estado de imagen que cuadra confirma lo que lee, igual que uno de texto: FIC-17 pieza 4).
Vision NO desbloquea HSBC (0 de 9, medido); `accurate` es el único nivel; la confianza es POR
RENGLÓN y una palabra sin caja se DESCARTA y se CUENTA. El binario se compila bajo demanda,
cacheado POR HASH del fuente. → recibo 0132 (archivo privado).

## Una página, VARIAS lecturas de OCR: la combinación es una PARTICIÓN
`combinarPorRegion` (`ocr-regiones.mjs`): lectura de fondo + bandas verticales que MANDAN en lo suyo; PARTICIÓN jamás unión (bandas solapadas se RECHAZAN). La banda se DERIVA del documento y necesita MARGEN (`MARGEN_BANDA_BLOQUE`); quien pide dos lecturas lo declara en `lecturaOcr` (lista CERRADA: hsbc y santander-débito). → recibo 0119 (archivo privado), `0120`.

## El FILETE no era tinta: era una CAPA VECTORIAL (§H1)
Las rayas de los PDF de HSBC son TRAZOS VECTORIALES que el rasterizador pinta encima; se quitan
ANTES de rasterizar (`pdf-trazos.mjs`, PURO), declarado por `sinTrazosOcr` (lista CERRADA: hsbc).
Se parchean los streams `/Contents` TOKENIZANDO (jamás `replace`), conservando el LARGO (`S`→`n`).
→ recibo 0142 (archivo privado).

## El lector de fila de HSBC: la columna de MONTO es ASIMÉTRICA
`TOL_COLUMNA_MONTO_HSBC` no estaba mal MEDIDO, estaba mal APLICADO: los abonos cierran a la
derecha y los cargos a la izquierda del rótulo. El borde izquierdo lo DECLARA el documento (final
del rótulo anterior), anclado en la PALABRA no en `fila[k-1]`; el alcance (`alcanceHSBC`) se
encierra entre su encabezado y su pie, memoizado. → recibo 0142 (archivo privado) §H1.

## HSBC: los DOS bloques, y por qué §B10 no puede tipificarlo
`extraerTotalesHSBC` devuelve `cargos`/`pagos` del PIE del desglose y los saldos del bloque CONDUSEF
(que no son filas). Declara `resumen` (§B10): la guarda 2c (`pie-y-resumen-no-concuerdan`) le cierra
a HSBC la puerta de `descuadre-explicable` — o CUADRA EXACTO o no entra. El motivo 2d nombra al
perfil (`tipificacion-sin-calibrar-para-<perfil>`). → recibo 0130 (archivo privado).

## HSBC: la compra NUEVA a meses que el pie cuenta y la tabla C no imprime (C3)
El `TOTAL CARGOS` del pie cuenta COMPLETA la compra nueva a meses; la tabla C a veces no la
reimprime. Se consulta SÓLO si la primera lectura no cuadra; TODAS O NINGUNA (sin subconjuntos),
sólo con cuadre exacto y dos lados. Lector `comprasNuevasAMesesHSBC` (hook, cerrado: hsbc);
`transaccion.adoptada_de = 'tabla-a-meses'` (migración 0029). → recibo 0230 (archivo privado).

## HSBC: el rótulo de CIERRE partido del bloque se une a su `=`+importe (C4)
`filaSoloMarcadorImporte` reconoce la banda de abajo como «lo único que falta del cierre» (UN solo
importe anclado en la columna del marcador, sin palabras con letras); se une SÓLO cuando la etiqueta
no trae importe. La ECUACIÓN EXACTA del bloque sigue siendo el guard. → recibo 0231 (archivo privado).

## Las TRES palancas de OCR local: MEDIDAS. Ninguna abre, y una ya estaba hecha
`pdfimages -list` explica la escalera plana (el ráster embebido es 300 ppi; rasterizar a 450/600
INTERPOLA). Sauvola está muerta (el gris es antialiasing). Eliminar líneas YA estaba hecho, por un
camino MEJOR (`pdf-trazos.mjs` en el origen). → recibo 0151 (archivo privado). El re-OCR dirigido
de cajas dudosas sigue PROPUESTA, no fallback (sin A/B): `firstmate/data/finanzas-reocr-dirigido-dudosas/report.md`.

## HSBC: qué falta exactamente (enmendado por 0142)
El juez del cuadre es el PIE DEL DESGLOSE, no el bloque CONDUSEF; el rótulo va SIN `de`. El desbloqueante era una
CAPA de más y una regla espejada (0142), no otro motor. No aflojes `RE_IMPORTE` para recuperar `[$…` (decide qué es un
movimiento en TODOS los perfiles). → recibo 0129 (archivo privado), `0132`, `0142`, `0151`.

## Subir el DPI puede EMPEORAR: `_cuentas/santander` a 450
Formar el bloque NO es leer el mes: a 450 forma en 14/14 pero cuadran 4 (vs 5 a 300). **`santander-débito` NO declara `dpiOcr`, y ésa es la decisión.** → recibo 0129 (archivo privado) §5.

## El mes SIN movimientos de una cuenta: el documento lo DECLARA dos veces (§SD2)
`sin-movimientos-reconocidos` no distinguía «no supe leer» de «no hubo ninguna». Hook
`detalleDeclaradoVacio` (cerrado: santander-débito), consultado SÓLO con cero filas crudas: la TABLA
(encabezado + pie con ceros, sin renglones en medio), el BLOQUE (verificable, ecuación exacta), la
LIGADURA (inicial == apertura de la tabla), y sin candidatas omitidas/perdidas/partidas. E1/E2 de
ese mes siguen `no-evaluable` (serían tautología). → recibo 0220 (archivo privado).

## La llave del dedup difuso se DESFASA en días, y el traslape es una BANDA (§B2-DESFASE)
Una llave que mezcla un identificador DURO (monto) con uno BLANDO (fecha) se rompe por el lado
blando, en silencio. Se ENSANCHA SÓLO la fecha (±`TOLERANCIA_DIAS_DUP`=4) y se ESTRECHA el monto
(exacto) + UNICIDAD mutua + el traslape es la BANDA `[ratioMin, ratioMax]` (una banda que cruza el
umbral RECHAZA: `traslape-indeterminado`). El carril exacto corre PRIMERO y CONSUME. →
recibo 0152 (archivo privado).

## El LECTOR de `santander-débito`: la columna es el signo (§A2)
Un depósito y un retiro NO se distinguen por el signo: son dos COLUMNAS, leídas del encabezado del
documento (`columnasSantanderDebito`; sin encabezado se RECHAZA). El bloque son CUATRO renglones que
comparten columna y página (dos vetos de prefijo). `limiteDeDetalle` separa las tablas de la
carátula de tres productos. **Un débito sólo entra CUADRANDO EXACTO — nunca tipificado** (guarda
permanente; `convencionSaldo:"activo"` en `ECUACIONES`). → recibo 0113 (archivo privado), `0121`, `0217`.

## DÓNDE ESTÁ LA TABLA se INFIERE de la página, no se busca por un literal (§B11-EST)
Buscar por literal esperado FALLA A CERO (23/23 sin encabezado hallado). La cadena: `ejesDeImporte`
→ columna con más soporte → `tablasDelEje` (rachas de datos que traen FECHA y de resumen) → el PIE
es la racha de resumen inmediatamente después de datos. **El orden es la decisión: la redacción del
banco GANA; la estructura ocupa el hueco que deja vacío** (sólo puede QUITAR filas, nunca agregarlas).
El pie NO está al final (la sección A MESES viene después). → recibo 0148 (archivo privado), `0150`.

## LA TABLA QUE EL BANCO DIBUJA: la capa vectorial NO pasa por el OCR (§B11-GEO)
Tercera fuente del alcance de `santander-crédito`: las rayas se leen EXACTAS del archivo mientras
los importes se leen mal. `rayasDeTabla` (cerrado: santander-crédito) va TERCERA (redacción ??
estructura ?? geometría). **El marco de coordenadas es donde se rompe en silencio** (`/CropBox` vs
`MediaBox`; guard `cajas-pdf.mjs`). `fusionarColineales` es el PRIMER paso. La tabla vive dentro de
un `Do` (se abre `/Subtype /Form`; `/Image` NO). → recibo 0149 (archivo privado), `0150`.

## Las TARJETAS de crédito Santander: el juez es el PIE de su propio detalle (§B11)
SUS CUATRO OPERANDOS SALEN DE DOS BLOQUES (`operandos_de_dos_bloques`): `cargos`/`pagos` del PIE +
saldos del RESUMEN ⇒ **§B10 NO puede tipificar este perfil** (o cuadra exacto o no entra). Un solo
perfil `santander-crédito` para los tres plásticos; la SEGMENTACIÓN del fondo SÍ es por producto
(`psmOcrPorProducto`, cerrada). El RESUMEN y el PIE no son intercambiables. El ancla del pie lee las
DOS redacciones (`anclaDePie`, derivada de `REDACCIONES_DE_PIE`). El instrumento para decidir es
`sh ops/dev/sondeo.sh <carpeta>`. → recibo 0117 (archivo privado), `0120`, `0131`, `0146`, `0147`, `0207`, `0208`.

## `santander-crédito`: una fila con la FECHA dañada sale OMITIDA, no desaparece
Hook `filaConFechaIlegible` (cerrado): una fila con forma de movimiento SALVO la fecha es una
candidata OMITIDA `fecha-no-legible` (se anuncia en los DOS caminos; el sondeo la cuenta con el
mismo predicado). No repara la fecha ni le da clase ni suma. → recibo 0225 (archivo privado).

## `santander-crédito`: la DIRECCIÓN la imprime el banco en la celda de signo (§B11-SIGNO)
Cada renglón trae `+`/`-` en su CELDA DE SIGNO como un SELLO de 1 bit (`glifo-de-signo.mjs` +
`celda-de-signo.mjs`). Precedencia: el ancla se CORROBORA (un sello contrario NIEGA, `signo-contradice-ancla`);
el DEFAULT cede (`abono-por-signo`); sin sello legible, como siempre. **La celda es la del borde de
arriba más cercano al tope de su fecha** (no «la que contiene el tope»). → recibo 0239 (archivo privado).

## El PIE del detalle y el RESUMEN del periodo son DOS bloques (§B10 · §D1)
La guarda 1 de §B10 juzga EL BLOQUE que el documento declara, no cuatro campos sueltos; en bbva los
operandos salen de dos bloques y la ecuación sobre ellos es una COINCIDENCIA, no una identidad
(acusaba al banco de imprimir inconsistentes). `totales.resumen` lleva el bloque (`null`=ciego, clave
ausente=perfil sin bloque). Los componentes de cargo NO se leen por etiqueta (todo lo que hay entre
apertura y cierre, un importe por renglón). La guarda 2c es por ÁLGEBRA más estricta. El motivo dice
POR QUÉ (diferimiento de la compra nueva a meses), no daño de lectura. → recibo 0130 (archivo privado), `0133`, `0206`.

## El lado del ACTIVO: cuenta de débito (§A2)
Una cuenta de débito NO es una tarjeta con el signo cambiado: la diferencia se declara UNA vez
(`convencionSaldo:"activo"`); del lado del modelo la entidad es `cuenta`. **Lo que no aplica va
AUSENTE, no en cero.** El saldo entra también por `señalar --campo saldo`. →
recibo 0101 (archivo privado).

## Perfil HSBC: el bloque SÍ, el lector de filas NO (§H1)
`PERFILES.hsbc` declara su bloque (ecuación de flujo CONDUSEF en OCHO renglones, ancla posicional el
marcador de signo) y a propósito NO declara `esMovimiento`. `cargos` es la SUMA de los componentes
declarados; la ecuación del bloque es lo que autoriza a sumarlos. La escalera de DPI está MEDIDA y
falsada (300/450/600 = 57/55/61 importes); el eje es `--psm`. → recibo 0116 (archivo privado).

## Perfil BBVA (§D1)
Fecha del movimiento = token compuesto `DD-MMM-YYYY`; el signo como token separado; `TOTAL ABONOS`
impreso negativo. Deuda a meses: `saldo_a_meses_centavos` viaja con la aserción (migración 0017) y
`identidadInternaVerde` + E1/E2/E3 lo suman. **El pie CIERRA el detalle, y lo de después va al CAJÓN**
(sección post-pie). Hueco conocido: 2026-04 (causa compuesta, no es D1). →
recibo 0095 (archivo privado), `0096`, `0134`.

## E1/E2 de un emisor de DOS bloques llevan el TÉRMINO DE ALCANCE (migración 0030)
El término `D = (Σ componentes − TOTAL CARGOS) − (pagos resumen − TOTAL ABONOS)` lo calcula UNA
función (`alcanceDePieYResumen`) al ingerir y E1/E2 lo suman (E3 no se toca). NO es el residuo que
prohibió 0224 (sale de DOS bloques impresos). El relleno es `node scripts/verificar.mjs
rellenar-alcance` (dry-run por default) → `ingesta-pdf --rellenar-alcance` (sólo NULL, con
reproducción exacta). `santander-crédito` queda FUERA (dos bloques sin bloque de flujo). →
recibo 0232 (archivo privado).

## El pie CIERRA el detalle: lo que viene después va al CAJÓN (§D1)
Un pie de totales cierra UNA TABLA, no el archivo. Lo que viene después va a
`movimiento_fuera_de_detalle` (migración 0022), **jamás a `transaccion`**. EL CAJÓN NO ADIVINA: sólo
el DOCUMENTO clasifica (título de sección + nombres de columnas, `SECCIONES_CLASIFICABLES`);
default `no-establecida` NOMBRADA. La magnitud sale de la columna `MONTO` (`columnaLlamada`), jamás
de una coordenada. Una sección puede cruzar el salto de página (título se ensancha cruzando páginas;
encabezado se lee en la página del dato). → recibo 0134 (archivo privado), `0136`, `0137`.

## Perfil amex / Amex2 (§B3b)
`pago/credito` reconoce los créditos del ADICIONAL: `pago recibido` y `credito por redencion` (NO
`/redencion/` suelto, que matchearía un cargo). → recibo 0096 (archivo privado) §3.

## Aprender un LECTOR sin mirar un valor, y el ⊘ SIN ANCLA
`señalar` es la puerta del CAPITÁN (elige por número de una lista que imprime valores); el agente
nombra el candidato por ANCLA: `perfiles --anclas --campo <c> --file <a.pdf>` + `perfiles --aprender
--emisor <id> --campo <c> --ancla "<texto>"`. Un ancla es publicable y un valor no (`anclaEsSegura`
+ `normalizarAncla` borra dígitos). `⊘ SIN ANCLA` es el quinto estado (no es `sin-regla` ni `n/a`),
se MIDE y no cuenta como calibrado. Un año ES fecha (`anioDeFecha`; umbral 4). **«Búscalo en tu estado» (D4, recibo 0427)**: el paso P4 señala el mínimo en el estado CARGADO (por huella) vía `acciones/buscar-en-estado.mjs` y la ingesta lo lee con la regla (`minimo-del-estado.mjs`), y desde la pieza 3 de FIC-17 también tasa, corte y pago (`SPEC-onboarding§estado-llena-datos`, recibo 0438; el CAT y el límite no llegan solos); un dato `delCorte` señalado se fecha con su estado (`fechaDelMinimo`), jamás hoy (si no, C09 lo deja como historia). →
recibo 0143 (archivo privado), recibo 0145 (archivo privado).

## El refuerzo Vision 600 del DETALLE: segunda lectura sólo bajo rechazo y con dos jueces
`reforzar-lectura.mjs` (PURO): disparo = lista CERRADA de TRES rechazos; adopta sólo con cuadre
exacto + dos lados. **El refuerzo lo declara el PERFIL — `refuerzoDetalleOcr` tiene DOS miembros:
`santander-crédito` `{motor:"vision", dpi:600}` y `santander-débito` `{motor:"vision"}` (sin dpi,
recibo 0215).** Se consulta por `refuerzoDetalleOcrDeArtefacto` (la SEXTA hermana de
dpi/lecturas/sin-trazos/rayas/psm). Cableado ANTES del rechazo y antes de §DL. El carril manual
puede arrancar de esa lectura (`--base-refuerzo`, recibo 0218). Hermanas: CF3 (miles con punto),
§B11-RAYA (`cierreSobreRaya`), §B11-PARTIDA (`reunirPiezaDeArriba`), §B11-COLUMNA
(`relectura-columna`), §B11-FRANJA (`relectura-franja`). → recibo 0212 (archivo privado), `0218`, `0221`, `0234`,
`0235`, `0238`.

## `pdf-estado.mjs` is a FACADE: the code lives per bank in `pdf-estado/` (FIC-172)
`scripts/lib/pdf-estado.mjs` keeps its header (LEAK RULE, FAIL-CLOSED) and re-exports BY NAME the same
96 exports; importers do not change. **Split rule: a bank keeps what only its document reads (profile,
row silhouettes, anchors, totals reader); what two banks or the engine use goes to a shared file, even
if only one uses it today** (row repairs and inferred structure are mechanisms a profile switches on by
hook). Banks: `generico`, `amex`, `bbva`, `santander-debito`, `hsbc`, `santander-credito` (+ `-pie`).
Shared: `paginas`, `tokens`, `fechas`, `columnas`, `estructura`, `reparaciones`, `pie-comun`, `motor`,
`totales`, `perfiles`. **No bank imports another** (rule R7 of `fronteras.mjs`; the list comes from
`perfiles.mjs`): that is why `parseFechaBBVA`, which HSBC and Santander débito also read, lives in
`fechas.mjs`. A TEXT test reads the file where its code ended up; the uniqueness ones (§SC-14, §AP-2b)
read the whole family. A falsifier that sabotages text points at the file that holds it. A new bank
file: its profile goes in its file and `perfiles.mjs` registers it. **The tests follow the same
split**: `scripts/lib/pdf-estado-<bank>.test.mjs` (plus `-comun` and `-santander-debito-alto`), with
the shared helpers in `tests/herramientas/pdf-estado-ayudas.mjs`; they live in `scripts/lib/`, next to
the other tests, not inside `pdf-estado/` (production code). → recibo 0486 (archivo privado), recibo 0488 (archivo privado).

## The text of a statement is checked against its page before any bank parser reads it
`extraer-paginas.mjs` runs `texto-que-no-se-ve.mjs` right after `pdftotext -bbox-layout` on the text lane. Three poppler
probes, each a count: `pdftohtml -hidden` reads more words than without it; a word's box on a 100 dpi gray render
(`pdftoppm`, read from stdout) holds under 8 of 255 contrast, or the word is under 2 pt tall; a word's centre lies
outside its page's CropBox (`pdfinfo -box`). A hit throws the closed motive `texto-que-no-se-ve` carrying only the
count; `ingesta-pdf` exits 1, and `POR_QUE_NO_SE_PUDO` offers «Leer por OCR» (`ocr: true`), never Corregir, which would
judge against the totals of the unseen text. The OCR read renders with `pdftoppm -cropbox`, so it reads what a viewer
shows; an OCR read that does not balance goes to Corregir as any OCR read. Why these thresholds: no invented fixture
statement showed less than 92 contrast or a word under 2.96 pt. The reader missing is `lector-de-pdf-ausente` (exit 3), never a pass.
The invented variants live in `tests/herramientas/pdf-texto-oculto.mjs`. → receipt 0547.
