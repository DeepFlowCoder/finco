// Tests de pdf-estado — BBVA (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parsePaginas, agruparFilas, parseImporteACentavos, extraerMovimientos, verificarContraTotales,
  PERFILES, parseFechaBBVA, resolverFechasExplicitas, extraerTotalesBBVA, leerResumenBBVA,
  limiteDetalleSantanderCredito, limiteDetalleBBVA, columnasDeEncabezado, columnaLlamada,
  caeEnLaColumna, seccionDeLaFila,
} from "./pdf-estado.mjs";
import { CLASIFICACIONES, CLASIFICACION_NO_ESTABLECIDA, CLASIFICACION_REGISTRO_DE_ACLARACION, NOMBRE_COLUMNA_MONTO, VIA_COLUMNA_MONTO, VIA_IMPORTE_UNICO } from "./fuera-del-detalle.mjs";
import { identidadDelResumen } from "./veredicto-explicable.mjs";
import { leer } from "../../tests/herramientas/pdf-estado-ayudas.mjs";

// ─── BBVA (SPEC-F2§D1 / recibo 0094) — fecha explícita DD-MMM-YYYY y totales de dos columnas ──

test("parseFechaBBVA lee día, mes y año del token compuesto (el mes es dato, no inferencia)", () => {
  assert.deepEqual(parseFechaBBVA("15-ENE-2026"), { dia: 15, mes: 1, anio: 2026 });
  assert.deepEqual(parseFechaBBVA("3-feb-2026"), { dia: 3, mes: 2, anio: 2026 });
  assert.deepEqual(parseFechaBBVA("29-DIC-2025"), { dia: 29, mes: 12, anio: 2025 });
  assert.equal(parseFechaBBVA("15"), null, "un DD desnudo no es fecha BBVA");
  assert.equal(parseFechaBBVA("15-XXX-2026"), null, "mes fuera del vocabulario");
  assert.equal(parseFechaBBVA("15-ENE"), null, "sin año no es fecha BBVA");
});

test("resolverFechasExplicitas valida día-en-mes y devuelve ISO sin inferir cruce", () => {
  const r = resolverFechasExplicitas([
    { dia: 15, mes: 1, anio: 2026 },
    { dia: 28, mes: 12, anio: 2025 },
  ]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.fechas, ["2026-01-15", "2025-12-28"]);
  assert.equal(resolverFechasExplicitas([{ dia: 31, mes: 2, anio: 2026 }]).motivo, "dia-invalido-para-el-mes");
  assert.equal(resolverFechasExplicitas([{ dia: 1, mes: 13, anio: 2026 }]).motivo, "fecha-no-legible");
});

test("BBVA — extraerMovimientos captura FECHA…IMPORTE con dos fechas, signo separado y fecha explícita", () => {
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-07", perfil: PERFILES.bbva });
  assert.equal(r.ok, true);
  assert.equal(r.meta.perfil, "bbva");
  assert.equal(r.meta.regla_de_fecha, "explicita");
  assert.equal(r.filas.length, 3, "3 movimientos; las filas TOTAL no son movimientos");
  assert.deepEqual(r.filas.map((f) => f.fecha), ["2026-01-15", "2026-01-18", "2026-01-20"]);
  assert.deepEqual(r.filas.map((f) => f.monto_centavos), [-10000, -5000, 5000], "cargo→negativo, abono→positivo");
  assert.equal(r.filas[0].descripcion, "TIENDA SINTETICA", "la descripción excluye las dos fechas y el signo");
  assert.equal(r.filas[2].descripcion, "PAGO RECIBIDO");
});

test("BBVA — administración de tarjeta es COMISION y queda fuera de TOTAL CARGOS", () => {
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva });
  const totales = extraerTotalesBBVA(pgs);

  assert.equal(r.ok, true);
  assert.equal(r.meta.excluidas_por_clase.comision, 2, "las dos redacciones son la misma clase");
  assert.equal(r.filas.some((f) => /ADMINISTRACION|ADM\.TAR\.TIT\./.test(f.descripcion)), false);
  assert.equal(verificarContraTotales(r.filas, totales, 0).ok, true,
    "el detalle cuadra contra el pie, que no incluye estas comisiones");
});

test("BBVA — extraerTotalesBBVA toma el PRIMER importe de la fila y niega el total de abonos", () => {
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const t = extraerTotalesBBVA(pgs);
  assert.equal(t.verificable, true);
  assert.equal(t.cargos, 15000);
  assert.equal(t.pagos, 5000, "TOTAL ABONOS sale '-$50.00' ⇒ se niega a positivo");
  assert.equal(t.saldo_anterior, 100000, "primer importe de la fila de 2 columnas, no el de la derecha (12.00)");
  assert.equal(t.saldo_cierre, 110000);
});

// ─── SPEC-F2§D1 (recibo 0130) — EL BLOQUE DE FLUJO, leído APARTE del pie del detalle ─────────
// Cifras sintéticas del fixture: apertura 1000, componentes 100 y 50, cierre de bloque 50,
// saldo regular 1100, saldo deudor total 1100. La columna derecha lleva un 12.00 que NO es del
// bloque, y ésa es la trampa que el corte de columna tiene que esquivar.

test("§D1 — leerResumenBBVA lee apertura, componentes, cierre y saldos del bloque de flujo", () => {
  const r = leerResumenBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.equal(r.ok, true);
  assert.equal(r.forma, "bbva");
  assert.equal(r.anterior, 100000);
  assert.deepEqual(r.cargos, [10000, 5000], "un componente por renglón, en orden de impresión");
  assert.equal(r.pagos, 5000);
  assert.equal(r.saldo_regular, 110000);
  assert.equal(r.saldo_cierre, 110000);
  assert.equal(r.saldo_a_meses, null, "el mes no imprime deuda a meses ⇒ AUSENTE, no cero");
});

