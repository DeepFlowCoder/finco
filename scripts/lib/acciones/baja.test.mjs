// Tests del acto `baja` (Altas PR 5, recibo 0314): retirar · reactivar · quitar desde la ficha.
//   · IDENTIDAD: `aplicar` deja el libro y el store BYTE A BYTE como la CLI tecleada a mano
//     (`retirar` · `reactivar` · `quitar-tarjeta --confirmar`), con el reloj fijo;
//   · `leer`/`opciones`/`simular` no escriben (huella del libro y del store igual antes y después);
//   · reactivar DEVUELVE lo retirado: retirar + reactivar deja el libro como estaba;
//   · la simulación ES lo que queda: la foto simulada == la foto leída tras aplicar;
//   · quitar BORRA filas ⇒ sin el segundo «sí» no escribe (y el hijo ni corre);
//   · no existe quitar un préstamo ni dar de baja una cuenta: se niega por su nombre;
//   · el token: un libro que cambió ⇒ `simulacion-caducada`.
//
// TODO ES SINTÉTICO: un hogar armado por la CLI en un temporal; etiquetas e importes inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "../confinamiento.mjs";
import { baja, opciones, glosaDeBaja, GLOSAS_DE_BAJA, ACCIONES_DE_BAJA, MOTIVO_DE_RETIRO } from "./baja.mjs";
import { registro, fotoDelRegistro } from "./registro.mjs";
import { GLOSAS_DE_ACCION } from "./comun.mjs";
import { nodeOptionsConRelojFijo } from "../../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const RELOJ = join(RAIZ, "tests", "herramientas", "reloj-fijo.mjs");
const HOY = "2026-10-08";

