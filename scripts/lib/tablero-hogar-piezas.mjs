// tablero-hogar-piezas — las piezas de HTML que comparten las secciones del «Tablero del hogar»
// (`tablero-hogar-pantalla.mjs` y `tablero-hogar-espera.mjs`). PURAS: texto → HTML.
import { esc } from "./pagina-local.mjs";

/** Un panel. `h` es el nivel del título: 3 dentro de un bloque del tablero, 2 en el teléfono. */
export const panel = (id, titulo, sub, cuerpo, { clase = "", h = 3 } = {}) => `<section class="panel${clase ? ` ${clase}` : ""}" aria-labelledby="${id}" data-seccion="${id}">`
  + `<div class="head"><h${h} id="${id}">${esc(titulo)}</h${h}>${sub ? `<span>${sub}</span>` : ""}</div>${cuerpo}</section>`;

/**
 * Un plegable que sólo existe en el TELÉFONO: ≤ 760 px es un `<details>` cerrado con su resumen; a lo
 * ancho su resumen se oculta y su contenido se abre solo y se acomoda como si no lo envolviera
 * (`display:contents`, `CSS_TABLERO`). SIN JavaScript: la misma marca sirve a las dos medidas.
 */
export const plegableTel = (resumen, cuerpo, clase = "") => `<details class="plegable-tel${clase ? ` ${clase}` : ""}"><summary>${esc(resumen)}</summary>${cuerpo}</details>`;
