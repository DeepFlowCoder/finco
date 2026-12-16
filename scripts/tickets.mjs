#!/usr/bin/env node
// tickets — carga un ticket/recibo a nivel ítem al ledger (SPEC-finanzas§ingesta-tickets).
//
// Insume un archivo YA depositado (foto/correo); NO descarga. Redacta de forma
// ESTRUCTURAL (allowlist de gramática de ítem; header/nombre/dirección/totales se
// descartan), extrae ítems y carga a `data/base_datos/ledger.sqlite`. Reporta
// CONTEO de ítems, nunca valores ni descripciones.
//
// `comercio` y `fecha` los DECLARA el usuario (no se extraen del header PII).
//
// Uso:
//   node scripts/tickets.mjs --file <ruta> --comercio <nombre> --fecha <YYYY-MM-DD> \
//        [--from text|vision] [--db <ruta>]
//
// LEAK-SAFE: metadatos + conteos + categorías de motivo. Exit 1 = rechazado;
// exit 3 = extractor no soportado (vision/OCR pendiente, Fase 2+).

import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { normalizeTicketTexto, ticketHash, extractTexto } from "./lib/tickets.mjs";
import { openLedger, migrate, insertTicket, insertTicketItems, contarTicketItems, exigirEscrituraSegura } from "./lib/ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Este parser ya rechazaba lo desconocido; la lista lo dice en
// voz alta y deja que el rechazo NOMBRE las válidas, igual que el resto de los CLI.
const BANDERAS = new Set(["comercio", "db", "fecha", "file", "from"]);

function parseArgs(argv) {
  const out = { from: "text" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--file") out.file = argv[++i];
    else if (a === "--comercio") out.comercio = argv[++i];
    else if (a === "--fecha") out.fecha = argv[++i];
    else if (a === "--from") out.from = argv[++i];
    else if (a === "--db") out.db = argv[++i];
    else if (a.startsWith("--")) { console.error(`tickets: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    else { console.error(`tickets: argumento no reconocido: ${a}`); process.exit(2); }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file || !args.comercio || !args.fecha) {
  console.error("tickets: uso: --file <ruta> --comercio <nombre> --fecha <YYYY-MM-DD> [--from text|vision] [--db <ruta>]");
  process.exit(2);
}
if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(args.fecha)) {
  console.error("tickets: --fecha debe ser YYYY-MM-DD");
  process.exit(2);
}
if (!existsSync(args.file)) {
  console.error(`tickets: archivo no existe: ${args.file}`);
  process.exit(2);
}
if (args.from !== "text") {
  console.error(`tickets: extractor '${args.from}' no construido esta fase (Fase 2 = texto). OCR nativo macOS (Vision) es Fase 2+ — recomendado sobre tesseract; ver receipts/0005. Usa --from text (correo/export de texto).`);
  process.exit(3);
}

const buffer = readFileSync(args.file);
const texto = extractTexto(buffer);
const norm = normalizeTicketTexto(texto);

if (!norm.ok) {
  const cats = norm.errores.map((e) => `${e.fila}:${e.motivo}`);
  console.error(`tickets: RECHAZADO — ${norm.errores.length} error(es): [${cats.join(", ")}] (0 líneas de ítem tras redacción estructural)`);
  console.error("  (salida leak-safe: fila + categoría, nunca el texto ni el valor)");
  process.exit(1);
}

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const origenSha = createHash("sha256").update(buffer).digest("hex");
const th = ticketHash(args.comercio, args.fecha, norm.items);
tomarHogarParaEscribir([dbPath], "tickets", "tickets");
const db = openLedger(dbPath);
exigirEscrituraSegura(db, "tickets"), migrate(db, MIGRATIONS);

let ticketId;
try {
  ticketId = insertTicket(db, {
    comercio: args.comercio,
    fecha: args.fecha,
    origen_sha256: origenSha,
    ticket_hash: th,
    formato: "texto",
    ingerido_en: new Date().toISOString(),
  });
} catch (e) {
  console.error("tickets: RECHAZADO — [ticket-duplicado] (dedup por hash de contenido; re-foto del mismo ticket)");
  process.exit(1);
}

const nuevas = insertTicketItems(db, ticketId, norm.items, origenSha);
const total = contarTicketItems(db, ticketId);

console.log(
  `tickets: INGERIDO — comercio=${args.comercio} fecha=${args.fecha} ` +
    `items_nuevos=${nuevas} items_ticket=${total} descartadas=${norm.omitidas.length} (header/nombre/dirección/totales)`,
);
console.log("  (conteos + metadatos declarados solamente; cero montos, cero descripciones, cero PII)");
process.exit(0);
