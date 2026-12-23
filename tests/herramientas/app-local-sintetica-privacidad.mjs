// The synthetic states of «Lo que sale de esta Mac» and «Ocultar montos», apart from app-local-sintetica.mjs so it stays under the line ceiling.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { RUTAS } from "../../scripts/lib/app-local/contrato.mjs";
import { HOY } from "../fixtures/tablero-hogar/sembrar.mjs";
import { entornoConLaunchctlDeUtileria } from "./launchctl-de-utileria.mjs";
import { redDeUtileria, serveDeUtileria } from "./red-de-utileria.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// `ctx` is the synthetic household's window. Both doors and the programs that read them are stand-ins, and `rutas.ocultarMontos` is a
// path inside that household's throwaway folder, so the top bar draws the real control and nothing of this Mac is asked.
export async function escribirPrivacidad({ escribir, pedir, ctx }) {
  const entorno = entornoConLaunchctlDeUtileria(ctx.raiz);
  const conPuertas = (abiertas = false) => ({ ...ctx, rutas: { ...ctx.rutas, ocultarMontos: join(ctx.raiz, "data", "ocultar-montos") },
    agentes: { home: entorno.HOME, carpeta: RAIZ, env: { PATH: entorno.PATH }, uid: 501, node: process.execPath, sitiosDeClaude: [], dirAsesor: join(ctx.raiz, "asesor") },
    aparatos: { correr: redDeUtileria(abiertas ? { escuchaHogar: "receptor", escuchaTablero: "receptor", serve: serveDeUtileria({ tablero: true, hogar: true }) } : {}), ahora: () => new Date(`${HOY}T18:00:00Z`) } });
  const ventana = conPuertas();
  escribir("registro-salidas-apagadas", await pedir(ventana, "GET", RUTAS.registro));
  escribir("registro-salidas-puerta", await pedir(conPuertas(true), "GET", RUTAS.registro));
  escribir("tablero-montos-visibles", await pedir(ventana, "GET", RUTAS.tablero));
  const oculto = await pedir(ventana, "POST", RUTAS.montos, { cuerpo: { ocultar: "1", volver: RUTAS.tablero } });
  if (oculto.codigo !== 303) throw new Error(`«Ocultar montos» answered ${oculto.codigo}`);
  try {
    escribir("tablero-montos-ocultos", await pedir(ventana, "GET", RUTAS.tablero));
    escribir("pagos-montos-ocultos", await pedir(ventana, "GET", RUTAS.pagos));
  } finally {
    // The pages after these photograph the same household with its amounts shown.
    await pedir(ventana, "POST", RUTAS.montos, { cuerpo: { ocultar: "0", volver: RUTAS.tablero } });
  }
}
