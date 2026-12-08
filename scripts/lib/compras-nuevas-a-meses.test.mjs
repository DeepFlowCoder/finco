// tanda: rapida
// compras-nuevas-a-meses.test — SPEC-F2§H1, arreglo C3 (decisión del capitán 2026-10-05): la compra
// NUEVA a meses que el pie de hsbc cuenta y la tabla C no imprime entra ADOPTADA de la tabla A, sólo
// si el documento lo confirma (cuadre EXACTO + los dos lados), todas o ninguna, y sólo cuando la
// primera lectura NO cuadra.
//
// Material 100% SINTÉTICO: `estado-hsbc-compra-nueva-a-meses.xhtml` (forma medida, valores
// inventados) y variantes armadas acá sobre ella. Ni un documento ni un monto real.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  parsePaginas, PERFILES, agruparFilas, extraerMovimientos, extraerTotales, verificarContraTotales,
  comprasNuevasAMesesHSBC,
} from "./pdf-estado.mjs";
import {
  adoptarComprasNuevasAMeses, lineasDeAdopcion, filaAdoptada, glosaDeAdopcion, GLOSAS_DE_ADOPCION,
  ADOPTADA_DE_TABLA_A, ADOPTADAS_DE, TOLERANCIA_ADOPCION,
} from "./compras-nuevas-a-meses.mjs";
import { lineHash } from "./ingesta.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones } from "./ledger.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const FIX = join(AQUI, "..", "..", "tests", "fixtures", "pdf-estado");
const MIGRATIONS = join(AQUI, "..", "..", "db", "migrations");
const CLI = join(AQUI, "..", "ingesta-pdf.mjs");
const BASE = "estado-hsbc-compra-nueva-a-meses.xhtml";
const perfil = PERFILES.hsbc;
const PERIODO = "2026-01";

const base = () => parsePaginas(readFileSync(join(FIX, BASE), "utf8"));
const pagina2 = (pgs) => pgs.find((p) => p.numero === 2);
const palabra = (x, y, x2, texto) => ({ texto, x, y, x2, y2: y + 9 });
/** Cambia el texto de la primera palabra que dice `de` (en el renglón `y`, si se da). */
function cambiar(pgs, de, a, y = null) {
  const w = pagina2(pgs).palabras.find((p) => p.texto === de && (y == null || p.y === y));
  assert.ok(w, `la palabra '${de}' existe en la fixture`);
  w.texto = a;
  return pgs;
}
const agregar = (pgs, ...ws) => { pagina2(pgs).palabras.push(...ws); return pgs; };

/** La primera lectura y la compuerta, como las corre `ingesta-pdf`. */
function correr(pgs, pf = perfil, periodo = PERIODO) {
  const r = extraerMovimientos(pgs, { periodo, perfil: pf });
  const totales = r.ok ? extraerTotales(pgs, pf) : null;
  const ver = r.ok ? verificarContraTotales(r.filas, totales, 0) : null;
  const res = adoptarComprasNuevasAMeses({ paginas: pgs, perfil: pf, periodo, extraccion: r, totales, verificacion: ver });
  return { r, totales, ver, res };
}

// ── las variantes, todas sobre la página 2 de la fixture ──────────────────────────────────────
// La forma de 2026-08: la MISMA compra viene además como renglón de la tabla C, y el pie la
// cuenta UNA vez. La primera lectura cuadra: sumar siempre los «1 de N» la contaría dos veces.
const tambienEnC = (pgs) => agregar(pgs,
  palabra(29, 300, 73, "20-DIC-2025"), palabra(99, 300, 143, "22-DIC-2025"),
  palabra(158, 300, 190, "TIENDA"), palabra(193, 300, 235, "SINTETICA"), palabra(491, 300, 523, "$6,000.00"));
// Una SEGUNDA compra nueva en la tabla A (1 de 3, del periodo).
const segundaCompra = (pgs) => agregar(pgs,
  palabra(24, 212, 68, "05-ENE-2026"), palabra(86, 212, 120, "TERCERA"), palabra(125, 212, 160, "TIENDA"),
  palabra(280, 212, 306, "$900.00"), palabra(370, 212, 396, "$600.00"), palabra(435, 212, 466, "$300.00"),
  palabra(486, 212, 493, "1"), palabra(497, 212, 505, "DE"), palabra(508, 212, 516, "3"), palabra(532, 212, 553, "0.00%"));

