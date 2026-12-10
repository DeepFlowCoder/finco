// tanda: rapida
// Intención: FIC-4 mejora 7 (aprobada por el capitán) y la regla 5 de sus reglas personales:
// decisions.md solo se anexa; editar o borrar una entry existente debe poner la suite en rojo.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { juzgarSoloAnexo, regionDeEntries } from "./lib/decisiones-anexo.mjs";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));

const PREAMBULO = "# decisions.md\n\n<!-- Las entries ratificadas se anexan debajo. -->\n";
const E1 = "\n## FC-Entry 001 — fundación\n\nTexto de la primera.\n";
const E2 = "\n## FC-Entry 002 — segunda\n\n1. Punto uno.\n2. Punto dos.\n";

test("anexar una entry nueva es válido", () => {
  assert.deepEqual(juzgarSoloAnexo(PREAMBULO + E1, PREAMBULO + E1 + E2), { ok: true });
});

test("sin cambios es válido, y la primera entry puede sustituir el marcador del preámbulo", () => {
  assert.deepEqual(juzgarSoloAnexo(PREAMBULO + E1, PREAMBULO + E1), { ok: true });
  assert.deepEqual(juzgarSoloAnexo(PREAMBULO + "<!-- pendiente -->\n", PREAMBULO + E1), { ok: true });
});

test("editar una palabra de una entry existente falla y señala su línea", () => {
  const editada = (PREAMBULO + E1 + E2).replace("Punto dos", "Punto 2");
  assert.deepEqual(juzgarSoloAnexo(PREAMBULO + E1 + E2, editada), {
    ok: false,
    motivo: "entries-editadas",
    linea: 8,
  });
});

test("renumerar una entry falla", () => {
  const renumerada = (PREAMBULO + E1 + E2).replace("FC-Entry 002", "FC-Entry 003");
  assert.equal(juzgarSoloAnexo(PREAMBULO + E1 + E2, renumerada).ok, false);
});

test("borrar la última entry falla como entries-borradas", () => {
  const r = juzgarSoloAnexo(PREAMBULO + E1 + E2, PREAMBULO + E1);
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "entries-borradas");
});

test("borrar todas las entries falla", () => {
  assert.equal(juzgarSoloAnexo(PREAMBULO + E1, PREAMBULO).ok, false);
});

test("regionDeEntries arranca en la primera entry", () => {
  assert.ok(regionDeEntries(PREAMBULO + E1 + E2).startsWith("## FC-Entry 001"));
  assert.equal(regionDeEntries(PREAMBULO), "");
});

// La prueba que protege de verdad: cada commit que tocó decisions.md, y el árbol de trabajo,
// solo anexan. Con un clon superficial faltan padres y esos commits se omiten, no se inventan.
test("el historial de decisions.md y el árbol de trabajo solo anexan", () => {
  const git = (...args) => execFileSync("git", args, { cwd: RAIZ, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  let commits;
  try {
    commits = git("log", "--reverse", "--format=%H", "--", "decisions.md").split("\n").filter(Boolean);
  } catch {
    return; // sin repositorio git (copia exportada): nada que comparar
  }
  const violaciones = [];
  let revisados = 0;
  for (const c of commits) {
    let previo, actual;
    try {
      previo = git("show", `${c}^:decisions.md`);
      actual = git("show", `${c}:decisions.md`);
    } catch {
      continue; // primer commit del archivo, borrado o padre ausente
    }
    revisados++;
    const r = juzgarSoloAnexo(previo, actual);
    if (!r.ok) violaciones.push(`${c.slice(0, 7)}: ${r.motivo} en la línea ${r.linea} de las entries`);
  }
  const r = juzgarSoloAnexo(git("show", "HEAD:decisions.md"), readFileSync(`${RAIZ}decisions.md`, "utf8"));
  if (!r.ok) violaciones.push(`árbol de trabajo: ${r.motivo} en la línea ${r.linea} de las entries`);

  assert.deepEqual(violaciones, [], "decisions.md es solo-anexar: corrige con una entry nueva que cite la anterior");
  assert.ok(revisados > 0 || commits.length <= 1, "no se pudo comparar ningún commit");
});
