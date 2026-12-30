// aparatos-iphone.test — what finco's iPhone app reads from the phone door, proved against the real door.
// Intent: «Pin what the app relies on in scripts/lib/app-local/contrato-aparatos.mjs with a node test», and «the phone
// door, its judge, routes and sessions do not change: the app is one more browser row in «Aparatos», revoked there»
// (docs/iphone.md). Both sides are the real ones, as in aparatos.test.mjs: the Mac's «Aparatos» and the door
// (`crearManejadorHogar`); only the door's port check, the tailnet and the clock are stand-ins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { IPHONE_APP } from "./app-local/contrato-aparatos.mjs";
import { aparatos } from "./acciones/aparatos.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, sesionesDeHogar } from "./hogar-disco.mjs";
import { ALFABETO_CODIGO } from "./pagos-app.mjs";
import { MOTIVOS_DE_SESION, VIDA_SIN_USO_DIAS } from "./sesiones-telefono.mjs";
import { NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ESPEJO_SWIFT = join(RAIZ, "ios", "FincoCore", "Sources", "FincoCore", "DoorContract.swift");
const DIA_S = 86_400;

function hogar(t) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-iphone-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700, recursive: true });
  guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  let ahora = new Date("2026-10-06T18:00:00Z");
  let nodo = "nodo-iphone-sint";
  // The real code draw (`sortearCodigo`): no `sortear` stand-in, so the QR carries a code as the door makes them.
  const deps = { puerta: async () => ({ estado: "encendida", programa: null, host: NOMBRE_SINT }), nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }), ahora: () => ahora };
  // What tailscale serve adds in front of the app's requests: the Host the app used, the login and the iPhone's tailnet IP.
  const iphone = { host: `${NOMBRE_SINT}:${IPHONE_APP.port}`, origin: `${IPHONE_APP.scheme}://${NOMBRE_SINT}:${IPHONE_APP.port}`,
    "tailscale-user-login": CUENTA_SINT, "x-forwarded-for": "100.64.0.2" };
  const receptor = crearManejadorHogar({ config, apagar() {}, version() {}, reloj: () => ahora, quienEs: () => ({ id: nodo, login: CUENTA_SINT }) });
  const puerta = (metodo, ruta, { consulta, cuerpo, cabeceras = iphone } = {}) => receptor({ metodo, ruta, consulta, cuerpo, remoto: "127.0.0.1", cabeceras });
  /** Pair the way the app does: open the QR's entry page, then send its form. Returns the QR and the cookie the app keeps. */
  const emparejar = async () => {
    const r = await aparatos.emparejar({ dir: config.dir, raiz, persona: "titular", deps });
    assert.ok(r.ok, r.motivo);
    const qr = new URL(r.emparejamiento.url);
    const form = await puerta("GET", qr.pathname, { consulta: Object.fromEntries(qr.searchParams) });
    assert.equal(form.codigo, 200);
    assert.equal(form.cabeceras?.["set-cookie"], undefined, "opening the QR's page never opens a session");
    const entra = await puerta("POST", IPHONE_APP.entryPath, { cuerpo: { [IPHONE_APP.codeField]: qr.searchParams.get(IPHONE_APP.codeField) } });
    return { qr, entra, cookie: entra.cabeceras?.["set-cookie"]?.split(";")[0] };
  };
  const sonda = async (cookie, cabeceras = iphone) => puerta("GET", IPHONE_APP.probe, { cabeceras: cookie ? { ...cabeceras, cookie } : cabeceras });
  return { config, puerta, iphone, emparejar, sonda, sesiones: () => sesionesDeHogar(config.dir, ahora),
    avanzar: (s) => { ahora = new Date(ahora.getTime() + s * 1000); }, cambiarNodo: (n) => { nodo = n; } };
}

