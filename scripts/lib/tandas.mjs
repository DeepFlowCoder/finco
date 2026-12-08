// tandas — reparte la suite en dos tandas de CI: rápidas (puras) y lentas (procesos e HTTP).
// Puro: recibe la RUTA y el TEXTO de cada archivo de prueba; no toca disco ni red.
//
// POR QUÉ EXISTE. La suite pasó de ~25 s (09-19) a 130-178 s (10-06/10-07) y la tendencia
// triplicó el tiempo en 18 días con un tope fijo de 10 min (informe §2.4, decisión D4). Partirla
// en dos jobs —rápidas puras / lentas con procesos hijos e HTTP— le da a la tanda lenta su
// propio presupuesto de 15 min y devuelve la señal rápida de las puras.
//
// LA CLASIFICACIÓN ES ESTÁTICA Y DETERMINISTA, y es la MISMA que midió el informe: un archivo
// de prueba que en su PROPIO texto lanza un proceso (`child_process`, `execFileSync`,
// `spawnSync`, …) o levanta HTTP (`node:http`, `createServer`, `.listen(`) es lento; el resto
// es puro. Un falso positivo (un archivo puro que menciona `spawnSync` en una aserción) sólo lo
// manda a la tanda lenta: no es una pérdida. Un falso negativo (un archivo que hereda un proceso
// de una lib sin nombrarlo, p. ej. `extraer-paginas.test.mjs` y `pdftotext`) corre en la tanda
// rápida: tampoco es una pérdida, y en CI esos procesos de sistema ya estaban en la suite única.
//
// LA GARANTÍA DE «NINGUNA PRUEBA SE PIERDE» no vive acá: vive en `tandas.test.mjs` (afirma que
// la UNIÓN de las dos tandas es TODA la suite) y en que el workflow corre LISTAS EXPLÍCITAS
// producidas por esta misma clasificación, no un glob propio que pudiera divergir.
//
// LEAK-SAFE: sólo rutas de archivo de prueba y conteos.

/** Un archivo de prueba es LENTO si en su texto lanza un proceso o levanta HTTP. */
export const RE_LENTA =
  /(node:child_process|child_process|execFileSync|spawnSync|execFile\s*\(|spawn\s*\(|fork\s*\(|node:http|node:https|node:net|createServer|\.listen\s*\()/;

/**
 * MARCA EXPLÍCITA POR ARCHIVO: una línea `// tanda: rapida` (o `lenta`) en las primeras líneas
 * gana sobre la expresión. Existe porque la regex mira el TEXTO, no el costo: un archivo que
 * lanza `git ls-files` en milisegundos (`tope-lineas.test.mjs`) cae en la tanda lenta, que sólo
 * corre en main, y un PR verde pone main en rojo. Sólo se marca `rapida` con una MEDIDA por
 * archivo en Linux (< 1 s); la marca no se pone por intuición.
 */
export const RE_MARCA = /^\/\/ tanda: (rapida|lenta)\s*$/m;
const LINEAS_DE_MARCA = 30;

/** @param {string} texto  el texto del archivo de prueba. */
export function esLenta(texto) {
  const t = texto ?? "";
  const cabeza = t.split("\n", LINEAS_DE_MARCA).join("\n");
  const marca = RE_MARCA.exec(cabeza);
  if (marca) return marca[1] === "lenta";
  return RE_LENTA.test(t);
}

/**
 * Parte una lista de archivos de prueba en las dos tandas. Puro: el texto ya viene leído.
 *
 * @param {{ruta:string, texto:string}[]} archivos
 * @returns {{rapidas:string[], lentas:string[]}}  rutas ordenadas, sin pérdidas ni solapes.
 */
export function partirTandas(archivos) {
  const rapidas = [];
  const lentas = [];
  for (const f of archivos ?? []) {
    (esLenta(f.texto) ? lentas : rapidas).push(f.ruta);
  }
  return { rapidas: rapidas.sort(), lentas: lentas.sort() };
}

/**
 * ¿Cubren las dos tandas EXACTAMENTE la lista entera? `ok` sólo si no falta, no sobra y nada
 * está en las dos. Es la mitad pura de la garantía de «ninguna prueba se pierde».
 *
 * @param {string[]} todos
 * @param {{rapidas:string[], lentas:string[]}} particion
 */
export function auditarParticion(todos, { rapidas, lentas }) {
  const enTodos = new Set(todos);
  const enRapidas = new Set(rapidas);
  const enLentas = new Set(lentas);
  const deMas = [...enRapidas, ...enLentas].filter((f) => !enTodos.has(f));
  const enAmbas = [...enRapidas].filter((f) => enLentas.has(f));
  const faltan = [...enTodos].filter((f) => !enRapidas.has(f) && !enLentas.has(f));
  return {
    deMas: deMas.sort(),
    enAmbas: enAmbas.sort(),
    faltan: faltan.sort(),
    ok: deMas.length === 0 && enAmbas.length === 0 && faltan.length === 0,
  };
}
