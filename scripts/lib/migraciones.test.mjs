// Tests de migraciones: dos archivos de `db/migrations/` no pueden compartir el prefijo NNNN.
//
// POR QUÉ UN TEST y no un guard de git: `migrate` aplica por NOMBRE de archivo, así que dos
// ramas que acuñen `0037_a.sql` y `0037_b.sql` fusionan limpio y se aplican las dos — el
// duplicado es INVISIBLE para el motor de merge. El cruce contra el árbol REAL vive acá y no
// sólo en un `auditar` a mano porque la suite es lo que TODO recibo cita en su `green`: un
// choque de numeración se pone rojo en la siguiente corrida, sin que nadie se acuerde.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RE_MIGRACION,
  auditarMigraciones,
  motivosDeAlarma,
  siguienteNumero,
  pad,
} from "./migraciones.mjs";

const MIGRACIONES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");

test("RE_MIGRACION: la forma es NNNN_<descripción>.sql", () => {
  assert.equal(RE_MIGRACION.test("0001_ledger_init.sql"), true);
  assert.equal(RE_MIGRACION.test("0037_lo_que_sea.sql"), true);
  assert.equal(RE_MIGRACION.test("37-sin-ceros.sql"), false);
  assert.equal(RE_MIGRACION.test("0037_sin_extension"), false);
  assert.equal(RE_MIGRACION.test("sin_numero.sql"), false);
});

test("auditarMigraciones: caso sano — números distintos y con forma ⇒ ok, sin motivos", () => {
  const aud = auditarMigraciones({ archivos: ["0001_a.sql", "0002_b.sql", "0036_c.sql"] });
  assert.equal(aud.ok, true);
  assert.deepEqual(motivosDeAlarma(aud), []);
  assert.equal(aud.total, 3);
});

test("EL DEFECTO: dos archivos con el MISMO prefijo ⇒ ROJO nombrando ambos", () => {
  // La forma exacta del riesgo: dos ramas acuñan 0037 y el árbol fusionado los trae a los dos.
  const aud = auditarMigraciones({ archivos: ["0036_a.sql", "0037_rama-a.sql", "0037_rama-b.sql"] });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.duplicados, [{ prefijo: "0037", archivos: ["0037_rama-a.sql", "0037_rama-b.sql"] }]);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("prefijo-duplicado: 0037")));
});

test("un .sql SIN la forma NNNN_ ⇒ ROJO (rompe la referencia numérica y `siguiente` no lo ve)", () => {
  const aud = auditarMigraciones({ archivos: ["0001_a.sql", "migracion_suelta.sql"] });
  assert.equal(aud.ok, false);
  assert.deepEqual(aud.malformados, ["migracion_suelta.sql"]);
  assert.ok(motivosDeAlarma(aud).some((m) => m.startsWith("migracion-malformada:")));
});

test("un archivo que NO es .sql no participa de la numeración (un README no es migración)", () => {
  const aud = auditarMigraciones({ archivos: ["0001_a.sql", "README.md"] });
  assert.equal(aud.ok, true);
  assert.equal(aud.total, 1);
});

test("siguienteNumero sale del MÁXIMO, no del conteo (contar reusaría un hueco)", () => {
  assert.equal(siguienteNumero(["0001_a.sql", "0003_c.sql"]), "0004");
  assert.equal(siguienteNumero([]), "0001");
  assert.equal(siguienteNumero(["0001_a.sql", "0002_b.sql", "0036_c.sql"]), "0037");
  assert.equal(pad(7), "0007");
});

test("siguienteNumero ignora lo que no tiene forma de migración", () => {
  assert.equal(siguienteNumero(["0036_a.sql", "README.md", "migracion_suelta.sql"]), "0037");
});

// --- CRUCE CONTRA EL ÁRBOL REAL ---------------------------------------------------------

test("CRUCE REAL: db/migrations/ no tiene dos archivos con el mismo prefijo NNNN", () => {
  const aud = auditarMigraciones({ archivos: readdirSync(MIGRACIONES) });
  assert.deepEqual(motivosDeAlarma(aud), [], "la numeración de migraciones está rota");
  assert.ok(aud.total >= 36, `db/migrations/ trae ${aud.total} archivos .sql`);
});

test("CRUCE REAL: no está verde por vacuidad — inyectar un duplicado lo pone rojo", () => {
  // Falsador del cruce de arriba: si el árbol real cambiara de forma y el cruce dejara de
  // mirar algo, este test seguiría verde y el de arriba también. Acá se demuestra que el
  // MISMO árbol real, con un solo archivo duplicado de más, se pone rojo.
  const archivos = readdirSync(MIGRACIONES);
  const ultimo = archivos.filter((f) => RE_MIGRACION.test(f)).sort().at(-1);
  const prefijo = ultimo.slice(0, 4);
  const gemelo = `${prefijo}_gemelo-sintetico.sql`;
  const aud = auditarMigraciones({ archivos: [...archivos, gemelo] });
  assert.equal(aud.ok, false);
  assert.ok(
    motivosDeAlarma(aud).some((m) => m.startsWith(`prefijo-duplicado: ${prefijo}`)),
    "el cruce real no detectó el duplicado inyectado",
  );
});

test("CRUCE REAL: `siguiente` rinde uno más que el máximo en disco", () => {
  const archivos = readdirSync(MIGRACIONES);
  const esperado = pad(
    Math.max(...archivos.filter((f) => RE_MIGRACION.test(f)).map((f) => Number(f.slice(0, 4)))) + 1,
  );
  assert.equal(siguienteNumero(archivos), esperado);
});
