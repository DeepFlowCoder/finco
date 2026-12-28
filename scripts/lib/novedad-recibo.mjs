// Contrato compartido por self-audit y las notas. Sólo texto publicable del recibo;
// nunca se toma una descripción de los datos ni de la bitácora privada de comentarios.
import { scanLine } from "./finance-recognizers.mjs";

// Only «arreglo: » marks a section; any other class word before a colon reaches the release page as written.
const PALABRA_DE_CLASE = /^(?:nuevo|new|change|cambio|improvement|mejora)\s*:/i;
const MEJORA = /^(?:improvement|mejora)\s*:/i;

/**
 * The receipts whose bullets in published v1.10 start with «improvement:» and «mejora:». The audit re-renders v1.10
 * from them with this contract, so they alone keep those two words. The list is closed: it never grows.
 */
const PUBLICADOS_CON_MEJORA = Object.freeze(["0542", "0543"]);

/** @param {string} [recibo] the receipt's four-digit number, from its file name; a declared line has none. */
export function validarNovedad(valor, recibo) {
  if (valor === undefined) return { texto: null, clase: "interno", motivos: [] };
  const motivos = [];
  if (!valor || valor.length > 240 || /[\r\n]/.test(valor)) motivos.push("novedad-forma");
  // Los números de versión/recibo van en el registro técnico, nunca en la frase del hogar.
  if (/\p{N}|[$€£%]/u.test(valor)) motivos.push("novedad-con-cifras");
  if (scanLine(valor).length) motivos.push("novedad-privacidad");
  if (/[<>`\[\]{}\\]|https?:|^["'|>]/i.test(valor)) motivos.push("novedad-marcado");
  const arreglo = /^arreglo: /i.test(valor);
  const texto = arreglo ? valor.slice("arreglo: ".length).trim() : valor;
  if (!texto) motivos.push("novedad-vacia");
  if (PALABRA_DE_CLASE.test(texto) && !(MEJORA.test(texto) && PUBLICADOS_CON_MEJORA.includes(recibo))) motivos.push("novedad-class-word");
  return { texto, clase: arreglo ? "arreglo" : "nuevo", motivos };
}

/**
 * The Spanish of a `novedad` (`novedad_es`): the same rules as the English, and the same class, so the English
 * and the Spanish bullet of one change always land in the same section.
 */
export function validarNovedadEs(valor, claseDeLaNovedad, recibo) {
  if (valor === undefined) return { texto: null, clase: null, motivos: ["novedad-es-ausente"] };
  const v = validarNovedad(valor, recibo);
  const motivos = v.motivos.map((m) => m.replace("novedad-", "novedad-es-"));
  if (v.clase !== claseDeLaNovedad) motivos.push("novedad-es-clase-distinta");
  return { texto: v.texto, clase: v.clase, motivos };
}
