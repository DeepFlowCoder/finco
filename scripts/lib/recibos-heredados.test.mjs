// Intent: the two closed lists in recibos-heredados.mjs only shrink (AGENTS.md; receipts 0386 and 0482).
// self-audit counts a listed receipt whose green does not parse as inherited instead of invalid, so a
// number added to a list would hide a receipt with no runnable green. CLOSED is the ceiling: a list may
// drop a number and stay green here, but a number outside its own copy is red, even one that sits on the
// other list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { RECIBOS_FLECHA_FUERA, RECIBOS_HEREDADOS } from "./recibos-heredados.mjs";

const CLOSED = Object.freeze({
  RECIBOS_HEREDADOS: Object.freeze([
    "0076", "0079", "0082", "0084", "0085", "0095", "0096", "0097", "0098", "0099",
    "0101", "0102", "0125", "0130", "0137", "0142", "0146", "0149", "0152", "0205",
    "0208", "0209", "0210", "0211", "0212", "0213", "0214", "0215", "0241", "0291",
    "0294", "0299", "0303", "0304", "0305", "0307", "0308", "0312", "0313", "0314",
    "0315", "0316", "0317", "0318", "0319", "0320", "0321", "0322", "0323", "0324",
    "0326", "0331", "0333", "0334", "0336", "0337", "0338", "0339", "0340", "0341",
    "0343", "0344", "0345", "0346", "0347", "0348", "0349", "0350", "0351", "0352",
    "0354", "0357", "0358", "0359", "0360", "0361", "0362", "0363", "0369", "0370",
  ]),
  RECIBOS_FLECHA_FUERA: Object.freeze([
    "0086", "0087", "0088", "0089", "0090", "0091", "0092", "0113", "0116", "0117",
    "0119", "0120", "0121", "0122", "0123", "0129", "0131", "0132", "0133", "0166",
    "0167", "0168", "0169", "0170", "0171", "0172", "0173", "0174", "0175", "0176",
    "0177", "0178", "0179", "0180", "0181", "0182", "0183", "0184", "0185", "0186",
    "0187", "0188", "0191", "0206", "0293", "0355", "0388", "0394", "0397", "0398",
    "0423", "0424", "0425", "0427", "0431", "0435", "0436", "0437", "0438", "0439",
    "0440", "0452", "0454", "0456", "0459", "0460", "0462", "0463", "0465", "0469",
    "0477", "0479", "0481",
  ]),
});

const SHRINK_ONLY = "a closed list only shrinks: take these numbers off it and give each receipt a "
  + "`command => result` green inside one pair of backticks";

function additions(list, closed) {
  const allowed = new Set(closed);
  return list.filter((n) => !allowed.has(n));
}

test("a number outside a list's closed copy is an addition, even one from the other list", () => {
  assert.deepEqual(additions(["0076", "0082"], CLOSED.RECIBOS_HEREDADOS), []);
  assert.deepEqual(additions([...CLOSED.RECIBOS_HEREDADOS, "0489"], CLOSED.RECIBOS_HEREDADOS), ["0489"]);
  assert.deepEqual(additions(["0076", "0077"], CLOSED.RECIBOS_HEREDADOS), ["0077"]);
  assert.deepEqual(additions(["0086", "0076"], CLOSED.RECIBOS_FLECHA_FUERA), ["0076"]);
});

test("RECIBOS_HEREDADOS holds no number it did not hold when it was closed", () => {
  assert.deepEqual(additions(RECIBOS_HEREDADOS, CLOSED.RECIBOS_HEREDADOS), [], SHRINK_ONLY);
});

test("RECIBOS_FLECHA_FUERA holds no number it did not hold when it was closed", () => {
  assert.deepEqual(additions(RECIBOS_FLECHA_FUERA, CLOSED.RECIBOS_FLECHA_FUERA), [], SHRINK_ONLY);
});
