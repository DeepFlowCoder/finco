// Tests de onboarding-modelo v2 — SPEC-onboarding§modelo/§reporte/§proyeccion-derivada.
// Fixtures sintéticos, :memory:. Correr: node --test scripts/lib/onboarding-modelo.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { reporteModelo } from "./onboarding-modelo.mjs";
import { intake } from "./onboarding-intake.mjs";
import { proyectarEntidades } from "./onboarding-proyeccion.mjs";
import { openLedger, migrate, persistirModelo, contarEntidad } from "./ledger.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const MIGRATIONS = join(ROOT, "db", "migrations");
const guia = JSON.parse(readFileSync(join(ROOT, "onboarding", "guia.json"), "utf8"));
const completo = readFileSync(join(ROOT, "tests", "fixtures", "onboarding", "transcript-completo.txt"), "utf8");
const vigente = intake(completo, guia).respuestas; // end-to-end: intake → respuestas keyed
const proy = proyectarEntidades(vigente, guia);

test("proyectarEntidades: agrupa las instancias keyed correctamente", () => {
  assert.equal(proy.participantes.length, 2);
  assert.equal(proy.cuentas.length, 1);
  assert.equal(proy.tarjetas.length, 3); // oro, azul, platino
  assert.equal(proy.metas.length, 1);
  assert.equal(proy.gastosFijos.length, 1);
  assert.equal(proy.eventos.length, 1);
  assert.equal(proy.deprecadosIgnorados, 0);
});

test("VERDE end-to-end: persistir el modelo en :memory: → conteos correctos", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  persistirModelo(db, proy, "sesion-test#abc");
  assert.equal(contarEntidad(db, "participante"), 2);
  assert.equal(contarEntidad(db, "tarjeta"), 3);
  assert.equal(contarEntidad(db, "cuenta"), 1);
  assert.equal(contarEntidad(db, "meta"), 1);
  assert.equal(contarEntidad(db, "gasto_fijo"), 1);
  assert.equal(contarEntidad(db, "evento"), 1);
  assert.equal(contarEntidad(db, "perfil"), 1);
});

test("RA4 · perfil se RECONSTRUYE como las otras tablas (no sobrevive el valor viejo) — pero sólo si el vaciado se ACEPTA", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  persistirModelo(db, proyectarEntidades({ "caja_chica.monto": "3000.00", "participante[ana].laboral": "x" }), "s1");
  // Recibo 0260: vaciar un valor que el perfil YA tiene no pasa en silencio. Sin aceptarlo, LANZA
  // y no toca un byte (así se fue el ingreso del hogar el 2026-09-06).
  assert.throws(
    () => persistirModelo(db, proyectarEntidades({ "participante[beto].laboral": "y" }), "s2"),
    (e) => e.motivo === "vaciaria-valores-declarados" && e.vaciamientos.some((v) => v.tabla === "perfil" && v.columna === "caja_chica"),
  );
  assert.ok(db.prepare("SELECT caja_chica FROM perfil").all().every((r) => r.caja_chica !== null), "rechazado ⇒ el valor sigue");
  // Aceptado a propósito, el rebuild es el de siempre: no es un upsert, el valor viejo NO sobrevive.
  persistirModelo(db, proyectarEntidades({ "participante[beto].laboral": "y" }), "s2", { aceptarVaciado: true });
  const filas = db.prepare("SELECT caja_chica FROM perfil").all();
  assert.ok(filas.every((r) => r.caja_chica === null), "el valor viejo del perfil NO sobrevive al rebuild aceptado");
});

test("titular seleccion → participante_id resuelto; 'mancomunada' → NULL (§titularidad)", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  persistirModelo(db, proy, "s1");
  const oro = db.prepare("SELECT participante_id FROM tarjeta WHERE etiqueta = 'oro'").get();
  const azul = db.prepare("SELECT participante_id FROM tarjeta WHERE etiqueta = 'azul'").get();
  assert.ok(Number.isInteger(oro.participante_id), "titular 'ana' → id");
  assert.equal(azul.participante_id, null, "titular 'mancomunada' → NULL");
});

test("reporteModelo es leak-safe: conteos + inventario, sin valores", () => {
  const rep = reporteModelo(proy);
  assert.equal(rep.participantes, 2);
  assert.equal(rep.tarjetas, 3);
  assert.ok(rep.inventario_sensible.includes("tarjeta:3")); // 3 tarjetas con saldo/limite
  const blob = JSON.stringify(rep);
  assert.ok(!blob.includes("15000")); // ningún monto
  assert.ok(!blob.includes("empleada")); // ningún valor
});

test("Las migraciones aplican (>=6, incluye modelo editable) e idempotentes", () => {
  const db = openLedger(":memory:");
  assert.ok(migrate(db, MIGRATIONS) >= 6);
  assert.equal(migrate(db, MIGRATIONS), 0);
});

test("contarEntidad rechaza tablas no permitidas", () => {
  const db = openLedger(":memory:");
  migrate(db, MIGRATIONS);
  assert.throws(() => contarEntidad(db, "transaccion; DROP TABLE meta"), /no permitida/);
});
