// I6 (recibo 0401) — el MISMO resolvedor de I5 en la tarjeta y la cuenta, sobre hogares SINTÉTICOS:
//   · la CLI y la app producen el MISMO libro al contestar una diferencia (byte a byte);
//   · reingerir el mismo papel es idempotente; un papel viejo cargado tarde no pisa el reciente;
//   · una tarjeta y un préstamo homónimos son dos alcances: no se mezclan ni en el resolvedor, ni en
//     la lista única, ni en `drift`;
//   · `drift` es una VISTA del resultado (no escribe, no dice montos); `verificar marcar` y la cuenta
//     entran por la misma puerta.
// TODO ES SINTÉTICO: etiquetas, días y montos inventados; libro y store temporales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { exigirLibroDelArbol } from "./confinamiento.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { registro } from "./acciones/registro.mjs";
import { nodeOptionsConRelojFijo } from "../../tests/herramientas/reloj-fijo-opciones.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const MANT = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
const VERIF = join(RAIZ, "scripts", "verificar.mjs");
const HOY = "2026-11-19";
process.env.FC_RELOJ_FIJO = "2026-11-19T17:00:00Z";
process.env.NODE_OPTIONS = nodeOptionsConRelojFijo();
const env = { ...process.env, NODE_NO_WARNINGS: "1" };

const rutasDe = (dir) => ({ db: join(dir, "l.sqlite"), store: join(dir, "s.jsonl") });
const par = (dir, script) => (script === MANT ? ["--db", rutasDe(dir).db, "--store", rutasDe(dir).store] : ["--db", rutasDe(dir).db]);
const M = (dir, args, entrada = "") => execFileSync("node", [MANT, ...args, ...par(dir, MANT)], { cwd: RAIZ, encoding: "utf8", env, input: entrada, stdio: ["pipe", "pipe", "pipe"] });
/** Sin lanzar: código, salida y acuse (si hay `--json`). */
function correr(dir, script, args, entrada = "") {
  const r = spawnSync("node", [script, ...args, ...par(dir, script)], { cwd: RAIZ, encoding: "utf8", env, input: entrada });
  let acuse = null;
  try { acuse = JSON.parse(String(r.stdout).trim().split("\n").at(-1)); } catch { /* sin acuse */ }
  return { codigo: r.status, salida: `${r.stdout ?? ""}${r.stderr ?? ""}`, acuse };
}
function leer(dir, sql) {
  const ruta = rutasDe(dir).db;
  exigirLibroDelArbol(ruta);
  const db = new DatabaseSync(ruta, { readOnly: true });
  try { return db.prepare(sql).all().map((f) => ({ ...f })); } finally { db.close(); }
}
const tarjeta = (dir, etq = "Roble sint") => leer(dir, `SELECT saldo_centavos, tasa FROM tarjeta WHERE etiqueta = '${etq}'`)[0];
const marca = (dir, entidad, etq, campo) => leer(dir, `SELECT fuente, verificado_en, nota FROM verificacion WHERE entidad = '${entidad}' AND etiqueta = '${etq}' AND campo = '${campo}'`)[0] ?? null;
const sha = (ruta) => (existsSync(ruta) ? createHash("sha256").update(readFileSync(ruta)).digest("hex") : null);
const huellas = (dir) => ({ db: sha(rutasDe(dir).db), store: sha(rutasDe(dir).store) });
const pendientes = (dir) => registro.ver(registro.leer({ ...rutasDe(dir) }, { hoy: HOY })).pendientes.lista
  .map((p) => `${p.causa}|${p.objeto.entidad}|${p.alcance}`);

/**
 * Un hogar con una tarjeta cuya respuesta es tuya (declarado) y un estado que dice otro saldo. La
 * respuesta se da el 1 nov, ANTES del papel del 5 nov: desde D1 (recibo 0423) un papel de antes de tu
 * saldo de hoy ya no lo discute, así que el que lo contradice tiene que cubrirlo.
 */
