// Tests de emparejar — el PAR de traspasos (D1) y la LIGADURA MSI (D3), recibo 0236.
// node:test, sin deps. Filas SINTÉTICAS: importes redondos inventados, ninguna forma real copiada.
//
// Correr: node --test scripts/lib/emparejar.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { VENTANA_DIAS_PAR, emparejarTraspasos, ligarParcialidades, aplicarEstructura } from "./emparejar.mjs";
import { categorizar } from "./categorizar.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tax = JSON.parse(readFileSync(join(ROOT, "taxonomy.json"), "utf8"));
const DEB = "_cuentas/banco-sintetico/cheques";
const DEB2 = "_cuentas/banco-sintetico/ahorro";
const TAR = "banco-sintetico/tarjeta";
const TAR2 = "otro-sintetico/tarjeta";
const CONV = new Map([[DEB, "activo"], [DEB2, "activo"], [TAR, "deuda"], [TAR2, "deuda"]]);

const mov = (id, fecha, institucion, monto_centavos, descripcion = "MOVIMIENTO SINTETICO", periodo = fecha.slice(0, 7)) =>
  ({ id, fecha, institucion, monto_centavos, descripcion, periodo });

// La base que dejaría la taxonomía, con el mismo `origen` que pone categorizacion-ledger.
function baseDe(filas) {
  return new Map(filas.map((f) => {
    const c = categorizar(f.descripcion, tax, { lado: f.monto_centavos < 0 ? "cargo" : "abono" });
    return [f.id, { categoria: c.categoria, meta: c.meta, regla: c.regla, origen: c.categoria !== tax.sin_categoria ? "taxonomia" : c.ladoContradicho ? "lado" : null }];
  }));
}

test("§PAR-1 · el par: mismo importe al centavo, OTRA institución, ≤5 días, unicidad mutua", () => {
  assert.equal(VENTANA_DIAS_PAR, 5);
  const r = emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(2, "2026-03-08", TAR, 50000)], CONV);
  assert.deepEqual(r.pares, [{ salida: 1, entrada: 2, dias: -2 }], "la tarjeta registra el pago antes que la cuenta (§B2-DESFASE)");
  assert.equal(r.ambiguos, 0);
});

test("§PAR-2 · NEGATIVAS: sin par, fuera de ventana, misma institución, importe distinto — no se empareja nada", () => {
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000)], CONV).pares, [], "un traspaso SIN par no se empareja");
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(2, "2026-03-16", TAR, 50000)], CONV).pares, [], "6 días: fuera");
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(2, "2026-03-10", DEB, 50000)], CONV).pares, [], "misma institución");
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(2, "2026-03-10", TAR, 50001)], CONV).pares, [], "un centavo de diferencia");
  // Una salida desde una TARJETA no es origen de traspaso (es una compra).
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", TAR, -50000), mov(2, "2026-03-10", DEB, 50000)], CONV).pares, []);
  // Una institución sin convención (o ambigua) no puede ser origen: fail-closed.
  assert.deepEqual(emparejarTraspasos([mov(1, "2026-03-10", "_cuentas/x/y", -50000), mov(2, "2026-03-10", TAR, 50000)], CONV).pares, []);
});

test("§PAR-3 · UNICIDAD MUTUA sobre el universo entero: dos candidatos no se desempatan", () => {
  // Dos tarjetas reciben el mismo importe: la salida tiene DOS candidatos.
  const r = emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(2, "2026-03-10", TAR, 50000), mov(3, "2026-03-11", TAR2, 50000)], CONV);
  assert.deepEqual(r.pares, []);
  assert.equal(r.ambiguos, 1);
  assert.deepEqual([r.salidasAmbiguas, r.entradasAmbiguas], [[1], [2, 3]], "las ambiguas, por id (las cuenta `formas`)");
  // Dos salidas compiten por UNA entrada: ninguna la gana.
  const r2 = emparejarTraspasos([mov(1, "2026-03-10", DEB, -50000), mov(4, "2026-03-11", DEB2, -50000), mov(2, "2026-03-10", TAR, 50000)], CONV);
  assert.deepEqual(r2.pares, []);
  assert.equal(r2.ambiguos, 2);
  assert.deepEqual([r2.salidasAmbiguas, r2.entradasAmbiguas], [[1, 4], [2]]);
});

