// Tests de E6 — el DÍA DE PAGO de un préstamo y de un gasto fijo (SPEC-tablero§14-H D4, migración
// 0040; PR 2 de SPEC-finanzas§documentos-PR). La promesa que se falsea:
//   · la columna entra por la puerta auditada (`set-prestamo`/`set-gasto-fijo --dia-pago`, 1..31) y
//     una re-proyección no la vacía;
//   · un préstamo CON día sale de «sin fecha» SÓLO porque ENTRA a sus ventanas, con su mensualidad
//     programada: salir sin sumar sería un verde liso por el otro lado;
//   · lo calculado reintegra esa mensualidad (ya la había descontado) y un pago marcado de un préstamo
//     con día sigue la regla de la tarjeta: E − P ≤ D − P, sin doble conteo.
//
// TODOS LOS VALORES SON FICTICIOS: etiquetas de fantasía y montos redondos. Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  diaDePago, cortesDePrestamo, deudasSinFecha, planDeCortes, mensualidadDeCortesDesde, MOTIVOS_DE_MONTO, glosaDeMonto,
} from "./cortes-de-pago.mjs";
import { atribucionDePago, efectosDePagos } from "./pago-hecho.mjs";
import { construirModeloPagos, reintegroDeMensualidades, disponibleDelModelo } from "./pagos-modelo.mjs";
import { validarModeloPagos } from "./pagos-contrato.mjs";
import { openLedger, leerPrestamos, leerGastosFijos } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const T = (etiqueta, o = {}) => ({ etiqueta, saldo_centavos: 100000, limite_centavos: 500000, tasa: "36", corte: 5, pago: 15, ...o });
const P = (etiqueta, o = {}) => ({ etiqueta, monto_centavos: 1200000, plazo: "12", tasa: "0", ...o });
const medido = (centavos) => ({ centavos, fuente: "estado-de-cuenta" });

// ── la forma del día ────────────────────────────────────────────────────────────────────────

test("diaDePago: un entero 1..31 o null — lo que no es un día no se redondea a uno", () => {
  for (const v of [1, 15, 31, "7", " 28 "]) assert.equal(diaDePago(v), Number(String(v).trim()));
  for (const v of [0, 32, -1, 15.5, "quince", "", null, undefined]) assert.equal(diaDePago(v), null, String(v));
});

// ── el préstamo con día entra a sus ventanas ────────────────────────────────────────────────

test("un préstamo CON día sale de «sin fecha» porque ENTRA: un vencimiento por mes con su mensualidad", () => {
  const p = P("prestamo-sint", { dia_pago: 20 });
  assert.deepEqual(deudasSinFecha({ prestamos: [p] }), []);
  assert.deepEqual(deudasSinFecha({ prestamos: [P("otro-sint")] }).map((d) => d.motivo), ["prestamo-sin-dia-de-pago"]);
  const plan = planDeCortes({
    tarjetas: [], prestamos: [p], hoy: "2026-10-06", hasta: "2026-12-31",
    mensualidadPorPrestamo: { "prestamo-sint": { centavos: 100000, restantes: 10 } },
    disponiblePorMes: { "2026-10": 100000, "2026-11": 99999 },
  });
  assert.equal(plan.alcance.completo, true);
  assert.deepEqual(plan.cortes.map((c) => [c.fecha, c.entidad, c.pago_centavos, c.motivo]), [
    ["2026-10-20", "prestamo", 100000, "mensualidad-programada"],
    ["2026-11-20", "prestamo", 100000, "mensualidad-programada"],
    ["2026-12-20", "prestamo", 100000, "mensualidad-programada"],
  ]);
  const [oct, nov, dic] = plan.ventanas;
  assert.deepEqual([oct.exigido_centavos, oct.cabe], [100000, true]);
  assert.deepEqual([nov.exigido_centavos, nov.cabe], [100000, false], "la mensualidad pesa en su ventana: con un centavo menos, NO cabe");
  assert.equal(dic.motivo, "sin-disponible-declarado");
  // los números del resumen son de TARJETAS: un préstamo no es «deuda total de tarjetas»
  assert.deepEqual([plan.resumen.n_tarjetas_con_fecha, plan.resumen.deuda_total_centavos, plan.resumen.n_prestamos_con_fecha], [0, 0, 1]);
});

