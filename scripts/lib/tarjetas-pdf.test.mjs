// A PDF sent from «Tus tarjetas» (the clip, or «Subir el PDF» on a card): the captain's ask of FINC-369, part mensaje-y-subir.
//   · each received PDF arrives as a card naming its account and month, and says the PDF enters at the CFO's next pass if it
//     balances exactly, or waits on the Mac;
//   · the text typed beside it is that PDF's note: kept with it in the inbox, shown on its card, never sent to a model.
// Real children (`ordenar-estados`) over statements fabricated from tests/fixtures/pdf-estado in a temp tree; nothing real is read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { correr } from "./verificar-receptor.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BBVA = readFileSync(join(ROOT, "tests", "fixtures", "pdf-estado", "estado-bbva-sintetico.xhtml"), "utf8");
const bbva = (tok) => Buffer.from(pdfDeTexto(parseFixture(BBVA.replace(/ENE-2026/g, tok).replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}
    <word xMin="24.000000" yMin="40.000000" xMax="50.000000" yMax="49.000000">BBVA</word>
    <word xMin="56.000000" yMin="40.000000" xMax="90.000000" yMax="49.000000">Mexico</word>`))));

const FRONTERA = "----frontera-tarjetas";
/** The body a browser builds from the clip's form: its files and, when typed, the note. */
function multipart(archivos, nota) {
  const t = [];
  for (const a of archivos) t.push(Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="pdf"; filename="${a.nombre}"\r\nContent-Type: application/pdf\r\n\r\n`), a.bytes, Buffer.from("\r\n"));
  if (nota !== undefined) t.push(Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="nota"\r\n\r\n${nota}\r\n`));
  t.push(Buffer.from(`--${FRONTERA}--\r\n`));
  return { tipo: `multipart/form-data; boundary=${FRONTERA}`, cuerpo: Buffer.concat(t) };
}

function mundo() {
  const dir = mkdtempSync(join(tmpdir(), "tarjetas-pdf-"));
  const raiz = join(dir, "raiz");
  mkdirSync(join(raiz, "data", "estados_cuenta"), { recursive: true });
  const db = join(dir, "ledger.sqlite");
  const h = openLedger(db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  const llamadas = [];
  const ejecutar = (args, opciones) => { llamadas.push(args.map(String)); return correr(args, args[0]?.endsWith("ordenar-estados.mjs") ? { ...opciones, cwd: CWD_DE_PRUEBA } : opciones); };
  const ctx = { rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") }, raiz, hoy: "2026-11-24", apagar: () => {}, ejecutar };
  const enviar = (archivos, consulta = { desde: "tarjetas" }) => manejar({ metodo: "POST", ruta: RUTAS.estadosRecibirGuardar, consulta, cuerpo: {}, archivos, ctx });
  return { dir, bandeja: join(raiz, "data", "estados_cuenta", "_bandeja"), enviar, llamadas, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

const fichas = (html) => [...html.matchAll(/<article class="tj-tarjeta" data-recibido="(si|no)"[\s\S]*?<\/article>/g)].map((m) => ({ ok: m[1] === "si", html: m[0],
  titulo: /<h2 class="tj-titulo">([^<]*)<\/h2>/.exec(m[0])[1], nota: /data-nota>([^<]*)</.exec(m[0])?.[1] ?? null, linea: /<p class="tj-espera">([^<]*)<\/p>/.exec(m[0])[1] }));

test("a PDF sent from the cards arrives as a card with its account and month, its note, and what happens to it next", async () => {
  const m = mundo();
  try {
    const r = await m.enviar(multipart([{ nombre: "2026-01.pdf", bytes: bbva("ENE-2026") }], "el de enero, por si falta"));
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
    assert.match(r.cuerpo, /<title>Tus tarjetas<\/title>/, "the answer is drawn on «Tus tarjetas», not on «Tus estados de cuenta»");
    const [ficha, ...mas] = fichas(r.cuerpo);
    assert.deepEqual(mas, []);
    assert.equal(ficha.ok, true);
    assert.equal(ficha.titulo, "BBVA · ene 2026");
    assert.equal(ficha.nota, "Tu nota: el de enero, por si falta");
    assert.equal(ficha.linea, "Entra en la próxima pasada del CFO si cuadra exacto; si no, espera en tu Mac.");
    const guardados = readdirSync(m.bandeja).sort();
    assert.deepEqual(guardados, [".2026-01.pdf.nota", "2026-01.pdf"], "the note sits beside its PDF in the inbox");
    assert.equal(readFileSync(join(m.bandeja, ".2026-01.pdf.nota"), "utf8"), "el de enero, por si falta");
    assert.equal(statSync(join(m.bandeja, ".2026-01.pdf.nota")).mode & 0o777, 0o600, "private, like the PDF");
    assert.ok(m.llamadas.every((a) => /ordenar-estados/.test(a[0] ?? "")), "only the statement sorter ran: no model, no ingestion");
  } finally { m.cerrar(); }
});

test("a PDF with no note shows no note line; one that is not a PDF arrives as a card that says it did not arrive, and why", async () => {
  const m = mundo();
  try {
    const sola = fichas((await m.enviar(multipart([{ nombre: "2026-02.pdf", bytes: bbva("FEB-2026") }]))).cuerpo);
    assert.equal(sola.length, 1);
    assert.equal(sola[0].nota, null);
    assert.deepEqual(readdirSync(m.bandeja), ["2026-02.pdf"]);
    const mala = fichas((await m.enviar(multipart([{ nombre: "foto.pdf", bytes: Buffer.from("no soy un pdf") }], "mi nota"))).cuerpo);
    assert.equal(mala.length, 1);
    assert.equal(mala[0].ok, false);
    assert.equal(mala[0].titulo, "foto.pdf");
    assert.equal(mala[0].linea, "No se guardó: no es un PDF por dentro (el nombre no basta): no se copió.");
    assert.equal(mala[0].nota, null, "a note is kept only with a PDF that arrived");
    assert.deepEqual(readdirSync(m.bandeja), ["2026-02.pdf"]);
  } finally { m.cerrar(); }
});

test("the same endpoint without «desde=tarjetas» keeps answering on «Tus estados de cuenta»", async () => {
  const m = mundo();
  try {
    const r = await m.enviar(multipart([{ nombre: "2026-03.pdf", bytes: bbva("MAR-2026") }], "nota"), {});
    assert.equal(r.codigo, 200);
    assert.doesNotMatch(r.cuerpo, /<article class="tj-tarjeta"/);
    assert.match(r.cuerpo, /<title>finco · tus estados de cuenta/);
  } finally { m.cerrar(); }
});