test("C3 · la fixture reproduce la forma de 2026-02: la primera lectura descuadra con el lado de CARGOS corto", () => {
  const { r, totales, ver } = correr(base());
  assert.equal(r.ok, true);
  assert.equal(r.filas.length, 3, "la tabla C trae tres renglones; los de la tabla A no son candidatos (tres importes)");
  assert.equal(totales.verificable, true);
  assert.equal(ver.direccion, "sobra");
  assert.equal(ver.delta_centavos, 600000, "exactamente el MONTO ORIGINAL de la compra nueva");
});

test("C3 · el LECTOR de la tabla A: títulos, sub-tabla, columnas por NOMBRE, contador y ventana", () => {
  const l = comprasNuevasAMesesHSBC(base(), { periodo: PERIODO });
  assert.equal(l.ok, true);
  assert.equal(l.tablas, 1);
  assert.equal(l.renglones, 2, "la compra nueva y la vieja");
  assert.equal(l.viejos, 1, "`4 DE 6` no es candidata");
  assert.equal(l.fuera_de_ventana, 0);
  assert.equal(l.candidatas.length, 1);
  const [c] = l.candidatas;
  assert.equal(c.centavos, 600000, "el importe bajo MONTO ORIGINAL — no el saldo pendiente ni el pago requerido");
  assert.equal(c.fecha, "2025-12-20", "la fecha de la operación, del mes ANTERIOR al periodo: la ventana la admite");
  assert.equal(c.descripcion, "TIENDA SINTETICA", "lo que hay entre la fecha y la columna del monto, sin interpretar");
  assert.equal(c.ref, "p2:8");
});

test("C3 · SE ADOPTA: con la compra nueva como CARGO por su monto original el mes cuadra EXACTO y por los DOS lados", () => {
  const { r, totales, res } = correr(base());
  assert.equal(res.consultado, true);
  assert.equal(res.aplicado, true, res.motivo);
  assert.deepEqual(res.refs, ["p2:8"]);
  assert.equal(res.verificacion.ok, true);
  assert.equal(res.verificacion.delta_centavos, 0);
  assert.equal(res.lados.ok, true);
  assert.equal(res.filas.length, r.filas.length + 1, "se AGREGA: ninguna fila leída cambia");
  assert.deepEqual(res.filas.slice(0, r.filas.length), r.filas, "las filas del desglose quedan byte a byte");
  const adoptada = res.filas.at(-1);
  assert.equal(adoptada.monto_centavos, -600000, "CARGO");
  assert.equal(adoptada.adoptada_de, ADOPTADA_DE_TABLA_A);
  assert.ok(totales.verificable);
});

test("C3 · NO SE CONSULTA si la primera lectura ya cuadra — la forma de 2026-08 (la compra también en C) queda intacta", () => {
  const pgs = tambienEnC(base());
  const { r, ver, res } = correr(pgs);
  assert.equal(ver.ok, true, "con la compra en C el mes cuadra solo");
  assert.equal(res.consultado, false);
  assert.equal(res.aplicado, false);
  assert.equal(res.motivo, "primera-ya-cuadra");
  // Y es la garantía de no-regresión: si se consultara, la compra entraría DOS veces.
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.candidatas.length, 1, "la tabla A sí la trae como candidata");
  const dobles = r.filas.concat(l.candidatas.map(filaAdoptada));
  assert.equal(verificarContraTotales(dobles, extraerTotales(pgs, perfil), 0).direccion, "falta",
    "sumarla siempre la contaría dos veces: por eso el pase SÓLO corre sobre un descuadre");
});

test("C3 · NO SE CONSULTA sin totales verificables: sin pie contra qué cuadrar no hay cómo confirmar nada", () => {
  const pgs = cambiar(base(), "TOTAL", "SUBTOTALX", 327);
  const { totales, res } = correr(pgs);
  assert.ok(!totales?.verificable, "sin pie el alcance no se calibra y no hay totales");
  assert.equal(res.consultado, false);
  assert.equal(res.motivo, "primera-no-verificable");
});

