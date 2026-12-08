#!/usr/bin/env node
// La raíz la fija este archivo, no una bandera ni el directorio del operador.
import { fileURLToPath } from "node:url";
import { readSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { cambiarVersion, estadoVersion } from "./lib/instalar-version.mjs";

const BANDERAS = new Set([]);
const args = parseArgsCLI("version", process.argv.slice(2), new Set(), BANDERAS);
const [sub, version, ...extra] = args._;
if (extra.length || !["instalar", "volver", "estado"].includes(sub)
  || (sub === "instalar" ? !/^v\d+\.\d+(?:\.\d+)?$/.test(version ?? "") : version !== undefined)) {
  console.error("uso: sh ops/version.sh instalar vX.Y | volver | estado");
  process.exit(2);
}
const raiz = fileURLToPath(new URL("../", import.meta.url));
function confirmar(pregunta) {
  console.log(pregunta);
  // Cada pregunta consume sólo UN renglón; dos sí enviados juntos siguen siendo
  // dos confirmaciones. No se lee ningún valor financiero ni se imprime la entrada.
  const b = Buffer.alloc(1);
  const bytes = [];
  while (readSync(0, b, 0, 1, null) && b[0] !== 10) {
    if (bytes.length > 20) return false;
    bytes.push(b[0]);
  }
  const linea = Buffer.from(bytes).toString("utf8");
  return ["sí", "si"].includes(linea.trim().toLowerCase());
}
try {
  if (sub === "estado") {
    const e = estadoVersion(raiz);
    console.log(e.texto);
    process.exitCode = e.ok ? 0 : 1;
  } else await cambiarVersion(raiz, { version, volver: sub === "volver", confirmar, decir: (t) => console.log(t) });
} catch (e) {
  const codigo = /^(version-[a-z-]+|restauracion-[a-z-]+|escritura-en-curso)$/.test(e.codigo ?? "") ? e.codigo : "version-fallo";
  console.error(`version: [${codigo}] operación no completada.`);
  if (codigo === "version-recuperacion-pendiente") console.error("Revisa estado y repite sh ops/version.sh volver en la Mac; conserva los puntos de restauración.");
  if (codigo === "version-cierra-app-local") console.error("Cierra la app local antes de cambiar de versión.");
  if (codigo === "escritura-en-curso" && e.huerfano === true) console.error("El candado quedó de un proceso que ya no existe: revísalo con sh ops/candados.sh listar.");
  process.exitCode = 1;
}
