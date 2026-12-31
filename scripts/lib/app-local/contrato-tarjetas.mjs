// «Tus tarjetas» and «Tus hogares»: the routes and the validator of the phone's entry page. It lives apart because
// `contrato.mjs` cannot grow; it imports nothing.

/** The pages are reads (creating a household is the one write, Mac only): they filter by query (`?n=`, `?vista=`, `?hechas=1`); an act goes through its own route. */
export const RUTAS_TARJETAS = Object.freeze({
  tarjetas: "/tarjetas",
  hogares: "/hogares",
  // «Crear otro hogar» and «Terminar de crear», in the Mac's window: the new folder, its row on the Mac's list and the Terminal.
  hogaresCrear: "/hogares/crear",
  // The message box: the form's answer (a read; an expense is handed on to `/anotar/linea`, which keeps its own class) and the
  // bounded script that adds the box's destination line.
  tarjetasMensaje: "/tarjetas/mensaje",
  tarjetasJs: "/tarjetas.js",
  // «Preparó tu CFO»: open a draft (it goes to the act's own route) and drop it. Neither writes the ledger.
  tarjetasPreparadoAbrir: "/tarjetas/preparado/abrir",
  tarjetasPreparadoDescartar: "/tarjetas/preparado/descartar",
  // A household of kind «Libro compartido» answers `/tarjetas` with its book's cards. Its two sheets are reads; each act
  // simulates and saves through the book's own judge (`libro-disco.mjs`), which takes the household's lock itself, so none of
  // these names ends in «Guardar» (that suffix takes the app's lock around the act) except «Se ve bien», which writes only the
  // card journal and takes the app's lock like every other journal entry.
  libroSaldos: "/libro/saldos",
  libroResumen: "/libro/resumen",
  libroActo: "/libro/acto",
  libroSimular: "/libro/simular",
  libroAnotar: "/libro/anotar",
  libroVistoGuardar: "/libro/visto",
  // The common fund's own notes from «Saldos»: what someone put in and, for whoever administers, what it gave back.
  libroFondo: "/libro/fondo",
  // The bridge to the parents' shared book (FC-Entry 153): each tap writes, so each name ends in «Guardar» and takes the lock.
  puenteMandarGuardar: "/tarjetas/puente/mandar",
  puentePagoGuardar: "/tarjetas/puente/pago",
  puenteNoEsPagoGuardar: "/tarjetas/puente/no-es-pago",
  puenteParteGuardar: "/tarjetas/puente/parte",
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

const HOJAS_DEL_LIBRO = Object.freeze(["tarjetas", "saldos", "resumen", "hechas"]);
const BOTONES_DEL_LIBRO = Object.freeze(["acto", "confirmar", "enlace", "visto", "recibo"]);
const textos = (o, claves) => claves.every((k) => texto(o?.[k]));

/** One card of the book: its words, figure and buttons; whoever only reads gets nothing but «Ver saldos». */
function errorDeTarjetaDelLibro(t, i, lectura) {
  const p = `libro#${i}`;
  if (!textos(t, ["id", "etiqueta", "fuente", "titulo"]) || !Array.isArray(t.acciones)) return `${p}:sin-forma`;
  if (!t.acciones.every((a) => BOTONES_DEL_LIBRO.includes(a?.tipo) && texto(a.texto))) return `${p}:boton-sin-forma`;
  if (lectura && !t.acciones.every((a) => a.tipo === "enlace" && a.destino === "saldos")) return `${p}:lectura-con-acto`;
  return null;
}

/** Fail-closed: the book's page for whoever only reads carries no box and no act, and every sheet has its own shape. */
function erroresDeLibro(l) {
  if (!l || typeof l !== "object" || !HOJAS_DEL_LIBRO.includes(l.hoja) || !texto(l.hogar) || !ROLES_DE_HOGAR_APP.includes(l.rol)) return ["libro:sin-forma"];
  const e = [], lectura = l.rol === "lectura";
  if (l.caja != null && (lectura || !Array.isArray(l.caja.personas) || !l.caja.personas.every((x) => Number.isInteger(x?.id) && texto(x.nombre))
    || (l.caja.fondo != null && !(Number.isInteger(l.caja.fondo.id) && texto(l.caja.fondo.nombre))))) e.push("libro:caja");
  if (l.confirmar != null && (lectura || !textos(l.confirmar, ["titulo", "frase", "boton"]) || typeof l.confirmar.campos !== "object")) e.push("libro:confirmar");
  if (l.hoja === "tarjetas") {
    if (!Array.isArray(l.tarjetas) || !Number.isInteger(l.indice) || l.indice < 0 || !VISTAS_DE_TARJETAS.includes(l.vista)) return [...e, "libro:tarjetas-sin-forma"];
    l.tarjetas.forEach((t, i) => { const m = errorDeTarjetaDelLibro(t, i, lectura); if (m) e.push(m); });
  }
  if (l.hoja === "saldos") {
    const s = l.saldos;
    if (!s || !texto(s.total) || !Array.isArray(s.personas) || !Array.isArray(s.fondo) || !Array.isArray(s.pasos) || !Array.isArray(s.mes?.movimientos)) return [...e, "libro:saldos-sin-forma"];
    if (lectura && (s.pasos.some((x) => x.boton) || s.fondoActos)) e.push("libro:lectura-con-acto");
    if (s.fondoActos != null && !(typeof s.fondoActos.puse === "boolean" && Array.isArray(s.fondoActos.devolvio) && s.fondoActos.devolvio.every((x) => Number.isInteger(x?.id) && texto(x.nombre)))) e.push("libro:fondo-sin-forma");
  }
  if (l.hoja === "resumen" && !textos(l.resumen, ["texto", "nombre", "mes"])) e.push("libro:resumen-sin-forma");
  if (l.hoja === "hechas" && !(Array.isArray(l.hechas) && l.hechas.every((h) => textos(h, ["id", "titulo", "quien"])))) e.push("libro:hechas-sin-forma");
  return e;
}

const ESTADOS_DE_HOGAR_EN_LA_MAC = Object.freeze(["listo", "sin-terminar", "sin-carpeta"]);

/** The Mac's households: each with its row, whether it is this one and how far its making got; a name only as text or none yet. */
function errorDeLaMac(m) {
  if (!m || typeof m.disponible !== "boolean") return true;
  if (!m.disponible) return !texto(m.rechazo);
  if (typeof m.libre !== "boolean" || typeof m.sinNombre !== "boolean" || !Array.isArray(m.hogares)) return true;
  return !m.hogares.every((x) => Number.isInteger(x?.fila) && typeof x.este === "boolean" && ESTADOS_DE_HOGAR_EN_LA_MAC.includes(x.estado) && (x.nombre === null || texto(x.nombre)));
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
  if (estado.pagina === "libro") e.push(...erroresDeLibro(estado.libro));
  if (estado.pagina === "hogares") {
    const h = estado.hogares;
    if (!h || !texto(h.nombre) || !Array.isArray(h.personas) || typeof h.legible !== "boolean") return ["hogares:sin-forma"];
    h.personas.forEach((p, i) => { if (!texto(p?.nombre) || !ROLES_DE_HOGAR_APP.includes(p?.rol)) e.push(`hogares#${i}:sin-forma`); });
    if (h.mac !== undefined && errorDeLaMac(h.mac)) e.push("hogares:mac-sin-forma");
  }
  return e;
}
