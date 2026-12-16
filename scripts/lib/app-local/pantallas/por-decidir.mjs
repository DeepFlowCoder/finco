// app-local/pantallas/por-decidir — the «Por decidir» block above the board. PURE view, no JavaScript.
//
// It receives the cards already composed (`app-local/por-decidir.mjs`) and, if one is half answered, its
// simulation. An act button SIMULATES; the save button exists only after a simulation and carries its
// token. What a card cannot settle with buttons leads to its door, and the window actions are
// `finco-ventana:` links (the Mac window serves them, never a route of this app).
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { oculto, categoria, fecha } from "./marco.mjs";

const campos = (o) => Object.entries(o).map(([k, v]) => oculto(k, v)).join("");

const accion = (a, tarjeta) => {
  if (a.tipo === "ir") return `<a class="k-action" href="${esc(a.href)}"${a.guarda ? ` data-guarda="${esc(a.guarda)}"` : ""}>${esc(a.texto)}</a>`;
  if (a.tipo === "ventana") return `<a class="k-action" href="${esc(a.href)}">${esc(a.texto)}</a>`;
  return `<form class="pd-acto" method="post" action="${RUTAS.decidirSimular}">${oculto("tipo", a.tipoDeActo)}${campos(a.campos)}`
    + `<button class="k-boton${tarjeta.acciones[0] === a ? " is-filled" : ""}" type="submit">${esc(a.texto)}</button></form>`;
};

/** «Antes de guardar»: what the simulation says would change, with its button tied to the token. */
function simulada(s) {
  const efecto = s.efecto.length
    ? `<ul class="pd-efecto">${s.efecto.map((x) => `<li>${esc(x.n)} ${x.n === 1 ? "movimiento pasa" : "movimientos pasan"} de ${categoria(x.de)} a ${categoria(x.a)}</li>`).join("")}</ul>`
    : "";
  const segundo = s.segundoSi
    ? `<label class="pd-segundo"><input type="checkbox" name="segundo_si" value="1" required> ${esc(s.segundoSi)}</label>` : "";
  return `<div class="pd-sim" data-por-decidir-simulada><p class="sim"><b>Antes de guardar</b> · ${esc(s.frase)}</p>${efecto}`
    + `<form class="pd-acto" method="post" action="${RUTAS.decidirGuardar}">${oculto("tipo", s.tipoDeActo)}${campos(s.campos)}${oculto("token", s.token)}${segundo}`
    + `<div class="botones"><button class="k-boton is-filled" type="submit">Guardar</button></div></form>`
    + `<p class="meta"><a class="k-action" href="${RUTAS.tablero}">No guardar</a> · el botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p></div>`;
}

const tarjeta = (t, simulacion) => {
  const aMedias = simulacion && simulacion.id === t.id;
  return `<article class="pd-tarjeta" data-por-decidir-tarjeta${t.soloVentana ? " data-solo-ventana" : ""} data-fuente="${esc(t.fuente)}" data-tarjeta="${esc(t.id)}">`
    + `<p class="pd-etiqueta">${esc(t.etiqueta)}</p><h3>${esc(t.titulo)}${t.fecha ? ` · ${fecha(t.fecha)}` : ""}</h3><p class="meta">${esc(t.detalle)}</p>`
    + `${t.lista ? `<ul class="pd-lista">${t.lista.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`
    + `${aMedias ? simulada(simulacion) : `<div class="botones">${t.acciones.map((a) => accion(a, t)).join("")}</div>`}</article>`;
};

/** The block, or nothing: with no cards not even an empty title is drawn. */
export function bloqueDeDecidir(tarjetas, { simulacion = null } = {}) {
  // A half-answered simulation is not lost because its card fell out of the first ones: it is drawn on its own.
  if (simulacion && !tarjetas?.some((t) => t.id === simulacion.id)) {
    tarjetas = [{ id: simulacion.id, fuente: simulacion.tipoDeActo, etiqueta: "Decide tú", titulo: simulacion.frase, detalle: "Tu respuesta espera tu confirmación.", acciones: [] }, ...(tarjetas ?? [])];
  }
  if (!tarjetas?.length) return "";
  return `<section class="caja pd-bloque" data-por-decidir aria-labelledby="pd-t"><div class="pd-cab"><h2 id="pd-t">Por decidir</h2>`
    + `<a class="k-action" href="${RUTAS.semana}">Ver todo</a></div>${tarjetas.map((t) => tarjeta(t, simulacion)).join("")}</section>`;
}

// A browser without the Mac window would show dead `finco-ventana:` links: window-only cards (and a block left with only them) stay hidden until the window marks the page with `data-ventana`, as the header does.
export const CSS_POR_DECIDIR = `.pd-tarjeta[data-solo-ventana]{display:none}html[data-ventana] .pd-tarjeta[data-solo-ventana]{display:grid}
html:not([data-ventana]) .pd-bloque:not(:has(.pd-tarjeta:not([data-solo-ventana]))){display:none}
.pd-bloque{display:grid;gap:var(--sp-3)}.pd-cab{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--sp-2)}
.pd-tarjeta{display:grid;gap:var(--sp-2);padding:var(--sp-3) var(--sp-4);border:1px solid var(--t-linea);border-radius:var(--r-3);background:var(--t-sup)}
.pd-tarjeta h3{margin:0;font-size:var(--t-lg);line-height:1.25}.pd-tarjeta .meta{margin:0}.pd-etiqueta{margin:0;color:var(--t-suave);font-size:var(--t-xs)}
.pd-tarjeta .botones{display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-3)}.pd-tarjeta form{margin:0}
.pd-lista,.pd-efecto{margin:0;padding-left:var(--sp-4)}.pd-segundo{display:flex;gap:var(--sp-2);align-items:flex-start;margin-block:var(--sp-2)}`;
