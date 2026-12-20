// La cadena ENTERA del detalle de transferencias (recibo 0327; las ENTRADAS y su remitente, 0332):
// fixture sintética → PDF (de texto y
// de IMAGEN) → `ingesta-pdf` → `sh ops/transferencias.sh rellenar [ya]` → libro → `categorizar`.
// Árbol y libro
// temporales vía `FC_RAIZ`/`FC_DB`; jamás `data/`.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const FIXTURE = join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-santander-debito-transferencia-detalle.xhtml");
const XHTML = readFileSync(FIXTURE, "utf8");
const TMP = mkdtempSync(join(tmpdir(), "transferencias-detalle-cli-"));
after(() => rmSync(TMP, { recursive: true, force: true }));
// The usage paths never touch a household; the launcher still resolves one first, and under `node --test` the tree is refused.
const ENTORNO_SIN_HOGAR = { ...process.env, FC_DB: join(TMP, "sin-uso.sqlite"), FC_RAIZ: join(TMP, "sin-uso") };

const CARPETA = "_cuentas/santander/sintetica";
const CLABE = ["0121", "8000", "1122", "3344", "56"].join("") + "78";
const RFC = ["QZXW", "800101", "AB9"].join("");
const RASTREO = ["MBAN", "0100", "2026", "0107", "4455"].join("");
// Lo que el documento imprime en el detalle y NINGUNA salida puede repetir (ni el nombre del archivo).
const CENTINELAS = ["PRUEBA", "SINTETICO", "XXXXXX4321", "4321", "ABC123XYZ", "RENTA", "DEPTO", "OTRA PERSONA", "MENSUAL",
  "12345", "XYZ12", "0001234", "TERCERA", "DEVOLUCION", "1,200.00", "2026-01-15.pdf", CLABE, RFC, RASTREO];
// El REMITENTE de la entrada, como nombre del hogar (centinela; el banco lo imprime sin acentos).
const REMITENTE_IMPRESO = ["XIMENA", "QZORRO", "VANTEK"];
const REMITENTE_DECLARADO = "Ximena Qzórro Vántek";
const CENTINELAS_NOMBRE = ["ximena", "qzorro", "qzórro", "vantek", "vántek"];

const tieneTesseract = spawnSync("tesseract", ["--version"]).status === 0 && spawnSync("pdftoppm", ["-v"]).status === 0;

/** Un árbol sintético con el estado en su carpeta y un libro donde ya se ingirió. */
function arbolIngerido(nombre, { xhtml = XHTML, imagen = false, carpeta = CARPETA } = {}) {
  const raiz = join(TMP, nombre);
  const dir = join(raiz, "data", "estados_cuenta", carpeta);
  mkdirSync(dir, { recursive: true });
  const fixture = join(raiz, `${carpeta.replaceAll("/", "-")}.xhtml`);
  writeFileSync(fixture, xhtml);
  const pdf = join(dir, "2026-01-15.pdf");
  const g = spawnSync("node", [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), fixture, pdf, ...(imagen ? ["--imagen"] : [])], { encoding: "utf8" });
  assert.equal(g.status, 0, g.stderr);
  const db = join(raiz, "ledger.sqlite");
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"), "--file", pdf, "--institucion", carpeta,
    "--periodo", "2026-01", "--db", db, ...(imagen ? ["--ocr"] : [])], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  return { raiz, db, salidaIngesta: `${r.stdout}${r.stderr}` };
}

const atajo = ({ raiz, db }, ...a) => {
  const r = spawnSync("sh", ["ops/transferencias.sh", ...a], {
    cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_DB: db, FC_RAIZ: join(raiz, "data", "estados_cuenta") },
  });
  return { ...r, salida: `${r.stdout}${r.stderr}` };
};

function leer(db, sql) {
  const h = new DatabaseSync(db, { readOnly: true });
  try { return h.prepare(sql).all().map((x) => ({ ...x })); } finally { h.close(); }
}
const detalles = (db) => leer(db, `SELECT t.ordinal, d.banco, d.terminacion, d.beneficiario, d.concepto, d.con_rastreo, d.lectura, d.fuente, d.lado
  FROM transferencia_detalle d JOIN transaccion t ON t.estado_id = d.estado_id AND t.linea_hash = d.linea_hash ORDER BY t.ordinal`);
const movimientos = (db) => leer(db, "SELECT ordinal, fecha, descripcion, monto_centavos, linea_hash FROM transaccion ORDER BY ordinal");
/** Lo que el libro tenía ANTES de este PR: los movimientos, sin una sola fila de detalle. */
function comoAntes(db) {
  const h = new DatabaseSync(db);
  try { h.exec("DELETE FROM transferencia_detalle"); } finally { h.close(); }
}

