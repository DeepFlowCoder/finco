#!/usr/bin/env node
// cargar — el botón. Hace DOS cosas, las dos de lectura pura: el mapa de cobertura
// documental ("¿nos falta cargar alguno?") y el PLAN pegable ("¿cuáles se pueden cargar hoy,
// y en qué línea?").
//
// Uso:
//   node scripts/cargar.mjs --estado [--db <ruta>] [--raiz <ruta>] [--hoy YYYY-MM-DD]
//   node scripts/cargar.mjs            (sin subcomando ni flags = --estado)
//   node scripts/cargar.mjs plan [--tsv [--ocr] | --json]     (qué se puede cargar HOY)
//   node scripts/cargar.mjs plan-item --emisor <a> --periodo <YYYY-MM> [--ocr]   (resolutor de ops/cargar.sh)
//   node scripts/cargar.mjs pagina [--salida <ruta>] [--abrir]   (el MISMO mapa, como página)
//   node scripts/cargar.mjs medir [--emisor <a>] [--periodo <YYYY-MM>] [--rehacer] [--cache <dir>]
//                                 (el FILL RATE de cada mes pendiente, en dry-run, cacheado)
//   node scripts/cargar.mjs acuse --codigo <n>   (lee por STDIN lo que dijo una ingesta; ver abajo)
//
// `acuse` (SPEC-app-local§2, PR 6) es la lectura ÚNICA del acuse de una ingesta (`acuseDeIngesta`,
// `lib/acuse-ingesta.mjs`): la tanda de `ops/cargar.sh` le pasa por stdin lo que dijo `ingesta-pdf`
// y su código, y recibe UNA línea TSV `filas⇥motivo` (vacío lo que no hay). La app local usa la MISMA
// función. No lee el disco ni el ledger: corre antes de todo lo demás.
//
// EL FILL RATE ES UN INSTRUMENTO, NO UNA COMPUERTA (decisión del capitán 2026-10-04, recibo
// 0224). `medir` lee en DRY-RUN cada documento que el plan ofrece (con la lectura de producción
// del perfil y, si la declara, la de refuerzo) y guarda por sha qué porcentaje de los totales que
// el estado declara explica su detalle, POR LADO. `--estado`, `plan` y `pagina` sólo LEEN ese
// caché y lo muestran junto a cada mes pendiente. Nada de eso carga un mes ni cambia un veredicto,
// y ningún residuo va al ledger: el juez sigue siendo el cuadre exacto de `ingesta-pdf`. Lo único
// que `medir` escribe es el caché (`data/cache/medicion-lectura/`, gitignored). La medición vive
// en `lib/fill-rate.mjs` (PURA) y `lib/fill-rate-disco.mjs` (el armado).
//
// POR QUÉ `pagina` VIVE ACÁ Y NO EN UN CLI PROPIO. El capitán pidió «un tablero separado por
// tarjeta [de] que meses estan cubiertos y cuales faltan»: eso es exactamente lo que `--estado`
// imprime y lo que `plan` sabe cerrar, sólo que en una terminal que él no tiene en la mano. Un
// segundo CLI tendría que volver a mirar el disco y el ledger, y dos lecturas del mismo árbol
// pueden decir dos cosas distintas. Acá el mapa y el plan son los MISMOS OBJETOS que la
// terminal acaba de imprimir, en el mismo proceso: la página no puede contradecirla. El render
// es PURO y vive aparte (`lib/cobertura-pagina.mjs`), así que de este lado no se calcula nada.
//
// SIGUE SIENDO SÓLO LECTURA. No mueve archivos, no ingiere, no escribe en el ledger, no
// toca la bandeja. Los pasos que sí trabajan (ordenar → ingerir → categorizar → tablero)
// se suman después, cuando este mapa haya demostrado que dice la verdad. Un botón que
// empieza haciendo cinco cosas no se puede depurar cuando una falla.
//
// POR QUÉ EL PLAN NO CONTRADICE ESO. `plan` no es un quinto paso: es el MISMO paso —
// mirar el disco y el ledger— contestando la otra mitad de la pregunta. Emitir un comando
// no es correrlo. Quien ingiere es `ops/cargar.sh`, que vive donde viven los demás atajos
// del capitán, y quien decide si un estado entra sigue siendo `ingesta-pdf`, sobre los
// bytes. De este lado no se escribe un byte, así que el plan no puede causar una mala
// escritura: en el peor caso ofrece algo que la ingesta rechaza, ruidoso y sin tocar nada.
//
// POR QUÉ EXISTE: el sistema medía dos coberturas y las dos son de taxonomía — qué
// fracción de los movimientos que YA entraron reconoce la taxonomía. Ninguna sabe nada
// de los que nunca entraron. Las dos marcaban 85.7% con UN documento cargado de 44.
//
// PRIVACIDAD: la salida es (cuenta, mes, semáforo). Nunca un nombre de archivo completo,
// nunca una cifra, nunca una fila. La carpeta ya es la etiqueta de la cuenta y alcanza.
//
// Exit: 0 ok · 2 uso/rutas

