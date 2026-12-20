#!/usr/bin/env node
// Usage: node scripts/version-registrar.mjs vX.Y
// Records the approved version that this copy of the code runs (a copy from git, not the installed app),
// so the phone access accepts it. Run it from the code folder, with the local app closed and the tree clean
// on the annotated tag. It installs nothing and changes no code.
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { registrarVersionDeCodigo } from "./lib/version-registrar-tag.mjs";

// This command takes no flags: any argument that starts with a dash is refused by name, before the household loads.
const BANDERAS = new Set();
const args = process.argv.slice(2);
const bandera = args.find((a) => a.startsWith("-") && !BANDERAS.has(a));
if (bandera) {
  console.error(`version-registrar: bandera desconocida ${bandera}; las banderas válidas son ninguna`);
  process.exit(2);
}
const [version, ...resto] = args;
if (!version || resto.length) {
  console.error("uso: node scripts/version-registrar.mjs vX.Y");
  process.exit(2);
}
const raiz = resolve(fileURLToPath(new URL("..", import.meta.url)));
// The judge is the same one the phone access starts with; it is loaded here because its module reads the household on import.
const { exigirVersionHogar } = await import("./lib/hogar-receptor.mjs");

try {
  const r = registrarVersionDeCodigo({ raiz, version, juzgar: exigirVersionHogar });
  console.log(`Registrada ${r.actual.version} en ${r.actual.commit.slice(0, 7)}.`);
} catch (e) {
  console.error(`version-registrar: RECHAZADO [${e.codigo ?? e.motivo ?? "error"}]`);
  process.exit(1);
}
