// escenario — «ARMAR ESCENARIO» (recibo 0331): el capitán mueve las variables que controla de su
// plan de salida de deudas y ve en qué mes queda libre, cuánto interés paga, su tope y su rango
// diario y la deuda bajando, contra su plan vigente. PURO.
//
// QUÉ HACE, y QUÉ NO. No estrena un motor: COMPONE las funciones que el plan ya usa, con las
// variables del escenario en lugar de las vigentes:
//   · el gasto: `ventanaCompleta` → `promedioDeVentana` → `necesarioYLibre` (mixto y sin categoría);
//   · el tope: `presupuestoPorCategoria` (el tope del nivel desglosado; el recorte de UNA categoría
//     cambia sólo su parte libre) y la capacidad, `capacidadDeAbono`;
//   · las deudas y su orden: `deudasDeLosOrdenes` (el abono fijo a la marcada sale de su plazo);
//   · la simulación: `simularPlanDeuda`; el diario: `topeYDiario`;
//   · el colchón: `colchonDelPlan` (con su fracción y su paralelo como parámetros);
//   · los extraordinarios: `planDeRegistro` (aguinaldos y prestaciones de un solo mes).
//   · la BAJA de una categoría (D2 = b, recibo 0387): resta sus centavos al historial de la categoría
//     ANTES de `promedioDeVentana`, y el juez de siempre decide cuánto de eso llega a la deuda (lo
//     mixto en parte, lo de deuda entero, lo discrecional por el nivel). Jamás el costo entero.
// Lo único nuevo es leer el formulario, REORDENAR las deudas cuando el orden es manual y restar dos
// resultados para decir la diferencia.
//
// UN SOLO JUEZ CON EL TABLERO. El plan vigente NO se recalcula acá: se LEE del `ModeloPagos`
// (`plan.escenarios`, el nivel elegido, el orden recomendado), el mismo objeto que dibuja el tablero.
// Para que la comparación sea honesta, el escenario con los valores vigentes tiene que dar
// EXACTAMENTE lo mismo (`identidadConElPlan`); si no lo da, la página NO compara: lo dice.
//
// EL COLCHÓN Y LOS EXTRAORDINARIOS NO MUEVEN LA FECHA, como en el plan (SPEC-tablero§14-I: el motor
// recibe un abono constante; el colchón se CUENTA en meses previos y los extraordinarios son una
// regla). Acá se cuentan con las variables del escenario; meterlos a la fecha es una decisión
// abierta (prototipos/armar-escenario/README.md).
//
// PURO: sin `fs`, sin sqlite, sin reloj (`hoy` entra por parámetro). Centavos enteros. Devuelve
// números crudos; la pantalla de la app los dibuja con su cookie (D2).

import {
  ventanaCompleta, promedioDeVentana, necesarioYLibre, ingresoDelRegistro, reduccionDeVida,
  programadoDePrestamos, capacidadDeAbono, topeYDiario, presupuestoPorCategoria, claseDeCategoria,
  historialConBajas, limiteEnMes,
} from "./presupuesto-modelo.mjs";
import { deudasDeLosOrdenes, tramosDeTarjeta, colchonDelPlan, COLCHON_PREVIO_FRACCION, COLCHON_PARALELO_PCT } from "./plan-ahorro.mjs";
import { simularPlanDeuda } from "./abono-deuda.mjs";
import { ordenPayoff, diasEnMes } from "./tarjetas.mjs";
import { sumarMeses, mesesEntrePeriodos } from "./compromisos.mjs";
import { planDeRegistro, mensualizarPrestacion } from "./proyeccion-registro.mjs";
import { deducibleDeGmm } from "./seguros.mjs";
import {
  evaluarPagosHechos, efectoSobreCifra, referenciaDeDeuda as referenciaDeDeudaDe, saldoDePrestamoTrasPagos, tarjetasTrasPagos,
} from "./pago-hecho.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";

/** Los dos órdenes del escenario: el recomendado (D-B) o uno manual. */
export const ORDENES_DE_ESCENARIO = Object.freeze(["recomendado", "manual"]);

/** Los extraordinarios a deuda por defecto: D-E los manda a la primera deuda del orden. */
export const EXTRA_A_DEUDA_POR_DEFECTO = 100;

/** Cuántos meses de extraordinarios se cuentan: un año desde el primer mes del plan. */
export const MESES_DE_EXTRAORDINARIOS = 12;

/** El colchón previo más grande que se acepta, en meses de lo necesario. */
export const COLCHON_MESES_MAXIMO = 12;

/** El plazo más largo que se acepta para el abono fijo a la marcada, en meses. */
export const PLAZO_MAXIMO = 600;

/**
 * Las cubetas cuya categoría se puede DAR DE BAJA (D2 = b): las tres cuyo factor fija la spec
 * (`SPEC-app-local§suscripciones`). Lo necesario y lo sin categoría no son un cargo que se cancela.
 */
export const CUBETAS_DE_BAJA = Object.freeze(["mixto", "deuda", "discrecional"]);

/**
 * Las VARIABLES que se pueden guardar como declaración, con su clase (la misma de
 * `declaraciones.mjs`). Las demás NO tienen declaración: se dicen en `NO_SE_GUARDA`.
 */
export const GUARDABLES = Object.freeze({ nivel: "nivel-de-ajuste", pct_mixto: "pct-mixto-necesario", pct_sincat: "pct-sincat-necesario" });

