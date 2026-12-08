// abono-deuda — el instrumento "abono para saldar en el mes M" (SPEC-DP§P1/§P2) generalizado
// a TODA la deuda del hogar (tarjetas + préstamos), no sólo al préstamo familiar.
//
// Implements: SPEC-DP§P9.
//
// LA PREGUNTA: "para salir de TODAS las deudas en el mes M, ¿cuánto hay que abonar por mes?"
// La respuesta es un abono MENSUAL CONSTANTE X, repartido cada mes en el ORDEN DE PAYOFF
// declarado (SPEC-finanzas§estrategia-deuda, enmienda 2026-09-20: avalancha sobre TODAS las
// deudas; préstamo familiar PRIMERO por excepción declarada). El abono paga la primera deuda
// viva hasta saldarla y el resto RUEDA a la siguiente (la avalancha real: la cuota liberada
// no se evapora).
//
// COMPOSICIÓN, NO UN MOTOR NUEVO: la recurrencia de cada deuda es la MISMA de
// `escenarioPago` (capitaliza → pago programado → abono, redondeo al centavo en cada mes),
// y el veredicto `pagable-en` reusa `veredictoPagableEn` sin tocarla. Lo que este módulo
// agrega es la ORQUESTACIÓN del conjunto: varias deudas, un abono que rueda, y la bisección
// del X mínimo.
//
// EL PRÉSTAMO TIENE PAGO PROGRAMADO Y LA TARJETA NO (en este modelo). El préstamo ya se está
// pagando: su mensualidad vive en el COMPROMETIDO (`normalizarCompromisos`, origen
// "prestamo") y la misma cifra entra acá como `programadoCentavos` — una sola fuente, o el
// simulacro y la proyección cuentan dos préstamos distintos. La tarjeta es revolvente: el
// modelo no guarda un pago mínimo, así que el abono la enfrenta ENTERA. Eso se DECLARA en la
// salida, no se disimula.
//
// LEAK RULE: igual que `tarjetas.mjs`, estas funciones devuelven la estructura CON montos;
// el CLI decide qué mostrar (--montos). Meses, posiciones y etiquetas son leak-safe.
//
// Funciones puras, sin I/O. Centavos enteros.

import { sumarMeses, mesesEntrePeriodos, desgloseDelMes } from "./compromisos.mjs";
import { estadoDeCampo } from "./verificacion.mjs";

const MAX_MESES = 120; // mismo techo que escenarioPago: si en 10 años no se cubre, el plan está mal planteado
const RE_MES = /^\d{4}-\d{2}$/;

/**
 * Normaliza y valida la lista de deudas. Una deuda sin saldo numérico frena TODO el cálculo
 * (`deuda-sin-saldo`): es la doctrina de `totalDeuda` — un saldo ausente NUNCA se asume cero,
 * porque entonces el plan saldaría una deuda que no miró.
 */
function validarDeudas(deudas) {
  if (!Array.isArray(deudas) || deudas.length === 0) return { ok: false, motivo: "sin-deuda" };
  const out = [];
  const sinTasa = [];
  for (const d of deudas) {
    if (!d || typeof d.etiqueta !== "string" || d.etiqueta === "") return { ok: false, motivo: "deuda-invalida" };
    if (!Number.isInteger(d.saldoCentavos)) return { ok: false, motivo: "deuda-sin-saldo", etiqueta: d.etiqueta };
    if (d.saldoCentavos <= 0) return { ok: false, motivo: "deuda-sin-saldo", etiqueta: d.etiqueta };
    const tasa = d.tasaAnualPct ?? null;
    if (tasa !== null && (!Number.isFinite(tasa) || tasa < 0)) return { ok: false, motivo: "tasa-invalida", etiqueta: d.etiqueta };
    const programadoCentavos = d.programadoCentavos ?? 0;
    if (!Number.isInteger(programadoCentavos) || programadoCentavos < 0) return { ok: false, motivo: "programado-invalido", etiqueta: d.etiqueta };
    const programadoRestantes = d.programadoRestantes ?? null;
    if (programadoRestantes !== null && (!Number.isInteger(programadoRestantes) || programadoRestantes < 0)) {
      return { ok: false, motivo: "programado-invalido", etiqueta: d.etiqueta };
    }
    // Tasa ausente ⇒ se simula a 0% y se DECLARA (sinTasa). Jamás se inventa una tasa.
    if (tasa === null) sinTasa.push(d.etiqueta);
    out.push({
      etiqueta: d.etiqueta,
      tipo: d.tipo ?? null,
      saldo: d.saldoCentavos,
      i: (tasa ?? 0) / 100 / 12,
      programadoCentavos,
      programadoRestantes,
      saldadoMes: null,
    });
  }
  return { ok: true, deudas: out, sinTasa };
}

