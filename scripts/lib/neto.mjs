// neto — el motor de neto mensual: bruto → ISR − subsidio − IMSS obrero = neto.
//
// ES MODELO, NO ASESORÍA FISCAL. La regla acordada (2026-08-10): el neto derivado
// GANA hasta que exista el primer recibo real (CFDI, 25-sep-2026) — ahí el observado
// gana y este motor se CALIBRA contra él. Para un titular con recibos en mano
// (la pareja), NO modelar: usar el neto observado.
//
// LOS DATOS FISCALES SON DATOS, NO CÓDIGO: viven en DATOS_FISCALES_2026 con fuente
// y fecha de verificación POR WEB (nada de memoria — cambian cada año). Todas las
// funciones los reciben como parámetro para que el HTML pueda hornear EL MISMO
// objeto (una sola fuente: la tabla no puede derivar porque existe una vez).
//
// Funciones puras, sin I/O. Centavos enteros. Sin defaults silenciosos en lo que
// es del titular (bruto, factor de integración); default explícito en `datos`.

/** Verificado POR WEB el 2026-08-10 (dos fuentes coinciden en la tarifa). */
export const DATOS_FISCALES_2026 = {
  vigencia: "2026",
  fuentes: [
    "Tarifa ISR mensual: Anexo 8 RMF 2026, DOF 28-dic-2025 (Art. 96 LISR)",
    "UMA 2026: INEGI, DOF 09-ene-2026 (vigente 01-feb-2026 → 31-ene-2027)",
    "Subsidio al empleo: decreto DOF 31-dic-2025 (15.02% UMA mensual; tope de ingreso)",
    "IMSS obrero: LSS (tasas trabajador); tope SBC 25 UMA",
    "Exenciones Art. 93 LISR: aguinaldo 30 UMA diarias, prima vacacional 15 UMA",
  ],
  verificadoEn: "2026-08-10",
  // tarifa mensual Art. 96 — [límite inferior, cuota fija, % sobre excedente] en centavos/pct.
  // El límite superior es el inferior del renglón siguiente − 1 centavo (contiguos).
  tarifaMensual: [
    { limInfCentavos: 1, cuotaFijaCentavos: 0, tasaPct: 1.92 },
    { limInfCentavos: 84_460, cuotaFijaCentavos: 1_622, tasaPct: 6.4 },
    { limInfCentavos: 716_852, cuotaFijaCentavos: 42_095, tasaPct: 10.88 },
    { limInfCentavos: 1_259_803, cuotaFijaCentavos: 101_168, tasaPct: 16.0 },
    { limInfCentavos: 1_464_465, cuotaFijaCentavos: 133_914, tasaPct: 17.92 },
    { limInfCentavos: 1_753_365, cuotaFijaCentavos: 185_684, tasaPct: 21.36 },
    { limInfCentavos: 3_536_284, cuotaFijaCentavos: 566_516, tasaPct: 23.52 },
    { limInfCentavos: 5_573_669, cuotaFijaCentavos: 1_045_709, tasaPct: 30.0 },
    { limInfCentavos: 10_641_051, cuotaFijaCentavos: 2_565_923, tasaPct: 32.0 },
    { limInfCentavos: 14_188_067, cuotaFijaCentavos: 3_700_969, tasaPct: 34.0 },
    { limInfCentavos: 42_564_200, cuotaFijaCentavos: 13_348_854, tasaPct: 35.0 },
  ],
  umaDiariaCentavos: 11_731,
  umaMensualCentavos: 356_622, // diaria × 30.4
  // subsidio al empleo: se resta del ISR (nunca lo vuelve negativo) sólo si el
  // gravable mensual no pasa el tope. A niveles de sueldo tech es 0 — está por
  // si un titular del hogar sí califica.
  subsidioMensualCentavos: 53_565, // 15.02% de la UMA mensual
  subsidioTopeGravableCentavos: 1_149_266,
  // IMSS obrero (retención en recibo), sobre SBC topado a 25 UMA diarias:
  //   EyM prestaciones en dinero 0.250% + gastos médicos pensionados 0.375%
  //   + invalidez y vida 0.625% + cesantía y vejez 1.125% = 2.375% del SBC
  //   + EyM excedente: 0.400% de lo que el SBC pase de 3 UMA.
  // (La LSS dice "3 SMG"; por desindexación se aplica UMA — nota, no dogma.)
  imssObrero: {
    pctSobreSbc: 2.375,
    pctExcedente3Uma: 0.4,
    topeSbcUmas: 25,
    excedenteDesdeUmas: 3,
  },
  exencionAguinaldoUmasDiarias: 30, // = $3,519.30 con la UMA 2026
  exencionPrimaVacacionalUmasDiarias: 15,
};

/** ISR mensual (Art. 96) sobre un gravable en centavos. 0 si gravable ≤ 0. */
export function isrMensual(gravableCentavos, datos = DATOS_FISCALES_2026) {
  if (!Number.isInteger(gravableCentavos)) throw new Error("isrMensual: gravable no entero");
  if (gravableCentavos <= 0) return 0;
  const t = datos.tarifaMensual;
  let r = t[0];
  for (const fila of t) if (fila.limInfCentavos <= gravableCentavos) r = fila; else break;
  return r.cuotaFijaCentavos + Math.round((gravableCentavos - r.limInfCentavos) * r.tasaPct / 100);
}

/** Subsidio al empleo APLICADO (ya acotado: nunca deja ISR negativo). */
export function subsidioAplicado(gravableCentavos, isrCentavos, datos = DATOS_FISCALES_2026) {
  if (gravableCentavos > datos.subsidioTopeGravableCentavos) return 0;
  return Math.min(isrCentavos, datos.subsidioMensualCentavos);
}