/** Por qué cada variable no se guarda: no existe declaración que la diga (crearla es enmienda de D2 + migración). */
export const NO_SE_GUARDA = Object.freeze({
  recortes: "el recorte por categoría no tiene declaración: el plan recorta todo lo libre con el mismo nivel",
  plazo: "el plazo del abono fijo es un dato del préstamo (su ficha), no una declaración del plan",
  extra: "el abono extra no tiene declaración propia: la que existe («abono extra a mano») es el abono TOTAL y reemplaza lo calculado",
  colchon: "el tamaño del colchón y su paralelo son la regla del plan, no una declaración",
  extraordinarios: "el reparto de los extraordinarios es una regla del plan, no una declaración",
  bajas: "lo que dejas de pagar no tiene declaración: el plan lo cuenta cuando el cargo deja de aparecer en tus estados",
  orden: "el orden lo decide la avalancha más la marca «va primero» del préstamo; no hay declaración de un orden a mano",
});

/** Las negativas y huecos que nacen acá, con su glosa en «tú». */
export const MOTIVOS_DE_ESCENARIO = Object.freeze({
  "pct-invalido": "escribe un porcentaje entero de 0 a 100",
  "plazo-invalido": `escribe un plazo en meses, entero, de 1 a ${PLAZO_MAXIMO}`,
  "monto-invalido": "escribe un monto en pesos, 0 o más (ej. 1500 o 1,500.50)",
  "categoria-no-bajable": "esa categoría no tiene gasto medido que se pueda dar de baja (sólo lo mixto, lo de deuda y lo discrecional)",
  "recorte-con-limite": "esa categoría tiene tu límite propio y lo que rige es el límite: un recorte aparte no cuenta (cambia el límite para moverla)",
  "meses-invalido": `escribe los meses de colchón como número de 0 a ${COLCHON_MESES_MAXIMO} (ej. 0.5)`,
  "orden-invalido": "el orden es el recomendado o uno manual",
  "posicion-invalida": "cada lugar es un número entero, del 1 al número de deudas",
  "variables-invalidas": "hay variables que no se entienden (míralas marcadas): no se calculó nada con ellas",
  "escenario-no-reproduce-el-plan": "con los valores de tu plan, este escenario no da lo mismo que tu tablero: no se compara nada para no decirte una diferencia que no existe",
  "sin-comparar": "a uno de los dos le falta la fecha o el interés: no hay diferencia que decir",
  "sin-extraordinarios": "tu registro no tiene aguinaldos ni prestaciones de un solo mes en los próximos doce meses: la fecha no los cuenta",
  "sin-categorias": "no hay categorías recortables medidas (falta la taxonomía o el gasto del ledger): el nivel recorta todo lo libre por igual",
  "sin-marcada": "no hay un préstamo marcado «va primero»: no hay abono fijo que plazar",
});

const RE_ENTERO = /^\d+$/;
const RE_DECIMAL = /^\d+(?:\.\d+)?$/;

// ── LA BASE: lo que no cambia al mover una variable ──────────────────────────────────────────

/**
 * LA BASE del escenario: los insumos del plan armados como los arma `pagos-modelo` para el modo
 * ahorro (la deuda TRAS los pagos marcados, los tramos de cada tarjeta desde su ficha, el orden de
 * avalancha, las mensualidades de los préstamos) y el PLAN VIGENTE leído del modelo. Se arma una vez
 * por petición; las variables sólo la leen.
 *
 * @param {object} p
 * @param {object} p.modelo   el `ModeloPagos` validado (el plan vigente)
 * @param {object} p.insumos  los MISMOS insumos con que se construyó (`insumosDePagos`)
 * @param {object|null} [p.tax]  la taxonomía con que se compuso el gasto (sin ella, sin recortes por categoría)
 * @param {string} p.hoy
 */
