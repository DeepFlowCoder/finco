#!/usr/bin/env node
// propuestas — las DOS generalizaciones que el sistema PROPONE y el capitán aprueba (paso 5, D2).
//
// Uso:
//   node scripts/propuestas.mjs
//   node scripts/propuestas.mjs medir
//   (los dos aceptan --db <ruta> --local <ruta> --reclasificaciones <ruta> --taxonomy <ruta>
//    --hoy AAAA-MM-DD)
//
// El atajo del capitán es `sh ops/categorias.sh propuestas`.
//
// La MEMORIA nunca escribe. Acá se presentan, de a una, las dos reglas que el sistema PROPONE:
//   · ampliar a otra tarjeta — una regla local no llega a un comercio que se repite en OTRA
//     tarjeta y la memoria lo confirma: se agrega esa carpeta a la regla.
//   · convertir correcciones en regla — ≥ 2 correcciones a mano del mismo comercio y la misma
//     categoría se vuelven una regla local acotada.
// Contestás `s` para SIMULARLA (el ledger entero recompuesto, y si le quita movimientos a otra
// categoría se pregunta un segundo «sí»), Enter para dejarla y `q` para salir. Cada regla aceptada
// se escribe EN EL ACTO en `data/categorizacion-local.json` (gitignored, 0600). Para que surta
// efecto en el ledger: `sh ops/categorias.sh aplicar`.
//
// `medir` (LEAK-SAFE) dice cuántas propuestas de cada tipo saldrían HOY: dos conteos, sin un
// nombre, un importe ni una descripción.
//
// EL ACTO VIVE EN `lib/acciones/propuestas.mjs`: `ver` (las propuestas), `simular` (la regla + el
// efecto + el robo como hueco) y `aplicar` (la escritura con la huella comprobada). Este CLI
// conserva SÓLO su bucle de preguntas y sus palabras; la pantalla llama a las MISMAS tres.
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
import { mensajeBanderaDesconocida } from "./lib/cli-args.mjs";
import { leerJsonPrivado } from "./lib/acciones/json-privado.mjs";
import { armarInsumos, leerLedger, avanzar, GLOSAS_DE_ACCION } from "./lib/acciones/comun.mjs";
import { propuestas } from "./lib/acciones/propuestas.mjs";
import { hoyLocal } from "./lib/fecha-local.mjs";
import { rutaHogar } from "./lib/hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const NOMBRE = "propuestas";

// LISTA BLANCA (AGENTS.md «Banderas de CLI»).
const BANDERAS = new Set(["db", "hoy", "local", "reclasificaciones", "taxonomy"]);
const BOOLEANAS = new Set([]);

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
const sub = args._[0] ?? "sesion";
if (!["sesion", "medir"].includes(sub) || args._.length > 1) {
  console.error(`${NOMBRE}: subcomando: sesion | medir`);
  process.exit(2);
}
const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
const localPath = rutaHogar(args.local || RUTA_LOCAL);
const storePath = args.reclasificaciones || rutaHogar("data/reclasificaciones.json");
const taxPath = args.taxonomy || join(HERE, "..", "taxonomy.json");
const HOY = args.hoy || hoyLocal();

let tax;
try { tax = JSON.parse(readFileSync(taxPath, "utf8")); } catch { console.error(`${NOMBRE}: taxonomía ilegible: ${taxPath}`); process.exit(2); }
const vt = validarTaxonomia(tax);
if (!vt.ok) { console.error(`${NOMBRE}: taxonomía inválida: [${vt.errores.join(", ")}]`); process.exit(1); }

const shas = { local: null };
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
const store = existsSync(storePath) ? normalizarStore(leerPrivado(storePath, "store-ilegible", "store")) : null;

if (!existsSync(dbPath)) { console.error(`${NOMBRE}: no encuentro el ledger en ${dbPath}`); process.exit(2); }
const db = abrirLedgerLectura(dbPath);
if (!tablaExiste(db, "transaccion")) { console.error(`${NOMBRE}: el ledger no tiene transacciones.`); process.exit(2); }
let insumos = armarInsumos({
  tax, local, store, sesion: { version: 1, saltados: [], partidos: [] }, ledger: leerLedger(db),
  rutas: { local: localPath }, shas, hoy: HOY,
});

const carpeta = (inst) => String(inst ?? "").split("/").filter(Boolean).at(-1) ?? "";
const TITULO = {
  ampliar: "ampliar a otra tarjeta",
  convertir: "convertir correcciones en regla",
};

if (sub === "medir") { medir(); }
else await sesionInteractiva();

// --- medir: los DOS conteos, leak-safe ----------------------------------------------------------
function medir() {
  const m = propuestas.ver(insumos);
  const n = { ampliar: 0, convertir: 0 };
  for (const p of m.propuestas) n[p.tipo] += 1;
  console.log(`${NOMBRE} medir: ${n.ampliar} propuesta(s) de ampliar · ${n.convertir} propuesta(s) de convertir`);
  console.log("  (sólo lectura: la memoria y las propuestas se derivan, nada se escribe)");
  process.exit(0);
}

// --- sesion --------------------------------------------------------------------------------------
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

