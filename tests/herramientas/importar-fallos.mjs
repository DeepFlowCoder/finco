// Helpers of the import-failure tests: invented households in temp folders, never real data.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { importarDatos } from "../../scripts/lib/datos-importar.mjs";
import { claveDeRecurso, recursoDelHogar } from "../../scripts/lib/candado-escritura.mjs";
import { AHORA } from "./libro-casa.mjs";

export const hogaresDe = (raiz) => readdirSync(join(raiz, "hogares"));
export const prepDe = (raiz) => join(raiz, readdirSync(raiz).find((n) => n.startsWith(".finco-importar-")));
export const importar = (origen, raiz, vista, ganchos) => importarDatos({ origen: origen.dir, raiz, ahora: AHORA, comprobarApp: () => {}, sello: vista.sello, ganchos }).then((x) => x, (x) => x);


/** Runs `f` with the first release of `raiz`'s household claim failing: other claims taken inside it are not the one that fails. */
export const conLiberacionFallida = async (raiz, f) => {
  const real = fs.renameSync, clave = claveDeRecurso(recursoDelHogar(raiz));
  let fallos = 0;
  fs.renameSync = (de, ...resto) => { if (fallos === 0 && String(de).includes(clave) && String(resto[0]).includes(".retirando-")) { fallos++; throw new Error("fallo simulado"); } return real(de, ...resto); };
  syncBuiltinESMExports();
  try { return await f(); } finally { fs.renameSync = real; syncBuiltinESMExports(); }
};