export function baseDeEscenario({ modelo, insumos = {}, tax = null, hoy }) {
  const mesHoy = hoy.slice(0, 7);
  const inicioMes = sumarMeses(mesHoy, 1);
  const tarjetas = insumos.tarjetas ?? [];
  const prestamos = insumos.prestamos ?? [];
  const decl = insumos.declaraciones ?? {};
  const pres = insumos.presupuesto ?? {};

  // La deuda TRAS los pagos marcados (§pago-hecho-5): la MISMA regla de la resta que el modelo.
  const evaluaciones = evaluarPagosHechos({
    marcas: insumos.pagos_hechos ?? [], tarjetas, evidencia: insumos.evidencia_pagos ?? {}, prestamos, gastosFijos: insumos.gastos_fijos ?? [],
  });
  const referenciaDeDeuda = referenciaDeDeudaDe(insumos.verificaciones ?? []);
  const resta = (ev) => ev.entidad !== "gasto_fijo" && efectoSobreCifra(ev, referenciaDeDeuda(ev)).efecto === "resta";
  const marcasDe = (entidad, etq) => evaluaciones.filter((ev) => ev.entidad === entidad && normalizarEtiqueta(ev.etiqueta) === normalizarEtiqueta(etq));
  const pagadoDe = (etq) => marcasDe("tarjeta", etq).filter(resta).reduce((a, ev) => a + ev.centavos, 0);
  const tarjetasTras = tarjetasTrasPagos(tarjetas, Object.fromEntries(tarjetas.map((t) => [t.etiqueta, pagadoDe(t.etiqueta)])));
  const prestamosTras = prestamos.map((p) => {
    const r = saldoDePrestamoTrasPagos(p.monto_centavos, p.tasa, marcasDe("prestamo", p.etiqueta).filter(resta));
    return Number.isInteger(r.centavos) && r.centavos !== p.monto_centavos ? { ...p, monto_centavos: r.centavos } : p;
  });
  const hayTras = tarjetasTras.some((t, i) => t !== tarjetas[i]) || prestamosTras.some((p, i) => p !== prestamos[i]);
  const ordenSim = hayTras ? ordenPayoff(tarjetasTras, prestamosTras, "avalancha") : ordenPayoff(tarjetas, prestamos, "avalancha");
  const ordenOk = Boolean(ordenSim?.ok && ordenSim.sin_dato.length === 0);

  // Los tramos de cada tarjeta, desde su FICHA del modelo (diferido medido o declarado, promos a meses).
  const fichaPor = new Map((modelo.fichas ?? []).map((f) => [f.etiqueta, f]));
  const tramosPor = new Map(tarjetasTras.map((t) => {
    const f = fichaPor.get(t.etiqueta);
    const declarado = decl.diferido_por_etiqueta?.[t.etiqueta]?.centavos;
    const promos = f?.msi?.estado === "medido"
      ? f.msi.promos.map((p) => ({ saldo_centavos: p.saldo.centavos, mensualidad_centavos: p.mensualidad.centavos, restantes: p.restantes }))
      : null;
    return [t.etiqueta, tramosDeTarjeta({
      etiqueta: t.etiqueta, totalCentavos: t.saldo_centavos,
      diferidoCentavos: Number.isInteger(declarado) ? declarado : f?.diferido?.centavos ?? null,
      promos, parcialidadDeclarada: decl.parcialidad_por_etiqueta?.[t.etiqueta] ?? null,
    })];
  }));

  const verificadoEn = new Map((insumos.verificaciones ?? []).map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]));
  const programado = programadoDePrestamos({ prestamos, verificadoEn, periodo: mesHoy, hoy });
  const ordenes = ordenOk ? deudasDeLosOrdenes({ filas: ordenSim.filas, tramosPor, prestamosV: programado.prestamosV }) : null;
  const tasaDe = new Map(ordenOk ? ordenSim.filas.map((f) => [f.etiqueta, f.tasa]) : []);

  const vigente = planVigente(modelo);
  // D3 = b (PR 8 de §suscripciones): el plan ya cuenta las cancelaciones CONFIRMADAS por
  // `gasto_por_mes_plan` (la ventana con esas bajas restadas, armada en `pagos-disco`); el
  // escenario compara sobre la MISMA base o `identidadConElPlan` no daría el plan. Sin esa
  // clave (sin confirmadas), la composición cruda de siempre.
  const porMes = pres.gasto_por_mes_plan ?? pres.gasto_por_mes ?? null;
  const ingresos = pres.ingresos ?? [];
  const prestaciones = pres.prestaciones ?? [];

  // Las categorías RECORTABLES (las de cubeta libre o mixta medidas en la ventana), con el gasto vigente.
  // Los LÍMITES propios del hogar (SPEC-tablero§4) rigen también en el escenario: sin ellos
  // `identidadConElPlan` no daría el plan.
  const limites = decl.limite_por_categoria ?? {};
  const pc = porMes && tax ? presupuestoPorCategoria({ porMes, tax, hoy, nivelPct: 100, pctMixtoNec: vigente.pct_mixto, pctSincatNec: vigente.pct_sincat }) : null;

  return {
    hoy, mesHoy, inicioMes,
    dias: diasEnMes(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7))),
    porMes, motivoGasto: pres.motivo ?? null, tax,
    // La llave sólo existe con límites: sin ellos la base es la de siempre, byte a byte.
    ...(Object.keys(limites).length ? { limites } : {}),
    ingreso: ingresoDelRegistro({ ingresos, participantes: pres.participantes ?? [] }),
    reduccion: reduccionDeVida({ ingresos, prestaciones, hoy }).centavos,
    programado, prestamos,
    apartados: modelo.plan.presupuesto.apartados ?? null,
    ordenOk, motivoOrden: ordenOk ? null : ordenSim?.ok ? "deuda-sin-saldo" : "sin-orden",
    tramosPor, ordenSim,
    porLoQueSeSabe: [...tramosPor.values()].some((t) => t.ciego),
    marcada: ordenes?.marcada ?? null,
    // Las deudas que el orden manual puede mover: las del recomendado sin los tramos a meses (a 0 %
    // se pagan solos y van siempre al final), con su lugar recomendado.
    ordenables: ordenes ? ordenes.recomendado.filter((d) => d.tipo !== "msi").map((d, i) => ({
      etiqueta: d.etiqueta, tipo: d.tipo, tasa: tasaDe.get(d.etiqueta) ?? null, marcada: d.etiqueta === ordenes.marcada, lugar: i + 1,
    })) : [],
    // Una categoría con límite propio no se recorta aparte: su control no aplica (`con_limite`).
    categorias: pc?.ok ? pc.libres.map((f) => ({ categoria: f.categoria, cubeta: f.cubeta, promedio_centavos: f.promedio, ...(limiteEnMes(limites[f.categoria], mesHoy) != null ? { con_limite: true } : {}) })) : [],
    bajables: porMes && tax ? categoriasBajables({ porMes, tax, hoy }) : [],
    motivoCategorias: pc?.ok ? null : "sin-categorias",
    horizonte: insumos.horizonte ? { ...insumos.horizonte, verificaciones: insumos.verificaciones ?? [] } : null,
    deducibleGmm: deducibleDeGmm(insumos.seguros ?? []),
    extraordinarios: extraordinariosDelRegistro({ ingresos, prestaciones, inicioMes }),
    vigente,
  };
}

