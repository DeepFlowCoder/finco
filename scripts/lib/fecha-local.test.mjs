// Tests de `fecha-local.mjs` (recibo 0309): el «hoy» del capitán es el de su calendario.
//
// Dos mitades. (1) La lib, PURA, con el huso de la Ciudad de México fijado en ESTE proceso: a las
// 19:30 del día D, «hoy» es D (en UTC ya es D+1). (2) Una prueba de SINTAXIS: ningún archivo del
// repo fuera de la lib vuelve a sacar un «hoy» del reloj con `toISOString` (UTC) ni se arma su
// propio día local; el que lo necesite importa `hoyLocal`/`mesLocal`.
// La mitad de punta a punta (los CLI y la app con el reloj congelado) vive en `hoy-de-noche.test.mjs`.

process.env.TZ = "America/Mexico_City";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { hoyLocal, mesLocal, horaLocal } from "./fecha-local.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");

// 19:30 del 6 de octubre en la Ciudad de México (UTC−6, sin horario de verano desde 2022).
const NOCHE = new Date("2026-10-07T01:30:00Z");

test("a las 19:30 del día D, hoy es D (no el D+1 de UTC)", () => {
  assert.equal(NOCHE.toISOString().slice(0, 10), "2026-10-07"); // el defecto, a la vista
  assert.equal(hoyLocal(NOCHE), "2026-10-06");
});

test("el último día del mes de noche sigue siendo ese mes", () => {
  const n = new Date("2026-11-01T05:59:00Z"); // 31 oct, 23:59 local
  assert.equal(hoyLocal(n), "2026-10-31");
  assert.equal(mesLocal(n), "2026-10");
});

test("la medianoche local SÍ cambia el día", () => {
  assert.equal(hoyLocal(new Date("2026-10-07T06:00:00Z")), "2026-10-07");
  assert.equal(hoyLocal(new Date("2026-10-07T05:59:59Z")), "2026-10-06");
});

test("sin argumento, es el reloj del proceso", () => {
  assert.match(hoyLocal(), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(mesLocal(), /^\d{4}-\d{2}$/);
});

test("horaLocal muestra la hora del capitán, no la de Greenwich", () => {
  assert.equal(horaLocal("2026-10-07T01:34:00.000Z"), "2026-10-06 19:34");
  assert.equal(horaLocal(NOCHE), "2026-10-06 19:30");
});

test("horaLocal: lo ilegible es «?», jamás una hora inventada", () => {
  for (const v of [null, undefined, "", "ayer", 42, {}]) assert.equal(horaLocal(v), "?");
});

// ── La sintaxis: un solo «hoy» ──────────────────────────────────────────────────────────

/** Las formas de sacar el día del RELOJ sin pasar por la lib. */
const PROHIBIDAS = [
  // UTC: de 18:00 a medianoche en la Ciudad de México es mañana.
  /new Date\(\)\.toISOString\(\)\.slice\(0,\s*(10|7)\)/,
  /new Date\(Date\.now\(\)\)\.toISOString\(\)\.slice\(0,\s*(10|7)\)/,
  // Local pero a mano: es correcto hoy y es una segunda fuente mañana.
  /new Date\(\)\.toLocaleDateString\(/,
  /toLocaleDateString\(\s*["']sv-SE["']/,
  /marcaDeTiempo\([^)]*\)\.slice\(0,\s*(10|7)\)/,
];

/** Los archivos que PUEDEN nombrar las formas: la lib y esta misma prueba. */
const EXENTOS = new Set(["scripts/lib/fecha-local.mjs", "scripts/lib/fecha-local.test.mjs"]);

function archivos(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...archivos(p));
    else if (/\.(mjs|js|sh)$/.test(e.name)) out.push(p);
  }
  return out;
}

test("sintaxis: ningún «hoy» del reloj fuera de fecha-local.mjs", () => {
  const malos = [];
  for (const dir of ["scripts", "tests", "ops"]) {
    for (const p of archivos(join(RAIZ, dir))) {
      const rel = relative(RAIZ, p);
      if (EXENTOS.has(rel)) continue;
      readFileSync(p, "utf8").split("\n").forEach((l, i) => {
        if (PROHIBIDAS.some((re) => re.test(l))) malos.push(`${rel}:${i + 1}`);
      });
    }
  }
  assert.deepEqual(malos, [], `«hoy» fuera de la lib (usa hoyLocal/mesLocal de scripts/lib/fecha-local.mjs):\n${malos.join("\n")}`);
});

test("sintaxis: la prueba SÍ atrapa la forma prohibida (control positivo)", () => {
  const linea = "const hoy = new Date().toISOString().slice(0, 10);";
  assert.ok(PROHIBIDAS.some((re) => re.test(linea)));
  assert.ok(PROHIBIDAS.some((re) => re.test("const m = new Date().toISOString().slice(0,7);")));
  assert.ok(PROHIBIDAS.some((re) => re.test('const h = new Date().toLocaleDateString("sv-SE");')));
  // Una MARCA DE TIEMPO completa en UTC no es un «hoy»: se queda como está.
  assert.ok(!PROHIBIDAS.some((re) => re.test("ingerido_en: new Date().toISOString(),")));
  // La aritmética de fechas sobre un día ya dado tampoco mira el reloj.
  assert.ok(!PROHIBIDAS.some((re) => re.test("return d.toISOString().slice(0, 10);")));
});
