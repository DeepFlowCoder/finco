// Tests de cli-args — SPEC-F2§A1. El parser de flags aprende la lección de BOOLEANAS:
// un flag booleano vale true y NO se come el token siguiente.
// Correr: node --test scripts/lib/cli-args.test.mjs
//
// SABOTAJE (verificado en disco): revertir la rama de `booleanas` en parseArgs (volver a
// `out[k] = argv[++i]` incondicional) ⇒ los tests 1 y 2 ROJOS.

import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, BanderaDesconocida, mensajeBanderaDesconocida } from "./cli-args.mjs";

const BOOLEANAS = new Set(["plan", "backfill"]);
const CONOCIDAS = new Set(["convencion", "institucion", "periodo", "db", ...BOOLEANAS]);

test("§A1.1 — el comando exacto que falló en vivo: --backfill NO se come --convencion", () => {
  const out = parseArgs(["saldos", "--backfill", "--convencion", "deuda"], BOOLEANAS);
  assert.equal(out.backfill, true);
  assert.equal(out.convencion, "deuda");
  assert.deepEqual(out._, ["saldos"]);
});

test("§A1.2 — el orden no importa: --backfill al final NO queda undefined", () => {
  const out = parseArgs(["saldos", "--convencion", "deuda", "--backfill"], BOOLEANAS);
  assert.equal(out.convencion, "deuda");
  assert.equal(out.backfill, true); // hoy quedaría undefined y correría OTRO subcomando en silencio
  assert.deepEqual(out._, ["saldos"]);
});

test("§A1.3 — el camino de solo-lectura no cambia: sin --backfill queda undefined", () => {
  const out = parseArgs(["saldos"], BOOLEANAS);
  assert.equal(out.backfill, undefined);
  assert.deepEqual(out._, ["saldos"]);
});

test("§A1.4 — los flags CON valor no se ven afectados (congelar intacto)", () => {
  const out = parseArgs(["congelar", "--institucion", "amex", "--periodo", "2026-08"], BOOLEANAS);
  assert.equal(out.institucion, "amex");
  assert.equal(out.periodo, "2026-08");
  assert.deepEqual(out._, ["congelar"]);
});

test("§A1 — --plan entra al set (era caso especial): vale true, no consume token", () => {
  const out = parseArgs(["listar", "--plan"], BOOLEANAS);
  assert.equal(out.plan, true);
  assert.deepEqual(out._, ["listar"]);
});

// LISTA BLANCA — el incidente del 2026-08-31: el tablero corrió contra la base REAL, salió con
// datos de EJEMPLO y nada avisó, porque la bandera desconocida se guardaba sin usarse.
//
// SABOTAJE (verificado en disco): borrar la línea `if (conocidas && !conocidas.has(k)) throw`
// ⇒ los tres tests de abajo ROJOS.

test("lista blanca — una bandera desconocida se RECHAZA, no se guarda", () => {
  assert.throws(
    () => parseArgs(["--bd", "/ruta/ledger.sqlite"], BOOLEANAS, CONOCIDAS),
    (e) => e instanceof BanderaDesconocida && e.bandera === "--bd",
  );
});

test("lista blanca — el mensaje NOMBRA la bandera y lista las válidas", () => {
  const msg = mensajeBanderaDesconocida("--bd", CONOCIDAS);
  assert.match(msg, /--bd/);
  assert.match(msg, /--db/); // la que probablemente quiso escribir
});

test("lista blanca — sin `conocidas` el parser NO rechaza (compatibilidad hacia atrás)", () => {
  const out = parseArgs(["--loquesea", "x"], BOOLEANAS);
  assert.equal(out.loquesea, "x");
});

test("lista blanca — las banderas legítimas siguen entrando iguales", () => {
  const out = parseArgs(["congelar", "--institucion", "amex", "--backfill"], BOOLEANAS, CONOCIDAS);
  assert.equal(out.institucion, "amex");
  assert.equal(out.backfill, true);
  assert.deepEqual(out._, ["congelar"]);
});
