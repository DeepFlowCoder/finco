// Intent: a populated shared book travels through «Tus datos»: a
// household with people, an expense and its receipt is exported, imported into another household, and there the book keeps
// its kind, its rows, its balances and its receipt, while the household's write log, a half-written file and the install's own list of people stay as they are.
// Invented household in temp folders; no real data.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { openLedger, migrate, abrirLedgerLectura } from "./lib/ledger.mjs";
import { MIGRACIONES_DEL_CODIGO } from "./lib/guardia-esquema.mjs";
import { abrirZip, escribirZip } from "./lib/datos-zip.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { leerRegular } from "./lib/datos-hogar.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";
import { cambiarPuntero, dirDeGeneracion, leerPuntero, migrarHogar, raizHogar } from "./lib/hogar-unidad.mjs";
import { claveDeRecurso, inventarioDeCandados, raizDeInstalacion, recursoDelHogar, tomarCandados } from "./lib/candado-escritura.mjs";
import { dirRetenidaDeInstalacion } from "./lib/volumen-estado.mjs";
import { MAX_RECIBO_BYTES, cerrarRecibosPendientes, listaDelHogar, registroDelHogar } from "./lib/recibos-hogar.mjs";
import { aplicar, simular, iniciarLibro, leerLibro, contextoDelHogar } from "./lib/libro-disco.mjs";
import { saldos } from "./lib/libro-cuentas.mjs";
import { verificarPunto } from "./lib/restauracion-disco.mjs";
import { guardarYMorir } from "../tests/herramientas/guardado-matado.mjs";
import fs, { chmodSync, symlinkSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";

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
/** The exit listeners a run leaves behind: the ones that did not exist before it. */
const oyentesNuevos = (antes) => process.listeners("exit").filter((f) => !antes.includes(f));
/** Runs `f` with the first release of `raiz`'s household claim failing: other claims taken inside it are not the one that fails. */
const delActo = (acto) => inventarioDeCandados().filter((c) => c.dueno?.autor?.acto === acto);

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
function casaConGasto({ matar = false, unidad = false, concepto = "Predial inventado", recibo = PDF } = {}) {
  const dir = casa();
  iniciarLibro(contextoDelHogar(dir), ADMIN);
  // A household that is a unit keeps its files in a generation; the context is read again once it is one.
  if (unidad) migrarHogar(dir);
  const ctx = contextoDelHogar(dir);
  mkdirSync(ctx.dirHogar, { recursive: true, mode: 0o700 });
  writeFileSync(join(ctx.dirHogar, "personas.json"), JSON.stringify(LISTA), { mode: 0o600 });
  for (const p of LISTA) { const a = { acto: "persona-anadir", nombre: p.nombre, persona_hogar: `${p.persona}:${p.login}` }; assert.ok(aplicar(ctx, ADMIN, a, simular(ctx, ADMIN, a).token).ok); }
  const g = { acto: "gasto-anotar", fecha: "2026-12-01", concepto, categoria: "gasto.vivienda", centavos: 123457, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: recibo };
  if (matar) assert.equal(guardarYMorir(dir, ADMIN, g, simular(ctx, ADMIN, g).token).signal, "SIGKILL");
  else assert.ok(aplicar(ctx, ADMIN, g, simular(ctx, ADMIN, g).token).ok);
  const sha = createHash("sha256").update(recibo).digest("hex");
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
  const punteroAntes = leerPuntero(otro), generaciones = readdirSync(join(otro, "hogares")).sort();
  // The refusal comes at the inspection, so no seal is ever offered for a copy known to be incomplete, and the destination is not migrated.
  assert.throws(() => inspeccionarOrigen({ origen: dañado.dir, raiz: otro }), { codigo: "datos-recibo-pendiente" });
  await assert.rejects(importarDatos({ origen: dañado.dir, raiz: otro, ahora: AHORA, comprobarApp: () => {}, sello: "0".repeat(64) }), { codigo: "datos-recibo-pendiente" });
  assert.equal(leerPuntero(otro), punteroAntes, "the destination household was not replaced for a refused copy");
  assert.deepEqual(readdirSync(join(otro, "hogares")).sort(), generaciones, "no generation was built for it");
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
  // The installation's retained log by its known layout (an installation with no encrypted volume keeps it in `<raiz>/data`), not by the function the writer uses.
  const registro = join(a.dir, "data", "invocaciones-escritura.log");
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
  // Two households that differ in expense and receipt, so the backup and the destination cannot be mistaken for each other.
  const otroPdf = Buffer.concat([PDF, Buffer.from("\n")]);
  const destino = casaConGasto({ matar: true, concepto: "Gasto previo inventado", recibo: otroPdf });
  const fuente = casaConGasto({ concepto: "Gasto entrante inventado" });
  assert.notEqual(destino.sha, fuente.sha);
  const zip = join(casa(), "fuente.zip");
  await exportarDatos({ raiz: fuente.dir, destino: zip, ahora: AHORA });
  const r = await importarDatos({ origen: zip, raiz: destino.dir, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz: destino.dir }).sello });
  assert.ok(r.antes, "the previous household was saved before it was replaced");
  assert.ok(entradas(r.antes).includes(`data/libro/recibos/${destino.sha}.pdf`), "the saved copy carries the previous expense's receipt");
  assert.deepEqual(leerEntrada(r.antes, `data/libro/recibos/${destino.sha}.pdf`), otroPdf);
  const previo = abrirLedgerLectura(ledgerDelZip(r.antes));
  try { assert.deepEqual(previo.prepare("SELECT concepto, recibo_sha256 FROM lc_gasto").all().map((f) => ({ ...f })), [{ concepto: "Gasto previo inventado", recibo_sha256: destino.sha }]); } finally { previo.close(); }
  const nuevo = contexto(destino.dir);
  const entrante = abrirLedgerLectura(nuevo.rutaLibro);
  try { assert.deepEqual(entrante.prepare("SELECT concepto, recibo_sha256 FROM lc_gasto").all().map((f) => ({ ...f })), [{ concepto: "Gasto entrante inventado", recibo_sha256: fuente.sha }]); } finally { entrante.close(); }
  assert.deepEqual(readFileSync(join(nuevo.dirDatos, "libro/recibos", `${fuente.sha}.pdf`)), PDF);
  assert.equal(existsSync(join(nuevo.dirDatos, "libro/recibos", `${destino.sha}.pdf`)), false, "the previous receipt is not in the household that was installed");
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

