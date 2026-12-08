// tanda: rapida
// Integración del CLI de SPEC-F2§B6. Todo dato es sintético.
// Correr: node --test scripts/lib/oraculo-csv-cli.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const CLI = "ops/dev/oraculo.sh";
const correr = (args) => spawnSync("sh", [CLI, ...args], { encoding: "utf8" });

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "oraculo-csv-cli-"));
  const extract = join(dir, "extract.json");
  const csv = join(dir, "actividad.csv");
  const allowlist = join(dir, "allowlist.json");
  writeFileSync(extract, JSON.stringify({
    periodo: "2026-06",
    filas: [{ fecha: "2026-06-10", monto_centavos: 987654, descripcion: "SECRETO_EXTRACT" }],
  }));
  writeFileSync(csv, "Fecha,Descripción,Cuenta,Importe\n10 Jun 2026,SECRETO_CSV,CUENTA_SECRETA,-9876.54\n");
  writeFileSync(allowlist, JSON.stringify(["CUENTA_SECRETA"]));
  return { extract, csv, allowlist };
}

test("§B6 CLI corre el oráculo y su salida es leak-safe de extremo a extremo", () => {
  const f = fixture();
  const r = correr([
    "--extract", f.extract, "--csv", f.csv, "--corte", "19", "--allowlist", f.allowlist,
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /VERIFICABLE/);
  assert.match(r.stdout, /matches_unicos: 1/);
  assert.match(r.stdout, /sin_contraparte_csv: 0/);
  assert.match(r.stdout, /sin_contraparte_extract: 0/);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /9876|987654|2026-06-10|SECRETO|CUENTA_SECRETA/);
});

test("§B6 CLI falla cerrado cuando falta la allowlist", () => {
  const f = fixture();
  const r = correr([
    "--extract", f.extract, "--csv", f.csv, "--corte", "19", "--allowlist", join(tmpdir(), "no-existe-oraculo.json"),
  ]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /NO-VERIFICABLE \[allowlist:archivo-ausente\]/);
  assert.doesNotMatch(`${r.stdout}${r.stderr}`, /9876|987654|2026-06-10|SECRETO|CUENTA_SECRETA/);
});

test("§B6 CLI rechaza banderas desconocidas nombrando las válidas", () => {
  const r = correr(["--bd"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bandera no reconocida: --bd/);
  assert.match(r.stderr, /--extract/);
});
