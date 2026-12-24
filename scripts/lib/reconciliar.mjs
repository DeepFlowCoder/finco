// @ts-check
// reconciliar — snapshot + variance + reconciliación estado↔ledger (SPEC-finanzas§reconciliación).
//
// SCOPE de esta fase (construible sobre sintético; el resto necesita datos reales/onboarding):
//   - snapshot point-in-time derivado del ledger categorizado (neto, por-categoría);
//   - variance-a-presupuesto (gastado vs target por categoría);
//   - recuperable APARTE (reusa `meta='recuperable'` de §categorización);
//   - reconciliación estado↔ledger (consistencia de saldos corridos).
// La trayectoria de payoff y el progreso de metas se derivan del modelo del hogar y se
// guardan junto al snapshot. El orden NO se vuelve a decidir aquí: `hitosDeDeuda` consume
// `ordenPayoff`, que sigue siendo la fuente única.
//
// LEAK RULE: las funciones puras devuelven la estructura CON montos (para que el CLI
// decida qué mostrar); el snapshot vive en `ledger.sqlite` (gitignored). El CLI reporta
// leak-safe por default (estados/conteos + dirección de variance), montos solo con
// --montos. Funciones puras → node-testables.

import { hitosDeDeuda } from "./hitos-deuda.mjs";
import { totalDeuda } from "./tarjetas.mjs";

/**
 * Foto de la deuda que vuelve visible el checklist secuenciado de payoff.
 * La secuencia sale COMPLETA de `hitosDeDeuda`; este módulo sólo adjunta el saldo
 * point-in-time que se persistirá para formar una trayectoria entre snapshots.
 */
export function snapshotDeDeuda(tarjetas = [], prestamos = [], opts = {}) {
  const hitos = hitosDeDeuda(tarjetas, prestamos, { metodo: opts.metodo || "avalancha" });
  if (!hitos.ok) return hitos;
  const total = totalDeuda(tarjetas, prestamos);
  const saldoPorClave = new Map(/** @type {[string, number][]} */ ([
    ...tarjetas.map((t) => [`tarjeta|${t.etiqueta}`, t.saldo_centavos]),
    ...prestamos.map((p) => [`prestamo|${p.etiqueta}`, p.monto_centavos]),
  ]));
  const conSaldo = (x, estado, extra = {}) => ({
    etiqueta: x.etiqueta,
    tipo: x.tipo,
    estado,
    saldo_centavos: saldoPorClave.get(`${x.tipo}|${x.etiqueta}`) ?? null,
    ...extra,
  });
  const trayectoria = [
    ...hitos.listos.map((x) => conSaldo(x, "listo", { motivo: x.motivo, posicion: null, precedida_por: null })),
    ...(hitos.siguiente ? [conSaldo(hitos.siguiente, "siguiente", { motivo: null, posicion: 1, precedida_por: null })] : []),
    ...hitos.pendientes.map((x) => conSaldo(x, "pendiente", {
      motivo: null, posicion: x.posicion, precedida_por: x.precedida_por,
    })),
    ...hitos.sin_dato.map((x) => conSaldo(x, "sin-dato", { motivo: "sin-dato", posicion: null, precedida_por: null })),
  ];
  return {
    ok: true,
    metodo: hitos.metodo,
    politica: hitos.politica,
    completo: hitos.completo && total.completo,
    deuda_centavos: total.deuda_centavos,
    a_favor_centavos: total.a_favor_centavos,
    n_deudas: total.n_deudas,
    n_listos: hitos.n_listos,
    n_sin_dato: hitos.sin_dato.length,
    hitos,
    trayectoria,
  };
}

/**
 * Progreso de las metas declarado por la capa de categorización.
 *
 * Una fila con `meta=<etiqueta>` aporta `-monto_centavos`: una salida suma avance y
 * una devolución lo revierte. Sin target no se calcula ningún porcentaje ni brecha;
 * contar esa meta como 0% convertiría ausencia de cifra en una afirmación.
 */
