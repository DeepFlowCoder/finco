// aparatos-personas.test — the captain adds themselves and their partner from «Aparatos» and sets what the partner may
// do, with no terminal, on a SYNTHETIC household. Both sides are the real ones: the Mac app (`manejar`) and the phone
// door (`crearManejadorHogar`); only the door's state, the tailnet and the clock are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import { manejar } from "./app-local/app.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { leerPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { retirarPersona } from "./personas-disco.mjs";
import { abrirVentana, enrolar } from "./sesiones-telefono.mjs";
import { escribirSesiones } from "./sesiones-disco.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { juzgarPagina, textoVisible } from "./lenguaje-claro.mjs";
import { aparatos } from "./acciones/aparatos.mjs";
import { tailscaleDePrueba } from "../../tests/herramientas/tailnet-de-prueba.mjs";

const PAREJA = "pareja@ejemplo.invalid";
const CODIGO = "ABCDEFGH";

function hogarVacio(t, { deps: extra = {}, login = PAREJA } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-aparatos-personas-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  const ahora = new Date("2026-10-06T18:00:00Z");
  const deps = { puerta: async () => ({ estado: "encendida", programa: null, host: NOMBRE_SINT }), nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }),
    cuentaPropia: async () => CUENTA_SINT, ahora: () => ahora, sortear: () => CODIGO, ...extra };
  const mac = (metodo, ruta, cuerpo = {}) => manejar({ metodo, ruta, consulta: {}, cuerpo, ctx: { rutas: config.rutas, raiz, aparatos: deps } });
  const deLaPareja = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": login, "x-forwarded-for": "100.64.0.2" };
  const receptor = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: "nodo-sint", login }) });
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
  assert.match(textoVisible(String(yo.cuerpo)), /Agrega a otra persona del hogar/);
  const pareja = await h.mac("POST", RUTAS.aparatosPersona, { persona: "pareja", nombre: "Pareja sintética", login: PAREJA });
  assert.equal(pareja.codigo, 200);
  const pagina = textoVisible(String(pareja.cuerpo));
  assert.match(pagina, /Empieza sólo mirando/);
  assert.match(pagina, /Pareja sintética · Integrante · sólo mira/);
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
  assert.match(textoVisible(String(escribe.cuerpo)), /ya puede anotar gastos/);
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

// FINC-369 part varias-personas: a household of more than two, written only from the Mac.
test("more than two people: «nueva» makes each id, a third person gets their own role, the first partner keeps their session", async (t) => {
  const h = hogarVacio(t);
  await conLasDos(h);
  assert.equal((await entraLaPareja(h)).codigo, 303);
  assert.equal(vivasDeLaPareja(h), 1);

  const hermana = await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre: "Hermana sintética", login: "hermana@ejemplo.invalid" });
  const hermano = await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre: "Hermano sintético", login: "hermano@ejemplo.invalid" });
  assert.equal(hermana.codigo, 200);
  assert.equal(hermano.codigo, 200);
  assert.deepEqual(leerPersonas(h.config.dir).map((p) => [p.persona, p.rol]),
    [["titular", "capitan"], ["pareja", "lectura"], ["hermana-sintetica", "lectura"], ["hermano-sintetico", "lectura"]]);
  assert.equal(vivasDeLaPareja(h), 1, "adding people revokes nobody");

  assert.equal((await h.mac("POST", RUTAS.aparatosRol, { persona: "hermano-sintetico", rol: "escritura" })).codigo, 200);
  assert.deepEqual(leerPersonas(h.config.dir).map((p) => p.rol), ["capitan", "lectura", "lectura", "escritura"]);
  assert.match(textoVisible(String((await h.mac("GET", RUTAS.aparatos)).cuerpo)), /Hermano sintético · Integrante · mira y anota gastos/);

  const repetida = await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre: "Otra", login: "hermana@ejemplo.invalid" });
  assert.equal(repetida.codigo, 409);
  assert.equal(leerPersonas(h.config.dir).length, 4);
});

test("a person cannot be added before the administrator, and the administrator cannot leave while others remain", async (t) => {
  const h = hogarVacio(t);
  assert.equal((await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre: "Hermana", login: "hermana@ejemplo.invalid" })).codigo, 409);
  assert.equal(existsSync(join(h.config.dir, "personas.json")), false);
  await conLasDos(h);
  assert.throws(() => retirarPersona(h.config.dir, "titular"), { motivo: "administrador-con-integrantes" });
  retirarPersona(h.config.dir, "pareja");
  retirarPersona(h.config.dir, "titular");
  assert.deepEqual(leerPersonas(h.config.dir), []);
});