test("sin mensualidad calculable el vencimiento EXISTE y su monto se NIEGA: la ventana queda incompleta, jamás un cero", () => {
  const plan = planDeCortes({ prestamos: [P("prestamo-sint", { dia_pago: 20 })], hoy: "2026-10-06", hasta: "2026-10-31", disponiblePorMes: { "2026-10": 999999 } });
  assert.deepEqual(plan.cortes.map((c) => [c.fecha, c.pago_centavos, c.motivo]), [["2026-10-20", null, "prestamo-sin-mensualidad"]]);
  assert.deepEqual([plan.ventanas[0].cabe, plan.ventanas[0].motivo], [null, "exigido-incompleto"]);
  assert.equal(glosaDeMonto("prestamo-sin-mensualidad"), MOTIVOS_DE_MONTO["prestamo-sin-mensualidad"]);
});

test("los vencimientos se cortan en `restantes`, un 31 cae al último día real del mes, y lo pagado baja SU vencimiento (piso 0)", () => {
  const cs = cortesDePrestamo(P("prestamo-sint", { dia_pago: 31 }), {
    hoy: "2026-10-06", hasta: "2027-03-31", mensualidad: { centavos: 50000, restantes: 2 },
    pagadoPorFecha: { "2026-10-31": 80000, "2026-09-30": 50000 },
  });
  assert.deepEqual(cs.map((c) => [c.fecha, c.pago_bruto_centavos, c.pagado_centavos, c.pago_centavos, c.vigente]), [
    ["2026-10-31", 50000, 80000, 0, true],
    ["2026-11-30", 50000, 0, 50000, false],
  ]);
  assert.deepEqual(cortesDePrestamo(P("x", { dia_pago: null }), { hoy: "2026-10-06", hasta: "2026-12-31" }), []);
});

test("una tarjeta y un préstamo con la MISMA etiqueta no se prestan el resumen ni lo pagado", () => {
  const plan = planDeCortes({
    tarjetas: [T("Coche", { pago: 20 })], prestamos: [P("Coche", { dia_pago: 20 })],
    hoy: "2026-10-06", hasta: "2026-10-31",
    diferidoPorEtiqueta: { Coche: medido(0) },
    mensualidadPorPrestamo: { Coche: { centavos: 30000, restantes: 5 } },
    pagadoCortePorEtiqueta: { Coche: 40000 },
  });
  const porEntidad = Object.fromEntries(plan.cortes.map((c) => [c.entidad, c.pago_centavos]));
  assert.deepEqual(porEntidad, { tarjeta: 60000, prestamo: 30000 });
  assert.equal(plan.resumen.exigido_vigente_centavos, 60000, "«a pagar en el corte vigente» es de tarjetas");
  assert.equal(plan.ventanas[0].exigido_centavos, 90000);
});

test("mensualidadDeCortesDesde: la mensualidad de los compromisos; un préstamo sin horizonte conserva su monto sin cortar vencimientos", () => {
  const m = mensualidadDeCortesDesde({
    compromisos: [{ origen: "prestamo", etiqueta: "a", mensual_centavos: 100, restantes: 3 }, { origen: "msi", etiqueta: "x", mensual_centavos: 9 }],
    sinHorizonte: [{ origen: "prestamo", etiqueta: "b", motivo: "sin-ancla", mensual_centavos: 200 }, { origen: "prestamo", etiqueta: "c", motivo: "plazo-invalido" }],
  });
  assert.deepEqual(m, { a: { centavos: 100, restantes: 3 }, b: { centavos: 200, restantes: null }, c: { centavos: null, restantes: null } });
});

// ── «ya lo pagué»: con día, la regla de la tarjeta ──────────────────────────────────────────

