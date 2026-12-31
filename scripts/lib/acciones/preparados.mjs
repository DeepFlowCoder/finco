// acciones/preparados — the CFO's drafts as the phone reads and settles them. The only door from a screen to the drafts' folder:
// a draft counts only if it verifies against the audit key, and every state change re-seals it.
import { DIR_BITACORA_DEFAULT, leerClave } from "../asesor/bitacora-disco.mjs";
import { abrirPreparados } from "../asesor/preparados-disco.mjs";
import { conEstadoPreparado, estadoDePreparado, preparadoIntacto } from "../asesor/preparados.mjs";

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
