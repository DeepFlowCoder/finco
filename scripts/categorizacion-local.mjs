#!/usr/bin/env node
// categorizacion-local — escribir y revisar las reglas LOCALES del capitán (D2, recibo 0236).
//
// Uso:
//   node scripts/categorizacion-local.mjs ver [--textos]
//   node scripts/categorizacion-local.mjs agregar --texto <t> --categoria <id> --lado <cargo|abono|ambos>
//        (--institucion <carpeta> ... | --debito) [--importe <pesos> ...] [--nota <txt>] [--confirmar]
//   node scripts/categorizacion-local.mjs quitar (--n <N> | --vivienda | --cuenta <N> | --nombre <N>) [--confirmar]
//   node scripts/categorizacion-local.mjs cuenta-propia [--institucion <carpeta>] [--nota <txt>]
//        [--confirmar]                       < (línea 1: la terminación, 4 o 5 dígitos)
//   node scripts/categorizacion-local.mjs nombre-propio [--participante <etiqueta>] [--nota <txt>]
//        [--confirmar]                       < (línea 1: tu nombre completo, como lo imprime el banco)
//   node scripts/categorizacion-local.mjs vivienda (--institucion <carpeta> ... | --debito)
//        [--min-retiros N] [--max-retiros N] [--texto-retiro <t>] [--texto-transferencia <t>]
//        [--nota <txt>] [--confirmar]        < (línea 1: total al mes en pesos; línea 2: tolerancia)
//   (todos aceptan --db <ruta> --local <ruta> --taxonomy <ruta>)
//
// `vivienda` declara la regla del TOTAL MENSUAL (`lib/vivienda-mensual.mjs`, recibo 0237). EL TOTAL
// Y LA TOLERANCIA ENTRAN POR STDIN, JAMÁS POR ARGV: una bandera `--total` dejaría la cifra en el
// historial del shell y a la vista en `ps`. No existe esa bandera, a propósito.
//
// `cuenta-propia` declara una CUENTA TUYA por la terminación que el estado imprime debajo de una
// transferencia de salida (recibo 0328; D3: si el dinero vuelve o se ahorra, es traspaso, no gasto).
// La terminación entra por STDIN, como el total. `--institucion` = la carpeta del ledger donde vive
// esa cuenta, si vive ahí (entonces también la entrada del mismo traspaso deja de ser ingreso); sin
// ella, la cuenta está fuera del ledger. Simula qué cambiaría (sólo conteos) antes de `--confirmar`.
//
// `nombre-propio` declara TU NOMBRE COMPLETO como lo imprime un banco (recibo 0329): una transferencia de
// salida a ese nombre, o una entrada cuya descripción te nombra, es traspaso. El nombre entra por STDIN
// (jamás por argv) y JAMÁS sale: ni en la simulación, ni en `ver`, ni con `--textos`. Se ata a un
// participante del modelo (`--participante <etiqueta>`; sin ella, el único que haya).
//
// El atajo que cabe en la terminal del capitán es `sh ops/categorias.sh` (pregunta campo por
// campo; así los importes no quedan en el historial del shell).
//
// ESCRIBE UN SOLO ARCHIVO: `data/categorizacion-local.json` (gitignored, 0600), y SÓLO con
// `--confirmar`. Sin esa palabra, `agregar` y `quitar` SIMULAN contra el ledger y no tocan nada:
// cuántos movimientos capturaría la regla, a qué categoría se los quita y cuántos por mes (una
// regla de renta o de mantenimiento tiene que capturar ~uno por mes; verlo es la confirmación).
// No escribe en el ledger: para que la regla surta efecto, `node scripts/categorizar.mjs`.
//
// LEAK-SAFE por default: categorías, lados, carpetas y CONTEOS. Ni el texto de una regla (puede
// ser el nombre de alguien) ni un importe salen, salvo `ver --textos`, que es para TU terminal.
//
// LOS ACTOS VIVEN EN `lib/acciones/` (SPEC-app-local§2): `reglas.mjs` (ver · agregar · quitar) y
// `vivienda.mjs` (declarar · quitar). Este CLI conserva su parseo, sus mensajes y su `--confirmar`;
// la simulación, el juicio y la escritura (0600, atómica, con la huella comprobada) son las MISMAS
// funciones que llamará la pantalla.
//
// Exit: 0 ok · 1 regla o archivo inválido · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerLectura, tablaExiste, convencionesPorInstitucion } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { RUTA_LOCAL, localVacio, validarLocal } from "./lib/categorizacion-local.mjs";
import { palabrasDeNombre } from "./lib/destino-transferencia.mjs";
import { lineasDeMeses, TOLERANCIA_DEFAULT_CENTAVOS } from "./lib/vivienda-mensual.mjs";
import { normalizarStore } from "./lib/reclasificacion.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { leerJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { armarInsumos, leerLedger, GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import * as reglas from "./lib/acciones/reglas.mjs";
import * as accionesVivienda from "./lib/acciones/vivienda.mjs";
import * as cuentasPropias from "./lib/acciones/cuentas-propias.mjs";
import * as nombresPropios from "./lib/acciones/nombres-propios.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NOMBRE = "categorizacion-local";

