# Ingesta de estados y documentos: detalle de las reglas

Índice en AGENTS.md (sección «Áreas»). Cada bloque es la sección original, sin cambios de texto.

## El ASESOR por Claude Desktop: el único transmisor del sobre
Es la ÚNICA salida de nivel B hacia un modelo (`TRANSMISOR_EXENTO`, no en `EXENTOS`: se le exige
limpieza total). Bitácora SIN cifras, huella HMAC (`data/asesor/clave`), tope `TOPE_SOBRES_POR_MES`
(60). La entrevista: catálogo cerrado (`cuestionario.mjs`) + `entrevista.mjs` (jueces existentes,
bloques ≤12); `proponer-cambio`/`propuestas-pendientes` nivel C, propuestas SIN cifras. En una
prueba, `--bitacora` SIEMPRE. **Los seguros cruzan por UN juez** (`coberturaDeSeguros`, D-H de
`§documentos`): tipo, estado, `vence_mes`, conteos y `seguro N`, jamás aseguradora ni día (el ensanche
está registrado en `§frontera`); el bloque `seguros` pide la PÓLIZA, no la prima. → `SPEC-finanzas§asesor`;
recibo 0265 (archivo privado), `0268`, `0271`, `0272`, `0299`.
**The weekly CFO meeting is a script, not another tool** (`asesor/junta.mjs`). `sh ops/asesor.sh probar junta`
uses the same seven steps as the project instructions; other tools are available only on request. Both the full-meeting
button and the scheduler use `pedidoDeJunta` so the transmitter enforces the advertised ceiling even if a step repeats.
New tools must list their keys and receive separate approval (§frontera-R0). → receipt 0455 (private archive).
**«Tu semana» también lanza al cliente** (`§asesor-A9`, FC-Entry 078): `asesor/consulta-cfo.mjs` corre
`claude -p` con `--tools ""`, un solo `--mcp-config` (asesor-mcp.mjs), `--strict-mcp-config`,
`--setting-sources ""` y `--no-session-persistence`; NO produce sobres ni escribe la bitácora, sólo la lee
(tope previo y gasto = líneas nuevas). Quitar una bandera pone `consulta-cfo.test.mjs` en rojo. Codex y un
modelo local siguen fuera (cada uno, su sí). Los nombres reales de las deudas se ponen sólo en la pantalla
(`asesor/nombres-en-pantalla.mjs`), después de la consulta. → recibo 0476 (archivo privado).
**El hilo de «Tu semana»** (FC-Entry 079): hasta 6 vueltas y un tope de caracteres, en un `Map` del proceso (`asesor/hilo-cfo.mjs`,
id de 128 bits en un campo oculto, 60 minutos sin uso, «Empezar de nuevo»); nunca en disco. Se guarda la respuesta COMO la dio el modelo
(seudónimos) y los nombres reales se ponen al dibujar: no vuelven a stdin. → recibo 0477 (archivo privado).
«Preguntar sobre esta junta» (FC-Entry 081) abre el hilo con la junta guardada como vuelta 1, sin lanzar `claude`, y sólo si la huella
del mapa coincide; el servidor lee `junta.json` y el formulario sólo lleva `junta_guardada` y el hilo. → recibo 0479 (archivo privado).

## La ingesta de DOCUMENTOS (`SPEC-finanzas§documentos`)
Pólizas y contratos entran por un CARRIL que REUSA el motor (bandeja + huella, `extraerPaginas`, anclas,
`/dev/tty`, verificación por campo); la nómina sólo se REGISTRA. **Ningún ancla a `perfiles.json`**; los
huecos del lector se curan EN EL CARRIL (`celdasDeFila`, ancla de fecha por lo que precede,
`ENTERO`/`DIA`, fecha ISO), jamás en `tipoDeToken` ni en los perfiles de estados; Vision no se cablea.
**Seguro** (`lib/seguros.mjs`, `CAMPOS_SEGURO` tabla única; `set-seguro`, importe por STDIN con `-`):
prima POR OCURRENCIA + periodicidad (`primaMensualizada` NIEGA sin ella), `estado` cerrado, fuente
`poliza` VERIFICA (jamás `estado-de-cuenta`). **El orden de `TABLAS_MODELO` es el del DELETE: una tabla
con FK a `participante` va ANTES que él.** **Registro** (`lib/documentos.mjs` PURO + armado único
`documentos-disco.mjs`; `documento`/`documento_retirado` NO son del modelo): **el nombre de un archivo
sale SÓLO por `/dev/tty`** (sin terminal ⇒ exit 3); «sin leer» y el retiro juzgan por `citaDocumento`:
**la nota de una marca nacida de un documento lleva su sha256 ENTERO** (`notaDeDocumento`). **Lectura**
(`documentos.mjs leer <#> [--ocr]`, `lib/documento-campos.mjs`): **no escribe: arma `set-*` sin fuente +
`verificar marcar --fecha <del documento> --nota` y los corre**; sin fecha leída NO hay marca; valor y
contexto sólo por `/dev/tty`. **La prima es NECESARIO, no deuda**: `primasDeSeguros` la fecha para la
agenda y `--cortes` (renglón `◦`), JAMÁS entra a `planDeCortes`. El deducible del GMM es piso del
colchón de la regla (`colchonDelPlan`). La mensualidad del contrato sólo se CRUZA (`cruceConContrato`).
Falsadores: `falsar-seguros.sh`, `falsar-documentos.sh`, `falsar-lectura-documentos.sh` (tesseract). →
recibo 0285 (archivo privado), `0292`, `0297`, `0300`; `SPEC-finanzas§asesor-A8.10`.

