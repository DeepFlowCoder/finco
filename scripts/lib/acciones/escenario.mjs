// acciones/escenario — «ARMAR ESCENARIO» desde la app (recibo 0331): mirar un escenario y, si el
// capitán quiere, volverlo su plan con «Usar este escenario».
//
// MIRAR NO ESCRIBE. `ver` arma el escenario con lo que trae el formulario (`escenario.mjs`, PURO) y
// nada más: mover un control y tocar «Recalcular» relee el libro y vuelve a calcular.
//
// GUARDAR ESCRIBE POR LA PUERTA DE SIEMPRE, y sólo lo que tiene declaración. Las tres variables que
// el modelo ya sabe guardar —el nivel, lo mixto y lo sin categoría (`GUARDABLES`)— se escriben con el
// MISMO hijo y las MISMAS banderas que `sh ops/presupuesto.sh declarar` (`onboarding-mantenimiento
// set-declaracion`, el porcentaje por STDIN): el libro queda igual venga de donde venga. Lo demás
// (recortes y bajas por categoría, plazo, abono extra, colchón, extraordinarios, orden a mano) NO tiene
// declaración: la simulación lo DICE (`no_se_guarda`, con su porqué) y no lo escribe. Inventar una
// declaración sería enmienda de D2 + migración, y no es de este acto.
//
// UN ACTO = `{leer, ver, simular, aplicar}`, como todo acto de la app (`comun.mjs`):
//   · `leer(rutas, {hoy})`  — abre el libro en SÓLO LECTURA (`escenario-disco`): el `ModeloPagos`,
//     sus insumos, las declaraciones guardadas y la base del escenario. Su HUELLA cubre las dos cosas.
//   · `ver(est, cuerpo)`    — PURO: el escenario del formulario, con las glosas de cada motivo.
//   · `simular(est, cuerpo)` — PURO: qué declaraciones se escribirían, el modelo EN MEMORIA con ellas
//     (antes/después) y el TOKEN. No escribe.
//   · `aplicar(plan, {token})` — compara el token (distinto ⇒ `simulacion-caducada`) y entrega cada
//     declaración al hijo, que vuelve a juzgarla. Un hijo que se niega corta el resto, y el acuse dice
//     cuáles sí se escribieron.
//
// CERO ESTADO EN RAM: cada petición relee. Nada de acá imprime.

import { createHash } from "node:crypto";
import { leerEscenario } from "../escenario-disco.mjs";
import {
  armarEscenario, variablesVigentes, GUARDABLES, NO_SE_GUARDA, MOTIVOS_DE_ESCENARIO, ORDENES_DE_ESCENARIO,
} from "../escenario.mjs";
import { construirModeloPagos, glosaDeMotivo } from "../pagos-modelo.mjs";
import { validarModeloPagos } from "../pagos-contrato.mjs";
import { declaracionesVigentes, erroresDeDeclaracion, GLOSA_DE_ERROR } from "../declaraciones.mjs";
import { correr } from "../verificar-receptor.mjs";
import { CLI_MANTENIMIENTO, ESPERA_NIVEL_MS, fotoDelNivel } from "./nivel.mjs";
import { estable, negativa } from "./comun.mjs";

const sha = (t) => createHash("sha256").update(t).digest("hex");

/** Las glosas del acto que no son de una celda del plan: las del escenario y las suyas. */
export const GLOSAS_DE_ESCENARIO = Object.freeze({
  ...MOTIVOS_DE_ESCENARIO,
  "nivel-sin-escenario": "tu nivel no tiene escenario en el plan: no hay nada con qué comparar",
  "nada-que-guardar": "no moviste nada que se guarde: las variables que tienen declaración (nivel, mixto, sin categoría) siguen como en tu plan",
});

/** La glosa de un motivo: la del plan (`pagos-modelo`) o la del escenario. Nunca vacía. */
export function glosaDe(motivo) {
  if (motivo == null) return null;
  return GLOSAS_DE_ESCENARIO[motivo] ?? glosaDeMotivo(motivo) ?? `no se pudo calcular (${motivo})`;
}

// ── LEER ─────────────────────────────────────────────────────────────────────────────────────

/**
 * El estado del acto, leído UNA vez y en sólo lectura. `rutas` = {db, raiz?, taxonomia?, local?,
 * store?}: con las rutas de la categorización viva de la app, el gasto se compone como en el tablero.
 */
