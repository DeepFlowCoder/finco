// Habla con el transmisor del asesor como lo haría un cliente MCP: lo levanta como proceso hijo,
// manda JSON-RPC por stdin y lee stdout. Lo usan la prueba e2e y `sh ops/asesor.sh probar`.
// Sólo contra un ledger y una bitácora TEMPORALES: nada de acá conecta a un modelo.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const SERVIDOR = fileURLToPath(new URL("../../asesor-mcp.mjs", import.meta.url));

/**
 * @param {{dbPath:string, raiz?:string, bitacora:string, hoy?:string, origen?:string, llamadas:Array<[string, object]>}} o
 * @returns {Promise<{codigo:number, respuestas:object[]}>}
 */
export async function hablarConServidor({ dbPath, raiz, bitacora, hoy, origen, llamadas }) {
  const args = [SERVIDOR, "--db", dbPath, ...(raiz ? ["--raiz", raiz] : []), "--bitacora", bitacora];
  if (hoy) args.push("--hoy", hoy);
  if (origen) args.push("--origen", origen);
  const hijo = spawn(process.execPath, args, { stdio: ["pipe", "pipe", "pipe"] });
  const lineas = createInterface({ input: hijo.stdout, crlfDelay: Infinity });
  const respuestas = [];
  lineas.on("line", (linea) => respuestas.push(JSON.parse(linea)));
  const peticiones = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "prueba-sintetica", version: "1" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
    ...llamadas.map(([name, a], i) => ({ jsonrpc: "2.0", id: 3 + i, method: "tools/call", params: { name, arguments: a } })),
  ];
  hijo.stdin.end(peticiones.map((x) => JSON.stringify(x)).join("\n") + "\n");
  const codigo = await new Promise((resolver, rechazar) => {
    hijo.once("error", rechazar);
    hijo.once("close", resolver);
  });
  return { codigo, respuestas };
}