test("§D1 — el corte de columna se DERIVA, y el renglón de la columna DERECHA no entra al bloque", () => {
  // El fixture imprime DENTRO del bloque un renglón que es sólo de la columna derecha (75.00,
  // una cifra CONDUSEF de 12 meses que no es flujo de este periodo) y con valor DISTINTO DE
  // CERO: si entrara como componente, la identidad dejaría de cerrar y el guard volvería a
  // acusar al banco. En los 8 estados reales esas cifras valen cero, así que este test es el
  // ÚNICO lugar donde el corte tiene dientes (recibo 0130 §note).
  const r = leerResumenBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.ok(!r.cargos.includes(7500), "el importe de la columna derecha no es un componente del flujo");
  assert.deepEqual(identidadDelResumen(r), { verde: true },
    "y con él afuera el bloque cierra: 1000 + 100 + 50 − 50 = 1100");
});

test("§D1 — los componentes NO se leen por etiqueta: un renglón nuevo del banco entra solo", () => {
  // El fixture del desacuerdo imprime un tercer componente ("Monto de intereses") que el
  // sintético no tiene. Nadie lo declaró en ninguna lista y aun así cuenta.
  const r = leerResumenBBVA(parsePaginas(leer("estado-bbva-pie-y-resumen-no-concuerdan.xhtml")));
  assert.equal(r.ok, true);
  assert.deepEqual(r.cargos, [10000, 5000, 2000]);
});

test("§D1 — el bloque mal formado se NIEGA nombrado, jamás se completa a ojo", () => {
  const w = (x, y, texto) => ({ x, y, x2: x + 20, texto });
  const pagina = (palabras) => [{ numero: 1, palabras }];
  const apertura = [w(24, 100, "Adeudo"), w(46, 100, "del"), w(62, 100, "periodo"), w(98, 100, "anterior"), w(196, 100, "1,000.00")];
  const saldos = [
    w(323, 200, "Saldo"), w(349, 200, "cargos"), w(544, 200, "1,100.00"),
    w(323, 214, "Saldo"), w(349, 214, "deudor"), w(381, 214, "total"), w(544, 214, "1,100.00"),
  ];
  const cierre = [w(24, 150, "Pagos"), w(54, 150, "y"), w(65, 150, "abonos"), w(196, 150, "50.00")];

  assert.equal(leerResumenBBVA(pagina([...apertura, ...saldos])).motivo, "resumen-sin-cierre-de-bloque",
    "sin 'Pagos y abonos' no se sabe dónde termina el bloque, así que no se suma nada");
  assert.equal(leerResumenBBVA(pagina([...apertura, ...cierre, w(323, 214, "Saldo"), w(349, 214, "deudor"), w(381, 214, "total"), w(544, 214, "1,100.00")])).motivo,
    "resumen-sin-saldo-regular", "sin el saldo regular no hay contra qué cerrar el periodo");
  assert.equal(leerResumenBBVA(pagina([...apertura, w(24, 120, "Otro"), w(150, 120, "10.00"), w(196, 120, "20.00"), ...cierre, ...saldos])).motivo,
    "resumen-renglon-ambiguo", "dos importes en la misma columna del mismo renglón: no se elige uno");
  assert.equal(leerResumenBBVA(pagina([...cierre, ...saldos])).motivo, "resumen-sin-apertura");
});

test("§D1 — `resumen` viaja en extraerTotalesBBVA y la CLAVE está siempre (null = ciego, con motivo)", () => {
  const t = extraerTotalesBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.ok("resumen" in t, "la clave presente es lo que declara que este perfil TIENE bloque propio");
  assert.equal(t.resumen.ok, true);
  assert.equal(t.resumen_motivo, null);
  // Y los cuatro campos del CUADRE no se movieron: siguen saliendo del pie del detalle.
  assert.equal(t.cargos, 15000);
  assert.equal(t.pagos, 5000);
});

// ─── FC-Entry 112 — a month that prints no «saldo cargo a meses» line ─────────────────────────────
// The invented statement prints «Saldo cargos» 1,100.00 and «Saldo deudor total» 1,100.00 and no deferred line.
// Each variant edits one printed word of it, so the case it reads differs from that statement in that word alone.
const SALDO_DEUDOR_TOTAL = 'yMin="388.000000" xMax="569.000000" yMax="397.000000">1,100.00<';
const CIERRE_DEL_BLOQUE = 'yMin="356.000000" xMax="221.000000" yMax="365.000000">50.00<';
const ETIQUETA_DEL_CIERRE = ">Pagos</word>";
const FIN_DE_PAGINA_1 = "</page>";
const conCambios = (...pares) => {
  let xhtml = leer("estado-bbva-sintetico.xhtml");
  for (const [de, a] of pares) {
    assert.ok(xhtml.includes(de), `the invented statement no longer prints ${de}`);
    xhtml = xhtml.replace(de, a);
  }
  return extraerTotalesBBVA(parsePaginas(xhtml));
};
const palabra = (x, y, texto) => `<word xMin="${x}.000000" yMin="${y}.000000" xMax="${x + 5 * texto.length}.000000" yMax="${y + 9}.000000">${texto}</word>`;

test("FC-Entry 112 — no deferred line, and a block that closes with «Saldo cargos» equal to «Saldo deudor total»: the deferred balance is measured at zero", () => {
  const t = extraerTotalesBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.equal(t.saldo_a_meses, 0);
  assert.equal(t.resumen.saldo_a_meses, null, "the block still says what the page printed: no deferred line");
  assert.equal(t.saldo_cierre, 110000, "the total debt is untouched");
});

