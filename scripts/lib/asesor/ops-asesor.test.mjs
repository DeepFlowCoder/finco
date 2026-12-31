// tanda: rapida
// `ops/asesor.sh` (SPEC-finanzas§asesor): conectar imprime JSON VÁLIDO y no escribe la
// configuración de Claude Desktop; estado no crea nada; probar no toca data/.

import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { lineasDeCondiciones } from "./condiciones.mjs";
import { MARCA_INICIO, MARCA_FIN, NOMBRE_DEL_SERVIDOR } from "../../asesor.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const GUION = join(RAIZ, "ops", "asesor.sh");
const correr = (args, env = {}) => spawnSync("bash", [GUION, ...args], { cwd: RAIZ, env: { ...process.env, ...env }, encoding: "utf8" });

function bloqueJson(salida) {
  const lineas = salida.split("\n");
  const i = lineas.indexOf(MARCA_INICIO), f = lineas.indexOf(MARCA_FIN);
  assert.ok(i >= 0 && f > i, "faltan las marcas del bloque");
  return JSON.parse(lineas.slice(i + 1, f).join("\n"));
}

test("conectar imprime un bloque JSON válido, con rutas ABSOLUTAS a node, al servidor y al ledger", () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-conectar-"));
  try {
    const db = join(dir, "no-existe", "ledger.sqlite");
    const r = correr(["conectar"], { FC_DB: db });
    assert.equal(r.status, 0, r.stderr);
    const cfg = bloqueJson(r.stdout);
    assert.deepEqual(Object.keys(cfg), ["mcpServers"]);
    const s = cfg.mcpServers[NOMBRE_DEL_SERVIDOR];
    assert.ok(isAbsolute(s.command) && existsSync(s.command), "node tiene que ir por ruta absoluta");
    assert.deepEqual(s.args, [join(RAIZ, "scripts", "asesor-mcp.mjs"), "--db", db]);
    assert.match(r.stdout, /Ayudar a mejorar Claude/, "la condición del capitán va en los pasos");
    // The conditions come from the constant the app also prints (FINC-50, cfo-condiciones): the retention is declared, not zero.
    for (const linea of lineasDeCondiciones()) assert.ok(r.stdout.includes(linea), linea);
    assert.match(r.stdout, /chats sin\s+historial[\s\S]*borra la conversación/, "la disciplina del capitán va en los pasos");
    assert.match(r.stdout, /no existe el ledger/);
    assert.equal(existsSync(db), false, "conectar no abre ni crea el ledger");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("conectar NO escribe la configuración de Claude Desktop: no la nombra como destino", () => {
  for (const f of ["ops/asesor.sh", "scripts/asesor.mjs"]) {
    const t = readFileSync(join(RAIZ, f), "utf8");
    assert.doesNotMatch(t, /Application Support|Library\/|writeFile|appendFile|>\s*"?\$HOME|>\s*~/, f);
  }
});

test("estado sin bitácora dice 0 de 60 y no crea nada", () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-estado-"));
  try {
    const bit = join(dir, "bitacora");
    const r = correr(["estado"], { FC_BITACORA: bit });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /0 de 150 sobres/);
    assert.equal(existsSync(bit), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("probar llama una vez a cada herramienta contra un ledger sintético y sale OK", () => {
  const r = correr(["probar"]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`tools/list: ${NOMBRES_DE_HERRAMIENTA.length} herramienta`));
  assert.equal((r.stdout.match(/^✓ /gm) ?? []).length, NOMBRES_DE_HERRAMIENTA.length);
  assert.match(r.stdout, /ledger sintético intacto/);
  assert.match(r.stdout, /^OK$/m);
});

test("sin subcomando, el guion enseña su uso y sale 2; las líneas caben en 40 columnas", () => {
  const r = correr([]);
  assert.equal(r.status, 2);
  for (const l of r.stdout.split("\n").filter((x) => x.startsWith("  sh "))) assert.ok(l.trim().length <= 40, l);
});

// ── censo (§asesor-A8, PR 1): SÓLO conteos. Falsador de centinelas de cifra y de etiqueta. ──
import { createHash } from "node:crypto";
import { openLedger } from "../ledger.mjs";
import { crearLedgerSintetico, CRUDOS_SINTETICOS } from "./ledger-sintetico.mjs";

/** Montos CENTINELA: inconfundibles, y en las tres formas en que podrían imprimirse. */
const CENTINELAS = [7654321, 8765432, 4321987, 120000, 300000, 80000];
const formas = (c) => [String(c), String(c / 100), (c / 100).toLocaleString("en-US"), (c / 100).toFixed(2)];

test("censo imprime SÓLO conteos: ni un monto centinela, ni una etiqueta, y el ledger queda intacto", () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-censo-"));
  try {
    const db = crearLedgerSintetico(join(dir, "ledger.sqlite"));
    const l = openLedger(db);
    l.prepare("INSERT INTO gasto_fijo (etiqueta, monto_centavos, sesion_id) VALUES (?, ?, ?)").run("fijo-sintetico-centinela", 7654321, "s");
    l.prepare("INSERT INTO cuenta (etiqueta, saldo_centavos, sesion_id) VALUES (?, ?, ?)").run("cuenta-sintetica-centinela", 8765432, "s");
    l.prepare("INSERT INTO perfil (sesion_id, dependientes, caja_chica) VALUES (?, ?, ?)").run("s", null, "4321987");
    l.close();
    const antes = createHash("sha256").update(readFileSync(db)).digest("hex");
    const r = correr(["censo"], { FC_DB: db });
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout + r.stderr;
    assert.match(out, /censo de huecos/);
    assert.match(out, /por clase de hueco/);
    assert.match(out, /gasto-fijo|presupuesto\s+\d/, "el gasto sin clase tiene que contarse");
    // §documentos-6: la clase `documentos` — pólizas por estado, contratos y sin leer, del REGISTRO.
    assert.match(out, /documentos registrados: 0 contrato\(s\) · 1 sin leer/);
    // el censo corre con el reloj real: la póliza sintética cae en vigente, por vencer o vencida, pero en UNA
    const vivas = ["vigente", "por-vencer", "vencido"].map((e) => Number(out.match(new RegExp(`^ {2}${e} +(\\d+)$`, "m"))?.[1]));
    assert.equal(vivas.reduce((x, n) => x + n, 0), 1, "la póliza registrada cuenta una vez");
    assert.match(out, /^ {2}sin-dato {7}3$/m);
    // tres tipos sin fila, más la renovación si la póliza ya no está vigente
    const preguntasDeSeguros = 3 + (vivas[0] === 1 ? 0 : 1);
    assert.match(out, new RegExp(`^ {2}documentos +${preguntasDeSeguros} +sh ops/documentos\\.sh$`, "m"), "las preguntas de seguros cuentan en su clase");
    for (const c of CENTINELAS) for (const f of formas(c)) assert.equal(out.includes(f), false, `un monto centinela salió en el censo (${f.length} chars)`);
    for (const e of [...CRUDOS_SINTETICOS, "fijo-sintetico-centinela", "cuenta-sintetica-centinela"]) assert.equal(out.includes(e), false, "una etiqueta salió en el censo");
    // Sólo conteos: sobre este ledger ningún número del censo pasa de dos cifras.
    for (const n of out.match(/\d+/g) ?? []) assert.ok(n.length <= 2, `número sospechoso en el censo (${n.length} dígitos)`);
    assert.equal(createHash("sha256").update(readFileSync(db)).digest("hex"), antes, "el censo modificó el ledger");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("censo sobre un ledger ausente se niega nombrado y no lo crea", () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-censo-"));
  try {
    const db = join(dir, "no-existe.sqlite");
    const r = correr(["censo"], { FC_DB: db });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /no se pudo leer el ledger \[ledger-ausente\]/);
    assert.equal(existsSync(db), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
