// Tests del MODO AHORRO dentro del `ModeloPagos` (PR-2 del plan de salida de deudas,
// SPEC-tablero§14-I): la cáscara (`pagos-disco`), el contrato v2, la vista y los CLI.
// Ledgers SINTÉTICOS con el esquema REAL, en un temporal; ningún test lee `data/` (la raíz de la
// cobertura, de las promos y de la categorización se apunta a un árbol de descarte).
//
// Las aceptaciones de la fila PR-2, una por una:
//   · identidad `pagos --json` ↔ `abono-deuda --saldar-en` (CLI contra CLI: un solo juez);
//   · una tarjeta sin diferido medido deja su escenario «por lo que se sabe»;
//   · `VERSION_MODELO_PAGOS` sube;
//   · la recomendación de orden y la frase del costo de la alternativa salen en la vista, con
//     montos SÓLO donde la superficie ya los permite.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./ledger.mjs";
import { insumosDePagos, msiDesdeDisco } from "./pagos-disco.mjs";
import { construirModeloPagos } from "./pagos-modelo.mjs";
import { nombreDeCifra } from "./nombres-del-hogar.mjs";
import { validarModeloPagos, VERSION_MODELO_PAGOS, proyectarSinMontos } from "./pagos-contrato.mjs";
import { renderPagos, fraseDeRecomendacion } from "./pagos-pantalla.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const HOY = "2026-10-06";

const temporal = () => mkdtempSync(join(tmpdir(), "pagos-ahorro-"));

/** Un ledger con tarjetas SIN aserción (diferido ciego) y dos préstamos con su plazo verificado `en`. */
function sembrar(ruta, { en = HOY, conTarjetas = true } = {}) {
  const db = openLedger(ruta);
  migrate(db, MIGRATIONS);
  db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Uno", "s1");
  if (conTarjetas) {
    const t = db.prepare("INSERT INTO tarjeta (etiqueta, participante_id, saldo_centavos, limite_centavos, tasa, corte, pago, institucion, sesion_id) VALUES (?,?,?,?,?,?,?,?,?)");
    t.run("Alfa sint", 1, 900000, 3000000, "48", 5, 25, "bbva", "s1");
    t.run("Beta sint", 1, 400000, 2000000, "36", 12, 2, "santander/Beta", "s1");
  }
  const p = db.prepare("INSERT INTO prestamo (etiqueta, participante_id, monto_centavos, plazo, tasa, prioritaria, sesion_id) VALUES (?,?,?,?,?,?,?)");
  p.run("Familiar sint", 1, 1200000, "24", "0", 1, "s1");
  p.run("Nomina sint", 1, 2400000, "30", "14", 0, "s1");
  const marca = db.prepare("INSERT INTO verificacion (entidad, etiqueta, campo, fuente, verificado_en) VALUES (?,?,?,?,?)");
  for (const etq of ["Familiar sint", "Nomina sint"]) marca.run("prestamo", etq, "plazo", "contrato", en);
  db.close();
}

const pesosACentavos = (txt) => Math.round(Number(String(txt).replace(/[$,\s]/g, "")) * 100);

// ── la versión ─────────────────────────────────────────────────────────────────────────────

test("ACEPTACIÓN PR-2: `VERSION_MODELO_PAGOS` sube a 2 (hoy 3, «ya lo pagué») y un modelo v1 ya no cumple el contrato", () => {
  assert.ok(VERSION_MODELO_PAGOS >= 2);
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  const m = construirModeloPagos(ins, { hoy: HOY });
  assert.equal(validarModeloPagos(m).ok, true);
  const v1 = { ...m, version: 1, plan: { ...m.plan } };
  delete v1.plan.escenarios;
  const r = validarModeloPagos(v1);
  assert.equal(r.ok, false);
  assert.ok(r.errores.some((e) => e.motivo === "version-desconocida"));
  assert.ok(r.errores.some((e) => e.ruta === "plan.escenarios" && e.motivo === "lista-ausente"));
});

