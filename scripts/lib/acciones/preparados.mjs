// acciones/preparados — the CFO's drafts as the phone reads and settles them. The only door from a screen to the drafts' folder:
// a draft counts only if it verifies against the audit key, and every state change re-seals it.
import { DIR_BITACORA_DEFAULT, leerClave } from "../asesor/bitacora-disco.mjs";
import { abrirPreparados } from "../asesor/preparados-disco.mjs";
import { conEstadoPreparado, esElMismoActo, estadoDePreparado, preparadoIntacto } from "../asesor/preparados.mjs";

/** The drafts that still wait, newest first; an unreadable folder is an empty list, never an error. */
export function preparadosPendientes(ctx, ahora = ctx.ahora ?? new Date()) {
  const dir = ctx.bitacora ?? DIR_BITACORA_DEFAULT;
  try {
    const clave = leerClave({ dir });
    if (!clave) return [];
    const tienda = abrirPreparados({ dir });
    tienda.purgar(ahora);
    return tienda.intactos(clave).filter((p) => estadoDePreparado(p, ahora) === "pendiente").sort((a, b) => b.id.localeCompare(a.id));
  } catch { return []; }
}

/** One draft by id if it is intact and still waiting; otherwise why not. `marcar(estado)` settles it. */
export function preparadoPendiente(ctx, id, ahora = ctx.ahora ?? new Date()) {
  const dir = ctx.bitacora ?? DIR_BITACORA_DEFAULT;
  try {
    const clave = leerClave({ dir });
    const tienda = abrirPreparados({ dir });
    const x = tienda.leer(String(id ?? ""));
    if (!clave || !x.preparado || !preparadoIntacto(x.preparado, clave)) return { motivo: "no-esta" };
    if (estadoDePreparado(x.preparado, ahora) !== "pendiente") return { motivo: "ya-no-espera" };
    const p = x.preparado;
    return { p, marcar: (estado) => { tienda.reescribir(conEstadoPreparado(p, estado, clave)); } };
  } catch { return { motivo: "no-se-pudo-leer" }; }
}

/**
 * Settles every waiting draft of `acto` that prepares the act just saved (`esElMismoActo`), whichever way it was saved: from the
 * draft's own simulation or by hand. The act is already saved when this runs, so a folder that cannot be read or written leaves
 * the drafts waiting (they expire by themselves) and returns null; otherwise how many it settled.
 */
export function asentarPreparados(ctx, acto, hecho, ahora = ctx.ahora ?? new Date()) {
  const dir = ctx.bitacora ?? DIR_BITACORA_DEFAULT;
  try {
    const clave = leerClave({ dir });
    if (!clave) return 0;
    const tienda = abrirPreparados({ dir });
    const mismos = tienda.intactos(clave).filter((p) => estadoDePreparado(p, ahora) === "pendiente" && esElMismoActo(p, acto, hecho));
    for (const p of mismos) tienda.reescribir(conEstadoPreparado(p, "abierto", clave));
    return mismos.length;
  } catch { return null; }
}
