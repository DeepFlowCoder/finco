// fill-rate-disco — el armado IMPURO del instrumento de fill rate: leer un PDF con la lectura de
// producción y la de refuerzo que declara su perfil, en DRY-RUN, y cachear el resultado por el
// sha del archivo. La medición en sí es PURA y vive en `fill-rate.mjs`.
//
// NO ESCRIBE AL LEDGER, Y NO PUEDE: este módulo no importa `ledger.mjs` ni abre sqlite (el test
// del CLI mide que el directorio del libro queda byte a byte igual tras `medir`). Lo único que escribe es el caché: un JSON por documento,
// con porcentajes, conteos y motivos — la misma clase de salida que ya imprime la terminal —,
// bajo `data/` (gitignored). Ni la ruta del archivo viaja: el documento se nombra por su sha.
//
// LA LECTURA ES LA DE LA INGESTA, por la MISMA resolución de perfil. Las hermanas que
// `ingesta-pdf` consulta para armar su lectura (`dpiOcr`, `lecturaOcr`, `psmOcr`, `sinTrazos`,
// `rayas`, `refuerzoDetalleOcr`, `relecturaColumnaOcr`, `relecturaFranjaOcr`, más `refuerzoPieOcr`) se consultan acá
// igual, y un test recorre
// TODOS los perfiles de `PERFILES` y exige que `lecturasDelPerfil` honre cada propiedad de
// lectura que el perfil declara: una que llegue a la ingesta y no acá haría que el instrumento
// midiera una lectura que nadie corre. La COMPOSICIÓN (qué opción va con qué) sigue escrita dos veces —
// la ingesta la entrelaza con `--dpi`/`--motor`/`--base-refuerzo`— y eso queda DECLARADO
// (recibo 0224 §huecos), no disimulado.
//
// EL CACHÉ SE INVALIDA POR LA FIRMA DE LA LECTURA, NO POR EL CÓDIGO. La clave es
// `<sha>-<firma>`, y la firma es la configuración entera (versión de la medición, perfil, las
// opciones de las tres lecturas). Si el perfil cambia cómo se lee, la medición vieja deja de
// encontrarse sola. Si cambia el EXTRACTOR sin cambiar la configuración, no: por eso cada
// medición lleva su fecha (`medido_en`), las superficies la imprimen, y `medir --rehacer` existe.
//
// UNA LECTURA OCR A LA VEZ: todo es síncrono (`extraerPaginas` usa `execFileSync`), así que el
// bucle de `cargar medir` nunca corre dos rasterizaciones en paralelo.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { extraerPaginas, leerRecortes, LANG_OCR, MOTOR_DEFAULT } from "./extraer-paginas.mjs";
import { extraerTotales } from "./pdf-estado.mjs";
import {
  resolverPerfil, dpiOcrDeArtefacto, lecturaOcrDeArtefacto, psmOcrDeArtefacto, sinTrazosDeArtefacto,
  rayasDeArtefacto, refuerzoDetalleOcrDeArtefacto, refuerzoPieOcrDeArtefacto, relecturaColumnaDeArtefacto,
  relecturaFranjaDeArtefacto,
} from "./perfil-de-artefacto.mjs";
import { estadoDeLectura, reforzarLecturaPorCuadre } from "./reforzar-lectura.mjs";
import { columnaDeImportes, releerColumna } from "./relectura-columna.mjs";
import { extenderConFranja } from "./relectura-franja.mjs";
import { reforzarLecturaPorPie } from "./ocr-pie.mjs";
import { VERSION_MEDICION, medicionDeLectura, medicionDelMes } from "./fill-rate.mjs";

/**
 * Las opciones de `extraerPaginas` de las TRES lecturas que la ingesta puede correr sobre un
 * documento de esa institución, sin ninguna bandera de línea de comando (el default del capitán:
 * `sh ops/cargar.sh [ocr] <emisor> <mes>`), más la RELECTURA DE LA COLUMNA (§B11-COLUMNA): no es
 * una lectura de documento entero sino recortes de la del refuerzo, con su motor y su dpi —y la
 * de la FRANJA fechas + descripción (§B11-FRANJA), igual—.
 * @returns {{perfilId:string, perfil:object, produccion:object, refuerzo:object|null,
 *   refuerzoPie:object|null, columna:object|null, franja:object|null}}
 */
