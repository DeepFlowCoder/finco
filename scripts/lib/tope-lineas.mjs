// The line CAP per code file (FIC-4 improvement 3, approved by the captain): no tracked .mjs, .js or .sh
// passes 1000 lines. A 3000-line file is read, reviewed and merged worse than six of 500, and `app.mjs` (61
// of the last 150 commits) was the example. Pure: it takes paths and counts and touches no disk.
//
// THE LIST ONLY SHRINKS, and it is now empty. It held the files that already passed the cap when the cap
// was set, each with its CEILING (its lines when frozen), and each left once it was split. Adding an entry
// is raising the cap through the back door: split the file.

export const TOPE_LINEAS = 1000;

/** path (from the repository root) → line ceiling. Frozen and now empty: an entry is never added. */
export const EXCEPCIONES = Object.freeze({});

export const EXTENSIONES_CON_TOPE = /\.(mjs|js|sh)$/;

/** Las líneas de un texto como las cuenta `wc -l`: cada salto de línea cuenta una. */
export const lineasDe = (texto) => (texto.match(/\n/g) ?? []).length;

/**
 * @param {{ruta:string, lineas:number}[]} archivos  los archivos versionados con tope.
 * @returns {string[]} una frase por violación; vacío = el tope se cumple.
 */
export function violacionesDeTope(archivos, excepciones = EXCEPCIONES, tope = TOPE_LINEAS) {
  const por = new Map(archivos.map((a) => [a.ruta, a.lineas]));
  const fallas = [];
  for (const { ruta, lineas } of archivos) {
    const techo = excepciones[ruta];
    if (techo === undefined && lineas > tope) fallas.push(`${ruta} tiene ${lineas} líneas y el tope es ${tope}: pártelo (no se agregan excepciones)`);
    if (techo !== undefined && lineas > techo) fallas.push(`${ruta} creció a ${lineas} líneas; su techo congelado es ${techo}`);
  }
  for (const [ruta, techo] of Object.entries(excepciones)) {
    const lineas = por.get(ruta);
    if (lineas === undefined) fallas.push(`${ruta} está en la lista de excepciones pero ya no existe: quítala de la lista`);
    else if (lineas <= tope) fallas.push(`${ruta} bajó a ${lineas} líneas (techo ${techo}): ya cumple el tope, quítala de la lista`);
  }
  return fallas;
}
