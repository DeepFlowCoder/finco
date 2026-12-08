// Tests de onboarding-sesion — SPEC-onboarding§sesion (versionada, append-only, idempotente).
// Correr: node --test scripts/lib/onboarding-sesion.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { crearSesion, crearSesionDeBaja, entidadQuitada, esDuplicada, estadoVigente } from "./onboarding-sesion.mjs";

test("crearSesion arma un record inmutable con sesion_id = fecha#hash", () => {
  const s = crearSesion("abcdef1234567890", { "meta[]": "x" }, "2026-08-04T10:00:00Z", "titular");
  assert.equal(s.hash, "abcdef1234567890");
  assert.equal(s.participante, "titular");
  assert.equal(s.revocada, false);
  assert.ok(s.sesion_id.startsWith("2026-08-04T10:00:00Z#"));
});

test("esDuplicada detecta el mismo hash (idempotencia)", () => {
  const sesiones = [crearSesion("h1", {}, "2026-08-04T10:00:00Z")];
  assert.ok(esDuplicada("h1", sesiones));
  assert.ok(!esDuplicada("h2", sesiones));
});

test("estadoVigente: última sesión por slot gana (append-only, no muta)", () => {
  const sesiones = [
    crearSesion("h1", { "tarjeta.saldo": "viejo", "meta[]": "A" }, "2026-08-01T00:00:00Z"),
    crearSesion("h2", { "tarjeta.saldo": "nuevo" }, "2026-08-04T00:00:00Z"),
  ];
  const v = estadoVigente(sesiones);
  assert.equal(v["tarjeta.saldo"], "nuevo"); // la última gana
  assert.equal(v["meta[]"], "A"); // slot no re-declarado persiste de la sesión previa
  assert.equal(sesiones[0].respuestas["tarjeta.saldo"], "viejo"); // no mutó
});

test("estadoVigente ignora sesiones revocadas (§consentimiento)", () => {
  const sesiones = [
    crearSesion("h1", { "ingreso.fijo": "de-titular" }, "2026-08-01T00:00:00Z"),
    { ...crearSesion("h2", { "ingreso.fijo": "de-pareja" }, "2026-08-04T00:00:00Z"), revocada: true },
  ];
  assert.equal(estadoVigente(sesiones)["ingreso.fijo"], "de-titular"); // la revocada no deriva estado
});

// ── la BAJA (`quitar`, recibo 0252): quitar una entidad sin reescribir el store ────────────────

test("§BAJA-1 una baja apaga los slots ANTERIORES de esa entidad, y sólo de esa", () => {
  const sesiones = [
    crearSesion("h1", { "tarjeta[prueba].saldo": "1", "tarjeta[prueba].corte": "1", "tarjeta[oro].saldo": "7", "cuenta[prueba].saldo": "3" }, "2026-08-01T00:00:00Z"),
    crearSesionDeBaja("q1", [{ entidad: "tarjeta", etiqueta: "prueba" }], "2026-08-02T00:00:00Z"),
  ];
  const v = estadoVigente(sesiones);
  assert.equal(v["tarjeta[prueba].saldo"], undefined);
  assert.equal(v["tarjeta[prueba].corte"], undefined);
  assert.equal(v["tarjeta[oro].saldo"], "7", "otra tarjeta no se toca");
  assert.equal(v["cuenta[prueba].saldo"], "3", "la MISMA etiqueta en otra entidad no se toca");
  assert.ok("tarjeta[prueba].saldo" in sesiones[0].respuestas, "append-only: la sesión vieja no se muta");
});

test("§BAJA-2 la baja va por IDENTIDAD (mayúsculas/espacios), no por el string crudo", () => {
  const sesiones = [
    crearSesion("h1", { "tarjeta[Prueba Uno].saldo": "1", "tarjeta[prueba  uno].corte": "1" }, "2026-08-01T00:00:00Z"),
    crearSesionDeBaja("q1", [{ entidad: "tarjeta", etiqueta: "prueba uno" }], "2026-08-02T00:00:00Z"),
  ];
  assert.deepEqual(estadoVigente(sesiones), {});
});

test("§BAJA-3 lo POSTERIOR a la baja sobrevive: re-darla de alta vuelve a crearla", () => {
  const sesiones = [
    crearSesion("h1", { "tarjeta[prueba].saldo": "1" }, "2026-08-01T00:00:00Z"),
    crearSesionDeBaja("q1", [{ entidad: "tarjeta", etiqueta: "prueba" }], "2026-08-02T00:00:00Z"),
    crearSesion("h2", { "tarjeta[prueba].corte": "9" }, "2026-08-03T00:00:00Z"),
  ];
  assert.deepEqual(estadoVigente(sesiones), { "tarjeta[prueba].corte": "9" });
});

test("§BAJA-4 una baja REVOCADA no quita nada, y el orden es el cronológico, no el del archivo", () => {
  const vieja = crearSesion("h1", { "tarjeta[prueba].saldo": "1" }, "2026-08-01T00:00:00Z");
  const baja = crearSesionDeBaja("q1", [{ entidad: "tarjeta", etiqueta: "prueba" }], "2026-08-02T00:00:00Z");
  assert.equal(estadoVigente([vieja, { ...baja, revocada: true }])["tarjeta[prueba].saldo"], "1");
  // Escrita ANTES en el archivo pero fechada DESPUÉS: igual quita.
  assert.deepEqual(estadoVigente([baja, vieja]), {});
});

test("§BAJA-5 una baja mal formada LANZA (fail-closed), no se ignora ni se aplica a medias", () => {
  assert.throws(() => entidadQuitada({ entidad: "tarjeta" }), /entidad y etiqueta/);
  assert.throws(() => entidadQuitada({ entidad: "Tarjeta!", etiqueta: "x" }), /entidad y etiqueta/);
  assert.throws(() => crearSesionDeBaja("q", [], "2026-08-02T00:00:00Z"), /nada que quitar/);
  const rota = { ...crearSesion("q", {}, "2026-08-02T00:00:00Z"), quitar: [{ etiqueta: "x" }] };
  assert.throws(() => estadoVigente([rota]), /entidad y etiqueta/);
  const b = crearSesionDeBaja("q", [{ entidad: "tarjeta", etiqueta: " prueba " }], "2026-08-02T00:00:00Z");
  assert.deepEqual(b.quitar, [{ entidad: "tarjeta", etiqueta: "prueba" }]);
  assert.deepEqual(b.respuestas, {});
  assert.equal(b.manual, true);
});