test("el contrato v2 es FAIL-CLOSED sobre el modo ahorro: un orden fuera del vocabulario o un diario sin rango se rechazan nombrados", () => {
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  const m = construirModeloPagos(ins, { hoy: HOY });
  const roto = structuredClone(m);
  roto.plan.recomendacion.orden = "el-mio";
  assert.ok(validarModeloPagos(roto).errores.some((e) => e.ruta === "plan.recomendacion.orden"));
  const conNivel = construirModeloPagos({ ...ins, presupuesto: presupuestoSint() }, { hoy: HOY });
  const sinRango = structuredClone(conNivel);
  delete sinRango.plan.presupuesto.niveles[0].diario.maximo;
  assert.ok(validarModeloPagos(sinRango).errores.some((e) => e.ruta === "plan.presupuesto.niveles[0].diario.maximo"));
});

// ── la identidad CLI contra CLI ──────────────────────────────────────────────────────────────

test("ACEPTACIÓN PR-2: identidad `pagos --json` ↔ `abono-deuda --saldar-en` — mismo abono, mismo mes real, mismo interés", () => {
  const dir = temporal();
  try {
    // `abono-deuda` toma el reloj del sistema (no tiene --hoy): `pagos` corre con la MISMA fecha.
    const hoy = hoyLocal();
    const ruta = join(dir, "l.sqlite");
    sembrar(ruta, { en: hoy });
    const modelo = JSON.parse(execFileSync(process.execPath, [join(RAIZ, "scripts", "pagos.mjs"), "--db", ruta, "--raiz", dir, "--hoy", hoy, "--json", "--montos"], { encoding: "utf8" }));
    assert.equal(modelo.plan.saldar_en.length, 4);
    for (const x of modelo.plan.saldar_en) {
      const out = execFileSync(process.execPath, [join(RAIZ, "scripts", "abono-deuda.mjs"), "--saldar-en", x.mes, "--montos", "--db", ruta, "--msi-dir", join(dir, "sin-amex")], { encoding: "utf8" });
      if (x.ya_cubierto) { assert.match(out, /X existe = no/); continue; }
      const abono = /abono mensual constante: (\$[\d,.]+)/.exec(out);
      const interes = /interés total: (\$[\d,.]+)/.exec(out);
      const real = /mes real de saldado: (\d{4}-\d{2})/.exec(out);
      assert.ok(abono && interes && real, out);
      assert.equal(x.abono.centavos, pesosACentavos(abono[1]), `abono en ${x.mes}`);
      assert.equal(x.interes.centavos, pesosACentavos(interes[1]), `interés en ${x.mes}`);
      assert.equal(x.mes_real, real[1], `mes real en ${x.mes}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── la cáscara: presupuesto y promos ─────────────────────────────────────────────────────────

test("la cáscara: SIN raíz el gasto no se compone (gasto-no-medido); CON raíz se compone del ledger y se dice cuántos meses", () => {
  const dir = temporal();
  try {
    const ruta = join(dir, "l.sqlite");
    sembrar(ruta);
    const db = openLedger(ruta);
    const sin = insumosDePagos({ db, hoy: HOY });
    assert.equal(sin.presupuesto.gasto_por_mes, null);
    assert.equal(construirModeloPagos(sin, { hoy: HOY }).plan.presupuesto.motivo, "gasto-no-medido");
    const con = insumosDePagos({ db, raiz: dir, hoy: HOY });
    assert.deepEqual(con.presupuesto.gasto_por_mes, {}, "un ledger sin movimientos: se miró y no hay meses");
    const m = construirModeloPagos(con, { hoy: HOY });
    assert.equal(validarModeloPagos(m).ok, true, JSON.stringify(validarModeloPagos(m).errores.slice(0, 3)));
    assert.equal(m.plan.presupuesto.motivo, "sin-meses-completos");
    assert.equal(m.plan.presupuesto.gasto_libre.estado, "sin-dato", "un hueco, jamás un cero");
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Páginas sintéticas de la tabla de promociones (la geometría de `msi.test.mjs`; VALORES inventados).
const W = (x, y, t, ancho) => ({ x, y, x2: x + (ancho ?? Math.max(8, t.length * 5)), texto: t });
const ENCABEZADO = [
  W(361, 90, "Tasa"), W(383, 90, "de", 12), W(476, 90, "Número", 30), W(510, 90, "Monto"),
  W(223, 102, "Fecha", 22), W(301, 102, "Monto"), W(361, 102, "Interés", 35),
  W(395, 102, "Saldo"), W(496, 102, "de", 12), W(510, 102, "Total"), W(540, 102, "a", 6),
  W(223, 114, "original", 40), W(301, 114, "original", 40), W(361, 114, "anual"),
  W(395, 114, "pendiente", 45), W(476, 114, "mensualidad", 30), W(510, 114, "pagar"),
];
function filaMsi(y, desc, { dia, mes, original, tasa, saldo, n, m, mensual }) {
  const out = [];
  let x = 60;
  for (const d of desc) { out.push(W(x, y, d)); x += d.length * 5 + 8; }
  out.push(W(223, y, dia, 11), W(237, y, "/", 8), W(251, y, mes, 19));
  out.push(W(301, y, original, 45), W(361, y, tasa, 28), W(395, y, saldo, 44));
  out.push(W(476, y, n, 6), W(485, y, "de", 11), W(498, y, m, 6), W(510, y, mensual, 44));
  return out;
}
const PAGINAS_MSI = [{ numero: 1, palabras: [...ENCABEZADO, ...filaMsi(140, ["COMERCIO", "SINT"], { dia: "05", mes: "DIC", original: "600.00", tasa: "0.00%", saldo: "400.00", n: "2", m: "6", mensual: "100.00" })] }];

function arbolAmex(dir) {
  const carpeta = join(dir, "data", "estados_cuenta", "amex");
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(join(carpeta, "2026-09.pdf"), "sintetico");
}

test("las promos a meses de amex entran por `leerPromos` en la cáscara, SIN su descripción, y el plan las usa como tramo a 0 %", () => {
  const dir = temporal();
  try {
    arbolAmex(dir);
    const tarjetas = [{ etiqueta: "Verde sint", institucion: "amex", saldo_centavos: 500000, tasa: "50", corte: 10, pago: 30 }];
    const leido = msiDesdeDisco({ raiz: dir, tarjetas, extraer: () => PAGINAS_MSI });
    assert.equal(leido.amex.ok, true);
    assert.deepEqual(Object.keys(leido.amex.promos[0]).sort(), ["mensualidad_centavos", "parcialidad", "plazo", "restantes", "saldo_centavos"],
      "la descripción (un comercio) NO cruza al modelo");
    assert.equal(leido.amex.periodo, "2026-09");
    assert.deepEqual(msiDesdeDisco({ raiz: dir, tarjetas: [{ etiqueta: "x", institucion: "bbva" }], extraer: () => PAGINAS_MSI }), {}, "sin lector no se abre nada");
    assert.equal(msiDesdeDisco({ raiz: join(dir, "otro"), tarjetas }).amex.motivo, "sin-pdf");

    const ins = { tarjetas, prestamos: [], msi_por_institucion: leido, presupuesto: presupuestoSint() };
    const m = construirModeloPagos(ins, { hoy: HOY });
    assert.equal(validarModeloPagos(m).ok, true, JSON.stringify(validarModeloPagos(m).errores.slice(0, 3)));
    assert.equal(m.fichas[0].msi.estado, "medido");
    assert.equal(m.fichas[0].msi.promos[0].mensualidad.centavos, 10000);
    const rec = m.plan.escenarios.find((e) => e.elegido).ordenes.find((o) => o.clave === "recomendado");
    assert.ok(rec.hitos.some((h) => h.etiquetas.includes("Verde sint · MSI 0%")), "el diferido de la tabla entra como su propio tramo");
    assert.equal(m.plan.escenarios[0].por_lo_que_se_sabe, false, "con la tabla, el diferido está medido");

    // DOS tarjetas en la MISMA carpeta: la tabla no es de NINGUNA (fail-closed, la regla de la unión).
    const dos = [...tarjetas, { ...tarjetas[0], etiqueta: "Lila sint" }];
    const m2 = construirModeloPagos({ tarjetas: dos, prestamos: [], msi_por_institucion: msiDesdeDisco({ raiz: dir, tarjetas: dos, extraer: () => PAGINAS_MSI }) }, { hoy: HOY });
    assert.deepEqual(m2.fichas.map((f) => [f.msi.estado, f.msi.motivo]), [["sin-dato", "institucion-ambigua"], ["sin-dato", "institucion-ambigua"]]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ── la vista: la recomendación y su costo, con y sin montos ──────────────────────────────────

/** El presupuesto sintético de la cáscara: tres meses completos y un ingreso observado. */
function presupuestoSint() {
  const mes = (necesario, discrecional) => ({ n: 80, necesario, discrecional, mixto: 100000, deuda: 0, "sin-categoria": 100000, unico: 0, mecanica: 0, vivienda: 0, ingreso_visto: 0, porDia: {} });
  return {
    gasto_por_mes: { "2026-07": mes(1500000, 400000), "2026-08": mes(1500000, 400000), "2026-09": mes(1500000, 400000) },
    ingresos: [{ etiqueta: "Uno", modalidad: "observado", neto_centavos: 5000000 }],
    participantes: [{ nombre: "Uno" }], prestaciones: [],
  };
}

/** El fixture DENSO (todo verificado: la pestaña abre) con el presupuesto sintético. */
function modeloDenso() {
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  return construirModeloPagos({ ...ins, presupuesto: presupuestoSint() }, { hoy: HOY });
}

const parrafo = (html, clase) => {
  const i = html.indexOf(`class="apunte ${clase}"`);
  assert.ok(i >= 0, `no está el párrafo ${clase}`);
  return html.slice(i, html.indexOf("</p>", i));
};

test("ACEPTACIÓN PR-2: la vista dice la RECOMENDACIÓN y lo que cuesta la alternativa — con montos, la cifra; sin montos, `·····` y las palabras", () => {
  const m = modeloDenso();
  assert.equal(validarModeloPagos(m).ok, true, JSON.stringify(validarModeloPagos(m).errores.slice(0, 3)));
  assert.equal(m.plan.compuerta.estado, "confiable", "el fixture denso abre el plan: si no, la sección callaría");
  const con = renderPagos(m, { montos: true });
  const sin = renderPagos(m, { montos: false });
  for (const h of [con, sin]) {
    assert.match(h, /<b>Recomendado:<\/b> un abono FIJO de compromiso a ★ Préstamo familiar/);
    assert.match(h, /y al final el resto de ★ Préstamo familiar/);
    assert.match(parrafo(h, "costo-alternativa"), /Pagar con el declarado \(el marcado primero\) costaría/);
    assert.match(parrafo(h, "costo-alternativa"), /más<\/?[^>]*>* de interés|más de interés/);
  }
  assert.match(parrafo(con, "costo-alternativa"), /\$[\d,]+\.\d{2}/, "con montos, la cifra del interés");
  assert.doesNotMatch(parrafo(sin, "costo-alternativa"), /\$/, "sin montos, ni un `$` en la frase");
  assert.match(parrafo(sin, "costo-alternativa"), /·····/, "una cifra OCULTA no es una cifra AUSENTE");
  assert.doesNotMatch(sin, /\$\d/, "la página enmascarada no lleva un solo monto");
});

test("la frase del costo usa la DIRECCIÓN del dato, no una resta en la vista: «menos» y «el MISMO» también se dicen", () => {
  const m = proyectarSinMontos(modeloDenso());
  const r = structuredClone(m.plan.recomendacion);
  r.costo_alternativa.interes_direccion = "menos";
  r.costo_alternativa.meses_direccion = "mas";
  r.costo_alternativa.meses = 2;
  const notas = { ref: () => 1 };
  const h = fraseDeRecomendacion(r, notas);
  assert.match(h, /menos de interés/);
  assert.match(h, /2 mes\(es\) más hasta quedar libre/);
  r.costo_alternativa.interes_direccion = "igual";
  r.costo_alternativa.meses_direccion = "igual";
  assert.match(fraseDeRecomendacion(r, notas), /el MISMO interés y quedarías libre el MISMO mes/);
});

test("el presupuesto se dibuja con el diario como RANGO y el conservador siempre visible; sin gasto, el hueco con su glosa", () => {
  const h = renderPagos(modeloDenso(), { montos: true });
  assert.match(h, /Diario \(rango ±15 %\)/);
  for (const nombre of ["conservador", "moderado", "agresivo"]) assert.match(h, new RegExp(`${nombre} <span class="tag">`));
  assert.match(h, /★ moderado/, "el elegido (por defecto, D-A) se marca");
  assert.match(h, /— por defecto/, "el default se DICE, no se presenta como palabra del capitán");
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  const sinGasto = renderPagos(construirModeloPagos(ins, { hoy: HOY }), { montos: true });
  assert.match(sinGasto, /no se pudo componer tu gasto de los movimientos/);
});

test("ACEPTACIÓN PR-2 en la vista: una tarjeta sin diferido medido dice «por lo que se sabe» en los niveles", () => {
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-diferido-ciego.json"), "utf8"));
  const m = construirModeloPagos({ ...ins, presupuesto: presupuestoSint() }, { hoy: HOY });
  assert.equal(validarModeloPagos(m).ok, true);
  assert.ok(m.plan.escenarios.every((e) => e.por_lo_que_se_sabe));
  if (m.plan.compuerta.estado === "confiable") assert.match(renderPagos(m, { montos: false }), /Por lo que se sabe: alguna tarjeta no tiene su diferido/);
});

// ── LO DISPONIBLE Y EL ABONO EXTRA SALEN DEL PLAN cuando no hay declaración ─────────────────
// (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-07: sólo dentro del `ModeloPagos`). La
// declaración GANA; sin ella, lo CALCULADO, rotulado; sin cálculo posible, el hueco con su razón.

const densoSin = ({ disponible = false, abono = false, presupuesto = presupuestoSint() } = {}) => {
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  const d = ins.declaraciones;
  ins.declaraciones = {
    ...d,
    disponible_por_mes: disponible ? d.disponible_por_mes : {},
    abono_extra_mensual: abono ? d.abono_extra_mensual : null,
  };
  return construirModeloPagos({ ...ins, presupuesto }, { hoy: HOY });
};
const okContrato = (m) => { const v = validarModeloPagos(m); assert.equal(v.ok, true, JSON.stringify(v.errores.slice(0, 3))); return m; };

test("ENMIENDA 2026-10-07: SIN declaración, el veredicto y la línea de tiempo usan lo CALCULADO por el plan, rotulado", () => {
  const m = okContrato(densoSin());
  const k = m.plan.presupuesto.capacidad;
  assert.equal(k.a_deuda.estado, "derivado");
  assert.ok(Number.isInteger(k.a_deuda.centavos) && k.a_deuda.centavos > 0, "el fixture tiene que dejar algo para deuda: si no, la prueba es vacía");
  // El MISMO número por otro camino: lo que va a deuda en el escenario elegido menos las mensualidades.
  const elegido = m.plan.escenarios.find((e) => e.elegido);
  const mensualidades = m.prestamos.reduce((a, p) => a + p.mensualidad.centavos, 0);
  assert.equal(k.a_deuda.centavos, elegido.a_deuda.centavos - mensualidades);

  const v = m.veredicto;
  assert.equal(v.disponible_origen, "calculado");
  assert.equal(v.disponible.estado, "derivado");
  assert.equal(v.disponible.fuente, "modelo");
  assert.equal(v.disponible.centavos, k.a_deuda.centavos);
  assert.match(v.disponible.supuesto, /calculado por el plan al nivel moderado/);
  assert.notEqual(v.cabe, null, "con lo calculado hay veredicto");
  for (const x of v.meses) assert.equal(x.disponible_origen, "calculado");

  const ab = m.plan.horizonte.supuestos[0];
  assert.equal(ab.origen, "calculado");
  assert.equal(ab.valor.centavos, k.a_deuda.centavos);
  assert.ok(m.plan.horizonte.libre_en, "con el abono calculado hay línea de tiempo");
});

test("ENMIENDA 2026-10-07: una declaración GANA sobre lo calculado (disponible y abono)", () => {
  const m = okContrato(densoSin({ disponible: true, abono: true }));
  assert.equal(m.veredicto.disponible_origen, "declarado");
  assert.equal(m.veredicto.disponible.estado, "declarado");
  assert.equal(m.veredicto.disponible.centavos, 4500000);
  assert.equal(m.plan.horizonte.supuestos[0].origen, "declarado");
  assert.equal(m.plan.horizonte.supuestos[0].valor.centavos, 500000);
  // Y lo calculado se sigue diciendo aparte: `ops/pagos.sh declarar` lo muestra antes de preguntar.
  assert.equal(m.plan.presupuesto.capacidad.a_deuda.estado, "derivado");
  // Un mes declarado y otro no: cada uno con su origen.
  const mixto = okContrato(densoSin({ abono: true, presupuesto: presupuestoSint() }));
  assert.equal(mixto.plan.horizonte.supuestos[0].origen, "declarado");
  assert.equal(mixto.veredicto.disponible_origen, "calculado");
});

test("ENMIENDA 2026-10-07: SIN ingreso completo, HUECO nombrado (`ingreso-incompleto`), jamás relleno", () => {
  const p = presupuestoSint();
  p.participantes.push({ nombre: "Dos" }); // un participante sin fila de ingreso
  const m = okContrato(densoSin({ presupuesto: p }));
  const v = m.veredicto;
  assert.equal(v.disponible_origen, null);
  assert.deepEqual([v.disponible.centavos, v.disponible.motivo], [null, "ingreso-incompleto"]);
  assert.ok(v.disponible.glosa);
  assert.equal(v.cabe, null);
  assert.equal(v.motivo, "sin-disponible-declarado");
  const h = m.plan.horizonte;
  assert.deepEqual([h.supuestos[0].origen, h.supuestos[0].valor.motivo, h.motivo, h.libre_en], [null, "ingreso-incompleto", "ingreso-incompleto", null]);
  assert.equal(m.plan.presupuesto.capacidad.a_deuda.motivo, "ingreso-incompleto");
});

test("ENMIENDA 2026-10-07: un mes a MEDIO INGERIR en el promedio deja el hueco (lo que sobra saldría alto)", () => {
  const p = presupuestoSint();
  p.gasto_por_mes["2026-08"] = { ...p.gasto_por_mes["2026-08"], n: 10, necesario: 200000 };
  const m = okContrato(densoSin({ presupuesto: p }));
  assert.deepEqual(m.plan.presupuesto.ventana.a_medio_ingerir, ["2026-08"]);
  assert.deepEqual([m.veredicto.disponible.centavos, m.veredicto.disponible.motivo], [null, "ventana-a-medio-ingerir"]);
  assert.equal(m.plan.horizonte.supuestos[0].valor.motivo, "ventana-a-medio-ingerir");
});

test("ENMIENDA 2026-10-07: cuando NO SOBRA, el veredicto juzga con ese piso (no un cero callado) y no hay abono que simular", () => {
  const p = presupuestoSint();
  p.ingresos[0].neto_centavos = 1000000;
  const m = okContrato(densoSin({ presupuesto: p }));
  const k = m.plan.presupuesto.capacidad.a_deuda;
  assert.ok(k.centavos <= 0);
  assert.equal(k.motivo, "no-sobra");
  assert.equal(m.veredicto.disponible_origen, "calculado");
  assert.equal(m.veredicto.disponible.centavos, k.centavos);
  assert.equal(m.veredicto.cabe, false);
  assert.deepEqual([m.plan.horizonte.supuestos[0].valor.motivo, m.plan.horizonte.motivo], ["no-sobra", "no-sobra"]);
});

test("ENMIENDA 2026-10-07 en la vista: el veredicto dice «por lo calculado» y el renglón dice de dónde salió", () => {
  const m = densoSin();
  for (const montos of [true, false]) {
    const h = renderPagos(m, { montos });
    assert.match(h, /ALCANZA[^<]*— por lo calculado|NO ALCANZA[^<]*— por lo calculado/);
    assert.match(h, /calculado por el plan \(nivel moderado, por defecto\); fíjalo en la Mac, en el tablero, con «Fijar … como mi nivel»/);
    assert.ok(h.includes(nombreDeCifra("sobra-tras-mensualidades", { mayuscula: true })), "el nombre sale de nombres-del-hogar");
    assert.match(h, /elígelo en la Mac, en el tablero, con «Fijar … como mi nivel»/);
    if (!montos) assert.doesNotMatch(h, /\$\d/, "la página enmascarada no lleva un solo monto");
  }
  const dec = renderPagos(densoSin({ disponible: true, abono: true }), { montos: true });
  assert.doesNotMatch(dec, /por lo calculado/, "con lo declarado, el veredicto no se rotula calculado");
  assert.match(dec, /declarado; cámbialo en la Mac, al final de «Tu registro», en «Para quien mantiene la app»/);
});

test("ENMIENDA 2026-10-07: `calendario-pagos --cortes` sigue SÓLO con lo declarado (no importa el plan)", () => {
  const src = readFileSync(join(RAIZ, "scripts", "calendario-pagos.mjs"), "utf8");
  assert.doesNotMatch(src, /plan-ahorro|pagos-modelo|disponibleDelModelo|capacidad/);
  const cortes = readFileSync(join(HERE, "cortes-de-pago.mjs"), "utf8");
  assert.doesNotMatch(cortes, /plan-ahorro|capacidad/);
});

// ── D6 = (a): el colchón del `ModeloPagos` lee la meta `colchon` (M4 de metas) ───────────────
// La cáscara trae las metas y lo que mide su avance; el modelo vuelve Celda el objetivo (declarado
// si lo pone la meta, derivado si es la regla), lo apartado y lo que falta, y DICE quién manda.

const conHorizonte = (horizonte) => {
  const ins = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  return construirModeloPagos({ ...ins, presupuesto: presupuestoSint(), ...(horizonte ? { horizonte } : {}) }, { hoy: HOY });
};
const META_SINT = { etiqueta: "colchon", target_centavos: 654300, deadline: null, orden: null, depende_de: null, estado: "activa", cuenta: "ahorro-sint" };

test("D6 en el modelo: SIN meta, el colchón es la regla (derivado) y lo DICE con su motivo glosado; el contrato lo acepta", () => {
  const c = okContrato(conHorizonte(null)).plan.presupuesto.colchon;
  assert.deepEqual([c.fuente, c.meta, c.motivo], ["regla", null, "sin-meta-colchon"]);
  assert.match(c.glosa, /no hay una meta llamada «colchon»/);
  assert.equal(c.objetivo.estado, "derivado");
  assert.deepEqual([c.apartado.estado, c.apartado.motivo], ["sin-dato", "sin-meta-colchon"]);
  assert.equal(c.falta_previo.centavos, c.previo.centavos, "sin meta, el previo entero: como siempre");
  assert.match(renderPagos(conHorizonte(null), { montos: true }), /Regla escrita: no hay una meta llamada «colchon»/);
});

test("D6 en el modelo: CON meta, el objetivo es DECLARADO (la palabra del capitán), lo apartado es la celda de M2 y la vista nombra la meta", () => {
  const m = okContrato(conHorizonte({ metas: [META_SINT], cuentas: [{ etiqueta: "ahorro-sint", institucion: "banco-sint", saldo_centavos: 100000 }], filas: [] }));
  const c = m.plan.presupuesto.colchon;
  assert.deepEqual([c.fuente, c.meta, c.motivo, c.glosa], ["meta", "colchon", null, null]);
  assert.deepEqual([c.objetivo.estado, c.objetivo.fuente, c.objetivo.centavos], ["declarado", "declarado", 654300]);
  assert.equal(c.apartado.centavos, 100000);
  assert.equal(c.falta_previo.centavos, Math.max(0, c.previo.centavos - 100000));
  assert.match(m.plan.presupuesto.reglas.colchon, /el objetivo de la meta «colchon»/);
  const h = renderPagos(m, { montos: true });
  assert.match(h, /El objetivo es el de tu meta <b>colchon<\/b>; ya apartado:/);
  // Sin montos no queda un centavo del colchón (la proyección borra toda clave `centavos`).
  const sm = proyectarSinMontos(m).plan.presupuesto.colchon;
  for (const k of ["previo", "objetivo", "apartado", "falta_previo"]) assert.equal("centavos" in sm[k], false, k);
});

test("D6: el contrato es FAIL-CLOSED sobre quién manda en el colchón", () => {
  const m = conHorizonte(null);
  const fuera = structuredClone(m); fuera.plan.presupuesto.colchon.fuente = "la-mia";
  assert.ok(validarModeloPagos(fuera).errores.some((e) => e.ruta === "plan.presupuesto.colchon.fuente"));
  const muda = structuredClone(m); muda.plan.presupuesto.colchon.motivo = null;
  assert.ok(validarModeloPagos(muda).errores.some((e) => e.ruta === "plan.presupuesto.colchon.motivo"), "la regla sin su porqué es un silencio");
  const sinNombre = okContrato(conHorizonte({ metas: [META_SINT], cuentas: [], filas: [] }));
  const anon = structuredClone(sinNombre); anon.plan.presupuesto.colchon.meta = null;
  assert.ok(validarModeloPagos(anon).errores.some((e) => e.ruta === "plan.presupuesto.colchon.meta"));
  const sinApartado = structuredClone(m); delete sinApartado.plan.presupuesto.colchon.apartado;
  assert.ok(validarModeloPagos(sinApartado).errores.some((e) => e.ruta === "plan.presupuesto.colchon.apartado"));
});

test("D6 en la cáscara: las metas, las cuentas y los movimientos LIGADOS a una meta, sin descripción; sin metas no se leen movimientos", () => {
  const dir = temporal();
  try {
    const ruta = join(dir, "l.sqlite");
    sembrar(ruta);
    const vacio = openLedger(ruta);
    assert.deepEqual(insumosDePagos({ db: vacio, hoy: HOY }).horizonte, { metas: [], cuentas: [], filas: null });
    vacio.close();
    const db = openLedger(ruta);
    db.prepare("INSERT INTO cuenta (etiqueta, institucion, saldo_centavos, sesion_id) VALUES (?,?,?,?)").run("ahorro-sint", "banco-sint", 250000, "s1");
    db.prepare("INSERT INTO meta (etiqueta, target_centavos, estado, cuenta, sesion_id) VALUES (?,?,?,?,?)").run("colchon", 900000, "activa", "ahorro-sint", "s1");
    const h = insumosDePagos({ db, hoy: HOY }).horizonte;
    assert.deepEqual(h.metas.map((x) => [x.etiqueta, x.target_centavos, x.cuenta]), [["colchon", 900000, "ahorro-sint"]]);
    assert.deepEqual(h.cuentas.map((x) => [x.etiqueta, x.saldo_centavos]), [["ahorro-sint", 250000]]);
    assert.ok(Array.isArray(h.filas) && h.filas.every((f) => Object.keys(f).sort().join() === "meta,monto_centavos"));
    const c = construirModeloPagos(insumosDePagos({ db, hoy: HOY }), { hoy: HOY }).plan.presupuesto;
    // Sin gasto medido no hay colchón que contar (la regla y la meta necesitan lo necesario del mes).
    assert.equal(c.colchon, null);
    db.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
