// Tests del acto `nivel` (D-9 de la auditoría UX, recibo 0315): fijar el nivel por defecto del plan
// desde la app.
//   · IDENTIDAD: `aplicar` deja el libro BYTE A BYTE (y tabla por tabla) como
//     `sh ops/presupuesto.sh declarar` tecleado con el mismo porcentaje, en un gemelo del hogar;
//   · `leer` y `simular` no escriben (huella del libro igual antes y después);
//   · la simulación ES lo que queda: la foto simulada == la foto leída tras aplicar;
//   · el porcentaje viaja por STDIN, jamás en el argv del hijo;
//   · el token: un libro que cambió entre simular y guardar ⇒ `simulacion-caducada`, nada escrito;
//   · sólo los tres niveles ratificados, y el que ya rige no se vuelve a fijar.
//
// TODO ES SINTÉTICO: el hogar de `tests/fixtures/tablero-hogar` en un temporal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, copyFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "../confinamiento.mjs";
import { sembrarHogar, HOY } from "../../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { nivel, fotoDelNivel, argumentosDeNivel, GLOSAS_DE_NIVEL, CLASE_NIVEL } from "./nivel.mjs";
import { GLOSAS_DE_ACCION } from "./comun.mjs";
import { NIVELES_DE_AJUSTE } from "../presupuesto-modelo.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "nivel-acto-")));
  try {
    // UNA siembra y sus copias: los gemelos nacen byte a byte iguales (sembrar dos veces fecha distinto sus migraciones).
    await sembrarHogar(join(dirs[0], "l.sqlite"), { raiz: RAIZ, variante: "completo" });
    for (const d of dirs.slice(1)) copyFileSync(join(dirs[0], "l.sqlite"), join(d, "l.sqlite"));
    await fn(...dirs.map((d) => join(d, "l.sqlite")));
  } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};

const sha = (ruta) => createHash("sha256").update(readFileSync(ruta)).digest("hex");
function volcado(ruta) {
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => t.name);
    return Object.fromEntries(tablas.map((t) => [t, db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()]));
  } finally { db.close(); }
}
const leer = (db) => {
  const est = nivel.leer({ db }, { hoy: HOY });
  assert.equal(est.ok, true, JSON.stringify(est));
  return est;
};
const simularOk = (db, n) => {
  const plan = nivel.simular(leer(db), { nivel: n });
  assert.equal(plan.ok, true, JSON.stringify(plan));
  return plan;
};
/** `sh ops/presupuesto.sh declarar`: el nivel y dos Enter (conservar lo demás), como el capitán lo teclea. */
const declararEnLaTerminal = (db, pct) => execFileSync("bash", [join(RAIZ, "ops", "presupuesto.sh"), "declarar"], {
  cwd: RAIZ, encoding: "utf8", env: { ...env, FC_DB: db, FC_HOY: HOY }, input: `${pct}\n\n\n`, stdio: ["pipe", "pipe", "pipe"],
});

// ── IDENTIDAD ────────────────────────────────────────────────────────────────────────────────

test("identidad: fijar cada nivel por el acto deja el libro como `sh ops/presupuesto.sh declarar` con su porcentaje", async () => {
  for (const { nombre, pct } of NIVELES_DE_AJUSTE) {
    await conHogar(2, async (acto, mano) => {
      // Moderado es el nivel POR DEFECTO del hogar sintético: fijarlo lo vuelve declarado (y se escribe igual).
      const plan = simularOk(acto, nombre);
      assert.equal(plan.antes.nivel.fuente, "por-defecto");
      assert.deepEqual(plan.despues.nivel, { nombre, pct, fuente: "declarado" });
      const r = await nivel.aplicar(plan, { token: plan.token });
      assert.deepEqual(r, { ok: true, escrito: true, nivel: nombre, pct, desde: HOY.slice(0, 7) });
      declararEnLaTerminal(mano, pct);
      assert.deepEqual(volcado(acto), volcado(mano), `${nombre}: el libro de la app y el de la terminal`);
      assert.equal(sha(acto), sha(mano), `${nombre}: byte a byte`);
      assert.equal(volcado(acto).declaracion.filter((d) => d.clase === CLASE_NIVEL).length, 1);
    });
  }
});

test("identidad: sobre una declaración del MISMO mes, el acto la REEMPLAZA como la terminal", async () => {
  await conHogar(2, async (acto, mano) => {
    for (const db of [acto, mano]) declararEnLaTerminal(db, 100);
    const plan = simularOk(acto, "agresivo");
    assert.equal(plan.antes.nivel.nombre, "conservador");
    assert.equal((await nivel.aplicar(plan, { token: plan.token })).ok, true);
    declararEnLaTerminal(mano, 30);
    assert.deepEqual(volcado(acto), volcado(mano));
    assert.equal(sha(acto), sha(mano));
  });
});