export function lecturasDelPerfil({ institucion, ocr, override }) {
  const inst = { institucion, override };
  const { perfilId, perfil } = resolverPerfil(inst);
  // ⚠ `?? undefined`, jamás `null`: un dpi nulo hace abortar a pdftoppm (recibo 0215).
  const dpi = ocr ? (dpiOcrDeArtefacto(inst) ?? undefined) : undefined;
  const lectura = ocr ? lecturaOcrDeArtefacto(inst) : null;
  const psm = ocr && !lectura ? psmOcrDeArtefacto(inst) : null;
  const sinTrazos = !!ocr && sinTrazosDeArtefacto(inst);
  const rayas = rayasDeArtefacto(inst);
  const produccion = {
    ocr: !!ocr, lang: LANG_OCR, dpi, motor: MOTOR_DEFAULT, sinTrazos, rayas,
    ...(lectura ? { lectura: lectura.fondo, regiones: lectura.regiones } : {}),
    ...(psm ? { lectura: { psm } } : {}),
  };
  const cfgRef = ocr ? refuerzoDetalleOcrDeArtefacto(inst) : null;
  const refuerzo = cfgRef
    ? { ocr: true, lang: LANG_OCR, dpi: cfgRef.dpi ?? undefined, motor: cfgRef.motor, rayas }
    : null;
  const cfgPie = ocr ? refuerzoPieOcrDeArtefacto(inst) : null;
  // Releer el pie con la MISMA configuración que la base no es una segunda lectura (ingesta-pdf).
  const refuerzoPie = cfgPie && !(cfgPie.motor === MOTOR_DEFAULT && (cfgPie.dpi ?? undefined) === dpi)
    ? { ocr: true, lang: LANG_OCR, dpi: cfgPie.dpi, motor: cfgPie.motor, sinTrazos, rayas }
    : null;
  const cfgCol = refuerzo ? relecturaColumnaDeArtefacto(inst) : null;
  const columna = cfgCol
    ? { lang: LANG_OCR, dpi: cfgCol.dpi ?? undefined, motor: cfgCol.motor, renglones: cfgCol.renglones, celdas: cfgCol.celdas }
    : null;
  const cfgFr = refuerzo ? relecturaFranjaDeArtefacto(inst) : null;
  const franja = cfgFr
    ? { lang: LANG_OCR, dpi: cfgFr.dpi ?? undefined, motor: cfgFr.motor, renglones: cfgFr.renglones, celdas: cfgFr.celdas }
    : null;
  return { perfilId, perfil, produccion, refuerzo, refuerzoPie, columna, franja };
}

/** La firma de la configuración de lectura: cambia si cambia CÓMO se lee ese documento. */
export function firmaDeLectura({ institucion, ocr }) {
  const { perfilId, produccion, refuerzo, refuerzoPie, columna, franja } = lecturasDelPerfil({ institucion, ocr });
  // La columna y la franja entran a la firma SÓLO donde existen: así un perfil que no las declara
  // conserva su firma (y su caché) de siempre, y el que sí deja de encontrar una medición que no las corrió.
  const texto = JSON.stringify({ v: VERSION_MEDICION, perfilId, produccion, refuerzo, refuerzoPie, ...(columna ? { columna } : {}), ...(franja ? { franja } : {}) });
  return createHash("sha256").update(texto).digest("hex").slice(0, 16);
}

const RE_SHA = /^[0-9a-f]{64}$/;
const RE_FIRMA = /^[0-9a-f]{16}$/;

/** Dónde vive la medición de un documento. Sha y firma se validan: nada de rutas armadas con basura. */
export function rutaDeMedicion(dir, sha, firma) {
  if (!RE_SHA.test(String(sha)) || !RE_FIRMA.test(String(firma))) throw new Error("rutaDeMedicion: sha o firma con forma inválida");
  return join(dir, `${sha}-${firma}.json`);
}

/** La medición cacheada, o `null` si no hay una para ESTA firma (o está rota: se vuelve a medir). */
export function leerMedicion(dir, sha, firma) {
  const ruta = rutaDeMedicion(dir, sha, firma);
  if (!existsSync(ruta)) return null;
  try {
    const m = JSON.parse(readFileSync(ruta, "utf8"));
    return m && m.version === VERSION_MEDICION && m.sha === sha && m.firma === firma ? m : null;
  } catch {
    return null;
  }
}