test("FC-Entry 112 — a total above «Saldo cargos» with no deferred line is deferred debt the reader did not see: unknown, never zero", () => {
  const t = conCambios([SALDO_DEUDOR_TOTAL, SALDO_DEUDOR_TOTAL.replace("1,100.00", "1,200.00")]);
  assert.equal(t.saldo_cierre, 120000);
  assert.equal(t.resumen.saldo_regular, 110000);
  assert.equal(identidadDelResumen(t.resumen).motivo, "saldos-del-bloque-no-suman");
  assert.equal(t.saldo_a_meses, null);
});

test("FC-Entry 112 — a block that does not close proves nothing, even with both balances equal", () => {
  const t = conCambios([CIERRE_DEL_BLOQUE, CIERRE_DEL_BLOQUE.replace("50.00", "60.00")]);
  assert.equal(t.resumen.saldo_regular, t.resumen.saldo_cierre);
  assert.equal(identidadDelResumen(t.resumen).motivo, "identidad-interna-rota");
  assert.equal(t.saldo_a_meses, null);
});

test("FC-Entry 112 — a block the reader cannot read leaves the deferred balance unknown", () => {
  const t = conCambios([ETIQUETA_DEL_CIERRE, ">Otros</word>"]);
  assert.equal(t.verificable, true, "the totals of the reconciliation still come from the detail's footer");
  assert.equal(t.resumen, null);
  assert.equal(t.resumen_motivo, "resumen-sin-cierre-de-bloque");
  assert.equal(t.saldo_a_meses, null);
});

test("FC-Entry 112 — when the totals and the block read two different totals from one page, nothing is chosen", () => {
  // The totals take the row's first amount, the block the first one right of its label: an amount in the left column of
  // that row splits the two readings.
  const t = conCambios([FIN_DE_PAGINA_1, `${palabra(24, 388, "Otro")}${palabra(196, 388, "5.00")}${FIN_DE_PAGINA_1}`]);
  assert.equal(t.saldo_cierre, 500);
  assert.equal(t.resumen.saldo_cierre, 110000);
  assert.deepEqual(identidadDelResumen(t.resumen), { verde: true });
  assert.equal(t.saldo_a_meses, null);
});

test("FC-Entry 112 — a printed «saldo cargo a meses» line is read as printed", () => {
  const linea = [palabra(323, 402, "Saldo"), palabra(352, 402, "cargo"), palabra(381, 402, "a"), palabra(390, 402, "meses"), palabra(544, 402, "100.00")].join("");
  const t = conCambios([SALDO_DEUDOR_TOTAL, SALDO_DEUDOR_TOTAL.replace("1,100.00", "1,200.00")], [FIN_DE_PAGINA_1, `${linea}${FIN_DE_PAGINA_1}`]);
  assert.equal(t.saldo_a_meses, 10000);
  assert.equal(t.resumen.saldo_a_meses, 10000);
  assert.deepEqual(identidadDelResumen(t.resumen), { verde: true }, "1,100 + 100 = 1,200");
});

test("BBVA — el cuadre contra totales CIERRA sobre el fixture sintético", () => {
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-07", perfil: PERFILES.bbva });
  const t = extraerTotalesBBVA(pgs);
  const v = verificarContraTotales(r.filas, t);
  assert.equal(v.verificable, true);
  assert.equal(v.ok, true);
  assert.equal(v.direccion, "cuadra");
});

// ─── SPEC-F2§D1 — EL CAJÓN APARTE: el pie CIERRA el detalle, y lo de después no se pierde ────
//
// Los dos sentidos, los dos medibles sobre el mismo fixture: sin límite el renglón post-pie
// entra al cuadre y el mes NO cuadra; con límite el mes cuadra EXACTO y el renglón queda
// capturado aparte. Un test que sólo midiera el DESPUÉS no distinguiría la cura de un fixture
// que ya cuadraba.

const pagsTrasElPie = () => parsePaginas(leer("estado-bbva-seccion-tras-el-pie.xhtml"));

test("§D1-CAJON — el límite lo DECLARA el documento: donde imprime su pie", () => {
  const l = limiteDetalleBBVA(pagsTrasElPie());
  const filas = agruparFilas(pagsTrasElPie()[l.pagina - 1].palabras).map((f) => f.map((w) => w.texto).join(" "));
  assert.ok(/TOTAL CARGOS/.test(filas[l.fila]), `el límite cae EN el pie, no en una 'y' escrita a mano: ${filas[l.fila]}`);
  // Y se MUEVE con el documento: una constante no se movería.
  const corridas = pagsTrasElPie().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 40 })) }));
  assert.deepEqual(limiteDetalleBBVA(corridas), l, "la misma fila, aunque el documento se corra");
  assert.equal(limiteDetalleBBVA([]), null, "sin pie no se inventa un límite: se devuelve null y el alcance queda abierto");
});

test("§D1-CAJON — ANTES: sin límite el renglón post-pie entra y el mes NO cuadra", () => {
  const pgs = pagsTrasElPie();
  const sinLimite = { ...PERFILES.bbva, limiteDeDetalle: undefined };
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimite });
  const v = verificarContraTotales(r.filas, extraerTotalesBBVA(pgs), 0);
  assert.equal(r.filas.length, 4, "las 3 del detalle + la de la sección de después");
  assert.equal(v.ok, false);
  assert.equal(v.direccion, "sobra", "el detalle SOBRA sobre el pie: la forma exacta de los tres meses reales");
  assert.equal(r.fueraDelDetalle.length, 0, "y sin límite no hay cajón: el renglón está adentro, contando");
});