/** A destination that is already a unit household with an empty migrated ledger. */
function destinoVacio() {
  const d = casa();
  const db = openLedger(join(d, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  migrarHogar(d);
  return d;
}
const estadoDe = (d) => ({ puntero: leerPuntero(d), generaciones: readdirSync(join(d, "hogares")).sort(), libro: filas(contexto(d).rutaLibro) });

test("a folder source whose staged receipt changes after it was inspected is refused by the install, and the destination household is not replaced", async () => {
  const cortada = casaConGasto({ matar: true });
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: cortada.dir, raiz: destino });
  const antes = estadoDe(destino);
  writeFileSync(cortada.parcial, Buffer.concat([PDF, Buffer.from("\n")]));
  await assert.rejects(importarDatos({ origen: cortada.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }), { codigo: "datos-recibo-pendiente" });
  assert.deepEqual(estadoDe(destino), antes);
});

test("a source that declares finances is imported as finances even when its ledger carries an old book and a receipt that is not there; a shared kind with no started book is refused before the destination is touched", async () => {
  const f = casaConGasto({ matar: true });
  writeFileSync(join(f.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "finanzas" }) + "\n");
  const destinoF = destinoVacio();
  const vista = inspeccionarOrigen({ origen: f.dir, raiz: destinoF });
  await importarDatos({ origen: f.dir, raiz: destinoF, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello });
  assert.equal(existsSync(join(contexto(destinoF).dirDatos, "libro/recibos", `${f.sha}.pdf`)), false, "a staged file of a finance household is not adopted");

  const sinLibro = casa();
  const db = openLedger(join(sinLibro, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  mkdirSync(join(sinLibro, "config"), { recursive: true });
  writeFileSync(join(sinLibro, "config/tipo-hogar.json"), JSON.stringify({ tipo: "libro-compartido" }) + "\n");
  const destino = destinoVacio(), antes = estadoDe(destino);
  assert.throws(() => inspeccionarOrigen({ origen: sinLibro, raiz: destino }), { codigo: "datos-recibo-pendiente" });
  assert.deepEqual(estadoDe(destino), antes);
});

test("a staged receipt over the receipt limit is refused when the source is inspected, before it is read whole", () => {
  const cortada = casaConGasto({ matar: true });
  writeFileSync(cortada.parcial, Buffer.alloc(MAX_RECIBO_BYTES + 1));
  assert.throws(() => inspeccionarOrigen({ origen: cortada.dir, raiz: destinoVacio() }), { codigo: "datos-demasiado-grande" });
});

test("an export hands nothing over when the book names a receipt whose file holds other bytes, or when the kind cannot be read and nothing is staged", async () => {
  const otros = casaConGasto();
  writeFileSync(otros.final, "otros bytes");
  const z1 = join(casa(), "z1.zip");
  await assert.rejects(exportarDatos({ raiz: otros.dir, destino: z1, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(z1), false);

  const ilegible = casaConGasto();
  writeFileSync(join(ilegible.ctx.dirConfig, "tipo-hogar.json"), "{no es json");
  const z2 = join(casa(), "z2.zip");
  await assert.rejects(exportarDatos({ raiz: ilegible.dir, destino: z2, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(z2), false);
});

test("an export that closed one staged receipt and then could not verify another says the household changed and that no copy was handed over", async () => {
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  writeFileSync(a.parcial, "bytes a medias");
  const huerfano = Buffer.concat([PDF, Buffer.from("\n\n")]);
  writeFileSync(join(a.ctx.dirDatos, "libro/recibos", `.parcial-${createHash("sha256").update(huerfano).digest("hex")}.pdf`), huerfano);
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }), { codigo: "datos-recuperacion-parcial" });
  assert.equal(existsSync(zip), false);
  assert.equal(readFileSync(a.parcial, "utf8"), "bytes a medias", "the only copy is kept");
});

/**
 * The neighbour's three resources (its ledger, its list of people and its household) with their holder, read by name: other tests
 * leave dead writers in the shared lock root, so counting orphans would not say whose they are. Each must be there, held by a
 * dead book writer.
 */
function candadosDelVecino({ ctx }) {
  const claves = [ctx.rutaLibro, listaDelHogar(ctx), recursoDelHogar(raizDeInstalacion(ctx.rutaLibro))].map(claveDeRecurso);
  const suyos = inventarioDeCandados().filter((c) => claves.includes(c.clave));
  assert.equal(suyos.length, 3, "the neighbour's ledger, list of people and household locks are all there to be left alone");
  for (const c of suyos) { assert.equal(c.estado, "huerfano"); assert.match(c.dueno.autor?.acto ?? "", /^libro-compartido/); }
  return JSON.stringify(suyos.map((c) => [c.clave, c.estado, c.dueno.token]).sort());
}

test("an export clears only the household's own dead locks: another installation's orphan lock of the book stays", async () => {
  const a = casaConGasto({ matar: true, unidad: true });
  const vecino = casaConGasto({ matar: true, unidad: true });
  const huerfanosDe = ({ ctx }) => { const claves = [ctx.rutaLibro, listaDelHogar(ctx)].map(claveDeRecurso); return inventarioDeCandados().filter((c) => c.estado === "huerfano" && claves.includes(c.clave)).length; };
  const antes = candadosDelVecino(vecino);
  await exportarDatos({ raiz: a.dir, destino: join(casa(), "a.zip"), ahora: AHORA });
  assert.equal(huerfanosDe(a), 0);
  assert.equal(candadosDelVecino(vecino), antes, "not one of the neighbour's three locks changed");
});

test("a save met by a cut-off publication whose recovery note AND the refusal's own note both fail answers «recuperacion-sin-registro»: the receipt is closed and no row of the new act exists", () => {
  const a = casaConGasto();
  const dora = { acto: "persona-anadir", nombre: "Dora" };
  const s = simular(a.ctx, ADMIN, dora);
  assert.ok(s.ok);
  // The book changes after the confirmation: another save is killed at the rename of its receipt, so the confirmation is stale and the refusal follows the recovery.
  const recibo2 = Buffer.concat([PDF, Buffer.from("\n")]), sha2 = createHash("sha256").update(recibo2).digest("hex");
  const g2 = { acto: "gasto-anotar", fecha: "2026-12-02", concepto: "Segundo gasto inventado", categoria: "gasto.vivienda", centavos: 5000, pagador_id: 1, prueba: "dicho", reparto: [1, 2, 3], recibo_bytes: recibo2 };
  assert.equal(guardarYMorir(a.dir, ADMIN, g2, simular(a.ctx, ADMIN, g2).token).signal, "SIGKILL");
  const final2 = join(a.ctx.dirDatos, "libro/recibos", `${sha2}.pdf`), parcial2 = join(a.ctx.dirDatos, "libro/recibos", `.parcial-${sha2}.pdf`);
  assert.ok(existsSync(parcial2));
  // Only the appends of the write log fail, after the log was prepared: the same disk failure for both notes.
  const real = fs.appendFileSync;
  fs.appendFileSync = (ruta, ...resto) => { if (String(ruta).endsWith("invocaciones-escritura.log")) throw new Error("falla simulada del registro"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let r;
  try { r = aplicar(a.ctx, ADMIN, dora, s.token); } finally { fs.appendFileSync = real; syncBuiltinESMExports(); }
  assert.deepEqual([r.ok, r.motivo], [false, "recuperacion-sin-registro"]);
  assert.deepEqual(readFileSync(final2), recibo2, "the publication was closed");
  assert.equal(existsSync(parcial2), false);
  const d = abrirLedgerLectura(a.ctx.rutaLibro);
  try { assert.equal(d.prepare("SELECT count(*) AS n FROM lc_persona WHERE nombre = 'Dora'").get().n, 0, "the new act left no row"); } finally { d.close(); }
});

test("a kind that cannot be read refuses the closing even when nothing is staged and the whole set is asked for", () => {
  const a = casaConGasto();
  writeFileSync(join(a.ctx.dirConfig, "tipo-hogar.json"), "{no es json");
  assert.throws(() => cerrarRecibosPendientes({ base: a.dir, dirDatos: a.ctx.dirDatos, dirConfig: a.ctx.dirConfig, completo: true, abrir: () => abrirLedgerLectura(a.ctx.rutaLibro) }), { motivo: "tipo-de-hogar-ilegible" });
});

/** The ledger of a household opened for writing in a test, to put it in a state the book itself never produces. */
const conLibroAbierto = (dir, f) => { const d = openLedger(contexto(dir).rutaLibro); try { f(d); } finally { d.close(); } };

test("a shared declaration the importer would read but finco could not open is refused: one over 4096 bytes, or a name that only resolves to the file on a case-insensitive volume", () => {
  const largo = casaConGasto();
  writeFileSync(join(largo.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "libro-compartido", nota: "x".repeat(5000) }));
  assert.throws(() => inspeccionarOrigen({ origen: largo.dir, raiz: destinoVacio() }), { codigo: "datos-recibo-pendiente" });

  const otroNombre = casaConGasto();
  renameSync(join(otroNombre.ctx.dirConfig, "tipo-hogar.json"), join(otroNombre.ctx.dirConfig, "Tipo-Hogar.json"));
  assert.throws(() => inspeccionarOrigen({ origen: otroNombre.dir, raiz: destinoVacio() }), { codigo: "datos-recibo-pendiente" });
});

test("a book whose table of expenses is gone cannot list its receipts: it is refused to inspect and to export, never taken as having none", async () => {
  const a = casaConGasto();
  conLibroAbierto(a.dir, (d) => { d.exec("PRAGMA foreign_keys = OFF; DROP TABLE lc_gasto_parte; DROP TABLE lc_gasto;"); });
  assert.throws(() => inspeccionarOrigen({ origen: a.dir, raiz: destinoVacio() }), { codigo: "datos-recibo-pendiente" });
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(zip), false);
});

test("a receipt over the limit that the book names is not handed over and not offered for import, although its name and hash match", async () => {
  const a = casaConGasto();
  const grande = Buffer.alloc(MAX_RECIBO_BYTES + 1, 7), sha = createHash("sha256").update(grande).digest("hex");
  writeFileSync(join(a.ctx.dirDatos, "libro/recibos", `${sha}.pdf`), grande);
  conLibroAbierto(a.dir, (d) => { d.exec("DROP TRIGGER IF EXISTS lc_gasto_sin_cambio"); for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'lc_gasto'").all()) d.exec(`DROP TRIGGER "${name}"`); d.prepare("UPDATE lc_gasto SET recibo_sha256 = ?, recibo_ruta = ?").run(sha, `libro/recibos/${sha}.pdf`); });
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(zip), false);
  assert.throws(() => inspeccionarOrigen({ origen: a.dir, raiz: destinoVacio() }), { codigo: "datos-recibo-pendiente" });
});

test("an export that closed a receipt and then failed to publish says the household changed, and the closing stays done", async () => {
  const a = casaConGasto();
  const huerfano = Buffer.concat([PDF, Buffer.from("\n\n\n")]);
  const parcial = join(a.ctx.dirDatos, "libro/recibos", `.parcial-${createHash("sha256").update(huerfano).digest("hex")}.pdf`);
  writeFileSync(parcial, huerfano);
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA, ganchos: { publicando: () => { throw new Error("disco lleno"); } } }), { codigo: "datos-recuperacion-parcial" });
  assert.equal(existsSync(parcial), false, "what the recovery closed stays closed");
  assert.equal(existsSync(zip), false);
});

