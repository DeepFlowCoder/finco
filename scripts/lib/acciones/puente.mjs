// acciones/puente — the four taps of the bridge to the parents' shared book (FC-Entry 153): send a labelled charge, confirm
// that a transfer is a sibling's payment, say it is not, and take the book's new share. The app calls them from the cards,
// under this household's write lock; each tap is its own act and asks the other installation at most once.
//
// What crosses is the closed field list of puente-contrato.mjs: the bank's text, merchant, account and the sender's name stay
// here (the sender is matched in puente-modelo.mjs and only the book person's number travels).
// A send is recorded here as «enviando» before the other side is asked, so a tap cut short is repeated with the same number
// and the book saves it once (its judge answers the first expense for a number it already saw).

import { abrirLedgerLectura } from "../ledger.mjs";
import { indexar as indexarEtiquetas } from "../etiquetas.mjs";
import { nombreDeCategoria } from "../nombres-del-hogar.mjs";
import { cuentaDelPuente, leerVistaDelPuente, preguntarAlOtroHogar } from "../puente-cliente.mjs";
import { leerPuente, conLibroPropio, reservarGasto, guardarRespuestaDeGasto, reservarPago, guardarPagoConfirmado, guardarNoEsPago } from "../puente-disco.mjs";
import { desdeEsSuPago, destinoDe, pendientesDelPuente } from "../puente-modelo.mjs";
import { MAX_CATEGORIA, MAX_CONCEPTO } from "../puente-contrato.mjs";
import { componer } from "./comun.mjs";

const no = (motivo) => ({ ok: false, motivo });

function registroPropio(rutaDb) {
  const db = abrirLedgerLectura(rutaDb);
  try { return leerPuente(db); } finally { db.close(); }
}

/**
 * Without a labelled charge, an incoming transfer of the last 60 days that names someone, a row already sent or a «Sí»
 * still on its way, the other side is not asked.
 */
const hayQueVer = (filas, etiquetas, puente, desde) => puente.gastos.size > 0 || [...puente.pagos.values()].some((p) => p.estado === "enviando")
  || filas.some((f) => (f.monto_centavos > 0 && f.remitente && f.fecha >= desde) || (f.monto_centavos < 0 && destinoDe(etiquetas.get(f.linea_hash))));

/**
 * What the bridge holds for the cards now. Null, decided without starting anything, when there is nothing to show or no
 * bridge on this Mac; otherwise a promise of the book's reading (`leida`, possibly a refusal), this side's record and what
 * waits (puente-modelo.mjs `pendientesDelPuente`), or of null when the other side says it is no shared book.
 * `o` = {rutaDb, hogarDir, insumos, hoy} plus the options of puente-cliente.mjs (a test's list and spawn); `hoy` is the
 * local calendar's today.
 */
export function ver({ rutaDb, hogarDir, insumos, hoy, ...opciones }) {
  if (!cuentaDelPuente({ hogarDir, ...opciones })) return null;
  const filas = insumos.ledger?.base ?? [];
  const etiquetas = indexarEtiquetas(insumos.etiquetas);
  const puente = registroPropio(rutaDb);
  if (!hayQueVer(filas, etiquetas, puente, desdeEsSuPago(hoy))) return null;
  return leerVistaDelPuente({ hogarDir, ...opciones }).then((leida) => {
    if (!leida) return null;
    const pendientes = pendientesDelPuente({ filas, etiquetas, puente, vista: leida.ok ? leida.vista : null, hoy });
    // The concept starts with the category's name, never with the bank's text.
    const categoria = pendientes.mandar.length ? new Map(componer(insumos).filas.map((f) => [f.linea_hash, f.categoria])) : new Map();
    for (const m of pendientes.mandar) m.categoria = nombreDeCategoria(categoria.get(m.fila.linea_hash)).slice(0, MAX_CATEGORIA);
    return { leida, puente, ...pendientes };
  });
}

/** The concept a person may type: one line within the shared book's cap, with no control characters. */
const concepto = (t) => {
  const c = String(t ?? "").replace(/\s+/g, " ").trim();
  return c && c.length <= MAX_CONCEPTO && !/\p{Cc}/u.test(c) ? c : null;
};

/** `o` as in `ver`, plus `ahora` (ISO UTC); the result says what the card's answer says. */
async function conVista(o) {
  const e = await ver(o);
  if (!e) return no("sin-otro-hogar");
  return e.leida.ok ? { ok: true, ...e } : no(e.leida.motivo);
}