test("§D1-CAJON — DESPUÉS: el mes cuadra EXACTO y el renglón NO se pierde", () => {
  const pgs = pagsTrasElPie();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva });
  const v = verificarContraTotales(r.filas, extraerTotalesBBVA(pgs), 0);
  assert.equal(r.filas.length, 3);
  assert.equal(v.ok, true, "y con tolerancia CERO: es alcance, no umbral");
  assert.equal(v.direccion, "cuadra");
  // El renglón sigue existiendo, dos veces: en `omitidas` (que dice QUE había uno, leak-safe) y
  // en el cajón (que dice CUÁL). Acotar a secas tenía sólo la primera mitad.
  assert.deepEqual(r.omitidas, [{ fila: "p2:8", motivo: "fuera-del-detalle-cuadrable" }]);
  assert.equal(r.fueraDelDetalle.length, 1);
  const c = r.fueraDelDetalle[0];
  assert.equal(c.ref, "p2:8");
  assert.ok(c.texto.includes("ACLARACION"), "la fila entera, como se imprimió");
  // ENMENDADO (recibo 0136). Este fixture dibuja la sección con su TÍTULO y con una columna
  // `MONTO`, así que hoy el documento SÍ declara qué es el renglón y el cajón lo dice. Lo que no
  // cambió —y es lo que este test siempre midió— es que el mes cuadra y el renglón no se pierde.
  assert.equal(c.clasificacion, "registro-de-aclaracion", "el documento lo declara: su sección lo dice");
  assert.ok(c.importe_centavos > 0, "magnitud, sin signo");
  assert.equal(r.meta.conteo_consistente, true, "la fila sigue contando como candidata: el invariante no se rompe");
});

test("§D1-CAJON — el detalle lo leería como ABONO, y el cajón NO hereda esa firma", () => {
  // Ésta es la razón entera del cajón. El lector del detalle busca el signo en el PENÚLTIMO
  // TOKEN, y en esta sección ese token es un guion que pertenece a otra columna: sin límite el
  // renglón entra como CRÉDITO sin que nadie haya leído un signo.
  //
  // ENMENDADO (recibo 0136). El recibo 0134 llamó a esto "coincidencia de POSICIÓN". El informe
  // `finanzas-bbva-mapa-columnas` lo midió con el mapa de columnas de la propia sección y resultó
  // ser MÁS ESTRECHO: la `x` nunca participó — el lector clasifica por ORDEN de token. Y el guion
  // no era un signo suelto: es el guion del FOLIO, que el banco declara en sus propias notas.
  const pgs = pagsTrasElPie();
  const sinLimite = { ...PERFILES.bbva, limiteDeDetalle: undefined };
  const intruso = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimite })
    .filas.find((f) => /PROCEDENTE/.test(f.descripcion));
  assert.ok(intruso.monto_centavos > 0, "el lector del detalle lo firmaba como crédito (convención del ledger)");
  // Y de paso: la descripción que ese lector le arma le come tokens (su slice es el del detalle),
  // otra cara del mismo hecho. Por eso el cajón guarda la fila ENTERA y no una descripción.
  assert.ok(!/ACLARACION/.test(intruso.descripcion), "el mapa de columnas del detalle no es el suyo");
  const c = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle[0];
  assert.ok(!Object.keys(c).some((k) => /cargo|abono|signo/.test(k)), "y el cajón no hereda esa firma ni en el nombre de un campo");
  // La clasificación sale del ENCABEZADO de la sección, no de la fila: el motivo la nombra.
  assert.equal(c.clasificacion_motivo, "encabezado-cargos-no-reconocidos");
  assert.equal(CLASIFICACIONES[c.clasificacion].cuenta_como_movimiento, false,
    "clasificarlo no lo vuelve un movimiento: el cajón sigue sin alimentar ninguna suma");
});

test("§D1-CAJON — un estado SIN sección tras el pie no se mueve ni una fila", () => {
  // El control de no-regresión que importa: de los ocho estados reales, cinco cuadraban ya y
  // tienen que seguir EXACTAMENTE igual. Acá se mide sobre el fixture sano, que es de esa clase.
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const conLimite = extraerMovimientos(pgs, { periodo: "2026-07", perfil: PERFILES.bbva });
  const sinLimite = extraerMovimientos(pgs, { periodo: "2026-07", perfil: { ...PERFILES.bbva, limiteDeDetalle: undefined } });
  assert.deepEqual(conLimite.filas, sinLimite.filas, "misma lectura, fila por fila");
  assert.deepEqual(conLimite.omitidas, sinLimite.omitidas);
  assert.equal(conLimite.fueraDelDetalle.length, 0, "y el cajón vacío: no hay nada después del pie");
  assert.equal(verificarContraTotales(conLimite.filas, extraerTotalesBBVA(pgs), 0).ok, true);
});

test("§D1-CAJON — el pie lo nombran UNA vez: el alcance y el juez leen la misma etiqueta", () => {
  // Dos listas del mismo hecho se separan, y la que se queda atrás manda a leer con el alcance
  // equivocado (la lección de `limiteDetalleSantanderCredito`). Se comprueba por el
  // COMPORTAMIENTO: la fila donde cae el límite es la fila de la que el extractor saca `cargos`.
  const pgs = pagsTrasElPie();
  const l = limiteDetalleBBVA(pgs);
  const fila = agruparFilas(pgs[l.pagina - 1].palabras)[l.fila].map((w) => w.texto);
  const t = extraerTotalesBBVA(pgs);
  assert.equal(parseImporteACentavos(fila[fila.length - 1]), t.cargos,
    "el importe del renglón-límite ES el `cargos` del juez: una etiqueta, dos preguntas");
});

// ─── SPEC-F2§D1 — LA SECCIÓN SE LEE CON SU PROPIO ENCABEZADO (recibo 0136) ───────────────────
//
// El recibo 0134 dejó el renglón post-pie conservado y SIN CLASIFICAR, con la pregunta abierta en
// ficha propia. El informe `finanzas-bbva-mapa-columnas` la contestó midiendo la sección con SU
// mapa de columnas —derivado del encabezado que el banco imprime, no de una coordenada nuestra—.
// Estos tests fijan las dos mitades: de dónde sale la clasificación y de dónde sale la magnitud.

