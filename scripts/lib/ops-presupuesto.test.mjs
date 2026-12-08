// tanda: rapida
// El atajo de presupuesto: composición leak-safe y declaraciones por stdin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, migrate, leerDeclaraciones } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GUION = join(RAIZ, "ops", "presupuesto.sh");
const CODIGO = readFileSync(GUION, "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");

const correr = (args, { db, input = "" } = {}) => spawnSync("bash", [GUION, ...args], {
  cwd: RAIZ, input, encoding: "utf8",
  env: { ...process.env, FC_DB: db, FC_HOY: "2026-10-07", FC_RAIZ: dirname(db) },
});

test("sintaxis: ayuda de 40 columnas, --montos en un solo sitio y ninguna cifra por argv", () => {
  const uso = CODIGO.slice(CODIGO.indexOf('echo "uso:"'));
  for (const l of uso.split("\n").filter((x) => x.includes("sh ops/presupuesto.sh"))) {
    const cmd = l.replace(/^\s*echo "\s*/, "").replace(/"\s*$/, "");
    assert.ok(cmd.length <= 40, `${cmd} mide ${cmd.length}`);
  }
  assert.equal((CODIGO.match(/permiso=\(--montos\)/g) ?? []).length, 1);
  assert.ok(!/--monto(?!s)|--valor|--pct\b/.test(CODIGO));
  assert.match(CODIGO, /printf '%s\\n' "\$__pr_valor" \| node .*onboarding-mantenimiento\.mjs/);
});

test("declarar guarda sólo porcentajes válidos y rechaza argv y fuera de rango", () => {
  const dir = mkdtempSync(join(tmpdir(), "ops-presupuesto-"));
  const dbPath = join(dir, "ledger.sqlite");
  try {
    const db = openLedger(dbPath); migrate(db, join(RAIZ, "db", "migrations")); db.close();
    const bien = correr(["declarar"], { db: dbPath, input: "60\n40\n55\n" });
    assert.equal(bien.status, 0, bien.stdout + bien.stderr);
    const lectura = openLedger(dbPath);
    assert.deepEqual(leerDeclaraciones(lectura).map((d) => [d.clase, d.pct]), [
      ["nivel-de-ajuste", 60], ["pct-mixto-necesario", 40], ["pct-sincat-necesario", 55],
    ]);
    lectura.close();

    const argv = correr(["declarar", "80"], { db: dbPath });
    assert.equal(argv.status, 2);
    assert.match(argv.stderr, /no recibe argumentos/);

    const mal = correr(["declarar"], { db: dbPath, input: "101\n\n\n" });
    assert.notEqual(mal.status, 0);
    assert.match(mal.stderr, /pct-invalido/);
    const final = openLedger(dbPath);
    assert.equal(leerDeclaraciones(final).find((d) => d.clase === "nivel-de-ajuste").pct, 60);
    final.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("sin argumentos, un ledger sintético nunca imprime $", () => {
  const dir = mkdtempSync(join(tmpdir(), "ops-presupuesto-plan-"));
  const dbPath = join(dir, "ledger.sqlite");
  try {
    const db = openLedger(dbPath);
    migrate(db, join(RAIZ, "db", "migrations"));
    db.prepare("INSERT INTO participante (nombre, sesion_id) VALUES (?,?)").run("Persona sintética", "s1");
    db.prepare("INSERT INTO ingreso (etiqueta, modalidad, neto_centavos, periodicidad_pago, dia_pago, inicio, sesion_id) VALUES (?,?,?,?,?,?,?)")
      .run("Persona sintética", "observado", 100000, "mensual", 15, "2026-01-01", "s1");
    db.close();
    const r = correr([], { db: dbPath });
    assert.ok(!`${r.stdout}${r.stderr}`.includes("$"), r.stdout + r.stderr);
    assert.notEqual(r.status, 2, r.stdout + r.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
