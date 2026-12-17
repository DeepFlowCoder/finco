// Intención (FINC-49, parte publicacion): «pin the bundled Node by version and hash in the repository». El Node de
// finco.app es el del archivo fijado; un tarball con otra suma, o una fijación mal formada, se rechaza.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { comprobarTarball, leerFijacion, proponerFijacion } from "./node-fijado.mjs";

const PIN = new URL("../../ops/dev/node-fijado.json", import.meta.url);
const suma = (b) => createHash("sha256").update(b).digest("hex");

test("el archivo fijado del repositorio tiene versión 26.x.y y una suma por chip", () => {
  const f = leerFijacion(readFileSync(PIN, "utf8"));
  assert.match(f.version, /^26\.\d+\.\d+$/);
  assert.deepEqual(Object.keys(f.sha256).sort(), ["arm64", "x64"]);
});

test("un tarball con la suma fijada pasa, y uno cambiado byte a byte se rechaza", () => {
  const bytes = Buffer.from("tarball de ejemplo");
  const f = { version: "26.1.0", sha256: { arm64: suma(bytes), x64: "0".repeat(64) } };
  comprobarTarball(f, "arm64", bytes);
  assert.throws(() => comprobarTarball(f, "arm64", Buffer.from("tarball de ejemplO")), /node-suma-no-coincide/);
  assert.throws(() => comprobarTarball(f, "x64", bytes), /node-suma-no-coincide/);
  assert.throws(() => comprobarTarball(f, "riscv", bytes), /node-chip-desconocido/);
});

test("una fijación sin versión 26, con una suma corta o con un chip de más no se lee", () => {
  const ok = { version: "26.15.0", sha256: { arm64: "a".repeat(64), x64: "b".repeat(64) } };
  assert.doesNotThrow(() => leerFijacion(JSON.stringify(ok)));
  for (const mala of [{ ...ok, version: "latest" }, { ...ok, version: "25.1.0" }, { ...ok, sha256: { ...ok.sha256, x64: "abc" } },
    { ...ok, sha256: { ...ok.sha256, ppc: "c".repeat(64) } }, { version: ok.version }]) {
    assert.throws(() => leerFijacion(JSON.stringify(mala)), /node-fijado-invalido/);
  }
  assert.throws(() => leerFijacion("{"), /node-fijado-ilegible/);
});

test("proponer arma el archivo a revisar desde la lista de sumas del sitio", () => {
  const sumas = `${"1".repeat(64)}  node-v26.9.9-darwin-arm64.tar.gz\n${"2".repeat(64)}  node-v26.9.9-darwin-x64.tar.gz\n${"3".repeat(64)}  node-v26.9.9-linux-x64.tar.xz\n`;
  assert.deepEqual(JSON.parse(proponerFijacion("26.9.9", sumas)), { version: "26.9.9", sha256: { arm64: "1".repeat(64), x64: "2".repeat(64) } });
});