/**
 * LAS DEUDAS DEL MOTOR, desde las filas de `ordenPayoff` — UNA sola traducción para las DOS
 * superficies que la piden: `abono-deuda --saldar-en` (CLI) y el plan de `pagos --json`
 * (`plan.saldar_en`, PR-2 del plan de salida). Si cada una armara la suya, dos superficies dirían dos
 * abonos para la misma fecha (la identidad entre las dos la fija un test, CLI contra CLI).
 *
 * El pago PROGRAMADO de un préstamo sale de `programadoPorPrestamo` (etiqueta → {centavos,
 * restantes}), que el llamador arma con `normalizarCompromisos` — la MISMA fuente que el
 * comprometido; acá no se re-deriva. Una tarjeta no tiene programado (revolvente: el abono la
 * enfrenta entera, declarado).
 *
 * @param {Array<{etiqueta,tipo,saldo_centavos,tasa}>} filas  `ordenPayoff(...).filas`, YA en orden
 * @param {Map<string,{centavos:number, restantes:number|null}>} programadoPorPrestamo
 */
export function deudasDeOrdenPayoff(filas = [], programadoPorPrestamo = new Map()) {
  return filas.map((f) => {
    const prog = f.tipo === "prestamo" ? programadoPorPrestamo.get(f.etiqueta) : null;
    return {
      etiqueta: f.etiqueta, tipo: f.tipo, saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa,
      programadoCentavos: prog?.centavos ?? 0,
      programadoRestantes: prog?.restantes ?? null,
    };
  });
}

/**
 * El paso mensual COMPARTIDO: capitaliza el interés y paga la mensualidad programada de cada
 * deuda viva. Vive UNA vez para que `simularPlanDeuda` y `simularPlanDeudaConReparto` no
 * tengan dos copias del mes (dos copias se separan y una deja de capitalizar o de pagar el
 * programado). Devuelve lo pagado por programado en el mes; muta los saldos de `ds` in place.
 */
function capitalizarYPagarProgramado(ds, meses) {
  let programadoPagado = 0;
  for (const d of ds) {
    if (d.saldo <= 0) continue;
    d.saldo = Math.round(d.saldo * (1 + d.i));
    if (d.programadoCentavos > 0 && (d.programadoRestantes === null || meses < d.programadoRestantes)) {
      const pago = Math.min(d.programadoCentavos, d.saldo);
      d.saldo -= pago;
      programadoPagado += pago;
    }
  }
  return programadoPagado;
}

/**
 * Simula el plan: cada mes, desde `inicioMes`, cada deuda capitaliza su interés, paga su
 * mensualidad programada (si tiene y le quedan meses programados) y después el abono X se
 * reparte EN ORDEN: la primera deuda viva recibe hasta saldarla y el resto rueda.
 *
 * @returns {{ok:true, saldadoMes:string|null, meses:number, sinTasa:string[],
 *            calendario:Array<{mes:string, abonoCentavos:number, saldoTotalCentavos:number}>,
 *            porDeuda:Array<{etiqueta:string, tipo:string|null, saldadoMes:string|null}>,
 *            abonadoCentavos:number, programadoPagadoCentavos:number,
 *            pagadoTotalCentavos:number, interesTotalCentavos:number}
 *          |{ok:false, motivo:string, etiqueta?:string}}
 */
