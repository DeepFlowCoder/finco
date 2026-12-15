#!/usr/bin/env node
// V2. Sólo puntos locales; ninguna operación reemplaza datos vivos.
import { rutaHogar } from "./lib/hogar-unidad.mjs";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { crearPunto, listarPuntos, verificarPunto, MOTIVOS_RESTAURACION } from "./lib/restauracion-disco.mjs";

const BANDERAS = new Set(["raiz"]);
const args = parseArgsCLI("restauracion", process.argv.slice(2), new Set(), BANDERAS);
const [sub, valor, ...resto] = args._;
const raizDatos = args.raiz ?? rutaHogar("data", fileURLToPath(new URL("..", import.meta.url)));
if (resto.length || !["crear", "listar", "verificar"].includes(sub)
  || (sub === "crear" && valor && !MOTIVOS_RESTAURACION.includes(valor))
  || (sub === "listar" && valor) || (sub === "verificar" && !valor)
  || (process.argv.includes("--raiz") && !args.raiz)) {
  console.error("uso: restauracion crear [manual|instalar|diario] | listar | verificar <id> [--raiz <datos>]");
  process.exit(2);
}
try {
  if (sub === "crear") {
    const r = await crearPunto({ raizDatos, motivo: valor ?? "manual" });
    console.log(`restauracion: creado y verificado ${r.id}; archivos ${r.archivos}; podados ${r.podados}`);
  } else if (sub === "listar") {
    const puntos = listarPuntos({ raizDatos });
    if (!puntos.length) console.log("restauracion: sin puntos");
    for (const p of puntos) console.log(`${p.id} · ${p.ok ? "verificado" : "NO verificable"}`);
    if (puntos.some((p) => !p.ok)) process.exitCode = 1;
  } else {
    verificarPunto({ raizDatos, id: valor });
    console.log("restauracion: punto verificado");
  }
} catch (e) {
  // Ni el error de SQLite ni un nombre de archivo del hogar pasan a stdout/stderr.
  const codigo = /^(restauracion-[a-z-]+|escritura-en-curso|libro-fuera-del-arbol)$/.test(e.codigo ?? e.code ?? "") ? e.codigo ?? e.code : "restauracion-fallo";
  console.error(`restauracion: [${codigo}] no se completó la operación; los datos vivos siguen intactos.`);
  process.exitCode = 1;
}
