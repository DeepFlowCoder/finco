// `datos importar` of the window harness for the two answers of a recovery that stays pending: the REAL importer on the
// synthetic tree, with the same test hooks the importer's own tests use to stop it after the pointer changed (`activo`) or when
// the pointer cannot be told (`indeterminado`). Prints what scripts/datos.mjs prints for a failed import.
// uso: node importar-a-medias.mjs <activo|indeterminado> <árbol sintético> <origen> <sello>
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { basename, dirname, join } from "node:path";

const [caso, arbol, origen, sello] = process.argv.slice(2);

// It stops the real importer and writes a pointer file, so it acts only on the synthetic tree preparar-datos.mjs made (the marker
// beside `arbol`, under the system temp folder), on one of its two cases, and on a source that lives in that same state folder.
function rechazar(motivo) { console.error(`importar-a-medias: ${motivo}`); process.exit(2); }
if (!["activo", "indeterminado"].includes(caso)) rechazar("caso desconocido");
let real, estado, fuente;
try { real = realpathSync(arbol); estado = dirname(real); fuente = realpathSync(origen); } catch { rechazar("el árbol o el origen no existen"); }
if (basename(real) !== "arbol" || !existsSync(join(estado, ".finco-arnes-propio")) || !estado.startsWith(`${realpathSync(tmpdir())}/`)) rechazar("no es un árbol sintético de este arnés");
if (!fuente.startsWith(`${estado}/`)) rechazar("el origen no es del estado de este arnés");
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
