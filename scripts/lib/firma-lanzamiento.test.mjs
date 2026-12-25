// Intención: «the signing key is created in the Secure Enclave ... signs once per release, from the release flow; a recovery key is
// created the same day» and «the key ceremony is the maintainer's: it never sees a private key» (FINC-70). The Secure Enclave
// itself cannot run here: these tests use real P-256 keys in its place and the real verifier the app ships; the enclave is
// proved by `ops/dev/firma/prueba-enclave.sh` on a Mac.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { leerLlaves, leerRevocadas } from "./firma-version.mjs";
import { idDeLlave } from "./firma-formato.mjs";
import { armarFirma, firmarConPem } from "../../ops/dev/firma/firmar-version.mjs";
import { exigirSinLlave, registrarLlave, registrarRevocacion } from "../../ops/dev/firma/ceremonia.mjs";
import { verificarBorrador } from "../../ops/dev/firma/verificar-borrador.mjs";
import { ENTRAR, mostrarYBorrar, SALIR } from "../../ops/dev/firma/pantalla-efimera.mjs";
import { exigirLlavesDeLanzamiento } from "../../ops/dev/firma/formato-dev.mjs";

const carpeta = mkdtempSync(join(tmpdir(), "firma-lanzamiento-"));
after(() => rmSync(carpeta, { recursive: true, force: true }));
const par = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  return { pem: privateKey.export({ type: "pkcs8", format: "pem" }), spki, id: idDeLlave(spki) };
};
const archivo = join(carpeta, "llaves.json");
const enclave = par(), recuperacion = par();
registrarLlave(enclave.spki, "enclave", archivo);
registrarLlave(recuperacion.spki, "recuperacion", archivo);
const llaves = leerLlaves(archivo);
const dmg = Buffer.from("los bytes del dmg que armó el flujo");
const base = { version: "v1.6", nombre: "finco-1.6-arm64.dmg", sha256: createHash("sha256").update(dmg).digest("hex") };

test("the ceremony records only public keys, one per role, in the file the app ships", () => {
  const t = JSON.parse(readFileSync(archivo, "utf8"));
  assert.deepEqual(t.llaves.map((l) => l.papel), ["enclave", "recuperacion"]);
  assert.throws(() => registrarLlave(par().spki, "enclave", archivo), /ya hay una llave de enclave/);
  assert.equal(leerLlaves(archivo).length, 2);
});

test("a release signed by either key passes the workflow gate with the bytes that were built", () => {
  for (const k of [enclave, recuperacion]) {
    const texto = armarFirma({ ...base, firmador: (m) => firmarConPem(m, k.pem), idLlave: k.id, llaves });
    assert.equal(verificarBorrador({ version: "v1.6", dmg, textoFirma: texto, llaves }).id, k.id);
  }
});

test("the gate refuses a signature over other bytes, and a copy that knows only one of the two keys", () => {
  const texto = armarFirma({ ...base, firmador: (m) => firmarConPem(m, enclave.pem), idLlave: enclave.id, llaves });
  assert.throws(() => verificarBorrador({ version: "v1.6", dmg: Buffer.from("otros bytes"), textoFirma: texto, llaves }), { codigo: "version-firma-no-coincide" });
  const solo = join(carpeta, "solo.json");
  registrarLlave(enclave.spki, "enclave", solo);
  assert.throws(() => verificarBorrador({ version: "v1.6", dmg, textoFirma: texto, llaves: leerLlaves(solo) }), { codigo: "version-sin-llaves" });
});

test("signing refuses to produce a file the app would reject: a key the app does not trust", () => {
  const ajena = par();
  assert.throws(() => armarFirma({ ...base, firmador: (m) => firmarConPem(m, ajena.pem), idLlave: ajena.id, llaves }), { codigo: "version-firma-desconocida" });
});

test("exigirSinLlave refuses a role already in the keys file and accepts a missing file", () => {
  assert.throws(() => exigirSinLlave("recuperacion", archivo), /ya hay una llave de recuperacion/);
  assert.doesNotThrow(() => exigirSinLlave("enclave", join(carpeta, "vacio-no-existe.json")));
});

// Intent: FINC-70, «both public keys ship inside the app»: the keys the maintainer's ceremony produced (ids as printed by the
// ceremony) are the ones the shipped file holds, each id is the digest of its own key, and the release gate accepts the file.
test("the shipped keys file holds the maintainer's Secure Enclave and recovery public keys and satisfies the release gate", () => {
  const embebidas = leerLlaves();
  assert.deepEqual(embebidas.map((l) => [l.papel, l.id]), [
    ["enclave", "bf17e06edea3a94a83245f1e26589205502863c0004be079a1376a6385082e14"],
    ["recuperacion", "be2dbae1a255efb7657c50812343f8c9e3fcbee884be1fec13e4e364c293198d"],
  ]);
  assert.doesNotThrow(() => exigirLlavesDeLanzamiento());
});

