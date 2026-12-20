#!/usr/bin/env node
// Usage: node scripts/version-registrar.mjs vX.Y
// Records the approved version that this copy of the code runs (a copy from git, not the installed app),
// so the phone access accepts it. Run it from inside the code checkout (any copy of this script will do: the
// checkout is the one on the current folder's git root), with the local app closed and the tree clean on the
// annotated tag. It installs nothing and changes no code.
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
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
// The checkout is the git root of the current folder, so a copy of this script kept outside it can record a tag
// that has no script of its own.
let raiz;
try {
  raiz = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
} catch {
  console.error("version-registrar: RECHAZADO [version-checkout-difiere]; ejecútalo desde la carpeta del código (un checkout de git)");
  process.exit(1);
}
// The judge is the checkout's own phone gate: the same one the phone access starts with, read from the checkout being recorded.
let exigirVersionHogar;
try {
  ({ exigirVersionHogar } = await import(pathToFileURL(join(raiz, "scripts/lib/hogar-receptor.mjs")).href));
} catch {
  console.error("version-registrar: RECHAZADO [version-sin-juez]; este checkout no trae scripts/lib/hogar-receptor.mjs");
  process.exit(1);
}

try {
  const r = registrarVersionDeCodigo({ raiz, version, juzgar: exigirVersionHogar });
  console.log(`Registrada ${r.actual.version} en ${r.actual.commit.slice(0, 7)}.`);
} catch (e) {
  console.error(`version-registrar: RECHAZADO [${e.codigo ?? e.motivo ?? "error"}]`);
  process.exit(1);
}