export function simularPlanDeuda({ deudas, abonoMensualCentavos, inicioMes, mesesMax = MAX_MESES }) {
  if (!Number.isInteger(abonoMensualCentavos) || abonoMensualCentavos < 0) return { ok: false, motivo: "abono-invalido" };
  if (!RE_MES.test(String(inicioMes))) return { ok: false, motivo: "inicio-invalido" };
  const v = validarDeudas(deudas);
  if (!v.ok) return v;
  const ds = v.deudas;
  const principalTotal = ds.reduce((a, d) => a + d.saldo, 0);

  const calendario = [];
  let abonado = 0;
  let programadoPagado = 0;
  let meses = 0;
  let saldadoMes = null;
  while (meses < mesesMax) {
    const mesActual = sumarMeses(inicioMes, meses);
    programadoPagado += capitalizarYPagarProgramado(ds, meses);
    let restante = abonoMensualCentavos;
    let abonoDelMes = 0;
    for (const d of ds) {
      if (restante <= 0) break;
      if (d.saldo <= 0) continue;
      const aplicado = Math.min(restante, d.saldo);
      d.saldo -= aplicado;
      restante -= aplicado;
      abonoDelMes += aplicado;
    }
    abonado += abonoDelMes;
    let saldoTotal = 0;
    for (const d of ds) {
      if (d.saldo <= 0 && d.saldadoMes === null) d.saldadoMes = mesActual;
      saldoTotal += Math.max(0, d.saldo);
    }
    calendario.push({ mes: mesActual, abonoCentavos: abonoDelMes, saldoTotalCentavos: saldoTotal });
    meses++;
    if (saldoTotal === 0) { saldadoMes = mesActual; break; }
  }
  const pagadoTotal = abonado + programadoPagado;
  return {
    ok: true,
    saldadoMes, // null = ni en mesesMax meses se cubre (el abono no gana al interés)
    meses,
    sinTasa: v.sinTasa,
    calendario,
    porDeuda: ds.map((d) => ({ etiqueta: d.etiqueta, tipo: d.tipo, saldadoMes: d.saldadoMes })),
    abonadoCentavos: abonado,
    programadoPagadoCentavos: programadoPagado,
    pagadoTotalCentavos: pagadoTotal,
    interesTotalCentavos: pagadoTotal - principalTotal, // todo lo pagado por encima de los saldos ES interés
  };
}

// Implements: SPEC-DP§P9 — el X que salda TODO en el mes pedido lo calcula el SISTEMA, como
// §P1 lo hace para el préstamo solo. X es el abono MENSUAL CONSTANTE MÍNIMO tal que el plan
// (orden de payoff + pagos programados + X repartido en orden) deja TODA deuda en cero en o
// antes de `saldarMes`. Se busca por BISECCIÓN sobre centavos: `saldadoMes(X)` es monótono
// no creciente en X (más abono jamás salda más tarde), así que el mínimo existe y es único.
//
// Guards (espejo de §P1): `saldar-antes-del-inicio` · `saldar-mes-malformado` ·
// `sin-deuda` (nada que saldar NO es un plan con X=0: es otra pregunta) · `deuda-sin-saldo`
// (fail-closed, doctrina totalDeuda).
//
// `yaCubierto` NO es error (espejo de §P1): si con X=0 los pagos ya programados saldan todo
// en/antes del mes pedido, X=0 se DECLARA (existe:false) y no se inventa un abono.
//
// `mesRealSaldado` puede ser ANTERIOR al mes pedido: con pagos mensuales constantes enteros
// no siempre existe un X que salde EXACTAMENTE en M (la función saldadoMes salta de a meses).
// Se reporta el mes real, nunca se redondea hacia el pedido.
//
// @returns {{ok:true, saldarMes:string, abonoCentavos:number, existe:boolean,
//             yaCubierto:boolean, mesRealSaldado:string, plan:object, sinTasa:string[]}
//          |{ok:false, motivo:string, etiqueta?:string}}
export function abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes, mesesMax = MAX_MESES }) {
  if (!RE_MES.test(String(inicioMes))) return { ok: false, motivo: "inicio-invalido" };
  if (!RE_MES.test(String(saldarMes))) return { ok: false, motivo: "saldar-mes-malformado" };
  if (mesesEntrePeriodos(inicioMes, saldarMes) < 0) return { ok: false, motivo: "saldar-antes-del-inicio" };
  const v = validarDeudas(deudas);
  if (!v.ok) return v;

  const cubre = (x) => {
    const s = simularPlanDeuda({ deudas, abonoMensualCentavos: x, inicioMes, mesesMax });
    return s.saldadoMes !== null && mesesEntrePeriodos(s.saldadoMes, saldarMes) >= 0 ? s : null;
  };

  // X=0: ¿los pagos programados solos ya saldan todo a tiempo? Entonces no hay abono que calcular.
  const sinAbono = cubre(0);
  if (sinAbono) {
    return { ok: true, saldarMes, abonoCentavos: 0, existe: false, yaCubierto: true, mesRealSaldado: sinAbono.saldadoMes, plan: sinAbono, sinTasa: sinAbono.sinTasa };
  }

  // Techo GARANTIZADO: tras UN mes de capitalización, la suma de saldos es ≤ Σ×(1+iMax), así
  // que un abono de ese tamaño (más un centavo) salda todo en el PRIMER mes, que es ≤ saldarMes.
  const iMax = v.deudas.reduce((a, d) => Math.max(a, d.i), 0);
  const total = v.deudas.reduce((a, d) => a + d.saldo, 0);
  const techo = total + Math.ceil(total * iMax) + 1;

  let lo = 1, hi = techo;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cubre(mid)) hi = mid; else lo = mid + 1;
  }
  const plan = cubre(lo);
  // El techo cubre por construcción; si no, el guard de arriba está roto y se dice.
  if (!plan) return { ok: false, motivo: "no-cubre-en-el-horizonte" };
  return { ok: true, saldarMes, abonoCentavos: lo, existe: true, yaCubierto: false, mesRealSaldado: plan.saldadoMes, plan, sinTasa: plan.sinTasa };
}