function sembrar(dir) {
  M(dir, ["slot-set", "--slot", "participante[Uno].laboral", "--valor", "empleado"]);
  execFileSync("node", [MANT, "set-tarjeta", "--etiqueta", "Roble sint", "--titular", "Uno", "--institucion", "banco-sint", "--tasa", "48", "--corte", "5", "--pago", "25",
    "--saldo", "-", "--limite", "-", "--fuente", "declarado", ...par(dir, MANT)],
  { cwd: RAIZ, encoding: "utf8", env: { ...env, FC_RELOJ_FIJO: "2026-11-01T17:00:00Z" }, input: "saldo=9,000\nlimite=30,000\n", stdio: ["pipe", "pipe", "pipe"] });
}
const conHogar = async (n, fn) => {
  const dirs = Array.from({ length: n }, () => mkdtempSync(join(tmpdir(), "app-dato-tarjeta-")));
  try { for (const d of dirs) sembrar(d); await fn(...dirs); } finally { for (const d of dirs) rmSync(d, { recursive: true, force: true }); }
};
const app = (dir) => {
  const r = rutasDe(dir);
  const ctx = { rutas: { db: r.db, sesiones: r.store, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(RAIZ, "taxonomy.json") },
    raiz: dir, hoy: HOY, apagar() {} };
  return (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, cuerpo, consulta: {}, ctx });
};
const DESESC = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESC[m]);
function formDe(html, action, pred = () => true) {
  const f = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].map(([, a, dentro]) => ({
    action: a, ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
  })).find((x) => x.action === action && pred(x));
  assert.ok(f, `no hay formulario ${action}`);
  return f;
}
const PAPEL_NOV = ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-05", "--json"];

test("§I6-1 · un estado que contradice TU saldo abre la diferencia: sale ≠ 0 (el hueco no se cerró), el dato no cambia, sin ✓", async () => {
  await conHogar(1, async (dir) => {
    const r = correr(dir, MANT, PAPEL_NOV, "9,350.20\n");
    assert.equal(r.codigo, 1, r.salida);
    assert.deepEqual([r.acuse.escrito, r.acuse.errores, r.acuse.datos], [true, ["documento-discrepa"], [{ campo: "saldo", estado: "diferencia" }]]);
    assert.equal(tarjeta(dir).saldo_centavos, 900000, "tu respuesta no se pisa en silencio (D1 = a)");
    assert.equal(marca(dir, "tarjeta", "Roble sint", "saldo"), null);
    assert.ok(pendientes(dir).includes("diferencia-de-fuentes|tarjeta|saldo"), "la diferencia está en la lista única");
    const f = app(dir)("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "editar", etiqueta: "Roble sint" });
    assert.equal(f.codigo, 200, f.cuerpo);
    assert.match(f.cuerpo, /data-diferencia="saldo">[\s\S]*?Antes de usar este dato/);
    assert.match(f.cuerpo, /Estado de cuenta · 5 nov/);
  });
});

test("§I6-2 · CLI y app producen el MISMO resultado al usar el documento (libro y store byte a byte)", async () => {
  await conHogar(2, async (porApp, porCli) => {
    for (const d of [porApp, porCli]) correr(d, MANT, PAPEL_NOV, "9,350.20\n");
    const f = app(porApp)("POST", RUTAS.registroFicha, { entidad: "tarjeta", modo: "editar", etiqueta: "Roble sint" });
    const usar = formDe(f.cuerpo, RUTAS.registroDatoSimular, (x) => x.ocultos.acto === "usar-documento" && x.ocultos.bandera === "saldo");
    const antes = huellas(porApp);
    const s = app(porApp)("POST", RUTAS.registroDatoSimular, usar.ocultos);
    assert.equal(s.codigo, 200, s.cuerpo);
    assert.deepEqual(huellas(porApp), antes, "simular no escribe");
    const g = await app(porApp)("POST", RUTAS.registroDatoGuardar, formDe(s.cuerpo, RUTAS.registroDatoGuardar).ocultos);
    assert.equal(g.codigo, 200, g.cuerpo);

    M(porCli, ["resolver-dato", "--entidad", "tarjeta", "--etiqueta", "Roble sint", "--campo", "saldo", "--acto", "usar-documento", "--observacion", usar.ocultos.observacion]);
    for (const d of [porApp, porCli]) {
      assert.equal(tarjeta(d).saldo_centavos, 935020);
      assert.deepEqual(marca(d, "tarjeta", "Roble sint", "saldo"), { fuente: "estado-de-cuenta", verificado_en: "2026-11-05", nota: null });
    }
    assert.deepEqual(huellas(porApp), huellas(porCli));
  });
});

test("§I6-3 · reingerir el mismo papel es idempotente; un papel viejo cargado tarde NO pisa el reciente", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-05"], "9,000\n");
    assert.deepEqual(marca(dir, "tarjeta", "Roble sint", "saldo"), { fuente: "estado-de-cuenta", verificado_en: "2026-11-05", nota: null }, "confirma tu respuesta con el ✓ del papel");
    const libro = () => ({ t: tarjeta(dir), m: leer(dir, "SELECT * FROM verificacion ORDER BY rowid") });
    const antes = libro();
    const otra = correr(dir, MANT, PAPEL_NOV, "9,000\n");
    assert.equal(otra.codigo, 0, otra.salida);
    assert.deepEqual(otra.acuse.datos, [{ campo: "saldo", estado: "confirmada" }]);
    assert.deepEqual(libro(), antes, "el mismo papel otra vez no cambia ni el dato ni su ✓");

    const tarde = correr(dir, MANT, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-05", "--json"], "8,100\n");
    assert.equal(tarde.codigo, 0, tarde.salida);
    assert.deepEqual(tarde.acuse.datos, [{ campo: "saldo", estado: "confirmada" }], "octubre queda como historia (C09)");
    assert.deepEqual(libro(), antes, "el backfill no rejuvenece, no re-fecha y no pisa");
    assert.equal(leer(dir, "SELECT count(*) AS n FROM observacion_dato WHERE campo = 'saldo' AND efectivo_en = '2026-10-05'")[0].n, 1, "pero se conserva");
  });
});

