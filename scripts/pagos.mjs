#!/usr/bin/env node
// pagos — la vista «Pagos y deuda» como DATO (SPEC-tablero§14): el `ModeloPagos` que la terminal
// y (desde el PR 3) la pantalla leen. Un solo juez, N superficies.
//
// SÓLO LECTURA: el libro se abre `readOnly`, no se migra y no se escribe (`lib/pagos-disco.mjs`).
//
// Uso:
//   node scripts/pagos.mjs [--db <ruta>] [--hoy AAAA-MM-DD]
//       RESUMEN leak-safe: veredicto, compuertas y el CENSO de celdas (cuántas con dato, cuántas
//       como hueco y por qué). Conteos y motivos: ni un monto ni una etiqueta.
//   node scripts/pagos.mjs --json [--montos]
//       El modelo entero. SIN montos por default (`proyectarSinMontos`: se OMITE cada `centavos`
//       y viaja `valor_visible:false`); `--montos` los incluye, a TU terminal.
//   node scripts/pagos.mjs --html <ruta> [--montos]
//       La PÁGINA (`lib/pagos-pantalla.mjs`) volcada a un archivo — OPT-IN (SPEC-tablero§14-H, D8):
//       la vista vive en RAM y por default no se escribe. ENMASCARADA salvo `--montos`. La ruta
//       pasa por `permisoDeSalida` ANTES de abrir el libro: una ruta que git podría rastrear, o un
//       ENLACE, se rechaza nombrado y sin escribir un byte (`lib/salida-segura.mjs`).
//       With the bridge to the parents' shared book on this Mac, the page also says per sibling what they owe you
//       («Por cobrar») and what you owe them («Por pagar»), read from that book through its own command.
//
//   node scripts/pagos.mjs --para-declarar
//       Lo que `ops/pagos.sh declarar` muestra ANTES de preguntar (ENMIENDA 2026-10-07 a
//       SPEC-finanzas§calendario-pagos): el nivel elegido y si el plan pudo CALCULAR lo que sobra
//       para deuda al mes. La CIFRA va SÓLO a tu pantalla (`/dev/tty`, `lib/pantalla.mjs`); por
//       stdout salen nivel, origen y motivos. Exit 0 = hay calculado · 4 = el plan no lo pudo
//       calcular (el motivo se dice).
//
//   node scripts/pagos.mjs --pagos-hechos
//       «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): las marcas con su estado DERIVADO (número, deuda,
//       fecha, tipo, estado). Los MONTOS, sólo a tu pantalla (`/dev/tty`); por stdout, ni uno.
//   node scripts/pagos.mjs --por-pagar                  la lista numerada de lo que se puede marcar
//   node scripts/pagos.mjs --por-pagar-item <n>         `entidad<TAB>etiqueta<TAB>tipos` (para el guion)
//   node scripts/pagos.mjs --mostrar-monto --entidad <e> --etiqueta <x> --tipo minimo|pngi|previsto
//       El monto que el modelo YA PREVÉ, sólo a `/dev/tty`, para confirmarlo sin reteclearlo. Exit 0 =
//       se mostró · 3 = sin terminal (no se muestra: confirmar lo que no se vio no es confirmar) ·
//       4 = el modelo no tiene ese número (el motivo se dice).
//
//   --raiz <dir>  la raíz bajo la que vive `data/estados_cuenta/` para la COBERTURA (default: la
//       del repo). Existe para que las pruebas no lean `data/`: el mismo recurso que `tablero --raiz`.
//
// Exit: 0 ok · 2 uso, libro ausente o salida RECHAZADA · 3 el modelo no cumple el contrato
// (rechazo NOMBRADO).

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { leerModeloPagos } from "./lib/pagos-disco.mjs";
import { leerVistaDelPuente } from "./lib/puente-cliente.mjs";
import { glosaDeMotivo } from "./lib/pagos-modelo.mjs";
import { proyectarSinMontos, censoDeCeldas } from "./lib/pagos-contrato.mjs";
import { renderPagos } from "./lib/pagos-pantalla.mjs";
import { juzgarSalida, escribirSalidaSegura } from "./lib/salida-segura.mjs";
import { escribirEnPantalla } from "./lib/pantalla.mjs";
import { resumenDeMarcas, montoDelModelo, porPagarDelModelo } from "./lib/pago-hecho.mjs";
import { efectoQueAgrega } from "./lib/pagos-palabras.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// LISTA BLANCA de banderas (recibo 0099): lo que no está acá se RECHAZA nombrado (exit 2). Un
// `--bd` tragado caería al libro por default con exit 0 y salida de aspecto normal.
const BANDERAS = new Set([
  "db", "hoy", "json", "montos", "raiz", "html", "para-declarar",
  // «ya lo pagué» (SPEC-finanzas§pago-hecho): leer marcas, la lista de lo por pagar y el monto previsto
  "pagos-hechos", "por-pagar", "por-pagar-item", "mostrar-monto", "entidad", "etiqueta", "tipo",
]);
const BOOLEANAS = new Set(["json", "montos", "para-declarar", "pagos-hechos", "por-pagar", "mostrar-monto"]);

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { console.error(`pagos: argumento no reconocido: ${a}`); process.exit(2); }
    const k = a.slice(2);
    if (!BANDERAS.has(k)) { console.error(`pagos: ${mensajeBanderaDesconocida(a, BANDERAS)}`); process.exit(2); }
    if (BOOLEANAS.has(k)) { out[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined) { console.error(`pagos: --${k} espera un valor`); process.exit(2); }
    out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const hoy = args.hoy || hoyLocal();
if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy)) { console.error("pagos: --hoy debe ser YYYY-MM-DD"); process.exit(2); }
if (args.montos && !args.json && !args.html) { console.error("pagos: --montos sólo tiene sentido con --json o --html (el resumen no imprime montos)"); process.exit(2); }
if (args["para-declarar"] && (args.json || args.html || args.montos)) { console.error("pagos: --para-declarar es su propia salida: sin --json, --html ni --montos"); process.exit(2); }
if (args.json && args.html) { console.error("pagos: --json y --html son dos salidas: elige una"); process.exit(2); }

