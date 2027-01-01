#!/usr/bin/env node
// V1: preparar y auditar el empaque. No etiqueta, publica, instala ni toca datos.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync, readFileSync, existsSync, lstatSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { proximaVersion, prepararNotas, auditarVersiones, proponerVersion } from "./lib/version-disco.mjs";
import { leerCabeceraDeVersion, partesDeVersion } from "./lib/version.mjs";
import { releasePageNotes } from "./lib/novedades.mjs";

const BANDERAS = new Set(["raiz", "fecha", "escribir", "base"]);
const args = parseArgsCLI("version", process.argv.slice(2), new Set(["escribir"]), BANDERAS);
const [sub, valor, ...extra] = args._;
const raiz = args.raiz ? resolve(args.raiz) : join(dirname(fileURLToPath(import.meta.url)), "..");
function uso() {
  console.error("version: usage: siguiente [minor|parche|mayor] | notas [vX.Y] [--fecha YYYY-MM-DD] [--escribir] | proponer [--fecha YYYY-MM-DD] | auditar [vX.Y] [--base <commit>] | page vX.Y");
  process.exit(2);
}
if (extra.length || !["siguiente", "notas", "auditar", "page", "proponer"].includes(sub) || (sub === "page" && !valor) ||
    (sub === "proponer" && (valor !== undefined || args.escribir)) || (!["notas", "proponer"].includes(sub) && (args.escribir || Object.hasOwn(args, "fecha"))) ||
    (sub !== "auditar" && Object.hasOwn(args, "base")) ||
    ["raiz", "fecha", "base"].some((k) => Object.hasOwn(args, k) && (!args[k] || args[k].startsWith("--")))) uso();
try {
  if (sub === "siguiente") console.log(proximaVersion(raiz, valor));
  if (sub === "notas") {
    const texto = prepararNotas(raiz, { version: valor, fecha: args.fecha ?? hoyLocal() });
    if (args.escribir) {
      const { version } = leerCabeceraDeVersion(texto);
      const dir = join(raiz, "releases");
      if (existsSync(dir) && (!lstatSync(dir).isDirectory() || lstatSync(dir).isSymbolicLink())) throw new Error("releases-directorio-invalido");
      mkdirSync(dir, { recursive: true });
      const destino = join(dir, `${version}.md`);
      writeFileSync(destino, texto, { flag: "wx" });
      if (readFileSync(destino, "utf8") !== texto) throw new Error("notas-escritura-no-verificada");
      console.log(`version: creado releases/${version}.md`);
    } else process.stdout.write(texto);
  }
  if (sub === "proponer") {
    // Everything the version card needs, from commits only: it writes nothing and opens no network.
    const p = proponerVersion(raiz, { fecha: args.fecha ?? hoyLocal() });
    console.log(`proposal: ${p.version} (${p.salto === "minor" ? "minor" : "patch"}: ${p.cuenta.feat} feat, ${p.cuenta.fix} fix since ${p.desde})`);
    if (p.notas === null) {
      console.log(`blocked: ${p.faltan.length} feat or fix without a receipt or a declared line (releases/lineas/<sha12>.md, English and Spanish):`);
      for (const sha of p.faltan) console.log(`  ${sha}`);
      process.exitCode = 1;
    } else process.stdout.write(`\n${p.notas}`);
  }
  if (sub === "page") {
    partesDeVersion(valor);
    const page = releasePageNotes(readFileSync(join(raiz, "releases", `${valor}.md`), "utf8"));
    if (leerCabeceraDeVersion(page).version !== valor) throw new Error("notes-of-another-version");
    process.stdout.write(page);
  }
  if (sub === "auditar") {
    const a = auditarVersiones(raiz, valor, { base: args.base });
    console.log(`version: ${a.total} notas — ${a.ok ? "OK" : "ALARMA"}${a.total ? "" : " (todavía sin versiones)"}`);
    for (const m of a.motivos) console.error(`  ${m}`);
    if (a.motivos.some((m) => m.startsWith("line-commit-not-on-base:"))) {
      console.error("  a declared line names a commit this pull request adds, and the squash merge replaces that commit:");
      console.error("  remove the line here and declare it after merge, as releases/lineas/<sha12>.md naming the commit on main");
      console.error("  (releases/README.md «Publishing a version»)");
    }
    if (a.motivos.some((m) => m.startsWith("line-breaks-notes-contract:"))) {
      console.error("  a declared line breaks the rules the notes apply to it, which notas would refuse when it cuts the version:");
      console.error("  novedad and novedad_es are each one line of at most 240 characters, with no figures, markup or class word");
      console.error("  and the same arreglo: class (releases/README.md «Publishing a version»)");
    }
    if (a.motivos.some((m) => m.startsWith("notes-hasta-not-on-base:"))) {
      console.error("  notes written on this pull request's branch take as hasta a commit the squash merge leaves out of main:");
      console.error("  leave them out of this pull request and regenerate the notes on main, in a change that carries only the notes");
      console.error("  (git rm the draft, then notas vX.Y --escribir, with no commits of your own; releases/README.md «Auditar y revisar»)");
    }
    for (const aviso of a.avisos) console.error(`  aviso: ${aviso} (releases/README.md «Auditar y revisar»)`);
    process.exitCode = a.ok ? 0 : 1;
  }
} catch (e) {
  // Los errores de sistema pueden incluir texto o rutas ajenos: sólo categorías.
  const motivo = e.code === "EEXIST" ? "notas-ya-existen" : e.code ? "archivo-no-consultable" : e.message;
  console.error(`version: ${motivo}`);
  process.exitCode = /^(version-invalida|salto-invalido|fecha-invalida)$/.test(motivo) ? 2 : 1;
}