test("§PAR-4 · la DOMICILIACIÓN es pago de deuda SÓLO con par hacia una DEUDA; sin par sigue sin categoría", () => {
  const filas = [
    mov(1, "2026-03-10", DEB, -50000, "DOMICILIACION PAGO SERVICIO SINTETICO"),
    mov(2, "2026-03-09", TAR, 50000, "SU PAGO GRACIAS SINTETICO"),
    mov(3, "2026-04-10", DEB, -70000, "DOMICILIACION PAGO SERVICIO SINTETICO"), // sin par
  ];
  const base = baseDe(filas);
  assert.equal(base.get(1).categoria, "sin-categoria", "por texto la domiciliación no es nada");
  const r = aplicarEstructura({ filas, base, tax, convenciones: CONV });
  assert.deepEqual(r.porId.get(1), { categoria: "mecanica.pago-deuda", meta: "pagar-deuda", regla: `par:${TAR}`, origen: "par" });
  assert.equal(r.porId.has(3), false, "una domiciliación SIN par no es traspaso: mañana puede ser la luz");
  assert.equal(r.porId.has(2), false, "el abono ya era pago de deuda por su forma: no se reescribe");
  assert.equal(r.paresAplicados, 1);
});

test("§PAR-5 · un par hacia una CUENTA no hace pago de deuda; un par sin la FORMA tampoco", () => {
  const haciaCuenta = [mov(1, "2026-03-10", DEB, -50000, "DOMICILIACION PAGO SERVICIO SINTETICO"), mov(2, "2026-03-10", DEB2, 50000, "ABONO SINTETICO")];
  assert.equal(aplicarEstructura({ filas: haciaCuenta, base: baseDe(haciaCuenta), tax, convenciones: CONV }).porId.size, 0);
  const sinForma = [mov(1, "2026-03-10", DEB, -50000, "PAGO TRANSFERENCIA SPEI SINTETICO"), mov(2, "2026-03-10", TAR, 50000, "SU PAGO SINTETICO")];
  assert.equal(aplicarEstructura({ filas: sinForma, base: baseDe(sinForma), tax, convenciones: CONV }).porId.size, 0,
    "un SPEI con par sigue POR DECLARAR: sin la forma, el par solo es coincidencia de baja confianza");
});

test("§PAR-6 · lo que el capitán categorizó (regla local, override) NO lo toca la estructura", () => {
  const filas = [mov(1, "2026-03-10", DEB, -50000, "DOMICILIACION PAGO SERVICIO SINTETICO"), mov(2, "2026-03-09", TAR, 50000, "SU PAGO SINTETICO")];
  const base = baseDe(filas);
  base.set(1, { categoria: "gasto.servicios", meta: null, regla: "local:1", origen: "local" });
  assert.equal(aplicarEstructura({ filas, base, tax, convenciones: CONV }).porId.has(1), false);
  // Y la ligadura tampoco: una cuota que el capitán mandó a parcialidad por regla local se queda.
  const msi = [parc(3, "2026-02", 33333), dif(9, "2026-02", 100000)];
  const baseMsi = baseDe(msi);
  baseMsi.set(3, { categoria: "gasto.msi-parcialidad", meta: "pagar-deuda", regla: "local:1", origen: "local" });
  assert.equal(aplicarEstructura({ filas: msi, base: baseMsi, tax, convenciones: CONV }).porId.has(3), false);
  // Control: la MISMA cuota sin la marca local sí se liga (si no, el assert de arriba sería vacuo).
  assert.equal(aplicarEstructura({ filas: msi, base: baseDe(msi), tax, convenciones: CONV }).porId.get(3).categoria, "mecanica.pago-msi");
});

const parc = (id, periodo, monto, inst = TAR) => mov(id, `${periodo}-15`, inst, -monto, "COMPRA SINTETICA MESES EN AUTOMATICO");
const dif = (id, periodo, monto, inst = TAR) => mov(id, `${periodo}-12`, inst, monto, "SINTETICO MONTO A DIFERIR MESES EN AUTOMATICO");

test("§MSI-1 · la ligadura tolera (N−1)¢: tres cuotas de una compra que no divide exacto", () => {
  // 1000.00 a 3 meses: cuotas de 333.33 (y la división reparte los centavos).
  const r = ligarParcialidades([parc(1, "2026-02", 33333), parc(2, "2026-03", 33333), parc(3, "2026-04", 33334)], [dif(9, "2026-02", 100000)], [3]);
  assert.deepEqual(r.ligas.map((l) => l.parcialidad), [1, 2, 3]);
  assert.ok(r.ligas.every((l) => l.diferimiento === 9 && l.plazo === 3));
  assert.equal(r.cubiertos, 1);
});

