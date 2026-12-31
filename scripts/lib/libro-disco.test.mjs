// Intent: the acts of the household kind «Libro compartido»: each simulates, then saves with one judge; a refusal writes
// nothing; a repeated or stale save changes nothing; nothing is deleted; the history keeps what each correction replaced.
// Invented household: three siblings and an observer in the household's list.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { chmodSync, mkdtempSync, renameSync, rmSync, readFileSync, statSync, existsSync, readdirSync, writeFileSync, mkdirSync, copyFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { openLedger, migrate, abrirLedgerLectura } from "./ledger.mjs";
import { guardarYMorir } from "../../tests/herramientas/guardado-matado.mjs";
import { aplicar, simular, leerLibro, iniciarLibro, contextoDelHogar } from "./libro-disco.mjs";
import { cerrarRecibosPendientes, leerAcotado } from "./recibos-hogar.mjs";
import { migrarHogar } from "./hogar-unidad.mjs";
import { saldos, pagosMinimos } from "./libro-cuentas.mjs";
import { crearPunto } from "./restauracion-disco.mjs";
import { restaurarParaVersion } from "./version-restaurar.mjs";
import { tomarCandados, raizDeCandados } from "./candado-escritura.mjs";
import { retainedPath } from "./volumen-estado.mjs";
import { esRetenido } from "./hogar-retenido.mjs";
import { excluida } from "./datos-hogar.mjs";

// The locks a killed child leaves behind live in this suite's own root and go with it; an inherited root is never touched.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "libro-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));

const MIGRACIONES = fileURLToPath(new URL("../../db/migrations", import.meta.url));
const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", rol: "capitan" }, { persona: "hermana", login: "beto@ejemplo.test", rol: "escritura" },
  { persona: "hermano", login: "carla@ejemplo.test", rol: "escritura" }, { persona: "vigia", login: "vigia@ejemplo.test", rol: "lectura" }];
/** The identity a link or an author is stored as: the id and the account that holds it. */
const ident = (persona, lista = LISTA) => { const m = lista.find((p) => p.persona === persona); return `${m.persona}:${m.login}`; };
const ADMIN = { persona: "titular", via: "mac" }, ADMIN_APP = { persona: "titular", via: "app" };
const HERMANA = { persona: "hermana", via: "app" }, HERMANO = { persona: "hermano", via: "app" }, VE = { persona: "vigia", via: "app" };
/** A whole one-page PDF: objects, a cross-reference table with the true offsets, a trailer and the end marker (read with poppler's pdfinfo once). */
const PDF = (() => {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>"];
  let salida = "%PDF-1.4\n";
  const posiciones = objetos.map((o, i) => { const en = salida.length; salida += `${i + 1} 0 obj\n${o}\nendobj\n`; return en; });
  const xref = salida.length;
  salida += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n${posiciones.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  salida += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(salida, "latin1");
})();

/** The household's list of people as the household keeps it, so every save reads it at the moment of use. */
function escribirLista(ctx, lista) {
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(lista.map((p) => ({ persona: p.persona, login: p.login, nombre: p.persona, rol: p.rol }))), { mode: 0o600 });
}

/** The kind file as a household of either kind has it, written directly so a test can put a household in any state. */
const fijarTipo = (dirConfig, tipo) => { mkdirSync(dirConfig, { recursive: true }); writeFileSync(join(dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo }) + "\n"); };

/** A household folder in the temp area with its migrated ledger, the kind set and the three siblings in the book. */
function libro({ gente = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "libro-"));
  const rutaLibro = join(dir, "data/base_datos/ledger.sqlite");
  const ctx = contextoDelHogar(dir);
  iniciarLibro(ctx, ADMIN);
  escribirLista(ctx, LISTA);
  let n = 0;
  const hacer = (actor, acto, c = ctx) => {
    const s = simular(c, actor, acto);
    return s.ok ? aplicar(c, actor, acto, s.token, `2026-12-01T10:00:${String(n++ % 60).padStart(2, "0")}.000Z`) : s;
  };
  if (gente) for (const [nombre, persona_hogar] of [["Ana", "titular"], ["Beto", "hermana"], ["Carla", "hermano"]]) assert.ok(hacer(ADMIN, { acto: "persona-anadir", nombre, persona_hogar: ident(persona_hogar) }).ok);
  const sql = (q, ...a) => { const d = new DatabaseSync(rutaLibro); try { return d.prepare(q).all(...a).map((r) => ({ ...r })); } finally { d.close(); } };
  const exec = (q) => { const d = new DatabaseSync(rutaLibro); try { d.exec(q); } finally { d.close(); } };
  return { dir, ctx, hacer, sql, exec, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}
/** Rewrites the household's list as someone with the household's own tools would, and returns the same context. */
const conLista = (l, lista) => { escribirLista(l.ctx, lista); return l.ctx; };
const conLibro = (f, opciones) => async (t) => { const l = libro(opciones); try { await f(l, t); } finally { l.limpiar(); } };
const gastoDe = (pagador, centavos, extra = {}) => ({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial", categoria: "gasto.vivienda", centavos, pagador_id: pagador, prueba: "dicho", reparto: [1, 2, 3], ...extra });
const saldosDe = (l) => [...saldos(leerLibro(l.ctx, ADMIN)).values()];

test("the 4,200 example through the acts: four purchases among three give +1,000, -200 and -800, and the settle-up leaves everyone at zero", conLibro(async (l) => {
  for (const [quien, actor, c] of [[1, ADMIN, 240000], [2, HERMANA, 120000], [3, HERMANO, 30000], [3, HERMANO, 30000]]) assert.ok(l.hacer(actor, gastoDe(quien, c)).ok);
  assert.deepEqual(saldosDe(l), [100000n, -20000n, -80000n]);
  assert.equal(l.sql("SELECT * FROM lc_gasto_parte").length, 12);
  const estado = leerLibro(l.ctx, ADMIN);
  const pasos = pagosMinimos(saldos(estado));
  assert.deepEqual(pasos, [{ de: 3, a: 1, centavos: 80000n }, { de: 2, a: 1, centavos: 20000n }]);
  for (const { de, a, centavos } of pasos) assert.ok(l.hacer(de === 2 ? HERMANA : HERMANO, { acto: "pago-anotar", de_id: de, a_id: a, centavos: Number(centavos), fecha: "2026-12-05" }).ok);
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n]);
}));

test("a restore point brings back the book's rows; a confirmation seen before the restore never applies to the history that followed", conLibro(async (l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 240000)).ok);
  const punto = await crearPunto({ raizDatos: l.ctx.dirDatos, ahora: new Date("2026-12-01T12:00:00Z") });
  const enElPunto = JSON.stringify(["lc_libro", "lc_persona", "lc_gasto", "lc_gasto_parte", "lc_historial"].map((t) => l.sql(`SELECT * FROM ${t} ORDER BY 1, 2`)));
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000)).ok, "history that the restore will drop");
  const visto = { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" };
  const simulado = simular(l.ctx, HERMANA, visto);
  assert.ok(simulado.ok);
  const idAntes = l.sql("SELECT id FROM lc_libro")[0].id;
  restaurarParaVersion(l.ctx.dirDatos, punto.id);
  assert.equal(JSON.stringify(["lc_libro", "lc_persona", "lc_gasto", "lc_gasto_parte", "lc_historial"].map((t) => l.sql(`SELECT * FROM ${t} ORDER BY 1, 2`))), enElPunto, "the rows and the history are the point's, content included");
  assert.equal(l.sql("SELECT id FROM lc_libro")[0].id, idAntes, "a restore keeps the book's id");
  assert.ok(l.hacer(ADMIN, gastoDe(1, 2000)).ok, "another history takes the place of the dropped one, with the same last number");
  assert.deepEqual(aplicar(l.ctx, HERMANA, visto, simulado.token), { ok: false, motivo: "simulacion-caducada" });
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_pago")[0].n, 0);
}));

test("only someone the household's list holds reads the book, and the list is read at that moment", conLibro((l) => {
  assert.ok(leerLibro(l.ctx, VE).personas.length, "a reader reads");
  assert.throws(() => leerLibro(l.ctx, { persona: "otra", via: "app" }), { motivo: "sin-acceso" });
  assert.throws(() => leerLibro(l.ctx, undefined), { motivo: "sin-acceso" });
  escribirLista(l.ctx, LISTA.filter((p) => p.persona !== "vigia"));
  assert.throws(() => leerLibro(l.ctx, VE), { motivo: "sin-acceso" }, "a revoked reader is out at once");
  escribirLista(l.ctx, []);
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "sin-acceso" }, "an empty list admits nobody");
}));

test("a save waits for no one: while the list of people is being changed it refuses, and the ledger is untouched", conLibro((l) => {
  const acto = gastoDe(1, 1000), s = simular(l.ctx, HERMANA, acto);
  const candado = tomarCandados([retainedPath(join(l.ctx.dirHogar, "personas.json"))], { quien: "titular", dispositivo: "mac" });
  try { assert.throws(() => aplicar(l.ctx, HERMANA, acto, s.token), { codigo: "escritura-en-curso" }); } finally { candado.liberar(); }
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 0);
  assert.ok(aplicar(l.ctx, HERMANA, acto, s.token).ok);
}));

test("the history names the person and the channel the transport verified", conLibro((l) => {
  assert.ok(l.hacer(HERMANA, gastoDe(2, 1000)).ok);
  assert.deepEqual(JSON.parse(l.sql("SELECT detalle FROM lc_historial").at(-1).detalle).origen, { persona: "hermana", via: "app" });
}));

