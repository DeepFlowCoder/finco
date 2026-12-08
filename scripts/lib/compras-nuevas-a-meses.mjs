// compras-nuevas-a-meses — SPEC-F2§H1 (C3): la compra NUEVA a meses que el pie del desglose cuenta y
// el desglose no imprime, ADOPTADA sólo si el documento lo confirma.
//
// EL HECHO, MEDIDO (informe `finanzas-hsbc-pendientes` §3-§5, sobre los 9 estados de hsbc): el
// `TOTAL CARGOS` del pie cuenta COMPLETA la compra nueva a meses del periodo —el renglón «1 de N» de
// la tabla A, por su MONTO ORIGINAL—, y en algunos meses el banco NO la reimprime como renglón de la
// tabla C, que es la que el lector lee y el pie totaliza. Así no entraban 2026-02 (una compra del
// titular) ni, con el ancla del pago ya curada, 2026-09 (tres compras de la adicional): la extracción
// de las dos estaba SANA y les faltaba, exacto, el monto original de esos renglones.
//
// Y LO QUE HACE PELIGROSO UN ARREGLO INGENUO, también medido: en 2026-08 la misma clase de partida SÍ
// viene además como renglón de la tabla C, y el pie la cuenta UNA vez. Sumar siempre los «1 de N»
// la contaría dos veces — y 2026-08 entra hoy cuadrando exacto. Con N = 1 la FORMA no separa los dos
// casos. Lo que sí los separa es el CUADRE, y por eso esto tiene la forma de §SD1 y del refuerzo por
// cuadre (`reforzar-lectura.mjs`):
//
//   · SE CONSULTA SÓLO CUANDO LA PRIMERA LECTURA NO CUADRA. Un mes que ya cuadra (2026-08 y todos
//     los que hoy entran) no se entera: ni se lee su tabla A. La garantía de no-regresión es ésa, por
//     construcción, y hay test.
//   · TODOS O NINGUNO. Se agregan TODAS las candidatas como CARGO por su monto original, o ninguna.
//     NO se prueban subconjuntos: elegir el subconjunto que hace cuadrar es exactamente lo que este
//     repo rechaza (`arbitrarPorElCuadre`, la lección de la reconstrucción) — con tres candidatas hay
//     siete subconjuntos y alguno puede cerrar por casualidad.
//   · QUIEN AUTORIZA ES EL DOCUMENTO: con ellas el mes tiene que cuadrar EXACTO (tolerancia CERO,
//     escrita acá y jamás tomada del perfil) Y cerrar por los DOS lados (`ladosDelSubChequeo`). Si no,
//     se conserva la primera lectura y su rechazo, intactos.
//
// EL RIESGO RESIDUAL, DECLARADO: un mes con una partida nueva impresa en A y en C (forma 2026-08) y
// OTRA impresa sólo en A no cuadra con «todas» ⇒ queda rechazado RUIDOSO y va al carril manual, que
// es su salida (`sh ops/dev/corregir.sh manual <emisor> <mes>`, causa fila-ausente). Y una coincidencia al
// centavo —una fila perdida de la tabla C que valga exactamente lo mismo que una candidata— es la
// misma clase de riesgo que cualquier adopción por cuadre; el cuadre exacto por los dos lados es lo
// que la acota.
//
// LA PROCEDENCIA VIAJA AL LEDGER (migración 0029): `transaccion.adoptada_de = 'tabla-a-meses'`. Una
// fila adoptada NO se leyó del desglose que el pie totaliza; se leyó de la tabla A y entró porque el
// pie la cuenta. Sin esa marca quedaría indistinguible de sus vecinas, que es el defecto que la 0021
// ya nombró para las reconstruidas.
//
// PURO: no lee archivos ni escribe nada. La lectura de la tabla la hace el PERFIL (hook
// `comprasNuevasAMeses`, lista CERRADA: hoy sólo `hsbc`); acá se decide si se adopta.

import { verificarContraTotales } from "./pdf-estado.mjs";
import { subChequeoComposicion, ladosDelSubChequeo } from "./movimientos-composicion.mjs";

