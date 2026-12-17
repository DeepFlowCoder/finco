#!/usr/bin/env node
// decidir — la puerta de la publicación: ¿este commit de main trae las notas de una versión, y puede salir?
//
// Corre en el primer trabajo de `release.yml`, con la historia completa. Decide, sin red salvo la de `gh` para leer
// la corrida de la suite, y escribe sus respuestas en `$GITHUB_OUTPUT`:
//   publicar=false  → este push a main no trae notas nuevas: nada que publicar (el flujo termina sin armar).
//   publicar=true   → version=vX.Y y sha=<commit> de las notas; ya pasó TODAS las comprobaciones de abajo.
// Se NIEGA (exit 1, motivo en una línea) si el commit no está en main, si su corrida de la suite en main no terminó
// verde, si la etiqueta ya existe o si las notas no pasan `version.mjs auditar vX.Y`. Nadie empuja una etiqueta a mano:
// la crea la publicación, después del ensayo.
//
// Uso: node ops/dev/publicacion/decidir.mjs --sha <commit> [--version vX.Y] [--rama origin/main]
//   --version se pasa sólo al repetir una publicación a mano (workflow_dispatch): se busca el commit que añadió sus notas.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const RE_NOTAS = /^releases\/(v\d+\.\d+(?:\.\d+)?)\.md$/;

/**
 * @param {{ git:(...a:string[])=>string, verde:(sha:string)=>boolean, auditar:(version:string)=>boolean, rama?:string }} io
 * @returns {{publicar:false, motivo:string} | {publicar:true, version:string, sha:string}}
 */
export function decidirPublicacion({ sha, version, io }) {
  const rama = io.rama ?? "origin/main";
  const rechaza = (motivo) => { const e = new Error(motivo); e.motivo = motivo; throw e; };
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) rechaza("sha-invalido");
  if (version) {
    if (!/^v\d+\.\d+(?:\.\d+)?$/.test(version)) rechaza("version-invalida");
    sha = io.git("log", "--diff-filter=A", "--format=%H", "-1", rama, "--", `releases/${version}.md`).trim();
    if (!sha) rechaza("notas-no-estan-en-main");
  }
  // 1. El commit está en main: un push a otra rama, o un commit de un fork, jamás publica.
  try { io.git("merge-base", "--is-ancestor", sha, rama); } catch { rechaza("commit-fuera-de-main"); }
  // 2. Qué notas trajo ESE commit: exactamente una versión nueva, o nada.
  const nuevas = io.git("diff-tree", "--no-commit-id", "--name-only", "-r", "--diff-filter=A", sha, "--", "releases/")
    .split("\n").map((f) => RE_NOTAS.exec(f)?.[1]).filter(Boolean);
  if (nuevas.length === 0) return { publicar: false, motivo: "sin-notas-nuevas" };
  if (nuevas.length > 1) rechaza("varias-notas-en-un-commit");
  const [v] = nuevas;
  if (version && v !== version) rechaza("notas-de-otra-version");
  // 3. La etiqueta no existe: ni publicada ni empujada a mano.
  if (io.git("tag", "--list", v).trim()) rechaza("etiqueta-ya-existe");
  // 4. La suite de main de este commit terminó verde, y 5. las notas pasan la auditoría.
  if (!io.verde(sha)) rechaza("suite-de-main-no-verde");
  if (!io.auditar(v)) rechaza("notas-no-pasan-la-auditoria");
  return { publicar: true, version: v, sha };
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { sha: { type: "string" }, version: { type: "string" }, rama: { type: "string" } }, strict: true });
  const raiz = join(fileURLToPath(new URL("../../..", import.meta.url)));
  const git = (...a) => execFileSync("git", a, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const nodo = (...a) => { try { execFileSync(process.execPath, a, { cwd: raiz, stdio: "inherit" }); return true; } catch { return false; } };
  const io = {
    git, rama: o.rama,
    // `etiquetar.mjs verificar` lee la corrida de PUSH a main de ese commit exacto con `gh api`.
    verde: (sha) => nodo(join(raiz, "scripts/etiquetar.mjs"), "verificar", sha),
    auditar: (v) => nodo(join(raiz, "scripts/version.mjs"), "auditar", v),
  };
  let r;
  try { r = decidirPublicacion({ sha: o.sha, version: o.version, io }); }
  catch (e) { console.error(`publicacion: NEGADA (${e.motivo ?? "no-se-pudo-comprobar"})`); process.exit(1); }
  const salida = r.publicar ? `publicar=true\nversion=${r.version}\nsha=${r.sha}\n` : "publicar=false\n";
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, salida);
  console.log(r.publicar ? `publicacion: ${r.version} en ${r.sha.slice(0, 12)} puede salir` : `publicacion: ${r.motivo}; nada que publicar`);
}
