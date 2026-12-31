import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { crearLedgerSintetico, CRUDOS_SINTETICOS, HOY_SINTETICO } from "./ledger-sintetico.mjs";
import { hablarConServidor } from "./probar.mjs";
import { NOMBRES_DE_HERRAMIENTA } from "./herramientas.mjs";

const RAIZ = resolve(import.meta.dirname, "../../..");
const sha = (p) => createHash("sha256").update(readFileSync(p)).digest("hex");

test("MCP stdio: initialize → tools/list → tools/call contra ledger sintético y sólo lectura", async () => {
  const dir = mkdtempSync(join(tmpdir(), "asesor-mcp-"));
  try {
    const dbPath = join(dir, "ledger-sintetico.sqlite");
    crearLedgerSintetico(dbPath);
    const antes = sha(dbPath);
    const { codigo, respuestas } = await hablarConServidor({
      dbPath, bitacora: join(dir, "bitacora"), hoy: HOY_SINTETICO,
      llamadas: [["deuda-total", { metodo: "avalancha" }], ["gasto-por-categoria", { mes: "2031-03" }]],
    });
    assert.equal(codigo, 0);
    assert.equal(respuestas.length, 4);
    assert.equal(respuestas[0].result.serverInfo.name, "finanzas-asesor-local");
    assert.equal(respuestas[1].result.tools.length, NOMBRES_DE_HERRAMIENTA.length);
    const llamada = respuestas[2].result;
    assert.equal(llamada.isError, undefined);
    const sobre = JSON.parse(llamada.content[0].text);
    assert.equal(sobre.deuda_centavos, 200000);
    assert.deepEqual(sobre.orden.map((x) => x.deuda), ["tarjeta A", "préstamo 1"]);
    const gasto = JSON.parse(respuestas[3].result.content[0].text);
    assert.equal(gasto.por_categoria["gasto.restaurantes"], 20000);
    const bytes = JSON.stringify(respuestas);
    for (const crudo of CRUDOS_SINTETICOS) assert.equal(bytes.includes(crudo), false, "un crudo salió por el transmisor");
    assert.equal(sha(dbPath), antes, "el servidor modificó el ledger");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("la clausura del servidor no trae red, escritura del libro ni apertura mutable", () => {
  // Writes to the audit, progress receipt and proposal store must stay outside the ledger reader.
  const servidor = readFileSync(join(RAIZ, "scripts/asesor-mcp.mjs"), "utf8");
  const disco = readFileSync(join(RAIZ, "scripts/lib/asesor/disco.mjs"), "utf8");
  const bitacora = readFileSync(join(RAIZ, "scripts/lib/asesor/bitacora-disco.mjs"), "utf8");
  const fuente = `${servidor}\n${disco}`;
  assert.doesNotMatch(fuente, /node:(?:http|https|net|tls)|\bfetch\s*\(|writeFile|appendFile|writeSync|openSync|DatabaseSync/);
  assert.doesNotMatch(bitacora, /node:(?:http|https|net|tls)|\bfetch\s*\(|DatabaseSync|ledger(?:\.mjs|\/)/);
  assert.doesNotMatch(fuente, /\bopenLedger\b|\bmigrate\b/);
  assert.match(disco, /abrirLedgerLectura\(dbPath\)/);
  assert.match(disco, /finally\s*\{[\s\S]*db\.close\(\)/);
});