/** La procedencia que se escribe en `transaccion.adoptada_de`. Vocabulario CERRADO de un valor. */
export const ADOPTADA_DE_TABLA_A = "tabla-a-meses";
export const ADOPTADAS_DE = new Set([ADOPTADA_DE_TABLA_A]);

/** La clase con que una fila adoptada viaja en memoria (no llega al ledger, como `clase` de las demás). */
export const CLASE_COMPRA_NUEVA = "compra-nueva-a-meses";

/** Tolerancia del cuadre de adopción. CERO, y no sale del perfil: sólo entra lo que el documento confirma. */
export const TOLERANCIA_ADOPCION = 0;

/**
 * Por qué no se consultó o no se adoptó. Kebab + glosa: un motivo sin glosa enseña a ignorar la línea.
 * Las de lectura vienen del lector del perfil; las de juicio, de acá.
 */
export const GLOSAS_DE_ADOPCION = {
  "primera-ya-cuadra": "la primera lectura ya cuadra exacto: no hay nada que mejorar y la tabla A ni se lee",
  "primera-no-verificable": "la primera lectura no formó sus totales: sin pie contra qué cuadrar, no hay cómo confirmar nada",
  "sin-tabla-a": "el documento no imprime ninguna tabla A (compras diferidas a meses sin intereses)",
  "sin-compras-nuevas": "las tablas A no traen ningún renglón «1 de N» con fecha en el periodo o el mes anterior",
  "renglon-a-meses-fuera-de-seccion": "hay un renglón con forma de tabla a meses que no cae bajo ningún título A o B reconocido: no se puede afirmar que se leyeron TODOS",
  "tabla-a-sin-columna": "el encabezado de una tabla A no declara una columna que hace falta: sin ella no se lee por nombre",
  "renglon-de-tabla-a-ilegible": "un renglón de la tabla A no se deja leer entero: no se puede afirmar que se leyeron TODOS",
  "periodo-invalido": "el periodo no tiene forma AAAA-MM",
  "no-cuadra-con-las-compras": "con TODAS las compras nuevas el mes TAMPOCO cuadra exacto: no se adopta ninguna (no se prueban subconjuntos)",
  "composicion-no-cuadra-por-lados": "con las compras el neto cuadra pero un LADO no cierra: dos errores que se cancelan no son un cuadre",
  "composicion-sin-total-por-lado": "un lado del pie no se pudo leer: sin él no se puede decir que cierra",
};

export function glosaDeAdopcion(motivo) {
  return GLOSAS_DE_ADOPCION[motivo] || null;
}

/**
 * La candidata convertida en fila del ledger: CARGO (monto negativo, la convención de `deuda` que el
 * resto de las filas de este perfil ya usa), con su procedencia. El localizador viaja como en las
 * filas del extractor y, como ellas, no llega al ledger.
 */
export function filaAdoptada(c) {
  return {
    fecha: c.fecha,
    descripcion: c.descripcion,
    ref: c.ref,
    pagina: c.pagina,
    y0: c.y0,
    y1: c.y1,
    monto_centavos: -Math.abs(c.centavos),
    moneda: "MXN",
    saldo_centavos: null,
    clase: CLASE_COMPRA_NUEVA,
    adoptada_de: ADOPTADA_DE_TABLA_A,
  };
}

/**
 * La compuerta. Devuelve SIEMPRE un objeto que dice qué pasó, para que el CLI lo anuncie en los dos
 * desenlaces; `null` sólo cuando el perfil no declara el hook (nada que decir).
 *
 * @param {object} p
 * @param {Array}  p.paginas       la lectura con la que se extrajo `extraccion`
 * @param {object} p.perfil        el perfil del artefacto
 * @param {string} p.periodo       AAAA-MM
 * @param {object} p.extraccion    salida de `extraerMovimientos` (ok)
 * @param {object} p.totales       salida de `extraerTotales`
 * @param {object} p.verificacion  salida de `verificarContraTotales` sobre la primera lectura
 * @returns {null | {consultado:boolean, aplicado:boolean, motivo:string|null, refs:string[],
 *   lectura?:object, filas?:Array, verificacion?:object, composicion?:object, lados?:object}}
 */
