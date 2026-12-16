// app-local/pantallas/por-decidir — el bloque «Por decidir» sobre el tablero. Vista PURA, sin JavaScript.
//
// Recibe las tarjetas ya compuestas (`lib/por-decidir.mjs`) y, si una está a medio responder, su
// simulación. Un botón de acto SIMULA; el de guardar sólo existe tras una simulación y lleva su token. Lo
// que la tarjeta no puede resolver con botones lleva a su puerta, y las acciones de la ventana son
// enlaces `finco-ventana:` (los atiende la ventana de la Mac, nunca una ruta de esta app).
import { esc } from "../../pagina-local.mjs";
import { RUTAS } from "../contrato.mjs";
import { oculto } from "./marco.mjs";

const campos = (o) => Object.entries(o).map(([k, v]) => oculto(k, v)).join("");

const accion = (a, tarjeta) => {
  if (a.tipo === "ir") return `<a class="k-action" href="${esc(a.href)}"${a.guarda ? ` data-guarda="${esc(a.guarda)}"` : ""}>${esc(a.texto)}</a>`;
  if (a.tipo === "ventana") return `<a class="k-action" href="${esc(a.href)}">${esc(a.texto)}</a>`;
  return `<form class="pd-acto" method="post" action="${RUTAS.decidirSimular}">${oculto("tipo", a.tipoDeActo)}${campos(a.campos)}`
    + `<button class="k-boton${tarjeta.acciones[0] === a ? " is-filled" : ""}" type="submit">${esc(a.texto)}</button></form>`;
};

/** «Antes de guardar»: lo que la simulación dice que cambiaría, con su botón atado al token. */
function simulada(s) {
  const efecto = s.efecto.length
    ? `<ul class="pd-efecto">${s.efecto.map((x) => `<li>${esc(x.n)} ${x.n === 1 ? "movimiento pasa" : "movimientos pasan"} de ${esc(x.de)} a ${esc(x.a)}</li>`).join("")}</ul>`
    : "";
  const segundo = s.segundoSi
    ? `<label class="pd-segundo"><input type="checkbox" name="segundo_si" value="1" required> Sí, confirmo que esto le quita movimientos a otra categoría o deja alguno sin categoría.</label>` : "";
  return `<div class="pd-sim" data-por-decidir-simulada><p class="sim"><b>Antes de guardar</b> · ${esc(s.frase)}</p>${efecto}`
    + `<form class="pd-acto" method="post" action="${RUTAS.decidirGuardar}">${oculto("tipo", s.tipoDeActo)}${campos(s.campos)}${oculto("token", s.token)}${segundo}`
    + `<div class="botones"><button class="k-boton is-filled" type="submit">Guardar</button></div></form>`
    + `<p class="meta"><a class="k-action" href="${RUTAS.tablero}">No guardar</a> · el botón está atado a lo que ves: si tu libro cambia antes de que lo toques, no guarda nada y te lo dice.</p></div>`;
}

const tarjeta = (t, simulacion) => {
  const aMedias = simulacion && simulacion.id === t.id;
  return `<article class="pd-tarjeta" data-por-decidir-tarjeta data-fuente="${esc(t.fuente)}" data-tarjeta="${esc(t.id)}">`
    + `<p class="pd-etiqueta">${esc(t.etiqueta)}</p><h3>${esc(t.titulo)}</h3><p class="meta">${esc(t.detalle)}</p>`
    + `${t.lista ? `<ul class="pd-lista">${t.lista.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}`
    + `${aMedias ? simulada(simulacion) : `<div class="botones">${t.acciones.map((a) => accion(a, t)).join("")}</div>`}</article>`;
};

/** El bloque, o nada: sin tarjetas no se dibuja ni un título vacío. */
export function bloqueDeDecidir(tarjetas, { simulacion = null } = {}) {
  // Una simulación a medias no se pierde porque su tarjeta ya no esté entre las primeras: se dibuja sola.
  if (simulacion && !tarjetas?.some((t) => t.id === simulacion.id)) {
    tarjetas = [{ id: simulacion.id, fuente: simulacion.tipoDeActo, etiqueta: "Decide tú", titulo: simulacion.frase, detalle: "Tu respuesta espera tu confirmación.", acciones: [] }, ...(tarjetas ?? [])];
  }
  if (!tarjetas?.length) return "";
  return `<section class="caja pd-bloque" data-por-decidir aria-labelledby="pd-t"><div class="pd-cab"><h2 id="pd-t">Por decidir</h2>`
    + `<a class="k-action" href="${RUTAS.semana}">Ver todo</a></div>${tarjetas.map((t) => tarjeta(t, simulacion)).join("")}</section>`;
}

export const CSS_POR_DECIDIR = `.pd-bloque{display:grid;gap:var(--sp-3)}.pd-cab{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:var(--sp-2)}
.pd-tarjeta{display:grid;gap:var(--sp-2);padding:var(--sp-3) var(--sp-4);border:1px solid var(--t-linea);border-radius:var(--r-3);background:var(--t-sup)}
.pd-tarjeta h3{margin:0;font-size:var(--t-lg);line-height:1.25}.pd-tarjeta .meta{margin:0}.pd-etiqueta{margin:0;color:var(--t-suave);font-size:var(--t-xs)}
.pd-tarjeta .botones{display:flex;flex-wrap:wrap;align-items:center;gap:var(--sp-3)}.pd-tarjeta form{margin:0}
.pd-lista,.pd-efecto{margin:0;padding-left:var(--sp-4)}.pd-segundo{display:flex;gap:var(--sp-2);align-items:flex-start;margin-block:var(--sp-2)}`;