/**
 * EL PLAN VIGENTE, tal como lo dice el `ModeloPagos` (y por tanto el tablero): el nivel elegido, su
 * escenario con el orden recomendado, su tope y su diario, y los meses de colchón que cuenta.
 */
export function planVigente(modelo) {
  const pl = modelo.plan;
  const pres = pl.presupuesto ?? {};
  const par = pres.parametros ?? {};
  const esc = (pl.escenarios ?? []).find((e) => e.elegido) ?? null;
  const rec = esc?.ordenes.find((o) => o.clave === "recomendado") ?? null;
  const niv = (pres.niveles ?? []).find((n) => n.elegido) ?? null;
  const col = pres.colchon?.por_nivel?.find((n) => n.nombre === esc?.nombre) ?? null;
  return {
    nivel: { nombre: esc?.nombre ?? par.nivel?.nombre ?? null, pct: par.nivel?.pct ?? null, fuente: par.nivel?.fuente ?? "por-defecto" },
    pct_mixto: par.pct_mixto_necesario?.pct ?? null,
    pct_mixto_fuente: par.pct_mixto_necesario?.fuente ?? "por-defecto",
    pct_sincat: par.pct_sincat_necesario?.pct ?? null,
    pct_sincat_fuente: par.pct_sincat_necesario?.fuente ?? "por-defecto",
    plazo: pl.recomendacion?.compromiso?.plazo ?? null,
    motivo: rec?.motivo ?? esc?.motivo ?? (esc ? null : "nivel-sin-escenario"),
    libre_en: rec?.libre_en ?? null,
    meses: rec?.meses ?? null,
    interes_centavos: rec?.interes?.centavos ?? null,
    abono_centavos: rec?.abono?.centavos ?? null,
    a_deuda_centavos: esc?.a_deuda?.centavos ?? null,
    tope_centavos: niv?.tope?.centavos ?? null,
    diario: niv ? { minimo: niv.diario.minimo.centavos, maximo: niv.diario.maximo.centavos, tope_quincena: niv.tope_quincena.centavos } : null,
    calendario: (rec?.calendario ?? []).map((c) => ({ mes: c.mes, saldo_centavos: c.saldo_total.centavos })),
    colchon_meses_previos: col?.meses_previos ?? null,
    por_lo_que_se_sabe: Boolean(esc?.por_lo_que_se_sabe),
  };
}

/**
 * LOS EXTRAORDINARIOS del próximo año, del REGISTRO: los aguinaldos (`aguinaldosDeIngreso`, por
 * `planDeRegistro`) y las prestaciones que caen en UN mes (`mensualizarPrestacion`, forma `un-mes`).
 * Lo mensual no es extraordinario: ya está en el ingreso.
 */
export function extraordinariosDelRegistro({ ingresos = [], prestaciones = [], inicioMes }) {
  const periodos = Array.from({ length: MESES_DE_EXTRAORDINARIOS }, (_, k) => sumarMeses(inicioMes, k));
  const reg = planDeRegistro({ ingresos, prestaciones, periodos });
  const deUnMes = new Set(prestaciones.filter((p) => mensualizarPrestacion(p).forma === "un-mes").map((p) => p.etiqueta ?? "(sin etiqueta)"));
  const lista = reg.extras.filter((e) => e.clase === "aguinaldo" || (e.clase === "prestacion" && deUnMes.has(e.duena)));
  return {
    n: lista.length,
    total_centavos: lista.reduce((a, e) => a + e.centavos, 0),
    meses: [...new Set(lista.map((e) => e.mes))].sort(),
    desde: periodos[0], hasta: periodos[periodos.length - 1],
  };
}

// ── LAS VARIABLES ────────────────────────────────────────────────────────────────────────────

/**
 * LAS CATEGORÍAS QUE SE PUEDEN DAR DE BAJA: las de `CUBETAS_DE_BAJA` con gasto en la ventana de meses
 * completos, con su promedio (el mismo redondeo que `promedioDeVentana`). Ordenadas por id.
 */
export function categoriasBajables({ porMes, tax, hoy }) {
  const { ventana } = ventanaCompleta({ porMes, hoy });
  if (!ventana.length) return [];
  const ids = new Set(ventana.flatMap((m) => Object.keys(porMes[m].porCategoria ?? {})));
  return [...ids].sort()
    .map((categoria) => ({ categoria, cubeta: claseDeCategoria(tax, categoria) }))
    .filter((c) => CUBETAS_DE_BAJA.includes(c.cubeta))
    .map((c) => ({ ...c, promedio_centavos: Math.round(ventana.reduce((a, m) => a + (porMes[m].porCategoria?.[c.categoria] ?? 0), 0) / ventana.length) }))
    .filter((c) => c.promedio_centavos > 0);
}

/**
 * EL HISTORIAL CON LAS BAJAS vive en `presupuesto-modelo.mjs` desde el PR 8 de
 * `SPEC-app-local§suscripciones` (D3 = b): la MISMA resta la usa el escenario (con lo tecleado en
 * `baja.<categoría>`) y el plan (sólo con lo `cancelar-confirmada`). Se re-exporta para no mover a
 * sus consumidores.
 */
