// escenarios-prestamo — cuánto pedir y en cuánto tiempo se cubre, en escenarios.
//
// CONTEXTO: el préstamo es de un FAMILIAR (dato del titular, 2026-08-10). No hay tasas de
// mercado que comparar: hay términos que acordar. Por eso la tasa es un PARÁMETRO con
// default 0 EXPLÍCITO y declarado en la salida — si acordaron interés, se pasa.
//
// LAS TRES PIEZAS DE "CUÁNTO PEDIR" (y quién tiene cada una):
//   1. compromisos del puente (ago, sep — la boda YA está dentro del pico de agosto,
//      sumarla aparte la duplicaría)                                  → el MODELO
//   2. vida mensual (lo que no es compromiso: comida, transporte…)    → TITULAR, parámetro
//   3. efectivo disponible + colchón deseado                          → TITULAR, parámetro
//   monto = puente + vida×meses − efectivo + colchón
//
// REPAGO: arranca cuando cae el primer sueldo (octubre, conservador). Si hay tasa, el
// interés corre DESDE QUE SE RECIBE el dinero: la carencia (ago→oct) capitaliza y el
// saldo al primer pago es mayor que el principal. Ocultar eso sería mentirle al titular
// en la dirección cara.
//
// Funciones puras, sin I/O. Los centavos viajan en la estructura; el CLI decide
// (--montos). Meses, fechas y porcentajes son leak-safe.

import { sumarMeses, mesesEntrePeriodos } from "./compromisos.mjs";

/**
 * Cuánto pedir, con desglose.
 * @param {object} p
 * @param {Array<{periodo:string, centavos:number}>} p.puente  compromisos por mes del puente (del modelo)
 * @param {number} p.vidaMensualCentavos   gasto de vida mensual (declarado por el titular)
 * @param {number} p.efectivoCentavos      efectivo disponible hoy (declarado)
 * @param {number} p.colchonCentavos       margen deseado (declarado; 0 = sin colchón)
 */
export function montoSugerido({ puente = [], vidaMensualCentavos = 0, efectivoCentavos = 0, colchonCentavos = 0 }) {
  for (const [k, v] of Object.entries({ vidaMensualCentavos, efectivoCentavos, colchonCentavos })) {
    if (!Number.isInteger(v) || v < 0) return { ok: false, motivo: `${k}-invalido` };
  }
  const compromisosCentavos = puente.reduce((a, m) => a + m.centavos, 0);
  const vidaCentavos = vidaMensualCentavos * puente.length;
  const bruto = compromisosCentavos + vidaCentavos + colchonCentavos;
  const neto = Math.max(0, bruto - efectivoCentavos);
  return {
    ok: true,
    meses: puente.map((m) => m.periodo),
    compromisosCentavos, vidaCentavos, colchonCentavos,
    brutoCentavos: bruto, efectivoCentavos, netoCentavos: neto,
    sobraEfectivo: bruto <= efectivoCentavos,
  };
}

const MAX_MESES = 120; // si en 10 años no se cubre, el escenario está mal planteado

/**
 * Un escenario de repago: pago fijo mensual sobre un principal, con tasa anual (0 = sin
 * interés) y carencia (meses entre recibir el dinero y el primer pago; el interés SÍ corre).
 *
 * @returns {{ok:true, meses:number, fechaFin:string, saldoAlPrimerPago:number,
 *            interesTotalCentavos:number, pagadoTotalCentavos:number}
 *          |{ok:false, motivo:string, interesMensualCentavos?:number}}
 */
