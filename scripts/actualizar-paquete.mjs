#!/usr/bin/env node
// Lo corren los programas de finco.app (`ofertas`, `cambiar`): buscar, instalar o volver de versión desde el
// paquete instalado con el dmg. Ver scripts/lib/actualizar-paquete.mjs.
// La raíz sale de este archivo; el finco.app que se cambia lo fija el programa del paquete (FC_PAQUETE).
import { fileURLToPath } from "node:url";
import { readSync, realpathSync } from "node:fs";
import { basename } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { cambiarPaquete, ofertas } from "./lib/actualizar-paquete.mjs";

const BANDERAS = new Set(["consultar"]);
const args = parseArgsCLI("actualizar-paquete", process.argv.slice(2), new Set(["consultar"]), BANDERAS);
const [sub, version, ...extra] = args._;
const uso = () => { console.error("uso: actualizar-paquete ofertas [--consultar] | instalar vX.Y | volver"); process.exit(2); };
if (extra.length || !["ofertas", "instalar", "volver"].includes(sub)
  || (args.consultar && sub !== "ofertas")
  || (sub === "instalar" ? !/^v\d+\.\d+(?:\.\d+)?$/.test(version ?? "") : version !== undefined)) uso();
let paquete;
try { paquete = realpathSync(process.env.FC_PAQUETE ?? ""); } catch { paquete = ""; }
if (!paquete || basename(paquete) !== "finco.app") { console.error("version: [version-paquete-invalido] esto sólo corre dentro de finco.app."); process.exit(1); }
const raiz = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "");

function confirmar(pregunta) {
  console.log(pregunta);
  // Cada pregunta consume sólo UN renglón: dos sí enviados juntos siguen siendo dos confirmaciones.
  const b = Buffer.alloc(1);
  const bytes = [];
  while (readSync(0, b, 0, 1, null) && b[0] !== 10) {
    if (bytes.length > 20) return false;
    bytes.push(b[0]);
  }
  return ["sí", "si"].includes(Buffer.from(bytes).toString("utf8").trim().toLowerCase());
}

try {
  if (sub === "ofertas") console.log(JSON.stringify(await ofertas({ raiz, paquete, consultar: args.consultar === true })));
  else await cambiarPaquete({ raiz, paquete, version, volver: sub === "volver", confirmar, decir: (t) => console.log(t) });
} catch (e) {
  const codigo = /^(version-[a-z-]+|restauracion-[a-z-]+|escritura-en-curso)$/.test(e.codigo ?? "") ? e.codigo : "version-fallo";
  console.error(`version: [${codigo}] operación no completada.`);
  process.exitCode = 1;
}
