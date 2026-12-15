#!/usr/bin/env node
// categorizacion-grupos — la SESIÓN DE GRUPOS (P2 de la categorización): lo que falta, de a un
// grupo, el que más pesa primero.
//
// Uso:
//   node scripts/categorizacion-grupos.mjs sesion [--montos] [--todos]
//   node scripts/categorizacion-grupos.mjs medir [--primeros 13,47]
//   node scripts/categorizacion-grupos.mjs medir --memoria [--umbral 0.75]
//   (los dos aceptan --db <ruta> --local <ruta> --reclasificaciones <ruta> --taxonomy <ruta>
//    --sesion <ruta> --hoy AAAA-MM-DD)
//
// El atajo que cabe en la terminal del capitán es `sh ops/categorias.sh grupos`.
//
// `sesion` presenta los grupos de lo que quedó sin categoría (`lib/grupos-residuo.mjs`: por la
// cabeza del descriptor, o por el importe repetido cuando el banco no imprime a nadie), ORDENADOS
// POR DINERO. Por cada uno muestra cuánto pesa, ejemplos, la regla que se escribiría y lo que esa
// regla capturaría HOY. Contestás con el NÚMERO de la categoría (el sistema no sugiere ninguna),
// Enter para saltarlo, `x` para partirlo (la clave crece una palabra), `?` para ver la lista o `q`
// para salir. Antes de guardar se recompone el ledger entero con la regla nueva —la MISMA
// composición que escribe `categorizar`— y, si le quitaría movimientos a otra categoría, se
// pregunta. Cada respuesta se escribe EN EL ACTO: la regla en `data/categorizacion-local.json` y lo
// saltado o partido en `data/categorizacion-grupos.json` (los dos gitignored, 0600), así que se
// puede salir cuando sea y retomar después. `--todos` vuelve a mostrar lo saltado.
//
// `medir` (LEAK-SAFE: conteos y porcentajes) simula contestar los primeros K grupos y dice cuánto
// subiría la cobertura por DINERO. `medir --memoria` es OTRA medición: la memoria de lo que el
// capitán ya confirmó (`lib/memoria-categoria.mjs`, D1), prequential y por banda de similitud.
//
// ESCRIBE DOS ARCHIVOS y ninguno es el ledger: para que tus reglas lleguen al ledger,
// `node scripts/categorizar.mjs` (sh ops/categorias.sh aplicar).
//
// LO QUE SALE A LA TERMINAL. Las descripciones y la cabeza de cada grupo salen a TU terminal y a
// ningún otro lado (la doctrina de `reclasificar` y `proponer-reglas`); los importes, sólo con
// `--montos`. El BENEFICIARIO de una transferencia (recibo 0328) no sale ni acá: los grupos por
// destinatario se cuentan y se contestan en la pantalla de la app. El archivo de la sesión guarda HUELLAS de los grupos (un hash), no sus claves.
//
// EL ACTO VIVE EN `lib/acciones/grupos.mjs` (SPEC-app-local§2): `ver` (los pendientes y la tarjeta
// del primero), `simular` (saltar · partir · una categoría, con la recomposición y el robo como
// hueco que pide el segundo «sí») y `aplicar` (la escritura 0600 atómica, con la huella
// comprobada). Este CLI conserva SÓLO su bucle de preguntas y sus palabras: la pantalla llama a
// las MISMAS tres funciones.
//
// Exit: 0 ok · 1 archivo inválido · 2 uso/rutas

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";
import { abrirLedgerLectura, tablaExiste } from "./lib/ledger.mjs";
import { validarTaxonomia } from "./lib/categorizar.mjs";
import { RUTA_LOCAL, localVacio, validarLocal } from "./lib/categorizacion-local.mjs";
import { normalizarStore } from "./lib/reclasificacion.mjs";
import { RUTA_SESION, sesionVacia, validarSesion } from "./lib/grupos-residuo.mjs";
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { leerJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { armarInsumos, leerLedger, componer, avanzar, GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import { grupos, medir as medirGrupos } from "./lib/acciones/grupos.mjs";
import { medirMemoriaPrequential, UMBRAL_DEFAULT, UMBRAL_CALIBRACION } from "./lib/memoria-categoria.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NOMBRE = "categorizacion-grupos";

// LISTA BLANCA (AGENTS.md «Banderas de CLI»).
const BANDERAS = new Set(["db", "hoy", "local", "memoria", "montos", "primeros", "reclasificaciones", "sesion", "taxonomy", "todos", "umbral"]);
const BOOLEANAS = new Set(["memoria", "montos", "todos"]);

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
    out[k] = v;
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const sub = args._[0];
if (!["sesion", "medir"].includes(sub) || args._.length > 1) {
  console.error(`${NOMBRE}: subcomando: sesion | medir`);
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const localPath = rutaHogar(args.local || RUTA_LOCAL);
const storePath = args.reclasificaciones || rutaHogar("data/reclasificaciones.json");
const sesionPath = rutaHogar(args.sesion || RUTA_SESION);
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const HOY = args.hoy || hoyLocal();

let tax;
try { tax = JSON.parse(readFileSync(taxPath, "utf8")); } catch { console.error(`${NOMBRE}: taxonomía ilegible: ${taxPath}`); process.exit(2); }
const vt = validarTaxonomia(tax);
if (!vt.ok) { console.error(`${NOMBRE}: taxonomía inválida: [${vt.errores.join(", ")}]`); process.exit(1); }

function leerJson(ruta, motivo) {
  try { return JSON.parse(readFileSync(ruta, "utf8")); }
  catch { console.error(`${NOMBRE}: RECHAZADO — [${motivo}] ${ruta} no es JSON válido`); process.exit(1); }
}
// Los dos archivos que esta sesión ESCRIBE se leen con su HUELLA: la escritura se niega si alguien
// los escribió en el medio (otra terminal, la pantalla).
const shas = { local: null, sesion: null };
function leerPrivado(ruta, motivo, clave) {
  const l = leerJsonPrivado(ruta);
  shas[clave] = l.sha;
  if (!l.ok) { console.error(`${NOMBRE}: RECHAZADO — [${motivo}] ${ruta} no es JSON válido`); process.exit(1); }
  return l.valor;
}

let local = localVacio();
if (existsSync(localPath)) {
  local = leerPrivado(localPath, "local-ilegible", "local");
  const v = validarLocal(local, tax);
  if (!v.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [local-invalido] ${localPath}: [${v.errores.join(", ")}]`);
    console.error("  Revísalo con:  node scripts/categorizacion-local.mjs ver");
    process.exit(1);
  }
}
const store = existsSync(storePath) ? normalizarStore(leerJson(storePath, "store-ilegible")) : null;
let sesion = sesionVacia();
if (existsSync(sesionPath)) {
  sesion = leerPrivado(sesionPath, "sesion-ilegible", "sesion");
  const v = validarSesion(sesion);
  if (!v.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [sesion-invalida] ${sesionPath}: [${v.errores.join(", ")}]`);
    console.error("  Es sólo la memoria de lo saltado y lo partido: borrarlo vuelve a mostrar todo.");
    process.exit(1);
  }
}

if (!existsSync(dbPath)) { console.error(`${NOMBRE}: no encuentro el ledger en ${dbPath}`); process.exit(2); }
// SÓLO LECTURA (hallazgo 2026-10-06): esta CLI nunca escribe el ledger (escribe sus dos
// archivos de sesión, 0600, y nada más), así que el libro abre sin migrar ni tocar un byte.
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) { console.error(`${NOMBRE}: el ledger no tiene transacciones.`); process.exit(2); }
// LA composición del ledger (la de `categorizar`, cuatro capas) vive en las acciones; acá sólo
// se arman sus insumos.
let insumos = armarInsumos({
  tax, local, store, sesion, ledger: leerLedger(db),
  rutas: { local: localPath, sesion: sesionPath }, shas, hoy: HOY,
});

const pct = (x) => (x == null ? "—" : `${x.toFixed(1)}%`);
const carpeta = (inst) => String(inst ?? "").split("/").filter(Boolean).at(-1) ?? "";
const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const LADO = { cargo: "cargos", abono: "abonos" };

if (sub === "medir") medir();
else await sesionInteractiva();

// --- medir ---------------------------------------------------------------------------------------
function medir() {
  if (args.memoria) { medirMemoria(); return; }
  const ks = String(args.primeros ?? "13,47").split(",").map((x) => Number(x.trim()));
  if (!ks.length || ks.some((k) => !Number.isInteger(k) || k < 1)) { console.error(`${NOMBRE}: --primeros es una lista de enteros positivos (13,47)`); process.exit(2); }
  const { ag, m, sinRobo } = medirGrupos(insumos, ks);
  const porVia = (v) => ag.grupos.filter((g) => g.via === v).length;
  const resCargo = ag.totales.cargo.residuo;
  console.log(`${NOMBRE} medir: cobertura por DINERO · cargos ${pct(m.hoy.cargos)} · abonos ${pct(m.hoy.abonos)} (hoy, con tus reglas)`);
  console.log(`  grupos: ${ag.grupos.length} (${porVia("cabeza")} por cabeza · ${porVia("importe")} por importe repetido${porVia("destinatario") ? ` · ${porVia("destinatario")} por destinatario, se contestan en la pantalla` : ""})`);
  console.log(`  sin texto que agrupe y con importe único: ${ag.sueltas.n} movimiento(s) = ${pct(resCargo ? (ag.sueltas.porLado.cargo / resCargo) * 100 : null)} de lo que falta de cargos`);
  for (const r of m.resultados) {
    const s = sinRobo.resultados.find((x) => x.k === r.k);
    console.log(`  con los primeros ${r.k}: cargos ${pct(r.cargos)} (+${(r.cargos - m.hoy.cargos).toFixed(1)} pts) · abonos ${pct(r.abonos)} · reglas ${r.cabeza} por cabeza + ${r.importe} por importe · ${r.sinTexto} sin texto común · quitarían ${r.robadas} movimiento(s) a otra categoría`);
    if (s) console.log(`      rechazando las que quitan algo: cargos ${pct(s.cargos)} (+${(s.cargos - m.hoy.cargos).toFixed(1)} pts) · ${s.declinados} regla(s) rechazada(s)`);
  }
  if (m.agotados != null) console.log(`  (se acabaron los grupos en el ${m.agotados}: no hay ${Math.max(...ks)})`);
  console.log("  (simulación: cada grupo contestado con una categoría cualquiera de su lado; no se escribió nada)");
  process.exit(0);
}

// --- medir --memoria: la memoria de lo ya confirmado, LEAK-SAFE ----------------------------------
function medirMemoria() {
  const umbral = args.umbral == null ? UMBRAL_DEFAULT : Number(args.umbral);
  if (!Number.isFinite(umbral) || umbral <= 0 || umbral > 1) {
    console.error(`${NOMBRE}: --umbral es un número entre 0 y 1 (p. ej. 0.75)`);
    process.exit(2);
  }
  const filas = componer(insumos).filas;
  const m = medirMemoriaPrequential(filas, tax, { umbral });
  const cal = medirMemoriaPrequential(filas, tax, { umbral: UMBRAL_CALIBRACION });
  const pct = (x) => (x == null ? "—" : `${(x * 100).toFixed(1)}%`);
  console.log(`${NOMBRE} medir --memoria: la memoria de lo que ya confirmaste (prequential)`);
  console.log(`  etiquetadas: ${m.total} fila(s)${m.sinMes ? ` (${m.sinMes} sin mes, fuera del orden)` : ""}`);
  console.log(`  a umbral ${umbral}: ${m.sugerencias} sugerencia(s) · precisión ${pct(m.precision)} · cobertura ${pct(m.cobertura)}`);
  const motivos = ["nuevo", "sin-texto", "desacuerdo", "lado"].map((k) => `${k} ${m.porMotivo[k] ?? 0}`).join(" · ");
  console.log(`    abstenciones: ${motivos}`);
  console.log(`  bandas por similitud (calibración a umbral ${UMBRAL_CALIBRACION}):`);
  for (const b of cal.porBanda) {
    console.log(`    ${b.banda.padEnd(12)} ${String(b.n).padStart(4)} sugerencia(s) · precisión ${pct(b.precision)}`);
  }
  console.log("  (nada se escribió; la memoria sólo PRESELECCIONA y el capitán confirma)");
  process.exit(0);
}

// --- sesion --------------------------------------------------------------------------------------
// Una respuesta por línea; fin de la entrada = salir (lo ya contestado quedó escrito).
function lector() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  const it = rl[Symbol.asyncIterator]();
  return {
    async preguntar(texto) {
      process.stdout.write(texto);
      const { value, done } = await it.next();
      if (done) { process.stdout.write("\n"); return null; }
      return String(value).trim();
    },
    cerrar() { rl.close(); },
  };
}