test("INSERT OR REPLACE never swaps a person, an expense, a payment, a template or the book's identity", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000)).ok);
  assert.ok(l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 100, fecha: "2026-12-02" }).ok);
  assert.ok(l.hacer(ADMIN, { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 100, cadencia: "mensual" }).ok);
  const antes = ["lc_persona", "lc_gasto", "lc_pago", "lc_plantilla", "lc_libro"].map((t) => JSON.stringify(l.sql(`SELECT * FROM ${t}`)));
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_persona (id, nombre) VALUES (1, 'otra')"), /no se reemplaza/);
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_persona (nombre, persona_hogar) VALUES ('otra', '" + ident("hermana") + "')"), /no se reemplaza/, "nor through the link");
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_gasto (id, fecha, concepto, centavos, categoria, pagador_id, prueba, autor, creado_en) VALUES (1, '2026-12-01', 'x', 1, 'c', 1, 'dicho', 'x', 'x')"), /no se reemplaza/);
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_pago (id, de_id, a_id, centavos, fecha, autor, creado_en) VALUES (1, 1, 2, 1, '2026-12-01', 'x', 'x')"), /no se reemplaza/);
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_plantilla (id, concepto, centavos, cadencia, categoria, autor, creado_en) VALUES (1, 'x', 1, 'mensual', 'c', 'x', 'x')"), /no se reemplaza/);
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_libro (unica, id) VALUES (1, '" + "f".repeat(32) + "')"), /no se reemplaza/);
  assert.deepEqual(["lc_persona", "lc_gasto", "lc_pago", "lc_plantilla", "lc_libro"].map((t) => JSON.stringify(l.sql(`SELECT * FROM ${t}`))), antes, "the original rows are still there");
}));

test("a payment that settles a retired person may not be corrected into a new debt for them, and an unchanged amount is neutral", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1200, { reparto: [1, 3] })).ok);
  assert.ok(l.hacer(HERMANO, { acto: "pago-anotar", de_id: 3, a_id: 1, centavos: 600, fecha: "2026-12-02" }).ok);
  assert.ok(l.hacer(ADMIN, { acto: "persona-retirar", id: 3 }).ok);
  assert.deepEqual(l.hacer(ADMIN, { acto: "pago-corregir", id: 1, centavos: 100, fecha: "2026-12-03" }), { ok: false, motivo: "personas-invalidas" });
  assert.ok(l.hacer(ADMIN, { acto: "pago-corregir", id: 1, centavos: 600, fecha: "2026-12-03" }).ok);
}));

test("a refused act writes no row and no history; a saved act writes one history row with its revision", conLibro((l) => {
  const antes = l.sql("SELECT * FROM lc_historial").length;
  const s = simular(l.ctx, VE, gastoDe(3, 1000));
  assert.deepEqual(s, { ok: false, motivo: "rol-sin-permiso" });
  assert.deepEqual(aplicar(l.ctx, VE, gastoDe(3, 1000), "0".repeat(64)), { ok: false, motivo: "rol-sin-permiso" });
  assert.equal(l.sql("SELECT * FROM lc_gasto").length, 0);
  assert.equal(l.sql("SELECT * FROM lc_historial").length, antes);
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000)).ok);
  assert.deepEqual(l.sql("SELECT * FROM lc_historial").at(-1), { id: antes + 1, en: "2026-12-01T10:00:03.000Z", autor: "p:1", acto: "gasto-anotar", objeto: "gasto", objeto_id: 1, detalle: '{"centavos":1000,"origen":{"persona":"titular","via":"mac"}}' });
}));

test("saving the same simulation twice saves it once; a simulation older than another save is refused", conLibro((l) => {
  const acto = gastoDe(1, 1000);
  const s = simular(l.ctx, ADMIN, acto);
  assert.ok(aplicar(l.ctx, ADMIN, acto, s.token).ok);
  assert.deepEqual(aplicar(l.ctx, ADMIN, acto, s.token), { ok: false, motivo: "simulacion-caducada" });
  assert.equal(l.sql("SELECT * FROM lc_gasto").length, 1, "a second Guardar does not duplicate the expense");
  const a = { ...gastoDe(1, 2000), acto: "gasto-corregir", id: 1 }, b = { ...gastoDe(1, 3000), acto: "gasto-corregir", id: 1 };
  const sa = simular(l.ctx, ADMIN, a), sb = simular(l.ctx, ADMIN, b);
  assert.ok(aplicar(l.ctx, ADMIN, a, sa.token).ok);
  assert.deepEqual(aplicar(l.ctx, ADMIN, b, sb.token), { ok: false, motivo: "simulacion-caducada" });
  assert.equal(l.sql("SELECT centavos FROM lc_gasto")[0].centavos, 2000, "the second correction did not overwrite the first");
  const otro = simular(l.ctx, ADMIN, { acto: "gasto-dudar", id: 1 });
  assert.deepEqual(aplicar(l.ctx, HERMANA, { acto: "gasto-dudar", id: 1 }, otro.token), { ok: false, motivo: "simulacion-caducada" }, "a token is the one person's");
}));

test("simulating writes nothing", conLibro((l) => {
  l.hacer(ADMIN, gastoDe(1, 1000));
  const antes = JSON.stringify(l.sql("SELECT * FROM lc_gasto")) + JSON.stringify(l.sql("SELECT * FROM lc_historial"));
  assert.ok(simular(l.ctx, HERMANA, { acto: "gasto-dudar", id: 1 }).ok);
  assert.equal(JSON.stringify(l.sql("SELECT * FROM lc_gasto")) + JSON.stringify(l.sql("SELECT * FROM lc_historial")), antes);
}));

test("a doubt takes the expense out of the balances and its author's clarification puts it back", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  assert.ok(l.hacer(HERMANO, { acto: "gasto-dudar", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n]);
  assert.deepEqual(l.hacer(HERMANO, { acto: "gasto-aclarar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.ok(l.hacer(HERMANA, { acto: "gasto-aclarar", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [-1000n, 2000n, -1000n]);
}));

test("a payment: only the receiver answers; «Ya me pagó» is born confirmed and counts once", conLibro((l) => {
  const pago = { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" };
  assert.deepEqual(l.hacer(HERMANO, pago), { ok: false, motivo: "solo-quien-paga" });
  assert.ok(l.hacer(HERMANA, pago).ok);
  assert.deepEqual(l.hacer(HERMANO, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
  assert.deepEqual(l.hacer(HERMANA, { acto: "pago-confirmar", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
  assert.deepEqual(saldosDe(l), [-500n, 500n, 0n], "a dicho payment already counts");
  assert.ok(l.hacer(ADMIN, { acto: "pago-no-lo-ve", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n], "no lo ve stops counting");
  const recibido = { acto: "pago-recibido", de_id: 3, a_id: 2, centavos: 700, fecha: "2026-12-02" };
  assert.deepEqual(l.hacer(HERMANO, recibido), { ok: false, motivo: "solo-quien-recibe" });
  assert.ok(l.hacer(HERMANA, recibido).ok);
  assert.equal(l.sql("SELECT estado FROM lc_pago WHERE id = 2")[0].estado, "confirmado");
  assert.deepEqual(saldosDe(l), [0n, -700n, 700n], "counted once, not twice");
}));

test("the administrator confirms, and only confirms, for a receiver with no link; the history says so", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Dora" }).ok);
  assert.ok(l.hacer(ADMIN, { acto: "pago-anotar", de_id: 1, a_id: 4, centavos: 100, fecha: "2026-12-02" }).ok);
  assert.deepEqual(l.hacer(ADMIN, { acto: "pago-no-lo-ve", id: 1 }), { ok: false, motivo: "solo-quien-recibe" });
  assert.ok(l.hacer(ADMIN, { acto: "pago-confirmar", id: 1 }).ok);
  assert.equal(JSON.parse(l.sql("SELECT detalle FROM lc_historial").at(-1).detalle).por, "administra");
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 3, centavos: 500, fecha: "2026-12-02" });
  assert.deepEqual(l.hacer(ADMIN, { acto: "pago-confirmar", id: 2 }), { ok: false, motivo: "solo-quien-recibe" }, "never for a receiver linked to someone else");
}));

test("withdrawing is for the author or the administrator; no row is ever deleted", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" });
  l.hacer(HERMANA, { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 9000, cadencia: "mensual", reparto: [1, 2] });
  assert.deepEqual(l.hacer(HERMANO, { acto: "gasto-retirar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.ok(l.hacer(ADMIN, { acto: "gasto-retirar", id: 1 }).ok);
  assert.deepEqual(l.hacer(ADMIN, { acto: "gasto-retirar", id: 1 }), { ok: false, motivo: "estado-no-permite" });
  assert.equal(l.sql("SELECT estado FROM lc_gasto")[0].estado, "retirado");
  for (const t of ["lc_gasto", "lc_pago", "lc_persona", "lc_plantilla"]) assert.throws(() => l.exec(`DELETE FROM ${t}`), /no se borra/, t);
}));

test("the history cannot be changed, deleted or replaced by SQL", conLibro((l) => {
  const antes = JSON.stringify(l.sql("SELECT * FROM lc_historial"));
  assert.throws(() => l.exec("UPDATE lc_historial SET autor = 'x'"), /solo se anade/);
  assert.throws(() => l.exec("DELETE FROM lc_historial"), /solo se anade/);
  assert.throws(() => l.exec("INSERT OR REPLACE INTO lc_historial (id, en, autor, acto, objeto, objeto_id, detalle) VALUES (1, 'x', 'x', 'x', 'gasto', 1, '{}')"), /solo se anade/);
  assert.equal(JSON.stringify(l.sql("SELECT * FROM lc_historial")), antes);
}));

test("correcting only the concept keeps the frozen weights and the history keeps the version it replaced", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  assert.ok(l.hacer(ADMIN, { acto: "persona-cambiar", id: 3, peso: 2 }).ok);
  const nueva = { ...gastoDe(2, 3000, { concepto: "Predial 2026" }), acto: "gasto-corregir", id: 1 };
  delete nueva.reparto;
  assert.ok(l.hacer(HERMANA, nueva).ok);
  assert.deepEqual(l.sql("SELECT peso FROM lc_gasto_parte ORDER BY persona_id").map((p) => p.peso), [1, 1, 1], "a name change moves nobody's debt");
  assert.ok(l.hacer(HERMANA, { ...nueva, reparto: [1, 2, 3] }).ok);
  assert.deepEqual(l.sql("SELECT peso FROM lc_gasto_parte ORDER BY persona_id").map((p) => p.peso), [1, 1, 1], "the same people keep their weights");
  assert.ok(l.hacer(HERMANA, { ...nueva, reparto: [1, 3] }).ok);
  assert.deepEqual(l.sql("SELECT persona_id, peso FROM lc_gasto_parte ORDER BY persona_id"), [{ persona_id: 1, peso: 1 }, { persona_id: 3, peso: 2 }], "another split freezes the weights of the day");
  const d = JSON.parse(l.sql("SELECT detalle FROM lc_historial WHERE acto = 'gasto-corregir' ORDER BY id").at(-1).detalle);
  assert.equal(d.antes.concepto, "Predial 2026");
  assert.deepEqual(d.antes.partes, [{ persona_id: 1, peso: 1 }, { persona_id: 2, peso: 1 }, { persona_id: 3, peso: 1 }]);
  assert.deepEqual(d.despues.partes, [{ persona_id: 1, peso: 1 }, { persona_id: 3, peso: 2 }]);
}));

test("a correction of a payment and of a person keep their before and after", conLibro((l) => {
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" });
  assert.ok(l.hacer(HERMANA, { acto: "pago-corregir", id: 1, centavos: 600, fecha: "2026-12-03" }).ok);
  assert.deepEqual(JSON.parse(l.sql("SELECT detalle FROM lc_historial").at(-1).detalle), { antes: { centavos: 500, fecha: "2026-12-02", estado: "dicho" }, despues: { centavos: 600, fecha: "2026-12-03", estado: "dicho" }, origen: { persona: "hermana", via: "app" } });
  assert.ok(l.hacer(ADMIN, { acto: "persona-cambiar", id: 2, peso: 3 }).ok);
  assert.deepEqual(JSON.parse(l.sql("SELECT detalle FROM lc_historial").at(-1).detalle), { antes: { peso: 1 }, despues: { peso: 3 }, origen: { persona: "titular", via: "mac" } });
}));

test("a split left out goes among everyone in the book; an empty one is refused", conLibro((l) => {
  const sinReparto = gastoDe(1, 900); delete sinReparto.reparto;
  assert.ok(l.hacer(ADMIN, sinReparto).ok);
  assert.equal(l.sql("SELECT * FROM lc_gasto_parte").length, 3);
  assert.deepEqual(l.hacer(ADMIN, gastoDe(1, 900, { reparto: [] })), { ok: false, motivo: "reparto-invalido" });
  const plantilla = { acto: "plantilla-crear", concepto: "Luz", categoria: "gasto.servicios", centavos: 9000, cadencia: "mensual" };
  assert.ok(l.hacer(HERMANA, plantilla).ok);
  assert.equal(l.sql("SELECT * FROM lc_plantilla_parte").length, 3);
}));

test("people: the administrator from the Mac only, at most 12, a link used once even after retiring, no retiring with a balance", conLibro((l) => {
  assert.deepEqual(l.hacer(HERMANA, { acto: "persona-anadir", nombre: "Eva" }), { ok: false, motivo: "solo-administra" });
  assert.deepEqual(l.hacer(ADMIN_APP, { acto: "persona-anadir", nombre: "Eva" }), { ok: false, motivo: "solo-desde-la-mac" });
  assert.deepEqual(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Eva", persona_hogar: ident("hermana") }), { ok: false, motivo: "vinculo-repetido" });
  assert.deepEqual(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Eva", persona_hogar: "fantasma" }), { ok: false, motivo: "vinculo-fuera-de-la-lista" });
  for (let i = 4; i <= 12; i++) assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: `P${i}` }).ok);
  assert.deepEqual(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "P13" }), { ok: false, motivo: "demasiadas-personas" });
  assert.throws(() => l.exec("INSERT INTO lc_persona (nombre) VALUES ('P13')"), /mas de 12/);
  l.hacer(HERMANA, gastoDe(2, 3000));
  assert.deepEqual(l.hacer(ADMIN, { acto: "persona-retirar", id: 2 }), { ok: false, motivo: "saldo-pendiente" });
  assert.ok(l.hacer(ADMIN, { acto: "persona-retirar", id: 12 }).ok);
  assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "P13" }).ok, "a retired person frees a place");
  assert.throws(() => l.exec("UPDATE lc_persona SET retirada_en = NULL WHERE id = 12"), /mas de 12/, "a retired person cannot come back past the cap once the place is taken");
  assert.throws(() => l.exec("UPDATE lc_persona SET persona_hogar = '"+ident("hermana")+"' WHERE id = 3"), /no se reemplaza/, "a link is used once");
}));