export function leer(rutas, { hoy } = {}) {
  const categorizacion = rutas.taxonomia ? { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store } : null;
  let r;
  try {
    r = leerEscenario({ dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy, categorizacion, quien: "app-local /escenario" });
  } catch (e) {
    return negativa("modelo-ilegible", { detalle: e?.codigo ?? e?.code ?? "escenario-ilegible" });
  }
  if (!r.ok) return negativa("modelo-ilegible", { detalle: r.motivo });
  return {
    ok: true, hoy, rutas, modelo: r.modelo, insumos: r.insumos, filas: r.filas, base: r.base,
    huella: sha(estable({ filas: r.filas, modelo: r.modelo })),
  };
}

// ── VER ──────────────────────────────────────────────────────────────────────────────────────

/** Los campos del formulario que dicen ESTAS variables (para «Usar este escenario» y para guardar). */
export function cuerpoDeVariables(base, v) {
  const c = {
    nivel: String(v.nivel), mixto: String(v.pct_mixto), sincat: String(v.pct_sincat),
    extra: (v.extra_centavos / 100).toFixed(2), colchon: String(v.colchon_meses), paralelo: String(v.paralelo_pct),
    extra_deuda: String(v.extra_deuda_pct), orden: v.orden,
  };
  if (base.marcada && Number.isInteger(v.plazo)) c.plazo = String(v.plazo);
  for (const [k, p] of Object.entries(v.recortes)) c[`r.${k}`] = String(p);
  for (const [k, centavos] of Object.entries(v.bajas)) c[`baja.${k}`] = (centavos / 100).toFixed(2);
  if (v.orden === "manual") for (const d of base.ordenables) c[`pos.${d.etiqueta}`] = String(v.posiciones[d.etiqueta] ?? d.lugar);
  return c;
}

/**
 * EL ESCENARIO del formulario, listo para dibujar: lo que armó `escenario.mjs` más las glosas de
 * cada motivo que la página dice y lo que la vista necesita para los controles. PURO.
 */
export function ver(est, cuerpo = {}) {
  const b = est.base;
  const a = armarEscenario(b, cuerpo);
  const motivos = new Set([a.motivo, a.escenario?.motivo, b.vigente.motivo, a.escenario?.extraordinarios?.motivo, a.diferencia?.motivo,
    b.motivoCategorias, b.marcada ? null : "sin-marcada", ...a.errores.map((e) => e.motivo)].filter(Boolean));
  return {
    hoy: est.hoy,
    vigente: b.vigente,
    variables: a.variables,
    vigentes: variablesVigentes(b),
    tecleado: a.tecleado,
    errores: a.errores.map((e) => ({ ...e, glosa: glosaDe(e.motivo) })),
    categorias: b.categorias,
    bajables: b.bajables,
    ordenables: b.ordenables,
    ordenes: [...ORDENES_DE_ESCENARIO],
    marcada: b.marcada,
    inicio_mes: b.inicioMes,
    extraordinarios: { n: b.extraordinarios.n, desde: b.extraordinarios.desde, hasta: b.extraordinarios.hasta },
    escenario: a.escenario,
    identidad: a.identidad,
    diferencia: a.diferencia,
    motivo: a.motivo,
    movidas: a.movidas.map((m) => ({ ...m, glosa: m.guardable ? null : NO_SE_GUARDA[m.variable] })),
    glosas: Object.fromEntries([...motivos].map((m) => [m, glosaDe(m)])),
    // Lo que lleva el formulario de «Usar este escenario»: las variables YA leídas, no lo tecleado.
    usar: a.escenario && a.identidad.ok ? cuerpoDeVariables(b, a.variables) : null,
  };
}

// ── SIMULAR ──────────────────────────────────────────────────────────────────────────────────

/** Arma y valida el modelo con unas declaraciones (las simuladas). */
function modeloCon(insumos, filas, hoy) {
  const modelo = construirModeloPagos({ ...insumos, declaraciones: declaracionesVigentes(filas, { hoy }) }, { hoy });
  return validarModeloPagos(modelo).ok ? modelo : null;
}

/** Los argumentos del hijo: las MISMAS banderas que `ops/presupuesto.sh declarar` (el % va por STDIN). */
export function argumentosDeDeclaracion(d, db) {
  return [CLI_MANTENIMIENTO, "set-declaracion", "--clase", d.clase, "--mes", d.mes, "--fecha", d.declarado_en, "--db", db];
}

