// Tests del recibo 0260 — el ingreso del HOGAR de la entrevista v1 vuelve como `ingreso` POR
// PERSONA, sólo con la confirmación del capitán (`sh ops/perfil.sh recuperar`).
// INTEGRACIÓN contra un store y un ledger SINTÉTICOS (mkdtemp); la escritura corre el CLI real
// `onboarding-mantenimiento set-ingreso`. Ningún test lee data/.
//
// Correr: node --test scripts/lib/ingreso-legado.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ingresoLegado, planDeRecuperacion, recuperarIngreso, textoDeLegado, GLOSA_DE_RECUPERACION } from "./ingreso-legado.mjs";
import { openLedger, leerIngresos, leerVerificaciones } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI_MANT = join(ROOT, "scripts", "onboarding-mantenimiento.mjs");
const CLI = join(ROOT, "scripts", "recuperar-ingreso.mjs");
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const FIJO = "18,765.00"; // centinela sintético
const sesionV1 = (generado_en, respuestas, extra = {}) => ({ sesion_id: `${generado_en}#s`, hash: "s", generado_en, participante: null, revocada: false, respuestas, ...extra });
const AGOSTO = [
  sesionV1("2026-08-05T00:00:00.000Z", { "ingreso.fijo": "1.00", "ingreso.variable": "9,999.00", "ingreso.variable.cadencia": "anual" }),
  sesionV1("2026-08-05T06:00:00.000Z", { "ingreso.fijo": FIJO, "ingreso.variable": "9,999.00", "ingreso.variable.cadencia": "anual" }),
];
const LEGADO = ingresoLegado(AGOSTO);

test("§LEG-1 lee el ingreso del hogar VIGENTE del store y la fecha de la sesión que lo dijo", () => {
  assert.deepEqual(LEGADO, { fijo: FIJO, variable: "9,999.00", cadencia: "anual", declarado_en: "2026-08-05" });
  assert.equal(ingresoLegado([sesionV1("2026-09-01T00:00:00.000Z", { "perfil.dependientes": "0" })]), null);
  const revocada = [...AGOSTO.slice(0, 1), { ...AGOSTO[1], revocada: true }];
  assert.equal(ingresoLegado(revocada).fijo, "1.00", "una sesión revocada no cuenta");
});

test("§LEG-2 el plan: cada negativa NOMBRADA y con glosa; el sí arma set-ingreso con el monto de agosto", () => {
  const base = { vigente: "s", titular: "1", base: "n", periodicidad: "mensual", dia_pago: "15" };
  const p = (r, extra = {}) => planDeRecuperacion({ legado: LEGADO, respuestas: { ...base, ...r }, participantes: ["ana", "beto"], ingresos: ["beto"], ...extra });
  assert.equal(planDeRecuperacion({ legado: null }).motivo, "sin-ingreso-legado");
  assert.equal(p({ vigente: "n" }).motivo, "no-vigente");
  assert.equal(p({ titular: "d" }).motivo, "titular-de-los-dos");
  assert.equal(p({ titular: "3" }).motivo, "titular-invalido");
  assert.equal(p({ titular: "2" }).motivo, "titular-ya-tiene-ingreso", "beto ya tiene ingreso: no se pisa");
  assert.equal(p({ base: "x" }).motivo, "base-invalida");
  assert.deepEqual(p({ periodicidad: "" }).errores, ["periodicidad-requerida"]);
  assert.ok(p({ periodicidad: "quincenal" }).errores.includes("quincenal-sin-segundo-dia"));
  assert.equal(planDeRecuperacion({ legado: { ...LEGADO, fijo: "unos 18 mil" }, respuestas: base, participantes: ["ana"] }).motivo, "monto-sin-forma-de-importe");
  for (const m of ["no-vigente", "titular-de-los-dos", "titular-ya-tiene-ingreso", "monto-sin-forma-de-importe", "ingreso-invalido"]) assert.ok(GLOSA_DE_RECUPERACION[m], m);

  const ok = p({ base: "b", periodicidad: "quincenal", dia_pago_2: "30" });
  assert.equal(ok.ok, true);
  assert.equal(ok.modalidad, "modelo", "bruto ⇒ modalidad modelo");
  assert.deepEqual(ok.args.slice(0, 8), ["set-ingreso", "--etiqueta", "ana", "--modalidad", "modelo", "--bruto", FIJO, "--periodicidad-pago"]);
  assert.ok(ok.args.includes("--dia-pago-2"));
  assert.equal(ok.args[ok.args.indexOf("--fuente") + 1], "declarado", "la palabra del capitán registra, no verifica");
});

test("§LEG-3 el texto con el VALOR va a la pantalla, y el variable se muestra pero no se lleva", () => {
  const t = textoDeLegado(LEGADO);
  assert.match(t, /18,765\.00/);
  assert.match(t, /HOGAR/);
  assert.match(t, /VARIABLE no se lleva/);
});

