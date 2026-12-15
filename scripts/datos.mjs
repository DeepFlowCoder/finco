#!/usr/bin/env node
// «Tus datos»: lo que la ventana de finco corre cuando la persona elige «Exportar mis datos» o «Importar una
// carpeta o un .zip» (finco-ventana:exportar, finco-ventana:importar). No hay ruta HTTP: sólo la ventana lo llama.
// Dice UNA línea JSON por la salida estándar —{ok, …} o {ok:false, codigo, texto}— y nunca nombra un archivo del hogar.
// La raíz la fija este archivo (import.meta.url), no una bandera ni el directorio de quien llama.
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { carpetaSincronizada } from "./lib/datos-hogar.mjs";
import { exportarDatos } from "./lib/datos-exportar.mjs";
import { importarDatos, inspeccionarOrigen } from "./lib/datos-importar.mjs";

const BANDERAS = new Set([]);
const USO = "uso: node scripts/datos.mjs aviso-destino <zip> | exportar <zip> | inspeccionar <origen> | importar <origen>";
const args = parseArgsCLI("datos", process.argv.slice(2), new Set(), BANDERAS);
const [sub, ruta, ...extra] = args._;
if (extra.length || !["aviso-destino", "exportar", "inspeccionar", "importar"].includes(sub) || !ruta || !isAbsolute(ruta)) {
  console.error(USO);
  process.exit(2);
}
const raiz = fileURLToPath(new URL("../", import.meta.url));
const decir = (o) => console.log(JSON.stringify(o));
try {
  if (sub === "aviso-destino") decir({ ok: true, sincronizada: carpetaSincronizada(ruta) });
  else if (sub === "exportar") { const r = await exportarDatos({ raiz, destino: ruta }); decir({ ...r, destino: undefined }); }
  else if (sub === "inspeccionar") decir({ ok: true, resumen: inspeccionarOrigen({ origen: ruta, raiz }) });
  else decir(await importarDatos({ origen: ruta, raiz }));
} catch (e) {
  // Un código propio trae su frase en palabras; lo demás (errores del sistema) no sale: puede nombrar rutas.
  const propio = /^(datos|zip|carpeta)-[a-z-]+$/.test(e.codigo ?? "");
  decir({ ok: false, codigo: propio ? e.codigo : "datos-fallo", texto: propio ? e.message : "No se pudo completar. No se cambió nada." });
  process.exitCode = 1;
}
