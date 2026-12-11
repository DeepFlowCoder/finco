#!/usr/bin/env node
// pre-push — the guard of what leaves for a `finco` repository (called by `.githooks/pre-push`).
//
// Git passes the remote's name and URL as arguments and one line per ref on stdin:
//   <local ref> <local sha> <remote ref> <remote sha>
// Every commit the push adds must descend from finco's public root, read from the repository
// itself; then those commits (their messages, who signed them and the lines they add) are judged by
// the privacy gate's recognizer and the private marker list (`~/.config/finco/marcadores-publicos.txt`,
// outside every repository). A destination that is not a `finco` repository (the private repository,
// for one) passes untouched, unless the clone's `origin` is one: this project pushes through a local
// gate whose path is opaque. An annotated tag is judged like a commit. See `scripts/lib/pre-push.mjs`.
//
// Leak-safe output: short commit, path, line and category. Exit: 0 goes · 1 refused · 2 usage.

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { destinoDelEmpuje, juzgarSalida, lineasAnadidas } from "./lib/pre-push.mjs";
import { leerMarcadores, rutaListaPorOmision } from "./lib/marcadores.mjs";

// No flags: git passes exactly two arguments (remote and URL) and anything else is rejected.
const args = parseArgsCLI("pre-push", process.argv.slice(2), new Set(), new Set());
const [nombre, url] = args._;
if (!nombre || !url || args._.length !== 2) {
  console.error("pre-push: usage: pre-push.mjs <remote> <url> (the refs arrive on stdin)");
  process.exit(2);
}

const git = (a, opts = {}) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 30, ...opts });
const gitSiPuede = (a) => { try { return git(a, { stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; } };
const negar = (lineas) => {
  console.error(`pre-push: push refused — ${lineas[0]}`);
  for (const l of lineas.slice(1)) console.error(`  ${l}`);
  process.exit(1);
};

const urlOrigen = gitSiPuede(["remote", "get-url", "origin"]);
const destino = destinoDelEmpuje(url, urlOrigen);
if (!destino) process.exit(0);
const remotoFinco = destino.url === url ? nombre : "origin";

const CERO = /^0+$/;
const esCommit = (sha) => spawnSync("git", ["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" }).status === 0;
const lineas = readFileSync(0, "utf8").split("\n").filter(Boolean).map((l) => l.split(" "))
  .filter(([, local]) => !CERO.test(local)); // deleting a branch uploads no commits

// finco's public root: the root commits of the default branch the repository serves right now. It is
// read from the repository, never written here, because a recreated repository may start from another
// root. A repository with no default branch, or one whose tip this clone has not fetched, vouches for
// no history, so the push is refused: blind is not green.
let raices = [];
let puntaPublica = null;
if (lineas.length) {
  const leido = spawnSync("git", ["ls-remote", destino.url, "HEAD"], { encoding: "utf8" });
  if (leido.status !== 0) negar([`could not read the default branch of ${destino.url}, so its public root is unknown`]);
  puntaPublica = leido.stdout.split(/\s/)[0];
  if (!puntaPublica) negar([`${destino.url} has no default branch, so no commit can be shown to descend from its public root`]);
  if (!esCommit(puntaPublica)) {
    negar([`this clone does not have ${puntaPublica.slice(0, 7)}, the tip of ${destino.url}, so its public root is unknown`, `run git fetch ${remotoFinco} and push again`]);
  }
  raices = git(["rev-list", "--max-parents=0", puntaPublica]).split("\n").filter(Boolean);
}
const desciende = (sha) => raices.some((r) => spawnSync("git", ["merge-base", "--is-ancestor", r, sha], { stdio: "ignore" }).status === 0);

// What this push adds: what the destination does not have yet. Its tracking refs are discounted (not
// other remotes': pushing to finco a branch whose history only lives in the old private repository
// must judge that history), and so is the sha the destination advertises now, when this repository
// knows it. If the destination is a local gate that only keeps work branches, what finco (the origin)
// already published is discounted too: otherwise every new branch would re-judge all of main, GitHub's
// merge commits included, which do not carry the publishing identity. Only refs that descend from the
// public root are discounted: a tracking ref left from the private history (a leaked branch deleted
// upstream, a gate that once received private branches, `git remote set-url` without a fetch) proves
// nothing about what is public. A remote sha this repository does not know (a --force replacement)
// cannot be discounted and must not break the hook.
const seguimiento = [nombre, ...(nombre !== "origin" && destinoDelEmpuje(urlOrigen) ? ["origin"] : [])]
  .flatMap((r) => git(["for-each-ref", "--format=%(objectname)", `refs/remotes/${r}/`]).split("\n").filter(Boolean));
const publicos = [...new Set([puntaPublica, ...seguimiento])].filter((sha) => sha && desciende(sha));
const shas = new Set();
const etiquetas = [];
for (const [, local, , remoto] of lineas) {
  const descontar = [...publicos, ...(!CERO.test(remoto) && esCommit(remoto) && desciende(remoto) ? [remoto] : [])];
  for (const sha of git(["rev-list", "--reverse", local, "--not", ...descontar]).split("\n").filter(Boolean)) shas.add(sha);
  if (gitSiPuede(["cat-file", "-t", local]) === "tag") etiquetas.push(local);
}

// A commit outside the public line is refused before its contents are read: the branch has to be
// rebuilt on finco's main, whatever it holds.
const fuera = [...shas].filter((sha) => !desciende(sha));
if (fuera.length) {
  const MOSTRAR = 20;
  negar([
    `${fuera.length} of ${shas.size} commits do not descend from the public root of ${destino.url} (${raices.map((r) => r.slice(0, 7)).join(", ")}):`,
    ...fuera.slice(0, MOSTRAR).map((sha) => sha.slice(0, 7)),
    ...(fuera.length > MOSTRAR ? [`(and ${fuera.length - MOSTRAR} more)`] : []),
    `rebuild the branch on ${remotoFinco}/main before pushing`,
  ]);
}

const commits = [...shas].map((sha) => {
  const [anombre, acorreo, cnombre, ccorreo] = git(["show", "-s", "--format=%an%n%ae%n%cn%n%ce", sha]).split("\n");
  const parche = lineasAnadidas(git(["diff-tree", "-m", "--first-parent", "-p", "-U0", "-r", "--root", "--no-commit-id", "--no-ext-diff", "--no-renames", sha]));
  const porRuta = new Map(parche.map((a) => [a.ruta, a.lineas]));
  // Names come from `--name-only`, not from the patch: a binary file has no `+++` header.
  const nombres = git(["diff-tree", "-m", "--first-parent", "-r", "-z", "--name-only", "--diff-filter=ACMRT", "--root", "--no-commit-id", "--no-renames", sha]).split("\0").filter(Boolean);
  return {
    sha,
    mensaje: git(["show", "-s", "--format=%B", sha]),
    autor: { nombre: anombre, correo: acorreo },
    committer: { nombre: cnombre, correo: ccorreo },
    archivos: nombres.map((ruta) => ({ ruta, lineas: porRuta.get(ruta) ?? [] })),
  };
});

// An annotated tag publishes an object of its own: its tagger and message are judged like a commit's.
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

for (const a of avisos) console.error(`pre-push: warning — ${a}`);
if (acusaciones.length) {
  negar([`${acusaciones.length} findings in ${commits.length} commits:`, ...acusaciones, "(leak-safe output: commit, path and line, never the value)"]);
}
console.log(`pre-push: ${commits.length} commits checked, 0 findings${marcadores ? "" : " (no marker list)"}`);
