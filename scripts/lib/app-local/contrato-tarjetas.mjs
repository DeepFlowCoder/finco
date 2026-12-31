// «Tus tarjetas» and «Tus hogares»: the routes and the validator of the phone's entry page. It lives apart because
// `contrato.mjs` cannot grow; it imports nothing.

/** Both are reads: the page filters by query (`?n=`, `?vista=`, `?hechas=1`) and every act goes through today's routes. */
export const RUTAS_TARJETAS = Object.freeze({
  tarjetas: "/tarjetas",
  hogares: "/hogares",
  // The message box: the form's answer (a read; an expense is handed on to `/anotar/linea`, which keeps its own class) and the
  // bounded script that adds the box's destination line.
  tarjetasMensaje: "/tarjetas/mensaje",
  tarjetasJs: "/tarjetas.js",
  // «Preparó tu CFO»: open a draft (it goes to the act's own route) and drop it. Neither writes the ledger.
  tarjetasPreparadoAbrir: "/tarjetas/preparado/abrir",
  tarjetasPreparadoDescartar: "/tarjetas/preparado/descartar",
});

/** The two lanes of the page, by the name the link carries (`?c=`). */
export const CARRILES_DE_TARJETAS = Object.freeze(["esperan", "ratos"]);
const VISTAS_DE_TARJETAS = Object.freeze(["una", "lista"]);
const ROLES_DE_HOGAR_APP = Object.freeze(["capitan", "escritura", "lectura"]);
const ESPERAS = Object.freeze(["persona", "compartida", "por-asignar", "hogar"]);

const TIPOS_DE_RESPUESTA = Object.freeze(["guia", "pregunta", "nada"]);

const ESTADOS_DEL_CFO = Object.freeze(["libre", "pendiente", "respuesta", "sin-modelo"]);

const texto = (v) => typeof v === "string" && v.length > 0;

/** The CFO's card of the phone: whoever may ask has its state, the phrase about the envelopes left and the buttons the answer earned. */
function errorDelCfo(c) {
  if (!c || typeof c !== "object" || !ESTADOS_DEL_CFO.includes(c.estado) || !texto(c.frase) || typeof c.revision !== "string") return "tarjetas:cfo-sin-forma";
  if (c.estado === "pendiente" && typeof c.pregunta !== "string") return "tarjetas:cfo-sin-forma";
  if (c.estado === "sin-modelo" && !(texto(c.motivo) && Array.isArray(c.botones))) return "tarjetas:cfo-sin-forma";
  if (c.estado === "respuesta" && !(texto(c.turno?.pregunta) && texto(c.turno?.respuesta) && Array.isArray(c.botones) && c.recibo && typeof c.recibo === "object")) return "tarjetas:cfo-sin-forma";
  return null;
}

function errorDeTarjeta(t, i) {
  const p = `tarjetas#${i}`;
  if (!t || typeof t !== "object") return `${p}:sin-forma`;
  if (![t.id, t.fuente, t.etiqueta, t.titulo, t.juez].every(texto)) return `${p}:sin-texto`;
  if (!ESPERAS.includes(t.espera?.estado) || (t.espera.estado === "persona" && !texto(t.espera.persona))) return `${p}:espera-sin-forma`;
  if (!Array.isArray(t.acciones)) return `${p}:sin-acciones`;
  if (t.clasificar && !(Array.isArray(t.clasificar.opciones) && t.clasificar.opciones.every((o) => texto(o?.id) && texto(o?.nombre)))) return `${p}:clasificar-sin-forma`;
  return null;
}

/** Fail-closed: a page whose cards lack a judge or whom they wait for is not drawn. */
export function erroresDeTarjetas(estado) {
  const e = [];
  if (estado.pagina === "tarjetas") {
    const t = estado.tarjetas;
    if (!t || typeof t !== "object" || !Array.isArray(t.abiertas) || !Array.isArray(t.hechas)) return ["tarjetas:sin-forma"];
    if (!VISTAS_DE_TARJETAS.includes(t.vista)) e.push("tarjetas:vista");
    if (!Number.isInteger(t.indice) || t.indice < 0) e.push("tarjetas:indice");
    if (!CARRILES_DE_TARJETAS.includes(t.carril)) e.push("tarjetas:carril");
    if (!CARRILES_DE_TARJETAS.every((c) => Number.isInteger(t.conteos?.[c]) && t.conteos[c] >= 0)) e.push("tarjetas:conteos");
    if (!texto(t.hogar)) e.push("tarjetas:hogar");
    if (!ROLES_DE_HOGAR_APP.includes(t.rol)) e.push("tarjetas:rol");
    t.abiertas.forEach((x, i) => { const m = errorDeTarjeta(x, i); if (m) e.push(m); });
    if (t.mensaje !== undefined && (!TIPOS_DE_RESPUESTA.includes(t.mensaje?.tipo) || !texto(t.mensaje.titulo) || !texto(t.mensaje.cuerpo))) e.push("tarjetas:mensaje-sin-forma");
    if (t.cfo != null) { const m = errorDelCfo(t.cfo); if (m) e.push(m); }
    if (t.mensaje?.cfo !== undefined && errorDelCfo(t.mensaje.cfo)) e.push("tarjetas:cfo-sin-forma");
    if (t.recibidos !== undefined && (!Array.isArray(t.recibidos) || !t.recibidos.every((r) => texto(r?.archivo) && typeof r.ok === "boolean" && texto(r.linea)))) e.push("tarjetas:recibidos-sin-forma");
    t.hechas.forEach((h, i) => { if (![h?.id, h?.titulo].every(texto) || !texto(h?.quien)) e.push(`hechas#${i}:sin-forma`); });
  }
  if (estado.pagina === "hogares") {
    const h = estado.hogares;
    if (!h || !texto(h.nombre) || !Array.isArray(h.personas) || typeof h.legible !== "boolean") return ["hogares:sin-forma"];
    h.personas.forEach((p, i) => { if (!texto(p?.nombre) || !ROLES_DE_HOGAR_APP.includes(p?.rol)) e.push(`hogares#${i}:sin-forma`); });
  }
  return e;
}