// LA SALIDA SE JUZGA ANTES DE ABRIR EL LIBRO: una negativa no deja rastro ni toca el ledger.
const RAIZ = join(HERE, "..");
if (args.html) {
  const j = juzgarSalida(args.html, RAIZ);
  if (!j.ok) rechazarSalida(j.motivo);
}
function rechazarSalida(motivo) {
  console.error(`pagos: RECHAZADO [${motivo}] — la página no se escribió (cero bytes).`);
  console.error("  la página lleva cifras REALES: sólo se escribe donde git no la puede rastrear (p. ej. output/, gitignored).");
  if (motivo === "salida-es-symlink") console.error("  la salida es un ENLACE: se juzgaría una ruta y se escribiría en otra.");
  process.exit(2);
}

const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
// EL MISMO ARMADO que la pantalla de sesión (`leerModeloPagos`, `lib/pagos-disco.mjs`): dos
// superficies, un modelo.
// The parents' shared book (FC-Entry 153) is read only for the page the administrator writes for themselves: the summary
// and --json can be piped on, and the book's names and positions never ride there.
const puente = args.html ? await leerVistaDelPuente({ hogarDir: rutaHogar("data/hogar") }) : null;
const leido = leerModeloPagos({ dbPath, raiz: args.raiz || RAIZ, hoy, puente });
if (!leido.ok && leido.motivo === "libro-ausente") { console.error(`pagos: no encuentro el ledger en ${dbPath}`); process.exit(2); }
if (!leido.ok && leido.motivo === "sin-modelo-del-hogar") {
  console.error("pagos: el ledger no tiene el modelo del hogar todavía (corre onboarding-modelo primero).");
  process.exit(2);
}
// EL CONTRATO SE CUMPLE O NO SE IMPRIME NADA. Un modelo que no valida no se dibuja «con lo que
// haya»: se nombra cada rechazo (ruta + motivo, ni un valor) y se sale ≠ 0.
if (!leido.ok) {
  console.error(`pagos: [modelo-invalido] ${leido.errores.length} rechazo(s) del contrato:`);
  for (const e of leido.errores.slice(0, 20)) console.error(`  ${e.ruta}: ${e.motivo}`);
  process.exit(3);
}
const modelo = leido.modelo;