test("a person retired with no balance frees their link, and the history keeps who it was", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, { acto: "persona-retirar", id: 3 }).ok);
  assert.equal(l.sql("SELECT persona_hogar FROM lc_persona WHERE id = 3")[0].persona_hogar, null);
  assert.equal(JSON.parse(l.sql("SELECT detalle FROM lc_historial").at(-1).detalle).antes.persona_hogar, ident("hermano"));
  assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Carla otra vez", persona_hogar: ident("hermano") }).ok);
}));

test("who may act is read from the household's list at the moment of saving", conLibro((l) => {
  assert.deepEqual(simular(l.ctx, { persona: "desconocida", via: "app" }, gastoDe(1, 1000)), { ok: false, motivo: "sin-acceso" });
  const acto = gastoDe(1, 1000), s = simular(l.ctx, HERMANA, acto);
  const sinHermana = conLista(l, LISTA.filter((p) => p.persona !== "hermana"));
  assert.deepEqual(aplicar(sinHermana, HERMANA, acto, s.token), { ok: false, motivo: "sin-acceso" });
  const aLectura = conLista(l, LISTA.map((p) => (p.persona === "hermana" ? { ...p, rol: "lectura" } : p)));
  assert.deepEqual(aplicar(aLectura, HERMANA, acto, s.token), { ok: false, motivo: "rol-sin-permiso" });
  assert.equal(l.sql("SELECT * FROM lc_gasto").length, 0);
}));

test("SQL itself refuses fractional amounts and weights", conLibro((l) => {
  assert.throws(() => l.exec("INSERT INTO lc_pago (de_id, a_id, centavos, fecha, autor, creado_en) VALUES (1, 2, 1.5, '2026-12-01', 'x', 'x')"), /CHECK/);
  assert.throws(() => l.exec("INSERT INTO lc_persona (nombre, peso) VALUES ('Z', 1.5)"), /CHECK/);
}));

test("a household of the other kind refuses every act", conLibro((l) => {
  fijarTipo(l.ctx.dirConfig, "finanzas");
  assert.deepEqual(simular(l.ctx, ADMIN, gastoDe(1, 1000)), { ok: false, motivo: "hogar-sin-libro" });
}));

test("the kind: no file is finances; a damaged or unknown file stops instead of passing for finances; starting a book writes the file whole", conLibro((l) => {
  const vacio = l.ctx.dirConfig;
  rmSync(join(vacio, "tipo-hogar.json"));
  {
    const c = l.ctx;
    assert.throws(() => leerLibro(c, ADMIN), { motivo: "hogar-sin-libro" });
    writeFileSync(join(vacio, "tipo-hogar.json"), '{"tipo":"libro-comp');
    assert.throws(() => leerLibro(c, ADMIN), { motivo: "tipo-de-hogar-ilegible" });
    assert.deepEqual(aplicar(c, ADMIN, gastoDe(1, 1000), "0".repeat(64)), { ok: false, motivo: "tipo-de-hogar-ilegible" });
    writeFileSync(join(vacio, "tipo-hogar.json"), '{"tipo":"otro"}');
    assert.throws(() => leerLibro(c, ADMIN), { motivo: "tipo-de-hogar-ilegible" });
    const nuevo = mkdtempSync(join(tmpdir(), "libro-nuevo-"));
    try {
      const n = contextoDelHogar(nuevo);
      iniciarLibro(n, ADMIN);
      assert.deepEqual(readdirSync(n.dirConfig), ["tipo-hogar.json"], "no temporary file is left");
      assert.equal(statSync(join(n.dirConfig, "tipo-hogar.json")).mode & 0o777, 0o600);
      assert.deepEqual(JSON.parse(readFileSync(join(n.dirConfig, "tipo-hogar.json"), "utf8")), { tipo: "libro-compartido" });
      assert.throws(() => iniciarLibro(n, ADMIN), { motivo: "hogar-ya-existe" }, "a started book is not started again");
    } finally { rmSync(nuevo, { recursive: true, force: true }); }
  }
}));

test("a receipt travels with its expense: kept by its hash, only when the act is saved, never overwritten", conLibro((l) => {
  const dirRecibos = join(l.ctx.dirDatos, "libro/recibos");
  const refused = l.hacer(VE, gastoDe(1, 1000, { recibo_bytes: PDF }));
  assert.equal(refused.motivo, "rol-sin-permiso");
  assert.equal(existsSync(dirRecibos), false, "a refused expense leaves no receipt behind");
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: PDF })).ok);
  const g = l.sql("SELECT prueba, recibo_ruta, recibo_sha256 FROM lc_gasto")[0];
  assert.equal(g.prueba, "con-recibo");
  assert.equal(g.recibo_ruta, `libro/recibos/${g.recibo_sha256}.pdf`);
  assert.deepEqual(readFileSync(join(l.ctx.dirDatos, g.recibo_ruta)), PDF);
  assert.equal(statSync(join(l.ctx.dirDatos, g.recibo_ruta)).mode & 0o777, 0o600);
  // Read-only: any attempt to write the stored file again would fail, so the second save proves it was left alone.
  chmodSync(join(l.ctx.dirDatos, g.recibo_ruta), 0o400);
  assert.ok(l.hacer(HERMANA, gastoDe(2, 2000, { recibo_bytes: PDF })).ok, "the same receipt serves a second expense");
  assert.equal(statSync(join(l.ctx.dirDatos, g.recibo_ruta)).mode & 0o777, 0o400);
  assert.deepEqual(readFileSync(join(l.ctx.dirDatos, g.recibo_ruta)), PDF);
  assert.deepEqual(readdirSync(dirRecibos), [`${g.recibo_sha256}.pdf`]);
  assert.equal(esRetenido(`data/${g.recibo_ruta}`), false, "the receipt moves with the household, into its volume and export");
  assert.ok(l.hacer(ADMIN, { ...gastoDe(1, 1100, { prueba: "con-recibo" }), acto: "gasto-corregir", id: 1 }).ok, "a correction keeps the receipt it had");
  assert.equal(l.sql("SELECT recibo_sha256 FROM lc_gasto WHERE id = 1")[0].recibo_sha256, g.recibo_sha256);
}));

