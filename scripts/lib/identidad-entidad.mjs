// identidad-entidad — la identidad de una entidad del modelo es su ETIQUETA, y el cotejo de
// identidad NO distingue mayúsculas/minúsculas, espacios sobrantes ni formas equivalentes de
// acento (misma palabra, distinta composición Unicode).
//
// POR QUÉ EXISTE. "Terreno" y "terreno" nombran la MISMA cosa del capitán, pero la etiqueta se
// usaba como clave natural EN CRUDO en tres capas —el agrupado de la proyección, los UNIQUE de
// sqlite y el cruce gasto_fijo↔evento— y las tres comparaban con collation BINARY. El resultado
// medido el 2026-09-21: DOS eventos de terreno (uno "Terreno", otro "terreno"), cada uno con su
// propio deadline, y un gasto fijo que sólo "veía" al que estaba en minúscula. Un cotejo que
// distingue mayúsculas convierte un dedazo de teclado en una entidad distinta, en silencio.
//
// QUÉ NORMALIZA (y qué NO). NFC + trim + colapso de espacios + minúsculas. NO pliega acentos
// (é→e): en español un acento puede cambiar la palabra ("año"/"ano", "esta"/"está"), así que
// "café" y "cafe" SÍ son etiquetas distintas acá — plegarlos sería adivinar. El colapso de
// espacios sí es seguro: "Renta" y " Renta " y "Renta  doble" nombran lo mismo sin ambigüedad
// posible. Esta es una función PURA (sin red, sin I/O), y sólo procesa ETIQUETAS: nunca un
// valor financiero.
//
// LEAK-SAFE: las etiquetas son nombres de entidades del capitán ("Renta", "Terreno"). No hay
// montos ni identificadores aquí; lo que devuelve es un cotejo de identidad, no datos.

/**
 * Clave de identidad canónica de una etiqueta. `null`/vacío → `""` (nunca se distingue una
 * ausencia de otra por un carácter invisible).
 * @param {string|null|undefined} etiqueta
 * @returns {string}
 */
export function normalizarEtiqueta(etiqueta) {
  if (etiqueta == null) return "";
  return String(etiqueta).normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * ¿Dos etiquetas nombran la MISMA entidad bajo el cotejo de identidad?
 * @param {string|null|undefined} a
 * @param {string|null|undefined} b
 * @returns {boolean}
 */
export function etiquetasEquivalentes(a, b) {
  return normalizarEtiqueta(a) === normalizarEtiqueta(b);
}

/**
 * Inventario de etiquetas duplicadas por el cotejo de identidad: agrupa una lista de etiquetas
 * por su clave normalizada y devuelve SÓLO los grupos con más de una etiqueta cruda DISTINTA
 * (el caso "Terreno"/"terreno"). Sirve al barrido que el PR reporta; no decide nada por su
 * cuenta.
 * @param {Array<string>} etiquetas
 * @returns {Array<{clave: string, etiquetas: string[]}>}
 */
export function duplicadosDeEtiquetas(etiquetas = []) {
  const grupos = new Map();
  for (const e of etiquetas || []) {
    const clave = normalizarEtiqueta(e);
    if (!grupos.has(clave)) grupos.set(clave, []);
    grupos.get(clave).push(e);
  }
  return [...grupos.entries()]
    .map(([clave, crudas]) => ({ clave, etiquetas: [...new Set(crudas)] }))
    .filter((g) => g.etiquetas.length > 1);
}
