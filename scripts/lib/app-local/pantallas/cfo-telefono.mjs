// app-local/pantallas/cfo-telefono — the two cards the CFO adds to the phone's «Tus tarjetas»: the notice that comes BEFORE a
// question leaves (what leaves, what it spends, what is left, and the button «Preguntar» that is the only way it leaves), and the
// answer with its receipt. PURE view, no JavaScript; the page refreshes itself while the model works.
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { oculto } from "./marco.mjs";
import { REFUSALS, UNKNOWN_USAGE, LOOKUPS, EXIT_NOTICE, envelopesUsed } from "./cfo-words.mjs";
import { TOPE_MAX_POR_CORRIDA } from "../../asesor/bitacora.mjs";
import { condicionesHtml } from "../../asesor/condiciones.mjs";

const razon = (motivo) => esc(REFUSALS[motivo] ?? REFUSALS["sin-respuesta"]);
const enlace = (b) => `<a class="k-boton" href="${esc(b.ruta)}">Abrir «${esc(b.nombre)}»</a>`;
const ligar = (cfo) => (cfo.hilo ? oculto("hilo", cfo.hilo) : "") + oculto("revision", cfo.revision);

/** A question typed in the box, before it leaves: the notice, the envelopes left and the button that sends it. */
export function avisoDePregunta(m) {
  const { cfo } = m;
  return `<article class="tj-tarjeta" data-respuesta="pregunta" data-cfo-aviso data-estado="aviso"><div class="tj-cab"><span class="tj-estado">Tu mensaje</span><span class="tj-juez">«${esc(m.texto)}»</span></div>`
    + `<h2 class="tj-titulo">Preguntarle a tu CFO manda tu pregunta a Anthropic</h2>`
    + `<p class="tj-detalle">${esc(EXIT_NOTICE)}</p>${condicionesHtml(esc, "tj-detalle")}`
    + `<p class="tj-espera" data-cfo-sobres>Un sobre por cada consulta con datos, hasta ${TOPE_MAX_POR_CORRIDA} por respuesta: ${esc(cfo.frase)}.</p>`
    + `<p class="tj-detalle">Hasta que pulses «Preguntar» no sale nada.</p>`
    + `<div class="tj-acciones"><form class="pd-acto" method="post" action="${RUTAS.semanaPreguntar}">${oculto("pregunta", m.texto)}${ligar(cfo)}`
    + `<button class="k-boton is-filled" type="submit">Preguntar</button></form></div></article>`;
}

function recibo(cfo) {
  const r = cfo.recibo;
  if (r.sobres === null) return `<p class="tj-detalle" data-cfo-recibo>${esc(UNKNOWN_USAGE)} ${esc(cfo.frase)}.</p>`;
  if (r.sobres === undefined) return "";
  const nombres = (r.herramientas ?? []).map((h) => esc(LOOKUPS[h] ?? h)).join(", ");
  const tope = r.tope ? (r.razon === "tope-de-la-corrida" ? " Se alcanzó el tope de la respuesta." : " Se alcanzó el tope del mes.") : "";
  return `<p class="tj-detalle" data-cfo-recibo>Qué consultó: ${nombres || "nada con datos"}. ${esc(envelopesUsed(r.sobres))} (tope de ${TOPE_MAX_POR_CORRIDA} por respuesta); ${esc(cfo.frase)}.${tope}</p>`;
}

const cerrar = (cfo) => `<form class="pd-acto" method="post" action="${RUTAS.semanaPreguntar}">${ligar(cfo)}${oculto("nuevo", "1")}<button class="k-action" type="submit">Cerrar</button></form>`;

/** The CFO's own card: waiting, answered or «no contestó»; `null` when there is nothing to show. */
export function tarjetaDelCfo(cfo) {
  if (!cfo || cfo.estado === "libre") return cfo?.aviso ? `<article class="tj-tarjeta" data-cfo="libre" data-estado="aviso"><p class="tj-detalle" role="alert">${razon(cfo.aviso)}</p></article>` : "";
  const aviso = cfo.aviso ? `<p class="tj-detalle" role="alert">${razon(cfo.aviso)}</p>` : "";
  const cab = (juez) => `<div class="tj-cab"><span class="tj-estado">Tu CFO</span><span class="tj-juez">${juez}</span></div>`;
  if (cfo.estado === "pendiente") {
    const hecho = (cfo.progreso ?? []).map((h) => esc(LOOKUPS[h] ?? h)).join(" · ");
    return `<article class="tj-tarjeta" data-cfo="pendiente" data-estado="decide">${cab("Consultando")}<h2 class="tj-titulo">${esc(cfo.pregunta)}</h2>`
      + `<p class="tj-espera">${hecho ? `Ya consultó: ${hecho}.` : "Preparando la consulta."}</p><p class="tj-detalle">La respuesta aparece aquí sola.</p>${aviso}</article>`;
  }
  if (cfo.estado === "sin-modelo") {
    return `<article class="tj-tarjeta" data-cfo="sin-modelo" data-estado="aviso">${cab("Sin respuesta")}<h2 class="tj-titulo">Tu CFO no contestó</h2>`
      + `<p class="tj-detalle" role="alert">${razon(cfo.motivo)}</p><p class="tj-detalle">Sigo guiándote sin modelo: abre la función que buscas o escribe «cómo» y su nombre.</p>`
      + `<div class="tj-acciones">${cfo.botones.map(enlace).join("")}${cerrar(cfo)}</div></article>`;
  }
  return `<article class="tj-tarjeta" data-cfo="respuesta" data-estado="decide">${cab("Consulta, no veredicto")}<p class="tj-detalle">Tú: ${esc(cfo.turno.pregunta)}</p>`
    + `<p class="tj-respuesta">${esc(cfo.turno.respuesta)}</p>${recibo(cfo)}${aviso}`
    + `<div class="tj-acciones">${cfo.botones.map(enlace).join("")}${cerrar(cfo)}</div></article>`;
}

