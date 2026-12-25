// acciones/recorte — un renglón del PDF, sólo si el PLAN nombra ese documento.
//
// Implements: SPEC-app-local§8 · SPEC-app-local§9 · SPEC-app-local§10.
// El orden es el guard: parámetros cerrados → plan-item → sha → geometría de ESA lectura → ref →
// PNG. La imagen vive sólo en RAM y en un temporal 0700 que se borra en `finally`; el único estado
// persistente es una caché de geometría por sha + firma de lectura, sin texto ni cifras.
//
// UNA lectura para tres consumidores: la pantalla P2 dibuja el detalle, el recorte toma su
// geometría y el carril manual corrige sus `ref`. Las tres piden el detalle con `entradaDeLectura`
// (la misma lectura que `ops/dev/corregir.sh manual`), así que una `ref` elegida en la pantalla es
// la `ref` que el juez del CLI recibe, y la que el recorte rasteriza.

import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { correr } from "../verificar-receptor.mjs";
import { firmaDeLectura } from "../fill-rate-disco.mjs";
import { ver as verCorreccion } from "./corregir.mjs";
import { escribirJsonPrivado, shaDeArchivo } from "./json-privado.mjs";
import { negativa } from "./comun.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";
import { READER_LIMITS, runReader } from "../bounded-reader.mjs";

const MOTIVO_TEXTO_OCULTO = "texto-que-no-se-ve";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_CARGAR = join(RAIZ, "scripts", "cargar.mjs");
export const DIR_GEOMETRIA_DEFAULT = "data/cache/geometria-filas";
export const DPI_RECORTE = 144;
export const MARGEN_PT = 3;
export const ANCHO_CARTA_PX = 1224;
export const PREFIJO_TEMPORAL = "finanzas-recorte-";

const RE_SHA = /^[0-9a-f]{64}$/;
const RE_FIRMA = /^[0-9a-f]{16}$/;
const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;
const RE_REF = /^p\d+:\d+$/;
export const BASES_DE_LECTURA = Object.freeze(["produccion", "refuerzo"]);
/** Qué banda se rasteriza: el renglón (por PASO, §9) o la página entera («ver la página entera»). */
export const BANDAS = Object.freeze(["renglon", "pagina"]);
/**
 * LOS PARÁMETROS DE `/recorte`, cerrados. Ninguno es una ruta: el archivo lo resuelve el plan. Un
 * parámetro de más (`archivo`, `ruta`, `file`…) es alguien intentando nombrar un archivo, y se niega
 * con el mismo motivo que `huecos`: `archivo-fuera-de-la-carpeta`.
 */
export const PARAMETROS_DE_RECORTE = Object.freeze(["institucion", "periodo", "sha", "ref", "base", "banda"]);

/** La consulta cruda de `/recorte` → la petición, o la negativa nombrada. PURO. */
export function peticionDeRecorte(consulta = {}) {
  const extra = Object.keys(consulta).filter((k) => !PARAMETROS_DE_RECORTE.includes(k));
  if (extra.length) return negativa("archivo-fuera-de-la-carpeta");
  const p = {
    institucion: String(consulta.institucion ?? "").trim(), periodo: String(consulta.periodo ?? "").trim(),
    sha: String(consulta.sha ?? ""), ref: String(consulta.ref ?? ""),
    base: String(consulta.base ?? "produccion"), banda: String(consulta.banda ?? "renglon"),
  };
  // La fila del PDF se nombra por `ref` + sha del documento + base (SPEC-app-local§5): sin sha, no hay fila.
  if (!RE_SHA.test(p.sha)) return negativa("fila-sin-huella");
  if (!p.institucion || !RE_PERIODO.test(p.periodo) || !RE_REF.test(p.ref)
    || !BASES_DE_LECTURA.includes(p.base) || !BANDAS.includes(p.banda)) return negativa("peticion-incompleta");
  return { ok: true, peticion: p };
}

const argumentosDePlanItem = ({ institucion, periodo, raiz, db }, ocr) => [
  CLI_CARGAR, "plan-item", "--emisor", String(institucion ?? ""), "--periodo", String(periodo ?? ""),
  ...(ocr ? ["--ocr"] : []), ...(raiz ? ["--raiz", String(raiz)] : []), ...(db ? ["--db", String(db)] : []),
];

