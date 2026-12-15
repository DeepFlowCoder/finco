#!/usr/bin/env node
// caja-chica — declara/consulta la exención deliberada de tracking (SPEC-finanzas§caja-chica).
//
// El MONTO real vive en un store gitignored bajo `data/` — nunca trackeado. El
// surfacing muestra la exención como ESTADO ("exento por decisión explícita"), no
// como ausencia. Fail-open SÓLO a presupuesto/tracking, NUNCA a privacidad.
//
// Uso:
//   node scripts/caja-chica.mjs set --monto <MXN> [--nota <n>] [--store <ruta>]
//   node scripts/caja-chica.mjs estado [--store <ruta>]
//   (sin subcomando = estado)
//
// LEAK-SAFE: los errores son categorías; el monto solo va a TU terminal y al store
// gitignored, nunca a canon/recibo/test.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseMontoMXN, declararCajaChica, estadoCajaChica } from "./lib/caja-chica.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { conEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const storeDefault = () => rutaHogar("data/caja-chica.json");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["monto", "nota", "store"]);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`caja-chica: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else out._.push(a);
  }
  return out;
}

function centavosAMXN(c) {
  return `$${(c / 100).toFixed(2)}`;
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || "estado";
const store = args.store || storeDefault();

if (cmd === "set") {
  const monto_centavos = parseMontoMXN(args.monto);
  if (monto_centavos == null) {
    console.error("caja-chica: RECHAZADO — [monto-ausente-o-no-parseable] (usa --monto <MXN>, p.ej. 1500.00)");
    process.exit(1);
  }
  let config;
  try {
    config = declararCajaChica({ monto_centavos, nota: args.nota }, new Date().toISOString());
  } catch (e) {
    console.error(`caja-chica: RECHAZADO — ${e.message}`);
    process.exit(1);
  }
  conEscritura([store], { acto: "caja-chica" }, () => {
    const dir = dirname(store);
    if (dir && !existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(store, `${JSON.stringify(config, null, 2)}\n`);
  });
  console.log(`caja-chica: DECLARADA — exención EXPLÍCITA de ${centavosAMXN(monto_centavos)}/mes (sin tracking ni presupuesto).`);
  console.log("  (fail-open por diseño SÓLO a presupuesto/tracking — NUNCA a privacidad; no es bypass del gate §1)");
  process.exit(0);
}

if (cmd === "estado") {
  const config = existsSync(store) ? JSON.parse(readFileSync(store, "utf8")) : null;
  const e = estadoCajaChica(config);
  if (!e.declarada) {
    console.log("caja-chica: NO DECLARADA — no hay exención de caja chica registrada.");
    process.exit(0);
  }
  console.log(`caja-chica: EXENTA por decisión explícita — ${centavosAMXN(e.monto_centavos)}/${e.periodicidad} (declarada ${e.declarado_en ?? "—"}).`);
  console.log("  (es un ESTADO deliberado, no una ausencia; el gate §1 sigue aplicando a todo lo trackeado)");
  process.exit(0);
}

console.error(`caja-chica: subcomando no reconocido: ${cmd} (usa: set | estado)`);
process.exit(2);