test("a shared book's receipts are private files once installed, whatever mode the source had", async () => {
  const a = casaConGasto();
  chmodSync(a.final, 0o644);
  const destino = destinoVacio();
  await importarDatos({ origen: a.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: a.dir, raiz: destino }).sello });
  assert.equal(statSync(join(contexto(destino).dirDatos, "libro/recibos", `${a.sha}.pdf`)).mode & 0o777, 0o600);
  assert.equal(statSync(a.final).mode & 0o777, 0o644, "the source keeps its mode");
});

test("a finances household travels as a zip too: the installed kind is finances and its old book's receipts are not demanded", async () => {
  const f = casaConGasto();
  writeFileSync(join(f.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "finanzas" }) + "\n");
  rmSync(f.final);
  const zip = join(casa(), "f.zip");
  await exportarDatos({ raiz: f.dir, destino: zip, ahora: AHORA });
  const destino = destinoVacio();
  await importarDatos({ origen: zip, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: inspeccionarOrigen({ origen: zip, raiz: destino }).sello });
  assert.equal(JSON.parse(readFileSync(join(contexto(destino).dirConfig, "tipo-hogar.json"), "utf8")).tipo, "finanzas");
});

test("a copy known to be incomplete is refused before a destination that still keeps its original layout gets a pointer, a generation or a backup", async () => {
  const dañado = casaConGasto({ matar: true });
  writeFileSync(dañado.parcial, "bytes a medias");
  const destino = casa();
  const db = openLedger(join(destino, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  const antes = readdirSync(destino, { recursive: true }).sort();
  assert.throws(() => inspeccionarOrigen({ origen: dañado.dir, raiz: destino }), { codigo: "datos-recibo-pendiente" });
  await assert.rejects(importarDatos({ origen: dañado.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: "0".repeat(64) }), { codigo: "datos-recibo-pendiente" });
  assert.equal(leerPuntero(destino), null);
  assert.deepEqual(readdirSync(destino, { recursive: true }).sort(), antes, "no pointer, generation or backup was made");
});

test("a staged receipt of a folder that changes while the copy is being installed is refused by the install itself, and the destination is not replaced", async () => {
  const cortada = casaConGasto({ matar: true });
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: cortada.dir, raiz: destino });
  const antes = estadoDe(destino);
  const ganchos = { alInstalar: () => writeFileSync(cortada.parcial, Buffer.concat([PDF, Buffer.from("\n")])) };
  await assert.rejects(importarDatos({ origen: cortada.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }), { codigo: "datos-no-coincide" });
  assert.deepEqual(estadoDe(destino), antes);
});

