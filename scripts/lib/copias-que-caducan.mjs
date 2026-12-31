// How long data the person deleted stays readable in copies finco keeps, and the pruning that makes that true.
// Restore points keep 30 (RETENCION_RESTAURACION); the .zip copies saved before each import keep the same number.
import { lstatSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { RETENCION_RESTAURACION } from "./restauracion-disco.mjs";

const RE_COPIA = /^finco-antes-.+\.zip$/;

/** The sentence the delete confirmation and «Tu registro» show; the number comes from the retention itself. Household copies are said apart: they never expire. */
export const avisoDeCopias = () =>
  `Lo que borres sigue legible en los puntos de restauración y en las copias .zip de antes de importar, que están en claro: finco conserva las ${RETENCION_RESTAURACION} más recientes de cada tipo y borra las más viejas cuando hace una nueva. Las copias del hogar que deja una importación no caducan: se quedan, legibles, hasta que tú las borres con su botón (el .zip no es esa copia).`;

/**
 * Removes the oldest pre-import .zip copies in `carpeta` beyond `retener`, counting `conservar` (the copy the running import just
 * made, which is never removed). Only regular files with finco's own name are touched: a link or a stranger's file stays.
 */
export function podarAntesDeImportar({ carpeta, conservar = null, retener = RETENCION_RESTAURACION }) {
  const copias = [];
  for (const nombre of readdirSync(carpeta)) {
    if (!RE_COPIA.test(nombre)) continue;
    const ruta = join(carpeta, nombre);
    const e = lstatSync(ruta);
    if (!e.isFile() || ruta === conservar) continue;
    copias.push({ ruta, nombre, mtime: e.mtimeMs });
  }
  copias.sort((a, b) => b.mtime - a.mtime || b.nombre.localeCompare(a.nombre));
  const sobran = copias.slice(Math.max(0, retener - (conservar ? 1 : 0)));
  for (const c of sobran) rmSync(c.ruta);
  return sobran.length;
}