test("§I6-4 · una tarjeta y un préstamo HOMÓNIMOS son dos alcances: ni el resolvedor, ni la lista, ni drift los mezclan", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["set-tarjeta", "--etiqueta", "Gemelo sint", "--titular", "Uno", "--institucion", "banco-gemelo", "--saldo", "-", "--tasa", "48", "--fuente", "declarado"], "1000\n");
    M(dir, ["set-prestamo", "--etiqueta", "Gemelo sint", "--titular", "Uno", "--monto", "-", "--tasa", "12", "--fuente", "contrato", "--fecha", "2026-03-01"], "20000\n");
    const t = correr(dir, MANT, ["set-tarjeta", "--etiqueta", "Gemelo sint", "--tasa", "50", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-05", "--json"]);
    assert.deepEqual(t.acuse.datos, [{ campo: "tasa", estado: "diferencia" }]);
    assert.equal(tarjeta(dir, "Gemelo sint").tasa, "48");
    assert.equal(leer(dir, "SELECT tasa FROM prestamo WHERE etiqueta = 'Gemelo sint'")[0].tasa, "12", "el préstamo homónimo no se toca");
    assert.deepEqual(marca(dir, "prestamo", "Gemelo sint", "tasa"), { fuente: "contrato", verificado_en: "2026-03-01", nota: null });
    // Contestar la del préstamo (que no está en diferencia) no toca la de la tarjeta.
    const p = correr(dir, MANT, ["resolver-dato", "--entidad", "prestamo", "--etiqueta", "Gemelo sint", "--campo", "tasa", "--acto", "usar-documento", "--observacion", "1"]);
    assert.notEqual(p.codigo, 0);
    assert.match(p.salida, /resolucion-caducada/);
    const lista = pendientes(dir);
    assert.ok(lista.includes("diferencia-de-fuentes|tarjeta|tasa"));
    assert.ok(!lista.includes("diferencia-de-fuentes|prestamo|tasa"));
    const d = correr(dir, MANT, ["drift", "--etiqueta", "Gemelo sint"]);
    assert.equal(d.codigo, 1, d.salida);
    assert.match(d.salida, /≠ tarjeta\/Gemelo sint\.tasa — el documento dice otra cosa/);
    assert.match(d.salida, /= prestamo\/Gemelo sint\.tasa — del documento/);
  });
});

