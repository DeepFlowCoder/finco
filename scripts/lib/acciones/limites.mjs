// acciones/limites — PONER, CAMBIAR Y RETIRAR el límite mensual de una categoría desde «Tu
// presupuesto» (SPEC-tablero§4, FC-Entry 056 y 057; pieza 2 del plan del presupuesto).
//
// LA MISMA PUERTA QUE LA TERMINAL. Un límite se guarda con `onboarding-mantenimiento set-declaracion
// --clase limite-categoria --sujeto <categoría> --mes <mes de hoy> --fecha <hoy>` y el MONTO por
// STDIN (jamás en argv); volver a la propuesta de finco es la MISMA orden con `--retirar` (una fila
// fechada con centavos nulos, FC-Entry 057). Este acto escribe por ESE hijo, con esas banderas y ese
// STDIN, así que el libro queda igual venga de donde venga.
//
// TRES PEDIDOS, cerrados (`pedido.op`):
//   · `poner`     — un límite nuevo o distinto en una categoría que lo admite (el juez es
//     `erroresDeDeclaracion` con la taxonomía, el MISMO del hijo).
//   · `propuesta` — «Usar la propuesta»: retira el límite que rige este mes en esa categoría.
//   · `todas`     — «Aceptar todas las propuestas»: retira cada límite que rige este mes.
//
// UN ACTO = `{leer, simular, aplicar}`, como todo acto de la app (`comun.mjs`):
//   · `leer(rutas, {hoy})`   — la MISMA lectura de «Tu presupuesto» (`acciones/presupuesto`, una
//     apertura en sólo lectura) más su HUELLA (declaraciones + modelo).
//   · `simular(est, pedido)` — PURO. Arma el hogar EN MEMORIA con las declaraciones nuevas (la MISMA
//     vigencia, `declaracionesVigentes`; el MISMO modelo y la MISMA base) y enseña el antes y el
//     después de lo que rige en cada categoría tocada, del tope y de lo que va a deuda. No escribe.
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`, nada escrito) y
//     entrega cada declaración al hijo, que vuelve a juzgarla. Un hijo que se niega corta el resto y
//     el acuse dice cuáles SÍ quedaron escritas.
//
// `avisos(rutas, {hoy})` es la lectura barata para los resultados de anotar y de cargar actividad:
// sin un límite que rija este mes devuelve null sin componer nada (sin límites, nada cambia).
//
// CERO ESTADO EN RAM: cada petición relee. Nada de acá imprime.

import { createHash } from "node:crypto";
import { abrirLedgerDeLectura } from "../pagos-disco.mjs";
import { tablaExiste, leerDeclaraciones } from "../ledger.mjs";
import { construirModeloPagos } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { declaracionesVigentes, erroresDeDeclaracion, GLOSA_DE_ERROR } from "../declaraciones.mjs";
import { limitesEnMes } from "../presupuesto-modelo.mjs";
import { baseDeEscenario } from "../escenario.mjs";
import { parseAmountToCentavos } from "../ingesta.mjs";
import { erroresDeRetiro, ARREGLO_DE_LIMITE } from "../limite-cli.mjs";
import { avisosDelPresupuesto } from "../avisos-de-limite.mjs";
import { correr } from "../verificar-receptor.mjs";
import { CLI_MANTENIMIENTO, ESPERA_NIVEL_MS } from "./nivel.mjs";
import { presupuesto } from "./presupuesto.mjs";
import { estable, negativa } from "./comun.mjs";

/** La clase de la declaración: la MISMA que escribe `set-declaracion` para un límite. */
export const CLASE_LIMITE = "limite-categoria";

/** Las categorías con que un límite se NIEGA en la app, en «tú»; las demás, las del juez de siempre. */
export const GLOSAS_DE_LIMITES = Object.freeze({
  "op-invalida": "desde aquí se pone un límite, se vuelve a la propuesta de una categoría o se aceptan todas las propuestas",
  "categoria-requerida": "elige la categoría del límite",
  "categoria-desconocida": "esa categoría no está en tu taxonomía: elige una de la lista",
  "monto-invalido": "el límite es un monto en pesos, 0 o más (p. ej. 1500 o 1500.50)",
  "limite-sin-cambio": "ese ya es tu límite de esa categoría: no hay nada que guardar",
  "sin-limite": "esa categoría no tiene un límite tuyo este mes: ya rige la propuesta de finco",
  "sin-limites": "no tienes límites propios este mes: ya rigen todas las propuestas de finco",
});

const sha = (t) => createHash("sha256").update(t).digest("hex");

/** La glosa de una categoría de error: la del acto, la del juez de declaraciones o la del CLI. */
export function glosaDe(motivo) {
  return GLOSAS_DE_LIMITES[motivo] ?? GLOSA_DE_ERROR[motivo] ?? ARREGLO_DE_LIMITE[motivo] ?? motivo;
}

/** El monto tecleado, leído como lo lee el hijo de su STDIN; null si no es un monto. */
export function centavosDeMonto(texto) {
  return parseAmountToCentavos(String(texto ?? "").trim().replace(/^\$/, "").replace(/\s+/g, ""));
}

/** Los límites que rigen en el mes de hoy (`{categoría: centavos}`), de la base leída. */
const vigentesDe = (est) => limitesEnMes(est.base?.limites ?? {}, est.hoy.slice(0, 7));

// ── LEER ─────────────────────────────────────────────────────────────────────────────────────

/** El estado del acto, leído UNA vez y en sólo lectura: el de «Tu presupuesto» y su huella. */
export function leer(rutas, { hoy } = {}) {
  const est = presupuesto.leer(rutas, { hoy });
  if (!est.ok) return est;
  return { ...est, huella: sha(estable({ filas: est.filas, modelo: est.modelo })) };
}

// ── LA FOTO ──────────────────────────────────────────────────────────────────────────────────

/** El hogar con otras declaraciones, en memoria: el MISMO modelo, la MISMA base. null si no valida. */
function hogarCon(est, filas) {
  const insumos = { ...est.insumos, declaraciones: declaracionesVigentes(filas, { hoy: est.hoy }) };
  const modelo = construirModeloPagos(insumos, { hoy: est.hoy });
  if (!validarModeloPagos(modelo).ok) return null;
  return { ...est, filas, insumos, modelo, base: baseDeEscenario({ modelo, insumos, tax: est.tax, hoy: est.hoy }) };
}

/**
 * Lo que un límite cambia, antes y después, con los mismos campos: lo que va a deuda cada mes en el
 * plan, el tope de lo libre, y en cada categoría tocada lo que rige y la propuesta de finco. Una
 * categoría sin historial ni límite no está en el desglose: su propuesta es 0. Sin desglose, null.
 */
export function fotoDeLimites(vista, ids) {
  const p = vista.presupuesto;
  const pc = p.por_categoria;
  const filas = pc.ok ? [...pc.libres, ...pc.no_recorta] : [];
  return {
    a_deuda: { centavos: p.a_deuda.centavos, motivo: p.a_deuda.motivo },
    tope: { centavos: p.tope.centavos },
    categorias: ids.map((categoria) => {
      const f = filas.find((x) => x.categoria === categoria);
      const propuesta = f ? f.referencia_centavos : (pc.ok ? 0 : null);
      const limite = f?.limite_centavos ?? null;
      return { categoria, fuente: limite == null ? "propuesta" : "limite", rige_centavos: limite ?? propuesta, propuesta_centavos: propuesta };
    }),
  };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

/** Las declaraciones que pide el pedido, juzgadas; o la lista de errores. */
function declaracionesDe(est, pedido) {
  const mes = est.hoy.slice(0, 7);
  const vigentes = vigentesDe(est);
  const retiro = (sujeto) => ({ clase: CLASE_LIMITE, sujeto, mes, centavos: null, declarado_en: est.hoy });
  const op = String(pedido?.op ?? "");
  if (op === "poner") {
    const sujeto = String(pedido.categoria ?? "").trim();
    const d = { clase: CLASE_LIMITE, sujeto, mes, centavos: centavosDeMonto(pedido.monto) ?? NaN, declarado_en: est.hoy };
    const errores = erroresDeDeclaracion(d, { hoy: est.hoy, tax: est.tax });
    if (errores.length) return { errores };
    if (vigentes[sujeto] === d.centavos) return { errores: ["limite-sin-cambio"] };
    return { declaraciones: [d] };
  }
  if (op === "propuesta") {
    const sujeto = String(pedido.categoria ?? "").trim();
    const errores = erroresDeRetiro(retiro(sujeto), { tax: est.tax, hoy: est.hoy });
    if (errores.length) return { errores };
    return sujeto in vigentes ? { declaraciones: [retiro(sujeto)] } : { errores: ["sin-limite"] };
  }
  if (op === "todas") {
    // Sólo los que el hijo aceptaría retirar: un límite sobre una categoría que la taxonomía de hoy ya
    // no admite no rige (el desglose lo pone en `limites_sin_efecto`) y no hay nada que devolver.
    const ids = Object.keys(vigentes).sort().filter((id) => !erroresDeRetiro(retiro(id), { tax: est.tax, hoy: est.hoy }).length);
    return ids.length ? { declaraciones: ids.map(retiro) } : { errores: ["sin-limites"] };
  }
  return { errores: ["op-invalida"] };
}

/**
 * SIMULAR un pedido. `pedido` = {op: poner|propuesta|todas, categoria?, monto?}. Niega con
 * `limite-rechazado` y sus categorías (`errores`, con su glosa en `glosas`). No escribe.
 */
export function simular(est, pedido = {}) {
  if (!est.tax) return negativa("limite-rechazado", { errores: ["taxonomia-ilegible"], glosas: [glosaDe("taxonomia-ilegible")] });
  const r = declaracionesDe(est, pedido);
  if (r.errores) return negativa("limite-rechazado", { errores: r.errores, glosas: r.errores.map(glosaDe) });

  // EL HOGAR CON LOS LÍMITES, en memoria: la declaración de ese mes REEMPLAZA a la que hubiera (como
  // `guardarDeclaracion`) y la vigencia la decide la MISMA función que al leer.
  const mismas = (f) => r.declaraciones.some((d) => f.clase === CLASE_LIMITE && f.sujeto === d.sujeto && f.mes === d.mes);
  const filas = [...est.filas.filter((f) => !mismas(f)), ...r.declaraciones.map((d) => ({ ...d, pct: null, fuente: "declarado" }))];
  const despues = hogarCon(est, filas);
  if (!despues) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });

  const ids = r.declaraciones.map((d) => d.sujeto);
  const escritura = r.declaraciones.map(({ sujeto, mes, centavos, declarado_en }) => ({ sujeto, mes, centavos, declarado_en }));
  return {
    ok: true, accion: "limites", op: String(pedido.op), rutas: est.rutas, declaraciones: r.declaraciones,
    antes: fotoDeLimites(presupuesto.ver(est), ids), despues: fotoDeLimites(presupuesto.ver(despues), ids),
    token: sha(estable({ accion: "limites", declaraciones: escritura, base: est.huella })),
  };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/** Los argumentos del hijo: las MISMAS banderas que la terminal (el monto va por STDIN). */
export function argumentosDeLimite(d, db) {
  return [CLI_MANTENIMIENTO, "set-declaracion", "--clase", CLASE_LIMITE, "--sujeto", d.sujeto, "--mes", d.mes, "--fecha", d.declarado_en, ...(d.centavos === null ? ["--retirar"] : []), "--db", db];
}

/**
 * APLICAR: con el token de lo simulado y por el CLI hijo, una declaración tras otra. No decide:
 * compara y entrega; el hijo vuelve a juzgar. Fail-closed: sin token no corre nada; un hijo que se
 * niega corta el resto y el acuse dice cuáles SÍ quedaron escritas (`escritas`).
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "limites") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const escritas = [];
  for (const d of plan.declaraciones) {
    const retiro = d.centavos === null;
    const r = await ejecutar(argumentosDeLimite(d, plan.rutas.db), { esperaMs: ESPERA_NIVEL_MS, entrada: retiro ? null : `${(d.centavos / 100).toFixed(2)}\n` });
    if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado", { escritas });
    if (r?.codigo !== 0 || !(retiro ? /RETIRADO —/ : /DECLARADO —/).test(String(r?.stdout ?? ""))) return negativa("limite-rechazo", { escritas, codigo: r?.codigo ?? null });
    escritas.push(d.sujeto);
  }
  return { ok: true, escrito: true, op: plan.op, escritas, declaraciones: plan.declaraciones };
}

// ── LOS AVISOS ───────────────────────────────────────────────────────────────────────────────

/**
 * Los avisos de los límites que rigen este mes (`avisosDeLimite`), o null sin ninguno. Primero mira
 * las declaraciones solas: sin un límite vigente no compone nada y el resultado de quien lo llama
 * queda como siempre.
 */
export function avisos(rutas, { hoy } = {}) {
  const db = abrirLedgerDeLectura(rutas.db, "app-local");
  if (!db) return null;
  let hay;
  try {
    hay = tablaExiste(db, "declaracion") && Object.keys(limitesEnMes(declaracionesVigentes(leerDeclaraciones(db), { hoy }).limite_por_categoria, hoy.slice(0, 7))).length > 0;
  } finally { db.close(); }
  if (!hay) return null;
  const est = presupuesto.leer(rutas, { hoy });
  if (!est.ok) return null;
  return avisosDelPresupuesto(presupuesto.ver(est).presupuesto.por_categoria);
}

export const limites = Object.freeze({ leer, simular, aplicar, avisos });
