// Tests de onboarding-intake — SPEC-onboarding§intake. Fixtures sintéticos.
// Incluye la GUARDIA de privacidad: el intake corre VERDE bajo conRedEnvenenada (no toca red).
// Correr: node --test scripts/lib/onboarding-intake.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { parseTranscript, intake, sesionHash } from "./onboarding-intake.mjs";
import { conRedEnvenenada } from "./onboarding-privacy.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const guia = JSON.parse(readFileSync(join(ROOT, "onboarding", "guia.json"), "utf8"));
const FIX = join(ROOT, "tests", "fixtures", "onboarding");
const completo = readFileSync(join(FIX, "transcript-completo.txt"), "utf8");
const incompleto = readFileSync(join(FIX, "transcript-incompleto.txt"), "utf8");

test("parseTranscript v2: mapea `slot = valor`, detecta repetidos + tombstones, ignora comentarios", () => {
  const p = parseTranscript("# comentario\n\na = 1\nb.c = hola mundo\nsin-igual\nd =\n");
  assert.equal(p.slots.a, "1");
  assert.equal(p.slots["b.c"], "hola mundo");
  assert.ok(!("sin-igual" in p.slots));
  assert.ok(p.tombstones.includes("d")); // `d =` vacío → tombstone
});

test("VERDE: transcript completo v2 → ok, sin faltantes ni desconocidos", () => {
  const r = intake(completo, guia);
  assert.ok(r.ok, `faltantes=${JSON.stringify(r.faltantes)} desconocidos=${JSON.stringify(r.desconocidos)} invalidos=${JSON.stringify(r.invalidos)}`);
  assert.deepEqual(r.faltantes, []);
  assert.deepEqual(r.desconocidos, []);
  assert.equal(r.deprecados.length, 0);
  assert.ok(r.respuestas["tarjeta[oro].corte"]); // capturó un subcampo keyed
});

test("ROJO: transcript incompleto → ok:false con faltante (subcampo requerido) + desconocido", () => {
  const r = intake(incompleto, guia);
  assert.ok(!r.ok);
  assert.ok(r.faltantes.includes("tarjeta[oro].limite"), `faltantes: ${JSON.stringify(r.faltantes)}`);
  assert.ok(r.desconocidos.includes("slot.inexistente"));
});

test("GUARDIA de privacidad: el intake corre VERDE bajo red envenenada (no toca red)", () => {
  const { tocoRed } = conRedEnvenenada(() => intake(completo, guia));
  assert.equal(tocoRed, false);
});

test("sesionHash determinista; cambia con el transcript", () => {
  assert.equal(sesionHash(completo), sesionHash(completo));
  assert.notEqual(sesionHash(completo), sesionHash(incompleto));
  assert.match(sesionHash(completo), /^[0-9a-f]{64}$/);
});

test("LEAK-SAFE: faltantes/desconocidos son slot-ids, no valores", () => {
  const r = intake(incompleto, guia);
  const blob = JSON.stringify({ faltantes: r.faltantes, desconocidos: r.desconocidos });
  assert.ok(!blob.includes("algo que la guia")); // el VALOR del slot desconocido no se filtra
  for (const s of [...r.faltantes, ...r.desconocidos]) assert.equal(typeof s, "string");
});
