// pesos — the one money formatter. Every surface writes an amount with it: the local app's screens,
// the charts, the command-line tools and the loan calculator page that runs in the browser.
// `poda-continua.test.mjs` refuses a definition of `pesos` anywhere else: a copy drifts (one printed
// a negative net without its sign).
//
// Pure, with no imports: a view that may only import page code can still import this.

/**
 * The ways to write an amount (D1 = a, receipt 0358): `exacto` always with cents (`$1,234.00`),
 * `redondo` to the nearest peso (`$1,234`: what a person reads) and `pago` with cents only when they
 * are not zero (`$1,234` or `$1,234.56`: what a person pays is not rounded, so a round number never
 * leads to paying too little).
 */
export const FORMATOS_DE_PESOS = Object.freeze(["exacto", "redondo", "pago"]);

/**
 * Centavos → `$1,234.56`, `−$1,234.56` below zero (or rounded, by `formato`). Formatting is not
 * computing: rounding is only how the amount is written, half away from zero. A fractional centavo
 * amount (a computed interest, a share of a payment) is written to its nearest centavo.
 *
 * Its source travels to the browser (`PESOS_PARA_EL_NAVEGADOR`), so its body reads nothing from this
 * module but `FORMATOS_DE_PESOS`.
 */
export function pesos(centavos, { formato = "exacto" } = {}) {
  if (!FORMATOS_DE_PESOS.includes(formato)) throw new Error(`pesos: unknown format «${formato}»`);
  const abs = Math.abs(centavos);
  const alCentavo = Math.round(abs);
  const sinCentavos = formato === "redondo" || (formato === "pago" && alCentavo % 100 === 0);
  // `redondo` rounds the raw amount once: rounding to the centavo first would turn $123.496 into $124.
  const unidades = sinCentavos ? Math.floor((abs + 50) / 100) : Math.trunc(alCentavo / 100);
  // An amount written as zero carries no sign: «−$0» and «−$0.00» are not amounts.
  const signo = centavos < 0 && (sinCentavos ? unidades > 0 : alCentavo > 0) ? "−" : "";
  const enteros = String(unidades).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return sinCentavos ? `${signo}$${enteros}` : `${signo}$${enteros}.${String(alCentavo % 100).padStart(2, "0")}`;
}

/** The same formatter as classic-script source, for a page that computes in the browser (`escenarios-html.mjs`). */
export const PESOS_PARA_EL_NAVEGADOR = `var FORMATOS_DE_PESOS = ${JSON.stringify(FORMATOS_DE_PESOS)};\n${pesos}`;