test("la atribución: un préstamo y un gasto fijo CON día pagan su primer vencimiento ≥ la fecha; sin día, su mes", () => {
  assert.deepEqual(atribucionDePago({ entidad: "prestamo", fecha: "2026-10-21" }, { dia_pago: 20 }), { vencimiento: "2026-11-20", mes: "2026-11" });
  assert.deepEqual(atribucionDePago({ entidad: "gasto_fijo", fecha: "2026-10-01" }, { dia_pago: 1 }), { vencimiento: "2026-10-01", mes: "2026-10" });
  assert.deepEqual(atribucionDePago({ entidad: "prestamo", fecha: "2026-10-21" }, { dia_pago: null }), { vencimiento: null, mes: "2026-10" });
  // el día de un préstamo NO es `pago` (ése es el de la tarjeta)
  assert.deepEqual(atribucionDePago({ entidad: "prestamo", fecha: "2026-10-21" }, { pago: 20 }), { vencimiento: null, mes: "2026-10" });
});

test("efectos: un préstamo con día cuyo vencimiento el plan LISTA baja ESE vencimiento y sale ENTERO, aun contra lo calculado", () => {
  const ev = (o) => ({ id: 1, entidad: "prestamo", etiqueta: "Auto", fecha: "2026-10-05", centavos: 300000, estado: "sin-carril", ...o });
  const ref = () => ({ tipo: "tecleada", fecha: "2026-09-15" });
  const conDia = ev({ vencimiento: "2026-10-12", mes: "2026-10" });
  const r = efectosDePagos({ evaluaciones: [conDia], referenciaDeDeuda: ref, origenPorMes: { "2026-10": "calculado" }, mensualidadPorPrestamo: { Auto: 200000 }, hoy: "2026-10-06" });
  assert.deepEqual(r.pagadoVencimientoPorPrestamo, { Auto: { "2026-10-12": 300000 } });
  assert.equal(r.pagadoPorMes["2026-10"], 300000, "la mensualidad está en lo exigido y reintegrada a lo calculado: sale entera");
  // un vencimiento YA PASADO no está en el plan: rige la regla de siempre (sólo el exceso, contra lo calculado)
  const pasado = efectosDePagos({ evaluaciones: [ev({ vencimiento: "2026-10-05", mes: "2026-10" })], referenciaDeDeuda: ref, origenPorMes: { "2026-10": "calculado" }, mensualidadPorPrestamo: { Auto: 200000 }, hoy: "2026-10-06" });
  assert.deepEqual([pasado.pagadoVencimientoPorPrestamo, pasado.pagadoPorMes["2026-10"]], [{}, 100000]);
  // sin `hoy` (el presupuesto, que no mira cortes) también rige la de siempre
  const sinHoy = efectosDePagos({ evaluaciones: [conDia], referenciaDeDeuda: ref, origenPorMes: { "2026-10": "calculado" }, mensualidadPorPrestamo: { Auto: 200000 } });
  assert.deepEqual([sinHoy.pagadoVencimientoPorPrestamo, sinHoy.pagadoPorMes["2026-10"]], [{}, 100000]);
  // TODO O NADA: una cifra sin fecha de referencia no recibe la resta, y entonces no mueve nada
  const ciega = efectosDePagos({ evaluaciones: [conDia], referenciaDeDeuda: () => null, hoy: "2026-10-06" });
  assert.deepEqual([ciega.pagadoVencimientoPorPrestamo, ciega.pagadoPorMes], [{}, {}]);
});

test("E − P ≤ D − P: el préstamo pagado antes de su vencimiento no se cuenta dos veces en el veredicto", () => {
  const base = {
    prestamos: [P("Auto", { dia_pago: 20 })], hoy: "2026-10-06", hasta: "2026-10-31",
    mensualidadPorPrestamo: { Auto: { centavos: 100000, restantes: 5 } }, disponiblePorMes: { "2026-10": 100000 },
  };
  assert.equal(planDeCortes(base).ventanas[0].cabe, true);
  const con = planDeCortes({ ...base, pagadoVencimientoPorPrestamo: { Auto: { "2026-10-20": 100000 } }, pagadoPorMes: { "2026-10": 100000 } });
  assert.deepEqual([con.ventanas[0].exigido_centavos, con.ventanas[0].queda_centavos, con.ventanas[0].cabe], [0, 0, true]);
});

