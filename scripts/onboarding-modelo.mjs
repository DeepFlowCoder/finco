#!/usr/bin/env node
// onboarding-modelo — mapea la sesión vigente a entidades + reporte (SPEC-onboarding§modelo/§reporte).
//
// Lee la última sesión del store (SPEC-onboarding§sesion), la mapea a participante/meta/perfil
// y las persiste en `data/base_datos/ledger.sqlite` (gitignored). tarjeta/prestamo quedan como
// schema (detalle por §mantenimiento). Emite el REPORTE del modelo (leak-safe: conteos +
// estructura + inventario de campos sensibles, nunca valores).
//
// Uso:
//   node scripts/onboarding-modelo.mjs [--store <sesiones.jsonl>] [--db <ledger.sqlite>]

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { reporteModelo } from "./lib/onboarding-modelo.mjs";
import { estadoVigente } from "./lib/onboarding-sesion.mjs";
import { proyectarEntidades } from "./lib/onboarding-proyeccion.mjs";
import { openLedger, migrate, materializarConGuarda, contarEntidad, exigirEscrituraSegura } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { lineasDeVaciamiento, nombreDeVaciamiento } from "./lib/vaciamiento-modelo.mjs";
import { exigirDbStoreParejos, registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const GUIA = join(HERE, "..", "onboarding", "guia.json");
const storeDefault = () => rutaHogar("data/onboarding/sesiones.jsonl");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["db", "force", "store"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--force") out.force = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`onboarding-modelo: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`onboarding-modelo: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
// D3 (a)+(c) — materializar el modelo ES una escritura (recibo 0277): escribe el ledger desde el
// store, así que el par `--db`/`--store` viaja junto (apuntar `--store` a una copia sin `--db`
// materializa sobre el ledger REAL) y la invocación queda registrada. El registro va ANTES que el
// guard para que una negativa también deje su renglón con exit ≠ 0.
registrarInvocacionEscritura("onboarding-modelo");
exigirDbStoreParejos(args, { quien: "onboarding-modelo" });
const store = args.store || storeDefault();
if (!existsSync(store)) { console.error(`onboarding-modelo: no hay sesiones en ${store} — corre onboarding-intake primero`); process.exit(2); }

const sesiones = readFileSync(store, "utf8").split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
if (sesiones.length === 0) { console.error("onboarding-modelo: store vacío"); process.exit(2); }

// Estado vigente = última sesión por slot (append-only, revocadas excluidas) → proyección.
const vigente = estadoVigente(sesiones);
const guia = JSON.parse(readFileSync(GUIA, "utf8"));
const proy = proyectarEntidades(vigente, guia); // con cruce guia↔MAPEO fail-closed
const reporte = reporteModelo(proy);

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const db = openLedger(dbPath);
exigirEscrituraSegura(db, "onboarding-modelo"), migrate(db, MIGRATIONS);
const ultima = [...sesiones].filter((s) => !s.revocada).sort((a, b) => String(a.generado_en).localeCompare(String(b.generado_en))).at(-1);

// GUARDA de materialización (FC-029/A): antes de reconstruir, aborta si borraría datos en silencio.
const res = materializarConGuarda(db, proy, ultima ? ultima.sesion_id : "sin-sesion", { force: !!args.force });
if (!res.ok) {
  console.error(`onboarding-modelo: ABORTADO — [${res.motivo}] modelo_actual=${res.actual} proyeccion_nueva=${res.nuevo} deprecados=${proy.deprecados.length} no_mapeados=${proy.noMapeados.length}`);
  console.error(`  NO se tocó el modelo (la re-materialización habría perdido datos). Revisa el store; si es intencional, re-corre con --force.`);
  if (proy.noMapeados.length) console.error(`  ALARMA slots NO-MAPEADOS: [${proy.noMapeados.join(", ")}] (posible pérdida — un slot que la proyección no sabe mapear)`);
  if (res.vaciamientos?.length) for (const l of lineasDeVaciamiento(res.vaciamientos)) console.error(l);
  process.exit(1);
}
// Con --force el vaciado es INTENCIONAL, y aun así se DICE qué se vació: un borrado aceptado que
// no se nombra se lee igual que uno que no pasó (recibo 0260).
if (res.vaciamientos?.length) {
  console.log(`  ⚠ VACIADO por --force (${res.vaciamientos.length}): ${res.vaciamientos.map(nombreDeVaciamiento).join(", ")} — el store los sigue teniendo`);
}

// --- Reporte del modelo (leak-safe: conteos del estado vigente) ---
console.log(`onboarding-modelo: modelo MATERIALIZADO desde ${sesiones.length} sesión(es)${args.force ? " [--force]" : ""} (vigente = última por slot; sqlite = proyección reconstruible):`);
console.log(`  participantes=${reporte.participantes} · cuentas=${reporte.cuentas} · tarjetas=${reporte.tarjetas} · préstamos=${reporte.prestamos} · metas=${reporte.metas} · gastos_fijos=${reporte.gastos_fijos} · eventos=${reporte.eventos} · ingresos=${reporte.ingresos} · prestaciones=${reporte.prestaciones}`);
console.log(`  deprecados (esperado)=${proy.deprecados.length} · NO-MAPEADOS (alarma)=${proy.noMapeados.length} · inventario sensible: [${reporte.inventario_sensible.join(", ")}]`);
console.log(`  guarda: modelo_actual=${res.actual} → nuevo=${res.nuevo} (OK, no borra en silencio${res.nuevo >= res.actual ? "; operación aditiva" : ""})`);
if (res.alarma) console.log(`  ⚠ ALARMA: no_mapeados=${proy.noMapeados.length} [${proy.noMapeados.join(", ")}] — procedió por ser aditiva, pero revisa esos slots`);
// IDENTIDAD (recibo 2026-09-21): dos etiquetas que normalizan a la MISMA clave y declaran el
// MISMO campo con valores DISTINTOS son una colisión — la proyección NO las fusionó y acá se
// NOMBRAN para que el capitán las resuelva. Leak-safe: etiquetas y campos, jamás el valor.
if (proy.conflictos?.length) {
  console.log(`  ⚠ COLISIONES de identidad (no se fusionaron — decidir el valor es del capitán):`);
  for (const c of proy.conflictos) console.log(`    ${c.entidad}/${c.etiqueta}.${c.campo} ← [${c.etiquetas.join(", ")}]`);
}
console.log(`  persistido en sqlite (gitignored): participante=${contarEntidad(db, "participante")} tarjeta=${contarEntidad(db, "tarjeta")} cuenta=${contarEntidad(db, "cuenta")} meta=${contarEntidad(db, "meta")} gasto_fijo=${contarEntidad(db, "gasto_fijo")} evento=${contarEntidad(db, "evento")} ingreso=${contarEntidad(db, "ingreso")} prestacion=${contarEntidad(db, "prestacion")}`);
console.log("  (leak-safe: conteos; los valores viven en ledger.sqlite gitignored on-device; ids de fila NO estables, clave = etiqueta)");
process.exit(0);