const ESPERADO_TEXTO = [
  { ordinal: 1, banco: "BANCO SINTETICO", terminacion: "4321", beneficiario: "PERSONA DE PRUEBA", concepto: "RENTA DEPTO", con_rastreo: 1, lado: "salida" },
  { ordinal: 2, banco: null, terminacion: null, beneficiario: null, concepto: "TRANSFERENCIA A OTRA PERSONA", con_rastreo: 0, lado: "salida" },
  { ordinal: 3, banco: null, terminacion: null, beneficiario: null, concepto: "PAGO MENSUAL", con_rastreo: 0, lado: "salida" },
  // La ENTRADA (recibo 0332): «RECIBIDO DE» es el banco de quien manda; «DEL CLIENTE», el remitente.
  { ordinal: 5, banco: "BANCO SINTETICO", terminacion: null, beneficiario: "TERCERA PERSONA SINTETICA", concepto: "DEVOLUCION", con_rastreo: 0, lado: "entrada" },
];

test("§TDC-1 — relleno sobre lo ya ingerido: el dry-run CUENTA y no escribe; «ya» escribe; otra vez no duplica", () => {
  const a = arbolIngerido("relleno");
  comoAntes(a.db);
  const antes = movimientos(a.db);

  const seco = atajo(a, "rellenar");
  assert.equal(seco.status, 0, seco.salida);
  assert.match(seco.stdout, /DRY-RUN/);
  assert.match(seco.stdout, /estados 1 · con PDF 1 · texto 1 · OCR 0/);
  assert.match(seco.stdout, /transferencias con detalle en el papel: 4/);
  assert.match(seco.stdout, /casadas con su movimiento: 4 \(salidas 3 · entradas 1\)/);
  assert.match(seco.stdout, /con banco 2 · cuenta 1 · beneficiario 2/);
  assert.match(seco.stdout, /con concepto 4 · con rastreo 1/);
  assert.doesNotMatch(seco.stdout, /sin casar/);
  assert.equal(detalles(a.db).length, 0, "el dry-run no escribió");

  const ya = atajo(a, "rellenar", "ya");
  assert.equal(ya.status, 0, ya.salida);
  assert.match(ya.stdout, /ESCRITO/);
  assert.match(ya.stdout, /filas nuevas: 4/);
  assert.deepEqual(detalles(a.db), ESPERADO_TEXTO.map((d) => ({ ...d, lectura: "texto", fuente: "relleno" })));

  const otra = atajo(a, "rellenar", "ya");
  assert.equal(otra.status, 0, otra.salida);
  assert.match(otra.stdout, /filas nuevas: 0/, "idempotente");
  assert.match(otra.stdout, /estados que ya tenían detalle: 1/);
  assert.equal(detalles(a.db).length, 4);

  assert.deepEqual(movimientos(a.db), antes, "IDENTIDAD: descripción y linea_hash del libro, intactos");
});

test("§TDC-2 — el relleno no pisa lo que la ingesta ya guardó", () => {
  const a = arbolIngerido("no-pisa");
  const r = atajo(a, "rellenar", "ya");
  assert.equal(r.status, 0, r.salida);
  assert.match(r.stdout, /filas nuevas: 0/);
  assert.deepEqual(detalles(a.db), ESPERADO_TEXTO.map((d) => ({ ...d, lectura: "texto", fuente: "ingesta" })));
});

test("§TDC-3 — FUGA: ni la ingesta ni el relleno imprimen nada del detalle, con la CLABE, el RFC y el rastreo de forma real", () => {
  const cruda = XHTML.replace(">XXXXXX4321<", `>${CLABE}<`).replace(">XYZ12<", `>${RFC}<`).replace(">ABC123XYZ<", `>${RASTREO}<`);
  const a = arbolIngerido("fuga", { xhtml: cruda });
  comoAntes(a.db);
  const salidas = [a.salidaIngesta, atajo(a, "rellenar").salida, atajo(a, "rellenar", "ya").salida, atajo(a, "ayuda").salida];
  for (const s of salidas) for (const c of CENTINELAS) assert.ok(!s.includes(c), `una salida lleva un centinela (${c.length} caracteres)`);
  const libro = JSON.stringify(leer(a.db, "SELECT * FROM transferencia_detalle"));
  assert.ok(libro.includes("5678"), "control: la terminación SÍ se guardó");
  for (const no of [CLABE, CLABE.slice(0, 14), RFC, RASTREO]) assert.ok(!libro.includes(no), "la cuenta entera, el RFC y el rastreo no se guardan");
});

