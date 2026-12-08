// Tests de hitos-deuda — el checklist de hitos secuenciados de §estrategia-deuda.
// Fixtures SINTÉTICOS: etiquetas y saldos inventados. Ningún dato real.
//
// CONVENCIÓN DE SIGNO (SPEC-finanzas§signo-del-saldo): saldo > 0 = DEBÉS;
// saldo < 0 = TE DEBEN; saldo no numérico = SIN DATO (nunca se asume cero).
import { test } from "node:test";
import assert from "node:assert/strict";
import { hitosDeDeuda } from "./hitos-deuda.mjs";
import { ordenPayoff } from "./tarjetas.mjs";

const T = (etiqueta, o) => ({ etiqueta, saldo_centavos: 100000, limite_centavos: 500000, tasa: "36", corte: 10, pago: 28, ...o });

test("el checklist ES el orden de payoff — una sola fuente, jamás un segundo orden", () => {
  const tarjetas = [
    T("baja", { tasa: "20" }), T("alta", { tasa: "60" }), T("media", { tasa: "40" }),
  ];
  const h = hitosDeDeuda(tarjetas, []);
  const o = ordenPayoff(tarjetas, []);
  assert.deepEqual(
    [h.siguiente.etiqueta, ...h.pendientes.map((p) => p.etiqueta)],
    o.filas.map((f) => f.etiqueta),
    "la secuencia de hitos replica el orden de payoff, no lo reinventa",
  );
  assert.equal(h.siguiente.etiqueta, "alta", "ahora sí: la de mayor tasa va primero (avalancha)");
});

test("cada hito pendiente dice QUIÉN lo desbloquea — derivado del orden", () => {
  const h = hitosDeDeuda([T("a", { tasa: "70" }), T("b", { tasa: "50" }), T("c", { tasa: "30" })], []);
  assert.deepEqual(h.pendientes.map((p) => p.precedida_por), ["a", "b"]);
  assert.equal(h.pendientes[0].posicion, 2);
  assert.equal(h.pendientes[1].posicion, 3);
});

test("'esto ya quedó' separa sin-saldo de saldo-a-favor — motivos distintos", () => {
  const h = hitosDeDeuda([
    T("viva", { saldo_centavos: 90000 }),
    T("pagada", { saldo_centavos: 0 }),
    T("a-favor", { saldo_centavos: -15000 }),
  ], []);
  const motivos = Object.fromEntries(h.listos.map((l) => [l.etiqueta, l.motivo]));
  assert.equal(motivos.pagada, "sin-saldo", "ya la pagaste");
  assert.equal(motivos["a-favor"], "saldo-a-favor", "te deben dinero — otro hecho");
  assert.equal(h.n_listos, 2);
  assert.deepEqual(h.pendientes.map((p) => p.etiqueta), [], "una sola deuda viva: no hay cadena después");
});

test("ROJO — un saldo NO numérico no es 'esto ya quedó': va a sin_dato y el checklist queda INCOMPLETO", () => {
  // El defecto que esto atrapa: `?? 0` en el orden convertía un saldo AUSENTE en
  // "sin saldo" — afirmaba pagada una deuda que ni se miró. Ciego no es verde.
  const h = hitosDeDeuda([T("viva", { saldo_centavos: 70000 }), T("sin-dato", { saldo_centavos: null })], []);
  assert.equal(h.completo, false);
  assert.deepEqual(h.sin_dato.map((s) => s.etiqueta), ["sin-dato"]);
  assert.ok(!h.listos.some((l) => l.etiqueta === "sin-dato"), "no se rotula de saldada");
  assert.ok(!h.pendientes.some((p) => p.etiqueta === "sin-dato"), "no se secuencia");
  assert.equal(h.siguiente.etiqueta, "viva", "el orden sigue, pero es un PISO mientras falte el dato");
});

test("sin deuda viva: siguiente es null y el checklist es todo 'ya quedó' + sin_dato", () => {
  const h = hitosDeDeuda([T("pagada", { saldo_centavos: 0 }), T("a-favor", { saldo_centavos: -1 })], []);
  assert.equal(h.siguiente, null);
  assert.equal(h.n_quedan, 0);
  assert.equal(h.n_listos, 2);
  assert.equal(h.completo, true);
});

test("un método desconocido se niega, igual que en ordenPayoff — no hay default silencioso", () => {
  assert.deepEqual(hitosDeDeuda([T("x")], [], { metodo: "corazonada" }), { ok: false, motivo: "metodo-desconocido" });
});

test("el préstamo entra a la cadena donde el orden declarado lo pone", () => {
  // La secuencia replica `ordenPayoff`, sea cual sea la política: acá se afirma la
  // propiedad (mismo orden que la fuente), no se re-declara la política en este módulo.
  const tarjetas = [T("tdc", { tasa: "30", saldo_centavos: 500000 })];
  const prestamos = [{ etiqueta: "trabajo", monto_centavos: 1000000, tasa: "5", plazo: "120", prioritaria: 1 }];
  const h = hitosDeDeuda(tarjetas, prestamos);
  const o = ordenPayoff(tarjetas, prestamos);
  assert.deepEqual([h.siguiente, ...h.pendientes].map((x) => x.etiqueta), o.filas.map((f) => f.etiqueta));
  // y la excepción declarada surfacea en el checklist: la deuda MARCADA es el hito #1
  assert.equal(h.siguiente.etiqueta, "trabajo", "deuda con personas primero");
  assert.equal(h.pendientes[0].precedida_por, "trabajo");
});

test("un préstamo con saldo NO numérico también va a sin_dato, no a 'ya quedó'", () => {
  const h = hitosDeDeuda([T("viva")], [{ etiqueta: "trabajo", monto_centavos: null, tasa: "5", plazo: "120" }]);
  assert.equal(h.completo, false);
  assert.deepEqual(h.sin_dato.map((s) => s.etiqueta), ["trabajo"]);
  assert.equal(h.n_listos, 0);
});
