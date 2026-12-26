# Tablero y pagos: detalle de las reglas

Índice en AGENTS.md (sección «Áreas»). Cada bloque es la sección original, sin cambios de texto.

## Tablero (SPEC-tablero)
Hoja única v0.1 (§9–§13); render PURO en `scripts/lib/tablero.mjs` (`renderTablero`, sin `fs` ni
`ledger`); CLI `--db` SÓLO LECTURA vía `tablero-modelo.mjs`. **El tablero no calcula: compone o
declara.** Las dependencias de cada panel se declaran en `DEPENDENCIAS` (`verificacion.mjs`). →
recibo 0091 (archivo privado), recibo 0092 (archivo privado), recibo 0098 (archivo privado).

## La compuerta de confianza tiene TRES estados, no dos
**`confiable` es vacuamente cierto del conjunto vacío**; el juez es `estadoDeConfianza`
(`verificacion.mjs`: `confiable` · `sin-datos` · `no-confiable`) con `n_evaluados`, el MISMO de
`verificar listar` y de «Los Huecos». Un panel cuyas entidades no existen dice `⊘ sin datos`
(palabra + glifo, sin chips), jamás un cero mudo. Todo `conf` armado a mano declara `n_evaluados`.
→ recibo 0169 (archivo privado), recibo 0170 (archivo privado), recibo 0189 (archivo privado) (y `estrategia-deuda` /
`verificar-pantalla` en esos mismos recibos).

## Pagos y deuda (`SPEC-tablero§14`)
`pagos-contrato` (hoja sin imports) · `pagos-modelo` (PURO) · `pagos-disco` (readOnly) ·
`scripts/pagos.mjs`; armado único `leerModeloPagos`. La VISTA `pagos-pantalla` NO juzga (valida y
dibuja; compuerta no confiable calla ESA sección; celda `sin-dato` ⇒ `.ghost`). Toda cifra es
`Celda` y toda compuerta `Compuerta`, fail-closed. **Un solo juez**: el veredicto ES `planDeCortes`,
el orden ES `ordenPayoff`. El pago mínimo es campo del modelo (`pago_minimo_centavos`, migración
0032; fuentes en `fuentesDeCampo`, recibo 0408; único campo señalable + tecleable). Las declaraciones se
guardan fechadas (migración 0031, clase CERRADA, monto por STDIN) y qué vale hoy lo decide UNA
función (`declaracionesVigentes`). **Los gastos fijos se descuentan UNA vez, en lo disponible**: el paso
`necesario` de `cascadaDeSacrificio` los NOMBRA y no los resta (recibo 0294). `--html` es OPT-IN con `salida-segura.mjs`. La puerta al
teléfono (D1=b′, recibo 0255) es UNA pantalla bajo los 12 guards de §14-G (la permanente: §14-J). →
recibo 0247 (archivo privado) … recibo 0255 (archivo privado) (PR 1, 2a, 2b, 3, 4).

