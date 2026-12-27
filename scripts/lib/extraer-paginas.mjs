// extraer-paginas — UNA sola puerta de entrada para "PDF → páginas con palabras
// posicionadas", con dos caminos detrás y, dentro del de OCR, dos MOTORES:
//
//   texto  → pdftotext -bbox-layout        (Amex y cualquier PDF que traiga capa de texto)
//   ocr    → pdftoppm -cropbox + tesseract --tsv (Santander, que manda PDFs de IMAGEN; -cropbox: lo que muestra un visor)
//          → pdftoppm + Vision (macOS)     (`motor:"vision"`, ver MOTORES más abajo)
//
// UNA PÁGINA, VARIAS LECTURAS (SPEC-F2§H1, recibo 0119). El camino de OCR sabe leer el MISMO
// raster con más de una configuración de tesseract y combinar los resultados POR REGIÓN. No es
// una comodidad: medido sobre los 8 estados de HSBC, el modo que arma el bloque de totales
// (`--psm 6`) es el mismo que rompe el desglose —que vive en celdas con bordes— y el que lee el
// desglose (`--psm 11`) destruye el bloque en los 8. Con UNA lectura siempre se pierde una
// región. La combinación es una PARTICIÓN del eje `y` y vive en `ocr-regiones.mjs` (PURA);
// acá sólo se decide qué se lee y con qué.
//
// Los dos devuelven la MISMA forma, así que todo lo que ya está construido río abajo
// —agruparFilas, candidatos, derivarRegla, extraerMovimientos, extraerTotales,
// verificarContraTotales, perfiles— no se entera de cuál corrió.
//
// POR QUÉ UNA SOLA PUERTA: `ingesta-pdf` y `señalar` tenían el bloque de extracción
// copiado. Agregar OCR en cada uno por separado es garantizar que dentro de tres meses
// lean distinto el mismo archivo, y que la regla que `señalar` aprendió no resuelva en
// `ingesta`. Un extractor, dos llamadores.
//
// FAIL-CLOSED, SIN DEGRADAR EN SILENCIO: si el PDF no trae capa de texto, esto NO
// arranca OCR solo. Tira `sin-capa-de-texto` y el CLI dice cómo pedirlo. OCR es una
// lectura con confianza y margen de error; que se active sola convertiría un archivo
// ilegible en datos plausibles sin que nadie lo haya decidido.
//
// Los errores llevan `.codigo` para que cada CLI escriba su propio mensaje y su propio
// exit, en vez de que esta librería imprima por ellos.

import { execFileSync } from "node:child_process";
import { rmSync, readdirSync, readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parsePaginas } from "./pdf-estado.mjs";
import { parseTsv, capaDeTextoVacia } from "./ocr-tsv.mjs";
import { combinarPorRegion } from "./ocr-regiones.mjs";
import { parseVision, idiomaVision, MIN_ALTO_VISION } from "./ocr-vision.mjs";
import { quitarTrazos } from "./pdf-trazos.mjs";
import { rayasDelPdf } from "./pdf-rayas.mjs";
import { READER_LIMITS, readerPresent, runReader } from "./bounded-reader.mjs";
import { TOPES_OCR, juzgarLecturaOcr, paginasDeInfo, tamanosDeInfo } from "./tope-ocr.mjs";
import { barrerTemporalesOcr, conArchivosPrivados, crearTemporalOcr } from "./ocr-temporal.mjs";
import { textoQueNoSeVe } from "./texto-que-no-se-ve.mjs";

const TIEMPO_AGOTADO_OCR = "la lectura OCR no terminó a tiempo y se detuvo";

function err(codigo, mensaje) {
  const e = new Error(mensaje);
  e.codigo = codigo;
  return e;
}

/**
 * Orden NATURAL de los PNG que emite pdftoppm (`p-1.png` … `p-10.png`).
 * En orden lexicográfico `p-10` va antes que `p-2`, y las páginas quedarían barajadas:
 * las filas seguirían bien formadas y los totales seguirían cuadrando, así que nada
 * fallaría — sólo que las fechas saldrían del mes equivocado. Es el mismo error que ya
 * te mordió: un resultado que cuadra no prueba que el orden esté bien.
 */
export function ordenNatural(a, b) {
  const n = (s) => { const m = /(\d+)(?=\.\w+$)/.exec(s); return m ? Number(m[1]) : 0; };
  return n(a) - n(b) || String(a).localeCompare(String(b));
}

export function binarioPresente(bin, flag = "-v") {
  return readerPresent(bin, flag);
}

/**
 * Reads the page count and the page boxes with `pdfinfo` and judges them against `TOPES_OCR` BEFORE any
 * page is rendered. Two calls: the count first, so a PDF with thousands of pages is refused without
 * listing them all, then the boxes of the pages that will be rendered. A PDF that `pdfinfo` cannot
 * measure is refused too (`ocr-sin-medidas`): an unmeasured page is not rendered.
 */
