#!/usr/bin/env node
// collect-licenses — gathers into finco.app the license texts of what it carries from third parties (Node,
// poppler, tesseract and their libraries) and writes licenses/NOTICES.txt with each one's version, license
// and source code address. Which text goes with which component is decided by scripts/lib/package-licenses.mjs.
//
// Usage: node ops/dev/collect-licenses.mjs --prefix <Homebrew prefix> --brew <brew program> --copies <file>
//          --node <folder> --version vX.Y --chip arm64|x86_64 --out <folder>
// --prefix is where the copies come from: the pinned bottles' scratch prefix, or an --origen Homebrew prefix. --brew
// is the Homebrew that answers `brew info` about their formulas, which need not be installed in that prefix.
// --copies holds one line "<path in Resources>\t<real path>" per thing the package copied from Homebrew;
// --node is the unpacked official Node folder (it carries LICENSE). Exits 1 naming what is missing if a
// component has no license text or no source address: the dmg is not built without them.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";
import { buildComponents, kegOf, noticesText } from "../../scripts/lib/package-licenses.mjs";
import { REPOSITORIO } from "../../scripts/lib/actualizar-paquete.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FLAGS = new Set(["prefix", "brew", "copies", "node", "version", "chip", "out"]);
const o = parseArgsCLI("collect-licenses", process.argv.slice(2), new Set(), FLAGS);
if (o._.length || [...FLAGS].some((k) => typeof o[k] !== "string" || !o[k])) {
  console.error("usage: collect-licenses --prefix <prefix> --brew <program> --copies <file> --node <folder> --version vX.Y --chip <chip> --out <folder>");
  process.exit(2);
}

const fail = (lines) => { for (const f of lines) console.error(`collect-licenses: ${f}`); process.exit(1); };

const copies = readFileSync(o.copies, "utf8").split("\n").filter(Boolean).map((l) => {
  const [inPackage, real] = l.split("\t");
  return { inPackage, real };
});
const prefix = o.prefix.replace(/\/+$/, "");
const copiedKegs = [...new Set(copies.map(({ real }) => kegOf(real, prefix)).filter(Boolean).map((k) => `${k.formula}/${k.version}`))];

const names = [...new Set(copiedKegs.map((k) => k.split("/")[0]))];
if (!names.length) fail([`no copy in ${o.copies} comes from the Cellar of ${prefix}`]);
const brew = JSON.parse(execFileSync(o.brew, ["info", "--json=v2", ...names], {
  encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024,
}));
const formulas = new Map(brew.formulae.map((f) => [f.name, f]));

const kegs = new Map(copiedKegs.map((k) => {
  const dir = join(prefix, "Cellar", k);
  if (!existsSync(dir)) return [k, null];
  const sbom = join(dir, "sbom.spdx.json");
  return [k, {
    files: readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
    sbom: existsSync(sbom) ? JSON.parse(readFileSync(sbom, "utf8")) : null,
  }];
}));

const { components, missing } = buildComponents({ prefix, copies, formulas, kegs });
const nodeLicense = join(o.node, "LICENSE");
const nodeVersion = /^node-v(\d+\.\d+\.\d+)-darwin-/.exec(basename(o.node))?.[1];
if (!existsSync(nodeLicense)) missing.push(`Node: ${nodeLicense} is not there`);
if (!nodeVersion) missing.push(`Node: cannot tell its version from the name of ${o.node}`);
if (!components.some((c) => c.formula === "poppler")) missing.push("the package carries no poppler: did the origin of pdftotext and friends change?");
if (missing.length) fail(missing);

const place = (from, folder, name = basename(from)) => {
  if (!existsSync(from)) fail([`${from} is not there`]);
  mkdirSync(join(o.out, folder), { recursive: true });
  copyFileSync(from, join(o.out, folder, name));
};
place(join(ROOT, "LICENSE"), "finco");
place(join(ROOT, "NOTICE"), "finco");
place(nodeLicense, "node");
for (const c of components) {
  for (const l of c.licenses) {
    place(l.from === "keg" ? join(prefix, "Cellar", c.formula, c.version, l.path) : join(ROOT, l.path), c.formula, l.name);
  }
}
const notices = noticesText({ version: o.version, chip: o.chip, repository: REPOSITORIO, node: { version: nodeVersion }, components });
writeFileSync(join(o.out, "NOTICES.txt"), notices);
console.log(`collect-licenses: ${components.length + 2} components, ${components.reduce((n, c) => n + c.licenses.length, 3)} license texts`);
