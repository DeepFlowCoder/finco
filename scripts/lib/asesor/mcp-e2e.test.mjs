import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

// FC-Entry 117: given the household's root, `tus-tarjetas` reads the statements folder with the coverage judge and returns only
// counts; a client that names no root (Claude Desktop) gets `null` and `ciego`. The card's statements on disk start in January.
test("MCP stdio: tus-tarjetas counts the missing statement from the household's own folder, and stays blind without its root", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "asesor-mcp-estados-"));
  try {
    mkdirSync(join(raiz, "data", "base_datos"), { recursive: true });
    const dbPath = join(raiz, "data", "base_datos", "ledger.sqlite");
    crearLedgerSintetico(dbPath);
    mkdirSync(join(raiz, "data", "estados_cuenta", "institucion-sintetica"), { recursive: true });
    writeFileSync(join(raiz, "data", "estados_cuenta", "institucion-sintetica", "2031-01.pdf"), "estado sintético de enero");
    const antes = sha(dbPath);
    const sobreDe = async (conRaiz) => {
      const { codigo, respuestas } = await hablarConServidor({ dbPath, ...(conRaiz ? { raiz } : {}), bitacora: join(raiz, "bitacora"), hoy: HOY_SINTETICO, llamadas: [["tus-tarjetas", {}]] });
      assert.equal(codigo, 0);
      const r = respuestas.at(-1).result;
      assert.equal(r.isError, undefined, JSON.stringify(r));
      return r.content[0].text;
    };
    const visto = await sobreDe(true);
    const s = JSON.parse(visto);
    // The card closes on the 15th, so on 2031-04-10 its newest statement due is March's: January to March are owed and none is
    // loaded (January's file was never ingested). March, the newest, is the one card that waits.
    assert.deepEqual([s.n_estados_faltantes, s.n_estados_atrasados, s.n_estados_por_incorporar], [1, 0, 0]);
    assert.deepEqual(s.cobertura, { nivel: "parcial", exigibles: 3, cargados: 0 });
    for (const crudo of [...CRUDOS_SINTETICOS, "2031-01", "2031-03", ".pdf"]) assert.equal(visto.includes(crudo), false, crudo);
    const ciego = JSON.parse(await sobreDe(false));
    assert.deepEqual([ciego.n_estados_faltantes, ciego.n_estados_atrasados, ciego.n_estados_por_incorporar, ciego.cobertura],
      [null, null, null, { nivel: "ciego", exigibles: null, cargados: null }]);
    assert.equal(sha(dbPath), antes, "the server changed the ledger");
  } finally {
    rmSync(raiz, { recursive: true, force: true });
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