test("C3 · TODAS: dos compras nuevas que el pie cuenta entran las dos", () => {
  const pgs = segundaCompra(cambiar(base(), "$7,200.00", "$8,100.00"));
  const { res } = correr(pgs);
  assert.equal(res.aplicado, true, res.motivo);
  assert.deepEqual(res.refs, ["p2:8", "p2:10"]);
});

test("C3 · O NINGUNA: si con TODAS no cuadra, no se adopta ninguna — aunque UN subconjunto cuadraría", () => {
  // El pie cuenta sólo la primera compra; la segunda (otra «1 de N» del periodo) sobra.
  const pgs = segundaCompra(base());
  const { r, totales, res } = correr(pgs);
  assert.equal(res.consultado, true);
  assert.equal(res.aplicado, false);
  assert.equal(res.motivo, "no-cuadra-con-las-compras");
  assert.equal(res.composicion.cargosDetalle_vs_nuevosCargos, "sobra");
  // El subconjunto {p2:8} SÍ cuadraría: es exactamente lo que no se prueba.
  const sub = r.filas.concat(res.lectura.candidatas.filter((c) => c.ref === "p2:8").map(filaAdoptada));
  assert.equal(verificarContraTotales(sub, totales, 0).ok, true, "el subconjunto cerraba: elegirlo sería adivinar con cara de cuadre");
});

test("C3 · los DOS lados: un neto exacto con los dos lados corridos por lo mismo NO se adopta", () => {
  // Un abono de más en el detalle (BONIFICACION) y un pie de cargos que no cuenta la compra: con
  // la compra adoptada el NETO cierra al centavo y los dos lados sobran por lo mismo.
  const pgs = agregar(cambiar(base(), "$7,200.00", "$1,200.00"),
    palabra(29, 300, 73, "13-ENE-2026"), palabra(99, 300, 143, "15-ENE-2026"),
    palabra(158, 300, 222, "BONIFICACION"), palabra(512, 300, 546, "$6,000.00"));
  const { res } = correr(pgs);
  assert.equal(res.consultado, true);
  assert.equal(res.verificacion.ok, true, "el neto cuadra");
  assert.equal(res.aplicado, false);
  assert.equal(res.motivo, "composicion-no-cuadra-por-lados");
});

test("C3 · tolerancia CERO: un centavo de diferencia con las compras no se adopta", () => {
  assert.equal(TOLERANCIA_ADOPCION, 0);
  const { res } = correr(cambiar(base(), "$7,200.00", "$7,200.01"));
  assert.equal(res.aplicado, false);
  assert.equal(res.motivo, "no-cuadra-con-las-compras");
});

test("C3 · el monto se lee por el NOMBRE de su columna, no por el orden de los tokens", () => {
  // Se intercambian los rótulos de MONTO ORIGINAL y SALDO PENDIENTE: el importe que ahora cae bajo
  // `MONTO ORIGINAL` es el segundo de la fila, y es ése el que se lee.
  const pgs = base();
  const enc = pagina2(pgs).palabras.filter((w) => w.y === 169);
  const de = (t) => enc.find((w) => w.texto === t);
  const [mo, or, sa, pe] = [de("MONTO"), de("ORIGINAL"), de("SALDO"), de("PENDIENTE")];
  [mo.x, mo.x2, sa.x, sa.x2] = [sa.x, sa.x2, mo.x, mo.x2];
  [or.x, or.x2, pe.x, pe.x2] = [pe.x, pe.x2, or.x, or.x2];
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.ok, true);
  assert.equal(l.candidatas[0].centavos, 550000, "el importe bajo el rótulo, no el primero de la fila");
});

test("C3 · la tabla se mueve con el papel: corrida 120 pt a la derecha sigue leyendo lo mismo", () => {
  const pgs = base();
  for (const w of pagina2(pgs).palabras) { w.x += 120; w.x2 += 120; }
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.ok, true);
  assert.equal(l.candidatas.length, 1);
  assert.equal(l.candidatas[0].centavos, 600000);
});