const pagsAclaracion = () => parsePaginas(leer("estado-bbva-aclaracion-improcedente.xhtml"));
// La fila de datos de la sección y la PÁGINA donde cae. La página es parte de su dirección: la
// sección puede cruzar el salto, y entonces su título vive en la anterior (fixture
// `estado-bbva-aclaracion-cruza-pagina`, más abajo).
const filaDeDatos = (pgs, pagina = 2) => {
  const filas = agruparFilas(pgs[pagina - 1].palabras);
  return { pagina, filas, idx: filas.findIndex((f) => f.some((w) => /^22-ENE-2026$/.test(w.texto))) };
};

test("§D1-COL — las columnas las declara el ENCABEZADO, y son las seis medidas", () => {
  const pgs = pagsAclaracion();
  const { pagina, idx } = filaDeDatos(pgs);
  const sec = seccionDeLaFila(pgs, pagina, idx, limiteDetalleBBVA(pgs));
  assert.equal(sec.titulo, "cargos no reconocidos", "la sección la nombra su título, no su posición");
  assert.deepEqual(sec.columnas.map((c) => c.nombre), [
    "fecha de operacion", "fecha de recepcion del reporte", "descripcion del cargo",
    "estatus", "folio del reporte", "monto",
  ], "un encabezado de TRES renglones da UNA columna por bloque vertical, que es lo que el ojo ve");
  // Y las dos columnas que hacen que esto no sea una tabla de dinero: una tabla de movimientos
  // no tiene ESTATUS ni FOLIO DEL REPORTE.
  assert.ok(columnaLlamada(sec.columnas, /\bestatus\b/));
  assert.ok(columnaLlamada(sec.columnas, /\bfolio\b/));
});

test("§D1-COL — NI UNA COORDENADA ESCRITA: corré el documento y la columna se corre con él", () => {
  // El falsador de todo el mecanismo. Si en algún lado hubiera una `x` escrita a mano, mover la
  // página entera 120 pt la dejaría apuntando al vacío y la magnitud cambiaría o desaparecería.
  // Es la misma prueba que `limiteDetalleBBVA` se hace a sí mismo corriendo el documento en `y`.
  const base = extraerMovimientos(pagsAclaracion(), { periodo: "2026-01", perfil: PERFILES.bbva });
  const corrido = pagsAclaracion().map((p) => ({
    ...p, palabras: p.palabras.map((w) => ({ ...w, x: w.x + 120, x2: w.x2 + 120 })),
  }));
  const movido = extraerMovimientos(corrido, { periodo: "2026-01", perfil: PERFILES.bbva });
  const [a] = base.fueraDelDetalle;
  const [b] = movido.fueraDelDetalle;
  assert.equal(b.clasificacion, a.clasificacion, "la sección sigue siendo la misma sección");
  assert.equal(b.importe_centavos, a.importe_centavos, "y la magnitud sigue saliendo de la misma columna");
  assert.equal(b.importe_via, VIA_COLUMNA_MONTO);
});

test("§D1-COL — la MAGNITUD viene de la columna que el banco llamó MONTO, y lo dice", () => {
  const pgs = pagsAclaracion();
  const [c] = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle;
  assert.equal(c.importe_via, VIA_COLUMNA_MONTO, "la procedencia viaja con el número: CUÁNTO sin CON QUÉ es medio dato");
  assert.equal(c.importe_centavos, 3000);
  assert.equal(c.importe_motivo, null);
  // Y no es "el último importe de la fila" ni "el único": es el que cae bajo esa columna. Se
  // mide quitándole el nombre a la columna — el resto del documento no se toca.
  const sinNombre = pgs.map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !(w.texto === "MONTO" && Math.abs(w.y - 218) < 1)),
  }));
  const [d] = extraerMovimientos(sinNombre, { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle;
  assert.equal(d.importe_via, VIA_IMPORTE_UNICO, "sin la palabra MONTO se cae a la regla vieja, y se NOMBRA");
  assert.equal(d.clasificacion, CLASIFICACION_NO_ESTABLECIDA,
    "y sin esa columna la sección ya no declara lo que tiene que declarar: no se clasifica");
});

test("§D1-COL — EL GUION ES DEL FOLIO, no un signo: cae en col4 y el MONTO está 50 pt más allá", () => {
  // El hecho que derriba el nombre que el recibo 0095 le puso al renglón. El lector del detalle
  // lo tomaba por signo porque es el PENÚLTIMO TOKEN — orden, no posición. Con el mapa de la
  // propia sección delante, el guion cae DENTRO de `FOLIO DEL REPORTE`.
  const pgs = pagsAclaracion();
  const { pagina, filas, idx } = filaDeDatos(pgs);
  const sec = seccionDeLaFila(pgs, pagina, idx, limiteDetalleBBVA(pgs));
  const guion = filas[idx].find((w) => w.texto === "-");
  const folio = columnaLlamada(sec.columnas, /\bfolio\b/);
  const monto = columnaLlamada(sec.columnas, NOMBRE_COLUMNA_MONTO);
  assert.ok(caeEnLaColumna(folio, guion), "el guion vive en la celda del folio");
  assert.ok(!caeEnLaColumna(monto, guion), "y NO en la del monto");
  assert.equal(filas[idx][filas[idx].length - 2].texto, "-",
    "y sin embargo es el penúltimo token: por eso el lector del detalle lo leía como signo");
  // NO HAY COLUMNA DE SIGNO entre el folio y el monto, y eso también es del documento.
  assert.equal(sec.columnas.filter((c) => c.x > folio.x2 && c.x2 < monto.x).length, 0);
});

