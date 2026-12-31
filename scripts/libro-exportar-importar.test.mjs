// Intent: a populated shared book travels through «Tus datos»: a
// household with people, an expense and its receipt is exported, imported into another household, and there the book keeps
// its kind, its rows, its balances and its receipt, while the household's write log, a half-written file and the install's own list of people stay as they are.
// Invented household in temp folders; no real data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openLedger, migrate, abrirLedgerLectura } from "./lib/ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./lib/guardia-esquema.mjs";
import { abrirZip } from "./lib/datos-zip.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { cambiarPuntero, dirDeGeneracion, leerPuntero, migrarHogar, raizHogar } from "./lib/hogar-unidad.mjs";
import { tomarCandados } from "./lib/candado-escritura.mjs";
import { listaDelHogar, registroDelHogar } from "./lib/recibos-hogar.mjs";
import { aplicar, simular, iniciarLibro, leerLibro, contextoDelHogar } from "./lib/libro-disco.mjs";
import { saldos } from "./lib/libro-cuentas.mjs";
import { guardarYMorir } from "../tests/herramientas/guardado-matado.mjs";
import { symlinkSync } from "node:fs";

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
function casaConGasto({ matar = false, unidad = false } = {}) {
  const dir = casa();
  iniciarLibro(contextoDelHogar(dir), ADMIN);
  // A household that is a unit keeps its files in a generation; the context is read again once it is one.
  if (unidad) migrarHogar(dir);
  const ctx = contextoDelHogar(dir);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  for (const p of LISTA) { const a = { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` }; assert.ok(aplicar(ctx, ADMIN, a, simular(ctx, ADMIN, a).token).ok); }
  const g = { acto: "gasto-anotar", fecha: "2026-12-01", concepto: "Predial inventado", categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: PDF };
  if (matar) assert.equal(guardarYMorir(dir, ADMIN, g, simular(ctx, ADMIN, g).token).signal, "SIGKILL");
  else assert.ok(aplicar(ctx, ADMIN, g, simular(ctx, ADMIN, g).token).ok);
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

test("the first access after a save was killed can be «Tus datos»: the dead writer's lock is cleared, the save is closed, the zip carries the expense with its receipt and the note says so once", async () => {
  const a = casaConGasto({ matar: true });
  assert.equal(existsSync(a.final), false);
  assert.ok(existsSync(a.parcial));
  const zip = join(casa(), "a.zip");
  await exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA });
  assert.ok(entradas(zip).includes(`data/libro/recibos/${a.sha}.pdf`));
  assert.deepEqual(readFileSync(a.final), PDF);
  const notas = readFileSync(join(a.dir, "data/invocaciones-escritura.log"), "utf8").trim().split("\n").map((x) => JSON.parse(x)).filter((f) => f.acto === "libro-compartido-recuperar");
  assert.equal(notas.length, 1);
  assert.deepEqual([notas[0].quien, notas[0].via, notas[0].escrito], ["hogar", "hogar", true]);
});

test("an export of a household of finances touches nothing in its receipts folder, and one whose receipts folder is a link refuses before any effect", async () => {
  const f = casa();
  mkdirSync(join(f, "data/base_datos"), { recursive: true });
  const db = openLedger(join(f, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  const sembrado = join(f, "data/libro/recibos"); mkdirSync(sembrado, { recursive: true });
  const parcial = join(sembrado, `.parcial-${createHash("sha256").update(PDF).digest("hex")}.pdf`);
  writeFileSync(parcial, PDF);
  const zipF = join(casa(), "f.zip");
  await exportarDatos({ raiz: f, destino: zipF, ahora: AHORA });
  assert.deepEqual(readFileSync(parcial), PDF);
  assert.ok(!entradas(zipF).some((r) => r.includes(".parcial-")));

  const b = casaConGasto();
  renameSync(b.final, b.parcial);
  const aparte = join(casa(), "recibos-aparte");
  renameSync(join(b.ctx.dirDatos, "libro/recibos"), aparte);
  symlinkSync(aparte, join(b.ctx.dirDatos, "libro/recibos"));
  const zipB = join(casa(), "b.zip");
  await assert.rejects(exportarDatos({ raiz: b.dir, destino: zipB, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(zipB), false);
  assert.deepEqual(readFileSync(join(aparte, `.parcial-${b.sha}.pdf`)), PDF, "what the link led to was not touched");
});

test("a folder source whose save was killed before the receipt's name is imported with its receipt under the name the row carries, the source stays as it was, and an unverifiable staged file refuses the copy", async () => {
  const origen = casaConGasto({ matar: true });
  const antesOrigen = readdirSync(join(origen.ctx.dirDatos, "libro/recibos")).sort();
  const destino = casa();
  const db = openLedger(join(destino, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  migrarHogar(destino);
  await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: origen.dir, raiz: destino }).sello });
  const ctx = contexto(destino);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  const estado = leerLibro(ctx, ADMIN);
  assert.deepEqual(readFileSync(join(ctx.dirDatos, estado.gastos[0].recibo_ruta)), PDF);
  assert.deepEqual(readdirSync(join(origen.ctx.dirDatos, "libro/recibos")).sort(), antesOrigen, "the source folder is intact");

  const dañado = casaConGasto({ matar: true });
  writeFileSync(dañado.parcial, "bytes a medias");
  const otro = casa();
  const db2 = openLedger(join(otro, "data/base_datos/ledger.sqlite")); migrate(db2, MIGRACIONES_DEL_CODIGO); db2.close();
  migrarHogar(otro);
  await assert.rejects(importarDatos({ origen: dañado.dir, raiz: otro, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: dañado.dir, raiz: otro }).sello }), { codigo: "datos-recibo-pendiente" });
  assert.equal(readFileSync(dañado.parcial, "utf8"), "bytes a medias", "the only copy is kept");
});

/** Reads one entry of a zip as bytes. */
const leerEntrada = (zip, nombre) => { const z = abrirZip(zip); try { return z.leer(z.entradas.find((e) => e.nombre === nombre)); } finally { z.cerrar(); } };
const ledgerDelZip = (zip) => {
  const ruta = join(casa(), "ledger-del-zip.sqlite");
  writeFileSync(ruta, leerEntrada(zip, "data/base_datos/ledger.sqlite"));
  return ruta;
};

test("the first export after a kill, in a household that is a unit, carries the expense row and the receipt's bytes inside the zip, notes the recovery only in the installation's retained log, and leaves the neighbour and the list of people alone", async () => {
  const a = casaConGasto({ matar: true, unidad: true });
  const vecino = casaConGasto({ unidad: true });
  renameSync(vecino.final, vecino.parcial);
  const zip = join(casa(), "a.zip");
  await exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA });
  const d = abrirLedgerLectura(ledgerDelZip(zip));
  try { assert.deepEqual(d.prepare("SELECT recibo_sha256, recibo_ruta FROM lc_gasto").all().map((f) => ({ ...f })), [{ recibo_sha256: a.sha, recibo_ruta: `libro/recibos/${a.sha}.pdf` }]); } finally { d.close(); }
  assert.deepEqual(leerEntrada(zip, `data/libro/recibos/${a.sha}.pdf`), PDF, "the bytes are inside the copy");
  const registro = registroDelHogar(a.ctx.dirDatos);
  assert.notEqual(registro, join(a.ctx.dirDatos, "invocaciones-escritura.log"), "the log is kept with the installation, not in the generation");
  assert.equal(existsSync(join(a.ctx.dirDatos, "invocaciones-escritura.log")), false, "no decoy log beside the book");
  assert.equal(readFileSync(registro, "utf8").split("\n").filter((l) => l.includes("libro-compartido-recuperar")).length, 1);
  assert.deepEqual(readFileSync(vecino.parcial), PDF, "the other household was not recovered by this export");
  // The same dead writer held the list of people's lock too: changing or revoking a role is not blocked afterwards.
  tomarCandados([listaDelHogar(a.ctx)], { quien: "titular", dispositivo: "mac" }).liberar();
});

test("an export hands over a shared book only when every receipt its expenses name is there: a final file that is gone, a book that is gone and a kind that cannot be read refuse with no zip", async () => {
  const sinArchivo = casaConGasto();
  rmSync(sinArchivo.final);
  const z1 = join(casa(), "z1.zip");
  await assert.rejects(exportarDatos({ raiz: sinArchivo.dir, destino: z1, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(z1), false);

  const sinLibro = casaConGasto();
  rmSync(sinLibro.ctx.rutaLibro);
  const z2 = join(casa(), "z2.zip");
  await assert.rejects(exportarDatos({ raiz: sinLibro.dir, destino: z2, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(z2), false);

  const ilegible = casaConGasto();
  renameSync(ilegible.final, ilegible.parcial);
  writeFileSync(join(ilegible.ctx.dirConfig, "tipo-hogar.json"), "{no es json");
  const z3 = join(casa(), "z3.zip");
  await assert.rejects(exportarDatos({ raiz: ilegible.dir, destino: z3, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.deepEqual(readFileSync(ilegible.parcial), PDF, "an unreadable kind keeps the staged file");
});

test("a household that declares finances, even with an old book identity in its ledger, keeps its staged file and is exported as before; a kind that is only missing does too", async () => {
  for (const tipo of ["finanzas", null]) {
    const f = casaConGasto();
    renameSync(f.final, f.parcial);
    if (tipo) writeFileSync(join(f.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo }) + "\n"); else rmSync(join(f.ctx.dirConfig, "tipo-hogar.json"));
    const zip = join(casa(), "f.zip");
    await exportarDatos({ raiz: f.dir, destino: zip, ahora: AHORA });
    assert.deepEqual(readFileSync(f.parcial), PDF, `${tipo}: untouched`);
    assert.ok(!entradas(zip).some((r) => r.includes(".parcial-")));
    assert.equal(existsSync(registroDelHogar(f.ctx.dirDatos)) && readFileSync(registroDelHogar(f.ctx.dirDatos), "utf8").includes("recuperar"), false, `${tipo}: no recovery was noted`);
  }
});

test("an export that finds the household moved to another generation after it chose its folders refuses before any effect", async () => {
  const a = casaConGasto({ unidad: true });
  renameSync(a.final, a.parcial);
  const zip = join(casa(), "a.zip");
  const cambiar = () => {
    const nueva = randomUUID();
    cpSync(dirDeGeneracion(a.dir, leerPuntero(a.dir)), dirDeGeneracion(a.dir, nueva), { recursive: true });
    cambiarPuntero(a.dir, nueva);
    return false;
  };
  const antes = readdirSync(join(a.dir, "hogares")).length;
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA, sincroniza: cambiar }), { codigo: "datos-cambio-en-curso" });
  assert.equal(existsSync(zip), false);
  assert.equal(readdirSync(join(a.dir, "hogares")).length, antes + 1);
  assert.deepEqual(readFileSync(join(dirDeGeneracion(a.dir, leerPuntero(a.dir)), "data/libro/recibos", `.parcial-${a.sha}.pdf`)), PDF, "the new generation was not recovered either");
});

test("an import over a household that still keeps its folders in the original layout, whose shared-book writer was killed, saves the previous household first, receipt included", async () => {
  const destino = casaConGasto({ matar: true });
  const fuente = casaConGasto();
  const zip = join(casa(), "fuente.zip");
  await exportarDatos({ raiz: fuente.dir, destino: zip, ahora: AHORA });
  const r = await importarDatos({ origen: zip, raiz: destino.dir, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz: destino.dir }).sello });
  assert.ok(r.antes, "the previous household was saved before it was replaced");
  assert.ok(entradas(r.antes).includes(`data/libro/recibos/${destino.sha}.pdf`), "the saved copy carries the expense's receipt");
  assert.ok(leerLibro(contexto(destino.dir), ADMIN).gastos.length >= 1);
});

test("a folder source cut off before the receipt's name counts that receipt like any other file, installs it as a private file with the verified bytes, and the source stays as it was", async () => {
  const cortada = casaConGasto({ matar: true });
  const cerrada = join(casa(), "cerrada");
  cpSync(cortada.dir, cerrada, { recursive: true });
  renameSync(join(cerrada, "data/libro/recibos", `.parcial-${cortada.sha}.pdf`), join(cerrada, "data/libro/recibos", `${cortada.sha}.pdf`));
  const destino = casa();
  const db = openLedger(join(destino, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  migrarHogar(destino);
  const vista = inspeccionarOrigen({ origen: cortada.dir, raiz: destino });
  const igual = inspeccionarOrigen({ origen: cerrada, raiz: destino });
  assert.equal(vista.archivos, igual.archivos, "the summary counts the receipt");
  assert.equal(vista.bytes, igual.bytes);
  const antesOrigen = readdirSync(join(cortada.ctx.dirDatos, "libro/recibos")).sort();
  const r = await importarDatos({ origen: cortada.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello });
  assert.equal(r.archivos, vista.archivos, "the result counts what was installed");
  const instalado = join(contexto(destino).dirDatos, "libro/recibos", `${cortada.sha}.pdf`);
  assert.deepEqual(readFileSync(instalado), PDF);
  assert.equal(statSync(instalado).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(join(cortada.ctx.dirDatos, "libro/recibos")).sort(), antesOrigen, "the source folder is intact");
});
