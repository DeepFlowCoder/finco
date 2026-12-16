#!/usr/bin/env node
// ingesta — carga un estado de cuenta CSV al ledger normalizado (SPEC-finanzas§ingesta).
//
// Insume un archivo YA depositado por custodia (Fase 0.5); NO descarga. Normaliza
// (fail-closed) y carga a `data/base_datos/ledger.sqlite`. Reporta CONTEO de filas,
// nunca valores (SPEC-finanzas§ingesta: "sobre data real, count de filas, nunca
// valores"). Este CLI es el carril CSV; los PDF entran por `ingesta-pdf.mjs`, con
// perfiles, totales y cuadre propios.
//
// Uso:
//   node scripts/ingesta.mjs --file <ruta> --institucion <nombre> \
//        --periodo <YYYY-MM> [--db <ruta>]
//
// Salida LEAK-SAFE: metadatos + conteos + CATEGORÍAS de error (fila+motivo),
// nunca el contenido ni un monto. Exit 1 = rechazado; exit 3 = formato no soportado.
//
// SIN ASERCIONES DE SALDO (SPEC-F1§A2): el CSV de actividad NO declara los totales de
// cierre — es literalmente "LA verificación que el CSV nunca da". Por eso esta ingesta no
// crea `asercion_saldo`; el mecanismo vive en la ingesta PDF, que sí extrae el bloque de
// totales. Simular una aserción desde un CSV sería inventar la red, no tenerla.

