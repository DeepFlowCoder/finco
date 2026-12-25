// A burst of reads of «Tus estados de cuenta», from the task's intent: a burst of reads must start a bounded
// number of children. One read starts 2 node children; concurrent GETs of one household now share one read; a read that follows an act never joins one
// that started before it. The children are the real ones (`ordenar-estados --dry-run`, `cargar plan --json`) over
// an invented household; the spy only counts what the app asked `correr` to start.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { correr } from "./verificar-receptor.mjs";
import { leerBandeja } from "./app-local/rutas/bandeja.mjs";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { openLedger, migrate } from "./ledger.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BBVA = readFileSync(join(ROOT, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");

function hogar() {
  const dir = mkdtempSync(join(tmpdir(), "app-rafaga-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  mkdirSync(join(estados, "_bandeja"), { recursive: true });
  mkdirSync(join(estados, "bbva"), { recursive: true });
  writeFileSync(join(estados, "_bandeja", "recibido-2026-03.pdf"), pdfDeTexto(parseFixture(BBVA.replace(/ENE-2026/g, "MAR-2026"))));
  writeFileSync(join(estados, "bbva", "2026-01.pdf"), pdfDeTexto(parseFixture(BBVA)));
  const db = join(dir, "ledger.sqlite");
  const h = openLedger(db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  let hijos = 0;
  const ejecutar = (args, opciones) => {
    hijos++;
    return correr(args, args[0]?.endsWith("ordenar-estados.mjs") ? { ...opciones, cwd: CWD_DE_PRUEBA } : opciones);
  };
  const ctx = { raiz, rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") }, hoy: "2026-10-27", apagar: () => {}, ejecutar, via: "hogar" };
  return { ctx, ejecutar, hijos: () => hijos, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

test("one read of the page starts two children; four concurrent GETs share them and all four get the same answer", async () => {
  const h = hogar();
  try {
    const una = await leerBandeja(h.ctx, h.ejecutar, { compartida: true });
    assert.equal(h.hijos(), 2, "one read: the inbox listing and the load plan");
    const antes = h.hijos();
    const cuatro = await Promise.all(Array.from({ length: 4 }, () => leerBandeja(h.ctx, h.ejecutar, { compartida: true })));
    assert.equal(h.hijos() - antes, 2, "a burst of four starts the same two children");
    for (const r of cuatro) assert.deepEqual(r, una);
    assert.ok(una.filas?.length >= 1, "the read saw the statement on file");
  } finally { h.cerrar(); }
});

test("a read that is not the page's own GET never joins a read already running", async () => {
  const h = hogar();
  try {
    await Promise.all([leerBandeja(h.ctx, h.ejecutar, { compartida: true }), leerBandeja(h.ctx, h.ejecutar)]);
    assert.equal(h.hijos(), 4, "the second read follows an act and must see what it did: it starts its own children");
  } finally { h.cerrar(); }
});

test("once a shared read ends the next one reads again, and another household never joins it", async () => {
  const a = hogar();
  const b = hogar();
  try {
    await leerBandeja(a.ctx, a.ejecutar, { compartida: true });
    await leerBandeja(a.ctx, a.ejecutar, { compartida: true });
    assert.equal(a.hijos(), 4, "no stale cache: a later read looks at the files again");
    await Promise.all([leerBandeja(a.ctx, a.ejecutar, { compartida: true }), leerBandeja(b.ctx, b.ejecutar, { compartida: true })]);
    assert.equal(b.hijos(), 2, "the other household got its own read");
  } finally { a.cerrar(); b.cerrar(); }
});

test("a GET after an act never joins a shared read that started before the act", async () => {
  const h = hogar();
  try {
    const enVuelo = leerBandeja(h.ctx, h.ejecutar, { compartida: true });
    // An act: a POST of the statements page, refused for lack of its simulation, which is enough to be an act.
    const acto = await manejar({ metodo: "POST", ruta: RUTAS.bandejaCargarGuardar, consulta: {}, cuerpo: {}, ctx: h.ctx });
    assert.equal(acto.codigo, 400);
    const despues = leerBandeja(h.ctx, h.ejecutar, { compartida: true });
    await Promise.all([enVuelo, despues]);
    assert.equal(h.hijos(), 4, "the read after the act started its own children");
  } finally { h.cerrar(); }
});