if (args["para-declarar"]) process.exit(paraDeclarar(modelo));
if (args["pagos-hechos"]) process.exit(listarPagosHechos(modelo));
if (args["por-pagar"]) process.exit(listarPorPagar(modelo));
if (args["por-pagar-item"] != null) process.exit(itemPorPagar(modelo, args["por-pagar-item"]));
if (args["mostrar-monto"]) process.exit(mostrarMonto(modelo, args));

if (args.json) {
  // Por `write` con su callback, NO `console.log` + `process.exit`: hacia una TUBERÍA la escritura es
  // asíncrona, y salir en seco corta el JSON a los 64 KB (medido cuando el modelo v3 pasó ese tamaño:
  // el lector recibía un JSON truncado). Se sale cuando el último byte se entregó.
  await new Promise((listo) => process.stdout.write(`${JSON.stringify(args.montos ? modelo : proyectarSinMontos(modelo), null, 2)}\n`, listo));
  process.exit(0);
}

if (args.html) {
  // La terminal dice DÓNDE y CON QUÉ cara; jamás una cifra. El juicio se repite al escribir:
  // entre la primera mirada y ésta pudo aparecer un enlace.
  const r = escribirSalidaSegura(args.html, renderPagos(modelo, { montos: !!args.montos }), { raiz: RAIZ });
  if (!r.ok) rechazarSalida(r.motivo);
  console.log(`pagos: página escrita en ${r.ruta} (${args.montos ? "CON montos: no la compartas" : "montos OCULTOS"})`);
  process.exit(0);
}

// ── RESUMEN leak-safe: conteos, estados y motivos. Ni un monto, ni una etiqueta. ──
const m = proyectarSinMontos(modelo);
const marca = { confiable: "✓", "sin-datos": "⊘", "no-confiable": "⚠" };
const comp = (k) => `${marca[k.estado] ?? "?"} ${k.estado}${k.n_faltan ? ` (${k.desglose})` : ""}`;
const v = m.veredicto;
const cabe = v.cabe === true ? "CABE" : v.cabe === false ? "⚠ NO CABE" : "· sin veredicto";

console.log(`pagos: hoy ${m.hoy} · modelo v${m.version} (cumple el contrato)`);
console.log(`  cobertura: ${m.cobertura.nivel} — ${m.cobertura.frase}`);
// De dónde salió lo disponible (ENMIENDA 2026-10-07): un veredicto con lo CALCULADO lo dice.
const origenDisp = v.disponible_origen === "calculado" ? `${v.cabe == null ? " · disponible" : ""} por lo calculado (nivel ${v.nivel_calculado.nombre})`
  : v.disponible_origen === "declarado" ? `${v.cabe == null ? " · disponible" : ""} por lo declarado` : ` · disponible [${v.disponible.motivo}]`;
console.log(`  veredicto ${v.mes}: ${cabe}${origenDisp} [${v.motivo}] · compuerta ${comp(v.compuerta)}`);
console.log(`    ${v.n_cortes} corte(s) en el mes · ${v.n_ciegos} sin monto` +
  (v.alcance_completo ? "" : ` · ALCANCE PARCIAL: ${v.sin_fecha.length} deuda(s) sin fecha de pago`));
const a = m.agenda;
console.log(`  agenda (${a.ventana_dias} días): ${a.eventos.length} evento(s)` +
  (a.encimados.length ? ` · ${a.encimados.length} día(s) con límites encimados` : "") +
  ` · ${a.sin_fecha.length} sin fecha · compuerta ${comp(a.compuerta)}`);