test("what counts as a receipt: whole files read from their bytes; no typed path, no bank mark, no missing file", conLibro((l) => {
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: Buffer.from("%PDF-1.4 cut off") })).motivo, "recibo-invalido");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: Buffer.from("not a receipt at all") })).motivo, "recibo-invalido");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) })).motivo, "recibo-invalido");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { prueba: "visto-en-banco" })).motivo, "prueba-reservada");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { prueba: "con-recibo" })).motivo, "recibo-invalido", "«con recibo» without a file");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { recibo: { sha256: "a".repeat(64), ext: "exe" } })).motivo, "recibo-invalido");
  assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { prueba: "con-recibo", recibo: { sha256: "a".repeat(64), ext: "pdf" } })).motivo, "recibo-invalido", "names a file that is not in the volume");
  assert.equal(l.sql("SELECT * FROM lc_gasto").length, 0);
  assert.equal(existsSync(join(l.ctx.dirDatos, "libro/recibos")) && readdirSync(join(l.ctx.dirDatos, "libro/recibos")).length, false);
  assert.throws(() => l.exec("INSERT INTO lc_gasto (fecha, concepto, centavos, categoria, pagador_id, prueba, recibo_ruta, recibo_sha256, autor, creado_en) VALUES ('2026-12-01','x',1,'c',1,'con-recibo','../fuera.pdf','" + "a".repeat(64) + "','x','x')"), /CHECK/, "SQL ties the path to the hash");
}));

test("a ledger copied as a restore point carries the book's rows", conLibro((l) => {
  l.hacer(ADMIN, gastoDe(1, 1000));
  const copia = join(l.dir, "punto.sqlite");
  const d = new DatabaseSync(l.ctx.rutaLibro); d.exec("PRAGMA wal_checkpoint(TRUNCATE)"); d.close();
  copyFileSync(l.ctx.rutaLibro, copia);
  const c = new DatabaseSync(copia, { readOnly: true });
  try { assert.deepEqual([c.prepare("SELECT count(*) n FROM lc_gasto").get().n, c.prepare("SELECT count(*) n FROM lc_historial").get().n], [1, 4]); } finally { c.close(); }
}));

test("anyone who writes may doubt a payment; it stops counting until its author or the administrator clarifies it", conLibro((l) => {
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" });
  assert.deepEqual(saldosDe(l), [-500n, 500n, 0n]);
  assert.deepEqual(l.hacer(VE, { acto: "pago-dudar", id: 1 }), { ok: false, motivo: "rol-sin-permiso" });
  assert.ok(l.hacer(HERMANO, { acto: "pago-dudar", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n], "a doubt is not the receiver's «no lo veo», and it does not count");
  assert.deepEqual(l.hacer(HERMANO, { acto: "pago-aclarar", id: 1 }), { ok: false, motivo: "solo-autor-o-administra" });
  assert.deepEqual(l.hacer(HERMANA, { acto: "pago-corregir", id: 1, centavos: 600, fecha: "2026-12-02" }), { ok: false, motivo: "estado-no-permite" });
  assert.ok(l.hacer(HERMANA, { acto: "pago-aclarar", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [-500n, 500n, 0n]);
  assert.equal(l.sql("SELECT estado FROM lc_pago")[0].estado, "dicho");
}));

test("someone taken out of the book can be paid off but never charged anew", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  l.hacer(HERMANO, { acto: "pago-anotar", de_id: 3, a_id: 2, centavos: 1000, fecha: "2026-12-02" });
  l.hacer(HERMANA, { acto: "pago-recibido", de_id: 1, a_id: 2, centavos: 1000, fecha: "2026-12-02" });
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n]);
  assert.ok(l.hacer(ADMIN, { acto: "persona-retirar", id: 3 }).ok);
  // Their payment is clarified away after the fact: the debt comes back to someone who is no longer in the book.
  assert.ok(l.hacer(HERMANO, { acto: "pago-dudar", id: 1 }).ok);
  assert.deepEqual(saldosDe(l), [0n, 1000n, -1000n]);
  const paga = (centavos) => ({ acto: "pago-anotar", de_id: 3, a_id: 2, centavos, fecha: "2026-12-03" });
  assert.deepEqual(l.hacer(ADMIN, paga(1001)), { ok: false, motivo: "personas-invalidas" }, "no more than they owe");
  assert.deepEqual(l.hacer(ADMIN, { acto: "pago-anotar", de_id: 2, a_id: 3, centavos: 100, fecha: "2026-12-03" }), { ok: false, motivo: "personas-invalidas" }, "never a payment that deepens the debt");
  assert.ok(l.hacer(ADMIN, paga(1000)).ok);
  assert.deepEqual(saldosDe(l), [0n, 0n, 0n]);
  assert.deepEqual(l.hacer(ADMIN, gastoDe(3, 100)), { ok: false, motivo: "pagador-invalido" }, "an expense still needs people in the book");
}));

test("an id handed to another account inherits no authorship and no link; linking the new account to the same person gives it back", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 500, fecha: "2026-12-02" });
  assert.equal(l.sql("SELECT autor FROM lc_gasto")[0].autor, "p:2", "authorship rests on the person of the book, not on the account");
  const otraCuenta = conLista(l, LISTA.map((p) => (p.persona === "hermana" ? { ...p, login: "intruso@ejemplo.test" } : p)));
  assert.deepEqual(l.hacer(HERMANA, { acto: "gasto-retirar", id: 1 }, otraCuenta), { ok: false, motivo: "solo-autor-o-administra" }, "not the author any more");
  assert.deepEqual(l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 3, centavos: 100, fecha: "2026-12-03" }, otraCuenta), { ok: false, motivo: "solo-quien-paga" }, "not the payer any more");
  assert.deepEqual(l.hacer(HERMANA, { acto: "pago-recibido", de_id: 1, a_id: 2, centavos: 100, fecha: "2026-12-03" }, otraCuenta), { ok: false, motivo: "solo-quien-recibe" }, "not the receiver any more");
  assert.ok(l.hacer(ADMIN, { acto: "persona-cambiar", id: 2, persona_hogar: "hermana:intruso@ejemplo.test" }, otraCuenta).ok, "the administrator links the new account again");
  assert.ok(l.hacer(HERMANA, { acto: "gasto-aclarar", id: 1 }).ok === false, "an expense that is not in doubt is not clarified");
  assert.ok(l.hacer(HERMANA, { acto: "gasto-retirar", id: 1 }).ok, "the person is the author again, with the new account");
}));

/** A real, whole PNG of one pixel, built chunk by chunk with its checksums. */
function png({ cortar = 0, estropear = false } = {}) {
  const trozo = (tipo, datos) => {
    const t = Buffer.concat([Buffer.from(tipo, "latin1"), datos]), c = Buffer.alloc(4);
    c.writeUInt32BE((crc32(t) ^ (estropear && tipo === "IDAT" ? 1 : 0)) >>> 0);
    const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length);
    return Buffer.concat([largo, t, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(1, 0); ihdr.writeUInt32BE(1, 4); ihdr[8] = 8; ihdr[9] = 0;
  const todo = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), trozo("IHDR", ihdr), trozo("IDAT", deflateSync(Buffer.from([0, 255]))), trozo("IEND", Buffer.alloc(0))]);
  return todo.subarray(0, todo.length - cortar);
}
/**
 * A baseline 8×8 grey JPEG assembled segment by segment: quantization table, frame header, two one-code Huffman tables, a scan
 * of one flat block and the end marker. Without `conFin` the end marker is missing, as in a cut file.
 */
const jpg = (conFin = true) => Buffer.concat([
  Buffer.from("ffd8", "hex"), Buffer.from("ffdb0043", "hex"), Buffer.alloc(1, 0), Buffer.alloc(64, 1),
  Buffer.from("ffc0000b08000800080101110" + "0", "hex"),
  Buffer.from("ffc40014" + "00" + "01" + "00".repeat(15) + "00", "hex"), Buffer.from("ffc40014" + "10" + "01" + "00".repeat(15) + "00", "hex"),
  Buffer.from("ffda0008010100003f00", "hex"), Buffer.from("3f", "hex"), Buffer.from(conFin ? "ffd9" : "0000", "hex")]);
const sha = (b) => createHash("sha256").update(b).digest("hex");

test("a whole PNG and a whole JPEG are kept; a cut, a patched or an oversized file is refused before anything is written", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: png() })).ok);
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: jpg() })).ok);
  assert.deepEqual(readdirSync(join(l.ctx.dirDatos, "libro/recibos")).sort(), [`${sha(jpg())}.jpg`, `${sha(png())}.png`].sort());
  for (const mal of [png({ cortar: 5 }), png({ estropear: true }), jpg(false), Buffer.alloc(10 * 1024 * 1024 + 1, 1)]) {
    assert.equal(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: mal })).motivo, "recibo-invalido");
  }
  assert.equal(l.sql("SELECT * FROM lc_gasto").length, 2);
}));