export function progresoDeMetas(metas = [], filas = []) {
  return metas.map((meta) => {
    const ligadas = filas.filter((f) => f.meta === meta.etiqueta && Number.isInteger(f.monto_centavos));
    const base = {
      etiqueta: meta.etiqueta,
      declarado: Number.isInteger(meta.target_centavos),
      motivo: Number.isInteger(meta.target_centavos) ? null : "sin-target",
      target_centavos: Number.isInteger(meta.target_centavos) ? meta.target_centavos : null,
      deadline: meta.deadline || null,
      n_movimientos: ligadas.length,
    };
    if (!base.declarado) return {
      ...base,
      acumulado_centavos: null,
      brecha_centavos: null,
      progreso_pct: null,
      estado: "no-declarada",
    };
    const acumulado = ligadas.reduce((s, f) => s - f.monto_centavos, 0);
    const target = base.target_centavos;
    const pct = target === 0 ? (acumulado >= 0 ? 100 : 0) : (acumulado / target) * 100;
    return {
      ...base,
      acumulado_centavos: acumulado,
      brecha_centavos: Math.max(0, target - acumulado),
      progreso_pct: Number(pct.toFixed(2)),
      estado: acumulado >= target ? "alcanzada" : acumulado <= 0 ? "sin-avance" : "en-progreso",
    };
  });
}

/** Resume la serie append-only sin filtrar cifras: sólo dirección y cantidad de puntos. */
export function resumirTrayectoriaDeuda(puntos = []) {
  if (!puntos.length) return { puntos: 0, direccion: "sin-datos", ultimo_movimiento: "sin-datos" };
  const ordenados = [...puntos].sort((a, b) => a.snapshot_id - b.snapshot_id);
  const dir = (a, b) => b < a ? "baja" : b > a ? "sube" : "igual";
  return {
    puntos: ordenados.length,
    direccion: ordenados.length < 2 ? "sin-cambio" : dir(ordenados[0].deuda_centavos, ordenados.at(-1).deuda_centavos),
    ultimo_movimiento: ordenados.length < 2 ? "sin-cambio" : dir(ordenados.at(-2).deuda_centavos, ordenados.at(-1).deuda_centavos),
  };
}

/**
 * Ventana temporal de un snapshot. `YYYY-MM` → el mes completo.
 * Existe porque un snapshot SIN ventana declarada es un número falso esperando: suma toda
 * la historia y la compara contra un target mensual (vector A6 del inventario de harness).
 */
export function ventanaDeMes(periodo) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(periodo || ""));
  if (!m) return null;
  const anio = Number(m[1]), mes = Number(m[2]);
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return { desde: `${m[1]}-${m[2]}-01`, hasta: `${m[1]}-${m[2]}-${String(ultimo).padStart(2, "0")}`, meses: 1 };
}

/** Cuántos meses calendario abarca una ventana. null ⇒ desconocida (ventana no declarada). */
export function mesesDeVentana(ventana) {
  if (!ventana || !ventana.desde || !ventana.hasta) return null;
  const [a1, m1] = ventana.desde.split("-").map(Number);
  const [a2, m2] = ventana.hasta.split("-").map(Number);
  return (a2 - a1) * 12 + (m2 - m1) + 1;
}

/**
 * ¿Se puede comparar contra un presupuesto MENSUAL en esta ventana?
 * Fail-closed: sólo si la ventana está declarada y abarca exactamente 1 mes.
 */
export function presupuestoAplicable(ventana) {
  return mesesDeVentana(ventana) === 1;
}

