// Los NOMBRES REALES de las deudas, sólo en la pantalla de la Mac (SCR-410: «la app pone los nombres
// reales solo en pantalla»). El modelo ve «tarjeta A» y «préstamo 1»; al dibujar la respuesta de
// «Tu semana» finco los cambia por la etiqueta del libro, con el MISMO mapa por posición que usa el
// servidor (`mapaDeEtiquetas`). Corre DESPUÉS de la consulta y fuera de `consulta-cfo.mjs`: el
// lanzador no lee etiquetas, y lo que aquí se escribe no vuelve a salir de la Mac.

import { huellaDeSobre } from "./bitacora.mjs";
import { leerModeloAsesor } from "./disco.mjs";
import { mapaDeEtiquetas } from "./herramientas.mjs";

const ENTIDAD_DE = Object.freeze({ tarjeta: "tarjeta", prestamo: "préstamo", seguro: "seguro" });
// Primera letra libre (el modelo puede abrir la frase), el resto exacto: «tarjeta a tiempo» no es la tarjeta A.
const SEUDONIMO = /\b([Tt]arjeta [A-Z]{1,2}|[Pp]r[ée]stamo [1-9]\d{0,2}|[Ss]eguro [1-9]\d{0,2})(?![\p{L}\p{N}])/gu;

/** PURA: seudónimo normalizado («tarjeta a») → texto con la etiqueta real («tarjeta Alfa sint»). */
export function mapaDeNombres(modelo) {
  const salida = new Map();
  for (const [llave, seudonimo] of mapaDeEtiquetas(modelo.tarjetas, modelo.prestamos, modelo.seguros)) {
    const [entidad, etiqueta] = llave.split("\0");
    salida.set(seudonimo.replace("é", "e").toLowerCase(), `${ENTIDAD_DE[entidad]} ${etiqueta}`);
  }
  return salida;
}

/** PURA: el texto con cada seudónimo conocido cambiado por su etiqueta; un seudónimo que no está queda como vino. */
export function conNombresReales(texto, mapa) {
  return String(texto).replace(SEUDONIMO, (m) => {
    const real = mapa.get(m.replace("é", "e").toLowerCase());
    if (!real) return m;
    return m[0] === m[0].toUpperCase() ? real[0].toUpperCase() + real.slice(1) : real;
  });
}

/** Lee el libro en sólo lectura; si no se puede, `null` y la pantalla queda con los seudónimos. */
export function mapaDelLibro({ db, hoy }) {
  try { return mapaDeNombres(leerModeloAsesor({ dbPath: db, hoy })); } catch { return null; }
}

/**
 * PURA: huella con la clave de la bitácora del mapa seudónimo → etiqueta. Los seudónimos van por POSICIÓN: una deuda
 * que se agrega, se da de baja o se renombra los corre, y una junta guardada ya no se traduce con el mapa de hoy
 * (§asesor-A9, FC-Entry 080). La huella no deja leer las etiquetas del archivo que la guarda.
 */
export function huellaDelMapa(mapa, clave) {
  return huellaDeSobre(JSON.stringify([...mapa].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))), clave);
}