// LISTA BLANCA (AGENTS.md «Banderas de CLI»). Las REPETIBLES acumulan: con `out[k] = v` declarar
// dos importes guardaría el segundo y tiraría el primero EN SILENCIO (lección de calendario-pagos).
const BANDERAS = new Set(["categoria", "confirmar", "cuenta", "db", "debito", "hoy", "importe", "institucion", "lado", "local", "max-retiros", "min-retiros", "n", "nombre", "nota", "participante", "taxonomy", "texto", "texto-retiro", "texto-transferencia", "textos", "vivienda"]);
const BOOLEANAS = new Set(["confirmar", "debito", "textos", "vivienda"]);
const REPETIBLES = new Set(["importe", "institucion"]);

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const k = a.slice(2);
    if (!BANDERAS.has(k)) { console.error(`${NOMBRE}: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    if (BOOLEANAS.has(k)) { out[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) { console.error(`${NOMBRE}: --${k} pide un valor`); process.exit(2); }
    if (REPETIBLES.has(k)) (out[k] ||= []).push(v); else out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const sub = args._[0];
if (!["ver", "agregar", "quitar", "vivienda", "cuenta-propia", "nombre-propio"].includes(sub)) {
  console.error(`${NOMBRE}: subcomando: ver | agregar | quitar | vivienda | cuenta-propia | nombre-propio`);
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const localPath = rutaHogar(args.local || RUTA_LOCAL);
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const HOY = args.hoy || hoyLocal();

let tax;
try { tax = JSON.parse(readFileSync(taxPath, "utf8")); } catch { console.error(`${NOMBRE}: taxonomía ilegible: ${taxPath}`); process.exit(2); }
const vt = validarTaxonomia(tax);
if (!vt.ok) { console.error(`${NOMBRE}: taxonomía inválida: [${vt.errores.join(", ")}]`); process.exit(1); }

// La huella de lo leído viaja con el archivo: si alguien lo escribe entre la simulación y el
// `--confirmar` de esta misma corrida, la escritura se niega en vez de pisarlo.
let shaLocal = null;
function leerLocal() {
  const l = leerJsonPrivado(localPath);
  if (!l.existe) return localVacio();
  shaLocal = l.sha;
  if (!l.ok) { console.error(`${NOMBRE}: RECHAZADO — [local-ilegible] ${localPath} no es JSON válido`); process.exit(1); }
  const raw = l.valor;
  const v = validarLocal(raw, tax);
  if (!v.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [local-invalido] ${localPath}: [${v.errores.join(", ")}]`);
    console.error("  Arregla o quita esas reglas antes de agregar otra (quitar --n <N>).");
    process.exit(1);
  }
  return raw;
}

function abrirLedger() {
  if (!existsSync(dbPath)) return null;
  const db = abrirLedgerLectura(dbPath);
  if (!tablaExiste(db, "transaccion")) return null;
  return db;
}

// Tus overrides, para que la simulación vea lo mismo que `categorizar`. Ilegible ⇒ se simula sin
// ellos (lo rechaza `categorizar` al aplicar).
function storeDelArbol() {
  if (!existsSync(rutaHogar("data/reclasificaciones.json"))) return null;
  try { return normalizarStore(JSON.parse(readFileSync(rutaHogar("data/reclasificaciones.json"), "utf8"))); } catch { return null; }
}

const local = leerLocal();
const viviendaDeclarada = local.vivienda_mensual ?? null;

// Los insumos de las acciones: el archivo leído (con su huella) y, si se pide, el ledger.
function insumosCon(db) {
  return armarInsumos({
    tax, local, store: db ? storeDelArbol() : null, ledger: db ? leerLedger(db) : null,
    rutas: { local: localPath }, shas: { local: shaLocal }, hoy: HOY,
  });
}

