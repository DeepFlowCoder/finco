// ROJOS del GO onboarding-editable (Paso 1) + verdes tras el fix. node:test, valores SINTÉTICOS.
// Cada R* DEBE fallar contra HEAD viejo (API/comportamiento ausente) y pasar tras el fix.
// Correr: NODE_NO_WARNINGS=1 node --test scripts/lib/onboarding-editable.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { intake } from "./onboarding-intake.mjs";
import { proyectarEntidades } from "./onboarding-proyeccion.mjs";
import { estadoVigente, crearSesion } from "./onboarding-sesion.mjs";
import { openLedger, migrate, persistirModelo, contarEntidad } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "..", "db", "migrations");

// Guía v2 SINTÉTICA hermética (entidades tipadas).
const GUIA = {
  version: 2,
  areas: [
    { id: "hogar", titulo: "Hogar", preguntas: [
      { id: "dep", texto: "deps", slot: "perfil.dependientes", tipo: "numero", requerido: false },
      { id: "cajachica", texto: "caja chica", slot: "caja_chica.monto", tipo: "monto", requerido: false },
      { id: "parts", texto: "participantes", slot: "participante[]", tipo: "entidad", entidad: "participante",
        subcampos: [{ campo: "laboral", tipo: "texto", requerido: false }], requerido: false },
    ] },
    { id: "deuda", titulo: "Deuda", preguntas: [
      { id: "tarj", texto: "tarjetas", slot: "tarjeta[]", tipo: "entidad", entidad: "tarjeta",
        subcampos: [
          { campo: "saldo", tipo: "monto", requerido: true },
          { campo: "limite", tipo: "monto", requerido: false },
          { campo: "corte", tipo: "dia", requerido: false },
          { campo: "titular", tipo: "seleccion", requerido: false },
        ], requerido: false },
    ] },
    { id: "metas", titulo: "Metas", preguntas: [
      { id: "met", texto: "metas", slot: "meta[]", tipo: "entidad", entidad: "meta",
        subcampos: [
          { campo: "descripcion", tipo: "texto", requerido: true },
          { campo: "target", tipo: "monto", requerido: false },
          { campo: "deadline", tipo: "fecha", requerido: false },
        ], requerido: false },
    ] },
  ],
};

const sesionDe = (slots, ts) => crearSesion(`h-${ts}`, slots, ts);
function dbTmp() { const db = openLedger(":memory:"); migrate(db, MIGRATIONS); return db; }

test("R1 · proyectar dos veces el mismo store → contarEntidad('participante') NO cambia (hoy 2→4)", () => {
  const vigente = { "participante[ana].laboral": "empleada", "participante[beto].laboral": "freelance" };
  const proy = proyectarEntidades(vigente, GUIA);
  const db = dbTmp();
  persistirModelo(db, proy, "s1");
  const a = contarEntidad(db, "participante");
  persistirModelo(db, proy, "s1");
  const b = contarEntidad(db, "participante");
  assert.equal(a, 2);
  assert.equal(b, 2, "re-proyectar es idempotente (delete+reinsert), no duplica");
});

test("R2 · slot-set de subcampo de meta con deadline previo → deadline SOBREVIVE (hoy NULL)", () => {
  const s1 = sesionDe({ "meta[em].descripcion": "fondo", "meta[em].deadline": "2026-12-31" }, "2026-01-01T00:00:00Z");
  const db = dbTmp();
  persistirModelo(db, proyectarEntidades(estadoVigente([s1]), GUIA), "s1");
  // ahora un slot-set SOLO del target (sesión manual posterior) — NO debe pisar deadline
  const s2 = sesionDe({ "meta[em].target": "100000.00" }, "2026-02-01T00:00:00Z");
  persistirModelo(db, proyectarEntidades(estadoVigente([s1, s2]), GUIA), "s2");
  const row = db.prepare("SELECT deadline, target_centavos FROM meta WHERE etiqueta = 'em'").get();
  assert.equal(row.deadline, "2026-12-31", "el deadline previo sobrevive al set de target");
  assert.ok(Number.isInteger(row.target_centavos), "el target se actualizó");
});

