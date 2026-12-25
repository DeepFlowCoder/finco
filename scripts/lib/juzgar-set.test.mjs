// Tests del JUICIO puro de un `set-*` (`juzgar-set.mjs`, Altas PR 1, recibo 0310). La promesa:
//   · cada guard que `setEntidad` corría sigue negando LO MISMO, ahora desde `juzgarSet`, con la
//     forma con la que la CLI lo dice (`simple` · `con-arreglo` · `saldo-negativo`);
//   · la tasa 0 de un PRÉSTAMO sigue valiendo y la de una tarjeta no (PR 193);
//   · varios importes por STDIN en un acto: con uno, el STDIN es el valor tal cual; con varios, un
//     renglón `bandera=valor` por cada uno, sin faltantes, sobrantes ni repetidos;
//   · «$» se quita y un valor sin «$» sale idéntico; el módulo no toca disco.
//
// TODOS LOS VALORES SON FICTICIOS. Ningún test lee data/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  juzgarSet, formaDeSet, importesDeStdin, normalizarImporte, normalizarImportesDeSet,
  BANDERAS_DE_SET, IMPORTES_POR_STDIN, SET_CON_JSON, ENTIDADES_CON_LIBRO,
} from "./juzgar-set.mjs";
import { CAMPOS_GASTO_FIJO } from "./gasto-fijo.mjs";
import { CAMPOS_SEGURO } from "./seguros.mjs";
import { CAMPOS_INGRESO, CAMPOS_PRESTACION } from "./perfil-laboral.mjs";

const B = {
  ...BANDERAS_DE_SET,
  gasto_fijo: Object.values(CAMPOS_GASTO_FIJO).map((d) => d.bandera),
  seguro: Object.values(CAMPOS_SEGURO).map((d) => d.bandera),
  ingreso: Object.values(CAMPOS_INGRESO).map((d) => d.bandera),
  prestacion: Object.values(CAMPOS_PRESTACION).map((d) => d.bandera),
};
const juzgar = (entidad, a, libro) => juzgarSet(entidad, B[entidad], a, libro);
const niega = (j, errores, forma = "simple") => {
  assert.equal(j.ok, false);
  assert.deepEqual(j.errores, errores);
  assert.equal(j.forma, forma);
};

