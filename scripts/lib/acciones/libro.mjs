// The shared book's phone page as actions: what kind the household is, one reading of its book, the box's form, and each
// act simulated and saved by the book itself (`libro-disco.mjs`), which takes the household's lock, reads the list of
// people and runs the judge. The routes (`app-local/rutas/libro.mjs`) reach the book only through here.
import { contextoDelHogar, leerLibroConHistorial, simular, aplicar } from "../libro-disco.mjs";
import { tipoDeclarado } from "../recibos-hogar.mjs";
import { leerCaja } from "../caja-del-libro.mjs";

// The book's refusals that come as a thrown reason; any other error is a defect and goes up.
const MOTIVOS = new Set(["tipo-de-hogar-ilegible", "libro-sin-iniciar", "ledger-ausente", "lista-personas-invalida", "sin-acceso", "hogar-sin-libro", "escritura-en-curso",
  "hogar-migrado", "volumen-no-apto", "hogar-fuera-de-raiz", "recibos-por-verificar", "recuperacion-sin-registro", "cambio-hecho-sin-registro"]);
const motivoDe = (e) => [e?.motivo, e?.codigo, e?.message].find((m) => MOTIVOS.has(m));

/** The household's declared kind, «ilegible», or null with no household folder (a bare dispatch, which is the other kind). */
export function tipoDelHogar(raiz) {
  if (typeof raiz !== "string") return null;
  try { return tipoDeclarado(contextoDelHogar(raiz).dirConfig); } catch { return "ilegible"; }
}

/** `{ok:true, c, estado, historial}` from one read transaction, or `{ok:false, motivo}`; `c` is the context each act takes. */
export function leerElLibro(raiz, actor) {
  const c = contextoDelHogar(raiz);
  try { return { ok: true, c, ...leerLibroConHistorial(c, actor) }; } catch (e) {
    const motivo = motivoDe(e);
    if (!motivo) throw e;
    return { ok: false, motivo };
  }
}

/** The book's own simulation: nothing is written; `{ok:true, token, …}` or `{ok:false, motivo}`. */
export const simularActo = (c, actor, acto) => simular(c, actor, acto);

/**
 * The act saved with the token its simulation gave. `cambio-hecho-sin-registro` means the change is in the book and only
 * its write record failed, so it counts as done; a lock held by another write is a refusal to try again.
 */
export function guardarActo(c, actor, acto, token, ahora) {
  try { return aplicar(c, actor, acto, token, ahora); } catch (e) {
    const motivo = motivoDe(e);
    if (motivo === "cambio-hecho-sin-registro") return { ok: true };
    if (motivo) return { ok: false, motivo };
    throw e;
  }
}

/**
 * The box's body: `{ok:true, texto, recibo, campos}` or `{ok:false, motivo}`. `excedido` means the Mac window's transport stopped
 * keeping bytes past the box's cap, so the receipt was too big.
 */
export function leerLaCaja(archivos) {
  if (archivos?.excedido) return { ok: false, motivo: "recibo-muy-grande" };
  return archivos ? leerCaja(archivos.cuerpo, archivos.tipo) : { ok: false, motivo: "caja-ilegible" };
}
