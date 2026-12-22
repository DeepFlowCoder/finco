#!/usr/bin/env node
// privacy-gate — privacy gate for finanzas-control (SPEC-privacy-finanzas§1).
//
// Blocks Mexican financial PII, credentials and identity data (e-mail addresses, home-folder
// paths, private-network machine names) in content about to be TRACKED. Forward-only by
// construction: it scans the ADDED lines of the stage (or the files given as arguments), not
// the historical tree.
//
// LEAK RULE: the output is COUNT + CATEGORY + FILE + LINE, never the match, the pattern or
// the value. Exit 1 on any non-exempt hit (fail-closed).
//
// Modos:
//   --staged            escanea líneas añadidas de los archivos en el index
//                       (uso del hook pre-commit). Ignora borrados; un binario fuera de la lista
//                       cerrada (lib/binarios-permitidos.mjs) se NIEGA: no se puede leer.
//   <archivo> [...]     escanea el contenido completo de cada archivo dado
//                       (uso de test / medición). No toca el index.
//
// El gate NO lee `data/`, `config/`, `output/`, `_drafts/` porque están
// gitignored y por tanto nunca entran al stage — la regla de lectura del sistema
// (SPEC-FINANZAS§lectura) vive en el .gitignore, no acá. Este gate es el piso
// mecánico para lo que SÍ se trackea.

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { scanLine } from "./lib/finance-recognizers.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { binarioPermitido, pareceTexto } from "./lib/binarios-permitidos.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

function git(args) {
  return execFileSync("git", args, {
    cwd: join(HERE, ".."),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

// Reporte leak-safe acumulado: [{ file, line, categories }]
const findings = [];
// Files the gate could not read (git failed): refused, never skipped. An unread file is not a clean one.
const fallos = [];

function scanReport(file, lineNo, text) {
  const cats = scanLine(text);
  if (cats.length > 0) {
    findings.push({ file, line: lineNo, categories: [...new Set(cats)] });
  }
}

function scanStaged() {
  const names = git(["diff", "--cached", "--name-only", "--diff-filter=ACM"])
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  // `-\t-` in numstat marks a file git treats as binary: it has no added lines to scan.
  const binarios = new Set(
    git(["diff", "--cached", "--numstat", "-z", "--no-renames", "--diff-filter=ACM"])
      .split("\0").filter((r) => r.startsWith("-\t-\t")).map((r) => r.slice(4)),
  );
  for (const file of names) {
    if (binarios.has(file)) {
      if (binarioPermitido(file)) continue;
      // Either side being binary makes numstat say so; the staged content decides whether it is readable.
      let contenido;
      try {
        contenido = git(["show", `:${file}`]);
      } catch {
        fallos.push(file);
        continue;
      }
      if (!pareceTexto(contenido)) {
        findings.push({ file, line: 0, categories: ["binary-unread"] });
        continue;
      }
      contenido.split("\n").forEach((texto, i) => scanReport(file, i + 1, texto));
      continue;
    }
    // Diff añadido, sin contexto; -U0 → solo las líneas nuevas.
    let diff;
    try {
      diff = git(["diff", "--cached", "-U0", "--", file]);
    } catch {
      fallos.push(file);
      continue;
    }
    let newLineNo = 0;
    for (const raw of diff.split("\n")) {
      const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunk) {
        newLineNo = parseInt(hunk[1], 10);
        continue;
      }
      if (raw.startsWith("+++")) continue;
      if (raw.startsWith("+")) {
        scanReport(file, newLineNo, raw.slice(1));
        newLineNo++;
      }
    }
  }
}

function scanFiles(files) {
  for (const file of files) {
    if (!existsSync(file) || !statSync(file).isFile()) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((text, i) => scanReport(file, i + 1, text));
  }
}

// LISTA BLANCA de banderas. Acá el trago silencioso era el peor de todos: `--stagd` se
// filtraba fuera de la lista de archivos y la compuerta escaneaba CERO archivos, imprimía
// "OK (0 hits)" y salía 0. Un guardia que no miró nada no puede parecerse a un guardia limpio.
const BANDERAS = new Set(["staged"]);
const args = process.argv.slice(2);
for (const a of args) {
  if (a.startsWith("--") && !BANDERAS.has(a.slice(2))) {
    console.error(`privacy-gate: ${mensajeBanderaDesconocida(a, BANDERAS)}`);
    process.exit(2);
  }
}
if (args.includes("--staged")) {
  try {
    scanStaged();
  } catch {
    fallos.push("(the list of staged files)");
  }
} else if (args.length > 0) {
  scanFiles(args.filter((a) => !a.startsWith("--")));
} else {
  console.error("privacy-gate: uso: --staged | <archivo> [...]");
  process.exit(2);
}

if (fallos.length > 0) {
  console.error("privacy-gate: git could not be read — blocked (unread is not clean).");
  for (const f of fallos) console.error(`  ${f}`);
  process.exit(1);
}

if (findings.length > 0) {
  console.error("privacy-gate: financial PII / credential / identity data detected — blocked.");
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line} [${f.categories.join(",")}] (${f.categories.length})`);
  }
  console.error("  (leak-safe output: category + file + line, never the value)");
  process.exit(1);
}

console.log("privacy-gate: OK (0 hits no-exentos).");
process.exit(0);
