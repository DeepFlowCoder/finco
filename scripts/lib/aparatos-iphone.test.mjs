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
  /**
   * Pair the way the app does: open the QR's entry page, then send the form that page draws, as the web view sends it
   * on «Entrar». `tecleado` replaces the field's value, as a person who changes the code in the page. Returns the QR,
   * the form as read, the door's answer and the cookie the app keeps.
   */
  const emparejar = async ({ tecleado } = {}) => {
    const r = await aparatos.emparejar({ dir: config.dir, raiz, persona: "titular", deps });
    assert.ok(r.ok, r.motivo);
    const qr = new URL(r.emparejamiento.url);
    const pagina = await puerta("GET", qr.pathname, { consulta: Object.fromEntries(qr.searchParams) });
    assert.equal(pagina.codigo, 200);
    assert.equal(pagina.cabeceras?.["set-cookie"], undefined, "opening the QR's page never opens a session");
    const form = formulario(pagina.cuerpo);
    const valor = tecleado ? tecleado(form.valor) : form.valor;
    const entra = await puerta(form.metodo, form.accion, { cuerpo: { [form.campo]: valor } });
    return { qr, form, entra, cookie: entra.cabeceras?.["set-cookie"]?.split(";")[0] };
  };
  const sonda = async (cookie, cabeceras = iphone) => puerta("GET", IPHONE_APP.probe, { cabeceras: cookie ? { ...cabeceras, cookie } : cabeceras });
  return { config, puerta, iphone, emparejar, sonda, sesiones: () => sesionesDeHogar(config.dir, ahora),
    avanzar: (s) => { ahora = new Date(ahora.getTime() + s * 1000); }, cambiarNodo: (n) => { nodo = n; } };
}

/** The entry page's one form, read as a browser reads it: its method, where it posts, its field and the value in it. */
function formulario(html) {
  const form = /<form method="(\w+)" action="([^"]+)">([\s\S]*?)<\/form>/.exec(html);
  assert.ok(form, "the entry page draws its form");
  const campos = [...form[3].matchAll(/<input [^>]*>/g)].map(([input]) => input);
  assert.equal(campos.length, 1, "one field: the code");
  return { metodo: form[1].toUpperCase(), accion: form[2], campo: /name="([^"]+)"/.exec(campos[0])?.[1],
    valor: / value="([^"]*)"/.exec(campos[0])?.[1] ?? null };
}

/** A code of the door's shape that is not the one it drew: its first character moved one place in the alphabet. */
const otroCodigo = (codigo) => {
  const alfabeto = IPHONE_APP.codeAlphabet, primero = codigo[0].toUpperCase();
  return alfabeto[(alfabeto.indexOf(primero) + 1) % alfabeto.length] + codigo.slice(1).toUpperCase();
};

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
  const { qr, form, entra, cookie } = await h.emparejar();
  assert.equal(qr.protocol, `${IPHONE_APP.scheme}:`);
  assert.equal(qr.hostname, NOMBRE_SINT);
  assert.equal(qr.port, String(IPHONE_APP.port));
  assert.equal(qr.pathname, IPHONE_APP.entryPath);
  assert.deepEqual([...qr.searchParams.keys()], [IPHONE_APP.codeField]);
  const codigo = qr.searchParams.get(IPHONE_APP.codeField).toUpperCase();
  assert.equal(codigo.length, IPHONE_APP.codeLength);
  assert.equal(IPHONE_APP.codeAlphabet, ALFABETO_CODIGO, "the app refuses what the door never draws");
  assert.ok([...codigo].every((c) => IPHONE_APP.codeAlphabet.includes(c)), codigo);
  // The page the app shows posts the QR's code to the entry path, in the field the app's QR reader names.
  assert.deepEqual(form, { metodo: "POST", accion: IPHONE_APP.entryPath, campo: IPHONE_APP.codeField,
    valor: qr.searchParams.get(IPHONE_APP.codeField) });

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

test("a code of the right shape the door did not draw is refused in its own words, and opens no session", async (t) => {
  const h = hogar(t);
  const { entra } = await h.emparejar({ tecleado: otroCodigo });
  assert.equal(entra.codigo, IPHONE_APP.deniedStatus);
  assert.ok(String(entra.cuerpo).includes(`${IPHONE_APP.deniedPrefix}codigo-incorrecto)`), "the page says why");
  assert.equal(entra.cabeceras?.["set-cookie"], undefined, "no cookie for the app to take");
  assert.notEqual(entra.cabeceras?.location, IPHONE_APP.home, "no way to the home page");
  assert.deepEqual(h.sesiones(), [], "no row in «Aparatos»");
});

test("«Salir» closes the session at the door and ends on the entry page, which the app replaces with its own", async (t) => {
  const h = hogar(t);
  const { cookie } = await h.emparejar();
  // As the app sends it when the Keychain did not take the session, and as the page's form sends it.
  const sale = await h.puerta("POST", IPHONE_APP.signOut, { cuerpo: {}, cabeceras: { ...h.iphone, cookie } });
  assert.equal(sale.codigo, IPHONE_APP.signOutStatus);
  assert.equal(sale.cabeceras.location, IPHONE_APP.entryPath);
  assert.ok(sale.cabeceras["set-cookie"].startsWith(`${IPHONE_APP.cookie}=;`), "the page's store loses the session");
  assert.deepEqual(h.sesiones().map((s) => [s.estado, s.motivo]), [["revocada", "salir"]]);
  const cerrada = await h.sonda(cookie);
  assert.equal(cerrada.codigo, IPHONE_APP.deniedStatus, "the closed session opens nothing");
  const motivo = IPHONE_APP.pairAgain.find((m) => String(cerrada.cuerpo).includes(`${IPHONE_APP.deniedPrefix}${m})`));
  assert.ok(motivo, "for a reason the app ends its pairing on, which it asks when a page goes to the entry page");
});
