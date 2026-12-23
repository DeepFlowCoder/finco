// «Los montos están ocultos»: what every page of the Mac window except the board answers while the amounts are hidden.
// PURE view with no data of the page that was asked for: it names no account, no figure and no movement, so there is
// nothing on it to hide. A form sent while hidden is not carried out, and the page says so.
import { RUTAS } from "../contrato.mjs";
import { controlDeMontos } from "../montos-ocultos.mjs";
import { pagina } from "./marco.mjs";

const CSS = `.montos-aviso{display:grid;gap:var(--sp-3);max-width:40rem}.montos-aviso p{margin:0}
.montos-aviso .botones{align-items:center;margin:0}.montos-aviso form{margin:0}`;

/** `volver` is the page to open again once the amounts are shown; `noHecho` is true when the request was a form that was not carried out. */
export function paginaDeMontosOcultos({ volver, noHecho = false }) {
  const motivo = noHecho
    ? "No hice lo que pediste y no guardé nada: con los montos ocultos esta ventana sólo dibuja el tablero. Muestra los montos y vuelve a intentarlo."
    : "Esta pantalla muestra cifras, así que no la dibujo mientras los montos están ocultos. El tablero sí se ve, sin cifras.";
  const cuerpo = `<section class="caja montos-aviso" data-montos-ocultos><p>${motivo}</p>`
    + `<div class="botones">${controlDeMontos({ oculto: true, volver, clase: "k-boton is-filled" })}<a class="k-action" href="${RUTAS.tablero}">Ir al tablero</a></div></section>`;
  return pagina({ titulo: "finco · montos ocultos", encabezado: "Los montos están ocultos", cuerpo, css: CSS, sinDestino: true });
}
