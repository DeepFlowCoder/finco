// Tests de pdf-estado (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  desescapar, parsePaginas, agruparFilas, formaToken, firmaFila, parseImporteACentavos,
  resolverFechas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES,
  parseFechaBBVA, parseFechaSantanderCredito, resolverFechasExplicitas, extraerTotalesBBVA, leerResumenBBVA,
  columnasSantanderDebito, limiteDetalleSantanderDebito, columnaDeImporte,
  importeNoParseableSantanderDebito, extraerTotalesSantanderDebito,
  extraerTotalesHSBC, columnaDeMarcadorHSBC, esMovimientoHSBC, bandaDelBloqueHSBC, MARGEN_BANDA_BLOQUE,
  extraerTotalesSantanderCredito, bandaDelBloqueSantanderDebito, bandasDeTotalesSantanderCredito,
  redaccionesDePieNoReconocidas, renglonesDePie, REDACCIONES_DE_PIE,
  limiteDetalleSantanderCredito, limiteDetalleBBVA,
  alcanceDelDesgloseHSBC, esFilaDelDesgloseHSBC, TOL_COLUMNA_MONTO_HSBC, montoDelDesgloseHSBC,
  columnasDeEncabezado, columnaLlamada, caeEnLaColumna, seccionDeLaFila, importePartidoEnTokens,
  reunirFilaPartida, columnasDisputadas,
} from "./pdf-estado.mjs";
import {
  CLASIFICACIONES, CLASIFICACION_NO_ESTABLECIDA, CLASIFICACION_REGISTRO_DE_ACLARACION,
  NOMBRE_COLUMNA_MONTO, VIA_COLUMNA_MONTO, VIA_IMPORTE_UNICO,
} from "./fuera-del-detalle.mjs";
import { asercionSeriaPosible } from "./aserciones.mjs";
import { glosaDeMotivo, identidadDelResumen, identidadInterna, veredictoIngesta } from "./veredicto-explicable.mjs";
import { claveDePerfil } from "./perfil-de-artefacto.mjs";
import { combinarPorRegion } from "./ocr-regiones.mjs";
import { acusarPorCadena } from "./filas-sospechosas.mjs";
import { clasificar, ladosDelSubChequeo, subChequeoComposicion } from "./movimientos-composicion.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const FIX = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tests", "fixtures", "pdf-estado");
const leer = (n) => readFileSync(join(FIX, n), "utf8");

test("desescapa las entidades XML de pdftotext", () => {
  assert.equal(desescapar("A&amp;B &lt;x&gt; &quot;y&quot;"), 'A&B <x> "y"');
});

test("parsePaginas separa por página y no mezcla coordenadas", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  assert.equal(pgs.length, 2);
  assert.ok(pgs[0].palabras.length > 0 && pgs[1].palabras.length > 0);
  assert.equal(pgs[0].numero, 1);
});

test("REGRESIÓN: el jitter sub-punto NO parte una fila en dos", () => {
  // El bug medido: bucketing por round(y/2) mandaba y=100.0 y y=101.7 a buckets distintos.
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const filas = agruparFilas(pgs[1].palabras);
  assert.equal(filas.length, 6, "6 filas visuales en la página de movimientos");
  assert.equal(filas[0].map((w) => w.texto).join(" "), "16 TIENDA SINTETICA UNO 120.00");
});

test("agruparFilas ordena las palabras por x dentro de la fila", () => {
  const filas = agruparFilas([
    { x: 90, y: 10, x2: 95, texto: "B" }, { x: 10, y: 10.8, x2: 15, texto: "A" },
  ]);
  assert.equal(filas.length, 1);
  assert.deepEqual(filas[0].map((w) => w.texto), ["A", "B"]);
});

test("formaToken y firmaFila describen FORMA, nunca contenido", () => {
  assert.equal(formaToken("16"), "DD");
  assert.equal(formaToken("1,234.56"), "IMPORTE");
  assert.equal(formaToken("2026"), "NUM");
  assert.equal(formaToken("SORIANA"), "TXT");
  const f = firmaFila(["16", "TIENDA", "SINTETICA", "120.00"]);
  assert.equal(f, "DD|TXT|IMPORTE");
  assert.ok(!/TIENDA|SINTETICA|120/.test(f), "la firma no puede filtrar contenido");
});

test("parseImporteACentavos cubre las variantes reales", () => {
  assert.equal(parseImporteACentavos("120.00"), 12000);
  assert.equal(parseImporteACentavos("1,234.56"), 123456);
  assert.equal(parseImporteACentavos("$1,234.56"), 123456);
  assert.equal(parseImporteACentavos("100.00-"), -10000);
  assert.equal(parseImporteACentavos("-1,000.00"), -100000);
  assert.equal(parseImporteACentavos("no-es-monto"), null);
  assert.equal(parseImporteACentavos("1234"), null, "sin decimales no es importe");
});

test("resolverFechas: sin descenso, todo cae en el mes del periodo", () => {
  const r = resolverFechas([3, 9, 20], "2026-07");
  assert.equal(r.ok, true);
  assert.deepEqual(r.fechas, ["2026-07-03", "2026-07-09", "2026-07-20"]);
  assert.equal(r.cruces, 0);
});

test("resolverFechas: UN descenso = cruce de mes derivado, no adivinado", () => {
  const r = resolverFechas([16, 20, 28, 3, 9], "2026-07");
  assert.equal(r.ok, true);
  assert.deepEqual(r.fechas, ["2026-06-16", "2026-06-20", "2026-06-28", "2026-07-03", "2026-07-09"]);
  assert.equal(r.cruces, 1);
});

test("resolverFechas: cruce de AÑO", () => {
  const r = resolverFechas([28, 5], "2026-01");
  assert.deepEqual(r.fechas, ["2025-12-28", "2026-01-05"]);
});

test("ROJO — resolverFechas rechaza orden no monótono (dos descensos)", () => {
  const r = resolverFechas([20, 5, 28, 2], "2026-07");
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "orden-no-monotono");
});

test("ROJO — resolverFechas rechaza día imposible para el mes", () => {
  assert.equal(resolverFechas([31], "2026-02").motivo, "dia-invalido-para-el-mes");
  assert.equal(resolverFechas([30], "2026-02").motivo, "dia-invalido-para-el-mes");
  // Bisiesto: 2026 NO lo es (29-feb inválido), 2028 SÍ (29-feb válido).
  assert.equal(resolverFechas([29], "2026-02").motivo, "dia-invalido-para-el-mes");
  assert.equal(resolverFechas([29], "2028-02").ok, true);
  assert.equal(resolverFechas([31], "2026-07").ok, true, "julio sí tiene 31");
});

test("ROJO — resolverFechas rechaza periodo mal formado", () => {
  assert.equal(resolverFechas([1], "julio-2026").motivo, "periodo-mal-formado");
  assert.equal(resolverFechas([1], "2026-13").motivo, "periodo-mal-formado");
});

test("mesInicio explícito gana sobre la derivación", () => {
  const r = resolverFechas([16, 20], "2026-07", { mesInicio: "2026-05" });
  assert.deepEqual(r.fechas, ["2026-05-16", "2026-05-20"]);
});

test("VERDE — extraerMovimientos sobre el fixture sintético", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-07" });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 5, "5 movimientos; las filas de totales NO son movimientos");
  assert.equal(r.meta.conteo_consistente, true); // SPEC-F2§B3b — ex `reconciliado` (fontanería, no semántica)
  assert.equal(r.meta.cruces_de_mes, 1);
  assert.deepEqual(r.filas.map((f) => f.fecha), [
    "2026-06-16", "2026-06-20", "2026-06-28", "2026-07-03", "2026-07-09",
  ]);
});

test("signo: cargo del estado → ledger NEGATIVO; pago → POSITIVO", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-07" });
  assert.equal(r.filas[0].monto_centavos, -12000, "compra = gasto");
  assert.equal(r.filas[4].monto_centavos, 10000, "pago recibido = abono");
});

test("las filas del bloque de totales NO se confunden con movimientos", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const soloTotales = extraerMovimientos([pgs[0]], { periodo: "2026-07" });
  assert.equal(soloTotales.ok, false);
  assert.equal(soloTotales.errores[0].motivo, "sin-movimientos-reconocidos");
});

test("ROJO — orden no monótono rechaza el estado ENTERO", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-orden-roto.xhtml")), { periodo: "2026-07" });
  assert.equal(r.ok, false);
  assert.equal(r.filas.length, 0, "fail-closed: nada se ingiere");
  assert.equal(r.errores[0].motivo, "orden-no-monotono");
});

test("ROJO — día inválido rechaza el estado ENTERO", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-dia-invalido.xhtml")), { periodo: "2026-02" });
  assert.equal(r.ok, false);
  assert.equal(r.errores[0].motivo, "dia-invalido-para-el-mes");
});

test("NO-VERIFICABLE explícito: perfil sin etiquetas de totales no es un verde", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const t = extraerTotales(pgs, PERFILES.generico);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "perfil-sin-etiquetas-de-totales");
  const v = verificarContraTotales([], t);
  assert.equal(v.verificable, false);
  assert.notEqual(v.ok, true, "no-verificable NUNCA puede leerse como ok");
});

test("VERDE — con etiquetas, la suma extraída CUADRA contra los totales declarados", () => {
  const perfil = {
    ...PERFILES.generico,
    id: "sintetico",
    etiquetasTotales: { cargos: /sus cargos/, pagos: /sus pagos/ },
  };
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const t = extraerTotales(pgs, perfil);
  assert.equal(t.verificable, true);
  assert.equal(t.cargos, 64250);
  assert.equal(t.pagos, 10000);
  const r = extraerMovimientos(pgs, { periodo: "2026-07", perfil });
  const v = verificarContraTotales(r.filas, t);
  assert.equal(v.verificable, true);
  assert.equal(v.ok, true, "los 5 movimientos suman exactamente lo que el estado declara");
  assert.equal(v.direccion, "cuadra");
});

test("ROJO — si falta un movimiento, la verificación contra totales DESCUADRA", () => {
  const perfil = { ...PERFILES.generico, id: "sintetico", etiquetasTotales: { cargos: /sus cargos/, pagos: /sus pagos/ } };
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const t = extraerTotales(pgs, perfil);
  const r = extraerMovimientos(pgs, { periodo: "2026-07", perfil });
  const v = verificarContraTotales(r.filas.slice(1), t); // simula un movimiento perdido
  assert.equal(v.verificable, true);
  assert.equal(v.ok, false, "un parser que se come una fila NO puede reportar verde");
  assert.equal(v.direccion, "sobra");
});

test("LEAK-SAFE: errores y omitidas sólo llevan {fila, motivo}", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-orden-roto.xhtml")), { periodo: "2026-07" });
  for (const e of [...r.errores, ...r.omitidas]) {
    assert.deepEqual(Object.keys(e).sort(), ["fila", "motivo"]);
    assert.ok(!/\d+\.\d{2}/.test(JSON.stringify(e)), "ningún importe puede viajar en un diagnóstico");
  }
});

test("LEAK-SAFE: meta son puros conteos, cero contenido", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-sintetico.xhtml")), { periodo: "2026-07" });
  const s = JSON.stringify(r.meta);
  assert.ok(!/TIENDA|SINTETICA|COMERCIO|\d+\.\d{2}/.test(s), "meta no puede filtrar descripción ni montos");
});

// --- Regla por DÍA DE CORTE (independiente del orden) ---
test("corte: dia > corte cae en el mes anterior; dia <= corte en el del periodo", async () => {
  const { resolverFechasPorCorte } = await import("./pdf-estado.mjs");
  const r = resolverFechasPorCorte([20, 3, 28, 9], "2026-07", 15);
  assert.equal(r.ok, true);
  assert.deepEqual(r.fechas, ["2026-06-20", "2026-07-03", "2026-06-28", "2026-07-09"]);
  assert.equal(r.en_mes_anterior, 2);
});

test("corte: INMUNE al seccionado — el mismo set desordenado da el mismo resultado", async () => {
  const { resolverFechasPorCorte } = await import("./pdf-estado.mjs");
  const a = resolverFechasPorCorte([20, 3, 28, 9], "2026-07", 15).fechas;
  const b = resolverFechasPorCorte([3, 28, 9, 20], "2026-07", 15).fechas;
  assert.deepEqual([...a].sort(), [...b].sort(), "el orden de las filas no cambia a qué mes pertenecen");
});

test("corte: cruce de año", async () => {
  const { resolverFechasPorCorte } = await import("./pdf-estado.mjs");
  assert.deepEqual(resolverFechasPorCorte([28, 5], "2026-01", 15).fechas, ["2025-12-28", "2026-01-05"]);
});

test("ROJO — corte inválido se rechaza", async () => {
  const { resolverFechasPorCorte } = await import("./pdf-estado.mjs");
  assert.equal(resolverFechasPorCorte([1], "2026-07", 0).motivo, "corte-invalido");
  assert.equal(resolverFechasPorCorte([1], "2026-07", 32).motivo, "corte-invalido");
  assert.equal(resolverFechasPorCorte([1], "2026-07", "x").motivo, "corte-invalido");
});

test("ROJO — corte que manda un día imposible a un mes de 30 se rechaza", async () => {
  const { resolverFechasPorCorte } = await import("./pdf-estado.mjs");
  // corte=15 en 2026-07 ⇒ el día 31 iría a junio, que tiene 30.
  assert.equal(resolverFechasPorCorte([31], "2026-07", 15).motivo, "dia-invalido-para-el-mes");
});

test("VERDE — extraerMovimientos con --corte usa la regla por fila y lo declara en meta", () => {
  const pgs = parsePaginas(leer("estado-sintetico.xhtml"));
  const r = extraerMovimientos(pgs, { periodo: "2026-07", corte: 15 });
  assert.equal(r.ok, true);
  assert.equal(r.meta.regla_de_fecha, "corte=15");
  assert.deepEqual(r.filas.map((f) => f.fecha), [
    "2026-06-16", "2026-06-20", "2026-06-28", "2026-07-03", "2026-07-09",
  ]);
});

test("con corte, un estado SECCIONADO (orden roto) ya NO se rechaza", () => {
  const sin = extraerMovimientos(parsePaginas(leer("estado-orden-roto.xhtml")), { periodo: "2026-07" });
  assert.equal(sin.ok, false, "sin corte: fail-closed por orden-no-monotono");
  const con = extraerMovimientos(parsePaginas(leer("estado-orden-roto.xhtml")), { periodo: "2026-07", corte: 15 });
  assert.equal(con.ok, true, "con corte: la asignación es por fila, el orden deja de importar");
  assert.equal(con.meta.regla_de_fecha, "corte=15");
});

// SPEC-F1§A2 — guard de nacimiento: todo perfil de PERFILES debe declarar `convencionSaldo`.
// Por qué guard y no default silencioso: el día que nazca el perfil santander-débito, omitir
// la convención escribiría la aserción de saldo con el signo de Δ INVERTIDO sobre la caja, y
// `migrate()` es forward-only — no hay comando de deshacer. Mismo argumento que checklist.mjs
// usa para P3. El vocabulario es CERRADO (pdf-estado.mjs:238): "deuda" | "activo"; un
// `!= null` no basta porque "credito" pasaría y está igual de roto.
test("GUARD — todo perfil de PERFILES declara convencionSaldo explícito ('deuda'|'activo')", () => {
  const entradas = Object.entries(PERFILES);
  // Defensa contra falso verde (patrón migrate-atomico.test.mjs:126): si el export se rompe y
  // PERFILES queda {}, el for no itera y el test pasaría sin afirmar nada.
  assert.ok(entradas.length >= 2, `defensa contra falso verde: esperaba ≥2 perfiles, vi ${entradas.length}`);
  for (const [id, perfil] of entradas) {
    assert.equal(typeof perfil.convencionSaldo, "string", `perfil '${id}' no declara convencionSaldo (string)`);
    assert.ok(
      perfil.convencionSaldo === "deuda" || perfil.convencionSaldo === "activo",
      `perfil '${id}' declara convencionSaldo='${perfil.convencionSaldo}', fuera del vocabulario cerrado 'deuda'|'activo' (pdf-estado.mjs:238)`,
    );
  }
});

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

// ─── SPEC-F1§A2 — cuenta corriente (débito): el perfil que declara su convención y NADA más ───

test("§A2 — un perfil SIN silueta de fila calibrada RECHAZA nombrado (fail-closed, no cero filas)", () => {
  // Los DOS finales que este guard evita, y los dos son malos: con `esMovimiento: null` un
  // TypeError crudo a mitad del recorrido; con un `() => false` "arreglado", CERO filas
  // capturadas, conteo consistente y exit 0 — el instrumento mintiendo en la dirección que
  // tranquiliza (misma clase que el `--bd` del recibo 0099).
  //
  // El sujeto ya NO es `santander-débito` (su lector nació en el recibo 0113): es un perfil
  // SIN lector, que es lo que el guard vigila. El guard sigue vivo porque el próximo emisor
  // sin calibrar —hsbc, santander-crédito— va a pasar por acá.
  const perfil = { id: "emisor-sin-lector", signo: 1, convencionSaldo: "activo", esMovimiento: null, etiquetasTotales: null };
  const paginas = [{ numero: 1, palabras: [{ texto: "01", x0: 0, x1: 9, top: 10, bottom: 18 }] }];
  const r = extraerMovimientos(paginas, { periodo: "2026-01", perfil });
  assert.equal(r.ok, false, "sin lector calibrado NO se ingiere");
  assert.equal(r.filas.length, 0);
  assert.match(r.errores[0], /perfil-sin-lector-de-movimientos/);
  assert.match(r.errores[0], /emisor-sin-lector/, "el error NOMBRA el perfil, no dice 'algo falló'");
  assert.equal(r.meta.conteo_consistente, false);
});

test("§A2 — los perfiles de CRÉDITO conservan su lector: el guard no los toca", () => {
  for (const id of ["generico", "amex", "bbva"]) {
    assert.equal(typeof PERFILES[id].esMovimiento, "function", `${id} debe seguir leyendo filas`);
    assert.equal(PERFILES[id].convencionSaldo, "deuda", `${id} es una deuda`);
  }
});

test("§A2 — la convención de signo del débito es la CONTRARIA, y se declara una sola vez", () => {
  const debito = PERFILES["santander-débito"];
  assert.equal(debito.convencionSaldo, "activo");
  assert.equal(debito.signo, 1, "(+) abono = entra dinero; la tarjeta usa -1");
  assert.equal(PERFILES.generico.signo, -1, "control: en crédito el importe (+) es un CARGO");
});

// ─── SPEC-F1§A2 / recibo 0113 — EL LECTOR de santander-débito ────────────────────────────
// Todo lo de acá abajo corre sobre `estado-santander-debito-sintetico.xhtml`: cifras
// INVENTADAS, estructura MEDIDA. El fixture reproduce la banda de dos columnas fusionadas y
// los dos señuelos de etiqueta que los estados reales traen.

const debito = () => PERFILES["santander-débito"];
const pagsDebito = () => parsePaginas(leer("estado-santander-debito-sintetico.xhtml"));

test("§SD-1 — las COLUMNAS salen del encabezado del documento, no de una constante", () => {
  const c = columnasSantanderDebito(pagsDebito());
  assert.equal(c.ok, true);
  assert.ok(c.deposito < c.retiro && c.retiro < c.saldo, "el orden DEPÓSITO<RETIRO<SALDO es el del documento");
});

test("§SD-2 — SIN encabezado NO hay columnas y NO se ingiere: fail-closed, con motivo", () => {
  // El final que este guard evita: sin columnas no hay de qué lado cae el dinero. Un lector
  // que siguiera adelante no leería "un poco peor" — leería TODO con el mismo signo. Es el
  // defecto del recibo 0101 (el sueldo restando) con la ropa cambiada.
  const sinEncabezado = pagsDebito().map((p) => ({
    ...p,
    palabras: p.palabras.filter((w) => !/^(DEPÓSITO|RETIRO|SALDO)$/.test(w.texto)),
  }));
  assert.equal(columnasSantanderDebito(sinEncabezado).ok, false);
  const r = extraerMovimientos(sinEncabezado, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.ok, false, "sin calibración NO se captura una sola fila");
  assert.equal(r.filas.length, 0);
  assert.equal(r.errores[0].motivo, "encabezado-de-columnas-ausente");
});

