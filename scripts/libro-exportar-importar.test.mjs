// Intent: a populated shared book travels through «Tus datos»: a
// household with people, an expense and its receipt is exported, imported into another household, and there the book keeps
// its kind, its rows, its balances and its receipt, while the household's write log, a half-written file and the install's own list of people stay as they are.
// Invented household in temp folders; no real data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger, migrate, abrirLedgerLectura } from "./lib/ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./lib/guardia-esquema.mjs";
import { abrirZip } from "./lib/datos-zip.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { migrarHogar } from "./lib/hogar-unidad.mjs";
import { aplicar, simular, iniciarLibro, leerLibro, contextoDelHogar } from "./lib/libro-disco.mjs";
import { saldos } from "./lib/libro-cuentas.mjs";

process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "libro-ei-candados-"));
const base = mkdtempSync(join(tmpdir(), "libro-ei-"));
after(() => { rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }); rmSync(base, { recursive: true, force: true }); });
const AHORA = new Date("2026-12-15T18:00:00Z");
const ADMIN = { persona: "titular", via: "mac" };
const LISTA = [{ persona: "titular", login: "ana@ejemplo.test", nombre: "Ana", rol: "capitan" }, { persona: "hermana", login: "beto@ejemplo.test", nombre: "Beto", rol: "escritura" },
  { persona: "hermano", login: "carla@ejemplo.test", nombre: "Carla", rol: "escritura" }];
/** A one-page PDF with true offsets, so the receipt is a whole file. */
const PDF = (() => {
  const objetos = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] >>"];
  let s = "%PDF-1.4\n";
  const pos = objetos.map((o, i) => { const en = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return en; });
  const xref = s.length;
  s += `xref\n0 4\n0000000000 65535 f \n${pos.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(s, "latin1");
})();
const contexto = contextoDelHogar;
const TABLAS = ["lc_libro", "lc_persona", "lc_gasto", "lc_gasto_parte", "lc_historial"];
const filas = (ruta) => { const d = abrirLedgerLectura(ruta); try { return TABLAS.map((t) => d.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all().map((f) => ({ ...f }))); } finally { d.close(); } };
let n = 0;
const casa = () => { const d = join(base, `casa-${n++}`); mkdirSync(d, { recursive: true }); return d; };

test("a populated shared book exported from one household and imported into another keeps its kind, rows, balances and receipt", async () => {
  const origen = casa();
  // Legacy layout first, as a household that has not become a unit yet.
  const ctx0 = contextoDelHogar(origen);
  iniciarLibro(ctx0, ADMIN);
  mkdirSync(ctx0.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx0.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  const hacer = (acto) => { const s = simular(ctx0, ADMIN, acto); assert.ok(s.ok, JSON.stringify(s)); assert.ok(aplicar(ctx0, ADMIN, acto, s.token).ok); };
  for (const p of LISTA) hacer({ acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` });
  hacer({ acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial inventado", categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: PDF });
  const antes = [...saldos(leerLibro(ctx0, ADMIN)).values()];
  assert.deepEqual(antes, [82304n, -41152n, -41152n]);

  const gastoOrigen = leerLibro(ctx0, ADMIN).gastos[0];
  const filasOrigen = filas(ctx0.rutaLibro);
  assert.equal(filasOrigen[4].length, 4, "three people and an expense are in the history");
  migrarHogar(origen);
  // A half-written file a cut left in the receipts folder; the export must not carry it.
  writeFileSync(join(contexto(origen).dirDatos, "libro/recibos/.parcial-sembrado"), "bytes a medias", { mode: 0o600 });
  const zip = join(casa(), "origen.zip");
  await exportarDatos({ raiz: origen, destino: zip, ahora: AHORA });
  const z = abrirZip(zip);
  const nombres = z.entradas.map((e) => e.nombre);
  z.cerrar();
  assert.ok(nombres.some((r) => /^data\/libro\/recibos\/[0-9a-f]{64}\.pdf$/.test(r)), "the receipt travels");
  assert.ok(nombres.includes("config/tipo-hogar.json"), "the kind travels");
  assert.ok(!nombres.some((r) => /invocaciones-escritura|\.parcial-/.test(r)), "the write log and half-written files stay behind");

  const destino = casa();
  const db = openLedger(join(destino, "data/base_datos/ledger.sqlite"));
  migrate(db, MIGRACIONES_DEL_CODIGO);
  db.close();
  migrarHogar(destino);
  // The receiving install keeps its own list of people, one more than the origin's; the import must leave it as it is.
  const listaDestino = JSON.stringify([...LISTA, { persona: "vecina", login: "dora@ejemplo.test", nombre: "Dora", rol: "lectura" }]);
  const antesImportar = contexto(destino);
  mkdirSync(antesImportar.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(antesImportar.dirHogar, "personas.json"), listaDestino, { mode: 0o600 });
  await importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz: destino }).sello });
  const ctx = contexto(destino);

  assert.ok(!nombres.some((r) => /personas\.json/.test(r)), "the install's list of people does not travel");
  assert.equal(readFileSync(join(ctx.dirHogar, "personas.json"), "utf8"), listaDestino, "the receiving install's list is untouched");
  assert.deepEqual(readdirSync(join(ctx.dirDatos, "libro/recibos")).filter((f) => f.startsWith(".parcial-")), []);
  const estado = leerLibro(ctx, ADMIN);
  assert.deepEqual(estado.personas.map((p) => p.nombre), ["Ana", "Beto", "Carla"]);
  assert.deepEqual([...saldos(estado).values()], antes);
  assert.deepEqual(filas(ctx.rutaLibro), filasOrigen, "the book's identity, people, expense, shares and history arrive as they left");
  const gastoDestino = estado.gastos[0];
  assert.deepEqual(gastoDestino, gastoOrigen);
  assert.deepEqual(readFileSync(join(ctx.dirDatos, gastoDestino.recibo_ruta)), PDF, "the expense's own receipt reference reads the same bytes");
  const recibos = readdirSync(join(ctx.dirDatos, "libro/recibos"));
  assert.equal(recibos.length, 1);
  assert.deepEqual(readFileSync(join(ctx.dirDatos, "libro/recibos", recibos[0])), PDF);
  assert.equal(JSON.parse(readFileSync(join(ctx.dirConfig, "tipo-hogar.json"), "utf8")).tipo, "libro-compartido");
});