test("C3 · la VENTANA: una «1 de N» de hace tres meses no es candidata, y sin candidatas no se adopta nada", () => {
  const pgs = cambiar(base(), "20-DIC-2025", "20-OCT-2025");
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.fuera_de_ventana, 1);
  assert.equal(l.candidatas.length, 0);
  const { res } = correr(pgs);
  assert.equal(res.motivo, "sin-compras-nuevas");
  assert.equal(res.aplicado, false);
});

test("C3 · sin tabla A no hay nada que adoptar, y se dice", () => {
  const pgs = cambiar(base(), "INTERESES", "INTERESES", 132);
  // quitar la tabla A entera: sus renglones y su título
  pagina2(pgs).palabras = pagina2(pgs).palabras.filter((w) => w.y < 132 || w.y > 210);
  const { res } = correr(pgs);
  assert.equal(res.consultado, true);
  assert.equal(res.motivo, "sin-tabla-a");
});

test("C3 · FAIL-CLOSED: un título A dañado deja sus renglones SIN sección, y eso se nombra", () => {
  const pgs = cambiar(base(), "INTERESES", "INTERE5ES", 132);
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.ok, false);
  assert.equal(l.motivo, "renglon-a-meses-fuera-de-seccion");
  assert.equal(l.ref, "p2:8");
  const { res } = correr(pgs);
  assert.equal(res.aplicado, false);
  assert.equal(res.motivo, "renglon-a-meses-fuera-de-seccion");
});

test("C3 · FAIL-CLOSED: un contador ilegible no deja afirmar que se leyeron TODOS", () => {
  const pgs = cambiar(base(), "1", "l", 192);
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.deepEqual([l.ok, l.motivo, l.detalle, l.ref], [false, "renglon-de-tabla-a-ilegible", "contador", "p2:8"]);
});

test("C3 · FAIL-CLOSED: una «1 de N» sin monto original legible se niega (no se toma otro importe de la fila)", () => {
  const pgs = cambiar(base(), "$6,000.00", "$6,OOO.00");
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.deepEqual([l.ok, l.motivo, l.detalle], [false, "renglon-de-tabla-a-ilegible", "monto-original"]);
});

test("C3 · FAIL-CLOSED: un encabezado sin la columna que hace falta no se lee por posición", () => {
  const l = comprasNuevasAMesesHSBC(cambiar(base(), "ORIGINAL", "ORIGEN"), { periodo: PERIODO });
  assert.deepEqual([l.ok, l.motivo, l.detalle], [false, "tabla-a-sin-columna", "monto-original"]);
  const l2 = comprasNuevasAMesesHSBC(cambiar(base(), "PAGO", "PAGA", 174), { periodo: PERIODO });
  assert.deepEqual([l2.ok, l2.motivo, l2.detalle], [false, "tabla-a-sin-columna", "contador-de-pago"]);
});

test("C3 · un renglón VIEJO sólo necesita su contador: su fecha ilegible no frena nada", () => {
  const l = comprasNuevasAMesesHSBC(cambiar(base(), "20-SEP-2025", "2O-SEP-2025"), { periodo: PERIODO });
  assert.equal(l.ok, true);
  assert.equal(l.viejos, 1);
  assert.equal(l.candidatas.length, 1);
});

test("C3 · la tabla B (CON intereses) se reconoce y NO aporta candidatas", () => {
  const pgs = cambiar(base(), "SIN", "CON", 132);
  const l = comprasNuevasAMesesHSBC(pgs, { periodo: PERIODO });
  assert.equal(l.ok, true, "sus renglones están bajo un título reconocido: no son huérfanos");
  assert.equal(l.tablas, 0);
  assert.equal(l.candidatas.length, 0);
});

test("C3 · LISTA CERRADA: sólo `hsbc` declara el hook, y un perfil sin él no se entera", () => {
  const con = Object.entries(PERFILES).filter(([, p]) => typeof p.comprasNuevasAMeses === "function").map(([k]) => k);
  assert.deepEqual(con, ["hsbc"]);
  const { comprasNuevasAMeses: _h, ...sinHook } = perfil;
  const r = extraerMovimientos(base(), { periodo: PERIODO, perfil: sinHook });
  assert.equal(adoptarComprasNuevasAMeses({ paginas: base(), perfil: sinHook, periodo: PERIODO, extraccion: r }), null);
});