// The app's literal for each value, one `public static let` per line: a string, an integer or a list of strings.
function espejoSwift() {
  const valores = {};
  for (const [, nombre, valor] of readFileSync(ESPEJO_SWIFT, "utf8").matchAll(/^\s*public static let (\w+)(?:: [^=]+)? = (.+)$/gm)) valores[nombre] = JSON.parse(valor);
  return valores;
}
const ordenado = (v) => (Array.isArray(v) ? [...v].sort() : v);

test("the iPhone app's Swift mirror holds exactly the values the contract pins", () => {
  const swift = espejoSwift();
  assert.deepEqual(Object.keys(swift).sort(), Object.keys(IPHONE_APP).sort());
  for (const [clave, valor] of Object.entries(IPHONE_APP)) assert.deepEqual(ordenado(swift[clave]), ordenado(valor), clave);
});

test("the «Aparatos» QR, the entry page, the cookie and the session check are what the app reads", async (t) => {
  const h = hogar(t);
  const { qr, entra, cookie } = await h.emparejar();
  assert.equal(qr.protocol, `${IPHONE_APP.scheme}:`);
  assert.equal(qr.hostname, NOMBRE_SINT);
  assert.equal(qr.port, String(IPHONE_APP.port));
  assert.equal(qr.pathname, IPHONE_APP.entryPath);
  assert.deepEqual([...qr.searchParams.keys()], [IPHONE_APP.codeField]);
  const codigo = qr.searchParams.get(IPHONE_APP.codeField).toUpperCase();
  assert.equal(codigo.length, IPHONE_APP.codeLength);
  assert.equal(IPHONE_APP.codeAlphabet, ALFABETO_CODIGO, "the app refuses what the door never draws");
  assert.ok([...codigo].every((c) => IPHONE_APP.codeAlphabet.includes(c)), codigo);

  assert.equal(entra.codigo, 303);
  assert.equal(entra.cabeceras.location, IPHONE_APP.home, "the app takes the cookie on the redirect to the home page");
  const [par, ...atributos] = entra.cabeceras["set-cookie"].split(/;\s*/);
  assert.equal(par.slice(0, par.indexOf("=")), IPHONE_APP.cookie);
  assert.ok(atributos.includes("Path=/") && atributos.includes("HttpOnly") && atributos.includes("SameSite=Strict"), atributos.join("; "));
  assert.ok(!atributos.some((a) => /^secure$/i.test(a)), "over http the cookie is never Secure");

  assert.equal((await h.sonda(cookie)).codigo, 200, "the session check answers 200 while the session lives");
  assert.deepEqual(h.sesiones().map((s) => [s.persona, s.estado]), [["titular", "viva"]], "one more browser row in «Aparatos»");
});

test("each refusal the app answers with pairing again is the door's own words for it", async (t) => {
  assert.deepEqual(IPHONE_APP.pairAgain.filter((m) => !(m in MOTIVOS_DE_SESION)), [], "only words the session judge says");
  const negada = async (r, motivo) => {
    assert.equal(r.codigo, IPHONE_APP.deniedStatus, motivo);
    assert.ok(String(r.cuerpo).includes(`${IPHONE_APP.deniedPrefix}${motivo})`), motivo);
  };

  const h = hogar(t);
  await negada(await h.sonda(null), "sin-sesion");

  const revocada = await h.emparejar();
  const [{ id }] = h.sesiones();
  assert.ok(aparatos.revocar({ dir: h.config.dir, persona: "titular", id }).ok);
  await negada(await h.sonda(revocada.cookie), "sesion-revocada");

  const caducada = await h.emparejar();
  h.avanzar((VIDA_SIN_USO_DIAS + 1) * DIA_S);
  await negada(await h.sonda(caducada.cookie), "sesion-caducada");

  const otraIp = await h.emparejar();
  await negada(await h.sonda(otraIp.cookie, { ...h.iphone, "x-forwarded-for": "100.64.0.3" }), "dispositivo-distinto");

  const otroNodo = await h.emparejar();
  h.cambiarNodo("nodo-otro-sint");
  await negada(await h.sonda(otroNodo.cookie), "nodo-cambio");
});