function imprimirMenu(menu, lado) {
  console.log(`  categorías para ${LADO[lado]} (el número es tu respuesta):`);
  // Dos columnas de 28: la terminal del capitán mide ~56 y el id más largo, 25.
  for (let i = 0; i < menu.length; i += 2) {
    const celda = (m) => (m ? `${String(m.n).padStart(2)} ${m.id}`.padEnd(28) : "");
    console.log(`${celda(menu[i])}${celda(menu[i + 1])}`.trimEnd());
  }
}

// La tarjeta del grupo, tal como la arma `acciones/grupos` (`tarjetaDeGrupo`): acá sólo se dibuja.
function tarjeta(t, i, total, ag) {
  const g = t.grupo;
  const residuoLado = ag.totales[g.lado].residuo;
  const totalLado = ag.totales[g.lado].total;
  console.log(`\n━━ GRUPO ${i} de ${total} · ${g.lado} · ${pct((g.peso / residuoLado) * 100)} de lo que falta`);
  console.log(`   +${((g.peso / totalLado) * 100).toFixed(2)} pts de ${LADO[g.lado]} · ${g.filas.length} mov · ${g.meses} mes(es)${args.montos ? ` · ${pesos(g.peso)}` : ""}`);
  if (g.via === "cabeza") console.log(`   cabeza «${g.clave}» · en ${g.instituciones.map(carpeta).join(", ")}`);
  else {
    console.log("   sin beneficiario: lo que se repite es el IMPORTE");
    console.log(`   en ${carpeta(g.institucion)}${args.montos ? ` · ${pesos(g.importe)} c/u` : " (verlo: grupos montos)"}`);
  }
  console.log("   ejemplos (sólo a TU terminal):");
  for (const f of t.ejemplos) console.log(`     ${String(f.fecha ?? "").slice(0, 7)}  ${carpeta(f.institucion)}  ${f.descripcion}${args.montos ? `  ${pesos(Math.abs(f.monto_centavos))}` : ""}`);
  if (!t.propuesta) {
    console.log(`   ⚠ sus movimientos no comparten un texto: no hay regla posible [${t.motivo}] — sólo se puede saltar`);
    return;
  }
  const r = t.propuesta;
  const v = t.vista;
  console.log(`   regla: «${r.texto}» · ${r.lado}`);
  console.log(`          ${r.instituciones.length} carpeta(s)${r.importes_centavos ? " · 1 importe" : ""}`);
  const roba = Object.entries(v.roba).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}=${n}`).join(" ");
  console.log(`   hoy capturaría ${v.capturadas}: ${v.delGrupo} del grupo`);
  if (v.deOtrosGrupos) console.log(`     + ${v.deOtrosGrupos} de otros grupos sin categoría`);
  if (roba) console.log(`     ⚠ QUITARÍA a ${roba}`);
  const linea = (f) => `${String(f.fecha ?? "").slice(0, 7)}  ${carpeta(f.institucion)}  ${f.descripcion}`;
  for (const f of v.otros) console.log(`     también: ${linea(f)}`);
  for (const x of v.robo) console.log(`     hoy ${x.categoria}: ${linea(x.fila)}`);
  if (v.delGrupo < g.filas.length) console.log(`   ⚠ ${g.filas.length - v.delGrupo} movimiento(s) del grupo no llevan ese texto: seguirían sin categoría`);
  if (g.partible && roba) console.log("   (si la cabeza es una plataforma de pago o un lugar, x lo parte por la palabra que sigue)");
  if (t.sugerencia) {
    console.log(`   ✓ sugiere ${t.sugerencia.categoria} (≈ ${t.sugerencia.vecinos} movimiento(s) ya confirmado(s)${t.sugerencia.delCapitan ? `, ${t.sugerencia.delCapitan} tuyo(s)` : ""} · similitud ${t.sugerencia.similitud}) — Enter la acepta`);
  } else if (t.sugerenciaMotivo) {
    console.log(`   (no sugiere: ${t.sugerenciaMotivo})`);
  }
}

// Escribe el plan que se acaba de simular y sigue sobre lo que quedó en disco. Una negativa (el
// archivo cambió debajo, o un robo sin su segundo «sí») se dice y sale 1: no se escribió nada.
function aplicarYSeguir(plan, segundoSi = false) {
  const acuse = grupos.aplicar(plan, { token: plan.token, segundoSi });
  if (!acuse.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd());
    process.exit(1);
  }
  insumos = avanzar(insumos, plan, acuse);
}

async function sesionInteractiva() {
  const io = lector();
  const vistos = new Set();
  // Los grupos POR DESTINATARIO no se presentan acá: su nombre jamás sale a la terminal (recibo 0328).
  const opciones = { todos: Boolean(args.todos), excluir: vistos, sinDestinatario: true };
  const estado0 = grupos.ver(insumos, opciones);
  // El menú se CONGELA al empezar la sesión: cada regla confirmada cambia la composición, y si el
  // orden se recalculara, el «7» de la lista impresa resolvería a otra categoría a mitad de camino.
  const menuFijo = estado0.menu;
  const inicio = estado0.cobertura;
  const cuenta = { guardadas: 0, saltadas: 0, partidas: 0, noGuardadas: 0 };
  let ladoDelMenu = null;
  let indice = 0;

  const ag0 = estado0.ag;
  console.log(`${NOMBRE}: lo que falta, por grupos,`);
  console.log("  el que más pesa primero.");
  console.log(`  cobertura por DINERO · cargos ${pct(inicio.cargos)} · abonos ${pct(inicio.abonos)}`);
  const porDestinatario = ag0.grupos.filter((g) => g.via === "destinatario").length;
  console.log(`  ${ag0.grupos.length - porDestinatario} grupo(s) · ${ag0.sueltas.n} suelto(s) (sin texto, importe único)`);
  if (porDestinatario) {
    console.log(`  ${porDestinatario} grupo(s) por DESTINATARIO: sólo en la pantalla`);
    console.log("    (el nombre no sale a la terminal): sh ops/app.sh abrir");
  }
  const ocultos = estado0.saltados;
  if (ocultos && !args.todos) {
    console.log(`  ${ocultos} saltado(s) antes no se repiten; para verlos:`);
    console.log("    sh ops/categorias.sh grupos todos");
  }
  console.log("  contestas: número = categoría · Enter = la sugerida (si la hay) o saltar");
  console.log("  x = partir · ? = la lista · q = salir");
  console.log("  Cada respuesta se guarda en el acto: se retoma");
  console.log("  donde quedó.");

  let salir = false;
  while (!salir) {
    const estado = grupos.ver(insumos, { ...opciones, menu: menuFijo });
    const g = estado.pendientes[0];
    if (!g) break;
    indice += 1;
    if (g.lado !== ladoDelMenu) { console.log(""); imprimirMenu(estado.menu[g.lado], g.lado); ladoDelMenu = g.lado; }
    tarjeta(estado.tarjeta, indice, indice + estado.pendientes.length - 1, estado.ag);
    const menu = estado.menu[g.lado];
    const sugerida = estado.tarjeta?.sugerencia ?? null;

    // Una categoría (un número, o Enter con sugerencia): la MISMA simulación y la MISMA escritura
    // que un número. Devuelve true si la respuesta quedó resuelta (guardada o descartada) y hay que
    // pasar al siguiente grupo; false si hay que seguir preguntando.
    const responderCategoria = async (categoria) => {
      const plan = grupos.simular(estado, { grupo: g.id, accion: "categoria", categoria });
      if (!plan.ok && plan.motivo === "sin-regla") { console.log("   este grupo no admite regla: Enter lo salta"); return false; }
      if (!plan.ok && plan.motivo === "regla-invalida") { console.log(`   RECHAZADA — [${plan.errores.join(", ")}]`); return false; }
      if (!plan.ok && plan.motivo === "no-guardada") {
        console.log("   no le daría categoría a ningún movimiento (otra capa decide esas filas): no se guarda");
        vistos.add(g.id); cuenta.noGuardadas += 1;
        return true;
      }
      if (!plan.ok) { console.error(`${NOMBRE}: RECHAZADO — [${plan.motivo}] ${GLOSAS_DE_ACCION[plan.motivo] ?? ""}`.trimEnd()); process.exit(1); }
      const e = plan.efecto;
      let segundoSi = false;
      if (plan.huecos.some((h) => h.exige === "segundo-si")) {
        const robo = Object.entries(e.robadas).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c}=${k}`).join(" ");
        console.log(`   ⚠ además ${robo ? `le quitaría movimientos a: ${robo}` : ""}${robo && e.perdidas ? " y " : ""}${e.perdidas ? `dejaría ${e.perdidas} sin categoría` : ""}`);
        const ok = await io.preguntar("   ¿guardar igual? (s/N): ");
        if (ok === null) { salir = true; return true; }
        if (ok.toLowerCase() !== "s") {
          console.log("   no se guardó (el grupo vuelve en la próxima sesión)");
          vistos.add(g.id); cuenta.noGuardadas += 1;
          return true;
        }
        segundoSi = true;
      }
      aplicarYSeguir(plan, segundoSi);
      vistos.add(g.id); cuenta.guardadas += 1;
      console.log(`   ✓ regla #${plan.numero} → ${categoria} · ${e.ganadas} movimiento(s) · cargos ${pct(e.cargos.antes)} → ${pct(e.cargos.despues)}`);
      return true;
    };

    for (;;) {
      const enterDice = sugerida ? `Enter=${sugerida.categoria}` : "Enter";
      const resp = await io.preguntar(`   ¿categoría? [n·${enterDice}${g.partible ? "·x" : ""}·?·q]: `);
      if (resp === null || resp.toLowerCase() === "q") { salir = true; break; }
      if (resp === "") {
        // Enter: la sugerida (si la hay) — la MISMA simulación que su número — o saltar.
        if (sugerida) { if (await responderCategoria(sugerida.categoria)) break; else continue; }
        aplicarYSeguir(grupos.simular(estado, { grupo: g.id, accion: "saltar" }));
        vistos.add(g.id); cuenta.saltadas += 1;
        console.log("   · saltado (vuelve con: grupos todos)");
        break;
      }
      if (resp.toLowerCase() === "s") {
        aplicarYSeguir(grupos.simular(estado, { grupo: g.id, accion: "saltar" }));
        vistos.add(g.id); cuenta.saltadas += 1;
        console.log("   · saltado (vuelve con: grupos todos)");
        break;
      }
      if (resp === "?") { imprimirMenu(menu, g.lado); continue; }
      if (resp.toLowerCase() === "x") {
        const plan = grupos.simular(estado, { grupo: g.id, accion: "partir" });
        if (!plan.ok) { console.log("   no se puede partir: ninguno de sus movimientos trae otra palabra después de la cabeza"); continue; }
        aplicarYSeguir(plan);
        cuenta.partidas += 1; indice -= 1;
        console.log("   · partido: sus pedazos entran a la lista, por dinero");
        break;
      }
      const n = Number(resp);
      const elegido = Number.isInteger(n) ? menu.find((m) => m.n === n) : null;
      if (!elegido) { console.log("   no es un número de la lista (? la muestra)"); continue; }
      if (await responderCategoria(elegido.id)) break;
    }
  }
  io.cerrar();

  const fin = grupos.ver(insumos, opciones);
  const ag = fin.ag;
  const resCargo = ag.totales.cargo.residuo;
  console.log(`\n${NOMBRE}: ${cuenta.guardadas} regla(s) nueva(s)`);
  console.log(`  ${cuenta.saltadas} saltado(s) · ${cuenta.partidas} partido(s)${cuenta.noGuardadas ? ` · ${cuenta.noGuardadas} sin guardar` : ""}`);
  console.log(`  cobertura por DINERO · cargos ${pct(inicio.cargos)} → ${pct(fin.cobertura.cargos)}`);
  console.log(`                         abonos ${pct(inicio.abonos)} → ${pct(fin.cobertura.abonos)}`);
  const yaSaltados = fin.saltados;
  console.log(`  quedan ${ag.grupos.length} grupo(s) sin regla${yaSaltados ? ` (${yaSaltados} saltado(s))` : ""}`);
  if (ag.sueltas.n) {
    console.log(`  ${ag.sueltas.n} suelto(s) = ${pct(resCargo ? (ag.sueltas.porLado.cargo / resCargo) * 100 : null)} de lo que falta de cargos`);
    console.log("  (sin texto, importe único): de a uno —");
    console.log("    sh ops/categorias.sh sueltas");
  }
  if (cuenta.guardadas) {
    console.log("  tus reglas quedaron en el archivo local;");
    console.log("  para que el ledger las use:");
    console.log("    sh ops/categorias.sh aplicar");
  }
  process.exit(0);
}
