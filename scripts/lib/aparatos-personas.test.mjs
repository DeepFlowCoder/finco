// aparatos-personas.test — the captain adds themselves and their partner from «Aparatos» and sets what the partner may
// do, with no terminal, on a SYNTHETIC household. Both sides are the real ones: the Mac app (`manejar`) and the phone
// door (`crearManejadorHogar`); only the door's state, the tailnet and the clock are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { leerPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { juzgarPagina, textoVisible } from "./lenguaje-claro.mjs";

const PAREJA = "pareja@ejemplo.invalid";
const CODIGO = "ABCDEFGH";

function hogarVacio(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-aparatos-personas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  const ahora = new Date("2026-10-06T18:00:00Z");
  const deps = { puerta: async () => ({ estado: "encendida", programa: null, host: NOMBRE_SINT }), nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }),
    cuentaPropia: async () => CUENTA_SINT, ahora: () => ahora, sortear: () => CODIGO };
  const mac = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx: { rutas: config.rutas, raiz, aparatos: deps } });
  const deLaPareja = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const receptor = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login: PAREJA }) });
  const telefono = (metodo, ruta, { cuerpo, cabeceras = deLaPareja } = {}) => receptor({ metodo, ruta, consulta: {}, cuerpo, remoto: "127.0.0.1", cabeceras });
  return { config, mac, telefono, deLaPareja, ahora };
}
const vivasDeLaPareja = (h) => sesionesDeHogar(h.config.dir, h.ahora).filter((s) => s.persona === "pareja" && s.estado === "viva").length;
const rolDeLaPareja = (h) => leerPersonas(h.config.dir).find((p) => p.persona === "pareja")?.rol;

async function conLasDos(h) {
  await h.mac("POST", RUTAS.aparatosPersona, { persona: "titular", nombre: "Capitán sintético", login: CUENTA_SINT });
  return h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja sintética", login: PAREJA });
}
async function entraLaPareja(h) {
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "pareja" });
  return h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO.toLowerCase() } });
}