/** ¿`ruta` vive DENTRO de `dir`? (sin `..`, sin salir por un absoluto). */
const dentroDe = (dir, ruta) => {
  const r = relative(dir, ruta);
  return r !== "" && !r.startsWith("..") && !isAbsolute(r);
};

/**
 * El documento sale del MISMO `cargar plan-item` de la terminal (primero la vía de siempre, después
 * la del OCR, como `ops/dev/corregir.sh`); nunca de una ruta de la petición. La ruta que imprime es
 * relativa al `cwd` del hijo (la raíz del repo, `correr`): se resuelve contra ella y se exige que
 * caiga dentro de `<raiz>/data/estados_cuenta`, o no se lee.
 */
export async function documentoDelPlan(entrada = {}, ejecutar = correr) {
  if (!entrada.institucion || !RE_PERIODO.test(String(entrada.periodo ?? ""))) return negativa("peticion-incompleta");
  const estados = rutaHogar(join("data", "estados_cuenta"), resolve(entrada.raiz ?? RAIZ));
  let nadaPorCargar = true;
  for (const ocr of [false, true]) {
    const r = await ejecutar(argumentosDePlanItem(entrada, ocr), { esperaMs: 30000 });
    if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
    if (r?.codigo !== 0) {
      // `plan-item` sólo ofrece lo que aún no entró al ledger: «nada que cargar» es un mes ya ingerido
      // (o sin documento), NO un archivo fuera de la carpeta.
      if (!/\[(mes|alias)-sin-nada-que-cargar\]/.test(String(r?.stderr ?? ""))) nadaPorCargar = false;
      continue;
    }
    const lineas = String(r.stdout ?? "").trim().split("\n").filter(Boolean);
    if (lineas.length !== 1) return negativa("acuse-ilegible");
    const [ruta, institucion, perfil] = lineas[0].split("\t");
    if (!ruta || !institucion || !perfil) return negativa("acuse-ilegible");
    const archivo = resolve(RAIZ, ruta);
    if (!dentroDe(estados, archivo)) return negativa("archivo-fuera-de-la-carpeta");
    const sha = shaDeArchivo(archivo);
    if (!sha) return negativa("archivo-fuera-de-la-carpeta");
    return { ok: true, archivo, institucion, perfil, periodo: String(entrada.periodo), ocr, sha };
  }
  return negativa(nadaPorCargar ? "mes-sin-nada-que-cargar" : "archivo-fuera-de-la-carpeta");
}

/** La entrada de `ingesta-pdf --dry-run --detalle-json` para ESA lectura: la del carril manual. */
export const entradaDeLectura = (doc, { base = "produccion", db = null } = {}) => ({
  archivo: doc.archivo, institucion: doc.institucion, periodo: doc.periodo, perfil: doc.perfil,
  db, ocr: doc.ocr, baseRefuerzo: base === "refuerzo",
});

/** La firma cambia si cambia la lectura o la base (producción/refuerzo). */
export function firmaDeGeometria({ institucion, ocr, base = "produccion" }) {
  if (!BASES_DE_LECTURA.includes(base)) throw Object.assign(new Error("base de lectura desconocida"), { codigo: "base-desconocida" });
  return createHash("sha256").update(JSON.stringify({ lectura: firmaDeLectura({ institucion, ocr }), base })).digest("hex").slice(0, 16);
}

/** Ruta cerrada: ningún dato de la consulta puede construir una ruta arbitraria. */
export function rutaDeGeometria(dir, sha, firma) {
  if (!RE_SHA.test(String(sha)) || !RE_FIRMA.test(String(firma))) throw new Error("geometría: sha o firma inválida");
  return join(dir, `${sha}-${firma}.json`);
}

const mediana = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

/**
 * La banda se mide por PASO DE RENGLÓN, nunca por `y1-y0` (las palabras no tienen alto, §9): el paso
 * de una página es la mediana de la distancia entre topes de filas consecutivas. Una página con
 * menos de dos filas no tiene paso propio y lo DECLARA (`paso: null` ⇒ la página entera).
 * Devuelve exclusivamente `{ref,pagina,y0,paso}`: ni texto, ni fecha, ni importe.
 */
