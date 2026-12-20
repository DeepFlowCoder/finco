#!/usr/bin/env node
// Uso: node scripts/version-registrar.mjs vX.Y
// Registra la versión aprobada que esta copia del código corre (una copia desde git, no la app instalada),
// para que el acceso del teléfono la acepte. Corre desde la carpeta del código, con la app local cerrada y
// con el árbol limpio en la etiqueta anotada. No instala ni cambia código.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { registrarVersionDeCodigo } from "./lib/version-registrar-tag.mjs";

const [version, ...resto] = process.argv.slice(2);
if (!version || resto.length) {
  console.error("uso: node scripts/version-registrar.mjs vX.Y");
  process.exit(2);
}
const raiz = resolve(fileURLToPath(new URL("..", import.meta.url)));
// El juez es el mismo que arranca el acceso del teléfono; se carga aquí porque su módulo lee el hogar al importarse.
const { exigirVersionHogar } = await import("./lib/hogar-receptor.mjs");

try {
  const r = registrarVersionDeCodigo({ raiz, version, juzgar: exigirVersionHogar });
  console.log(`Registrada ${r.actual.version} en ${r.actual.commit.slice(0, 7)}.`);
} catch (e) {
  console.error(`version-registrar: RECHAZADO [${e.codigo ?? e.motivo ?? "error"}]`);
  process.exit(1);
}