export { historialConBajas };

/** Las variables del plan VIGENTE: con ellas el escenario es el plan. */
export function variablesVigentes(base) {
  const v = base.vigente;
  return {
    nivel: v.nivel.pct,
    recortes: {},
    bajas: {},
    plazo: base.marcada ? v.plazo : null,
    extra_centavos: 0,
    colchon_meses: COLCHON_PREVIO_FRACCION,
    paralelo_pct: COLCHON_PARALELO_PCT,
    extra_deuda_pct: EXTRA_A_DEUDA_POR_DEFECTO,
    pct_mixto: v.pct_mixto,
    pct_sincat: v.pct_sincat,
    orden: "recomendado",
    posiciones: Object.fromEntries(base.ordenables.map((d) => [d.etiqueta, d.lugar])),
  };
}

const texto = (x) => (typeof x === "string" ? x.trim() : "");

/**
 * EL FORMULARIO → LAS VARIABLES. Un campo vacío o ausente vale lo de tu plan; uno que no se entiende
 * es un ERROR nombrado en su campo (jamás se reemplaza callado por el de tu plan). Los recortes por
 * categoría sólo cuentan escritos: vacío es «como el nivel».
 *
 * Nombres del formulario: `nivel`, `mixto`, `sincat`, `r.<categoría>`, `baja.<categoría>` (pesos al
 * mes), `plazo`, `extra` (pesos), `colchon`, `paralelo`, `extra_deuda`, `orden`, `pos.<etiqueta>`.
 * Una `baja.` de una categoría que no se puede dar de baja es un ERROR (no se ignora callada: la
 * pantalla de suscripciones la manda por POST y tiene que saber que no contó).
 *
 * @returns {{variables:object, errores:Array<{campo:string, motivo:string}>, tecleado:object}}
 */
export function leerVariables(base, cuerpo = {}) {
  const v = variablesVigentes(base);
  const errores = [];
  const tecleado = {};
  const pct = (campo, clave) => {
    const t = texto(cuerpo[campo]);
    if (t === "") return;
    tecleado[campo] = t;
    if (!RE_ENTERO.test(t) || Number(t) > 100) errores.push({ campo, motivo: "pct-invalido" });
    else v[clave] = Number(t);
  };
  pct("nivel", "nivel");
  pct("mixto", "pct_mixto");
  pct("sincat", "pct_sincat");
  pct("paralelo", "paralelo_pct");
  pct("extra_deuda", "extra_deuda_pct");

  for (const c of base.categorias) {
    const campo = `r.${c.categoria}`;
    const t = texto(cuerpo[campo]);
    if (t === "") continue;
    tecleado[campo] = t;
    if (c.con_limite) errores.push({ campo, motivo: "recorte-con-limite" });
    else if (!RE_ENTERO.test(t) || Number(t) > 100) errores.push({ campo, motivo: "pct-invalido" });
    else v.recortes[c.categoria] = Number(t);
  }
  // Un recorte IGUAL al nivel no es un recorte propio: es «como el nivel» (y da el mismo tope, al centavo).
  for (const [k, p] of Object.entries(v.recortes)) if (p === v.nivel) delete v.recortes[k];

  const centavosTecleados = (t) => {
    const c = parseAmountToCentavos(t.replace(/^\$\s*/, "").replace(/\s+/g, ""));
    return Number.isInteger(c) && c >= 0 ? c : null;
  };
  const bajables = new Set(base.bajables.map((c) => c.categoria));
  for (const campo of Object.keys(cuerpo).filter((k) => k.startsWith("baja.")).sort()) {
    const t = texto(cuerpo[campo]);
    if (t === "") continue;
    tecleado[campo] = t;
    const categoria = campo.slice("baja.".length);
    const c = centavosTecleados(t);
    if (!bajables.has(categoria)) errores.push({ campo, motivo: "categoria-no-bajable" });
    else if (c == null) errores.push({ campo, motivo: "monto-invalido" });
    else if (c > 0) v.bajas[categoria] = c; // una baja de cero es «nada»: el plan tal cual
  }

  const tp = texto(cuerpo.plazo);
  if (tp !== "" && base.marcada) {
    tecleado.plazo = tp;
    if (!RE_ENTERO.test(tp) || Number(tp) < 1 || Number(tp) > PLAZO_MAXIMO) errores.push({ campo: "plazo", motivo: "plazo-invalido" });
    else v.plazo = Number(tp);
  }

  const te = texto(cuerpo.extra);
  if (te !== "") {
    tecleado.extra = te;
    const c = centavosTecleados(te);
    if (c == null) errores.push({ campo: "extra", motivo: "monto-invalido" });
    else v.extra_centavos = c;
  }

  const tc = texto(cuerpo.colchon);
  if (tc !== "") {
    tecleado.colchon = tc;
    if (!RE_DECIMAL.test(tc) || Number(tc) > COLCHON_MESES_MAXIMO) errores.push({ campo: "colchon", motivo: "meses-invalido" });
    else v.colchon_meses = Number(tc);
  }

  const to = texto(cuerpo.orden);
  if (to !== "") {
    tecleado.orden = to;
    if (!ORDENES_DE_ESCENARIO.includes(to)) errores.push({ campo: "orden", motivo: "orden-invalido" });
    else v.orden = to;
  }
  const n = base.ordenables.length;
  for (const d of base.ordenables) {
    const campo = `pos.${d.etiqueta}`;
    const t = texto(cuerpo[campo]);
    if (t === "") continue;
    tecleado[campo] = t;
    if (!RE_ENTERO.test(t) || Number(t) < 1 || Number(t) > n) errores.push({ campo, motivo: "posicion-invalida" });
    else v.posiciones[d.etiqueta] = Number(t);
  }
  return { variables: v, errores, tecleado };
}