// ── el constructor: el reintegro de lo calculado, la cascada y la agenda ────────────────────

test("reintegro: lo CALCULADO suma la mensualidad de cada préstamo con día que vence en el mes; lo DECLARADO no se toca", () => {
  const prestamos = [P("a", { dia_pago: 10 }), P("b", { dia_pago: 25 }), P("c")];
  const re = reintegroDeMensualidades({
    prestamos, hoy: "2026-10-15", hasta: "2026-11-30",
    mensualidadPorPrestamo: { a: { centavos: 1000, restantes: 9 }, b: { centavos: 300, restantes: 1 }, c: { centavos: 7, restantes: 9 } },
  });
  // octubre: «a» ya venció (10 < 15) y no está en el plan; «b» sí. Noviembre: «a»; «b» terminó.
  assert.deepEqual(re, { "2026-10": 300, "2026-11": 1000 });
  const d = disponibleDelModelo({ declarados: { "2026-11": 5 }, cap: { centavos: 50 }, desde: "2026-10", hasta: "2026-11", reintegroPorMes: re });
  assert.deepEqual(d.disponiblePorMes, { "2026-10": 350, "2026-11": 5 });
  assert.deepEqual(d.origenDisponible, { "2026-10": "calculado", "2026-11": "declarado" });
});

const denso = (fechados) => {
  const i = JSON.parse(readFileSync(join(RAIZ, "tests", "fixtures", "pagos", "insumos-denso.json"), "utf8"));
  if (fechados) {
    i.prestamos = i.prestamos.map((p, k) => ({ ...p, dia_pago: [12, 28][k] }));
    i.gastos_fijos = i.gastos_fijos.map((g) => ({ ...g, dia_pago: 1 }));
  }
  const m = construirModeloPagos(i, { hoy: i._hoy });
  const v = validarModeloPagos(m);
  assert.equal(v.ok, true, JSON.stringify(v.errores.slice(0, 3)));
  return m;
};

test("el ModeloPagos: con día, el préstamo entra al veredicto, a la cascada y a la agenda; el gasto fijo, a la agenda", () => {
  const sin = denso(false);
  const con = denso(true);
  assert.equal(sin.veredicto.sin_fecha.some((d) => d.entidad === "prestamo"), true, "control: sin día, los préstamos están «sin fecha»");
  assert.equal(con.veredicto.sin_fecha.some((d) => d.entidad === "prestamo"), false);
  assert.equal(con.veredicto.alcance_completo, true);
  const delMes = con.veredicto.meses[0].cortes.filter((c) => c.entidad === "prestamo");
  assert.deepEqual(delMes.map((c) => [c.fecha, c.etiqueta]), [["2026-10-12", "Préstamo familiar"], ["2026-10-28", "Crédito del auto"]]);
  const mensualidad = (etq) => con.prestamos.find((p) => p.etiqueta === etq).mensualidad.centavos;
  for (const c of delMes) assert.equal(c.monto.centavos, mensualidad(c.etiqueta), "la MISMA mensualidad que la ficha del préstamo");
  assert.equal(con.veredicto.exigido.centavos - sin.veredicto.exigido.centavos, delMes.reduce((a, c) => a + c.monto.centavos, 0));
  // la cascada cubre las mensualidades antes que los mínimos: su dinero no va a la avalancha
  const paso = con.veredicto.cascada.find((p) => p.paso === "mensualidades");
  assert.deepEqual(paso.items.map((it) => it.etiqueta), delMes.map((c) => c.etiqueta));
  assert.deepEqual(sin.veredicto.cascada.find((p) => p.paso === "mensualidades").items, []);
  // la ficha del préstamo dice su día y ya no dice «sin fecha»
  assert.deepEqual(con.prestamos.map((p) => [p.dia_pago, p.sin_fecha, p.sin_fecha_motivo]), [[12, false, null], [28, false, null]]);
  // la agenda: el familiar vence dentro de la ventana; la renta con día deja «sin fecha»
  assert.ok(con.agenda.eventos.some((e) => e.entidad === "prestamo" && e.clase === "limite" && e.fecha === "2026-10-12" && Number.isInteger(e.monto.centavos)));
  assert.equal(con.agenda.sin_fecha.some((d) => d.entidad === "gasto_fijo"), false);
  assert.equal(sin.agenda.sin_fecha.some((d) => d.entidad === "gasto_fijo"), true);
  assert.deepEqual(con.necesarios.map((n) => n.fecha), ["2026-11-01", "2026-11-01"]);
});

