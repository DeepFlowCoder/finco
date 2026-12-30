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
  assert.deepEqual(de(gasto(1, 2, 10000, iguales(1, 2, 3)), [1, 2, 3]), [[1, -3333n], [2, 6666n], [3, -3333n]]);
});

test("weights 1 and 2 over 100.01 keep every cent: the remainder goes to the payer", () => {
  assert.deepEqual(de(gasto(1, 1, 10001, [{ persona_id: 1, peso: 1 }, { persona_id: 2, peso: 2 }]), [1, 2]), [[1, 6667n], [2, -6667n]]);
});

test("a payer outside the split leaves the remainder to the lowest id in the split", () => {
  assert.deepEqual(de(gasto(1, 9, 10000, iguales(2, 3, 4)), [2, 3, 4, 9]), [[2, -3334n], [3, -3333n], [4, -3333n], [9, 10000n]]);
});

test("a one-cent expense among two is one cent, to the payer", () => {
  assert.deepEqual(de(gasto(1, 2, 1, iguales(1, 2)), [1, 2]), [[1, 0n], [2, 0n]]);
});

test("the 4,200 example: three people, 1,400 each, gives +1,000, -200 and -800", () => {
  const estado = { personas: personas(1, 2, 3), pagos: [], gastos: [
    gasto(1, 1, 240000, iguales(1, 2, 3)), gasto(2, 2, 120000, iguales(1, 2, 3)), gasto(3, 3, 60000, iguales(1, 2, 3))] };
  const s = saldos(estado);
  assert.deepEqual([...s], [[1, 100000n], [2, -20000n], [3, -80000n]]);
  assert.deepEqual(pagosMinimos(s), [{ de: 3, a: 1, centavos: 80000n }, { de: 2, a: 1, centavos: 20000n }]);
});

test("en duda and retirado expenses never count", () => {
  const partes = iguales(1, 2);
  const s = saldos({ personas: personas(1, 2), pagos: [], gastos: [gasto(1, 1, 1000, partes, "en-duda"), gasto(2, 1, 2000, partes, "retirado"), gasto(3, 1, 400, partes)] });
  assert.deepEqual([...s], [[1, 200n], [2, -200n]]);
});

test("a dicho payment counts (pago_cuenta al-decirlo); no-lo-ve and retirado do not", () => {
  const base = { personas: personas(1, 2), gastos: [gasto(1, 1, 1000, iguales(1, 2))] };
  const con = (estado) => [...saldos({ ...base, pagos: [{ de_id: 2, a_id: 1, centavos: 500, estado }] })];
  assert.deepEqual(con("dicho"), [[1, 0n], [2, 0n]]);
  assert.deepEqual(con("confirmado"), [[1, 0n], [2, 0n]]);
  assert.deepEqual(con("no-lo-ve"), [[1, 500n], [2, -500n]]);
  assert.deepEqual(con("retirado"), [[1, 500n], [2, -500n]]);
});

test("the largest exact integer split by two near-equal weights gives each cent to the right person, where a Number product would not", () => {
  // Worked by hand with exact integers: T = 9007199254740991 split by weights T and T-1, whose sum is 18014398509481981,
  // gives each person floor(T·w / sum) = 4503599627370495 and leaves 1 cent, which goes to the payer (person 2).
  // A Number product rounds 2^53-scale values and gives person 1 a share of 4503599627370496.
  const T = Number.MAX_SAFE_INTEGER;
  const s = saldos({ personas: personas(1, 2), pagos: [], gastos: [gasto(1, 2, T, [{ persona_id: 1, peso: T }, { persona_id: 2, peso: T - 1 }])] });
  assert.deepEqual([...s], [[1, -4503599627370495n], [2, 4503599627370495n]]);
});

test("many admitted amounts add past 2^53 and balances are still read, kept exact", () => {
  // Three expenses of the largest admitted amount, each paid by person 1 among persons 1 and 2: 1 is owed 3 × floor(T/2) cents.
  const g = (id) => gasto(id, 1, Number.MAX_SAFE_INTEGER, iguales(1, 2));
  const s = saldos({ personas: personas(1, 2), pagos: [], gastos: [g(1), g(2), g(3)] });
  assert.deepEqual([...s], [[1, 13510798882111485n], [2, -13510798882111485n]]);
  // One payment can name at most 2^53 - 1 cents (what the judge admits), so the settle-up is proposed in steps that can each be saved.
  assert.deepEqual(pagosMinimos(s), [{ de: 2, a: 1, centavos: 9007199254740991n }, { de: 2, a: 1, centavos: 4503599627370494n }]);
});

test("settle-up breaks ties by id and ends with everyone at zero", () => {
  assert.deepEqual(pagosMinimos(new Map([[1, 500n], [2, 500n], [3, -500n], [4, -500n]])), [{ de: 3, a: 1, centavos: 500n }, { de: 4, a: 2, centavos: 500n }]);
  assert.deepEqual(pagosMinimos(new Map([[1, 0n], [2, 0n]])), []);
});