import { readdirSync, statSync, readFileSync, existsSync, writeFileSync, mkdirSync } from "node:fs";
import { join, relative, dirname, basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { abrirLedgerLectura, tablaExiste, leerTarjetas, ultimasFechasDeEstados } from "./lib/ledger.mjs";
import { sha256 } from "./lib/custodia.mjs";
import { mapaDeCobertura, ultimoMesExigible, pctCobertura, periodoDesdeNombre, textoDeSiguiente, MARGEN_PUBLICACION_DIAS } from "./lib/cobertura.mjs";
import { cortesPorInstitucion } from "./lib/descargas.mjs";
import { resolverCuenta } from "./lib/resolver-cuenta.mjs";
import { parseArgsCLI } from "./lib/cli-args.mjs";
import { planDeCarga, itemDelPlan, comandoDeCarga, lineasQueExceden, LIMITE_COLUMNAS, MOTIVOS, VIA_OCR } from "./lib/plan-de-carga.mjs";
import { declararCobertura } from "./lib/cobertura-declarada.mjs";
import { renderPaginaCobertura } from "./lib/cobertura-pagina.mjs";
import { GLOSA_FILL, COMANDO_MEDIR, claveDeMes, lineasDeMedicion } from "./lib/fill-rate.mjs";
import { firmaDeLectura, leerMedicion, escribirMedicion, medirDocumento } from "./lib/fill-rate-disco.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { READER_LIMITS, readerPresent, runReader } from "./lib/bounded-reader.mjs";
import { acuseDeIngesta } from "./lib/acuse-ingesta.mjs";
import { rutaHogar, tomarHogarParaEscribir } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ_DEFAULT = join(HERE, "..");

// Banderas SIN valor: valen true y NO consumen el token siguiente.
// `ocr` es de ESTE lado una bandera de LECTURA: le pide a `plan-item` que resuelva contra el
// carril del OCR (`plan.porOcr`) en vez del de siempre. No enciende nada — acá no se ingiere.
// `rehacer` le pide a `medir` que vuelva a leer aunque haya una medición cacheada para ese sha.
const BOOLEANAS = new Set(["estado", "ocr", "tsv", "json", "abrir", "rehacer"]);
// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["cache", "codigo", "db", "emisor", "hoy", "periodo", "raiz", "salida", ...BOOLEANAS]);

const args = parseArgsCLI("cargar", process.argv.slice(2), BOOLEANAS, BANDERAS);
const SUBCOMANDOS = new Set(["estado", "plan", "plan-item", "pagina", "medir", "acuse"]);
const cmd = args._[0] || "estado";
if (!SUBCOMANDOS.has(cmd)) {
  console.error(`cargar: subcomando desconocido '${cmd}' (${[...SUBCOMANDOS].join(" | ")})`);
  process.exit(2);
}

// --- El ACUSE de una ingesta: lo que dijo, leído por la ÚNICA función que lo lee ----------------
if (cmd === "acuse") {
  if (!/^\d+$/.test(String(args.codigo ?? ""))) { console.error("cargar acuse: --codigo <n> (el código de salida de la ingesta) es obligatorio"); process.exit(2); }
  const a = acuseDeIngesta(readFileSync(0, "utf8"), Number(args.codigo));
  process.stdout.write(`${a.filas_nuevas ?? ""}\t${a.motivo ?? ""}\n`);
  process.exit(0);
}
const raiz = args.raiz || RAIZ_DEFAULT;
const HOY = args.hoy || hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(HOY)) { console.error("cargar: --hoy debe ser YYYY-MM-DD"); process.exit(2); }

const dirEstados = rutaHogar(join("data", "estados_cuenta"), raiz);
if (!existsSync(dirEstados)) { console.error(`cargar: no encuentro ${relative(raiz, dirEstados)}`); process.exit(2); }

// --- Insumo 1: los archivos en disco ----------------------------------------
// `_bandeja` queda FUERA a propósito: lo que está en la bandeja todavía no fue
// clasificado, así que no se sabe de qué cuenta es. Contarlo como cobertura de una
// cuenta sería adivinar; contarlo como faltante, mentir. Se reporta aparte.
function caminar(dir, acc = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) caminar(p, acc);
    else if (e.isFile() && e.name.toLowerCase().endsWith(".pdf")) acc.push(p);
  }
  return acc;
}

