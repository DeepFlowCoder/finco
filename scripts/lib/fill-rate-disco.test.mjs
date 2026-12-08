// fill-rate-disco.test — el instrumento de fill rate por su interfaz pública: `medirDocumento`
// (con el extractor inyectado, para medir el refuerzo sin Vision) y el CLI `cargar.mjs medir` /
// `--estado` / `plan` / `pagina` sobre un árbol SINTÉTICO de PDFs con capa de texto (recibo 0224).
//
// Tres propiedades, las tres de la consigna:
//   · los porcentajes por lado son los del documento (los literales salen a mano de los totales);
//   · el caché es POR SHA: un segundo `medir` no vuelve a leer, un byte distinto sí;
//   · la medición JAMÁS escribe al ledger: los bytes del libro son idénticos antes y después.
// Y la lectura que se mide es la que el perfil declara: cada propiedad de lectura de cada perfil.
// El CI corre `node --test` en ubuntu sin tesseract ni Vision: por eso los PDFs son de TEXTO y el
// refuerzo (Vision 600) se mide con `extraer` inyectado — un parámetro de función, no una bandera.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas, PERFILES } from "./pdf-estado.mjs";
import { openLedger } from "./ledger.mjs";
import { parseFixture, pdfDeTexto } from "../../tests/herramientas/fixture-a-pdf.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { VERSION_MEDICION, lineasDeMedicion } from "./fill-rate.mjs";
import {
  lecturasDelPerfil, firmaDeLectura, medirDocumento, leerMedicion, escribirMedicion, rutaDeMedicion,
} from "./fill-rate-disco.mjs";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, "..", "..");
const FIX = join(RAIZ, "tests", "fixtures", "pdf-estado");
const CLI = join(RAIZ, "scripts", "cargar.mjs");
const xhtml = (f) => readFileSync(join(FIX, f), "utf8");
const SHA = "a".repeat(64);
const sha256 = (b) => createHash("sha256").update(b).digest("hex");

// ── 1. medirDocumento, con el extractor inyectado ───────────────────────────────────────────

/** Un extractor falso: devuelve las páginas de un fixture según el MOTOR pedido, y cuenta. */
function extractorFalso(porMotor) {
  const llamadas = [];
  const extraer = (ruta, opts) => {
    llamadas.push(opts);
    const f = porMotor[opts.motor];
    if (f instanceof Error) throw f;
    return parsePaginas(xhtml(f));
  };
  return { extraer, llamadas };
}

test("la lectura de producción y la de refuerzo salen del PERFIL, por la misma resolución que la ingesta", () => {
  const L = lecturasDelPerfil({ institucion: "santander/likeu", ocr: true });
  assert.equal(L.perfilId, "santander-crédito");
  assert.equal(L.produccion.motor, "tesseract");
  assert.equal(L.produccion.dpi, 450);
  assert.deepEqual(L.produccion.lectura, { psm: "11" });
  assert.deepEqual([L.refuerzo.motor, L.refuerzo.dpi], ["vision", 600]);
  // Sin OCR (un PDF con capa de texto) no hay refuerzo: el refuerzo ES una lectura del ráster.
  const T = lecturasDelPerfil({ institucion: "santander/likeu", ocr: false });
  assert.equal(T.refuerzo, null);
  assert.equal(T.produccion.ocr, false);
  assert.equal(lecturasDelPerfil({ institucion: "bbva", ocr: true }).refuerzo, null);
});

test("producción que descuadra ⇒ se mide también el refuerzo, con su palabra de la compuerta", () => {
  const { extraer, llamadas } = extractorFalso({
    tesseract: "estado-santander-credito-mal-leido.xhtml",
    vision: "estado-santander-credito-sintetico.xhtml",
  });
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-01", ocr: true, hoy: "2026-10-04", extraer });
  assert.equal(r.cacheable, true);
  assert.deepEqual(llamadas.map((o) => [o.motor, o.dpi]), [["tesseract", 450], ["vision", 600]]);
  const m = r.medicion;
  assert.deepEqual([m.produccion.cargos.pct, m.produccion.abonos.pct], [108, 100]);
  assert.deepEqual([m.refuerzo.cargos.pct, m.refuerzo.abonos.pct], [100, 100]);
  assert.equal(m.refuerzo.adoptaria, true);
  assert.equal(m.medido_en, "2026-10-04");
  assert.equal(m.sha, SHA);
  assert.equal(m.firma, firmaDeLectura({ institucion: "santander/likeu", ocr: true }));
});

