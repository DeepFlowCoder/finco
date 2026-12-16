#!/usr/bin/env node
// categorizar — categoriza el ledger (SPEC-finanzas§categorización; v4 en el recibo 0236).
//
// Lee las transacciones del ledger sqlite, las categoriza con las CUATRO capas de
// `lib/categorizacion-ledger.mjs` (taxonomía con contrato de lado → reglas locales del capitán →
// par de traspasos y ligadura MSI → overrides por linea_hash), escribe la capa derivada
// `categorizacion` y reporta COBERTURA% (por conteo y por DINERO, por lado) + conteos por
// categoría. NUNCA montos ni descripciones (salvo `--sin-categoria`, que lista a TU terminal).
//
// Uso:
//   node scripts/categorizar.mjs [--db <ruta>] [--taxonomy <ruta>] [--local <ruta>] \
//        [--reclasificaciones <ruta>] [--min-cobertura <0-100>] [--dry-run]
//   node scripts/categorizar.mjs --sin-categoria [--top N]
//   node scripts/categorizar.mjs … --json      (el CONTRATO para la app local, SPEC-app-local§4)
//   node scripts/categorizar.mjs … --aplicado <ruta>   (D9: registra la huella de lo aplicado)
//
// `--local` = las reglas del capitán (default `data/categorizacion-local.json`, gitignored; se
// escriben con `node scripts/categorizacion-local.mjs` o `sh ops/categorias.sh`).
//
// LEAK-SAFE: categorías + conteos + cobertura% (métrica). Exit 1 = taxonomía o archivo local
// inválidos, override a una categoría inexistente, o cobertura < umbral (fail-closed).
//
// `--json` (SPEC-app-local§4, PR 1): el MISMO acto con su acuse como DATO, una sola línea JSON por
// stdout (`{version, ok, motivo?, …}`), para que la app lo lea sin parsear prosa. Lleva lo mismo que
// el texto —conteos, porcentajes, categorías, meses— y NADA más: ni montos ni descripciones. Los
// rechazos siguen diciéndose por stderr con las mismas palabras, y además viajan como
// `{ok:false, motivo}`. Sin `--json` la salida es la de siempre, byte a byte. No va con
// `--sin-categoria` (esa lista lleva descripciones y es para TU terminal).
//
// `--aplicado <ruta>` (SPEC-app-local§0 D9, PR 3; recibo 0335): DESPUÉS de escribir la capa, registra
// en ese archivo (0600, atómico) la huella de los tres JSON que ESTA corrida leyó —tus reglas, tus
// correcciones y la taxonomía—, para que la app diga si hay algo pendiente de aplicar
// (`lib/categorizacion-aplicado.mjs`). Las huellas son de los bytes leídos, no de un instante
// después. No va con `--dry-run` ni con `--sin-categoria` (no escriben la capa: no hay qué registrar).
// Sin la bandera no se registra nada. Lo pasan `sh ops/categorias.sh aplicar` y la app.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { cruceDeAmbiguedad, lineasDeAmbiguedad } from "./lib/ambiguedad-categoria.mjs";
import {
  openLedger, abrirLedgerLectura, migrate, leerTransacciones, leerMovimientosParaEstructura, convencionesPorInstitucion,
  leerDetallesDeTransferencia, leerTerminaciones, leerParticipantes, insertCategorizacion, exigirEscrituraSegura,
} from "./lib/ledger.mjs";
import { normalizarStore } from "./lib/reclasificacion.mjs";
import { validarLocal, RUTA_LOCAL } from "./lib/categorizacion-local.mjs";
import { categorizarLedger, coberturaPorLado } from "./lib/categorizacion-ledger.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { registrarInvocacionEscritura } from "./lib/escritura-real.mjs";
import { shaDeTexto, escribirJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { registroDeAplicado } from "./lib/categorizacion-aplicado.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const MIGRATIONS = join(HERE, "..", "db", "migrations");

// LISTA BLANCA de banderas. Antes cualquier `--loquesea` se guardaba sin usarse y el CLI
// seguía como si nada: una bandera mal tecleada salía con exit 0 y un resultado que NO era el
// pedido. Lo que no está acá se RECHAZA nombrado (exit 2).
const BANDERAS = new Set(["aplicado", "db", "dry-run", "json", "local", "min-cobertura", "reclasificaciones", "sin-categoria", "taxonomy", "top"]);
// El acuse JSON lleva su versión: un campo que se va es un cambio de contrato.
const VERSION_ACUSE = 1;
// Se mira ANTES de parsear: un rechazo del propio parseo también tiene que llegar como dato.
const JSON_PEDIDO = process.argv.slice(2).includes("--json");
/** Sale con `codigo`; con `--json`, además deja el motivo como dato en stdout. */
function rechazar(codigo, motivo, extra = {}) {
  if (JSON_PEDIDO) console.log(JSON.stringify({ version: VERSION_ACUSE, ok: false, motivo, ...extra }));
  process.exit(codigo);
}
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--sin-categoria") out.sinCat = true;
    else if (a === "--json") out.json = true;
    else if (a.startsWith("--")) {
      if (!BANDERAS.has(a.slice(2))) { console.error(`categorizar: ${mensajeBanderaDesconocida(a, BANDERAS)}`); rechazar(2, "bandera-desconocida"); }
      out[a.slice(2)] = argv[++i];
    }
    else {
      console.error(`categorizar: argumento no reconocido: ${a}`);
      rechazar(2, "argumento-no-reconocido");
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (!args.dryRun && !args.sinCat) registrarInvocacionEscritura("categorizar");
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const minCobertura = args["min-cobertura"] != null ? Number(args["min-cobertura"]) : 0;
if (args.aplicado != null && (args.dryRun || args.sinCat)) {
  console.error("categorizar: --aplicado registra lo que se ESCRIBIÓ: no va con --dry-run ni con --sin-categoria");
  rechazar(2, "aplicado-sin-escritura");
}
// La huella de los BYTES que esta corrida lee (D9): la del archivo un instante después podría ser otra.
const huellas = { local: null, store: null, taxonomia: null };

let tax;
try {
  const bytes = readFileSync(taxPath);
  tax = JSON.parse(bytes.toString("utf8"));
  huellas.taxonomia = shaDeTexto(bytes);
} catch {
  console.error(`categorizar: taxonomía no legible o no-JSON: ${taxPath}`);
  rechazar(2, "taxonomia-ilegible");
}
const v = validarTaxonomia(tax);
if (!v.ok) {
  console.error(`categorizar: RECHAZADO — taxonomía inválida: [${v.errores.join(", ")}]`);
  rechazar(1, "taxonomia-invalida", { errores: v.errores });
}

// EL GUARD DE AMBIGÜEDAD TIENE QUE SEGUIR APUNTANDO A ALGO — y las dos formas de
// desalinearse NO son la misma, así que no reciben la misma respuesta.
//
//  · FANTASMA (la regla declarada ambigua ya no está en la taxonomía). El freno queda MOOT,
//    no roto: por esa regla ya no puede entrar nada mal. Y es exactamente lo que pasa cuando
//    el capitán CIERRA el hueco bien —le da su propia categoría al ahorro y saca `retiro` de
//    `gasto.efectivo`—, así que abortar acá sería la herramienta bloqueando su propio arreglo.
//    Se AVISA fuerte y con nombre; el que obliga a limpiar el código es el test de la suite,
//    en la mesa de revisión, no su terminal a las once de la noche.
//  · SIN-CORROBORADOR (la ambigua quedó como ÚNICA regla de su categoría). Eso sí hace daño
//    hoy: cada match caería a pendiente y la categoría entera desaparecería de los reportes
//    sin que nadie la borrara. Se RECHAZA, con la misma dureza que un override a una categoría
//    inexistente: no se categoriza a medias.
const amb = cruceDeAmbiguedad(tax);
if (amb.sinCorroborador.length) {
  console.error("categorizar: RECHAZADO — [ambiguedad-sin-corroborador] una categoría quedaría inalcanzable:");
  for (const c of amb.sinCorroborador) console.error(`    ${c} — su única regla es la declarada ambigua: TODO match caería a pendiente`);
  console.error("  Arréglalo en scripts/lib/ambiguedad-categoria.mjs (REGLAS_AMBIGUAS), no acá.");
  rechazar(1, "ambiguedad-sin-corroborador", { categorias: amb.sinCorroborador });
}
if (amb.fantasma.length) {
  console.error("categorizar: ⚠ [ambiguedad-fantasma] el guard de reglas ambiguas quedó apuntando al vacío:");
  for (const f of amb.fantasma) console.error(`    ${f} — esa regla ya no está en la taxonomía; el freno no puede morder`);
  console.error("  Si cerraste el hueco, saca la entrada de scripts/lib/ambiguedad-categoria.mjs (REGLAS_AMBIGUAS).");
  console.error("  Se sigue: por esa regla ya no puede entrar nada mal clasificado.");
}

// LAS DECLARACIONES LOCALES DEL CAPITÁN (D2): `data/categorizacion-local.json`, gitignored.
// Ausente es normal (todavía no declaró nada) y SE DICE; ilegible o inválido se RECHAZA: no se
// categoriza a medias con media declaración suya.
const localPath = rutaHogar(args.local || RUTA_LOCAL);
let reglasLocales = [];
let viviendaMensual = null;
let cuentasPropias = [];
let nombresPropios = [];
let localPresente = false;
if (existsSync(localPath)) {
  let raw;
  try {
    const bytes = readFileSync(localPath);
    huellas.local = shaDeTexto(bytes);
    raw = JSON.parse(bytes.toString("utf8"));
  } catch {
    console.error(`categorizar: RECHAZADO — [local-ilegible] ${localPath} no es JSON válido.`);
    rechazar(1, "local-ilegible");
  }
  const vl = validarLocal(raw, tax);
  if (!vl.ok) {
    console.error(`categorizar: RECHAZADO — [local-invalido] ${localPath}: [${vl.errores.join(", ")}]`);
    console.error("  Revísalo con:  node scripts/categorizacion-local.mjs ver");
    rechazar(1, "local-invalido", { errores: vl.errores });
  }
  reglasLocales = vl.reglas;
  viviendaMensual = vl.vivienda;
  cuentasPropias = vl.cuentasPropias;
  nombresPropios = vl.nombresPropios;
  localPresente = true;
}

// --- Overrides manuales: lo que el titular corrigió a mano GANA sobre todo lo demás ---------------
// Se aplican AL FINAL (`categorizacion-ledger.mjs`), nunca antes: si fuera al revés, una regla
// nueva podría pisar una corrección explícita, que es justo lo contrario de lo que quiere alguien
// que se sentó a corregir. La clave es `linea_hash`, no el `id`: los ids se reasignan al
// re-ingerir un estado y las correcciones apuntarían a filas que ya no existen.
const storePath = args.reclasificaciones || rutaHogar("data/reclasificaciones.json");
let store = { version: 1, overrides: [] };
if (existsSync(storePath)) {
  try {
    const bytes = readFileSync(storePath);
    huellas.store = shaDeTexto(bytes);
    store = normalizarStore(JSON.parse(bytes.toString("utf8")));
  } catch {
    console.error(`categorizar: RECHAZADO — [store-corrupto] ${storePath} no es JSON válido.`);
    console.error("  No se recategoriza a medias: tus correcciones se perderían sin aviso.");
    rechazar(1, "store-corrupto");
  }
}

// UNA composición para los dos caminos (escribir y --sin-categoria): las cuatro capas en su orden.
function componer(db) {
  const texto = leerTransacciones(db);
  const movimientos = leerMovimientosParaEstructura(db);
  const res = categorizarLedger({
    texto, movimientos, tax, reglasLocales, viviendaMensual, convenciones: convencionesPorInstitucion(db), store,
    detalles: leerDetallesDeTransferencia(db), tarjetas: leerTerminaciones(db), cuentasPropias,
    nombresPropios, participantes: leerParticipantes(db).map((p) => p.nombre),
  });
  return { texto, movimientos, res };
}

// --sin-categoria: camino de SÓLO LECTURA (no migra, no escribe). Lista lo que quedó sin
// categoría, ordenado por PESO EN DINERO — porque ahí está la palanca: la cobertura por CONTEO
// halaga (muchos movimientos chicos), la cobertura por DINERO es la que dice si podés confiar en
// un reporte de gastos. Y va POR LADO: lo que sale y lo que entra son dos poblaciones, y lado a
// lado en una sola cifra se leen como la misma.
// Las descripciones salen a TU terminal y a ningún otro lado.
if (args.sinCat && args.json) {
  console.error("categorizar: --json no va con --sin-categoria: esa lista lleva descripciones y es para TU terminal");
  rechazar(2, "json-con-sin-categoria");
}
if (args.sinCat) {
  const db0 = abrirLedgerLectura(dbPath);
  const { res: r0, movimientos } = componer(db0);
  const desc = new Map(db0.prepare("SELECT id, descripcion, monto_centavos FROM transaccion").all().map((r) => [r.id, r]));
  const lados = coberturaPorLado(r0.asignaciones, movimientos, tax);
  const sin = r0.asignaciones.filter((a) => a.categoria === tax.sin_categoria)
    .map((a) => ({ ...desc.get(a.id), porDeclarar: Boolean(a.ladoContradicho) })).filter((r) => r.monto_centavos < 0);
  const top = Number(args.top || 30);
  const fmt = (x) => (x == null ? "—" : `${x.toFixed(1)}%`);
  console.log(`categorizar --sin-categoria: ${sin.length} movimiento(s) de salida sin categoría`);
  console.log(`  cobertura por CONTEO          : ${r0.cobertura}%  (los dos lados)`);
  console.log(`  cobertura por DINERO · cargos : ${fmt(lados.cargos.pct)}   <-- la que importa`);
  console.log(`  cobertura por DINERO · abonos : ${fmt(lados.abonos.pct)}`);
  console.log(`\n  top ${top} por peso en dinero (a TU terminal; · = POR DECLARAR: su única regla contradice el lado):`);
  sin.sort((a, b) => Math.abs(b.monto_centavos) - Math.abs(a.monto_centavos)).slice(0, top)
    .forEach((r, i) => console.log(`  ${String(i + 1).padStart(3)}.${r.porDeclarar ? "·" : " "}${r.descripcion}`));
  process.exit(0);
}

// EL CAMINO DE LECTURA NO MIGRA NI TOCA EL LIBRO (hallazgo 2026-10-06): `--dry-run` y
// `--sin-categoria` abren en SÓLO LECTURA. Sólo el camino que ESCRIBE (`insertCategorizacion`)
// migra y exige volumen apto. Un `--dry-run` sobre un libro sin migrar lee con los lectores
// degradables y no le aplica un solo ALTER.
const db = args.dryRun ? abrirLedgerLectura(dbPath) : openLedger(dbPath);
if (!args.dryRun) { exigirEscrituraSegura(db, "categorizar"); migrate(db, MIGRATIONS); }
// D9: la capa ya está escrita; el registro dice con QUÉ se escribió. Si no se pudo registrar, la
// capa sigue escrita y se dice: la app verá «sin registro» o el viejo, nunca un «al día» falso.
function registrarAplicado() {
  if (args.dryRun || !args.aplicado) return false;
  try {
    escribirJsonPrivado(args.aplicado, registroDeAplicado(huellas, new Date().toISOString()));
    return true;
  } catch {
    console.error(`categorizar: ⚠ [registro-aplicado-no-escrito] la capa se escribió, pero el registro de lo aplicado no (${args.aplicado})`);
    return false;
  }
}
const { texto: rows, res } = componer(db);
if (rows.length === 0) {
  const registro_aplicado = registrarAplicado();
  if (args.json) console.log(JSON.stringify({ version: VERSION_ACUSE, ok: true, vacio: true, dry_run: Boolean(args.dryRun), total: 0, registro_aplicado }));
  else console.log("categorizar: (vacío) — 0 transacciones en el ledger");
  process.exit(0);
}
const ov = res.overrides;

// Un override a una categoría que ya no existe NO se traga en silencio: sería una
// corrección evaporada, y nadie la nota hasta que el tablero miente.
if (ov.invalidos.length) {
  console.error(`categorizar: RECHAZADO — [override-a-categoria-inexistente] ${ov.invalidos.length} corrección(es) apuntan a categorías que ya no están en la taxonomía:`);
  for (const o of ov.invalidos) console.error(`    ${o.categoria}  (hash ${o.linea_hash.slice(0, 8)}…)`);
  console.error("  Arregla la taxonomía o quita esas correcciones: node scripts/reclasificar.mjs --quitar <hash>");
  rechazar(1, "override-a-categoria-inexistente", { invalidos: ov.invalidos.length });
}

const asignaciones = res.asignaciones;
// Los pendientes se cuentan DESPUÉS de los overrides y de las reglas locales: una corrección tuya
// ya resolvió ese movimiento, y seguir pidiéndote una declaración por algo que ya declaraste es la
// forma más barata de que una advertencia se vuelva ruido y dejes de leerla.
const motivosAmbiguos = res.ambiguos;

if (!args.dryRun) {
  for (const a of asignaciones) insertCategorizacion(db, a.id, a);
}
const registroAplicado = registrarAplicado();

// Con `--json` el texto se calla y el MISMO acuse sale como dato al final; sin él, `log` ES
// `console.log` y la salida es la de siempre.
const log = args.json ? () => {} : console.log;
const detalle = Object.entries(res.porCategoria)
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  .map(([cat, n]) => `${cat}=${n}`)
  .join(" ");
const porDeclarar = Object.values(res.porDeclarar).reduce((x, n) => x + n, 0);
log(
  `categorizar: cobertura=${res.cobertura}% (${res.categorizadas}/${res.total})` +
    `${res.sinCategoria ? ` sin-categoria=${res.sinCategoria}` : ""}` +
    // Los pendientes se dicen APARTE aunque vivan dentro de `sin-categoria`: "ninguna regla la
    // reconoció" y "una regla la reconoció y no alcanza" son dos estados, y el segundo tiene
    // dueño y camino. Sumarlos en un solo número los vuelve invisibles.
    `${motivosAmbiguos.length ? ` (de esas, ${motivosAmbiguos.length} pendiente(s) de tu declaración)` : ""}` +
    `${args.dryRun ? " [dry-run]" : ""}`,
);
const lados = coberturaPorLado(asignaciones, leerMovimientosParaEstructura(db), tax);
log(`  por DINERO: cargos ${lados.cargos.pct ?? "—"}% · abonos ${lados.abonos.pct ?? "—"}%`);
log(`  por categoría: ${detalle}`);
log("  (conteos + cobertura%; cero montos, cero descripciones)");
for (const linea of lineasDeAmbiguedad(motivosAmbiguos)) log(linea);
if (porDeclarar) {
  // EL CONTRATO DE LADO (recibo 0236): estas filas tenían UNA regla y esa regla es del lado
  // contrario. No se las mete en ningún lado: quedan POR DECLARAR, nombradas.
  log(`  ${porDeclarar} movimiento(s) POR DECLARAR: su única regla es del lado contrario (un cargo no es ingreso, un abono no es gasto):`);
  for (const [c, n] of Object.entries(res.porDeclarar).sort((a, b) => b[1] - a[1])) log(`      ${String(n).padStart(4)}  lado-contradicho:${c}`);
}
const e = res.estructura;
log(`  estructura: ${e.paresAplicados} fila(s) por PAR de traspaso (de ${e.pares} pares con unicidad mutua) · ${e.ligadas} parcialidad(es) MSI ligadas a su diferimiento (${e.cubiertos} de ${e.diferimientos} diferimientos cubiertos; ${e.sinLigar} sin ligar siguen siendo gasto)`);
const d = e.destino;
if (d?.conDetalle) {
  // EL DESTINO de una transferencia de salida (recibo 0328): sólo conteos. Sin detalle leído en el
  // libro estas líneas no salen (la salida de siempre, byte a byte).
  log(`  destino: ${d.conDetalle} transferencia(s) de salida traen debajo a dónde fueron:`);
  log(`      ${d.aTarjeta} a tu tarjeta (pago a deuda) · ${d.aCuentaPropia} a tu cuenta (traspaso) · ${d.porConcepto} por su concepto`);
  // A TI MISMO por el beneficiario (recibo 0329). Sin un nombre completo del hogar no decide, y se dice.
  if (d.nombresConocidos) {
    log(`      ${d.aTiMismo} a ti mismo (por tu nombre)`);
    if (d.parecidos) log(`      ${d.parecidos} de los de un tercero se parece(n) a tu nombre sin serlo: no se adivina (si eres tú como lo escribe otro banco: sh ops/categorias.sh nombre-propio)`);
  } else {
    log("      a ti mismo: no sé tu nombre completo — decláralo con sh ops/categorias.sh nombre-propio");
  }
  if (d.piernas) log(`      ${d.piernas} entrada(s) del mismo pago o traspaso, movida(s) con su salida`);
  if (d.aTarjeta + d.aCuentaPropia) log(`      de esas a tu tarjeta o tu cuenta, ${d.porLectura.ocr} con la terminación leída por OCR`);
  if (d.aTercero) log(`      ${d.aTercero} a un tercero: siguen POR DECLARAR; en la pantalla de grupos van por destinatario (sh ops/app.sh abrir)`);
  if (d.sinDestino) log(`      ${d.sinDestino} sin destino que decida: transferencia de salida, el banco no dice a quién`);
  if (d.ambiguos) log(`      ${d.ambiguos} con una terminación que es de tu tarjeta Y de una cuenta declarada: no se decide`);
  if (d.yaConCategoria) log(`      ${d.yaConCategoria} ya tenían categoría (tu regla, tu corrección o la taxonomía): no se tocan`);
}
if (d?.nombresConocidos) {
  // LAS ENTRADAS desde ti mismo (recibo 0329): tu nombre en la descripción de un abono por transferencia.
  log(`  ${d.entradasPropias} entrada(s) desde ti mismo (por tu nombre): traspaso, no ingreso`);
  if (d.entradasParecidas) log(`      ${d.entradasParecidas} se parece(n) a tu nombre sin serlo: siguen como ingreso`);
  if (d.entradasSinDiscriminar) log(`      ${d.entradasSinDiscriminar} en una cuenta donde TODAS las entradas por transferencia llevan tu nombre (el banco imprime a quién llega): no se decide`);
  for (const linea of lineasDeDiagnosticoDeEntradas(d.diagnosticoEntradas)) log(linea);
}

// POR QUÉ las demás entradas con tu nombre no se movieron (recibo 0330): sólo conteos, ids de categoría
// y el origen (taxonomía, tu regla #n, tu corrección, la capa que la reclamó). Jamás una descripción.
function lineasDeDiagnosticoDeEntradas(dx) {
  if (!dx) return [];
  const n = (x) => x.propio + x.parecido;
  const desglose = (mapa) => Object.entries(mapa)
    .flatMap(([origen, porCat]) => Object.entries(porCat).map(([cat, x]) => ({ origen, cat, x })))
    .sort((a, b) => n(b.x) - n(a.x) || a.origen.localeCompare(b.origen) || a.cat.localeCompare(b.cat))
    .map(({ origen, cat, x }) => `          ${String(n(x)).padStart(4)}  ${origen} · ${cat}${x.parecido ? `  (${x.parecido} sólo se parece(n))` : ""}`);
  const t = dx.conTuNombre;
  const out = [`      tu nombre en la descripción de un abono: ${t.propio} lo llevan · ${t.parecido} se parece(n) — por qué no se movieron (sólo conteos):`];
  if (!n(t)) out.push("        ninguna descripción de un abono lleva tu nombre: no está donde se busca");
  const ya = desglose(dx.conCategoria);
  if (ya.length) out.push("        ya tenían categoría, no se mueven (origen · categoría):", ...ya);
  const otra = desglose(dx.reclamadas);
  if (otra.length) out.push("        ya las reclamó otra capa como pierna de un traspaso (origen · categoría):", ...otra);
  out.push(`        en otro campo: ${dx.conDetalle} abono(s) con detalle de transferencia en el libro · ${dx.nombreSoloEnDetalle} con tu nombre sólo ahí (esos se mueven si nadie los reclamó)`);
  return out;
}
if (localPresente) {
  const n = res.local.capturas.reduce((x, k) => x + k, 0);
  log(`  reglas locales: ${reglasLocales.length} regla(s) tuya(s), ${n} movimiento(s) — ${res.local.capturas.map((k, i) => `#${i + 1}=${k}`).join(" ")}`);
  const muertas = res.local.capturas.map((k, i) => (k === 0 ? `#${i + 1}` : null)).filter(Boolean);
  if (muertas.length) log(`  ⚠ regla(s) local(es) que no capturan NADA: ${muertas.join(" ")} — revisa texto, lado, institución o importes`);
  const v = res.vivienda;
  if (v) {
    // La regla del TOTAL MENSUAL (recibo 0237): qué meses resolvió y cuáles quedan por declarar.
    const meses = (e) => v.meses.filter((m) => m.estado === e).map((m) => m.mes).join(" ");
    log(`  vivienda por total mensual: ${v.resueltos} mes(es) resuelto(s) · ${v.ambiguos} ambiguo(s) · ${v.sinCombinacion} sin combinación → ${v.aVivienda} a vivienda, ${v.aEfectivo} retiro(s) a efectivo`);
    if (v.ambiguos) log(`      ambiguos (más de una combinación cabe; no se clasifica): ${meses("ambiguo")}`);
    if (v.sinCombinacion) log(`      sin combinación (deciden tus reglas por importe y la taxonomía): ${meses("sin-combinacion")}`);
    log("      por mes: node scripts/categorizacion-local.mjs ver");
  }
} else {
  log(`  reglas locales: no hay ${localPath} — tus reglas (renta, mantenimiento, cuentas propias) todavía no se aplican.`);
  log("      Para declararlas:  sh ops/categorias.sh ver");
}
if (ov.aplicados) log(`  ${ov.aplicados} de esas categorías vienen de una corrección tuya (regla='manual'), no de la taxonomía.`);
if (ov.noEncontrados.length) log(`  ${ov.noEncontrados.length} corrección(es) apuntan a transacciones que no están en el ledger (¿estado retirado?). Se conservan.`);

const bajoUmbral = res.cobertura < minCobertura;
if (args.json) {
  const v = res.vivienda;
  console.log(JSON.stringify({
    version: VERSION_ACUSE,
    ok: !bajoUmbral,
    ...(bajoUmbral ? { motivo: "cobertura-bajo-umbral" } : {}),
    dry_run: Boolean(args.dryRun),
    escrito: !args.dryRun,
    total: res.total,
    categorizadas: res.categorizadas,
    sin_categoria: res.sinCategoria,
    cobertura: res.cobertura,
    min_cobertura: minCobertura,
    por_dinero: { cargos: lados.cargos.pct, abonos: lados.abonos.pct },
    por_categoria: res.porCategoria,
    pendientes: motivosAmbiguos.length,
    ambiguos: motivosAmbiguos.reduce((m, x) => ({ ...m, [x]: (m[x] || 0) + 1 }), {}),
    por_declarar: res.porDeclarar,
    estructura: res.estructura,
    local: localPresente ? { presente: true, reglas: reglasLocales.length, capturas: res.local.capturas } : { presente: false },
    vivienda: v ? {
      resueltos: v.resueltos, ambiguos: v.ambiguos, sinCombinacion: v.sinCombinacion, aVivienda: v.aVivienda, aEfectivo: v.aEfectivo,
      meses: v.meses.map((m) => ({ mes: m.mes, estado: m.estado })),
    } : null,
    overrides: { aplicados: ov.aplicados, no_encontrados: ov.noEncontrados.length },
    ambiguedad_fantasma: amb.fantasma,
    registro_aplicado: registroAplicado,
  }));
}

if (bajoUmbral) {
  console.error(`categorizar: cobertura ${res.cobertura}% < umbral ${minCobertura}% — fail-closed (exit 1)`);
  process.exit(1);
}
process.exit(0);
