// Tests del acto `registro` (Altas PR 2, recibo 0311): «Tu registro» y la ficha, `{ver, simular, aplicar}`.
//   · IDENTIDAD: `aplicar` deja el libro y el store BYTE A BYTE como la CLI tecleada a mano
//     (`set-*` sin fuente con los importes por STDIN + un `verificar marcar` por papel), con el reloj fijo;
//   · `leer`/`ver`/`simular` no escriben (huella del libro y del store igual antes y después);
//   · la simulación ES lo que queda: la foto simulada == la foto leída tras aplicar;
//   · cada guarda nueva niega con SU categoría y no escribe nada;
//   · `ver` no lleva cifras fuera de los campos de la ficha (centinelas en otras tablas);
//   · el token: otro token, o un libro que cambió, ⇒ `simulacion-caducada`.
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
import { registro, fotoDelRegistro, GLOSAS_DE_REGISTRO, aplicar, glosaDeRegistro } from "./registro.mjs";
import { GLOSAS_DE_ACCION } from "./comun.mjs";
import { nodeOptionsConRelojFijo } from "../../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const RELOJ = join(RAIZ, "tests", "herramientas", "reloj-fijo.mjs");
const HOY = "2026-10-08";

// EL RELOJ FIJO para este proceso y sus hijos (los de la acción heredan `process.env`): la sesión
// manual lleva la hora en su hash, y sin congelarla dos escrituras idénticas no comparan byte a byte.
process.env.FC_RELOJ_FIJO = "2026-10-08T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
function cli(script, dir, args, entrada = "") {
  const r = rutasDe(dir);
  const extra = script === MANT ? ["--db", r.db, "--store", r.store] : ["--db", r.db];
  return execFileSync("node", [script, ...args, ...extra], { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
}
const M = (dir, args, entrada) => cli(MANT, dir, args, entrada);
const V = (dir, args) => cli(VERIF, dir, args);

/** El hogar sintético, por la CLI (libro y store parejos, como en la máquina del capitán). */
function sembrar(dir) {
  M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  M(dir, ["slot-set", "--slot", "participante[Dos].laboral", "--valor", "empleado"]);
  M(dir, ["set-tarjeta", "--etiqueta", "Alfa sint", "--institucion", "bbva", "--tasa", "48", "--corte", "5", "--pago", "9", "--titular", "Uno",
    "--saldo", "-", "--limite", "-", "--pago-minimo", "-"], "saldo=9,000\nlimite=30,000\npago-minimo=450\n");
  M(dir, ["set-prestamo", "--etiqueta", "Familiar sint", "--tasa", "0", "--plazo", "24", "--prioritaria", "si", "--titular", "Uno", "--monto", "-"], "12000\n");
  M(dir, ["set-prestamo", "--etiqueta", "Nomina sint", "--tasa", "14", "--plazo", "30", "--titular", "Dos", "--monto", "-"], "24000\n");
  M(dir, ["set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-"], "3000\n");
  V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "saldo", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"]);
  V(dir, ["marcar", "--entidad", "prestamo", "--etiqueta", "Nomina sint", "--campo", "tasa", "--fuente", "contrato", "--fecha", "2026-03-14"]);
}
const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "registro-acto-")));
  try { for (const d of dirs) sembrar(d); await fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};

const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => { const r = rutasDe(dir); return { db: sha(r.db), store: sha(r.store) }; };
/** El libro entero, tabla por tabla y fila por fila (ids y sesiones incluidos). */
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
  const est = registro.leer(rutasDe(dir), { hoy: HOY });
  assert.equal(est.ok, true, JSON.stringify(est));
  return est;
};

// ── IDENTIDAD ────────────────────────────────────────────────────────────────────────────────

const ALTA_PRESTAMO = {
  entidad: "prestamo", modo: "alta", etiqueta: "Auto sint",
  valores: { monto: "$96,000.00", tasa: "18.5", plazo: "36", titular: "Dos", "dia-pago": "12", "pago-mensual": "3,500" },
  fuentes: { monto: "portal", tasa: "contrato", plazo: "contrato", "pago-mensual": "contrato" },
  fechas: { contrato: "2025-03-14" },
};

