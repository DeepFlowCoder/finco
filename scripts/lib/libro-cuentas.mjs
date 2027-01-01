// Libro compartido: the arithmetic. Pure; balances are derived on every read and never stored.
// Money is whole cents. A share is the floor of the expense's cents by the person's weight over the weights' sum;
// the cents that remain go to whoever paid, so every split adds back to the total.
// Everything is BigInt, balances included: the sum of many admitted amounts can pass 2^53, so a balance becomes a decimal
// number only where it is shown.

/** The most one act can name in cents: a payment, an expense and a template all stop here, and so does one settle-up step. */
export const MAX_CENTAVOS_ACTO = Number.MAX_SAFE_INTEGER;
const TOPE_PASO = BigInt(MAX_CENTAVOS_ACTO);

/** Payment states that count toward balances (`pago_cuenta` = al-decirlo: a payment counts as soon as its payer says it). */
const PAGO_CUENTA = Object.freeze(["dicho", "confirmado"]);

/**
 * Each person's share of one expense: what the balances count and what a screen says someone «te toca».
 * @param {number} centavos
 * @param {{persona_id:number, peso:number}[]} partes
 * @param {number} pagadorId
 * @returns {Map<number, bigint>} each person's share
 */
export function repartir(centavos, partes, pagadorId) {
  if (!Number.isSafeInteger(centavos) || centavos <= 0 || !partes.length || !partes.every((p) => Number.isSafeInteger(p.peso) && p.peso >= 1)) throw new Error("reparto-invalido");
  const total = BigInt(centavos), suma = partes.reduce((s, p) => s + BigInt(p.peso), 0n);
  const cuotas = new Map(partes.map((p) => [p.persona_id, (total * BigInt(p.peso)) / suma]));
  const resto = total - [...cuotas.values()].reduce((s, c) => s + c, 0n);
  // A payer outside the split gets no share to add to; the lowest id takes the remainder so a read never changes it.
  const quien = cuotas.has(pagadorId) ? pagadorId : Math.min(...cuotas.keys());
  cuotas.set(quien, /** @type {bigint} */ (cuotas.get(quien)) + resto);
  return cuotas;
}

/** What each person of an expense's split owes of it, in BigInt cents: the same split the balances use. */
export const cuotasDe = (g) => repartir(g.centavos, g.partes, g.pagador_id);

/**
 * Positive = the others owe that person; negative = they owe. Anotado expenses and dicho or confirmado payments count;
 * en duda, retirado and no-lo-ve never do.
 * @param {{personas:{id:number}[], gastos:any[], pagos:any[]}} estado
 * @returns {Map<number, bigint>}
 */
export function saldos(estado) {
  const s = new Map(estado.personas.map((p) => [p.id, 0n]));
  const sumar = (id, c) => s.set(id, (s.get(id) ?? 0n) + c);
  for (const g of estado.gastos) {
    if (g.estado !== "anotado") continue;
    sumar(g.pagador_id, BigInt(g.centavos));
    for (const [id, c] of repartir(g.centavos, g.partes, g.pagador_id)) sumar(id, -c);
  }
  for (const p of estado.pagos) {
    if (!PAGO_CUENTA.includes(p.estado)) continue;
    sumar(p.de_id, BigInt(p.centavos));
    sumar(p.a_id, -BigInt(p.centavos));
  }
  return s;
}

/** The common fund is one row of the book's people marked `es_fondo` (FC-Entry 150): it pays and receives, and never takes a share. */
export const esFondo = (p) => p?.es_fondo === 1;
/** The book's fund, or null when none was opened. */
export const fondoDe = (estado) => estado.personas.find(esFondo) ?? null;
/** What the fund holds: minus its balance, since the people it holds money for are owed it. Negative = it spent more than it received. */
export const enElFondo = (s, fondo) => -(s.get(fondo.id) ?? 0n);

/**
 * Settle-up by greedy matching: the person who owes most pays the one owed most, until nobody owes. Ties go to the lowest id.
 * No step passes `MAX_CENTAVOS_ACTO`. `fondoId` names the book's fund: a fund that holds money keeps it for the next
 * expenses, so no step takes it out; a fund that spent more than it received is owed like anyone, and its steps put money in.
 * @param {Map<number, bigint>} s
 * @param {number|null} [fondoId]
 * @returns {{de:number, a:number, centavos:bigint}[]}
 */
export function pagosMinimos(s, fondoId = null) {
  const resto = new Map(s);
  if (fondoId !== null && (resto.get(fondoId) ?? 0n) <= 0n) resto.delete(fondoId);
  const pasos = [];
  const extremo = (signo) => [...resto].filter(([, c]) => c * signo > 0n)
    .sort((a, b) => { const d = (b[1] - a[1]) * signo; return d > 0n ? 1 : d < 0n ? -1 : a[0] - b[0]; })[0];
  for (let acreedor = extremo(1n), deudor = extremo(-1n); acreedor && deudor; acreedor = extremo(1n), deudor = extremo(-1n)) {
    const c = acreedor[1] < -deudor[1] ? acreedor[1] : -deudor[1];
    // A step the judge would refuse as one payment is proposed as several, so settling it can be recorded down to zero.
    for (let falta = c; falta > 0n;) {
      const paso = falta < TOPE_PASO ? falta : TOPE_PASO;
      pasos.push({ de: deudor[0], a: acreedor[0], centavos: paso });
      falta -= paso;
    }
    resto.set(acreedor[0], acreedor[1] - c);
    resto.set(deudor[0], deudor[1] + c);
  }
  return pasos;
}
