#!/usr/bin/env node
// La raíz la fija este archivo, no una bandera ni el directorio del operador.
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { aLaApp, crearCarpeta, juzgarCarpeta, mudarDatos } from "./lib/carpeta-de-uso.mjs";

const args = parseArgsCLI("carpeta-de-uso", process.argv.slice(2), new Set(), new Set(["paquete"]));
const [sub, destino, ...extra] = args._;
const requiere = { comprobar: 0, crear: 1, mudar: 1, "a-la-app": 1 };
if (extra.length || !(sub in requiere) || (requiere[sub] === 1) !== (destino !== undefined) || (args.paquete !== undefined && sub !== "a-la-app")) {
  console.error("uso: sh ops/carpeta-de-uso.sh comprobar | crear <carpeta> | mudar <carpeta> | a-la-app <carpeta-de-uso> [--paquete <finco.app>]");
  process.exit(2);
}
const raiz = fileURLToPath(new URL("../", import.meta.url));
try {
  if (sub === "comprobar") {
    const j = juzgarCarpeta(raiz);
    if (j.ok) console.log(`OK: ${j.texto}.`);
    else console.error(`Esta carpeta no está en una versión instalada: ${j.texto}.`);
    process.exitCode = j.ok ? 0 : 1;
  } else if (sub === "crear") {
    const r = crearCarpeta(raiz, destino);
    console.log(`Carpeta de uso lista en ${r.destino}, fija en ${r.version ?? "el código registrado"}.`);
  } else if (sub === "a-la-app") {
    const destinoApp = process.env.FINCO_CARPETA || join(homedir(), "finco");
    if (!isAbsolute(destinoApp)) throw Object.assign(new Error("FINCO_CARPETA debe ser una ruta absoluta."), { codigo: "carpeta-destino-relativo" });
    const r = aLaApp(destino, { destino: destinoApp, paquete: args.paquete ?? "/Applications/finco.app" });
    console.log(`A la app (copiado, el origen sigue intacto): ${r.carpetas.join(", ")} en ${r.destino}.`);
    console.log(`Coincide en cantidad y tamaño: ${r.archivos} archivos, ${r.bytes} bytes. No se abrió ningún contenido.`);
    if (r.sinMudar.length) console.log(`No viajó: ${r.sinMudar.join(", ")}. Se queda en la carpeta de uso, que no se borra hasta que eso tenga otra copia verificada.`);
    console.log(r.registro === "igual" ? `El registro de versión ya decía ${r.version}.` : `El registro de versión pasó de ${r.antes ?? "un código sin etiqueta"} a ${r.version}, la del finco.app.`);
  } else {
    const r = mudarDatos(raiz, destino);
    console.log(`Mudado (copiado, el origen sigue intacto): ${r.carpetas.join(", ") || "nada"}.`);
    console.log(`Coincide en cantidad y tamaño: ${r.archivos} archivos, ${r.bytes} bytes. No se abrió ningún contenido.`);
  }
} catch (e) {
  console.error(`carpeta-de-uso: [${/^carpeta-[a-z-]+$/.test(e.codigo ?? "") ? e.codigo : "carpeta-fallo"}] ${e.codigo ? e.message : "operación no completada."}`);
  process.exitCode = 1;
}
