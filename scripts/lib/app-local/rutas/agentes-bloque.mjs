import { agentes } from "../../acciones/agentes.mjs";
import { leerConfirmacion } from "../../asesor/condiciones-disco.mjs";

/**
 * The «Lo que corre solo» block of the registro state, without a confirmation (the route adds it). `ctx.agentes`
 * is the injected dependency set of the action (`{}` = the real launchctl and home): a window opened without it
 * draws no block, so the pages of every other caller never read launchd. Turning an agent on is the captain's
 * (`solo-mac`), so a person who picked another role on the Mac sees no block and launchd is never asked for them.
 */
export async function bloqueDeAgentes(ctx) {
  if (!ctx.agentes) return undefined;
  if (ctx.persona && ctx.persona.rol !== "capitan") return undefined;
  const { agentes: lista, carpeta } = await agentes.leer(ctx.agentes);
  // What the person confirmed about the account setting, read here so the screen only draws it (`ctx.agentes.dirAsesor` is a test seam).
  return { lista, carpeta, confirmar: null, condiciones: leerConfirmacion(ctx.agentes.dirAsesor) };
}