test("identidad: el alta de un préstamo por el acto deja el libro y el store BYTE A BYTE como la CLI tecleada a mano", async () => {
  await conHogar(2, async (acto, mano) => {
    const plan = registro.simular(leer(acto), ALTA_PRESTAMO);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    const r = await registro.aplicar(plan, { token: plan.token });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.marcadas, []);
    assert.deepEqual(r.datos.map((d) => [d.campo, d.estado]), [["monto", "documento"], ["plazo", "documento"], ["tasa", "documento"], ["pago_mensual", "documento"], ["dia_pago", "declarada"]]);

    // Lo mismo, tecleado: lo que no se resuelve entre fuentes va sin fuente; cada papel de los datos del
    // préstamo (I5, recibo 0400; el saldo restante desde el 0423) es UN `set-prestamo --fuente [--fecha]`.
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--titular", "Dos"]);
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--monto", "-", "--fuente", "portal"], "96,000.00\n");
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--plazo", "36", "--tasa", "18.5", "--pago-mensual", "-", "--fuente", "contrato", "--fecha", "2025-03-14"], "3,500\n");
    M(mano, ["set-prestamo", "--etiqueta", "Auto sint", "--dia-pago", "12"]);
    assert.deepEqual(volcado(acto), volcado(mano));
    assert.equal(readFileSync(rutasDe(acto).store, "utf8"), readFileSync(rutasDe(mano).store, "utf8"));
    assert.deepEqual(huellas(acto), huellas(mano), "el archivo del libro y el del store, byte a byte");
  });
});

test("identidad: editar una tarjeta (saldo nuevo con su estado, mínimo igual con su papel) ≡ la CLI tecleada", async () => {
  await conHogar(2, async (acto, mano) => {
    const pedido = {
      entidad: "tarjeta", modo: "editar", etiqueta: "alfa SINT",
      valores: { saldo: "9,876.54", "pago-minimo": "$450.00", corte: "5" },
      fuentes: { saldo: "estado-de-cuenta", "pago-minimo": "estado-de-cuenta" },
      fechas: { "estado-de-cuenta": "2026-10-05" },
    };
    const plan = registro.simular(leer(acto), pedido);
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.etiqueta, "Alfa sint", "escribe con la etiqueta CANÓNICA, no con la tecleada");
    assert.deepEqual(plan.cambios, ["saldo"], "lo que no cambió no viaja al set (le borraría la marca)");
    assert.deepEqual(plan.atestigua, ["pago_minimo"]);
    const r = await registro.aplicar(plan, { token: plan.token });
    assert.equal(r.ok, true, JSON.stringify(r));

    // I6 (recibo 0401): saldo y mínimo se resuelven entre fuentes, así que la terminal equivalente es
    // UN `set-tarjeta` por papel, con su fuente y su fecha (sin el `marcar` aparte, como el préstamo en I5).
    M(mano, ["set-tarjeta", "--etiqueta", "Alfa sint", "--saldo", "-", "--pago-minimo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-05"],
      "saldo=9,876.54\npago-minimo=450.00\n");
    assert.deepEqual(volcado(acto), volcado(mano));
    assert.deepEqual(huellas(acto), huellas(mano));
  });
});

test("la simulación ES lo que queda: la foto simulada == la foto del libro tras aplicar", async () => {
  await conHogar(1, async (dir) => {
    const est = leer(dir);
    const plan = registro.simular(est, ALTA_PRESTAMO);
    assert.notDeepEqual(plan.antes.deuda_total, plan.despues.deuda_total, "el alta cambia la deuda total");
    assert.ok(plan.despues.orden.filas.some((f) => f.etiqueta === "Auto sint"), "el préstamo nuevo entra al orden de pago");
    assert.ok(plan.despues.mensualidades.some((m) => m.etiqueta === "Auto sint" && Number.isInteger(m.centavos)));
    assert.equal(plan.despues.cruces.find((c) => c.etiqueta === "Auto sint").cruce !== null, true);
    assert.equal(plan.despues.prestamos_sin_fecha.includes("Auto sint"), false, "con día de pago no queda «sin fecha»");
    assert.ok((await registro.aplicar(plan, { token: plan.token })).ok);
    const tras = leer(dir);
    assert.deepEqual(fotoDelRegistro(tras.modelo, tras.insumos, tras.hoy), plan.despues);
  });
});