const porEstado = {};
for (const f of m.fichas) porEstado[f.compuerta.estado] = (porEstado[f.compuerta.estado] ?? 0) + 1;
const uniones = {};
for (const f of m.fichas) if (!f.union.ok) uniones[f.union.motivo] = (uniones[f.union.motivo] ?? 0) + 1;
console.log(`  fichas: ${m.fichas.length} tarjeta(s) · ` +
  Object.entries(porEstado).map(([e, n]) => `${marca[e] ?? "?"} ${e} ${n}`).join(" · ") +
  (Object.keys(uniones).length ? ` · sin unión con sus estados: ${Object.entries(uniones).map(([mo, n]) => `${mo} ${n}`).join(" · ")}` : ""));
console.log(`  préstamos: ${m.prestamos.length} · necesarios: ${m.necesarios.length} · reembolsos: ${m.reembolsos.estado}` +
  // El cruce contra el CONTRATO (§documentos-6): cuántas mensualidades calculadas difieren de la del contrato.
  (m.prestamos.some((p) => p.cruce_contrato === "distinta") ? ` · ≠ ${m.prestamos.filter((p) => p.cruce_contrato === "distinta").length} mensualidad(es) distinta(s) del contrato` : ""));
// Las PRIMAS del horizonte (§documentos-6): con fecha, y NO suman a lo exigido (son necesario).
{
  const primas = m.veredicto.meses.flatMap((x) => x.primas ?? []);
  if (primas.length) console.log(`  primas de seguro con fecha: ${primas.length} (necesario: no suman a lo exigido)`);
}
// «ya lo pagué»: conteos por estado y las ALERTAS nombradas (deuda y estado, jamás un monto).
{
  const r = resumenDeMarcas(m.pagos_hechos.map((x) => ({ ...x, carril: null })));
  if (r.n) {
    console.log(`  pagos marcados: ${r.vivas} viva(s) · declarados ${r.por_estado.declarado} · confirmados ${r.confirmados.estado + r.confirmados.actividad}` +
      ` · sin documento ${r.por_estado["sin-carril"]} · ⚠ alertas ${r.alertas.length}` + (r.por_estado.retirado ? ` · retiradas ${r.por_estado.retirado}` : ""));
    for (const x of r.alertas) console.log(`    ⚠ #${x.id} ${x.entidad} ${x.etiqueta} (${x.mes}): ${x.estado}`);
  }
}
const h = m.plan.horizonte;
console.log(`  plan: compuerta ${comp(m.plan.compuerta)} · orden ${m.plan.orden.ok ? "declarado" : `[${m.plan.orden.motivo}]`}` +
  ` · línea de tiempo: ${h.libre_en ? `libre en ${h.libre_en}${h.por_lo_que_se_sabe ? " (por lo que se sabe)" : ""}` : `[${h.motivo}]`}` +
  ` · abono extra ${h.supuestos[0]?.origen ?? "sin número"}`);

// El MODO AHORRO (PR-2): el nivel, los escenarios y la recomendación, en palabras — meses y
// direcciones, jamás un monto.
const pr = m.plan.presupuesto;
const par = pr.parametros;
console.log(`  modo ahorro: nivel ${par.nivel.nombre} (${par.nivel.pct} %, ${par.nivel.fuente === "declarado" ? `declarado desde ${par.nivel.desde}` : "por defecto"})` +
  ` · mixto ${par.pct_mixto_necesario.pct} % y sin categoría ${par.pct_sincat_necesario.pct} % necesario` +
  (pr.motivo ? ` · presupuesto [${pr.motivo}]` : ` · gasto medido en ${pr.ventana.n} mes(es) completos`));
const ad = pr.capacidad.a_deuda;
console.log(`    sobra para deuda al mes: ${ad.estado === "sin-dato" ? `el plan no lo pudo calcular [${ad.motivo}]` : `calculado${ad.motivo ? ` [${ad.motivo}]` : ""}`}` +
  (par.nivel.fuente === "declarado" ? "" : " · nivel por defecto: elígelo con sh ops/presupuesto.sh declarar"));