export function escribirMedicion(dir, med) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(rutaDeMedicion(dir, med.sha, med.firma), JSON.stringify(med, null, 2) + "\n", { mode: 0o600 });
}

/**
 * Mide UN documento en dry-run. No escribe nada: devuelve la medición y si es CACHEABLE (una
 * lectura que abortó por el entorno —falta tesseract, falta Vision— no es un hecho del documento
 * y no se guarda: la próxima corrida lo vuelve a intentar).
 *
 * @param {object} p
 * @param {string} p.ruta  el PDF.
 * @param {string} p.sha   su sha256 (ya calculado por quien caminó el disco).
 * @param {string} p.institucion  la CARPETA (la de `ingesta-pdf --institucion`).
 * @param {string} p.periodo
 * @param {boolean} p.ocr  ¿se lee por OCR? (sí para los PDF de imagen; la vía del plan).
 * @param {string} p.hoy   `YYYY-MM-DD` — la fecha que la medición lleva.
 * @param {Function} [p.extraer]  inyectable SÓLO para el test (mismo recurso que `abrir` en
 *        `pantalla.mjs`): es un parámetro de función, no una bandera de CLI.
 * @returns {{cacheable:boolean, medicion:object}}
 */
export function medirDocumento({ ruta, sha, institucion, periodo, ocr, hoy, extraer = extraerPaginas, recortar = leerRecortes }) {
  const L = lecturasDelPerfil({ institucion, ocr });
  const firma = firmaDeLectura({ institucion, ocr });
  const base = { sha, firma, perfil: L.perfilId, ocr, medidoEn: hoy };

  let paginas;
  try {
    paginas = extraer(ruta, L.produccion);
  } catch (e) {
    return {
      cacheable: false,
      medicion: medicionDelMes({ ...base, produccion: { lectura: "produccion", error: e.codigo || "extraccion" } }),
    };
  }
  // El refuerzo del PIE es parte de la lectura de producción de la ingesta: se paga sólo cuando el
  // pie está y su importe no se lee, y reemplaza la lectura ENTERA o nada (`reforzarLecturaPorPie`).
  let cacheable = true;
  if (L.refuerzoPie && extraerTotales(paginas, L.perfil)?.motivo === "importe-del-pie-ilegible") {
    try {
      paginas = reforzarLecturaPorPie({ paginas, refuerzo: extraer(ruta, L.refuerzoPie), perfil: L.perfil }).paginas;
    } catch {
      // Igual que la ingesta: el refuerzo que falla no borra la primera lectura, que se sigue
      // midiendo. Pero no se guarda: si abortó por el entorno, la próxima corrida lo reintenta.
      cacheable = false;
    }
  }
  const primera = estadoDeLectura(paginas, L.perfil, periodo);
  const produccion = medicionDeLectura(primera, { lectura: "produccion", motor: L.produccion.motor, dpi: L.produccion.dpi });

  if (!L.refuerzo) {
    return { cacheable, medicion: medicionDelMes({ ...base, produccion, sinRefuerzo: ocr ? "perfil-sin-refuerzo" : "sin-ocr" }) };
  }
  // El MISMO disparo cerrado que la ingesta: si la producción no lo dispara, la ingesta no paga
  // el refuerzo, y el instrumento tampoco.
  if (!primera.disparo) {
    return { cacheable, medicion: medicionDelMes({ ...base, produccion, sinRefuerzo: "produccion-no-lo-dispara" }) };
  }
  try {
    const paginasRefuerzo = extraer(ruta, L.refuerzo);
    const sel = reforzarLecturaPorCuadre({ paginas, refuerzo: paginasRefuerzo, perfil: L.perfil, periodo });
    const refuerzo = {
      ...medicionDeLectura(sel.estado, { lectura: "refuerzo", motor: L.refuerzo.motor, dpi: L.refuerzo.dpi }),
      adoptaria: sel.aplicado,
      motivo: sel.motivo,
    };
    // §B11-COLUMNA — el TERCER intento de la ingesta, con el MISMO disparo: sólo si el refuerzo se
    // leyó y no se adoptaría. Si no, el instrumento mediría una lectura que la ingesta ya no corre.
    let columna = null;
    if (L.columna && !sel.aplicado) {
      ({ columna, cacheable } = medirColumna({ ruta, paginas, paginasRefuerzo, estadoRefuerzo: sel.estado, L, periodo, recortar, cacheable }));
    }
    // §B11-FRANJA — el CUARTO intento, también con el disparo de la ingesta: sólo si ni el refuerzo ni
    // la columna se adoptarían. Base = la lectura del refuerzo, como en la ingesta.
    let franja = null;
    if (L.franja && !sel.aplicado && !columna?.adoptaria) {
      ({ franja, cacheable } = medirFranja({ ruta, paginas, paginasRefuerzo, estadoRefuerzo: sel.estado, L, periodo, recortar, cacheable }));
    }
    return { cacheable, medicion: medicionDelMes({ ...base, produccion, refuerzo, columna, franja }) };
  } catch (e) {
    return {
      cacheable: false,
      medicion: medicionDelMes({ ...base, produccion, refuerzo: { lectura: "refuerzo", no_corrio: e.codigo || "extraccion" } }),
    };
  }
}

