// Tests de onboarding-guia — SPEC-onboarding§guia. Valida la guía real + rojos.
// Correr: node --test scripts/lib/onboarding-guia.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { validarGuia, slotsDeGuia, slotsObligatorios, entidadesDeGuia } from "./onboarding-guia.mjs";
import { SLOTS_DEPRECADOS } from "./onboarding-proyeccion.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const guia = JSON.parse(readFileSync(join(ROOT, "onboarding", "guia.json"), "utf8"));

test("VERDE: la guía real (onboarding/guia.json) es válida", () => {
  const v = validarGuia(guia);
  assert.ok(v.ok, `guía inválida: ${v.errores.join(",")}`);
});

test("v2: la guía declara las 7 entidades keyed + los escalares de perfil", () => {
  const ent = entidadesDeGuia(guia);
  for (const e of ["participante", "cuenta", "tarjeta", "prestamo", "meta", "gasto_fijo", "evento"]) {
    assert.ok(ent[e], `falta la entidad ${e} en la guía v2`);
  }
  // subcampos requeridos por instancia (per-instancia, no en slotsObligatorios)
  assert.ok(ent.tarjeta.requeridos.includes("saldo"));
  assert.ok(ent.tarjeta.requeridos.includes("limite"));
  assert.ok(ent.tarjeta.requeridos.includes("institucion"), "una tarjeta nueva no puede nacer sin vínculo documental");
  // escalares de perfil presentes
  const slots = new Set(slotsDeGuia(guia).map((s) => s.slot));
  for (const s of ["perfil.dependientes", "caja_chica.monto"]) assert.ok(slots.has(s), `falta ${s}`);
});

test("SPEC-PL§E1 · la guía NO pregunta ningún slot DEPRECADO (o la respuesta se tiraría)", () => {
  // Cruce fail-closed, misma clase que guía↔MAPEO: un slot que la entrevista pregunta y la
  // proyección descarta se lleva la respuesta del usuario a la basura, con conteo pero sin
  // arreglo posible. Cuando el ingreso pasó a ser entidad (`set-ingreso`), sus tres escalares
  // se retiraron de la guía EN EL MISMO COMMIT en que se deprecaron; esto lo fija.
  // Sólo los ESCALARES: en una pregunta `tipo:"entidad"` el `slot` es un encabezado
  // (`tarjeta[]`), no un slot que un transcript llene — sus slots reales son keyed
  // (`tarjeta[oro].saldo`) y los cubre el cruce guía→MAPEO, que ya falla cerrado.
  const escalares = slotsDeGuia(guia).filter((s) => s.tipo !== "entidad").map((s) => s.slot);
  const muertos = escalares.filter((s) => SLOTS_DEPRECADOS.has(s));
  assert.deepEqual(muertos, [], `la guía pregunta slots deprecados: [${muertos.join(", ")}]`);
});

test("v2: slotsObligatorios NO tiene escalares requeridos (los requeridos son subcampos de entidad)", () => {
  const obl = slotsObligatorios(guia);
  assert.ok(!obl.includes("caja_chica.monto")); // opcional
  assert.ok(!obl.some((s) => s.startsWith("tarjeta.")), "los tarjeta.* escalares fueron retirados");
});

test("ROJO entidad: pregunta tipo:entidad sin `entidad`/`subcampos` → inválida", () => {
  const mala = { areas: [{ id: "a", titulo: "A", preguntas: [
    { id: "p", texto: "x", slot: "tarjeta[]", tipo: "entidad", requerido: false },
  ] }] };
  const e = validarGuia(mala).errores;
  assert.ok(e.includes("entidad-nombre-ausente"));
  assert.ok(e.includes("entidad-sin-subcampos"));
});

test("ROJO: guía sin áreas → inválida [areas-ausentes]", () => {
  assert.ok(validarGuia({ areas: [] }).errores.includes("areas-ausentes"));
});

test("ROJO: pregunta con tipo inválido / requerido no-booleano / slot ausente", () => {
  const mala = { areas: [{ id: "a", titulo: "A", preguntas: [
    { id: "p1", texto: "x", slot: "", tipo: "raro", requerido: "sí" },
  ] }] };
  const e = validarGuia(mala).errores;
  assert.ok(e.includes("pregunta-slot-ausente"));
  assert.ok(e.includes("pregunta-tipo-invalido"));
  assert.ok(e.includes("pregunta-requerido-no-booleano"));
});

test("ROJO: ids de pregunta duplicados", () => {
  const dup = { areas: [{ id: "a", titulo: "A", preguntas: [
    { id: "p", texto: "x", slot: "s", tipo: "texto", requerido: true },
    { id: "p", texto: "y", slot: "t", tipo: "texto", requerido: true },
  ] }] };
  assert.ok(validarGuia(dup).errores.includes("pregunta-id-duplicado"));
});
