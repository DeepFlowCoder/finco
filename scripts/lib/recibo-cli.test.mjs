// Intención (pedido del capitán al hacer público finco): los recibos funcionan con `receipts/` vacío
// y numeran desde el siguiente número del registro privado. Un árbol sintético con sólo
// `receipts/registro/INICIO` hace de la copia pública recién nacida.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "recibo.mjs");

function copiaVacia(inicio) {
  const t = mkdtempSync(join(tmpdir(), "recibo-cli-"));
  mkdirSync(join(t, "receipts", "registro"), { recursive: true });
  if (inicio) writeFileSync(join(t, "receipts", "registro", "INICIO"), `${inicio}\n`);
  return t;
}
const recibo = (cwd, ...a) => spawnSync(process.execPath, [CLI, "--receipts", "receipts", ...a], { cwd, encoding: "utf8" });
const ultimaLinea = (r) => r.stdout.trim().split("\n").at(-1);

test("recibo: en una copia vacía con INICIO el siguiente número es el que sigue al último del registro de origen", () => {
  const t = copiaVacia("0482");
  try {
    assert.equal(ultimaLinea(recibo(t, "siguiente")), "0483");
    assert.equal(recibo(t, "auditar").status, 0);
    const r = recibo(t, "nuevo", "primer-recibo-publico");
    assert.equal(r.status, 0, r.stderr);
    assert.ok(existsSync(join(t, "receipts", "0483-primer-recibo-publico.md")));
    assert.equal(readFileSync(join(t, "receipts", "registro", "0483"), "utf8"), "0483-primer-recibo-publico.md\n");
    assert.equal(ultimaLinea(recibo(t, "siguiente")), "0484");
    assert.equal(recibo(t, "auditar").status, 0);
  } finally { rmSync(t, { recursive: true, force: true }); }
});

test("recibo: sin INICIO una copia vacía numeraría desde 0001, que es lo que INICIO evita", () => {
  const t = copiaVacia(null);
  try {
    assert.equal(ultimaLinea(recibo(t, "siguiente")), "0001");
  } finally { rmSync(t, { recursive: true, force: true }); }
});
