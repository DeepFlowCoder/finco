// acciones/nivel — FIJAR EL NIVEL POR DEFECTO del plan desde la app (D-9 de la auditoría UX, recibo
// 0315): conservador, moderado o agresivo.
//
// LA MISMA PUERTA QUE LA TERMINAL. `sh ops/presupuesto.sh declarar` guarda el nivel con
// `onboarding-mantenimiento set-declaracion --clase nivel-de-ajuste --mes <mes de hoy> --fecha <hoy>`
// y el PORCENTAJE por STDIN; este acto escribe por ESE hijo, con esas banderas y ese STDIN, así que
// el libro queda igual venga de donde venga (la prueba de identidad lo compara byte a byte). El
// porcentaje de cada nivel no se teclea: es el de `NIVELES_DE_AJUSTE` (100 · 60 · 30), los tres que
// el guion le dice al capitán. Un nivel «otro» (un porcentaje suelto) sigue siendo cosa de la
// terminal: la app sólo ofrece los tres ratificados.
//
// UN ACTO = `{leer, simular, aplicar}`, como todo acto de la app (`comun.mjs`):
//   · `leer(rutas, {hoy})`   — abre el libro en SÓLO LECTURA (`pagos-disco`): las declaraciones
//     guardadas, los insumos y el `ModeloPagos`. Su HUELLA cubre las dos cosas.
//   · `simular(est, pedido)` — PURO. Juzga el nivel (uno de los tres; distinto del que ya rige), arma
//     el `ModeloPagos` EN MEMORIA con la declaración nueva (las MISMAS reglas de vigencia,
//     `declaracionesVigentes`) y enseña el antes/después (`fotoDelNivel`). Devuelve el acto y su
//     TOKEN. No escribe.
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`, nada escrito) y
//     entrega al hijo, que vuelve a juzgar la forma (`erroresDeDeclaracion`).
//
// CERO ESTADO EN RAM: cada petición relee. Nada de acá imprime.

import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abrirLedgerDeLectura, insumosDePagos } from "../pagos-disco.mjs";
import { tablaExiste, leerDeclaraciones } from "../ledger.mjs";
import { construirModeloPagos } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { declaracionesVigentes, erroresDeDeclaracion } from "../declaraciones.mjs";
import { NIVELES_DE_AJUSTE } from "../presupuesto-modelo.mjs";
import { nivelDelTablero } from "../tablero-hogar-modelo.mjs";
import { correr } from "../verificar-receptor.mjs";
import { estable, negativa } from "./comun.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const CLI_MANTENIMIENTO = join(RAIZ, "scripts", "onboarding-mantenimiento.mjs");
export const ESPERA_NIVEL_MS = 30000;
/** La clase de la declaración: la MISMA que pregunta `ops/presupuesto.sh declarar` («nivel de ajuste»). */
export const CLASE_NIVEL = "nivel-de-ajuste";

/** Las categorías con que fijar el nivel se NIEGA, con su glosa en «tú». */
export const GLOSAS_DE_NIVEL = Object.freeze({
  "nivel-invalido": "desde aquí se fija uno de los tres niveles: conservador, moderado o agresivo",
  "nivel-ya-fijado": "ese ya es tu nivel: no hay nada que guardar",
});

const sha = (t) => createHash("sha256").update(t).digest("hex");
const pctDe = (nombre) => NIVELES_DE_AJUSTE.find((n) => n.nombre === nombre)?.pct ?? null;

/** Arma y valida el modelo con unas declaraciones (las leídas o las simuladas). */
function modeloCon(insumos, filas, hoy) {
  const ins = { ...insumos, declaraciones: declaracionesVigentes(filas, { hoy }) };
  const modelo = construirModeloPagos(ins, { hoy });
  return validarModeloPagos(modelo).ok ? { insumos: ins, modelo } : null;
}

// ── LEER ─────────────────────────────────────────────────────────────────────────────────────

/** El estado del acto, leído UNA vez y en sólo lectura. `rutas` = {db, raiz?}. */
export function leer(rutas, { hoy } = {}) {
  const db = abrirLedgerDeLectura(rutas.db, "app-local");
  if (!db) return negativa("modelo-ilegible", { detalle: "libro-ausente" });
  try {
    if (!tablaExiste(db, "tarjeta")) return negativa("modelo-ilegible", { detalle: "sin-modelo-del-hogar" });
    const filas = leerDeclaraciones(db);
    const insumos = insumosDePagos({ db, dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy });
    const m = modeloCon(insumos, filas, hoy);
    if (!m) return negativa("modelo-ilegible", { detalle: "modelo-invalido" });
    return { ok: true, hoy, rutas, filas, insumos: m.insumos, modelo: m.modelo, huella: sha(estable({ filas, modelo: m.modelo })) };
  } finally { db.close(); }
}

// ── LA FOTO ──────────────────────────────────────────────────────────────────────────────────

/**
 * Lo que fijar el nivel cambia, antes y después, con los mismos campos: el nivel que rige (y si
 * está declarado), lo que sobra para deuda cada mes al calcularlo y cuándo quedarías libre de
 * deudas con el orden recomendado. Los montos viajan en centavos (la página es de la app, con montos).
 */
export function fotoDelNivel(modelo) {
  const nivel = nivelDelTablero(modelo);
  const esc = modelo.plan.escenarios.find((e) => e.nombre === nivel.declarado) ?? null;
  const rec = esc?.ordenes.find((o) => o.clave === "recomendado") ?? null;
  const k = modelo.plan.presupuesto?.capacidad?.a_deuda ?? null;
  return {
    nivel: { nombre: nivel.declarado, pct: esc?.pct ?? null, fuente: nivel.fuente },
    a_deuda: { centavos: Number.isInteger(k?.centavos) ? k.centavos : null, motivo: k?.motivo ?? null },
    libre_en: { mes: rec?.libre_en ?? null, motivo: rec?.motivo ?? esc?.motivo ?? (esc ? null : "nivel-sin-escenario") },
  };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

/** Los argumentos del hijo: las MISMAS banderas que `ops/presupuesto.sh declarar` (el % va por STDIN). */
export function argumentosDeNivel(plan) {
  return [CLI_MANTENIMIENTO, "set-declaracion", "--clase", CLASE_NIVEL, "--mes", plan.declaracion.mes, "--fecha", plan.declaracion.declarado_en, "--db", plan.rutas.db];
}

/**
 * SIMULAR fijar un nivel. `pedido` = {nivel}. Niega con `nivel-rechazado` y la categoría (`errores`,
 * con su glosa en `glosas`). No escribe.
 */
export function simular(est, pedido = {}) {
  const nombre = String(pedido?.nivel ?? "").trim();
  const niega = (cat) => negativa("nivel-rechazado", { errores: [cat], glosas: [GLOSAS_DE_NIVEL[cat] ?? cat] });
  const pct = pctDe(nombre);
  if (pct == null) return niega("nivel-invalido");
  const antes = fotoDelNivel(est.modelo);
  if (antes.nivel.fuente === "declarado" && antes.nivel.nombre === nombre) return niega("nivel-ya-fijado");

  // La declaración, con la forma que el hijo juzgará (mes y fecha de HOY, como el guion).
  const declaracion = { clase: CLASE_NIVEL, sujeto: null, mes: est.hoy.slice(0, 7), pct, declarado_en: est.hoy };
  const errores = erroresDeDeclaracion(declaracion, { hoy: est.hoy });
  if (errores.length) return negativa("nivel-rechazado", { errores, glosas: errores });

  // EL HOGAR CON EL NIVEL, en memoria: la declaración de ese mes REEMPLAZA a la que hubiera (como
  // `guardarDeclaracion`) y la vigencia la decide la MISMA función que al leer.
  const filas = [...est.filas.filter((f) => !(f.clase === CLASE_NIVEL && (f.sujeto ?? null) === null && f.mes === declaracion.mes)), { ...declaracion, centavos: null, fuente: "declarado" }];
  const m = modeloCon(est.insumos, filas, est.hoy);
  if (!m) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });
  const despues = fotoDelNivel(m.modelo);

  const firma = { accion: "nivel", declaracion, base: est.huella };
  return { ok: true, accion: "nivel", rutas: est.rutas, nivel: nombre, declaracion, antes, despues, token: sha(estable(firma)) };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/**
 * APLICAR: con el token de lo simulado y por el CLI hijo. No decide: compara y entrega; el hijo
 * vuelve a juzgar. Fail-closed: sin token o con el hijo negándose, no afirma nada escrito.
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "nivel") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const r = await ejecutar(argumentosDeNivel(plan), { esperaMs: ESPERA_NIVEL_MS, entrada: `${plan.declaracion.pct}\n` });
  if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado");
  if (r?.codigo !== 0 || !/DECLARADO —/.test(String(r?.stdout ?? ""))) return negativa("nivel-rechazo", { codigo: r?.codigo ?? null });
  return { ok: true, escrito: true, nivel: plan.nivel, pct: plan.declaracion.pct, desde: plan.declaracion.mes };
}

export const nivel = Object.freeze({ leer, simular, aplicar });