/** Qué variables se movieron respecto del plan vigente, y si cada una se puede guardar. */
export function variablesMovidas(base, v) {
  const d = variablesVigentes(base);
  const movidas = [];
  if (v.nivel !== d.nivel) movidas.push({ variable: "nivel", guardable: true });
  if (v.pct_mixto !== d.pct_mixto) movidas.push({ variable: "pct_mixto", guardable: true });
  if (v.pct_sincat !== d.pct_sincat) movidas.push({ variable: "pct_sincat", guardable: true });
  if (Object.keys(v.recortes).length) movidas.push({ variable: "recortes", guardable: false });
  if (Object.keys(v.bajas).length) movidas.push({ variable: "bajas", guardable: false });
  if (v.plazo !== d.plazo) movidas.push({ variable: "plazo", guardable: false });
  if (v.extra_centavos !== 0) movidas.push({ variable: "extra", guardable: false });
  if (v.colchon_meses !== d.colchon_meses || v.paralelo_pct !== d.paralelo_pct) movidas.push({ variable: "colchon", guardable: false });
  if (v.extra_deuda_pct !== d.extra_deuda_pct) movidas.push({ variable: "extraordinarios", guardable: false });
  if (v.orden === "manual" && ordenDistinto(base, v)) movidas.push({ variable: "orden", guardable: false });
  return movidas;
}

const ordenDistinto = (base, v) => {
  const manual = ordenarDeudas(base.ordenables, v.posiciones);
  return manual.some((d, i) => d.etiqueta !== base.ordenables[i].etiqueta);
};

/** El orden manual: por el lugar que se escribió; dos en el mismo lugar se desempatan por el recomendado. */
function ordenarDeudas(lista, posiciones) {
  return lista
    .map((d, i) => ({ d, i, p: posiciones[d.etiqueta] ?? i + 1 }))
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .map((x) => x.d);
}

// ── EL CÁLCULO ───────────────────────────────────────────────────────────────────────────────

/** Lo que el motor paga cada mes fuera del abono que rueda: las mensualidades de préstamos (como el plan). */
const programadoDe = (deudas) => deudas.filter((d) => d.tipo === "prestamo").reduce((a, d) => a + (d.programadoCentavos || 0), 0);

/**
 * EL ESCENARIO, con las variables dadas. Devuelve números crudos y, donde no hay número, el motivo:
 * `libre_en: null` con `motivo` es un hueco, jamás un «nunca».
 */