for (const e of m.plan.escenarios) {
  const ords = e.ordenes.map((o) => `${o.clave} ${o.libre_en ? `libre en ${o.libre_en}` : `[${o.motivo}]`}`).join(" · ");
  console.log(`    ${e.elegido ? "★" : " "} ${e.nombre.padEnd(11)} ${e.motivo ? `[${e.motivo}]` : ords}${e.por_lo_que_se_sabe && !e.motivo ? " (por lo que se sabe)" : ""}`);
}
const ca = m.plan.recomendacion.costo_alternativa;
const dir = { mas: "más", menos: "menos" };
console.log(`  recomendado: ${m.plan.recomendacion.marcada ? "abono fijo de compromiso al marcado, avalancha a las tarjetas, luego los demás préstamos, al final el resto del marcado" : "avalancha a las tarjetas, luego los préstamos (no hay deuda marcada)"}` +
  (ca.motivo ? ` · la alternativa no se compara [${ca.motivo}]`
    : ` · la alternativa (el marcado primero) cuesta ${ca.interes_direccion === "igual" ? "el mismo interés" : `${dir[ca.interes_direccion]} interés`} y ${ca.meses_direccion === "igual" ? "el mismo mes" : `${ca.meses} mes(es) ${dir[ca.meses_direccion]}`}`));

const censo = censoDeCeldas(m);
console.log(`\n  celdas: ${censo.total} · con dato ${censo.con_dato} · como hueco ${censo.sin_dato}`);
console.log(`    por clase: ${Object.entries(censo.por_estado).map(([e, n]) => `${e} ${n}`).join(" · ")}`);
for (const [motivo, n] of Object.entries(censo.por_motivo).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))) {
  console.log(`    ${String(n).padStart(4)}  ${motivo} — ${glosaDeMotivo(motivo) ?? "(sin glosa)"}`);
}
console.log("\n  (conteos, estados y motivos; el modelo entero con --json, los montos con --json --montos en TU terminal)");
process.exit(0);

/**
 * Lo que el capitán ve en `ops/pagos.sh declarar` antes de decidir si fija algo a mano. Por stdout:
 * nivel, origen y motivos (leak-safe). Las CIFRAS —lo calculado y lo ya declarado— sólo a su
 * pantalla. No decide nada: lee el modelo, que ya juzgó.
 */
function paraDeclarar(m) {
  const k = m.plan.presupuesto.capacidad;
  const nv = k.nivel;
  const v = m.veredicto;
  const ab = m.plan.horizonte.supuestos[0] ?? null;
  console.log(`   nivel de ajuste: ${nv.nombre} (${nv.pct} %, ${nv.fuente === "declarado" ? "elegido por ti" : "por defecto"})`);
  if (nv.fuente !== "declarado") {
    console.log("   ⚠ no has elegido nivel: el cálculo usa el");
    console.log("   moderado. Elígelo con:");
    console.log("     sh ops/presupuesto.sh declarar");
  }
  if (k.a_deuda.estado === "sin-dato") {
    console.log(`   el plan NO lo pudo calcular [${k.a_deuda.motivo}]:`);
    console.log(`   ${glosaDeMotivo(k.a_deuda.motivo) ?? k.a_deuda.motivo}`);
    return 4;
  }
  const dinero = (c) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100);
  const lineas = [`   sobra para deuda al mes (calculado): ${dinero(k.a_deuda.centavos)}`];
  if (v.disponible_origen === "declarado") lineas.push(`   ${v.mes} ya declarado a mano: ${dinero(v.disponible.centavos)}`);
  if (ab?.origen === "declarado") lineas.push(`   abono extra ya declarado: ${dinero(ab.valor.centavos)}`);
  const r = escribirEnPantalla(lineas.join("\n"));
  console.log(r.ok ? "   (las cifras salen sólo en tu pantalla)" : "   (sin terminal: la cifra calculada no se muestra)");
  if (k.a_deuda.motivo) console.log(`   ⚠ [${k.a_deuda.motivo}] ${glosaDeMotivo(k.a_deuda.motivo) ?? ""}`);
  const usa = (o) => (o ? `lo ${o}` : "nada (hueco)");
  console.log(`   hoy el veredicto usa ${usa(v.disponible_origen)}; el abono extra, ${usa(ab?.origen)}.`);
  return 0;
}