## La puerta PERMANENTE del teléfono (`SPEC-tablero§14-J`)
Reemplazó a la de minutos (`ops/pagos.sh abrir|estado|cerrar` RETIRADOS; el receptor `--pagos` queda sólo
para arneses, falsador `sh tests/herramientas/falsar-fuga-pagos.sh`). **El canal no cambia; cambia la
defensa**: una sesión por DISPOSITIVO (el código ENROLA; sólo el hash en `data/tablero/`, atada al nodo
por `X-Forwarded-For` + `whois`), caducidad 90/30 días, revocación desde la Mac, ACL por dispositivo.
Tres fallos cierran la VENTANA, jamás apagan; sin reloj de proceso; `/apagar` → `/salir`; puerto 8095;
`launchd` + `caffeinate -s`; sólo lectura del LEDGER. **Ningún agente toca Tailscale** (la ACL y quitar
`funnel` son del CAPITÁN, §14-J-5): toda prueba pone primero en el `PATH` los stubs de
`tests/herramientas/stubs-tablero.mjs` (perillas por ARCHIVO: launchd no hereda el entorno) con `HOME` y
`FC_LAUNCHAGENTS` temporales. El juez: `sesiones-telefono.mjs` PURO (nueve motivos cerrados) +
`sesiones-disco.mjs` (sólo hashes, huella antes de escribir), por `ctx.juez` (sin él, el de minutos).
`tailscale whois --json` es la ÚNICA invocación de tailscale del receptor (`crearQuienEs`), con tope
`TOPE_WHOIS_MS` (15 s): con la Mac cargada tarda más de 3 s y un tope corto niega con `nodo-desconocido`
(perilla `whois-lento` de los stubs, recibo 0448); publica y
despublica SÓLO `scripts/tablero-siempre.sh` en su `trap`. CLI: `scripts/tablero-telefono.mjs` (≠
`scripts/tablero.mjs`, la hoja única). Falsador `sh tests/herramientas/falsar-tablero-siempre.sh`. →
recibo 0280 (archivo privado), `0281`, `0283`. **Sigue sin escribir y lo DICE** (D-4, recibo 0320): una sola lista de
próximos días por página, toda invitación con «en la Mac» (`telefono-solo-lectura.test.mjs`).
**`/gasto` es AGREGADO** (D-GASTO, 0343): composición B (hábitos, categorías, tendencia, bancos, ritmo),
sin comercios ni movimientos; `gasto-telefono.mjs` compone `explorarGasto({conComercio:false})`, jamás
`comercioDe` (0328 intacto). Exige sesión y `ctx.leerGasto` (sin él, `ruta-inexistente`); sin JavaScript.
Por qué: el detalle queda en la Mac. → `gasto-telefono{,-disco,-pantalla}.mjs`, `gasto-telefono.test.mjs`.
**La portada es `paginaTableroTelefono`** (`pagos-app.mjs`): `?nivel=` sólo relee; pagos vive en `/pagos`; cobertura antes de cifras. → recibo 0362 (archivo privado) (D2=a; alto aprobado, b).
**The shared kit and dashboard enforce the same 13 px minimum in both layouts.** At narrow widths keep row amounts at 1rem, including inside disclosures. → `docs/design-language.md`.

## El DÍA DE PAGO de préstamo y gasto fijo (D4 de `SPEC-tablero§14-H`, E6 del asesor)
`dia_pago` (migración 0040, nullable, 1..31) entra por `set-prestamo`/`set-gasto-fijo --dia-pago`;
`diaDePago` (`cortes-de-pago.mjs`) es la ÚNICA forma del día. **Un préstamo sale de «sin fecha» sólo
ENTRANDO a sus ventanas** (`cortesDePrestamo`, mensualidad de `mensualidadDeCortesDesde`); el resumen
de `planDeCortes` sigue siendo de TARJETAS: filtrá por `entidad` (tarjeta y préstamo pueden llamarse
igual). Lo CALCULADO reintegra esa mensualidad (`reintegroDeMensualidades`) y su «ya lo pagué» sigue la
regla de la tarjeta sólo si `efectosDePagos` recibe `hoy`. El gasto fijo con día va a la agenda, jamás
a lo exigido. → NOTA de D4 en `SPEC-tablero§14-H`; recibo 0288 (archivo privado).

