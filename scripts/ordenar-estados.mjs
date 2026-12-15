#!/usr/bin/env node
// ordenar-estados — vacía la bandeja: cada PDF a la carpeta de su banco.
//
// EL TRATO: El titular tira TODO en `data/estados_cuenta/_bandeja/` sin renombrar ni pensar.
// Esto lo reparte. Lo que no puede clasificar con certeza SE QUEDA en la bandeja.
//
// POR QUÉ CASI SIEMPRE POR EMISOR, PERO AMEX POR TARJETA: `perfiles --validar` comparte
// lector dentro de un banco, pero la carpeta también liga el documento con una entidad del
// modelo. Las dos Amex comparten emisor y nombre comercial; su identidad impresa se cruza
// en memoria contra el archivo ya ordenado. Si el cruce no es único, no se mueve.
//
// LEAK-SAFE: imprime nombres de archivo, emisores y CONTEOS. Nunca una línea del
// documento, un monto ni un número de cuenta. El clasificador recibe el texto y sólo
// devuelve identificadores de banco/producto (ver lib/clasificar-estado.mjs).
//
// NO DESTRUCTIVO: mueve, no copia ni borra; nunca sobrescribe (sufija ante colisión);
// `--dry-run` para ver qué haría sin tocar nada.
//
// SEPARAR (`--separar`): lo MISMO, para lo que ya se archivó antes de que la ruta
// conservara el discriminador de cuenta. NO es un re-acomodo general del árbol — eso sería
// peligroso, ver la nota junto a `separables()`. Atajo: `sh ops/ordenar.sh separar`.
//
// `--json` (SPEC-app-local§4, PR 6): el MISMO viaje de la bandeja con su acuse como DATO, una sola
// línea JSON por stdout: `clasificados` (archivo, destino, nombre, perfil, periodo, vía),
// `pendientes` (archivo, motivo, candidatos) y cuántos se `movidos`. Los nombres de archivo ya salen
// hoy en la terminal del capitán, así que el canal no ensancha nada; ni una línea del documento. Un
// rechazo llega además como `{ok:false, motivo}`. Sin `--json` la salida es la de siempre, byte a
// byte. No va con `--separar` (un viaje de UNA vez, que sigue siendo de la terminal).
//
// SOLO (`--solo <archivo>`, repetible; I4, recibo 0392): el MISMO viaje restringido a esos nombres
// de la bandeja. Es lo que usa «Tus estados de cuenta» para llevar a su carpeta sólo el lote que
// acabas de elegir, sin tocar lo que ya estaba en la bandeja. Un nombre que no está ⇒ exit 2.
//
// Uso:
//   node scripts/ordenar-estados.mjs [--dry-run] [--json] [--raiz <ruta>] [--solo <archivo>]…
//   node scripts/ordenar-estados.mjs --solo <archivo> --cuenta <institucion> [--dry-run] [--json]
//   node scripts/ordenar-estados.mjs --separar [--dry-run] [--raiz <ruta>]
//
// Exit: 0 todo clasificado · 1 quedaron pendientes · 2 uso/rutas · 3 pdftotext ausente

import { readdirSync, renameSync, mkdirSync, existsSync, readFileSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname, relative, basename } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clasificar, glosaDePendiente, indiceDeReferenciasAmex, nombreLibre, resumir, rutaDeArchivo, separacionDeCuenta,
} from "./lib/clasificar-estado.mjs";
import { periodoDesdeNombre } from "./lib/cobertura.mjs";
import { citarShell, comandoIngesta, resolverPerfil } from "./lib/perfil-de-artefacto.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { identificarEstado, cuentaDeContexto } from "./lib/identificar-estado.mjs";
import { identificarPorOcr } from "./lib/identificar-estado-disco.mjs";
import { detectarPorNombre } from "./lib/clasificar-estado.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const raizPorDefecto = () => rutaHogar("data/estados_cuenta", join(HERE, ".."));

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["dry-run", "json", "raiz", "separar", "solo", "cuenta"]);
// El acuse JSON lleva su versión: un campo que se va es un cambio de contrato.
const VERSION_ACUSE = 1;
// Se mira ANTES de parsear: un rechazo del propio parseo también tiene que llegar como dato.
const JSON_PEDIDO = process.argv.slice(2).includes("--json");
/** Sale con `codigo` tras decirlo por stderr; con `--json`, además deja el motivo como dato. */
function rechazar(codigo, motivo, mensaje) {
  console.error(`ordenar-estados: ${mensaje}`);
  if (JSON_PEDIDO) console.log(JSON.stringify({ version: VERSION_ACUSE, ok: false, motivo }));
  process.exit(codigo);
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--separar") out.separar = true;
    else if (a === "--json") out.json = true;
    else if (a === "--solo") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) rechazar(2, "solo-sin-archivo", "--solo pide el nombre de un archivo de la bandeja");
      (out.solo ??= []).push(v);
    }
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) rechazar(2, "bandera-desconocida", mensajeBanderaDesconocida(a, BANDERAS));
      out[a.slice(2)] = argv[++i];
    }
    else rechazar(2, "argumento-no-reconocido", `argumento no reconocido: ${a}`);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.cuenta && (!cuentaDeContexto(args.cuenta) || !args.solo || args.separar)) rechazar(2, "cuenta-invalida", "--cuenta exige una cuenta válida y --solo");