/** Pesos para TU pantalla (`/dev/tty`). Declaración de función: se usa antes de esta línea. */
function pesosMx(c) { return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(c / 100); }

/**
 * «YA LO PAGUÉ»: las marcas con su estado DERIVADO. Por stdout, número · deuda · fecha · tipo · estado
 * (leak-safe); los montos, sólo a tu pantalla. Exit 0.
 */
function listarPagosHechos(m) {
  const ph = m.pagos_hechos;
  if (!ph.length) {
    console.log("   no hay pagos marcados.");
    console.log("   márcalo con: sh ops/pagos.sh pague");
    return 0;
  }
  for (const x of ph) {
    console.log(`   #${x.id} ${x.entidad} ${x.etiqueta}`);
    console.log(`      pagado el ${x.fecha} · ${x.tipo} · ${x.estado}${x.por ? ` (${x.por})` : ""}`);
    // A retired mark's state sentence is not printed here, so its effect line is its only sentence.
    const conGlosa = x.alerta || x.estado === "sin-carril";
    if (conGlosa) console.log(`      ${x.glosa}`);
    const efecto = conGlosa ? efectoQueAgrega(x) : x.efecto_glosa;
    if (efecto) console.log(`      ${efecto}`);
  }
  const r = escribirEnPantalla(ph.map((x) => `   #${x.id} ${x.etiqueta}: ${pesosMx(x.monto.centavos)}`).join("\n"));
  console.log(r.ok ? "   (los montos salen sólo en tu pantalla)" : "   (sin terminal: los montos no se muestran)");
  return 0;
}

/** Lo que se puede marcar, numerado: la MISMA lista que la app (`porPagarDelModelo`). */
function porPagar(m) {
  return porPagarDelModelo(m).map((x) => ({
    ...x, cuando: x.entidad === "tarjeta" ? (x.cuando ?? "sin día de pago") : `mes ${x.cuando}`,
  }));
}

function listarPorPagar(m) {
  const lista = porPagar(m);
  if (!lista.length) { console.log("   no hay deudas en el modelo."); return 4; }
  lista.forEach((x, i) => console.log(`   ${i + 1}) ${x.entidad} ${x.etiqueta} · ${x.cuando}`));
  return 0;
}

/** `entidad<TAB>etiqueta<TAB>tipos` del renglón n (1..). Fuera de rango: exit 2. */
function itemPorPagar(m, n) {
  const lista = porPagar(m);
  const i = /^\d+$/.test(String(n)) ? Number(n) - 1 : -1;
  if (i < 0 || i >= lista.length) { console.error(`pagos: no hay un renglón ${n} (son ${lista.length})`); return 2; }
  const x = lista[i];
  console.log([x.entidad, x.etiqueta, x.tipos.join(",")].join("\t"));
  return 0;
}

/**
 * El monto que el modelo YA PREVÉ para ese tipo (`montoDelModelo`), SÓLO a tu pantalla: reteclear un
 * número que el modelo tiene es el dedazo que el carril de atestiguar existe para no cometer (0108).
 */
function mostrarMonto(m, a) {
  const r = montoDelModelo(m, { entidad: a.entidad, etiqueta: a.etiqueta, tipo: a.tipo });
  if (!r.ok) {
    console.log(`   el modelo no tiene ese número [${r.motivo}]:`);
    console.log(`   ${glosaDeMotivo(r.motivo) ?? r.motivo}. Tecléalo (tipo otro).`);
    return 4;
  }
  const e = escribirEnPantalla(`   ${a.tipo} de ${a.etiqueta}: ${pesosMx(r.centavos)}${r.estado === "declarado" ? " (declarado)" : ""}`);
  if (!e.ok) { console.log("   sin terminal: el monto no se muestra, y lo que no se vio no se confirma."); return 3; }
  return 0;
}