test("a new household: the captain adds themselves with this Mac's Tailscale login already written, then the partner, who starts reading only", async (t) => {
  const h = hogarVacio(t);
  const vacia = String((await h.mac("GET", RUTAS.aparatos)).cuerpo);
  assert.match(textoVisible(vacia), /Primero agrégate tú/);
  assert.ok(vacia.includes(`name="login" value="${CUENTA_SINT}"`), "the captain's login comes from Tailscale");
  assert.deepEqual(juzgarPagina(vacia), []);

  const yo = await h.mac("POST", RUTAS.aparatosPersona, { persona: "titular", nombre: " Capitán  sintético ", login: CUENTA_SINT });
  assert.equal(yo.codigo, 200);
  assert.match(textoVisible(String(yo.cuerpo)), /Agrega a tu pareja/);
  const pareja = await h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja sintética", login: PAREJA });
  assert.equal(pareja.codigo, 200);
  const pagina = textoVisible(String(pareja.cuerpo));
  assert.match(pagina, /Tu pareja empieza sólo mirando/);
  assert.match(pagina, /Pareja sintética · Tu pareja · sólo mira/);
  assert.match(pagina, /Emparejar un aparato de Pareja sintética/);
  assert.deepEqual(juzgarPagina(String(pareja.cuerpo)), []);
  assert.deepEqual(leerPersonas(h.config.dir), [
    { login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
    { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol: "lectura" }]);
});

test("the partner added on the screen enters through the phone door, and «Dejar que anote gastos» lets them pair the «Gasto» shortcut", async (t) => {
  const h = hogarVacio(t);
  await conLasDos(h);
  const entra = await entraLaPareja(h);
  assert.equal(entra.codigo, 303, "the partner's phone enters with the code");
  const conCookie = { ...h.deLaPareja, cookie: entra.cabeceras["set-cookie"].split(";")[0] };
  assert.equal((await h.telefono("GET", RUTAS.manifiesto, { cabeceras: conCookie })).codigo, 200, "and its session is accepted");

  assert.equal((await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" })).codigo, 409, "reading only: no «Gasto» shortcut");
  const escribe = await h.mac("POST", RUTAS.aparatosRol, { persona: "pareja", rol: "escritura" });
  assert.equal(escribe.codigo, 200);
  assert.match(textoVisible(String(escribe.cuerpo)), /tu pareja ya puede anotar gastos/);
  assert.match(textoVisible(String(escribe.cuerpo)), /Dejar a Pareja sintética sólo mirando/);
  assert.equal(rolDeLaPareja(h), "escritura");
  assert.equal((await h.mac("POST", RUTAS.aparatosEmparejarAtajo, { persona: "pareja" })).codigo, 200, "now the shortcut pairs");

  await h.mac("POST", RUTAS.aparatosRol, { persona: "pareja", rol: "lectura" });
  assert.equal(rolDeLaPareja(h), "lectura");
});

test("a new Tailscale login for the partner revokes their old devices; a new name with the same login keeps role and device", async (t) => {
  const h = hogarVacio(t);
  await conLasDos(h);
  await h.mac("POST", RUTAS.aparatosRol, { persona: "pareja", rol: "escritura" });
  assert.equal((await entraLaPareja(h)).codigo, 303);
  assert.equal(vivasDeLaPareja(h), 1);

  await h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja renombrada", login: PAREJA });
  assert.equal(rolDeLaPareja(h), "escritura");
  assert.equal(vivasDeLaPareja(h), 1);

  const otra = await h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja renombrada", login: "otra@ejemplo.invalid" });
  assert.match(textoVisible(String(otra.cuerpo)), /sus aparatos anteriores ya no entran/);
  assert.equal(vivasDeLaPareja(h), 0);
  assert.equal(rolDeLaPareja(h), "lectura", "another person starts reading only");
});

test("a missing or unusable name or login, or the captain's own login for the partner, is refused and writes nothing", async (t) => {
  const h = hogarVacio(t);
  for (const cuerpo of [{ persona: "titular", nombre: "", login: CUENTA_SINT }, { persona: "titular", nombre: "Capitán", login: "" },
    { persona: "titular", nombre: "Capitán", login: "con espacio@ejemplo.invalid" }, { persona: "titular", nombre: "x".repeat(81), login: CUENTA_SINT },
    { persona: "otra", nombre: "Capitán", login: CUENTA_SINT }]) {
    const r = await h.mac("POST", RUTAS.aparatosPersona, cuerpo);
    assert.equal(r.codigo, 409, JSON.stringify(cuerpo));
    assert.deepEqual(juzgarPagina(String(r.cuerpo)), []);
    assert.equal(existsSync(join(h.config.dir, "personas.json")), false, JSON.stringify(cuerpo));
  }
  await h.mac("POST", RUTAS.aparatosPersona, { persona: "titular", nombre: "Capitán sintético", login: CUENTA_SINT });
  const repetida = await h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja sintética", login: CUENTA_SINT });
  assert.equal(repetida.codigo, 409);
  assert.match(textoVisible(String(repetida.cuerpo)), /ya es de la otra persona del hogar/);
  assert.equal(leerPersonas(h.config.dir).length, 1);
  for (const cuerpo of [{ persona: "titular", rol: "lectura" }, { persona: "pareja", rol: "escritura" }, { persona: "pareja", rol: "capitan" }]) {
    assert.equal((await h.mac("POST", RUTAS.aparatosRol, cuerpo)).codigo, 409, JSON.stringify(cuerpo));
  }
  assert.equal(leerPersonas(h.config.dir)[0].rol, "capitan");
});

test("no phone reaches adding people or changing a role, with or without a session", async (t) => {
  const h = hogarVacio(t);
  await conLasDos(h);
  const entra = await entraLaPareja(h);
  const conCookie = { ...h.deLaPareja, cookie: entra.cabeceras["set-cookie"].split(";")[0] };
  for (const cabeceras of [h.deLaPareja, conCookie]) {
    assert.equal((await h.telefono("POST", RUTAS.aparatosRol, { cabeceras, cuerpo: { persona: "pareja", rol: "escritura" } })).codigo, 403);
    assert.equal((await h.telefono("POST", RUTAS.aparatosPersona, { cabeceras, cuerpo: { persona: "pareja", nombre: "X", login: PAREJA } })).codigo, 403);
  }
  assert.equal(rolDeLaPareja(h), "lectura");
});