## El PRESUPUESTO del hogar (PR-1 del plan de salida de deudas)
`presupuesto-modelo` (PURO) + `scripts/presupuesto.mjs` (CLI). **No simula deuda ni persiste: compone**
(`componer`, `taxonomy.necesidad`, `planDeRegistro`, `normalizarCompromisos`). Cubetas por mes;
`capacidadDeAbono` en tres niveles (D-A); diario = RANGO ±15% por quincena (nunca cifra exacta).
**D-R2/D-R3 (GO 2026-11-05)**: la ventana es `ventanaDePagos`; los apartados exigibles son
`apartadosDelPlan` y bajan margen diario y abono, sin cambiar el tope histórico por categoría.
Anuales por `gasto_fijo` (0046, `set-gasto-fijo`, monto por STDIN); un hueco no es cero.
Por qué: D-F y D5 quedaron enmendadas. → recibo 0342 (archivo privado).
**El piso de caja es `pisoDeCaja`** («piso b», GO 2026-11-11): sólo `cuenta.de_gasto` por
`set-cuenta --de-gasto`, sin cuentas de metas; el saldo exige verificación vigente del juez
existente. Sin ella se dice y se conserva el rango. → `SPEC-tablero§14-I`, recibo 0342.
Leak-safe: `--json` sin montos; denominador viaja declarado. **El presupuesto por categoría NO es
otro presupuesto: es el tope DESGLOSADO** (`presupuestoPorCategoria`, D1=a): mayor residuo ⇒ Σ
referencias libres = tope de `capacidadDeAbono` al centavo; lo sin categoría es renglón propio y
jamás se reparte. **Con límites propios (`limite-categoria`, migración 0053, FC-Entry 056 y 057, recibo 0441)** la propuesta sigue siendo ese desglose y lo que RIGE es el límite: lo que va a deuda cambia en Σ(propuesta − límite) al centavo, repartida entre lo libre y lo necesario de cada categoría (`ajusteDeLimites[nivel] = {libre, necesario}` en `capacidadDeAbono`; las trazas llevan `tope-del-nivel` + `limites-propios` y `necesario-medido` + `limites-en-lo-necesario`); un mes se juzga con el límite que regía en él (`limiteEnMes`) y un retiro es una fila fechada con `centavos` nulo; sólo la fila con límite propio dice dentro/cerca/pasado (`estadoDeQuincena`); sin límites NO aparece ninguna llave nueva (byte a byte). La app los pone y los retira desde «Tu presupuesto», y el panel del tablero dice «llevas $X de $Y» sólo de los que van cerca o pasados (recibo 0443). → recibo 0262 (archivo privado), recibo 0284 (archivo privado), recibo 0441 (archivo privado), recibo 0443 (archivo privado).

## El MODO AHORRO en el `ModeloPagos` (PR-2)
`plan-ahorro` (PURO) compone; `pagos-modelo` vuelve `Celda`. `VERSION_MODELO_PAGOS` = 2: el
validador EXIGE `plan.presupuesto` / `plan.escenarios[]` / `plan.recomendacion` / `plan.saldar_en`.
Los dos órdenes gastan LO MISMO por mes; el declarado va SIN programado. Porcentajes por
declaración (migración 0033, `pct`); sin declaración rige el default (`fuente:"por-defecto"`).
Lo disponible y el abono extra salen del PLAN (enmienda 2026-10-07); la declaración GANA. **El
colchón también (D6=a, v4)**: una meta `colchon` fija el objetivo y lo apartado (su avance de
`progresoDeHorizonte`) descuenta los meses previos; sin ella, la regla DICHA (`colchonDelPlan`). →
recibo 0263 (archivo privado), recibo 0291 (archivo privado).

## El atajo del PRESUPUESTO (`ops/presupuesto.sh`)
**Compone, no calcula** (`presupuesto.mjs` + `pagos.mjs --json`); sin `--montos` ninguna superficie
recibe cifras. `declarar` pregunta los tres porcentajes por stdin; `ver` reutiliza `ops/app.sh`. →
recibo 0264 (archivo privado).

## El seguimiento INTRA-MES: actividad PROVISIONAL
El export de actividad vive en `actividad_provisional` (migración 0034), **jamás** en `transaccion`;
la leen SÓLO las superficies del presupuesto. **La ventana es POR CORTE, no por mes** (el corte es
el último movimiento de sus estados; `cubiertaPorCorte`; migración 0035). **Una fila, una tarjeta,
y la tarjeta se ata sola** (`atarCuentas`, terminación de capa de texto + historial; migración 0036).
→ recibo 0266 (archivo privado) … recibo 0269 (archivo privado).