test("C3 · NO-REGRESIÓN: sobre las fixtures de hsbc que hoy cuadran la compuerta ni se consulta", () => {
  for (const n of ["estado-hsbc-sintetico.xhtml", "estado-hsbc-desglose-sintetico.xhtml"]) {
    const pgs = parsePaginas(readFileSync(join(FIX, n), "utf8"));
    const { ver, res } = correr(pgs);
    if (ver?.ok) assert.equal(res.motivo, "primera-ya-cuadra", n);
    assert.equal(res.aplicado, false, n);
  }
  // Y el hook NO toca la extracción: con y sin él, las mismas filas.
  const { comprasNuevasAMeses: _h, ...sinHook } = perfil;
  for (const n of [BASE, "estado-hsbc-sintetico.xhtml"]) {
    const pgs = parsePaginas(readFileSync(join(FIX, n), "utf8"));
    assert.deepEqual(extraerMovimientos(pgs, { periodo: PERIODO, perfil: sinHook }),
      extraerMovimientos(pgs, { periodo: PERIODO, perfil }), n);
  }
});

test("C3 · la fila adoptada: CARGO, procedencia de vocabulario cerrado, y el mismo hash que si no la llevara", () => {
  const c = comprasNuevasAMesesHSBC(base(), { periodo: PERIODO }).candidatas[0];
  const f = filaAdoptada(c);
  assert.ok(f.monto_centavos < 0);
  assert.ok(ADOPTADAS_DE.has(f.adoptada_de));
  const { adoptada_de: _a, ...sinMarca } = f;
  assert.equal(lineHash("a".repeat(64), f, 3), lineHash("a".repeat(64), sinMarca, 3),
    "la marca no entra al hash: re-ingerir sigue siendo idempotente");
});

