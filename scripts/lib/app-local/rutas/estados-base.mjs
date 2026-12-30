import { LIMITES_DE_RECEPCION } from "../../acciones/estados.mjs";
import { hoyLocal } from "../../fecha-local.mjs";
import { base, saludDe } from "./comun.mjs";

const MIB = 1024 * 1024;
const LIMITES_DE_VISTA = Object.freeze({
  archivos: LIMITES_DE_RECEPCION.archivos,
  mb_por_archivo: Math.round(LIMITES_DE_RECEPCION.bytesPorArchivo / MIB),
  mb_lote: Math.round(LIMITES_DE_RECEPCION.bytesLote / MIB),
});

/**
 * Por qué puerta llega quien mira (FIC-99): la Mac, el capitán por su teléfono (persona `titular`) o cualquier otra persona del hogar (puerta «pareja»).
 * Por el hogar, lo que no se reconoce cae en la puerta de menos alcance (sólo ve la lista de la bandeja y los bloques de lectura de arriba);
 * en la Mac la cierra cualquier persona elegida que no sea `titular:`, y sin elección es la Mac completa.
 */
export function puertaDe(ctx) {
  const quien = String(ctx?.quien ?? "");
  if (ctx?.via !== "hogar") return quien && !quien.startsWith("titular:") ? "pareja" : "mac"; // la Mac también pregunta «¿quién eres?»
  return quien.startsWith("titular:") ? "capitan" : "pareja";
}

/** El estado de «Tus estados de cuenta»: lo de elegir y revisar, y debajo la lista de la bandeja (`bandeja`). */
export function estadoEstados(ctx, { recepcion = null, lote = null, resultados = null, ocr = null, en_bandeja_otros = null, acuse = null, huecos = [], cuenta = null, bandeja = null, refrescar = false } = {}) {
  return base("estados", { cuenta, limites: LIMITES_DE_VISTA, recepcion, lote, resultados, ocr, en_bandeja_otros, acuse, huecos,
    remoto: ctx?.via === "hogar", puerta: puertaDe(ctx), bandeja, refrescar,
    // FIC-101: lo que faltaba de «Salud de tus datos» y vive donde se actúa; es lectura para toda puerta.
    salud: saludDe(ctx, ctx?.hoy ?? hoyLocal(), ["faltantes", "cuadre", "cobertura"]) });
}
