#!/usr/bin/env node
// etiquetar — the gate of a `v*` version: a commit counts only when its main suite run is green.
//
// Usage:
//   node scripts/etiquetar.mjs verificar <sha>   # exit 0 only if the main suite run of that commit finished green
//
// Nobody makes or pushes a tag by hand: `release.yml` creates it after the rehearsal. `decidir.mjs` calls this
// command, and so does the `verde-de-main` job of the suite on a tag pushed anyway. It reads Actions with `gh api`
// (network); `GH_REPO` or the `origin` remote name the repository. Exit: 0 = ok · 1 = refused · 2 = usage.

import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { veredictoDeVerde } from "./lib/version-verde.mjs";

const args = parseArgsCLI("etiquetar", process.argv.slice(2), new Set(), new Set());
const [sub, valor, ...extra] = args._;
const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");

function uso() {
  console.error("etiquetar: usage: verificar <sha>");
  process.exit(2);
}
if (extra.length || sub !== "verificar" || !valor) uso();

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
  process.exitCode = verificar(valor) ? 0 : 1;
} catch (e) {
  // gh and git output can carry foreign text: only the category.
  console.error(`etiquetar: ${e.message?.startsWith("repo-") ? e.message : "no-se-pudo-comprobar"}`);
  process.exitCode = 1;
}