test("§MSI-2 · NEGATIVAS: N¢ de más, diferimiento POSTERIOR, otra institución — no se liga", () => {
  assert.equal(ligarParcialidades([parc(1, "2026-02", 33334)], [dif(9, "2026-02", 100000)], [3]).ligas.length, 1, "3·33334 = 100002: 2¢ = (N−1)¢, entra");
  assert.equal(ligarParcialidades([parc(1, "2026-02", 33332)], [dif(9, "2026-02", 100000)], [3]).ligas.length, 0, "3·33332 = 99996: 4¢ > (N−1)¢, NO entra");
  // El borde EXACTO: N¢ de diferencia no entra (la tolerancia es N−1, no N).
  assert.equal(ligarParcialidades([parc(1, "2026-02", 33332)], [dif(9, "2026-02", 99999)], [3]).ligas.length, 0, "3·33332 = 99996 contra 99999: 3¢ = N¢, NO entra");
  assert.equal(ligarParcialidades([parc(1, "2026-02", 33333)], [dif(9, "2026-03", 99999)], [3]).ligas.length, 0, "el diferimiento no puede ser posterior a su cuota");
  assert.equal(ligarParcialidades([parc(1, "2026-02", 33333)], [dif(9, "2026-02", 99999, TAR2)], [3]).ligas.length, 0, "mismo emisor");
});

test("§MSI-3 · un diferimiento acepta a lo sumo N cuotas, y una por periodo", () => {
  const r = ligarParcialidades(
    [parc(1, "2026-02", 10000), parc(2, "2026-02", 10000), parc(3, "2026-03", 10000), parc(4, "2026-04", 10000), parc(5, "2026-05", 10000)],
    [dif(9, "2026-02", 30000)], [3]);
  assert.deepEqual(r.ligas.map((l) => l.parcialidad), [1, 3, 4], "la segunda del mismo periodo y la cuarta cuota no ligan");
  assert.deepEqual(r.sinLigar, [2, 5]);
});

test("§MSI-4 · se liga al diferimiento MÁS ANTIGUO con capacidad (dos planes del mismo importe)", () => {
  const r = ligarParcialidades([parc(1, "2026-03", 10000), parc(2, "2026-03", 10000)], [dif(8, "2026-01", 30000), dif(9, "2026-02", 30000)], [3]);
  assert.deepEqual(r.ligas.map((l) => [l.parcialidad, l.diferimiento]), [[1, 8], [2, 9]]);
});

test("§MSI-5 · MSI SIN diferimiento en el ledger SIGUE siendo gasto.msi-parcialidad (la compra nunca se contó)", () => {
  const filas = [parc(1, "2026-02", 33333), parc(2, "2026-02", 50000), dif(9, "2026-02", 100000)];
  const base = baseDe(filas);
  assert.equal(base.get(1).categoria, "gasto.msi-parcialidad");
  assert.equal(base.get(9).categoria, "mecanica.msi-diferimiento");
  const r = aplicarEstructura({ filas, base, tax, convenciones: CONV });
  assert.deepEqual(r.porId.get(1), { categoria: "mecanica.pago-msi", meta: "pagar-deuda", regla: "liga:3", origen: "ligadura" });
  assert.equal(r.porId.has(2), false, "la cuota sin diferimiento que la explique no desaparece del gasto");
  assert.equal(r.ligadas, 1);
  assert.equal(r.sinLigar, 1);
});

test("FUGA §EST · de la estructura salen ids, categorías, carpetas y conteos — jamás un importe", () => {
  const filas = [mov(1, "2026-03-10", DEB, -123456, "DOMICILIACION PAGO SERVICIO SINTETICO"), mov(2, "2026-03-09", TAR, 123456, "SU PAGO SINTETICO"), parc(3, "2026-02", 33333), dif(9, "2026-02", 100000)];
  const r = aplicarEstructura({ filas, base: baseDe(filas), tax, convenciones: CONV });
  const s = JSON.stringify({ ...r, porId: [...r.porId] });
  assert.ok(!/123456|33333|100000/.test(s), "un importe salió de la estructura");
  assert.ok(!s.includes("SINTETICO"), "una descripción salió de la estructura");
});