test("§D1-COL — el título SOLO no alcanza: sin las columnas de la sección no se clasifica", () => {
  // Fail-closed en la dirección que importa. El título dice de qué habla la tabla; las columnas
  // dicen qué CLASE de tabla es. Con el título y sin `ESTATUS`, se vuelve a `no-establecida`.
  const pgs = pagsAclaracion().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => w.texto !== "ESTATUS"),
  }));
  const [c] = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle;
  assert.equal(c.clasificacion, CLASIFICACION_NO_ESTABLECIDA);
  assert.equal(c.clasificacion_motivo, "mapa-de-columnas-de-otra-tabla");
  assert.equal(c.importe_via, VIA_COLUMNA_MONTO,
    "la magnitud NO depende de la clasificación: la columna MONTO sigue ahí y sigue mandando");
});

test("§D1-COL — el piso de la búsqueda es el pie: un título de ANTES del pie no habla de esta tabla", () => {
  // Sin piso, una fila post-pie podría "encontrar" un título que vive en la tabla de arriba y
  // heredar un encabezado que no es el suyo — el mapa de columnas de otra tabla, otra vez, ahora
  // puesto por nosotros. Se mide moviendo el piso a mano: con el piso correcto, la sección se
  // encuentra; buscando SÓLO por encima del pie (el rango de la tabla regular), no hay nada.
  const pgs = pagsAclaracion();
  const { pagina, idx } = filaDeDatos(pgs);
  const l = limiteDetalleBBVA(pgs);
  assert.ok(seccionDeLaFila(pgs, pagina, idx, l), "con el piso en el pie: la sección está");
  assert.equal(seccionDeLaFila(pgs, pagina, l.fila, { pagina, fila: 0 }), null,
    "y la tabla REGULAR no tiene ninguna sección declarada encima suyo");
});

test("§D1-COL — CLASIFICAR NO MUEVE NI UN VEREDICTO: sólo cambia lo que el cajón DICE", () => {
  // El control de no-regresión de esta entrega, medido en vez de afirmado. Los ocho estados de
  // bbva no pueden cambiar de veredicto por leer el encabezado de una sección que YA estaba
  // fuera del detalle. Se mide contra el MISMO documento sin su título: sin título no hay
  // sección declarada, así que no hay clasificación — y todo lo demás tiene que ser idéntico.
  const conTitulo = pagsAclaracion();
  // El título se RENOMBRA, no se borra: borrarlo quitaría una fila visual y correría las `ref`,
  // que es una diferencia del sabotaje y no del cambio. La maquetación queda intacta.
  const sinTitulo = pagsAclaracion().map((p) => ({
    ...p,
    palabras: p.palabras.map((w) => (w.texto === "RECONOCIDOS" && Math.abs(w.y - 200) < 1
      ? { ...w, texto: "PENDIENTES" } : w)),
  }));
  const a = extraerMovimientos(conTitulo, { periodo: "2026-01", perfil: PERFILES.bbva });
  const b = extraerMovimientos(sinTitulo, { periodo: "2026-01", perfil: PERFILES.bbva });
  assert.deepEqual(a.filas, b.filas, "los movimientos del mes: fila por fila, idénticos");
  assert.deepEqual(a.omitidas, b.omitidas, "y lo omitido, con su motivo");
  assert.deepEqual(a.errores, b.errores);
  assert.equal(a.meta.candidatas, b.meta.candidatas);
  assert.deepEqual(
    verificarContraTotales(a.filas, extraerTotalesBBVA(conTitulo), 0),
    verificarContraTotales(b.filas, extraerTotalesBBVA(sinTitulo), 0),
    "el CUADRE se calcula sobre `filas`, y el cajón no está ahí: el veredicto no puede moverse",
  );
  // Lo ÚNICO que cambia es lo que el cajón dice de sí mismo.
  assert.equal(a.fueraDelDetalle[0].clasificacion, CLASIFICACION_REGISTRO_DE_ACLARACION);
  assert.equal(b.fueraDelDetalle[0].clasificacion, CLASIFICACION_NO_ESTABLECIDA);
  assert.equal(a.fueraDelDetalle[0].texto, b.fueraDelDetalle[0].texto, "la fila conservada es la misma fila");
});

test("§D1-COL — TRES CORTES, UN registro: reimprimirlo no lo cuenta tres veces", () => {
  // El banco reimprime la MISMA aclaración en los cortes siguientes mientras la siga divulgando
  // (medido: idéntica en tres estados consecutivos). Si el renglón fuera un movimiento del
  // periodo, tres cortes serían TRES movimientos por UN hecho. La garantía no es que el cajón
  // deduplique —cada corte conserva el suyo, con su procedencia—: es que ninguno cuenta.
  const cortes = ["2025-12", "2026-01", "2026-02"].map((periodo) => {
    const pgs = pagsAclaracion();
    const r = extraerMovimientos(pgs, { periodo, perfil: PERFILES.bbva });
    return { periodo, r, v: verificarContraTotales(r.filas, extraerTotalesBBVA(pgs), 0) };
  });
  for (const { periodo, r, v } of cortes) {
    assert.equal(v.ok, true, `${periodo}: cuadra exacto, con tolerancia CERO`);
    assert.equal(r.filas.length, 3, `${periodo}: las 3 del detalle, ni una más`);
    assert.ok(!r.filas.some((f) => /ACLARACION/.test(f.descripcion)),
      `${periodo}: el registro reimpreso NO es uno de los movimientos del mes`);
    const [c] = r.fueraDelDetalle;
    assert.equal(c.clasificacion, CLASIFICACION_REGISTRO_DE_ACLARACION);
    assert.equal(CLASIFICACIONES[c.clasificacion].cuenta_como_movimiento, false);
    assert.equal(CLASIFICACIONES[c.clasificacion].reimpreso_por_corte, true,
      "la fila DECLARA que vuelve a imprimirse: quien la lea después no tiene que descubrirlo");
  }
  // Y la cuenta agregada, que es donde el triple conteo se vería: 3 cortes × 3 movimientos.
  assert.equal(cortes.reduce((n, { r }) => n + r.filas.length, 0), 9,
    "9 movimientos en tres meses; el registro reimpreso aportó 0 a cada uno");
});