/**
 * Factor de integración del SBC. SIN defaults: los tres son de la carta/ley del
 * titular (del titular: aguinaldo 30 días de la carta, 12 días de vacaciones LFT año 1,
 * prima 25% de la carta).
 */
export function factorIntegracion({ diasAguinaldo, diasVacaciones, primaVacacionalPct }) {
  for (const [k, v] of Object.entries({ diasAguinaldo, diasVacaciones, primaVacacionalPct })) {
    if (!Number.isFinite(v) || v < 0) throw new Error(`factorIntegracion: ${k} inválido`);
  }
  return 1 + diasAguinaldo / 365 + (diasVacaciones * primaVacacionalPct / 100) / 365;
}

/**
 * IMSS obrero mensual (lo retenido en el recibo). MODELO: sueldo diario ≈ bruto/30.4,
 * SBC = diario × factor, topado a 25 UMA. A sueldo tech el tope manda y esto es un
 * monto casi fijo y chico. Se calibra contra el recibo como todo lo demás.
 */
export function imssObreroMensual(brutoCentavos, factor, datos = DATOS_FISCALES_2026) {
  if (!Number.isInteger(brutoCentavos) || brutoCentavos < 0) throw new Error("imssObreroMensual: bruto inválido");
  if (!Number.isFinite(factor) || factor < 1) throw new Error("imssObreroMensual: factor inválido (≥ 1)");
  const c = datos.imssObrero;
  const sbcDiario = Math.min(Math.round((brutoCentavos / 30.4) * factor), c.topeSbcUmas * datos.umaDiariaCentavos);
  const sbcMensual = Math.round(sbcDiario * 30.4);
  const excedente = Math.max(0, sbcMensual - Math.round(c.excedenteDesdeUmas * datos.umaDiariaCentavos * 30.4));
  return Math.round(sbcMensual * c.pctSobreSbc / 100) + Math.round(excedente * c.pctExcedente3Uma / 100);
}

/** Neto mensual ordinario de un titular. Desglose completo — el recibo se compara renglón a renglón. */
export function netoMensual({ brutoCentavos, factor, datos = DATOS_FISCALES_2026 }) {
  if (!Number.isInteger(brutoCentavos) || brutoCentavos <= 0) return { ok: false, motivo: "bruto-invalido" };
  const isr = isrMensual(brutoCentavos, datos);
  const subsidio = subsidioAplicado(brutoCentavos, isr, datos);
  const imss = imssObreroMensual(brutoCentavos, factor, datos);
  const neto = brutoCentavos - (isr - subsidio) - imss;
  return { ok: true, brutoCentavos, isrCentavos: isr, subsidioCentavos: subsidio, imssCentavos: imss, netoCentavos: neto };
}

/**
 * Neto del aguinaldo (proporcion ∈ (0,1]: 2026 es prorrateado desde el ingreso).
 * Exento hasta 30 UMA diarias; el excedente tributa por el MÉTODO DE LA TARIFA DEL
 * MES (ISR(mes+excedente) − ISR(mes)) — es un modelo razonable, no el único método
 * legal (el patrón puede usar el del reglamento); el recibo de diciembre calibra.
 * El aguinaldo no causa cuota obrera IMSS aparte (ya está en el SBC).
 *
 * `diasAguinaldo` (SPEC-PL§C3): la regla "1 bruto mensual" deja de estar IMPLÍCITA. Un
 * aguinaldo de N días vale N sueldos diarios, y el sueldo diario de este modelo es
 * `bruto/30` — por eso 30 días da exactamente un bruto mensual, que es lo que esta
 * función venía asumiendo. El default 30 existe SÓLO para que el camino tecleado
 * (`--bruto-titular`, cuya carta dice 30) siga dando el mismo número al centavo; el camino
 * que lee el REGISTRO nunca se apoya en él (niega si `aguinaldo_dias` está ausente),
 * porque quien tiene 15 días de aguinaldo cobraría el DOBLE de lo suyo.
 */
export function aguinaldoNeto({ brutoMensualCentavos, proporcion, diasAguinaldo = 30, datos = DATOS_FISCALES_2026 }) {
  if (!Number.isInteger(brutoMensualCentavos) || brutoMensualCentavos <= 0) return { ok: false, motivo: "bruto-invalido" };
  if (!Number.isFinite(proporcion) || proporcion <= 0 || proporcion > 1) return { ok: false, motivo: "proporcion-invalida" };
  if (!Number.isFinite(diasAguinaldo) || diasAguinaldo <= 0) return { ok: false, motivo: "dias-aguinaldo-invalido" };
  const brutoAg = Math.round(brutoMensualCentavos * (diasAguinaldo / 30) * proporcion); // N días = N sueldos diarios, prorrateado
  const exento = Math.min(brutoAg, datos.exencionAguinaldoUmasDiarias * datos.umaDiariaCentavos);
  const gravable = brutoAg - exento;
  const isrExtra = isrMensual(brutoMensualCentavos + gravable, datos) - isrMensual(brutoMensualCentavos, datos);
  return { ok: true, brutoCentavos: brutoAg, exentoCentavos: exento, gravableCentavos: gravable, isrCentavos: isrExtra, netoCentavos: brutoAg - isrExtra };
}

/** Fracción del año trabajada desde `desde` (YYYY-MM-DD) hasta fin de ese año. Para el aguinaldo prorrateado. */
export function proporcionAnual(desde) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(desde));
  if (!m) throw new Error("proporcionAnual: esperaba YYYY-MM-DD");
  const inicio = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const finDeAnio = Date.UTC(+m[1] + 1, 0, 1);
  const dias = Math.round((finDeAnio - inicio) / 86_400_000);
  if (dias <= 0 || dias > 366) throw new Error("proporcionAnual: fecha fuera del año");
  return dias / 365;
}
