#!/usr/bin/env node
// custodia-ingreso — carril de entrada de estados de cuenta (SPEC-finanzas§custodia-carril).
//
// INGRESO MANUAL: El titular baja el PDF/CSV del banco y lo deposita; este script
// VERIFICA y REGISTRA. NUNCA descarga ni accede a portales bancarios, y por
// default NO mueve ni borra el archivo fuente (verificar+registrar es la parte
// mecanizable; mover desde Downloads / limpiar staging es acto manual del titular).
//
// Uso:
//   node scripts/custodia-ingreso.mjs --file <ruta> --institucion <nombre> \
//        --periodo <YYYY-MM> [--registro <ruta>]
//
// Salida LEAK-SAFE: metadatos (institución, periodo, formato, prefijo de hash,
// archivo) y CATEGORÍAS de motivo de rechazo. NUNCA el contenido, ni un monto, ni
// un número de cuenta. Exit 1 ante cualquier rechazo (fail-closed, FC decisión 6).

import { readFileSync, existsSync, appendFileSync, writeFileSync } from "node:fs";
import { verificarIngreso, formatRegistroLine, parseRegistro, REGISTRO_HEADER } from "./lib/custodia.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { escribirEnHogar, rutaHogar } from "./lib/hogar-unidad.mjs";

// LISTA BLANCA de banderas. Este parser ya rechazaba lo desconocido; la lista lo dice en
// voz alta y deja que el rechazo NOMBRE las válidas, igual que el resto de los CLI.
const BANDERAS = new Set(["file", "institucion", "periodo", "registro"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file") out.file = argv[++i];
    else if (a === "--institucion") out.institucion = argv[++i];
    else if (a === "--periodo") out.periodo = argv[++i];
    else if (a === "--registro") out.registro = argv[++i];
    else if (a.startsWith("--")) { console.error(`custodia-ingreso: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    else { console.error(`custodia-ingreso: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file) {
  console.error("custodia-ingreso: uso: --file <ruta> --institucion <nombre> --periodo <YYYY-MM> [--registro <ruta>]");
  process.exit(2);
}
if (!existsSync(args.file)) {
  console.error(`custodia-ingreso: archivo no existe: ${args.file}`);
  process.exit(2);
}

const registroPath = args.registro || rutaHogar("data/registro_ingreso.md");
const contenido = readFileSync(args.file);

// Read, judge and append happen under the registry's write lock: a write whose path was resolved before the household
// moved is refused instead of landing in the old folders, and two runs never judge against the same previous state.
let salida;
try {
  salida = escribirEnHogar([registroPath], "custodia.ingreso", () => {
    const registroPrevio = existsSync(registroPath) ? parseRegistro(readFileSync(registroPath, "utf8")) : [];
    const v = verificarIngreso({
      filename: args.file,
      contenido,
      institucion: args.institucion,
      periodo: args.periodo,
      registro: registroPrevio,
    });
    if (!v.ok) return { v };
    // VERDE: registrar SÓLO metadatos, append-only. La fecha se estampa acá.
    const fecha = new Date().toISOString();
    if (!existsSync(registroPath)) writeFileSync(registroPath, REGISTRO_HEADER);
    appendFileSync(registroPath, `${formatRegistroLine(v.record, fecha)}\n`);
    return { v };
  });
} catch (e) {
  console.error(`custodia-ingreso: NO REGISTRADO — [${e.codigo ?? e.message}] el hogar se movió o está en uso: repite el comando.`);
  process.exit(1);
}
const { v } = salida;
if (!v.ok) {
  console.error(`custodia-ingreso: RECHAZADO — [${v.motivos.join(",")}] (${v.motivos.length})`);
  console.error("  (salida leak-safe: categorías de motivo, nunca el contenido ni un valor)");
  process.exit(1);
}

console.log(
  `custodia-ingreso: REGISTRADO — institucion=${v.record.institucion} periodo=${v.record.periodo} ` +
    `formato=${v.record.formato} sha256=${v.sha.slice(0, 8)}… archivo=${v.record.archivo}`,
);
console.log("  (metadatos solamente; cero montos, cero números de cuenta)");
process.exit(0);
