// decisiones-anexo — juez PURO de «decisions.md es solo-anexar» (regla 5: un canon ratificado
// cambia solo por su propia herramienta). Recibe el texto de dos versiones; no toca disco ni git.
//
// El contrato es el del encabezado del archivo: «una entry nunca se edita ni se renumera; una
// corrección se hace con una entry nueva». Por eso la región de entries (desde el primer
// `## FC-Entry`) de la versión nueva debe EMPEZAR, byte a byte, con la de la anterior: anexar
// es lo único que la deja intacta. El preámbulo anterior a la primera entry no se juzga (el
// commit que acuñó la FC-Entry 001 sustituyó ahí un marcador de «pendiente»).

const RE_ENTRY = /^## FC-Entry /m;

/** La región protegida: del primer `## FC-Entry` al final; `""` si aún no hay ninguna. */
export function regionDeEntries(texto) {
  const i = (texto ?? "").search(RE_ENTRY);
  return i < 0 ? "" : texto.slice(i);
}

/**
 * @param {string} antes    decisions.md de la versión anterior.
 * @param {string} despues  decisions.md de la versión nueva.
 * @returns {{ok:true}|{ok:false, motivo:"entries-editadas"|"entries-borradas", linea:number}}
 *   `linea` es la primera línea (1-based, contada desde la primera entry) que ya no coincide.
 */
export function juzgarSoloAnexo(antes, despues) {
  const viejo = regionDeEntries(antes);
  const nuevo = regionDeEntries(despues);
  if (nuevo.startsWith(viejo)) return { ok: true };

  let i = 0;
  while (i < viejo.length && i < nuevo.length && viejo[i] === nuevo[i]) i++;
  const linea = viejo.slice(0, i).split("\n").length;
  return { ok: false, motivo: nuevo.length < viejo.length && viejo.startsWith(nuevo) ? "entries-borradas" : "entries-editadas", linea };
}