// ── ★ el flujo entero contra un ledger sintético ────────────────────────────────────────
function armar(dir) {
  const store = join(dir, "ses.jsonl");
  const db = join(dir, "l.sqlite");
  const participantes = sesionV1("2026-08-05T07:00:00.000Z", { "participante[ana].laboral": "x", "participante[beto].laboral": "y" });
  writeFileSync(store, [...AGOSTO, participantes].map((s) => JSON.stringify(s)).join("\n") + "\n");
  // La pareja ya declaró el suyo en septiembre (el estado del modelo de hoy).
  execFileSync("node", [CLI_MANT, "set-ingreso", "--etiqueta", "beto", "--modalidad", "observado", "--neto", "20000.00",
    "--periodicidad-pago", "mensual", "--dia-pago", "1", "--db", db, "--store", store], { cwd: ROOT, env, stdio: "pipe" });
  return { store, db };
}
const conDir = async (fn) => {
  const dir = mkdtempSync(join(tmpdir(), "leg-"));
  try { await fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
};
function flujo({ store, db }, respuestas, { pantalla = true } = {}) {
  const mostrado = [], dicho = [];
  const cola = [...respuestas];
  const sesiones = readFileSync(store, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const l = openLedger(db);
  const participantes = l.prepare("SELECT nombre FROM participante ORDER BY id").all().map((r) => r.nombre);
  const ingresos = leerIngresos(l).map((r) => r.etiqueta);
  l.close();
  const r = recuperarIngreso({
    sesiones, participantes, ingresos,
    mostrar: (t) => { if (!pantalla) return { ok: false, motivo: "sin-terminal" }; mostrado.push(t); return { ok: true }; },
    preguntar: async (t) => { dicho.push(t); return cola.length ? cola.shift() : null; },
    decir: (t) => dicho.push(t),
    escribir: (args) => spawnSync("node", [CLI_MANT, ...args, "--db", db, "--store", store], { cwd: ROOT, env, stdio: "pipe" }).status,
  });
  return r.then((res) => ({ res, mostrado: mostrado.join(""), dicho: dicho.join("\n") }));
}

test("§LEG-4 ★ con la confirmación del capitán se guarda como `ingreso` de ESA persona, por set-ingreso", async () => {
  await conDir(async (dir) => {
    const rutas = armar(dir);
    const { res, mostrado, dicho } = await flujo(rutas, ["s", "1", "n", "quincenal", "15", "30", "s"]);
    assert.deepEqual(res, { ok: true, etiqueta: "ana", codigo: 0 });
    assert.match(mostrado, /18,765\.00/, "el valor se le MOSTRÓ en su pantalla");
    assert.ok(!dicho.includes("18,765") && !dicho.includes("18765"), "y jamás salió por la terminal capturable");
    const l = openLedger(rutas.db);
    const ana = leerIngresos(l).find((x) => x.etiqueta === "ana");
    assert.equal(ana.modalidad, "observado");
    assert.equal(ana.neto_centavos, 1876500, "el monto de agosto, sin re-teclear");
    assert.equal(ana.bruto_centavos, null);
    assert.equal(ana.periodicidad_pago, "quincenal");
    assert.equal(ana.dia_pago, 15);
    assert.equal(ana.dia_pago_2, 30);
    assert.equal(leerIngresos(l).find((x) => x.etiqueta === "beto").neto_centavos, 2000000, "el de la pareja no se tocó");
    assert.ok(leerVerificaciones(l).some((v) => v.entidad === "ingreso" && v.etiqueta === "ana" && v.campo === "neto" && v.fuente === "declarado"));
    l.close();
  });
});

test("§LEG-5 sin el «sí», sin pantalla, «de los dos» o con la entrada cortada: NADA se escribe", async () => {
  for (const [respuestas, motivo, opts] of [
    [["n"], "no-vigente"],
    [["s", "d"], "titular-de-los-dos"],
    [["s", "2"], "titular-ya-tiene-ingreso"],
    [["s", "1", "n", "mensual", "10", "n"], "no-confirmado"],
    [["s", "1", "n", "mensual"], "sin-respuesta"],
    [["s", "1", "n", "mensual", "10", "s"], "sin-terminal", { pantalla: false }],
  ]) {
    await conDir(async (dir) => {
      const rutas = armar(dir);
      const antes = readFileSync(rutas.store, "utf8");
      const { res } = await flujo(rutas, respuestas, opts);
      assert.equal(res.ok, false, motivo);
      assert.equal(res.motivo, motivo);
      assert.equal(readFileSync(rutas.store, "utf8"), antes, `${motivo}: el store no cambió`);
      const l = openLedger(rutas.db);
      assert.equal(leerIngresos(l).some((x) => x.etiqueta === "ana"), false, `${motivo}: no hay ingreso nuevo`);
      l.close();
    });
  }
});

test("§LEG-6 el CLI sin terminal de control se NIEGA (exit 3) sin imprimir el valor ni escribir", async () => {
  await conDir(async (dir) => {
    const rutas = armar(dir);
    const antes = readFileSync(rutas.store, "utf8");
    // `detached: true` abre una SESIÓN NUEVA ⇒ sin terminal de control ⇒ `/dev/tty` no abre.
    const r = spawnSync("node", [CLI, "--db", rutas.db, "--store", rutas.store],
      { cwd: ROOT, encoding: "utf8", env, detached: true, input: "s\n1\nn\nmensual\n10\ns\n" });
    assert.equal(r.status, 3, `${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /\[sin-terminal\]/);
    assert.ok(!`${r.stdout}${r.stderr}`.includes("18,765"));
    assert.equal(readFileSync(rutas.store, "utf8"), antes);
  });
});

test("§LEG-7 el CLI rechaza una bandera que no conoce, y el atajo del capitán existe y cabe", () => {
  const r = spawnSync("node", [CLI, "--bd", "x"], { cwd: ROOT, encoding: "utf8", env });
  assert.equal(r.status, 2);
  const guion = readFileSync(join(ROOT, "ops", "perfil.sh"), "utf8");
  assert.match(guion, /recuperar\)\n[\s\S]*?node scripts\/recuperar-ingreso\.mjs --db "\$DB" --store "\$STORE"/);
  assert.ok("sh ops/perfil.sh recuperar".length <= 40);
});
