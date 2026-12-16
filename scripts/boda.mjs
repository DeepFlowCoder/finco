#!/usr/bin/env node
// boda — la tabla de gastos de la boda entra al modelo.
//
// La tabla vive en Google Sheets y baja como CSV a `data/boda/` (RAW-DATA, gitignored).
// Muchos pagos son en EFECTIVO → el ledger nunca los ve: esta tabla es la fuente de
// verdad de la boda. El ledger (`gasto.boda`, cuando exista) se cuenta APARTE, nunca
// sumado — mismo patrón anti-doble-conteo que `mecanica.*`.
//
// `RESTANTE` es una FOTO (cuánto falta hoy), no historia: `--cargar` reemplaza la tabla
// entera y la sella con `importado_en`. Re-exportá el CSV y volvé a cargar cuando pagues.
//
// Uso:
//   node scripts/boda.mjs --inspeccionar --file data/boda/boda.csv
//   node scripts/boda.mjs --cargar --file data/boda/boda.csv [--evento AAAA-MM-DD] [--dry-run] [--montos] [--db ruta]
//   node scripts/boda.mjs --estado [--montos] [--db ruta] [--reclasificaciones ruta]
//
// --estado dice además cuántos movimientos del ledger están marcados `gasto.boda` (lo que YA salió
// del banco, `sh ops/categorias.sh boda`) y AVISA si alguno es del día de la foto o posterior: ahí
// la foto puede estar contando como pendiente un pago ya hecho (lib/boda-ledger.mjs). Las dos
// cifras no se suman nunca.
//
// --inspeccionar y --estado son de SÓLO LECTURA y leak-safe por default (formas,
// conteos, fechas y reglas; ni un monto sin --montos). --cargar ESCRIBE sqlite:
// lo corre el titular, nunca el puente.
//
// Exit: 0 ok · 1 rechazo · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/csv-parse.mjs";
import { perfilarRegistros } from "./lib/boda-inspeccion.mjs";
import { prepararCarga } from "./lib/boda-carga.mjs";
import { openLedger, abrirLedgerLectura, migrate, exigirEscrituraSegura, tablaExiste } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { estadoDeLaFoto, lineasDeLaFoto } from "./lib/boda-ledger.mjs";
import { pagosDeBodaDesdeDisco } from "./lib/boda-ledger-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");
const dbDefault = () => rutaHogar("data/base_datos/ledger.sqlite");
// Fecha del evento: dato del titular (2026-08-10, chat). Se puede pisar con --evento.
const EVENTO_DEFAULT = "2026-08-22";

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["cargar", "db", "dry-run", "estado", "evento", "file", "inspeccionar", "montos", "reclasificaciones"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--inspeccionar") out.inspeccionar = true;
    else if (a === "--cargar") out.cargar = true;
    else if (a === "--estado") out.estado = true;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--montos") out.montos = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`boda: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
      out[a.slice(2)] = argv[++i];
    }
    else { console.error(`boda: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2 })}`;

// ---------------------------------------------------------------- inspeccionar
if (args.inspeccionar) {
  if (!args.file) { console.error("boda: --inspeccionar requiere --file <ruta.csv>"); process.exit(2); }
  if (!existsSync(args.file)) { console.error(`boda: archivo no existe: ${args.file}`); process.exit(2); }
  if (!/\.csv$/i.test(args.file)) {
    console.error("boda: sólo CSV. Desde Google Sheets: Archivo → Descargar → CSV.");
    process.exit(2);
  }
  const p = perfilarRegistros(parseCsv(readFileSync(args.file, "utf8")));
  console.log(`boda --inspeccionar: ${args.file}`);
  console.log(`  filas de datos: ${p.filas} · columnas: ${p.columnas}` +
    (p.desparejas ? ` · ⚠ ${p.desparejas} fila(s) con distinto nº de campos` : ""));
  console.log(`  ${"col".padStart(4)}  ${"encabezado".padEnd(28)} ${"fecha".padStart(6)} ${"numero".padStart(7)} ${"texto".padStart(6)} ${"vacio".padStart(6)}`);
  for (let c = 0; c < p.columnas; c++) {
    const enc = p.encabezados[c];
    const et = enc.seguro ? enc.etiqueta : "«oculto: parece dato»";
    const perf = p.columnasPerfil[c];
    console.log(`  ${String(c + 1).padStart(4)}  ${et.padEnd(28)} ${String(perf.fecha).padStart(6)} ${String(perf.numero).padStart(7)} ${String(perf.texto).padStart(6)} ${String(perf.vacio).padStart(6)}`);
  }
  console.log("  (formas y conteos; este comando no imprime un solo valor)");
  process.exit(0);
}

// --------------------------------------------------------------------- cargar
if (args.cargar) {
  if (!args.file) { console.error("boda: --cargar requiere --file <ruta.csv>"); process.exit(2); }
  if (!existsSync(args.file)) { console.error(`boda: archivo no existe: ${args.file}`); process.exit(2); }
  const evento = args.evento || EVENTO_DEFAULT;
  const hoy = hoyLocal();
  const p = prepararCarga(parseCsv(readFileSync(args.file, "utf8")), { fechaEvento: evento, hoy });
  if (!p.ok) {
    console.error(`boda: RECHAZADO — [${p.error}]`);
    // Implements: SPEC-ux-arreglos§B1 — las pistas diagnostican en vez de callar (leak-safe).
    for (const pista of p.pistas || []) console.error(`    · ${pista}`);
    process.exit(1);
  }

  console.log(`boda --cargar${args.dryRun ? " (dry-run: NO escribe)" : ""}: ${args.file}`);
  console.log(`  evento: ${evento}${args.evento ? "" : " (default declarado — písalo con --evento si no es)"}`);
  console.log(`  proveedores a cargar: ${p.resumen.total}`);
  console.log(`  fechas derivadas de OBSERVACIONES: ${Object.entries(p.resumen.porRegla).map(([r, n]) => `${n}× ${r}`).join(" · ")}`);
  if (p.resumen.sinParsear) {
    console.log(`  ⚠ ${p.resumen.sinParsear} observación(es) sin plazo legible → caen al DÍA DEL EVENTO, marcadas sin-parsear.`);
    console.log(`     Si quieres fecha real: escribe el plazo en el Sheet ("N días antes") y re-exporta.`);
  }
  if (p.resumen.vencidas) console.log(`  ⚠ ${p.resumen.vencidas} pago(s) con fecha estimada YA PASADA: atrasado, o pagado y el Sheet no se actualizó.`);
  for (const r of p.resumen.rechazadas) console.log(`  ✗ fila ${r.fila} rechazada: ${r.motivo}`);
  if (p.resumen.filasTotalExcluidas) {
    console.log(`  ✓ ${p.resumen.filasTotalExcluidas} fila(s) de TOTAL del Sheet EXCLUIDA(s) de la carga (cargarlas duplica la boda).`);
    if (p.resumen.cuadre) {
      console.log(p.resumen.cuadre.cuadra
        ? `    cuadre: la suma de las filas = tu total declarado (fila ${p.resumen.cuadre.fila}) ✓`
        : `    ⚠ NO CUADRA: la suma de las filas difiere ${p.resumen.cuadre.diferenciaPct}% de tu total declarado (fila ${p.resumen.cuadre.fila}). Revisa el Sheet.`);
    }
  }
  if (args.montos) console.log(`  TOTAL restante: ${pesos(p.resumen.totalCentavos)}`);

  if (args.dryRun) { console.log("  (dry-run: revisa y córrelo sin --dry-run para escribir)"); process.exit(0); }

  const dbPath = args.db || dbDefault();
  tomarHogarParaEscribir([dbPath], "boda.cargar", "boda");
  const db = openLedger(dbPath);
  exigirEscrituraSegura(dbPath, "boda"), migrate(db, MIGRATIONS);
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM boda_pago"); // FOTO: la carga reemplaza la anterior, siempre
    const ins = db.prepare("INSERT INTO boda_pago (proveedor, restante_centavos, observacion, fecha_estimada, regla_fecha, importado_en) VALUES (?,?,?,?,?,?)");
    for (const f of p.filas) ins.run(f.proveedor, f.restante_centavos, f.observacion, f.fecha_estimada, f.regla_fecha, hoy);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  console.log(`  ✓ foto cargada (${p.resumen.total} filas, importado_en=${hoy}). La anterior fue reemplazada.`);
  console.log("  ver: node scripts/boda.mjs --estado");
  process.exit(0);
}

// --------------------------------------------------------------------- estado
if (args.estado) {
  const dbPath = args.db || dbDefault();
  if (!existsSync(dbPath)) { console.error(`boda: no existe la base: ${dbPath}`); process.exit(2); }
  const db = abrirLedgerLectura(dbPath);
  if (!tablaExiste(db, "boda_pago")) { console.error("boda: la tabla boda_pago no existe aún — corre --cargar primero"); process.exit(1); }
  const todas = db.prepare("SELECT proveedor, restante_centavos, fecha_estimada, regla_fecha, importado_en FROM boda_pago ORDER BY fecha_estimada, proveedor").all();
  // Lo que YA salió del banco, contra la fecha de la foto. Va ANTES de las salidas tempranas: una
  // foto vacía o «todo pagado» es justo cuando más importa saber si el ledger la contradice.
  const led = pagosDeBodaDesdeDisco(db, { storePath: args.reclasificaciones });
  const foto = estadoDeLaFoto({ importadoEn: todas[0]?.importado_en ?? null, pagos: led.pagos });
  const lineasLedger = lineasDeLaFoto(foto, { motivo: led.ok ? null : led.motivo });
  if (led.ok && args.montos && foto.marcados) lineasLedger.push(`  ya salió del banco para la boda: ${pesos(foto.salido_centavos)} (NO se suma a lo que falta)`);
  if (led.contradichos) lineasLedger.push(`  ⚠ ${led.contradichos} override(s) a gasto.boda sobre un ABONO: no son pagos y no se cuentan`);
  const imprimirLedger = () => { for (const l of lineasLedger) console.log(`  ${l}`); };
  if (todas.length === 0) { console.log("boda --estado: la foto está vacía — corre --cargar"); imprimirLedger(); process.exit(0); }
  // RESTANTE 0 = ya pagado: sigue en la foto (es historia útil) pero NO compromete.
  // Separarlo acá mantiene a --estado y a compromisos diciendo lo mismo.
  const filas = todas.filter((f) => f.restante_centavos > 0);
  const pagados = todas.length - filas.length;

  const hoy = hoyLocal();
  console.log(`boda --estado — foto del ${todas[0].importado_en} (re-exporta el CSV y --cargar para actualizarla)`);
  imprimirLedger();
  if (pagados) console.log(`  ✓ ya pagados (restante 0): ${pagados} — no comprometen, no se listan`);
  if (filas.length === 0) { console.log("  nada pendiente: todo pagado según la foto"); process.exit(0); }
  const porFecha = new Map();
  for (const f of filas) {
    if (!porFecha.has(f.fecha_estimada)) porFecha.set(f.fecha_estimada, []);
    porFecha.get(f.fecha_estimada).push(f);
  }
  let total = 0;
  for (const [fecha, grupo] of porFecha) {
    const sub = grupo.reduce((s, g) => s + g.restante_centavos, 0);
    total += sub;
    const marca = fecha < hoy ? "  ⚠ VENCIDO" : "";
    const sinP = grupo.filter((g) => g.regla_fecha === "sin-parsear").length;
    console.log(`  ${fecha}  ${String(grupo.length).padStart(2)} pago(s)${args.montos ? `  ${pesos(sub)}` : ""}${sinP ? `  (${sinP} sin-parsear: fecha por default, no por dato)` : ""}${marca}`);
  }
  console.log(`  TOTAL restante: ${filas.length} pago(s)${args.montos ? ` · ${pesos(total)}` : " (montos con --montos)"}`);
  process.exit(0);
}

console.error("boda: uso:");
console.error("  node scripts/boda.mjs --inspeccionar --file <ruta.csv>");
console.error("  node scripts/boda.mjs --cargar --file <ruta.csv> [--evento AAAA-MM-DD] [--dry-run] [--montos]");
console.error("  node scripts/boda.mjs --estado [--montos] [--reclasificaciones <ruta>]");
process.exit(2);