export function geometriaDeDetalle(detalle = {}) {
  const candidatas = [
    ...(Array.isArray(detalle.filas) ? detalle.filas : []),
    ...(Array.isArray(detalle.perdidas) ? detalle.perdidas : []),
  ].filter((f) => typeof f?.ref === "string" && Number.isInteger(f?.pagina) && Number.isFinite(f?.y0));
  const porPagina = new Map();
  for (const f of candidatas) {
    if (!porPagina.has(f.pagina)) porPagina.set(f.pagina, new Set());
    porPagina.get(f.pagina).add(f.y0);
  }
  const pasos = new Map();
  for (const [pagina, ysSet] of porPagina) {
    const ys = [...ysSet].sort((a, b) => a - b);
    const distancias = ys.slice(1).map((y, i) => y - ys[i]).filter((x) => x > 0);
    pasos.set(pagina, mediana(distancias));
  }
  const unicas = new Map();
  for (const f of candidatas) if (!unicas.has(f.ref)) unicas.set(f.ref, {
    ref: f.ref, pagina: f.pagina, y0: f.y0, paso: pasos.get(f.pagina) ?? null,
  });
  return [...unicas.values()].sort((a, b) => a.pagina - b.pagina || a.y0 - b.y0 || a.ref.localeCompare(b.ref));
}

function geometriaValida(x) {
  return Array.isArray(x) && x.every((f) => f && Object.keys(f).sort().join(",") === "pagina,paso,ref,y0"
    && typeof f.ref === "string" && Number.isInteger(f.pagina) && Number.isFinite(f.y0)
    && (f.paso === null || (Number.isFinite(f.paso) && f.paso > 0)));
}

export function leerGeometria(dir, sha, firma) {
  const ruta = rutaDeGeometria(dir, sha, firma);
  if (!existsSync(ruta)) return null;
  try {
    const g = JSON.parse(readFileSync(ruta, "utf8"));
    return geometriaValida(g) ? g : null;
  } catch { return null; }
}

/** La escritura de la caché pasa por la única que hay (`json-privado`: 0600, reemplazo atómico). */
export function escribirGeometria(dir, sha, firma, geometria) {
  if (!geometriaValida(geometria)) throw new Error("geometría inválida");
  const ruta = rutaDeGeometria(dir, sha, firma);
  escribirJsonPrivado(ruta, geometria);
  chmodSync(dir, 0o700);
  return ruta;
}

/**
 * EL DETALLE DE UN DOCUMENTO DEL PLAN, y su geometría sembrada en la caché en el MISMO acto: la
 * página que dibuja N renglones pide N recortes, y todos encuentran la geometría ya escrita (sin
 * esto, cada `<img>` relanzaría la extracción —la parte cara en un documento de imagen—).
 * `sha` (opcional) es el que el capitán vio: distinto del de hoy ⇒ `documento-cambio`.
 */
export async function detalleDelPlan(entrada = {}, { ejecutar = correr, cacheDir = rutaHogar(DIR_GEOMETRIA_DEFAULT, RAIZ) } = {}) {
  const base = entrada.base ?? "produccion";
  if (!BASES_DE_LECTURA.includes(base)) return negativa("peticion-incompleta");
  const doc = await documentoDelPlan(entrada, ejecutar);
  if (!doc.ok) return doc;
  if (entrada.sha && entrada.sha !== doc.sha) return negativa("documento-cambio");
  let leido = doc;
  let r = await verCorreccion(entradaDeLectura(leido, { base, db: entrada.db ?? null }), ejecutar);
  // Un estado de texto que la página no dibuja no se lee como texto: Corregir lo abre por OCR, la lectura
  // que la persona ya pidió desde la bandeja.
  if (!r.ok && r.rechazo === MOTIVO_TEXTO_OCULTO && !doc.ocr) {
    leido = { ...doc, ocr: true };
    r = await verCorreccion(entradaDeLectura(leido, { base, db: entrada.db ?? null }), ejecutar);
  }
  if (!r.ok) return negativa("documento-sin-lectura", { detalle: r.motivo });
  const geometria = geometriaDeDetalle(r.dato);
  escribirGeometria(cacheDir, leido.sha, firmaDeGeometria({ institucion: leido.institucion, ocr: leido.ocr, base }), geometria);
  return { ok: true, documento: leido, base, detalle: r.dato, geometria };
}

