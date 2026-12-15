#!/usr/bin/env node
// retirar-estado — saca un estado ingerido del ledger nombrándolo por (institucion, periodo)
// y deja HUELLA append-only (SPEC-F2§C2, enmienda 2026-08-13: "el huérfano no es un PDF;
// la resolución es RETIRO, no reingesta").
//
// EXISTE PORQUE el `ingesta.mjs --retirar <prefijo-sha>` nombra el estado por su hash —
// correcto cuando un documento nuevo reemplaza a uno viejo, pero pide conocer el sha. El
// huérfano de §C2 (`activity-2026.csv`, 467 transacciones ligadas, ingerido DOS DÍAS antes de
// que §B6 pinneara "el oráculo verifica, JAMÁS se ingiere") no tiene documento en disco: su
// sha no coincide con ningún archivo. La forma de nombrarlo que le queda al titular es el mes.
// Esta puerta exige (institucion, periodo, motivo) — jamás un id numérico pelado — y firma la
// huella que el `--retirar` por sha no dejaba.
//
// DESTRUCTIVO e IRREVERSIBLE: el huérfano no tiene documento en disco, así que sus filas no se
// reconstruyen desde ninguna parte. Por eso DRY-RUN por default; --confirmar explícito ejecuta.
//
// Uso:
//   node scripts/retirar-estado.mjs --institucion <nombre> --periodo <YYYY-MM> --motivo "…" [--confirmar] [--db <ruta>]
//
// Salida LEAK-SAFE: institucion, periodo, sha (prefijo) y CONTEOS borrados (transacciones,
// categorizaciones). Cero montos, cero descripciones. Exit 1 = rechazado; exit 2 = uso.

import { citarShell } from "./lib/perfil-de-artefacto.mjs";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLedger, abrirLedgerLectura, migrate, retirarEstado, contarTransacciones, exigirEscrituraSegura } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Este parser ya rechazaba lo desconocido; la lista lo dice en
// voz alta y deja que el rechazo NOMBRE las válidas, igual que el resto de los CLI.
const BANDERAS = new Set(["confirmar", "db", "institucion", "motivo", "periodo"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--institucion") out.institucion = argv[++i];
    else if (a === "--periodo") out.periodo = argv[++i];
    else if (a === "--motivo") out.motivo = argv[++i];
    else if (a === "--db") out.db = argv[++i];
    else if (a === "--confirmar") out.confirmar = true;
    else if (a.startsWith("--")) { console.error(`retirar-estado: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    else { console.error(`retirar-estado: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

if (!args.institucion || !args.periodo || !args.motivo) {
  console.error('retirar-estado: uso: --institucion <nombre> --periodo <YYYY-MM> --motivo "…" [--confirmar] [--db <ruta>]');
  console.error("  --motivo es OBLIGATORIO: la huella no nace vacía.");
  process.exit(2);
}

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
// The writer holds the household locks from before it opens the ledger until the process ends, so the ledger cannot move
// under it; the dry run only reads and never creates a file.
if (args.confirmar) tomarHogarParaEscribir([dbPath], "retirar-estado", "retirar-estado");
// Never create a ledger here: a path resolved before the household moved would otherwise start an empty one in the old layout.
if (!existsSync(dbPath)) {
  console.error("retirar-estado: RECHAZADO — [sin-libro] no hay un libro en esa ruta. Cero cambios.");
  process.exit(1);
}
const db = args.confirmar ? openLedger(dbPath) : abrirLedgerLectura(dbPath);
if (args.confirmar) {
  // En el puente (volumen montado/sincronizado) ABORTA antes de tocar nada: sqlite no puede
  // crear su journal ahí y una escritura a medias dejaría la base corrupta.
  exigirEscrituraSegura(db, "retirar-estado");
  migrate(db, MIGRATIONS);
}

// Resuelve el estado por (institucion, periodo) para el DRY-RUN y para plantar temprano si no
// existe o es ambiguo — SIN borrar. El borrado real (y el candado) viven en retirarEstado.
const candidatos = db
  .prepare("SELECT id, origen_sha256, filas FROM estado_cuenta WHERE institucion = ? AND periodo = ?")
  .all(args.institucion, args.periodo);

if (candidatos.length === 0) {
  console.error(`retirar-estado: RECHAZADO — [no-encontrado] ningún estado con institucion=${args.institucion} periodo=${args.periodo}.`);
  process.exit(1);
}
if (candidatos.length > 1) {
  // Dos sha bajo el mismo mes: no se adivina cuál. Se planta y remite al retiro por sha.
  console.error(`retirar-estado: RECHAZADO — [ambiguo] ${candidatos.length} estados con ${args.institucion} ${args.periodo} (sha: ${candidatos.map((c) => c.origen_sha256.slice(0, 8)).join(", ")}).`);
  console.error("  Para desambiguar por documento: node scripts/ingesta.mjs --retirar <prefijo-sha> --confirmar");
  process.exit(1);
}

const e = candidatos[0];

if (!args.confirmar) {
  console.error(`retirar-estado: DRY-RUN — BORRARÍA el estado id=${e.id} (${args.institucion} ${args.periodo}) con ${e.filas} transacción(es), sha ${e.origen_sha256.slice(0, 8)}…`);
  console.error(`  RESPALDA PRIMERO:  cp ${citarShell(dbPath)} ${citarShell(join(dirname(dbPath), "ledger.bak.sqlite"))}`);
  console.error('  Re-corre con --confirmar para EJECUTAR (DESTRUCTIVO, e irrecuperable si el documento no está en disco).');
  process.exit(3);
}

let res;
try {
  res = retirarEstado(db, {
    institucion: args.institucion,
    periodo: args.periodo,
    motivo: args.motivo,
    retirado_en: new Date().toISOString(),
  });
} catch (err) {
  // Candado F1§C3 (heredado de borrarEstado): mes congelado ⇒ ni se borra ni se firma huella.
  if (err.codigo === "mes-congelado") {
    console.error(`retirar-estado: RECHAZADO — [mes-congelado] ${err.institucion} ${err.periodo} está congelado. Para abrirlo primero: node scripts/verificar.mjs descongelar --institucion ${err.institucion} --periodo ${err.periodo} --motivo "…". Cero cambios.`);
    process.exit(1);
  }
  throw err;
}

// no-encontrado/ambiguo ya se atajaron arriba; esto es defensa en profundidad ante una carrera.
if (!res.ok) {
  console.error(`retirar-estado: RECHAZADO — [${res.motivo}] ${args.institucion} ${args.periodo}. Cero cambios.`);
  process.exit(1);
}

console.log(`retirar-estado: RETIRADO (confirmado) — ${args.institucion} ${args.periodo}; sha ${res.origen_sha256.slice(0, 8)}…`);
console.log(`  borradas: ${res.transacciones} transacción(es), ${res.categorizaciones} categorización(es). Huella firmada en estado_retirado (motivo: ${args.motivo}).`);
console.log(`  quedan ${contarTransacciones(db)} transacción(es) en el ledger.`);
console.log("  (conteos + sha solamente; cero montos, cero contenido)");
process.exit(0);