// Intent: FINC-212 part firma-mas-estricta, «keep the recovery key's PEM out of the terminal's scrollback after the ceremony».
const terminalFalsa = () => {
  const eventos = [];
  return { eventos, escribir: (t) => eventos.push(["escribir", t]), esperarEnter: () => eventos.push(["enter"]), cerrar: () => eventos.push(["cerrar"]) };
};

test("the secret is drawn inside the alternate screen and erased with the scrollback once Enter is pressed", () => {
  const t = terminalFalsa();
  assert.deepEqual(mostrarYBorrar(recuperacion.pem, "pulsa Enter", t), { ok: true });
  const [mostrar, enter, borrar] = t.eventos;
  assert.equal(mostrar[1].startsWith(ENTRAR), true);
  assert.ok(mostrar[1].includes(recuperacion.pem));
  assert.equal(enter[0], "enter");
  assert.equal(borrar[1], SALIR);
  assert.ok(ENTRAR.includes("\x1b[?1049h") && SALIR.includes("\x1b[?1049l") && SALIR.includes("\x1b[3J") && SALIR.includes("\x1b[2J"));
  assert.ok(!SALIR.includes("BEGIN"), "the erase writes none of the secret");
});

test("the screen is erased even when waiting for Enter fails, and with no terminal nothing is written", () => {
  const t = terminalFalsa();
  t.esperarEnter = () => { throw new Error("cerrada"); };
  assert.throws(() => mostrarYBorrar("secreto", "aviso", t), /cerrada/);
  assert.equal(t.eventos.at(-2)[1], SALIR);
  assert.deepEqual(mostrarYBorrar("secreto", "aviso", null), { ok: false, motivo: "sin-terminal" });
});

test("revocar adds a key id to the keys file once, sorted, and refuses anything that is not an id", () => {
  const f = join(carpeta, "revocar.json");
  registrarLlave(enclave.spki, "enclave", f);
  registrarLlave(recuperacion.spki, "recuperacion", f);
  registrarRevocacion(recuperacion.id, f);
  registrarRevocacion(enclave.id, f);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).revocadas, [enclave.id, recuperacion.id].sort());
  assert.throws(() => registrarRevocacion(enclave.id, f), /ya está revocada/);
  assert.throws(() => registrarRevocacion("no es un id", f), /64 caracteres/);
});

test("revocar refuses an id that names no key in the file, and says the role of the key it revokes", () => {
  const f = join(carpeta, "revocar-ajena.json");
  registrarLlave(enclave.spki, "enclave", f);
  assert.throws(() => registrarRevocacion(par().id, f), /ninguna llave con el id/);
  assert.equal(registrarRevocacion(enclave.id, f), "enclave");
  assert.equal(JSON.parse(readFileSync(f, "utf8")).revocadas.length, 1);
});

test("revoking a key withdraws it from the release gate, and a replacement of that role can then be made and signs", () => {
  const f = join(carpeta, "revocar-reemplazo.json");
  registrarLlave(enclave.spki, "enclave", f);
  registrarLlave(recuperacion.spki, "recuperacion", f);
  registrarRevocacion(recuperacion.id, f);
  assert.throws(() => exigirLlavesDeLanzamiento(leerLlaves(f)), { codigo: "version-sin-llaves" });
  assert.throws(() => exigirSinLlave("enclave", f), /ya hay una llave de enclave/);
  const nueva = par();
  assert.doesNotThrow(() => exigirSinLlave("recuperacion", f));
  registrarLlave(nueva.spki, "recuperacion", f);
  const llavesNuevas = leerLlaves(f);
  assert.doesNotThrow(() => exigirLlavesDeLanzamiento(llavesNuevas));
  const texto = armarFirma({ ...base, firmador: (m) => firmarConPem(m, nueva.pem), idLlave: nueva.id, llaves: llavesNuevas, revocadas: leerRevocadas(f) });
  assert.equal(verificarBorrador({ version: "v1.6", dmg, textoFirma: texto, llaves: llavesNuevas, revocadas: leerRevocadas(f) }).id, nueva.id);
  assert.throws(() => verificarBorrador({ version: "v1.6", dmg, textoFirma: armarFirma({ ...base, firmador: (m) => firmarConPem(m, recuperacion.pem), idLlave: recuperacion.id, llaves, revocadas: [] }), llaves: llavesNuevas, revocadas: leerRevocadas(f) }), { codigo: "version-firma-revocada" });
});

test("signing refuses a key the file revoked", () => {
  const f = join(carpeta, "revocada-firma.json");
  registrarLlave(enclave.spki, "enclave", f);
  registrarRevocacion(enclave.id, f);
  assert.throws(() => armarFirma({ ...base, firmador: (m) => firmarConPem(m, enclave.pem), idLlave: enclave.id, llaves, revocadas: leerRevocadas(f) }), { codigo: "version-firma-revocada" });
});