test("§TDC-4 — uso: un subcomando desconocido o una bandera desconocida es exit 2, y sin libro es exit 1", () => {
  assert.equal(spawnSync("sh", ["ops/transferencias.sh", "otra"], { cwd: RAIZ, env: ENTORNO_SIN_HOGAR }).status, 2);
  assert.equal(spawnSync("sh", ["ops/transferencias.sh", "rellenar", "quizas"], { cwd: RAIZ, env: ENTORNO_SIN_HOGAR }).status, 2);
  const r = spawnSync(process.execPath, ["scripts/transferencias-detalle.mjs", "--bd", "x"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--bd/);
  const sinLibro = spawnSync(process.execPath, ["scripts/transferencias-detalle.mjs", "--db", join(TMP, "no-existe.sqlite")], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(sinLibro.status, 1);
  assert.match(sinLibro.stderr, /ledger-ausente/);
});

test("§TDC-5 — carril OCR (PDF de IMAGEN): la ingesta y el relleno leen las dos puntas, marcadas `ocr`", { skip: !tieneTesseract && "falta tesseract/pdftoppm" }, () => {
  const a = arbolIngerido("ocr", { imagen: true });
  assert.match(a.salidaIngesta, /transferencias con detalle: 4 de 4 \(salidas 3 · entradas 1\)/);
  const ingeridos = detalles(a.db);
  comoAntes(a.db);
  const antes = movimientos(a.db);
  const r = atajo(a, "rellenar", "ya");
  assert.equal(r.status, 0, r.salida);
  assert.match(r.stdout, /texto 0 · OCR 1/);
  assert.match(r.stdout, /filas nuevas: 4/);
  const rellenos = detalles(a.db);
  assert.deepEqual(rellenos.map(({ fuente, ...d }) => d), ingeridos.map(({ fuente, ...d }) => d), "el relleno lee lo mismo que la ingesta");
  for (const d of rellenos) assert.equal(d.lectura, "ocr");
  // Las dos formas, por OCR: la completa trae los cuatro datos; las otras dos salidas, sólo concepto.
  assert.equal(rellenos[0].terminacion, "4321");
  assert.equal(rellenos[0].con_rastreo, 1);
  for (const k of ["banco", "beneficiario", "concepto"]) assert.ok(rellenos[0][k], `la forma completa trae ${k}`);
  for (const d of rellenos.slice(1, 3)) {
    assert.ok(d.concepto, "la forma sólo-concepto trae su concepto");
    assert.equal(d.terminacion, null);
    assert.equal(d.beneficiario, null);
    assert.equal(d.lado, "salida");
  }
  // La ENTRADA por OCR: el remitente («DEL CLIENTE») y su banco («RECIBIDO DE»), con su lado.
  assert.equal(rellenos[3].lado, "entrada");
  assert.ok(rellenos[3].beneficiario, "la entrada trae a su remitente");
  assert.ok(rellenos[3].banco, "la entrada trae el banco de quien manda");
  assert.deepEqual(movimientos(a.db), antes, "IDENTIDAD por OCR también");
  for (const c of CENTINELAS) assert.ok(!`${a.salidaIngesta}${r.salida}`.includes(c), `FUGA por OCR (${c.length} caracteres)`);
});

// La MISMA fixture con el nombre centinela en el renglón `DEL CLIENTE` de la entrada (la cadena del
// informe: el nombre está en el PDF, debajo del abono).
const CON_REMITENTE = XHTML
  .replace('<word xMin="241.000000" yMin="132.000000" xMax="280.200000" yMax="141.000000">TERCERA</word>', '<word xMin="241.000000" yMin="132.000000" xMax="280.200000" yMax="141.000000">XIMENA</word>')
  .replace('<word xMin="285.200000" yMin="132.000000" xMax="324.400000" yMax="141.000000">PERSONA</word>', '<word xMin="285.200000" yMin="132.000000" xMax="324.400000" yMax="141.000000">QZORRO</word>')
  .replace('<word xMin="329.400000" yMin="132.000000" xMax="379.800000" yMax="141.000000">SINTETICA</word>', '<word xMin="329.400000" yMin="132.000000" xMax="379.800000" yMax="141.000000">VANTEK</word>');

test("§TDC-6 — la ENTRADA cuyo remitente eres tú («DEL CLIENTE» = tu nombre) se reconoce como regreso A TI MISMO; FUGA: tu nombre no sale", () => {
  assert.notEqual(CON_REMITENTE, XHTML, "control: la variante sí cambia el renglón DEL CLIENTE");
  const a = arbolIngerido("remitente", { xhtml: CON_REMITENTE });
  assert.match(a.salidaIngesta, /transferencias con detalle: 4 de 4 \(salidas 3 · entradas 1\)/);
  const det = detalles(a.db).find((d) => d.lado === "entrada");
  assert.equal(det.beneficiario, REMITENTE_IMPRESO.join(" "), "el remitente quedó en el libro, como el beneficiario de una salida");
  // Tu nombre se declara por la puerta de siempre (STDIN, contra el participante del modelo).
  const h = new DatabaseSync(a.db);
  try { h.prepare("INSERT INTO participante (nombre, sesion_id) VALUES ('Centinela', 'sintetica')").run(); } finally { h.close(); }
  const local = join(a.raiz, "local.json");
  const store = join(a.raiz, "recl.json");
  const decl = spawnSync(process.execPath, [join(RAIZ, "scripts", "categorizacion-local.mjs"), "nombre-propio", "--db", a.db, "--local", local, "--hoy", "2026-10-14", "--confirmar"],
    { cwd: RAIZ, encoding: "utf8", input: `${REMITENTE_DECLARADO}\n` });
  assert.equal(decl.status, 0, `${decl.stdout}${decl.stderr}`);
  assert.match(decl.stdout, /casa con 0 transferencia\(s\) de salida y 1 entrada\(s\)/, "la simulación cuenta la entrada por su remitente");
  const correr = (...extra) => spawnSync(process.execPath, [join(RAIZ, "scripts", "categorizar.mjs"), "--db", a.db, "--local", local, "--reclasificaciones", store, ...extra], { cwd: RAIZ, encoding: "utf8" });
  const p = correr("--dry-run");
  assert.equal(p.status, 0, `${p.stdout}${p.stderr}`);
  assert.match(p.stdout, /\n {2}1 entrada\(s\) desde ti mismo \(por tu nombre\): traspaso, no ingreso\n/);
  assert.match(p.stdout, /en otro campo: 1 abono\(s\) con detalle de transferencia en el libro · 1 con tu nombre sólo ahí/);
  const j = correr("--dry-run", "--json");
  assert.equal(j.status, 0, `${j.stdout}${j.stderr}`);
  assert.equal(JSON.parse(j.stdout).estructura.destino.entradasPropias, 1);
  // FUGA: tu nombre (en ninguna caja ni con acentos) no está en NINGUNA salida.
  for (const s of [a.salidaIngesta, `${decl.stdout}${decl.stderr}`, `${p.stdout}${p.stderr}`, `${j.stdout}${j.stderr}`]) {
    for (const c of CENTINELAS_NOMBRE) assert.ok(!s.toLowerCase().includes(c), `una salida lleva «${c}»`);
  }
});

test("§TDC-7 — las DOS cuentas de débito: el relleno lee la cola de la entrada en las dos carpetas", () => {
  const variante = XHTML.replace(">1000001<", ">1000099<"); // otra huella: el libro no admite dos estados con la misma
  assert.notEqual(variante, XHTML, "control: la variante sí cambia el archivo");
  const a = arbolIngerido("dos-carpetas", { carpeta: "_cuentas/santander/sintetica" });
  const dir2 = join(a.raiz, "data", "estados_cuenta", "_cuentas/santander/sintetica-dos");
  mkdirSync(dir2, { recursive: true });
  const fix2 = join(a.raiz, "fixture-2.xhtml");
  writeFileSync(fix2, variante);
  const g = spawnSync("node", [join(RAIZ, "tests", "herramientas", "fixture-a-pdf.mjs"), fix2, join(dir2, "2026-01-15.pdf")], { encoding: "utf8" });
  assert.equal(g.status, 0, g.stderr);
  const r2 = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"), "--file", join(dir2, "2026-01-15.pdf"),
    "--institucion", "_cuentas/santander/sintetica-dos", "--periodo", "2026-01", "--db", a.db], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(r2.status, 0, `${r2.stdout}${r2.stderr}`);
  assert.match(`${r2.stdout}${r2.stderr}`, /transferencias con detalle: 4 de 4 \(salidas 3 · entradas 1\)/, "la segunda carpeta también la lee la ingesta");
  const seco = atajo({ raiz: a.raiz, db: a.db }, "rellenar");
  assert.equal(seco.status, 0, seco.salida);
  for (const carpeta of ["_cuentas/santander/sintetica\n", "_cuentas/santander/sintetica-dos\n"]) {
    assert.match(seco.stdout, new RegExp(`  ${carpeta.replace(/[/.]/g, "\\$&")}    estados 1[\\s\\S]*?casadas con su movimiento: 4 \\(salidas 3 · entradas 1\\)`), `la cola de la entrada se lee en ${carpeta.trim()}`);
  }
});
