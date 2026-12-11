// Tests de pdf-estado — lo compartido y el motor (SPEC-finanzas§ingesta, extensión PDF). Fixtures 100% SINTÉTICOS:
// no hay un solo PDF en el árbol y ningún comercio/monto real toca este archivo.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  desescapar, parsePaginas, agruparFilas, formaToken, firmaFila, parseImporteACentavos,
  resolverFechas, extraerMovimientos, extraerTotales, verificarContraTotales, PERFILES,
} from "./pdf-estado.mjs";
import { leer } from "../../tests/herramientas/pdf-estado-ayudas.mjs";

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