test("the file kept is the one the approved write names: a person, a payment or a template act publishes no receipt", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Dora", recibo_bytes: PDF }).ok);
  assert.ok(l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 1, centavos: 100, fecha: "2026-12-02", recibo_bytes: PDF }).ok);
  assert.equal(existsSync(join(l.ctx.dirDatos, "libro")), false);
}));

test("a correction that keeps its receipt checks that the file is still there and is the one named", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: PDF })).ok);
  const ruta = join(l.ctx.dirDatos, l.sql("SELECT recibo_ruta FROM lc_gasto")[0].recibo_ruta);
  const corregir = { ...gastoDe(1, 1100, { prueba: "con-recibo" }), acto: "gasto-corregir", id: 1 };
  chmodSync(ruta, 0o600); writeFileSync(ruta, "swapped"); 
  assert.equal(l.hacer(ADMIN, corregir).motivo, "recibo-invalido", "another file under that name");
  rmSync(ruta);
  assert.equal(l.hacer(ADMIN, corregir).motivo, "recibo-invalido", "no file");
  assert.equal(l.sql("SELECT centavos FROM lc_gasto")[0].centavos, 1000);
}));

test("a refused save leaves the ledger as it was: a household of finances and a book never started are not touched", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-sin-iniciar-"));
  try {
    mkdirSync(join(dir, "config")); mkdirSync(join(dir, "data/base_datos"), { recursive: true });
    const rutaLibro = join(dir, "data/base_datos/ledger.sqlite");
    const ctx = contextoDelHogar(dir);
    escribirLista(ctx, LISTA);
    fijarTipo(ctx.dirConfig, "libro-compartido");
    assert.deepEqual(simular(ctx, ADMIN, gastoDe(1, 100)), { ok: false, motivo: "ledger-ausente" });
    assert.deepEqual(aplicar(ctx, ADMIN, gastoDe(1, 100), "0".repeat(64)), { ok: false, motivo: "ledger-ausente" });
    assert.equal(existsSync(rutaLibro), false, "a refused save does not create the ledger");
    const db = openLedger(rutaLibro); migrate(db, MIGRACIONES); db.close();
    assert.deepEqual(aplicar(ctx, ADMIN, gastoDe(1, 100), "0".repeat(64)), { ok: false, motivo: "libro-sin-iniciar" }, "migrated but never started");
    { const d = new DatabaseSync(rutaLibro); d.exec("INSERT INTO lc_libro (unica, id) VALUES (1, 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb')"); d.close(); }
    fijarTipo(ctx.dirConfig, "finanzas");
    const antes = sha(readFileSync(rutaLibro));
    assert.deepEqual(aplicar(ctx, ADMIN, gastoDe(1, 100), "0".repeat(64)), { ok: false, motivo: "hogar-sin-libro" });
    assert.equal(sha(readFileSync(rutaLibro)), antes, "a household of finances is not touched by a refused save");
    fijarTipo(ctx.dirConfig, "libro-compartido");
    { const d = new DatabaseSync(rutaLibro); d.exec("DROP TABLE lc_libro"); d.close(); }
    const sinTablas = sha(readFileSync(rutaLibro));
    assert.deepEqual(aplicar(ctx, ADMIN, gastoDe(1, 100), "0".repeat(64)), { ok: false, motivo: "libro-sin-iniciar" }, "a book whose tables are missing is not migrated by a save");
    assert.equal(sha(readFileSync(rutaLibro)), sinTablas);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a confirmation belongs to one book: the same act and revision in another household's book does not save", () => {
  const a = libro(), b = libro();
  try {
    const acto = gastoDe(1, 1000), s = simular(a.ctx, ADMIN, acto);
    assert.deepEqual(aplicar(b.ctx, ADMIN, acto, s.token), { ok: false, motivo: "simulacion-caducada" });
    assert.ok(aplicar(a.ctx, ADMIN, acto, s.token).ok);
  } finally { a.limpiar(); b.limpiar(); }
});

test("clarifying a doubted payment gives it back its earlier state, so a confirmed payment stays uncorrectable", conLibro((l) => {
  l.hacer(HERMANA, { acto: "pago-anotar", de_id: 2, a_id: 3, centavos: 500, fecha: "2026-12-02" });
  assert.ok(l.hacer(HERMANO, { acto: "pago-confirmar", id: 1 }).ok);
  assert.ok(l.hacer(HERMANA, { acto: "pago-dudar", id: 1 }).ok);
  assert.ok(l.hacer(HERMANA, { acto: "pago-aclarar", id: 1 }).ok);
  assert.equal(l.sql("SELECT estado FROM lc_pago")[0].estado, "confirmado");
  assert.deepEqual(l.hacer(HERMANA, { acto: "pago-corregir", id: 1, centavos: 900, fecha: "2026-12-02" }), { ok: false, motivo: "estado-no-permite" });
  assert.equal(l.sql("SELECT estado_antes_duda FROM lc_pago")[0].estado_antes_duda, null);
}));

test("correcting a settlement of someone taken out of the book may not push their balance past zero", conLibro((l) => {
  l.hacer(HERMANA, gastoDe(2, 3000));
  assert.ok(l.hacer(ADMIN, { acto: "pago-anotar", de_id: 3, a_id: 2, centavos: 1000, fecha: "2026-12-02" }).ok);
  assert.ok(l.hacer(ADMIN, { acto: "persona-retirar", id: 3 }).ok);
  const corregir = (centavos) => ({ acto: "pago-corregir", id: 1, centavos, fecha: "2026-12-02" });
  assert.deepEqual(l.hacer(ADMIN, corregir(1500)), { ok: false, motivo: "personas-invalidas" }, "more than they owed");
  assert.ok(l.hacer(ADMIN, corregir(1000)).ok);
}));

test("malformed input is a refusal, never an exception; there is no business ceiling on weights or amounts", conLibro((l) => {
  assert.deepEqual(l.hacer(ADMIN, gastoDe(1, 1000, { fecha: "2026-13-45" })), { ok: false, motivo: "campos-invalidos" });
  assert.deepEqual(l.hacer(ADMIN, { acto: 7 }), { ok: false, motivo: "acto-desconocido" });
  assert.deepEqual(l.hacer(ADMIN, null), { ok: false, motivo: "acto-desconocido" });
  assert.ok(l.hacer(ADMIN, { acto: "persona-cambiar", id: 1, peso: 5000 }).ok);
  assert.ok(l.hacer(ADMIN, gastoDe(1, 100_000_000_000_00)).ok);
  assert.deepEqual(l.hacer(ADMIN, gastoDe(1, Number.MAX_SAFE_INTEGER + 1)), { ok: false, motivo: "monto-invalido" });
}));

test("a receipt is read only from a plain file: a link, a folder or a pipe is refused, and so is a file past the cap", conLibro((l) => {
  const real = join(l.dir, "real.pdf"); writeFileSync(real, PDF);
  assert.deepEqual(leerAcotado(real), PDF);
  symlinkSync(real, join(l.dir, "enlace.pdf"));
  assert.throws(() => leerAcotado(join(l.dir, "enlace.pdf")), { motivo: "recibo-invalido" });
  assert.throws(() => leerAcotado(l.dir), { motivo: "recibo-invalido" });
  execFileSync("mkfifo", [join(l.dir, "tuberia")]);
  assert.throws(() => leerAcotado(join(l.dir, "tuberia")), { motivo: "recibo-invalido" });
  assert.throws(() => leerAcotado(real, PDF.length - 1), { motivo: "recibo-invalido" });
}));

test("a receipt folder that is a link to somewhere else keeps the receipt out of there and the save refused", conLibro((l) => {
  const fuera = join(l.dir, "fuera"); mkdirSync(fuera);
  mkdirSync(join(l.ctx.dirDatos, "libro"), { mode: 0o700 });
  symlinkSync(fuera, join(l.ctx.dirDatos, "libro/recibos"));
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  assert.deepEqual(simular(l.ctx, ADMIN, acto), { ok: false, motivo: "hogar-fuera-de-raiz" });
  assert.throws(() => aplicar(l.ctx, ADMIN, acto, "0".repeat(64)), { motivo: "hogar-fuera-de-raiz" });
  assert.deepEqual(readdirSync(fuera), []);
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 0);
}));

test("a kind file that is a link is not read: the household's common check refuses every operation, so a link to a good file is no kind at all", conLibro((l) => {
  const real = join(l.dir, "tipo-real.json");
  writeFileSync(real, JSON.stringify({ tipo: "finanzas" }) + "\n");
  rmSync(join(l.ctx.dirConfig, "tipo-hogar.json"));
  symlinkSync(real, join(l.ctx.dirConfig, "tipo-hogar.json"));
  assert.deepEqual(simular(l.ctx, ADMIN, { acto: "persona-anadir", nombre: "Dani" }), { ok: false, motivo: "hogar-fuera-de-raiz" });
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "hogar-fuera-de-raiz" });
}));

test("a start judges every destination before it creates a folder: a config folder outside the tree and the temp area is refused with nothing made", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-"));
  // Inside the code tree but not in the temp area, which is the only root while tests run.
  const fuera = join(dirname(fileURLToPath(import.meta.url)), "..", "..", `config-fuera-${process.pid}`);
  const ctx = { ...contextoDelHogar(dir), dirConfig: fuera };
  try {
    assert.throws(() => iniciarLibro(ctx, ADMIN), (e) => e.motivo !== undefined || /confin|arbol|árbol|fuera/i.test(e.message));
    assert.equal(existsSync(fuera), false, "no folder was created outside");
    assert.equal(existsSync(join(dir, "data")), false, "no folder was created for the ledger either");
  } finally { rmSync(fuera, { recursive: true, force: true }); rmSync(dir, { recursive: true, force: true }); }
});

