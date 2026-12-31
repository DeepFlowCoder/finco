// Helpers of the import-failure tests: invented households in temp folders, never real data.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { importarDatos } from "../../scripts/lib/datos-importar.mjs";
import { AHORA } from "./libro-casa.mjs";

export const hogaresDe = (raiz) => readdirSync(join(raiz, "hogares"));
export const prepDe = (raiz) => join(raiz, readdirSync(raiz).find((n) => n.startsWith(".finco-importar-")));
// A process that died while the import was failing leaves its generation as it was: the cleanup that would have removed it cannot run.
export const sinLimpiarGeneraciones = async (hacer) => {
  const reales = { rm: fs.rmSync, chmod: fs.chmodSync };
  let activo = false;
  const bloquea = (f) => (ruta, ...resto) => { if (activo && String(ruta).includes("/hogares/")) throw new Error("sin permiso"); return f(ruta, ...resto); };
  fs.rmSync = bloquea(reales.rm); fs.chmodSync = bloquea(reales.chmod);
  syncBuiltinESMExports();
  try { return await hacer(() => { activo = true; }); } finally { Object.assign(fs, { rmSync: reales.rm, chmodSync: reales.chmod }); syncBuiltinESMExports(); }
};
export const importar = (origen, raiz, vista, ganchos) => importarDatos({ origen: origen.dir, raiz, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then((x) => x, (x) => x);

