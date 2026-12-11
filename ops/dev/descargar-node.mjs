#!/usr/bin/env node
// descargar-node — fetches from nodejs.org the official Node that finco.app carries, checks its SHA256
// against the same site's SHASUMS256.txt and leaves only `bin/node` and its `LICENSE` in --destino. Prints
// "<version> <path>". It is an .mjs and not a `curl` in the script because no ops/ script carries a
// network client.
//
// Usage: node ops/dev/descargar-node.mjs --chip arm64|x64 --destino <folder> [--version 26.x.y]
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const { values: o } = parseArgs({ options: { chip: { type: "string" }, destino: { type: "string" }, version: { type: "string" } }, strict: true });
if (!["arm64", "x64"].includes(o.chip) || !o.destino) { console.error("uso: descargar-node --chip arm64|x64 --destino <carpeta> [--version 26.x.y]"); process.exit(2); }

const texto = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return r; };
let version = o.version;
if (!version) {
  const sumas = await (await texto("https://nodejs.org/dist/latest-v26.x/SHASUMS256.txt")).text();
  version = /node-v(26\.\d+\.\d+)-darwin-arm64\.tar\.gz/.exec(sumas)?.[1];
  if (!version) throw new Error("no pude saber la última versión de Node 26");
}
const tgz = `node-v${version}-darwin-${o.chip}.tar.gz`;
const sumas = await (await texto(`https://nodejs.org/dist/v${version}/SHASUMS256.txt`)).text();
const esperada = sumas.split("\n").find((l) => l.endsWith(` ${tgz}`))?.split(" ")[0];
const bytes = Buffer.from(await (await texto(`https://nodejs.org/dist/v${version}/${tgz}`)).arrayBuffer());
if (!esperada || createHash("sha256").update(bytes).digest("hex") !== esperada) throw new Error(`la suma de ${tgz} no coincide`);
mkdirSync(o.destino, { recursive: true });
writeFileSync(join(o.destino, tgz), bytes);
execFileSync("tar", ["-xzf", join(o.destino, tgz), "-C", o.destino, ...["bin/node", "LICENSE"].map((f) => `node-v${version}-darwin-${o.chip}/${f}`)]);
console.log(`${version} ${join(o.destino, `node-v${version}-darwin-${o.chip}`, "bin", "node")}`);