// La tarjeta de una propuesta, como la arma `acciones/propuestas` (`ver`): acá sólo se dibuja.
function tarjeta(p, i, total) {
  console.log(`\n━━ PROPUESTA ${i} de ${total} · ${TITULO[p.tipo]}`);
  if (p.tipo === "ampliar") {
    console.log(`   regla #${p.regla + 1} (${p.categoria}) · agregar la carpeta ${carpeta(p.institucion)}`);
    console.log(`   ${p.filas.length} movimiento(s) sin categoría que la regla alcanzaría ahí`);
    const s = p.sugerencia;
    console.log(`   ✓ la memoria lo confirma como ${s.categoria} (≈ ${s.vecinos} movimiento(s)${s.delCapitan ? `, ${s.delCapitan} tuyo(s)` : ""} · similitud ${s.similitud})`);
  } else {
    const r = p.regla;
    console.log(`   regla «${r.texto}» · ${r.lado} · ${r.instituciones.length} carpeta(s): ${r.instituciones.map(carpeta).join(", ")}`);
    console.log(`   ${p.filas.length} corrección(es) a mano del mismo comercio → ${p.categoria}`);
  }
}

// Escribe el plan que se acaba de simular y sigue sobre lo que quedó en disco.
function aplicarYSeguir(plan, segundoSi = false) {
  const acuse = propuestas.aplicar(plan, { token: plan.token, segundoSi });
  if (!acuse.ok) {
    console.error(`${NOMBRE}: RECHAZADO — [${acuse.motivo}] ${GLOSAS_DE_ACCION[acuse.motivo] ?? ""}`.trimEnd());
    process.exit(1);
  }
  insumos = avanzar(insumos, plan, acuse);
}

async function sesionInteractiva() {
  const io = lector();
  const vistos = new Set();
  const cuenta = { guardadas: 0, dejadas: 0 };
  console.log(`${NOMBRE}: lo que el sistema PROPONE (la memoria nunca escribe)`);
  console.log("  s = simular y decidir · Enter = dejarla · q = salir");
  console.log("  Cada regla aceptada se guarda en el acto; para que surta efecto:");
  console.log("    sh ops/categorias.sh aplicar");

  let salir = false;
  while (!salir) {
    const estado = propuestas.ver(insumos);
    const pendientes = estado.propuestas.filter((x) => !vistos.has(x.id));
    const p = pendientes[0];
    if (!p) break;
    tarjeta(p, cuenta.guardadas + cuenta.dejadas + 1, pendientes.length);
    const resp = await io.preguntar("   ¿aplicar esta propuesta? [s·Enter=q salir]: ");
    if (resp === null || resp.toLowerCase() === "q") { salir = true; break; }
    if (resp.toLowerCase() !== "s") { vistos.add(p.id); cuenta.dejadas += 1; console.log("   · dejada"); continue; }

    const plan = propuestas.simular(estado, { propuesta: p.id });
    if (!plan.ok && plan.motivo === "no-guardada") {
      console.log("   no le daría categoría a ningún movimiento (otra capa decide esas filas): no se guarda");
      vistos.add(p.id); cuenta.dejadas += 1;
      continue;
    }
    if (!plan.ok && plan.motivo === "regla-invalida") { console.log(`   RECHAZADA — [${plan.errores.join(", ")}]`); vistos.add(p.id); continue; }
    if (!plan.ok && plan.motivo === "propuesta-cambio") { console.log("   esa propuesta ya no está (cambió el ledger o tus archivos): se salta"); vistos.add(p.id); continue; }
    if (!plan.ok) { console.error(`${NOMBRE}: RECHAZADO — [${plan.motivo}] ${GLOSAS_DE_ACCION[plan.motivo] ?? ""}`.trimEnd()); process.exit(1); }
    const e = plan.efecto;
    let segundoSi = false;
    if (plan.huecos.some((h) => h.exige === "segundo-si")) {
      const robo = Object.entries(e.robadas).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c}=${k}`).join(" ");
      console.log(`   ⚠ además ${robo ? `le quitaría movimientos a: ${robo}` : ""}${robo && e.perdidas ? " y " : ""}${e.perdidas ? `dejaría ${e.perdidas} sin categoría` : ""}`);
      const ok = await io.preguntar("   ¿guardar igual? (s/N): ");
      if (ok === null) { salir = true; break; }
      if (ok.toLowerCase() !== "s") { console.log("   no se guardó"); vistos.add(p.id); cuenta.dejadas += 1; continue; }
      segundoSi = true;
    }
    aplicarYSeguir(plan, segundoSi);
    vistos.add(p.id); cuenta.guardadas += 1;
    console.log(`   ✓ ${TITULO[p.tipo]} · ${e.ganadas} movimiento(s)`);
  }
  io.cerrar();
  console.log(`\n${NOMBRE}: ${cuenta.guardadas} regla(s) nueva(s) o ampliada(s) · ${cuenta.dejadas} dejada(s)`);
  if (cuenta.guardadas) {
    console.log("  tus reglas quedaron en el archivo local;");
    console.log("  para que el ledger las use:");
    console.log("    sh ops/categorias.sh aplicar");
  }
  process.exit(0);
}