## El «Tablero del hogar» (`/tablero` de la app local + compacto en el teléfono)
Pedido del capitán 2026-10-07. **Compone, no calcula**: `tablero-hogar-modelo` (PURO; sus únicas
reglas propias: `UMBRAL_CERCA_PCT` y la ventana de 6 meses) · `tablero-hogar-pantalla` (PURA; reusa
`celda`/`hueco` de `pagos-pantalla` y `graficas.mjs`) · `tablero-hogar-disco` (armado ÚNICO, UNA
apertura del libro por `leerModeloPagos({extra})`). El nivel se ELIGE con `?nivel=` (enlaces, sin JS)
y NO se escribe. Sin montos se dibuja `proyectarSinMontos`, sin gráficas ni barra. **⚠ `sumarMeses`
no acepta negativos: usá `moverMes`.** A 390 px se mide con `node tests/herramientas/arnes-visual.mjs`
(desborde, cifras ≥ 16 px, tocables ≥ 44 px; el `eval` del puente: bajo `emulate` no guarda capturas;
el medidor necesita una página ya seleccionada en su sesión de navegador). The layout is the approved design («Por decidir» (up to 3 cards, nothing when nothing is open) · Hoy · Nivel de ajuste · Este mes · A futuro; the level selector no longer lives in the header, receipt 0449): **un ESTADO VACÍO
(lo que el modelo aún no tiene: una primera meta) va en borde `linea` y lo DECLARA el modelo
(`metas`); un HUECO sigue en borde `ojo`.** El presupuesto por categoría (`categorias`, versión 3)
es el desglose de P1: su juez ES el objeto `mes.tope`, sin pastilla por categoría, y se queda en la
Mac; al teléfono van sólo los AVISOS de las categorías con límite propio cerca o pasadas
(`seccionLimitesCompacta`, FC-Entry 058 retira D2=a; recibo 0442), con las clases de la lista de metas
para que sin límites la página no cambie ni un byte, y con el glifo, la palabra y el orden de
`avisos-de-limite.mjs`, los mismos de la Mac (recibo 0444). **Pulido visible (recibo 0449).** On the phone the secondary content arrives FOLDED with `plegableTel` / `bloquePlegable` (`<details>`, no JS; at wide widths `::details-content` opens them by itself): the first screen brings «Por decidir» (when something is open), lo libre del día, el próximo pago and at most one notice, and the written limit of 2532 px at 360 has no check yet. **Each SVG chart is drawn once per width** in `ANCHOS_DE_GRAFICA` at scale 1 (`svg.gv`, `porAncho` in `graficas.mjs`); `CSS_GRAFICAS` shows the widest that fits, so text stays 13 to 15 px; tests counting across the HTML see all. A month without a statement is a «sin estado» stub, never a bar or a zero. Un conteo en CERO no es una alerta; un `?` dice POR QUÉ en palabras. Las clases del tablero
viven bajo `.tablero` y aun así chocan con las globales (`.bloque`, `.num` de la puerta): medí en las
DOS superficies. **Las metas (M3) son `progresoDeHorizonte` tal cual** (el veredicto no se
redecide); la línea del choque (D5) sale si y sólo si una meta activa pide aporte antes del mes
libre; D-R3 enmienda D5: esos aportes ya bajan el plan (recibo 0342); en el teléfono, una línea por meta activa. **Un solo veredicto de lo
libre CON pastilla por pantalla (el de la quincena) y toda palabra de lo libre lleva su VENTANA
delante (`veredictoDeLoLibre`); el nombre de cada cifra sale de `NOMBRES_DE_CIFRA` (`nombres-del-hogar.mjs`), jamás
escrito a mano** (recibo 0308). → recibo 0274 (archivo privado),
recibo 0278 (archivo privado), recibo 0287 (archivo privado), recibo 0290 (archivo privado), recibo 0308 (archivo privado). **El teléfono: ≥ 13 px y 4.5:1; la Mac, el diseño** (`letraDelTelefono`, juez `medir-texto.js`): recibo 0317 (archivo privado). **«La cuenta, paso a paso» (T2, recibo 0390)**: una cifra derivada que se rehace con lápiz lleva su `traza` (`pagos-contrato` v5: operandos-Celda + destino como DATO; el validador la MIDE al centavo y la EXIGE en `a_deuda`, tope y disponible); la vista la dibuja con `cuentaDeCifra` sólo con `vinculos` (la Mac; el teléfono no). Un plegable no muestra ids: el supuesto se escribe en palabras (`tablero-cuenta.test.mjs` lo barre).
**En una `.lista` el monto lleva cifras, jamás un hueco con glosa** (va `.debajo`; concepto ≥ 13ch, medido a 1100/390 por el arnés visual): recibo 0324 (archivo privado). **Las cifras del tablero son REDONDAS salvo lo que se PAGA** (D1 = a): sus secciones usan `notasDelTablero()` (sin `≈n` en pantalla; el supuesto va al «De dónde sale cada cifra» de CADA panel) y lo pagable pide `celda(…, { formato: "pago" })`; `pesos` de `pagos-pantalla` sigue `exacto` por defecto: recibo 0358 (archivo privado). **Today on the local dashboard:** follow the [overview rules](../design-language.md#reading-the-three-overview-screens) for its daily figure, pay-period judgement and three supporting figures. Keep the full derivation in `deDonde(n, extra)`. En la agenda, los «sin fecha» de Próximos son UN renglón a `/registro` (`registroEn`), sin botón por pago; el «~ declarado» suelto se dice con la etiqueta (`celda(…, { marca:false })` + `etqOrigen`); los chips de alertas son ENLACES (`enlaces`), jamás comandos. **Y «Este mes» (PR 4, recibo 0360)**: ninguna gráfica del tablero repite su título (`sinTitulo` en `graficas.mjs`), los meses van «may» y el en curso al 55 % con `*` (`etiquetas`/`actuales`, jamás la caja punteada con datos), la línea de ingreso y las del gasto libre llevan RÓTULO DIRECTO (`linea.etiqueta`, `rotuloHoy`/`rotuloTope`, enmascarados con `montos:false`) en vez de leyenda — «Ingreso contra gasto» queda con la leyenda de las CUATRO cubetas (el costo de deuda no entra: se mide en «Tu gasto», dicho en el plegable) — y «Presupuesto por categoría» son las barras del mockup de Presupuesto (`hbarras`/`pista` + raya `.ref`, UNA escala común, dirección en palabras), con el comando plegado. **Y «A futuro» (PR 5, recibo 0361)**: «Deuda por cuenta» es la LISTA numerada `.hbarra` (barra del color de su cubeta sobre UNA escala común, «monto · tasa»; la tasa 0 de un préstamo es un hecho), la recomendación se lee como nota y «ya lo pagué»/«al nivel que miras» van al plegable; las tarjetas de nivel son de TRES líneas («a deudas al mes» va al plegable), `svgLineas` también gana `sinTitulo` y meses «may», y la leyenda nombra el nivel a secas (la línea del que se mira es la gruesa); las metas no muestran comando (va plegado) y el colchón va al plegable.

## «Ya lo pagué» (`SPEC-finanzas§pago-hecho`, recibo 0275)
Una marca de pago es la tabla `pago_hecho` (0037; fuente siempre `declarado`; se RETIRA, no se borra).
Escribe SÓLO `onboarding-mantenimiento marcar-pago|retirar-pago` (monto por STDIN o `--del-modelo`;
`--monto` se niega) — la terminal (`sh ops/pagos.sh pague`) y la app (P6, CLI hijo) por la misma
puerta. El ESTADO no se guarda: lo deriva `pago-hecho.mjs` contra estados vigentes y actividad
(±`TOLERANCIA_DIAS_DUP`, monto exacto, unicidad mutua; lo provisional confirma, nunca desmiente). La
REGLA DE LA RESTA (`efectoSobreCifra`) decide qué cifra recibe el pago; la RESTA vive en
`planDeCortes` (corte pendiente, lo que sale de lo disponible), así el `cabe` es uno. Un CLI nuevo que
muestre deuda compone la lib (`pagosHechosDesde`, `pago-hecho-disco.mjs`), no la copia. D-P3 = (b).
El tablero del hogar dice su deuda (total, por cuenta) TRAS pagos ELIGIENDO las celdas del modelo
(`deudaPorCuentaTrasPagos`), nunca restando. Falsador:
`sh tests/herramientas/falsar-pago-hecho.sh`. → `SPEC-finanzas§pago-hecho`. **El refinanciamiento (0402)**: `marcar-pago --traspaso-de <préstamo>` (0051) resta como cualquier marca pero NO sale de lo disponible, y sin su préstamo vivo no baja nada (`efectoSobreCifra`); el alta del préstamo es `registro.simular` (acto `acciones/refinanciar.mjs`, `/registro/refinanciar`, `cotidiana`). → `SPEC-onboarding§refinanciamiento`, `§pago-hecho-6`.

**A payment's offer reads the person's marks where its row is born** (`pendienteDelPago`, `marcadoDeUnPago` in `pago-hecho.mjs`; FC-Entry 111): the agenda matter of `asuntos-cfo.mjs` becomes «Hecho» (the board's «Pagaste…» row with «Deshacer») when a valid mark of that due date leaves nothing due (a known zero or a credit in favour), and keeps what is left otherwise; «Ya lo pagué» drops «Pagué el total» / «Pagué lo previsto» by the same reading, matching the row's own due date. What is left is a card's statement figure less that due date's marks the statement does not hold yet (asked of the statement's own period, `cubierta_periodo`, not of the mark's `efecto`, which speaks for the registered debt; never twice, and never another due date's) or a loan's instalment less the marks; a gap is never covered; a zero or a credit is a number, not a gap, but only with a valid mark. On the board a card whose sheet gate is not open reads as unmarked. Why: those rows were built from agenda events alone, so a paid payment was offered twice. A mark counts unless retired, contradicted by its statement, or without an effect (`resta`, `ya-incluido`) on that figure; nothing is inferred, and the next statement still confirms it. Test: `pago-marcado-recorrido.test.mjs`, `pago-marcado-tablero.test.mjs`; receipt 0551.

## Lo que vence en CADA corte: `calendario-pagos --cortes`
`pago del corte = saldo − diferido a meses`; **`tarjeta.msi` NO es el juez de nada** (texto libre):
sin MEDICIÓN del diferido, `pagoDelCorte` NIEGA (`diferido-no-medido`). El diferido lleva FUENTE
(estado-de-cuenta / declarado). Lo disponible entra DECLARADO y no se deriva (para el `ModeloPagos`
sí se calcula — ver MODO AHORRO). `prestamo` SIN `dia_pago` ⇒ `sin_fecha`, `alcance_completo:false` (con día: abajo).
Acá NO se decide ningún orden de pago (se ordena por fecha). Banderas repetibles acumulan
(`REPETIBLES`). → recibo 0205 (archivo privado).

## Lado del ingreso: entidad `ingreso` + `prestacion` (SPEC-PL fase E)
Pedí el número por `montoDeIngreso` (NIEGA con motivo; nunca `?? 0`) y el calendario por
`calendarioDePago` (nunca supongas `mensual`; `quincenal` exige `dia_pago_2` distinto). `dispone_en`
es un CONJUNTO de meses, jamás una ventana. Los guards de `set-*` se evalúan sobre la fila
RESULTANTE. `clase_flujo` es el campo portante. `ingreso`/`prestacion` NO se preguntan en la
entrevista. Toda entidad nueva se agrega en los DOS lados de la guarda (`totalEntidades` +
`totalEntidadesDB`). → recibo 0102 (archivo privado).

## La proyección de caja LEE el registro (SPEC-PL fase C)
Un consumidor pide los insumos a `lib/proyeccion-registro.mjs` (PURO; `planDeRegistro` traduce filas
a `extras` + `reduccionVidaPorMes`). La quincena NO cambia el total (el neto se declara al mes);
cambia la forma y el primer mes. El prorrateo se DERIVA (`proporcionDelMesDeInicio`). Las banderas
del CLI son OVERRIDE y REEMPLAZAN (no suman). `vida` = gasto bruto; los vales la bajan como REDUCCIÓN.
→ recibo 0111 (archivo privado).

## Abono para saldar TODA la deuda (`abono-deuda`, §P9)
Composición, no motor nuevo: recurrencia de `escenarioPago` + orden de `ordenPayoff` + veredicto de
`veredictoPagableEn`; orquestación (abono X que rueda + bisección del mínimo) PURA en
`lib/abono-deuda.mjs`. El pago programado del préstamo sale de `normalizarCompromisos`; saldado
antes de su horizonte ⇒ `ajusteComprometidoPorSaldado` (sin doble castigo). El hogar de oro fija las cifras: `tests/fixtures/hogar-de-oro/hoja.md`; cambia hoja y recibo si cambian. → recibo 0138 (archivo privado), recibo 0371 (archivo privado).

## El dial de REPARTOS en `abono-deuda --repartos` (§P10)
`--repartos` imprime 11 filas (0%→100%) repartiendo X entre la deuda MARCADA y el resto (derrame
mutuo, dinero nunca ocioso). Oráculo: `pct=100` ≡ `simularPlanDeuda([marcada, …resto])`. La
compuerta `gateDeRepartos` es MÁS ESTRICTA que `--saldar-en` (el interés es el entregable). →
`SPEC-DP§P10`; `scripts/lib/abono-deuda.test.mjs`.

## Un gasto fijo dice QUÉ LE PASA AL DINERO (`clase_flujo`)
`gasto-real` vs `transferencia-interna` + `cuenta_destino` (migración 0020): sin la clase, una
aportación al retiro y una manutención se registran idénticas. Pedila por `claseDeGastoFijo`
(NIEGA); `efectoDeGastoFijo` da la nota que toda salida debe imprimir. El destino se DECLARA, no se
acumula. El horizonte es un `evento` con la MISMA etiqueta. → recibo 0109 (archivo privado).

## Formulario: gastos fijos, compromisos, y la lista que impide olvidar
Secciones en la MISMA tabla `SECCIONES` (`lib/formulario-nomina.mjs`); el id de sección es el prefijo
de sus controles y NO admite guion bajo. Dos bloques con la MISMA etiqueta se RECHAZAN. La lista
contra el olvido sale de `taxonomy.json` (`recordatorio-gastos.mjs`; se IMPRIME, no dibuja controles).
→ recibo 0109 (archivo privado); `lib/formulario-nomina.mjs`;
`lib/recordatorio-gastos.mjs`.

## Las METAS: `set-meta` es la ÚNICA puerta (`SPEC-finanzas§horizontes-H2`, recibo 0286)
Tabla única `CAMPOS_META` + guard de referencias y `targetDeMeta` (NIEGA, jamás `?? 0`) en
`scripts/lib/meta.mjs`; la forma la juzga `validarMetaUpdate` sobre la fila RESULTANTE. **El
objetivo llega por STDIN** (`--target` ⇒ exit 2) y `slot-set` niega objetivo y cadena de una meta.
`depende_de`/`cuenta` fail-closed y canónicas, sin ciclos; `orden` único (DDL); `estado` cerrado
(NULL ≠ `activa`; el alta escribe `activa`); descripción opcional (el nombre es la etiqueta). Atajo:
`sh ops/metas.sh nueva|ver`. **El avance lo dice `progresoDeHorizonte`** (`progreso-horizonte.mjs`,
PURO, M2, recibo 0289): con `cuenta` es su saldo en CASCADA por `orden` (la última toma lo que sobra;
fail-closed sin orden o con un hueco arriba), sin cuenta ES `progresoDeMetas`; veredicto cerrado
`VEREDICTOS_DE_HORIZONTE`. El plan lee la meta `colchon` (M4, recibo 0291). **`libre-de-deudas` es un valor
RESERVADO de `depende_de` y una etiqueta que ninguna meta puede llevar** (M5, recibo 0301): lo resuelve
`resolverLibreDeDeudas` contra el camino del NIVEL que se mira (inicio = `libre_en`, fecha = abono liberado en cascada).

## El orden de payoff: avalancha sobre TODO + la deuda MARCADA va primero
TODAS las deudas (tarjetas Y préstamos) compiten por tasa; la deuda con PERSONAS va PRIMERA por
excepción declarada (`excepcionPrioritaria`, marcada con `set-prestamo --prioritaria`, migración
0026). Los dos casos degenerados hablan (una/ninguna/más de una). Los grupos de tasa se computan POR
TRAMO con offset. **La tasa 0 de un PRÉSTAMO es un hecho (sin interés), no un hueco**: la tarjeta
sigue exigiendo > 0 y una tasa AUSENTE sigue siendo `null` (`sin-interes` ≠ `lineal-sin-tasa`). →
recibo 0161 (archivo privado), `0163-*.md`, `0295-*.md`.
