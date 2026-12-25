// Intención: «each release carries a detached signature of the package, verifiable with node:crypto and no dependency»
// and «the updater refuses a package without a valid signature from an embedded key» (FINC-70, part actualizaciones-firmadas).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exigirRotacionParaRecuperacion, leerLlaves, leerRevocadas, rotaLlaves, verificarFirma } from "./firma-version.mjs";
import { idDeLlave, mensajeFirmado } from "./firma-formato.mjs";

const carpeta = mkdtempSync(join(tmpdir(), "firma-version-"));
after(() => rmSync(carpeta, { recursive: true, force: true }));
const par = (curva = "prime256v1") => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: curva });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return { privateKey, spki, id: idDeLlave(spki) };
};
const A = par(), B = par();
const guardar = (llaves) => { const r = join(carpeta, `k${Math.random()}.json`); writeFileSync(r, JSON.stringify({ formato: 1, llaves })); return r; };
const confiadas = leerLlaves(guardar([{ id: A.id, papel: "enclave", spki: A.spki }, { id: B.id, papel: "recuperacion", spki: B.spki }]));
const dmg = { version: "v1.4", nombre: "finco-1.4-arm64.dmg", sha256: createHash("sha256").update("bytes del dmg").digest("hex") };
const firmar = (k, d = dmg) => JSON.stringify({ formato: 1, llave: k.id, firma: sign("sha256", mensajeFirmado(d), { key: k.privateKey, dsaEncoding: "der" }).toString("base64") });
const verificar = (textoFirma, d = dmg, llaves = confiadas) => verificarFirma({ textoFirma, ...d, llaves });

test("a signature by either embedded key verifies, and says which key signed", () => {
  assert.deepEqual(verificar(firmar(A)), { id: A.id, papel: "enclave" });
  assert.deepEqual(verificar(firmar(B)), { id: B.id, papel: "recuperacion" });
});

test("the signature binds version, file name and bytes: changing any of them refuses", () => {
  const f = firmar(A);
  for (const otro of [{ version: "v1.5" }, { nombre: "finco-1.4-x86_64.dmg" }, { sha256: "0".repeat(64) }]) {
    assert.throws(() => verificar(f, { ...dmg, ...otro }), { codigo: "version-firma-no-coincide" }, JSON.stringify(otro));
  }
});

test("a key that is not embedded refuses even with a valid signature, and a copy with no keys refuses everything", () => {
  const ajena = par();
  assert.throws(() => verificar(firmar(ajena)), { codigo: "version-firma-desconocida" });
  assert.throws(() => verificar(firmar(A), dmg, []), { codigo: "version-sin-llaves" });
});

test("a signature that claims another key's id fails: the id picks the key, the bytes still have to match", () => {
  const ajena = par();
  const f = JSON.parse(firmar(ajena));
  assert.throws(() => verificar(JSON.stringify({ ...f, llave: A.id })), { codigo: "version-firma-no-coincide" });
});

test("a malformed signature file refuses with version-firma-invalida", () => {
  for (const malo of ["", "no es json", "{}", JSON.stringify({ formato: 2, llave: A.id, firma: "AAAA" }), JSON.stringify({ formato: 1, llave: "x", firma: "AAAA" }),
    JSON.stringify({ formato: 1, llave: A.id, firma: "no base64!" }), "x".repeat(20000)]) {
    assert.throws(() => verificar(malo), { codigo: "version-firma-invalida" }, malo.slice(0, 30));
  }
  assert.throws(() => verificar(firmar(A), { ...dmg, version: "latest" }), { codigo: "version-firma-invalida" });
});

test("leerLlaves keeps only P-256 public keys whose id is their own digest", () => {
  const p384 = par("secp384r1");
  const r = guardar([
    { id: A.id, papel: "enclave", spki: A.spki },
    { id: p384.id, papel: "enclave", spki: p384.spki },
    { id: "0".repeat(64), papel: "recuperacion", spki: B.spki },
    { id: B.id, papel: "otro", spki: B.spki },
  ]);
  assert.deepEqual(leerLlaves(r).map((k) => k.id), [A.id]);
  assert.deepEqual(leerLlaves(join(carpeta, "no-existe.json")), []);
});

// Intent: FINC-212 part firma-mas-estricta: the keys file can withdraw a key, and installed versions that predate the list still parse the file.
const conRevocadas = (revocadas, llaves = [{ id: A.id, papel: "enclave", spki: A.spki }, { id: B.id, papel: "recuperacion", spki: B.spki }]) => {
  const r = join(carpeta, `r${Math.random()}.json`);
  writeFileSync(r, JSON.stringify({ formato: 1, llaves, revocadas }));
  return r;
};

test("a signature by a revoked key refuses with version-firma-revocada even though the signature is valid and the key is listed", () => {
  const r = conRevocadas([A.id]);
  assert.throws(() => verificarFirma({ textoFirma: firmar(A), ...dmg, llaves: leerLlaves(r), revocadas: leerRevocadas(r) }), { codigo: "version-firma-revocada" });
  assert.equal(verificarFirma({ textoFirma: firmar(B), ...dmg, llaves: leerLlaves(r), revocadas: leerRevocadas(r) }).papel, "recuperacion");
});

test("the revoked list keeps only well-formed ids, and a file without it revokes nothing", () => {
  assert.deepEqual(leerRevocadas(conRevocadas([B.id, A.id, A.id, "x", 7, null])), [A.id, B.id].sort());
  assert.deepEqual(leerRevocadas(guardar([])), []);
  assert.deepEqual(leerRevocadas(join(carpeta, "no-existe.json")), []);
});

test("leerLlaves drops the keys its own file revokes, so nothing that reads the trusted keys counts one", () => {
  assert.deepEqual(leerLlaves(conRevocadas([A.id])).map((k) => k.id), [B.id]);
  assert.deepEqual(leerLlaves(conRevocadas([])).map((k) => k.id), [A.id, B.id]);
});

test("rotaLlaves sees another key set or another revoked list, and ignores formatting", () => {
  const base = conRevocadas([]);
  const reescrito = join(carpeta, "reescrito.json");
  writeFileSync(reescrito, `${JSON.stringify(JSON.parse(readFileSync(base, "utf8")), null, 4)}\n`);
  assert.equal(rotaLlaves(base, reescrito), false);
  assert.equal(rotaLlaves(base, conRevocadas([A.id])), true);
  assert.equal(rotaLlaves(base, conRevocadas([], [{ id: A.id, papel: "enclave", spki: A.spki }])), true);
});

test("the recovery key needs a rotation and the other key does not", () => {
  assert.throws(() => exigirRotacionParaRecuperacion({ papel: "recuperacion", rota: false }), { codigo: "version-recuperacion-sin-rotacion" });
  assert.doesNotThrow(() => exigirRotacionParaRecuperacion({ papel: "recuperacion", rota: true }));
  assert.doesNotThrow(() => exigirRotacionParaRecuperacion({ papel: "enclave", rota: false }));
});