test("§I6-5 · drift es una VISTA: no escribe, no dice montos, y se calla cuando la diferencia se contesta", async () => {
  await conHogar(1, async (dir) => {
    correr(dir, MANT, PAPEL_NOV, "9,350.20\n");
    const antes = huellas(dir);
    const d = correr(dir, MANT, ["drift"]);
    assert.equal(d.codigo, 1, d.salida);
    assert.deepEqual(huellas(dir), antes, "una vista no escribe");
    assert.match(d.salida, /≠ tarjeta\/Roble sint\.saldo — el documento dice otra cosa/);
    for (const monto of ["9000", "9,000", "900000", "9350", "935020"]) assert.ok(!d.salida.includes(monto), `drift dejó salir «${monto}»`);
    const viejo = correr(dir, MANT, ["drift", "--declarado", "1", "--observado", "2"]);
    assert.notEqual(viejo.codigo, 0);
    assert.match(viejo.salida, /drift-es-vista/, "comparar montos por argv se retiró: drift ya no es otro juez");
    const obs = leer(dir, "SELECT id FROM observacion_dato WHERE campo = 'saldo' AND efectivo_en = '2026-11-05'")[0].id;
    M(dir, ["resolver-dato", "--entidad", "tarjeta", "--etiqueta", "Roble sint", "--campo", "saldo", "--acto", "usar-documento", "--observacion", String(obs)]);
    const tras = correr(dir, MANT, ["drift", "--entidad", "tarjeta", "--campo", "saldo"]);
    assert.equal(tras.codigo, 0, tras.salida);
    assert.match(tras.salida, /= tarjeta\/Roble sint\.saldo — del documento/);
  });
});

test("§I6-6 · `verificar marcar` (Huecos · atestiguar) y la cuenta entran por la MISMA puerta: observación, no sello suelto", async () => {
  await conHogar(1, async (dir) => {
    M(dir, ["set-tarjeta", "--etiqueta", "Roble sint", "--saldo", "-", "--fuente", "estado-de-cuenta", "--fecha", "2026-11-05"], "9,000\n");
    // Atestiguar con un papel MÁS VIEJO que el vigente no re-fecha el ✓ (antes, un upsert ciego lo hacía).
    const v = execFileSync("node", [VERIF, "marcar", "--entidad", "tarjeta", "--etiqueta", "Roble sint", "--campo", "saldo", "--fuente", "estado-de-cuenta", "--fecha", "2026-10-01", ...par(dir, VERIF)], { cwd: RAIZ, encoding: "utf8", env });
    assert.match(v, /ATESTIGUADO/);
    assert.deepEqual(marca(dir, "tarjeta", "Roble sint", "saldo"), { fuente: "estado-de-cuenta", verificado_en: "2026-11-05", nota: null });
    const des = execFileSync("node", [VERIF, "desmarcar", "--entidad", "tarjeta", "--etiqueta", "Roble sint", "--campo", "saldo", ...par(dir, VERIF)], { cwd: RAIZ, encoding: "utf8", env });
    assert.match(des, /se resuelve entre fuentes — no se desmarca a mano/);
    assert.ok(marca(dir, "tarjeta", "Roble sint", "saldo"), "el ✓ es salida de la resolución: no se borra a mano");

    M(dir, ["set-cuenta", "--etiqueta", "Cheques sint", "--institucion", "banco-sint", "--saldo", "-", "--fuente", "portal"], "3,000\n");
    assert.deepEqual(marca(dir, "cuenta", "Cheques sint", "saldo"), { fuente: "portal", verificado_en: HOY, nota: null });
    assert.deepEqual(leer(dir, "SELECT canal, fuente, origen FROM observacion_dato WHERE entidad = 'cuenta'"), [{ canal: "documento", fuente: "portal", origen: "respuesta" }]);
    const f = app(dir)("POST", RUTAS.registroFicha, { entidad: "cuenta", modo: "editar", etiqueta: "Cheques sint" });
    assert.equal(f.codigo, 200, f.cuerpo);
    assert.match(f.cuerpo, /data-dato="documento"/, "la ficha de la cuenta dice el estado del dato");
  });
});
