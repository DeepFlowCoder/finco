// tanda: rapida
// Tests de la marca `prestamo.prioritaria` — la excepción del orden de payoff se MARCA, no
// se deduce del tipo (SPEC-finanzas§estrategia-deuda, enmienda de marca concreta).
//
// Cubre la puerta del CLI (`set-prestamo --prioritaria si|no`) contra un ledger TEMPORAL, y
// el validador/vocabulario PUROS. Fixtures SINTÉTICOS; ningún test lee data/, config/, output/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { VOCAB_PRIORITARIA, booleanoPrioritaria } from "./onboarding-proyeccion.mjs";
import { openLedger, leerPrestamos, tablaExiste } from "./ledger.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

/** Corre el CLI y devuelve `{code, salida}` — nunca lanza, para afirmar el rechazo. */
function correr(dir, args) {
  const full = [CLI, "set-prestamo", ...args, "--store", join(dir, "ses.jsonl"), "--db", join(dir, "l.sqlite")];
  try {
    const salida = execFileSync("node", full, { cwd: RAIZ, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, salida };
  } catch (e) {
    return { code: e.status, salida: `${e.stdout ?? ""}${e.stderr ?? ""}` };
  }
}
const conDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "prio-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
const base = (extra = []) => ["--etiqueta", "sint-pri", "--monto", "100", "--tasa", "5", "--plazo", "120", ...extra];
const priDe = (dir) => {
  const db = openLedger(join(dir, "l.sqlite"));
  if (!tablaExiste(db, "prestamo")) return undefined;
  return leerPrestamos(db).find((x) => x.etiqueta === "sint-pri")?.prioritaria;
};

// ── el vocabulario y su conversión (PURO) ───────────────────────────────────────────
test("booleanoPrioritaria: si→1, no→0, cualquier otra cosa→null (fail-closed)", () => {
  assert.equal(booleanoPrioritaria("si"), 1);
  assert.equal(booleanoPrioritaria("no"), 0);
  assert.equal(booleanoPrioritaria("quizás"), null);
  assert.equal(booleanoPrioritaria("1"), null, "el vocabulario es si|no, no 1|0");
  assert.equal(booleanoPrioritaria(""), null);
});

test("VOCAB_PRIORITARIA es exactamente {si,no} — un vocabulario cerrado, no una lista abierta", () => {
  assert.deepEqual([...VOCAB_PRIORITARIA].sort(), ["no", "si"]);
});

// ── la puerta del CLI (set-prestamo) ───────────────────────────────────────────────
test("set-prestamo --prioritaria si: la marca llega al ledger como 1", () => {
  conDir((dir) => {
    const r = correr(dir, base(["--prioritaria", "si"]));
    assert.equal(r.code, 0, r.salida);
    assert.equal(priDe(dir), 1);
  });
});

test("set-prestamo --prioritaria no: desmarca (0), y desmarcar una ya marcada no es error", () => {
  conDir((dir) => {
    assert.equal(correr(dir, base(["--prioritaria", "si"])).code, 0);
    const r = correr(dir, base(["--prioritaria", "no"]));
    assert.equal(r.code, 0, r.salida);
    assert.equal(priDe(dir), 0);
  });
});

test("set-prestamo --prioritaria <otro>: rechazo NOMBRADO, cero escritura", () => {
  conDir((dir) => {
    const r = correr(dir, base(["--prioritaria", "quizás"]));
    assert.equal(r.code, 1);
    assert.match(r.salida, /valor-invalido-para-prioritaria/);
    assert.match(r.salida, /--prioritaria acepta exactamente: si \| no/);
    assert.equal(priDe(dir), undefined, "nada se escribió");
  });
});

test("set-prestamo --prioritaria SIN valor (bandera al final): rechazo NOMBRADO, no miente", () => {
  conDir((dir) => {
    // Sin el guard, parseArgs devolvía undefined y el comando decía SET sin haber marcado nada.
    const r = correr(dir, ["--etiqueta", "sint-pri", "--monto", "100", "--prioritaria"]);
    assert.equal(r.code, 1);
    assert.match(r.salida, /prioritaria-sin-valor/);
    assert.equal(priDe(dir), undefined, "nada se escribió");
  });
});

test("set-prestamo --prioritaria comiéndose la bandera siguiente: rechazo NOMBRADO", () => {
  conDir((dir) => {
    // `--prioritaria --store …`: el parser comería `--store` como valor. Fail-closed.
    const r = correr(dir, ["--etiqueta", "sint-pri", "--monto", "100", "--prioritaria", "--store", join(dir, "s.jsonl")]);
    assert.equal(r.code, 1);
    assert.match(r.salida, /prioritaria-sin-valor/);
    assert.equal(priDe(dir), undefined, "nada se escribió");
  });
});