// Implements: SPEC-DP§P9 — el comprometido DEJA DE COBRAR una deuda el mes DESPUÉS de saldarla.
// La mensualidad programada del préstamo vive en el comprometido (origen "prestamo"); si el plan
// lo salda antes de su horizonte natural, la proyección con abono debe dejar de cobrarlo o
// castiga DOBLE (la mensualidad en comprometido Y el abono que ya lo liquidó). Se DERIVA del
// desglose del mes (fuente única, jamás una segunda cuenta del préstamo) y se resta SÓLO para
// meses posteriores al de saldado: el mes de saldado SÍ pagó su mensualidad programada.
//
// @param {object} r          salida de normalizarCompromisos
// @param {string} mes        YYYY-MM
// @param {Array<{etiqueta:string, saldadoMes:string|null}>} porDeuda  del plan ganador
// @returns {number} centavos a RESTAR del comprometido de ese mes
export function ajusteComprometidoPorSaldado(r, mes, porDeuda = []) {
  const saldadasAntes = new Set(
    porDeuda.filter((d) => d.saldadoMes && mesesEntrePeriodos(d.saldadoMes, mes) > 0).map((d) => d.etiqueta),
  );
  if (!saldadasAntes.size) return 0;
  const desglose = desgloseDelMes(r, mes) || [];
  return desglose
    .filter((f) => f.origen === "prestamo" && saldadasAntes.has(f.etiqueta))
    .reduce((a, f) => a + f.centavos, 0);
}

