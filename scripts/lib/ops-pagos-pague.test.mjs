// Tests de `ops/pagos.sh pague | pagos | desmarcar` (SPEC-finanzas§pago-hecho-4).
//
// LA PROPIEDAD, la misma de `declarar`: ningún monto viaja en ARGV. Se mide por SINTAXIS sobre el
// guion sin comentarios y EN VIVO, con un `node` de descarte primero en el PATH que anota el argv de
// CADA invocación: el centinela tecleado llega al ledger y no aparece en ninguno. Y un monto que el
// modelo ya tiene no se confirma si no se pudo VER (sin terminal, no se marca nada).

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, leerPagosHechos } from "./ledger.mjs";
import { ledgerDePagosEnDisco } from "./pago-hecho-sintetico.mjs";
import { hoyLocal } from "./fecha-local.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GUION = join(RAIZ, "ops", "pagos.sh");
const CODIGO = readFileSync(GUION, "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const filas = (ruta) => { const db = openLedger(ruta); try { return leerPagosHechos(db); } finally { db.close(); } };

/** Un `node` de descarte que anota su argv y le pasa todo al node real. */
function nodeQueAnota(dir) {
  const bin = join(dir, "bin");
  const log = join(dir, "argv.log");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "node"), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${process.execPath}' "$@"\n`);
  chmodSync(join(bin, "node"), 0o755);
  return { bin, log };
}
const guion = (args, { entrada = "", ruta, bin = null }) => spawnSync("bash", [GUION, ...args], {
  input: entrada, encoding: "utf8", cwd: RAIZ,
  env: { ...process.env, ...(bin ? { PATH: `${bin}:${process.env.PATH}` } : {}), FC_DB: ruta },
});

test("sintaxis: la ÚNICA invocación de marcar-pago que lleva un monto tecleado lo recibe por printf | (stdin)", () => {
  const conMonto = CODIGO.split("\n").filter((l) => l.includes("__ph_monto"));
  assert.ok(conMonto.length >= 1);
  for (const l of conMonto) {
    assert.ok(!/\bnode\b/.test(l) || /printf '%s\\n' "\$__ph_monto" \| node "\$CLI" marcar-pago /.test(l), `el monto entra a un node por argv: ${l.trim()}`);
  }
  assert.match(CODIGO, /--tipo "\$__ph_tipo" --del-modelo <\/dev\/null/, "el monto del modelo lo toma el escritor, no el guion");
  assert.ok(!/--monto(?![a-z-])/.test(CODIGO));
});

test("EN VIVO `pague` (otro): el centinela llega al ledger y NO aparece en el argv de ningún proceso ni en la salida", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const { bin, log } = nodeQueAnota(dir);
    // respuestas: renglón 1 (la tarjeta) · tipo otro · Enter = hoy · el monto
    const r = guion(["pague"], { entrada: ["1", "otro", "", "4332.17", ""].join("\n"), ruta, bin });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(existsSync(log), "el node de descarte no se usó: la medición sería vacía");
    const argv = readFileSync(log, "utf8");
    assert.ok(argv.split("\n").filter(Boolean).length >= 3);
    assert.ok(!argv.includes("4332"), "el monto viajó en argv");
    assert.ok(!(r.stdout + r.stderr).includes("4332"), "la salida imprimió el monto");
    const [f] = filas(ruta);
    assert.deepEqual([f.entidad, f.etiqueta, f.tipo, f.centavos, f.fecha], ["tarjeta", "Azul", "otro", 433217, hoyLocal()]);
    assert.match(r.stdout, /MARCADO — pago #1 · tarjeta Azul/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("EN VIVO `pague` (minimo): sin confirmar con `s` NO se marca nada — Enter y fin de entrada son NO", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const r = guion(["pague"], { entrada: ["1", "minimo", ""].join("\n"), ruta });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.equal(filas(ruta).length, 0);
    assert.doesNotMatch(r.stdout + r.stderr, /500\.00/, "el monto del modelo salió por la terminal y no por /dev/tty");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("EN VIVO `pague`: un tipo que no admite esa deuda se niega antes de preguntar el monto", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    const r = guion(["pague"], { entrada: ["1", "previsto", ""].join("\n"), ruta });
    assert.equal(r.status, 2);
    assert.match(r.stdout, /tipo no válido/);
    assert.equal(filas(ruta).length, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("EN VIVO `pagos` y `desmarcar`: lista la marca con su estado; retirar pide motivo y no borra", () => {
  const { dir, ruta } = ledgerDePagosEnDisco();
  try {
    guion(["pague"], { entrada: ["1", "otro", "", "4332.17", ""].join("\n"), ruta });
    const l = guion(["pagos"], { ruta });
    assert.equal(l.status, 0, l.stderr);
    assert.match(l.stdout, /#1 tarjeta Azul/);
    assert.ok(!l.stdout.includes("4332"));
    assert.equal(guion(["desmarcar", "x"], { ruta }).status, 2);
    assert.equal(guion(["desmarcar", "1"], { entrada: "\n", ruta }).status, 1, "sin motivo no se retira nada");
    const d = guion(["desmarcar", "1"], { entrada: "2\n", ruta });
    assert.equal(d.status, 0, d.stdout + d.stderr);
    const [f] = filas(ruta);
    assert.deepEqual([f.retiro_motivo, Boolean(f.retirado_en)], ["duplicado", true]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
