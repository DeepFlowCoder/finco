// Tests de pendientes — node:test, sin deps.
//
// Fixtures SINTÉTICOS (títulos inventados) en `tests/fixtures/pendientes/`. `hoy`
// se inyecta para surfacing determinista. Ningún pendiente real toca los tests.
//
// Correr: node --test scripts/lib/pendientes.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validatePendiente, addPendiente, diasRestantes, clasificar, surfacePendientes } from "./pendientes.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, "..", "..", "tests", "fixtures", "pendientes");
const lista = JSON.parse(readFileSync(join(FIX, "lista-sintetica.json"), "utf8"));
const HOY = "2026-08-03";

test("ROJO: título ausente → inválido [titulo-ausente]", () => {
  assert.ok(!validatePendiente({ titulo: "" }).ok);
  assert.ok(validatePendiente({ titulo: "  " }).errores.includes("titulo-ausente"));
  assert.ok(validatePendiente({}).errores.includes("titulo-ausente"));
});

test("ROJO: deadline mal formado → [deadline-invalido]", () => {
  const v = validatePendiente({ titulo: "X SINTETICO", deadline: "2026/08/10" });
  assert.ok(!v.ok);
  assert.ok(v.errores.includes("deadline-invalido"));
});

test("ROJO: periodicidad/estado inválidos se atajan", () => {
  assert.ok(validatePendiente({ titulo: "X", periodicidad: "quincenal" }).errores.includes("periodicidad-invalida"));
  assert.ok(validatePendiente({ titulo: "X", estado: "cancelado" }).errores.includes("estado-invalido"));
});

test("VERDE: pendiente válido pasa; deadline opcional", () => {
  assert.ok(validatePendiente({ titulo: "X SINTETICO" }).ok); // sin deadline
  assert.ok(validatePendiente({ titulo: "X SINTETICO", deadline: "2026-08-10", periodicidad: "mensual", estado: "abierto" }).ok);
});

test("addPendiente asigna id max+1 y normaliza defaults (inmutable)", () => {
  const out = addPendiente(lista, { titulo: "NUEVO SINTETICO" });
  assert.equal(out.length, lista.length + 1);
  const nuevo = out[out.length - 1];
  assert.equal(nuevo.id, 6);
  assert.equal(nuevo.deadline, null);
  assert.equal(nuevo.periodicidad, "unica");
  assert.equal(nuevo.estado, "abierto");
  assert.equal(lista.length, 5); // no mutó la original
});

test("addPendiente lanza si el pendiente no valida", () => {
  assert.throws(() => addPendiente(lista, { titulo: "" }), /pendiente-invalido/);
});

test("diasRestantes: signo correcto (vencido negativo)", () => {
  assert.equal(diasRestantes("2026-08-10", HOY), 7);
  assert.equal(diasRestantes("2026-07-01", HOY), -33);
  assert.equal(diasRestantes("2026-08-03", HOY), 0);
});

test("clasificar: vencido / urgente(≤14d) / próximo / sin-fecha", () => {
  assert.equal(clasificar({ deadline: "2026-07-01" }, HOY).grupo, "vencido");
  assert.equal(clasificar({ deadline: "2026-08-10" }, HOY).grupo, "urgente");
  assert.equal(clasificar({ deadline: "2026-12-01" }, HOY).grupo, "proximo");
  assert.equal(clasificar({ deadline: null }, HOY).grupo, "sin-fecha");
});

test("VERDE surfacing: orden vencido→urgente→próximo→sin-fecha; 'hecho' excluido", () => {
  const vista = surfacePendientes(lista, HOY);
  assert.deepEqual(vista.map((v) => v.p.id), [1, 2, 3, 4]); // id 5 (hecho) fuera
  assert.deepEqual(vista.map((v) => v.grupo), ["vencido", "urgente", "proximo", "sin-fecha"]);
});

test("surfacing --all incluye 'hecho'", () => {
  const vista = surfacePendientes(lista, HOY, { incluirHechos: true });
  assert.equal(vista.length, 5);
  assert.ok(vista.some((v) => v.p.id === 5));
});

test("LEAK-SAFE: validate/errores solo llevan categorías, nunca el valor", () => {
  const v = validatePendiente({ titulo: "", deadline: "MAL-2026" });
  const blob = JSON.stringify(v);
  assert.ok(!blob.includes("MAL-2026"));
  assert.ok(v.errores.every((e) => typeof e === "string"));
});
