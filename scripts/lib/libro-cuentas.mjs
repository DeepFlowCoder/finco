// Libro compartido: the arithmetic. Pure; balances are derived on every read and never stored.
// Money is whole cents. A share is the floor of the expense's cents by the person's weight over the weights' sum;
// the cents that remain go to whoever paid, so every split adds back to the total.

/** Payment states that count toward balances (`pago_cuenta` = al-decirlo: a payment counts as soon as its payer says it). */
const PAGO_CUENTA = Object.freeze(["dicho", "confirmado"]);

/**
 * @param {number} centavos
 * @param {{persona_id:number, peso:number}[]} partes
 * @param {number} pagadorId
 * @returns {Map<number, number>} each person's share
 */
export function repartir(centavos, partes, pagadorId) {
  if (!Number.isSafeInteger(centavos) || centavos <= 0 || !partes.length) throw new Error("reparto-invalido");
  const suma = partes.reduce((s, p) => s + p.peso, 0);
  const cuotas = new Map(partes.map((p) => [p.persona_id, Math.floor((centavos * p.peso) / suma)]));
  const resto = centavos - [...cuotas.values()].reduce((s, c) => s + c, 0);
  // A payer outside the split gets no share to add to; the lowest id takes the remainder so a read never changes it.
  const quien = cuotas.has(pagadorId) ? pagadorId : Math.min(...cuotas.keys());
  cuotas.set(quien, /** @type {number} */ (cuotas.get(quien)) + resto);
  return cuotas;
}

/**
 * Positive = the others owe that person; negative = they owe. Anotado expenses and dicho or confirmado payments count;
 * en duda, retirado and no-lo-ve never do.
 * @param {{personas:{id:number}[], gastos:any[], pagos:any[]}} estado
 * @returns {Map<number, number>}
 */
export function saldos(estado) {
  const s = new Map(estado.personas.map((p) => [p.id, 0]));
  const sumar = (id, c) => s.set(id, (s.get(id) ?? 0) + c);
  for (const g of estado.gastos) {
    if (g.estado !== "anotado") continue;
    sumar(g.pagador_id, g.centavos);
    for (const [id, c] of repartir(g.centavos, g.partes, g.pagador_id)) sumar(id, -c);
  }
  for (const p of estado.pagos) {
    if (!PAGO_CUENTA.includes(p.estado)) continue;
    sumar(p.de_id, p.centavos);
    sumar(p.a_id, -p.centavos);
  }
  return s;
}

/**
 * Settle-up by greedy matching: the person who owes most pays the one owed most, until nobody owes. Ties go to the lowest id.
 * @param {Map<number, number>} s
 * @returns {{de:number, a:number, centavos:number}[]}
 */
export function pagosMinimos(s) {
  const resto = new Map(s);
  const pasos = [];
  const extremo = (signo) => [...resto].filter(([, c]) => c * signo > 0)
    .sort((a, b) => (b[1] - a[1]) * signo || a[0] - b[0])[0];
  for (let acreedor = extremo(1), deudor = extremo(-1); acreedor && deudor; acreedor = extremo(1), deudor = extremo(-1)) {
    const c = Math.min(acreedor[1], -deudor[1]);
    pasos.push({ de: deudor[0], a: acreedor[0], centavos: c });
    resto.set(acreedor[0], acreedor[1] - c);
    resto.set(deudor[0], deudor[1] + c);
  }
  return pasos;
}