test("§SD-3 — el SIGNO lo pone la COLUMNA: depósito (+) y retiro (−), con el importe positivo en las dos", () => {
  const r = extraerMovimientos(pagsDebito(), { periodo: "2026-01", perfil: debito() });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 4);
  assert.deepEqual(r.filas.map((f) => Math.sign(f.monto_centavos)), [1, -1, -1, 1],
    "el documento imprime los cuatro importes POSITIVOS; la columna es lo único que los separa");
  assert.equal(r.filas.reduce((a, f) => a + f.monto_centavos, 0), 200000, "Δ del periodo = +2,000.00 (sintético)");
});

test("§SD-4 — el saldo corrido de cada fila SE GUARDA (`saldo_centavos`), y las tarjetas siguen en null", () => {
  const r = extraerMovimientos(pagsDebito(), { periodo: "2026-01", perfil: debito() });
  assert.ok(r.filas.every((f) => Number.isInteger(f.saldo_centavos)), "toda fila de débito trae su saldo");
  assert.equal(r.filas.at(-1).saldo_centavos, 1200000, "el último saldo == el saldo final declarado");
  // control de no-regresión: un perfil de crédito no inventa un saldo por fila.
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  assert.ok(bbva.filas.every((f) => f.saldo_centavos === null), "crédito: sin saldo por movimiento");
});

// ── §SD-PIE / §SD-LADOS — DOS TABLAS CON EL MISMO ENCABEZADO (informe finanzas-corriente-filas-de-mas)
// El estado de `corriente` es la carátula de TRES productos y cada uno imprime su tabla de detalle
// con el MISMO encabezado de columnas. Sin límite, las filas de las otras tablas entraban como
// movimientos de la cuenta; si esa tabla suma NETO CERO (un fondo que abre y cierra el mes en
// cero), el cuadre neto no lo ve. Dos piezas, y las dos se miden: (a) el detalle acaba en el pie
// `TOTAL` de SU tabla; (b) una cuenta exige que cierren los DOS lados. Material SINTÉTICO.
const pagsDosTablas = () => parsePaginas(leer("estado-santander-debito-dos-tablas.xhtml"));
const sinLimiteDebito = () => ({ ...debito(), limiteDeDetalle: undefined });

test("§SD-PIE-1 — CONTROL: sin límite, la segunda tabla de neto cero entra y el NETO cuadra igual (el defecto)", () => {
  const pgs = pagsDosTablas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  const tot = extraerTotalesSantanderDebito(pgs);
  assert.equal(r.filas.length, 6, "las 4 de la cuenta + las 2 de la segunda tabla");
  assert.equal(verificarContraTotales(r.filas, tot, 0).ok, true, "el neto cero esconde las filas de más");
  const lados = ladosDelSubChequeo(subChequeoComposicion(r.filas, tot));
  assert.equal(lados.ok, false, "los DOS lados sí las ven");
  assert.equal(lados.motivo, "composicion-no-cuadra-por-lados");
  assert.equal(lados.cargos, "sobra");
  assert.equal(lados.pagos, "sobra");
});

test("§SD-PIE-2 — con el límite, sólo entra la primera tabla y la segunda queda EN EL CAJÓN (no se pierde)", () => {
  const pgs = pagsDosTablas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const tot = extraerTotalesSantanderDebito(pgs);
  assert.equal(r.filas.length, 4, "el pie de la primera tabla cierra su detalle");
  assert.equal(verificarContraTotales(r.filas, tot, 0).ok, true);
  assert.equal(ladosDelSubChequeo(subChequeoComposicion(r.filas, tot)).ok, true, "y los dos lados cierran");
  const alCajon = r.omitidas.filter((x) => x.motivo === "fuera-del-detalle-cuadrable");
  assert.equal(alCajon.length, 2);
  assert.equal(r.fueraDelDetalle.length, 2, "las dos filas de la otra tabla se conservan");
  assert.ok(r.fueraDelDetalle.every((x) => x.clasificacion === "no-establecida"),
    "se leen con el mapa de otra tabla: ni cargo ni abono establecidos");
  assert.equal(r.meta.conteo_consistente, true);
});

test("§SD-PIE-3 — el pie se busca DESPUÉS del encabezado que calibró las columnas, y se reconoce por FORMA", () => {
  const pgs = pagsDosTablas();
  const enc = columnasSantanderDebito(pgs);
  assert.equal(enc.ok, true);
  assert.ok(Number.isInteger(enc.pagina) && Number.isInteger(enc.fila), "la calibración dice DÓNDE halló el encabezado");
  const lim = limiteDetalleSantanderDebito(pgs);
  assert.ok(lim, "el pie de la primera tabla se halla");
  assert.ok(lim.pagina > enc.pagina || (lim.pagina === enc.pagina && lim.fila > enc.fila), "y está después del encabezado");
  const filaPie = agruparFilas(pgs.find((p) => p.numero === lim.pagina).palabras)[lim.fila];
  assert.equal(filaPie[0].texto, "TOTAL");

  // Un `TOTAL` con importe ARRIBA del encabezado (la portada) no puede cerrar una tabla que no empezó.
  const conTotalArriba = pagsDebito();
  const pgEnc = conTotalArriba.find((p) => p.numero === enc.pagina);
  const yEnc = Math.min(...agruparFilas(pgEnc.palabras)[enc.fila].map((w) => w.y));
  pgEnc.palabras.push(
    { x: 48, y: yEnc - 30, x2: 81.6, texto: "TOTAL" },
    { x: 529.6, y: yEnc - 30, x2: 580, texto: "9,999.00" },
  );
  assert.equal(columnasSantanderDebito(conTotalArriba).fila, enc.fila + 1, "control: el renglón agregado quedó ARRIBA");
  assert.equal(limiteDetalleSantanderDebito(conTotalArriba), null, "un TOTAL de la portada no es el pie");

  // `TOTALES` no es `TOTAL`: el pie abre con la palabra, no con un prefijo de ella.
  const pgsTotales = pagsDosTablas();
  for (const p of pgsTotales) for (const w of p.palabras) if (w.texto === "TOTAL") w.texto = "TOTALES";
  assert.equal(limiteDetalleSantanderDebito(pgsTotales), null);

  // Un `TOTAL` SIN importe tampoco es el pie: el pie de una tabla de dinero trae su cifra.
  const pgsSinImporte = pagsDosTablas();
  const pgPie = pgsSinImporte.find((p) => p.numero === lim.pagina);
  const yPie = filaPie[0].y;
  pgPie.palabras = pgPie.palabras.filter((w) => !(w.y === yPie && formaToken(w.texto) === "IMPORTE"));
  assert.equal(limiteDetalleSantanderDebito(pgsSinImporte), null);
});

test("§SD-PIE-4 — sin pie hallado, el alcance de siempre: la fixture sin segunda tabla no se mueve ni una fila", () => {
  const pgs = pagsDebito();
  assert.equal(limiteDetalleSantanderDebito(pgs), null);
  const con = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const sin = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  assert.deepEqual(con, sin);
});

test("§SD-PIE-5 — una segunda tabla de neto DISTINTO de cero ya rompía el cuadre; con el límite cuadra", () => {
  const pgs = parsePaginas(leer("estado-santander-debito-dos-tablas-neto-no-cero.xhtml"));
  const tot = extraerTotalesSantanderDebito(pgs);
  const sinLim = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimiteDebito() });
  const v = verificarContraTotales(sinLim.filas, tot, 0);
  assert.equal(sinLim.filas.length, 4, "dos filas de la cuenta y dos de la tabla posterior");
  assert.equal(v.ok, false);
  assert.equal(v.direccion, "sobra");
  const conLim = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  assert.equal(conLim.filas.length, 2);
  assert.equal(verificarContraTotales(conLim.filas, tot, 0).ok, true);
  assert.equal(conLim.fueraDelDetalle.length, 2);
});

// El CLI real, sobre un PDF fabricado de la fixture. `--dry-run` es una salida REAL del CLI: no
// puede reportar CUADRA sobre una composición que ya se sabe rota.
function dryRunDebito(xhtml, institucion = "_cuentas/santander/corriente", perfil = "santander-débito") {
  const tmp = mkdtempSync(join(tmpdir(), "santander-debito-dos-tablas-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
    const r = spawnSync(process.execPath, [join(FIX, "..", "..", "..", "scripts", "ingesta-pdf.mjs"),
      "--file", pdf, "--institucion", institucion, "--perfil", perfil,
      "--periodo", "2026-01", "--dry-run"], { encoding: "utf8" });
    return { status: r.status, salida: `${r.stdout}${r.stderr}` };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("§SD-LADOS-1 — CLI: con el arreglo, el dry-run extrae SÓLO la primera tabla y anuncia el cajón", () => {
  const { status, salida } = dryRunDebito(leer("estado-santander-debito-dos-tablas.xhtml"));
  assert.equal(status, 0, salida);
  assert.match(salida, /DRY-RUN — extraería 4 movimiento\(s\)/);
  assert.match(salida, /CUADRA \(4 movimientos\)/);
  assert.match(salida, /fuera del detalle cuadrable: 2 renglón/);
});

test("§SD-LADOS-2 — CLI: sin pie que cierre la tabla, la compuerta de LOS DOS LADOS rechaza antes del --dry-run", () => {
  const sinPie = leer("estado-santander-debito-dos-tablas.xhtml")
    .replace(/    <word [^\n]+ yMin="150\.000000"[^\n]+\n/g, "");
  assert.ok(!/>TOTAL</.test(sinPie), "control: el pie se quitó de verdad");
  const { status, salida } = dryRunDebito(sinPie);
  assert.equal(status, 1, salida);
  assert.match(salida, /RECHAZADO — \[composicion-no-cuadra-por-lados\]/);
  assert.doesNotMatch(salida, /DRY-RUN — extraería/, "la compuerta vive ANTES de la salida temprana");
});

test("§SD-LADOS-3 — la compuerta es SÓLO para cuentas (`activo`): una tarjeta con los lados cortos y el neto exacto no cae en ella", () => {
  const ladosCortos = leer("estado-bbva-sintetico.xhtml")
    .replace('yMin="160.000000" xMax="549.000000" yMax="169.000000">150.00<', 'yMin="160.000000" xMax="549.000000" yMax="169.000000">160.00<')
    .replace('yMin="174.000000" xMax="549.000000" yMax="183.000000">-$50.00<', 'yMin="174.000000" xMax="549.000000" yMax="183.000000">-$60.00<');
  assert.ok(ladosCortos.includes(">160.00<") && ladosCortos.includes(">-$60.00<"), "control: el pie se movió en los DOS lados");
  const { status, salida } = dryRunDebito(ladosCortos, "bbva", "bbva");
  assert.doesNotMatch(salida, /composicion-no-cuadra-por-lados/, salida);
  assert.match(salida, /DRY-RUN — extraería/, salida);
  assert.equal(status, 0, salida);
  assert.equal(PERFILES["santander-débito"].convencionSaldo, "activo");
  for (const id of ["amex", "bbva", "hsbc", "santander-crédito"]) {
    assert.notEqual(PERFILES[id].convencionSaldo, "activo", `${id} no cae en la compuerta`);
  }
});

test("§SD-5 — la silueta se ancla a la FECHA explícita, no a la firma: el folio ilegible NO pierde la fila", () => {
  // MEDIDO sobre los estados reales: en un mes la firma dominante es `TXT|NUM|TXT|IMPORTE|IMPORTE`
  // y en otro `TXT|IMPORTE|IMPORTE` — la diferencia es sólo si el OCR leyó el folio como
  // dígitos puros (`firmaFila` colapsa los TXT contiguos). Un predicado atado a la firma se
  // habría calibrado contra un mes y roto en otro, capturando MENOS filas y sin decir nada.
  const conFolioSucio = pagsDebito().map((p) => ({
    ...p,
    palabras: p.palabras.map((w) => (/^10000\d\d$/.test(w.texto) ? { ...w, texto: `O${w.texto.slice(1)}` } : w)),
  }));
  const firmas = new Set(agruparFilas(conFolioSucio[1].palabras).map((f) => firmaFila(f.map((w) => w.texto))));
  assert.ok([...firmas].some((f) => f.startsWith("TXT|IMPORTE")), "la firma cambió al ensuciar el folio");
  const r = extraerMovimientos(conFolioSucio, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.filas.length, 4, "y aun así se capturan las CUATRO filas");
});

test("§SD-6 — totales: el importe se toma A LA DERECHA de su etiqueta (la portada es de DOS columnas)", () => {
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, 1000000);
  assert.equal(t.pagos, 550000, "depósitos");
  assert.equal(t.cargos, 350000, "retiros");
  assert.equal(t.saldo_cierre, 1200000);
  assert.equal(t.saldo_anterior + t.pagos - t.cargos, t.saldo_cierre, "la ecuación del bloque CIERRA");
  // El señuelo de la columna izquierda de la MISMA banda (SALDO PROMEDIO 7,777.77) es
  // justamente lo que devolvería "el primer importe de la fila" (el camino de bbva).
  assert.notEqual(t.saldo_anterior, 777777);
});

test("§SD-7 — los VETOS de etiqueta: `SALDO INICIAL DE …` y `SALDO FINAL DEL PERIODO ANTERIOR` no se cuelan", () => {
  // Los dos señuelos del fixture viven ARRIBA del bloque bueno y EN SU MISMA columna, así que
  // ni el orden ni la alineación los descartan: lo único que puede rechazarlos es el veto.
  // (Se comprobó saboteándolo: quitar el veto pone este test rojo.)
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.saldo_anterior, 1000000);
  assert.notEqual(t.saldo_anterior, 9999999, "`SALDO INICIAL` no debe matchear `SALDO INICIAL DE INVERSIÓN` por prefijo");
  assert.equal(t.saldo_cierre, 1200000);
  assert.notEqual(t.saldo_cierre, 8888888, "el CIERRE del mes no puede salir del saldo con que el mes ABRIÓ");
});

test("§SD-8 — los cuatro renglones tienen que compartir COLUMNA: un bloque desalineado NO se arma", () => {
  // El riesgo real, MEDIDO en los estados: un mismo archivo trae VARIOS bloques (la portada
  // resume más de un producto, y cada sección de detalle abre con el suyo) y sus valores NO
  // coinciden. Juntando la etiqueta de uno con el importe de otro sale una cuádrupla que no
  // existe en ninguna parte del documento — y ese saldo de cierre no se queda en el cuadre:
  // es el que se persiste como aserción del mes. Se prefiere NO-VERIFICABLE a un saldo ajeno.
  //
  // Las CUATRO etiquetas están y las cuatro traen importe: lo único que falla es la columna.
  const fila = (y, x, tokens, importe, x2) => {
    const ws = []; let cur = x;
    for (const t of tokens) { ws.push({ texto: t, x: cur, y, x2: cur + t.length * 6 }); cur += t.length * 6 + 5; }
    ws.push({ texto: importe, x: x2 - 50, y, x2 });
    return ws;
  };
  const pagina = [{ numero: 1, palabras: [
    ...fila(10, 400, ["SALDO", "INICIAL"], "10,000.00", 534),
    ...fila(25, 400, ["+", "DEPÓSITOS"], "5,500.00", 534),
    ...fila(40, 400, ["-", "RETIROS"], "3,500.00", 534),
    // El intruso: su importe SÍ va a la derecha de su etiqueta (o sea, se lee), pero cae en
    // OTRA columna. Es la forma exacta del bloque ajeno que trae el documento real.
    ...fila(55, 300, ["=", "SALDO", "FINAL"], "12,000.00", 470),
  ] }];
  const t = extraerTotalesSantanderDebito(pagina);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-formado", "las 4 etiquetas están: lo que falla es que no son un bloque");
  // Control: con el cierre EN su columna, el mismo bloque sí se lee.
  const alineado = [{ numero: 1, palabras: [
    ...pagina[0].palabras.filter((w) => w.y !== 55),
    ...fila(55, 400, ["=", "SALDO", "FINAL"], "12,000.00", 534),
  ] }];
  assert.equal(extraerTotalesSantanderDebito(alineado).saldo_cierre, 1200000);
});

test("§SD-8b — faltar una etiqueta y no formar bloque son motivos DISTINTOS", () => {
  // Daño de lectura (el OCR se comió el renglón) vs el guard mordiendo. Un motivo que no
  // distingue las dos enseña a no leerlo.
  const sinCierre = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.filter((w) => w.texto !== "12,000.00" && w.texto !== "88,888.88"),
  }));
  const t = extraerTotalesSantanderDebito(sinCierre);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes, ["saldo_cierre"], "y DICE cuál falta");
});

test("§SD-9 — el CUADRE contra los totales del propio estado corre y da verde en el fixture", () => {
  const pgs = pagsDebito();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const t = extraerTotales(pgs, debito());
  const v = verificarContraTotales(r.filas, t, 0);
  assert.equal(v.verificable, true, "el perfil declara su bloque de totales: hay juez");
  assert.equal(v.ok, true);
  assert.equal(v.n, 4);
  // Y muerde: si un retiro entrara como depósito, el cuadre se pone rojo.
  const conSignoRoto = r.filas.map((f, i) => (i === 1 ? { ...f, monto_centavos: -f.monto_centavos } : f));
  assert.equal(verificarContraTotales(conSignoRoto, t, 0).ok, false, "un signo invertido NO puede reportar verde");
});

test("§SD-9b — una fila con importe en las DOS columnas de movimiento es AMBIGUA: se omite, no se elige una", () => {
  // No es hipotético: MEDIDO sobre los 14 estados, pasa en 1 de 267 filas fechadas. Elegir
  // una de las dos columnas ahí sería inventar la dirección del dinero en esa fila; el
  // documento no la dice. Se omite (queda en `omitidas`, contada) y el cuadre lo va a notar.
  const pgs = pagsDebito();
  const conAmbas = [pgs[0], { ...pgs[1], palabras: [
    ...pgs[1].palabras,
    // un segundo importe en la columna de RETIRO, en la banda de la primera fila-movimiento
    { texto: "999.00", x: 455, y: 80, x2: 500 },
  ] }];
  const r = extraerMovimientos(conAmbas, { periodo: "2026-01", perfil: debito() });
  assert.equal(r.filas.length, 3, "la fila ambigua NO entra");
  assert.equal(r.omitidas.length, 1, "y NO desaparece: queda contada");
  assert.equal(r.meta.conteo_consistente, true, "incluidas + omitidas === candidatas");
});

test("§SD-10 — `columnaDeImporte` compara las TRES columnas: el saldo corrido jamás se hace pasar por retiro", () => {
  const c = { deposito: 413, retiro: 475, saldo: 550 };
  assert.equal(columnaDeImporte(430, c), "deposito");
  assert.equal(columnaDeImporte(500, c), "retiro");
  assert.equal(columnaDeImporte(580, c), "saldo", "el vecino del saldo es RETIRO: con un umbral de dos caería ahí");
});

test("§SD-10b — una fila PERDIDA conserva token y dirección sólo si la columna es inequívoca", () => {
  const c = { deposito: 430, retiro: 500, saldo: 580 };
  const w = (texto, x2) => ({ texto, x2 });
  assert.deepEqual(
    importeNoParseableSantanderDebito([w("DESCRIPCION", 280), w("2,3OO.OO", 500), w("11,500.00", 580)], c),
    { direccion: "cargo", texto: "2,3OO.OO" },
  );
  assert.deepEqual(
    importeNoParseableSantanderDebito([w("5,OOO.OO", 430), w("15,000.00", 580)], c),
    { direccion: "abono", texto: "5,OOO.OO" },
  );
  assert.equal(
    importeNoParseableSantanderDebito([w("5,OOO.OO", 430), w("2,3OO.OO", 500), w("12,000.00", 580)], c),
    null,
    "dos columnas dañadas no permiten elegir una dirección",
  );
});

test("§SD-11 — el perfil sigue sin fingir lo que no midió: ni corte, ni tasa, ni pago mínimo, ni MSI", () => {
  const d = debito();
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos"]) {
    assert.equal(campo in d, false, `una cuenta de débito no tiene ${campo}: ausente, no en cero`);
  }
  assert.equal(d.corte, null, "la fecha viene explícita en la fila: el corte no participa");
});

test("§SD-12 — los lectores reciben (tokens, palabras, ctx) y los perfiles viejos NO cambian", () => {
  // Los hooks de bbva/amex/generico están declarados `(tokens)`; JS ignora los argumentos de
  // más. Este test fija que agregarlos no movió una sola fila de los perfiles de crédito.
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  assert.equal(bbva.ok, true);
  assert.equal(bbva.filas.length, 3);
  assert.equal(PERFILES.bbva.leerFecha.length, 1, "bbva sigue declarando UN parámetro");
  assert.equal(typeof PERFILES.bbva.calibrar, "undefined", "y no estrena una calibración que no necesita");
});