export function calcularEscenario(base, v) {
  const r = {
    motivo: null, necesario_centavos: null, gasto_libre_centavos: null, tope_centavos: null, diario: null,
    recortes: [], bajas: [], deja_de_salir_centavos: null, a_deuda_centavos: null, abono_centavos: null, compromiso: null,
    libre_en: null, meses: null, interes_centavos: null, hitos: [], calendario: [], sin_tasa: [],
    por_lo_que_se_sabe: base.porLoQueSeSabe, empates: false, orden: [],
    colchon: null, extraordinarios: null,
  };
  // Los extraordinarios no dependen del gasto: se reparten siempre que el registro los tenga.
  const ex = base.extraordinarios;
  r.extraordinarios = ex.n
    ? { n: ex.n, meses: ex.meses, total_centavos: ex.total_centavos, a_deuda_centavos: Math.round(ex.total_centavos * v.extra_deuda_pct / 100), a_colchon_centavos: ex.total_centavos - Math.round(ex.total_centavos * v.extra_deuda_pct / 100), pct_deuda: v.extra_deuda_pct, motivo: null }
    : { n: 0, meses: [], total_centavos: null, a_deuda_centavos: null, a_colchon_centavos: null, pct_deuda: v.extra_deuda_pct, motivo: "sin-extraordinarios" };

  if (!base.porMes) return { ...r, motivo: base.motivoGasto ?? "gasto-no-medido" };
  const ven = ventanaCompleta({ porMes: base.porMes, hoy: base.hoy });
  if (!ven.ventana.length) return { ...r, motivo: "sin-meses-completos" };
  // LAS BAJAS se restan al HISTORIAL, antes de promediar: de ahí en adelante todo es el juez de siempre.
  const hb = historialConBajas({ porMes: base.porMes, tax: base.tax, hoy: base.hoy, bajas: v.bajas });
  const porMes = hb.porMes;
  r.bajas = hb.bajas;
  // EL HECHO, dicho aparte de lo que el plan suma: lo que deja de salir si de verdad lo cancelas.
  if (hb.bajas.length) r.deja_de_salir_centavos = hb.bajas.reduce((a, b) => a + b.centavos, 0);
  const GASTO = promedioDeVentana({ porMes, ventana: ven.ventana });
  const { necesarioTotal, libreActual } = necesarioYLibre({ GASTO, pctMixtoNec: v.pct_mixto, pctSincatNec: v.pct_sincat, reduccionVida: base.reduccion });
  r.necesario_centavos = necesarioTotal;
  r.gasto_libre_centavos = libreActual;

  // EL TOPE: el del nivel, desglosado por categoría (sus partes libres suman el tope al centavo);
  // una categoría con recorte propio cambia SÓLO su parte libre.
  const pc = base.tax ? presupuestoPorCategoria({ porMes, tax: base.tax, hoy: base.hoy, nivelPct: v.nivel, pctMixtoNec: v.pct_mixto, pctSincatNec: v.pct_sincat, limites: base.limites }) : null;
  let tope;
  if (pc?.ok) {
    const pc100 = presupuestoPorCategoria({ porMes, tax: base.tax, hoy: base.hoy, nivelPct: 100, pctMixtoNec: v.pct_mixto, pctSincatNec: v.pct_sincat, limites: base.limites });
    const libre100 = new Map(pc100.libres.map((f) => [f.categoria, f.referencia_libre]));
    // El tope AJUSTADO por los límites del hogar; una categoría con límite propio no se recorta
    // además: lo que rige es su límite.
    tope = pc.tope_ajustado;
    r.recortes = pc.libres.map((f) => {
      const propio = Number.isInteger(v.recortes[f.categoria]) && f.limite == null;
      const libre = propio ? Math.round(libre100.get(f.categoria) * v.recortes[f.categoria] / 100) : f.referencia_libre;
      tope += libre - f.referencia_libre;
      return { categoria: f.categoria, cubeta: f.cubeta, pct: propio ? v.recortes[f.categoria] : v.nivel, propio, libre_centavos: libre, sin_recorte_centavos: libre100.get(f.categoria) };
    });
  } else {
    [{ tope }] = capacidadDeAbono({ ingresoTotal: 0, ingresoCompleto: false, necesarioTotal: 0, libreActual, niveles: [{ nombre: "escenario", pct: v.nivel }] });
  }
  r.tope_centavos = tope;
  const apartadosCentavos = base.apartados ? base.apartados.total.centavos : 0;
  const td = topeYDiario({ tope, dias: base.dias, apartadosCentavos });
  r.diario = { minimo: td.minimo, maximo: td.maximo, tope_quincena: td.topeQuincena };

  // LA CAPACIDAD: el MISMO juez con el tope del escenario (conservado al 100 %), más el abono extra.
  // La parte necesaria de los límites propios entra a lo necesario, como en el plan.
  const prog = base.programado.programadoNoDescontado;
  const [c] = capacidadDeAbono({
    ingresoTotal: base.ingreso.total, ingresoCompleto: base.ingreso.completo, necesarioTotal: necesarioTotal + (pc?.ok ? pc.ajuste_necesario : 0), libreActual: tope,
    programadoNoDescontado: prog, apartadosCentavos, niveles: [{ nombre: "escenario", pct: 100 }],
  });
  const colchonCon = (abono) => colchonDelPlan({
    necesarioCentavos: necesarioTotal, escenarios: [{ nombre: "escenario", ordenes: [{ clave: "recomendado", abono_centavos: abono }] }],
    horizonte: base.horizonte, hoy: base.hoy, deducibleGmm: base.deducibleGmm, fraccionPrevio: v.colchon_meses, paraleloPct: v.paralelo_pct,
  });
  // EL COLCHÓN se CUENTA (meses previos con el abono del escenario), como lo cuenta el plan.
  const contarColchon = (abono) => {
    const col = colchonCon(abono);
    r.colchon = {
      fuente: col.fuente, motivo: col.motivo, previo_centavos: col.previo_centavos, objetivo_centavos: col.objetivo_centavos,
      apartado_centavos: Number.isInteger(col.apartado?.centavos) ? col.apartado.centavos : null,
      falta_previo_centavos: col.falta_previo_centavos, meses_previos: col.por_nivel[0].meses_previos,
      meses: v.colchon_meses, paralelo_pct: col.paralelo_pct,
      paralelo_centavos: Number.isInteger(abono) && abono > 0 ? Math.round(abono * col.paralelo_pct / 100) : null,
    };
  };
  const sin = (motivo, abono = null) => { contarColchon(abono); return { ...r, motivo }; };
  if (!base.ingreso.completo || c.abono == null) return sin(c.motivo ?? "ingreso-incompleto");
  const sobra = c.abono + v.extra_centavos;
  r.a_deuda_centavos = sobra + prog;
  if (sobra <= 0) return sin("no-sobra");
  if (!base.ordenOk) return sin(base.motivoOrden);

  // LAS DEUDAS: las del orden recomendado (el abono fijo a la marcada sale del plazo del escenario).
  const prestamosV = base.programado.prestamosV.map((p) => (p.etiqueta === base.marcada && Number.isInteger(v.plazo) ? { ...p, restantes: v.plazo } : p));
  const o = deudasDeLosOrdenes({ filas: base.ordenSim.filas, tramosPor: base.tramosPor, prestamosV });
  r.compromiso = o.compromiso ? { etiqueta: o.compromiso.etiqueta, plazo: o.compromiso.plazo, centavos: o.compromiso.centavos, motivo: o.compromiso.motivo } : null;
  const msi = o.recomendado.filter((d) => d.tipo === "msi");
  const resto = o.recomendado.filter((d) => d.tipo !== "msi");
  const ordenadas = v.orden === "manual" ? ordenarDeudas(resto, v.posiciones) : resto;
  const lugares = ordenadas.map((d) => v.posiciones[d.etiqueta]);
  r.empates = v.orden === "manual" && new Set(lugares).size < lugares.length;
  r.orden = ordenadas.map((d) => d.etiqueta);
  const deudas = [...ordenadas, ...msi];
  if (!deudas.length) return sin("sin-deuda");
  const abono = r.a_deuda_centavos - programadoDe(deudas);
  r.abono_centavos = abono;
  if (abono < 0) return sin("no-sobra", abono);
  contarColchon(abono);

  const s = simularPlanDeuda({ deudas, abonoMensualCentavos: abono, inicioMes: base.inicioMes });
  if (!s.ok) return { ...r, motivo: s.motivo };
  const hitos = new Map();
  for (const d of s.porDeuda) if (d.saldadoMes) (hitos.get(d.saldadoMes) ?? hitos.set(d.saldadoMes, []).get(d.saldadoMes)).push(d.etiqueta);
  return {
    ...r,
    libre_en: s.saldadoMes,
    meses: s.saldadoMes ? s.meses : null,
    interes_centavos: s.saldadoMes ? s.interesTotalCentavos : null,
    motivo: s.saldadoMes ? null : "no-se-salda-en-el-horizonte",
    hitos: [...hitos].map(([mes, etiquetas]) => ({ mes, etiquetas })),
    calendario: s.calendario.map((x) => ({ mes: x.mes, saldo_centavos: x.saldoTotalCentavos })),
    sin_tasa: s.sinTasa,
  };
}

