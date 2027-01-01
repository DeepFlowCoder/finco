// «Los montos están ocultos»: what every page of the Mac window except the board answers while the amounts are hidden; a
// shared book has no board, so there every page answers it and it leads nowhere but back to the page once amounts are shown.
// PURE view with no data of the page that was asked for: it names no account, no figure and no movement, so there is
// nothing on it to hide. A form sent while hidden is not carried out, and the page says so.
import { RUTAS } from "../contrato.mjs";
import { controlDeMontos } from "../montos-ocultos.mjs";
import { pagina } from "./marco.mjs";

const CSS = `.montos-aviso{display:grid;gap:var(--sp-3);max-width:40rem}.montos-aviso p{margin:0}
.montos-aviso .botones{align-items:center;margin:0}.montos-aviso form{margin:0}`;

/**
 * `volver` is the page to open again once the amounts are shown; `noHecho` is true when the request was a form that was not
 * carried out; `libro` is true in a shared book's household.
 */
export function paginaDeMontosOcultos({ volver, noHecho = false, libro = false }) {
  const motivo = noHecho
    ? `No hice lo que pediste y no guardé nada: con los montos ocultos esta ventana ${libro ? "no dibuja el libro" : "sólo dibuja el tablero"}. Muestra los montos y vuelve a intentarlo.`
    : `Esta pantalla muestra cifras, así que no la dibujo mientras los montos están ocultos. ${libro ? "El libro vuelve a verse cuando muestres los montos." : "El tablero sí se ve, sin cifras."}`;
  const alTablero = libro ? "" : `<a class="k-action" href="${RUTAS.tablero}">Ir al tablero</a>`;
  const cuerpo = `<section class="caja montos-aviso" data-montos-ocultos><p>${motivo}</p>`
    + `<div class="botones">${controlDeMontos({ oculto: true, volver, clase: "k-boton is-filled" })}${alTablero}</div></section>`;
  return pagina({ titulo: "finco · montos ocultos", encabezado: "Los montos están ocultos", cuerpo, css: CSS, sinDestino: true });
}