test("C3 · el LEDGER sabe cuál se adoptó (migración 0029): la marca en la adoptada, NULL en las leídas", () => {
  const dir = mkdtempSync(join(tmpdir(), "c3-ledger-"));
  try {
    const db = openLedger(join(dir, "l.sqlite"));
    migrate(db, MIGRATIONS);
    const id = insertEstado(db, {
      institucion: "hsbc", periodo: PERIODO, archivo: "f.pdf", origen_sha256: "b".repeat(64),
      formato: "pdf", ingerido_en: "2026-01-31T00:00:00Z",
    });
    const { res } = correr(base());
    insertTransacciones(db, id, res.filas, "b".repeat(64));
    const filas = db.prepare("SELECT adoptada_de FROM transaccion ORDER BY ordinal").all().map((x) => x.adoptada_de);
    assert.deepEqual(filas, [null, null, null, ADOPTADA_DE_TABLA_A]);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("C3 · el anuncio es LEAK-SAFE en los dos desenlaces: conteos, refs y kebabs — ni un importe, fecha o descripción", () => {
  const salidas = [
    lineasDeAdopcion(correr(base()).res),
    lineasDeAdopcion(correr(segundaCompra(base())).res),
    lineasDeAdopcion(correr(tambienEnC(base())).res),
  ].flat().join("\n");
  assert.match(salidas, /SE ADOPTA — 1 renglón\(es\) «1 de N» \[p2:8\]/);
  assert.match(salidas, /NO SE ADOPTA \[no-cuadra-con-las-compras\]/);
  assert.match(salidas, /no se consulta \[primera-ya-cuadra\]/);
  for (const prohibido of ["6,000", "6000", "600000", "5,500", "900", "TIENDA", "SINTETICA", "TERCERA", "2025-12-20", "DIC-2025", "ENE-2026"]) {
    assert.doesNotMatch(salidas, new RegExp(prohibido), `el anuncio filtró '${prohibido}'`);
  }
});

test("C3 · todo motivo que la compuerta o el lector pueden emitir tiene su glosa", () => {
  const motivos = ["primera-ya-cuadra", "primera-no-verificable", "sin-tabla-a", "sin-compras-nuevas",
    "renglon-a-meses-fuera-de-seccion", "tabla-a-sin-columna", "renglon-de-tabla-a-ilegible", "periodo-invalido",
    "no-cuadra-con-las-compras", "composicion-no-cuadra-por-lados", "composicion-sin-total-por-lado"];
  for (const m of motivos) assert.ok(glosaDeAdopcion(m), m);
  assert.deepEqual(Object.keys(GLOSAS_DE_ADOPCION).sort(), motivos.slice().sort());
});

test("C3 · el CLI corre la compuerta DESPUÉS del carril manual y ANTES del veredicto (por sintaxis)", () => {
  const src = readFileSync(CLI, "utf8");
  const manual = src.indexOf("if (args.manual) {");
  const adopcion = src.indexOf("adoptarComprasNuevasAMeses({");
  const veredicto = src.indexOf("let veredicto = veredictoIngesta(");
  assert.ok(manual > 0 && adopcion > manual, "el carril manual ve la primera lectura tal cual: es la salida de una negativa");
  assert.ok(veredicto > adopcion, "el veredicto de §B10 juzga la lectura final");
});

// ── EL CLI LO DICE: la cadena real (fixture → PDF con capa de texto → ingesta-pdf) ─────────────
function cli(pgs, extra = []) {
  const tmp = mkdtempSync(join(tmpdir(), "hsbc-c3-"));
  try {
    const pdf = join(tmp, "estado.pdf");
    // La geometría de la variante, en la forma de `parseFixture` (con su `y2`).
    const fixture = parseFixture(readFileSync(join(FIX, BASE), "utf8")).map((p, i) => ({
      ...p, palabras: pgs[i].palabras.map((w) => ({ x: w.x, y: w.y, x2: w.x2, y2: w.y2 ?? w.y + 9, texto: w.texto })),
    }));
    writeFileSync(pdf, pdfDeTexto(fixture));
    const db = join(tmp, "ledger.sqlite");
    const r = spawnSync(process.execPath, [CLI, "--file", pdf, "--institucion", "hsbc", "--periodo", PERIODO, "--db", db, ...extra], { encoding: "utf8" });
    let adoptadas = null;
    if (!extra.includes("--dry-run") && r.status === 0) {
      const d = new DatabaseSync(db, { readOnly: true });
      adoptadas = d.prepare("SELECT COUNT(*) n FROM transaccion WHERE adoptada_de = ?").get(ADOPTADA_DE_TABLA_A).n;
      d.close();
    }
    return { salida: `${r.stdout}${r.stderr}`, status: r.status, adoptadas };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

test("C3 · CLI --dry-run: SE ADOPTA y el mes CUADRA exacto con el renglón de la tabla A", () => {
  const { salida, status } = cli(base(), ["--dry-run"]);
  assert.equal(status, 0, salida);
  assert.match(salida, /compras nuevas a meses \(tabla A\): SE ADOPTA — 1 renglón\(es\) «1 de N» \[p2:8\]/);
  assert.match(salida, /extraería 4 movimiento\(s\) .*adoptadas-de-tabla-a=1/);
  assert.match(salida, /verificarContraTotales: OK — CUADRA \(4 movimientos\)/);
});

test("C3 · CLI: la ingesta real deja la marca en el ledger; la forma 2026-08 entra como siempre, sin marca", () => {
  const a = cli(base());
  assert.equal(a.status, 0, a.salida);
  assert.match(a.salida, /INGERIDO — .*adoptadas_tabla_a=1/);
  assert.equal(a.adoptadas, 1);
  const b = cli(tambienEnC(base()));
  assert.equal(b.status, 0, b.salida);
  assert.match(b.salida, /no se consulta \[primera-ya-cuadra\]/);
  assert.doesNotMatch(b.salida, /adoptadas_tabla_a/);
  assert.equal(b.adoptadas, 0);
});

test("C3 · CLI: una negativa conserva el rechazo ORIGINAL (todas o ninguna)", () => {
  const { salida, status } = cli(segundaCompra(base()));
  assert.equal(status, 1);
  assert.match(salida, /NO SE ADOPTA \[no-cuadra-con-las-compras\] con 2 renglón\(es\) \[p2:8, p2:10\]/);
  assert.match(salida, /RECHAZADO — \[descuadre-contra-totales\]/);
});
