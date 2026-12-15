import { agentes } from "../../acciones/agentes.mjs";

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
  return { lista, carpeta, confirmar: null };
}

/**
 * The pages that draw the block are rendered synchronously, and launchd answers asynchronously: the dispatcher reads the block
 * BEFORE it runs a route of Tu registro and hands it over as `ctx.agentesLeidos`, so a launchd that is slow holds only that
 * request and never the other screens. A route outside Tu registro never reads launchd; a page that draws the block without
 * having read it draws none.
 */
export const dibujaElBloque = (ruta) => ruta === "/registro" || ruta.startsWith("/registro/") || ruta === "/huecos" || ruta.startsWith("/huecos/");