// Implements: SPEC-DP§P10 — el dial de REPARTOS: una fracción `fraccionPct` del abono mensual X
// va a la deuda MARCADA (carril P) y el resto (X − pct) a las demás (carril R, en el orden de
// payoff que `ordenPayoff` ya decidió). El derrame mutuo asegura que el dinero nunca queda
// ocioso: si la marcada necesita menos que su parte, el sobrante pasa al carril R; si el carril
// R queda sin deudas vivas, su sobrante pasa a la marcada. El pago PROGRAMADO no participa del
// dial: es dinero comprometido, no discrecional.
//
// Oráculo de identidad (la propiedad que lo vuelve falsable): fraccionPct=100 ≡
// `simularPlanDeuda([marcada, …resto])`; fraccionPct=0 ≡ `simularPlanDeuda([…resto, marcada])`,
// campo por campo. Los tests lo afirman contra el motor VIEJO, no contra una expectativa a mano.
//
// @returns la MISMA forma que `simularPlanDeuda`.
export function simularPlanDeudaConReparto({ deudas, abonoMensualCentavos, etiquetaMarcada, fraccionPct, inicioMes, mesesMax = MAX_MESES }) {
  if (!Number.isInteger(fraccionPct) || fraccionPct < 0 || fraccionPct > 100) return { ok: false, motivo: "fraccion-invalida" };
  if (!Number.isInteger(abonoMensualCentavos) || abonoMensualCentavos < 0) return { ok: false, motivo: "abono-invalido" };
  if (!RE_MES.test(String(inicioMes))) return { ok: false, motivo: "inicio-invalido" };
  const v = validarDeudas(deudas);
  if (!v.ok) return v;
  const ds = v.deudas;
  const marcada = ds.find((d) => d.etiqueta === etiquetaMarcada);
  if (!marcada) return { ok: false, motivo: "marcada-ausente" };
  const principalTotal = ds.reduce((a, d) => a + d.saldo, 0);

  const calendario = [];
  let abonado = 0;
  let programadoPagado = 0;
  let meses = 0;
  let saldadoMes = null;
  while (meses < mesesMax) {
    const mesActual = sumarMeses(inicioMes, meses);
    programadoPagado += capitalizarYPagarProgramado(ds, meses);

    // Dos carriles: P (sólo la marcada) y R (las demás). Derrame mutuo en el MISMO mes.
    let restanteP = Math.round((abonoMensualCentavos * fraccionPct) / 100);
    let restanteR = abonoMensualCentavos - restanteP;
    let abonoDelMes = 0;

    if (marcada.saldo > 0) {
      const aplicado = Math.min(restanteP, marcada.saldo);
      marcada.saldo -= aplicado;
      restanteP -= aplicado;
      abonoDelMes += aplicado;
    }
    restanteR += restanteP; // derrame P → R: lo que la marcada no necesitó pasa al resto

    for (const d of ds) {
      if (d === marcada) continue;
      if (restanteR <= 0) break;
      if (d.saldo <= 0) continue;
      const aplicado = Math.min(restanteR, d.saldo);
      d.saldo -= aplicado;
      restanteR -= aplicado;
      abonoDelMes += aplicado;
    }

    if (restanteR > 0 && marcada.saldo > 0) { // derrame R → P: el resto ya no vive
      const aplicado = Math.min(restanteR, marcada.saldo);
      marcada.saldo -= aplicado;
      restanteR -= aplicado;
      abonoDelMes += aplicado;
    }

    abonado += abonoDelMes;
    let saldoTotal = 0;
    for (const d of ds) {
      if (d.saldo <= 0 && d.saldadoMes === null) d.saldadoMes = mesActual;
      saldoTotal += Math.max(0, d.saldo);
    }
    calendario.push({ mes: mesActual, abonoCentavos: abonoDelMes, saldoTotalCentavos: saldoTotal });
    meses++;
    if (saldoTotal === 0) { saldadoMes = mesActual; break; }
  }
  const pagadoTotal = abonado + programadoPagado;
  return {
    ok: true,
    saldadoMes,
    meses,
    sinTasa: v.sinTasa,
    calendario,
    porDeuda: ds.map((d) => ({ etiqueta: d.etiqueta, tipo: d.tipo, saldadoMes: d.saldadoMes })),
    abonadoCentavos: abonado,
    programadoPagadoCentavos: programadoPagado,
    pagadoTotalCentavos: pagadoTotal,
    interesTotalCentavos: pagadoTotal - principalTotal,
  };
}