const raiz = args.raiz || raizPorDefecto();
if (!args.dryRun) registrarInvocacionEscritura("ordenar-estados", { entidad: "documento", recursos: [raiz] });
if (args.solo && args.separar) rechazar(2, "solo-con-separar", "--solo no va con --separar");
if (args.json && args.separar) rechazar(2, "json-con-separar", "--json no va con --separar: separar es un viaje de una vez, y sigue siendo de la terminal");

// ─── SEPARAR: las cuentas que quedaron amontonadas en `_cuentas/<emisor>/` ───────────────
//
// Un solo viaje, para lo archivado ANTES de que la ruta conservara el discriminador. Quién
// se mueve y adónde lo decide `separacionDeCuenta` (PURA, y por NOMBRE: no se abre ni un
// documento); acá sólo se camina el árbol y se renombra. No sube nada, no cruza emisores y
// no pisa: `nombreLibre` sufija ante colisión, igual que el viaje de la bandeja.
if (args.separar) {
  if (!existsSync(raiz)) { console.error(`ordenar-estados: no existe ${raiz}`); process.exit(2); }
  const cuentasDir = join(raiz, "_cuentas");
  const pdfs = [];
  if (existsSync(cuentasDir)) {
    for (const emisor of readdirSync(cuentasDir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
      const dir = join(cuentasDir, emisor.name);
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) pdfs.push(join(dir, e.name));
      }
    }
  }
  const planes = pdfs.map((p) => ({
    ruta: p,
    ...separacionDeCuenta({ carpeta: relative(raiz, dirname(p)), archivo: basename(p) }),
  }));
  const mueven = planes.filter((x) => x.separa);
  const quedan = planes.filter((x) => !x.separa);
  console.log(`ordenar-estados --separar: ${pdfs.length} PDF(s) sueltos bajo _cuentas/ · ${mueven.length} con cuenta propia\n`);
  const porDestino = {};
  for (const m of mueven) porDestino[m.destino] = (porDestino[m.destino] || 0) + 1;
  for (const [destino, n] of Object.entries(porDestino).sort()) console.log(`  ${args.dryRun ? "[dry-run] " : "✓ "}${n} → ${destino}/`);
  for (const m of mueven) {
    if (args.dryRun) continue;
    const destino = join(raiz, m.destino);
    if (!existsSync(destino)) mkdirSync(destino, { recursive: true });
    renameSync(m.ruta, join(destino, nombreLibre(basename(m.ruta), readdirSync(destino))));
  }
  if (quedan.length) {
    const porMotivo = {};
    for (const q of quedan) porMotivo[q.motivo] = (porMotivo[q.motivo] || 0) + 1;
    console.log(`\n  ${quedan.length} se queda(n) donde está(n) — no se mueve lo que el nombre no nombra:`);
    for (const [motivo, n] of Object.entries(porMotivo).sort()) console.log(`    ${n} × ${motivo}`);
  }
  console.log(`\n  el plan después de esto:  node scripts/cargar.mjs plan`);
  process.exit(0);
}

const bandeja = join(raiz, "_bandeja");
if (!existsSync(bandeja)) rechazar(2, "sin-bandeja", `no existe la bandeja: ${bandeja}`);

const enBandeja = readdirSync(bandeja)
  .filter((f) => !f.startsWith(".") && f.toLowerCase().endsWith(".pdf"))
  .filter((f) => statSync(join(bandeja, f)).isFile());
const faltan = (args.solo ?? []).filter((f) => !enBandeja.includes(f));
if (faltan.length) rechazar(2, "solo-no-esta", `--solo nombra ${faltan.length} archivo(s) que no están en la bandeja`);
const archivos = args.solo ? enBandeja.filter((f) => args.solo.includes(f)) : enBandeja;

/** El acuse JSON: lo MISMO que la terminal dice, como dato (nombres, carpetas, motivos y conteos). */
function emitirJson({ clasificados = [], pendientes = [], movidos = 0, pdftotext = null }) {
  console.log(JSON.stringify({
    version: VERSION_ACUSE, ok: true, dry_run: Boolean(args.dryRun), pdftotext,
    total: clasificados.length + pendientes.length, clasificados, pendientes, movidos,
  }));
}