// Escribe el plan simulado en ESTA corrida. Una negativa (el archivo cambió debajo) se dice y sale 1.
function escribir(acto, plan) {
  const acuse = acto.aplicar(plan, { token: plan.token });
  if (!acuse.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd());
    process.exit(1);
  }
}

// Las cuentas de débito del ledger (convención `activo`), para `--debito`.
function carpetasDeDebito(db) {
  const r = reglas.carpetasDeDebito(db ? convencionesPorInstitucion(db) : null);
  if (r.motivo === "sin-ledger") { console.error(`${NOMBRE}: --debito necesita el ledger (${dbPath}) para saber cuáles son tus cuentas de débito`); process.exit(2); }
  if (!r.ok) { console.error(`${NOMBRE}: el ledger no declara ninguna cuenta de débito (convención activo)`); process.exit(2); }
  return r.carpetas;
}

const pesos = (c) => (c / 100).toLocaleString("es-MX", { maximumFractionDigits: 2 });
// La regla de vivienda en una línea: parámetros, sin el total.
function lineaDeVivienda(v) {
  return `vivienda por TOTAL MENSUAL · tolerancia ±${pesos(v.tolerancia_centavos)} pesos · ${v.min_retiros}..${v.max_retiros} retiros + 1 transferencia · ${v.instituciones.length} carpeta(s)${v.declarada_en ? ` · declarada ${v.declarada_en}` : ""}`;
}

if (sub === "ver") {
  console.log(`${NOMBRE}: ${local.reglas.length} regla(s) en ${localPath}${existsSync(localPath) ? "" : " (todavía no existe)"}`);
  const insVer = insumosCon(abrirLedger());
  const e = reglas.ver(insVer);
  const cap = e.capturas;
  local.reglas.forEach((r, i) => {
    const imp = Array.isArray(r.importes_centavos) ? ` · ${r.importes_centavos.length} importe(s)` : "";
    const n = cap ? ` · captura ${cap[i]}` : "";
    console.log(`  #${i + 1}  → ${r.categoria}  · lado ${r.lado} · ${r.instituciones.join(", ")}${imp}${n}`);
    if (args.textos) console.log(`        texto: «${r.texto}»${r.nota ? `   nota: ${r.nota}` : ""}`);
  });
  if (!local.reglas.length) console.log("  (ninguna) — para declarar la renta, el mantenimiento o una cuenta propia: sh ops/categorias.sh");
  if (viviendaDeclarada) {
    console.log(`  ${lineaDeVivienda(viviendaDeclarada)}`);
    if (args.textos) console.log(`        retiro: «${viviendaDeclarada.texto_retiro}»   transferencia: «${viviendaDeclarada.texto_transferencia}»${viviendaDeclarada.nota ? `   nota: ${viviendaDeclarada.nota}` : ""}`);
    if (e.meses) for (const l of lineasDeMeses(e.meses)) console.log(`      ${l}`);
  } else {
    console.log("  vivienda por total mensual: no declarada — sh ops/categorias.sh vivienda");
  }
  // Las cuentas tuyas (recibo 0328): la terminación sólo con --textos.
  (local.cuentas_propias ?? []).forEach((c, i) => {
    console.log(`  cuenta propia #${i + 1} → mecanica.traspaso-propio · ${c.institucion ?? "fuera del ledger"}${c.declarada_en ? ` · declarada ${c.declarada_en}` : ""}`);
    if (args.textos) console.log(`        termina en ${c.terminacion}${c.nota ? `   nota: ${c.nota}` : ""}`);
  });
  // Tus nombres (recibo 0329): JAMÁS el nombre ni la etiqueta, ni con --textos; el participante, por su número.
  (local.nombres_propios ?? []).forEach((n, i) => {
    const k = insVer.ledger ? nombresPropios.numeroDeParticipante(insVer.ledger.participantes, n.participante) : null;
    const de = k ? `de tu participante #${k}` : insVer.ledger ? "de un participante que el modelo ya no tiene" : "(sin ledger: participante sin comprobar)";
    console.log(`  nombre propio #${i + 1} → mecanica.traspaso-propio · ${de} · ${palabrasDeNombre(n.nombre).length} palabras${n.declarada_en ? ` · declarada ${n.declarada_en}` : ""}`);
  });
  if (!args.textos && (local.reglas.length || viviendaDeclarada || local.cuentas_propias?.length)) console.log("  (los textos no se imprimen; para verlos en TU terminal: --textos)");
  process.exit(0);
}

