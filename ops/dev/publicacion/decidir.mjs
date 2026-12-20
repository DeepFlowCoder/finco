#!/usr/bin/env node
// decidir — the publication gate: does this main commit carry the notes of a version, and may it go out?
//
// Runs as the first job of `release.yml`, with full history. It decides, with no network beyond `gh` reading the
// suite run, and writes its answers to `$GITHUB_OUTPUT`:
//   publicar=false  → this push to main adds no new notes: nothing to publish (the flow ends without building).
//   publicar=true   → version=vX.Y and sha=<notes commit>; every check below already passed.
// It REFUSES (exit 1, one-line reason) if the commit is not on main, if its suite run on main did not finish green,
// if a tag of that version already exists on another commit, or if the notes fail `version.mjs auditar vX.Y`. The audit
// runs with the working tree AT the notes commit, so later merges (new receipts) cannot turn a repeat red.
// Nobody pushes a tag by hand: the publication creates it, after the rehearsal. A tag already on the notes commit is
// allowed: it is what a run that failed between pushing the tag and publishing leaves behind (the ruleset forbids
// deleting it), and `publicar` finishes from there.
//
// Usage: node ops/dev/publicacion/decidir.mjs --sha <commit> [--version vX.Y] [--rama origin/main]
//   --version is passed only when repeating a publication by hand (workflow_dispatch): it finds the commit that added its notes.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const RE_NOTAS = /^releases\/(v\d+\.\d+(?:\.\d+)?)\.md$/;

/**
 * @param {{ git:(...a:string[])=>string, verde:(sha:string)=>boolean, auditar:(version:string, sha:string)=>boolean, rama?:string }} io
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
  // 1. The commit is on main: a push to another branch, or a fork's commit, never publishes.
  try { io.git("merge-base", "--is-ancestor", sha, rama); } catch { rechaza("commit-fuera-de-main"); }
  // 2. Which notes THAT commit brought: exactly one new version, or nothing.
  const nuevas = io.git("diff-tree", "--no-commit-id", "--name-only", "-r", "--diff-filter=A", sha, "--", "releases/")
    .split("\n").map((f) => RE_NOTAS.exec(f)?.[1]).filter(Boolean);
  if (nuevas.length === 0) return { publicar: false, motivo: "sin-notas-nuevas" };
  if (nuevas.length > 1) rechaza("varias-notas-en-un-commit");
  const [v] = nuevas;
  if (version && v !== version) rechaza("notas-de-otra-version");
  // 3. No tag of that version on another commit (a tag on the notes commit is a half-finished run of our own).
  if (io.git("tag", "--list", v).trim() && io.git("rev-list", "-n1", v).trim() !== sha) rechaza("etiqueta-ya-existe");
  // 4. The main suite run of this commit finished green, and 5. the notes pass the audit.
  if (!io.verde(sha)) rechaza("suite-de-main-no-verde");
  if (!io.auditar(v, sha)) rechaza("notas-no-pasan-la-auditoria");
  return { publicar: true, version: v, sha };
}

/**
 * Runs `auditor(dir, version)` in a detached checkout of `sha`. The audit reads notes, receipts and declared lines from
 * the working tree and refuses notes older than the tree (`notas-desactualizadas`), so auditing main's tip would fail a
 * repeat once anything merged after the notes.
 */
export function auditarEn({ git, sha, version, auditor }) {
  const arbol = mkdtempSync(join(tmpdir(), "decidir-"));
  try {
    git("worktree", "add", "--detach", arbol, sha);
    return auditor(arbol, version);
  } finally { try { git("worktree", "remove", "--force", arbol); } catch { /* the runner is discarded anyway */ } }
}

if (import.meta.main) {
  const { values: o } = parseArgs({ options: { sha: { type: "string" }, version: { type: "string" }, rama: { type: "string" } }, strict: true });
  const raiz = join(fileURLToPath(new URL("../../..", import.meta.url)));
  const git = (...a) => execFileSync("git", a, { cwd: raiz, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const nodo = (...a) => { try { execFileSync(process.execPath, a, { cwd: raiz, stdio: "inherit" }); return true; } catch { return false; } };
  const execAuditar = (arbol, v) => { try { execFileSync(process.execPath, [join(arbol, "scripts/version.mjs"), "auditar", v], { cwd: arbol, stdio: "inherit" }); return true; } catch { return false; } };
  const io = {
    git, rama: o.rama,
    // `etiquetar.mjs verificar` reads the PUSH run to main of that exact commit with `gh api`.
    verde: (sha) => nodo(join(raiz, "scripts/etiquetar.mjs"), "verificar", sha),
    // The audit reads notes, receipts and declared lines from the working tree, so it runs in a checkout of the notes commit.
    auditar: (v, sha) => auditarEn({ git, sha, version: v, auditor: execAuditar }),
  };
  let r;
  try { r = decidirPublicacion({ sha: o.sha, version: o.version, io }); }
  catch (e) { console.error(`publicacion: REFUSED (${e.motivo ?? "no-se-pudo-comprobar"})`); process.exit(1); }
  const salida = r.publicar ? `publicar=true\nversion=${r.version}\nsha=${r.sha}\n` : "publicar=false\n";
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, salida);
  console.log(r.publicar ? `publicacion: ${r.version} at ${r.sha.slice(0, 12)} may go out` : `publicacion: ${r.motivo}; nothing to publish`);
}