if (archivos.length === 0) {
  if (args.json) { emitirJson({}); process.exit(0); }
  console.log("ordenar-estados: la bandeja está vacía.");
  console.log(`  tira los PDFs en: ${bandeja}`);
  process.exit(0);
}

let hayPdftotext = true;
try { execFileSync("pdftotext", ["-v"], { stdio: ["ignore", "ignore", "ignore"] }); }
catch { hayPdftotext = false; }

/**
 * Texto del PDF para clasificar. Con pdftotext es confiable; sin él se cae a un escaneo
 * crudo de los bytes, que funciona sólo si los streams no están comprimidos. El fallback
 * existe para no bloquear al titular si todavía no instaló poppler — pero se avisa, porque
 * un fallback silencioso que clasifica peor es una trampa.
 */
function textoDe(ruta) {
  if (hayPdftotext) {
    try { return execFileSync("pdftotext", ["-f", "1", "-l", "2", ruta, "-"], { timeout: 10000, killSignal: "SIGKILL", encoding: "utf8", maxBuffer: 2 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }); }
    catch { return ""; }
  }
  try { return readFileSync(ruta, "latin1"); } catch { return ""; }
}

if (!hayPdftotext && !args.json) {
  console.log("⚠ pdftotext no está instalado (brew install poppler).");
  console.log("  Voy a clasificar leyendo los bytes crudos: funciona a veces, falla en silencio otras.");
  console.log("  Lo que no reconozca se queda en la bandeja, así que no se pierde nada.\n");
}

/**
 * Índice efímero de las tarjetas Amex que el árbol YA distingue.
 *
 * El número nunca sale de este proceso: `indiceDeReferenciasAmex` lo usa sólo como llave
 * en memoria. La carpeta raíz `amex/` es la tarjeta principal (`tarjeta:null`) y cada
 * subcarpeta es otro producto. Si una identidad aparece en dos destinos, el clasificador
 * lo rechaza nombrado en vez de elegir el último que caminamos.
 */
function referenciasAmexDesdeArchivo() {
  const dir = join(raiz, "amex");
  if (!existsSync(dir)) return new Map();
  const documentos = [];
  for (const entrada of readdirSync(dir, { withFileTypes: true })) {
    if (entrada.isFile() && entrada.name.toLowerCase().endsWith(".pdf")) {
      documentos.push({ tarjeta: null, texto: textoDe(join(dir, entrada.name)) });
      continue;
    }
    if (!entrada.isDirectory() || entrada.name.startsWith(".")) continue;
    const subdir = join(dir, entrada.name);
    for (const archivo of readdirSync(subdir, { withFileTypes: true })) {
      if (!archivo.isFile() || !archivo.name.toLowerCase().endsWith(".pdf")) continue;
      documentos.push({ tarjeta: entrada.name, texto: textoDe(join(subdir, archivo.name)) });
    }
  }
  return indiceDeReferenciasAmex(documentos);
}

const referenciasAmex = referenciasAmexDesdeArchivo();
// Dejar margen al timeout del transporte: un lote no debe morir con un motor todavía vivo.
const finDelLote = Date.now() + 60000;

// El CONTENIDO manda y el NOMBRE respalda. En Amex, la identidad del contenido se cruza
// además con el ARCHIVO ya ordenado: una carpeta es evidencia, no un default inventado.
// Sin texto ni patrón, sólo se identifica la portada; la lectura completa sigue siendo explícita.
const resultados = archivos.map((archivo) => {
  if (Date.now() >= finDelLote) return { archivo, ok: false, motivo: "ocr-tiempo-agotado" };
  const file = join(bandeja, archivo);
  const texto = textoDe(file);
  const imagen = !texto.trim();
  const patron = detectarPorNombre(archivo);
  const lectura = imagen && patron.motivo === "sin-patron" ? identificarPorOcr(file, bandeja, referenciasAmex) : null;
  let d = identificarEstado({ nombre: archivo, texto, referenciasAmex, imagen, cuenta: args.cuenta ?? null, observacion: lectura?.observacion });
  if (lectura?.error && !d.ok && !/contradic|ambigu/.test(d.motivo ?? "")) d = { ok: false, motivo: lectura.error };
  if (d.ok && imagen && !patron.ok) d.fuente = args.cuenta ? "cuenta-imagen" : "ocr-identificacion";
  return { archivo, ...d };
});

const r = resumir(resultados);
if (!args.json) console.log(`ordenar-estados: ${r.total} PDF(s) en la bandeja · ${r.clasificados} clasificado(s)\n`);