function medirParaOcr(file, dpi) {
  const info = (args) => {
    try { return runReader("pdfinfo", [...args, file], { limit: READER_LIMITS.info, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); }
    catch (e) {
      if (e.code === "ETIMEDOUT") throw err("ocr-tiempo-agotado", TIEMPO_AGOTADO_OCR);
      throw err("ocr-sin-medidas", "pdfinfo no pudo medir el PDF: no se leyó");
    }
  };
  const paginas = paginasDeInfo(info([]));
  const antes = juzgarLecturaOcr({ paginas, tamanos: [], dpi });
  if (!antes.ok && antes.codigo !== "ocr-sin-medidas") throw err(antes.codigo, antes.detalle);
  if (paginas == null) throw err("ocr-sin-medidas", "el PDF no dice cuántas páginas tiene");
  const tamanos = tamanosDeInfo(info(["-box", "-f", "1", "-l", String(paginas)]), paginas);
  const v = juzgarLecturaOcr({ paginas, tamanos: tamanos ?? [], dpi });
  if (!v.ok) throw err(v.codigo, v.detalle);
  return { paginas, tamanos };
}

/**
 * IDIOMA POR DEFECTO DEL OCR: español.
 * Este carril existe para los estados MEXICANOS que llegan como imagen (Santander, HSBC).
 * Leerlos con el modelo inglés no falla: devuelve palabras, sólo que algunas mal — medido
 * sobre `tests/fixtures/pdf-estado/estado-ocr-sintetico.xhtml` rasterizado a 300 dpi,
 * `-l eng` devuelve `limite` y `minimo` donde el documento dice `límite` y `mínimo`.
 * Los acentos los perdona `normalizarAncla` (borra diacríticos), pero una lectura que ya
 * inventa letras en las palabras fáciles no es la que uno quiere sobre las difíciles.
 */
export const LANG_OCR = "spa";

/** Idiomas que tesseract tiene instalados. [] si no se pueden listar. */
export function idiomasTesseract() {
  try {
    const out = runReader("tesseract", ["--list-langs"], { limit: READER_LIMITS.probe, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.includes(" "));
  } catch { return []; }
}

/**
 * LA LECTURA POR DEFECTO. `--psm 6` = "un bloque uniforme de texto". Medido contra 3, 4 y 11
 * sobre un estado real: los cuatro recuperan lo mismo, así que se elige el más barato de
 * explicar. La estructura de columnas NO la reconstruye el psm — la reconstruye `agruparFilas`
 * con las coordenadas, que es justo por lo que este camino existe.
 *
 * `psm` es un PARÁMETRO desde que hay un consumidor que lo necesita (§H1): hasta el recibo 0116
 * estaba escrito a mano y no se volvió parámetro a propósito, porque agregarlo sin bloqueo
 * concreto es construir de más.
 */
export const LECTURA_DEFAULT = { psm: "6" };

/**
 * Los argumentos de tesseract para UNA lectura. Hoy una lectura es sólo su `psm`, y eso es
 * deliberado: el barrido de configuraciones (recibo 0119 §5) midió otras palancas —lista negra
 * de caracteres, `textord_heavy_nr`— y ninguna cambia una decisión hoy. Una opción sin
 * consumidor es superficie que nadie prueba.
 */
export function argsTesseract(png, base, lang, { psm = LECTURA_DEFAULT.psm } = {}) {
  return [png, base, "--psm", String(psm), "-l", lang, "tsv"];
}

// ─── EL MOTOR DE LECTURA ES UN PARÁMETRO ───────────────────────────────────────────────────
//
// Hasta acá "OCR" quería decir "tesseract". Desde el recibo 0129 hay un bloqueo CONCRETO y
// MEDIDO que ninguna palanca de tesseract mueve: en los 8 estados de HSBC, con el alcance y la
// columna del desglose ya derivados del documento, NI UNA fila de cargo entrega su importe en
// la columna que el encabezado declara — y no la mueven el dpi (300/450/600, plana), ni el
// psm, ni `-gray`, ni `-mono`, ni `--oem`, ni la lista negra de caracteres. El plan de ingesta
// §5 reservaba para ese caso exactamente esto: un SEGUNDO MOTOR que hable el mismo contrato.
//
// LO QUE ESTO NO ES. No es una tubería paralela: Vision entra por la MISMA puerta, devuelve la
// MISMA forma y todo lo de río abajo —perfiles, siluetas, `agruparFilas`, `extraerTotales`,
// el CUADRE, el dedup, el congelado— corre idéntico y no se entera. Cambiar de motor cambia
// QUÉ SE LEYÓ, jamás QUIÉN JUZGA. Un saldo leído por Vision confirma bajo las mismas
// condiciones que uno leído por tesseract: si el estado cuadra.
//
// LA LISTA ES CERRADA y lo que no está NIEGA. Un motor que cae a un default es un documento
// leído por algo que nadie eligió.
export const MOTORES = new Set(["tesseract", "vision"]);
export const MOTOR_DEFAULT = "tesseract";

/**
 * EL NIVEL DE RECONOCIMIENTO DE VISION — el análogo del `psm` de tesseract, y la única palanca
 * de este motor. `accurate` es la red neuronal completa; `fast` es el detector rápido, pensado
 * para vídeo. Sobre un documento se elige `accurate` y no se ofrece un default distinto: medido
 * sobre los 8 estados de HSBC, `fast` devuelve 23433 de 23666 palabras por DEBAJO del umbral de
 * duda del repo — lee el pie de los 8 y ninguna de esas lecturas es creíble.
 */
export const NIVEL_VISION_DEFAULT = "accurate";

const AQUI = dirname(fileURLToPath(import.meta.url));
export const FUENTE_VISION = join(AQUI, "vision-ocr.swift");

/**
 * El binario del shim de Vision, compilado bajo demanda y cacheado POR HASH DEL FUENTE.
 *
 * POR QUÉ SE COMPILA Y NO SE INTERPRETA: `swift archivo.swift` tarda ~48 s por invocación
 * medido en esta máquina; el binario compilado arranca en <1 s. Y por qué se cachea por HASH y
 * no por ruta o fecha: un binario viejo respondiendo por un fuente nuevo es un motor que ya no
 * es el que está escrito, leyendo documentos en silencio. Cambiar el `.swift` invalida el
 * caché por construcción.
 *
 * El binario se escribe con nombre temporal y se RENOMBRA: dos procesos compilando a la vez
 * no pueden dejar medio binario en la ruta buena.
 *
 * `FC_VISION_BIN` lo pone el finco.app del instalador: la Mac de otra persona no tiene `swiftc`, así que
 * el paquete trae el shim ya compilado desde ESTE mismo fuente (`ops/dev/empaquetar.sh`).
 */
export function binarioVision(fuente = FUENTE_VISION) {
  const precompilado = process.env.FC_VISION_BIN;
  if (precompilado && existsSync(precompilado)) return precompilado;
  if (!existsSync(fuente)) throw err("vision-sin-fuente", `falta \`${fuente}\``);
  const sha = createHash("sha256").update(readFileSync(fuente)).digest("hex").slice(0, 16);
  const bin = join(tmpdir(), `fc-vision-${sha}`);
  if (existsSync(bin)) return bin;
  if (!binarioPresente("swiftc", "--version")) {
    throw err("vision-ausente", "falta `swiftc` (Vision necesita las Command Line Tools de Xcode)");
  }
  const tmp = `${bin}.${process.pid}`;
  try {
    execFileSync("swiftc", ["-O", fuente, "-o", tmp], { stdio: ["ignore", "ignore", "pipe"] });
  } catch {
    throw err("vision-compilacion-fallo", "no se pudo compilar el shim de Vision");
  }
  try { execFileSync("mv", [tmp, bin], { stdio: ["ignore", "ignore", "ignore"] }); }
  catch { rmSync(tmp, { force: true }); throw err("vision-compilacion-fallo", "no se pudo instalar el shim de Vision"); }
  return bin;
}

/**
 * UNA invocación para TODAS las páginas: el arranque del proceso es lo caro de este motor, y
 * pagarlo por página multiplicaría por N un costo que no depende de N.
 */
function leerConVision(pngs, { lang, dpi, nivel }) {
  const bcp47 = idiomaVision(lang);
  if (!bcp47) throw err("vision-idioma-desconocido", `Vision no tiene traducción para el idioma '${lang}'`);
  const bin = binarioVision();
  let salida;
  try {
    salida = runReader(bin, ["--nivel", nivel, "--lang", bcp47, "--min-alto", String(MIN_ALTO_VISION), ...pngs],
      { limit: READER_LIMITS.vision, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e) {
    if (e.code === "ETIMEDOUT") throw err("ocr-tiempo-agotado", TIEMPO_AGOTADO_OCR);
    throw err("vision-fallo", "Vision no pudo leer las páginas rasterizadas");
  }
  return parseVision(salida, { dpi });
}

/**
 * @param {string} file  ruta al PDF
 * @param {object} [opts]
 * @param {boolean} [opts.ocr=false]  usar el camino de OCR en vez de la capa de texto
 * @param {boolean} [opts.identificacion=false]  sólo portada, render acotado y timeout;
 *        el consumidor conserva metadatos, nunca movimientos (SPEC-app-local§elegir-pdf).
 * @param {number}  [opts.dpi=300]    resolución del render (y escala para volver a puntos)
 * @param {string}  [opts.lang="spa"] idioma de tesseract (ver LANG_OCR)
 * @param {object}  [opts.lectura]    la lectura de FONDO (`{psm}`); default `LECTURA_DEFAULT`
 * @param {Array<{lectura:object, banda:(paginas:Array)=>Array<{numero,y0,y1}>}>} [opts.regiones]
 *        lecturas que MANDAN en su banda. Quién las declara: el perfil (`lecturaOcr`), leído
 *        por `lecturaOcrDeArtefacto`. Sin regiones, esto hace UNA lectura, la de siempre.
 * @param {string} [opts.motor="tesseract"]  qué motor lee el ráster (ver MOTORES)
 * @param {string} [opts.nivel]  sólo `motor:"vision"`: `accurate` (default) | `fast`
 * @param {number} [opts.bytesMax]  only a test passes it: lowers `TOPES_OCR.bytesEscritos`, never raises it
 * @param {boolean} [opts.sinTrazos=false]  rasterizar el documento SIN su capa de trazos
 *        vectoriales (SPEC-F2§H1, ver `pdf-trazos.mjs`). Quién lo declara: el perfil
 *        (`sinTrazosOcr`), leído por `sinTrazosDeArtefacto`. **Nunca se activa solo.**
 * @param {(informe:object)=>void} [opts.informarTrazos]  se llama UNA vez con los conteos del
 *        des-lineado (páginas, streams parchados/saltados, operadores anulados). Existe para que
 *        el CLI pueda IMPRIMIR que la lectura fue des-lineada: una capa quitada en silencio es
 *        una lectura distinta que nadie eligió. Leak-safe: son conteos, no bytes.
 * @param {boolean} [opts.rayas=false]  adjuntar a cada página las RAYAS de su capa vectorial
 *        (SPEC-F2§B11-GEO, ver `pdf-rayas.mjs`). Quién lo declara: el perfil (`rayasDeTabla`),
 *        leído por `rayasDeArtefacto`. **Nunca se activa solo**, igual que el des-lineado.
 * @param {(informe:object)=>void} [opts.informarRayas]  los conteos de la lectura geométrica.
 * @returns {Array<{numero:number, palabras:Array<{x,y,x2,texto,conf?}>, rayas?:Array}>}
 */
export function extraerPaginas(file, opts = {}) {
  const paginas = leerPaginas(file, opts);
  if (!opts.rayas) return paginas;
  return adjuntarRayas(file, paginas, opts.informarRayas);
}

/**
 * LAS RAYAS SE LEEN DEL ARCHIVO ORIGINAL, y eso importa cuando `sinTrazos` está puesto: ahí el
 * ráster sale de una COPIA des-lineada, pero la pregunta «¿dónde dibujó el banco su tabla?» se le
 * hace al documento entero. Quitar una capa para leer mejor no es olvidarla.
 *
 * NO TIRA. La geometría es un REFUERZO —el alcance tiene otras dos fuentes antes—, así que un PDF
 * del que no se pueda leer devuelve páginas SIN la clave `rayas`, y quien pregunta distingue «no
 * dibuja» de «no se miró» por la ausencia de la clave, no por una lista vacía. Lo contrario
 * —abortar la ingesta porque el refuerzo falló— rompería lo que hoy funciona.
 */
function adjuntarRayas(file, paginas, informar) {
  let inf;
  // SPEC-F2§B11-SIGNO — los SELLOS viajan con las rayas: son la misma lectura del archivo (un solo
  // recorrido de su capa estructural), y separarlos en dos opciones dejaría una superficie leyendo
  // rayas sin sellos —el instrumento midiendo una composición que la ingesta no corre—. Quien los
  // CONSUME es el perfil (`leerSigno`, lista cerrada); los demás no los miran.
  try { inf = rayasDelPdf(readFileSync(file), { glifos: true }); } catch { inf = null; }
  if (!inf) return paginas;
  for (const pg of paginas) {
    const g = inf.paginas.find((p) => p.numero === pg.numero);
    if (g && g.ok) { pg.rayas = g.rayas; pg.glifos = g.glifos; }
  }
  if (typeof informar === "function") {
    const { paginas: pgs, ...conteos } = inf;
    informar({ ...conteos, paginas: pgs.length, paginas_ciegas: pgs.filter((p) => !p.ok).length });
  }
  return paginas;
}

export const LIMITES_IDENTIFICACION = Object.freeze({ lado: 1800, esperaMs: 20000, bytesSalida: 2 * 1024 * 1024 });

function leerPaginas(file, { ocr = false, dpi = 300, lang = LANG_OCR, lectura = LECTURA_DEFAULT, regiones = [], motor = MOTOR_DEFAULT, nivel = NIVEL_VISION_DEFAULT, sinTrazos = false, informarTrazos = null, identificacion = false, bytesMax = Infinity } = {}) {
  if (identificacion && (!ocr || motor !== MOTOR_DEFAULT || regiones.length || sinTrazos)) throw err("identificacion-invalida", "la identificación usa una página y una lectura de tesseract");
  const fin = Date.now() + LIMITES_IDENTIFICACION.esperaMs;
  const acotado = () => identificacion ? { timeout: Math.max(1, fin - Date.now()), maxBuffer: LIMITES_IDENTIFICACION.bytesSalida } : {};
  const falloOcr = (e, mensaje) => e?.code === "ETIMEDOUT" ? err("ocr-tiempo-agotado", TIEMPO_AGOTADO_OCR) : err("ocr-fallo", mensaje);
  if (!MOTORES.has(motor)) {
    throw err("motor-desconocido", `motor '${motor}' desconocido (${[...MOTORES].join(" | ")})`);
  }
  // Un motor que lee PÍXELES sin ráster no existe. Sin este guard, `--motor vision` sin
  // `--ocr` devolvía la capa de texto y anunciaba Vision: el motor mintiendo sobre quién leyó.
  // Es la misma frontera que `segundo-lector-seria-el-mismo` (§DL).
  if (motor !== MOTOR_DEFAULT && !ocr) {
    throw err("motor-sin-ocr", `el motor '${motor}' lee el RÁSTER: necesita --ocr`);
  }
  // El des-lineado sólo existe del lado del RÁSTER: lo que cura es que el rasterizador pinte
  // la capa de trazos encima de la del texto. Por el camino de la capa de texto no hay
  // rasterizador, así que "sin trazos" no querría decir nada — y devolver la misma lectura
  // ANUNCIANDO que fue des-lineada es exactamente el defecto que cerró `motor-sin-ocr`.
  if (sinTrazos && !ocr) {
    throw err("sin-trazos-sin-ocr", "el des-lineado actúa sobre el RÁSTER: necesita --ocr");
  }
  if (!ocr) {
    if (!binarioPresente("pdftotext")) {
      throw err("pdftotext-ausente", "el extractor de PDF no está instalado (brew install poppler)");
    }
    let xhtml;
    try {
      xhtml = runReader("pdftotext", ["-bbox-layout", file, "-"], { limit: READER_LIMITS.text, encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
    } catch (e) {
      if (e.code === "ETIMEDOUT") throw err("pdftotext-tiempo-agotado", "pdftotext no terminó de leer el archivo a tiempo");
      throw err("pdftotext-fallo", "pdftotext no pudo leer el archivo (¿PDF cifrado o con contraseña?)");
    }
    const paginas = parsePaginas(xhtml);
    if (paginas.length === 0) throw err("sin-paginas", "el PDF no produjo ni una página");
    if (capaDeTextoVacia(paginas)) {
      throw err("sin-capa-de-texto", "el PDF no trae capa de texto: es una IMAGEN. Necesita OCR (--ocr).");
    }
    // Antes de que cualquier parser de banco lea una palabra: un texto que la página no dibuja no se carga solo.
    // Sólo cuenta; ni una palabra ni una ruta sale de aquí.
    const noSeVe = textoQueNoSeVe(file, xhtml);
    if (noSeVe.palabras > 0) {
      throw err("texto-que-no-se-ve", `el texto del PDF trae al menos ${noSeVe.palabras} palabra(s) que la página no dibuja; léelo por OCR (--ocr)`);
    }
    return paginas;
  }

  // La PARTICIÓN POR REGIONES de `lecturaOcr` es una cura del tradeoff de `psm` de tesseract (el
  // modo que arma el bloque rompe el desglose y viceversa, §H1): BANDAS a todo el ancho, leídas con
  // OTRA segmentación. Vision no tiene `psm`, así que una región declarada así no tiene traducción
  // acá. Se NIEGA en vez de ignorarla: tragársela en silencio leería la banda del bloque con lo que
  // no la arma y el rechazo saldría con el nombre de otra cosa.
  //
  // ENMENDADO (SPEC-F2§B11-COLUMNA, propuesto al capitán): esta negativa NO dice que Vision no pueda
  // leer una región. Releer una COLUMNA con el MISMO motor y el MISMO dpi —otra ventana sobre el
  // mismo ráster, no otra segmentación— está MEDIDO como la cura de un detalle que la página
  // completa no devuelve (unique 2026-06), y vive en `leerRecortes`, no acá. Lo medido como inútil
  // con Vision (0/9 en hsbc, recibo 0151) fueron BANDAS a todo el ancho; en santander las bandas
  // también leen PEOR. La regla de este guard sigue entera para lo que nombra: bandas de `lecturaOcr`.
  if (motor === "vision" && regiones.length) {
    throw err("vision-sin-regiones", "el motor 'vision' hace UNA lectura: la partición por regiones es de tesseract");
  }
  for (const bin of ["pdftoppm", ...(identificacion ? [] : ["pdfinfo"]), ...(motor === MOTOR_DEFAULT ? ["tesseract"] : [])]) {
    if (!binarioPresente(bin)) throw err("ocr-ausente", `falta el binario \`${bin}\``);
  }
  // El idioma se comprueba ANTES de rasterizar nada. Sin esto, un idioma no instalado
  // aparecía recién como `ocr-fallo` en la página 1 —después de gastar el render— y con un
  // mensaje que no nombraba la causa. Es el mismo criterio que el gate de los binarios:
  // fail-closed y por su nombre.
  const idiomas = motor === MOTOR_DEFAULT ? idiomasTesseract() : [];
  if (idiomas.length && !idiomas.includes(lang)) {
    throw err("ocr-idioma-ausente", `tesseract no tiene instalado el idioma '${lang}' (tiene: ${idiomas.length} idiomas)`);
  }
  if (motor === "vision" && !idiomaVision(lang)) {
    throw err("vision-idioma-desconocido", `Vision no tiene traducción para el idioma '${lang}'`);
  }

  // The caps come before the folder exists: a refused PDF leaves nothing on disk.
  const medidas = identificacion ? null : medirParaOcr(file, dpi);
  barrerTemporalesOcr();
  const dir = crearTemporalOcr("leer");
  try {
    // EL INSUMO DEL RÁSTER. Por default es el archivo tal cual. Con `sinTrazos` es una COPIA
    // sin su capa de trazos, escrita 0600 dentro del mismo temporal que el `finally` borra
    // pase lo que pase: es un estado de cuenta, y dejar una copia tirada es dejarlo en claro
    // fuera de `data/`. El original NO se toca — este carril no reescribe un solo byte del
    // documento del capitán.
    let entrada = file;
    if (sinTrazos) {
      let informe;
      try {
        informe = quitarTrazos(readFileSync(file));
      } catch (e) {
        if (e.codigo) throw e;
        throw err("sin-trazos-fallo", "no se pudo quitar la capa de trazos del PDF");
      }
      entrada = join(dir, "sin-trazos.pdf");
      writeFileSync(entrada, informe.pdf, { mode: 0o600 });
      if (typeof informarTrazos === "function") {
        const { pdf: _omitido, ...conteos } = informe;
        informarTrazos(conteos);
      }
    }
    // One page per call: each has its own deadline and the bytes written are counted after each page, so a
    // read stops at the page that passes the budget instead of at the end of the whole document.
    let pngs;
    if (identificacion) {
      try {
        conArchivosPrivados(() => runReader("pdftoppm", ["-cropbox", "-r", String(dpi), "-f", "1", "-l", "1", "-scale-to", String(LIMITES_IDENTIFICACION.lado), "-png", entrada, join(dir, "p")], { limit: READER_LIMITS.raster, ...acotado(), stdio: ["ignore", "ignore", "ignore"] }));
      } catch (e) {
        throw falloOcr(e, "pdftoppm no pudo rasterizar el PDF");
      }
      pngs = readdirSync(dir).filter((f) => f.endsWith(".png")).sort(ordenNatural);
    } else {
      pngs = [];
      let bytes = 0;
      const tope = Math.min(TOPES_OCR.bytesEscritos, bytesMax);
      for (let n = 1; n <= medidas.paginas; n++) {
        try {
          conArchivosPrivados(() => runReader("pdftoppm", ["-cropbox", "-r", String(dpi), "-f", String(n), "-l", String(n), "-singlefile", "-png", entrada, join(dir, `p-${n}`)], { limit: READER_LIMITS.raster, timeout: TOPES_OCR.esperaPorPaginaMs, stdio: ["ignore", "ignore", "ignore"] }));
        } catch (e) {
          throw falloOcr(e, "pdftoppm no pudo rasterizar el PDF");
        }
        const png = `p-${n}.png`;
        if (!existsSync(join(dir, png))) throw err("ocr-fallo", "pdftoppm no produjo una página");
        bytes += statSync(join(dir, png)).size;
        if (bytes > tope) throw err("ocr-demasiado-disco", `las páginas leídas pasan de ${Math.round(tope / 1048576)} MB`);
        pngs.push(png);
      }
    }
    if (!pngs.length) throw err("ocr-fallo", "pdftoppm no produjo ninguna página");

    // El motor alterno lee el MISMO ráster —mismo pdftoppm, mismo dpi—, que es lo que hace
    // comparables las coordenadas y, con ellas, los conteos de los dos motores.
    if (motor === "vision") {
      const paginas = leerConVision(pngs.map((f) => join(dir, f)), { lang, dpi, nivel });
      if (capaDeTextoVacia(paginas)) {
        throw err("ocr-vacio", "Vision no recuperó texto: el render puede estar en blanco o el idioma no corresponde");
      }
      return paginas;
    }

    // UNA rasterización, N lecturas. El render es lo caro y es lo que NO cambia entre
    // lecturas: leer el MISMO raster es además lo que hace comparables las coordenadas, que
    // es la condición para poder combinar por región.
    const leerTodo = (cfgLectura, etiqueta) => {
      const paginas = [];
      for (const [i, png] of pngs.entries()) {
        const base = join(dir, `pag${i + 1}-${etiqueta}`);
        try {
          conArchivosPrivados(() => runReader("tesseract", argsTesseract(join(dir, png), base, lang, cfgLectura),
            { limit: READER_LIMITS.ocr, ...acotado(), env: identificacion ? { ...process.env, OMP_THREAD_LIMIT: "1" } : process.env, stdio: ["ignore", "ignore", "ignore"] }));
        } catch (e) {
          throw falloOcr(e, `tesseract falló en la página ${i + 1} (¿falta el idioma '${lang}'?)`);
        }
        if (identificacion && statSync(`${base}.tsv`).size > LIMITES_IDENTIFICACION.bytesSalida) throw err("ocr-fallo", "la identificación produjo demasiado texto");
        const [pg] = parseTsv(readFileSync(`${base}.tsv`, "utf8"), { numero: i + 1, dpi });
        paginas.push({ numero: i + 1, palabras: pg.palabras });
      }
      return paginas;
    };

    const fondo = leerTodo(lectura, "f");
    if (capaDeTextoVacia(fondo, identificacion ? 1 : 20)) {
      throw err("ocr-vacio", "el OCR no recuperó texto: el render puede estar en blanco o el idioma no corresponde");
    }
    if (!regiones.length) return fondo;

    // Cada región se LEE con lo suyo y después dice DÓNDE manda. La banda la deriva la propia
    // región de SU lectura (nunca una `y` fija: sería la medición de hoy disfrazada de regla).
    // Si no la encuentra, la región no aporta y queda el fondo — y lo que sigue rechaza por su
    // nombre (para hsbc, `bloque-de-totales-no-formado`), que es la falla correcta: el bloque
    // de verdad no se formó. No hay degradación silenciosa acá porque no hay éxito silencioso.
    const bandas = [];
    for (const [i, r] of regiones.entries()) {
      const paginas = leerTodo(r.lectura, `r${i}`);
      for (const b of r.banda(paginas) || []) {
        const pg = paginas.find((p) => p.numero === b.numero);
        bandas.push({ ...b, palabras: pg ? pg.palabras : [] });
      }
    }
    return combinarPorRegion(fondo, bandas);
  } finally {
    // El temporal vive en /tmp y se borra pase lo que pase: son páginas de un estado de
    // cuenta rasterizadas, y dejarlas tiradas es dejar el estado en claro fuera de data/.
    rmSync(dir, { recursive: true, force: true });
  }
}

// ─── LEER RECORTES: la MISMA lectura con otra ventana (SPEC-F2§B11-COLUMNA) ──────────────────
//
// La relectura de la columna de importes (`relectura-columna.mjs`, PURO) dice QUÉ rectángulos de
// QUÉ páginas releer; esto los rasteriza con el MISMO `pdftoppm` y el MISMO dpi de la lectura que
// se está completando y los lee con el MISMO motor, en UNA invocación para todos (el arranque es lo
// caro de Vision). Las palabras vuelven en PUNTOS DE PÁGINA: el desplazamiento del recorte se suma
// acá, una vez, para que la combinación río abajo no tenga que saber que hubo un recorte.
//
// LA LISTA DE MOTORES ES CERRADA Y HOY ES UNO: Vision, el único con un consumidor medido. Tesseract
// ya tiene su partición (las bandas de `lecturaOcr`), y una opción sin consumidor es superficie que
// nadie prueba. Lo que no está se NIEGA por su nombre.
export const MOTORES_DE_RECORTE = new Set(["vision"]);

/**
 * La ventana en PÍXELES de un recorte a `dpi`: lo que `pdftoppm -x -y -W -H` pide. PURA. Se
 * redondea HACIA AFUERA (piso del origen, techo del extremo): un recorte que se quedara corto
 * cortaría el borde del glifo que vino a leer.
 */
export function ventanaDeRecorte({ x0, y0, x1, y1 }, dpi) {
  const s = dpi / 72;
  const X = Math.max(0, Math.floor(x0 * s));
  const Y = Math.max(0, Math.floor(y0 * s));
  return { X, Y, W: Math.ceil(x1 * s) - X, H: Math.ceil(y1 * s) - Y };
}

/**
 * De puntos DEL RECORTE a puntos DE PÁGINA. PURA. El motor devolvió coordenadas relativas a la
 * imagen recortada (ya divididas por dpi/72, como toda lectura); se les suma el origen de la ventana
 * en puntos. Es la única cuenta de esta puerta que, mal hecha, deja cada importe en una fila ajena.
 */
export function aPuntosDePagina(palabras, { X, Y }, dpi) {
  const s = dpi / 72;
  const dx = X / s, dy = Y / s;
  return (palabras || []).map((w) => ({ ...w, x: w.x + dx, x2: w.x2 + dx, y: w.y + dy }));
}

/**
 * Lee RECTÁNGULOS de páginas de un PDF con el motor dado.
 *
 * @param {string} file el PDF
 * @param {object} opts
 * @param {Array<{numero:number, x0:number, y0:number, x1:number, y1:number}>} opts.recortes en
 *   puntos de página (el marco de las palabras y de las rayas)
 * @param {string} [opts.motor="vision"] ver `MOTORES_DE_RECORTE`
 * @param {number} [opts.dpi=300] la MISMA resolución de la lectura que se completa
 * @param {string} [opts.lang=LANG_OCR] the OCR languages
 * @param {string} [opts.nivel=NIVEL_VISION_DEFAULT] the Vision recognition level
 * @param {(pngs:string[], o:{lang,dpi,nivel})=>Array<{numero,palabras}>} [opts.leerPngs] SÓLO para
 *   el test: sustituye al motor (mismo recurso que `abrir` en `pantalla.mjs`). Es un parámetro de
 *   función, no una bandera de CLI.
 * @returns {Array<{numero,x0,y0,x1,y1,palabras}>} un elemento por recorte, en el MISMO orden, con
 *   sus palabras en puntos de página.
 */
export function leerRecortes(file, { recortes, motor = "vision", dpi = 300, lang = LANG_OCR, nivel = NIVEL_VISION_DEFAULT, leerPngs = null } = {}) {
  if (!MOTORES_DE_RECORTE.has(motor)) {
    throw err("recorte-motor-no-soportado", `leer recortes con el motor '${motor}' no está medido (${[...MOTORES_DE_RECORTE].join(" | ")})`);
  }
  if (!Array.isArray(recortes) || !recortes.length) throw err("recorte-vacio", "no se pidió ningún recorte");
  for (const r of recortes) {
    const ok = Number.isInteger(r?.numero) && r.numero >= 1
      && [r.x0, r.y0, r.x1, r.y1].every(Number.isFinite) && r.x0 < r.x1 && r.y0 < r.y1;
    if (!ok) throw err("recorte-invalido", "un recorte sin página o con un rectángulo vacío o invertido");
  }
  if (!binarioPresente("pdftoppm")) throw err("ocr-ausente", "falta el binario `pdftoppm`");
  const leer = typeof leerPngs === "function" ? leerPngs : leerConVision;
  barrerTemporalesOcr();
  const dir = crearTemporalOcr("recorte");
  try {
    const ventanas = recortes.map((r) => ventanaDeRecorte(r, dpi));
    const pngs = [];
    for (const [i, r] of recortes.entries()) {
      const v = ventanas[i];
      const base = join(dir, `r${i + 1}`);
      try {
        conArchivosPrivados(() => runReader("pdftoppm", ["-cropbox", "-r", String(dpi), "-f", String(r.numero), "-l", String(r.numero),
          "-x", String(v.X), "-y", String(v.Y), "-W", String(v.W), "-H", String(v.H),
          "-singlefile", "-png", file, base], { limit: READER_LIMITS.raster, timeout: TOPES_OCR.esperaPorPaginaMs, stdio: ["ignore", "ignore", "ignore"] }));
      } catch (e) {
        if (e.code === "ETIMEDOUT") throw err("ocr-tiempo-agotado", TIEMPO_AGOTADO_OCR);
        throw err("ocr-fallo", `pdftoppm no pudo rasterizar el recorte ${i + 1}`);
      }
      if (!existsSync(`${base}.png`)) throw err("ocr-fallo", `pdftoppm no produjo el recorte ${i + 1}`);
      pngs.push(`${base}.png`);
    }
    const leidas = leer(pngs, { lang, dpi, nivel });
    return recortes.map((r, i) => {
      const pg = (leidas || []).find((p) => p.numero === i + 1);
      return { ...r, palabras: aPuntosDePagina(pg ? pg.palabras : [], ventanas[i], dpi) };
    });
  } finally {
    // Son pedazos rasterizados de un estado de cuenta: se borran pase lo que pase.
    rmSync(dir, { recursive: true, force: true });
  }
}