export function escenarioPago({ principalCentavos, tasaAnualPct = 0, pagoCentavos, inicioRepago, mesesCarencia = 0, abonos = [] }) {
  if (!Number.isInteger(principalCentavos) || principalCentavos <= 0) return { ok: false, motivo: "principal-invalido" };
  if (!Number.isInteger(pagoCentavos) || pagoCentavos <= 0) return { ok: false, motivo: "pago-invalido" };
  if (!Number.isInteger(mesesCarencia) || mesesCarencia < 0) return { ok: false, motivo: "carencia-invalida" };
  const tasa = Number(tasaAnualPct);
  if (!Number.isFinite(tasa) || tasa < 0) return { ok: false, motivo: "tasa-invalida" };
  const i = tasa / 100 / 12;

  // ABONOS puntuales (equity al vestear, aguinaldo…): un mes y un monto. Se aplican
  // DESPUÉS de la cuota de su mes y bajan saldo directo. Un abono antes del inicio del
  // repago es un error de armado, no un escenario: se rechaza. Un abono que cae DESPUÉS
  // de cubrir el préstamo no se usa — y se DICE, para que nadie crea que hizo falta.
  const abonosPorMes = new Map();
  for (const a of abonos || []) {
    if (!a || !/^\d{4}-\d{2}$/.test(String(a.mes)) || !Number.isInteger(a.centavos) || a.centavos <= 0) {
      return { ok: false, motivo: "abono-invalido" };
    }
    if (mesesEntrePeriodos(inicioRepago, a.mes) < 0) return { ok: false, motivo: "abono-antes-del-inicio" };
    abonosPorMes.set(a.mes, (abonosPorMes.get(a.mes) || 0) + a.centavos);
  }

  // La carencia capitaliza: el saldo al primer pago ya trae el interés de esos meses.
  let saldo = principalCentavos;
  for (let k = 0; k < mesesCarencia; k++) saldo = Math.round(saldo * (1 + i));
  const saldoAlPrimerPago = saldo;

  // GUARD: si el pago no cubre ni el interés del mes, el saldo CRECE para siempre.
  // Devolverlo como "muchos meses" escondería que el escenario es imposible.
  if (i > 0 && pagoCentavos <= Math.round(saldo * i)) {
    return { ok: false, motivo: "pago-no-cubre-interes", interesMensualCentavos: Math.round(saldo * i) };
  }

  let meses = 0;
  let pagado = 0;
  let abonadoCentavos = 0;
  const mesesConAbono = new Set();
  // Implements: SPEC-DP§P6 — cada fila del calendario expone `saldo_fin_centavos` (saldo del
  // préstamo al CIERRE del mes: tras interés + cuota + abonos, con la carencia ya capitalizada).
  // Hoy el saldo se calcula y se tira; exponerlo hace VISIBLE cómo baja la deuda mes a mes.
  const calendario = []; // lo que SALE de la caja cada mes (cuota + abono aplicado) — lo consume la proyección
  while (saldo > 0 && meses < MAX_MESES) {
    const mesActual = sumarMeses(inicioRepago, meses);
    saldo = Math.round(saldo * (1 + i));
    const pago = Math.min(pagoCentavos, saldo);
    saldo -= pago;
    pagado += pago;
    let aplicadoAbono = 0;
    const abono = abonosPorMes.get(mesActual);
    if (abono && saldo > 0) {
      aplicadoAbono = Math.min(abono, saldo);
      saldo -= aplicadoAbono;
      pagado += aplicadoAbono;
      abonadoCentavos += aplicadoAbono;
      mesesConAbono.add(mesActual);
    }
    calendario.push({ mes: mesActual, centavos: pago + aplicadoAbono, saldo_fin_centavos: saldo });
    meses++;
  }
  if (saldo > 0) return { ok: false, motivo: "no-cubre-en-10-anos" };
  const abonosNoUsados = [...abonosPorMes.keys()].filter((m) => !mesesConAbono.has(m)).length;

  return {
    ok: true,
    meses,
    fechaFin: sumarMeses(inicioRepago, meses - 1),
    saldoAlPrimerPago,
    interesTotalCentavos: pagado - principalCentavos, // todo lo pagado por encima del principal ES interés
    pagadoTotalCentavos: pagado,
    abonadoCentavos,
    abonosNoUsados, // abonos que caían después de cubrir el préstamo: no hicieron falta
    calendario,
  };
}

/** Meses de carencia entre recibir el dinero y el primer pago (ambos YYYY-MM). */
export function carenciaEntre(mesRecepcion, mesPrimerPago) {
  return Math.max(0, mesesEntrePeriodos(mesRecepcion, mesPrimerPago));
}