export function adoptarComprasNuevasAMeses({ paginas, perfil, periodo, extraccion, totales, verificacion } = {}) {
  if (typeof perfil?.comprasNuevasAMeses !== "function") return null;
  const no = (motivo, extra = {}) => ({ consultado: false, aplicado: false, motivo, refs: [], ...extra });
  if (!extraccion?.ok || !verificacion?.verificable) return no("primera-no-verificable");
  if (verificacion.ok) return no("primera-ya-cuadra");

  const lectura = perfil.comprasNuevasAMeses(paginas, { periodo });
  const rechazo = (motivo, extra = {}) => ({ consultado: true, aplicado: false, motivo, refs: [], lectura, ...extra });
  if (!lectura?.ok) return rechazo(lectura?.motivo || "renglon-de-tabla-a-ilegible");
  if (!lectura.tablas) return rechazo("sin-tabla-a");
  if (!lectura.candidatas.length) return rechazo("sin-compras-nuevas");

  const refs = lectura.candidatas.map((c) => c.ref);
  const filas = (extraccion.filas || []).concat(lectura.candidatas.map(filaAdoptada));
  const ver = verificarContraTotales(filas, totales, TOLERANCIA_ADOPCION);
  const composicion = subChequeoComposicion(filas, totales);
  const lados = ladosDelSubChequeo(composicion);
  if (!ver.verificable || !ver.ok) return rechazo("no-cuadra-con-las-compras", { refs, verificacion: ver, composicion, lados });
  if (!lados.ok) return rechazo(lados.motivo, { refs, verificacion: ver, composicion, lados });
  return { consultado: true, aplicado: true, motivo: null, refs, lectura, filas, verificacion: ver, composicion, lados };
}

/**
 * Lo que el CLI dice de la adopción, en los DOS desenlaces. LEAK-SAFE: conteos, refs de maquetación
 * (`p4:12`), kebabs y direcciones — jamás un importe, una fecha ni una descripción.
 */
export function lineasDeAdopcion(res) {
  if (!res) return [];
  const pre = "  compras nuevas a meses (tabla A):";
  if (!res.consultado) return [`${pre} no se consulta [${res.motivo}] — ${glosaDeAdopcion(res.motivo) || res.motivo}.`];
  const l = res.lectura;
  const censo = l?.ok
    ? ` (${l.tablas} tabla(s) A · ${l.renglones} renglón(es) · ${l.candidatas.length} «1 de N» en la ventana · ${l.viejos} viejo(s) · ${l.fuera_de_ventana} «1 de N» fuera de la ventana)`
    : "";
  if (res.aplicado) {
    return [
      `${pre} SE ADOPTA — ${res.refs.length} renglón(es) «1 de N» [${res.refs.join(", ")}] como CARGO por su MONTO ORIGINAL${censo}.`,
      "     Con ellos el mes cuadra EXACTO y cierran los dos lados: el pie del desglose las cuenta y la tabla C no las imprime. Quien autoriza es el CUADRE; quedan marcadas en el ledger (adoptada_de=tabla-a-meses).",
    ];
  }
  const donde = l && !l.ok && l.ref ? ` en '${l.ref}'${l.detalle ? ` (${l.detalle})` : ""}` : "";
  const dir = res.composicion ? ` · Σcargos=${res.composicion.cargosDetalle_vs_nuevosCargos} · Σpagos=${res.composicion.pagosDetalle_vs_pagosResumen}` : "";
  const cuales = res.refs.length ? ` con ${res.refs.length} renglón(es) [${res.refs.join(", ")}]` : "";
  return [
    `${pre} NO SE ADOPTA [${res.motivo}]${donde}${cuales}${dir} — ${glosaDeAdopcion(res.motivo) || res.motivo}. Se conserva el rechazo original.`,
  ];
}
