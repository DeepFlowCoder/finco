// The conditions under which the household's totals leave toward Claude: ONE constant owns the text, and the screens
// («Lo que corre solo», «Tu semana») and the terminal (`scripts/asesor.mjs`) say it from here. PURE: no disk, no clock.
//
// Sources, read on FECHA_DE_CONSULTA (re-read them before changing a sentence; a line whose source moved is stale):
//  - consumer retention and training: the provider's privacy-center articles listed in `FUENTES`;
//  - API key: the provider's commercial terms and its organization-data article.
// What the sources do NOT give is called out, not rounded off: the consumer article says a chat is kept until the person deletes it
// and is gone within 30 days after that, so «30 days» alone would understate it.
export const FECHA_DE_CONSULTA = "2026-12-17";
export const FUENTES = Object.freeze([
  { para: "cuenta de Claude: cuánto se guarda", url: "https://privacy.claude.com/en/articles/10023548-how-long-do-you-store-my-data" },
  { para: "cuenta de Claude: entrenamiento", url: "https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training" },
  { para: "llave de API: cuánto se guarda", url: "https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data" },
  { para: "llave de API: términos comerciales", url: "https://www.anthropic.com/legal/commercial-terms" },
]);

export const CONDICIONES_DE_SALIDA = Object.freeze({
  quien: "La pregunta y los totales salen de la cuenta de Claude con la que iniciaste sesión en esta Mac y quedan ligados a ella.",
  que: "Los montos viajan exactos, bajo nombres inventados como «tarjeta A»; tus movimientos, tus estados de cuenta y los nombres reales no salen.",
  apagado: "Con «Ayudar a mejorar Claude» apagado, Anthropic no entrena con ellos y los conserva mientras no borres la conversación; lo borrado sale de sus sistemas en 30 días.",
  encendido: "Con «Ayudar a mejorar Claude» encendido, Anthropic puede conservarlos hasta cinco años y entrenar con ellos.",
  llave: "Con una llave de API en lugar de tu cuenta rigen sus términos comerciales: no entrena con ellos y borra lo enviado en 30 días.",
  ajuste: "finco no puede leer ese ajuste de tu cuenta: lo que muestra es lo que tú confirmaste.",
});
export const ORDEN_DE_CONDICIONES = Object.freeze(["quien", "que", "apagado", "encendido", "llave", "ajuste"]);
/** The sentence the person confirms, shared by the checkbox and the saved record. */
export const AFIRMACION_DEL_AJUSTE = "Confirmo que «Ayudar a mejorar Claude» está apagado en mi cuenta de Claude.";

/** The lines, in the order they are read. */
export const lineasDeCondiciones = () => ORDEN_DE_CONDICIONES.map((k) => CONDICIONES_DE_SALIDA[k]);

/** The lines as one block of paragraphs for a screen; `esc` is the page's own escaper, so this module imports nothing. */
export const condicionesHtml = (esc, clase = "meta") => `<div class="${clase}" data-condiciones-salida>${lineasDeCondiciones().map((l) => `<p style="margin:0 0 6px">${esc(l)}</p>`).join("")}</div>`;

/** A short stamp of the wording: a confirmation made on other words is asked again. FNV-1a, enough to tell wordings apart. */
export function versionDeCondiciones() {
  let h = 0x811c9dc5;
  for (const c of lineasDeCondiciones().join("\n") + AFIRMACION_DEL_AJUSTE) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** What the file says, judged against today's wording: `{estado, fecha}`. Any shape but the exact one is «ilegible». */
export function estadoDeLaConfirmacion(texto) {
  if (texto === null) return { estado: "sin-confirmar", fecha: null };
  let v;
  try { v = JSON.parse(texto); } catch { return { estado: "ilegible", fecha: null }; }
  if (!v || typeof v !== "object" || !FECHA.test(v.fecha ?? "") || typeof v.version !== "string") return { estado: "ilegible", fecha: null };
  return { estado: v.version === versionDeCondiciones() ? "confirmada" : "texto-nuevo", fecha: v.fecha };
}
export const registroDeConfirmacion = (fecha) => JSON.stringify({ fecha, version: versionDeCondiciones() }) + "\n";