// Implements: SPEC-DP§P1 — el abono X que salda en el mes pedido lo calcula el SISTEMA,
// no el dueño iterando a mano. X = saldo remanente de `saldarMes` DESPUÉS de aplicar su
// cuota (y los abonos declarados de ese mes), con la carencia capitalizada EXACTAMENTE como
// escenarioPago (misma recurrencia: capitaliza → cuota → abono). Replaya esa aritmética en
// vez de reusar escenarioPago porque necesita el saldo en un mes ARBITRARIO (posiblemente
// antes del pago total), y escenarioPago corta en cuanto el saldo llega a cero.
//
// Guards: `saldar-antes-del-inicio` (mes < inicioRepago: no se puede saldar antes de empezar
// a pagar) · `ya-cubierto-antes` NO es error: la cuota sola ya saldó en/antes del mes ⇒ X=0
// se DECLARA (yaCubierto:true, existe:false), jamás se inventa un abono · mes malformado
// reusa la validación de --abono. Los guards duros de principal/pago/tasa/carencia/abono se
// heredan tal cual de escenarioPago.
//
// @returns {{ok:true, saldarMes:string, abonoCentavos:number, existe:boolean,
//             yaCubierto:boolean, mesRealSaldado:string}
//          |{ok:false, motivo:string}}
export function abonoParaSaldarEn({ principalCentavos, tasaAnualPct = 0, pagoCentavos, inicioRepago, mesesCarencia = 0, abonos = [], saldarMes }) {
  if (!Number.isInteger(principalCentavos) || principalCentavos <= 0) return { ok: false, motivo: "principal-invalido" };
  if (!Number.isInteger(pagoCentavos) || pagoCentavos <= 0) return { ok: false, motivo: "pago-invalido" };
  if (!Number.isInteger(mesesCarencia) || mesesCarencia < 0) return { ok: false, motivo: "carencia-invalida" };
  const tasa = Number(tasaAnualPct);
  if (!Number.isFinite(tasa) || tasa < 0) return { ok: false, motivo: "tasa-invalida" };
  if (!/^\d{4}-\d{2}$/.test(String(inicioRepago))) return { ok: false, motivo: "inicio-invalido" };
  if (!/^\d{4}-\d{2}$/.test(String(saldarMes))) return { ok: false, motivo: "saldar-mes-malformado" };
  if (mesesEntrePeriodos(inicioRepago, saldarMes) < 0) return { ok: false, motivo: "saldar-antes-del-inicio" };
  const i = tasa / 100 / 12;

  const abonosPorMes = new Map();
  for (const a of abonos || []) {
    if (!a || !/^\d{4}-\d{2}$/.test(String(a.mes)) || !Number.isInteger(a.centavos) || a.centavos <= 0) {
      return { ok: false, motivo: "abono-invalido" };
    }
    if (mesesEntrePeriodos(inicioRepago, a.mes) < 0) return { ok: false, motivo: "abono-antes-del-inicio" };
    abonosPorMes.set(a.mes, (abonosPorMes.get(a.mes) || 0) + a.centavos);
  }

  let saldo = principalCentavos;
  for (let k = 0; k < mesesCarencia; k++) saldo = Math.round(saldo * (1 + i));

  const objetivo = mesesEntrePeriodos(inicioRepago, saldarMes); // >= 0 (ya guardado)
  let mesRealSaldado = null;
  for (let m = 0; m <= objetivo && saldo > 0; m++) {
    const mesActual = sumarMeses(inicioRepago, m);
    saldo = Math.round(saldo * (1 + i));
    saldo -= Math.min(pagoCentavos, saldo);
    const abono = abonosPorMes.get(mesActual);
    if (abono && saldo > 0) saldo -= Math.min(abono, saldo);
    if (saldo <= 0) { mesRealSaldado = mesActual; break; }
  }

  if (saldo <= 0) {
    // la cuota (más los abonos declarados) ya lo saldó en/antes de saldarMes → X = 0, DECLARADO.
    return { ok: true, saldarMes, abonoCentavos: 0, existe: false, yaCubierto: true, mesRealSaldado };
  }
  // saldo > 0 tras la cuota de saldarMes: ese remanente ES el abono que lo deja en cero ahí.
  return { ok: true, saldarMes, abonoCentavos: saldo, existe: true, yaCubierto: false, mesRealSaldado: saldarMes };
}

// Implements: SPEC-DP§P2 — el veredicto pagable-en-M es SALIDA FALSABLE, no lectura humana.
// pagable-en-M ⟺ la proyección del hogar con cuota + abono X en M no tiene NINGÚN mes rojo
// (la regla "el primer rojo queda aunque se recupere" ya vive en proyectar()). Cuando es NO,
// distingue dos diagnósticos con curas distintas:
//   · caja-del-mes     → el rojo llegó ANTES de M (el puente no aguantó la cuota) o después
//                        de M por otra razón: el abono no es la causa.
//   · abono-excede-caja→ el rojo cae EN M y sólo aparece CON el abono (sin él M estaba en
//                        verde): la caja de M — el aguinaldo — no alcanza para saldar.
// Recibe las DOS proyecciones ya calculadas (con abono y con cuota sola) para poder decidir
// la causa sin re-simular; el caller las arma con el mismo motor espejo. Leak-safe por
// construcción: sí/no + nombres de mes + etiqueta de restricción, cero cifras.
//
// @returns {{ok:true, pagable:true, saldarMes:string}
//          |{ok:true, pagable:false, saldarMes:string, primerRojo:string, restriccion:string}
//          |{ok:false, motivo:string}}
export function veredictoPagableEn({ proyConAbono, proyConCuotaSola, saldarMes }) {
  if (!proyConAbono || proyConAbono.ok !== true || !Array.isArray(proyConAbono.filas)) return { ok: false, motivo: "proyeccion-invalida" };
  if (!/^\d{4}-\d{2}$/.test(String(saldarMes))) return { ok: false, motivo: "saldar-mes-malformado" };
  const primerRojo = proyConAbono.primerMesNegativo;
  if (primerRojo === null) return { ok: true, pagable: true, saldarMes };

  let restriccion = "caja-del-mes";
  // Sólo el rojo EN M puede atribuirse al abono; un rojo antes (o después) es del puente/hogar.
  if (mesesEntrePeriodos(primerRojo, saldarMes) === 0) {
    const conM = proyConAbono.filas.find((f) => f.periodo === saldarMes);
    const sinM = proyConCuotaSola && proyConCuotaSola.ok === true
      ? (proyConCuotaSola.filas.find((f) => f.periodo === saldarMes) || null) : null;
    // el abono es la causa sii M se pone rojo CON abono pero estaba en verde SIN él.
    if (conM && conM.cajaCentavos < 0 && sinM && sinM.cajaCentavos >= 0) restriccion = "abono-excede-caja";
  }
  return { ok: true, pagable: false, saldarMes, primerRojo, restriccion };
}