// ─── SPEC-F2§D1 — LA SECCIÓN QUE CRUZA EL SALTO DE PÁGINA ────────────────────────────────────
//
// El informe `finanzas-cajon-no-clasifica-en-real` midió que el banco imprime el título de la
// sección al pie de una página y su renglón de datos al principio de la siguiente en 2 de los 3
// meses reales que tienen sección, y que ahí el lector devolvía `no-establecida`: una afirmación
// sobre el LECTOR («no busqué donde estaba») que se lee como una afirmación sobre el PAPEL
// («este renglón no se deja leer»). Todo el material de §D1 ponía la sección entera en una
// página, así que la suite daba 134 pass con el defecto vivo.
//
// EL ARREGLO TIENE DOS MITADES Y ESTOS TESTS FIJAN LAS DOS. Alcanzar el título de la página
// anterior —y nada más— clasifica bien Y con el mapa de columnas de otra tabla, porque en ese
// tramo viven el pie de la página vieja y la cabecera de la nueva. Sobre el documento quieto las
// dos versiones dan el MISMO resultado correcto: se separan sólo por el MAPA DE COLUMNAS, y por
// eso es sobre el mapa que se asierta. Comprobar que clasifica NO prueba nada.

const pagsCruza = () => parsePaginas(leer("estado-bbva-aclaracion-cruza-pagina.xhtml"));
const seccionCruzada = (pgs) => {
  const { pagina, idx } = filaDeDatos(pgs, 3);
  return seccionDeLaFila(pgs, pagina, idx, limiteDetalleBBVA(pgs));
};

test("§D1-CRUZA — el TÍTULO del otro lado del salto se alcanza: la sección se encuentra", () => {
  const pgs = pagsCruza();
  // La geometría que el defecto necesita, afirmada primero: si algún día la fixture dejara de
  // cruzar, este test seguiría verde sin medir nada.
  const filasTit = agruparFilas(pgs[1].palabras);
  assert.ok(filasTit.some((f) => /CARGOS NO RECONOCIDOS/.test(f.map((w) => w.texto).join(" "))),
    "el título está en la página 2");
  assert.equal(filaDeDatos(pgs, 3).idx >= 0, true, "y el renglón de datos en la 3: la sección CRUZA");
  const sec = seccionCruzada(pgs);
  assert.ok(sec, "cruzar el salto no puede volver indeclarada una sección que el banco declaró");
  assert.equal(sec.titulo, "cargos no reconocidos");
});

test("§D1-CRUZA — y se lee con SUS SEIS columnas, no con el mobiliario del papel", () => {
  // EL TEST QUE SEPARA EL ARREGLO BUENO DEL CONTAMINADO, y la razón de ser de esta fixture.
  // Medido sobre el documento real y reproducido acá: tomando «todo lo que hay entre el título y
  // la fila» las seis columnas colapsan en TRES y `MONTO` se ensancha de 25 pt a 58 pt porque el
  // folio de página del banco cae a menos de un hueco de columna a su derecha.
  const pgs = pagsCruza();
  const sec = seccionCruzada(pgs);
  assert.deepEqual(sec.columnas.map((c) => c.nombre), [
    "fecha de operacion", "fecha de recepcion del reporte", "descripcion del cargo",
    "estatus", "folio del reporte", "monto",
  ], "las MISMAS seis de la sección que no cruza: es la misma tabla, impresa en otro lugar del papel");
  // Y el ancho propio de `MONTO`, contra la palabra que el documento imprimió — no contra una
  // `x` escrita acá, que sería la medición de hoy disfrazada de expectativa.
  const monto = columnaLlamada(sec.columnas, NOMBRE_COLUMNA_MONTO);
  const palabra = pgs[2].palabras.find((w) => w.texto === "MONTO");
  assert.equal(monto.x, palabra.x, "la columna MONTO empieza donde empieza la palabra MONTO");
  assert.equal(monto.x2, palabra.x2, "y termina donde termina: no se tragó nada");
  assert.ok(!sec.columnas.some((c) => /notas|numero de cuenta|pagina/.test(c.nombre)),
    "ni el pie de la página anterior ni la cabecera de la siguiente entraron al encabezado");

  // Y LA PRUEBA DE QUE ESTO DISCRIMINA, armada del MISMO documento: el recorte que tomaría un
  // arreglo a medias —todo lo que hay entre el título y la fila, cruzando el salto—. No se
  // afirma que sea peor: se calcula y se compara. El peligro no es hipotético, el folio de
  // página comparte banda con el MONTO y por eso se funde con él.
  const filasTit = agruparFilas(pgs[1].palabras);
  const jTit = filasTit.findIndex((f) => /CARGOS NO RECONOCIDOS/.test(f.map((w) => w.texto).join(" ")));
  const { filas, idx } = filaDeDatos(pgs, 3);
  const contaminado = columnasDeEncabezado([
    ...filasTit.slice(jTit + 1).flat(), ...filas.slice(0, idx).flat(),
  ]);
  assert.equal(contaminado.length, 3, "el recorte a medias colapsa las SEIS columnas en TRES");
  const montoSucio = columnaLlamada(contaminado, NOMBRE_COLUMNA_MONTO);
  assert.ok(montoSucio.x2 - montoSucio.x > monto.x2 - monto.x,
    "y su columna MONTO es más ancha que la palabra MONTO: se tragó el folio de página");
  assert.ok(caeEnLaColumna(montoSucio, pgs[2].palabras.find((w) => w.texto === "PAGINA")),
    "tanto que el folio de página cae DENTRO de esa celda — y el número seguiría saliendo bien");
});

