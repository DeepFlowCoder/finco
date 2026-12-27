// @ts-check
// ingesta-pdf/carril-manual — the `--manual` lane: the person declares corrections against the paper and
// the whole set passes the same exact judge, or nothing is written.

import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { stdin as entradaEstandar, stdout as salidaEstandar } from "node:process";
import { openLedger, migrate, estadoPorSha, estadosMismoPeriodo, exigirEscrituraSegura, mesCongelado, insertarIngestaManualCompleta } from "../ledger.mjs";
import { payloadDeAsercionDeIngesta } from "../aserciones.mjs";
import { evaluarDedupDifuso, reporteRechazoDedup, UMBRAL_DUP, TOLERANCIA_DIAS_DUP } from "../dedup-estados.mjs";
import { planDeCorreccionManual, simularConjuntoManual, lineasDeAcuseManual, lineasDeDetalleManual, glosaDeManual, MODOS_DE_FALLO, CAMPOS_ASERCION } from "../correccion-manual.mjs";
import { construirEventosDeAprendizaje } from "../aprendizaje-ingesta.mjs";
import { registrarInvocacionEscritura } from "../escritura-real.mjs";
import { acuseDePlanManual, correccionesDePlanJson } from "../ingesta-contrato.mjs";
import { rutaHogar } from "../hogar-unidad.mjs";
import { anunciarPagosHechos, insertarTerminacionesDelEstado, anunciarTerminaciones } from "./terminaciones-y-pagos.mjs";

// tsc does not narrow a result on `!x.ok` (the project checks without strictNullChecks), so a refusal branch
// reads the refusal's fields through the result cast to its refusal.
/** @typedef {{ ok: false, motivo: string, ref?: string, campo?: string, direccion?: string }} Negativa */