test("R3 · intake con un escalar `monto = banana` → RECHAZADO [monto-invalido] (hoy ok=true)", () => {
  const r = intake("caja_chica.monto = banana", GUIA);
  assert.equal(r.ok, false);
  assert.ok(r.invalidos.some((x) => x.motivo === "monto-invalido"), `invalidos: ${JSON.stringify(r.invalidos)}`);
});

test("R4 · transcript con el mismo slot en dos líneas → RECHAZADO [slot-repetido] (hoy last-wins)", () => {
  const r = intake("perfil.dependientes = 1\nperfil.dependientes = 2", GUIA);
  assert.equal(r.ok, false);
  assert.ok(r.repetidos.includes("perfil.dependientes"), `repetidos: ${JSON.stringify(r.repetidos)}`);
});

test("intake v2 · slot escalar deprecado (tarjeta.saldo) → RECHAZADO [slot-deprecado]", () => {
  const r = intake("tarjeta.saldo = 15000.00", GUIA);
  assert.equal(r.ok, false);
  assert.ok(r.deprecados.includes("tarjeta.saldo"));
});

test("intake v2 · subcampo dia inválido (corte=40) → RECHAZADO [dia-invalido]", () => {
  const r = intake("tarjeta[oro].saldo = 1000.00\ntarjeta[oro].limite = 5000.00\ntarjeta[oro].corte = 40", GUIA);
  assert.equal(r.ok, false);
  assert.ok(r.invalidos.some((x) => x.slot === "tarjeta[oro].corte" && x.motivo === "dia-invalido"));
});

test("intake v2 · seleccion titular contra participante inexistente → RECHAZADO", () => {
  const r = intake("tarjeta[oro].saldo = 1000.00\ntarjeta[oro].limite = 5000.00\ntarjeta[oro].titular = fantasma", GUIA);
  assert.ok(r.invalidos.some((x) => x.slot === "tarjeta[oro].titular" && x.motivo === "seleccion-invalido"));
});

test("intake v2 · titular 'mancomunada' es seleccion válida", () => {
  const r = intake("tarjeta[oro].saldo = 1000.00\ntarjeta[oro].limite = 5000.00\ntarjeta[oro].titular = mancomunada", GUIA);
  assert.ok(r.ok, JSON.stringify(r.invalidos));
});

test("intake v2 · `slot =` vacío en opcional → tombstone (aceptado, no faltante)", () => {
  const r = intake("perfil.dependientes =", GUIA);
  assert.ok(r.tombstones.includes("perfil.dependientes"));
  assert.equal(r.respuestas["perfil.dependientes"], "");
});

test("R5 · dos cargas con la misma etiqueta de tarjeta → 1 fila, la segunda actualiza (hoy 2 filas)", () => {
  const s1 = sesionDe({ "tarjeta[oro].saldo": "15000.00", "tarjeta[oro].limite": "50000.00" }, "2026-01-01T00:00:00Z");
  const db = dbTmp();
  persistirModelo(db, proyectarEntidades(estadoVigente([s1]), GUIA), "s1");
  assert.equal(contarEntidad(db, "tarjeta"), 1);
  const s2 = sesionDe({ "tarjeta[oro].saldo": "12000.00" }, "2026-02-01T00:00:00Z");
  persistirModelo(db, proyectarEntidades(estadoVigente([s1, s2]), GUIA), "s2");
  assert.equal(contarEntidad(db, "tarjeta"), 1, "misma etiqueta → 1 fila (natural key)");
  const row = db.prepare("SELECT saldo_centavos, limite_centavos FROM tarjeta WHERE etiqueta = 'oro'").get();
  assert.equal(row.saldo_centavos, 1200000, "saldo actualizado por la sesión más nueva");
  assert.equal(row.limite_centavos, 5000000, "limite del vigente (heredado de s1) preservado");
});