test("§D1-CRUZA — end to end: clasifica, y la magnitud sale de la columna MONTO", () => {
  const [c] = extraerMovimientos(pagsCruza(), { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle;
  assert.equal(c.clasificacion, CLASIFICACION_REGISTRO_DE_ACLARACION);
  assert.equal(c.clasificacion_motivo, "encabezado-cargos-no-reconocidos");
  assert.equal(c.importe_via, VIA_COLUMNA_MONTO,
    "y por la columna, no por la regla vieja: con el encabezado leído no se adivina teniendo la respuesta delante");
  assert.equal(c.importe_centavos, 3000);
});

test("§D1-CRUZA — NI UNA COORDENADA ESCRITA: corré el documento y el encabezado se corre con él", () => {
  // El mismo falsador que la sección que no cruza. Si el recorte del encabezado fuera una banda
  // de N pt escrita a mano, mover el documento no la delataría —una banda vertical sobrevive a un
  // desplazamiento en `x`—, pero sí lo haría cualquier `x` escrita para saltarse el mobiliario.
  const base = extraerMovimientos(pagsCruza(), { periodo: "2026-01", perfil: PERFILES.bbva });
  const corrido = pagsCruza().map((p) => ({
    ...p, palabras: p.palabras.map((w) => ({ ...w, x: w.x + 120, x2: w.x2 + 120 })),
  }));
  const movido = extraerMovimientos(corrido, { periodo: "2026-01", perfil: PERFILES.bbva });
  assert.equal(movido.fueraDelDetalle[0].clasificacion, base.fueraDelDetalle[0].clasificacion);
  assert.equal(movido.fueraDelDetalle[0].importe_via, VIA_COLUMNA_MONTO);
  assert.equal(movido.fueraDelDetalle[0].importe_centavos, base.fueraDelDetalle[0].importe_centavos);
});

test("§D1-CRUZA — CRUZAR NO MUEVE NI UN VEREDICTO: sólo cambia lo que el cajón DICE", () => {
  // El mismo control que el de la sección que no cruza, por el mismo motivo: leer el encabezado
  // de una tabla que YA estaba fuera del detalle no puede tocar el CUADRE, que se calcula sobre
  // `filas`. Se mide contra el MISMO documento con el título renombrado — sin título no hay
  // sección declarada, y todo lo demás tiene que ser idéntico.
  const conTitulo = pagsCruza();
  const sinTitulo = pagsCruza().map((p) => ({
    ...p,
    palabras: p.palabras.map((w) => (w.texto === "RECONOCIDOS" ? { ...w, texto: "PENDIENTES" } : w)),
  }));
  const a = extraerMovimientos(conTitulo, { periodo: "2026-01", perfil: PERFILES.bbva });
  const b = extraerMovimientos(sinTitulo, { periodo: "2026-01", perfil: PERFILES.bbva });
  assert.deepEqual(a.filas, b.filas, "los movimientos del mes: fila por fila, idénticos");
  assert.deepEqual(a.omitidas, b.omitidas, "y lo omitido, con su motivo");
  assert.equal(a.meta.candidatas, b.meta.candidatas);
  assert.deepEqual(
    verificarContraTotales(a.filas, extraerTotalesBBVA(conTitulo), 0),
    verificarContraTotales(b.filas, extraerTotalesBBVA(sinTitulo), 0),
  );
  assert.equal(verificarContraTotales(a.filas, extraerTotalesBBVA(conTitulo), 0).ok, true,
    "el mes cuadra EXACTO con tolerancia cero, cruce o no cruce la sección");
  assert.equal(b.fueraDelDetalle[0].clasificacion, CLASIFICACION_NO_ESTABLECIDA);
  assert.equal(a.fueraDelDetalle[0].texto, b.fueraDelDetalle[0].texto, "la fila conservada es la misma fila");
});

test("§D1-CRUZA — LÍMITE DECLARADO: si el ENCABEZADO queda del otro lado, NO se clasifica", () => {
  // El encabezado se lee SIEMPRE en la página del renglón de datos: una tabla encabeza donde
  // imprime sus datos, y eso es lo que está medido en los tres meses reales. Que el banco parta
  // el encabezado del lado de allá del salto NO está medido, así que acá no se inventa el
  // camino: se cae a `no-establecida` NOMBRADA y a la regla vieja de la magnitud, que es la
  // salida fail-closed de siempre. El test existe para que ese límite sea visible y no una
  // sorpresa el día que ocurra.
  const pgs = pagsCruza().map((p, i) => (i !== 2 ? p : {
    ...p, palabras: p.palabras.filter((w) => !(w.y >= 70 && w.y <= 96)), // los 3 renglones de cabecera
  }));
  const sec = seccionCruzada(pgs);
  assert.equal(sec.titulo, "cargos no reconocidos", "el título sigue alcanzándose: la tabla SÍ se identificó");
  assert.ok(!columnaLlamada(sec.columnas, NOMBRE_COLUMNA_MONTO),
    "lo que falta son sus columnas, y sin ellas no se elige un monto");
  const [c] = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.bbva }).fueraDelDetalle;
  assert.equal(c.clasificacion, CLASIFICACION_NO_ESTABLECIDA);
  assert.equal(c.importe_via, VIA_IMPORTE_UNICO, "la regla vieja, y se NOMBRA");
});

test("BBVA — esMovimiento NO confunde las filas de totales ni la fila DD desnuda", () => {
  const pgs = parsePaginas(leer("estado-bbva-sintetico.xhtml"));
  const todas = pgs.flatMap((pg) => agruparFilas(pg.palabras).map((f) => f.map((w) => w.texto)));
  const movs = todas.filter((toks) => PERFILES.bbva.esMovimiento(toks));
  assert.equal(movs.length, 5,
    "reconoce las 3 transacciones y las 2 comisiones; la composición decide cuáles se incluyen");
  // La fila 'TOTAL CARGOS 150.00' no arranca con fecha ⇒ no es movimiento; '1' (nota) tampoco.
  assert.ok(!movs.some((toks) => toks[0] === "TOTAL"));
});