test("a neighbour's dead writer is left exactly as it was by an export of a household whose files are reached through a link into the neighbour", async () => {
  const a = casaConGasto({ unidad: true });
  const vecino = casaConGasto({ matar: true, unidad: true });
  // Every lock of a dead owner there is, the household's own resource included: the only dead writer of this test is the neighbour's.
  const foto = () => candadosDelVecino(vecino);
  const antes = foto();
  const propio = join(a.ctx.dirDatos, "base_datos");
  renameSync(propio, `${propio}-aparte`);
  symlinkSync(join(vecino.ctx.dirDatos, "base_datos"), propio);
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: join(casa(), "a.zip"), ahora: AHORA }));
  assert.equal(foto(), antes, "not one lock of the neighbour was touched");
});

test("an export whose kind file changes after it judged the household hands over nothing: the declaration that travels is the one judged", async () => {
  const a = casaConGasto();
  let cambiado = false;
  const ganchos = { libro: () => { if (!cambiado) { cambiado = true; writeFileSync(join(a.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "finanzas" }) + "\n"); } } };
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA, ganchos }), { codigo: "datos-cambio-en-curso" });
  assert.equal(existsSync(zip), false);
});

test("an export clears no lock through a path of its own copy that was never checked: a restore-points place that links into the neighbour leaves the neighbour's dead writer as it was", async () => {
  const a = casaConGasto({ unidad: true });
  const vecino = casaConGasto({ matar: true, unidad: true });
  const foto = () => candadosDelVecino(vecino);
  const antes = foto();
  const puntos = join(dirRetenidaDeInstalacion(a.dir, "restauracion"), "restauracion");
  mkdirSync(join(puntos, ".."), { recursive: true });
  symlinkSync(vecino.ctx.rutaLibro, puntos);
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: join(casa(), "a.zip"), ahora: AHORA }));
  assert.equal(foto(), antes, "not one lock of the neighbour was retired through it");
});

test("a declaration that only a case-sensitive volume tells apart, or a folder in its place, is not a declaration: the export refuses it and the import does not offer it", async () => {
  const otroNombre = casaConGasto();
  renameSync(join(otroNombre.ctx.dirConfig, "tipo-hogar.json"), join(otroNombre.ctx.dirConfig, "Tipo-Hogar.json"));
  const zip = join(casa(), "o.zip");
  await assert.rejects(exportarDatos({ raiz: otroNombre.dir, destino: zip, ahora: AHORA }), { codigo: "datos-recibo-pendiente" });
  assert.equal(existsSync(zip), false);

  // A folder in its place is no entry of the source's inventory: the import still refuses it before it touches the destination.
  const carpeta = casaConGasto();
  const archivo = join(carpeta.ctx.dirConfig, "tipo-hogar.json");
  rmSync(archivo); mkdirSync(archivo);
  const destino = casa();
  const db = openLedger(join(destino, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
  const antes = readdirSync(destino, { recursive: true }).sort();
  assert.throws(() => inspeccionarOrigen({ origen: carpeta.dir, raiz: destino }), { codigo: "datos-recibo-pendiente" });
  await assert.rejects(importarDatos({ origen: carpeta.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: "0".repeat(64) }), { codigo: "datos-recibo-pendiente" });
  assert.deepEqual(readdirSync(destino, { recursive: true }).sort(), antes, "no pointer, generation or backup was made");
});

test("a finances household is judged by its declaration alone: an old book whose table of expenses has another shape does not stop its import", async () => {
  const f = casaConGasto();
  writeFileSync(join(f.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "finanzas" }) + "\n");
  conLibroAbierto(f.dir, (d) => { d.exec("PRAGMA foreign_keys = OFF; DROP TABLE lc_gasto_parte; DROP TABLE lc_gasto; CREATE TABLE lc_gasto (otra INTEGER);"); });
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: f.dir, raiz: destino });
  await importarDatos({ origen: f.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello });
  assert.equal(JSON.parse(readFileSync(join(contexto(destino).dirConfig, "tipo-hogar.json"), "utf8")).tipo, "finanzas");
});

