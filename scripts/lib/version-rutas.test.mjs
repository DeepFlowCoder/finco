// Only a confirmed native-window action changes versions; an authenticated HTTP request cannot do so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { manejar, RUTAS_CONOCIDAS } from "./app-local/app.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const SHA = "a".repeat(40);
const RUTAS_DE_CAMBIO = ["/instalar", "/volver", "/version/instalar", "/version/volver", "/novedades/instalar", "/novedades/volver",
  "/novedades/buscar", "/actualizar", "/api/instalar", "/instalar/v1.1", "/ops/version"];

function raizConRegistro(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-rutas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  mkdirSync(join(raiz, "data"), { recursive: true });
  writeFileSync(join(raiz, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v1.0", commit: SHA },
    anterior: null, servicios: [], instalada_en: "2026-11-19T18:00:00.000Z" }, null, 2));
  return raiz;
}

test("the local app rejects install and go-back requests without changing the version record", async (t) => {
  const raiz = raizConRegistro(t);
  const registro = readFileSync(join(raiz, "data/version-instalada.json"), "utf8");
  const ctx = { raiz, rutas: {}, via: "app-local", apagar() {} };
  for (const ruta of RUTAS_DE_CAMBIO) {
    assert.equal(RUTAS_CONOCIDAS.includes(ruta), false, `${ruta} is not an app route`);
    for (const metodo of ["GET", "POST", "PUT", "DELETE"]) {
      const r = await manejar({ metodo, ruta, cuerpo: { version: "v1.1", confirmar: "sí" }, consulta: { version: "v1.1" }, ctx });
      assert.equal(r.codigo, 404, `${metodo} ${ruta}`);
    }
  }
  // Novedades is a real route, but it does not accept a version-changing method.
  for (const metodo of ["POST", "PUT", "DELETE"]) assert.equal((await manejar({ metodo, ruta: "/novedades", cuerpo: { version: "v1.1" }, ctx })).codigo, 405);
  assert.equal(readFileSync(join(raiz, "data/version-instalada.json"), "utf8"), registro);
});

test("the household door rejects version changes before dispatch even for the household owner", async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), "fc-rutas-hogar-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  const ahora = new Date("2026-10-06T18:00:00Z");
  let despachos = 0;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: CUENTA_SINT }), reloj: () => ahora, version() {},
    despachar: () => { despachos++; return { codigo: 200, cuerpo: "despachado" }; } });
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": CUENTA_SINT, "x-forwarded-for": "100.64.0.2" };
  abrirEnrolamiento(config.dir, "titular", "CODIGO-SINTETICO", ahora);
  const entrada = await manejador({ metodo: "POST", ruta: "/entrar", remoto: "127.0.0.1", cabeceras, cuerpo: { codigo: "CODIGO-SINTETICO" } });
  assert.equal(entrada.codigo, 303);
  cabeceras.cookie = entrada.cabeceras["set-cookie"].split(";")[0];
  // The allowed read distinguishes a route refusal from an invalid session.
  assert.equal((await manejador({ metodo: "GET", ruta: "/novedades", remoto: "127.0.0.1", cabeceras })).codigo, 200);
  assert.equal(despachos, 1);
  for (const ruta of RUTAS_DE_CAMBIO) {
    for (const metodo of ["GET", "POST"]) {
      const r = await manejador({ metodo, ruta, remoto: "127.0.0.1", cabeceras, cuerpo: { version: "v1.1" } });
      assert.equal(r.codigo, 403, `${metodo} ${ruta}`);
      assert.equal(r.motivo, "ruta-sin-clase");
    }
  }
  assert.equal(despachos, 1, "no rejected request reached the app");
});
