#!/usr/bin/env node
// etiquetar — la puerta de una versión `v*`: sólo se etiqueta desde un commit con la suite de main verde.
//
// Uso:
//   node scripts/etiquetar.mjs verificar <sha>          # exit 0 sólo si la suite de main de ese commit terminó verde
//   node scripts/etiquetar.mjs crear vX.Y [--commit <sha>]   # verifica, audita las notas y crea el tag anotado (no lo empuja)
//
// Lo corre también el job `verde-de-main` del workflow sobre un tag empujado a mano: el tag que
// se salta `crear` queda con el CI en rojo. Lee Actions con `gh api` (red); `GH_REPO` o el remoto
// `origin` dicen el repo. Exit: 0 = ok · 1 = negado · 2 = uso.

import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { veredictoDeVerde } from "./lib/version-verde.mjs";

const BANDERAS = new Set(["commit"]);
const args = parseArgsCLI("etiquetar", process.argv.slice(2), new Set(), BANDERAS);
const [sub, valor, ...extra] = args._;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

function uso() {
  console.error("etiquetar: uso: verificar <sha> | crear vX.Y [--commit <sha>]");
  process.exit(2);
}
if (extra.length || !["verificar", "crear"].includes(sub) || !valor ||
    (sub === "verificar" && Object.hasOwn(args, "commit")) ||
    (Object.hasOwn(args, "commit") && !args.commit)) uso();
if (sub === "crear" && !/^v\d+\.\d+(\.\d+)?$/.test(valor)) uso();

const git = (...a) => execFileSync("git", a, { cwd: RAIZ, encoding: "utf8" }).trim();

function repo() {
  if (process.env.GH_REPO) return process.env.GH_REPO;
  const m = /github\.com[:/](.+?)(?:\.git)?$/.exec(git("remote", "get-url", "origin"));
  if (!m) throw new Error("repo-no-identificado");
  return m[1];
}

function corridasDe(sha) {
  const ruta = `repos/${repo()}/actions/workflows/suite.yml/runs?head_sha=${sha}&branch=main&event=push&per_page=100`;
  const salida = execFileSync("gh", ["api", ruta, "--jq", ".workflow_runs"], { cwd: RAIZ, encoding: "utf8" });
  return JSON.parse(salida);
}

function verificar(sha) {
  const v = veredictoDeVerde(corridasDe(sha), sha);
  console.log(`etiquetar: ${sha.slice(0, 12)} — ${v.ok ? "suite de main verde" : `NEGADO (${v.motivo})`}`);
  return v.ok;
}

try {
  if (sub === "verificar") process.exitCode = verificar(valor) ? 0 : 1;
  else {
    const sha = args.commit ? git("rev-parse", `${args.commit}^{commit}`) : git("rev-parse", "origin/main");
    if (!verificar(sha)) process.exitCode = 1;
    else {
      execFileSync(process.execPath, [join(RAIZ, "scripts/version.mjs"), "auditar", valor], { cwd: RAIZ, stdio: "inherit" });
      git("tag", "-a", valor, sha, "-m", valor);
      console.log(`etiquetar: creado ${valor}; empújalo con: git push origin refs/tags/${valor}`);
    }
  }
} catch (e) {
  // Salidas de gh/git pueden traer texto ajeno: sólo categoría.
  console.error(`etiquetar: ${e.message?.startsWith("repo-") ? e.message : "no-se-pudo-comprobar"}`);
  process.exitCode = 1;
}
