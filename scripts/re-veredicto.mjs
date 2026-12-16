#!/usr/bin/env node
// re-veredicto — SPEC-F2§B10 (fork A1 live): re-etiqueta el veredicto de un mes YA ingerido, SIN
// re-ingerir. Cuando cambia la LÓGICA de veredicto (A1: gate exacto) pero el extract es idéntico al
// bendecido (§B1 verde), el mes pasa de `ok`↔`descuadre-explicable` actualizando SÓLO las columnas
// de veredicto de su aserción — cero movimientos tocados, cero saldos tocados.
//
// Uso:
//   node scripts/re-veredicto.mjs --file <ruta> --institucion <n> --periodo <YYYY-MM>
//        [--corte DD] [--perfil <id>] [--db <ruta>] [--dry-run] [--montos]
//
// Tres guardas conjuntivas (contrato firmado 2026-08-12):
//   (a) regresión §B1 VERDE (extract fresco == bendecido); si diverge o falta ⇒ RECHAZA (eso es
//       re-ingesta, no re-veredicto).  (b) mes NO congelado (el candado exige descongelar explícito).
//       (c) el veredicto recomputado no es `bloquea`.
//
// Exit: 0 = re-veredicto aplicado (o dry-run ok) · 1 = rechazado · 2 = uso · 3 = extractor ausente.

import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  extraerMovimientos, extraerTotales, verificarContraTotales, perfilesDisponibles,
} from "./lib/pdf-estado.mjs";
import { resolverPerfil } from "./lib/perfil-de-artefacto.mjs";
import { extraerPaginas } from "./lib/extraer-paginas.mjs";
import { construirExtracto, rutaEsperado } from "./lib/regresion-estados.mjs";
import { subChequeoComposicion } from "./lib/movimientos-composicion.mjs";
import { diagnosticoDelReporte, veredictoIngesta } from "./lib/veredicto-explicable.mjs";
import { evaluarRegresion, decidirReVeredicto } from "./lib/re-veredicto.mjs";
import { openLedger, migrate, mesCongelado, actualizarVeredictoAsercion, exigirEscrituraSegura } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const pesos = (c) => `$${(c / 100).toFixed(2)}`;

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["corte", "db", "dry-run", "file", "institucion", "montos", "perfil", "periodo", "raiz"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--montos") out.montos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`re-veredicto: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`re-veredicto: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file || !args.institucion || !args.periodo) {
  console.error("re-veredicto: uso: --file <ruta> --institucion <n> --periodo <YYYY-MM> [--corte DD] [--perfil <id>] [--dry-run]");
  process.exit(2);
}
if (!existsSync(args.file)) { console.error(`re-veredicto: archivo no existe: ${args.file}`); process.exit(2); }

// --- Extracción: el MISMO camino que ingesta y regresión (extraerPaginas + extraerMovimientos) ---
let paginas;
try {
  paginas = extraerPaginas(args.file, { ocr: false });
} catch (e) {
  const salida = e.codigo === "pdftotext-ausente" ? 3 : 1;
  console.error(`re-veredicto: ${salida === 3 ? "ABORTA" : "RECHAZADO"} — [${e.codigo || "extraccion"}] ${e.message}`);
  process.exit(salida);
}

// P1 — el perfil sale del ARTEFACTO por la ÚNICA resolución del sistema (lib/perfil-de-artefacto),
// como ingesta-pdf y regresion-estados. Antes acá vivía una TERCERA copia del `=== "amex"` exacto
// que caía en `generico` con "amex/Amex2". `--perfil` sigue como override: re-veredicto opera sobre
// UN --file puntual, así que el override explícito es legítimo.
let perfilId, perfil;
try {
  ({ perfilId, perfil } = resolverPerfil({ institucion: args.institucion, override: args.perfil }));
} catch (e) {
  console.error(`re-veredicto: RECHAZADO — [perfil-desconocido] '${e.perfilId}' (disponibles: ${perfilesDisponibles().join(", ")})`);
  process.exit(1);
}

const r = extraerMovimientos(paginas, { periodo: args.periodo, perfil, corte: args.corte != null ? Number(args.corte) : undefined });
if (!r.ok) {
  console.error(`re-veredicto: RECHAZADO — extracción con ${r.errores.length} error(es). Un extract que no sale limpio no se re-veredicta.`);
  process.exit(1);
}

// --- El veredicto recomputado (misma tubería que ingesta-pdf; A1 vive acá) ---
const totales = extraerTotales(paginas, perfil);
const ver = verificarContraTotales(r.filas, totales, perfil.tolerancia_centavos ?? 0);
const sub = subChequeoComposicion(r.filas, totales);
const diagnostico = diagnosticoDelReporte(ver, sub);
// La convención viaja igual que en ingesta-pdf (recibo 0121): misma tubería, misma ecuación.
const veredicto = veredictoIngesta({ totales, verif: ver, diagnostico, convencion: perfil.convencionSaldo, perfil: perfil.id });