/** Serie mensual derivada del ledger: la base de "cómo se mueve el largo plazo". */
export function serieMensual(filas) {
  const meses = {};
  for (const f of filas) {
    const k = String(f.fecha || "").slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(k)) continue;
    if (!meses[k]) meses[k] = { mes: k, n: 0, ingreso_centavos: 0, gasto_centavos: 0, neto_centavos: 0, mecanica_centavos: 0, n_mecanica: 0, porCategoria: {} };
    const b = meses[k];
    const m = f.monto_centavos | 0;
    b.n++;
    if (tipoDeCategoria(f.categoria) === "mecanica") {
      b.mecanica_centavos = (b.mecanica_centavos || 0) + m;
      b.n_mecanica = (b.n_mecanica || 0) + 1;
    } else {
      b.neto_centavos += m;
      if (m >= 0) b.ingreso_centavos += m; else b.gasto_centavos += m;
    }
    const cat = f.categoria;
    if (!b.porCategoria[cat]) b.porCategoria[cat] = { tipo: tipoDeCategoria(cat), total_centavos: 0, n: 0 };
    b.porCategoria[cat].total_centavos += m;
    b.porCategoria[cat].n++;
  }
  return Object.values(meses).sort((a, b) => a.mes.localeCompare(b.mes));
}

/**
 * Participación % de cada categoría dentro del total de SALIDA de la ventana.
 *
 * DENOMINADOR = todo lo que sale (total_centavos < 0), **incluido `sin-categoria`**.
 * Filtrar por `tipo === "gasto"` dejaba lo no categorizado FUERA del denominador, y eso
 * hace que la vista mienta por omisión: con cobertura baja, la categoría que más pegó
 * se lleva un porcentaje enorme de un total que no es el total. Un número falso no se
 * arregla con una nota al pie; se arregla con el denominador correcto.
 *
 * Devuelve porcentajes y conteos — NUNCA montos.
 * @returns {{filas:Array<{categoria,pct,n,sinCategorizar:boolean}>, cobertura_pct:number}}
 */
export function participacionDeGasto(porCategoria) {
  const salidas = Object.entries(porCategoria)
    .filter(([, i]) => i.tipo !== "mecanica")      // asiento contable ≠ dinero que sale
    .filter(([, i]) => i.total_centavos < 0);
  const total = salidas.reduce((a, [, i]) => a + Math.abs(i.total_centavos), 0);
  if (total === 0) return { filas: [], cobertura_pct: 0 };
  const sinCat = salidas
    .filter(([cat, i]) => i.tipo !== "gasto" || cat === "sin-categoria")
    .reduce((a, [, i]) => a + Math.abs(i.total_centavos), 0);
  const filas = salidas
    .map(([cat, i]) => ({
      categoria: cat,
      pct: (Math.abs(i.total_centavos) / total) * 100,
      n: i.n ?? null,
      sinCategorizar: i.tipo !== "gasto" || cat === "sin-categoria",
    }))
    .sort((a, b) => b.pct - a.pct);
  return { filas, cobertura_pct: ((total - sinCat) / total) * 100 };
}

/** tipo derivado del id de categoría (ingreso.* / gasto.*), o null. */
export function tipoDeCategoria(categoria) {
  if (typeof categoria !== "string") return null;
  if (categoria.startsWith("ingreso")) return "ingreso";
  if (categoria.startsWith("gasto")) return "gasto";
  if (categoria.startsWith("mecanica")) return "mecanica";
  return null;
}

/**
 * Snapshot derivado de las filas categorizadas del ledger.
 * @param {Array<{categoria,meta,monto_centavos}>} filas
 * @param {Object<string,number>} presupuesto  categoria → target_centavos (gasto)
 * @param {{ ventana?: any }} [opts]
 * @returns {{neto_centavos,ingreso_centavos,gasto_centavos,recuperable_centavos,mecanica_centavos,n_mecanica,
 *            n_transacciones, ventana, meses_de_ventana, presupuesto_aplicable, porCategoria: Object}}
 */
