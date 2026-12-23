// pagos-interes — what one payment costs in interest this month (FINC-106 idea 1). PURE, no imports.
//
// The formula of `quedarse_en_minimo` (one month of simple interest at the annual rate ÷ 12) over what is left of
// «para no generar intereses» after the payment, plus 16 % IVA. It is a FLOOR: the bank charges on the average daily
// balance and new purchases raise it. Paying all of it truly costs 0 and needs no rate; a missing number is a gap with
// its reason, never a zero.

const SUPUESTO_INTERES_DE_UN_PAGO = "piso de UN mes: interés simple sobre lo que queda de «para no generar intereses» tras el pago, a la tasa anual ÷ 12, más 16 % de IVA; el banco cobra sobre el saldo diario promedio y las compras nuevas lo suben";

/** One month of simple interest on `base` centavos at the annual rate `tasa` (in %), to the centavo; a base below 0 counts as 0. */
export const interesDeUnMes = (base, tasa) => Math.round(Math.max(0, base) * (tasa / 100 / 12));

/**
 * `pngi` is the cell of what is left to pay, `pago` the payment (a cell or centavos). Returns `{ centavos, motivo, periodo }`:
 * the interest with IVA, or `centavos: null` and the reason it cannot be said.
 */
export function interesPlano({ pngi, tasa, pago }) {
  const periodo = pngi?.periodo ?? null;
  const dado = Number.isInteger(pago) ? pago : pago?.centavos;
  // A payment below zero (a credit balance's «total») pays nothing: it never raises what is left to pay.
  const pagado = Number.isInteger(dado) ? Math.max(0, dado) : dado;
  if (!Number.isInteger(pngi?.centavos)) return { centavos: null, motivo: pngi?.motivo ?? "saldo-sin-numero-en-el-modelo", periodo };
  if (!Number.isInteger(pagado)) return { centavos: null, motivo: pago?.motivo ?? "saldo-sin-numero-en-el-modelo", periodo };
  const resta = Math.max(0, pngi.centavos - pagado);
  if (resta > 0 && tasa == null) return { centavos: null, motivo: "sin-tasa", periodo };
  return { centavos: Math.round((resta === 0 ? 0 : interesDeUnMes(resta, tasa)) * 116 / 100), motivo: null, periodo };
}

/**
 * The block under a card's `costo`: the interest of its minimum and of its total payment, over what is left after the marks
 * already made (`pngi`), and the `base` that «Otro monto» reuses for any typed amount. `sinDato` and `derivado` are the
 * model's own cell builders.
 */
export function interesPorPago({ pngi, tasa, minimo, total }, { sinDato, derivado }) {
  const celda = (pago) => {
    const c = interesPlano({ pngi, tasa, pago });
    return c.centavos == null ? sinDato(c.motivo, { periodo: c.periodo }) : derivado(c.centavos, SUPUESTO_INTERES_DE_UN_PAGO, { periodo: c.periodo });
  };
  return { base: { pngi, tasa_pct: tasa }, minimo: celda(minimo), pngi: celda(total) };
}
