// I4 «Tus estados de cuenta» — elegir PDF en la Mac (SPEC-app-local§elegir-pdf, recibo 0392), con los
// hijos REALES: `ordenar-estados --solo` clasifica y mueve, `cargar plan` resuelve e `ingesta-pdf`
// decide quién entra. Lo que sólo se mide por HTTP (el techo del cuerpo, el 415) está en
// `ops-app.test.mjs`.
//
// Material SINTÉTICO: estados FABRICADOS desde `tests/fixtures/pdf-estado/` en un árbol de descarte y
// un ledger VACÍO de /tmp. Ningún test lee `data/`. El OCR no se corre: se prueba que su botón pida
// `--ocr` y jamás una resolución.
//
// Correr: node --test scripts/lib/app-local-estados.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import { CWD_DE_PRUEBA } from "../../tests/herramientas/hogar-de-prueba.mjs";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { manejar } from "./app-local/app.mjs";
import { RUTAS, validarEstado } from "./app-local/contrato.mjs";
import { claseDeRuta } from "./rutas-hogar.mjs";
import { paginaEstados } from "./app-local/pantallas/estados.mjs";
import { accionDeTarea } from "./app-local/pantallas/registro.mjs";
import { correr } from "./verificar-receptor.mjs";
import { openLedger, migrate } from "./ledger.mjs";
import { estados as actoEstados } from "./acciones/estados.mjs";
import { LIMITES_DE_RECEPCION } from "./recepcion-pdf.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { pdfConTextoOculto } from "../../tests/herramientas/pdf-texto-oculto.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIX = join(ROOT, "tests", "fixtures", "pdf-estado");
const BBVA = readFileSync(join(FIX, "estado-bbva-sintetico.xhtml"), "utf8");
// La razón social arriba de la página: el PDF se clasifica por su CONTENIDO.
const conRazonSocial = (x) => x.replace(/<page width="612.000000" height="792.000000">/, (m) => `${m}
    <word xMin="24.000000" yMin="40.000000" xMax="50.000000" yMax="49.000000">BBVA</word>
    <word xMin="56.000000" yMin="40.000000" xMax="90.000000" yMax="49.000000">Mexico</word>`);
const bbva = (tok, { noCuadra = false } = {}) => {
  let x = conRazonSocial(BBVA.replace(/ENE-2026/g, tok));
  if (noCuadra) x = x.replace(">150.00<", ">175.00<");
  return Buffer.from(pdfDeTexto(parseFixture(x)));
};
const sha = (b) => createHash("sha256").update(b).digest("hex");