// Forma, no contenido: cuántos caracteres tiene la capa de texto. Cero = imagen, y un
// PDF de imagen es un faltante disfrazado — está en disco y no se puede leer.
const hayPdftotext = readerPresent("pdftotext");
function legibilidad(ruta) {
  if (!hayPdftotext) return "?";
  try {
    const t = runReader("pdftotext", [ruta, "-"], { limit: READER_LIMITS.text, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return t.replace(/\s+/g, "").length > 200 ? "texto" : "imagen";
  } catch { return "?"; }
}

const bandejaDir = join(dirEstados, "_bandeja");
const enBandeja = existsSync(bandejaDir) ? caminar(bandejaDir).length : 0;

const archivos = caminar(dirEstados)
  .filter((p) => !p.startsWith(bandejaDir))
  .map((p) => ({
    // La cuenta sale de `resolverCuenta` — la ÚNICA derivación de identidad de cuenta del
    // sistema (D6 consume la misma función para registrarla en la base). La carpeta sola no
    // alcanza: `_cuentas/santander` guarda DOS cuentas de débito y las fusionaba, tapando 7
    // documentos y poniendo ✓ sobre evidencia parcial. Fail-closed: sin discriminador en el
    // nombre, devuelve la carpeta tal cual — exactamente el comportamiento anterior.
    cuenta: resolverCuenta({ carpeta: relative(dirEstados, dirname(p)), archivo: basename(p) }).cuenta,
    // La INSTITUCIÓN no es la cuenta, y confundirlas ingiere en la cuenta equivocada: `cuenta`
    // es la identidad de cobertura (puede traer un discriminador del nombre del archivo) y
    // `institucion` es la CARPETA, que es lo que `ingesta-pdf --institucion` y `resolverPerfil`
    // esperan. Ver la nota de las TRES derivaciones en perfil-de-artefacto.mjs.
    institucion: relative(dirEstados, dirname(p)),
    // Relativa al CWD, no a `--raiz`: la ruta existe para que `ingesta-pdf --file` la abra, y
    // la ingesta corre desde donde esté el capitán. Con la raíz por defecto (el repo, corrido
    // desde el repo) las dos coinciden; con `--raiz` apuntando a otro árbol, sólo ésta abre.
    ruta: relative(process.cwd(), p),
    periodo: periodoDesdeNombre(basename(p)),
    sha: sha256(readFileSync(p)),
    legible: legibilidad(p),
  }));

// --- Insumo 2: lo que el ledger dice tener -----------------------------------
const dbPath = args.db || rutaHogar(join("data", "base_datos", "ledger.sqlite"), raiz);
let shasIngeridos = new Set();
let ingeridos = [];
// SIN LEDGER, TODO CAE A «en-disco», y eso es indistinguible de "no cargaste nada". La terminal
// lo deja pasar porque quien la corre sabe qué base apuntó; una página que se lee del teléfono
// no tiene ese contexto, así que el hecho se GUARDA y viaja hasta el render (ciego ≠ verde).
let ledgerLeido = false;
// Los DÍAS DE CORTE: el exigible de cada cuenta es su corte + el margen de publicación, por el
// MISMO join que la vista de descargas (`cortesPorInstitucion`) y desde el MISMO ledger. Sin
// tabla `tarjeta` no hay corte y toda cuenta exige por la cota del cierre de mes. La CONVENCIÓN
// DE ETIQUETA (¿el estado de P corta en P o en P+1?) se mide en los estados ya ingeridos, con el
// MISMO lector que `lib/cobertura-disco.mjs` (`ultimasFechasDeEstados`).
let cortes = new Map();
let ventanas = [];
if (existsSync(dbPath)) {
  const db = abrirLedgerLectura(dbPath);
  if (tablaExiste(db, "estado_cuenta")) {
    ingeridos = db.prepare("SELECT institucion, periodo, origen_sha256 FROM estado_cuenta").all();
    shasIngeridos = new Set(ingeridos.map((r) => r.origen_sha256));
    ventanas = ultimasFechasDeEstados(db);
    ledgerLeido = true;
  }
  if (tablaExiste(db, "tarjeta")) cortes = cortesPorInstitucion(leerTarjetas(db));
}
const shasEnDisco = new Set(archivos.map((a) => a.sha));
const ingeridosSinArchivo = ingeridos
  .filter((r) => !shasEnDisco.has(r.origen_sha256))
  .map((r) => ({ institucion: r.institucion, periodo: r.periodo }));

// --- El FILL RATE: la medición cacheada de cada mes pendiente -----------------
// El caché vive en el árbol del CÓDIGO que corre (no en `--raiz`), como el libro: una corrida
// contra el árbol de otro no le escribe nada adentro. `--cache` existe para el test.
const DIR_MEDICIONES = args.cache || rutaHogar(join("data", "cache", "medicion-lectura"), RAIZ_DEFAULT);

/** Lo que el plan OFRECE (las dos vías), con el sha y la vía de su archivo: lo único que se mide.
 *  Un detenido no se mide: su lectura la pararía la ingesta antes de llegar al cuadre. */
function mediblesDelPlan(plan) {
  const porRuta = new Map(archivos.map((a) => [a.ruta, a]));
  const out = [];
  for (const [items, ocr] of [[plan.ingeribles, false], [plan.porOcr, true]]) {
    for (const i of items) {
      const a = porRuta.get(i.ruta);
      if (a) out.push({ ...i, sha: a.sha, ocr });
    }
  }
  return out;
}

/** Mapa `claveDeMes(cuenta, periodo)` → medición cacheada (o `null`: medible y sin medir). SÓLO
 *  LEE el caché; jamás dispara una lectura. */
function medicionesDelPlan(plan) {
  const m = new Map();
  for (const i of mediblesDelPlan(plan)) {
    m.set(claveDeMes(i.cuenta, i.periodo), leerMedicion(DIR_MEDICIONES, i.sha, firmaDeLectura({ institucion: i.institucion, ocr: i.ocr })));
  }
  return m;
}

/** La glosa del fill rate, partida en renglones de la terminal (la página la dibuja entera). */
function imprimirGlosa() {
  const renglones = [];
  let r = "";
  for (const p of GLOSA_FILL.split(" ")) {
    if (r && (r + " " + p).length > 76) { renglones.push(r); r = p; } else r = r ? `${r} ${p}` : p;
  }
  if (r) renglones.push(r);
  for (const l of renglones) console.log(`  ${l}`);
}

/** Las líneas de un mes para la terminal: rótulo alineado y su texto. `cabeza` (opcional) va
 *  delante de la primera línea —el mes, en `--estado`— y las demás se alinean debajo. */
function imprimirMedicion(med, sangria, cabeza = "") {
  const lineas = lineasDeMedicion(med);
  const ancho = Math.max(...lineas.map((l) => l.rotulo.length));
  const blanco = " ".repeat(cabeza.length);
  lineas.forEach((l, n) => console.log(`${sangria}${n ? blanco : cabeza}${l.rotulo.padEnd(ancho)}  ${l.texto}`));
  if (med) console.log(`${sangria}${blanco}(medido el ${med.medido_en})`);
}

if (cmd === "medir") {
  const plan = planDeCarga({ archivos: archivos.map((a) => ({ ...a, ingerido: shasIngeridos.has(a.sha) })) });
  const lista = mediblesDelPlan(plan).filter((i) =>
    (!args.emisor || i.alias === args.emisor) && (!args.periodo || i.periodo === args.periodo));
  console.log(`cargar medir — fill rate de ${lista.length} documento(s) en disco sin cargar, en DRY-RUN y de a uno`);
  console.log("  Lee cada documento con la lectura de producción de su perfil (y la de refuerzo, si la");
  console.log("  declara). NO escribe al ledger ni carga nada: guarda la medición por sha en el caché.");
  if (!lista.length) {
    console.log("");
    console.log(args.emisor || args.periodo
      ? "  (ningún documento del plan coincide con ese emisor/mes — el plan completo: sh ops/cargar.sh)"
      : "  (nada pendiente que el plan ofrezca: no hay qué medir)");
    process.exit(0);
  }
  let leidos = 0, cacheados = 0, noGuardados = 0;
  for (const i of lista) {
    console.log("");
    console.log(`  ${i.alias} ${i.periodo}${i.ocr ? " (OCR)" : ""} · perfil ${i.perfilId}`);
    const firma = firmaDeLectura({ institucion: i.institucion, ocr: i.ocr });
    const previa = args.rehacer ? null : leerMedicion(DIR_MEDICIONES, i.sha, firma);
    if (previa) {
      cacheados++;
      imprimirMedicion(previa, "      ");
      console.log("      (ya estaba medido: no se volvió a leer — --rehacer para releerlo)");
      continue;
    }
    const r = medirDocumento({ ruta: i.ruta, sha: i.sha, institucion: i.institucion, periodo: i.periodo, ocr: i.ocr, hoy: HOY });
    leidos++;
    if (r.cacheable) escribirMedicion(DIR_MEDICIONES, r.medicion);
    else noGuardados++;
    imprimirMedicion(r.medicion, "      ");
    if (!r.cacheable) console.log("      (no se guardó: la lectura abortó por el entorno, no por el documento — se reintenta la próxima vez)");
  }
  console.log("");
  console.log(`  ${leidos} leído(s) · ${cacheados} ya medido(s) · ${noGuardados} sin guardar`);
  console.log("");
  imprimirGlosa();
  process.exit(0);
}

// --- El PLAN: qué se puede cargar HOY, y en qué línea ------------------------
// Sale del MISMO insumo que el mapa (los archivos en disco + los shas del ledger): no hay
// una segunda lectura del disco que pueda decir otra cosa.
if (cmd === "plan" || cmd === "plan-item") {
  const plan = planDeCarga({ archivos: archivos.map((a) => ({ ...a, ingerido: shasIngeridos.has(a.sha) })) });

  if (cmd === "plan-item") {
    // El resolutor de `ops/cargar.sh`. UNA línea TSV: es el ÚNICO lugar donde una ruta de
    // archivo sale de este CLI, y sale a la terminal del capitán, que es quien la va a usar.
    // Campos: ruta, institucion, perfil. TSV y no espacios: una carpeta puede tenerlos.
    const via = args.ocr ? VIA_OCR : "pegar";
    const r = itemDelPlan(plan, { alias: args.emisor, periodo: args.periodo, via });
    if (!r.ok) {
      console.error(`cargar plan-item: RECHAZADO — [${r.motivo}] emisor='${args.emisor ?? ""}' periodo='${args.periodo ?? ""}' via=${via}`);
      // El rótulo dice de QUÉ lista salen. Uno solo ("con algo que cargar") sobre la lista del
      // OCR haría leer que esos emisores se cargan tal cual, que es justo lo que no pasa.
      const deQue = via === VIA_OCR ? "emisores con algo que entre por OCR" : "emisores con algo que cargar";
      if (r.aliasConocidos) console.error(`  ${deQue}: ${r.aliasConocidos.join(" ") || "(ninguno)"}`);
      if (r.mesesDeEseAlias) console.error(`  meses de ese emisor: ${r.mesesDeEseAlias.join(" ")}`);
      // Las dos vías son disjuntas, así que "no está acá" a veces significa "está en la otra".
      // Decirlo es el punto entero del plan: nombrar el bloqueo Y la puerta. Se NOMBRA la línea
      // de la otra vía; nunca se resuelve por ella — cambiar de carril sin que el capitán lo
      // pida es exactamente lo que este carril no puede hacer.
      const viaOtra = via === VIA_OCR ? "pegar" : VIA_OCR;
      const otra = itemDelPlan(plan, { alias: args.emisor, periodo: args.periodo, via: viaOtra });
      if (otra.ok) {
        console.error(`  pero SÍ tiene camino por la otra vía. La línea es:`);
        console.error(`    ${comandoDeCarga({ alias: otra.item.alias, periodo: otra.item.periodo, via: viaOtra })}`);
      }
      console.error("  el plan completo: node scripts/cargar.mjs plan");
      process.exit(1);
    }
    process.stdout.write(`${[r.item.ruta, r.item.institucion, r.item.perfilId].join("\t")}\n`);
    process.exit(0);
  }

  if (args.json) {
    // LA PANTALLA DE CARGA (recibo 0429): UNA lectura del árbol con TODO lo que la app dibuja por
    // estado de cuenta —lo cargado, lo listo por cada vía y lo detenido con su motivo—, en UNA línea.
    // Antes la app corría tres planes (dos TSV y el legible) para leer lo mismo tres veces. Son los
    // MISMOS objetos del plan: la app agrupa, no decide. Va ANTES del guard de columnas porque acá no
    // hay ninguna línea para pegar. Leak-safe: carpetas, meses, nombres de archivo, perfiles y kebabs;
    // la ruta sólo en lo LISTO (la misma que ya da `--tsv`, para que el acto mida su huella).
    const listos = [[plan.ingeribles, "pegar"], [plan.porOcr, VIA_OCR]].flatMap(([items, via]) => items.map((i) => ({
      via, alias: i.alias, cuenta: i.cuenta, institucion: i.institucion, periodo: i.periodo, ruta: i.ruta, archivo: basename(i.ruta), perfil: i.perfilId,
    })));
    process.stdout.write(`${JSON.stringify({
      version: 1, ok: true, ledger_leido: ledgerLeido,
      archivos: archivos.map((a) => ({ cuenta: a.cuenta, institucion: a.institucion, periodo: a.periodo, archivo: basename(a.ruta), cargado: shasIngeridos.has(a.sha) })),
      listos,
      detenidos: plan.detenidos.map((d) => ({ cuenta: d.cuenta, institucion: d.institucion, periodo: d.periodo, motivo: d.motivo, motivo_tras_el_ocr: d.motivoTrasElOcr ?? null })),
      cargados_sin_archivo: ingeridosSinArchivo,
    })}\n`);
    process.exit(0);
  }

  // GUARD DE COLUMNAS — una línea que no entra en la terminal se pega igual y se PARTE en dos
  // comandos. Es el defecto que este plan existe para cerrar; emitirlo sería reintroducirlo.
  // Las líneas del OCR Y las de señalar entran al MISMO guard: son igual de pegables y se parten
  // igual. Una lista con su propio límite se atrasa, y la que se atrasa emite lo impegable.
  const largas = lineasQueExceden([...plan.ingeribles, ...plan.porOcr].map((i) => i.comando).concat(plan.senalar.map((s) => s.comando)));
  if (largas.length) {
    console.error(`cargar plan: ABORTA — ${largas.length} línea(s) pasan de ${LIMITE_COLUMNAS} columnas y se partirían al pegarse:`);
    for (const l of largas) console.error(`  ${l.largo} col — ${l.linea}`);
    console.error("  (una carpeta cuyo nombre no deja armar un alias corto. Renómbrala o acorta su ruta.)");
    process.exit(2);
  }

  if (args.tsv) {
    // Lo que consumen las dos tandas de `ops/cargar.sh`: una lectura del árbol, no una por
    // documento. Los carriles siguen disjuntos: sin la palabra `--ocr` salen SÓLO los
    // `ingeribles`; con ella salen SÓLO los que el plan ya juzgó resolubles por OCR.
    // Así `todo` sigue sin tener forma de activar OCR y `ocr todo` no ve un PDF con texto.
    const items = args.ocr ? plan.porOcr : plan.ingeribles;
    for (const i of items) process.stdout.write(`${[i.alias, i.periodo, i.ruta, i.institucion, i.perfilId].join("\t")}\n`);
    process.exit(0);
  }

  console.log(`cargar — plan de carga al ${HOY}: ${plan.ingeribles.length} documento(s) se pueden ingerir HOY`);
  console.log("");
  if (!plan.ingeribles.length) console.log("  (nada pendiente que se pueda cargar tal cual)");
  const medidas = medicionesDelPlan(plan);
  for (const i of plan.ingeribles) {
    console.log(`  ${i.comando.padEnd(LIMITE_COLUMNAS)}  # ${i.cuenta} · perfil ${i.perfilId}`);
    imprimirMedicion(medidas.get(claveDeMes(i.cuenta, i.periodo)), "      ");
  }
  if (plan.ingeribles.length > 1) {
    console.log("");
    console.log("  …o los de arriba de una vez:   sh ops/cargar.sh todo");
  }
  if (plan.detenidos.length) {
    console.log("");
    console.log(`  ${plan.detenidos.length} documento(s) en disco NO se ofrecen tal cual, y por qué:`);
    for (const [motivo, n] of Object.entries(plan.porMotivo).sort((a, b) => b[1] - a[1])) {
      console.log(`    ${String(n).padStart(3)} × ${motivo}`);
      console.log(`        ${MOTIVOS[motivo]}`);
    }
  }
  // LA PUERTA DE LOS DE IMAGEN. Un plan que nombra un bloqueo sin dar la salida es media
  // herramienta: hasta hoy los de imagen salían como una cifra con un motivo y nada que pegar,
  // y así se quedaron 43 de 47 documentos. Salen con su línea, igual que los de arriba — y con
  // el precio dicho en el mismo lugar, para que elegirlo sea elegir con los ojos abiertos.
  if (plan.porOcr.length) {
    console.log("");
    console.log(`  ${plan.porOcr.length} de ésos SÍ tiene(n) camino, y es el OCR. Lo pides TÚ:`);
    console.log("");
    for (const i of plan.porOcr) {
      console.log(`  ${i.comando.padEnd(LIMITE_COLUMNAS)}  # ${i.cuenta} · perfil ${i.perfilId}`);
      imprimirMedicion(medidas.get(claveDeMes(i.cuenta, i.periodo)), "      ");
    }
    if (plan.porOcr.length > 1) {
      console.log("");
      console.log("  …o los de arriba por lotes:   sh ops/cargar.sh ocr todo");
    }
    console.log("");
    console.log("  El OCR no se activa solo, no es un respaldo cuando la capa de texto falla, y");
    console.log("  NO entra en `todo`: aun por lotes se escribe `ocr todo`, y cada documento");
    console.log("  conserva su propia ingesta, cuadre y rechazo.");
    console.log("  Lo que entra por ahí se lee de una imagen — el cuadre");
    console.log("  contra sus propios totales es el juez: si cuadra, confirma lo que lee igual que un PDF de texto.");
  }
  // Y los de imagen a los que el OCR NO les alcanza. Ofrecerles una línea sería mandarlos a
  // gastar una corrida contra un rechazo seguro, y callarlo dejaría un resto sin explicar.
  const sinPuerta = Object.entries(plan.porMotivoTrasElOcr).sort((a, b) => b[1] - a[1]);
  if (sinPuerta.length) {
    console.log("");
    console.log("  …y los de imagen que NO entran ni por OCR, porque algo más los para antes:");
    for (const [motivo, n] of sinPuerta) {
      console.log(`    ${String(n).padStart(3)} × ${motivo}`);
      console.log(`        ${MOTIVOS[motivo]}`);
    }
  }
  // LOS DE perfil-sin-asercion: el hallazgo que convierte un muro en una tarde. No son N
  // documentos, son UN puñado de perfiles — y señalar es por PERFIL, no por documento. Acá
  // salen agrupados por el perfil que falta, ordenados por cuánto desbloquea cada uno, con la
  // línea de `ops/dev/senalar-ocr.sh` ya escrita.
  const totalSenalar = plan.senalar.reduce((a, s) => a + s.desbloquea, 0);
  const totalDup = plan.duplicados.reduce((a, d) => a + d.n, 0);
  if (plan.senalar.length) {
    console.log("");
    console.log(`  Los ${totalSenalar} de \`perfil-sin-asercion\` esperan SEÑALAR ${plan.senalar.length} perfil(es), no documento por documento.`);
    console.log("  Ordenado por cuánto desbloquea cada uno (empieza por el que más rinde):");
    console.log("");
    for (const s of plan.senalar) {
      console.log(`  ${s.comando.padEnd(LIMITE_COLUMNAS)}  # ${s.desbloquea} documento(s) · perfil ${s.perfil}`);
    }
    console.log("");
    console.log("  `ver` perfila el emisor en formas y conteos, cero contenido — es lo único de");
    console.log("  `ops/dev/senalar-ocr.sh` que puede volver entero al agente, y con esa salida se");
    console.log("  ESCRIBE el perfil con su bloque de totales. Después, cada documento entra por su");
    console.log("  línea de OCR (más arriba).");
  }
  // LOS duplicados: hoy un número sin salida. Salen con QUÉ emisor y QUÉ mes chocan, para que
  // el capitán mire esa carpeta y resuelva. El plan NO elige cuál: ingerir el equivocado es
  // silencioso, y una heurística de "el más nuevo/más grande" sería el fallo que este guard
  // existe para impedir. Sólo visibilidad; la elección es suya.
  if (plan.duplicados.length) {
    console.log("");
    console.log(`  Los ${totalDup} de \`dos-archivos-mismo-mes\` esperan que TÚ desempates un mes.`);
    console.log("  Emisor y mes del choque — no hay línea que elija, y no la va a haber:");
    console.log("");
    for (const d of plan.duplicados) {
      console.log(`    ${d.emisor.padEnd(16)} ${d.mes}   (${d.n} archivo(s) empatados)`);
    }
    console.log("");
    console.log("  Ingerir el equivocado es silencioso, y una heurística de \"el más nuevo/más grande\"");
    console.log("  sería exactamente ese fallo. La elección exige MIRAR DENTRO de los archivos, que sólo");
    console.log("  puedes hacer tú: por eso acá se entrega visibilidad y nada más.");
  }
  // LA CUENTA, a la vista: sin sumar de cabeza. Tres números, tres trabajos distintos.
  if (plan.senalar.length || plan.duplicados.length) {
    console.log("");
    console.log("  La cuenta, sin sumar de cabeza:");
    console.log(`    ${plan.ingeribles.length} se ingieren HOY · ${totalSenalar} esperan señalar ${plan.senalar.length} perfil(es) · ${totalDup} esperan desempatar ${plan.duplicados.length} mes(es)`);
  }
  if (medidas.size) {
    console.log("");
    imprimirGlosa();
  }
  console.log("");
  console.log("  Nada de esto ingiere: son comandos para PEGAR. El juez de si un estado entra");
  console.log("  sigue siendo ingesta-pdf sobre los bytes (perfil, cuadre, dedup, congelado).");
  process.exit(0);
}

// `hasta` es lo que exige una cuenta SIN corte ligado (el cierre de mes + el margen), para
// decirlo en la cabecera. Cada cuenta con corte exige hasta su propio último corte + el margen.
const hasta = ultimoMesExigible({ hoy: HOY }).hasta;
const mapa = mapaDeCobertura({ archivos, shasIngeridos, ingeridosSinArchivo, hasta, cortes, ventanas, hoy: HOY });

// --- La PÁGINA: el mismo mapa y el mismo plan, para leerlos desde el teléfono -----------
// Sigue siendo SÓLO LECTURA: lo único que escribe es un archivo en `output/` (gitignored), y
// lo que lleva adentro es lo mismo que la terminal ya imprime — cuenta, mes, semáforo y las
// líneas pegables. Ni un monto, ni un número de cuenta, ni una fila de ningún documento.
if (cmd === "pagina") {
  const plan = planDeCarga({ archivos: archivos.map((a) => ({ ...a, ingerido: shasIngeridos.has(a.sha) })) });

  // EL MISMO GUARD DE COLUMNAS QUE `plan`, y por la misma razón: las líneas que la página
  // muestra son las que se van a PEGAR en esa terminal de ~56 columnas. Una página que emite
  // una línea impegable reintroduce, en otra superficie, el defecto que el plan cerró. Un guard
  // propio y más laxo acá sería la segunda política del mismo hecho.
  const largas = lineasQueExceden([...plan.ingeribles, ...plan.porOcr].map((i) => i.comando).concat(plan.senalar.map((s) => s.comando)));
  if (largas.length) {
    console.error(`cargar pagina: ABORTA — ${largas.length} línea(s) pasan de ${LIMITE_COLUMNAS} columnas y se partirían al pegarse:`);
    for (const l of largas) console.error(`  ${l.largo} col — ${l.linea}`);
    console.error("  (una carpeta cuyo nombre no deja armar un alias corto. Renómbrala o acorta su ruta.)");
    process.exit(2);
  }

  const decl = declararCobertura({ cobertura: mapa, hasta, legibilidadMedida: hayPdftotext });
  const html = renderPaginaCobertura({ decl, plan, hoy: HOY, ledgerLeido, enBandeja, mediciones: medicionesDelPlan(plan) });
  const salida = args.salida || rutaHogar(join("output", "cobertura.html"), raiz);
  tomarHogarParaEscribir([salida], "cargar.pagina", "cargar");
  mkdirSync(dirname(salida), { recursive: true });
  writeFileSync(salida, html);
  const rel = relative(process.cwd(), salida);
  console.log(`cargar pagina: escrito ${rel.startsWith("..") ? resolve(salida) : rel} (local, sin red, gitignored)`);
  // La frase de cobertura se calla en el mismo caso en que la página la calla: sin ledger dice
  // "0 de N cargados", que es la mentira exacta que la banda roja de la página desarma. Dos
  // superficies del mismo mapa no pueden tener dos políticas sobre el mismo número.
  if (ledgerLeido) console.log(`  ${decl.frase}`);
  else console.log("  ⚠ sin ledger: ningún mes puede figurar como cargado. La página lo DICE y calla el porcentaje — un 0% ahí sería falso.");
  if (args.abrir) {
    const abridor = process.platform === "darwin" ? "open" : "xdg-open";
    try { execFileSync(abridor, [resolve(salida)], { stdio: "ignore" }); }
    catch { console.log(`  (no pude abrirla solo; ábrela a mano: ${salida})`); }
  }
  process.exit(0);
}

// --- Salida ------------------------------------------------------------------
const MARCA = { cargado: "✓", "en-disco": "⧗", falta: "·" };

// El plan se arma acá sólo para saber QUÉ mes pendiente se puede medir y cuál está detenido (y
// por qué): el mapa de arriba no cambia, y la métrica de meses cargados tampoco.
const planEstado = planDeCarga({ archivos: archivos.map((a) => ({ ...a, ingerido: shasIngeridos.has(a.sha) })) });
const medidasEstado = medicionesDelPlan(planEstado);
const detenidoPor = new Map(planEstado.detenidos.map((d) => [claveDeMes(d.cuenta, d.periodo), d.motivoTrasElOcr || d.motivo]));

console.log(`cargar — cobertura documental al ${HOY}`);
console.log(`  exigible POR CUENTA: corte + ${MARGEN_PUBLICACION_DIAS} d de publicación · sin corte ligado: cierre de mes + ${MARGEN_PUBLICACION_DIAS} d (hoy: hasta ${hasta})`);
console.log("  ✓ cargado en el ledger  ·  ⧗ en disco SIN cargar  ·  · ni siquiera bajado");
if (mapa.total.enDisco) {
  console.log("  bajo cada ⧗, el FILL RATE por lado de su lectura en dry-run: una MEDICIÓN, no un veredicto");
}
console.log("");

let sinMedir = 0;
for (const c of mapa.cuentas) {
  const linea = c.filas.map((f) => MARCA[f.estado]).join("");
  const img = c.ilegibles ? `  ⚠ ${c.ilegibles} de imagen` : "";
  // De dónde sale la exigencia de ESTA cuenta, dicho en su renglón: «por calendario» no es
  // «por corte», y confundirlos es leer un hueco que el banco quizá no emitió todavía.
  const exige = c.via === "corte"
    ? `exigible hasta ${c.exigibleHasta} (corte día ${c.corte}${c.desfase === 1 ? " del mes SIGUIENTE a la etiqueta" : ""})`
    : `exigible hasta ${c.exigibleHasta} (sin corte ligado: cierre de mes + ${MARGEN_PUBLICACION_DIAS} d)`;
  console.log(`  ${c.cuenta.padEnd(24)} ${c.desde} → ${c.hasta}  ${linea}`);
  console.log(`  ${" ".repeat(24)} ${c.cargados} cargado(s) · ${c.enDisco} en disco · ${c.faltan} sin bajar${img}`);
  console.log(`  ${" ".repeat(24)} ${exige}`);
  // La convención de etiqueta, cuando NO es la de siempre: dicho con cuántos estados la midieron.
  if (c.desfase === 1) {
    console.log(`  ${" ".repeat(24)} su etiqueta nombra el mes CUBIERTO (medido en ${c.desfaseMedidoEn} estado(s) del ledger)`);
  }
  // Lo que AÚN NO se exige, dicho en vez de callado: no entra al denominador.
  if (c.siguiente) console.log(`  ${" ".repeat(24)} ${textoDeSiguiente(c.siguiente)}`);
  for (const f of c.filas.filter((x) => x.estado === "en-disco")) {
    const k = claveDeMes(c.cuenta, f.periodo);
    if (medidasEstado.has(k)) {
      const med = medidasEstado.get(k);
      if (!med) sinMedir++;
      imprimirMedicion(med, "    ", `⧗ ${f.periodo}  `);
    } else {
      // Un detenido no se mide: la ingesta lo pararía antes del cuadre. Se dice por qué.
      console.log(`    ⧗ ${f.periodo}  no se mide [${detenidoPor.get(k) || "fuera-del-plan"}]`);
    }
  }
}

if (!mapa.cuentas.length) console.log("  (no hay ningún PDF con periodo detectable bajo data/estados_cuenta/)");

const pct = pctCobertura(mapa.total);
console.log("");
console.log(`  TOTAL: ${mapa.total.cargados}/${mapa.total.exigibles} meses cargados` +
  `${pct == null ? "" : ` (${pct.toFixed(1)}%)`} · ${mapa.total.enDisco} en disco · ${mapa.total.faltan} sin bajar`);

// Los tres avisos que cambian qué hay que hacer mañana. Cada uno es un tipo de trabajo
// distinto, y meterlos en un solo "faltan N" haría que se confundan.
if (medidasEstado.size) {
  console.log("");
  imprimirGlosa();
  if (sinMedir) console.log(`  ${sinMedir} pendiente(s) sin medir todavía:  ${COMANDO_MEDIR}`);
}
if (mapa.total.ilegibles) {
  console.log("");
  console.log(`  ⚠ ${mapa.total.ilegibles} archivo(s) en disco son PDF de IMAGEN (capa de texto vacía).`);
  console.log("    Están bajados y NO se pueden ingerir con el lector actual. Necesitan OCR.");
}
if (mapa.sinPeriodo.length) {
  console.log("");
  console.log(`  ⚠ ${mapa.sinPeriodo.length} archivo(s) sin periodo detectable en el nombre — no entran al mapa.`);
  console.log("    No se les inventa un mes. Se arregla renombrando con YYYY-MM adentro.");
}
if (mapa.ingeridosSinArchivo.length) {
  console.log("");
  console.log(`  ⚠ ${mapa.ingeridosSinArchivo.length} documento(s) ingerido(s) cuyo archivo ya no está en disco:`);
  for (const r of mapa.ingeridosSinArchivo) console.log(`      ${r.institucion} ${r.periodo}`);
  console.log("    No es un error, pero ya no se pueden re-verificar contra su fuente.");
}
if (enBandeja) {
  console.log("");
  console.log(`  ⚠ ${enBandeja} archivo(s) esperando en _bandeja/ — sin clasificar, fuera del mapa.`);
  console.log("    Se reparten con: node scripts/ordenar-estados.mjs");
}
if (mapa.total.cuentasPorCalendario) {
  console.log("");
  console.log(`  ⚠ ${mapa.total.cuentasPorCalendario} cuenta(s) sin día de corte ligado: exigen desde el cierre de su mes + ${MARGEN_PUBLICACION_DIAS} d,`);
  console.log("    una COTA (el corte no puede caer después) que llega tarde si la cuenta corta antes.");
  console.log("    El corte vive en tarjeta.corte y se liga por tarjeta.institucion = la carpeta;");
  console.log("    una cuenta de débito no tiene corte.");
}
if (!hayPdftotext) {
  console.log("");
  console.log("  (sin pdftotext: no pude medir si los PDFs tienen capa de texto — columna de imagen en '?')");
}
