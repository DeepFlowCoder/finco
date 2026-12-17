#!/usr/bin/env node
// descargar-node — fetches from nodejs.org the official Node that finco.app carries, checks its SHA256
// against the one PINNED in this repository (ops/dev/node-fijado.json) and leaves only `bin/node` and its
// `LICENSE` in --destino. Prints "<version> <path>". It is an .mjs and not a `curl` in the script because no
// ops/ script carries a network client.
//
// Usage: node ops/dev/descargar-node.mjs --chip arm64|x64 --destino <folder> [--version 26.x.y]
//        node ops/dev/descargar-node.mjs --proponer 26.x.y     (prints the pin to review; changes nothing)
// --version only confirms the pin: another version is refused, because the pin is what a build carries.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { comprobarTarball, leerFijacion, proponerFijacion } from "../../scripts/lib/node-fijado.mjs";

const { values: o } = parseArgs({ options: { chip: { type: "string" }, destino: { type: "string" }, version: { type: "string" }, proponer: { type: "string" } }, strict: true });
const texto = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };

if (o.proponer) {
  process.stdout.write(proponerFijacion(o.proponer, await (await texto(`https://nodejs.org/dist/v${o.proponer}/SHASUMS256.txt`)).text()));
  process.exit(0);
}
if (!["arm64", "x64"].includes(o.chip) || !o.destino) { console.error("uso: descargar-node --chip arm64|x64 --destino <carpeta> [--version 26.x.y] | --proponer 26.x.y"); process.exit(2); }

const fijacion = leerFijacion(readFileSync(new URL("./node-fijado.json", import.meta.url), "utf8"));
if (o.version && o.version !== fijacion.version) { console.error(`la versión de Node la fija ops/dev/node-fijado.json (${fijacion.version}), no ${o.version}`); process.exit(2); }
const version = fijacion.version;
const tgz = `node-v${version}-darwin-${o.chip}.tar.gz`;
const bytes = Buffer.from(await (await texto(`https://nodejs.org/dist/v${version}/${tgz}`)).arrayBuffer());
comprobarTarball(fijacion, o.chip, bytes);
mkdirSync(o.destino, { recursive: true });
writeFileSync(join(o.destino, tgz), bytes);
execFileSync("tar", ["-xzf", join(o.destino, tgz), "-C", o.destino, ...["bin/node", "LICENSE"].map((f) => `node-v${version}-darwin-${o.chip}/${f}`)]);
console.log(`${version} ${join(o.destino, `node-v${version}-darwin-${o.chip}`, "bin", "node")}`);
