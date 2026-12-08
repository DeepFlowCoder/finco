// hitos-deuda — el checklist de hitos secuenciados de la estrategia de deuda
// (SPEC-finanzas§estrategia-deuda: "Checklist de hitos secuenciados
// ('esto ya quedó, ahora sí…') con surfacing en el snapshot").
//
// LA SECUENCIA ES EL ORDEN DE PAYOFF DECLARADO, y su ÚNICA fuente es `ordenPayoff`
// (tarjetas.mjs). Este módulo NO reordena y NO decide política: agrega el LENGUAJE de
// hitos sobre el orden que ya existe.
//   - `listos`     — "esto ya quedó": saldo numérico ≤ 0. El motivo distingue
//                    `sin-saldo` (ya la pagaste) de `saldo-a-favor` (te deben dinero):
//                    son hechos distintos y la superficie tiene que decir cuál.
//   - `siguiente`  — "ahora sí": la primera deuda viva del orden de payoff.
//   - `pendientes` — "cuando quede X, sigue Y": el resto, en orden, cada una con la
//                    etiqueta que la precede en la cadena (derivada del orden, jamás
//                    declarada aparte).
//   - `sin_dato`   — saldo NO numérico. NUNCA se asume cero (SPEC-finanzas§signo-del-saldo):
//                    no se secuencia, no se rotula de saldada, y `completo` pasa a false
//                    porque el checklist es un piso.
//
// DECLARA la estrategia; la EJECUTA el titular (§1). Acá no se paga nada ni se sugiere un monto.
// LEAK-SAFE: etiquetas, motivos y conteos — ningún monto.
//
// Funciones puras, sin I/O.

import { ordenPayoff } from "./tarjetas.mjs";

/**
 * Hitos de deuda sobre el orden de payoff declarado.
 * @param {Array} tarjetas  como en `ordenPayoff` ({ etiqueta, saldo_centavos, … })
 * @param {Array} prestamos ({ etiqueta, monto_centavos, … })
 * @param {{metodo?:string}} opts  método de `ordenPayoff` (default: avalancha)
 * @returns {{ok:true, metodo:string, listos:Array, siguiente:object|null,
 *            pendientes:Array, sin_dato:Array, completo:boolean,
 *            n_quedan:number, n_listos:number, politica:string}
 *          |{ok:false, motivo:string}}
 */
export function hitosDeDeuda(tarjetas = [], prestamos = [], { metodo = "avalancha" } = {}) {
  const orden = ordenPayoff(tarjetas, prestamos, metodo);
  if (!orden.ok) return { ok: false, motivo: orden.motivo };
  const listos = orden.excluidas.map((x) => ({ etiqueta: x.etiqueta, tipo: x.tipo, motivo: x.motivo }));
  const sinDato = (orden.sin_dato || []).map((x) => ({ etiqueta: x.etiqueta, tipo: x.tipo }));
  const [primera, ...resto] = orden.filas;
  const pendientes = [];
  let precedida = primera ? primera.etiqueta : null;
  for (const f of resto) {
    pendientes.push({ etiqueta: f.etiqueta, tipo: f.tipo, posicion: pendientes.length + 2, precedida_por: precedida });
    precedida = f.etiqueta;
  }
  return {
    ok: true,
    metodo,
    listos,
    siguiente: primera ? { etiqueta: primera.etiqueta, tipo: primera.tipo, posicion: 1 } : null,
    pendientes,
    sin_dato: sinDato,
    completo: sinDato.length === 0,
    n_quedan: orden.filas.length,
    n_listos: listos.length,
    politica: orden.politica,
  };
}