// ── NO ESCRIBE ───────────────────────────────────────────────────────────────────────────────

test("leer, ver y simular no escriben: la huella del libro y del store es la misma antes y después", async () => {
  await conHogar(1, async (dir) => {
    const antes = huellas(dir);
    const est = leer(dir);
    registro.ver(est);
    assert.equal(registro.simular(est, ALTA_PRESTAMO).ok, true);
    assert.equal(registro.simular(est, { ...ALTA_PRESTAMO, etiqueta: "Nomina sint" }).ok, false);
    assert.deepEqual(huellas(dir), antes);
  });
});

// ── LAS GUARDAS NUEVAS ───────────────────────────────────────────────────────────────────────

const GUARDAS = [
  ["fuente-obligatoria", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { tasa: "15" } }, "tasa"],
  ["fuente-fuera-de-campo", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { monto: "25000" }, fuentes: { monto: "contrato" }, fechas: { contrato: "2026-01-01" } }, "monto"],
  ["fuente-fuera-de-campo", { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { saldo: "1" }, fuentes: { saldo: "inventada" } }, "saldo"],
  ["fuente-no-aplica", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { "dia-pago": "3" }, fuentes: { "dia-pago": "contrato" }, fechas: { contrato: "2026-01-01" } }, "dia-pago"],
  ["fecha-de-papel-ausente", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { tasa: "15" }, fuentes: { tasa: "contrato" } }, "tasa"],
  ["fecha-de-papel-invalida", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { tasa: "15" }, fuentes: { tasa: "contrato" }, fechas: { contrato: "2026-02-30" } }, "tasa"],
  ["fecha-de-papel-futura", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { tasa: "15" }, fuentes: { tasa: "contrato" }, fechas: { contrato: "2026-10-09" } }, "tasa"],
  ["fecha-no-aplica", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { monto: "25000" }, fuentes: { monto: "portal" }, fechas: { portal: "2026-09-01" } }, "monto"],
  ["nombre-ya-existe", { entidad: "prestamo", modo: "alta", etiqueta: "nomina SINT", valores: { tasa: "1" }, fuentes: { tasa: "declarado" } }, null],
  ["entidad-inexistente", { entidad: "cuenta", modo: "editar", etiqueta: "No existe sint", valores: { saldo: "1" }, fuentes: { saldo: "portal" } }, null],
  ["segunda-prioritaria", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { prioritaria: "si" } }, "prioritaria"],
  ["titular-no-es-participante", { entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint", valores: { titular: "uno" } }, "titular"],
  ["sin-valor-que-confirmar", { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { limite: "0" }, fuentes: { limite: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-01" } }, "limite"],
  ["sin-cambios", { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { corte: "5" } }, null],
  ["campo-desconocido", { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint", valores: { dato_inventado: "Uno" } }, "dato_inventado"],
];

test("cada guarda nueva niega con SU categoría (y en su campo), sin escribir nada", async () => {
  await conHogar(1, async (dir) => {
    const antes = huellas(dir);
    const est = leer(dir);
    for (const [cat, pedido, campo] of GUARDAS) {
      const r = registro.simular(est, pedido);
      assert.equal(r.ok, false, `${cat}: debió negarse`);
      assert.equal(r.motivo, "registro-rechazado", cat);
      assert.deepEqual(r.errores, [cat], `${cat}: ${JSON.stringify(r.errores)}`);
      if (campo) assert.deepEqual(r.por_campo[campo], [cat], `${cat} en ${campo}`);
      assert.ok(GLOSAS_DE_REGISTRO[cat], `${cat} tiene glosa`);
    }
    assert.deepEqual(huellas(dir), antes);
  });
});

test("las guardas se dicen TODAS juntas (cada error en su lugar), más la de juzgarSet", async () => {
  await conHogar(1, async (dir) => {
    const r = registro.simular(leer(dir), {
      entidad: "prestamo", modo: "editar", etiqueta: "Nomina sint",
      valores: { tasa: "15", titular: "Nadie", prioritaria: "si", monto: "-500" }, fuentes: { monto: "portal" },
    });
    assert.equal(r.ok, false);
    assert.deepEqual(new Set(r.errores), new Set(["titular-no-es-participante", "segunda-prioritaria", "fuente-obligatoria", "saldo-negativo-sin-marca"]));
    assert.deepEqual(r.por_campo.tasa, ["fuente-obligatoria"]);
    assert.deepEqual(r.por_campo.monto, ["saldo-negativo-sin-marca"]);
  });
});

test("el juicio de la CLI (`juzgarSet`) niega lo mismo desde el acto: tarjeta nueva sin carpeta, CAT sin supuesto", async () => {
  await conHogar(1, async (dir) => {
    const est = leer(dir);
    const sinCarpeta = registro.simular(est, { entidad: "tarjeta", modo: "alta", etiqueta: "Gamma sint", valores: { tasa: "40" }, fuentes: { tasa: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-01" } });
    assert.deepEqual(sinCarpeta.errores, ["institucion-requerida-para-alta"]);
    const cat = registro.simular(est, { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { cat: "70.5" }, fuentes: { cat: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-01" } });
    assert.equal(cat.ok, false);
    assert.ok(cat.errores.length >= 1);
  });
});

// ── VER ──────────────────────────────────────────────────────────────────────────────────────

test("ver: las fichas con el origen de cada campo y lo que el tablero pide, sin cifras de otras tablas", async () => {
  await conHogar(1, async (dir) => {
    // CENTINELAS fuera de las tres fichas: un gasto fijo y el objetivo de una meta.
    M(dir, ["set-gasto-fijo", "--etiqueta", "Renta sint", "--monto", "13579.24", "--clase-flujo", "gasto-real"]);
    M(dir, ["set-meta", "--etiqueta", "Viaje sint"], "86420.13\n");
    const v = registro.ver(leer(dir));
    const texto = JSON.stringify(v);
    for (const c of ["1357924", "13579", "8642013", "86420"]) assert.equal(texto.includes(c), false, `ver filtró «${c}»`);
    assert.equal(texto.includes("4500000"), false, "ni la deuda total (900,000 + 1,200,000 + 2,400,000)");
    assert.deepEqual(Object.keys(v).sort(), ["fichas", "hoy", "ok", "participantes", "pendientes", "pide", "plantillas", "resumen", "retiradas"]);
    assert.deepEqual(v.participantes, ["Uno", "Dos"]);

    const alfa = v.fichas.tarjeta.find((f) => f.etiqueta === "Alfa sint");
    const saldo = alfa.campos.find((c) => c.campo === "saldo");
    assert.equal(saldo.valor, 900000);
    assert.deepEqual(saldo.origen, { estado: "verificado", fuente: "estado-de-cuenta", fecha: "2026-10-01", sin_valor: null });
    assert.deepEqual(saldo.fuentes, ["estado-de-cuenta", "portal", "declarado"], "lo que debes hoy también se dice (D1, recibo 0423)");
    assert.equal(alfa.campos.find((c) => c.campo === "titular").valor, "Uno");
    assert.equal(alfa.campos.find((c) => c.campo === "institucion").origen, null, "la carpeta no lleva papel");
    const tasa = v.fichas.prestamo.find((f) => f.etiqueta === "Nomina sint").campos.find((c) => c.campo === "tasa");
    assert.equal(tasa.origen.fuente, "contrato");
    assert.equal(v.fichas.cuenta[0].campos.find((c) => c.campo === "saldo").origen.estado, "nunca-verificado");

    // Lo que el tablero pide: identidad de tres partes, sin cifras, y los préstamos sin día de pago.
    assert.ok(v.pide.pide.some((p) => p.entidad === "prestamo" && p.etiqueta === "Familiar sint" && p.campo === "dia_pago"));
    assert.ok(v.pide.pide.some((p) => p.entidad === "tarjeta" && p.etiqueta === "Alfa sint" && p.campo === "tasa"));
    assert.equal(v.pide.pide.some((p) => p.entidad === "tarjeta" && p.campo === "saldo"), false, "un saldo verificado no se pide");
    assert.equal(v.pide.n, v.pide.pide.length);
  });
});

test("completar lo que el tablero pide lo saca de la lista: el día de pago de un préstamo", async () => {
  await conHogar(1, async (dir) => {
    const plan = registro.simular(leer(dir), { entidad: "prestamo", modo: "editar", etiqueta: "Familiar sint", valores: { "dia-pago": "15" } });
    assert.equal(plan.ok, true, JSON.stringify(plan));
    assert.equal(plan.despues.pide.n, plan.antes.pide.n - 1);
    assert.equal(plan.despues.prestamos_sin_fecha.includes("Familiar sint"), false);
    assert.deepEqual(plan.marcas, [], "un día de pago no lleva papel");
  });
});

// ── TOKEN Y HIJOS ────────────────────────────────────────────────────────────────────────────

test("aplicar con otro token, o sobre un libro que cambió, no escribe: `simulacion-caducada`", async () => {
  await conHogar(1, async (dir) => {
    const plan = registro.simular(leer(dir), ALTA_PRESTAMO);
    const antes = huellas(dir);
    const r = await registro.aplicar(plan, { token: "0".repeat(64) });
    assert.equal(r.motivo, "simulacion-caducada");
    assert.deepEqual(huellas(dir), antes);
    // El libro cambia entre simular y aplicar: el plan RE-simulado ya no tiene el token que se vio.
    V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "tasa", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"]);
    const otra = registro.simular(leer(dir), ALTA_PRESTAMO);
    assert.notEqual(otra.token, plan.token);
    assert.equal((await registro.aplicar(otra, { token: plan.token })).motivo, "simulacion-caducada");
    assert.equal(GLOSAS_DE_ACCION["registro-rechazado"] != null && GLOSAS_DE_ACCION["marca-no-escrita"] != null, true);
  });
});

test("los hijos: importes SÓLO por STDIN; una marca que falla deja el valor SIN ✓ y se dice", async () => {
  await conHogar(1, async (dir) => {
    const plan = registro.simular(leer(dir), ALTA_PRESTAMO);
    const llamadas = [];
    const falso = async (args, opts) => {
      llamadas.push({ args, entrada: opts.entrada ?? null });
      if (args[0].endsWith("onboarding-mantenimiento.mjs")) return { codigo: 0, stdout: `${JSON.stringify({ version: 1, ok: true, escrito: true })}\n` };
      return { codigo: 1, stdout: "" };
    };
    const r = await aplicar(plan, { token: plan.token }, falso);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(llamadas.filter(({ args }) => args.includes("marcar")).length, 0, "los datos del préstamo no se sellan aparte (I5; el saldo restante desde el 0423)");
    assert.equal(llamadas[1].entrada, "96,000.00\n", "el saldo restante va por STDIN en el acto de su papel");
    assert.equal(llamadas[2].entrada, "3,500\n", "la mensualidad del contrato va por STDIN en su propio acto");
    // El único dato que todavía se sella aparte es el CAT (viaja con su supuesto): su marca que falla se dice.
    const cat = registro.simular(leer(dir), { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { cat: "70.5", "cat-supuesto": "anual sin IVA" },
      fuentes: { cat: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-01" } });
    assert.equal(cat.ok, true, JSON.stringify(cat));
    const rc = await aplicar(cat, { token: cat.token }, falso);
    assert.equal(rc.ok, false);
    assert.equal(rc.motivo, "marca-no-escrita");
    assert.equal(rc.escrito, true);
    assert.deepEqual(rc.marcas_no_escritas, [{ campo: "cat", motivo: "marcar-rechazo" }]);
    for (const { args } of llamadas) {
      const t = args.join(" ");
      for (const c of ["96,000", "96000", "3,500", "3500"]) assert.equal(t.includes(c), false, `un importe en el argv del hijo: ${c}`);
    }
    assert.equal(llamadas[0].entrada, "", "el titular no lleva importe");
    assert.ok(llamadas[0].args.includes("--store"), "el par --db/--store viaja junto");
  });
});

test("ver (recibo 0312): el conteo de cada ficha suma su total y el del registro, la plantilla vacía de cada cosa y las retiradas", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["retirar", "--entidad", "prestamo", "--etiqueta", "Nomina sint"]);
    const v = registro.ver(leer(dir));
    for (const ent of ["tarjeta", "prestamo", "cuenta"]) {
      for (const f of v.fichas[ent]) assert.equal(f.conteo.total, f.conteo.papel + f.conteo.palabra + f.conteo.sin_papel + f.conteo.falta, `${ent} ${f.etiqueta}`);
      assert.deepEqual(v.plantillas[ent].map((c) => c.valor), v.plantillas[ent].map(() => null), "la plantilla nace vacía");
      assert.ok(v.plantillas[ent].every((c) => typeof c.importe === "boolean"));
    }
    const suma = (k) => Object.values(v.fichas).flat().reduce((n, f) => n + f.conteo[k], 0);
    for (const k of ["papel", "palabra", "sin_papel"]) assert.equal(v.resumen[k], suma(k));
    assert.equal(v.resumen.falta, v.pide.n);
    const alfa = v.fichas.tarjeta.find((f) => f.etiqueta === "Alfa sint");
    assert.equal(alfa.conteo.papel, 1, "el saldo lo confirma su estado");
    assert.equal(alfa.campos.find((c) => c.bandera === "saldo").importe, true);
    assert.deepEqual(v.retiradas, { tarjeta: [], prestamo: ["Nomina sint"] });
    assert.equal(v.fichas.prestamo.some((f) => f.etiqueta === "Nomina sint"), false);
  });
});

test("simular (recibo 0312): el detalle antes→después en las unidades del libro, lo que PIERDE su ✓, y un valor sin forma en SU dato", async () => {
  await conHogar(1, async (dir) => {
    V(dir, ["marcar", "--entidad", "tarjeta", "--etiqueta", "Alfa sint", "--campo", "limite", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01"]);
    const p = registro.simular(leer(dir), { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { limite: "35,000" }, fuentes: { limite: "declarado" } });
    assert.equal(p.ok, true, JSON.stringify(p));
    assert.deepEqual(p.detalle, [{ bandera: "limite", campo: "limite", antes: 3000000, despues: 3500000 }]);
    assert.deepEqual(p.pierde, ["limite"], "el estado de cuenta lo confirmaba; de memoria lo pierde");
    assert.equal(p.pedido.etiqueta, "Alfa sint");
    const q = registro.simular(leer(dir), { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { saldo: "9,500" }, fuentes: { saldo: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-02" } });
    assert.deepEqual(q.pierde, [], "otro estado de cuenta no le quita nada");
    const r = registro.simular(leer(dir), { entidad: "tarjeta", modo: "editar", etiqueta: "Alfa sint", valores: { corte: "34" }, fuentes: { corte: "estado-de-cuenta" }, fechas: { "estado-de-cuenta": "2026-10-02" } });
    assert.equal(r.ok, false);
    assert.deepEqual(r.por_campo.corte, ["valor-invalido-para-corte"]);
    assert.match(glosaDeRegistro("valor-invalido-para-corte"), /no tiene la forma/);
    assert.equal(glosaDeRegistro("fuente-obligatoria"), GLOSAS_DE_REGISTRO["fuente-obligatoria"]);
    assert.equal(glosaDeRegistro("algo-nuevo"), "algo-nuevo", "una categoría sin glosa se dice tal cual, nunca un blanco");
  });
});