/** Un santander-débito de IMAGEN (sin capa de texto): se reconoce por el nombre y pide OCR. */
function santanderImagen(dir) {
  const ruta = join(dir, "imagen.pdf");
  const r = spawnSync(process.execPath, [join(ROOT, "tests", "herramientas", "fixture-a-pdf.mjs"), join(FIX, "estado-santander-debito-sintetico.xhtml"), ruta, "--imagen"], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return readFileSync(ruta);
}

const FRONTERA = "----frontera-app-0392";
/** El cuerpo que arma el navegador con el selector nativo. */
function multipart(archivos) {
  const trozos = [];
  for (const a of archivos) {
    trozos.push(Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="pdf"; filename="${a.nombre}"\r\nContent-Type: application/pdf\r\n\r\n`, "utf8"), a.bytes, Buffer.from("\r\n"));
  }
  trozos.push(Buffer.from(`--${FRONTERA}--\r\n`));
  return { tipo: `multipart/form-data; boundary=${FRONTERA}`, cuerpo: Buffer.concat(trozos) };
}

/** Los archivos de un árbol con su huella. */
function foto(dir) {
  const out = [];
  const caminar = (d) => {
    if (!existsSync(d)) return;
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) caminar(p); else out.push(`${relative(dir, p)} ${sha(readFileSync(p))}`);
    }
  };
  caminar(dir);
  return out.sort();
}

function mundo() {
  const dir = mkdtempSync(join(tmpdir(), "app-estados-"));
  const raiz = join(dir, "raiz");
  const estados = join(raiz, "data", "estados_cuenta");
  // Lo que ya había: un bbva de nov-2025 en su carpeta (el mes «ocupado»).
  mkdirSync(join(estados, "bbva"), { recursive: true });
  writeFileSync(join(estados, "bbva", "2025-11.pdf"), bbva("NOV-2025"));
  const db = join(dir, "ledger.sqlite");
  const h = openLedger(db);
  migrate(h, join(ROOT, "db", "migrations"));
  h.close();
  const llamadas = [];
  const ejecutar = (args, opciones) => { llamadas.push(args.map(String)); return correr(args, args[0]?.endsWith("ordenar-estados.mjs") ? { ...opciones, cwd: CWD_DE_PRUEBA } : opciones); };
  const ctx = {
    rutas: { db, local: join(dir, "local.json"), store: join(dir, "recl.json"), sesion: join(dir, "ses.json"), taxonomia: join(ROOT, "taxonomy.json") },
    raiz, hoy: "2026-11-24", apagar: () => {}, ejecutar,
  };
  const pedir = (metodo, ruta, { cuerpo = {}, archivos = null, consulta = {} } = {}) => manejar({ metodo, ruta, consulta, cuerpo, archivos, ctx });
  return { dir, raiz, estados, db, ctx, pedir, llamadas, cerrar: () => rmSync(dir, { recursive: true, force: true }) };
}

function enLedger(db) {
  const h = new DatabaseSync(db, { readOnly: true });
  try {
    return h.prepare("SELECT institucion, periodo FROM estado_cuenta ORDER BY institucion, periodo").all().map((x) => `${x.institucion} ${x.periodo}`);
  } finally { h.close(); }
}

const DESESCAPES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };
const desescapar = (s) => String(s).replace(/&(amp|lt|gt|quot|#39);/g, (m) => DESESCAPES[m]);
function formularios(html) {
  return [...html.matchAll(/<form method="post" action="([^"]+)"[^>]*>([\s\S]*?)<\/form>/g)].map(([todo, action, dentro]) => ({
    action, dentro, apertura: todo.slice(0, todo.indexOf(">") + 1),
    ocultos: Object.fromEntries([...dentro.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [desescapar(k), desescapar(v)])),
  }));
}
const formDe = (html, action, pred = () => true) => formularios(html).find((f) => f.action === action && pred(f));
const lote = (html) => [...html.matchAll(/<li data-lote="([^"]+)"><span class="es-que"><b>([^<]+)<\/b>/g)].map(([, estado, nombre]) => `${desescapar(nombre)} ${estado}`).sort();
const recibidos = (html) => [...html.matchAll(/<li data-recibido="([^"]+)"><span class="es-que"><b>([^<]+)<\/b>/g)].map(([, r, nombre]) => `${desescapar(nombre)} ${r}`);

test("0428 · desde la cuenta se completa la identidad ausente; sin contexto se ofrece elegirla", async () => {
  const m = mundo();
  try {
    const alta = spawnSync(process.execPath, [join(ROOT, "scripts/onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "Tarjeta sintetica", "--institucion", "santander/likeu", "--db", m.db, "--store", join(m.dir, "sesiones.jsonl")], { encoding: "utf8" });
    assert.equal(alta.status, 0, alta.stderr);
    m.ctx.rutas.sesiones = join(m.dir, "sesiones.jsonl");
    const registro = await m.pedir("GET", RUTAS.registro, { consulta: { de: "todo" } });
    const enlace = /href="(\/estados\?[^"]+)"/.exec(registro.cuerpo);
    assert.ok(enlace);
    const consulta = Object.fromEntries(new URL(desescapar(enlace[1]), "http://local").searchParams);
    const bytes = pdfDeTexto([{ ancho: 612, alto: 792, palabras: [{ x: 40, x2: 400, y: 40, y2: 60, texto: "Documento sintetico sin banco" }] }]);
    const archivos = multipart([{ nombre: "2026-11.pdf", bytes }]);
    const sinContexto = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos });
    assert.match(sinContexto.cuerpo, /Elegir la cuenta de este PDF/);
    assert.doesNotMatch(sinContexto.cuerpo, /No hay nada de este lote/);
    const conContexto = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { consulta, archivos });
    assert.equal(conContexto.codigo, 200);
    assert.match(conContexto.cuerpo, /data-lote="se-intentara"/);
    assert.match(conContexto.cuerpo, /santander\/likeu/);
    assert.ok(formularios(conContexto.cuerpo).some((f) => f.action.startsWith(RUTAS.estadosGuardar)));
    assert.deepEqual(enLedger(m.db), [], "identificar todavía no carga el documento");
    // La salida «pon el mes en su nombre y vuelve a elegir» cambia metadatos, sin duplicar bytes.
    const sinMes = multipart([{ nombre: "descarga.pdf", bytes: Buffer.concat([bytes, Buffer.from("\n% variante sintetica\n%%EOF\n")]) }]);
    const falta = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { consulta, archivos: sinMes });
    assert.match(falta.cuerpo, /data-lote="sin-mes"/);
    const conMes = multipart([{ nombre: "2026-10.pdf", bytes: Buffer.concat([bytes, Buffer.from("\n% variante sintetica\n%%EOF\n")]) }]);
    const reElegido = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { consulta, archivos: conMes });
    assert.match(reElegido.cuerpo, /data-lote="se-intentara"/);
    assert.ok(existsSync(join(m.estados, "_bandeja/2026-10.pdf")));
    assert.equal(existsSync(join(m.estados, "_bandeja/descarga.pdf")), false);
  } finally { m.cerrar(); }
});

test("§I4-1 · /estados: el selector NATIVO múltiple, sólo PDF, en la cabeza de «Tu registro»; por el hogar sólo lo ve el capitán", async () => {
  const m = mundo();
  try {
    const r = await m.pedir("GET", RUTAS.estados);
    assert.equal(r.codigo, 200);
    const f = formDe(r.cuerpo, RUTAS.estadosRecibirGuardar);
    assert.ok(f, "el formulario de recepción");
    assert.match(f.apertura, /enctype="multipart\/form-data"/);
    assert.match(f.dentro, /<input type="file" name="pdf" accept="application\/pdf,\.pdf" multiple required>/);
    assert.match(r.cuerpo, /<a class="destino" href="\/registro" aria-current="page">/, "vive en «Tu registro»: la barra sigue con cuatro destinos");
    assert.match(r.cuerpo, new RegExp(`Hasta ${LIMITES_DE_RECEPCION.archivos} archivos por vuelta`));
    assert.doesNotMatch(r.cuerpo, /dpi|<script/i, "ni resolución que escoger ni JavaScript");
    for (const [metodo, ruta] of [["GET", RUTAS.estados], ["POST", RUTAS.estadosRecibirGuardar], ["POST", RUTAS.estadosSimular], ["POST", RUTAS.estadosGuardar], ["POST", RUTAS.estadosOcrSimular], ["POST", RUTAS.estadosOcrGuardar]]) {
      // FIC-83: ver y recibir pasan al capitán por su teléfono; incorporar y OCR siguen en la Mac.
      // FIC-99 (juntar): GET /estados es lectura, porque ya muestra la bandeja que cualquiera veía en GET /bandeja;
      // sus bloques de acción se dibujan sólo para quien alcanza sus POST.
      const clase = ruta === RUTAS.estados ? "lectura" : ruta === RUTAS.estadosRecibirGuardar ? "solo-capitan" : "solo-mac";
      assert.equal(claseDeRuta(metodo, ruta), clase, `${metodo} ${ruta}`);
    }
  } finally { m.cerrar(); }
});

test("§I4-2 · recibir: falso, repetido, ya archivado, mes ocupado y nombre hostil, cada uno con su motivo; los demás se COPIAN a la bandeja y nada entra al libro", async () => {
  const m = mundo();
  try {
    const antesFuera = foto(m.estados);
    const imagen = santanderImagen(m.dir);
    const { tipo, cuerpo } = multipart([
      { nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") },
      { nombre: "bbva-2026-02.pdf", bytes: bbva("FEB-2026", { noCuadra: true }) },
      { nombre: "../../../../tmp/bbva-2025-12.pdf", bytes: bbva("DIC-2025") },
      { nombre: "captacion-2026-03.pdf", bytes: imagen },
      { nombre: "otra-copia.pdf", bytes: bbva("ENE-2026") },
      { nombre: "falso.pdf", bytes: Buffer.from("esto no es un PDF aunque se llame así") },
      { nombre: "bbva-nov-2025-otra-vez.pdf", bytes: readFileSync(join(m.estados, "bbva", "2025-11.pdf")) },
      { nombre: "bbva-2025-11-reemplazo.pdf", bytes: Buffer.concat([bbva("NOV-2025"), Buffer.from("\n% otra descarga\n%%EOF\n")]) },
    ]);
    const r = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: { tipo, cuerpo } });
    assert.equal(r.codigo, 200, r.cuerpo.slice(0, 600));
    assert.deepEqual(recibidos(r.cuerpo), [
      "bbva-2026-01.pdf copiado", "bbva-2026-02.pdf copiado", "bbva-2025-12.pdf copiado", "captacion-2026-03.pdf copiado",
      "otra-copia.pdf repetido-en-el-lote", "falso.pdf no-es-pdf", "bbva-nov-2025-otra-vez.pdf ya-en-tu-archivo", "bbva-2025-11-reemplazo.pdf copiado",
    ]);
    // Se COPIÓ dentro de la bandeja y nada más: fuera de ella, el árbol es el mismo; el nombre hostil no salió.
    const bandeja = join(m.estados, "_bandeja");
    assert.deepEqual(readdirSync(bandeja).sort(), ["bbva-2025-11-reemplazo.pdf", "bbva-2025-12.pdf", "bbva-2026-01.pdf", "bbva-2026-02.pdf", "captacion-2026-03.pdf"]);
    for (const f of readdirSync(bandeja)) assert.equal(statSync(join(bandeja, f)).mode & 0o777, 0o600, f);
    assert.deepEqual(foto(m.estados).filter((l) => !l.startsWith("_bandeja/")), antesFuera);
    assert.deepEqual(foto(m.dir).filter((l) => l.includes("2025-12")).map((l) => l.split(" ")[0]), ["raiz/data/estados_cuenta/_bandeja/bbva-2025-12.pdf"], "el nombre hostil no escribió fuera de la bandeja");
    assert.deepEqual(enLedger(m.db), [], "recibir no incorpora nada");
    // Antes de guardar, el efecto: qué se intentará con cada uno.
    assert.deepEqual(lote(r.cuerpo), [
      "bbva-2025-11-reemplazo.pdf mes-ocupado", "bbva-2025-12.pdf se-intentara", "bbva-2026-01.pdf se-intentara",
      "bbva-2026-02.pdf se-intentara", "captacion-2026-03.pdf requiere-ocr",
    ]);
    const f = formDe(r.cuerpo, RUTAS.estadosGuardar);
    assert.match(f.ocultos.token, /^[0-9a-f]{64}$/);
    assert.equal(f.ocultos.lote.split(",").length, 5, "el lote son los sha de lo copiado; ningún nombre ni ruta viaja");
    assert.match(r.cuerpo, /Incorporar 4 documentos/);
  } finally { m.cerrar(); }
});

test("§I4-3 · incorporar: cada uno con su ingesta y su cuadre; el que no cuadra no frena a los otros, el de imagen espera su OCR y el mes ocupado ni se mueve", async () => {
  const m = mundo();
  try {
    const anterior = readFileSync(join(m.estados, "bbva", "2025-11.pdf"));
    // Lo que ya esperaba en la bandeja (del Finder) no es de este lote: `--solo` no lo toca.
    mkdirSync(join(m.estados, "_bandeja"), { recursive: true });
    writeFileSync(join(m.estados, "_bandeja", "del-finder-2026-05.pdf"), bbva("MAY-2026"));
    const { tipo, cuerpo } = multipart([
      { nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") },
      { nombre: "bbva-2026-02.pdf", bytes: bbva("FEB-2026", { noCuadra: true }) },
      { nombre: "captacion-2026-03.pdf", bytes: santanderImagen(m.dir) },
      { nombre: "bbva-2025-11-reemplazo.pdf", bytes: Buffer.concat([anterior, Buffer.from("\n% otra\n%%EOF\n")]) },
    ]);
    const r = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: { tipo, cuerpo } });
    assert.match(r.cuerpo, /Además, en la bandeja ya había 1 PDF de antes/);
    const f = formDe(r.cuerpo, RUTAS.estadosGuardar);
    const g = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: f.ocultos });
    assert.equal(g.codigo, 200, [...g.cuerpo.matchAll(/<div class="marca-hueco"[\s\S]*?<\/div>/g)].map((x) => x[0]).join(" | "));
    const resultados = [...g.cuerpo.matchAll(/<li data-resultado="([^"]+)"><span class="es-que"><b>([^<]+)<\/b>/g)].map(([, x, n]) => `${n} ${x}`).sort();
    assert.equal(resultados.length, 3);
    assert.ok(resultados.includes("bbva-2026-01.pdf entro"), resultados.join(" | "));
    assert.ok(resultados.includes("captacion-2026-03.pdf requiere-ocr"), resultados.join(" | "));
    assert.ok(resultados.some((x) => x.startsWith("bbva-2026-02.pdf ") && !x.endsWith(" entro")), "el que no cuadra no entró");
    assert.deepEqual(enLedger(m.db), ["bbva 2026-01"], "sólo el que cuadra; nada se forzó");
    assert.match(g.cuerpo, /href="\/corregir\?institucion=bbva&amp;periodo=2026-02"/, "el rechazo lleva a ayudar a revisar su lectura");
    // El OCR es un botón aparte, sin resolución que escoger.
    const ocr = formDe(g.cuerpo, RUTAS.estadosOcrSimular);
    assert.ok(ocr, "el botón de OCR del de imagen");
    assert.deepEqual(Object.keys(ocr.ocultos).sort(), ["alias", "periodo"]);
    // Lo movido está en su carpeta; el mes ocupado sigue en la bandeja y el anterior intacto.
    assert.ok(existsSync(join(m.estados, "bbva", "bbva-2026-01.pdf")));
    assert.ok(existsSync(join(m.estados, "_cuentas", "santander", "captacion", "captacion-2026-03.pdf")));
    assert.deepEqual(readdirSync(join(m.estados, "_bandeja")).sort(), ["bbva-2025-11-reemplazo.pdf", "del-finder-2026-05.pdf"]);
    assert.ok(readFileSync(join(m.estados, "bbva", "2025-11.pdf")).equals(anterior), "el anterior no se borra ni se pisa");
    // Repetir el mismo botón no vuelve a incorporar: ya no hay nada de ese lote que mover.
    const otra = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: f.ocultos });
    assert.equal(otra.codigo, 409, "lo visto ya no es lo que hay");
    assert.match(otra.cuerpo, /data-hueco="nada-que-incorporar"/);
    assert.deepEqual(enLedger(m.db), ["bbva 2026-01"]);
    // Y volver a elegir el mismo PDF tampoco: ya está en tu archivo.
    const re = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "de-nuevo.pdf", bytes: bbva("ENE-2026") }]) });
    assert.deepEqual(recibidos(re.cuerpo), ["de-nuevo.pdf ya-en-tu-archivo"]);
    // El OCR simulado se resuelve por la vía del OCR del plan (`plan --json`, recibo 0429) y jamás lleva `--dpi`.
    const so = await m.pedir("POST", RUTAS.estadosOcrSimular, { cuerpo: ocr.ocultos });
    assert.equal(so.codigo, 200, so.cuerpo.slice(0, 600));
    const guardar = formDe(so.cuerpo, RUTAS.estadosOcrGuardar);
    assert.ok(guardar?.ocultos.token);
    assert.ok(!("dpi" in guardar.ocultos), "el OCR de «Tus estados» eligió resolución");
    const plan = m.llamadas.filter((a) => a.includes("plan")).at(-1);
    assert.ok(plan.includes("--json") && !plan.includes("--dpi"), plan.join(" "));
  } finally { m.cerrar(); }
});

test("§I4-4 · el libro cambia entre revisar e incorporar (otra pestaña): 409, nada se mueve ni entra", async () => {
  const m = mundo();
  try {
    const r = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") }]) });
    const f = formDe(r.cuerpo, RUTAS.estadosGuardar);
    const antes = foto(m.estados);
    // Otra escritura en el libro después de revisar: el token firmó la huella del libro.
    const h = new DatabaseSync(m.db);
    h.exec("CREATE TABLE otra_pestana (x INTEGER)");
    h.close();
    const g = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: f.ocultos });
    assert.equal(g.codigo, 409, g.cuerpo.slice(0, 400));
    assert.match(g.cuerpo, /data-hueco="simulacion-caducada"/);
    assert.deepEqual(foto(m.estados), antes, "no se movió nada");
    assert.deepEqual(enLedger(m.db), []);
    const nuevo = formDe(g.cuerpo, RUTAS.estadosGuardar);
    assert.ok(nuevo?.ocultos.token && nuevo.ocultos.token !== f.ocultos.token, "la vista vuelve con un token nuevo");
  } finally { m.cerrar(); }
});

test("§I4-5 · sin espacio, sin medición o lote demasiado grande: no se copia nada a ciegas", () => {
  const m = mundo();
  try {
    const { tipo, cuerpo } = multipart([{ nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") }]);
    const lleno = actoEstados.recibir({ raiz: m.raiz }, { tipo, cuerpo }, { libres: () => 1024 });
    assert.deepEqual(lleno.resultados.map((x) => x.motivo), ["sin-espacio"]);
    const ciego = actoEstados.recibir({ raiz: m.raiz }, { tipo, cuerpo }, { libres: () => null });
    assert.deepEqual(ciego.resultados.map((x) => x.motivo), ["espacio-sin-medir"]);
    assert.equal(existsSync(join(m.estados, "_bandeja")), false, "sin nada que copiar ni siquiera nace la bandeja");
    assert.deepEqual(actoEstados.recibir({ raiz: m.raiz }, { tipo, cuerpo: null, excedido: true }).motivo, "lote-muy-grande");
  } finally { m.cerrar(); }
});

test("§I4-6 · el contrato es fail-closed: un resultado sin motivo o un lote sin sha no se dibuja", async () => {
  const m = mundo();
  try {
    const malo = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: { tipo: "multipart/form-data; boundary=x", cuerpo: Buffer.from("nada") } });
    assert.equal(malo.codigo, 400);
    assert.match(malo.cuerpo, /data-hueco="multipart-ilegible"/);
    const base = { version: 1, pagina: "estados", puerta: "mac", huecos: [], acuse: null, limites: { archivos: 1, mb_por_archivo: 1, mb_lote: 1 } };
    assert.deepEqual(validarEstado(base), []);
    assert.ok(validarEstado({ ...base, resultados: [{ estado: "no-entro", archivo: "a.pdf", alias: "bbva", periodo: "2026-01" }] }).some((e) => e.includes("sin-motivo")));
    const entro = { estado: "entro", archivo: "a.pdf", alias: "amex", periodo: "2026-02", filas_nuevas: 3 };
    assert.deepEqual(validarEstado({ ...base, resultados: [{ ...entro, verificacion: "explicable" }] }), []);
    assert.ok(validarEstado({ ...base, resultados: [{ ...entro, verificacion: "casi" }] }).includes("estados.resultado#0:resultado"));
    assert.ok(validarEstado({ ...base, lote: { lote: "../x", token: null, docs: [{ estado: "sin-mes" }] } }).includes("estados.lote:sin-lote"));
    assert.ok(validarEstado({ ...base, recepcion: [{ nombre: "a.pdf", ok: false, motivo: "inventado", glosa: "una glosa larga" }] }).some((e) => e.includes("motivo")));
    const sinPedido = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: { lote: "x", token: "y" } });
    assert.equal(sinPedido.codigo, 400);
  } finally { m.cerrar(); }
});

// PP5: el paso conserva cuenta y filtro sin llevar etiquetas en la URL.
test("PP5 · desde la cuenta: meses nombrados y selector con su contexto", async () => {
  const m = mundo();
  try {
    const r = spawnSync(process.execPath, [join(ROOT, "scripts/onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "Azul sint", "--institucion", "bbva", "--saldo", "-", "--db", m.db, "--store", join(m.dir, "sesiones.jsonl")], { encoding: "utf8", input: "100\n" });
    assert.equal(r.status, 0, r.stderr);
    m.ctx.rutas.sesiones = join(m.dir, "sesiones.jsonl");
    const registro = await m.pedir("GET", RUTAS.registro, { consulta: { de: "todo" } });
    const enlace = /href="(\/estados\?[^"]+)"/.exec(registro.cuerpo);
    assert.ok(enlace, "el paso abre la cuenta elegida");
    const url = new URL(desescapar(enlace[1]), "http://local");
    assert.equal(url.searchParams.get("de"), "todo");
    assert.doesNotMatch(url.search, /Azul|bbva/);
    const consulta = Object.fromEntries(url.searchParams);
    const e = await m.pedir("GET", RUTAS.estados, { consulta });
    assert.equal(e.codigo, 200);
    assert.match(e.cuerpo, /Estados de cuenta · Azul sint/);
    // FIC-17 pieza 2: sólo el ÚLTIMO estado es por hacer; los meses anteriores (nov 2025 en su carpeta, el
    // resto por bajar) son historia opcional y ya no se piden aquí.
    assert.match(e.cuerpo, /Bájalo del portal de tu banco: oct 2026\./);
    // FIC-99: la bandeja comparte pantalla y nombra sus propios meses; el panel de la cuenta es lo que se acota.
    // FIC-101: arriba va «Qué estados te faltan» (todas las cuentas, mismo juez que Salud); el panel acotado empieza en es-hoja.
    const panel = e.cuerpo.split('id="bandeja"')[0].split('class="es-hoja"').slice(1).join("");
    assert.ok(panel.length > 0, "el panel de la cuenta existe");
    assert.doesNotMatch(panel, /dic 2025|nov 2025/);
    const f = formularios(e.cuerpo).find((x) => x.action.startsWith(RUTAS.estadosRecibirGuardar));
    assert.match(desescapar(f.action), new RegExp(consulta.cuenta));
    const recibido = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { consulta, archivos: multipart([
      { nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") },
      { nombre: "bbva-2026-02.pdf", bytes: bbva("FEB-2026", { noCuadra: true }) },
      { nombre: "captacion-2026-03.pdf", bytes: santanderImagen(m.dir) },
      { nombre: "bbva-2026-03.pdf", bytes: bbva("MAR-2026") },
    ]) });
    assert.equal(recibido.codigo, 200);
    assert.match(recibido.cuerpo, /data-lote="otra-cuenta"/);
    const guardar = formularios(recibido.cuerpo).find((x) => x.action.startsWith(RUTAS.estadosGuardar));
    assert.match(desescapar(guardar.action), new RegExp(consulta.cuenta));
    // Quitar el contexto no permite reutilizar el token del paso para un lote de todas las cuentas.
    const robado = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: guardar.ocultos });
    assert.equal(robado.codigo, 409);
    assert.deepEqual(enLedger(m.db), []);
    const hecho = await m.pedir("POST", RUTAS.estadosGuardar, { consulta, cuerpo: guardar.ocultos });
    assert.equal(hecho.codigo, 200);
    assert.match(hecho.cuerpo, /Estados de cuenta · Azul sint/);
    assert.match(hecho.cuerpo, /data-lote="otra-cuenta"/);
    assert.deepEqual(enLedger(m.db), ["bbva 2026-01", "bbva 2026-03"], "el rechazo intermedio no frena el siguiente");
    assert.ok(existsSync(join(m.estados, "_bandeja", "captacion-2026-03.pdf")));
    assert.match(hecho.cuerpo, /data-resultado="entro"/);
    assert.match(hecho.cuerpo, /data-resultado="[^"]+"[\s\S]*No entró/);
    const antes = foto(m.estados);
    const malo = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { consulta: { cuenta: "inexistente" }, archivos: multipart([{ nombre: "a.pdf", bytes: bbva("ENE-2026") }]) });
    assert.equal(malo.codigo, 400);
    assert.deepEqual(foto(m.estados), antes);
  } finally { m.cerrar(); }
});

// 0421 · P3: elegir otra vez un PDF que se quedó en la bandeja sin incorporar (se recargó la página, se
// fue la luz) ya no es un callejón: no se copia dos veces, pero vuelve a «Revisa antes de incorporar»
// con su botón, y el botón lo incorpora como a cualquier otro.
test("0421 · P3 · el mismo PDF otra vez: no se copia, se revisa con su botón y entra", async () => {
  const m = mundo();
  try {
    const pdf = bbva("ENE-2026");
    const primera = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2026-01.pdf", bytes: pdf }]) });
    assert.deepEqual(recibidos(primera.cuerpo), ["bbva-2026-01.pdf copiado"]);
    // No se incorpora: la vista se pierde. Se vuelve a elegir el mismo archivo.
    const antes = foto(m.estados);
    const otra = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2026-01.pdf", bytes: pdf }]) });
    assert.equal(otra.codigo, 200, otra.cuerpo.slice(0, 600));
    assert.deepEqual(recibidos(otra.cuerpo), ["bbva-2026-01.pdf ya-en-la-bandeja"]);
    assert.match(otra.cuerpo, /ya estaba en tu bandeja, así que no se copió otra vez: está en «Revisa antes de incorporar», con su botón/);
    assert.deepEqual(foto(m.estados), antes, "no se copió dos veces");
    assert.deepEqual(lote(otra.cuerpo), ["bbva-2026-01.pdf se-intentara"]);
    assert.match(otra.cuerpo, /Incorporar 1 documento/);
    assert.doesNotMatch(otra.cuerpo, /Además, en la bandeja ya había/, "el elegido no se cuenta como «otro de antes»");
    const f = formDe(otra.cuerpo, RUTAS.estadosGuardar);
    assert.equal(f.ocultos.lote, sha(pdf));
    const g = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: f.ocultos });
    assert.equal(g.codigo, 200, g.cuerpo.slice(0, 600));
    assert.match(g.cuerpo, /data-resultado="entro"/);
    assert.deepEqual(enLedger(m.db), ["bbva 2026-01"]);
    assert.equal(existsSync(join(m.estados, "_bandeja", "bbva-2026-01.pdf")), false, "salió de la bandeja a su carpeta");
  } finally { m.cerrar(); }
});

// A statement whose text holds words the page does not draw is stopped by the ingest; the result says why in words and
// offers «Leer por OCR» in place of the Corregir link, which would judge against the hidden text's totals.
test("el resultado de un PDF con texto que la página no dibuja ofrece «Leer por OCR», no Corregir", async () => {
  const m = mundo();
  try {
    const pdf = Buffer.from(pdfConTextoOculto(conRazonSocial(BBVA), "3Tr"));
    const recibido = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2026-01.pdf", bytes: pdf }]) });
    const f = formDe(recibido.cuerpo, RUTAS.estadosGuardar);
    const hecho = await m.pedir("POST", RUTAS.estadosGuardar, { cuerpo: f.ocultos });
    assert.equal(hecho.codigo, 200, hecho.cuerpo.slice(0, 600));
    const fila = hecho.cuerpo.match(/<li data-resultado="texto-que-no-se-ve">[\s\S]*?<\/li>/)?.[0];
    assert.ok(fila, "el resultado no nombra el motivo");
    assert.match(fila, /trae palabras que la página no muestra, así que no guardamos nada/);
    assert.doesNotMatch(fila, /\/corregir\?/);
    const ocr = formularios(fila).find((x) => x.action.startsWith(RUTAS.estadosOcrSimular));
    assert.ok(ocr, "falta el botón «Leer por OCR»");
    assert.deepEqual(ocr.ocultos, { alias: "bbva", periodo: "2026-01" });
    assert.deepEqual(enLedger(m.db), []);
  } finally { m.cerrar(); }
});

test("0421 · el contrato: el primer estado sólo con una cuenta sin meses, y con su forma cerrada", () => {
  const base = { version: 1, pagina: "estados", puerta: "mac", huecos: [], acuse: null, limites: { archivos: 1, mb_por_archivo: 1, mb_lote: 1 } };
  const primero = { periodo: "2026-11", corte: "2026-11-12", exacto: true, siguiente: "2026-12" };
  const cuenta = { clave: "a".repeat(64), etiqueta: "Plata sint", de: "todo", meses: [], sin_mes: true, primero };
  assert.deepEqual(validarEstado({ ...base, cuenta }), []);
  assert.deepEqual(validarEstado({ ...base, cuenta: { ...cuenta, primero: null } }), [], "sin primero se dice sin mes, no se inventa");
  assert.ok(validarEstado({ ...base, cuenta: { ...cuenta, sin_mes: false } }).includes("estados:primero-invalido"), "una cuenta con estados no pide «el primero»");
  assert.ok(validarEstado({ ...base, cuenta: { ...cuenta, primero: { ...primero, exacto: "si" } } }).includes("estados:primero-invalido"));
  assert.ok(validarEstado({ ...base, cuenta: { ...cuenta, primero: { ...primero, corte: "12 nov" } } }).includes("estados:primero-invalido"));
  assert.ok(validarEstado({ ...base, cuenta: { ...cuenta, sin_mes: false, primero: null, meses: [{ periodo: "2026-10", nombre: "oct 2026", en_disco: "no" }] } }).includes("estados:cuenta-invalida"));
});

// FIC-99 (plan de FIC-48, pregunta 1 = juntar, que precisa I4 del recibo 0392): «Tus estados de cuenta» es UNA
// pantalla con «Elegir PDF» arriba y la lista de la bandeja debajo.
test("FIC-99 · /estados muestra en UNA pantalla el PDF recién elegido y el que ya estaba en la bandeja", async () => {
  const m = mundo();
  try {
    const antes = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2026-01.pdf", bytes: bbva("ENE-2026") }]) });
    assert.deepEqual(recibidos(antes.cuerpo), ["bbva-2026-01.pdf copiado"]);
    const ahora = await m.pedir("POST", RUTAS.estadosRecibirGuardar, { archivos: multipart([{ nombre: "bbva-2025-12.pdf", bytes: bbva("DIC-2025") }]) });
    assert.equal(ahora.codigo, 200, ahora.cuerpo.slice(0, 400));
    assert.deepEqual(lote(ahora.cuerpo), ["bbva-2025-12.pdf se-intentara"], "el recién elegido, para incorporar");
    const lista = ahora.cuerpo.slice(ahora.cuerpo.indexOf('class="es-bandeja"'));
    assert.match(lista, /ene 2026/, "el que ya estaba en la bandeja, en su lista");
    assert.match(lista, /dic 2025/, "y el recién copiado también está en ella");
    assert.match(ahora.cuerpo, /type="file" name="pdf"/);
  } finally { m.cerrar(); }
});

test("FIC-99 · un hogar que nunca recibió un PDF no tiene _bandeja: es una bandeja vacía, no un fallo", async () => {
  const m = mundo();
  try {
    assert.equal(existsSync(join(m.estados, "_bandeja")), false);
    const r = await m.pedir("GET", RUTAS.estados);
    assert.equal(r.codigo, 200);
    assert.doesNotMatch(r.cuerpo, /No se pudieron acomodar|sin-bandeja/);
  } finally { m.cerrar(); }
});

test("FIC-99 · con una carga corriendo no se ofrece elegir ni mandar (la página se recarga sola y el candado de escritura está tomado)", () => {
  const base = { version: 1, pagina: "estados", puerta: "mac", huecos: [], acuse: null, limites: { archivos: 1, mb_por_archivo: 1, mb_lote: 1 },
    bandeja: { huecos: [], ordenar: null, filas: null, todo: null, mover: null, carga: null, progreso: null } };
  assert.match(paginaEstados(base), /type="file" name="pdf"/);
  const corriendo = { ...base, bandeja: { ...base.bandeja, progreso: { estado: "en-curso", de: 2, hechos: 0, entraron: 0, no_entraron: 0 } } };
  assert.deepEqual(validarEstado(corriendo), []);
  const html = paginaEstados(corriendo);
  assert.doesNotMatch(html, /type="file"/);
  assert.match(html, /Hay una carga en curso/);
});

test("FIC-99 · los enlaces a elegir PDF llevan su guarda: la pareja no los ve aunque pueda abrir la lista", () => {
  assert.match(accionDeTarea({ via: "portal" }, "todo"), new RegExp(`data-guarda="${RUTAS.estadosRecibirGuardar}"`));
});