// EL RELOJ FIJO para los hijos (la fecha de la baja de `retirar` y la sesión de baja de `quitar`). La
// siembra va una hora ANTES: quitar se niega a fechar su baja antes de la última sesión del store.
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };
const envSiembra = { ...env, FC_RELOJ_FIJO: "2026-10-08T16:00:00Z" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
function cli(script, dir, args, { entrada = "", siembra = false, store = script === MANT } = {}) {
  const r = rutasDe(dir);
  const extra = store ? ["--db", r.db, "--store", r.store] : ["--db", r.db];
  return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env: siembra ? envSiembra : env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
}
const S = (dir, args, entrada) => cli(MANT, dir, args, { entrada, siembra: true });

/** El hogar sintético, por la CLI (libro y store parejos, como en la máquina del capitán). */
function sembrar(dir) {
  S(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  S(dir, ["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  S(dir, ["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  S(dir, ["set-tarjeta", "--etiqueta", "Beta sint", "--institucion", "amex", "--tasa", "52", "--corte", "12", "--pago", "2", "--titular", "Dos",
    "--saldo", "-", "--limite", "-"], "saldo=4,000\nlimite=20,000\n");
  S(dir, ["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  S(dir, ["set-prestamo", "--etiqueta", "Nomina sint", "--tasa", "14", "--plazo", "30", "--titular", "Dos", "--monto", "-"], "24000\n");
  S(dir, ["set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-"], "3000\n");
  cli(VERIF, dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "saldo", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"], { siembra: true });
}
const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "baja-acto-")));
  try { for (const d of dirs) sembrar(d); await fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};

const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => { const r = rutasDe(dir); return { db: sha(r.db), store: sha(r.store) }; };
function volcado(dir) {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try {
    const tablas = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map((t) => t.name);
    return Object.fromEntries(tablas.map((t) => [t, db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all()]));
  } finally { db.close(); }
}
const leer = (dir) => {
  const est = baja.leer(rutasDe(dir), { hoy: HOY });
  assert.equal(est.ok, true, JSON.stringify(est));
  return est;
};
const simularOk = (dir, pedido) => {
  const plan = baja.simular(leer(dir), pedido);
  assert.equal(plan.ok, true, JSON.stringify(plan));
  return plan;
};

// ── IDENTIDAD ────────────────────────────────────────────────────────────────────────────────

test("identidad: retirar una tarjeta por el acto deja el libro y el store BYTE A BYTE como `retirar` tecleado", async () => {
  await conHogar(2, async (acto, mano) => {
    const plan = simularOk(acto, { entidad: "tarjeta", etiqueta: "alfa SINT", accion: "retirar" });
    assert.equal(plan.etiqueta, "Alfa sint", "escribe con la etiqueta CANÓNICA (la puerta compara exacto)");
    assert.deepEqual(plan.huecos, [], "retirar es reversible: no pide un segundo «sí»");
    const r = await baja.aplicar(plan, { token: plan.token });
    assert.equal(r.ok, true, JSON.stringify(r));

    cli(MANT, mano, ["retirar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--motivo", MOTIVO_DE_RETIRO.tarjeta], { store: false });
    assert.deepEqual(volcado(acto), volcado(mano));
    assert.deepEqual(huellas(acto), huellas(mano), "el archivo del libro y el del store, byte a byte");
    assert.equal(volcado(acto).entidad_retirada.length, 1);
  });
});

test("identidad: reactivar un préstamo retirado ≡ `reactivar` tecleado, y DEVUELVE el libro de antes", async () => {
  await conHogar(2, async (acto, mano) => {
    const original = volcado(acto);
    const antes = fotoDelRegistro(leer(acto).modelo, leer(acto).insumos, HOY);
    for (const d of [acto, mano]) cli(MANT, d, ["retirar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });
    assert.equal(registro.ver(leer(acto)).retiradas.prestamo.includes("Nomina sint"), true);

    const plan = simularOk(acto, { entidad: "prestamo", etiqueta: "nomina sint", accion: "reactivar" });
    assert.deepEqual(plan.cuentan, { antes: 1, despues: 2 });
    const r = await baja.aplicar(plan, { token: plan.token });
    assert.equal(r.ok, true, JSON.stringify(r));
    cli(MANT, mano, ["reactivar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });

    assert.deepEqual(volcado(acto), volcado(mano));
    assert.deepEqual(huellas(acto), huellas(mano));
    assert.deepEqual(volcado(acto), original, "retirar y reactivar deja el libro fila por fila como estaba");
    const despues = leer(acto);
    assert.deepEqual(fotoDelRegistro(despues.modelo, despues.insumos, HOY), antes, "lo que el tablero dice vuelve a ser lo de antes");
    assert.deepEqual(plan.despues, antes, "la simulación de reactivar ES el tablero de antes de retirar");
  });
});

test("identidad: quitar una tarjeta (con el segundo «sí») ≡ `quitar-tarjeta --confirmar` tecleado", async () => {
  await conHogar(2, async (acto, mano) => {
    const plan = simularOk(acto, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "quitar" });
    assert.deepEqual(plan.huecos, [{ clase: "quitar-borra", exige: "segundo-si" }]);
    assert.deepEqual(plan.borra.marcas, ["saldo"], "dice qué marcas de papel borra (nombres de campo, ni un valor)");
    assert.ok(plan.borra.slots > 0);
    const r = await baja.aplicar(plan, { token: plan.token, segundoSi: true });
    assert.equal(r.ok, true, JSON.stringify(r));

    cli(MANT, mano, ["quitar-tarjeta", "--etiqueta", "Alfa sint", "--confirmar"]);
    assert.deepEqual(volcado(acto), volcado(mano));
    assert.equal(readFileSync(rutasDe(acto).store, "utf8"), readFileSync(rutasDe(mano).store, "utf8"));
    assert.deepEqual(huellas(acto), huellas(mano), "el archivo del libro y el del store, byte a byte");
    assert.equal(volcado(acto).tarjeta.some((t) => t.etiqueta === "Alfa sint"), false);
  });
});

// ── SIMULAR NO ESCRIBE ───────────────────────────────────────────────────────────────────────

test("leer, opciones y simular (las tres bajas) no escriben un byte; la simulación ES lo que queda", async () => {
  await conHogar(1, async (dir) => {
    const h0 = huellas(dir);
    const est = leer(dir);
    for (const [entidad, etiqueta] of [["tarjeta", "Alfa sint"], ["prestamo", "Familiar sint"], ["cuenta", "Cheques sint"]]) opciones(est, entidad, etiqueta);
    const retirar = baja.simular(est, { entidad: "prestamo", etiqueta: "Familiar sint", accion: "retirar" });
    const quitar = baja.simular(est, { entidad: "tarjeta", etiqueta: "Beta sint", accion: "quitar" });
    assert.equal(retirar.ok && quitar.ok, true);
    assert.equal(baja.simular(est, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "reactivar" }).ok, false);
    assert.deepEqual(huellas(dir), h0, "simular no escribe");

    // Lo simulado es lo que el tablero dice después de guardar.
    assert.deepEqual(retirar.cuentan, { antes: 2, despues: 1 });
    const r = await baja.aplicar(retirar, { token: retirar.token });
    assert.equal(r.ok, true, JSON.stringify(r));
    const despues = leer(dir);
    assert.deepEqual(fotoDelRegistro(despues.modelo, despues.insumos, HOY), retirar.despues);
  });
});

// ── QUITAR PIDE EL SEGUNDO «SÍ» ──────────────────────────────────────────────────────────────

test("quitar sin el segundo «sí» ⇒ `falta-segundo-si` (clase quitar-borra): el hijo ni corre y nada se escribe", async () => {
  await conHogar(1, async (dir) => {
    const h0 = huellas(dir);
    const plan = simularOk(dir, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "quitar" });
    let corrio = false;
    const r = await baja.aplicar(plan, { token: plan.token }, async () => { corrio = true; return { codigo: 0, stdout: "" }; });
    assert.equal(r.ok, false);
    assert.equal(r.motivo, "falta-segundo-si");
    assert.equal(r.clase, "quitar-borra");
    assert.equal(corrio, false);
    assert.deepEqual(huellas(dir), h0);
  });
});

// ── LO QUE NO EXISTE SE DICE ─────────────────────────────────────────────────────────────────

test("no existe quitar un préstamo ni dar de baja una cuenta: se niega por su nombre, y las opciones lo DICEN", async () => {
  await conHogar(1, async (dir) => {
    const est = leer(dir);
    const p = baja.simular(est, { entidad: "prestamo", etiqueta: "Familiar sint", accion: "quitar" });
    assert.equal(p.motivo, "baja-rechazada");
    assert.deepEqual(p.errores, ["quitar-solo-tarjeta"]);
    for (const accion of ACCIONES_DE_BAJA) {
      assert.deepEqual(baja.simular(est, { entidad: "cuenta", etiqueta: "Cheques sint", accion }).errores, ["entidad-sin-baja"]);
    }
    const op = opciones(est, "prestamo", "Familiar sint");
    assert.equal(op.retirar.ok, true);
    assert.equal(op.quitar.ok, false);
    assert.equal(op.quitar.motivo, "quitar-solo-tarjeta");
    assert.deepEqual(opciones(est, "cuenta", "Cheques sint"), { baja: false, motivo: "entidad-sin-baja", glosa: GLOSAS_DE_BAJA["entidad-sin-baja"], etiqueta: "Cheques sint" });
    assert.equal(opciones(est, "tarjeta", "Alfa sint").quitar.ok, true, "una tarjeta sin estados de cuenta se puede quitar");
    // Retirar dos veces, o reactivar lo que cuenta, se niega con su nombre.
    assert.deepEqual(baja.simular(est, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "reactivar" }).errores, ["no-esta-retirada"]);
    assert.deepEqual(baja.simular(est, { entidad: "tarjeta", etiqueta: "Zeta", accion: "retirar" }).errores, ["entidad-inexistente"]);
    assert.deepEqual(baja.simular(est, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "borrar" }).errores, ["accion-invalida"]);
  });
});

test("una tarjeta con estados de cuenta no se quita: la opción lo dice con su conteo (PURO)", () => {
  const est = {
    filas: { tarjeta: [{ etiqueta: "C sint" }], prestamo: [], activas: { tarjeta: [{ etiqueta: "C sint" }], prestamo: [] } },
    quitar: { "C sint": { ok: false, motivo: "tiene-documentos-ligados", detalle: { estados: 7, aserciones: 0, transacciones: 40 } } },
  };
  const op = opciones(est, "tarjeta", "c SINT");
  assert.equal(op.retirar.ok, true);
  assert.equal(op.quitar.ok, false);
  assert.match(op.quitar.glosa, /ya tiene 7 estados de cuenta en su carpeta/);
  assert.match(op.quitar.glosa, /retírala/);
  assert.equal(glosaDeBaja("tiene-documentos-ligados", { estados: 1 }).startsWith("ya tiene 1 estado de cuenta"), true);
  // Sin el store no se simula quitarla: lo dice, no lo adivina.
  assert.equal(opciones({ ...est, quitar: {} }, "tarjeta", "C sint").quitar.motivo, "registro-sin-store");
  // Una retirada sólo se reactiva.
  const ret = { filas: { tarjeta: [{ etiqueta: "C sint" }], prestamo: [], activas: { tarjeta: [], prestamo: [] } }, quitar: {} };
  assert.deepEqual(opciones(ret, "tarjeta", "C sint"), { baja: true, retirada: true, etiqueta: "C sint", reactivar: { ok: true } });
});

test("las negativas de la acción tienen su glosa en la tabla común", () => {
  for (const m of ["baja-rechazada", "baja-rechazo", "quitar-borra"]) assert.ok(GLOSAS_DE_ACCION[m]?.length > 8, m);
  for (const [k, g] of Object.entries(GLOSAS_DE_BAJA)) assert.doesNotMatch(g, /--[a-z]/, `${k}: la glosa de la pantalla no nombra banderas`);
});

// ── EL TOKEN ─────────────────────────────────────────────────────────────────────────────────

test("el token: otro token, o un libro que cambió entre simular y aplicar ⇒ `simulacion-caducada` y nada escrito", async () => {
  await conHogar(1, async (dir) => {
    const plan = simularOk(dir, { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "retirar" });
    assert.equal((await baja.aplicar(plan, { token: "otro" })).motivo, "simulacion-caducada");
    // El libro cambia (otra baja) y lo que se simula hoy ya no firma igual.
    cli(MANT, dir, ["retirar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"], { store: false });
    const hoy = baja.simular(leer(dir), { entidad: "tarjeta", etiqueta: "Alfa sint", accion: "retirar" });
    assert.notEqual(hoy.token, plan.token);
    assert.equal((await baja.aplicar(hoy, { token: plan.token })).motivo, "simulacion-caducada");
  });
});