/**
 * La relectura de la columna de importes, medida como la corre la ingesta (§B11-COLUMNA): los
 * recortes de la lectura del refuerzo, combinados como partición y juzgados por la MISMA compuerta.
 * Un recorte que no pudo leerse (falta Vision) no se cachea: es el entorno, no el documento.
 */
function medirColumna({ ruta, paginas, paginasRefuerzo, estadoRefuerzo, L, periodo, recortar, cacheable }) {
  const filas = estadoRefuerzo?.extraccion?.ok ? estadoRefuerzo.extraccion.filas : [];
  const col = columnaDeImportes(paginasRefuerzo, { renglones: L.columna.renglones, celdas: L.columna.celdas, filas });
  if (!col.ok) return { cacheable, columna: { lectura: "columna", no_corrio: col.motivo } };
  try {
    const lecturas = recortar(ruta, { recortes: col.tramos, motor: L.columna.motor, dpi: L.columna.dpi, lang: L.columna.lang });
    const sel = reforzarLecturaPorCuadre({ paginas, refuerzo: releerColumna(paginasRefuerzo, col, lecturas), perfil: L.perfil, periodo });
    return {
      cacheable,
      columna: {
        ...medicionDeLectura(sel.estado, { lectura: "columna", motor: L.columna.motor, dpi: L.columna.dpi }),
        adoptaria: sel.aplicado,
        motivo: sel.motivo,
      },
    };
  } catch (e) {
    return { cacheable: false, columna: { lectura: "columna", no_corrio: e.codigo || "extraccion" } };
  }
}

/**
 * La relectura de la franja fechas + descripción, medida como la corre la ingesta (§B11-FRANJA): la
 * lectura del refuerzo con sus celdas vacías rellenadas por los recortes, juzgada por la MISMA
 * compuerta. Un recorte que no pudo leerse (falta Vision) no se cachea: es el entorno, no el documento.
 */
function medirFranja({ ruta, paginas, paginasRefuerzo, estadoRefuerzo, L, periodo, recortar, cacheable }) {
  const filas = estadoRefuerzo?.extraccion?.ok ? estadoRefuerzo.extraccion.filas : [];
  try {
    const ext = extenderConFranja(paginasRefuerzo, { renglones: L.franja.renglones, celdas: L.franja.celdas, filas },
      (tramos) => recortar(ruta, { recortes: tramos, motor: L.franja.motor, dpi: L.franja.dpi, lang: L.franja.lang }));
    if (!ext.ok) return { cacheable, franja: { lectura: "franja", no_corrio: ext.motivo } };
    const sel = reforzarLecturaPorCuadre({ paginas, refuerzo: ext.paginas, perfil: L.perfil, periodo });
    return {
      cacheable,
      franja: {
        ...medicionDeLectura(sel.estado, { lectura: "franja", motor: L.franja.motor, dpi: L.franja.dpi }),
        adoptaria: sel.aplicado,
        motivo: sel.motivo,
      },
    };
  } catch (e) {
    return { cacheable: false, franja: { lectura: "franja", no_corrio: e.codigo || "extraccion" } };
  }
}
