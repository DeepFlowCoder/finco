// tanda: rapida
// El DETALLE de una transferencia — de SALIDA (recibo 0327; PR-4 del informe del lado contradicho) y de
// ENTRADA (recibo 0332: el remitente se guarda como el beneficiario, con su `lado`, migración 0044):
// el lector de `santander-débito` lee los renglones que el estado imprime DEBAJO del movimiento
// (`ENVIADO A …`, `RECIBIDO DE …`, `… CUENTA …`, `AL/DEL CLIENTE …`, `CONCEPTO …`) a una tabla aparte,
// minimizada, y NUNCA toca `descripcion` ni `linea_hash`.
//
// TODO el material es SINTÉTICO. La cuenta de 18 dígitos y el RFC con forma real se ARMAN acá (el
// gate de privacidad no puede saber que son inventados si están escritos en un archivo trackeado).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, extraerMovimientos, PERFILES } from "./pdf-estado.mjs";
import { movimientosConCola, sondearEstado } from "./sondeo-transferencias.mjs";
import {
  detalleDeCola, renglonDeDetalle, detallesDelEstado, detallesParaFilas, casarConElLibro,
  PERFIL_CON_DETALLE, MOTIVOS_DETALLE,
} from "./transferencia-detalle.mjs";
import { openLedger, migrate, insertEstado, insertTransacciones, insertDetallesDeTransferencia, borrarEstado } from "./ledger.mjs";
import { lineHash } from "./ingesta.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const MIGRATIONS = join(RAIZ, "db", "migrations");
const FIXTURE = join(RAIZ, "tests", "fixtures", "pdf-estado", "estado-santander-debito-transferencia-detalle.xhtml");
const XHTML = readFileSync(FIXTURE, "utf8");
const debito = () => PERFILES["santander-débito"];
const TMP = mkdtempSync(join(tmpdir(), "transferencia-detalle-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

// Armados en tiempo de prueba: ninguna línea trackeada lleva la forma entera.
const CLABE = ["0121", "8000", "1122", "3344", "56"].join("") + "78"; // 18 dígitos, termina en 5678
const RFC = ["QZXW", "800101", "AB9"].join("");
const RASTREO = ["MBAN", "0100", "2026", "0107", "4455"].join("");

const t = (s) => s.split(" ");

// ── 1 · EL RENGLÓN: qué es cada uno, con el vocabulario que el sondeo contó ─────────────────

test("§TD-1 — cada FORMA que el sondeo contó en estados reales se reconoce", () => {
  assert.deepEqual(renglonDeDetalle(t("ENVIADO A BANCO SINTETICO")), { tipo: "banco", valor: "BANCO SINTETICO" });
  assert.deepEqual(renglonDeDetalle(t("RECIBIDO DE BANCO SINTETICO")), { tipo: "banco", valor: "BANCO SINTETICO" }, "la ENTRADA: el banco de quien manda (0332)");
  assert.deepEqual(renglonDeDetalle(t("RECIBIDO BANCO SINTETICO")), null, "«recibido» sin «de» no es un banco");
  assert.deepEqual(renglonDeDetalle(t("DE LA CUENTA XXXXXX4321")), { tipo: "cuenta", valor: "4321" }, "la cuenta de quien manda: la terminación y nada más");
  assert.deepEqual(renglonDeDetalle(t("DEL CLIENTE TERCERA PERSONA SINTETICA")), { tipo: "beneficiario", valor: "TERCERA PERSONA SINTETICA" }, "«del cliente» = el remitente");
  assert.deepEqual(renglonDeDetalle(t("ALA CUENTA XXXXXX4321")), { tipo: "cuenta", valor: "4321" }); // «· cuenta #»
  assert.deepEqual(renglonDeDetalle(t("A LA CUENTA XXXXXX4321")), { tipo: "cuenta", valor: "4321" });
  assert.deepEqual(renglonDeDetalle(t("AL CLIENTE PERSONA DE PRUEBA (1)")), { tipo: "beneficiario", valor: "PERSONA DE PRUEBA" });
  assert.deepEqual(renglonDeDetalle(t("AL CLIENTE PERSONA SINTETICA 1")), { tipo: "beneficiario", valor: "PERSONA SINTETICA" }); // «al cliente · #»
  assert.deepEqual(renglonDeDetalle(t("(1) DATO NO VERIFICADO POR ESTA INSTITUCION")), { tipo: "aviso", valor: null });
  assert.deepEqual(renglonDeDetalle(t("CLAVE DE RASTREO ABC123XYZ")), { tipo: "rastreo", valor: null });
  assert.deepEqual(renglonDeDetalle(t("REF 0001234")), { tipo: "referencia", valor: null });
  assert.deepEqual(renglonDeDetalle(t("0.00 IVA 0.00 REF 77")), { tipo: "referencia", valor: null }); // «# iva # ref #»
  assert.deepEqual(renglonDeDetalle(t(`RFC ${RFC} IVA 0.00 REF 77`)), { tipo: "referencia", valor: null });
  assert.deepEqual(renglonDeDetalle(t("CONCEPTO TRANSFERENCIA A OTRA PERSONA")), { tipo: "concepto", valor: "TRANSFERENCIA A OTRA PERSONA" });
  assert.deepEqual(renglonDeDetalle(t("CONCEPTO RENTA 7")), { tipo: "concepto", valor: "RENTA 7" }); // «concepto · #»
  assert.equal(renglonDeDetalle(t("PAGINA 2 DE 3")), null);
  assert.equal(renglonDeDetalle(t("ESTADO DE CUENTA")), null);
});

test("§TD-2 — MINIMIZACIÓN: de la cuenta sólo 4 dígitos; el RFC y el rastreo no salen; un número largo no entra al concepto", () => {
  assert.deepEqual(renglonDeDetalle(t(`A LA CUENTA ${CLABE}`)), { tipo: "cuenta", valor: "5678" });
  assert.deepEqual(renglonDeDetalle(t(`A LA CUENTA ${CLABE.slice(0, 9)} ${CLABE.slice(9)}`)), { tipo: "cuenta", valor: "5678" },
    "una CLABE que el OCR partió en dos sigue dando SU terminación");
  assert.deepEqual(renglonDeDetalle(t("A LA CUENTA 12")), { tipo: "cuenta", valor: null }, "con menos de 4 dígitos no hay terminación");
  assert.deepEqual(renglonDeDetalle(t(`CONCEPTO PAGO ${CLABE.slice(0, 10)} MENSUAL`)), { tipo: "concepto", valor: "PAGO MENSUAL" });
  assert.deepEqual(renglonDeDetalle(t("AL CLIENTE PERSONA 0123 SINTETICA")), { tipo: "beneficiario", valor: "PERSONA SINTETICA" });
  const d = detalleDeCola([t(`A LA CUENTA ${CLABE}`), t(`CLAVE DE RASTREO ${RASTREO}`), t(`RFC ${RFC} IVA 0.00 REF 77`), t("CONCEPTO RENTA")]);
  const json = JSON.stringify(d);
  for (const fuga of [CLABE, CLABE.slice(0, 14), RFC, RASTREO, "0.00"]) assert.ok(!json.includes(fuga), `el detalle no lleva ${fuga.length} caracteres de lo que no se guarda`);
  assert.deepEqual(d, { banco: null, terminacion: "5678", beneficiario: null, concepto: "RENTA", con_rastreo: 1 });
});

// ── 2 · LA COLA ENTERA: las dos formas, y dónde termina el bloque ───────────────────────────

test("§TD-3 — la forma COMPLETA da banco, terminación, beneficiario, concepto y la existencia del rastreo", () => {
  const cola = ["ENVIADO A BANCO SINTETICO", "ALA CUENTA XXXXXX4321", "AL CLIENTE PERSONA DE PRUEBA (1)",
    "(1) DATO NO VERIFICADO POR ESTA INSTITUCION", "CLAVE DE RASTREO ABC123XYZ", "REF 0001234",
    "CONCEPTO RENTA DEPTO", "RFC XYZ12 IVA 0.00 REF 77"].map(t);
  assert.deepEqual(detalleDeCola(cola),
    { banco: "BANCO SINTETICO", terminacion: "4321", beneficiario: "PERSONA DE PRUEBA", concepto: "RENTA DEPTO", con_rastreo: 1 });
});

test("§TD-4 — la forma SÓLO CONCEPTO da el concepto y nada más", () => {
  assert.deepEqual(detalleDeCola([t("CONCEPTO TRANSFERENCIA A OTRA PERSONA")]),
    { banco: null, terminacion: null, beneficiario: null, concepto: "TRANSFERENCIA A OTRA PERSONA", con_rastreo: 0 });
});

test("§TD-5 — el bloque TERMINA en el primer renglón que no es detalle: el pie de página no da una cuenta", () => {
  const d = detalleDeCola([t("CONCEPTO PAGO MENSUAL"), t("PAGINA 2 DE 3"), t("CUENTA XXXXXX9999")]);
  assert.equal(d.terminacion, null, "la cuenta del pie de página no es la del destino");
  assert.equal(d.concepto, "PAGO MENSUAL");
  assert.equal(detalleDeCola([t("PAGINA 2 DE 3"), t("CONCEPTO RENTA")]), null, "un renglón ajeno ARRIBA cierra el bloque antes de empezar");
});

test("§TD-6 — gana el PRIMER renglón de cada clase; sin dato no hay detalle (el rastreo solo no es uno)", () => {
  const d = detalleDeCola([t("CONCEPTO PRIMERO"), t("CONCEPTO SEGUNDO")]);
  assert.equal(d.concepto, "PRIMERO");
  assert.equal(detalleDeCola([t("CLAVE DE RASTREO ABC123XYZ"), t("REF 0001234")]), null);
  assert.equal(detalleDeCola([]), null);
});

// ── 3 · EL ESTADO ENTERO: las transferencias de AMBOS lados, por su `ref` ────────────────────

test("§TD-7 — en el estado sintético: las tres SALIDAS y la ENTRADA traen su detalle, cada una con su lado; la compra y la nómina no", () => {
  const paginas = parsePaginas(XHTML);
  const d = detallesDelEstado(paginas, { perfil: debito() });
  assert.equal(d.ok, true);
  assert.deepEqual([...d.porRef.keys()], ["p2:3", "p2:12", "p2:14", "p3:4"]);
  assert.deepEqual(d.porRef.get("p2:3").detalle,
    { banco: "BANCO SINTETICO", terminacion: "4321", beneficiario: "PERSONA DE PRUEBA", concepto: "RENTA DEPTO", con_rastreo: 1 });
  assert.deepEqual(d.porRef.get("p2:12").detalle,
    { banco: null, terminacion: null, beneficiario: null, concepto: "TRANSFERENCIA A OTRA PERSONA", con_rastreo: 0 });
  assert.deepEqual(d.porRef.get("p2:14").detalle,
    { banco: null, terminacion: null, beneficiario: null, concepto: "PAGO MENSUAL", con_rastreo: 0 },
    "el 12345 no entra al concepto, y la cuenta del pie de página no es la del destino");
  assert.deepEqual(d.porRef.get("p3:4").detalle,
    { banco: "BANCO SINTETICO", terminacion: null, beneficiario: "TERCERA PERSONA SINTETICA", concepto: "DEVOLUCION", con_rastreo: 0 },
    "la entrada: «RECIBIDO DE» es el banco de quien manda y «DEL CLIENTE» el remitente (recibo 0332)");
  assert.deepEqual([...d.porRef.values()].map((v) => v.lado), ["salida", "salida", "salida", "entrada"], "cada detalle dice de qué punta cayó");
  assert.equal(d.salidas, 3, "las tres salidas con forma de transferencia");
  assert.equal(d.entradas, 1, "y la entrada con forma de transferencia");
});

test("§TD-8 — la cola es la MISMA que midió el sondeo (una definición, `movimientosConCola`)", () => {
  const paginas = parsePaginas(XHTML);
  const p = debito();
  const cols = p.calibrar(paginas);
  const { movimientos } = movimientosConCola(paginas, { perfil: p, cols, limite: p.limiteDeDetalle(paginas) });
  const r = extraerMovimientos(paginas, { perfil: p, periodo: "2026-01" });
  assert.deepEqual(movimientos.map((m) => m.ref), r.filas.map((f) => f.ref), "los mismos movimientos, con la misma ref, que el lector");
  const censo = sondearEstado(paginas, { perfil: p });
  assert.equal(censo.grupos.salida.con_cola, 3);
});

test("§TD-9 — fail-closed: otro perfil o sin columnas se NIEGA nombrado, no se contesta «sin detalle»", () => {
  const paginas = parsePaginas(XHTML);
  assert.equal(PERFIL_CON_DETALLE, "santander-débito");
  assert.deepEqual(detallesDelEstado(paginas, { perfil: PERFILES.bbva }), { ok: false, motivo: MOTIVOS_DETALLE.PERFIL_FUERA_DE_ALCANCE });
  const sinEncabezado = parsePaginas(XHTML.replaceAll(">RETIRO<", ">OTRA<"));
  assert.equal(detallesDelEstado(sinEncabezado, { perfil: debito() }).ok, false);
});

test("§TD-10 — se ata a la FILA por su ref y sólo si la fila es la misma: descripción e importe", () => {
  const paginas = parsePaginas(XHTML);
  const r = extraerMovimientos(paginas, { perfil: debito(), periodo: "2026-01" });
  const ok = detallesParaFilas(paginas, r.filas, { perfil: debito() });
  assert.deepEqual(ok.pares.map((p) => p.i), [1, 2, 3, 5]);
  assert.deepEqual(ok.pares.map((p) => p.lado), ["salida", "salida", "salida", "entrada"]);
  assert.equal(ok.sin_casar, 0);
  // Otra lectura le cambió la descripción a una fila (p. ej. el árbitro adoptó al segundo lector):
  // su detalle NO se ata a ciegas por la ref.
  const otras = r.filas.map((f, i) => (i === 1 ? { ...f, descripcion: `${f.descripcion} X` } : f));
  const mal = detallesParaFilas(paginas, otras, { perfil: debito() });
  assert.deepEqual(mal.pares.map((p) => p.i), [2, 3, 5]);
  assert.equal(mal.sin_casar, 1);
});

test("§TD-11 — el relleno casa por (fecha, descripción, importe) contra el libro: único o nada", () => {
  const paginas = parsePaginas(XHTML);
  const r = extraerMovimientos(paginas, { perfil: debito(), periodo: "2026-01" });
  const { pares } = detallesParaFilas(paginas, r.filas, { perfil: debito() });
  const libro = r.filas.map((f, i) => ({ fecha: f.fecha, descripcion: f.descripcion, monto_centavos: f.monto_centavos, linea_hash: `h${i}` }));
  const c = casarConElLibro(pares, r.filas, libro);
  assert.deepEqual(c.casados.map((x) => x.linea_hash), ["h1", "h2", "h3", "h5"]);
  assert.deepEqual(c.casados.map((x) => x.lado), ["salida", "salida", "salida", "entrada"], "el lado viaja al libro");
  assert.equal(c.sin_casar, 0);
  assert.equal(c.ambiguos, 0);
  // Un ordinal corrido (una fila reinstalada antes) no rompe el casamiento: la llave no lo lleva.
  const corrido = [{ fecha: "2026-01-01", descripcion: "OTRA", monto_centavos: -1, linea_hash: "x" }, ...libro];
  assert.equal(casarConElLibro(pares, r.filas, corrido).casados.length, 4);
  // Dos filas del libro con la misma llave: no se elige una.
  const doble = [...libro, { ...libro[2], linea_hash: "otra" }];
  const cd = casarConElLibro(pares, r.filas, doble);
  assert.equal(cd.ambiguos, 1);
  assert.deepEqual(cd.casados.map((x) => x.linea_hash), ["h1", "h3", "h5"]);
  assert.equal(casarConElLibro(pares, r.filas, []).sin_casar, 4);
});

// ── 4 · EL LIBRO: la tabla minimizada por construcción ───────────────────────────────────────

function libroCon(filas, sha = "a".repeat(64)) {
  const db = openLedger(join(mkdtempSync(join(TMP, "libro-")), "ledger.sqlite"));
  migrate(db, MIGRATIONS);
  const id = insertEstado(db, { institucion: "_cuentas/santander/sintetica", periodo: "2026-01", archivo: "x.pdf", origen_sha256: sha, formato: "pdf", ingerido_en: "2026-02-01T00:00:00Z" });
  insertTransacciones(db, id, filas, sha);
  return { db, id, sha };
}
const FILA = { fecha: "2026-01-07", descripcion: "PAGO TRANSFERENCIA SPEI HORA 10:11:12", monto_centavos: -120000, moneda: "MXN" };
const DET = { banco: "BANCO SINTETICO", terminacion: "4321", beneficiario: "PERSONA DE PRUEBA", concepto: "RENTA", con_rastreo: 1 };

test("§TD-12 — el CHECK hace la minimización estructural: una cuenta entera o de 5 dígitos LANZA", () => {
  const { db, id, sha } = libroCon([FILA]);
  try {
    const h = lineHash(sha, FILA, 0);
    for (const terminacion of [CLABE, "56789", "12a4", "123"]) {
      assert.throws(() => insertDetallesDeTransferencia(db, id, [{ linea_hash: h, ...DET, terminacion }], { fuente: "ingesta", lectura: "texto" }),
        /CHECK constraint failed/, `terminación de ${terminacion.length} caracteres`);
    }
    assert.throws(() => insertDetallesDeTransferencia(db, id, [{ linea_hash: h, banco: null, terminacion: null, beneficiario: null, concepto: null, con_rastreo: 1 }], { fuente: "ingesta", lectura: "texto" }),
      /CHECK constraint failed/, "una fila sin ningún dato no se guarda");
    assert.throws(() => insertDetallesDeTransferencia(db, id, [{ linea_hash: h, ...DET, lado: "medio" }], { fuente: "ingesta", lectura: "texto" }),
      /CHECK constraint failed/, "el lado es una clase CERRADA (0044): «salida» o «entrada»");
    const cols = db.prepare("PRAGMA table_info(transferencia_detalle)").all().map((c) => c.name);
    for (const no of ["rfc", "clave_rastreo", "rastreo", "cuenta", "clabe", "descripcion"]) assert.ok(!cols.includes(no), `no hay columna ${no}`);
  } finally { db.close(); }
});

test("§TD-13 — idempotente, sólo cuelga de un movimiento que existe, y retirar el estado lo borra", () => {
  const { db, id, sha } = libroCon([FILA]);
  try {
    const h = lineHash(sha, FILA, 0);
    const op = { fuente: "relleno", lectura: "ocr" };
    assert.equal(insertDetallesDeTransferencia(db, id, [{ linea_hash: h, ...DET }], op), 1);
    assert.equal(insertDetallesDeTransferencia(db, id, [{ linea_hash: h, ...DET, concepto: "OTRO" }], op), 0, "no duplica ni pisa");
    assert.equal(insertDetallesDeTransferencia(db, id, [{ linea_hash: "f".repeat(64), ...DET }], op), 0, "sin su movimiento no hay detalle");
    const fila = db.prepare("SELECT * FROM transferencia_detalle").get();
    assert.equal(fila.concepto, "RENTA");
    assert.equal(fila.lectura, "ocr");
    assert.equal(fila.fuente, "relleno");
    assert.equal(fila.lado, "salida", "sin `lado` declarado, la fila es lo que era antes de 0044: una salida");
    borrarEstado(db, id);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM transferencia_detalle").get().n, 0);
  } finally { db.close(); }
});

// ── 5 · LA INGESTA: guarda el detalle y NO toca la descripción ni el hash ────────────────────

const CENTINELAS = ["PRUEBA", "SINTETICO", "XXXXXX4321", "4321", "ABC123XYZ", "RENTA", "DEPTO", "OTRA PERSONA", "MENSUAL",
  "12345", "XYZ12", "0001234", "TERCERA", "DEVOLUCION", CLABE, RFC, RASTREO];

function ingerir(xhtml, nombre) {
  const dir = mkdtempSync(join(TMP, `${nombre}-`));
  const pdf = join(dir, "estado.pdf");
  writeFileSync(pdf, pdfDeTexto(parseFixture(xhtml)));
  const db = join(dir, "ledger.sqlite");
  const r = spawnSync(process.execPath, [join(RAIZ, "scripts", "ingesta-pdf.mjs"), "--file", pdf,
    "--institucion", "_cuentas/santander/sintetica", "--perfil", "santander-débito", "--periodo", "2026-01", "--db", db],
  { encoding: "utf8" });
  return { r, db, pdf, salida: `${r.stdout}${r.stderr}` };
}

test("§TD-14 — la ingesta guarda las TRES salidas y LA ENTRADA con su detalle (capa de texto), cada una con su lado, y lo dice sólo con conteos", () => {
  const { r, db, salida } = ingerir(XHTML, "ingesta");
  assert.equal(r.status, 0, salida);
  assert.match(salida, /transferencias con detalle: 4 de 4 \(salidas 3 · entradas 1\)/);
  const h = openLedger(db);
  try {
    const filas = h.prepare(`SELECT t.ordinal, d.banco, d.terminacion, d.beneficiario, d.concepto, d.con_rastreo, d.lectura, d.fuente, d.lado
      FROM transferencia_detalle d JOIN transaccion t ON t.estado_id = d.estado_id AND t.linea_hash = d.linea_hash ORDER BY t.ordinal`).all().map((x) => ({ ...x }));
    assert.deepEqual(filas, [
      { ordinal: 1, banco: "BANCO SINTETICO", terminacion: "4321", beneficiario: "PERSONA DE PRUEBA", concepto: "RENTA DEPTO", con_rastreo: 1, lectura: "texto", fuente: "ingesta", lado: "salida" },
      { ordinal: 2, banco: null, terminacion: null, beneficiario: null, concepto: "TRANSFERENCIA A OTRA PERSONA", con_rastreo: 0, lectura: "texto", fuente: "ingesta", lado: "salida" },
      { ordinal: 3, banco: null, terminacion: null, beneficiario: null, concepto: "PAGO MENSUAL", con_rastreo: 0, lectura: "texto", fuente: "ingesta", lado: "salida" },
      { ordinal: 5, banco: "BANCO SINTETICO", terminacion: null, beneficiario: "TERCERA PERSONA SINTETICA", concepto: "DEVOLUCION", con_rastreo: 0, lectura: "texto", fuente: "ingesta", lado: "entrada" },
    ]);
  } finally { h.close(); }
});

test("§TD-15 — IDENTIDAD: descripción y linea_hash son los del extractor, idénticos al mismo estado SIN detalle", () => {
  const conDetalle = ingerir(XHTML, "identidad-con");
  assert.equal(conDetalle.r.status, 0, conDetalle.salida);
  const sha = createHash("sha256").update(readFileSync(conDetalle.pdf)).digest("hex");
  const esperadas = extraerMovimientos(parsePaginas(XHTML), { perfil: debito(), periodo: "2026-01" }).filas
    .map((f, i) => ({ ordinal: i, descripcion: f.descripcion, linea_hash: lineHash(sha, f, i) }));
  const h = openLedger(conDetalle.db);
  try {
    const guardadas = h.prepare("SELECT ordinal, descripcion, linea_hash FROM transaccion ORDER BY ordinal").all().map((x) => ({ ...x }));
    assert.deepEqual(guardadas, esperadas, "la ingesta guarda exactamente lo que el extractor lee; el detalle no entra a la descripción");
  } finally { h.close(); }
  // El MISMO documento sin los renglones de detalle (lo que el banco imprimiría sin ellos): en las
  // páginas de la tabla quedan sólo el encabezado, los renglones con fecha y el TOTAL.
  const completo = parsePaginas(XHTML);
  const recortado = completo.map((pg) => {
    if (pg.numero === 1) return pg;
    const ys = new Set(pg.palabras.filter((w) => /^\d\d-ENE-2026$|^TOTAL$|^FECHA$/.test(w.texto)).map((w) => w.y));
    return { ...pg, palabras: pg.palabras.filter((w) => ys.has(w.y)) };
  });
  const forma = (pgs) => extraerMovimientos(pgs, { perfil: debito(), periodo: "2026-01" }).filas.map((f) => [f.fecha, f.descripcion, f.monto_centavos]);
  assert.ok(recortado[1].palabras.length < completo[1].palabras.length, "control: el recorte sí quitó renglones");
  assert.deepEqual(forma(recortado), forma(completo), "con o sin renglones debajo, los movimientos y su descripción son los mismos");
  assert.equal(detallesDelEstado(recortado, { perfil: debito() }).porRef.size, 0, "y sin renglones debajo no hay detalle");
});

test("§TD-16 — FUGA: la salida de la ingesta no lleva nada del detalle, ni con la CLABE y el RFC de forma real", () => {
  const cruda = XHTML.replace(">XXXXXX4321<", `>${CLABE}<`).replace(">XYZ12<", `>${RFC}<`).replace(">ABC123XYZ<", `>${RASTREO}<`);
  const { r, db, salida } = ingerir(cruda, "fuga");
  assert.equal(r.status, 0, salida);
  for (const c of CENTINELAS) assert.ok(!salida.includes(c), `la salida de la ingesta lleva un centinela (${c.length} caracteres)`);
  const h = openLedger(db);
  try {
    const todo = JSON.stringify(h.prepare("SELECT * FROM transferencia_detalle").all());
    assert.ok(todo.includes("5678"), "control: la terminación de la CLABE sí se guardó");
    for (const no of [CLABE, CLABE.slice(0, 14), RFC, RASTREO]) assert.ok(!todo.includes(no), "el libro no guarda la cuenta entera, el RFC ni el rastreo");
  } finally { h.close(); }
});