test("producción que cuadra ⇒ el refuerzo NO se paga (el mismo disparo cerrado de la ingesta)", () => {
  const { extraer, llamadas } = extractorFalso({ tesseract: "estado-santander-credito-sintetico.xhtml", vision: new Error("no debía correr") });
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-01", ocr: true, hoy: "2026-10-04", extraer });
  assert.equal(llamadas.length, 1);
  assert.equal(r.medicion.refuerzo, null);
  assert.equal(r.medicion.sin_refuerzo, "produccion-no-lo-dispara");
});

test("un refuerzo que no pudo correr (falta Vision) NO se cachea: es el entorno, no el documento", () => {
  const sinVision = Object.assign(new Error("sin vision"), { codigo: "vision-ausente" });
  const { extraer } = extractorFalso({ tesseract: "estado-santander-credito-mal-leido.xhtml", vision: sinVision });
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-01", ocr: true, hoy: "2026-10-04", extraer });
  assert.equal(r.cacheable, false);
  assert.equal(r.medicion.refuerzo.no_corrio, "vision-ausente");
  assert.equal(r.medicion.produccion.cargos.pct, 108, "la producción medida sigue diciéndose");
  const sinOcr = Object.assign(new Error("x"), { codigo: "ocr-ausente" });
  const r2 = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-01", ocr: true, hoy: "2026-10-04",
    extraer: extractorFalso({ tesseract: sinOcr }).extraer });
  assert.equal(r2.cacheable, false);
  assert.equal(r2.medicion.produccion.error, "ocr-ausente");
});

test("un refuerzo del PIE que no pudo correr (falta Vision) NO se cachea, y la producción se sigue midiendo", () => {
  const sinVision = Object.assign(new Error("sin vision"), { codigo: "vision-ausente" });
  let visiones = 0;
  const llamadas = [];
  const extraer = (ruta, opts) => {
    llamadas.push(opts);
    if (opts.motor === "tesseract") return parsePaginas(xhtml("estado-santander-credito-pie-importe-ilegible.xhtml"));
    if (++visiones === 1) throw sinVision;
    return parsePaginas(xhtml("estado-santander-credito-sintetico.xhtml"));
  };
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-01", ocr: true, hoy: "2026-10-04", extraer });
  assert.equal(visiones, 2, "el pie falló y el refuerzo del detalle sí corrió");
  assert.equal(r.cacheable, false);
  assert.equal(r.medicion.produccion.totales.legibles, false);
  assert.equal(r.medicion.produccion.totales.motivo, "importe-del-pie-ilegible");
});

// §B11-COLUMNA — el TERCER intento de la ingesta también se mide, o el instrumento mediría una
// lectura que la ingesta ya no corre. Las páginas llevan su capa vectorial (sin ella no hay columna).
function conRayasDe(fuente, cambiar = (pg) => pg) {
  const paginas = parsePaginas(fuente);
  const inf = rayasDelPdf(pdfDeTexto(parseFixture(fuente)));
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) pg.rayas = g.rayas;
  }
  return paginas.map(cambiar);
}