// ── SPEC-F2§H1 — LAS DOS LECTURAS DE santander-débito (recibo 0120) ─────────────────────────
test("§SD-13 — la banda del bloque se DERIVA de sus cuatro renglones, no de una `y`", () => {
  const bandas = bandaDelBloqueSantanderDebito(pagsDebito());
  assert.equal(bandas.length, 1, "el bloque forma en UNA página");
  const [b] = bandas;
  // Cubre los cuatro renglones del bloque y sólo ésos. Si se pasara, arrastraría filas vecinas
  // a leerse con la segmentación equivocada; si se quedara corta, dejaría en el fondo una copia
  // del renglón que la región vino a reemplazar y ese renglón entraría dos veces.
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.verificable, true, "el fixture forma bloque (si no, esta prueba no prueba nada)");
  assert.ok(b.y1 - b.y0 > 2 * MARGEN_BANDA_BLOQUE, "la banda tiene que cubrir renglones, no un punto");
  // Y es la banda del BLOQUE: mover el documento mueve la banda. Una `y` fija no se movería.
  const corridas = pagsDebito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandaDelBloqueSantanderDebito(corridas), [{ numero: b.numero, y0: b.y0 + 100, y1: b.y1 + 100 }]);
});

test("§SD-14 — sin bloque NO hay banda: la región no aporta y el fallo es el de siempre", () => {
  // Fail-closed SIN motivo nuevo: quien rechaza sigue siendo `extraerTotalesSantanderDebito`,
  // por su nombre. Inventar un motivo acá sería nombrar dos veces la misma falla.
  const sinCierre = pagsDebito().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !(w.texto === "12,000.00")),
  }));
  assert.deepEqual(bandaDelBloqueSantanderDebito(sinCierre), []);
  assert.equal(extraerTotalesSantanderDebito(sinCierre).verificable, false);
});

test("§SD-15 — el MARGEN cubre la DERIVA medida entre las dos lecturas (1.7 pt), o el renglón entra dos veces", () => {
  // MEDIDO sobre los 10 estados reales, comparando la banda del bloque entre las dos lecturas
  // del MISMO raster: y0 no se movió y y1 derivó 1.7 pt. El margen tiene que cubrirla, porque
  // la banda sale de la lectura de la REGIÓN: si no la cubriera, la copia que el FONDO tiene
  // del mismo renglón quedaría fuera de la banda y sobreviviría a la combinación.
  const DERIVA_MEDIDA = 1.7;
  assert.ok(MARGEN_BANDA_BLOQUE > DERIVA_MEDIDA,
    `el margen (${MARGEN_BANDA_BLOQUE}) tiene que cubrir la deriva medida (${DERIVA_MEDIDA} pt)`);
  const region = pagsDebito();
  const [b] = bandaDelBloqueSantanderDebito(region);
  const pg = region.find((p) => p.numero === b.numero);
  const ultima = Math.max(...pg.palabras.filter((w) => w.y >= b.y0 && w.y <= b.y1).map((w) => w.y));
  // El fondo trae SU copia del último renglón del bloque, derivada lo que se midió.
  const fondo = region.map((p) => (p.numero !== b.numero ? p : {
    ...p, palabras: [...p.palabras,
      { x: 48, y: ultima + DERIVA_MEDIDA, x2: 120, texto: "SALDO" },
      { x: 483, y: ultima + DERIVA_MEDIDA, x2: 534, texto: "9,999.99" }],
  }));
  const combinadas = combinarPorRegion(fondo, [{ ...b, palabras: pg.palabras }]);
  assert.equal(combinadas.flatMap((p) => p.palabras).filter((w) => w.texto === "9,999.99").length, 0,
    "la copia derivada del fondo sobrevivió: el margen no cubre la deriva y el renglón entra dos veces");
});

test("§SD-16 — LA COMBINACIÓN da lo que ninguna lectura da sola", () => {
  // Simula las dos lecturas del MISMO raster con el defecto MEDIDO en 2 de los 10 estados: el
  // FONDO (psm 6) lee el detalle pero pierde el IMPORTE del `SALDO FINAL` —la etiqueta aparece,
  // el número no parsea— y la REGIÓN (psm 11) tiene el bloque entero pero se come una fila del
  // detalle. Ninguna de las dos sirve sola.
  const region = pagsDebito();
  const [b] = bandaDelBloqueSantanderDebito(region);
  const filaDetalle = [
    { x: 48, y: 700, x2: 100, texto: "09-ENE-2026" },
    { x: 105, y: 700, x2: 130, texto: "9911" },
    { x: 135, y: 700, x2: 250, texto: "COMERCIO" },
    { x: 400, y: 700, x2: 440, texto: "777.00" },
    { x: 483, y: 700, x2: 534, texto: "1,000.00" },
  ];
  const paginaDetalle = region[region.length - 1].numero;
  const fondo = region.map((p) => ({
    ...p,
    // el fondo pierde el importe del cierre (dentro de la banda) y gana la fila del detalle
    palabras: [
      ...p.palabras.filter((w) => !(w.texto === "12,000.00" && w.y >= b.y0 && w.y <= b.y1)),
      ...(p.numero === paginaDetalle ? filaDetalle : []),
    ],
  }));
  assert.equal(extraerTotalesSantanderDebito(fondo).verificable, false, "el fondo solo NO arma el bloque");
  const enRegion = region.flatMap((p) => agruparFilas(p.palabras))
    .filter((f) => debito().esMovimiento(f.map((w) => w.texto))).length;

  const bandas = bandaDelBloqueSantanderDebito(region)
    .map((x) => ({ ...x, palabras: region.find((p) => p.numero === x.numero).palabras }));
  const combinadas = combinarPorRegion(fondo, bandas);
  const t = extraerTotalesSantanderDebito(combinadas);
  assert.equal(t.verificable, true, `la combinación tiene que armar el bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1200000, "y con el valor que sólo la REGIÓN traía");
  // Y la fila del detalle (FUERA de la banda) SOBREVIVE: ése es el punto entero. Con una sola
  // lectura hay que elegir cuál de las dos cosas se pierde; acá no se pierde ninguna.
  const enCombinadas = combinadas.flatMap((p) => agruparFilas(p.palabras))
    .filter((f) => debito().esMovimiento(f.map((w) => w.texto))).length;
  assert.equal(enCombinadas, enRegion + 1, "la fila que sólo el FONDO traía tiene que sobrevivir");
});

test("§SD-17 — el perfil DECLARA sus dos lecturas, y la banda es la función compartida", () => {
  const l = debito().lecturaOcr;
  assert.equal(l.fondo.psm, "6", "el fondo se queda con la lectura de siempre: lee el detalle");
  assert.equal(l.regiones.length, 1);
  assert.equal(l.regiones[0].lectura.psm, "11", "la región del bloque pide la segmentación que lo arma");
  // La banda del perfil y la del extractor salen de la MISMA definición de dónde está el
  // bloque. Y no alcanza con que coincidan sobre el fixture —una banda escrita a mano que
  // acierte estos números pasaría igual—: se comprueba que RESPONDA AL DOCUMENTO.
  assert.deepEqual(l.regiones[0].banda(pagsDebito()), bandaDelBloqueSantanderDebito(pagsDebito()));
  const corridas = pagsDebito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(l.regiones[0].banda(corridas), bandaDelBloqueSantanderDebito(corridas));
  assert.notDeepEqual(l.regiones[0].banda(corridas), l.regiones[0].banda(pagsDebito()),
    "la banda del perfil no se movió con el documento: es una constante, no el bloque");
});

// ─── SPEC-F2§SD1 — EL IMPORTE DEL BLOQUE QUE EL OCR PARTIÓ ────────────────────────────────────
// El recibo 0113 §5 midió la causa de los `bloque-de-totales-no-formado` del débito: «daño de OCR
// en UN renglón del bloque — `= SALDO FINAL` PARTIDO en dos tokens que ya no son un importe».
// `estado-santander-debito-bloque-partido.xhtml` es el fixture sano con esa forma y nada más.
const pagsPartido = () => parsePaginas(leer("estado-santander-debito-bloque-partido.xhtml"));

test("§SD-18 — el importe PARTIDO por el OCR se recompone, y el mes pasa de RECHAZADO a CUADRAR", () => {
  // EL ANTES, en el mismo test para que no haya que creerlo: sin la recomposición el bloque no se
  // forma. Se mide con el lector de siempre (`recomponer` apagado es el camino por default de
  // `importePartidoEnTokens`: con un importe legible delante devuelve null).
  const pgs = pagsPartido();
  const cierre = agruparFilas(pgs[0].palabras).find((f) => f.some((w) => w.texto === "12,000."));
  assert.ok(cierre, "el fixture TRAE el importe partido (si no, este test no prueba nada)");
  assert.equal(cierre.filter((w) => formaToken(w.texto) === "IMPORTE").length, 0,
    "y ninguna de las dos piezas es un IMPORTE para el juez del repo: por eso el lector las saltaba");

  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1200000, "el número estaba impreso entero: 12,000. + 00");
  assert.equal(t.bloque_via, "recompuesto", "y la PROCEDENCIA viaja: no se identificó por la columna sola");
  assert.deepEqual(t.bloque_recompuestos, ["saldo_cierre"], "y dice QUÉ campo hubo que unir");
  // Hasta el CUADRE, que es el juez de verdad: el documento siempre estuvo bien.
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: debito() });
  const v = verificarContraTotales(r.filas, extraerTotales(pgs, debito()), 0);
  assert.equal(v.ok, true, "el mes CUADRA exacto contra los totales de su propio bloque");
  assert.equal(v.n, 4);
});

test("§SD-19 — la recomposición NO se come un importe legible: el CONTEO antes del monto no se pega", () => {
  // El final que este guard evita, y es el único motivo por el que no hace falta una holgura en
  // puntos entre las piezas: `DEPÓSITOS 3 5,500.00` uniría `3` + `5,500.00` = `35,500.00`, un
  // importe perfectamente válido, seis veces más grande y falso. Y no cae por la ecuación: con el
  // resto del bloque acomodado, un número inventado puede cerrarla.
  assert.equal(importePartidoEnTokens([
    { texto: "3", x: 400, x2: 406 }, { texto: "5,500.00", x: 489, x2: 534 },
  ]), null, "hay un importe legible: no hay nada partido que recomponer");
  // Y el caso que importa: el bloque tiene conteos Y el cierre partido, así que el PASE 2 corre
  // de verdad sobre esas filas. El conteo NO se pega y el cierre SÍ se une.
  const fila = (y, toks, ultimoX2) => {
    const ws = []; let cur = 400;
    for (const t of toks) { ws.push({ texto: t, x: cur, y, x2: cur + t.length * 6 }); cur += t.length * 6 + 5; }
    const u = ws[ws.length - 1];
    u.x = ultimoX2 - (u.x2 - u.x); u.x2 = ultimoX2;
    return ws;
  };
  const pagina = [{ numero: 1, palabras: [
    ...fila(10, ["SALDO", "INICIAL", "10,000.00"], 534),
    ...fila(25, ["+", "DEPÓSITOS", "3", "5,500.00"], 534),
    ...fila(40, ["-", "RETIROS", "2", "3,500.00"], 534),
    ...fila(55, ["=", "SALDO", "FINAL", "12,000."], 522.8),
    { texto: "00", x: 522.8, y: 55, x2: 534 },
  ] }];
  const t = extraerTotalesSantanderDebito(pagina);
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.pagos, 550000, "el conteo `3` NO se pegó al importe de los depósitos");
  assert.equal(t.cargos, 350000, "ni el `2` al de los retiros");
  assert.equal(t.saldo_cierre, 1200000, "y el cierre partido sí se unió");
  assert.deepEqual(t.bloque_recompuestos, ["saldo_cierre"]);
});

test("§SD-20 — quien AUTORIZA la recomposición es la ECUACIÓN del propio bloque, EXACTA", () => {
  // Un pedazo unido de cualquier manera no entra por parecer un importe: el documento tiene que
  // corroborarlo. Acá el bloque queda `10,000 + 5,501 − 3,500 ≠ 12,000` y la unión se RECHAZA con
  // su propio motivo — no se acepta con residuo, y no se lee `tolerancia_centavos` de ningún lado.
  const pgs = pagsPartido().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.map((w) => (w.texto === "5,500.00" ? { ...w, texto: "5,501.00" } : w)),
  }));
  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-recompuesto-sin-ecuacion");
  // Control: con la ecuación intacta, el MISMO documento sí se lee (si no, el test de arriba
  // podría estar pasando por cualquier otra razón).
  assert.equal(extraerTotalesSantanderDebito(pagsPartido()).saldo_cierre, 1200000);
});

test("§SD-21 — un DÍGITO leído como letra NO se recompone: se rechaza NOMBRANDO el campo ilegible", () => {
  // La otra mitad del daño que 0113 §5 midió (`- RETIROS` ilegible). Acá el documento NO dice qué
  // dígito era, y adivinarlo es lo que este repo no hace. Lo que cambia es el MOTIVO: `el importe
  // está impreso y no se pudo leer` no es `el documento no entregó totales` — la distinción es la
  // misma que `ciego`/`vacia`, y con el motivo viejo el CLI mandaba a revisar el --file, que es el
  // correcto (el desvío del recibo 0121).
  const pgs = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.map((w) => (w.texto === "12,000.00" ? { ...w, texto: "12,0OO.OO" } : w)),
  }));
  const t = extraerTotalesSantanderDebito(pgs);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "importe-del-bloque-ilegible");
  assert.deepEqual(t.ilegibles, ["saldo_cierre"], "y DICE cuál");
  // Y NO se confunde con la ausencia: quitar el token entero sigue dando `totales-incompletos`
  // (§SD-8b), porque ahí no hay nada impreso que no se haya podido leer.
  const sinToken = pagsDebito().map((p, i) => (i !== 0 ? p : {
    ...p, palabras: p.palabras.filter((w) => w.texto !== "12,000.00" && w.texto !== "88,888.88"),
  }));
  assert.equal(extraerTotalesSantanderDebito(sinToken).motivo, "totales-incompletos");
});

test("§SD-22 — el pase de recomposición sólo ocupa el hueco: un bloque que YA se formaba no se mueve", () => {
  // La doctrina de ORDEN de §B11-EST/§B11-GEO, acá medida: sobre el fixture sano el camino es el de
  // SIEMPRE (`columna`), con los mismos cuatro valores. Si el pase 2 pudiera adelantarse, estaría
  // re-decidiendo lo que el pase 1 ya decidió y por otro camino.
  const t = extraerTotalesSantanderDebito(pagsDebito());
  assert.equal(t.bloque_via, "columna");
  assert.equal(t.bloque_recompuestos, undefined, "no hubo nada que unir, así que no se anuncia nada");
  assert.deepEqual(
    [t.saldo_anterior, t.pagos, t.cargos, t.saldo_cierre], [1000000, 550000, 350000, 1200000]);
  // Y las DOS condiciones del bloque siguen enteras para una cuádrupla recompuesta: el borde
  // DERECHO del número no se mueve porque el OCR lo haya cortado por dentro, así que la
  // desalineación sigue rechazando (§SD-8) aunque haya una pieza unida.
  const desalineado = pagsPartido().map((p, i) => (i !== 0 ? p : {
    ...p,
    palabras: p.palabras.map((w) => (w.y === 135 && (w.texto === "12,000." || w.texto === "00")
      ? { ...w, x: w.x - 20, x2: w.x2 - 20 } : w)),
  }));
  assert.equal(extraerTotalesSantanderDebito(desalineado).motivo, "bloque-de-totales-no-formado");
});