test("a start leaves a ledger only when it is whole: what an earlier cut-off start left beside it is cleared and the start finishes", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-"));
  const ctx = contextoDelHogar(dir);
  try {
    mkdirSync(join(dir, "data/base_datos"), { recursive: true });
    writeFileSync(join(dirname(ctx.rutaLibro), ".parcial-iniciando.sqlite"), "a half-built ledger");
    iniciarLibro(ctx, ADMIN);
    assert.equal(existsSync(join(dirname(ctx.rutaLibro), ".parcial-iniciando.sqlite")), false);
    const d = new DatabaseSync(ctx.rutaLibro);
    try { assert.equal(d.prepare("SELECT count(*) AS n FROM lc_libro").get().n, 1); } finally { d.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("UPDATE OR REPLACE never displaces another row: not through a link another person holds, not through a changed id", conLibro((l) => {
  const antes = JSON.stringify([l.sql("SELECT * FROM lc_persona ORDER BY id"), l.sql("SELECT id FROM lc_pago")]);
  assert.throws(() => l.exec("UPDATE OR REPLACE lc_persona SET persona_hogar = (SELECT persona_hogar FROM lc_persona WHERE id = 1) WHERE id = 2"), /no se reemplaza/);
  assert.throws(() => l.exec("UPDATE OR REPLACE lc_persona SET id = 1 WHERE id = 2"), /no se reemplaza/);
  assert.ok(l.hacer(ADMIN, gastoDe(1, 3000)).ok);
  assert.ok(l.hacer(ADMIN, gastoDe(1, 4000)).ok);
  assert.throws(() => l.exec("UPDATE OR REPLACE lc_gasto SET id = 1 WHERE id = 2"), /no se reemplaza/);
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 2);
  assert.equal(JSON.stringify([l.sql("SELECT * FROM lc_persona ORDER BY id"), l.sql("SELECT id FROM lc_pago")]), antes);
}));

test("the household's own write log says who wrote, from which device and by which path, and each household keeps its own", () => {
  const casa = () => { const dir = mkdtempSync(join(tmpdir(), "libro-")); return { dir, ctx: contextoDelHogar(dir) }; };
  const a = casa(), b = casa();
  const filas = (c) => readFileSync(join(c.ctx.dirDatos, "invocaciones-escritura.log"), "utf8").trim().split("\n").map((x) => JSON.parse(x));
  try {
    iniciarLibro(a.ctx, ADMIN);
    iniciarLibro(b.ctx, ADMIN);
    escribirLista(a.ctx, LISTA);
    const acto = { acto: "persona-anadir", nombre: "Ana", persona_hogar: ident("titular") };
    assert.ok(aplicar(a.ctx, ADMIN, acto, simular(a.ctx, ADMIN, acto).token).ok);
    const gasto = gastoDe(1, 3000, { reparto: [1] });
    assert.ok(aplicar(a.ctx, ADMIN_APP, gasto, simular(a.ctx, ADMIN_APP, gasto).token).ok);
    const [inicio, , guardado] = filas(a);
    assert.deepEqual([inicio.acto, inicio.quien, inicio.dispositivo, inicio.via, inicio.escrito], ["libro-compartido-iniciar", "titular", "mac", "terminal", true]);
    assert.deepEqual([guardado.acto, guardado.quien, guardado.dispositivo, guardado.via, guardado.escrito], ["libro-compartido", "titular", "app", "app-local", true]);
    assert.equal(filas(b).length, 1, "the other household's log holds only its own start");
  } finally { rmSync(a.dir, { recursive: true, force: true }); rmSync(b.dir, { recursive: true, force: true }); }
});

test("in a household that is a unit the book lives in its generation and the write note lands only in the installation's retained entry", () => {
  const raiz = mkdtempSync(join(tmpdir(), "libro-"));
  try {
    mkdirSync(join(raiz, "data"), { recursive: true }); mkdirSync(join(raiz, "config"), { recursive: true });
    migrarHogar(raiz);
    const ctx = contextoDelHogar(raiz);
    const gen = dirname(ctx.dirDatos);
    assert.ok(gen.startsWith(join(raiz, "hogares")), "a real generation is active");
    iniciarLibro(ctx, ADMIN);
    assert.ok(ctx.rutaLibro.startsWith(gen + sep) && existsSync(ctx.rutaLibro), "the book is in the generation");
    const fila = JSON.parse(readFileSync(join(raiz, "data", "invocaciones-escritura.log"), "utf8").trim());
    assert.equal(fila.acto, "libro-compartido-iniciar");
    assert.equal(existsSync(join(ctx.dirDatos, "invocaciones-escritura.log")), false, "nothing beside the book");
    assert.equal(readdirSync(raiz).includes("invocaciones-escritura.log"), false);
  } finally { rmSync(raiz, { recursive: true, force: true }); }
});

test("a kind file that declares finances is never replaced: the start is refused with a started book and without any ledger, and nothing changes", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 5000)).ok);
  const archivo = join(l.ctx.dirConfig, "tipo-hogar.json");
  fijarTipo(l.ctx.dirConfig, "finanzas");
  const instantanea = () => [readFileSync(archivo, "utf8"), JSON.stringify([l.sql("SELECT * FROM lc_libro"), l.sql("SELECT * FROM lc_gasto"), l.sql("SELECT * FROM lc_historial")])];
  const antes = instantanea();
  assert.throws(() => iniciarLibro(l.ctx, ADMIN), { motivo: "hogar-ya-existe" });
  assert.deepEqual(instantanea(), antes);

  rmSync(l.ctx.rutaLibro);
  assert.throws(() => iniciarLibro(l.ctx, ADMIN), { motivo: "hogar-ya-existe" });
  assert.equal(existsSync(l.ctx.rutaLibro), false, "no book is created under a declaration of finances");
  assert.equal(readFileSync(archivo, "utf8"), antes[0]);
}));

test("starting again a book that is already started, with its kind file lost, keeps its identity, rows and receipt and only writes the kind", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 123457, { recibo_bytes: PDF })).ok);
  const antes = JSON.stringify([l.sql("SELECT * FROM lc_libro"), l.sql("SELECT * FROM lc_persona"), l.sql("SELECT * FROM lc_gasto"), l.sql("SELECT * FROM lc_historial")]);
  const recibos = readdirSync(join(l.ctx.dirDatos, "libro/recibos"));
  rmSync(join(l.ctx.dirConfig, "tipo-hogar.json"));
  iniciarLibro(l.ctx, ADMIN);
  assert.equal(JSON.stringify([l.sql("SELECT * FROM lc_libro"), l.sql("SELECT * FROM lc_persona"), l.sql("SELECT * FROM lc_gasto"), l.sql("SELECT * FROM lc_historial")]), antes);
  assert.deepEqual(readdirSync(join(l.ctx.dirDatos, "libro/recibos")), recibos);
  assert.deepEqual(saldosDe(l), [82304n, -41152n, -41152n]);
  assert.equal(JSON.parse(readFileSync(join(l.ctx.dirConfig, "tipo-hogar.json"), "utf8")).tipo, "libro-compartido");
}));

test("a start or a save killed while it held its locks leaves nothing that refuses the retry", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-"));
  const ctx = contextoDelHogar(dir);
  const modulo = new URL("./escritura-real.mjs", import.meta.url).href;
  const matado = () => spawnSync(process.execPath, ["--input-type=module", "-e",
    `import { conEscritura } from ${JSON.stringify(modulo)}; conEscritura([${JSON.stringify(ctx.rutaLibro)}, ${JSON.stringify(join(ctx.dirConfig, "tipo-hogar.json"))}], { db: ${JSON.stringify(ctx.rutaLibro)}, quien: "titular:mac", via: "terminal", acto: "libro-compartido-iniciar", registro: ${JSON.stringify(join(dir, "r.log"))} }, () => process.kill(process.pid, "SIGKILL"));`],
    { encoding: "utf8", env: { ...process.env, FC_CANDADOS_RAIZ: raizDeCandados() } });
  try {
    mkdirSync(join(dir, "data/base_datos"), { recursive: true });
    const k = matado();
    assert.equal(k.signal, "SIGKILL", k.stderr);
    iniciarLibro(ctx, ADMIN);
    assert.equal(JSON.parse(readFileSync(join(ctx.dirConfig, "tipo-hogar.json"), "utf8")).tipo, "libro-compartido");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a volume that cannot take a sqlite write refuses with its reason and releases the locks, so the next save is not held", conLibro((l) => {
  const carpeta = dirname(l.ctx.rutaLibro);
  chmodSync(carpeta, 0o500);
  try {
    const acto = { acto: "persona-anadir", nombre: "Dani" };
    const s = simular(l.ctx, ADMIN, acto);
    let r;
    try { r = aplicar(l.ctx, ADMIN, acto, s.token); } catch (e) { r = { ok: false, motivo: e?.code ?? e?.motivo }; }
    assert.deepEqual(r, { ok: false, motivo: "volumen-no-apto" });
  } finally { chmodSync(carpeta, 0o700); }
  assert.ok(l.hacer(ADMIN, { acto: "persona-anadir", nombre: "Dani" }).ok, "the locks of the refused save were released");
}));

test("a receipt is kept byte for byte, and a save that fails while publishing it commits nothing and leaves no new file", conLibro((l) => {
  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: PDF })).ok);
  const carpeta = join(l.ctx.dirDatos, "libro/recibos");
  const [nombre] = readdirSync(carpeta);
  assert.deepEqual(readFileSync(join(carpeta, nombre)), PDF);
  const otro = Buffer.concat([PDF.subarray(0, PDF.length - 6), Buffer.from(" \n%%EOF\n")]);
  const filas = l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n;
  chmodSync(carpeta, 0o500);
  try {
    const acto = gastoDe(2, 2000, { recibo_bytes: otro });
    const s = simular(l.ctx, ADMIN, acto);
    assert.throws(() => aplicar(l.ctx, ADMIN, acto, s.token));
  } finally { chmodSync(carpeta, 0o700); }
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, filas);
  assert.deepEqual(readdirSync(carpeta), [nombre]);
}));