/** Argumentos medidos: 144 dpi, banda por paso + margen; sin paso, la página entera. */
export function argumentosDePdftoppm(archivo, prefijo, geometria, { ocr = false } = {}) {
  // El OCR lee la página con `-cropbox`: el recorte se mide en el mismo marco que sus palabras.
  const base = [...(ocr ? ["-cropbox"] : []), "-r", String(DPI_RECORTE), "-f", String(geometria.pagina), "-l", String(geometria.pagina)];
  if (Number.isFinite(geometria.paso)) {
    const escala = DPI_RECORTE / 72;
    const y = Math.max(0, Math.floor((geometria.y0 - MARGEN_PT) * escala));
    const h = Math.max(1, Math.ceil((geometria.paso + MARGEN_PT * 2) * escala));
    base.push("-x", "0", "-y", String(y), "-W", String(ANCHO_CARTA_PX), "-H", String(h));
  }
  return [...base, "-png", "-singlefile", archivo, prefijo];
}

const rasterizarConLimite = (bin, args, opciones) => runReader(bin, args, { limit: READER_LIMITS.raster, ...opciones });

/**
 * El PNG sólo existe dentro del temporal y vuelve como Buffer. El prefijo es SIEMPRE una ruta del
 * temporal (§10: `-` no es «stdout» para `pdftoppm`, es un archivo `-.png` en el `cwd`).
 */
export function pngDeRenglon(archivo, geometria, ejecutar = rasterizarConLimite, { ocr = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), PREFIJO_TEMPORAL));
  try {
    chmodSync(dir, 0o700);
    const prefijo = join(dir, "renglon");
    ejecutar("pdftoppm", argumentosDePdftoppm(archivo, prefijo, geometria, { ocr }), {
      cwd: dir, stdio: "ignore", timeout: 30000,
    });
    return readFileSync(`${prefijo}.png`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * El acto completo de `/recorte`. Un sha ajeno se niega ANTES de leer el detalle (cero bytes del
 * documento salen); la `ref` tiene que existir en la geometría de ESA lectura.
 * @returns {{ok:true, png:Buffer, geometria:object, banda:string} | {ok:false, motivo:string}}
 */
export async function recortar(consulta = {}, { ejecutar = correr, cacheDir = rutaHogar(DIR_GEOMETRIA_DEFAULT, RAIZ), rasterizar = pngDeRenglon, raiz = null, db = null } = {}) {
  const p = peticionDeRecorte(consulta);
  if (!p.ok) return p;
  const { institucion, periodo, sha, ref, base, banda } = p.peticion;
  const doc = await documentoDelPlan({ institucion, periodo, raiz, db }, ejecutar);
  if (!doc.ok) return doc;
  if (doc.sha !== sha) return negativa("documento-cambio");
  let ocr = doc.ocr;
  let geometria = leerGeometria(cacheDir, sha, firmaDeGeometria({ institucion: doc.institucion, ocr, base }));
  if (!geometria && !ocr) {
    geometria = leerGeometria(cacheDir, sha, firmaDeGeometria({ institucion: doc.institucion, ocr: true, base }));
    if (geometria) ocr = true;
  }
  if (!geometria) {
    const d = await detalleDelPlan({ institucion, periodo, raiz, db, base, sha }, { ejecutar, cacheDir });
    if (!d.ok) return d;
    geometria = d.geometria;
    ocr = d.documento.ocr;
  }
  const fila = geometria.find((f) => f.ref === ref);
  if (!fila) return negativa("fila-no-esta");
  // Entre el plan y la rasterización el archivo pudo cambiar: se vuelve a medir justo antes.
  if (shaDeArchivo(doc.archivo) !== sha) return negativa("documento-cambio");
  const banda_ = banda === "pagina" ? { ...fila, paso: null } : fila;
  try {
    return { ok: true, png: rasterizar(doc.archivo, banda_, undefined, { ocr }), geometria: fila, banda: fila.paso == null ? "pagina" : banda };
  } catch {
    return negativa("recorte-fallido");
  }
}

export const recorte = Object.freeze({ documentoDelPlan, detalleDelPlan, recortar });