export async function carrilManual({ args, MIGRATIONS, perfil, perfilId, r, totales, ver, sub }) {
  const porJson = args["plan-json"] === true;
  // readline en modo CALLBACK, no `readline/promises`: la versión de promises se queda colgada
  // al leer varias preguntas seguidas de un stdin en TUBERÍA (medido — el falsador alimenta el
  // CLI por pipe, y la 2ª `question()` nunca resuelve). Acá las líneas llegan a una COLA y cada
  // pregunta toma la siguiente; EOF sobre una pregunta pendiente resuelve "" (cancelar/listo).
  const rl = porJson ? null : createInterface({ input: entradaEstandar, output: salidaEstandar });
  const colaDeLineas = [];
  let esperasDePregunta = [];
  rl?.on("line", (l) => { if (esperasDePregunta.length) esperasDePregunta.shift()(l); else colaDeLineas.push(l); });
  rl?.on("close", () => { while (esperasDePregunta.length) esperasDePregunta.shift()(""); });
  const preguntar = (p) => new Promise((res) => {
    salidaEstandar.write(p);
    if (colaDeLineas.length) { res(colaDeLineas.shift()); return; }
    esperasDePregunta.push(res);
  }).then((v) => String(v).trim());

  // 1 · la vista local del detalle (datos reales, sólo en esta terminal).
  if (!porJson) {
    for (const l of lineasDeDetalleManual({
      filas: r.filas || [], omitidas: r.omitidas || [], perdidas: r.perdidas || [],
      errores: r.errores || [], totales, ver, sub,
    })) console.log(l);
  }

  // `fila` (compatibilidad) entra acá con `--manual-modo importe-mal-leido` preseleccionado.
  let modoInicial = null;
  if (args["manual-modo"] != null) {
    if (!MODOS_DE_FALLO.has(args["manual-modo"])) {
      console.error(`ingesta-pdf: RECHAZADO — [modo-desconocido] '${args["manual-modo"]}' (${[...MODOS_DE_FALLO].join(", ")}). NADA se escribió.`);
      rl.close(); process.exit(2);
    }
    modoInicial = args["manual-modo"];
  }

  // 2 · la causa se pregunta ANTES de los valores. CERRADA (SPEC-F2§MANUAL): no hay motivo libre.
  let correcciones = [];
  if (porJson) {
    const entrada = correccionesDePlanJson(readFileSync(0, "utf8"));
    if (!entrada.ok) {
      console.log(JSON.stringify({ version: 1, ok: false, motivo: entrada.motivo }));
      console.error(`ingesta-pdf: RECHAZADO — [${entrada.motivo}] stdin exige {correcciones:[...]}. NADA se escribió.`);
      process.exit(2);
    }
    correcciones = entrada.correcciones;
  }
  for (; !porJson;) {
    let modo = modoInicial; modoInicial = null;
    if (!modo) {
      const rta = await preguntar("\ncausa? (1=fila-ausente 2=importe-mal-leido 3=fecha-mal-leida 4=sin-asercion 5=direccion-mal-leida · ENTER=listo): ");
      if (rta === "") break;
      const idx = ["1", "2", "3", "4", "5"].indexOf(rta);
      modo = idx >= 0 ? ["fila-ausente", "importe-mal-leido", "fecha-mal-leida", "sin-asercion", "direccion-mal-leida"][idx] : rta;
      if (!MODOS_DE_FALLO.has(modo)) {
        console.error(`  causa desconocida: ${modo} (${[...MODOS_DE_FALLO].join(", ")})`);
        continue;
      }
    }
    if (modo === "fila-ausente") {
      correcciones.push({
        modo,
        fecha: await preguntar("  fecha (YYYY-MM-DD): "),
        descripcion: await preguntar("  descripción: "),
        importe: await preguntar("  importe (sin signo, ej: 2300.00): "),
        direccion: await preguntar("  dirección (cargo|abono): "),
      });
    } else if (modo === "importe-mal-leido") {
      correcciones.push({
        modo,
        ref: await preguntar("  fila (ej: p2:3): "),
        importe: await preguntar("  importe (sin signo): "),
      });
    } else if (modo === "fecha-mal-leida") {
      correcciones.push({
        modo,
        ref: await preguntar("  fila (ej: p2:3): "),
        fecha: await preguntar("  fecha corregida (YYYY-MM-DD): "),
      });
    } else if (modo === "direccion-mal-leida") {
      // Sólo la fila: se INVIERTE su dirección (cargo↔abono) y lo demás se conserva. No hay
      // importe ni fecha que pedir, porque no hay ninguno que corregir.
      correcciones.push({
        modo,
        ref: await preguntar("  fila cuya dirección se invierte, cargo↔abono (ej: p2:3): "),
      });
    } else {
      correcciones.push({
        modo,
        campo: await preguntar(`  componente (${[...CAMPOS_ASERCION].join("|")}): `),
        valor: await preguntar("  valor impreso (sin signo): "),
      });
    }
    console.log(`  (${correcciones.length} corrección(es) declarada(s))`);
  }

  if (!correcciones.length) {
    if (porJson) console.log(JSON.stringify({ version: 1, ok: false, motivo: "sin-correcciones" }));
    console.error("ingesta-pdf: RECHAZADO — [modo-no-soportado] ninguna causa de las cinco aplicó: no se escribió nada.");
    rl?.close(); process.exit(1);
  }

  // 3 · el conjunto manual en memoria, y los MISMO jueces de salida (todo o nada).
  const plan = planDeCorreccionManual({
    correcciones,
    filas: r.filas || [],
    perdidas: r.perdidas || [],
    totales,
    periodo: args.periodo,
  });
  if (!plan.ok) {
    const negativa = /** @type {Negativa} */ (plan);
    const g = glosaDeManual(negativa.motivo);
    if (porJson) console.log(JSON.stringify({ version: 1, ok: false, motivo: negativa.motivo }));
    console.error(`ingesta-pdf: RECHAZADO — [${negativa.motivo}]${negativa.ref ? ` en '${negativa.ref}'` : ""}${negativa.campo ? ` ('${negativa.campo}')` : ""}${negativa.direccion ? ` ('${negativa.direccion}')` : ""}${g ? ` — ${g}` : ""}. NADA se escribió.`);
    rl?.close(); process.exit(1);
  }
  const simulacion = simularConjuntoManual({ filas: plan.filas, totales: plan.totales });
  if (!porJson) for (const l of lineasDeAcuseManual({ hechos: plan.hechos, simulacion })) console.log(l);
  if (!simulacion.ok) {
    const g = glosaDeManual(simulacion.motivo);
    if (porJson) console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion })));
    console.error(`ingesta-pdf: RECHAZADO — [${simulacion.motivo}]${g ? ` — ${g}` : ""}. NADA se escribió (todo o nada; el diagnóstico queda para corregir el conjunto).`);
    rl?.close(); process.exit(1);
  }

  if (porJson && !args.escribir) {
    console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion })));
    process.exit(0);
  }

  if (!porJson) {
    const conf = await preguntar("¿escribir ingesta + aserción + aprendizaje en UN acto? [s/N]: ");
    if (conf !== "s" && conf !== "S") { console.error("cancelado: nada se escribió."); rl.close(); process.exit(0); }
  }

  // 4 · persistir UNA sola vez. Ingesta + aserción + aprendizaje en la MISMA transacción SQLite.
  registrarInvocacionEscritura("ingesta-pdf --manual");
  const ahora = new Date().toISOString();
  const eventos = construirEventosDeAprendizaje(plan.hechos, { perfil: perfilId, creado_en: ahora });
  const buffer = readFileSync(args.file);
  const origenSha = createHash("sha256").update(buffer).digest("hex");
  const dbPath = args.db || rutaHogar("data/base_datos/ledger.sqlite");
  const db = openLedger(dbPath);
  exigirEscrituraSegura(db, "ingesta-pdf");
  migrate(db, MIGRATIONS);

  if (estadoPorSha(db, origenSha)) {
    console.error("ingesta-pdf: RECHAZADO — [estado-ya-ingerido] (dedup por hash del archivo). NADA se escribió.");
    rl?.close(); process.exit(1);
  }
  const dd = evaluarDedupDifuso(plan.filas, estadosMismoPeriodo(db, args.institucion, args.periodo, origenSha), UMBRAL_DUP, TOLERANCIA_DIAS_DUP);
  if (dd.decision === "duplicado-difuso" || dd.decision === "traslape-indeterminado") {
    for (const l of reporteRechazoDedup({ institucion: args.institucion, periodo: args.periodo, decision: dd.decision, peor: dd.peor, shaNuevo: origenSha, umbral: UMBRAL_DUP, tolDias: TOLERANCIA_DIAS_DUP })) console.error(l);
    rl?.close(); process.exit(1);
  }
  if (mesCongelado(db, args.institucion, args.periodo)) {
    console.error(`ingesta-pdf: RECHAZADO — [mes-congelado] ${args.institucion} ${args.periodo} está congelado. Para abrirlo: --descongelar --motivo "…". Cero cambios.`);
    rl?.close(); process.exit(1);
  }

  const asercion = payloadDeAsercionDeIngesta({
    institucion: args.institucion, periodo: args.periodo, totales: plan.totales,
    convencion: perfil.convencionSaldo || "deuda", origenSha, creadaEn: ahora, veredicto: null,
  });
  const res = insertarIngestaManualCompleta(db, {
    estado: { institucion: args.institucion, periodo: args.periodo, archivo: basename(args.file), origen_sha256: origenSha, formato: "pdf", ingerido_en: ahora },
    filas: plan.filas,
    fueraDelDetalle: r.fueraDelDetalle || [],
    asercion: asercion.payload,
    aprendizaje: eventos,
    ahora,
  });
  if (porJson) {
    insertarTerminacionesDelEstado(db, res.estadoId, args.file);
    console.log(JSON.stringify(acuseDePlanManual({ hechos: plan.hechos, simulacion, escrito: true, resultado: res })));
    process.exit(0);
  }
  anunciarTerminaciones(insertarTerminacionesDelEstado(db, res.estadoId, args.file));
  console.log(`ingesta-pdf: INGERIDO (manual) — institucion=${args.institucion} periodo=${args.periodo} perfil=${perfilId} filas_nuevas=${res.nuevas} correcciones=${plan.hechos.length} aprendizaje=${res.aprendizaje}`);
  console.log(`  aserción de saldo persistida (fuente=documento, convencion=${perfil.convencionSaldo || "deuda"}) — este mes queda vigilado por 'verificar.mjs saldos'`);
  console.log("  verificación automática: NO [correccion-manual] — un mes corregido a mano no auto-certifica su saldo; queda pendiente.");
  anunciarPagosHechos(db, args.institucion);
  console.log("  (acuse leak-safe: conteos + modos + direcciones; los montos viven sólo en el ledger)");
  rl.close();
  process.exit(0);
}