/** A household with a shared book, three people and one expense with its receipt; the receipt's file name and bytes are returned. */
function casaConGasto() {
  const dir = casa(), ctx = contextoDelHogar(dir);
  iniciarLibro(ctx, ADMIN);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  for (const p of LISTA) { const a = { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` }; assert.ok(aplicar(ctx, ADMIN, a, simular(ctx, ADMIN, a).token).ok); }
  const g = { acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial inventado", categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: PDF };
  assert.ok(aplicar(ctx, ADMIN, g, simular(ctx, ADMIN, g).token).ok);
  const sha = createHash("sha256").update(PDF).digest("hex");
  return { dir, ctx, sha, final: join(ctx.dirDatos, "libro/recibos", `${sha}.pdf`), parcial: join(ctx.dirDatos, "libro/recibos", `.parcial-${sha}.pdf`) };
}
const entradas = (zip) => { const z = abrirZip(zip); try { return z.entradas.map((e) => e.nombre); } finally { z.cerrar(); } };

test("an export never copies a book whose save was cut off between its commit and its receipt's name: it closes the save first, or refuses", async () => {
  // Cut off after the commit: the expense stands and its receipt is staged. The copy carries both, whole, and the staged name is gone.
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  const zipA = join(casa(), "a.zip");
  await exportarDatos({ raiz: a.dir, destino: zipA, ahora: AHORA });
  assert.ok(entradas(zipA).includes(`data/libro/recibos/${a.sha}.pdf`), "the receipt travels with its expense");
  assert.deepEqual(readFileSync(a.final), PDF);
  assert.equal(existsSync(a.parcial), false);

  // A staged receipt with no expense behind it is not part of the household and goes.
  const b = casaConGasto();
  const otro = Buffer.concat([PDF, Buffer.from("\n")]), shaOtro = createHash("sha256").update(otro).digest("hex");
  const huerfano = join(b.ctx.dirDatos, "libro/recibos", `.parcial-${shaOtro}.pdf`);
  writeFileSync(huerfano, otro);
  const zipB = join(casa(), "b.zip");
  await exportarDatos({ raiz: b.dir, destino: zipB, ahora: AHORA });
  assert.ok(!entradas(zipB).some((r) => r.includes(shaOtro)));
  assert.equal(existsSync(huerfano), false);

  // A staged receipt that cannot be verified may be the only copy: it stays, and nothing is exported.
  const c = casaConGasto();
  renameSync(c.final, c.parcial);
  writeFileSync(c.parcial, "bytes a medias");
  const zipC = join(casa(), "c.zip");
  await assert.rejects(exportarDatos({ raiz: c.dir, destino: zipC, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(zipC), false);
  assert.equal(readFileSync(c.parcial, "utf8"), "bytes a medias", "the only copy is kept");
});
