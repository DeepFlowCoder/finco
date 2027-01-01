// «Ocultar montos» of the Mac window: the control of the top bar and the page it sends the person back to. With the mode
// on, the dispatcher (`app.mjs`) serves only the board, drawn as the phones' projection without amounts, and answers every
// other page (every page of a shared book, which has no board) with a notice that carries none of that page's data
// (`pantallas/montos-ocultos.mjs`). The mode itself is a file on this Mac (`acciones/montos.mjs`); nothing here touches disk.
import { esc } from "../pagina-local.mjs";
import { RUTAS } from "./contrato.mjs";

/** The bar's placeholder; `manejar` replaces it with the control, or removes it on a phone. */
export const MARCA_DE_MONTOS = "<!--fc-montos-->";

/**
 * The page the toggle sends the person back to: the path and the query they were on, so a filter they chose
 * stays. Only a path of this app is accepted (never a host, never `//`), otherwise `inicio`, the household's own first page.
 */
export function destinoDeVuelta(volver, conocidas, inicio) {
  if (typeof volver !== "string" || !volver.startsWith("/") || volver.startsWith("//") || /[\\\r\n]/.test(volver)) return inicio;
  const ruta = volver.split(/[?#]/)[0];
  return conocidas.includes(ruta) ? volver : inicio;
}

// The icon names what the button does, as a password field's eye does: the struck eye hides, the open eye shows.
const OJO = `<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>`;
const icono = (oculto) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${OJO}${oculto ? "" : `<path d="M4 4l16 16"/>`}</svg>`;

/**
 * The control: a POST form, as everything that changes something. The page it is on travels as a hidden field, never in
 * its address. Its words say what pressing it does, so it carries no `aria-pressed`: a toggle whose label changes with
 * its state would read «Mostrar montos, pressed». `enBarra` adds the icon, which is all the top bar shows of it.
 */
export function controlDeMontos({ oculto, volver, clase = "otra", enBarra = false }) {
  const texto = oculto ? "Mostrar montos" : "Ocultar montos";
  const ayuda = oculto ? "Los montos están ocultos en esta ventana hasta que los muestres" : "Ocultar los montos de esta ventana hasta que los muestres";
  const contenido = enBarra ? `${icono(oculto)}<span>${texto}</span>` : texto;
  return `<form class="montos" method="post" action="${RUTAS.montos}"><input type="hidden" name="ocultar" value="${oculto ? "0" : "1"}"><input type="hidden" name="volver" value="${esc(volver)}"><button class="${esc(clase)}" type="submit"${oculto ? " data-oculto" : ""} title="${esc(ayuda)}">${contenido}</button></form>`;
}

/** Puts the control where `pagina()` left the placeholder; with no control (a phone, no place to keep it) the placeholder is removed. */
export function conControlDeMontos(html, control) {
  if (typeof html !== "string" || !html.includes(MARCA_DE_MONTOS)) return html;
  return html.replace(MARCA_DE_MONTOS, control ?? "");
}
