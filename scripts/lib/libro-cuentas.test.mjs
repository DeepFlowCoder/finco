// tanda: rapida
// Intent: the balance rules of the household kind «Libro compartido»: whole-cent shares with the leftover to the payer,
// the 4,200 example, states that never count, greedy settle-up, exact integers. Invented people only.
import test from "node:test";
import assert from "node:assert/strict";
import { saldos, pagosMinimos } from "./libro-cuentas.mjs";

const iguales = (...ids) => ids.map((persona_id) => ({ persona_id, peso: 1 }));
const gasto = (id, pagador_id, centavos, partes, estado = "anotado") => ({ id, pagador_id, centavos, partes, estado });
const personas = (...ids) => ids.map((id) => ({ id }));
const de = (g, ids) => [...saldos({ personas: personas(...ids), gastos: [g], pagos: [] })];

test("100.00 among three: 33.34 to the payer and 33.33 to each other", () => {
  // The payer's balance is what they paid minus their own share; the others owe their share.
  assert.deepEqual(de(gasto(1, 2, 10000, iguales(1, 2, 3)), [1, 2, 3]), [[1, -3333], [2, 6666], [3, -3333]]);
});

test("weights 1 and 2 over 100.01 keep every cent: the remainder goes to the payer", () => {
  assert.deepEqual(de(gasto(1, 1, 10001, [{ persona_id: 1, peso: 1 }, { persona_id: 2, peso: 2 }]), [1, 2]), [[1, 6667], [2, -6667]]);
});

test("a payer outside the split leaves the remainder to the lowest id in the split", () => {
  assert.deepEqual(de(gasto(1, 9, 10000, iguales(2, 3, 4)), [2, 3, 4, 9]), [[2, -3334], [3, -3333], [4, -3333], [9, 10000]]);
});

test("a one-cent expense among two is one cent, to the payer", () => {
  assert.deepEqual(de(gasto(1, 2, 1, iguales(1, 2)), [1, 2]), [[1, 0], [2, 0]]);
});

test("the 4,200 example: three people, 1,400 each, gives +1,000, -200 and -800", () => {
  const estado = { personas: personas(1, 2, 3), pagos: [], gastos: [
    gasto(1, 1, 240000, iguales(1, 2, 3)), gasto(2, 2, 120000, iguales(1, 2, 3)), gasto(3, 3, 60000, iguales(1, 2, 3))] };
  const s = saldos(estado);
  assert.deepEqual([...s], [[1, 100000], [2, -20000], [3, -80000]]);
  assert.deepEqual(pagosMinimos(s), [{ de: 3, a: 1, centavos: 80000 }, { de: 2, a: 1, centavos: 20000 }]);
});

test("en duda and retirado expenses never count", () => {
  const partes = iguales(1, 2);
  const s = saldos({ personas: personas(1, 2), pagos: [], gastos: [gasto(1, 1, 1000, partes, "en-duda"), gasto(2, 1, 2000, partes, "retirado"), gasto(3, 1, 400, partes)] });
  assert.deepEqual([...s], [[1, 200], [2, -200]]);
});

test("a dicho payment counts (pago_cuenta al-decirlo); no-lo-ve and retirado do not", () => {
  const base = { personas: personas(1, 2), gastos: [gasto(1, 1, 1000, iguales(1, 2))] };
  const con = (estado) => [...saldos({ ...base, pagos: [{ de_id: 2, a_id: 1, centavos: 500, estado }] })];
  assert.deepEqual(con("dicho"), [[1, 0], [2, 0]]);
  assert.deepEqual(con("confirmado"), [[1, 0], [2, 0]]);
  assert.deepEqual(con("no-lo-ve"), [[1, 500], [2, -500]]);
  assert.deepEqual(con("retirado"), [[1, 500], [2, -500]]);
});

test("amounts near the top of the allowed range split exactly, where a Number product would not", () => {
  // 10^11 cents by weight 1000 passes 2^53 in a Number product; the shares must still add back to the total.
  const total = 100_000_000_000;
  const [[, a], [, b], [, c]] = de(gasto(1, 1, total, [{ persona_id: 1, peso: 1000 }, { persona_id: 2, peso: 999 }, { persona_id: 3, peso: 1 }]), [1, 2, 3]);
  assert.equal(a + b + c, 0, "every cent is owed by somebody");
  assert.equal(b, -Math.floor((total * 999) / 2000), "999/2000 of the total, floored with exact arithmetic");
});

test("settle-up breaks ties by id and ends with everyone at zero", () => {
  assert.deepEqual(pagosMinimos(new Map([[1, 500], [2, 500], [3, -500], [4, -500]])), [{ de: 3, a: 1, centavos: 500 }, { de: 4, a: 2, centavos: 500 }]);
  assert.deepEqual(pagosMinimos(new Map([[1, 0], [2, 0]])), []);
});
