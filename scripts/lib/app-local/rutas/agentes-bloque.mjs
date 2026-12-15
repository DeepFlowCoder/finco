import { agentes } from "../../acciones/agentes.mjs";

/**
 * The «Lo que corre solo» block of the registro state. `ctx.agentes` is the injected dependency set of the
 * action (`{}` = the real launchctl and home); a window opened without it draws no block, so the pages
 * of every other caller never read launchd.
 */
export function bloqueDeAgentes(ctx, confirmar = null) {
  if (!ctx.agentes) return undefined;
  const { agentes: lista, carpeta } = agentes.leer(ctx.agentes);
  return { lista, carpeta, confirmar };
}
