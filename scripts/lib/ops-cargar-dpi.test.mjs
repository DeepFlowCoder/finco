import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const RAIZ = resolve(import.meta.dirname, "../..");

function arnes() {
  const dir = mkdtempSync(join(tmpdir(), "ops-cargar-dpi-"));
  const bin = join(dir, "bin");
  const captura = join(dir, "argv.txt");
  const capturaPlan = join(dir, "plan-argv.txt");
  mkdirSync(bin);
  const node = join(bin, "node");
  writeFileSync(node, `#!/bin/sh
case "$1" in
  scripts/cargar.mjs)
    shift
    printf '%s\n' "$@" > "$FC_CAPTURA_PLAN"
    printf '/tmp/estado-sintetico.pdf\\t_cuentas/santander/corriente\\tsantander-débito\\n'
    ;;
  scripts/ingesta-pdf.mjs)
    shift
    : > "$FC_CAPTURA"
    dpi=""
    while [ "$#" -gt 0 ]; do
      printf '%s\\n' "$1" >> "$FC_CAPTURA"
      if [ "$1" = "--dpi" ]; then
        shift
        dpi="$1"
        printf '%s\\n' "$1" >> "$FC_CAPTURA"
      fi
      shift
    done
    [ -z "$dpi" ] || printf 'resolución: %s dpi\\n' "$dpi" >&2
    ;;
  *)
    echo "node inesperado: $1" >&2
    exit 99
    ;;
esac
`);
  chmodSync(node, 0o755);

  return {
    captura,
    capturaPlan,
    correr(...args) {
      return spawnSync("sh", ["ops/cargar.sh", ...args], {
        cwd: RAIZ,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          FC_CAPTURA: captura,
          FC_CAPTURA_PLAN: capturaPlan,
        },
      });
    },
    limpiar() { rmSync(dir, { recursive: true, force: true }); },
  };
}

test("ops/cargar.sh OCR reenvía un dpi explícito y deja visible la resolución usada", (t) => {
  const a = arnes();
  t.after(a.limpiar);

  const r = a.correr("ocr", "corriente", "2026-01", "dpi", "450");
  assert.equal(r.status, 0, r.stderr);
  const argv = readFileSync(a.captura, "utf8").trim().split("\n");
  const argvPlan = readFileSync(a.capturaPlan, "utf8").trim().split("\n");
  assert.deepEqual(argv.filter((x) => x === "--dpi" || x === "450"), ["--dpi", "450"]);
  assert.ok(argv.includes("--ocr"));
  assert.ok(argvPlan.includes("--ocr"));
  assert.ok(!argv.includes("--force"));
  assert.ok(!argv.includes("--sin-asercion"));
  assert.match(r.stderr, /resolución: 450 dpi/);
  assert.ok("sh ops/cargar.sh ocr corriente 2026-01 dpi 450".length <= 56);
});

test("ops/cargar.sh OCR conserva el default y el corte posicional cuando no se pide dpi", (t) => {
  const a = arnes();
  t.after(a.limpiar);

  let r = a.correr("ocr", "corriente", "2026-01");
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!readFileSync(a.captura, "utf8").includes("--dpi"));

  r = a.correr("ocr", "corriente", "2026-01", "19");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readFileSync(a.captura, "utf8").trim().split("\n").filter((x) => x === "--corte" || x === "19"), ["--corte", "19"]);
  assert.ok(!readFileSync(a.captura, "utf8").includes("--dpi"));
});

test("ops/cargar.sh OCR acepta corte y dpi juntos", (t) => {
  const a = arnes();
  t.after(a.limpiar);

  const r = a.correr("ocr", "corriente", "2026-01", "19", "dpi", "450");
  assert.equal(r.status, 0, r.stderr);
  const argv = readFileSync(a.captura, "utf8").trim().split("\n");
  assert.deepEqual(argv.filter((x) => ["--corte", "19", "--dpi", "450"].includes(x)), ["--corte", "19", "--dpi", "450"]);
  assert.ok("sh ops/cargar.sh ocr corriente 2026-01 19 dpi 450".length <= 56);
});

test("ops/cargar.sh OCR rechaza un dpi que no sea entero positivo y lo nombra", (t) => {
  const a = arnes();
  t.after(a.limpiar);

  for (const dpi of ["", "0", "-1", "3.5", "abc"]) {
    const args = ["ocr", "corriente", "2026-01", "dpi"];
    if (dpi) args.push(dpi);
    const r = a.correr(...args);
    assert.equal(r.status, 2, `dpi=${JSON.stringify(dpi)}\n${r.stderr}`);
    assert.match(r.stderr, /dpi inválido:/);
    assert.match(r.stderr, /entero positivo/);
  }
});