// ── SIMULAR NO ESCRIBE · LA SIMULACIÓN ES LO QUE QUEDA ───────────────────────────────────────

test("leer y simular no escriben un byte; lo simulado es lo que se lee tras guardar", async () => {
  await conHogar(1, async (db) => {
    const antes = sha(db);
    const plan = simularOk(db, "conservador");
    nivel.simular(leer(db), { nivel: "agresivo" });
    nivel.simular(leer(db), { nivel: "temerario" });
    assert.equal(sha(db), antes, "simular no escribe");
    assert.deepEqual(plan.antes, fotoDelNivel(leer(db).modelo));
    assert.equal((await nivel.aplicar(plan, { token: plan.token })).ok, true);
    assert.notEqual(sha(db), antes);
    assert.deepEqual(fotoDelNivel(leer(db).modelo), plan.despues, "la foto simulada es la que queda");
    assert.deepEqual(plan.despues.nivel, { nombre: "conservador", pct: 100, fuente: "declarado" });
  });
});

test("el porcentaje viaja por STDIN; el argv del hijo es el de la terminal sin cifras", async () => {
  await conHogar(1, async (db) => {
    const plan = simularOk(db, "agresivo");
    let visto = null;
    const r = await nivel.aplicar(plan, { token: plan.token }, async (args, o) => { visto = { args, entrada: o.entrada }; return { codigo: 0, stdout: "onboarding-mantenimiento: DECLARADO — nivel-de-ajuste · mes 2026-10\n" }; });
    assert.equal(r.ok, true);
    assert.deepEqual(visto.args, argumentosDeNivel(plan));
    assert.deepEqual(visto.args.slice(1), ["set-declaracion", "--clase", "nivel-de-ajuste", "--mes", "2026-10", "--fecha", HOY, "--db", db]);
    assert.ok(!visto.args.includes("30"), "el porcentaje no va en el argv");
    assert.equal(visto.entrada, "30\n");
  });
});

// ── EL TOKEN Y LAS NEGATIVAS ─────────────────────────────────────────────────────────────────

test("token: un libro que cambió entre simular y guardar ⇒ `simulacion-caducada` y el hijo ni corre", async () => {
  await conHogar(1, async (db) => {
    const visto = simularOk(db, "agresivo");
    declararEnLaTerminal(db, 100);
    const ahora = simularOk(db, "agresivo");
    assert.notEqual(ahora.token, visto.token);
    const huella = sha(db);
    let corrio = false;
    const r = await nivel.aplicar(ahora, { token: visto.token }, async () => { corrio = true; return { codigo: 0 }; });
    assert.equal(r.motivo, "simulacion-caducada");
    assert.equal(corrio, false);
    assert.equal(sha(db), huella);
    assert.equal((await nivel.aplicar(ahora, {})).motivo, "simulacion-caducada", "sin token no se guarda");
  });
});

test("negativas: sólo los tres niveles, y el que ya rige declarado no se vuelve a fijar", async () => {
  await conHogar(1, async (db) => {
    const est = leer(db);
    for (const raro of ["otro", "temerario", "", null, "Moderado "]) {
      const p = nivel.simular(est, { nivel: raro });
      if (raro === "Moderado ") { assert.equal(p.ok, false); continue; }
      assert.equal(p.motivo, "nivel-rechazado", String(raro));
      assert.deepEqual(p.errores, ["nivel-invalido"]);
      assert.equal(p.glosas[0], GLOSAS_DE_NIVEL["nivel-invalido"]);
    }
    declararEnLaTerminal(db, 60);
    const ya = nivel.simular(leer(db), { nivel: "moderado" });
    assert.deepEqual([ya.motivo, ya.errores], ["nivel-rechazado", ["nivel-ya-fijado"]]);
    assert.equal(simularOk(db, "conservador").antes.nivel.fuente, "declarado");
  });
});

test("el hijo que se niega ⇒ `nivel-rechazo`, sin afirmar nada escrito", async () => {
  await conHogar(1, async (db) => {
    const plan = simularOk(db, "agresivo");
    const r = await nivel.aplicar(plan, { token: plan.token }, async () => ({ codigo: 1, stdout: "", stderr: "RECHAZADO" }));
    assert.deepEqual([r.ok, r.motivo, r.codigo], [false, "nivel-rechazo", 1]);
    assert.equal((await nivel.aplicar({ ...plan, accion: "baja" }, { token: plan.token })).motivo, "plan-invalido");
  });
});

test("glosas: cada negativa del acto tiene la suya, en «tú»", () => {
  for (const m of ["nivel-rechazado", "nivel-rechazo"]) assert.ok(GLOSAS_DE_ACCION[m]?.length > 8, m);
  for (const g of Object.values(GLOSAS_DE_NIVEL)) assert.doesNotMatch(g, /\b(querés|tenés|podés|elegí)\b/);
});