test("el módulo es PURO: no importa fs, ledger, ni proceso", () => {
  const src = readFileSync(new URL("./juzgar-set.mjs", import.meta.url), "utf8");
  for (const prohibido of [/from\s+["']node:/, /ledger(?:\.mjs|\/)/, /-disco\.mjs/, /process\./]) {
    assert.equal(prohibido.test(src), false, `juzgar-set.mjs no debe tener ${prohibido}`);
  }
});

test("las tablas: gasto fijo suma STDIN y --json (D-R3); los importes conservan su puerta", () => {
  assert.deepEqual(Object.keys(IMPORTES_POR_STDIN).sort(), ["set-cuenta", "set-gasto-fijo", "set-prestamo", "set-tarjeta"]);
  assert.deepEqual([...SET_CON_JSON].sort(), ["set-cuenta", "set-gasto-fijo", "set-prestamo", "set-tarjeta"]);
  for (const [cmd, importes] of Object.entries(IMPORTES_POR_STDIN)) {
    const entidad = cmd.slice(4).replaceAll("-", "_");
    for (const b of importes) assert.ok(BANDERAS_DE_SET[entidad].includes(b), `${b} es bandera de ${entidad}`);
  }
  assert.equal(IMPORTES_POR_STDIN["set-seguro"], undefined, "el seguro sigue con un monto por acto");
});

// ── forma (sin libro) ──────────────────────────────────────────────────────────────────────────
test("etiqueta-requerida y sin-campos, igual que antes", () => {
  niega(juzgar("prestamo", { monto: "100" }), ["etiqueta-requerida"]);
  niega(juzgar("prestamo", { etiqueta: "  ", monto: "100" }), ["etiqueta-requerida"]);
  niega(juzgar("cuenta", { etiqueta: "c" }), ["sin-campos"]);
  niega(juzgar("cuenta", { etiqueta: "c", limite: "5" }), ["sin-campos"], "simple");
});

test("cada campo con su forma: valor-invalido-para-<campo>", () => {
  niega(juzgar("tarjeta", { etiqueta: "t", tasa: "LA_QUE_VISTE" }, {}), ["valor-invalido-para-tasa"]);
  niega(juzgar("tarjeta", { etiqueta: "t", tasa: "0" }, {}), ["valor-invalido-para-tasa"]);
  niega(juzgar("prestamo", { etiqueta: "p", plazo: "0" }), ["valor-invalido-para-plazo"]);
  niega(juzgar("prestamo", { etiqueta: "p", prioritaria: "quizas" }), ["valor-invalido-para-prioritaria"]);
  niega(juzgar("prestamo", { etiqueta: "p", "pago-mensual": "0" }), ["valor-invalido-para-pago_mensual"]);
  niega(juzgar("tarjeta", { etiqueta: "t", "pago-minimo": "-5" }, {}), ["valor-invalido-para-pago_minimo"]);
  niega(juzgar("cuenta", { etiqueta: "c", saldo: "mucho" }), ["valor-invalido-para-saldo"]);
});

test("la tasa 0 de un PRÉSTAMO vale (PR 193); negativa o vacía no", () => {
  assert.equal(juzgar("prestamo", { etiqueta: "p", tasa: "0" }).ok, true);
  niega(juzgar("prestamo", { etiqueta: "p", tasa: "-1" }), ["valor-invalido-para-tasa"]);
});

test("la categoría explicable por entidad se conserva (gasto fijo, seguro)", () => {
  niega(juzgar("gasto_fijo", { etiqueta: "g", "clase-flujo": "entrada-real" }, {}), ["clase-gasto-invalida"]);
  niega(juzgar("seguro", { etiqueta: "s", tipo: "vida-eterna" }, {}), ["tipo-seguro-invalido"]);
});

test("formaDeSet es la primera mitad: devuelve los slots keyed", () => {
  const f = formaDeSet("prestamo", B.prestamo, { etiqueta: "P", monto: "100", "dia-pago": "5" });
  assert.deepEqual(f, { ok: true, respuestas: { "prestamo[P].monto": "100", "prestamo[P].dia_pago": "5" } });
});

// ── con libro ──────────────────────────────────────────────────────────────────────────────────
test("tarjeta: el alta sin carpeta se niega con arreglo; con fila previa no hace falta", () => {
  niega(juzgar("tarjeta", { etiqueta: "t", saldo: "1" }, { previa: {} }), ["institucion-requerida-para-alta"], "con-arreglo");
  assert.equal(juzgar("tarjeta", { etiqueta: "t", saldo: "1" }, { previa: { etiqueta: "t" } }).ok, true);
  assert.equal(juzgar("tarjeta", { etiqueta: "t", saldo: "1", institucion: "x" }, { previa: {} }).ok, true);
});

test("tarjeta: el CAT sin su supuesto se niega sobre la fila RESULTANTE", () => {
  const j = juzgar("tarjeta", { etiqueta: "t", cat: "80" }, { previa: { etiqueta: "t" } });
  assert.equal(j.ok, false);
  assert.equal(j.forma, "simple");
  assert.ok(j.errores.length > 0);
  assert.equal(juzgar("tarjeta", { etiqueta: "t", cat: "80" }, { previa: { etiqueta: "t", cat_supuesto: "sin IVA" } }).ok, true);
});

test("gasto fijo: la cuenta destino es FAIL-CLOSED contra las que existen", () => {
  const a = { etiqueta: "g", "clase-flujo": "transferencia-interna", "cuenta-destino": "ahorro" };
  const j = juzgar("gasto_fijo", a, { previa: {}, cuentas: [] });
  niega(j, ["cuenta-destino-inexistente"], "con-arreglo");
  assert.deepEqual(j.referencias, { ingresos: [], cuentas: [] });
  assert.equal(juzgar("gasto_fijo", a, { previa: {}, cuentas: ["ahorro"] }).ok, true);
});

test("seguro: la ausencia sin prima, y el titular tecleado contra los participantes", () => {
  niega(juzgar("seguro", { etiqueta: "s", tipo: "vida", estado: "no-contratado", prima: "100" }, { previa: {} }), ["estado-con-prima"]);
  niega(juzgar("seguro", { etiqueta: "s", tipo: "vida", estado: "contratado", titular: "Nadie" }, { previa: {}, titulares: ["Uno"] }), ["titular-seguro-inexistente"]);
  assert.equal(juzgar("seguro", { etiqueta: "s", tipo: "vida", estado: "contratado", titular: "Uno" }, { previa: {}, titulares: ["Uno"] }).ok, true);
});

test("ingreso y prestación: coherencia con arreglo y sus referencias", () => {
  const i = juzgar("ingreso", { etiqueta: "i", bruto: "100" }, { previa: {}, ingresos: ["otro"] });
  niega(i, ["modalidad-requerida"], "con-arreglo");
  assert.deepEqual(i.referencias, { ingresos: ["otro"], cuentas: [] });
  const p = juzgar("prestacion", { etiqueta: "p", titular: "nadie", tipo: "vales", "clase-flujo": "reduce-vida", desde: "2026-01" }, { previa: {}, ingresos: ["i"], cuentas: ["c"] });
  niega(p, ["titular-inexistente"], "con-arreglo");
  assert.deepEqual(p.referencias, { ingresos: ["i"], cuentas: ["c"] });
});

test("el SIGNO: un saldo o monto negativo sin --saldo-a-favor se niega y nombra su campo", () => {
  const t = juzgar("tarjeta", { etiqueta: "t", saldo: "-5" }, { previa: { etiqueta: "t" } });
  niega(t, ["saldo-negativo-sin-marca"], "saldo-negativo");
  assert.equal(t.campo, "saldo");
  const p = juzgar("prestamo", { etiqueta: "p", monto: "-5" });
  niega(p, ["saldo-negativo-sin-marca"], "saldo-negativo");
  assert.equal(p.campo, "monto");
  assert.equal(juzgar("tarjeta", { etiqueta: "t", saldo: "-5", "saldo-a-favor": true }, { previa: { etiqueta: "t" } }).ok, true);
});

test("la FUENTE desconocida se niega; la conocida pasa", () => {
  niega(juzgar("cuenta", { etiqueta: "c", saldo: "1", fuente: "me-dijeron" }), ["fuente-invalida"]);
  assert.equal(juzgar("cuenta", { etiqueta: "c", saldo: "1", fuente: "declarado" }).ok, true);
});

test("el ORDEN de siempre: la forma antes que la coherencia, el signo antes que la fuente", () => {
  niega(juzgar("tarjeta", { etiqueta: "t", tasa: "0", fuente: "x" }, { previa: {} }), ["valor-invalido-para-tasa"]);
  niega(juzgar("tarjeta", { etiqueta: "t", saldo: "-1", fuente: "x" }, { previa: {} }), ["institucion-requerida-para-alta"], "con-arreglo");
  niega(juzgar("prestamo", { etiqueta: "p", monto: "-1", fuente: "x" }), ["saldo-negativo-sin-marca"], "saldo-negativo");
});

test("ENTIDADES_CON_LIBRO nombra exactamente las que leen el libro", () => {
  assert.deepEqual([...ENTIDADES_CON_LIBRO].sort(), ["cuenta", "gasto_fijo", "ingreso", "prestacion", "prestamo", "seguro", "tarjeta"]);
});

// ── importes ───────────────────────────────────────────────────────────────────────────────────
test("normalizarImporte quita «$» (y el espacio de alrededor); sin «$» sale IDÉNTICO", () => {
  assert.equal(normalizarImporte("$12,500.00"), "12,500.00");
  assert.equal(normalizarImporte(" $ 12,500.00 "), "12,500.00");
  assert.equal(normalizarImporte("-$1,000"), "-1,000");
  for (const igual of ["12,500.00", " 7 ", "abc", "-5"]) assert.equal(normalizarImporte(igual), igual);
  assert.equal(normalizarImporte(undefined), undefined);
});

test("normalizarImportesDeSet sólo toca las banderas de importe de ese alta", () => {
  const a = { etiqueta: "$x", saldo: "$1", limite: "$2", "pago-minimo": "$3", tasa: "$4" };
  assert.deepEqual(normalizarImportesDeSet("set-tarjeta", a), { etiqueta: "$x", saldo: "1", limite: "2", "pago-minimo": "3", tasa: "$4" });
  assert.deepEqual(normalizarImportesDeSet("set-seguro", { prima: "$1" }), { prima: "$1" });
});

test("UN importe por STDIN: el STDIN recortado ES el valor (lo de siempre)", () => {
  assert.deepEqual(importesDeStdin(["pago-mensual"], "4321.50\n"), { ok: true, valores: { "pago-mensual": "4321.50" } });
  assert.deepEqual(importesDeStdin(["saldo"], "saldo=5\n"), { ok: true, valores: { saldo: "saldo=5" } }, "con uno no se interpreta: lo juzga el campo");
  assert.deepEqual(importesDeStdin(["saldo"], "  \n"), { ok: false, errores: ["monto-stdin-ausente"] });
});

test("VARIOS importes por STDIN: un renglón `bandera=valor` por cada uno", () => {
  const r = importesDeStdin(["saldo", "limite"], "saldo=$12,500.00\n\nlimite = 40,000\n");
  assert.deepEqual(r, { ok: true, valores: { saldo: "$12,500.00", limite: "40,000" } });
  assert.deepEqual(importesDeStdin(["saldo", "limite"], "saldo=1\n").errores, ["monto-stdin-ausente"]);
  assert.deepEqual(importesDeStdin(["saldo", "limite"], "saldo=1\nlimite=\n").errores, ["monto-stdin-ausente"]);
  assert.deepEqual(importesDeStdin(["saldo", "limite"], "1\n2\n").errores, ["monto-stdin-sin-nombre", "monto-stdin-ausente"]);
  assert.deepEqual(importesDeStdin(["saldo", "limite"], "saldo=1\nlimite=2\ntasa=3\n").errores, ["monto-stdin-no-pedido"]);
  assert.deepEqual(importesDeStdin(["saldo", "limite"], "saldo=1\nsaldo=1\nlimite=2\n").errores, ["monto-stdin-repetido"]);
});

test("un rechazo de importes es LEAK-SAFE: categorías, jamás el valor", () => {
  const r = importesDeStdin(["saldo", "limite"], "saldo=98765.43\nsaldo=98765.43\nx=98765\n");
  assert.equal(JSON.stringify(r).includes("98765"), false);
});
