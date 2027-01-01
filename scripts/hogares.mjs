#!/usr/bin/env node
// hogares — what the Mac window asks about the other households of this Mac (instalador/hogares.sh runs it). Nobody types it.
//
//   node scripts/hogares.mjs destino <fila>      one JSON line: {ok:true, app, carpeta, nombre} or {ok:false, motivo}
//   node scripts/hogares.mjs actualizar vX[.Y]   one JSON line per other household: {nombre, ok, codigo}
//
// Exit 0 answered (the JSON says how it went), 2 usage.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { destinoDeFila } from "./lib/hogares-mac.mjs";
import { instalarEnLosDemas } from "./lib/hogares-version.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = parseArgsCLI("hogares", process.argv.slice(2), new Set(), new Set());
const [sub, valor, ...resto] = args._;
const linea = (o) => console.log(JSON.stringify(o));

if (sub === "destino" && /^[1-9]$/.test(valor ?? "") && !resto.length) {
  try { linea({ ok: true, ...destinoDeFila(Number(valor)) }); } catch (e) { linea({ ok: false, motivo: e?.motivo ?? "hogar-desconocido" }); }
} else if (sub === "actualizar" && /^v\d+\.\d+(\.\d+)?$/.test(valor ?? "") && !resto.length) {
  for (const r of instalarEnLosDemas({ raiz: RAIZ, version: valor })) linea(r);
} else {
  console.error("uso: node scripts/hogares.mjs destino <fila> | actualizar vX.Y");
  process.exit(2);
}
