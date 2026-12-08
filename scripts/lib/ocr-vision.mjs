// ocr-vision — traduce la salida de `vision-ocr.swift` a la MISMA forma que ya producen
// `pdf-estado.parsePaginas` (capa de texto) y `ocr-tsv.parseTsv` (tesseract).
//
//   pdftotext →  { numero, palabras: [{ x, y, x2, texto }] }        (puntos)
//   tesseract →  left, top, width, height, conf, text                (píxeles)
//   Vision    →  { pagina, ancho, alto, palabras:[{x,y,x2,texto,conf}] }  (píxeles)
//
// Es la misma cosa con otros nombres, otra vez. Por eso acá tampoco hay un lector nuevo: hay
// un ADAPTADOR, hermano de `ocr-tsv.mjs`. Todo lo que ya está construido río abajo
// —agruparFilas, formaToken, extraerMovimientos, extraerTotales, verificarContraTotales,
// alcanceDelDesgloseHSBC, los perfiles— consume la forma de arriba y no se entera de qué
// motor corrió. Ésa es la condición para que Vision sea OTRO MOTOR y no una tubería paralela:
// si hiciera falta tocar algo río abajo, sería un segundo camino de extracción compitiendo
// con el primero, y el número que devolviera no se podría comparar con el de tesseract.
//
// PURO: no toca disco, no invoca binarios, no compila nada. Se testea con JSON sintético.
//
// LAS UNIDADES, otra vez y por el mismo motivo. `agruparFilas` agrupa con `tol = 3.0` PUNTOS.
// Vision entrega píxeles del render igual que tesseract, así que acá se divide por dpi/72
// exactamente como en `parseTsv`. Con píxeles crudos la tolerancia sería 4x más chica de lo
// que corresponde y cada fila se partiría en varias, en silencio.
//
// LA CONFIANZA NO SIGNIFICA LO MISMO QUE LA DE TESSERACT, y viaja igual. Vision la da por
// OBSERVACIÓN (un renglón) y `vision-ocr.swift` la reparte a las palabras de ese renglón. Un
// `conf` de este motor responde "¿cuánto dudó el motor de ESTE RENGLÓN?", no "¿de esta
// palabra?". `sospechosas`/`UMBRAL_DUDA` siguen aplicando —el umbral es del repo, no del
// motor— pero son MENOS sensibles por acá: un renglón con un importe roto y seis palabras
// sanas promedia hacia arriba. Se declara donde se lee; no se corrige inventando.

/**
 * @param {string} jsonl  una línea JSON por página, como la emite `vision-ocr.swift`
 * @param {object} [opts]
 * @param {number} [opts.dpi=300]  dpi con el que se rasterizó (para volver a puntos)
 * @returns {Array<{numero:number, palabras:Array<{x,y,x2,texto,conf}>}>}
 */
export function parseVision(jsonl, { dpi = 300 } = {}) {
  const lineas = String(jsonl ?? "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const escala = dpi / 72;
  const paginas = [];
  for (const [i, linea] of lineas.entries()) {
    let pg;
    try {
      pg = JSON.parse(linea);
    } catch {
      throw new Error("ocr-vision: la salida de Vision no es JSON por línea");
    }
    if (!Array.isArray(pg?.palabras)) {
      throw new Error("ocr-vision: la página no trae `palabras`");
    }
    const palabras = [];
    for (const w of pg.palabras) {
      const texto = String(w?.texto ?? "").trim();
      // Una palabra vacía no es una palabra. Tesseract las emite como filas de estructura y
      // `parseTsv` las salta; acá el motor no debería emitirlas, y si lo hace se saltan igual.
      if (texto === "") continue;
      // `Number(null)` es 0 y `Number(undefined)` es NaN: sin el chequeo de ausencia, una
      // coordenada nula pondría la palabra en el margen IZQUIERDO en vez de descartarla, y en
      // este repo la columna ES el signo (SPEC-F1§A2) o la pertenencia al desglose (§H1). Una
      // `x` de 0 inventada no es un dato de menos: es un dato falso, en la columna equivocada.
      const num = (v) => (v == null ? NaN : Number(v));
      const x = num(w.x), y = num(w.y), x2 = num(w.x2);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(x2)) continue;
      palabras.push({
        x: x / escala,
        y: y / escala,
        x2: x2 / escala,
        texto,
        conf: Number.isFinite(Number(w.conf)) ? Number(w.conf) : null,
      });
    }
    paginas.push({ numero: Number(pg.pagina) || i + 1, palabras });
  }
  return paginas.length ? paginas : [{ numero: 1, palabras: [] }];
}

/**
 * Cuántas palabras leyó Vision y no pudo ubicar. Es LEAK-SAFE (un conteo) y es lo que separa
 * "esta página no tenía nada" de "esta página se leyó y no se pudo colocar": la segunda es un
 * daño que hay que ver, y sin este número se vería como captura de menos.
 */
export function palabrasSinCaja(jsonl) {
  return String(jsonl ?? "").split(/\r?\n/).filter((l) => l.trim() !== "")
    .reduce((s, l) => { try { return s + (Number(JSON.parse(l).sinCaja) || 0); } catch { return s; } }, 0);
}

/**
 * EL ALTO MÍNIMO DE TEXTO, EN FRACCIÓN DEL ALTO DE LA IMAGEN.
 *
 * `VNRecognizeTextRequest.minimumTextHeight` descarta lo que mida menos que esta fracción, y
 * su default (1/32) sobre una carta rasterizada descarta el CUERPO ENTERO de un estado de
 * cuenta: 1/32 de 3300 px son 103 px ≈ 24 pt, y el detalle se imprime a ~7 pt. Un default que
 * devuelve el encabezado y nada más se lee como "Vision no ve el desglose", que es justo la
 * conclusión que este trabajo tiene que poder emitir con honestidad.
 *
 * 0.004 de 3300 px son 13 px ≈ 3 pt a 300 dpi: por debajo de cualquier cuerpo de texto de un
 * estado, así que no recorta nada y deja al motor decidir.
 */
export const MIN_ALTO_VISION = 0.004;

/**
 * IDIOMA: el repo habla en códigos de tesseract (`spa`) y Vision habla BCP-47 (`es-ES`).
 * El mapa es CERRADO y lo que no está NIEGA: adivinar un código de idioma es cambiar en
 * silencio qué modelo lee el documento, y el repo ya midió que el idioma cambia lo leído
 * (`LANG_OCR`, `extraer-paginas.mjs`). Devuelve null para que quien llama falle por su nombre.
 */
export function idiomaVision(lang) {
  return ({ spa: "es-ES", eng: "en-US" })[String(lang ?? "")] ?? null;
}
