// Intent (FINC-50, permisos-y-disco): «Tu registro» says in one line whether the Mac's disk is encrypted (FileVault),
// read with `fdesetup status` and never blocking; when it is off the line says what that means for the person.
import { test } from "node:test";
import assert from "node:assert/strict";
import { leerDisco } from "./disco-cifrado.mjs";
import { lineaDeDisco } from "./app-local/pantallas/registro.mjs";

// What `fdesetup status` prints on macOS.
const SALIDAS = {
  activado: "FileVault is On.\n",
  desactivado: "FileVault is Off.\n",
  "en-curso": "Encryption in progress: Percent completed = 43.2\nFileVault is On.\n",
};
const estadoDeFdesetup = (texto) => leerDisco({ ejecutar: () => texto }).estado;

test("each real fdesetup answer maps to its state", () => {
  for (const [estado, texto] of Object.entries(SALIDAS)) assert.equal(estadoDeFdesetup(texto), estado);
  assert.equal(estadoDeFdesetup("Decryption in progress: Percent completed = 3\n"), "en-curso");
  assert.equal(estadoDeFdesetup(""), "desconocido");
  assert.equal(estadoDeFdesetup("fdesetup: command not found"), "desconocido");
});

test("a command that is missing or fails reads as desconocido, never as a throw", () => {
  assert.deepEqual(leerDisco({ ejecutar: () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); } }), { estado: "desconocido" });
  assert.deepEqual(leerDisco({ ejecutar: () => SALIDAS.desactivado }), { estado: "desactivado" });
});

test("the line says plainly what an unencrypted disk means, and says nothing when the window did not ask", () => {
  assert.equal(lineaDeDisco({}), "");
  const apagado = lineaDeDisco({ disco: { estado: "desactivado" } });
  assert.match(apagado, /data-disco="desactivado"/);
  assert.match(apagado, /no está cifrado/);
  assert.match(apagado, /puede leer tus datos sin tu contraseña/);
  assert.match(lineaDeDisco({ disco: { estado: "activado" } }), /está cifrado/);
  assert.match(lineaDeDisco({ disco: { estado: "desconocido" } }), /No pude comprobar/);
});