test("an export whose kind turns to finances while the ledger is copied leaves a staged receipt where it is and writes nothing in the household's record", async () => {
  const a = casaConGasto();
  const otro = Buffer.concat([PDF, Buffer.from("\n\n")]), shaOtro = createHash("sha256").update(otro).digest("hex");
  const huerfano = join(a.ctx.dirDatos, "libro/recibos", `.parcial-${shaOtro}.pdf`);
  writeFileSync(huerfano, otro);
  const registro = join(a.dir, "data", "invocaciones-escritura.log");
  const registroAntes = existsSync(registro) ? readFileSync(registro, "utf8") : null;
  let cambiado = false;
  const ganchos = { libro: () => { if (!cambiado) { cambiado = true; writeFileSync(join(a.ctx.dirConfig, "tipo-hogar.json"), JSON.stringify({ tipo: "finanzas" }) + "\n"); } } };
  const zip = join(casa(), "a.zip");
  await assert.rejects(exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA, ganchos }), { codigo: "datos-cambio-en-curso" });
  assert.equal(existsSync(zip), false);
  assert.deepEqual(readFileSync(huerfano), otro, "the staged file stays: a finances household's files are not the closer's");
  assert.equal(existsSync(registro) ? readFileSync(registro, "utf8") : null, registroAntes, "no effect was written down");
});

/**
 * What `f` read of each path: the most bytes one open of it delivered, by readSync or by readFileSync. A descriptor number is reused
 * after a close, so each open starts its own count; a path that was opened and not read shows 0.
 */
async function lecturasPorRuta(f) {
  const { openSync, readSync, readFileSync: leerTodo } = fs;
  const rutaDeFd = new Map(), leidos = new Map(), porRuta = new Map();
  fs.openSync = (ruta, ...resto) => { const fd = openSync(ruta, ...resto); rutaDeFd.set(fd, String(ruta)); leidos.set(fd, 0); if (!porRuta.has(String(ruta))) porRuta.set(String(ruta), 0); return fd; };
  fs.readSync = (fd, ...resto) => { const n = readSync(fd, ...resto); leidos.set(fd, (leidos.get(fd) ?? 0) + n); const r = rutaDeFd.get(fd); if (r) porRuta.set(r, Math.max(porRuta.get(r) ?? 0, leidos.get(fd))); return n; };
  fs.readFileSync = (ref, ...resto) => { const b = leerTodo(ref, ...resto); const r = typeof ref === "number" ? rutaDeFd.get(ref) : String(ref); if (r) porRuta.set(r, Math.max(porRuta.get(r) ?? 0, b.length)); return b; };
  syncBuiltinESMExports();
  try { await f(); } finally { Object.assign(fs, { openSync, readSync, readFileSync: leerTodo }); syncBuiltinESMExports(); }
  return porRuta;
}
const mayorLectura = async (f) => Math.max(0, ...(await lecturasPorRuta(f)).values());

