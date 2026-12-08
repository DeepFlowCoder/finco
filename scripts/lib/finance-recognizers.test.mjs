// Tests de finance-recognizers — node:test, sin deps.
//
// REGLA (heredada del proyecto hermano): todo token de prueba se CONSTRUYE en runtime por
// concatenación, para que el literal del archivo trackeado NO auto-dispare el
// gate cuando éste escanea su propio test. Ningún run de dígitos sensible existe
// como literal contiguo acá.
//
// Correr: node --test scripts/lib/finance-recognizers.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  scanLine,
  countHits,
  isPlaceholder,
  hasSensitive,
} from "./finance-recognizers.mjs";

// --- Constructores sintéticos (nada de valores reales) -----------------------
// CLABE 18 dígitos, mezcla (no run ≥6 idénticos → no exenta).
const synthClabe = "146" + "18" + "0127" + "8901" + "23456"; // 3+2+4+4+5 = 18
// RFC persona física: 4 letras + AAMMDD + homoclave 3.
const synthRfc = "GAR" + "C" + "850312" + "H" + "K9";
// CURP 18 chars.
const synthCurp = "GARC" + "850312" + "H" + "DFRMN" + "0" + "4";
// Tarjeta 16 dígitos con check Luhn calculado en runtime (garantiza validez).
function withLuhn(fifteen) {
  let sum = 0;
  let alt = true;
  for (let i = fifteen.length - 1; i >= 0; i--) {
    let d = fifteen.charCodeAt(i) - 48;
    if (alt) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    alt = !alt;
  }
  return fifteen + String((10 - (sum % 10)) % 10);
}
const synthCard = withLuhn("453" + "9148" + "8034" + "6467"); // 15 → +check = 16
// Cuenta 11 dígitos, mezcla.
const synthAccount = "30" + "5178" + "9024"; // 10 dígitos

test("CLABE sintética dispara [clabe]", () => {
  assert.ok(scanLine(`clabe destino: ${synthClabe}`).includes("clabe"));
});

test("RFC sintético dispara [rfc]", () => {
  assert.ok(scanLine(`rfc titular ${synthRfc}`).includes("rfc"));
});

test("CURP sintética dispara [curp]", () => {
  assert.ok(scanLine(`curp ${synthCurp}`).includes("curp"));
});

test("Tarjeta Luhn-válida dispara [card]", () => {
  assert.ok(scanLine(`tarjeta ${synthCard}`).includes("card"));
});

test("Cuenta de 10-11 dígitos dispara [account]", () => {
  assert.ok(scanLine(`cuenta ${synthAccount}`).includes("account"));
});

test("Credencial (AKIA) sintética dispara [aws-access-key-id]", () => {
  const synthAkia = "AKIA" + "IOSFODNN7EXAMPL0"; // 16 tras AKIA, sin EXAMPLE completo
  assert.ok(scanLine(`aws ${synthAkia}`).includes("aws-access-key-id"));
});

test("Placeholder de 18 ceros NO dispara (exención acotada)", () => {
  const zeros = "0".repeat(18);
  assert.equal(scanLine(`ejemplo CLABE ${zeros}`).length, 0);
});

test("Token marcado SYNTHETIC/EXAMPLE se exime", () => {
  assert.ok(isPlaceholder("AKIAIOSFODNN7EXAMPLE"));
  assert.ok(isPlaceholder("000000000000000000"));
});

test("Línea limpia no dispara nada", () => {
  assert.equal(hasSensitive("El ledger normaliza transacciones por categoría."), false);
  assert.equal(scanLine("saldo total del mes, sin cifras").length, 0);
});

test("countHits devuelve conteo + categorías, nunca el match", () => {
  const r = countHits(`a ${synthClabe}\nb ${synthRfc}`);
  assert.ok(r.total >= 2);
  assert.ok(r.categories.includes("clabe"));
  assert.ok(r.categories.includes("rfc"));
  // La forma no expone ningún substring del token.
  assert.equal(typeof r.total, "number");
  assert.ok(Array.isArray(r.categories));
});

// --- números financieros adyacentes a hex ------------------------------------
// La adyacencia a a-f no puede eximir por sí sola: permite envolver una cuenta o
// CLABE y evadir el gate. La exención conservada es la forma completa de un hash,
// no cualquier token hexadecimal inventado alrededor del número.

test("SHA git (hex) NO dispara [account] — anti-regresión del falso positivo", () => {
  // hash git público, no sensible; el run de 10 díg va pegado a letras hex (a-f).
  const sha = "62994936d47" + "55773681" + "bfdc92c6c80b2457d4881";
  assert.ok(!scanLine(sha).includes("account"));
  assert.equal(scanLine(sha).length, 0); // 0 hits totales
});

test("Identificadores/digests hex completos de 16/32/64 chars NO disparan", () => {
  const run10 = "30" + "5178" + "9024";
  const run18 = "146" + "18" + "0127" + "8901" + "23456";
  const hexTail = "01234" + "56789";
  const id16 = `abcdef${run10}`;
  const digest32 = `cafe${run10}abcdef${hexTail}ab`;
  const digest64 = `deadbeef${run18}abcdef${hexTail}abcdef${hexTail}abcdef`;
  assert.equal(id16.length, 16);
  assert.equal(digest32.length, 32);
  assert.equal(digest64.length, 64);
  assert.deepEqual(scanLine(id16), []);
  assert.deepEqual(scanLine(digest32), []);
  assert.deepEqual(scanLine(digest64), []);
});

test("Cuenta de 10-11 díg en prosa SIGUE disparando [account] (NO se debilitó)", () => {
  const acc10 = "30" + "5178" + "9024"; // 10 díg
  const acc11 = "30" + "5178" + "90241"; // 11 díg
  assert.ok(scanLine(`cuenta ${acc10} saldo`).includes("account")); // delimitado por espacio
  assert.ok(scanLine(`deposito a ${acc11}.`).includes("account")); // seguido de puntuación
  assert.ok(scanLine(acc10).includes("account")); // sola en la línea (bordes)
});

test("Cuenta pegada a letras hex SIGUE disparando [account]", () => {
  const acc = "30" + "5178" + "9024";
  assert.ok(scanLine(`id=ff${acc}aa`).includes("account"));
});

test("CLABE pegada a letras hex SIGUE disparando [clabe]", () => {
  const hexToken = "cafe" + "314159" + "265358" + "979323" + "beef"; // 18 díg entre hex
  assert.ok(scanLine(hexToken).includes("clabe"));
});

test("Hex legítimo sin corrida financiera NO dispara", () => {
  assert.deepEqual(scanLine("cafe12ab34cd56ef78"), []);
});

test("CLABE de 18 díg en prosa SIGUE disparando [clabe] (NO se debilitó)", () => {
  assert.ok(scanLine(`clabe destino: ${synthClabe}`).includes("clabe")); // delimitada por no-hex
  assert.ok(scanLine(synthClabe).includes("clabe")); // sola en la línea (bordes)
});
