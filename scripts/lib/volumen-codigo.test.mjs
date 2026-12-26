// tanda: rapida
// The recovery code of the encrypted volume. Intent: FINC-71 part volumen-cifrado, (2): 160 random bits as 32 Crockford
// base32 characters in 8 groups, which is also the volume's passphrase.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codigoNuevo, codigoParaMostrar, normalizarCodigo } from "./volumen-codigo.mjs";

const bytes = (...b) => Buffer.from([...b, ...new Array(20 - b.length).fill(0)]);

test("160 bits become 32 Crockford characters, five bits each, high bits first", () => {
  assert.equal(codigoNuevo(() => bytes(0xff)), "ZW" + "0".repeat(30)); // 11111 11100 then zeros
  assert.equal(codigoNuevo(() => Buffer.alloc(20, 0xff)), "Z".repeat(32));
  // 00000000 01000100 00110010 00010100 11000111 regrouped by five bits is 0 1 2 3 4 5 6 7.
  assert.equal(codigoNuevo(() => bytes(0x00, 0x44, 0x32, 0x14, 0xc7)), "01234567" + "0".repeat(24));
});

test("a code is shown as eight groups of four and read back to the same canonical code", () => {
  const c = codigoNuevo(() => Buffer.from("0123456789abcdefghij"));
  assert.match(c, /^[0-9ABCDEFGHJKMNPQRSTVWXYZ]{32}$/);
  const visto = codigoParaMostrar(c);
  assert.match(visto, /^(\w{4}-){7}\w{4}$/);
  assert.equal(normalizarCodigo(visto), c);
  assert.equal(normalizarCodigo(visto.toLowerCase().replaceAll("-", " ")), c);
});

test("what a person misreads is accepted as the character it looks like; U and a wrong length are refused", () => {
  const c = "0" + "1".repeat(31);
  assert.equal(normalizarCodigo("O" + "I".repeat(15) + "L".repeat(16)), c);
  assert.equal(normalizarCodigo("U" + "1".repeat(31)), null);
  assert.equal(normalizarCodigo("1".repeat(31)), null);
  assert.equal(normalizarCodigo("1".repeat(33)), null);
  assert.equal(normalizarCodigo(null), null);
});

test("two new codes are different", () => {
  assert.notEqual(codigoNuevo(), codigoNuevo());
});
