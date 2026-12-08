// El TOPE de líneas por archivo de código (FIC-4 mejora 3, aprobada por el capitán): ningún .mjs,
// .js o .sh versionado pasa de 1000 líneas, salvo los que ya pasaban cuando se fijó el tope. Un
// archivo de 3000 líneas se lee, se revisa y se fusiona peor que seis de 500, y `app.mjs` (61 de los
// últimos 150 commits) era el ejemplo. Puro: recibe rutas y conteos, no toca disco.
//
// LA LISTA SÓLO SE ACHICA. Cada excepción lleva su TECHO (las líneas que tenía al congelarse): no
// puede crecer, y en cuanto baja de 1000 deja de ser excepción y SALE de la lista (la prueba lo
// exige). Agregar una entrada nueva es subir el tope por la puerta de atrás: parte el archivo.

export const TOPE_LINEAS = 1000;

/** ruta (desde la raíz del repo) → techo de líneas. Congelada: sólo se borran entradas. */
export const EXCEPCIONES = Object.freeze({
  "scripts/lib/pdf-estado.mjs": 5034,
  "scripts/lib/pdf-estado.test.mjs": 2864,
  "scripts/lib/ledger.mjs": 2201,
  "scripts/lib/huecos-estado.test.mjs": 2197,
  "scripts/ingesta-pdf.mjs": 1975,
  "scripts/lib/app-local/contrato.mjs": 1880,
  "scripts/onboarding-formulario.mjs": 1321,
  "scripts/lib/tablero-hogar.test.mjs": 1275,
  "scripts/onboarding-mantenimiento.mjs": 1266,
  "scripts/lib/formulario-nomina.mjs": 1263,
  "scripts/lib/pagos-modelo.mjs": 1145,
  "scripts/lib/formulario-nomina.test.mjs": 1142,
  "scripts/lib/huecos-estado.mjs": 1082,
  "scripts/lib/sondeo-credito.mjs": 1077,
});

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