// ── la puerta: set-prestamo / set-gasto-fijo --dia-pago ─────────────────────────────────────

function correr(dir, sub, args) {
  const full = [CLI, sub, ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    return { code: 0, salida: execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "dia-pago-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const leer = (dir) => {
  const db = openLedger(join(dir, "l.sqlite"));
  try { return { p: leerPrestamos(db), g: leerGastosFijos(db) }; } finally { db.close(); }
};

test("set-prestamo / set-gasto-fijo --dia-pago: el día llega al ledger y otra escritura NO lo vacía", () => {
  conDir((dir) => {
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "sint-p", "--monto", "100", "--plazo", "12", "--dia-pago", "15"]).code, 0);
    assert.equal(correr(dir, "set-gasto-fijo", ["--etiqueta", "sint-g", "--monto", "10", "--dia-pago", "31"]).code, 0);
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "sint-p", "--tasa", "5"]).code, 0);
    const { p, g } = leer(dir);
    assert.deepEqual(p.map((x) => [x.etiqueta, x.dia_pago, x.tasa]), [["sint-p", 15, "5"]]);
    assert.deepEqual(g.map((x) => [x.etiqueta, x.dia_pago]), [["sint-g", 31]]);
  });
});

test("--dia-pago fuera de 1..31 se RECHAZA nombrado y no escribe nada (leak-safe: la categoría, jamás el valor)", () => {
  conDir((dir) => {
    assert.equal(correr(dir, "set-prestamo", ["--etiqueta", "sint-p", "--monto", "100", "--dia-pago", "15"]).code, 0);
    for (const malo of ["0", "32", "quince", "15.5"]) {
      for (const sub of ["set-prestamo", "set-gasto-fijo"]) {
        const r = correr(dir, sub, ["--etiqueta", sub === "set-prestamo" ? "sint-p" : "sint-g", "--dia-pago", malo]);
        assert.equal(r.code, 1, `${sub} ${malo}: ${r.salida}`);
        assert.match(r.salida, /valor-invalido-para-dia_pago/);
        assert.equal(r.salida.includes(`=${malo}`), false);
      }
    }
    const { p, g } = leer(dir);
    assert.deepEqual([p.map((x) => x.dia_pago), g.length], [[15], 0]);
  });
});

test("un libro de ANTES de la migración 0040 se sigue leyendo: el día sale null, no un error", () => {
  const db = openLedger(":memory:");
  db.exec("CREATE TABLE prestamo (id INTEGER PRIMARY KEY, etiqueta TEXT, participante_id INTEGER, monto_centavos INTEGER, plazo TEXT, tasa TEXT, prioritaria INTEGER, sesion_id TEXT)");
  db.exec("CREATE TABLE gasto_fijo (id INTEGER PRIMARY KEY, etiqueta TEXT, monto_centavos INTEGER, clase_flujo TEXT, cuenta_destino TEXT, sesion_id TEXT)");
  db.prepare("INSERT INTO prestamo (etiqueta, prioritaria) VALUES (?, ?)").run("viejo", 1);
  db.prepare("INSERT INTO gasto_fijo (etiqueta) VALUES (?)").run("viejo");
  assert.deepEqual(leerPrestamos(db).map((x) => [x.etiqueta, x.prioritaria, x.dia_pago]), [["viejo", 1, null]]);
  assert.deepEqual(leerGastosFijos(db).map((x) => [x.etiqueta, x.dia_pago]), [["viejo", null]]);
});
