#!/usr/bin/env node
// Resuelve la bolsa de PDFs de UNA entidad para las dos superficies de verificación.
// stdout lleva únicamente rutas (una por línea) para que ops/dev/senalar-ocr.sh las consuma;
// los motivos humanos van por stderr. Sólo lectura: no abre los PDFs ni toca el ledger.

import { join } from "node:path";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { documentosDe, RAIZ_ESTADOS } from "./lib/verificar-receptor.mjs";

const BANDERAS = new Set(["etiqueta", "institucion", "raiz"]);
const args = parseArgsCLI("documentos-verificacion", process.argv.slice(2), new Set(), BANDERAS);
if (args._.length || !args.institucion) {
  console.error("documentos-verificacion: uso: --institucion <ruta> [--etiqueta <nombre>] [--raiz <ruta>]");
  process.exit(2);
}

const raiz = args.raiz || join(process.cwd(), RAIZ_ESTADOS);
const etiqueta = String(args.etiqueta ?? "").trim();
const r = documentosDe(raiz, args.institucion, etiqueta);
if (!r.ok) {
  const mensaje = r.motivo === "sin-carpeta"
    ? `no hay carpeta del banco '${args.institucion}'`
    : r.motivo === "sin-pdfs"
      ? "la carpeta del banco o tarjeta existe, pero no contiene PDFs"
      : r.motivo === "varias-candidatas"
        ? `hay ${r.carpetas?.length ?? "varias"} carpetas con PDFs y la etiqueta '${etiqueta}' no permite decidir`
        : r.motivo === "sin-coincidencia-tarjeta"
          ? `hay una subcarpeta con PDFs, pero no se llama '${etiqueta}'`
          : "la entidad no declara su institución";
  console.error(`documentos-verificacion: [${r.motivo}] ${mensaje}; no se eligió ninguna carpeta.`);
  process.exit(1);
}

for (const archivo of r.archivos) console.log(archivo.ruta);