test("§B11-COLUMNA · refuerzo que descuadra ⇒ se mide también la COLUMNA, con la palabra de la compuerta", () => {
  const PAPEL = xhtml("estado-santander-credito-columna-muda.xhtml");
  const mono = (w) => (w.x + w.x2) / 2 >= 490;
  const T = () => conRayasDe(PAPEL, (pg) => pg.numero !== 2 ? pg
    : { ...pg, palabras: pg.palabras.map((w) => (w.texto === "375.50" ? { ...w, texto: "875.50" } : w)) });
  const V = () => conRayasDe(PAPEL, (pg) => pg.numero !== 2 ? pg
    : { ...pg, palabras: pg.palabras.filter((w) => !(mono(w) && w.y >= 124 && w.y < 180)) });
  const llamadas = [];
  const extraer = (ruta, opts) => { llamadas.push([opts.motor, opts.dpi]); return opts.motor === "vision" ? V() : T(); };
  const recortes = [];
  const recortar = (ruta, { recortes: rs, motor, dpi }) => {
    recortes.push([rs.length, motor, dpi]);
    const papel = conRayasDe(PAPEL);
    return rs.map((t) => ({ ...t, palabras: papel.find((p) => p.numero === t.numero).palabras
      .filter((w) => { const cx = (w.x + w.x2) / 2; return cx >= t.x0 && cx <= t.x1 && w.y >= t.y0 && w.y < t.y1; }) }));
  };
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/Unique Rewards", periodo: "2026-07", ocr: true, hoy: "2026-10-05", extraer, recortar });
  assert.deepEqual(llamadas, [["tesseract", 450], ["vision", 600]]);
  assert.deepEqual(recortes, [[2, "vision", 600]], "los recortes, con el motor y el dpi del refuerzo");
  const m = r.medicion;
  assert.equal(m.refuerzo.adoptaria, false);
  assert.equal(m.columna.adoptaria, true);
  assert.deepEqual([m.columna.cargos.pct, m.columna.abonos.pct], [100, 100]);
  assert.ok(!("franja" in m), "la columna se adoptaría: el cuarto intento (la franja) no corre");
  assert.equal(r.cacheable, true);
  // Un perfil SIN la declaración conserva su firma y su medición sin la clave `columna`.
  assert.ok(!("columna" in medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "bbva", periodo: "2026-01", ocr: false, hoy: "2026-10-05",
    extraer: () => parsePaginas(xhtml("estado-bbva-sintetico.xhtml")) }).medicion));
  // Un recorte que no pudo correr (falta Vision) no se cachea: es el entorno, no el documento.
  const sinVision = () => { throw Object.assign(new Error("x"), { codigo: "vision-ausente" }); };
  const r2 = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/Unique Rewards", periodo: "2026-07", ocr: true, hoy: "2026-10-05", extraer, recortar: sinVision });
  assert.equal(r2.cacheable, false);
  assert.equal(r2.medicion.columna.no_corrio, "vision-ausente");
});

test("§B11-FRANJA · refuerzo y columna que no se adoptan ⇒ se mide también la FRANJA, con la palabra de la compuerta", () => {
  const PAPEL = xhtml("estado-santander-credito-franja-muda.xhtml");
  const enFechas = (w) => (w.x + w.x2) / 2 < 180 && ((w.y >= 138 && w.y < 232) || (w.y >= 322 && w.y < 336));
  const T = () => conRayasDe(PAPEL, (pg) => pg.numero !== 2 ? pg
    : { ...pg, palabras: pg.palabras.map((w) => (w.texto === "375.50" ? { ...w, texto: "875.50" } : w)) });
  const V = () => conRayasDe(PAPEL, (pg) => pg.numero !== 2 ? pg : { ...pg, palabras: pg.palabras.filter((w) => !enFechas(w)) });
  const extraer = (ruta, opts) => (opts.motor === "vision" ? V() : T());
  const recortes = [];
  const recortar = (ruta, { recortes: rs, motor, dpi }) => {
    recortes.push([rs.length, motor, dpi, Math.round(rs[0].x1)]);
    const papel = conRayasDe(PAPEL);
    return rs.map((t) => ({ ...t, palabras: papel.find((p) => p.numero === t.numero).palabras
      .filter((w) => { const cx = (w.x + w.x2) / 2; return cx >= t.x0 && cx <= t.x1 && w.y >= t.y0 && w.y < t.y1; }) }));
  };
  const r = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-07", ocr: true, hoy: "2026-10-05", extraer, recortar });
  assert.deepEqual(recortes, [[2, "vision", 600, 584], [2, "vision", 600, 490]],
    "primero la columna (hasta el borde derecho), después la franja (hasta la raya del signo), con el motor y el dpi del refuerzo");
  const m = r.medicion;
  assert.equal(m.columna.adoptaria, false, "la columna no le mueve nada a una franja de FECHAS muda");
  assert.equal(m.franja.adoptaria, true);
  assert.equal(m.franja.lectura, "franja");
  assert.deepEqual([m.franja.cargos.pct, m.franja.abonos.pct], [100, 100]);
  assert.equal(r.cacheable, true);
  // Un recorte que no pudo correr (falta Vision) no se cachea: es el entorno, no el documento.
  const sinVision = () => { throw Object.assign(new Error("x"), { codigo: "vision-ausente" }); };
  const r2 = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "santander/likeu", periodo: "2026-07", ocr: true, hoy: "2026-10-05", extraer, recortar: sinVision });
  assert.equal(r2.cacheable, false);
  assert.equal(r2.medicion.franja.no_corrio, "vision-ausente");
  // Un perfil SIN la declaración conserva su medición sin la clave `franja`.
  assert.ok(!("franja" in medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "bbva", periodo: "2026-01", ocr: false, hoy: "2026-10-05",
    extraer: () => parsePaginas(xhtml("estado-bbva-sintetico.xhtml")) }).medicion));
  // y se rinde con su propio rótulo
  assert.ok(lineasDeMedicion(m).some((l) => l.rotulo === "franja (vision 600)" && / · la compuerta del refuerzo lo adoptaría$/.test(l.texto)));
});