export function snapshotDesdeLedger(filas, presupuesto = {}, opts = {}) {
  // Gate A6: sin ventana de UN mes, el presupuesto mensual NO aplica y no se finge que sí.
  const aplicaPresupuesto = opts.ventana === undefined ? true : presupuestoAplicable(opts.ventana);
  let neto = 0, ingreso = 0, gasto = 0, recuperable = 0, mecanica = 0, nMecanica = 0;
  const porCategoria = {};
  for (const f of filas) {
    const m = f.monto_centavos | 0;
    const esMecanica = tipoDeCategoria(f.categoria) === "mecanica";
    if (esMecanica) {
      // Excluido de neto/ingreso/gasto, pero CONTADO aparte: nada desaparece en silencio.
      mecanica += m; nMecanica++;
      const catM = f.categoria;
      if (!porCategoria[catM]) porCategoria[catM] = { tipo: "mecanica", total_centavos: 0, n: 0 };
      porCategoria[catM].total_centavos += m; porCategoria[catM].n++;
      continue;
    }
    neto += m;
    if (m >= 0) ingreso += m; else gasto += m;
    if (f.meta === "recuperable") recuperable += m;
    const cat = f.categoria;
    if (!porCategoria[cat]) porCategoria[cat] = { tipo: tipoDeCategoria(cat), total_centavos: 0, n: 0 };
    porCategoria[cat].total_centavos += m;
    porCategoria[cat].n++;
  }
  // Variance por categoría de gasto con presupuesto: gastado − target.
  for (const [cat, info] of Object.entries(porCategoria)) {
    const target = presupuesto[cat];
    if (info.tipo === "gasto" && Number.isInteger(target) && aplicaPresupuesto) {
      const gastado = -info.total_centavos; // total de gasto es negativo
      info.presupuesto_centavos = target;
      info.variance_centavos = gastado - target;
      info.estado = info.variance_centavos > 0 ? "sobre" : info.variance_centavos < 0 ? "bajo" : "en-linea";
    } else {
      info.presupuesto_centavos = null;
      info.variance_centavos = null;
      info.estado = info.tipo === "gasto" && Number.isInteger(target) && !aplicaPresupuesto
        ? "presupuesto-no-aplicable"
        : "sin-presupuesto";
    }
  }
  return {
    neto_centavos: neto,
    ingreso_centavos: ingreso,
    gasto_centavos: gasto,
    recuperable_centavos: recuperable,
    mecanica_centavos: mecanica,
    n_mecanica: nMecanica,
    n_transacciones: filas.length,
    ventana: opts.ventana ?? null,
    meses_de_ventana: mesesDeVentana(opts.ventana ?? null),
    presupuesto_aplicable: aplicaPresupuesto,
    porCategoria,
  };
}

/**
 * Reconcilia un estado contra el ledger por consistencia del saldo corrido:
 * saldo[i] − saldo[i-1] debe igualar monto[i]. Leak-safe (fila + motivo, sin montos).
 *
 * NO-VERIFICABLE explícito (FC-026 reserva/D1): si NINGUNA fila trae saldo (`verificadas===0`)
 * el resultado es `{ok:false, verificable:false}` con motivo — NO un verde vacío. "Cuadra
 * habiendo chequeado nada" es la misma clase de fail-open que la reserva 3 de FC-025, y acá
 * está en el camino del dinero. Un insumo de ACTIVIDAD (tarjeta) no trae saldo corrido → cae
 * legítimamente en NO-VERIFICABLE; el CLI lo distingue de "reconcilió".
 * @param {Array<{monto_centavos,saldo_centavos}>} filas  en orden cronológico
 * @returns {{ok:boolean, verificable:boolean, inconsistencias:Array<{fila,motivo}>, verificadas:number, motivo:(string|null)}}
 */
export function reconciliarSaldos(filas) {
  const inconsistencias = [];
  let verificadas = 0;
  for (let i = 1; i < filas.length; i++) {
    const prev = filas[i - 1].saldo_centavos;
    const cur = filas[i].saldo_centavos;
    const m = filas[i].monto_centavos;
    if (!Number.isInteger(prev) || !Number.isInteger(cur) || !Number.isInteger(m)) continue; // sin saldo → no cuenta
    verificadas++;
    if (cur - prev !== m) inconsistencias.push({ fila: i + 1, motivo: "saldo-inconsistente" });
  }
  const verificable = verificadas > 0;
  const motivo = verificable ? null : (filas.length < 2 ? "sin-filas-comparables" : "sin-columna-saldo");
  return {
    ok: verificable && inconsistencias.length === 0, // ok EXIGE haber verificado algo
    verificable,
    inconsistencias,
    verificadas,
    motivo,
  };
}
