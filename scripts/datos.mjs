#!/usr/bin/env node
// «Tus datos»: what the finco window runs when the person picks «Exportar mis datos» or «Importar una carpeta o un
// .zip» (finco-ventana:exportar, finco-ventana:importar). There is no HTTP route: only the window calls it.
// It prints ONE JSON line on stdout —{ok, …} or {ok:false, codigo, texto}— and never names a file of the household.
// The root is fixed by this file (import.meta.url), not by a flag or the caller's directory.
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { carpetaSincronizada } from "./lib/datos-hogar.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";

const BANDERAS = new Set([]);
const USO = "uso: node scripts/datos.mjs aviso-destino <zip> | exportar <zip> <servicio|-> | inspeccionar <origen> | importar <origen> <sello>";
const args = parseArgsCLI("datos", process.argv.slice(2), new Set(), BANDERAS);
const [sub, ruta, ...extra] = args._;
// `importar` carries the sello that `inspeccionar` printed: it imports only what the person was shown. `exportar` carries
// the cloud service the person approved for the destination (`-` for none) and writes nothing if it now differs.
if (extra.length !== (sub === "importar" || sub === "exportar" ? 1 : 0) || !["aviso-destino", "exportar", "inspeccionar", "importar"].includes(sub) || !ruta || !isAbsolute(ruta)) {
  console.error(USO);
  process.exit(2);
}
const raiz = fileURLToPath(new URL("../", import.meta.url));
const decir = (o) => console.log(JSON.stringify(o));
try {
  if (sub === "aviso-destino") decir({ ok: true, sincronizada: carpetaSincronizada(ruta) });
  else if (sub === "exportar") { const r = await exportarDatos({ raiz, destino: ruta, autorizada: extra[0] === "-" ? null : extra[0] }); decir({ ...r, destino: undefined }); }
  else if (sub === "inspeccionar") decir({ ok: true, resumen: inspeccionarOrigen({ origen: ruta, raiz }) });
  else decir(await importarDatos({ origen: ruta, raiz, sello: extra[0] }));
} catch (e) {
  // A code of our own brings its sentence; anything else (system errors) stays inside: it could name paths.
  const propio = /^(datos|zip|carpeta|hogar)-[a-z-]+$/.test(e.codigo ?? "");
  decir({ ok: false, codigo: propio ? e.codigo : "datos-fallo", texto: propio ? e.message : "No se pudo completar. No se cambió nada." });
  process.exitCode = 1;
}