// --- Guarda (a): regresión §B1 verde (extract fresco == bendecido) ---
const sha = createHash("sha256").update(readFileSync(args.file)).digest("hex");
const extractoFresco = construirExtracto({ institucion: args.institucion, periodo: args.periodo, formato: "pdf", origen_sha256: sha }, r.filas);
const raiz = args.raiz || join(HERE, "..");
const rutaBendecido = rutaEsperado(rutaHogar(join("data", "regresion"), raiz), args.institucion, args.periodo);
let bendecido = null;
if (existsSync(rutaBendecido)) { try { bendecido = JSON.parse(readFileSync(rutaBendecido, "utf8")); } catch { bendecido = null; } }
const regresion = evaluarRegresion(extractoFresco, bendecido);

// --- Guarda (b): candado ---
const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
tomarHogarParaEscribir([dbPath], "re-veredicto", "re-veredicto");
const db = openLedger(dbPath);
// La sonda de volumen va ANTES de migrate: migrate() escribe (aplica los ALTER pendientes), así que
// probar el volumen DESPUÉS era aplicar el ALTER sin la red que ese guard existe para tender
// (ledger.mjs:30-42). Mismo patrón que los otros 19 call sites: exigirEscrituraSegura(...), migrate(...).
exigirEscrituraSegura(db, "re-veredicto"), migrate(db, MIGRATIONS);
const congelado = mesCongelado(db, args.institucion, args.periodo);

// --- La decisión (candado → regresión → veredicto) ---
const decision = decidirReVeredicto({ congelado, regresion, veredicto });
const etiqueta = veredicto.veredicto === "descuadre-explicable"
  ? `descuadre-explicable (${veredicto.direccion}${args.montos ? ` · ${pesos(veredicto.residual_centavos)}` : ""})`
  : veredicto.veredicto;

console.log(`re-veredicto: ${args.institucion} ${args.periodo}`);
console.log(`  extracción: ${r.filas.length} movimientos · veredicto recomputado = ${etiqueta}`);
console.log(`  guarda regresión §B1: ${regresion.verde ? "VERDE" : `NO-VERDE [${regresion.motivo}]${regresion.cmp ? ` (filas esp=${regresion.cmp.filasEsperadas} obt=${regresion.cmp.filasObtenidas}, ${regresion.cmp.divergencias.length} ordinal(es) divergentes)` : ""}`}`);
console.log(`  guarda candado: ${congelado ? "CONGELADO" : "libre"}`);

if (decision.accion === "rechaza") {
  console.error(`re-veredicto: RECHAZADO — [${decision.motivo}] ${args.institucion} ${args.periodo}.`);
  if (decision.motivo === "mes-congelado") console.error("  el candado NO permite la transición explicable→OK: descongela EXPLÍCITO primero (verificar.mjs descongelar --motivo \"…\").");
  if (decision.motivo === "regresion-extract-cambio") console.error("  el extract CAMBIÓ vs lo bendecido ⇒ es RE-INGESTA (movimientos nuevos), no re-veredicto. Usa el camino de re-ingesta.");
  if (decision.motivo === "regresion-sin-bendecir") console.error("  no hay extract bendecido para este archivo (§B1): bendícelo primero (regresion-estados.mjs --bendecir).");
  console.error("  (leak-safe: institución, periodo, conteos, motivo; los montos con --montos)");
  process.exit(1);
}

if (args.dryRun) {
  console.log(`  DRY-RUN — APLICARÍA veredicto=${etiqueta} (no se escribió). Re-corre sin --dry-run para persistir.`);
  process.exit(0);
}

// --- Upsert de SÓLO las columnas de veredicto (jamás movimientos ni saldos) ---
// (la sonda de volumen ya corrió arriba, antes de migrate — no se repite acá)
const tip = veredicto.veredicto === "descuadre-explicable";
const changes = actualizarVeredictoAsercion(db, {
  institucion: args.institucion, periodo: args.periodo,
  veredicto_tipo: tip ? "descuadre-explicable" : null,
  veredicto_direccion: tip ? veredicto.direccion : null,
  residual_centavos: tip ? veredicto.residual_centavos : null,
});
if (changes === 0) {
  console.error(`re-veredicto: RECHAZADO — [sin-asercion] ${args.institucion} ${args.periodo} no está ingerido. re-veredicto re-etiqueta, no crea (ingiere primero).`);
  process.exit(1);
}
console.log(`re-veredicto: APLICADO — ${args.institucion} ${args.periodo} ahora ${etiqueta}. Movimientos y saldos intactos; sólo el veredicto se re-etiquetó.`);
process.exit(0);
