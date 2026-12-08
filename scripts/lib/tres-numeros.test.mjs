// Tests de los TRES NÚMEROS de una tarjeta (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-06,
// D9 · SPEC-tablero§14-F) y de la bandera que los normaliza (`cierreEs`, lista CERRADA).
// Material SINTÉTICO; ningún test lee data/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { tresNumeros, CIERRES, MOTIVOS_TRES_NUMEROS } from "./tres-numeros.mjs";
import { PERFILES } from "./pdf-estado.mjs";
import { cierreEsDeArtefacto } from "./perfil-de-artefacto.mjs";

// ── la aritmética, una vez ──────────────────────────────────────────────────────────────────

test("pngi: el cierre ES «para no generar intereses»; la deuda total es cierre + a meses", () => {
  const r = tresNumeros({ saldo_cierre: 100000, saldo_a_meses: 25000, cierreEs: "pngi" });
  assert.deepEqual(r.pngi, { centavos: 100000, motivo: null });
  assert.deepEqual(r.total, { centavos: 125000, motivo: null });
  assert.deepEqual(r.diferido, { centavos: 25000, motivo: null });
});

test("total: el cierre ES la deuda total; «para no generar intereses» es cierre − a meses", () => {
  const r = tresNumeros({ saldo_cierre: 125000, saldo_a_meses: 25000, cierreEs: "total" });
  assert.deepEqual(r.total, { centavos: 125000, motivo: null });
  assert.deepEqual(r.pngi, { centavos: 100000, motivo: null });
});

test("REGLA 2: un a-meses NULL deja `sin-dato` el número que lo necesita — jamás ± 0", () => {
  // En `pngi` falta la DEUDA TOTAL; en `total` falta «para no generar intereses». El otro número
  // sí existe: es el que el documento imprimió.
  const p = tresNumeros({ saldo_cierre: 100000, saldo_a_meses: null, cierreEs: "pngi" });
  assert.deepEqual(p.total, { centavos: null, motivo: "diferido-no-medido" });
  assert.deepEqual(p.pngi, { centavos: 100000, motivo: null });
  const t = tresNumeros({ saldo_cierre: 125000, saldo_a_meses: undefined, cierreEs: "total" });
  assert.deepEqual(t.pngi, { centavos: null, motivo: "diferido-no-medido" });
  assert.deepEqual(t.total, { centavos: 125000, motivo: null });
});

test("un a-meses en CERO medido SÍ es un número: el cero medido no es el hueco", () => {
  const r = tresNumeros({ saldo_cierre: 125000, saldo_a_meses: 0, cierreEs: "total" });
  assert.deepEqual(r.pngi, { centavos: 125000, motivo: null });
  assert.deepEqual(r.diferido, { centavos: 0, motivo: null });
});

test("un diferido mayor que la deuda se NIEGA en vez de acotar en cero (el corte no sale gratis)", () => {
  const r = tresNumeros({ saldo_cierre: 10000, saldo_a_meses: 25000, cierreEs: "total" });
  assert.deepEqual(r.pngi, { centavos: null, motivo: "diferido-excede-saldo" });
  // Un saldo a favor con el diferido en cero se conserva tal cual (es plata que te deben).
  assert.deepEqual(tresNumeros({ saldo_cierre: -500, saldo_a_meses: 0, cierreEs: "total" }).pngi, { centavos: -500, motivo: null });
});

test("sin `cierreEs` declarado NO hay default: los tres del documento salen `perfil-sin-cierre-declarado`", () => {
  for (const cierreEs of [undefined, null, "", "deuda", "PNGI"]) {
    const r = tresNumeros({ saldo_cierre: 100000, saldo_a_meses: 0, cierreEs });
    for (const k of ["total", "pngi", "diferido"]) assert.equal(r[k].motivo, "perfil-sin-cierre-declarado", `${cierreEs}.${k}`);
  }
});

test("sin cierre numérico no se deriva nada", () => {
  const r = tresNumeros({ saldo_cierre: null, saldo_a_meses: 0, cierreEs: "total" });
  assert.equal(r.total.motivo, "sin-saldo-cierre");
  assert.equal(r.pngi.motivo, "sin-saldo-cierre");
});

test("el MÍNIMO no se deriva de los otros dos (D3): sin campo, `minimo-no-declarado`", () => {
  assert.deepEqual(tresNumeros({ saldo_cierre: 1, saldo_a_meses: 0, cierreEs: "total" }).minimo, { centavos: null, motivo: "minimo-no-declarado" });
  assert.deepEqual(tresNumeros({ saldo_cierre: 1, saldo_a_meses: 0, cierreEs: "total", minimo_centavos: 300 }).minimo, { centavos: 300, motivo: null });
});

test("todo motivo que la función emite tiene glosa (un kebab sin glosa enseña a ignorar la línea)", () => {
  const casos = [
    tresNumeros({}), tresNumeros({ cierreEs: "total" }),
    tresNumeros({ saldo_cierre: 1, saldo_a_meses: null, cierreEs: "pngi" }),
    tresNumeros({ saldo_cierre: 1, saldo_a_meses: -3, cierreEs: "pngi" }),
    tresNumeros({ saldo_cierre: 1, saldo_a_meses: 9, cierreEs: "total" }),
  ];
  for (const r of casos) for (const x of Object.values(r)) if (x.motivo) assert.ok(MOTIVOS_TRES_NUMEROS[x.motivo], x.motivo);
});

// ── `cierreEs`: lo que el PERFIL declara, LISTA CERRADA ────────────────────────────────────

test("LISTA CERRADA: amex y hsbc cierran en PNGI; bbva y santander-crédito en la deuda TOTAL; nadie más declara", () => {
  // MEDIDO en el código el 2026-10-06: `extraerTotalesBBVA` lee `saldo_cierre` del «saldo deudor
  // total» (y el plan de «Pagos y deuda» lo había agrupado con amex y hsbc). Declararlo `pngi` le
  // sumaría el diferido DOS veces a la ficha de bbva.
  const declarados = Object.fromEntries(Object.entries(PERFILES).filter(([, p]) => p.cierreEs != null).map(([id, p]) => [id, p.cierreEs]));
  assert.deepEqual(declarados, { amex: "pngi", bbva: "total", hsbc: "pngi", "santander-crédito": "total" });
  for (const v of Object.values(declarados)) assert.ok(CIERRES.includes(v));
});

test("cierreEsDeArtefacto resuelve por la RUTA del documento, y sin perfil que declare devuelve null", () => {
  assert.equal(cierreEsDeArtefacto({ institucion: "amex" }), "pngi");
  assert.equal(cierreEsDeArtefacto({ institucion: "amex/Amex2" }), "pngi");
  assert.equal(cierreEsDeArtefacto({ institucion: "hsbc" }), "pngi");
  assert.equal(cierreEsDeArtefacto({ institucion: "bbva" }), "total");
  assert.equal(cierreEsDeArtefacto({ institucion: "santander/likeu" }), "total");
  assert.equal(cierreEsDeArtefacto({ institucion: "_cuentas/santander" }), null, "una cuenta de débito no tiene «tres números»");
  assert.equal(cierreEsDeArtefacto({ institucion: "santander" }), null, "una carpeta sin perfil cae a generico: no se adivina");
  assert.equal(cierreEsDeArtefacto({ institucion: "" }), null);
});