test("§B11-COLUMNA · la firma de la lectura cambia SÓLO donde el perfil declara la columna", () => {
  const firma = (institucion) => firmaDeLectura({ institucion, ocr: true });
  const L = lecturasDelPerfil({ institucion: "santander/likeu", ocr: true });
  assert.deepEqual([L.columna.motor, L.columna.dpi, L.columna.renglones, L.columna.celdas], ["vision", 600, 20, 2]);
  assert.equal(lecturasDelPerfil({ institucion: "santander/likeu", ocr: false }).columna, null, "sin OCR no hay refuerzo ni columna");
  assert.equal(lecturasDelPerfil({ institucion: "_cuentas/santander", ocr: true }).columna, null);
  // La firma de quien NO declara la columna es la de siempre (su caché se sigue encontrando): se
  // rehace con la fórmula previa, sin la clave, y tiene que dar lo mismo.
  for (const inst of ["_cuentas/santander", "bbva", "hsbc"]) {
    const { perfilId, produccion, refuerzo, refuerzoPie } = lecturasDelPerfil({ institucion: inst, ocr: true });
    const vieja = createHash("sha256")
      .update(JSON.stringify({ v: VERSION_MEDICION, perfilId, produccion, refuerzo, refuerzoPie })).digest("hex").slice(0, 16);
    assert.equal(firma(inst), vieja, inst);
  }
  // …y la de quien sí la declara cambia: una medición que no corrió la columna deja de encontrarse.
  const Lc = lecturasDelPerfil({ institucion: "santander/likeu", ocr: true });
  const sinColumna = createHash("sha256").update(JSON.stringify({ v: VERSION_MEDICION, perfilId: Lc.perfilId,
    produccion: Lc.produccion, refuerzo: Lc.refuerzo, refuerzoPie: Lc.refuerzoPie })).digest("hex").slice(0, 16);
  assert.notEqual(firma("santander/likeu"), sinColumna);
  // …y la franja también entra: una medición con la columna y sin la franja deja de encontrarse.
  assert.deepEqual([Lc.franja.motor, Lc.franja.dpi, Lc.franja.renglones, Lc.franja.celdas], ["vision", 600, 20, 3]);
  const sinFranja = createHash("sha256").update(JSON.stringify({ v: VERSION_MEDICION, perfilId: Lc.perfilId,
    produccion: Lc.produccion, refuerzo: Lc.refuerzo, refuerzoPie: Lc.refuerzoPie, columna: Lc.columna })).digest("hex").slice(0, 16);
  assert.notEqual(firma("santander/likeu"), sinFranja);
  assert.equal(lecturasDelPerfil({ institucion: "_cuentas/santander", ocr: true }).franja, null);
});

