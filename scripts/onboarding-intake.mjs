#!/usr/bin/env node
// onboarding-intake — corre el intake guiado sobre un transcript y registra la sesión
// (SPEC-onboarding§intake/§captura/§sesion). Fase 1: transcript en TEXTO (formato estructurado).
//
// El intake corre BAJO `conRedEnvenenada` (guardia de runtime, SPEC-privacy-onboarding§1a): si
// tocara la red, se aborta. Store de sesiones = JSONL append-only gitignored (on-device). Reporte
// LEAK-SAFE: slot-ids + conteos + faltantes/desconocidos, NUNCA los valores (que van al store).
//
// Uso:
//   node scripts/onboarding-intake.mjs --transcript <ruta> [--store <ruta>] [--participante <id>]

import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { intake } from "./lib/onboarding-intake.mjs";
import { crearSesion, esDuplicada } from "./lib/onboarding-sesion.mjs";
import { conRedEnvenenada } from "./lib/onboarding-privacy.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { conEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const GUIA = join(HERE, "..", "onboarding", "guia.json");
const storeDefault = () => rutaHogar("data/onboarding/sesiones.jsonl");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["participante", "store", "transcript"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`onboarding-intake: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`onboarding-intake: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

function leerSesiones(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
}

const args = parseArgs(process.argv.slice(2));
if (!args.transcript) { console.error("onboarding-intake: uso: --transcript <ruta> [--store <ruta>] [--participante <id>]"); process.exit(2); }
if (!existsSync(args.transcript)) { console.error(`onboarding-intake: transcript no existe: ${args.transcript}`); process.exit(2); }

const guia = JSON.parse(readFileSync(GUIA, "utf8"));
const texto = readFileSync(args.transcript, "utf8");

// Guardia de runtime: el intake NO debe tocar la red.
let res;
const { tocoRed } = conRedEnvenenada(() => { res = intake(texto, guia); });
if (tocoRed) {
  console.error("onboarding-intake: ABORTADO — el intake intentó tocar la red (RED-PROHIBIDA)");
  process.exit(1);
}

if (!res.ok) {
  const inval = (res.invalidos || []).map((x) => `${x.slot}:${x.motivo}`);
  console.error(
    `onboarding-intake: RECHAZADO — faltantes=[${res.faltantes.join(",")}] desconocidos=[${res.desconocidos.join(",")}]` +
      ` deprecados=[${(res.deprecados || []).join(",")}] repetidos=[${(res.repetidos || []).join(",")}] invalidos=[${inval.join(",")}]`,
  );
  console.error("  (salida leak-safe: slot-ids + motivo, nunca el valor; completa lo faltante por el carril de mantenimiento)");
  process.exit(1);
}

const store = args.store || storeDefault();
const sesiones = leerSesiones(store);
if (esDuplicada(res.hash, sesiones)) {
  console.log(`onboarding-intake: sesión ya registrada (idempotente por hash del transcript) — nada que agregar`);
  process.exit(0);
}

const sesion = crearSesion(res.hash, res.respuestas, new Date().toISOString(), args.participante ?? null);
conEscritura([store], { acto: "onboarding-intake" }, () => {
  const dir = dirname(store);
  if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
  appendFileSync(store, `${JSON.stringify(sesion)}\n`);
});

console.log(`onboarding-intake: REGISTRADA — sesión ${sesion.sesion_id.slice(0, 30)}… — ${Object.keys(res.respuestas).length} slots capturados (sesión #${sesiones.length + 1}, append-only)`);
console.log("  (leak-safe: conteos + slot-ids; los valores viven en el store gitignored on-device)");
process.exit(0);
