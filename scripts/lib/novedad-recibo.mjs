// Contrato compartido por self-audit y las notas. Sólo texto publicable del recibo;
// nunca se toma una descripción de los datos ni de la bitácora privada de comentarios.
import { scanLine } from "./finance-recognizers.mjs";

// Only «arreglo: » marks a section; any other class word before a colon reaches the release page as written.
// «improvement:» and «mejora:» are not on the list: v1.10 published them, and its audit re-renders those receipts
// with this contract.
const PALABRA_DE_CLASE = /^(?:nuevo|new|change|cambio)\s*:/i;

export function validarNovedad(valor) {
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
  if (PALABRA_DE_CLASE.test(texto)) motivos.push("novedad-class-word");
  return { texto, clase: arreglo ? "arreglo" : "nuevo", motivos };
}

/**
 * The Spanish of a `novedad` (`novedad_es`): the same rules as the English, and the same class, so the English
 * and the Spanish bullet of one change always land in the same section.
 */
export function validarNovedadEs(valor, claseDeLaNovedad) {
  if (valor === undefined) return { texto: null, clase: null, motivos: ["novedad-es-ausente"] };
  const v = validarNovedad(valor);
  const motivos = v.motivos.map((m) => m.replace("novedad-", "novedad-es-"));
  if (v.clase !== claseDeLaNovedad) motivos.push("novedad-es-clase-distinta");
  return { texto: v.texto, clase: v.clase, motivos };
}
