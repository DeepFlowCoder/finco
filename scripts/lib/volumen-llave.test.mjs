// The chip helper's contract with the rest of finco. Intent: FINC-71 part volumen-cifrado, (1): the helper opens only with a
// touch, and with interaction not allowed it fails at once with no prompt; every refusal must reach the person in plain words.
// The helper's own behavior on the chip is measured on the Mac (ops/dev/volumen-aceptacion.mjs); here its stderr contract.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binarioLlave, desenvolverSecreto, llamarLlave } from "./volumen-llave.mjs";

let base;
before(() => { base = mkdtempSync(join(tmpdir(), "volumen-llave-")); });
after(() => rmSync(base, { recursive: true, force: true }));

const falla = (error, estado = 10) => () => ({ estado, salida: Buffer.alloc(0), errores: `ruido\n${JSON.stringify({ ok: false, error })}\n` });

test("each helper refusal reaches the caller under the name and words finco speaks", () => {
  const casos = {
    "interaccion-no-permitida": ["llave-sin-interaccion", /ábrelo desde la ventana/],
    "autenticacion-cancelada": ["llave-cancelada", /sigue cerrado/],
    "biometria-no-disponible": ["llave-sin-biometria", /código de recuperación/],
    "llave-no-abre": ["llave-invalida", /código de recuperación/],
    "secure-enclave-no-disponible": ["llave-sin-chip", /Secure Enclave/],
  };
  for (const [error, [codigo, texto]] of Object.entries(casos)) {
    assert.throws(() => llamarLlave(["desenvolver"], { bin: "x", ejecutar: falla(error) }), (e) => e.codigo === codigo && texto.test(e.message), error);
  }
  assert.throws(() => llamarLlave(["x"], { bin: "x", ejecutar: () => ({ estado: 1, salida: Buffer.alloc(0), errores: "no es json" }) }), { codigo: "llave-fallo" });
});

test("a non-interactive unwrap passes --sin-interaccion, and the secret comes back only as the helper's stdout", () => {
  const vistos = [];
  const salida = desenvolverSecreto("blob", "envuelto", { bin: "x", sinInteraccion: true, ejecutar: (_, args) => { vistos.push(args); return { estado: 0, salida: Buffer.from("SECRETO"), errores: "" }; } });
  assert.equal(salida.toString(), "SECRETO");
  assert.deepEqual(vistos[0].slice(0, 5), ["desenvolver", "blob", "envuelto", "--contexto", "finco-hogar-v1"]);
  assert.ok(vistos[0].includes("--sin-interaccion"));
});

test("the packaged helper is used as given; a missing one is refused rather than rebuilt behind the person's back", () => {
  const raiz = mkdtempSync(join(base, "inst-"));
  const bin = join(raiz, "llave-chip");
  writeFileSync(bin, "");
  assert.equal(binarioLlave({ raiz, env: { FC_LLAVE_BIN: bin } }), bin);
  assert.throws(() => binarioLlave({ raiz, env: { FC_LLAVE_BIN: join(raiz, "no-esta") } }), { codigo: "llave-sin-ayudante" });
});

test("without a packaged helper it is built once from the source and cached by the source's hash", () => {
  const raiz = mkdtempSync(join(base, "inst-"));
  let compilaciones = 0;
  const compilar = (fuente, destino) => { compilaciones++; writeFileSync(destino, readFileSync(fuente).subarray(0, 8)); };
  const a = binarioLlave({ raiz, env: {}, compilar });
  const b = binarioLlave({ raiz, env: {}, compilar });
  assert.equal(a, b);
  assert.equal(compilaciones, 1);
  assert.match(a, /volumen\/bin\/llave-chip-[0-9a-f]{16}$/);
  assert.deepEqual(readdirSync(join(raiz, "volumen", "bin")), [a.split("/").at(-1)], "no half-built file is left behind");
});

test("a build that fails leaves no binary and says the helper is missing", () => {
  const raiz = mkdtempSync(join(base, "inst-"));
  assert.throws(() => binarioLlave({ raiz, env: {}, compilar: () => { throw new Error("swiftc falló"); } }), { codigo: "llave-sin-ayudante" });
  assert.equal(readdirSync(join(raiz, "volumen", "bin")).length, 0);
  assert.equal(existsSync(join(raiz, "volumen", "bin")), true);
});
