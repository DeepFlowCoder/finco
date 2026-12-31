#!/usr/bin/env node
// «Tus datos»: what the finco window runs when the person picks «Exportar mis datos», «Importar una carpeta o un
// .zip» or saves «Paquete para tu contador» (finco-ventana:exportar, finco-ventana:importar, finco-ventana:contador).
// There is no HTTP route: only the window calls it.
// It prints ONE JSON line on stdout —{ok, …} or {ok:false, codigo, texto}— and never names a file of the household.
// The root is fixed by this file (import.meta.url), not by a flag or the caller's directory.
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { carpetaSincronizada } from "./lib/datos-hogar.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { armarPaqueteContador } from "./lib/paquete-contador-disco.mjs";
import { borrarCopiaAnterior, copiasDelHogar, importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";

const BANDERAS = new Set([]);
const USO = "uso: node scripts/datos.mjs aviso-destino <zip> | exportar <zip> <servicio|-> | contador <zip> <servicio|-> <año> <persona> | inspeccionar <origen> | importar <origen> <sello> | copias | borrar-copia <id>";
const args = parseArgsCLI("datos", process.argv.slice(2), new Set(), BANDERAS);
const [sub, ruta, ...extra] = args._;
// `copias` lists the households an import left; `borrar-copia <id>` deletes that one, only when the person confirmed it.
const SIN_RUTA = new Set(["copias"]);
const ID_COPIA = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
// `importar` carries the sello that `inspeccionar` printed: it imports only what the person was shown. `exportar` carries
// the cloud service the person approved for the destination (`-` for none) and writes nothing if it now differs;
// `contador` carries the same, then the calendar year and the person whose package it is.
const EXTRA = { "aviso-destino": 0, exportar: 1, contador: 3, inspeccionar: 0, importar: 1 };
if (sub === "borrar-copia" ? args._.length !== 2 || !ID_COPIA.test(ruta) : SIN_RUTA.has(sub) ? args._.length !== 1 : !Object.hasOwn(EXTRA, sub) || extra.length !== EXTRA[sub] || !ruta || !isAbsolute(ruta) || (sub === "contador" && !/\.zip$/i.test(ruta))) {
  console.error(USO);
  process.exit(2);
}
const raiz = fileURLToPath(new URL("../", import.meta.url));
const decir = (o) => console.log(JSON.stringify(o));
try {
  if (sub === "copias") decir(copiasDelHogar({ raiz }));
  else if (sub === "borrar-copia") decir(borrarCopiaAnterior({ raiz, id: ruta }));
  else if (sub === "aviso-destino") decir({ ok: true, sincronizada: carpetaSincronizada(ruta) });
  else if (sub === "exportar") { const r = await exportarDatos({ raiz, destino: ruta, autorizada: extra[0] === "-" ? null : extra[0] }); decir({ ...r, destino: undefined }); }
  else if (sub === "contador") { const r = armarPaqueteContador({ raiz, destino: ruta, autorizada: extra[0] === "-" ? null : extra[0], anio: extra[1], persona: extra[2] }); decir({ ...r, destino: undefined }); }
  else if (sub === "inspeccionar") decir({ ok: true, resumen: inspeccionarOrigen({ origen: ruta, raiz }) });
  else decir(await importarDatos({ origen: ruta, raiz, sello: extra[0] }));
} catch (e) {
  // A code of our own brings its sentence; anything else (system errors) stays inside: it could name paths.
  const propio = /^(datos|zip|carpeta|hogar|contador)-[a-z-]+$/.test(e.codigo ?? "");
  decir({ ok: false, codigo: propio ? e.codigo : "datos-fallo", texto: propio ? e.message : "No se pudo completar. No se cambió nada." });
  process.exitCode = 1;
}
