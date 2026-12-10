#!/usr/bin/env node
// pre-push — el guardia de lo que sale hacia un repo `finco` (lo invoca `.githooks/pre-push`).
//
// Git le da por argumento el nombre y la URL del destino y por stdin una línea por referencia:
//   <ref local> <sha local> <ref remota> <sha remoto>
// Se juzgan los commits que ese empuje agrega (sus mensajes, quién los firmó y las líneas que
// añaden) con el reconocedor del gate de privacidad y la lista privada de marcadores
// (`~/.config/finco/marcadores-publicos.txt`, fuera de todo repo). Un destino que no es un repo
// `finco` (el repo privado, por ejemplo) pasa sin mirar, salvo que el `origin` del clon sea uno: este
// proyecto empuja por una compuerta local de ruta opaca. Una etiqueta anotada se juzga como un commit. Ver `scripts/lib/pre-push.mjs`.
//
// Salida leak-safe: commit corto, ruta, línea y categoría. Exit: 0 sale · 1 se niega · 2 uso.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { destinoDelEmpuje, juzgarSalida, lineasAnadidas } from "./lib/pre-push.mjs";
import { leerMarcadores, rutaListaPorOmision } from "./lib/marcadores.mjs";

// Sin banderas: git da exactamente dos argumentos (remoto y URL) y lo demás se rechaza.
const args = parseArgsCLI("pre-push", process.argv.slice(2), new Set(), new Set());
const [nombre, url] = args._;
if (!nombre || !url || args._.length !== 2) {
  console.error("pre-push: uso: pre-push.mjs <remoto> <url> (las referencias llegan por stdin)");
  process.exit(2);
}

const git = (a, opts = {}) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 30, ...opts });
const gitSiPuede = (a) => { try { return git(a, { stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };

const urlOrigen = gitSiPuede(["remote", "get-url", "origin"]);
const destino = destinoDelEmpuje(url, urlOrigen);
if (!destino) process.exit(0);

const CERO = /^0+$/;
const existe = (sha) => gitSiPuede(["cat-file", "-t", sha]) !== "";

// Lo que este empuje agrega: lo que el remoto de destino aún no tiene. Se descuentan las ramas de
// seguimiento de ESE remoto (no las de otros: empujar a finco una rama con historia que sólo vive en el
// repo de origen tiene que juzgar esa historia) y, si el repo local conoce el sha que el remoto tiene
// ahora, lo que ese sha ya alcanza. Si el destino es una compuerta local que sólo guarda ramas de
// trabajo, lo que finco (el origin) ya publicó se descuenta también: si no, cada rama nueva re-juzgaría
// todo main, incluidos los commits de fusión de GitHub que no llevan la identidad que publica. Un sha remoto que este repo no conoce (un reemplazo con --force) no
// se puede descontar y no debe romper el hook.
const shas = new Set();
const etiquetas = [];
for (const linea of readFileSync(0, "utf8").split("\n").filter(Boolean)) {
  const [, local, , remoto] = linea.split(" ");
  if (CERO.test(local)) continue; // borrar una rama no sube commits
  const rango = [local, "--not", `--remotes=${nombre}`, ...(nombre !== "origin" && destinoDelEmpuje(urlOrigen) ? ["--remotes=origin"] : [])];
  if (!CERO.test(remoto) && existe(remoto)) rango.push(remoto);
  for (const sha of git(["rev-list", "--reverse", ...rango]).split("\n").filter(Boolean)) shas.add(sha);
  if (gitSiPuede(["cat-file", "-t", local]) === "tag") etiquetas.push(local);
}

const commits = [...shas].map((sha) => {
  const [anombre, acorreo, cnombre, ccorreo] = git(["show", "-s", "--format=%an%n%ae%n%cn%n%ce", sha]).split("\n");
  const parche = lineasAnadidas(git(["diff-tree", "-m", "--first-parent", "-p", "-U0", "-r", "--root", "--no-commit-id", "--no-ext-diff", "--no-renames", sha]));
  const porRuta = new Map(parche.map((a) => [a.ruta, a.lineas]));
  // Los nombres salen de `--name-only`, no del parche: un archivo binario no tiene encabezado `+++`.
  const nombres = git(["diff-tree", "-m", "--first-parent", "-r", "-z", "--name-only", "--diff-filter=ACMRT", "--root", "--no-commit-id", "--no-renames", sha]).split("\0").filter(Boolean);
  return {
    sha,
    mensaje: git(["show", "-s", "--format=%B", sha]),
    autor: { nombre: anombre, correo: acorreo },
    committer: { nombre: cnombre, correo: ccorreo },
    archivos: nombres.map((ruta) => ({ ruta, lineas: porRuta.get(ruta) ?? [] })),
  };
});

// Una etiqueta anotada publica un objeto propio: su tagger y su mensaje se juzgan como los de un commit.
for (const sha of etiquetas) {
  const crudo = git(["cat-file", "tag", sha]);
  const corte = crudo.indexOf("\n\n");
  const tagger = /^tagger (.*) <(.*)> \d+ [+-]\d{4}$/m.exec(crudo.slice(0, corte < 0 ? undefined : corte));
  const persona = { nombre: tagger?.[1] ?? "", correo: tagger?.[2] ?? "" };
  commits.push({ sha, mensaje: corte < 0 ? "" : crudo.slice(corte + 2), autor: persona, committer: persona, archivos: [] });
}

const lista = rutaListaPorOmision(process.env, homedir());
const marcadores = existsSync(lista) ? leerMarcadores(readFileSync(lista, "utf8")) : null;
const { acusaciones, avisos } = juzgarSalida({ commits, marcadores: marcadores?.length ? marcadores : null, propio: destino.propio });

for (const a of avisos) console.error(`pre-push: aviso — ${a}`);
if (acusaciones.length) {
  console.error(`pre-push: se niega el empuje — ${acusaciones.length} acusaciones sobre ${commits.length} commits:`);
  for (const a of acusaciones) console.error(`  ${a}`);
  console.error("  (salida leak-safe: commit, ruta y línea, nunca el valor)");
  process.exit(1);
}
console.log(`pre-push: ${commits.length} commits revisados, 0 acusaciones${marcadores ? "" : " (sin lista de marcadores)"}`);
