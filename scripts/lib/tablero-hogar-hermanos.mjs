// tablero-hogar-hermanos — «Con tus hermanos», the board's section with what each sibling owes the administrator («Por
// cobrar») and what the administrator owes each one («Por pagar») in the parents' shared book (FC-Entry 153). PURE: board →
// HTML. It lives apart from `tablero-hogar-pantalla.mjs` for the line cap.
//
// The board carries `hermanos` only when its page read the book, and only the administrator's page reads it: on anyone
// else's board this section is not drawn at all. A book that could not be read is a gap with its reason, never a zero.
import { esc } from "./pagina-local.mjs";
import { panel } from "./tablero-hogar-piezas.mjs";
import { celda } from "./pagos-pantalla.mjs";

const TITULO = "Con tus hermanos";
const SUB = "en el libro de tus padres";

/** The section, or "" when the board read no book. `n` are the board's notes (`notasDelTablero`). */
export function seccionHermanos(t, n, { h = 3 } = {}) {
  const x = t.hermanos;
  if (!x) return "";
  if (!x.leido) return panel("t-hermanos", TITULO, SUB, `<p class="hueco-g">⊘ ${esc(x.glosa)}</p>`, { h });
  // What moves between people is paid to the cent, like every payment on the board.
  const fila = (lado, que) => (p) => `<li data-hermano="${lado}"><span class="que"><b>${esc(p.nombre)}</b><small>${que}</small></span>`
    + `<span class="monto">${celda(p.monto, n, { formato: "pago", marca: false })}</span></li>`;
  const filas = [...x.te_deben.map(fila("por-cobrar", "te debe · por cobrar")), ...x.les_debes.map(fila("por-pagar", "le debes · por pagar"))];
  const cuerpo = filas.length
    ? `<ul class="lista hermanos">${filas.join("")}</ul><p class="apunte">Lo que te deben no cuenta como dinero disponible; lo que debes no tiene fecha y no entra al veredicto.</p>`
    : `<p class="apunte" data-a-mano>Estás a mano con tus hermanos.</p>`;
  return panel("t-hermanos", TITULO, SUB, cuerpo, { h });
}