## La cobertura por cuenta como PÁGINA: `cargar.mjs pagina`
`sh ops/cargar.sh pagina` → `output/cobertura.html`. Vive DENTRO de `cargar.mjs` (los MISMOS objetos
que `--estado`/`plan`); `ledgerLeido:false` es la compuerta que calla porcentajes. Un mes fuera del
rango exigible va EN BLANCO (no es un cuarto estado). Sin `<script>`. → recibo 0139 (archivo privado).

## El exigible es POR CUENTA: corte + 2 días
`lib/cobertura.mjs` es el ÚNICO dueño de `corteDelPeriodo`/`ultimoMesExigible`; `estaVencido`
(descargas) lo lee. La etiqueta no siempre nombra el mes del corte (`desfase` 0|1 medido; ante la
duda 0). Sin corte manda la COTA (cierre de mes + margen), jamás el mes a secas. El margen (2 d) NO
es `GRACIA_DIAS` (7). → recibo 0223 (archivo privado), recibo 0233 (archivo privado). **Una cuenta del registro sin ningún estado entra al mapa** (`registradas` → `sin_estados`, su último exigible) SÓLO como denominador: I1 conserva su `nunca-documentada` (D3, 0426).

## El FILL RATE es un INSTRUMENTO, no una compuerta
`sh ops/cargar.sh medir` sólo MUESTRA el % que el estado declara explica su detalle; no se asienta
residuo (tautologizaría E1/E2/E3). `100%` sólo al centavo; caché por sha+firma. →
recibo 0224 (archivo privado).

## La vista de DESCARGAS
`ops/descargas.sh` y los bloques de Salud (repartidos, recibo 0462: «Qué estados te faltan» arriba de «Tus estados de cuenta») componen `mapaDesdeDisco` + `vistaDeDescargas`: vencido = corte +
`GRACIA_DIAS` (7) sin documento; join por `institucion` exacto, fail-closed. Sin ledger el mapa de
`falta` sigue siendo correcto; se pierde el corte y se DICE. esos bloques también declaran reglas ilegibles.
→ `SPEC-app-local§11`, recibo 0141 (archivo privado), recibo 0375 (archivo privado).

## Cargar estados: el plan es de LECTURA, el que ingiere es `ops/cargar.sh`
`cargar.mjs` no escribe un byte; `plan`/`plan-item` PREDICEN (mismos guards vía `resolverPerfil`).
El plan indexa `(emisor, mes)`, jamás un renglón numerado. `todo` es UNA ingesta N veces (sin
`--force`, sin OCR). El carril OCR es `sh ops/cargar.sh ocr <emisor> <mes>`. →
recibo 0110 (archivo privado), recibo 0114 (archivo privado).

## Una carpeta por CUENTA
`_cuentas/<emisor>/<cuenta>` para cuenta, `<emisor>/<tarjeta>` para tarjeta (`rutaDeArchivo`). El
token corto de `cuenta` es el guard (≤ 40 col). Separar la carpeta NO mueve el LECTOR ni pide
migración (`claveDePerfil` resuelve por 2º segmento). Amex se separa por la identidad que el
documento imprime. → recibo 0115 (archivo privado).

## La ingesta aporta el saldo de la tarjeta (observación, no sello)
Un estado aporta la deuda total de `tarjeta.saldo` SOLO (`observacionDeSaldoDesdeEstado`): capa de texto
(no OCR), cuadre exacto, estado en vigencia, carpeta inequívoca; qué se usa y su ✓ lo decide el resolvedor
(I6, recibo 0401). `totales.verificable` NO significa "se leyó bien" (el juez es el CUADRE). Se fecha con
el DOCUMENTO, no el reloj. `declarado` se registra y no verifica. → recibo 0093 (archivo privado).

## La institución de una tarjeta nace en el modelo
`tarjeta.institucion` es la fuente autoritativa; `emisores.json` sólo concilia (`vincular-emisores`,
dry-run por default). → recibo 0164 (archivo privado); `scripts/lib/puente-emisores.mjs`.

## Una rota de LECTURA se nombra, y el anterior se encadena AL INGERIR (R3)
`firmasDeLectura` NOMBRA la forma (anterior-sospechado · cierre-sospechado · eco-del-cierre); sólo
`rota` al centavo, sospecha (no cambia estado ni exit). E3 vive UNA vez (`ecuacionE3`).
`encadenamientoAlIngerir` (cableado ANTES del dry-run) rechaza `[anterior-no-encadena]` sólo para
`operandos-de-dos-bloques` (hoy santander-crédito); el carril `--manual` NO pasa por acá. →
recibo 0244 (archivo privado).

## El CAT (`tarjeta.cat` + `tarjeta.cat_supuesto`, §CAT)
El CAT NO es la tasa (compuesto, publicado por el emisor, no se recalcula). SON DOS columnas
(migración 0024); pedilo por `catDeTarjeta` (NIEGA). **NINGÚN cálculo lo consume: se DECLARA**
(`vistasDeSlot` vacío ⇒ cajón `(sin tablero)`). Es el primer campo que NO se puede escribir solo
(`ACOMPANANTE_DE_CAMPO`). El LECTOR sigue abierto (falta `columna-bajo-encabezado`). →
recibo 0143 (archivo privado), `0178`; `SPEC-finanzas§CAT`.

**La junta sola de los lunes (FC-Entry 080):** un tercer lanzador de `claude` sobre la misma bitácora, `scripts/cfo-junta.mjs` (agente `sh ops/cfo-junta.sh`). Su corrida lleva `--tope-corrida 8` al servidor del asesor (sólo achica; la novena llamada se niega con `tope-de-la-corrida`), toma `consulta.lock` junto a la bitácora (compartido con «Tu semana») y guarda sólo la última junta en `data/asesor/junta.json`, en seudónimos. La bitácora no la lleva.