test("the household export's exclusion rule leaves out `.parcial-*` names, SQLite sidecars and the write log, and keeps a stored receipt", () => {
  for (const ruta of ["data/base_datos/.parcial-iniciando.sqlite", "data/base_datos/.parcial-iniciando.sqlite-wal", "data/libro/recibos/.parcial-0a1b", "config/.parcial-0a1b", "data/invocaciones-escritura.log"]) assert.equal(excluida(ruta), true, ruta);
  assert.equal(excluida("data/libro/recibos/" + "a".repeat(64) + ".pdf"), false, "a kept receipt does travel");
});

// Every operation opens the household through one context and checks all its destinations first: the book must not be
// another household's, and no file the book reads or writes may sit behind a link.
test("every operation refuses a book that is a link to another household's ledger, and a list folder that is a link, before reading or writing", conLibro((l) => {
  const otro = libro({ gente: false });
  try {
    const acto = gastoDe(1, 1000);
    const real = l.ctx.rutaLibro, guardado = `${real}.mio`;
    renameSync(real, guardado);
    symlinkSync(otro.ctx.rutaLibro, real);
    const antesOtro = otro.sql("SELECT count(*) AS n FROM lc_historial")[0].n;
    assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "hogar-fuera-de-raiz" });
    assert.deepEqual(simular(l.ctx, ADMIN, acto), { ok: false, motivo: "hogar-fuera-de-raiz" });
    assert.throws(() => aplicar(l.ctx, ADMIN, acto, "0".repeat(64)), { motivo: "hogar-fuera-de-raiz" });
    assert.throws(() => iniciarLibro(l.ctx, ADMIN), { motivo: "hogar-fuera-de-raiz" });
    assert.equal(otro.sql("SELECT count(*) AS n FROM lc_historial")[0].n, antesOtro, "the other household's book is untouched");
    rmSync(real); renameSync(guardado, real);

    const lista = l.ctx.dirHogar, aparte = join(l.dir, "lista-aparte");
    renameSync(lista, aparte);
    symlinkSync(aparte, lista);
    assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "hogar-fuera-de-raiz" });
    assert.deepEqual(simular(l.ctx, ADMIN, acto), { ok: false, motivo: "hogar-fuera-de-raiz" });
    assert.throws(() => aplicar(l.ctx, ADMIN, acto, "0".repeat(64)), { motivo: "hogar-fuera-de-raiz" });
  } finally { otro.limpiar(); }
}));

test("a context with no household root, or one that is not the root's own, is refused by every operation", conLibro((l) => {
  const sinRaiz = { ...l.ctx, raiz: undefined };
  assert.throws(() => leerLibro(sinRaiz, ADMIN), { motivo: "hogar-fuera-de-raiz" });
  assert.throws(() => iniciarLibro(sinRaiz, ADMIN), { motivo: "hogar-fuera-de-raiz" });
  assert.deepEqual(simular(sinRaiz, ADMIN, gastoDe(1, 1000)), { ok: false, motivo: "hogar-fuera-de-raiz" });
  assert.throws(() => aplicar(sinRaiz, ADMIN, gastoDe(1, 1000), "0".repeat(64)), { motivo: "hogar-fuera-de-raiz" });
  const otraRaiz = mkdtempSync(join(tmpdir(), "libro-raiz-"));
  try {
    assert.throws(() => leerLibro({ ...l.ctx, raiz: otraRaiz }, ADMIN), { motivo: "hogar-fuera-de-raiz" });
    const independiente = { ...l.ctx, dirDatos: join(l.dir, "otro-datos") };
    assert.throws(() => leerLibro(independiente, ADMIN), { motivo: "hogar-fuera-de-raiz" }, "paths inside the root that are not the root's own");
  } finally { rmSync(otraRaiz, { recursive: true, force: true }); }
}));

// Each destination alone is a link while the others stay valid, a dangling link included: every operation names it.
test("each destination alone behind a link, dangling or not, is refused by every operation: the write log, the list, the receipts, the kind and the ledger", conLibro((l) => {
  const acto = gastoDe(1, 1000);
  mkdirSync(join(l.ctx.dirDatos, "libro/recibos"), { recursive: true });
  const destinos = {
    "write log": join(l.ctx.dirDatos, "invocaciones-escritura.log"),
    "list": join(l.ctx.dirHogar, "personas.json"),
    "receipts": join(l.ctx.dirDatos, "libro/recibos"),
    "kind": join(l.ctx.dirConfig, "tipo-hogar.json"),
    "ledger": l.ctx.rutaLibro,
  };
  for (const [nombre, ruta] of Object.entries(destinos)) {
    for (const colgante of [false, true]) {
      const guardado = `${ruta}.guardado`;
      renameSync(ruta, guardado);
      symlinkSync(colgante ? join(l.dir, "no-existe") : guardado, ruta);
      try {
        const donde = `${nombre}${colgante ? " (dangling)" : ""}`;
        // The household's common check names a dangling kind file before the household's own walk does; either way nothing runs.
        const roto = colgante && (nombre === "kind" || nombre === "ledger");
        const rechazo = roto ? /enlace-roto/ : { motivo: "hogar-fuera-de-raiz" };
        assert.throws(() => leerLibro(l.ctx, ADMIN), rechazo, donde);
        if (roto) assert.throws(() => simular(l.ctx, ADMIN, acto), rechazo, donde);
        else assert.deepEqual(simular(l.ctx, ADMIN, acto), { ok: false, motivo: "hogar-fuera-de-raiz" }, donde);
        assert.throws(() => aplicar(l.ctx, ADMIN, acto, "0".repeat(64)), rechazo, donde);
        assert.throws(() => iniciarLibro(l.ctx, ADMIN), rechazo, donde);
      } finally { rmSync(ruta); renameSync(guardado, ruta); }
    }
  }
  assert.ok(l.hacer(ADMIN, acto).ok, "with every link gone the household works again");
}));

/** The receipt as a save stages it: hidden from the household's export until the expense that names it is committed. */
const parcialDe = (l, g) => join(l.ctx.dirDatos, "libro/recibos", `.parcial-${g.recibo_sha256}.pdf`);
const filasHistorial = (l) => l.sql("SELECT count(*) AS n FROM lc_historial")[0].n;

test("a rolled-back save leaves neither a named nor a staged receipt", conLibro((l) => {
  const dirRecibos = join(l.ctx.dirDatos, "libro/recibos");
  l.exec("CREATE TRIGGER sin_historial BEFORE INSERT ON lc_historial BEGIN SELECT RAISE(ABORT, 'induced'); END");
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  const s = simular(l.ctx, ADMIN, acto);
  assert.ok(s.ok);
  assert.throws(() => aplicar(l.ctx, ADMIN, acto, s.token), /induced/);
  assert.deepEqual(readdirSync(dirRecibos), []);
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 0);
}));

/** A save that really dies between its commit and the receipt's name: its child process is killed by SIGKILL at the rename and leaves its locks. */
function guardadoCortado(l) {
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  const s = simular(l.ctx, ADMIN, acto);
  assert.ok(s.ok);
  const antes = filasHistorial(l);
  const k = guardarYMorir(l.dir, ADMIN, acto, s.token);
  assert.equal(k.signal, "SIGKILL", k.stderr);
  const g = l.sql("SELECT recibo_ruta, recibo_sha256 FROM lc_gasto")[0];
  const final = join(l.ctx.dirDatos, g.recibo_ruta);
  assert.equal(existsSync(final), false, "the commit is there and the name is not");
  assert.ok(existsSync(parcialDe(l, g)));
  return { g, final, filas: antes + 1 };
}
const notas = (l) => readFileSync(join(l.ctx.dirDatos, "invocaciones-escritura.log"), "utf8").trim().split("\n").map((x) => JSON.parse(x));

test("a save killed between its commit and its receipt's name is closed by the first read, simulation or save (a save with an older confirmation is refused after the recovery), and the recovery is the household's, written once", async () => {
  for (const via of ["leer", "simular", "aplicar"]) {
    const l = libro();
    try {
      // The confirmation a person holds from before the cut: it is the first thing the save after the cut meets.
      const dora = { acto: "persona-anadir", nombre: "Dora" }, previa = simular(l.ctx, ADMIN, dora);
      const { g, final, filas } = guardadoCortado(l);
      if (via === "leer") leerLibro(l.ctx, ADMIN);
      if (via === "simular") assert.ok(simular(l.ctx, ADMIN, dora).ok);
      if (via === "aplicar") assert.deepEqual(aplicar(l.ctx, ADMIN, dora, previa.token), { ok: false, motivo: "simulacion-caducada" }, "the cut save moved the history, so the old confirmation is stale");
      assert.deepEqual(readFileSync(final), PDF, via);
      assert.equal(existsSync(parcialDe(l, g)), false, via);
      assert.equal(filasHistorial(l), filas, `${via}: neither the recovery nor the stale refusal adds a history row`);
      const rec = notas(l).filter((f) => f.acto === "libro-compartido-recuperar");
      assert.equal(rec.length, 1, `${via}: one note`);
      assert.deepEqual([rec[0].quien, rec[0].dispositivo, rec[0].via, rec[0].escrito], ["hogar", "hogar", "hogar", true], `${via}: the household's own effect, not the person's`);
    } finally { l.limpiar(); }
  }
});

