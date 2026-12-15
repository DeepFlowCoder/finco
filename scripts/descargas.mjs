#!/usr/bin/env node
// descargas — la vista de DESCARGAS: qué meses faltan bajar y cuándo se espera el próximo
// estado, por cuenta. SÓLO LECTURA: no mueve archivos, no ingiere, no escribe en el ledger.
//
// Uso:
//   node scripts/descargas.mjs [--db <ruta>] [--raiz <ruta>] [--hoy YYYY-MM-DD] [--gracia N]
//   node scripts/descargas.mjs pagina [--salida <ruta>] [--abrir] [--db …] [--hoy …] [--gracia N]
//
// QUÉ CONTESTA (las dos mitades que el capitán pidió, juntas):
//   · qué meses hay que descargar   ← `mapaDesdeDisco` (lib/cobertura-disco.mjs), el MISMO
//     armado que ya usan checklist, tablero y calculadora — no se reconstruye acá;
//   · cuándo se espera el próximo    ← `tarjeta.corte` + lib/tarjetas.mjs (el calendario).
// Y lo que ninguna mitad decía: qué está VENCIDO (corte pasado + margen de gracia, sin bajar).
//
// POR QUÉ NO ES UN TERCER MAPA. La cobertura entra por `mapaDesdeDisco` (el armado único) y el
// corte entra por `leerTarjetas`; el join y lo vencido son PUROS (`lib/descargas.mjs`). Este
// CLI sólo junta insumos ya derivados — igual que `cargar.mjs` junta disco + ledger para el
// mapa. Dos lecturas del mismo árbol dirían dos cosas; acá el árbol se lee una vez y el resto
// compone.
//
// LEAK-SAFE: la salida es (cuenta, mes, fecha, día de corte, conteo). Nunca un monto, nunca
// un número de cuenta, nunca una fila de un documento. La carpeta ya es la etiqueta.
//
// Exit: 0 ok · 2 uso/banderas/hoy inválido.

import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { abrirLedgerLectura, tablaExiste, leerTarjetas } from "./lib/ledger.mjs";
import { mapaDesdeDisco } from "./lib/cobertura-disco.mjs";
import { GRACIA_DIAS, cortesPorInstitucion, vistaDeDescargas } from "./lib/descargas.mjs";
import { textoDeSiguiente } from "./lib/cobertura.mjs";
import { renderPaginaDescargas } from "./lib/descargas-pagina.mjs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ_DEFAULT = join(HERE, "..");

// LISTA BLANCA de banderas (AGENTS.md: una bandera mal tecleada NO puede caer al default y
// salir con exit 0 mostrando otra cosa). `abrir` es una bandera SIN valor.
const BOOLEANAS = new Set(["abrir"]);
const BANDERAS = new Set(["db", "gracia", "hoy", "raiz", "salida", ...BOOLEANAS]);

const args = parseArgsCLI("descargas", process.argv.slice(2), BOOLEANAS, BANDERAS);
const SUBCOMANDOS = new Set(["pagina"]);
const cmd = args._[0] || "";
if (cmd && !SUBCOMANDOS.has(cmd)) {
  console.error(`descargas: subcomando desconocido '${cmd}' (pagina)`);
  process.exit(2);
}
const raiz = args.raiz || RAIZ_DEFAULT;
const HOY = args.hoy || hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) { console.error("descargas: --hoy debe ser YYYY-MM-DD"); process.exit(2); }

const gracia = args.gracia != null ? Number(args.gracia) : GRACIA_DIAS;
if (!Number.isInteger(gracia) || gracia < 0) {
  console.error(`descargas: --gracia debe ser un entero ≥ 0 (recibido '${args.gracia}')`);
  process.exit(2);
}

// ── Insumo 1: el mapa de cobertura (qué meses hay en disco y cuáles faltan) ──────────────
// `medirLegibilidad: false`: esta vista no rinde ilegibles, así que no se paga `pdftotext` por
// archivo. Un llamador que no mide no puede después decir "cero ilegibles" — acá no lo dice.
const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
const mapa = mapaDesdeDisco({ raiz, dbPath, hoy: HOY, medirLegibilidad: false });

// ── Insumo 2: los días de corte del modelo (tarjeta.corte) ────────────────────────────────
// El corte vive en la tabla `tarjeta` del modelo del hogar (SPEC-finanzas§calendario-pagos).
// Sin ledger o sin esa tabla NO hay corte que leer: las cuentas quedan "sin establecer" y la
// vista lo dice — no se predice una fecha sobre una adivinanza.
let ledgerLeido = false;
let tarjetas = [];
if (existsSync(dbPath)) {
  const db = abrirLedgerLectura(dbPath);
  if (tablaExiste(db, "tarjeta")) {
    tarjetas = leerTarjetas(db);
    ledgerLeido = true;
  }
}
const cortes = cortesPorInstitucion(tarjetas);