test("a third person's browsers are listed with everyone's and revoked when their login changes; the others keep theirs", async (t) => {
  const h = hogarVacio(t);
  await conLasDos(h);
  await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre: "Hermana sintética", login: "hermana@ejemplo.invalid" });
  assert.equal((await entraLaPareja(h)).codigo, 303);
  const ventana = abrirVentana({ codigo: "123456", ahora: h.ahora });
  const enrolado = enrolar({ ventana, tecleado: "123456", ip: "100.64.0.9", quienEs: () => ({ id: "nodo-3", nombre: "iPhone" }), sesiones: [], ahora: h.ahora });
  mkdirSync(join(h.config.dir, "hermana-sintetica"), { mode: 0o700 });
  escribirSesiones(join(h.config.dir, "hermana-sintetica", "sesiones.json"), enrolado.sesiones);
  const vivas = () => sesionesDeHogar(h.config.dir, h.ahora).filter((s) => s.estado === "viva").map((s) => s.persona).sort();
  assert.deepEqual(vivas(), ["hermana-sintetica", "pareja"]);

  await h.mac("POST", RUTAS.aparatosPersona, { persona: "hermana-sintetica", nombre: "Hermana sintética", login: "hermana2@ejemplo.invalid" });
  assert.deepEqual(vivas(), ["pareja"]);
});

// The plan for two households, part hermanos-por-tailscale: «Aparatos» of a household says, per person, what is still missing before their
// phone opens it: being on the Mac's Tailscale network (the invitation accepted) and a paired device. The reading is the
// real one (`cuentasEnLaRed`) against a stand-in `tailscale` that answers from tests/fixtures/tailscale/tailnet-dos-hogares.json,
// where the sister and the brother have a phone on the network and the aunt has none.
test("«Aparatos» says per person what is still missing: accepting the Tailscale invitation, pairing the phone, or nothing", async (t) => {
  const tailnet = mkdtempSync(join(tmpdir(), "fc-tailnet-"));
  t.after(() => rmSync(tailnet, { recursive: true, force: true }));
  const conTailscale = { PATH: `${tailscaleDePrueba(tailnet)}${delimiter}${process.env.PATH}` };
  let env = conTailscale;
  const h = hogarVacio(t, { deps: { cuentasEnLaRed: () => aparatos.cuentasEnLaRed({ env }) }, login: "hermana@ejemplo.invalid" });
  await h.mac("POST", RUTAS.aparatosPersona, { persona: "titular", nombre: "Capitán sintético", login: CUENTA_SINT });
  for (const [nombre, login] of [["Hermana sintética", "hermana@ejemplo.invalid"], ["Hermano sintético", "hermano@ejemplo.invalid"], ["Tía sintética", "tia@ejemplo.invalid"]]) {
    assert.equal((await h.mac("POST", RUTAS.aparatosPersona, { persona: "nueva", nombre, login })).codigo, 200);
  }
  await h.mac("POST", RUTAS.aparatosEmparejar, { persona: "hermana-sintetica" });
  assert.equal((await h.telefono("POST", "/entrar", { cuerpo: { codigo: CODIGO } })).codigo, 303, "the sister's phone pairs");

  const filas = async () => {
    const html = String((await h.mac("GET", RUTAS.aparatos)).cuerpo);
    assert.deepEqual(juzgarPagina(html), []);
    assert.doesNotMatch(html, /primo@ejemplo\.invalid|pareja@ejemplo\.invalid/, "no login Tailscale lists reaches the page unless it is on the household's list");
    return Object.fromEntries(html.split('<div class="ap-persona">').slice(1).map((b) => [textoVisible(b).split(" · ")[0].trim(), textoVisible(b)]));
  };
  const vistas = await filas();
  assert.match(vistas["Hermana sintética"], /Listo: está en tu red de Tailscale y tiene un aparato emparejado/);
  assert.match(vistas["Hermano sintético"], /Ya está en tu red de Tailscale: veo un aparato suyo/);
  assert.match(vistas["Hermano sintético"], /Falta emparejar su teléfono, con «Emparejar un aparato de Hermano sintético»/);
  assert.match(vistas["Tía sintética"], /Todavía no veo un aparato suyo en tu red de Tailscale: falta que acepte tu invitación/);
  assert.match(vistas["Tía sintética"], /Falta emparejar su teléfono/);
  assert.doesNotMatch(vistas["Capitán sintético"], /Tailscale:.*(Falta|Listo|veo)/);

  env = { PATH: tailnet };
  const sinRespuesta = await filas();
  for (const nombre of ["Hermana sintética", "Hermano sintético", "Tía sintética"]) {
    assert.match(sinRespuesta[nombre], /⊘ No pude preguntarle a Tailscale si ya hay un aparato suyo en tu red/);
    assert.doesNotMatch(sinRespuesta[nombre], /falta que acepte|Listo/, "an unanswered Tailscale is never read as missing");
  }
  assert.match(sinRespuesta["Hermana sintética"], /Tiene un aparato emparejado/);
});

test("under the test runner the reading of who is on the network answers «unknown» without asking Tailscale", async (t) => {
  const tailnet = mkdtempSync(join(tmpdir(), "fc-tailnet-"));
  t.after(() => rmSync(tailnet, { recursive: true, force: true }));
  const PATH = `${tailscaleDePrueba(tailnet)}${delimiter}${process.env.PATH}`;
  assert.equal(await aparatos.cuentasEnLaRed({ env: { ...process.env, PATH } }), null);
  assert.ok((await aparatos.cuentasEnLaRed({ env: { PATH } })) instanceof Set, "the same stand-in answers once the runner's mark is gone");
});
