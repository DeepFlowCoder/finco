import { agentes, condiciones } from "../../acciones/agentes.mjs";
import { filasDeSalidas, REGISTRO_DE_SALIDAS } from "../salidas-de-la-mac.mjs";
import { leerFuentesDeSalidas } from "../../acciones/salidas.mjs";
import { esFalloDeLaLista } from "../../instalaciones-hogar.mjs";

/**
 * The «Lo que corre solo» block of the registro state, without a confirmation (the route adds it). `ctx.agentes`
 * is the injected dependency set of the action (`{}` = the real launchctl and home): a window opened without it
 * draws no block, so the pages of every other caller never read launchd. Turning an agent on is the captain's
 * (`solo-mac`), so a person who picked another role on the Mac sees no block and launchd is never asked for them.
 */
export async function bloqueDeAgentes(ctx) {
  if (!ctx.agentes) return undefined;
  if (ctx.persona && ctx.persona.rol !== "capitan") return undefined;
  let lista, carpeta, indisponible = null;
  // A list of installations that cannot be read leaves the three switches unavailable (their mutations are refused too) and the
  // rest of the page drawn: no row is guessed, and no other installation's agent is read or touched.
  try { ({ agentes: lista, carpeta } = await agentes.leer(ctx.agentes)); } catch (e) {
    if (!esFalloDeLaLista(e)) throw e;
    lista = null; carpeta = null; indisponible = e.motivo;
  }
  // What the person confirmed about the account setting, read here so the screen only draws it (`ctx.agentes.dirAsesor` is a test seam).
  // «Lo que sale de esta Mac» rides with this block: same window, same captain, and the asesor row needs the junta's state read just above.
  const salidas = filasDeSalidas(await leerFuentesDeSalidas(ctx, lista), REGISTRO_DE_SALIDAS);
  return { lista: lista ?? [], carpeta, ...(indisponible ? { indisponible } : {}), confirmar: null, condiciones: condiciones.leer(ctx.agentes.dirAsesor), salidas };
}