const vista = vistaDeDescargas({
  cuentas: mapa.cobertura ? mapa.cobertura.cuentas : [],
  cortes,
  hoy: HOY,
  graciaDias: gracia,
});

// ── La PÁGINA: la misma vista, para leerla del teléfono ───────────────────────────────────
// Sigue siendo SÓLO LECTURA: lo único que escribe es `output/` (gitignored), y lleva adentro
// lo mismo que la terminal ya imprime — cuenta, mes, fecha, día y conteos.
if (cmd === "pagina") {
  const html = renderPaginaDescargas(vista, {
    hasta: mapa.hasta,
    ledgerLeido,
    sinMapa: mapa.cobertura == null,
  });
  const salida = args.salida || rutaHogar(join("output", "descargas.html"), raiz);
  tomarHogarParaEscribir([salida], "descargas.pagina", "descargas");
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, html);
  const rel = relative(process.cwd(), salida);
  console.log(`descargas pagina: escrito ${rel.startsWith("..") ? resolve(salida) : rel} (local, sin red, gitignored)`);
  if (mapa.cobertura == null) console.log(`  ⚠ sin mapa de cobertura (${mapa.motivo}): la página lo dice y no dibuja cuentas.`);
  else if (!ledgerLeido) console.log("  ⚠ sin ledger: ningún día de corte se pudo leer — toda cuenta figura sin corte, y nada se marca vencido.");
  if (args.abrir) {
    const abridor = process.platform === "darwin" ? "open" : "xdg-open";
    try { execFileSync(abridor, [resolve(salida)], { stdio: "ignore" }); }
    catch { console.log(`  (no pude abrirla solo; ábrela a mano: ${salida})`); }
  }
  process.exit(0);
}

// ── Salida (terminal) ────────────────────────────────────────────────────────────────────
const g = vista.graciaDias;
console.log(`descargas — qué falta bajar y cuándo se espera el próximo (al ${HOY})`);
console.log(`  vencido = el corte pasó hace ≥ ${g} día${g === 1 ? "" : "s"} y el estado sigue sin bajar · corte sin establecer se dice, no se adivina`);
console.log("");

if (mapa.cobertura == null) {
  console.error(`  ⚠ sin mapa de cobertura: ${mapa.motivo} — no puedo decir qué meses faltan.`);
  process.exit(2);
}

if (!vista.filas.length) {
  console.log("  (no hay ninguna cuenta con documentos cuyo mes se pueda leer del nombre del archivo.)");
} else {
  for (const f of vista.filas) {
    const marca = f.nVencidos > 0 ? "⚠ VENCIDO" : (f.nFaltan > 0 ? "falta" : "al día");
    console.log(`  ${marca.padEnd(10)} ${f.cuenta}`);
    for (const v of f.vencidos) {
      console.log(`             VENCIDO: ${v.periodo} — cortó ${v.corte}, hace ${v.diasDesdeCorte} d, sigue sin bajar`);
    }
    const noVencidos = f.faltan.filter((p) => !f.vencidos.some((v) => v.periodo === p));
    if (noVencidos.length) console.log(`             falta bajar: ${noVencidos.join(" · ")}`);
    if (!f.nFaltan) console.log("             al día — nada por bajar");
    const corteTxt = f.corte != null ? `día ${f.corte}${f.desfase === 1 ? " del mes siguiente a la etiqueta" : ""}` : "no establecido";
    const proxTxt = f.proximo != null ? `${f.proximo} (${f.diasAProximo === 0 ? "hoy" : `en ${f.diasAProximo} d`})` : "— (sin día de corte)";
    console.log(`             corte ${corteTxt} · próximo ${proxTxt}`);
    // Lo que AÚN NO se exige: la misma frase que `cargar`, de la misma regla (lib/cobertura.mjs).
    if (f.siguiente) console.log(`             ${textoDeSiguiente(f.siguiente)}`);
    console.log("");
  }
}

const t = vista.total;
console.log(`  TOTAL: ${t.nFaltan} por bajar · ${t.nVencidos} VENCIDO${t.nVencidos === 1 ? "" : "s"} en ${t.nCuentasVencidas} cuenta${t.nCuentasVencidas === 1 ? "" : "s"}`);
if (t.nCuentasSinCorte > 0) {
  console.log(`         ${t.nCuentasSinCorte} cuenta(s) deben estados y no se pueden predecir (sin día de corte)`);
}
console.log("");
console.log("  Bajas un estado en el portal del banco; lo que sigue (archivarlo y cargarlo) lo manda:");
console.log("    sh ops/ordenar.sh    sh ops/cargar.sh");
console.log("  La cobertura entera (cargado / en disco / sin bajar):  sh ops/cargar.sh");