test("a receipt over the limit is refused before any of it is read, on the export and on the import", async () => {
  const a = casaConGasto();
  const grande = Buffer.alloc(MAX_RECIBO_BYTES + 1, 7), sha = createHash("sha256").update(grande).digest("hex");
  writeFileSync(join(a.ctx.dirDatos, "libro/recibos", `${sha}.pdf`), grande);
  conLibroAbierto(a.dir, (d) => { for (const { name } of d.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'lc_gasto'").all()) d.exec(`DROP TRIGGER "${name}"`); d.prepare("UPDATE lc_gasto SET recibo_sha256 = ?, recibo_ruta = ?").run(sha, `libro/recibos/${sha}.pdf`); });
  const destino = destinoVacio();
  const leido = await mayorLectura(() => assert.throws(() => inspeccionarOrigen({ origen: a.dir, raiz: destino }), { codigo: "datos-recibo-pendiente" }));
  assert.ok(leido <= MAX_RECIBO_BYTES, "the import read no more than a receipt may be");
  let rechazo;
  const mayor = await mayorLectura(async () => { rechazo = await exportarDatos({ raiz: a.dir, destino: join(casa(), "a.zip"), ahora: AHORA }).then(() => null, (e) => e); });
  assert.equal(rechazo?.codigo, "datos-recibo-pendiente");
  assert.ok(mayor <= MAX_RECIBO_BYTES, "the export read no more than a receipt may be");
});

test("a cleanup of the export's temporary folder that fails keeps the delivered copy, says the cleanup is pending and leaves the household's locks free", async () => {
  const a = casaConGasto();
  const real = fs.rmSync;
  const propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  const zip = join(casa(), "a.zip");
  let r;
  try { r = await exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(r.ok, true, "the copy was delivered and the outcome says so");
    assert.equal(r.limpieza, false, "and that something temporary of finco is left is a fact of its own");
    assert.match(r.texto, /no repitas la exportación/);
    assert.ok(existsSync(zip), "the copy is on disk");
    assert.equal(propios.length, 1);
    const r2 = await exportarDatos({ raiz: a.dir, destino: join(casa(), "b.zip"), ahora: AHORA });
    assert.equal(r2.ok, true, "the household's locks were released");
    assert.equal(r2.limpieza, true);
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("an import whose safety copy closed a receipt and could not note it says the import did not happen, and the closing stays done", async () => {
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  const otro = casaConGasto({ recibo: Buffer.concat([PDF, Buffer.from("\n")]) });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: a.dir });
  const real = fs.appendFileSync;
  fs.appendFileSync = (ruta, ...resto) => { if (String(ruta).endsWith("invocaciones-escritura.log")) throw new Error("falla simulada del registro"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let e;
  try { e = await importarDatos({ origen: otro.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); } finally { fs.appendFileSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-recuperacion-sin-registro");
  assert.match(e.message, /importaci/i);
  assert.doesNotMatch(e.message, /exportaci/i);
  assert.deepEqual(readFileSync(join(contexto(a.dir).dirDatos, "libro/recibos", `${a.sha}.pdf`)), PDF, "the household's receipt was closed");
});

/** A zip made by the export, repacked with `cambiar(entradas)` (each `{nombre, bytes, modo}`) to forge what the export would never write. */
async function zipForjado(cambiar) {
  const a = casaConGasto();
  const original = join(casa(), "o.zip");
  await exportarDatos({ raiz: a.dir, destino: original, ahora: AHORA });
  const z = abrirZip(original);
  let entradas;
  try { entradas = z.entradas.map((e) => ({ nombre: e.nombre, bytes: z.leer(e), modo: e.modo })); } finally { z.cerrar(); }
  const zip = join(casa(), "f.zip");
  escribirZip(zip, cambiar(entradas));
  return zip;
}

test("a zip whose declaration is a directory entry, or whose list of fingerprints names it in another case, is refused before the destination gets a pointer, a generation or a backup", async () => {
  const sinDeclaracion = (es) => es.filter((e) => e.nombre !== "config/tipo-hogar.json");
  const conCarpeta = await zipForjado((es) => [...sinDeclaracion(es), { nombre: "config/tipo-hogar.json/", bytes: Buffer.alloc(0), modo: 0o40700 }]);
  const conHijo = await zipForjado((es) => [...sinDeclaracion(es), { nombre: "config/tipo-hogar.json/dentro.txt", bytes: Buffer.from("x"), modo: 0o600 }]);
  const conOtraMayuscula = await zipForjado((es) => es.map((e) => {
    if (e.nombre !== "finco-datos.json") return e;
    const m = JSON.parse(e.bytes.toString("utf8"));
    for (const f of m.archivos) if (f.ruta === "config/tipo-hogar.json") f.ruta = "config/Tipo-Hogar.json";
    return { ...e, bytes: Buffer.from(JSON.stringify(m)) };
  }));
  for (const origen of [conCarpeta, conHijo, conOtraMayuscula]) {
    const destino = casa();
    const db = openLedger(join(destino, "data/base_datos/ledger.sqlite")); migrate(db, MIGRACIONES_DEL_CODIGO); db.close();
    const antes = readdirSync(destino, { recursive: true }).sort();
    assert.throws(() => inspeccionarOrigen({ origen, raiz: destino }), { codigo: "datos-recibo-pendiente" });
    await assert.rejects(importarDatos({ origen, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: "0".repeat(64) }), { codigo: "datos-recibo-pendiente" });
    assert.deepEqual(readdirSync(destino, { recursive: true }).sort(), antes, "no pointer, generation or backup was made");
  }
});

test("a file that grows after its size was checked is refused at its cap without being loaded whole, and a larger cap still reads it", async () => {
  const archivo = join(casa(), "crece.bin");
  writeFileSync(archivo, Buffer.alloc(5 * 2 ** 20, 1));
  const real = fs.fstatSync;
  fs.fstatSync = (fd, ...resto) => { const st = real(fd, ...resto); return typeof fd === "number" && st.isFile() ? Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: 10 }) : st; };
  syncBuiltinESMExports();
  let mayor, error;
  try { mayor = await mayorLectura(() => { try { leerRegular(archivo, 1000); } catch (e) { error = e; } }); } finally { fs.fstatSync = real; syncBuiltinESMExports(); }
  assert.equal(error?.codigo, "datos-demasiado-grande");
  assert.ok(mayor <= 11, "the read held the size the descriptor reported, not the 5 MiB the file holds");
  assert.equal(leerRegular(archivo, 6 * 2 ** 20).length, 5 * 2 ** 20, "a larger cap still reads the whole file");
});

test("a receipt that grows after the export staged it is refused by the last read at the receipt's cap, without loading it whole and without handing over a copy", async () => {
  const a = casaConGasto();
  const grande = Buffer.alloc(MAX_RECIBO_BYTES + 1024, 7);
  const zip = join(casa(), "a.zip");
  let rechazo;
  const lecturas = await lecturasPorRuta(async () => {
    rechazo = await exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA, antesDeRelear: () => writeFileSync(a.final, grande) }).then(() => null, (e) => e);
  });
  assert.ok(lecturas.has(a.final), "the last read reached the receipt");
  assert.ok(lecturas.get(a.final) <= MAX_RECIBO_BYTES, "and loaded no more than a receipt may be");
  assert.equal(rechazo?.codigo, "datos-demasiado-grande", "the last read refuses it at the receipt cap");
  assert.equal(existsSync(zip), false, "no copy was handed over");
});

test("an import that failed after its safety copy closed a receipt keeps both effects in its answer and does not replace the household", async () => {
  const a = casaConGasto();
  renameSync(a.final, a.parcial);
  const otro = casaConGasto({ matar: true });
  const vista = inspeccionarOrigen({ origen: otro.dir, raiz: a.dir });
  const librosAntes = filas(contexto(a.dir).rutaLibro);
  const ganchos = { alInstalar: () => writeFileSync(otro.parcial, Buffer.concat([PDF, Buffer.from("\n")])) };
  const e = await importarDatos({ origen: otro.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then(() => null, (x) => x);
  assert.ok(e, "the import was refused");
  assert.doesNotMatch(e.message, /No se cambió nada/, "the answer does not claim nothing changed");
  assert.match(e.message, /cerré 1 recibo/);
  assert.match(e.message, /copia de seguridad/);
  assert.equal(e.codigo, "datos-no-coincide", "finco's own category stays");
  const copias = readdirSync(a.dir, { recursive: true }).filter((n) => /antes-de-importar.*\.zip$/.test(n));
  assert.equal(copias.length, 1, "the safety copy is on disk");
  assert.deepEqual(readFileSync(join(contexto(a.dir).dirDatos, "libro/recibos", `${a.sha}.pdf`)), PDF, "the recovered receipt stays closed");
  assert.deepEqual(filas(contexto(a.dir).rutaLibro), librosAntes, "the household's book is the one it had");
});

test("a release that fails on one claim still lets go of the others and leaves the failed one to complete on the next call", () => {
  const dir = casa();
  const rutas = [join(dir, "uno"), join(dir, "dos")];
  const claves = rutas.map(claveDeRecurso);
  const candado = tomarCandados(rutas, { quien: "titular", dispositivo: "mac" });
  const tomados = () => inventarioDeCandados().filter((c) => claves.includes(c.clave)).map((c) => c.clave);
  assert.equal(tomados().length, 2);
  const real = fs.renameSync;
  let fallos = 0;
  fs.renameSync = (de, ...resto) => { if (fallos === 0 && String(de).includes(claves[1].slice(0, 16)) ) { fallos++; throw new Error("fallo simulado"); } return real(de, ...resto); };
  syncBuiltinESMExports();
  try { assert.throws(() => candado.liberar(), /fallo simulado/); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(fallos, 1);
  assert.equal(tomados().length, 1, "only the claim whose release failed is still taken");
  candado.liberar();
  assert.equal(tomados().length, 0, "the next call completes it by its token");
});

test("an import whose closing fails after the household is already the imported one says it is active and keeps the recovery point; one whose cleanup fails keeps its result", async () => {
  const origen = casaConGasto({ matar: true, concepto: "Importado inventado" });
  const a = casaConGasto();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: a.dir });
  const punteroAntes = leerPuntero(a.dir);
  const e = await importarDatos({ origen: origen.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  assert.match(e.message, /está activo/);
  assert.doesNotMatch(e.message, /No se cambió nada/);
  const activo = leerPuntero(a.dir);
  assert.notEqual(activo, punteroAntes, "the pointer names the imported household");
  assert.match(JSON.stringify(filas(contexto(a.dir).rutaLibro)), /Importado inventado/, "and the book it opens is the imported one");
  const diarios = readdirSync(a.dir, { recursive: true }).filter((r) => /\.finco-importar-[^/]*\/diario\.json$/.test(r));
  assert.equal(diarios.length, 1, "the recovery point keeps its journal");
  const puntoDe = join(a.dir, dirname(diarios[0]), "punto", "data");
  const ids = readdirSync(join(puntoDe, "restauracion"));
  assert.ok(ids.length > 0, "and the restore point it received");
  for (const id of ids) verificarPunto({ raizDatos: puntoDe, id });
  assert.equal(delActo("datos.importar").length, 0, "the import's own claims were released");

  const b = casaConGasto();
  const otro = casaConGasto();
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: b.dir });
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes(".finco-importar-")) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let r;
  try { r = await importarDatos({ origen: otro.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(r.ok, true);
  assert.equal(r.limpieza, false);
  assert.match(r.texto, /quedó algo temporal/);
  const r3 = await exportarDatos({ raiz: b.dir, destino: join(casa(), "b.zip"), ahora: AHORA });
  assert.equal(r3.ok, true, "the locks were released");
});

const conLiberacionFallida = async (raiz, f) => {
  const real = fs.renameSync, clave = claveDeRecurso(recursoDelHogar(raiz));
  let fallos = 0;
  fs.renameSync = (de, ...resto) => { if (fallos === 0 && String(de).includes(clave) && String(resto[0]).includes(".retirando-")) { fallos++; throw new Error("fallo simulado"); } return real(de, ...resto); };
  syncBuiltinESMExports();
  try { return await f(); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
};

test("an import whose lock release fails once says its cleanup is pending and leaves the exit hook to finish the release", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const antes = process.listeners("exit");
  const r = await conLiberacionFallida(b.dir, () => importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }));
  const nuevos = oyentesNuevos(antes);
  try {
    assert.equal(r.ok, true);
    assert.equal(r.limpieza, false);
    assert.match(r.texto, /sin limpiar/);
    assert.equal(nuevos.length, 1, "the exit hook stays armed while a claim is still taken");
    assert.ok(delActo("datos.importar").length > 0, "a claim of the import is still taken");
    nuevos[0]();
    assert.equal(delActo("datos.importar").length, 0, "the hook completes the release");
  } finally { for (const f of nuevos) process.removeListener("exit", f); }
});

test("an export that delivered its zip and then failed to release its locks keeps the zip, reports the locks pending and lets the exit hook finish", async () => {
  const a = casaConGasto({ unidad: true });
  const zip = join(casa(), "a.zip");
  const antes = process.listeners("exit");
  const r = await conLiberacionFallida(a.dir, () => exportarDatos({ raiz: a.dir, destino: zip, ahora: AHORA }));
  const nuevos = oyentesNuevos(antes);
  try {
    assert.equal(r.ok, true);
    assert.equal(r.sinLiberar, true);
    assert.ok(existsSync(zip), "the delivered copy stays");
    assert.equal(nuevos.length, 1);
    assert.ok(delActo("datos.exportar").length > 0, "the export's claim is still taken until the hook runs");
    nuevos[0]();
    assert.equal(delActo("datos.exportar").length, 0);
  } finally { for (const f of nuevos) process.removeListener("exit", f); }
});

test("a release that failed deleting its own leftover retries only that leftover and never moves the claim that took the path since", () => {
  const ruta = join(casa(), "uno"), clave = claveDeRecurso(ruta), autor = { quien: "titular", dispositivo: "mac" };
  const candado = tomarCandados([ruta], autor);
  const real = fs.rmSync;
  const restos = [];
  fs.rmSync = (r, ...resto) => { if (String(r).includes(".retirando-")) { restos.push(String(r)); throw new Error("sin permiso"); } return real(r, ...resto); };
  syncBuiltinESMExports();
  try { assert.throws(() => candado.liberar(), /sin permiso/); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  const sucesor = tomarCandados([ruta], autor);
  try {
    const token = inventarioDeCandados().find((c) => c.clave === clave).dueno.token;
    candado.liberar();
    assert.equal(inventarioDeCandados().find((c) => c.clave === clave)?.dueno?.token, token, "the successor's claim is where it was");
    assert.equal(existsSync(restos[0]), false, "the leftover was deleted by the retry");
  } finally { sucesor.liberar(); }
});

test("a source folder's receipt that grows after it was inspected is refused at the bytes confirmed, before it fills the new household", async () => {
  const origen = casaConGasto();
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  const real = fs.renameSync;
  fs.renameSync = (de, ...resto) => { if (String(de).endsWith("diario.tmp")) writeFileSync(origen.final, Buffer.alloc(3 * 2 ** 20, 7)); return real(de, ...resto); };
  syncBuiltinESMExports();
  let e, lecturas;
  try {
    lecturas = await lecturasPorRuta(async () => { e = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); });
  } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "datos-demasiado-grande");
  assert.ok((lecturas.get(origen.final) ?? 0) <= PDF.length, "no more than the confirmed size was read from it");
});

test("an import whose safety copy left a temporary folder behind says so in the result it returns", async () => {
  const origen = casaConGasto();
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const real = fs.rmSync;
  const propios = [];
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes("finco-exportar-")) { propios.push(String(ruta)); throw new Error("sin permiso"); } return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let r;
  try { r = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  try {
    assert.equal(r.ok, true);
    assert.equal(r.limpieza, false);
    assert.match(r.texto, /sin limpiar/);
  } finally { for (const p of propios) real(p, { recursive: true, force: true }); }
});

test("a file that appears in the source folder after its inspection is not copied, and the folder is refused", async () => {
  const origen = casaConGasto();
  const destino = destinoVacio();
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: destino });
  const nuevo = join(origen.ctx.dirDatos, "libro/recibos", `${"b".repeat(64)}.pdf`);
  const real = fs.renameSync;
  fs.renameSync = (de, ...resto) => { if (String(de).endsWith("diario.tmp")) writeFileSync(nuevo, Buffer.alloc(3 * 2 ** 20, 7)); return real(de, ...resto); };
  syncBuiltinESMExports();
  let e, lecturas;
  try {
    lecturas = await lecturasPorRuta(async () => { e = await importarDatos({ origen: origen.dir, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello }).then(() => null, (x) => x); });
  } finally { fs.renameSync = real; syncBuiltinESMExports(); }
  assert.equal(e?.codigo, "carpeta-no-coincide");
  assert.equal(lecturas.get(nuevo) ?? 0, 0, "none of it was read");
});

test("a receipt is private from its first write whatever mode its folder or zip source gives it, also under a restrictive process mask", async () => {
  const modoEnLaGeneracion = (destino) => {
    const ruta = readdirSync(join(destino, "hogares"), { recursive: true }).find((r) => /data\/libro\/recibos\/[0-9a-f]{64}\.pdf$/.test(r));
    return statSync(join(destino, "hogares", ruta)).mode & 0o777;
  };
  const importar = async (origen) => {
    const destino = destinoVacio();
    const vista = inspeccionarOrigen({ origen, raiz: destino });
    let modo;
    const mascara = process.umask(0o077);
    try { await importarDatos({ origen, raiz: destino, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alInstalar: () => { modo = modoEnLaGeneracion(destino); } } }); } finally { process.umask(mascara); }
    return modo;
  };
  const carpeta = casaConGasto();
  chmodSync(carpeta.final, 0o644);
  assert.equal(await importar(carpeta.dir), 0o600, "a folder source's receipt");
  assert.equal(statSync(carpeta.final).mode & 0o777, 0o644, "the source keeps its mode");
  const zip = await zipForjado((es) => es.map((e) => (/recibos\/[0-9a-f]{64}\.pdf$/.test(e.nombre) ? { ...e, modo: (e.modo & ~0o777) | 0o644 } : e)));
  assert.equal(await importar(zip), 0o600, "a zip source's receipt");
});

test("a pointer that is gone, unreadable or names a household the journal does not know keeps both households and the journal", async () => {
  const cambios = {
    "gone": (hacia) => rmSync(hacia, { force: true }),
    "unreadable": (hacia) => writeFileSync(hacia, "no es un identificador\n"),
    "unknown": (hacia) => writeFileSync(hacia, "11111111-1111-4111-8111-111111111111\n"),
  };
  for (const [nombre, dejar] of Object.entries(cambios)) {
    const origen = casaConGasto({ concepto: "Importado inventado" });
    const a = casaConGasto({ unidad: true });
    const vista = inspeccionarOrigen({ origen: origen.dir, raiz: a.dir });
    const renombrar = (_de, hacia) => { dejar(hacia); throw new Error("falla simulada"); };
    const e = await importarDatos({ origen: origen.dir, raiz: a.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { renombrar } }).then(() => null, (x) => x);
    assert.equal(e?.codigo, "datos-recuperacion-pendiente", nombre);
    assert.doesNotMatch(e.message, /No se cambió nada|no se reemplazó|está activo/, nombre);
    assert.equal(readdirSync(join(a.dir, "hogares")).length, 2, `${nombre}: the previous generation and the prepared one both stay`);
    assert.ok(readdirSync(a.dir, { recursive: true }).some((r) => /\.finco-importar-[^/]*\/diario\.json$/.test(r)), `${nombre}: the journal stays`);
  }
});

test("a failed import says what the safety copy did together with the household's state, and a cleanup failure after an error without a category of its own", async () => {
  const origen = casaConGasto({ concepto: "Importado inventado" });
  const b = casaConGasto({ unidad: true });
  const vista = inspeccionarOrigen({ origen: origen.dir, raiz: b.dir });
  const e = await importarDatos({ origen: origen.dir, raiz: b.dir, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos: { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } } }).then(() => null, (x) => x);
  assert.equal(e?.codigo, "datos-recuperacion-pendiente");
  assert.match(e.message, /está activo/);
  assert.match(e.message, /copia de seguridad/, "the saved copy is still said");

  const c = destinoVacio(), otro = casaConGasto();
  const vista2 = inspeccionarOrigen({ origen: otro.dir, raiz: c });
  const real = fs.rmSync;
  fs.rmSync = (ruta, ...resto) => { if (String(ruta).includes(".finco-importar-")) throw new Error("sin permiso"); return real(ruta, ...resto); };
  syncBuiltinESMExports();
  let f;
  try { f = await importarDatos({ origen: otro.dir, raiz: c, ahora: AHORA, comprobarApp: () => {}, sello: vista2.sello, ganchos: { alInstalar: () => { throw new Error("falla simulada"); } } }).then(() => null, (x) => x); } finally { fs.rmSync = real; syncBuiltinESMExports(); }
  assert.equal(f?.codigo, "datos-importacion-interrumpida");
  assert.match(f.message, /sin limpiar/);
  assert.doesNotMatch(f.message, /No se cambió nada/);
});