if (sub === "quitar" && args.vivienda) {
  const plan = accionesVivienda.quitar.simular(accionesVivienda.quitar.ver(insumosCon(null)));
  if (!plan.ok) { console.log(`${NOMBRE}: no hay regla de vivienda por total mensual que quitar`); process.exit(0); }
  console.log(`${NOMBRE}: quitar la ${lineaDeVivienda(plan.declarada)}`);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(accionesVivienda.quitar, plan);
  console.log(`  ✓ quitada. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

if (sub === "quitar" && args.cuenta != null) {
  const n = Number(args.cuenta);
  const plan = cuentasPropias.quitar.simular(cuentasPropias.quitar.ver(insumosCon(abrirLedger())), { n });
  if (!plan.ok) { console.error(`${NOMBRE}: --cuenta tiene que ser un número de cuenta propia (1..${(local.cuentas_propias ?? []).length})`); process.exit(2); }
  console.log(`${NOMBRE}: quitar la cuenta propia #${n}`);
  lineaDeCambios(plan.efecto);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(cuentasPropias.quitar, plan);
  console.log(`  ✓ quitada. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

if (sub === "quitar" && args.nombre != null) {
  const n = Number(args.nombre);
  const plan = nombresPropios.quitar.simular(nombresPropios.quitar.ver(insumosCon(abrirLedger())), { n });
  if (!plan.ok) { console.error(`${NOMBRE}: --nombre tiene que ser un número de nombre propio (1..${(local.nombres_propios ?? []).length})`); process.exit(2); }
  console.log(`${NOMBRE}: quitar el nombre propio #${n}`);
  lineaDeCambios(plan.efecto);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(nombresPropios.quitar, plan);
  console.log(`  ✓ quitado. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

if (sub === "cuenta-propia") cuentaPropia();
if (sub === "nombre-propio") nombrePropio();

if (sub === "quitar") {
  const n = Number(args.n);
  const plan = reglas.quitar.simular(reglas.quitar.ver(insumosCon(null)), { n });
  if (!plan.ok) { console.error(`${NOMBRE}: --n tiene que ser un número de regla (1..${local.reglas.length})`); process.exit(2); }
  const r = plan.regla;
  console.log(`${NOMBRE}: quitar #${n} → ${r.categoria} · lado ${r.lado}`);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(reglas.quitar, plan);
  console.log(`  ✓ quitada. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

if (sub === "vivienda") vivienda();

// --- agregar ---
const db = abrirLedger();
let instituciones = args.institucion || [];
if (args.debito) instituciones = [...new Set([...instituciones, ...carpetasDeDebito(db)])].sort();
const leidos = reglas.importesDeTexto(args.importe);
if (!leidos.ok) { console.error(`${NOMBRE}: RECHAZADO — [importe-invalido] un --importe no es un monto en pesos positivo (p. ej. 1234.50)`); process.exit(1); }
const importes = leidos.importes;
const estadoAgregar = reglas.agregar.ver(insumosCon(db));
const plan = reglas.agregar.simular(estadoAgregar, { texto: args.texto, categoria: args.categoria, lado: args.lado, instituciones, importes_centavos: importes, nota: args.nota });
const regla = plan.regla;
const err = plan.ok ? [] : plan.errores;
if (err.length) {
  console.error(`${NOMBRE}: RECHAZADO — la regla no entra: [${err.join(", ")}]`);
  if (err.includes("lado-contradice-categoria")) console.error("  Un cargo no puede ir a una categoría de ingreso ni un abono a una de gasto (contrato de lado).");
  if (err.includes("categoria-solo-override")) console.error(`  ${regla.categoria} se asigna fila por fila (override), no con una regla: node scripts/reclasificar.mjs --marcar ${regla.categoria}`);
  process.exit(1);
}
console.log(`${NOMBRE}: regla nueva #${local.reglas.length + 1} → ${regla.categoria} · lado ${regla.lado} · ${instituciones.join(", ")}${importes ? ` · ${importes.length} importe(s)` : ""}`);
if (plan.simulacion) {
  const sinMov = plan.sinMovimiento;
  if (sinMov.length) console.log(`  ⚠ carpeta(s) sin un solo movimiento en el ledger: ${sinMov.join(", ")} — ¿está bien escrita?`);
  const s = plan.simulacion;
  const roba = Object.entries(s.roba).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}=${n}`).join(" ");
  console.log(`  capturaría ${s.capturadas} movimiento(s)${s.capturadas ? `; hoy están en: ${roba}` : ""}`);
  const meses = Object.keys(s.porMes).sort();
  if (meses.length) console.log(`  por mes: ${meses.map((m) => `${m}=${s.porMes[m]}`).join(" ")}`);
  if (s.capturadas === 0) console.log("  ⚠ no captura NADA: revisa el texto (tal como lo imprime el banco), el lado, la carpeta o los importes.");
} else {
  console.log(`  (sin ledger en ${dbPath}: no se pudo simular)`);
}
if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
escribir(reglas.agregar, plan);
console.log(`  ✓ guardada en ${localPath}. Para que surta efecto: node scripts/categorizar.mjs`);

// --- cuenta-propia: una CUENTA TUYA por su terminación (recibo 0328) ----------------------------
// Qué cambiaría en el ledger, en conteos `antes→después` (o que no se pudo medir sin ledger).
function lineaDeCambios(efecto) {
  if (efecto == null) { console.log(`  (sin ledger en ${dbPath}: no se pudo simular)`); return; }
  const cs = Object.entries(efecto).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, n]) => `${k}=${n}`);
  console.log(`  respecto de hoy cambiarían: ${cs.length ? "" : "nada"}`);
  for (const c of cs) console.log(`    ${c}`);
}

// La terminación llega por STDIN (línea 1), como el total de vivienda: no queda en el historial.
function cuentaPropia() {
  let entrada = "";
  try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
  const terminacion = entrada.split(/\r?\n/)[0].trim();
  const carpetas = args.institucion || [];
  if (carpetas.length > 1) { console.error(`${NOMBRE}: una cuenta vive en UNA carpeta: --institucion va una vez (o ninguna, si está fuera del ledger)`); process.exit(2); }
  const plan = cuentasPropias.declarar.simular(cuentasPropias.declarar.ver(insumosCon(abrirLedger())), { terminacion, institucion: carpetas[0], nota: args.nota });
  if (!plan.ok) {
    console.error(`${NOMBRE}: RECHAZADO — la cuenta no entra: [${plan.errores.join(", ")}]`);
    if (plan.errores.includes("terminacion-invalida")) console.error("  La terminación llega por stdin (línea 1): los 4 o 5 dígitos con que termina la cuenta, nada más.");
    process.exit(1);
  }
  console.log(`${NOMBRE}: cuenta propia nueva #${plan.numero} → mecanica.traspaso-propio · ${carpetas[0] ?? "fuera del ledger"}`);
  if (!plan.conCarpeta) console.log("  (sin carpeta: sólo la salida; si la cuenta está en el ledger, dile cuál con --institucion)");
  lineaDeCambios(plan.efecto);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(cuentasPropias.declarar, plan);
  console.log(`  ✓ guardada en ${localPath}. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

// --- nombre-propio: TU NOMBRE como lo imprime un banco (recibo 0329) ---------------------------------
// El nombre llega por STDIN (línea 1): no queda en el historial ni en `ps`. Nada de lo que se imprime
// lo lleva: el participante va por su número y la coincidencia en conteos.
function nombrePropio() {
  let entrada = "";
  try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
  const nombre = entrada.split(/\r?\n/)[0].trim();
  const plan = nombresPropios.declarar.simular(nombresPropios.declarar.ver(insumosCon(abrirLedger())), { nombre, participante: args.participante, nota: args.nota });
  if (!plan.ok) {
    if (plan.motivo === "participante-requerido") {
      console.error(`${NOMBRE}: el modelo tiene ${plan.total} participantes: di de quién es con --participante <etiqueta>`);
      process.exit(2);
    }
    console.error(`${NOMBRE}: RECHAZADO — el nombre no entra: [${plan.errores ? plan.errores.join(", ") : plan.motivo}]${plan.glosa ? ` ${plan.glosa}` : ""}`);
    if (plan.errores?.includes("nombre-incompleto")) console.error("  El nombre llega por stdin (línea 1): nombre y apellidos, como lo imprime el banco (dos palabras o más).");
    if (plan.errores?.includes("nombre-repetido")) console.error("  Ese nombre ya está declarado (las mismas palabras, en cualquier orden).");
    process.exit(1);
  }
  console.log(`${NOMBRE}: nombre propio nuevo #${plan.numero} → mecanica.traspaso-propio · de tu participante #${plan.participante}`);
  const c = plan.casa;
  if (c) console.log(`  casa con ${c.salidas} transferencia(s) de salida y ${c.entradas} entrada(s)${c.parecidos ? ` · ${c.parecidos} se parece(n) sin serlo (no se adivina)` : ""}`);
  lineaDeCambios(plan.efecto);
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(nombresPropios.declarar, plan);
  console.log(`  ✓ guardado en ${localPath}. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}

// --- vivienda: la regla del TOTAL MENSUAL ------------------------------------------------------
// El total y la tolerancia llegan por STDIN (línea 1 y 2). Simula SIEMPRE; escribe sólo con
// --confirmar. Lo que imprime: por mes, qué encontró y qué no (estados, conteos, cercanía en
// cubetas), qué movimientos cambiarían de categoría y cómo responde el mismo total a otras
// tolerancias. Ni el total ni un importe.
function vivienda() {
  let entrada = "";
  try { entrada = readFileSync(0, "utf8"); } catch { /* sin stdin */ }
  const [lTotal = "", lTol = ""] = entrada.split(/\r?\n/);
  const montos = accionesVivienda.montosDeTexto(lTotal, lTol);
  if (montos.motivo === "total-invalido") {
    console.error(`${NOMBRE}: RECHAZADO — [total-invalido] el total al mes llega por stdin (línea 1), en pesos positivos (p. ej. 1234.50)`);
    process.exit(1);
  }
  if (!montos.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [tolerancia-invalida] la tolerancia (línea 2 de stdin) es en pesos, 0 o más; vacía = ${pesos(TOLERANCIA_DEFAULT_CENTAVOS)}`);
    process.exit(1);
  }
  const { total_centavos: total, tolerancia_centavos: tol } = montos;
  const db = abrirLedger();
  let instituciones = args.institucion || [];
  if (args.debito) instituciones = [...new Set([...instituciones, ...carpetasDeDebito(db)])].sort();
  const entero = (k) => (args[k] == null ? undefined : Number(args[k]));
  const plan = accionesVivienda.declarar.simular(accionesVivienda.declarar.ver(insumosCon(db)), {
    total_centavos: total, tolerancia_centavos: tol, instituciones,
    texto_retiro: args["texto-retiro"], texto_transferencia: args["texto-transferencia"],
    min_retiros: entero("min-retiros"), max_retiros: entero("max-retiros"), nota: args.nota,
  });
  if (!plan.ok) { console.error(`${NOMBRE}: RECHAZADO — la regla no entra: [${plan.errores.join(", ")}]`); process.exit(1); }
  const v = plan.declaracion;
  console.log(`${NOMBRE}: ${viviendaDeclarada ? "REEMPLAZA la declarada →" : "nueva →"} ${lineaDeVivienda(v)}`);
  if (!plan.simulacion) {
    console.log(`  (sin ledger en ${dbPath}: no se pudo simular)`);
  } else {
    const sim = plan.simulacion;
    const sinMov = sim.sinMovimiento;
    if (sinMov.length) console.log(`  ⚠ carpeta(s) sin un solo movimiento en el ledger: ${sinMov.join(", ")} — ¿está bien escrita?`);
    const r = sim.vivienda;
    for (const l of lineasDeMeses(r.meses)) console.log(`  ${l}`);
    if (!r.meses.length) console.log("  ⚠ ningún mes tiene un retiro ni una transferencia candidata: revisa las carpetas o los textos.");
    console.log(`  resumen: ${r.resueltos} resuelto(s) · ${r.ambiguos} ambiguo(s) · ${r.sinCombinacion} sin combinación → ${r.aVivienda} movimiento(s) a vivienda, ${r.aEfectivo} retiro(s) a efectivo`);
    const cs = Object.entries(sim.cambios).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}=${n}`).join(" ");
    console.log(`  respecto de hoy cambiarían: ${cs || "nada"}`);
    const sens = sim.sensibilidad.map((x) => `±${pesos(x.tolerancia_centavos)} → ${x.resueltos}/${x.ambiguos}/${x.sinCombinacion}`);
    console.log(`  con el MISMO total y otra tolerancia (resueltos/ambiguos/sin combinación): ${sens.join(" · ")}`);
    console.log("  En un mes no resuelto deciden tus reglas por importe y la taxonomía, como hoy.");
    if (r.ambiguos) console.log("  Un mes AMBIGUO se resuelve marcando a mano cuál transferencia es la de vivienda (sh ops/categorias.sh marcar) y volviendo a simular.");
  }
  if (!args.confirmar) { console.log("  (simulación: sin --confirmar no se escribió nada)"); process.exit(0); }
  escribir(accionesVivienda.declarar, plan);
  console.log(`  ✓ guardada en ${localPath}. Para que surta efecto: node scripts/categorizar.mjs`);
  process.exit(0);
}
