// Intención (pedido del capitán: los recibos funcionan con receipts/ vacío en la copia pública): una
// copia con INICIO sigue juzgando sus PROPIOS recibos. Una copia sintética con un solo recibo inválido
// tiene que decir «1 inválidos» y salir en rojo, no «0 recibos».
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { contenidoDeMarcador, stubDeRecibo } from "./registro-recibos.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("self-audit en una copia con INICIO juzga el recibo propio: un stub sin verificación sale inválido y en rojo", () => {
  const t = mkdtempSync(join(tmpdir(), "self-audit-copia-"));
  try {
    for (const d of ["scripts", "onboarding"]) cpSync(join(RAIZ, d), join(t, d), { recursive: true });
    mkdirSync(join(t, "receipts", "registro"), { recursive: true });
    writeFileSync(join(t, "receipts", "registro", "INICIO"), "0482\n");
    const archivo = "0483-recibo-propio.md";
    writeFileSync(join(t, "receipts", archivo), stubDeRecibo("0483", "recibo-propio"));
    writeFileSync(join(t, "receipts", "registro", "0483"), contenidoDeMarcador(archivo));
    const r = spawnSync(process.execPath, [join(t, "scripts", "self-audit.mjs"), "--no-reexec", "--quiet"], { encoding: "utf8", env: { ...process.env, NODE_NO_WARNINGS: "1" } });
    assert.match(r.stdout, /self-audit: 1 recibos — 0 válidos, 1 inválidos, 0 heredados/);
    assert.notEqual(r.status, 0);
  } finally { rmSync(t, { recursive: true, force: true }); }
});