test("el caché se nombra por sha + firma de la lectura; una firma distinta no encuentra la medición vieja", () => {
  const dir = mkdtempSync(join(tmpdir(), "fill-cache-"));
  try {
    const { extraer } = extractorFalso({ tesseract: "estado-bbva-sintetico.xhtml" });
    const { medicion } = medirDocumento({ ruta: "x.pdf", sha: SHA, institucion: "bbva", periodo: "2026-01", ocr: false, hoy: "2026-10-04", extraer });
    escribirMedicion(dir, medicion);
    assert.deepEqual(leerMedicion(dir, SHA, medicion.firma), medicion);
    assert.equal(leerMedicion(dir, "b".repeat(64), medicion.firma), null, "otro sha ⇒ otra medición");
    const otraFirma = firmaDeLectura({ institucion: "bbva", ocr: true });
    assert.notEqual(otraFirma, medicion.firma, "leer por OCR es otra lectura");
    assert.equal(leerMedicion(dir, SHA, otraFirma), null);
    assert.equal(statSync(rutaDeMedicion(dir, SHA, medicion.firma)).mode & 0o777, 0o600);
    // Nada del documento viaja en el caché: ni su ruta.
    assert.ok(!readFileSync(rutaDeMedicion(dir, SHA, medicion.firma), "utf8").includes("x.pdf"));
    assert.throws(() => rutaDeMedicion(dir, "../../etc", medicion.firma), /forma inválida/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("el instrumento honra TODA propiedad de lectura que declara cada perfil de PERFILES", () => {
  const ejercidas = new Set();
  for (const [id, perfil] of Object.entries(PERFILES)) {
    const productos = perfil.psmOcrPorProducto ? Object.keys(perfil.psmOcrPorProducto) : ["x"];
    for (const producto of productos) {
      const institucion = `banco/${producto}`;
      const L = lecturasDelPerfil({ institucion, ocr: true, override: id });
      const P = L.produccion;
      assert.equal(L.perfilId, id);
      assert.equal(P.dpi, Number.isFinite(perfil.dpiOcr) ? perfil.dpiOcr : undefined, `${id}: dpi`);
      if (Number.isFinite(perfil.dpiOcr)) ejercidas.add("dpiOcr");
      if (perfil.lecturaOcr?.fondo) {
        ejercidas.add("lecturaOcr");
        assert.deepEqual(P.regiones, perfil.lecturaOcr.regiones, `${id}: regiones`);
        assert.deepEqual(P.lectura, perfil.lecturaOcr.fondo, `${id}: fondo`);
      } else if (perfil.psmOcrPorProducto?.[producto] != null) {
        ejercidas.add("psmOcrPorProducto");
        assert.deepEqual(P.lectura, { psm: String(perfil.psmOcrPorProducto[producto]) }, `${id}/${producto}: psm`);
      } else {
        assert.equal(P.lectura, undefined, `${id}: sin lectura declarada`);
      }
      assert.equal(P.sinTrazos, perfil.sinTrazosOcr === true, `${id}: sinTrazos`);
      if (perfil.sinTrazosOcr === true) ejercidas.add("sinTrazosOcr");
      assert.equal(P.rayas, perfil.rayasDeTabla === true, `${id}: rayas`);
      if (perfil.rayasDeTabla === true) ejercidas.add("rayasDeTabla");
      const ref = perfil.refuerzoDetalleOcr;
      if (ref?.motor) {
        ejercidas.add("refuerzoDetalleOcr");
        assert.deepEqual([L.refuerzo.motor, L.refuerzo.dpi], [ref.motor, Number.isFinite(ref.dpi) ? ref.dpi : undefined], `${id}: refuerzo`);
      } else {
        assert.equal(L.refuerzo, null, `${id}: sin refuerzo`);
      }
      const col = perfil.relecturaColumnaOcr;
      if (col && ref?.motor) {
        ejercidas.add("relecturaColumnaOcr");
        assert.deepEqual([L.columna.motor, L.columna.dpi, L.columna.renglones, L.columna.celdas],
          [ref.motor, Number.isFinite(ref.dpi) ? ref.dpi : undefined, col.renglones, col.celdas], `${id}: columna`);
      } else {
        assert.equal(L.columna, null, `${id}: sin relectura de columna`);
      }
      const fr = perfil.relecturaFranjaOcr;
      if (fr && ref?.motor) {
        ejercidas.add("relecturaFranjaOcr");
        assert.deepEqual([L.franja.motor, L.franja.dpi, L.franja.renglones, L.franja.celdas],
          [ref.motor, Number.isFinite(ref.dpi) ? ref.dpi : undefined, fr.renglones, fr.celdas], `${id}: franja`);
      } else {
        assert.equal(L.franja, null, `${id}: sin relectura de franja`);
      }
      const pie = perfil.refuerzoPieOcr;
      if (pie && !(pie.motor === P.motor && pie.dpi === P.dpi)) {
        ejercidas.add("refuerzoPieOcr");
        assert.deepEqual([L.refuerzoPie.motor, L.refuerzoPie.dpi], [pie.motor, pie.dpi], `${id}: refuerzo del pie`);
      } else {
        assert.equal(L.refuerzoPie, null, `${id}: sin refuerzo del pie`);
      }
    }
  }
  assert.deepEqual([...ejercidas].sort(),
    ["dpiOcr", "lecturaOcr", "psmOcrPorProducto", "rayasDeTabla", "refuerzoDetalleOcr", "refuerzoPieOcr", "relecturaColumnaOcr", "relecturaFranjaOcr", "sinTrazosOcr"],
    "control: algún perfil ejerce cada propiedad de lectura");
});

// ── 2. el CLI, sobre un árbol sintético ─────────────────────────────────────────────────────

function arbol() {
  const raiz = mkdtempSync(join(tmpdir(), "fill-arbol-"));
  const pdf = (carpeta, nombre, fixture) => {
    const dir = join(raiz, "data", "estados_cuenta", carpeta);
    mkdirSync(dir, { recursive: true });
    const p = join(dir, nombre);
    writeFileSync(p, pdfDeTexto(parseFixture(xhtml(fixture))));
    return p;
  };
  const p1 = pdf("bbva", "bbva-2026-01.pdf", "estado-bbva-pie-y-resumen-no-concuerdan.xhtml");
  const p2 = pdf("bbva", "bbva-2026-02.pdf", "estado-bbva-sintetico.xhtml");
  const p3 = pdf("_cuentas/santander/captacion", "captacion-2026-02.pdf", "estado-santander-debito-mal-leido.xhtml");
  // Un ledger de verdad, con UN mes ya cargado (bbva 2026-02): ése no se mide.
  mkdirSync(join(raiz, "data", "base_datos"), { recursive: true });
  const db = join(raiz, "data", "base_datos", "ledger.sqlite");
  const h = openLedger(db);
  h.exec("CREATE TABLE estado_cuenta (institucion TEXT, periodo TEXT, origen_sha256 TEXT)");
  h.prepare("INSERT INTO estado_cuenta VALUES (?, ?, ?)").run("bbva", "2026-02", sha256(readFileSync(p2)));
  h.close();
  const cache = join(raiz, "cache");
  const correr = (...args) => {
    const r = spawnSync(process.execPath, [CLI, ...args, "--raiz", raiz, "--db", db, "--cache", cache, "--hoy", "2026-10-04"],
      { encoding: "utf8", cwd: RAIZ });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  return { raiz, db, cache, correr, p1, p3, limpiar: () => rmSync(raiz, { recursive: true, force: true }) };
}

const huella = (db) => readdirSync(dirname(db)).sort().map((f) => `${f}:${sha256(readFileSync(join(dirname(db), f)))}`);

test("CLI · `medir` rinde el fill por lado de cada pendiente y deja el ledger byte a byte igual", () => {
  const a = arbol();
  try {
    const antes = huella(a.db);
    const r = a.correr("medir");
    assert.equal(r.status, 0, r.err);
    assert.match(r.out, /bbva 2026-01 · perfil bbva\n\s+producción {2}cargos 100% · abonos 120%/);
    assert.match(r.out, /captacion 2026-02 · perfil santander-débito\n\s+producción {2}cargos 115% · abonos 100%/);
    assert.doesNotMatch(r.out, /bbva 2026-02/, "un mes ya cargado no se mide");
    assert.match(r.out, /2 leído\(s\) · 0 ya medido\(s\)/);
    assert.match(r.out, /MEDICIÓN de la lectura, no una verificación/);
    assert.deepEqual(huella(a.db), antes, "la medición no escribe ni un byte en el directorio del ledger");
    assert.equal(readdirSync(a.cache).length, 2, "una medición por documento medido");
  } finally { a.limpiar(); }
});

test("CLI · el caché es por SHA: el segundo `medir` no relee; --rehacer y un byte distinto sí", () => {
  const a = arbol();
  try {
    a.correr("medir");
    const archivos = readdirSync(a.cache).sort();
    const mtimes = archivos.map((f) => statSync(join(a.cache, f)).mtimeMs);
    const r = a.correr("medir");
    assert.match(r.out, /0 leído\(s\) · 2 ya medido\(s\)/);
    assert.match(r.out, /ya estaba medido: no se volvió a leer/);
    assert.deepEqual(readdirSync(a.cache).sort().map((f) => statSync(join(a.cache, f)).mtimeMs), mtimes, "nada se reescribió");
    assert.match(a.correr("medir", "--emisor", "bbva", "--periodo", "2026-01", "--rehacer").out, /1 leído\(s\) · 0 ya medido\(s\)/);
    // Otro documento en el MISMO mes (otros bytes ⇒ otro sha): no hereda la medición del anterior.
    writeFileSync(a.p3, pdfDeTexto(parseFixture(xhtml("estado-santander-debito-dos-lados-cortos.xhtml"))));
    const r3 = a.correr("medir");
    assert.match(r3.out, /1 leído\(s\) · 1 ya medido\(s\)/);
    assert.match(r3.out, /captacion 2026-02[^\n]*\n\s+producción {2}cargos 90% · abonos 86%/);
  } finally { a.limpiar(); }
});

test("CLI · `--estado`, `plan` y `pagina` SÓLO leen el caché, y la métrica de meses cargados no cambia", () => {
  const a = arbol();
  try {
    const antesEstado = a.correr();
    assert.equal(antesEstado.status, 0, antesEstado.err);
    assert.match(antesEstado.out, /⧗ 2026-01 {2}sin medir {2}sh ops\/cargar\.sh medir/);
    assert.match(antesEstado.out, /2 pendiente\(s\) sin medir todavía/);
    assert.equal(existsSync(a.cache), false, "mostrar no mide: el caché ni existe");
    const total = (o) => o.split("\n").find((l) => l.includes("TOTAL:"));

    a.correr("medir");
    const despues = a.correr();
    assert.equal(total(despues.out), total(antesEstado.out), "la métrica de meses cargados sigue igual");
    assert.match(despues.out, /⧗ 2026-01 {2}producción {2}cargos 100% · abonos 120%/);
    assert.match(despues.out, /⧗ 2026-02 {2}producción {2}cargos 115% · abonos 100%/);
    assert.match(despues.out, /\(medido el 2026-10-04\)/);
    assert.match(despues.out, /MEDICIÓN de la lectura, no una/);

    const plan = a.correr("plan");
    assert.match(plan.out, /sh ops\/cargar\.sh bbva 2026-01[^\n]*\n\s+producción {2}cargos 100% · abonos 120%/);

    const salida = join(a.raiz, "c.html");
    assert.equal(a.correr("pagina", "--salida", salida).status, 0);
    const html = readFileSync(salida, "utf8");
    assert.match(html, /<code>sh ops\/cargar\.sh bbva 2026-01<\/code><p class="medida"><span class="rot">producción<\/span> cargos 100% · abonos 120%/);
    assert.match(html, /no una verificación/);
    assert.doesNotMatch(html, /<script/);
  } finally { a.limpiar(); }
});

test("CLI · un pendiente que el plan detiene NO se mide, y se dice por qué", () => {
  const a = arbol();
  try {
    // Dos archivos del MISMO mes en la misma carpeta: el plan no elige cuál, y el instrumento tampoco.
    writeFileSync(join(dirname(a.p1), "otro-bbva-2026-01.pdf"), pdfDeTexto(parseFixture(xhtml("estado-bbva-seccion-tras-el-pie.xhtml"))));
    const r = a.correr();
    assert.match(r.out, /⧗ 2026-01 {2}no se mide \[dos-archivos-mismo-mes\]/);
    assert.doesNotMatch(a.correr("medir").out, /bbva 2026-01/);
  } finally { a.limpiar(); }
});
