// puente-modelo — what the bridge to the parents' shared book means for this household (FC-Entry 152). PURE: it receives
// this ledger's rows, the household's labels, this side's record of the bridge (puente-disco.mjs) and, when it could be read,
// the shared book's answer to «estado» (puente-contrato.mjs), and says which rows wait for a tap and what spending counts.
//
// The sender's name the bank prints is compared here and never leaves: only the matched book person's number does.

import { ponerOverride } from "./reclasificacion.mjs";

/** The category a transfer takes once the administrator confirms it is a sibling's payment: money moved, not income. */
const CATEGORIA_PAGO_FAMILIAR = "mecanica.pago-familiar";

/** Where a labelled row goes: «Lo hizo mi hermano» to that sibling alone, «Para mis padres» among everyone. */
export const destinoDe = (etiqueta) => (etiqueta?.atribucion === "hermano" ? "hermano" : etiqueta?.beneficiario === "padres" ? "padres" : null);

/**
 * The rows with the administrator's share where the book holds the expense as noted: a linked row counts its share, not
 * the bank amount. A row the book put in doubt or retired, or one whose send never got an answer, counts whole.
 */
export function conParteDelPuente(filas, puente, clave = (f) => f.linea_hash) {
  if (!puente?.gastos?.size) return filas;
  return filas.map((f) => {
    const g = puente.gastos.get(clave(f));
    if (!g || g.estado !== "anotado" || !(f.monto_centavos < 0)) return f;
    return { ...f, monto_centavos: g.parte === 0 ? 0 : -g.parte, puente: { destino: g.destino, banco_centavos: f.monto_centavos, parte: g.parte } };
  });
}

/**
 * The advisor's rows (asesor/disco.mjs), keyed by transaction id with the category already saved: the advisor never
 * composes again, so the share of `conParteDelPuente` and the category of a confirmed sibling payment are put on them here.
 * `puente` is `puentePorTransaccion` (puente-disco.mjs).
 */
export function conPuenteEnElAsesor(filas, puente) {
  const porId = (f) => f.id;
  return conParteDelPuente(filas, puente, porId)
    .map((f) => (puente?.pagos?.get(porId(f))?.estado === "confirmado" ? { ...f, categoria: CATEGORIA_PAGO_FAMILIAR } : f));
}

/** The categorization store with every confirmed sibling payment in its own category; it wins over an earlier correction. */
export function storeConPagosDelPuente(store, puente) {
  let s = store;
  for (const p of puente?.pagos?.values() ?? []) if (p.estado === "confirmado") s = ponerOverride(s, { linea_hash: p.linea_hash, categoria: CATEGORIA_PAGO_FAMILIAR });
  return s;
}

const plegar = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const palabras = (s) => plegar(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The book person who sent a transfer: the one whose every name word is a whole word of the sender the bank printed,
 * ignoring accents and case. Two people who both fit, or none, is no match: the card never guesses.
 */
function quienTransfiere(remitente, personas) {
  const delBanco = new Set(palabras(remitente));
  if (!delBanco.size) return null;
  const casan = personas.filter((p) => { const w = palabras(p.nombre); return w.length > 0 && w.every((x) => delBanco.has(x)); });
  return casan.length === 1 ? casan[0] : null;
}

/**
 * The payment a transfer answers in the book: the open one the same person noted for the same amount (the oldest first),
 * or none. `otro` is an open payment of that person for another amount: then the transfer is not confirmed from the card.
 */
function pagoDeLaTransferencia(fila, persona, vista) {
  const suyos = vista.pagos.filter((p) => p.de === persona.id).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
  const igual = suyos.find((p) => p.centavos === fila.monto_centavos) ?? null;
  return { pago: igual, otro: igual ? null : suyos[0] ?? null };
}

/**
 * What waits for the administrator's tap. `filas` are this ledger's bank rows (`linea_hash`, `fecha`, `monto_centavos`,
 * `remitente`), `etiquetas` the labels by `linea_hash`, `puente` this side's record and `vista` the book's answer or null.
 * - `mandar`: a labelled charge not sent yet, or whose send was cut short (`cortado`, sent again with the same number).
 * - `pagos`: an incoming transfer whose sender is one person of the book, not answered yet (needs the book's answer).
 * - `cambios`: a sent expense whose state or share in the book is no longer the one counted here.
 */
export function pendientesDelPuente({ filas, etiquetas, puente, vista }) {
  const mandar = [], pagos = [], cambios = [];
  for (const f of filas) {
    if (typeof f.linea_hash !== "string" || !Number.isInteger(f.monto_centavos)) continue;
    const destino = destinoDe(etiquetas.get(f.linea_hash));
    const enviado = puente.gastos.get(f.linea_hash);
    if (destino && f.monto_centavos < 0 && (!enviado || enviado.estado === "enviando")) mandar.push({ fila: f, destino, cortado: Boolean(enviado) });
    const respondido = puente.pagos.get(f.linea_hash);
    if (vista && f.monto_centavos > 0 && f.remitente && (!respondido || respondido.estado === "enviando")) {
      const persona = quienTransfiere(f.remitente, vista.personas);
      if (persona) pagos.push({ fila: f, persona, ...pagoDeLaTransferencia(f, persona, vista), cortado: Boolean(respondido) });
    }
  }
  if (vista) for (const g of puente.gastos.values()) {
    if (g.estado === "enviando" || g.libro !== vista.libro) continue;
    const alla = vista.gastos.find((x) => x.id === g.gasto_id);
    if (alla && (alla.estado !== g.estado || (alla.estado === "anotado" && alla.parte !== g.parte))) cambios.push({ guardado: g, libro: alla });
  }
  return { mandar, pagos, cambios };
}

/** The administrator's position with each sibling, split into what they owe the administrator and what the administrator owes them. */
export function posicionesDelPuente(vista) {
  const nombre = new Map(vista.personas.map((p) => [p.id, p.nombre]));
  const lado = (signo) => vista.posiciones.filter((x) => Math.sign(x.centavos) === signo)
    .map((x) => ({ persona: x.persona, nombre: nombre.get(x.persona), centavos: Math.abs(x.centavos) }));
  return { porCobrar: lado(1), porPagar: lado(-1) };
}
