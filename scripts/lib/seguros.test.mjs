// Contrato puro de SPEC-finanzas§documentos-5. Material enteramente sintético.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAMPOS_SEGURO, validarSeguro, primaMensualizada, vigenciaDeSeguro, vencimientosDePrima,
} from "./seguros.mjs";

const base = {
  etiqueta: "poliza-sintetica",
  tipo: "vida",
  estado: "contratado",
  prima_centavos: 120000,
  periodicidad_pago: "anual",
  vigencia_desde: "2026-01-01",
  vigencia_hasta: "2026-12-31",
};

test("CAMPOS_SEGURO es la tabla única campo → columna → tipo → bandera", () => {
  assert.deepEqual(CAMPOS_SEGURO.prima,
    { columna: "prima_centavos", tipo: "monto", bandera: "prima" });
  assert.deepEqual(CAMPOS_SEGURO.periodicidad_pago,
    { columna: "periodicidad_pago", tipo: "texto", bandera: "periodicidad-pago" });
  assert.equal(Object.keys(CAMPOS_SEGURO).length, 12);
});

test("SABOTAJE prima sin periodicidad: NIEGA, nunca cae a mensual", () => {
  assert.deepEqual(primaMensualizada({ prima_centavos: 120000 }),
    { ok: false, motivo: "sin-periodicidad" });
  assert.deepEqual(primaMensualizada(base),
    { ok: true, centavos: 10000, ocurrencias_anuales: 1 });
});

test("SABOTAJE no-contratado con prima: validarSeguro lo rechaza", () => {
  const r = validarSeguro({ ...base, estado: "no-contratado" });
  assert.equal(r.ok, false);
  assert.ok(r.errores.includes("estado-con-prima"));
});

test("vigenciaDeSeguro distingue vigente, por-vencer, vencido y sin-vigencia", () => {
  assert.equal(vigenciaDeSeguro(base, "2026-06-01").estado, "vigente");
  assert.equal(vigenciaDeSeguro(base, "2026-12-15").estado, "por-vencer");
  assert.equal(vigenciaDeSeguro(base, "2027-01-01").estado, "vencido");
  assert.equal(vigenciaDeSeguro({ ...base, vigencia_hasta: null }, "2026-06-01").estado, "sin-vigencia");
});

test("vencimientosDePrima produce cada recibo dentro de la vigencia", () => {
  const v = vencimientosDePrima({ ...base, periodicidad_pago: "trimestral" });
  assert.equal(v.ok, true);
  assert.deepEqual(v.vencimientos.map((x) => x.fecha),
    ["2026-01-01", "2026-04-01", "2026-07-01", "2026-10-01"]);
  assert.ok(v.vencimientos.every((x) => x.centavos === 120000));
});
