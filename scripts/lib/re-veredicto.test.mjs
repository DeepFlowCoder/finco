// Tests de re-veredicto — SPEC-F2§B10 (fork A1 live). Fixtures sintéticas, núcleo puro.
//   node --test scripts/lib/re-veredicto.test.mjs
//
// SABOTAJE (verificado en disco): quitar la guarda de regresión de decidirReVeredicto (upsertar sin
// exigir verde) ⇒ un extract DIVERGENTE se re-veredicta ⇒ eso sería una re-ingesta encubierta ⇒ el
// test de "extract-cambio ⇒ rechaza" ROJO. Y quitar la guarda del candado ⇒ el test congelado ROJO.

import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluarRegresion, decidirReVeredicto } from "./re-veredicto.mjs";
import { construirExtracto } from "./regresion-estados.mjs";

const meta = { institucion: "amex", periodo: "2026-02", formato: "pdf", origen_sha256: "abc" };
const filas = [
  { fecha: "2026-01-20", monto_centavos: -5000, saldo_centavos: null, descripcion: "x" },
  { fecha: "2026-02-10", monto_centavos: 3000, saldo_centavos: null, descripcion: "y" },
];
const fresco = construirExtracto(meta, filas);
const okVeredicto = { veredicto: "ok" };
const tipVeredicto = { veredicto: "descuadre-explicable", direccion: "falta", residual_centavos: -30 };
const verdeRegresion = { verde: true };

// ── Guarda (a): evaluarRegresion ──
test("§B10-rv evaluarRegresion — extract idéntico al bendecido ⇒ VERDE", () => {
  const bendecido = JSON.parse(JSON.stringify(fresco));
  assert.equal(evaluarRegresion(fresco, bendecido).verde, true);
});

test("§B10-rv evaluarRegresion — sin bendecido (null) ⇒ NO-VERDE [sin-bendecir] (ciego ≠ verde)", () => {
  const r = evaluarRegresion(fresco, null);
  assert.equal(r.verde, false);
  assert.equal(r.motivo, "sin-bendecir");
});

test("§B10-rv evaluarRegresion — extract DIVERGE del bendecido (un monto distinto) ⇒ NO-VERDE [extract-cambio]", () => {
  const bendecido = construirExtracto(meta, [{ ...filas[0], monto_centavos: -9999 }, filas[1]]);
  const r = evaluarRegresion(fresco, bendecido);
  assert.equal(r.verde, false);
  assert.equal(r.motivo, "extract-cambio");
  assert.ok(r.cmp.divergencias.length >= 1, "nombra el/los ordinal(es) divergentes (leak-safe)");
});

// ── La decisión (candado → regresión → veredicto) ──
test("§B10-rv decidir — regresión verde + veredicto ok ⇒ UPSERT (mes curado a ok)", () => {
  assert.deepEqual(decidirReVeredicto({ congelado: false, regresion: verdeRegresion, veredicto: okVeredicto }),
    { accion: "upsert", veredicto: okVeredicto });
});

test("§B10-rv decidir — regresión verde + descuadre-explicable ⇒ UPSERT (Feb tipifica bajo A1)", () => {
  const d = decidirReVeredicto({ congelado: false, regresion: verdeRegresion, veredicto: tipVeredicto });
  assert.equal(d.accion, "upsert");
  assert.equal(d.veredicto.veredicto, "descuadre-explicable");
});

test("§B10-rv decidir — GUARDA (a): extract-cambio ⇒ RECHAZA (es re-ingesta, no re-veredicto)", () => {
  const d = decidirReVeredicto({ congelado: false, regresion: { verde: false, motivo: "extract-cambio" }, veredicto: tipVeredicto });
  assert.equal(d.accion, "rechaza");
  assert.equal(d.motivo, "regresion-extract-cambio");
});

test("§B10-rv decidir — GUARDA (a): sin-bendecir ⇒ RECHAZA", () => {
  const d = decidirReVeredicto({ congelado: false, regresion: { verde: false, motivo: "sin-bendecir" }, veredicto: okVeredicto });
  assert.equal(d.accion, "rechaza");
  assert.equal(d.motivo, "regresion-sin-bendecir");
});

test("§B10-rv decidir — GUARDA (b): mes congelado ⇒ RECHAZA [mes-congelado] (el candado exige descongelar)", () => {
  // el candado gana AUNQUE la regresión esté verde: responde la pregunta del dueño en código.
  const d = decidirReVeredicto({ congelado: true, regresion: verdeRegresion, veredicto: tipVeredicto });
  assert.equal(d.accion, "rechaza");
  assert.equal(d.motivo, "mes-congelado");
});

test("§B10-rv decidir — GUARDA (c): veredicto `bloquea` (identidad rota/mudo) ⇒ RECHAZA", () => {
  const d = decidirReVeredicto({ congelado: false, regresion: verdeRegresion, veredicto: { veredicto: "bloquea", motivo: "identidad-interna-rota" } });
  assert.equal(d.accion, "rechaza");
  assert.equal(d.motivo, "veredicto-identidad-interna-rota");
});