test("a staged receipt with no expense is removed, one whose copy is already final is removed as a duplicate, and one that cannot be proven is kept and refuses the act", conLibro((l) => {
  const dirRecibos = join(l.ctx.dirDatos, "libro/recibos");
  mkdirSync(dirRecibos, { recursive: true });
  const huerfano = Buffer.concat([PDF, Buffer.from("\n")]);
  const shaHuerfano = createHash("sha256").update(huerfano).digest("hex");
  writeFileSync(join(dirRecibos, `.parcial-${shaHuerfano}.pdf`), huerfano);
  leerLibro(l.ctx, ADMIN);
  assert.deepEqual(readdirSync(dirRecibos), [], "a proven orphan goes");

  assert.ok(l.hacer(ADMIN, gastoDe(1, 1000, { recibo_bytes: PDF })).ok);
  const g = l.sql("SELECT recibo_ruta, recibo_sha256 FROM lc_gasto")[0];
  const final = join(l.ctx.dirDatos, g.recibo_ruta);
  writeFileSync(parcialDe(l, g), PDF);
  leerLibro(l.ctx, ADMIN);
  assert.deepEqual(readdirSync(dirRecibos), [`${g.recibo_sha256}.pdf`], "a proven duplicate goes and the final stays");

  // The only copy: expense committed, final gone, staged file damaged. It is never deleted and nothing else may be saved.
  renameSync(final, parcialDe(l, g));
  writeFileSync(parcialDe(l, g), PDF.subarray(0, 20));
  const antes = [filasHistorial(l), readFileSync(parcialDe(l, g))];
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "recibos-por-verificar" });
  assert.deepEqual(simular(l.ctx, ADMIN, gastoDe(1, 500)), { ok: false, motivo: "recibos-por-verificar" });
  assert.deepEqual(aplicar(l.ctx, ADMIN, gastoDe(1, 500), "0".repeat(64)), { ok: false, motivo: "recibos-por-verificar" });
  assert.deepEqual([filasHistorial(l), readFileSync(parcialDe(l, g))], antes, "nothing changed and the staged file is kept");

  // A final with other bytes under the same name is kept too, and so is the staged one.
  writeFileSync(parcialDe(l, g), PDF); writeFileSync(final, Buffer.concat([PDF, Buffer.from(" ")]));
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "recibos-por-verificar" });
  assert.ok(existsSync(parcialDe(l, g)) && existsSync(final));
}));

test("a ledger that cannot be read at the moment of recovery keeps every staged receipt and says it could not verify", conLibro((l) => {
  const { g } = guardadoCortado(l);
  assert.throws(() => cerrarRecibosPendientes({ base: l.dir, dirDatos: l.ctx.dirDatos, dirConfig: l.ctx.dirConfig, abrir: () => { throw new Error("sin libro"); } }), { motivo: "recibos-por-verificar" });
  assert.ok(existsSync(parcialDe(l, g)), "a read error never counts as proof of an orphan");
}));

test("a household of finances is never recovered: a staged file in its receipts folder stays untouched", () => {
  const dir = mkdtempSync(join(tmpdir(), "libro-"));
  try {
    const ctx = contextoDelHogar(dir);
    mkdirSync(dirname(ctx.rutaLibro), { recursive: true });
    const db = openLedger(ctx.rutaLibro); migrate(db, MIGRACIONES); db.close();
    fijarTipo(ctx.dirConfig, "finanzas");
    const dirRecibos = join(ctx.dirDatos, "libro/recibos");
    mkdirSync(dirRecibos, { recursive: true });
    const parcial = join(dirRecibos, `.parcial-${createHash("sha256").update(PDF).digest("hex")}.pdf`);
    writeFileSync(parcial, PDF);
    assert.equal(cerrarRecibosPendientes({ base: dir, dirDatos: ctx.dirDatos, dirConfig: ctx.dirConfig, abrir: () => abrirLedgerLectura(ctx.rutaLibro) }), 0);
    assert.deepEqual(readFileSync(parcial), PDF);
    assert.throws(() => leerLibro(ctx, ADMIN), { motivo: "hogar-sin-libro" });
    assert.deepEqual(readFileSync(parcial), PDF, "the refusal to read left it as it was");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("recovery needs the kind to say «libro-compartido» AND a started book: finances with an old book identity, a missing kind and a shared kind with no book each keep the staged file, and the last one refuses", conLibro((l) => {
  const { g } = guardadoCortado(l);
  const cerrar = () => cerrarRecibosPendientes({ base: l.dir, dirDatos: l.ctx.dirDatos, dirConfig: l.ctx.dirConfig, abrir: () => abrirLedgerLectura(l.ctx.rutaLibro) });
  const tipo = join(l.ctx.dirConfig, "tipo-hogar.json");
  fijarTipo(l.ctx.dirConfig, "finanzas");
  assert.equal(cerrar(), 0);
  rmSync(tipo);
  assert.equal(cerrar(), 0);
  assert.ok(existsSync(parcialDe(l, g)), "the identity row alone never authorizes touching the file");
  fijarTipo(l.ctx.dirConfig, "libro-compartido");
  // The expense row that names the receipt is gone from the ledger the recovery judges by: it must not read as an orphan.
  assert.throws(() => cerrarRecibosPendientes({ base: l.dir, dirDatos: l.ctx.dirDatos, dirConfig: l.ctx.dirConfig, abrir: () => { const d = new DatabaseSync(":memory:"); d.exec("CREATE TABLE lc_gasto (recibo_sha256 TEXT, recibo_ruta TEXT)"); return d; } }), { motivo: "recibos-por-verificar" });
  assert.ok(existsSync(parcialDe(l, g)), "a ledger with no started book proves nothing");
}));

test("a disk failure on a later staged file still leaves the note of the file that was closed before it, and the failure is not hidden", conLibro((l) => {
  const dirRecibos = join(l.ctx.dirDatos, "libro/recibos");
  mkdirSync(dirRecibos, { recursive: true });
  const parciales = ["uno", "dos"].map((x) => { const b = Buffer.concat([PDF, Buffer.from(x)]); return join(dirRecibos, `.parcial-${createHash("sha256").update(b).digest("hex")}.pdf`); }).sort();
  for (const p of parciales) writeFileSync(p, PDF);
  // The second file vanishes after the folder was listed: its inspection fails with a disk error, the first was already closed.
  assert.throws(() => cerrarRecibosPendientes({ base: l.dir, dirDatos: l.ctx.dirDatos, dirConfig: l.ctx.dirConfig, abrir: () => { rmSync(parciales[1]); return abrirLedgerLectura(l.ctx.rutaLibro); } }), { code: "ENOENT" });
  assert.equal(existsSync(parciales[0]), false, "the first was closed");
  assert.equal(notas(l).filter((f) => f.acto === "libro-compartido-recuperar").length, 1, "and the closing was written down");
}));

test("a staged file whose hash is named by another path is not published as that expense's receipt: it is kept and the act refused", conLibro((l) => {
  const { g } = guardadoCortado(l);
  const png = parcialDe(l, g).replace(/\.pdf$/, ".png");
  renameSync(parcialDe(l, g), png);
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "recibos-por-verificar" });
  assert.ok(existsSync(png), "the staged file stays where it is");
  assert.equal(existsSync(join(l.ctx.dirDatos, "libro/recibos", `${g.recibo_sha256}.png`)), false, "and is not given a name the row does not carry");
}));

test("a recovery whose note cannot be written is its own refusal: the read or simulation asked for says so and nothing is told «do not repeat»", conLibro((l) => {
  const { g } = guardadoCortado(l);
  const registro = join(l.ctx.dirDatos, "invocaciones-escritura.log");
  rmSync(registro); mkdirSync(registro);
  assert.throws(() => leerLibro(l.ctx, ADMIN), { motivo: "recuperacion-sin-registro" });
  assert.equal(existsSync(parcialDe(l, g)), false, "the publication itself was closed");
  assert.deepEqual(simular(l.ctx, ADMIN, { acto: "persona-anadir", nombre: "Dora" }).ok, true, "nothing is pending any more");
}));

test("a read that overlaps a save never shows an expense whose receipt is still staged; the next read shows the whole version", conLibro((l) => {
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  const s = simular(l.ctx, ADMIN, acto);
  const nombrarFalla = { nombrar: () => { throw new Error("induced"); } };
  // The save lands between the reader's check for staged files and its snapshot.
  assert.throws(() => leerLibro(l.ctx, ADMIN, { antesDeLeer: () => assert.equal(aplicar(l.ctx, ADMIN, acto, s.token, undefined, nombrarFalla).pendiente, true) }), { motivo: "escritura-en-curso" });
  const estado = leerLibro(l.ctx, ADMIN);
  assert.equal(estado.gastos.length, 1);
  assert.ok(existsSync(join(l.ctx.dirDatos, estado.gastos[0].recibo_ruta)));
}));

test("a failure after the commit never undoes the save: the receipt's name pending is told apart, the expense and its history stand once, and the next open finishes the name", conLibro((l) => {
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  const s = simular(l.ctx, ADMIN, acto);
  const r = aplicar(l.ctx, ADMIN, acto, s.token, undefined, { nombrar: () => { throw new Error("induced"); } });
  assert.deepEqual([r.ok, r.pendiente], [true, true]);
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 1);
  const g = l.sql("SELECT recibo_ruta, recibo_sha256 FROM lc_gasto")[0];
  assert.equal(existsSync(join(l.ctx.dirDatos, g.recibo_ruta)), false);
  assert.ok(existsSync(parcialDe(l, g)));
  const historial = filasHistorial(l);
  leerLibro(l.ctx, ADMIN);
  assert.deepEqual(readFileSync(join(l.ctx.dirDatos, g.recibo_ruta)), PDF);
  assert.equal(filasHistorial(l), historial);
}));

test("a failure of the write note after the commit is thrown as «change made», carries the pending receipt name, and the expense stands once", conLibro((l) => {
  const acto = gastoDe(1, 1000, { recibo_bytes: PDF });
  const s = simular(l.ctx, ADMIN, acto);
  const historial = filasHistorial(l);
  const registro = join(l.ctx.dirDatos, "invocaciones-escritura.log");
  const ganchos = { nombrar: () => { throw new Error("induced"); } };
  // The note cannot be written once the save has run: the log path becomes a folder just before the receipt's name step.
  const nombrar = ganchos.nombrar;
  ganchos.nombrar = () => { rmSync(registro); mkdirSync(registro); nombrar(); };
  assert.throws(() => aplicar(l.ctx, ADMIN, acto, s.token, undefined, ganchos), { motivo: "cambio-hecho-sin-registro", pendiente: true });
  assert.equal(l.sql("SELECT count(*) AS n FROM lc_gasto")[0].n, 1);
  assert.equal(filasHistorial(l), historial + 1, "exactly one history row for the one save");
}));