import { citarShell } from "./lib/perfil-de-artefacto.mjs";
import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeEstadoCsv } from "./lib/ingesta.mjs";
import { adaptar, adaptadoresDisponibles } from "./lib/ingesta-adaptador.mjs";
import { openLedger, abrirLedgerLectura, migrate, insertEstado, insertTransacciones, contarTransacciones, estadoPorSha, borrarEstado, retirarEstado, exigirEscrituraSegura, mesCongelado, descongelarMes } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Este parser ya rechazaba lo desconocido; la lista lo dice en
// voz alta y deja que el rechazo NOMBRE las válidas, igual que el resto de los CLI.
const BANDERAS = new Set(["adaptador", "confirmar", "db", "descongelar", "file", "institucion", "motivo", "periodo", "reingerir", "retirar"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file") out.file = argv[++i];
    else if (a === "--institucion") out.institucion = argv[++i];
    else if (a === "--periodo") out.periodo = argv[++i];
    else if (a === "--db") out.db = argv[++i];
    else if (a === "--adaptador") out.adaptador = argv[++i];
    else if (a === "--reingerir") out.reingerir = true;
    else if (a === "--retirar") out.retirar = argv[++i];
    else if (a === "--confirmar") out.confirmar = true;
    else if (a === "--descongelar") out.descongelar = true;
    else if (a === "--motivo") out.motivo = argv[++i];
    else if (a.startsWith("--")) { console.error(`ingesta: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    else { console.error(`ingesta: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));

// SPEC-F1§C3: traduce el throw del candado (que vive en el ledger) a un rechazo claro, y —si
// se pidió --descongelar --motivo— abre el mes CON HUELLA antes de escribir. NO re-congela al
// terminar: re-congelar exige volver a correr `verificar congelar` sobre el pasado NUEVO.
function abrirSiCongelado(db, institucion, periodo, quien) {
  if (!mesCongelado(db, institucion, periodo)) return;
  if (args.descongelar) {
    if (!args.motivo) { console.error(`ingesta ${quien}: RECHAZADO — [motivo-obligatorio] --descongelar exige --motivo "…" (la huella no nace vacía).`); process.exit(2); }
    descongelarMes(db, { institucion, periodo, motivo: args.motivo, descongelado_en: hoyLocal() });
    console.error(`ingesta ${quien}: mes ${institucion} ${periodo} DESCONGELADO (${args.motivo}) — procede; NO se re-congela solo.`);
    return;
  }
  console.error(`ingesta ${quien}: RECHAZADO — [mes-congelado] ${institucion} ${periodo} está congelado. Para abrirlo: --descongelar --motivo "…". Cero cambios.`);
  process.exit(1);
}

// --retirar <prefijo-sha>: saca un estado del ledger SIN volver a insertarlo. No existía,
// y hacía falta para un caso concreto: un export viejo que un export nuevo reemplaza. Sin
// esto, la única forma de sacarlo era `--reingerir`, que borra y vuelve a meter EL MISMO
// archivo — inútil cuando lo que querés es que ya no esté.
//
// ES IRREVERSIBLE Y PUEDE SERLO DE VERDAD: si el archivo de origen ya no está en disco
// (pasa: `cargar --estado` los lista aparte), las transacciones borradas no se pueden
// reconstruir desde ninguna parte. Por eso: DRY-RUN por default, `--confirmar` explícito,
// y el aviso de respaldar ANTES, no después.
//
// ORDEN CORRECTO cuando hay reemplazo: ingerir el nuevo PRIMERO, verificar que quedó bien,
// y recién entonces retirar el viejo. Al revés deja una ventana en la que no tenés ni uno
// ni el otro, y si el nuevo falla te quedaste sin nada.
if (args.retirar) {
  if (args.confirmar) registrarInvocacionEscritura("ingesta --retirar");
  const dbPath0 = args.db || rutaHogar("data/base_datos/ledger.sqlite");
  // A dry run only reads: it neither creates the ledger nor migrates it. The confirmed run locks the household first.
  if (args.confirmar) tomarHogarParaEscribir([dbPath0], "ingesta.retirar", "ingesta");
  const db0 = args.confirmar ? openLedger(dbPath0) : abrirLedgerLectura(dbPath0);
  if (args.confirmar) exigirEscrituraSegura(db0, "ingesta --retirar");
  const pref = String(args.retirar).toLowerCase();
  const todos = db0.prepare("SELECT id, institucion, periodo, origen_sha256, filas FROM estado_cuenta").all();
  const hits = todos.filter((r) => r.origen_sha256.toLowerCase().startsWith(pref));
  if (hits.length === 0) {
    console.error(`ingesta: RECHAZADO — [sha-no-encontrado] ningún estado empieza con '${pref}'.`);
    console.error(`  hay ${todos.length} estado(s): ${todos.map((r) => r.origen_sha256.slice(0, 8)).join(", ")}`);
    process.exit(1);
  }
  if (hits.length > 1) {
    // Un prefijo ambiguo que borra "el primero" es una bomba. Se planta y pide más dígitos.
    console.error(`ingesta: RECHAZADO — [sha-ambiguo] '${pref}' coincide con ${hits.length} estados. Pasa más dígitos.`);
    process.exit(1);
  }
  const e = hits[0];
  if (!args.confirmar) {
    console.error(`ingesta: DRY-RUN --retirar — BORRARÍA el estado id=${e.id} (${e.institucion} ${e.periodo}) con ${e.filas} transacción(es), sha ${e.origen_sha256.slice(0, 8)}…`);
    console.error(`  RESPALDA PRIMERO:  cp ${citarShell(dbPath0)} ${citarShell(join(dirname(dbPath0), "ledger.bak.sqlite"))}`);
    console.error("  Re-corre con --confirmar para EJECUTAR (DESTRUCTIVO, y posiblemente irrecuperable).");
    process.exit(3);
  }
  abrirSiCongelado(db0, e.institucion, e.periodo, "--retirar");
  // Con huella en `estado_retirado`, como `retirar-estado`: el CFO no recarga lo que el capitán retiró.
  migrate(db0, MIGRATIONS);
  const r = retirarEstado(db0, { sha: e.origen_sha256, motivo: args.motivo || "retirado por huella (ingesta --retirar)", retirado_en: new Date().toISOString() });
  const n = r.transacciones;
  console.log(`ingesta: RETIRADO (confirmado) — estado id=${e.id} (${e.institucion} ${e.periodo}); ${n} transacción(es) borradas.`);
  console.log(`  quedan ${contarTransacciones(db0)} transacción(es) en el ledger.`);
  process.exit(0);
}

// La ingesta ordinaria escribe por definición. `--reingerir` conserva su simulación sin registro
// hasta que llega `--confirmar`, igual que `--retirar`.
if (!args.reingerir || args.confirmar) {
  registrarInvocacionEscritura(args.reingerir ? "ingesta --reingerir" : "ingesta");
}

if (!args.file || !args.institucion || !args.periodo) {
  console.error("ingesta: uso: --file <ruta> --institucion <nombre> --periodo <YYYY-MM> [--db <ruta>]");
  console.error("       o: --retirar <prefijo-sha> [--confirmar]   (saca un estado del ledger)");
  process.exit(2);
}
if (!existsSync(args.file)) {
  console.error(`ingesta: archivo no existe: ${args.file}`);
  process.exit(2);
}

const ext = (/\.([a-z0-9]+)$/i.exec(args.file)?.[1] || "").toLowerCase();
if (ext !== "csv") {
  console.error(`ingesta: formato '${ext || "?"}' no soportado por este carril CSV.`);
  if (ext === "pdf") console.error("  usa: node scripts/ingesta-pdf.mjs --file <ruta> --institucion <nombre> --periodo <YYYY-MM>");
  process.exit(3);
}

const buffer = readFileSync(args.file);
const texto = buffer.toString("utf8");
const lineasFisicas = texto.split(/\n/).length;

// Con --adaptador <id>: parser RFC-4180 real + mapeo por banco. Sin él: esquema canónico naïve.
let norm;
if (args.adaptador) {
  norm = adaptar(texto, args.adaptador);
} else {
  norm = normalizeEstadoCsv(texto);
  norm.meta = norm.meta || { registros: undefined };
}

if (!norm.ok) {
  const cats = norm.errores.map((e) => `${e.fila}:${e.motivo}`);
  const rec = norm.meta && norm.meta.reconciliado === false ? " [conteo-no-reconcilia → ABORTA]" : "";
  console.error(`ingesta: RECHAZADO — ${norm.errores.length} error(es): [${cats.join(", ")}]${rec}`);
  if (args.adaptador) {
    console.error(`  (adaptador=${args.adaptador}; disponibles: ${adaptadoresDisponibles().join(", ")})`);
  }
  console.error("  (salida leak-safe: fila + categoría de motivo, nunca el valor)");
  process.exit(1);
}

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const origenSha = createHash("sha256").update(buffer).digest("hex");
// The `--reingerir` dry run only reads; every other path writes and holds the household locks from before it opens the ledger.
const soloLee = args.reingerir && !args.confirmar && !args.descongelar;
if (!soloLee) tomarHogarParaEscribir([dbPath], "ingesta", "ingesta");
const db = soloLee ? abrirLedgerLectura(dbPath) : openLedger(dbPath);
if (!soloLee) { exigirEscrituraSegura(db, "ingesta"); migrate(db, MIGRATIONS); }

// SPEC-F1§C3: candado del mes. Se resuelve ACÁ (traducción del guard de la puerta única) para
// borrarEstado (--reingerir) e insertEstado por igual; --descongelar --motivo lo abre con huella.
abrirSiCongelado(db, args.institucion, args.periodo, args.reingerir ? "--reingerir" : "ingesta");

// --reingerir: camino DESTRUCTIVO para re-ingerir un archivo ya cargado (origen_sha256 UNIQUE lo
// bloquea si no). Fail-closed: requiere --confirmar; sin él es DRY-RUN (reporta qué borraría).
// Nunca se dispara por accidente (dos flags explícitos).
if (args.reingerir) {
  const prev = estadoPorSha(db, origenSha);
  if (!prev) {
    console.error("ingesta: RECHAZADO — [reingerir-sin-estado-previo] (este archivo no está ingerido; usa ingesta normal)");
    process.exit(1);
  }
  if (!args.confirmar) {
    console.error(`ingesta: DRY-RUN --reingerir — BORRARÍA estado id=${prev.id} con ${prev.filas} transacción(es) (sha ${origenSha.slice(0, 8)}…). Re-corre con --confirmar para EJECUTAR (DESTRUCTIVO).`);
    process.exit(3);
  }
  const borradas = borrarEstado(db, prev.id);
  console.log(`ingesta: RE-INGESTA (DESTRUCTIVO, confirmado) — BORRADAS ${borradas} transacción(es) del estado id=${prev.id}; re-insertando con la fórmula de hash nueva (con ordinal)…`);
}

let estadoId;
try {
  estadoId = insertEstado(db, {
    institucion: args.institucion,
    periodo: args.periodo,
    archivo: basename(args.file),
    origen_sha256: origenSha,
    formato: "csv",
    ingerido_en: new Date().toISOString(),
  });
} catch (e) {
  if (e.codigo === "mes-congelado") { // defensa en profundidad (ya se resolvió arriba)
    console.error(`ingesta: RECHAZADO — [mes-congelado] ${e.institucion} ${e.periodo}. Para abrirlo: --descongelar --motivo "…".`);
    process.exit(1);
  }
  // origen_sha256 UNIQUE → el estado ya se ingirió antes.
  console.error("ingesta: RECHAZADO — [estado-ya-ingerido] (dedup por hash del archivo)");
  process.exit(1);
}

const nuevas = insertTransacciones(db, estadoId, norm.filas, origenSha);
const total = contarTransacciones(db, estadoId);
const omitidasDup = norm.filas.length - nuevas; // filas presentadas que colapsaron por hash duplicado

// Omitidas agrupadas por motivo (leak-safe: motivo + conteo).
const porMotivo = norm.omitidas.reduce((a, o) => { a[o.motivo] = (a[o.motivo] || 0) + 1; return a; }, {});
const omitStr = Object.entries(porMotivo).map(([m, n]) => `${m}=${n}`).join(", ");

console.log(
  `ingesta: INGERIDO — institucion=${args.institucion} periodo=${args.periodo}` +
    (args.adaptador ? ` adaptador=${args.adaptador}` : "") +
    ` filas_nuevas=${nuevas} filas_estado=${total}` +
    (omitidasDup ? ` omitidas_por_hash_dup=${omitidasDup}` : "") +
    (norm.omitidas.length ? ` omitidas=${norm.omitidas.length} (${omitStr})` : ""),
);
if (omitidasDup) console.log(`  ⚠ ${omitidasDup} fila(s) colapsaron por hash duplicado (mismo estado_id+linea_hash) — revisa si son movimientos genuinamente distintos`);
// Registros parseados vs líneas físicas: la diferencia PRUEBA que el parser multi-línea funcionó.
if (norm.meta && norm.meta.registros != null) {
  console.log(
    `  registros_parseados=${norm.meta.registros} vs lineas_fisicas=${lineasFisicas}` +
      ` → conteo_reconcilia=${norm.meta.reconciliado ? "sí" : "NO"} (filas+errores+omitidas === registros)`,
  );
}
console.log("  (conteos + metadatos solamente; cero montos, cero contenido)");
process.exit(0);