// Implements: SPEC-DP§P10 — una fila por punto del dial (0% → 100% en pasos de 10). Cada fila
// lleva: cuándo salda la marcada (+ cuántos meses), cuándo salda TODO, el interés total pagado,
// y el Δ de interés contra la fila 0% (la referencia es la PRIMERA fila del parámetro, fija).
//
// `interesTotalCentavos` es `null` cuando el plan NO salda en el horizonte
// (`horizonte-truncado`): un total truncado por el techo se leería como total, así que no se
// imprime. Lo mismo el Δ (no se puede restar un interés que no existe).
export function tablaDeRepartos({ deudas, abonoMensualCentavos, etiquetaMarcada, inicioMes, mesesMax = MAX_MESES }) {
  const filas = [];
  let interesRef = null;
  for (let pct = 0; pct <= 100; pct += 10) {
    const r = simularPlanDeudaConReparto({ deudas, abonoMensualCentavos, etiquetaMarcada, fraccionPct: pct, inicioMes, mesesMax });
    if (!r.ok) return r;
    const marcada = r.porDeuda.find((d) => d.etiqueta === etiquetaMarcada);
    const saldadoMesMarcada = marcada?.saldadoMes ?? null;
    const horizonteTruncado = r.saldadoMes === null;
    const interesTotalCentavos = horizonteTruncado ? null : r.interesTotalCentavos;
    if (pct === 0) interesRef = interesTotalCentavos;
    filas.push({
      fraccionPct: pct,
      saldadoMesMarcada,
      mesesMarcada: saldadoMesMarcada === null ? null : mesesEntrePeriodos(inicioMes, saldadoMesMarcada),
      saldadoTodoMes: r.saldadoMes,
      interesTotalCentavos,
      horizonteTruncado,
      deltaInteresCentavos: pct === 0 || interesRef === null || interesTotalCentavos === null ? null : interesTotalCentavos - interesRef,
    });
  }
  return { ok: true, etiquetaMarcada, abonoMensualCentavos, inicioMes, filas };
}

// Implements: SPEC-DP§P10 — la compuerta de verificación del modo `--repartos`. A diferencia de
// `--saldar-en` (que AVISA), la tabla de repartos tiene el INTERÉS como entregable, así que una
// tasa sin confirmar es la ficción con pinta de análisis que la tabla no imprime.
//
// Evaluada SÓLO sobre las deudas que entran a la tabla (vivas — el alcance evita que una tarjeta
// en cero cierre la compuerta por nada). Consume `estadoDeEntidad` (la definición ÚNICA de
// verificado/vencido) YA corrida — acá se recibe `estados`, no se re-deriva — y decide ENCIMA:
//   · saldo/monto no verificado o vencido ⇒ se niega (motivo de `estadoDeCampo`).
//   · tasa no verificada o vencida ⇒ se niega.
//   · tasa AUSENTE en una deuda NO marcada ⇒ se niega (`tasa-ausente`): simulada a 0%, la
//     columna de interés y el orden del carril R serían inventados.
//   · tasa AUSENTE en la deuda MARCADA ⇒ se permite y se DECLARA (`marcadaSinTasa`): es la
//     premisa del instrumento (la deuda con personas no genera interés).
//
// NO agrega clave a DEPENDENCIAS: ese mapa sólo expresa "entidad → campos" y esta regla es
// condicional (la tasa de la marcada se trata distinto); declarar una versión inexacta en el
// mapa y completarla afuera serían dos políticas del mismo hecho.
//
// @param deudas          deudas vivas en orden de payoff ({etiqueta, tipo, tasaAnualPct})
// @param etiquetaMarcada etiqueta de la deuda prioritaria
// @param estados         { tarjeta: estadoDeEntidad(...), prestamo: estadoDeEntidad(...) }
// @returns {{ok:boolean, faltantes:Array<{etiqueta,campo,motivo}>, marcadaSinTasa:boolean}}
export function gateDeRepartos({ deudas, etiquetaMarcada, estados = {} }) {
  const faltantes = [];
  let marcadaSinTasa = false;
  for (const d of deudas) {
    const filas = estados[d.tipo] || [];
    const fila = filas.find((f) => f.etiqueta === d.etiqueta);
    const campoDe = (c) => (fila?.campos ?? []).find((x) => x.campo === c) ?? null;

    const campoSaldo = d.tipo === "tarjeta" ? "saldo" : "monto";
    const cSaldo = campoDe(campoSaldo);
    if (!cSaldo?.verificado) {
      faltantes.push({ etiqueta: d.etiqueta, campo: campoSaldo, motivo: estadoDeCampo(cSaldo ?? {}) });
    }

    if (d.tasaAnualPct == null) {
      if (d.etiqueta === etiquetaMarcada) marcadaSinTasa = true;
      else faltantes.push({ etiqueta: d.etiqueta, campo: "tasa", motivo: "tasa-ausente" });
    } else {
      const cTasa = campoDe("tasa");
      if (!cTasa?.verificado) {
        faltantes.push({ etiqueta: d.etiqueta, campo: "tasa", motivo: estadoDeCampo(cTasa ?? {}) });
      }
    }
  }
  return { ok: faltantes.length === 0, faltantes, marcadaSinTasa };
}
