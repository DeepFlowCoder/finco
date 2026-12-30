// Intent: the terminal door of the shared book: it names the kind, simulates without writing, saves only with the
// simulation's token, and rejects an unknown flag with exit 2. Invented household in a temp folder.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate } from "./lib/ledger.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "libro-cli-"));
  for (const d of ["config", "data/base_datos", "data/hogar"]) mkdirSync(join(dir, d), { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, "data/hogar/personas.json"), JSON.stringify([{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }]), { mode: 0o600 });
  const db = openLedger(join(dir, "data/base_datos/ledger.sqlite")); migrate(db, join(RAIZ, "db/migrations")); db.close();
  const banderas = ["--db", join(dir, "data/base_datos/ledger.sqlite"), "--config", join(dir, "config"), "--datos", join(dir, "data"), "--dir", join(dir, "data/hogar")];
  const libro = (...a) => spawnSync(process.execPath, [join(RAIZ, "scripts/libro.mjs"), ...a, ...banderas], { encoding: "utf8" });
  return { dir, libro };
}

test("tipo, simulate, save with the token, and the balances after", () => {
  const { dir, libro } = hogar();
  try {
    assert.match(libro("tipo").stdout, /finanzas/);
    assert.match(libro("tipo", "--fijar", "libro-compartido").stdout, /libro-compartido/);
    const persona = JSON.stringify({ acto: "persona-anadir", nombre: "Ana", persona_hogar: "titular:ana@ejemplo.test" });
    const sim = libro("simular", "--acto", persona);
    assert.equal(sim.status, 0, sim.stderr);
    const token = /token ([0-9a-f]{64})/.exec(sim.stdout)[1];
    assert.equal(libro("saldos").stdout.trim(), "", "a simulation writes nothing");
    const malo = libro("aplicar", "--acto", persona, "--token", "0".repeat(64));
    assert.equal(malo.status, 1);
    assert.match(malo.stderr, /simulacion-caducada/);
    assert.equal(libro("aplicar", "--acto", persona, "--token", token).status, 0);
    assert.match(libro("saldos").stdout, /^1 · Ana · 0$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("an unknown flag is rejected with exit 2", () => {
  const { dir, libro } = hogar();
  try {
    const r = libro("saldos", "--bd", "x");
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--bd/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