// La ruta la arma `rutaDeArchivo` (PURA, en lib), no un `join` de acá: una CUENTA va a
// `_cuentas/<emisor>/<cuenta>` y una TARJETA a `<emisor>/<tarjeta>`. Vivía inline y TIRABA
// el discriminador de la cuenta —lo que dejó a dos cuentas compartiendo carpeta y a 14
// documentos detenidos por `dos-archivos-mismo-mes`—; ahora es una función con tests.
const clasificados = [];
let movidos = 0;
for (const res of resultados.filter((x) => x.ok)) {
  const rel = rutaDeArchivo(res);
  const destino = join(raiz, rel);
  if (!args.dryRun && !existsSync(destino)) mkdirSync(destino, { recursive: true });
  const existentes = existsSync(destino) ? readdirSync(destino) : [];
  const nombre = nombreLibre(res.nombre ?? res.archivo, existentes);
  if (args.json) {
    // El MISMO destino, nombre y perfil que la línea de ingesta de abajo; la vía es la evidencia
    // que clasificó (`texto`, `nombre`, `texto+nombre`, `texto+archivo`).
    clasificados.push({
      archivo: res.archivo, destino: rel, nombre, periodo: periodoDesdeNombre(nombre),
      perfil: resolverPerfil({ institucion: rel }).perfilId, via: res.fuente, requiere_ocr: res.requiere_ocr,
    });
    if (!args.dryRun) { renameSync(join(bandeja, res.archivo), join(destino, nombre)); movidos++; }
    continue;
  }
  const renombrado = nombre !== res.archivo ? `  (colisión → ${nombre})` : "";
  const via = res.fuente === "nombre" ? "  [por nombre: el PDF no tiene capa de texto]" : "";
  // P4 — el comando de ingesta EJECUTABLE tal cual, con --institucion y --perfil DERIVADOS de la
  // carpeta destino (rel). Cierra el bucle que hoy manda correr `ingesta-pdf <archivo>` a secas,
  // que caía en `generico` (sin aserción). `rel` es la etiqueta del artefacto; su primer segmento
  // decide el perfil. Sin perfil por omisión, nunca.
  const cmd = comandoIngesta({ ruta: join(destino, nombre), institucion: rel, periodo: periodoDesdeNombre(nombre) });
  if (args.dryRun) {
    console.log(`  [dry-run] ${res.archivo}\n              →  ${rel}/${renombrado}${via}\n              ingesta: ${cmd}`);
  } else {
    renameSync(join(bandeja, res.archivo), join(destino, nombre));
    console.log(`  ✓ ${res.archivo}\n      →  ${rel}/${renombrado}${via}\n      ingesta: ${cmd}`);
  }
}

if (args.json) {
  emitirJson({
    clasificados, movidos, pdftotext: hayPdftotext,
    pendientes: r.pendientes.map((p) => ({ archivo: p.archivo, motivo: p.motivo, candidatos: p.candidatos ?? [] })),
  });
  process.exit(r.pendientes.length ? 1 : 0);
}

if (r.pendientes.length) {
  console.log(`\n⚠ ${r.pendientes.length} se queda(n) en la bandeja — no los clasifico adivinando:`);
  for (const p of r.pendientes) {
    const detalle = glosaDePendiente(p);
    console.log(`  · ${p.archivo}: ${detalle}`);
  }
  console.log("\n  Muévelos tú a la carpeta del banco que corresponda. Si es un banco que no");
  console.log("  conozco todavía, decímelo y agrego su marcador a lib/clasificar-estado.mjs.");
}

if (Object.keys(r.por_emisor).length) {
  console.log(`\nen la bandeja de este viaje: ${Object.entries(r.por_emisor).map(([e, n]) => `${e}(${n})`).join(" · ")}`);
}
if (r.listos_para_validar.length) {
  console.log(`\n✓ con ≥2 documentos y listos para validar: ${r.listos_para_validar.join(", ")}`);
  console.log("  (contando sólo este viaje; puede que ya tengas más de antes)");
}
console.log("\nqué sigue:");
console.log("  1. señalar la tasa, una vez por tarjeta:");
console.log(`     node scripts/señalar.mjs --file ${citarShell(join(raiz, "<emisor>", "<archivo>.pdf"))} \\`);
console.log('       --etiqueta "<tarjeta>" --emisor <emisor> --campo tasa');
console.log("  2. validar hacia atrás con los otros meses del mismo banco:");
console.log("     node scripts/perfiles.mjs --validar --emisor <emisor> --file <a>.pdf --file <b>.pdf");
console.log("  3. ver el avance:  node scripts/perfiles.mjs --estado");

process.exit(r.pendientes.length ? 1 : 0);