/** «Mandar al hogar de tus padres»: `para` is the sibling's number in the book, for a row «Lo hizo mi hermano». */
export async function mandar(o, { linea_hash, concepto: texto, para } = {}) {
  const e = await conVista(o);
  if (!e.ok) return e;
  const m = e.mandar.find((x) => x.fila.linea_hash === linea_hash);
  if (!m) return no("ya-no-espera");
  const dicho = concepto(texto);
  if (!dicho) return no("concepto-invalido");
  const { vista, cuenta } = e.leida;
  const hermano = m.destino === "hermano" ? vista.personas.find((p) => String(p.id) === String(para)) : null;
  if (m.destino === "hermano" && !hermano) return no("elige-hermano");
  const centavos = -m.fila.monto_centavos;
  const fila = conLibroPropio(o.rutaDb, (db) => reservarGasto(db, { linea_hash, libro: vista.libro, destino: m.destino, centavos, en: o.ahora }));
  if (fila.libro !== vista.libro) return no("libro-distinto");
  const r = await preguntarAlOtroHogar("gasto", {
    envio: fila.envio, fecha: m.fila.fecha, concepto: dicho, centavos, categoria: m.categoria, reparto: hermano ? hermano.id : "todos",
  }, { ...o, cuenta });
  if (!r.ok) return no(r.motivo);
  conLibroPropio(o.rutaDb, (db) => guardarRespuestaDeGasto(db, linea_hash, { gasto_id: r.id, parte: r.parte, estado: "anotado", en: o.ahora }));
  return { ok: true, destino: m.destino, hermano: hermano?.nombre ?? null, centavos, parte: r.parte };
}

/** «Sí, es su pago»: confirms the payment the sibling noted for this amount, or notes «Ya me pagó» when they noted none. */
export async function confirmarPago(o, { linea_hash } = {}) {
  const e = await conVista(o);
  if (!e.ok) return e;
  const p = e.pagos.find((x) => x.fila.linea_hash === linea_hash);
  if (!p) return no("ya-no-espera");
  if (p.otro) return no("otro-monto");
  const { vista, cuenta } = e.leida;
  const centavos = p.fila.monto_centavos;
  const fila = conLibroPropio(o.rutaDb, (db) => reservarPago(db, { linea_hash, libro: vista.libro, centavos, en: o.ahora }));
  if (fila.libro !== vista.libro) return no("libro-distinto");
  const campos = p.pago ? { envio: fila.envio, pago_id: p.pago.id } : { envio: fila.envio, de_id: p.persona.id, centavos, fecha: p.fila.fecha };
  const r = await preguntarAlOtroHogar("pago", campos, { ...o, cuenta });
  if (!r.ok) return no(r.motivo);
  conLibroPropio(o.rutaDb, (db) => guardarPagoConfirmado(db, linea_hash, { pago_id: r.id, en: o.ahora }));
  return { ok: true, nombre: p.persona.nombre, centavos };
}

/** «No es su pago»: decided here and sent nowhere. A transfer whose «Sí» was already on its way only finishes it. */
export async function noEsPago(o, { linea_hash } = {}) {
  const e = await conVista(o);
  if (!e.ok) return e;
  const p = e.pagos.find((x) => x.fila.linea_hash === linea_hash);
  if (!p) return no("ya-no-espera");
  if (p.cortado) return no("ya-enviado");
  conLibroPropio(o.rutaDb, (db) => guardarNoEsPago(db, { linea_hash, libro: e.leida.vista.libro, centavos: p.fila.monto_centavos, en: o.ahora }));
  return { ok: true, nombre: p.persona.nombre };
}

/** «Actualizar» on «Tu parte cambió»: this side takes the book's state and share; nothing is sent. */
export async function actualizar(o, { linea_hash } = {}) {
  const e = await conVista(o);
  if (!e.ok) return e;
  const c = e.cambios.find((x) => x.guardado.linea_hash === linea_hash);
  if (!c) return no("ya-no-espera");
  conLibroPropio(o.rutaDb, (db) => guardarRespuestaDeGasto(db, linea_hash, { gasto_id: c.guardado.gasto_id, parte: c.libro.parte, estado: c.libro.estado, en: o.ahora }));
  return { ok: true, estado: c.libro.estado, parte: c.libro.parte, centavos: c.guardado.centavos };
}

/**
 * The book's «estado» for the board's «Con tus hermanos»: null, decided without starting anything, when this Mac holds no
 * bridge; otherwise a promise of the reading (puente-cliente.mjs `leerVistaDelPuente`). `o` = {hogarDir} plus the options
 * of puente-cliente.mjs (a test's list and spawn).
 */
export function leer({ hogarDir, ...opciones }) {
  return cuentaDelPuente({ hogarDir, ...opciones }) ? leerVistaDelPuente({ hogarDir, ...opciones }) : null;
}
