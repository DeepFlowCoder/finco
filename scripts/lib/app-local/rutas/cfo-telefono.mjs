// The CFO's state for the phone's «Tus tarjetas»: what the person's own browser session asked, what came back and what is left of
// the month's envelopes. It reads the same chat state as the Mac's tab (`acciones/cfo.mjs`) and adds nothing to what the model
// is sent: the envelope, its tools and the 150-a-month cap are the ones of FC-Entry 078–081.
import { conversationState, modelOfChat, TOPE_SOBRES_POR_MES } from "../../acciones/cfo.mjs";
import { botonesDeDestinos, botonesDeFunciones, botonesDelCatalogo, fraseDeSobres } from "../mensaje.mjs";

/** The destinations come first (the model chose them); a function named in the text and in the list is one button. */
const unirBotones = (a, b) => [...a, ...b.filter((x) => !a.some((y) => y.ruta === x.ruta))];

/**
 * `null` unless the request comes through the household door from whoever administers: the read and write roles never ask
 * (FC-Entry 115). Otherwise one of `libre`, `pendiente`, `respuesta` or `sin-modelo`, always with the envelopes left (`null`
 * when the audit trail cannot be read).
 */
export function cfoDelTelefono(ctx, hoy, rol) {
  if (ctx.via !== "hogar" || rol !== "capitan" || !ctx.cfoVisit) return null;
  const s = conversationState(ctx, hoy);
  const quedan = typeof s.count === "number" ? Math.max(0, TOPE_SOBRES_POR_MES - s.count) : null;
  const base = { quedan, frase: fraseDeSobres(quedan, TOPE_SOBRES_POR_MES), hilo: s.threadId, revision: s.revision, aviso: s.warning ?? null, modelo: modelOfChat(ctx, hoy) };
  const c = s.conversation;
  const recibo = c && { sobres: c.sobres, herramientas: c.herramientas, tope: c.tope, razon: c.limitReason ?? null, limpieza: Boolean(c.cleanupFailed), preparados: Number.isInteger(c.preparados) ? c.preparados : null };
  if (s.busy) return { ...base, estado: "pendiente", pregunta: s.pendingQuestion ?? "", progreso: s.progress };
  if (!c) return { ...base, estado: "libre" };
  if (!c.ok) return { ...base, estado: "sin-modelo", motivo: c.motivo, botones: botonesDelCatalogo(), recibo, ultima: c.vueltas?.at(-1) ?? null, previas: (c.vueltas ?? []).slice(0, -1) };
  const turno = c.vueltas?.at(-1) ?? null;
  return { ...base, estado: turno ? "respuesta" : "libre", turno, previas: (c.vueltas ?? []).slice(0, -1), botones: unirBotones(botonesDeDestinos(turno?.destinos), botonesDeFunciones(turno?.respuesta)), recibo };
}