// ── LA COMPARACIÓN ───────────────────────────────────────────────────────────────────────────

/**
 * LA IDENTIDAD: con los valores de tu plan, el escenario da EXACTAMENTE lo que dice el modelo. Si una
 * cifra difiere, la reconstrucción de los insumos se separó del constructor y la página no compara.
 * @returns {{ok:boolean, campos:string[]}}
 */
export function identidadConElPlan(base, escVigente) {
  const p = base.vigente;
  const campos = [];
  const igual = (campo, a, b) => { if (a !== b) campos.push(campo); };
  igual("libre_en", escVigente.libre_en, p.libre_en);
  igual("meses", escVigente.meses, p.meses);
  igual("interes", escVigente.interes_centavos, p.interes_centavos);
  igual("motivo", escVigente.motivo, p.motivo);
  igual("tope", escVigente.tope_centavos, p.tope_centavos);
  igual("a_deuda", escVigente.a_deuda_centavos, p.a_deuda_centavos);
  igual("abono", escVigente.abono_centavos, p.abono_centavos);
  if (escVigente.calendario.length !== p.calendario.length
    || escVigente.calendario.some((c, i) => c.mes !== p.calendario[i].mes || c.saldo_centavos !== p.calendario[i].saldo_centavos)) campos.push("calendario");
  return { ok: campos.length === 0, campos };
}

const direccion = (x, mas, menos) => (x > 0 ? mas : x < 0 ? menos : "igual");

/**
 * LA DIFERENCIA del escenario contra el plan vigente, sin frase: el número (siempre ≥ 0) y su
 * dirección. `meses_direccion` ∈ antes · despues · igual (quedas libre…); `interes_direccion` ∈
 * menos · mas · igual (de intereses). Sin fecha o sin interés en alguno de los dos, `null` + motivo.
 */
export function diferenciaConPlan(base, esc) {
  const p = base.vigente;
  const dm = p.libre_en && esc.libre_en ? mesesEntrePeriodos(esc.libre_en, p.libre_en) : null;
  const di = Number.isInteger(p.interes_centavos) && Number.isInteger(esc.interes_centavos) ? p.interes_centavos - esc.interes_centavos : null;
  const dc = Number.isInteger(p.colchon_meses_previos) && Number.isInteger(esc.colchon?.meses_previos) ? p.colchon_meses_previos - esc.colchon.meses_previos : null;
  return {
    meses: dm == null ? null : Math.abs(dm), meses_direccion: dm == null ? null : direccion(dm, "antes", "despues"),
    interes_centavos: di == null ? null : Math.abs(di), interes_direccion: di == null ? null : direccion(di, "menos", "mas"),
    colchon_meses: dc == null ? null : Math.abs(dc), colchon_direccion: dc == null ? null : direccion(dc, "antes", "despues"),
    motivo: dm == null || di == null ? (esc.motivo ?? p.motivo ?? "sin-comparar") : null,
  };
}

/**
 * EL ESCENARIO ENTERO de una petición: las variables del formulario, el escenario, la identidad
 * con el plan y la diferencia. Con variables que no se entienden NO se calcula nada (se dicen).
 */
export function armarEscenario(base, cuerpo = {}) {
  const { variables, errores, tecleado } = leerVariables(base, cuerpo);
  const identidad = identidadConElPlan(base, calcularEscenario(base, variablesVigentes(base)));
  if (errores.length) {
    return { variables, errores, tecleado, identidad, escenario: null, diferencia: null, movidas: [], motivo: "variables-invalidas" };
  }
  const escenario = calcularEscenario(base, variables);
  return {
    variables, errores, tecleado, identidad, escenario,
    diferencia: identidad.ok ? diferenciaConPlan(base, escenario) : null,
    movidas: variablesMovidas(base, variables),
    motivo: identidad.ok ? null : "escenario-no-reproduce-el-plan",
  };
}