/**
 * SIMULAR volver el escenario tu plan. Niega con `escenario-rechazado` (variables que no se
 * entienden, o una declaración que su juez no admite) y con `nada-que-guardar`. No escribe.
 */
export function simular(est, cuerpo = {}) {
  const b = est.base;
  const a = armarEscenario(b, cuerpo);
  if (a.errores.length) return negativa("escenario-rechazado", { errores: a.errores.map((e) => e.motivo), glosas: a.errores.map((e) => glosaDe(e.motivo)) });
  const vig = variablesVigentes(b);
  const mes = est.hoy.slice(0, 7);
  const declaraciones = Object.entries(GUARDABLES)
    .filter(([variable]) => a.variables[variable] !== vig[variable])
    .map(([variable, clase]) => ({ variable, clase, sujeto: null, mes, pct: a.variables[variable], antes: vig[variable], declarado_en: est.hoy }));
  const noSeGuarda = a.movidas.filter((m) => !m.guardable).map((m) => ({ variable: m.variable, glosa: NO_SE_GUARDA[m.variable] }));
  if (!declaraciones.length) return negativa("escenario-rechazado", { errores: ["nada-que-guardar"], glosas: [glosaDe("nada-que-guardar")], no_se_guarda: noSeGuarda });
  const errores = declaraciones.flatMap((d) => erroresDeDeclaracion(d, { hoy: est.hoy }));
  if (errores.length) return negativa("escenario-rechazado", { errores, glosas: errores.map((e) => GLOSA_DE_ERROR[e] ?? e) });

  // EL HOGAR CON LAS DECLARACIONES, en memoria: la de ese mes REEMPLAZA a la que hubiera (como la
  // terminal) y la vigencia la decide la MISMA función que al leer.
  const mismas = (f) => declaraciones.some((d) => f.clase === d.clase && (f.sujeto ?? null) === null && f.mes === d.mes);
  const filas = [...est.filas.filter((f) => !mismas(f)), ...declaraciones.map((d) => ({ clase: d.clase, sujeto: null, mes: d.mes, pct: d.pct, centavos: null, fuente: "declarado", declarado_en: d.declarado_en }))];
  const despues = modeloCon(est.insumos, filas, est.hoy);
  if (!despues) return negativa("modelo-ilegible", { detalle: "simulacion-invalida" });

  const escritura = declaraciones.map(({ clase, mes: m, pct, declarado_en }) => ({ clase, mes: m, pct, declarado_en }));
  return {
    ok: true, accion: "escenario", rutas: est.rutas, declaraciones, no_se_guarda: noSeGuarda,
    antes: fotoDelNivel(est.modelo), despues: fotoDelNivel(despues),
    variables: a.variables,
    token: sha(estable({ accion: "escenario", declaraciones: escritura, base: est.huella })),
  };
}

// ── APLICAR ──────────────────────────────────────────────────────────────────────────────────

/**
 * APLICAR: con el token de lo simulado y por el CLI hijo, una declaración tras otra. No decide:
 * compara y entrega; el hijo vuelve a juzgar. Fail-closed: sin token no corre nada; un hijo que se
 * niega corta el resto y el acuse dice cuáles SÍ quedaron escritas (`escritas`).
 */
export async function aplicar(plan, { token } = {}, ejecutar = correr) {
  if (!plan || plan.ok !== true || typeof plan.token !== "string" || plan.accion !== "escenario") return negativa("plan-invalido");
  if (token !== plan.token) return negativa("simulacion-caducada");
  const escritas = [];
  for (const d of plan.declaraciones) {
    const r = await ejecutar(argumentosDeDeclaracion(d, plan.rutas.db), { esperaMs: ESPERA_NIVEL_MS, entrada: `${d.pct}\n` });
    if (r?.motivo === "tiempo-agotado") return negativa("tiempo-agotado", { escritas });
    if (r?.codigo !== 0 || !/DECLARADO —/.test(String(r?.stdout ?? ""))) return negativa("escenario-rechazo", { escritas, codigo: r?.codigo ?? null });
    escritas.push(d.variable);
  }
  return { ok: true, escrito: true, escritas, declaraciones: plan.declaraciones };
}

export const escenario = Object.freeze({ leer, ver, simular, aplicar });