test("§SD-23 — SINTAXIS: no se negocia tolerancia, la ecuación NO se re-escribe, y el CLI lo DICE", () => {
  // Se mide por sintaxis porque son propiedades del ARCHIVO, no de una corrida: un mecanismo que
  // PROPONE una lectura no puede además relajar al juez que la verifica (el mismo control que
  // `correccion-fila` y `fila-reconstruida`).
  const src = readFileSync(new URL("./pdf-estado.mjs", import.meta.url), "utf8");
  assert.match(src, /ECUACIONES\.activo\.residuo\(valores\) !== 0/,
    "la ecuación sale de ECUACIONES (una sola definición) y se exige EXACTA: 0 centavos");
  const pase = src.slice(src.indexOf("function buscarBloqueDebito"), src.indexOf("function etiquetaConImporteIlegible"));
  assert.ok(pase.length > 200, "el corte encontró el pase (si no, lo de abajo no mide nada)");
  // Sin los comentarios: el pase DICE que no lee ninguna tolerancia, y esto mide que no la lea.
  assert.ok(!/tolerancia/.test(pase.replace(/\/\/.*$/gm, "")), "el pase no lee la tolerancia de ningún perfil");
  // Y el CLI: el camino se ANUNCIA (una lectura distinta que nadie eligió no existe en este repo)
  // y el saldo NO nace verificado sobre un bloque que hubo que armar.
  const cli = readFileSync(new URL("../ingesta-pdf.mjs", import.meta.url), "utf8");
  // El anuncio tiene que estar GUARDADO por el camino, no sólo existir en el archivo: el
  // corto-circuito de abajo menciona la misma condición, así que buscarla suelta no distingue
  // "se anuncia" de "hay una línea que la nombra".
  assert.match(cli, /if \(totales\?\.bloque_via === "recompuesto"\) \{\s*\n\s*console\.error\(`\s+bloque de totales: identificado con /,
    "el CLI ANUNCIA el camino del bloque");
  assert.match(cli, /motivo: "bloque-de-totales-recompuesto"/, "…y corto-circuita la auto-verificación");
  assert.match(cli, /"bloque-de-totales-recompuesto": "un importe del BLOQUE/, "…con su glosa: un kebab sin glosa enseña a ignorar la línea");
});

// ─── SPEC-F1§A2 — FILAS DE ALTO NO UNIFORME: el renglón impreso no es la banda (recibo 0214) ──
// Fixture `estado-santander-debito-alto-variable.xhtml`: cifras INVENTADAS, estructura la que el
// capitán midió contra el papel. Una descripción larga estira la celda y el segmentador de líneas
// deja las piezas de UN renglón en bandas distintas. Las dos mitades fallan
// `esMovimientoSantanderDebito` por condiciones DISTINTAS, así que ninguna llega a ser candidata:
// el renglón se perdía sin caer en `omitidas` ni en `perdidas`.

const pagsAlto = () => parsePaginas(leer("estado-santander-debito-alto-variable.xhtml"));

test("§ALTO-1 — EL ANTES, medido sobre la fixture: ninguna mitad es candidata por su cuenta", () => {
  // Esto es la condición del defecto, afirmada de forma PERMANENTE: mide que la fixture siga
  // modelando lo que dice modelar. Sin este test, el día que alguien "simplifique" la fixture a
  // renglones de una sola banda, los de abajo seguirían VERDES sin medir nada — el fixture
  // imposible del recibo 0176 por el otro lado.
  const bandas = agruparFilas(pagsAlto()[1].palabras).map((f) => f.map((w) => w.texto));
  const perfil = debito();
  assert.deepEqual(bandas.map((t) => firmaFila(t)), [
    "TXT",                           // encabezado de columnas
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 1 · normal
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 2 · normal
    "TXT|NUM",                       // 3a · fecha + folio, SIN importe        ← MEDIDA
    "TXT|IMPORTE|IMPORTE",           // 3b · descripción + importes, SIN fecha ← MEDIDA
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 4 · normal
    "TXT|IMPORTE|IMPORTE",           // 5a · descripción + importes, SIN fecha ← MEDIDA (ARRIBA)
    "TXT|NUM",                       // 5b · fecha + folio, SIN importe        ← MEDIDA (ABAJO)
    "TXT|NUM|TXT|IMPORTE|IMPORTE",   // 6 · normal
    "TXT|NUM|TXT",                   // 7a · fecha + folio + descripción, SIN importe
    "IMPORTE|IMPORTE",               // 7b · importes solos
    "TXT",                           // 7c · cola de la descripción
    "TXT|NUM|IMPORTE|IMPORTE",       // 8a · fecha + folio + importes, SIN un TXT
    "TXT",                           // 8b · la descripción entera
  ], "la fixture sigue modelando las CUATRO formas de partirse");
  // Ninguna mitad pasa el predicado sola — que es por qué el renglón se perdía EN SILENCIO
  // (`meta.candidatas` sólo cuenta lo que `esMovimiento` acepta).
  for (const i of [3, 4, 6, 7, 9, 10, 11, 12, 13]) {
    assert.equal(perfil.esMovimiento(bandas[i]), false, `la banda ${i + 1} no es candidata sola`);
  }
});

test("§ALTO-1b — `TXT|IMPORTE|IMPORTE` es TRES renglones distintos: la firma NO distingue la rotura", () => {
  // Lo que hace que esto importe: el histograma de `--inspeccionar` sólo lista filas CON importe y
  // `firmaFila` colapsa los TXT consecutivos, así que esa firma cubre un renglón COMPLETO y las dos
  // roturas — y la banda de `fecha + folio`, que no lleva importe, no aparece en el histograma. Es
  // la razón por la que la primera hipótesis sobre la forma de la rotura no se podía falsar
  // mirando el conteo de firmas (recibo 0214 §red, segunda medición).
  const perfil = debito();
  const completo = ["09-FEB-2026", "TRASPASO", "2,200.00", "24,700.00"];
  const sinFecha = ["TRASPASO", "DESDE", "2,200.00", "24,700.00"];
  const sinDesc = ["09-FEB-2026", "2,200.00", "24,700.00"];
  for (const t of [completo, sinFecha, sinDesc]) {
    assert.equal(firmaFila(t), "TXT|IMPORTE|IMPORTE", "las tres comparten firma");
  }
  assert.equal(perfil.esMovimiento(completo), true, "y sólo una de las tres es candidata");
  assert.equal(perfil.esMovimiento(sinFecha), false);
  assert.equal(perfil.esMovimiento(sinDesc), false);
  // Y la mitad invisible: una banda `fecha + folio` no lleva importe, así que `--inspeccionar`
  // (que filtra por importe) no la lista. Hay test del filtro del CLI en §ALTO-7.
  assert.equal(["09-FEB-2026", "2000003"].some((x) => formaToken(x) === "IMPORTE"), false);
});

test("§ALTO-2 — DESPUÉS: las ocho filas entran, el mes CUADRA EXACTO, y antes entraban 4 y descuadraba", () => {
  const perfil = debito();
  const pgs = pagsAlto();
  const r = extraerMovimientos(pgs, { periodo: "2026-02", perfil });
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 8, "8 renglones impresos ⇒ 8 filas (antes del arreglo: 4)");
  assert.equal(r.meta.filas_reunidas, 4, "cuatro renglones se reunieron de sus bandas");
  assert.equal(r.meta.filas_partidas_sin_reunir, 0);
  // LA DIRECCIÓN es el instrumento: `arriba` sólo lo produce el pase 2, y es la forma que el
  // documento real tiene (la banda de la fecha no alineada con el primer renglón de su celda).
  assert.deepEqual(r.meta.reunidas_hacia, { abajo: 3, arriba: 1 });
  // La `ref` de un renglón reunido es la del ANCLA —la banda que ABRE el movimiento—, no la más
  // alta: en la fila 5 el ancla es `p2:8`, debajo de su propia descripción. Si cambiara,
  // `doble-lectura` y `filas-sospechosas` irían a buscar otra fila.
  assert.deepEqual(r.filas.map((f) => f.ref),
    ["p2:2", "p2:3", "p2:4", "p2:6", "p2:8", "p2:9", "p2:10", "p2:13"]);
  // El signo lo sigue poniendo la COLUMNA, también en un renglón reunido.
  assert.deepEqual(r.filas.map((f) => f.monto_centavos),
    [400000, -150000, 220000, 90000, -310000, 400000, -125000, 75000]);
  // Y la descripción sale LEGIBLE y en orden de lectura, no barajada entre bandas — incluida la
  // que vive ARRIBA de la fecha que la encabeza.
  assert.equal(r.filas[2].descripcion, "TRASPASO DESDE CUENTA DE TERCERO");
  assert.equal(r.filas[4].descripcion, "PAGO DE TARJETA DOMICILIADO", "la reunida hacia ARRIBA");
  assert.equal(r.filas[6].descripcion, "COMISIÓN DE MANEJO");
  assert.equal(r.filas[7].descripcion, "INTERESES GANADOS");
  // El saldo corrido del renglón reunido también entra: es lo que vuelve auditable la cadena.
  assert.deepEqual(r.filas.map((f) => f.saldo_centavos),
    [2400000, 2250000, 2470000, 2560000, 2250000, 2650000, 2525000, 2600000]);
  // EL JUEZ. No se tocó ninguna tolerancia: el cuadre de este perfil es EXACTO y es lo que
  // autoriza la reunión. Con sólo las 4 completas daba `sobra` 1,400.00; con las 8 da 0.
  const tot = extraerTotales(pgs, perfil);
  assert.equal(verificarContraTotales(r.filas, tot, perfil.tolerancia_centavos ?? 0).delta_centavos, 0);
  const reunidas = ["p2:4", "p2:8", "p2:10", "p2:13"];
  const soloLasCuatro = r.filas.filter((f) => !reunidas.includes(f.ref));
  assert.equal(soloLasCuatro.length, 4);
  assert.equal(verificarContraTotales(soloLasCuatro, tot, 0).delta_centavos, 140000,
    "el ANTES: sin los renglones reunidos el mes NO cuadra");
});

test("§ALTO-2b — EL PASE 2 (hacia ARRIBA) es la forma MEDIDA sobre el documento real", () => {
  // La segunda medición del capitán: con el pase 1 solo, `captacion 2026-07` dio CERO reuniones,
  // y la forma `fecha+folio ARRIBA` ya estaba cubierta ⇒ lo que el documento tiene es la banda de
  // la fecha ABAJO de su descripción. Esto lo fija: el renglón cuya fecha va abajo SÓLO entra por
  // el pase 2, y se mide apagándolo.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  // banda 0 = descripción + importes (ARRIBA) · banda 1 = fecha + folio (ABAJO, el ancla)
  const filas = [
    [{ x: 175, y: 156, x2: 220, texto: "PAGO" }, { x: 225, y: 156, x2: 269, texto: "TARJETA" },
     { x: 455, y: 156, x2: 500, texto: "3,100.00" }, { x: 529, y: 156, x2: 580, texto: "22,500.00" }],
    [{ x: 48, y: 164, x2: 110, texto: "20-FEB-2026" }, { x: 115, y: 164, x2: 154, texto: "2000005" }],
  ];
  const r = reunirFilaPartida(filas, 1, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.hacia, "arriba", "la pieza que faltaba estaba por ENCIMA del ancla");
  // LA CABEZA DEL RENGLÓN ES EL ANCLA, no la banda más alta: si no, `tokens[0]` no sería la fecha
  // y el predicado no la encontraría nunca.
  assert.deepEqual(r.palabras.map((w) => w.texto),
    ["20-FEB-2026", "2000005", "PAGO", "TARJETA", "3,100.00", "22,500.00"]);
  // Y el pase 1 por su cuenta NO la alcanza: desde el ancla, hacia abajo no hay nada.
  const soloAbajo = reunirFilaPartida([filas[1]], 0, { esMovimiento, abreMovimiento });
  assert.equal(soloAbajo.ok, false);
  assert.equal(soloAbajo.motivo, "no-se-completo");
});

test("§ALTO-2c — EL ORDEN DE LOS PASES: lo que el pase 1 resuelve, el 2 no lo puede mover", () => {
  // La garantía de no-regresión del pase 2, escrita como test: el pase de ABAJO es el medido y
  // GANA. Con piezas en las DOS direcciones, la reunión se queda con la de abajo.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const filas = [
    [{ x: 175, y: 100, x2: 220, texto: "ARRIBA" }, { x: 455, y: 100, x2: 500, texto: "1,111.11" }],
    [{ x: 48, y: 108, x2: 110, texto: "20-FEB-2026" }],
    [{ x: 175, y: 116, x2: 220, texto: "ABAJO" }, { x: 455, y: 116, x2: 500, texto: "2,222.22" }],
  ];
  const r = reunirFilaPartida(filas, 1, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.hacia, "abajo");
  assert.deepEqual(r.palabras.map((w) => w.texto), ["20-FEB-2026", "ABAJO", "2,222.22"],
    "la pieza de ARRIBA no participa cuando la de abajo ya completa el renglón");
});

test("§ALTO-3 — la reunión sólo puede convertir un NO-candidato en candidato: nunca toca una fila buena", () => {
  // LA GARANTÍA DE NO-REGRESIÓN, escrita como test. Y se mide sobre una fila buena que SÍ tiene
  // una banda no-ancla debajo: sobre la fixture, cada fila buena está seguida de otra fecha, así
  // que el `break` del borde devolvería `null` de todos modos y la aserción sería VACUA —
  // quitando el guard seguiría verde. Acá el sabotaje se ve.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const buena = [
    [{ x: 48, y: 100, x2: 110, texto: "02-FEB-2026" }, { x: 175, y: 100, x2: 220, texto: "DEPÓSITO" },
     { x: 385, y: 100, x2: 430, texto: "4,000.00" }],
    [{ x: 529, y: 108, x2: 580, texto: "24,000.00" }],
  ];
  assert.equal(esMovimiento(buena[0].map((w) => w.texto)), true, "la fila de arriba ya se captura sola");
  assert.equal(reunirFilaPartida(buena, 0, { esMovimiento, abreMovimiento }), null,
    "una fila que ya se captura NO se reúne, ni con una banda suelta debajo");
  // Y sobre la fixture: una banda que no ABRE un renglón no aspira a sus vecinas.
  const perfil = debito();
  const pgs = pagsAlto();
  const cols = perfil.calibrar(pgs);
  const bandas = agruparFilas(pgs[1].palabras);
  assert.equal(perfil.reunirPartidas(bandas, 1, cols), null, "fila 1, candidata por su cuenta");
  assert.equal(perfil.reunirPartidas(bandas, 5, cols), null, "fila 4, candidata por su cuenta");
  // Y una banda que no ABRE un renglón no aspira a sus vecinas, ni hacia abajo ni hacia arriba.
  assert.equal(perfil.reunirPartidas(bandas, 0, cols), null, "el encabezado de columnas no reúne nada");
  assert.equal(perfil.reunirPartidas(bandas, 11, cols), null, "la cola de una descripción tampoco");
});

test("§ALTO-4 — el borde lo pone el DOCUMENTO: la absorción PARA donde empieza la fila siguiente", () => {
  // Sin este borde, un renglón incompleto se llevaría las piezas del movimiento de abajo — y un
  // renglón perdido se convertiría en DOS renglones falsos, que es mucho peor.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0]) && t.some((x) => formaToken(x) === "IMPORTE");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  const filas = [
    [{ x: 48, y: 100, x2: 110, texto: "09-FEB-2026" }, { x: 175, y: 100, x2: 220, texto: "TRASPASO" }],
    [{ x: 48, y: 116, x2: 110, texto: "14-FEB-2026" }, { x: 175, y: 116, x2: 220, texto: "DEPÓSITO" },
     { x: 385, y: 116, x2: 430, texto: "900.00" }],
  ];
  const bloqueado = reunirFilaPartida(filas, 0, { esMovimiento, abreMovimiento });
  assert.equal(bloqueado.ok, false, "el importe de la fila siguiente NO completa a la de arriba");
  // Y NO se calla: esta banda abre un movimiento y no entró, así que el instrumento lo NOMBRA.
  // `null` queda para las bandas que no tienen nada que ver con esto.
  assert.equal(bloqueado.motivo, "no-se-completo");
  // Control: la MISMA banda incompleta sí se completa con una pieza que no abre un renglón.
  const conPieza = [filas[0], [{ x: 385, y: 108, x2: 430, texto: "900.00" }], filas[1]];
  const r = reunirFilaPartida(conPieza, 0, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.piezas, 1, "se absorbió UNA banda, y se paró ahí");
  assert.equal(r.hacia, "abajo");
  assert.deepEqual(r.palabras.map((w) => w.texto), ["09-FEB-2026", "TRASPASO", "900.00"]);
});

test("§ALTO-5 — una COLUMNA DISPUTADA niega la reunión con MOTIVO: acá no se elige un importe", () => {
  // `importesPorColumna` se queda con el PRIMERO de cada columna, así que una reunión que junta
  // dos saldos elegiría uno EN SILENCIO. Se niega, se cuenta y el CLI lo dice.
  const perfil = debito();
  const pgs = pagsAlto();
  const cols = perfil.calibrar(pgs);
  assert.equal(cols.ok, true);
  const bandas = agruparFilas(pgs[1].palabras);
  // La banda 3b (importes) ya trae un saldo; se le mete OTRO saldo en la cola de la descripción.
  const sabotaje = bandas.map((f, i) => (i === 5 ? [...f, { x: 529.6, y: 128, x2: 580, texto: "99,999.99" }] : f));
  const r = perfil.reunirPartidas(sabotaje, 3, cols);
  // El renglón se completa con la banda 3b (una sola pieza), así que el saldo de más no lo
  // alcanza: ése es el orden correcto. Lo que mide el veto es el caso en que SÍ llega.
  assert.equal(r.ok, true, "con la pieza buena primero, el saldo ajeno queda fuera del renglón");
  assert.deepEqual(columnasDisputadas(r.palabras, cols), [], "y el renglón reunido no disputa nada");
  // Ahora el caso que el veto existe para negar: el saldo ajeno viaja EN la pieza que completa.
  const disputa = bandas.map((f, i) => (i === 4 ? [...f, { x: 505, y: 120, x2: 555, texto: "99,999.99" }] : f));
  const v = perfil.reunirPartidas(disputa, 3, cols);
  assert.equal(v.ok, false);
  assert.equal(v.motivo, "columna-disputada:saldo");
  // Y el extractor lo CUENTA en vez de callarlo (no puede ir a `omitidas`: no es candidata, y
  // meterla ahí rompería el invariante de conteo).
  const pgsDisputa = [pgs[0], { ...pgs[1], palabras: [...pgs[1].palabras, { x: 505, y: 120, x2: 555, texto: "99,999.99" }] }];
  const ex = extraerMovimientos(pgsDisputa, { periodo: "2026-02", perfil });
  assert.equal(ex.meta.filas_partidas_sin_reunir, 1);
  assert.deepEqual(ex.meta.motivos_de_fila_partida, { "columna-disputada:saldo": 1 });
  assert.equal(ex.meta.conteo_consistente, true, "el invariante de fontanería sigue cerrando");
});

test("§ALTO-6 — LISTA CERRADA: `reunirPartidas` lo declaran `santander-débito` y `santander-crédito`, y NADIE más", () => {
  // Hermano de los tests que fijan `dpiOcr`/`lecturaOcr`/`sinTrazosOcr`/`rayasDeTabla`. Que otro
  // emisor comparta la causa es una MEDICIÓN, no una analogía: débito entró con su corpus (recibo
  // 0214) y crédito con el suyo (§B11-PARTIDA, recibo 0234), cada uno con SU regla — la de crédito
  // no hereda la de débito, porque barrer hacia abajo pega acá el importe de la fila vecina.
  const con = Object.keys(PERFILES).filter((k) => typeof PERFILES[k].reunirPartidas === "function");
  assert.deepEqual(con, ["santander-débito", "santander-crédito"]);
});

test("§ALTO-7 — SINTAXIS: la reparación no afloja ningún juez, y el CLI DICE cuántos renglones reunió", () => {
  // Por sintaxis porque son propiedades del ARCHIVO, no de una corrida (el mismo control de §SD-23).
  const src = readFileSync(new URL("./pdf-estado.mjs", import.meta.url), "utf8");
  const fn = src.slice(src.indexOf("export function reunirFilaPartida"), src.indexOf("export function columnasDisputadas"));
  assert.ok(fn.length > 500, "el corte encontró la función (si no, lo de abajo no mide nada)");
  const codigo = fn.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/tolerancia|TOL_|dpi|psm/.test(codigo), "no negocia ninguna tolerancia ni toca la lectura");
  // El guard que sostiene la no-regresión tiene que estar, y estar ANTES de cualquier absorción.
  assert.ok(codigo.indexOf("if (esMovimiento(tokensAncla)) return null;") > 0,
    "lo que ya se captura no pasa por acá");
  assert.ok(codigo.indexOf("if (esMovimiento(tokensAncla)) return null;") < codigo.indexOf("for ("),
    "…y el guard corre antes del bucle que absorbe");
  // UNA SOLA DEFINICIÓN de ese guard: el extractor NO lo repite. Dos copias dejan la pregunta de
  // cuál carga el peso, y la que se quede atrás es la que un día reescribe una fila buena.
  const llamada = src.slice(src.indexOf("if (reunirPartidas) {"), src.indexOf("if (fueraDeAlcance(pg.numero, idx))"));
  assert.ok(llamada.length > 200, "el corte encontró el sitio de la llamada");
  assert.ok(!/!perfil\.esMovimiento\(tokens\)/.test(llamada.replace(/\/\/.*$/gm, "")),
    "el extractor no escribe su propia copia del guard");
  // EL ORDEN DE LOS DOS PASES, por sintaxis: abajo PRIMERO. Invertirlo le daría al pase no medido
  // la prioridad sobre el medido, y eso no se ve en ninguna fixture donde sólo haya una dirección.
  assert.match(codigo, /return barrer\(1\) \?\? barrer\(-1\) \?\?/,
    "el pase de ABAJO corre primero y el de ARRIBA ocupa el hueco que deja");
  // Y UN RENGLÓN QUE ABRE Y NO ENTRA NO SE CALLA: la rama del final lo nombra.
  assert.match(codigo, /\{ ok: false, motivo: "no-se-completo" \}/,
    "un renglón que abre un movimiento y no se completa se NOMBRA, no se devuelve null");
  // EL INSTRUMENTO: la dirección viaja. Sin ella, cero reuniones no distingue "no hay filas
  // partidas" de "las hay y el barrido mira al lado equivocado" (recibo 0214 §red, 2ª medición).
  assert.match(src, /meta\.reunidas_hacia = \{ abajo: 0, arriba: 0 \}/, "la dirección se cuenta");
  assert.match(src, /hacia: paso > 0 \? "abajo" : "arriba"/, "…y la reunión la declara");
  // Y el CLI lo ANUNCIA: una lectura distinta que nadie eligió no existe en este repo. El anuncio
  // vive en UNA función y se llama en los DOS caminos — el de éxito y el de RECHAZO, donde más
  // falta hace (un `sin-movimientos-reconocidos` con renglones vetados no dice cuál fue la causa).
  // Se cuentan los llamadores: con uno solo, el camino que queda calla, y el silencio ERA el defecto.
  const cli = readFileSync(new URL("../ingesta-pdf.mjs", import.meta.url), "utf8");
  assert.match(cli, /function anunciarFilasReunidas\(meta\)/, "el anuncio tiene UNA definición");
  assert.match(cli, /meta\.filas_reunidas/, "…que dice cuántos renglones se reunieron");
  assert.match(cli, /meta\.filas_partidas_sin_reunir/, "…y cuántos abren un movimiento y no entraron");
  assert.match(cli, /motivos_de_fila_partida/, "…con su motivo, no sólo el conteo");
  assert.match(cli, /meta\.reunidas_hacia/, "…y en qué DIRECCIÓN estaba la pieza que faltaba");
  assert.equal((cli.match(/anunciarFilasReunidas\(r\.meta\)/g) || []).length, 2,
    "se llama en los DOS caminos: el de éxito y el de rechazo");
  // ⚠ LA COMPUERTA DEL ANUNCIO DISTINGUE CERO DE AUSENTE (recibo 0214 §red-2). Con
  // `if (meta?.filas_reunidas)` —falsy para 0 Y para undefined— «no corrió» y «corrió y vio 0»
  // salían idénticos: silencio. Costó una iteración entera sobre un estado real.
  assert.match(cli, /if \(meta\?\.filas_reunidas == null\) return;/,
    "sólo calla cuando el perfil NO declara el hook");
  assert.match(cli, /el mecanismo CORRIÓ y no encontró ninguna/,
    "…y con el hook puesto DICE el cero, en voz alta");
  // El conteo DISTINTO de cero tiene que estar GUARDADO por el conteo, no sólo existir en el
  // archivo: con `if (false)` el renglón sobrevive en el fuente y la rama del cero se imprimiría
  // sobre un mes que SÍ reunió. Mismo control que §SD-23 le hace al anuncio del bloque.
  assert.match(cli, /if \(meta\.filas_reunidas > 0\) \{\s*\n\s*console\.error\(`\s+reunión de filas partidas: \$\{meta\.filas_reunidas\} renglón/,
    "el conteo distinto de cero se imprime, y lo guarda el conteo");
  // Y el filtro de `--inspeccionar` sigue siendo "filas que contienen un importe": es la razón por
  // la que una banda de `fecha + folio` no aparece en su histograma, y el porqué de §ALTO-1b.
  assert.match(cli, /FIRMAS de fila que contienen un importe/,
    "el histograma declara su propio alcance: sólo filas con importe");
});

test("§ALTO-9 — con el hueco tapado, la cadena de saldo deja de acusar al VECINO", () => {
  // El capitán reportó que en el mes real la cadena acusó TRES filas y que él verificó contra el
  // papel que las tres son CORRECTAS. Esto mide por qué: un hueco rompe el paso del saldo corrido
  // (`saldo[i] − saldo[i−1] === monto[i]`) y la cadena culpa al testigo — o sea manda a curar lo
  // que no está roto. MEDIDO sobre esta fixture: sin la reunión acusa `p2:7`, que es el renglón
  // 14-FEB, correcto y vecino del hueco. Con la reunión: CERO acusadas.
  const perfil = debito();
  const pgs = pagsAlto();
  const r = extraerMovimientos(pgs, { periodo: "2026-02", perfil });
  const tot = extraerTotales(pgs, perfil);
  const ac = acusarPorCadena(r.filas, { totales: tot, convencion: perfil.convencionSaldo });
  assert.deepEqual(ac.acusadas, [], "la cadena del documento cierra en los seis pasos");
  // Y el control que lo vuelve no-vacuo: quitando los renglones reunidos, la cadena acusa — y
  // acusa a una fila que NO es ninguno de ellos, o sea a un renglón CORRECTO.
  const reunidas = ["p2:4", "p2:8", "p2:10", "p2:13"];
  const sinReunidos = r.filas.filter((f) => !reunidas.includes(f.ref));
  const acSin = acusarPorCadena(sinReunidos, { totales: tot, convencion: perfil.convencionSaldo });
  assert.deepEqual(acSin.acusadas.map((a) => a.ref), ["p2:6", "p2:9"],
    "sin los renglones reunidos, la cadena acusa a DOS vecinos correctos");
  // Y éste es el punto, no el número: ninguno de los acusados es un renglón partido. La cadena
  // nombra al testigo, que es por qué el capitán verificó contra el papel que las filas que le
  // acusó el mes real estaban bien.
  for (const a of acSin.acusadas) {
    assert.ok(!reunidas.includes(a.ref), `${a.ref} no es uno de los renglones partidos: es el testigo`);
  }
});

test("§ALTO-8 — el orden del renglón reunido es el de LECTURA (y, x): la descripción no se baraja", () => {
  // Con DOS bandas de texto unidas, ordenar sólo por `x` INTERCALA las palabras de los dos
  // renglones visuales. No es cosmético: esa descripción es la que va al ledger, y es también el
  // `ancla` con la que un perfil con tabla de composición clasificaría la fila.
  const esMovimiento = (t) => t.length >= 3 && !!parseFechaBBVA(t[0])
    && t.some((x) => formaToken(x) === "IMPORTE") && t.slice(1).some((x) => formaToken(x) === "TXT");
  const abreMovimiento = (t) => !!parseFechaBBVA(t[0]);
  // DOS bandas de TEXTO en el RESTO, con sus `x` INTERCALADAS: la segunda palabra del primer
  // renglón cae a la DERECHA de las del segundo. Eso es lo que hace observable la diferencia entre
  // ordenar por `x` y por (y, x) — con un solo renglón de texto las dos órdenes coinciden y el
  // test no mediría nada (le pasó a su primera versión: el sabotaje quedaba verde).
  const filas = [
    [{ x: 48, y: 100, x2: 110, texto: "09-FEB-2026" }],                       // ancla: sólo la fecha
    [{ x: 175, y: 108, x2: 210, texto: "ABONO" }, { x: 215, y: 108, x2: 300, texto: "INTERBANCARIO" }],
    [{ x: 175, y: 116, x2: 195, texto: "REF" }, { x: 200, y: 116, x2: 212, texto: "AB" }],
    [{ x: 385, y: 124, x2: 430, texto: "2,200.00" }],
  ];
  const r = reunirFilaPartida(filas, 0, { esMovimiento, abreMovimiento });
  assert.equal(r.ok, true);
  assert.equal(r.piezas, 3, "hicieron falta las TRES bandas para completar el renglón");
  assert.deepEqual(r.palabras.map((w) => w.texto),
    ["09-FEB-2026", "ABONO", "INTERBANCARIO", "REF", "AB", "2,200.00"],
    "renglón 1 completo y después el 2 — ordenando por `x` saldría ABONO REF AB INTERBANCARIO");
});

// ─── SPEC-F2§H1 — TARJETA HSBC ────────────────────────────────────────────────────────────────
// Fixture `estado-hsbc-sintetico.xhtml`: FORMA medida sobre los 8 estados reales, valores
// INVENTADOS. Reproduce la banda de dos columnas fusionadas, los importes del bloque SIN borde
// derecho común, el marcador de signo compartido, los dos señuelos y el rótulo del cierre
// PARTIDO en dos renglones visuales.
const hsbcPaginas = () => parsePaginas(leer("estado-hsbc-sintetico.xhtml"));

test("§H-1 — el bloque de totales sale entero y `resumen.cargos` son los cinco componentes", () => {
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.verificable, true, `debería formar bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_anterior, 1200000);
  assert.equal(t.saldo_cierre, 1241000);
  // Los CINCO componentes del formato CONDUSEF viajan en `resumen`, que es el bloque que el
  // documento DECLARA — no sumados dentro de `cargos`, que ahora es otra cosa (ver §H-1b).
  assert.deepEqual(t.resumen.cargos, [350000, 120000, 40000, 25000, 6000]);
  assert.equal(t.resumen.cargos.reduce((a, b) => a + b, 0), 541000);
  assert.equal(t.resumen.pagos, 500000);
  assert.equal(t.resumen.anterior, 1200000);
});

test("§H-1b — `cargos`/`pagos` (los operandos del CUADRE) salen del PIE, no del bloque CONDUSEF", () => {
  // La decisión central del lector: el bloque del periodo lleva intereses, IVA, comisiones y el
  // capital a meses, que NO son filas del desglose. Cuadrar contra él mide dos alcances
  // distintos. El pie totaliza LA MISMA TABLA que el lector acaba de leer.
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.cargos, 200000, "TOTAL CARGOS del pie, no los 541,000 del bloque");
  assert.equal(t.pagos, 500000, "TOTAL ABONOS del pie");
  assert.notEqual(t.cargos, t.resumen.cargos.reduce((a, b) => a + b, 0),
    "el fixture reproduce el caso real: pie y bloque miden alcances distintos");
});

test("§H-1c — SIN PIE no hay totales, con el motivo del ALCANCE (no un bloque a medias)", () => {
  // `cargos`/`pagos` son los operandos del cuadre: un bloque sin ellos entregaría una aserción
  // de saldo sobre un detalle que nadie comprobó. Fail-closed, y el motivo dice cuál falta.
  const sinPie = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^TOTAL$/i.test(w.texto)),
  }));
  const t = extraerTotalesHSBC(sinPie);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "desglose-sin-pie");
});

test("§H-2 — el ancla posicional es el MARCADOR DE SIGNO, y se DERIVA del documento", () => {
  const [pg] = hsbcPaginas();
  assert.equal(columnaDeMarcadorHSBC(agruparFilas(pg.palabras)), 177,
    "los `(=)`/`(+)`/`(-)` cierran en la misma x2; es lo único que los renglones comparten");
  // Y NO es el borde derecho del importe: ése varía renglón a renglón (203…290 en el fixture,
  // 203…275 en los estados reales). Por eso el guard de santander-débito NO se copió.
  const xs = agruparFilas(pg.palabras)
    .flatMap((f) => f.filter((w) => formaToken(w.texto) === "IMPORTE").map((w) => w.x2));
  assert.ok(new Set(xs).size > 1, "los importes del bloque no comparten borde derecho");
});

test("§H-3 — SIN columna de marcador NO hay bloque: fail-closed (no se arma con lo que haya)", () => {
  // Se le quitan los marcadores: las ocho etiquetas siguen ahí, con sus importes.
  const sinMarcador = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"),
  }));
  const t = extraerTotalesHSBC(sinMarcador);
  assert.equal(t.verificable, false, "sin el ancla no se devuelve una cuádrupla armada a pedazos");
  assert.equal(t.motivo, "bloque-de-totales-no-formado");
});

test("§H-4 — el SEÑUELO `monto de comisiones totales` no contamina el componente", () => {
  // El señuelo vive en la columna DERECHA de la misma fila visual y contiene a la etiqueta buena
  // como prefijo; su importe (7,777.00) es el que se leería si el ancla no sostuviera. Quien lo
  // bloquea NO es un veto de prefijo —medido: con y sin veto el resultado es idéntico en los 8
  // estados, por eso se podó— sino el ANCLA DEL MARCADOR: el importe del señuelo está precedido
  // por un token lejísimos de x2=177. El sabotaje que lo prueba es §H-3 (soltar el ancla).
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.verificable, true);
  assert.equal(t.resumen.cargos.reduce((a, b) => a + b, 0) - (350000 + 120000 + 40000 + 6000), 25000,
    "el componente es el de la izquierda");
  // y el señuelo está DE VERDAD en el fixture (si no, este test no probaría nada)
  const texto = hsbcPaginas()[0].palabras.map((w) => w.texto).join(" ");
  assert.match(texto, /Monto de comisiones totales/);
});

test("§H-5 — el CIERRE es `pago para no generar intereses`, con el rótulo PARTIDO en dos renglones", () => {
  // Medido: el rótulo se corta y `agruparFilas` no lo reúne, así que el ancla NO puede exigir
  // la palabra `intereses`. Y NO es `saldo deudor total`: el fixture trae uno (13,610.00) que
  // suma además el capital a meses, como en el documento real.
  const t = extraerTotalesHSBC(hsbcPaginas());
  assert.equal(t.saldo_cierre, 1241000);
  assert.notEqual(t.saldo_cierre, 1361000, "el `saldo deudor total` NO es el cierre del flujo");
});

test("§H-6 — LA ECUACIÓN DEL BLOQUE es el guard, y los DOS daños se rechazan por su nombre", () => {
  // Es lo único que autoriza a sumar los cinco componentes declarados. Dos daños distintos:
  const cambiar = (de, a) => hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === de ? { ...w, texto: a } : w)),
  }));

  // (a) el importe queda ILEGIBLE (daño de OCR típico: ceros leídos como letras) ⇒ el bloque
  //     no se forma. Lo que NO puede pasar es sumar los otros cuatro y seguir.
  const ilegible = extraerTotalesHSBC(cambiar("400.00", "4OO.OO"));
  assert.equal(ilegible.verificable, false, "un cargo menor NO se acepta en silencio");
  assert.equal(ilegible.motivo, "bloque-de-totales-no-formado");

  // (b) el importe se LEE pero es OTRO (un dígito mal leído que sigue pareciendo un monto):
  //     acá es la ecuación —y sólo ella— la que lo caza. Es el riesgo central del carril OCR.
  const cuadraNo = extraerTotalesHSBC(cambiar("400.00", "450.00"));
  assert.equal(cuadraNo.verificable, false, "un dígito mal leído NO entra presentado como cierto");
  assert.equal(cuadraNo.motivo, "bloque-de-totales-no-cuadra");
});

// Fixture `estado-hsbc-cierre-partido.xhtml`: el MISMO documento que `estado-hsbc-sintetico`
// salvo por el cierre — acá el rótulo `pago para no generar` queda SOLO en una banda y el `=` +
// importe en la banda de ABAJO (deriva 8 pt > tol 3.0), la forma medida a 450 dpi en 2026-01.
const hsbcCierrePartido = () => parsePaginas(leer("estado-hsbc-cierre-partido.xhtml"));

test("§H-C4 — el rótulo de cierre PARTIDO (rótulo arriba, `=`+importe abajo) se lee como uno", () => {
  const t = extraerTotalesHSBC(hsbcCierrePartido());
  assert.equal(t.verificable, true, `debería armar el bloque; motivo=${t.motivo}`);
  assert.equal(t.saldo_cierre, 1241000, "el importe se leyó de la banda de ABAJO del rótulo");
  // Y el documento ENTERO sigue cuadrando: la unión no cambia el detalle ni el pie.
  const pgs = hsbcCierrePartido();
  const totales = extraerTotales(pgs, PERFILES.hsbc);
  assert.equal(totales.verificable, true);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.hsbc });
  assert.equal(r.ok, true);
  assert.equal(verificarContraTotales(r.filas, totales).ok, true, "la Σ de lo leído cuadra contra el pie");
});

test("§H-C4b — la banda de abajo CON TEXTO no se une (es otro renglón, no el cierre)", () => {
  // Se le agrega una palabra de texto a la banda del `=`+importe: deja de ser «sólo marcador +
  // importe» y el cierre NO se arma. Una descripción envuelta al cierre no puede convertirse
  // en su importe.
  const conTexto = hsbcCierrePartido().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === "=" ? { ...w, texto: "= intereses" } : w)),
  }));
  const t = extraerTotalesHSBC(conTexto);
  assert.equal(t.verificable, false, "el texto de abajo impide leer el cierre a medias");
  assert.equal(t.motivo, "bloque-de-totales-no-formado");
});

test("§H-C4c — la ECUACIÓN sigue siendo el guard: un cierre unido pero mal leído NO entra", () => {
  // El `=`+importe de abajo se une, pero el importe es OTRO (dígito mal leído que sigue
  // pareciendo un monto). La unión NO afloja la ecuación: quien lo caza es ella, no el lector.
  const mal = hsbcCierrePartido().map((p) => ({
    ...p, palabras: p.palabras.map((w) => (w.texto === "$12,410.00" ? { ...w, texto: "$12,400.00" } : w)),
  }));
  const t = extraerTotalesHSBC(mal);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-cuadra");
});

test("§H-7 — falta una etiqueta ⇒ `totales-incompletos`, y DICE cuál (no es lo mismo que no formar)", () => {
  const sinIva = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => w.texto !== "IVA"),
  }));
  const t = extraerTotalesHSBC(sinIva);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes, ["iva"], "daño de lectura y guard-haciendo-su-trabajo son cosas opuestas");
});

test("§H-8 — el CUADRE corre por el perfil y el descuadre MUERDE (signo invertido)", () => {
  const pgs = hsbcPaginas();
  const totales = extraerTotales(pgs, PERFILES.hsbc);
  assert.equal(totales.verificable, true, "el dispatch de formaTotales llega a hsbc");
  // declarado = −cargos + pagos = −200,000 + 500,000 (los del PIE, ver §H-1b)
  const declarado = -totales.cargos + totales.pagos;
  assert.equal(verificarContraTotales([{ monto_centavos: declarado }], totales).ok, true);
  assert.equal(verificarContraTotales([{ monto_centavos: -declarado }], totales).ok, false,
    "con el signo al revés el cuadre tiene que ponerse rojo");
});

test("§H-9 — el lector de filas YA está cableado y el documento entero CUADRA EXACTO", () => {
  // Éste es el bloqueo que este lector cierra. Hasta acá el perfil declaraba su bloque de
  // totales y NO una silueta de fila, y `extraerMovimientos` rechazaba
  // `perfil-sin-lector-de-movimientos` — el rechazo era CORRECTO: lo que faltaba era la LECTURA
  // del desglose, y las dos mitades que faltaban resultaron ser geometría (la capa de trazos
  // pintada encima del importe, y la ventana de columna buscando del lado equivocado).
  assert.equal(typeof PERFILES.hsbc.esMovimiento, "function");
  const pgs = hsbcPaginas();
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: PERFILES.hsbc });
  assert.equal(r.ok, true, `debería extraer; errores=${JSON.stringify(r.errores)}`);
  assert.equal(r.filas.length, 3, "dos cargos y un abono; las cuatro filas GUARD quedan fuera");
  assert.equal(r.meta.conteo_consistente, true);
  const ver = verificarContraTotales(r.filas, extraerTotales(pgs, PERFILES.hsbc));
  assert.equal(ver.ok, true, "la Σ de lo leído da EXACTO contra el pie que el documento imprime");
  assert.equal(ver.delta_centavos, 0, "exacto quiere decir CERO, no dentro de tolerancia");
});

test("§H-9a — el ancla de pago admite `supago` sin abrir `pago` suelto", () => {
  const reglas = PERFILES.hsbc.composicionMovimientos;
  assert.equal(clasificar("supago gracias", reglas).clase, "pago/credito");
  for (const cargo of ["compra por pago diferido", "mercadopago sintetico", "pago de anualidad"]) {
    assert.equal(clasificar(cargo, reglas).clase, "transaccion-comun", cargo);
  }
});

test("§H-9b — las CUATRO filas GUARD quedan fuera, cada una por su propio motivo", () => {
  // Los cuatro bordes del lector, en un solo documento. Ninguna de las cuatro desaparece en
  // silencio: o no es candidata (la silueta la corta) o se OMITE con su motivo.
  const r = extraerMovimientos(hsbcPaginas(), { periodo: "2026-01", perfil: PERFILES.hsbc });
  const motivos = Object.fromEntries(r.omitidas.map((o) => [o.motivo, o.fila]));
  assert.ok(motivos["antes-del-detalle-cuadrable"], "la fila de ARRIBA del encabezado");
  assert.ok(motivos["fuera-del-detalle-cuadrable"], "la fila de DEBAJO del pie");
  assert.ok(motivos["importe-no-parseable"], "la fila cuyo único importe cae en la columna de DESCRIPCIÓN");
  // La de la tabla A MESES ni llega a candidata: la corta la silueta por su conteo de importes.
  assert.equal(r.meta.candidatas, 6, "3 filas + 3 omitidas; la de a meses no es candidata");
});

test("§H-9c — el guard `perfil-sin-lector-de-movimientos` sigue vivo, con testigo SINTÉTICO", () => {
  // Ya NO queda un perfil REAL sin silueta de fila — que es la buena noticia de esta tanda—,
  // así que el testigo pasa a ser uno inventado. Un guard sin testigo es un guard que nadie
  // vuelve a poner rojo, y éste sigue siendo el que impide que un emisor sin calibrar capture
  // CERO filas con exit 0.
  const sinLector = { id: "sintetico", signo: -1, convencionSaldo: "deuda", minTokens: 3 };
  const r = extraerMovimientos(hsbcPaginas(), { periodo: "2026-01", perfil: sinLector });
  assert.equal(r.ok, false);
  assert.match(r.errores[0], /perfil-sin-lector-de-movimientos/);
  assert.equal(r.filas.length, 0, "cero filas: no ingiere fragmentos y reporta éxito");
});

test("§H-10 — la silueta calibrada separa el desglose de la TABLA DE COMPRAS A MESES", () => {
  // Las dos abren con `DD-MMM-YYYY`; lo que las separa es el conteo de importes (medido: el
  // desglose trae 1, la tabla de meses 3 o 5). Sin esto, la tabla de meses entraría en la suma.
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "07-ENE-2026", "COMERCIO", "1,234.56"]), true);
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "COMERCIO", "1,234.56", "999.00", "111.00"]), false,
    "3 importes = tabla de compras a meses, no un movimiento del desglose");
  // sin fecha explícita al frente, NO — y con largo suficiente para que lo rechace la FECHA y
  // no el `minTokens` (que lo tapaba: el sabotaje de quitar la fecha no mordía por eso).
  assert.equal(esMovimientoHSBC(["COMERCIO", "SUCURSAL", "05", "1,234.56"]), false, "sin fecha explícita al frente, no");
  assert.equal(esMovimientoHSBC(["05", "07", "COMERCIO", "1,234.56"]), false, "un DD suelto NO es la fecha de HSBC");
  assert.equal(esMovimientoHSBC(["05-ENE-2026", "07-ENE-2026", "COMERCIO"]), false, "sin importe, no");
});

test("§H-13 — la columna del marcador exige un BLOQUE (≥5 renglones), no una coincidencia suelta", () => {
  // Sin el mínimo, una adyacencia (token, IMPORTE) cualquiera se haría pasar por el ancla del
  // bloque, y el extractor armaría totales sobre una página que no lo trae.
  const fila = (y, xMarcador) => [
    { x: 30, y, x2: 100, texto: "Etiqueta" },
    { x: xMarcador - 4, y, x2: xMarcador, texto: "(+)" },
    { x: xMarcador + 7, y, x2: xMarcador + 40, texto: "1,000.00" },
  ];
  const cuatro = [0, 1, 2, 3].map((i) => fila(100 + i * 12, 177));
  assert.equal(columnaDeMarcadorHSBC(cuatro), null, "cuatro renglones NO son un bloque");
  const cinco = [0, 1, 2, 3, 4].map((i) => fila(100 + i * 12, 177));
  assert.equal(columnaDeMarcadorHSBC(cinco), 177, "cinco sí, y devuelve la columna medida");
});

// ── SPEC-F2§H1 — LAS DOS LECTURAS (recibo 0119) ──────────────────────────────────────────────
test("§H-14 — la banda del bloque se DERIVA del documento (el ancla del marcador), no de una `y`", () => {
  const bandas = bandaDelBloqueHSBC(hsbcPaginas());
  assert.equal(bandas.length, 1, "el bloque forma en UNA página");
  const [b] = bandas;
  // Cubre TODOS los renglones anclados, y sólo ésos: el título de arriba y lo de abajo quedan
  // fuera. Si la banda se pasara, se llevaría movimientos vecinos a leerse con la segmentación
  // equivocada — y si se quedara corta, dejaría en el fondo una copia del renglón del bloque.
  const anclados = agruparFilas(hsbcPaginas()[0].palabras)
    .filter((f) => f.some((w, k) => k > 0 && formaToken(w.texto) === "IMPORTE" && Math.abs(f[k - 1].x2 - 177) <= 6));
  const ys = anclados.flat().map((w) => w.y);
  assert.equal(b.y0, Math.min(...ys) - MARGEN_BANDA_BLOQUE);
  assert.equal(b.y1, Math.max(...ys) + MARGEN_BANDA_BLOQUE);
  // Y la banda es la del ANCLA: mover el marcador mueve la banda. Una `y` fija no se movería.
  const corridas = hsbcPaginas().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandaDelBloqueHSBC(corridas), [{ numero: 1, y0: b.y0 + 100, y1: b.y1 + 100 }]);
});

test("§H-14b — el MARGEN tiene que cubrir la DERIVA medida (4.8 pt), o el renglón entra dos veces", () => {
  // El defecto que esto impide, y por qué el margen no es decoración: el mismo renglón del
  // bloque no cae en la misma `y` en las dos lecturas (medido sobre los 8 estados: hasta
  // 4.8 pt). La banda sale de la lectura de la REGIÓN; si no cubriera esa deriva, la copia que
  // el FONDO tiene del mismo renglón quedaría fuera y sobreviviría a la combinación — dos
  // renglones idénticos, y un importe sumado dos veces.
  const DERIVA_MEDIDA = 4.8;
  assert.ok(MARGEN_BANDA_BLOQUE > DERIVA_MEDIDA,
    `el margen (${MARGEN_BANDA_BLOQUE}) tiene que cubrir la deriva medida (${DERIVA_MEDIDA} pt)`);
  const region = hsbcPaginas();
  const [b] = bandaDelBloqueHSBC(region);
  const ultima = Math.max(...agruparFilas(region[0].palabras)
    .filter((f) => f.some((w, k) => k > 0 && formaToken(w.texto) === "IMPORTE" && Math.abs(f[k - 1].x2 - 177) <= 6))
    .flat().map((w) => w.y));
  // El fondo trae SU copia del último renglón del bloque, derivada lo que se midió.
  const fondo = region.map((p) => ({
    ...p, palabras: [...p.palabras, { x: 150, y: ultima + DERIVA_MEDIDA, x2: 177, texto: "(=)" },
      { x: 190, y: ultima + DERIVA_MEDIDA, x2: 240, texto: "9,999.99" }],
  }));
  const combinadas = combinarPorRegion(fondo, [{ ...b, palabras: region[0].palabras }]);
  assert.equal(combinadas[0].palabras.filter((w) => w.texto === "9,999.99").length, 0,
    "la copia derivada del fondo sobrevivió: el margen no cubre la deriva y el renglón entra dos veces");
});

test("§H-15 — sin columna de marcador NO hay banda: la región no aporta y el fallo es el de siempre", () => {
  // Fail-closed sin motivo nuevo: si la banda no se encuentra, la región no reemplaza nada y
  // quien rechaza es `extraerTotalesHSBC`, por su nombre. Inventar un motivo acá sería nombrar
  // dos veces la misma falla.
  const sinMarcador = hsbcPaginas().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"),
  }));
  assert.deepEqual(bandaDelBloqueHSBC(sinMarcador), []);
  assert.equal(extraerTotalesHSBC(sinMarcador).motivo, "bloque-de-totales-no-formado");
});

test("§H-16 — LA COMBINACIÓN da lo que ninguna lectura da sola", () => {
  // Simula las dos lecturas del mismo raster: el FONDO perdió el bloque (le faltan los
  // marcadores, que es exactamente lo que `--psm 11` le hace en los 8 estados) pero trae una
  // fila del desglose; la REGIÓN lo tiene entero. Ninguna de las dos sirve sola.
  const region = hsbcPaginas();
  const filaDesglose = [
    { x: 60, y: 650, x2: 110, texto: "05-ENE-2026" },
    { x: 115, y: 650, x2: 165, texto: "07-ENE-2026" },
    { x: 170, y: 650, x2: 300, texto: "COMERCIO" },
    { x: 500, y: 650, x2: 545, texto: "1,111.00" },
  ];
  const fondo = region.map((p) => ({
    ...p,
    palabras: [...p.palabras.filter((w) => !/^\(?[=+-]\)?$/.test(w.texto) && w.texto !== "$"), ...filaDesglose],
  }));
  assert.equal(extraerTotalesHSBC(fondo).verificable, false, "el fondo solo NO arma el bloque");
  assert.ok(!agruparFilas(region[0].palabras).some((f) => esMovimientoHSBC(f.map((w) => w.texto), 4)),
    "la región sola NO trae la fila del desglose");

  const bandas = bandaDelBloqueHSBC(region).map((b) => ({ ...b, palabras: region.find((p) => p.numero === b.numero).palabras }));
  const combinadas = combinarPorRegion(fondo, bandas);
  const t = extraerTotalesHSBC(combinadas);
  assert.equal(t.verificable, true, `la combinación tiene que armar el bloque; motivo=${t.motivo}`);
  assert.deepEqual(t.resumen.cargos, [350000, 120000, 40000, 25000, 6000], "y con los MISMOS valores que la región");
  // La fila del desglose (FUERA de la banda) SOBREVIVE: ése es el punto entero. Con una sola
  // lectura hay que elegir cuál de las dos cosas se pierde; acá no se pierde ninguna.
  assert.equal(agruparFilas(combinadas[0].palabras).filter((f) => esMovimientoHSBC(f.map((w) => w.texto), 4)).length, 1);
});

test("§H-17 — el perfil DECLARA sus dos lecturas, y la banda es la función compartida", () => {
  const l = PERFILES.hsbc.lecturaOcr;
  assert.equal(l.fondo.psm, "11", "el fondo lee el DESGLOSE, que es casi toda la página");
  assert.equal(l.regiones.length, 1);
  assert.equal(l.regiones[0].lectura.psm, "6", "la región del bloque pide la segmentación que lo arma");
  // La banda del perfil y la de `extraerTotalesHSBC` salen de la MISMA definición de "dónde
  // está el bloque". Dos definiciones se separan, y la que se quede atrás manda a leer con la
  // configuración equivocada justo la región que se quería salvar.
  //
  // Y NO alcanza con que coincidan sobre el fixture: una banda escrita a mano que acierte
  // estos números pasaría igual, y sería la medición de hoy disfrazada de regla. Se comprueba
  // que RESPONDA AL DOCUMENTO — se corren las páginas y la banda del perfil se corre con ellas.
  assert.deepEqual(l.regiones[0].banda(hsbcPaginas()), bandaDelBloqueHSBC(hsbcPaginas()));
  const corridas = hsbcPaginas().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(l.regiones[0].banda(corridas), bandaDelBloqueHSBC(corridas));
  assert.notDeepEqual(l.regiones[0].banda(corridas), l.regiones[0].banda(hsbcPaginas()),
    "la banda del perfil no se movió con el documento: es una constante, no el ancla");
  // CONTROL: la lista de los que piden DOS lecturas es CERRADA y está acá. Leer dos veces
  // cuesta el doble de tesseract, y un perfil que empezara a hacerlo sin decirlo cambiaría en
  // silencio lo que ya se midió para su emisor. Un perfil nuevo con `lecturaOcr` ⇒ rojo hasta
  // que alguien lo agregue A MANO, que es cuando se le pregunta con qué medición entró.
  const CON_DOS_LECTURAS = ["hsbc", "santander-débito"];
  assert.deepEqual(Object.entries(PERFILES).filter(([, p]) => "lecturaOcr" in p).map(([id]) => id).sort(),
    [...CON_DOS_LECTURAS].sort(), "cambió QUIÉN lee dos veces: agregalo acá con su medición o sacale la declaración");
});

test("§H-11 — el perfil no finge lo que no midió, y `corte: null` es una MEDICIÓN", () => {
  const h = PERFILES.hsbc;
  // `calibrar` SALIÓ de esta lista al nacer el lector: hoy este perfil SÍ calibra por documento
  // (dónde empieza y dónde termina su desglose). Lo demás sigue sin medirse y sigue ausente.
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos"]) {
    assert.equal(campo in h, false, `no se midió ${campo}: ausente, no en cero`);
  }
  assert.equal(typeof h.calibrar, "function", "el desglose se acota por documento, no por constante");
  assert.equal(h.corte, null, "la fila trae la fecha completa: el corte NO participa");
  assert.equal(h.convencionSaldo, "deuda", "es una tarjeta de crédito");
});

test("§H-12 — CONTROL: agregar hsbc no movió a los perfiles ya calibrados", () => {
  const bbva = extraerTotalesBBVA(parsePaginas(leer("estado-bbva-sintetico.xhtml")));
  assert.equal(bbva.verificable, true, "bbva sigue leyendo su bloque");
  const sd = extraerTotalesSantanderDebito(parsePaginas(leer("estado-santander-debito-sintetico.xhtml")));
  assert.equal(sd.verificable, true, "santander-débito sigue leyendo el suyo (importeTrasEtiqueta es compartida)");
  // El dispatch de `extraerTotales` sigue mandando cada perfil a SU camino, y `generico` sigue
  // sin fingir un bloque que no declara.
  assert.equal(PERFILES.amex.formaTotales, "tabla");
  assert.equal(PERFILES.bbva.formaTotales, "bbva");
  assert.equal(PERFILES.hsbc.formaTotales, "hsbc");
  const gen = extraerTotales(parsePaginas(leer("estado-sintetico.xhtml")), PERFILES.generico);
  assert.equal(gen.verificable, false);
  assert.equal(gen.motivo, "perfil-sin-etiquetas-de-totales");
});

// ─── SPEC-F2§H1 — el DESGLOSE de HSBC: alcance y columna (recibo 0130) ───────────────────────
// Fixture `estado-hsbc-desglose-sintetico.xhtml`: geometría MEDIDA sobre los 8 estados reales,
// valores inventados. Calibrado y NO cableado, igual que `esMovimientoHSBC`.
const hsbcDesglose = () => parsePaginas(leer("estado-hsbc-desglose-sintetico.xhtml"));
const filasDe = (paginas) => paginas.flatMap((p) => agruparFilas(p.palabras).map((f, i) => ({ pagina: p.numero, i, f })));

test("§H-18 — el alcance del desglose sale del ENCABEZADO y del PIE que el documento imprime", () => {
  const a = alcanceDelDesgloseHSBC(hsbcDesglose());
  assert.equal(a.ok, true, `debería localizar el desglose; motivo=${a.motivo}`);
  assert.equal(a.encabezados.length, 1);
  assert.equal(a.encabezados[0].xMonto, 544, "el borde DERECHO es la `x` derecha del rótulo MONTO");
  assert.equal(a.pie.cargos.v, 200000);
  assert.equal(a.pie.abonos.v, 500000);
  // Y el PIE NO comparte columna con el detalle: es el error natural de cometer.
  assert.equal(a.pie.cargos.x, 522, "TOTAL CARGOS cierra a 22 pt del rótulo MONTO");
  assert.equal(a.pie.abonos.x, 559, "y TOTAL ABONOS a 15 pt del otro lado");
  assert.ok(Math.abs(a.pie.cargos.x - a.encabezados[0].xMonto) > TOL_COLUMNA_MONTO_HSBC,
    "derivar la columna DEL PIE metería la tabla vecina en la suma de movimientos");
});

test("§H-18b — el borde IZQUIERDO se ancla en la PALABRA `Movimiento`, no en el token vecino", () => {
  // MEDIDO sobre los estados reales: entre `Movimiento` y `Monto` el OCR devuelve un resto de
  // la raya de la celda como token propio (`iv`, x2 = 517). Anclarse en `fila[k-1]` se queda
  // con esa basura y deja fuera TODOS los cargos, que cierran en 519-530. El nombre es la
  // autoridad (misma doctrina que §D1); un token adyacente no es un nombre.
  const a = alcanceDelDesgloseHSBC(hsbcDesglose());
  assert.equal(a.encabezados[0].xIzq, 380, "el final de `Movimiento`, no el del resto de raya (517)");
  // Y el fixture TRAE ese resto de raya — si no, este test no probaría nada.
  const enc = agruparFilas(hsbcDesglose()[0].palabras)[0];
  assert.ok(enc.some((w) => w.texto === "iv" && w.x2 === 517), "el resto de raya está en el fixture");
});

test("§H-19 — la columna de MONTO es ASIMÉTRICA: admite los cargos (izquierda) y el abono (derecha)", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  const dentro = [];
  for (const { pagina, i, f } of filasDe(paginas)) {
    if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const v = montoDelDesgloseHSBC(f, col);
    if (v !== null) dentro.push(v);
  }
  // los dos cargos (x2 = 519 y 523, a la IZQUIERDA del rótulo) + el abono (x2 = 551, a la
  // derecha). NI la fila cuyo importe cae en la columna de descripción (x2 = 350), NI la de a
  // meses (3 importes, la corta la silueta), NI la de después del pie (fuera de alcance).
  assert.deepEqual(dentro.sort((x, y) => x - y), [76544, 123456, 500000]);
  // Y la regla VIEJA —simétrica alrededor del rótulo— se queda sólo con el abono: eso ES el
  // «CERO filas de cargo en la columna de MONTO» de los recibos 0129 y 0132, reproducido acá.
  const simetrica = [];
  for (const { pagina, i, f } of filasDe(paginas)) {
    if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const w = f.find((x) => formaToken(x.texto) === "IMPORTE" && Math.abs(x.x2 - col.xMonto) <= TOL_COLUMNA_MONTO_HSBC);
    if (w) simetrica.push(parseImporteACentavos(w.texto));
  }
  assert.deepEqual(simetrica, [500000], "la ventana simétrica sólo ve el abono: cero cargos");
});

test("§H-20 — el CUADRE del fixture cierra por lado, que es el contrato que esto tiene que sostener", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  let cargos = 0, abonos = 0;
  for (const { pagina, i, f } of filasDe(paginas)) {
    const tk = f.map((w) => w.texto);
    if (!esMovimientoHSBC(tk)) continue;
    const col = esFilaDelDesgloseHSBC(a, pagina, i);
    if (!col.dentro) continue;
    const v = montoDelDesgloseHSBC(f, col);
    if (v === null) continue;
    if (/su pago/.test(tk.join(" ").toLowerCase())) abonos += v; else cargos += v;
  }
  assert.equal(cargos, a.pie.cargos.v, "Σ de los cargos == TOTAL CARGOS");
  assert.equal(abonos, a.pie.abonos.v, "Σ de los abonos == TOTAL ABONOS");
});

test("§H-21 — los DOS bordes son load-bearing, cada uno por su lado y por su propia razón", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  const sumar = (col) => {
    let s = 0;
    for (const { pagina, i, f } of filasDe(paginas)) {
      if (!esMovimientoHSBC(f.map((w) => w.texto))) continue;
      const c = esFilaDelDesgloseHSBC(a, pagina, i);
      if (!c.dentro) continue;
      const v = montoDelDesgloseHSBC(f, { ...c, ...col });
      if (v !== null) s += v;
    }
    return s;
  };
  // Con los bordes que el documento declara, la Σ de los TRES es cargos + abonos.
  assert.equal(sumar({}), 200000 + 500000);
  // (a) EL BORDE IZQUIERDO, corrido hasta la columna de DESCRIPCIÓN: entra un importe que no es
  //     de esta columna. Es el borde que impide que la descripción aporte al cuadre.
  assert.ok(sumar({ xIzq: 300 }) > 200000 + 500000, "sin el borde izquierdo entra un importe ajeno");
  // (b) EL BORDE DERECHO sigue siendo la tolerancia MEDIDA (14 pt sobre el rótulo). Estrecharlo
  //     deja fuera el abono, que cierra a +7: la tolerancia no es decoración de ese lado.
  assert.equal(montoDelDesgloseHSBC(
    agruparFilas(paginas[0].palabras).find((f) => f.some((w) => w.texto === "PAGO")),
    { xMonto: a.encabezados[0].xMonto, xIzq: a.encabezados[0].xIzq }, 5,
  ), null, "con la tolerancia derecha estrechada, el abono se pierde");
  // (c) SIN borde izquierdo declarado no se inventa uno: la fila no entra.
  assert.equal(montoDelDesgloseHSBC(
    agruparFilas(paginas[0].palabras).find((f) => f.some((w) => w.texto === "COMERCIO")),
    { xMonto: 544, xIzq: null },
  ), null, "fail-closed: sin los dos bordes, no hay columna");
});

test("§H-22 — TRES fracasos, TRES motivos: sin encabezado, sin pie, y el pie ILEGIBLE", () => {
  const paginas = hsbcDesglose();
  const sinEnc = paginas.map((p) => ({ ...p, palabras: p.palabras.filter((w) => !/Descripcion/i.test(w.texto)) }));
  assert.deepEqual(alcanceDelDesgloseHSBC(sinEnc), { ok: false, motivo: "desglose-sin-encabezado" });
  const sinPie = paginas.map((p) => ({ ...p, palabras: p.palabras.filter((w) => !/^TOTAL$/i.test(w.texto)) }));
  assert.deepEqual(alcanceDelDesgloseHSBC(sinPie), { ok: false, motivo: "desglose-sin-pie" });
  // El filete de la celda pegado al importe: el juez ESTÁ impreso y no se pudo leer. Es lo que
  // pasa en los 8 estados reales, y NO comparte motivo con "no hay pie" a propósito.
  const danado = alcanceDelDesgloseHSBC(parsePaginas(leer("estado-hsbc-pie-danado.xhtml")));
  assert.deepEqual(danado, { ok: false, motivo: "pie-de-cargos-ilegible" });
});

test("§H-23 — el rótulo del pie de HSBC va SIN `de`, y una fila fuera de alcance NO es del desglose", () => {
  const paginas = hsbcDesglose();
  const a = alcanceDelDesgloseHSBC(paginas);
  // El documento imprime `TOTAL CARGOS`: si el ancla exigiera el `de` (como santander-crédito
  // §B11) no habría pie en ninguno de los 8. Se comprueba que ESTE fixture, que lo imprime sin
  // `de`, forma pie — y que la variante con `de` también entra (el regex cubre las dos).
  assert.equal(a.ok, true);
  const conDe = paginas.map((p) => ({
    ...p,
    palabras: p.palabras.flatMap((w) => (/^CARGOS$/.test(w.texto) || /^ABONOS$/.test(w.texto)
      ? [{ ...w, x: w.x - 12, x2: w.x - 4, texto: "DE" }, w] : [w])),
  }));
  assert.equal(alcanceDelDesgloseHSBC(conDe).ok, true, "la variante con `de` no se rompe");
  // La fila fechada que el fixture pone DESPUÉS del pie queda fuera, con su columna y todo.
  const despues = filasDe(paginas).find(({ f }) => f.some((w) => /DESPUESDELPIE/.test(w.texto)));
  assert.equal(esFilaDelDesgloseHSBC(a, despues.pagina, despues.i).dentro, false);
});

// ─── SPEC-F2§B11 — santander-crédito (Fiesta Rewards · likeu · Unique Rewards) ───────────────
// Fixture SINTÉTICO: cifras y comercios inventados. La ESTRUCTURA que reproduce sí está
// medida contra los 21 estados reales, por el canal leak-safe (formas, coordenadas, conteos).
const credito = () => PERFILES["santander-crédito"];
const pagsCredito = () => parsePaginas(leer("estado-santander-credito-sintetico.xhtml"));

test("§SC-1 — la silueta se ancla a la FECHA explícita: un renglón de LEYENDA con importe NO es un movimiento", () => {
  // MEDIDO sobre los 21: la firma dominante de las filas con importe es `TXT|IMPORTE` en los
  // tres productos — la MISMA que tienen los renglones del resumen y de las leyendas. Un
  // predicado por firma habría capturado el estado entero, incluida su letra chica.
  const p = credito();
  assert.equal(p.esMovimiento(["05-ENE-2026", "06-ENE-2026", "TIENDA", "SINTETICA", "1,000.00"]), true);
  assert.equal(p.esMovimiento(["SALDO", "DEUDOR", "TOTAL", "12,000.00"]), false, "una etiqueta con importe no es un movimiento");
  assert.equal(p.esMovimiento(["EL", "PAGO", "MINIMO", "ES", "EL", "MONTO", "1,234.56"]), false, "ni un renglón de leyenda");
  assert.equal(p.esMovimiento(["05-ENE-2026", "06-ENE-2026", "1,000.00"]), false, "sin descripción no se captura");
  // …y no se rompe si el OCR ensucia la descripción: la fecha es lo que no se mueve.
  const sucia = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.map((w) => (/^TIENDA$/.test(w.texto) ? { ...w, texto: "T1END4" } : w)),
  }));
  assert.equal(extraerMovimientos(sucia, { periodo: "2026-01", perfil: credito() }).filas.length, 4);
});

test("§SC-1b — Vision: el mes con homoglifos se lee sólo en santander-crédito", () => {
  const cirilica = "15-МAR-2026";
  assert.equal(parseFechaBBVA(cirilica), null, "ANTES medido: el parser ASCII rechaza la fecha Vision");
  assert.deepEqual(parseFechaSantanderCredito(cirilica), { dia: 15, mes: 3, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("[15-MAR-2026"), { dia: 15, mes: 3, anio: 2026 });
  assert.deepEqual(parseFechaSantanderCredito("15-A6O-2026"), { dia: 15, mes: 8, anio: 2026 });
  assert.equal(parseFechaSantanderCredito("15-XYZ-2026"), null, "el vocabulario de meses sigue cerrado");
  assert.equal(parseFechaSantanderCredito("15-MAR-2026COLA"), null, "una cola arbitraria no se recorta");

  const fila = [cirilica, "16-MAR-2026", "PAGO", "SINTETICO", "1,000.00"];
  assert.equal(credito().esMovimiento(fila), true, "el perfil medido recupera la fila sintética");
  assert.equal(PERFILES.bbva.esMovimiento(fila), false, "BBVA conserva el parser ASCII");
  assert.equal(PERFILES.hsbc.esMovimiento(fila), false, "HSBC conserva el parser ASCII");
  assert.equal(credito().esMovimiento(["SALDO", "DEUDOR", "TOTAL", "12,000.00"]), false,
    "la ampliación no captura una leyenda con importe");
});

test("§SC-2 — el SIGNO no está en la fila: lo pone la TABLA DE COMPOSICIÓN, con el cargo por default", () => {
  // MEDIDO sobre las 159 filas capturadas de Fiesta: CERO traen un token `+`/`-` y CERO traen
  // el importe con signo pegado. Ni el truco de la COLUMNA (santander-débito) ni el del TOKEN
  // DE SIGNO (bbva) aplican; queda el ancla, como en amex §B3b.
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  assert.equal(r.ok, true);
  assert.deepEqual(r.filas.map((f) => Math.sign(f.monto_centavos)), [-1, -1, -1, 1],
    "los cuatro importes se imprimen POSITIVOS; el ancla es lo único que los separa");
  assert.equal(r.meta.composicion.porClase["pago/credito"].n, 1);
  assert.equal(r.meta.composicion.porClase["pago/credito"].firma, 1);
  assert.equal(r.meta.composicion.porClase["transaccion-comun"].n, 3);
  assert.equal(r.meta.composicion.porClase["transaccion-comun"].firma, -1);
  // SPEC-F2§MANUAL — cada fila dice si su dirección la puso un ANCLA o el default de la tabla.
  // Es la forma que aprende `direccion-mal-leida`; un booleano, nunca la clase ni el texto.
  assert.deepEqual(r.filas.map((f) => f.ancla_de_clase), [false, false, false, true]);
});

test("§MANUAL — sin tabla de composición la fila NO lleva `ancla_de_clase` (débito: la dirección es la COLUMNA)", () => {
  const r = extraerMovimientos(parsePaginas(leer("estado-santander-debito-sintetico.xhtml")), { periodo: "2026-01", perfil: PERFILES["santander-débito"] });
  assert.equal(r.ok, true);
  assert.ok(r.filas.length > 0);
  assert.ok(r.filas.every((f) => !("ancla_de_clase" in f)));
});

test("§SC-3 — totales: el importe se toma A LA DERECHA de su etiqueta (el resumen es de DOS columnas)", () => {
  // `agruparFilas` fusiona las dos columnas por banda: en la MISMA fila visual conviven la
  // etiqueta izquierda con su importe y la derecha con el suyo. "El último de la fila" (camino
  // genérico) y "el primero" (camino bbva) devuelven los dos el importe del vecino.
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, 1000000, "columna izquierda");
  assert.equal(t.saldo_cierre, 1200000, "columna derecha de la MISMA fila");
  assert.equal(t.saldo_a_meses, 250000);
  assert.equal(t.cargos, 380000);
  assert.equal(t.pagos, 400000);
});

test("§SC-4 — el VETO: el renglón de LEYENDA que EXPLICA el saldo deudor no se hace pasar por el saldo", () => {
  // El señuelo vive ARRIBA del bloque bueno y en SU MISMA columna, así que lo único capaz de
  // rechazarlo es el veto. Sin él, la aserción de saldo del mes salía de un texto legal.
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.saldo_cierre, 1200000);
  assert.notEqual(t.saldo_cierre, 9999999, "el importe del renglón de leyenda NO es el cierre");
});

test("§SC-5 — `TOTAL DE CARGOS` y `TOTAL DE ABONOS` tienen que compartir COLUMNA: si no, no hay par", () => {
  // El detalle viene SECCIONADO por plástico y un estado puede traer más de un pie. Un par
  // armado a pedazos no existe en el documento — y ese par es el JUEZ del cuadre.
  const desalineado = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.map((w) => (Math.abs(w.y - 224) < 1 && formaToken(w.texto) === "IMPORTE"
      ? { ...w, x: w.x - 120, x2: w.x2 - 120 } : w)),
  }));
  const t = extraerTotalesSantanderCredito(desalineado);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "bloque-de-totales-no-formado", "las etiquetas están; el PAR no");
});

test("§SC-6 — la sección A MESES viene DESPUÉS del pie y queda FUERA, contada y con motivo", () => {
  // Sus filas tienen la MISMA forma (fecha + importe) y el pie NO las totaliza. Sumarlas no da
  // "un poco de más": rompe el cuadre en la dirección que parece daño de lectura, y manda a
  // curar lo que no está roto. Medido en vivo: doc 1 sumaba 1 fila de más, doc 5 sumaba 3.
  const p = credito();
  const pgs = pagsCredito();
  assert.deepEqual(p.limiteDeDetalle(pgs), { pagina: 2, fila: 11 }, "el límite lo declara el documento: su pie");
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: p });
  assert.equal(r.filas.length, 4, "sólo el detalle que el pie totaliza");
  assert.equal(r.meta.candidatas, 6, "las de a meses SÍ son candidatas: no desaparecen");
  assert.deepEqual(r.omitidas.map((o) => o.motivo), ["fuera-del-detalle-cuadrable", "fuera-del-detalle-cuadrable"]);
  assert.equal(r.meta.conteo_consistente, true, "incluidas + omitidas === candidatas");
});

test("§SC-7 — el CUADRE corre contra el pie del propio estado, y MUERDE", () => {
  const p = credito();
  const pgs = pagsCredito();
  const t = extraerTotalesSantanderCredito(pgs);
  const r = extraerMovimientos(pgs, { periodo: "2026-01", perfil: p });
  const v = verificarContraTotales(r.filas, t);
  assert.equal(v.ok, true, "Σ del detalle == −cargos + abonos, al centavo");
  assert.equal(v.direccion, "cuadra");
  // …y si las filas de a meses entraran (el guard de alcance apagado), el cuadre se rompe.
  const sinLimite = { ...p, limiteDeDetalle: undefined };
  const r2 = extraerMovimientos(pgs, { periodo: "2026-01", perfil: sinLimite });
  assert.equal(r2.filas.length, 6);
  assert.equal(verificarContraTotales(r2.filas, t).ok, false, "el guard de alcance es PORTANTE");
});

test("§SC-8 — sin pie NO hay cuadre: `totales-incompletos` DICE cuál etiqueta falta", () => {
  // Es la forma MEDIDA de los 7 estados de `likeu`: no imprimen (o el OCR no recupera) el pie
  // del detalle. Un motivo que no nombre la etiqueta manda a buscar a ciegas.
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  const t = extraerTotalesSantanderCredito(sinPie);
  assert.equal(t.verificable, false);
  assert.equal(t.motivo, "totales-incompletos");
  assert.deepEqual(t.faltantes.sort(), ["cargos", "pagos"]);
});

test("§SC-9 — el perfil no finge lo que no midió, y una tarjeta sigue sin saldo por movimiento", () => {
  const p = credito();
  for (const campo of ["tasa", "pago", "msi", "limite", "tablaResumen", "tolerancia_centavos", "leerSaldo"]) {
    assert.equal(campo in p, false, `no se declara ${campo}: ausente, no en cero`);
  }
  // `calibrar` SALIÓ de esa lista el 2026-09-16, y con una medición detrás: el encabezado del
  // detalle no se hallaba en 9 de 9 estados de `likeu` y el pie en 8 de 9 (§B11-EST). Lo que el
  // perfil calibra ahora es la ESTRUCTURA de la página, inferida de ella. Y NO es fail-closed
  // como el de `santander-débito` —allá decide el signo— así que un documento del que no se
  // infiere nada sigue entrando exactamente como antes: `ok:true` dice «se miró».
  assert.equal(typeof p.calibrar, "function");
  const vacio = p.calibrar([{ numero: 1, palabras: [] }]);
  assert.equal(vacio.ok, true, "calibrar acá NO puede rechazar un documento");
  assert.equal(vacio.pie, null, "y no finge haber hallado una tabla donde no hay ninguna");
  assert.equal(p.corte, null, "la fecha viene explícita en la fila: el corte no participa");
  assert.equal(p.convencionSaldo, "deuda");
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: p });
  assert.ok(r.filas.every((f) => f.saldo_centavos === null), "ninguna tarjeta imprime saldo por movimiento");
});

test("§SC-10 — UN lector para los TRES productos, y los perfiles viejos no se movieron", () => {
  // Medido: Fiesta, likeu y Unique imprimen el MISMO resumen en las MISMAS columnas y comparten
  // la firma dominante de fila. Tres perfiles habrían sido tres copias del mismo hecho.
  // (La nota del recibo 0113 —"no hay silueta única"— queda ENMENDADA por esta medición.)
  assert.equal(claveDePerfil("santander/Fiesta Rewards"), "santander-crédito");
  assert.equal(claveDePerfil("santander/likeu"), "santander-crédito");
  assert.equal(claveDePerfil("santander/Unique Rewards"), "santander-crédito");
  assert.ok(PERFILES["santander-crédito"], "y esa clave YA tiene lector: deja de caer a generico");
  // control de no-regresión sobre los perfiles que ya existían
  const amex = extraerTotales(parsePaginas(leer("estado-sintetico.xhtml")), PERFILES.generico);
  assert.equal(amex.verificable, false, "generico sigue sin declarar totales");
  const bbva = extraerMovimientos(parsePaginas(leer("estado-bbva-sintetico.xhtml")), { periodo: "2026-08", perfil: PERFILES.bbva });
  // §D1 — bbva SÍ declara alcance desde el cajón aparte, y por eso el control cambió de sentido:
  // lo que se fija ahora es que declararlo NO mueve un estado SIN sección después del pie. Este
  // fixture no la tiene: mismas 3 filas, cajón vacío. (El estado que SÍ la tiene: §D1-CAJON.)
  assert.equal(bbva.filas.length, 3, "un estado sin sección tras el pie no se mueve");
  assert.equal(bbva.fueraDelDetalle.length, 0, "y no captura nada: no hay nada que capturar");
  assert.equal(typeof PERFILES.bbva.limiteDeDetalle, "function");
  assert.equal(typeof PERFILES["santander-débito"].limiteDeDetalle, "function",
    "débito también declara dónde termina SU tabla");
  assert.equal(typeof PERFILES.generico.limiteDeDetalle, "undefined", "el hook sigue siendo opt-in");
});

// ── SPEC-F2§H1 — LA BANDA DE santander-crédito: calibrada, NO cableada (recibo 0120) ─────────
test("§SC-11 — la banda cubre los DOS bloques y se DERIVA de ellos, no de una `y`", () => {
  // Son dos y hacen falta los dos: el RESUMEN alimenta la aserción de saldo y el PIE alimenta
  // el cuadre. Una banda que cubriera uno solo dejaría al documento sin uno de sus dos jueces.
  const bandas = bandasDeTotalesSantanderCredito(pagsCredito());
  assert.equal(bandas.length, 2, "el resumen y el pie, cada uno con la suya");
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.verificable, true, "el fixture forma los dos bloques (si no, esto no prueba nada)");
  // MEDIDO sobre los 17 estados: el resumen cae en una página y el pie en otra. Que estén en
  // páginas distintas es lo que hace imposible que se solapen — no una suerte que se asume.
  assert.equal(new Set(bandas.map((b) => b.numero)).size, 2, "cada bloque en SU página");
  // Y son las bandas de los BLOQUES: mover el documento las mueve. Una `y` fija no se movería.
  const corridas = pagsCredito().map((p) => ({ ...p, palabras: p.palabras.map((w) => ({ ...w, y: w.y + 100 })) }));
  assert.deepEqual(bandasDeTotalesSantanderCredito(corridas),
    bandas.map((b) => ({ numero: b.numero, y0: b.y0 + 100, y1: b.y1 + 100 })));
});

test("§SC-12 — sin los DOS bloques NO hay banda: falta uno y no se devuelve el otro", () => {
  // Fail-closed: media banda leería media página con la otra configuración y dejaría el
  // resultado a medio camino entre las dos lecturas, que es justo lo que no se puede diagnosticar.
  const sinPie = pagsCredito().map((p) => ({
    ...p, palabras: p.palabras.filter((w) => w.texto !== "CARGOS" && w.texto !== "ABONOS"),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).verificable, false);
  assert.deepEqual(bandasDeTotalesSantanderCredito(sinPie), []);
});

test("§SC-13 — CALIBRADA PERO NO CABLEADA: el perfil de crédito NO declara `lecturaOcr`", () => {
  // La medición sobre los 17 estados reales (recibo 0120): la región da EXACTAMENTE lo mismo
  // que la lectura sola, CERO de los 17 cuadran en ninguna configuración, y las que forman más
  // bloque lo hacen metiendo documentos como `descuadre-explicable`. Cablearla sería cambiar
  // rechazos nombrados por ingestas tranquilizadoras sobre una lectura a medias.
  assert.equal("lecturaOcr" in credito(), false,
    "el desbloqueante de esta tarjeta es el DETALLE, no el bloque: no lee dos veces hasta que cuadre");
  // Pero la banda existe y responde al documento, para que el día que el detalle esté a la
  // altura cablearla sea una línea y no una recalibración (mismo criterio que `esMovimientoHSBC`).
  assert.equal(typeof bandasDeTotalesSantanderCredito, "function");
  assert.ok(bandasDeTotalesSantanderCredito(pagsCredito()).length > 0);
});

// El pie SIN el `DE`: la forma MEDIDA de los estados reales que imprimen `TOTAL CARGOS`. Se
// construye quitándole al fixture esa palabra — una sola fuente de verdad para la maqueta, y el
// sabotaje queda a la vista en el test que lo usa.
const pagsCreditoPieSinDE = () => pagsCredito().map((pg) => ({
  ...pg,
  palabras: pg.palabras.filter((w) => !(w.texto === "DE" && (Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1))),
}));

test("§SC-14 — el pie que dice `TOTAL CARGOS` se LEE, y su ancla sale de la MISMA lista que el alcance", () => {
  // MEDIDO sobre los estados reales del capitán (recibo 0207, los 21 por el canal leak-safe): TRES
  // documentos imprimen `TOTAL CARGOS` / `TOTAL ABONOS`, sin el `DE`, y cada uno imprime
  // EXACTAMENTE UN renglón de cada uno (`renglonesDePie` ⇒ 2). El alcance reconocía esa redacción
  // desde el recibo 0131 —corta bien el detalle— y el LOCALIZADOR no, porque tenía su ancla
  // escrita a mano: el pie se ENCONTRABA y no se LEÍA, y el estado salía rechazado.
  //
  // El ensanche estuvo MEDIDO Y RECHAZADO por el recibo 0120 con UN motivo: metería 10 estados
  // TIPIFICADOS. Esa premisa la vació el recibo 0146 (`operandos_de_dos_bloques` ⇒ §B10 no
  // tipifica este perfil), y el capitán pidió el ensanche el 2026-09-24. Lo que queda es el
  // CUADRE, y ése no se tocó — su mitad está en §SC-15.
  const t = extraerTotalesSantanderCredito(pagsCreditoPieSinDE());
  assert.equal(t.verificable, true, "el documento imprimió su pie: ahora se puede leer");
  assert.equal(asercionSeriaPosible(t).posible, true, "y produce aserción de saldo");
  assert.equal(t.operandos_de_dos_bloques, true, "sigue declarando que junta dos bloques");
  // …y lee lo MISMO que la redacción estricta: ensanchar el ancla no cambia qué renglón se lee.
  const estricto = extraerTotalesSantanderCredito(pagsCredito());
  assert.deepEqual(t, estricto, "mismo documento, misma lectura: la palabra `DE` no era un dato");
  // UNA sola definición de las redacciones: el localizador DERIVA su ancla de `REDACCIONES_DE_PIE`.
  // Se mide en el FUENTE (la lección de 0191: dos literales idénticos son `===`, así que comparar
  // valores no mide una sola definición). El ancla vieja `/^total de cargos/` estaba escrita en el
  // localizador Y la lista la tenía: ése era el hueco.
  const fuente = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "pdf-estado.mjs"), "utf8")
    .split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  assert.equal((fuente.match(/\/\^total de cargos/g) || []).length, 1,
    "la redacción se escribe UNA vez, en `REDACCIONES_DE_PIE`; el localizador la deriva");
  assert.equal(REDACCIONES_DE_PIE.filter((v) => v.campo === "cargos" && v.leElLocalizador).length, 2,
    "las DOS redacciones de `cargos` son ancla hoy; si alguien agrega una, se agrega ahí y nada más");
});

test("§SC-15 — EL CUADRE SIGUE SIENDO EL JUEZ: pie que se forma y NO cuadra no entra, y no se tipifica", () => {
  // La mitad obligatoria del ensanche. Leer el pie donde antes no se leía sólo puede ser correcto
  // si lo que decide sigue siendo el cuadre: acá el pie se lee PERFECTO (las dos etiquetas, sus
  // dos importes, misma columna y misma página) y la Σ del detalle no da contra lo declarado.
  const noCuadra = parsePaginas(leer("estado-santander-credito-pie-sin-de-no-cuadra.xhtml"));
  const t = extraerTotalesSantanderCredito(noCuadra);
  assert.equal(t.verificable, true, "el pie se forma (si no, este test no prueba nada)");
  const r = extraerMovimientos(noCuadra, { periodo: "2026-01", perfil: credito() });
  const ver = verificarContraTotales(r.filas, t, credito().tolerancia_centavos ?? 0);
  assert.equal(ver.ok, false, "y NO cuadra: el juez lo ve");
  // …y no hay puerta de escape: sin identidad §B10 no puede tipificarlo (recibo 0146).
  const ident = identidadInterna(t, { convencion: credito().convencionSaldo });
  assert.equal(ident.verde, false);
  assert.equal(ident.motivo, "operandos-de-dos-bloques");
  const vd = veredictoIngesta({
    totales: t, verif: { ...ver, verificable: true },
    convencion: credito().convencionSaldo, perfil: "santander-crédito",
  });
  assert.equal(vd.veredicto, "bloquea", "o cuadra EXACTO, o no entra: `descuadre-explicable` está cerrado acá");
  assert.equal(vd.motivo, "operandos-de-dos-bloques", "y lo bloquea la guarda 1, sin tipificar nada");
  // Y el hermano que SÍ cuadra entra, para que esto no sea un "nada entra nunca".
  const cuadra = parsePaginas(leer("estado-santander-credito-pie-sin-de.xhtml"));
  const tc = extraerTotalesSantanderCredito(cuadra);
  const rc = extraerMovimientos(cuadra, { periodo: "2026-01", perfil: credito() });
  assert.equal(verificarContraTotales(rc.filas, tc, 0).ok, true, "el gemelo que cuadra sí pasa el juez");
});

test("§SC-15b — `pie-con-redaccion-no-reconocida` es INALCANZABLE hoy, y se declara", () => {
  // Con las cuatro redacciones como ancla, `redaccionesDePieNoReconocidas` no tiene nada que
  // reportar y ese motivo no lo puede emitir ningún documento. Se conserva —con su glosa— porque
  // es la puerta de la PRÓXIMA variante: se agrega con `leElLocalizador: false` y vuelve a hablar.
  // Inalcanzable-hoy declarado y MEDIDO, como `se_abre` en 0170 y `no-confiable` en 0177.
  assert.equal(REDACCIONES_DE_PIE.filter((v) => !v.leElLocalizador).length, 0,
    "ni una redacción fuera del ancla: por eso el diagnóstico calla");
  assert.deepEqual(redaccionesDePieNoReconocidas(pagsCreditoPieSinDE()), []);
  assert.deepEqual(redaccionesDePieNoReconocidas(pagsCredito()), []);
  assert.ok(glosaDeMotivo("pie-con-redaccion-no-reconocida"),
    "la glosa se queda: el día que el flag vuelva a `false`, el motivo ya tiene palabras");
});

test("§SC-16 — la redacción ESTRICTA no se movió, y una sin pie sigue diciendo `totales-incompletos`", () => {
  // Los dos lados del guard: el documento que dice `TOTAL DE CARGOS` sigue formando su bloque, y
  // el que no imprime pie ALGUNO conserva su motivo de siempre. Un diagnóstico nuevo que se coma
  // a los dos viejos taparía justo lo que vinieron a distinguir.
  assert.equal(extraerTotalesSantanderCredito(pagsCredito()).verificable, true);
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).motivo, "totales-incompletos");
  assert.deepEqual(redaccionesDePieNoReconocidas(sinPie), [],
    "sin renglón no hay redacción que reportar: `ciego` y `vacía` son niveles distintos");
});

test("§SC-17 — el ALCANCE reconoce la redacción variante: un pie sin `DE` no deja la sección A MESES adentro", () => {
  // El defecto medido (recibo 0131): el alcance preguntaba "¿dónde está el pie?" con la
  // definición del LOCALIZADOR, que es estricta. En los estados que dicen `TOTAL CARGOS` el
  // límite salía `null` ⇒ sin límite ⇒ la sección A MESES —que el pie NO totaliza— entraba
  // entera al cuadre, y la sobre-captura se lee después como daño de lectura del DETALLE.
  const sinDE = pagsCreditoPieSinDE();
  const lim = limiteDetalleSantanderCredito(sinDE);
  assert.ok(lim, "el documento imprimió su pie: el alcance tiene que encontrarlo igual");
  // …y el efecto que importa: las filas de A MESES quedan FUERA, contadas y con motivo.
  const r = extraerMovimientos(sinDE, { periodo: "2026-01", perfil: credito() });
  const fuera = r.omitidas.filter((o) => o.motivo === "fuera-del-detalle-cuadrable");
  assert.ok(fuera.length > 0, "la sección A MESES se omite CON MOTIVO, no en silencio");
  // El límite es el MISMO que con la redacción estricta: reconocer las dos no lo adelanta.
  assert.deepEqual(lim, limiteDetalleSantanderCredito(pagsCredito()),
    "las dos redacciones son mutuamente excluyentes por documento: el límite no se mueve");
  // Y el conteo sigue reconciliando: toda candidata cae en incluida u omitida.
  assert.equal(r.meta.conteo_consistente, true);

  // EL ANCLA NOMBRA EL PIE, NO "CUALQUIER TOTAL". Sin esta mitad, ensanchar el alcance a
  // `/^total/` no pone rojo NADA (medido: el sabotaje no mordía) — y un ancla así se lleva por
  // delante el primer renglón que empiece con `TOTAL`, cortando el detalle ANTES de que empiece.
  // Los estados reales medidos hoy no traen ese renglón; el guard expresa la INTENCIÓN, no la
  // suerte de esta tanda.
  const conTotalAjeno = pagsCredito().map((pg) => {
    if (!pg.palabras.some((w) => Math.abs(w.y - 210) < 1)) return pg;
    const y = 198; // por ENCIMA del pie (210) y en su propia fila: |198 − 210| > tol de agruparFilas
    return {
      ...pg,
      palabras: [...pg.palabras,
        { x: 48, y, x2: 76, texto: "TOTAL" },
        { x: 80, y, x2: 108, texto: "DE" },
        { x: 112, y, x2: 150, texto: "PUNTOS" },
      ],
    };
  });
  // Se afirma sobre el CONTENIDO del renglón señalado, no sobre su índice: meter una fila por
  // encima corre los índices de todas las de abajo, y comparar índices mediría eso en vez del ancla.
  const lim2 = limiteDetalleSantanderCredito(conTotalAjeno);
  assert.ok(lim2, "el pie sigue estando");
  const pg2 = conTotalAjeno.find((p) => p.numero === lim2.pagina);
  const textoDelLimite = agruparFilas(pg2.palabras)[lim2.fila].map((w) => w.texto).join(" ").toLowerCase();
  assert.match(textoDelLimite, /^total de (cargos|abonos)/,
    "`TOTAL DE PUNTOS` no es el pie: el alcance no puede cortar el detalle en cualquier renglón que empiece con TOTAL");
});

test("§SC-18 — IMPRESO Y CIEGO NO ES «no entregó totales»: etiqueta del pie + importe ilegible tiene motivo propio", () => {
  // El caso que separa las dos cosas: el documento dice `TOTAL DE CARGOS` —la redacción que el
  // localizador SÍ lee— y su importe no parsea, así que la etiqueta nunca entra en `vistas` y el
  // campo queda faltante. Es el defecto MEDIDO de hsbc (el filete de la celda se pega al importe,
  // recibo 0119 §5).
  //
  // Hasta el recibo 0207 esto salía `totales-incompletos`, cuya glosa AFIRMA que "el documento no
  // entregó los cuatro campos del bloque de totales" — y eso es la distinción `ciego`/`vacía` de
  // `cobertura-declarada.mjs` colapsada: el documento SÍ los entregó, lo que no se pudo es LEER
  // uno. Con el ancla ensanchada el colapso se vuelve más frecuente (ya no hay una redacción sin
  // ancla que lo tape), así que se le da su motivo, hermano exacto de `importe-del-bloque-ilegible`
  // en santander-débito (recibo 0154). NO HABILITA NADA: cambia el motivo, jamás el rechazo.
  const sinImporteEnElPie = pagsCredito().map((pg) => ({
    ...pg,
    palabras: pg.palabras.filter((w) => !((Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1) && w.x > 500)),
  }));
  const t = extraerTotalesSantanderCredito(sinImporteEnElPie);
  assert.equal(t.verificable, false);
  assert.equal(asercionSeriaPosible(t).posible, false, "el gate del CLI sigue cerrado");
  assert.equal(t.motivo, "importe-del-pie-ilegible",
    "la redacción es la que el localizador lee: lo que falló es la LECTURA, no el ancla");
  assert.deepEqual(t.ilegibles, ["cargos", "pagos"], "se NOMBRA de qué campo es el importe que no se leyó");
  assert.notEqual(t.motivo, "pie-con-redaccion-no-reconocida",
    "decir «redacción no reconocida» sobre una que SÍ se reconoce es el pecado que 0131 arregló");
  assert.ok(glosaDeMotivo("importe-del-pie-ilegible"),
    "el motivo tiene glosa: un kebab sin traducción enseña a ignorar la línea");
  assert.deepEqual(redaccionesDePieNoReconocidas(sinImporteEnElPie), []);
  // …y ni un importe viaja: lo que sale son nombres de CAMPO y etiquetas de boilerplate.
  for (const campo of ["cargos", "pagos", "saldo_cierre", "saldo_anterior"]) {
    assert.equal(campo in t, false, `no se filtra ${campo}: el pie no se leyó, sólo se NOMBRÓ`);
  }
  // LA OTRA MITAD: un dígito leído como LETRA (el daño real del OCR) cae en el mismo motivo, y
  // `RE_IMPORTE` no se afloja para recuperarlo — el documento no dice qué dígito era.
  const conLetra = parsePaginas(leer("estado-santander-credito-pie-importe-ilegible.xhtml"));
  const tl = extraerTotalesSantanderCredito(conLetra);
  assert.equal(tl.motivo, "importe-del-pie-ilegible");
  assert.deepEqual(tl.ilegibles, ["cargos"], "sólo el campo dañado: el otro lado del pie se leyó bien");
  // Y el que NO imprime pie alguno conserva su motivo de siempre: son tres niveles, no dos.
  const sinPie = pagsCredito().map((pg) => ({
    ...pg, palabras: pg.palabras.filter((w) => !(Math.abs(w.y - 210) < 1 || Math.abs(w.y - 224) < 1)),
  }));
  assert.equal(extraerTotalesSantanderCredito(sinPie).motivo, "totales-incompletos",
    "sin renglón no hay nada impreso que reportar: `ciego` y `vacía` son niveles distintos");
});

test("§SC-19 — los cuatro operandos del cuadre salen de DOS bloques, y el documento lo DICE", () => {
  // EL DEFECTO, medido sobre material que ya estaba en el árbol: este fixture CUADRA EXACTO
  // contra su propio pie (delta 0¢) y la ecuación de los cuatro campos DEJA RESIDUO, porque
  // `cargos`/`pagos` salen del PIE del detalle y los saldos del RESUMEN del periodo — el
  // `SALDO DEUDOR TOTAL` lleva además intereses, IVA y el saldo a meses entero. Sobre ese
  // residuo la guarda 1 emitía `identidad-interna-rota`: "los totales que el propio documento
  // imprime no cierran entre sí", una AFIRMACIÓN FALSA sobre el banco. Es el defecto de los
  // recibos 0121 y 0130, nunca aplicado a este perfil (0140 lo emitió sobre 3 estados reales).
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(t.operandos_de_dos_bloques, true, "el extractor DECLARA que junta dos bloques");
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  const ver = verificarContraTotales(r.filas, t, 0);
  assert.equal(ver.delta_centavos, 0, "el documento CUADRA EXACTO contra su pie: no hay nada roto que acusar");
  const ident = identidadInterna(t, { convencion: credito().convencionSaldo });
  assert.equal(ident.verde, false, "no se mide ⇒ fail-closed: sin identidad §B10 no tipifica");
  assert.equal(ident.motivo, "operandos-de-dos-bloques");
  assert.notEqual(ident.motivo, "identidad-interna-rota",
    "un mes que cuadra al centavo NO puede salir acusando al banco de imprimir totales inconsistentes");
  assert.ok(glosaDeMotivo("operandos-de-dos-bloques"), "el motivo tiene glosa: un kebab suelto enseña a ignorar la línea");
  // Y NO se le inventa un bloque de flujo: la portada de esta tarjeta imprime SALDOS, no una
  // apertura con sus componentes de cargo y sus pagos. Declarar `resumen` acá sería fabricar
  // una identidad que el documento no imprimió.
  assert.equal("resumen" in t, false);

  // LA DECLARACIÓN ES DEL EMISOR, NO DE LA PAGINACIÓN DE HOY. Lo natural es derivarla de la
  // corrida (`resumen.numero !== pie.numero`) y sobre este documento daría lo mismo, porque acá
  // caen en páginas distintas. Dos bloques pueden compartir página y seguir siendo DOS: si se
  // derivara así, un estado más corto se leería como un bloque solo y volvería el motivo falso.
  // Se prueba METIENDO LOS DOS EN UNA PÁGINA, que es el documento moviéndose bajo la regla.
  const unaSolaPagina = [{
    numero: 1,
    palabras: [
      ...pagsCredito()[0].palabras,
      ...pagsCredito()[1].palabras.map((w) => ({ ...w, y: w.y + 400, y2: (w.y2 ?? w.y) + 400 })),
    ],
  }];
  const t1 = extraerTotalesSantanderCredito(unaSolaPagina);
  assert.equal(t1.verificable, true, "los dos bloques siguen leyéndose");
  assert.equal(t1.operandos_de_dos_bloques, true,
    "comparten página y siguen siendo dos bloques: la declaración no se deriva de dónde cayeron");
});

test("§SC-20 — §B10 NO puede tipificar este perfil, ni cuando los cuatro campos cierran por CASUALIDAD", () => {
  // La consecuencia es BUSCADA (misma forma que 2b/2c/2d, y que §H1 en hsbc): o el mes CUADRA
  // EXACTO, o no entra. Sin este guard, el verde CASUAL de una ecuación que no es identidad
  // abría la puerta de `descuadre-explicable` — la ingesta tranquilizadora que los recibos 0120
  // y 0131 rechazaron con números, entrando por la puerta de atrás.
  const casual = {
    // 1000 − 50 + 150 + 0 = 1100 = cierre: los cuatro cierran, y no porque el documento lo diga.
    saldo_anterior: 100000, pagos: 5000, cargos: 15000, saldo_cierre: 110000, saldo_a_meses: null,
    operandos_de_dos_bloques: true,
  };
  assert.equal(identidadInterna({ ...casual, operandos_de_dos_bloques: undefined },
    { convencion: "deuda" }).verde, true, "CONTROL: sin la declaración, la coincidencia se lee como identidad");
  const v = veredictoIngesta({
    totales: casual,
    verif: { verificable: true, ok: false, direccion: "falta", delta_centavos: -1000 },
    diagnostico: { direccion: "falta", clase: "cargos-falta" },
    convencion: "deuda",
    perfil: "santander-crédito",
  });
  assert.equal(v.veredicto, "bloquea");
  assert.equal(v.motivo, "operandos-de-dos-bloques");
  // …y el mes que CUADRA EXACTO sigue entrando verde liso: la guarda 1 no lo toca (el gate a
  // `ok` de la guarda 2 vive detrás, pero el CLI rechaza por el CUADRE, no por §B10).
  const r = extraerMovimientos(pagsCredito(), { periodo: "2026-01", perfil: credito() });
  const t = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(verificarContraTotales(r.filas, t, 0).ok, true,
    "el camino de entrada de este perfil es el CUADRE, y sigue abierto y sin aflojar");
});

test("§SC-21 — el SIGNO del RESUMEN impreso como token propio (`-$`, `-`) pegado al importe NO se pierde", () => {
  // MEDIDO sobre los estados reales del capitán (2026-10-04, canal leak-safe: formas y signos):
  // cuando el banco imprime un saldo A FAVOR pone un `-` delante del `$`, tesseract lo devuelve
  // como un token propio `-$` pegado a la izquierda del importe (tesseract y Vision, las dos), y
  // `importeTrasEtiqueta` —que salta todo lo que no tiene forma de importe— lo tiraba: la
  // aserción salía POSITIVA, o sea una DEUDA donde el papel dice saldo a favor. El cuadre no lo ve
  // (es del PIE), E1/E2 lo pintaban `rota` sin nombre, y E3 quedaba verde cuando los dos meses
  // vecinos se leyeron con el mismo defecto.
  const t = extraerTotalesSantanderCredito(parsePaginas(leer("estado-santander-credito-resumen-con-signo.xhtml")));
  assert.equal(t.verificable, true);
  assert.equal(t.saldo_anterior, -1000000, "`-$` pegado ⇒ saldo a favor (la forma MEDIDA)");
  assert.equal(t.saldo_cierre, -1200000, "`-` solo, pegado ⇒ también");
  assert.equal(t.saldo_a_meses, 250000, "CONTROL: un `$` solo no es un signo");
  // …y el gemelo sin los tokens lee lo de siempre: el signo sale del DOCUMENTO, no de la regla.
  const gemelo = extraerTotalesSantanderCredito(pagsCredito());
  assert.equal(gemelo.saldo_anterior, 1000000);
  assert.equal(gemelo.saldo_cierre, 1200000);
  // El PIE es el mismo en los dos: el signo del resumen no toca al juez del cuadre.
  assert.equal(t.cargos, gemelo.cargos);
  assert.equal(t.pagos, gemelo.pagos);
  // Un importe que YA trae su signo (`-10,000.00`) no se vuelve a voltear por el `-$` de al lado:
  // dos menos no son un más, son el mismo menos leído dos veces.
  const yaNegativo = parsePaginas(leer("estado-santander-credito-resumen-con-signo.xhtml")).map((pg) => ({
    ...pg, palabras: pg.palabras.map((w) => (w.texto === "10,000.00" && Math.abs(w.y - 140) < 1 ? { ...w, texto: "-10,000.00" } : w)),
  }));
  assert.equal(extraerTotalesSantanderCredito(yaNegativo).saldo_anterior, -1000000);
});

test("§SC-22 — el signo pegado es del RESUMEN y nada más: el PIE no lo lee", () => {
  // ESTRECHO a propósito: el pie se ancla en magnitudes (`cargos`/`pagos` son lados, el signo lo
  // pone la ecuación), y bbva —que sí imprime `TOTAL ABONOS` negativo— tiene su propio lector.
  // Un `-` delante del importe del pie no cambia lo que se lee.
  const pgs = pagsCredito().map((pg) => {
    const pie = pg.palabras.find((w) => /^TOTAL$/.test(w.texto) && pg.palabras.some((v) => v.texto === "CARGOS" && Math.abs(v.y - w.y) < 1));
    if (!pie) return pg;
    const imp = pg.palabras.filter((w) => Math.abs(w.y - pie.y) < 1 && formaToken(w.texto) === "IMPORTE").sort((a, b) => b.x - a.x)[0];
    return { ...pg, palabras: [...pg.palabras, { ...imp, texto: "-", x: imp.x - 8, x2: imp.x - 3 }] };
  });
  const t = extraerTotalesSantanderCredito(pgs);
  assert.equal(t.verificable, true, "el pie se sigue formando (si no, esto no prueba nada)");
  assert.equal(t.cargos, extraerTotalesSantanderCredito(pagsCredito()).cargos, "el pie no hereda el signo");
});

test("§SC-23 — el signo pegado es de `santander-crédito`: el bloque del DÉBITO no lo lee", () => {
  // `importeTrasEtiqueta` es compartido (débito, hsbc, el pie de crédito) y la regla nueva va
  // APAGADA por default: sólo la pide el resumen de crédito. Un `-` pegado a un importe del bloque
  // del débito no cambia nada — ahí el signo lo pone la ECUACIÓN del bloque (`− RETIROS`), y en
  // hsbc el token inmediato al importe es su MARCADOR `(-)`, que un OCR puede leer `-`.
  const base = pagsDebito();
  const conGuion = base.map((pg) => {
    const extra = [];
    for (const f of agruparFilas(pg.palabras)) {
      const txt = f.map((w) => w.texto).join(" ");
      if (!/SALDO PROMEDIO|- RETIROS/.test(txt)) continue;   // los renglones de SALDO INICIAL y de RETIROS
      const imp = f.filter((w) => formaToken(w.texto) === "IMPORTE").at(-1);
      if (imp) extra.push({ ...imp, texto: "-", x: imp.x - 8, x2: imp.x - 3 });
    }
    return { ...pg, palabras: [...pg.palabras, ...extra] };
  });
  const n = conGuion.reduce((a, pg, i) => a + pg.palabras.length - base[i].palabras.length, 0);
  assert.equal(n, 2, "se inyectaron DOS guiones, delante de SALDO INICIAL y de RETIROS (si no, esto no prueba nada)");
  assert.deepEqual(extraerTotalesSantanderDebito(conGuion), extraerTotalesSantanderDebito(base));
});
