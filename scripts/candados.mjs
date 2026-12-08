#!/usr/bin/env node
// Inventario y limpieza de los candados de escritura (recibo 0404). Sólo lectura por
// default; `limpiar` muestra los huérfanos, pide confirmación y retira ÚNICAMENTE los
// que tienen dueño declarado con proceso muerto, re-verificando el pid justo antes de
// borrar. Un candado en curso o sin dueño legible jamás se toca. La salida no lleva
// rutas ni valores: acto, persona, dispositivo, pid y el prefijo de la clave (un hash).
import { readSync } from "node:fs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { inventarioDeCandados, retirarCandadoHuerfano } from "./lib/candado-escritura.mjs";

const BANDERAS = new Set([]);
const args = parseArgsCLI("candados", process.argv.slice(2), new Set(), BANDERAS);
const [sub = "listar", ...extra] = args._;
if (extra.length || !["listar", "limpiar"].includes(sub)) {
  console.error("uso: sh ops/candados.sh [listar|limpiar]");
  process.exit(2);
}

const ETIQUETA = { "en-curso": "en curso", huerfano: "huérfano", "sin-dueno": "sin dueño legible" };
function linea({ clave, dueno, estado }) {
  const quien = dueno?.autor?.quien ? `${dueno.autor.quien}:${dueno.autor.dispositivo ?? "?"}` : "sin datos";
  const acto = dueno?.autor?.acto ?? "sin datos";
  const pid = Number.isSafeInteger(dueno?.pid) ? dueno.pid : "?";
  return `${ETIQUETA[estado]}  acto=${acto}  quien=${quien}  pid=${pid}  clave=${clave.slice(0, 12)}…`;
}
function resumen(inventario) {
  const cuenta = (e) => inventario.filter((i) => i.estado === e).length;
  return `${inventario.length} candados: ${cuenta("en-curso")} en curso, ${cuenta("huerfano")} huérfanos, ${cuenta("sin-dueno")} sin dueño legible.`;
}
function confirmar(pregunta) {
  console.log(pregunta);
  const b = Buffer.alloc(1);
  const bytes = [];
  while (readSync(0, b, 0, 1, null) && b[0] !== 10) {
    if (bytes.length > 20) return false;
    bytes.push(b[0]);
  }
  return ["sí", "si"].includes(Buffer.from(bytes).toString("utf8").trim().toLowerCase());
}

try {
  const inventario = inventarioDeCandados();
  for (const fila of inventario) console.log(linea(fila));
  console.log(resumen(inventario));
  if (sub === "listar") process.exit(0);
  const huerfanos = inventario.filter((i) => i.estado === "huerfano");
  if (!huerfanos.length) {
    console.log("Sin candados huérfanos que retirar.");
    process.exit(0);
  }
  console.log("Sólo se retiran los huérfanos (dueño con proceso muerto); los que están en curso o sin dueño legible no se tocan.");
  if (!confirmar(`¿Retirar ${huerfanos.length} candado(s) huérfano(s)? Escribe sí:`)) {
    console.log("Cancelado; no se retiró ninguno.");
    process.exit(1);
  }
  let retirados = 0, omitidos = 0;
  for (const { clave } of huerfanos) {
    if (retirarCandadoHuerfano(clave).retirado) retirados++;
    else omitidos++;
  }
  console.log(`${retirados} retirado(s)${omitidos ? `, ${omitidos} omitido(s) al re-verificar` : ""}. ${resumen(inventarioDeCandados())}`);
} catch (e) {
  console.error(`candados: [${e.codigo ?? "candados-fallo"}] operación no completada.`);
  process.exitCode = 1;
}
