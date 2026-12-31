// `datos importar` of the window harness for the two answers of a recovery that stays pending: the REAL importer on the
// synthetic tree, with the same test hooks the importer's own tests use to stop it after the pointer changed (`activo`) or when
// the pointer cannot be told (`indeterminado`). Prints what scripts/datos.mjs prints for a failed import.
// uso: node importar-a-medias.mjs <activo|indeterminado> <árbol sintético> <origen> <sello>
import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join } from "node:path";

const [caso, arbol, origen, sello] = process.argv.slice(2);
const { importarDatos } = await import(pathToFileURL(join(arbol, "scripts/lib/datos-importar.mjs")).href);
const ganchos = caso === "activo"
  ? { alCambiar: (paso) => { if (paso === "puntero") throw new Error("falla simulada"); } }
  : { renombrar: (_de, hacia) => { writeFileSync(hacia, "11111111-1111-4111-8111-111111111111\n"); throw new Error("falla simulada"); } };
try {
  console.log(JSON.stringify(await importarDatos({ origen, raiz: arbol, sello, ganchos })));
} catch (e) {
  const propio = /^(datos|zip|carpeta|hogar|contador)-[a-z-]+$/.test(e.codigo ?? "");
  console.log(JSON.stringify({ ok: false, codigo: propio ? e.codigo : "datos-fallo", texto: propio ? e.message : "No se pudo completar. No se cambió nada." }));
  process.exitCode = 1;
}
