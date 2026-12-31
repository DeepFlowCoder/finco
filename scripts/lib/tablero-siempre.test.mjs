// Tests de `lib/tablero-siempre.mjs` (SPEC-tablero§14-J-4, PR 2): lo que el SERVICIO lee de
// tailscale y de su plantilla, PURO. Ni un proceso, ni una red, ni `tailscale`: todo es texto.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  datosDeTailnet, tailnetLogins, estadoDeServe, ipDeTailnet, nodoDeWhois, crearQuienEs, argumentosDeWhois,
  plistDeTablero, fallosEnRegistro, PUERTO_TABLERO, ETIQUETA_LAUNCHD, ENTORNO_DE_PRUEBA,
} from "./tablero-siempre.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PLANTILLA = readFileSync(join(RAIZ, "ops", "com.finanzas-control.tablero.plist.plantilla"), "utf8");
const STATUS = (estado = "Running", dns = "mac-sint.tail0000.ts.net.") => JSON.stringify({
  BackendState: estado, Self: { DNSName: dns, UserID: 7 }, User: { 7: { LoginName: "capitan@ejemplo.invalid" } },
});

test("tailnet: Running + MagicDNS + cuenta ⇒ nombre (sin el punto final) y cuenta", () => {
  assert.deepEqual(datosDeTailnet(STATUS()), { ok: true, nombre: "mac-sint.tail0000.ts.net", cuenta: "capitan@ejemplo.invalid" });
});

test("tailnet FAIL-CLOSED: parado, sin MagicDNS, sin cuenta, JSON roto o vacío ⇒ nada que publicar", () => {
  assert.equal(datosDeTailnet(STATUS("Stopped")).ok, false);
  assert.equal(datosDeTailnet(STATUS("Running", "")).ok, false);
  assert.equal(datosDeTailnet(JSON.stringify({ BackendState: "Running", Self: { DNSName: "a.b.", UserID: 1 }, User: {} })).ok, false);
  assert.equal(datosDeTailnet("{roto").ok, false);
  assert.equal(datosDeTailnet("").ok, false);
});

// «Aparatos» reads who is on the network from the same answer (the plan for two households, part hermanos-por-tailscale): a Tailscale that is
// off still prints a status, and reading its empty peer list as «nobody joined» would tell the administrator an invitation is missing.
const TAILNET = readFileSync(join(RAIZ, "tests", "fixtures", "tailscale", "tailnet-dos-hogares.json"), "utf8");
test("tailnet: the logins are those of the untagged devices, only while Tailscale runs; any other shape is «unknown»", () => {
  assert.deepEqual([...tailnetLogins(TAILNET).logins].sort(),
    ["capitan@ejemplo.invalid", "hermana@ejemplo.invalid", "hermano@ejemplo.invalid", "pareja@ejemplo.invalid", "primo@ejemplo.invalid"]);
  const apagada = { ...JSON.parse(TAILNET), BackendState: "Stopped", Peer: {} };
  assert.deepEqual(tailnetLogins(JSON.stringify(apagada)), { ok: false });
  assert.deepEqual(tailnetLogins(JSON.stringify({ ...JSON.parse(TAILNET), Peer: [] })), { ok: false });
  assert.deepEqual(tailnetLogins("{roto"), { ok: false });
});

// La forma de `serve status --json` (ipn.ServeConfig), con la `Foreground` anidada del recibo 0255.
const SERVE = (p, proxy = `http://127.0.0.1:${p}`, extra = {}) => JSON.stringify({
  TCP: { [p]: { HTTP: true } }, Web: { [`mac-sint.tail0000.ts.net:${p}`]: { Handlers: { "/": { Proxy: proxy } } } }, ...extra,
});

test("serve: publicado hacia 127.0.0.1 ⇒ si/local; sin reglas (vacío o {}) ⇒ no; JSON roto ⇒ ? (no es «no»)", () => {
  assert.deepEqual(estadoDeServe(SERVE(8095), 8095), { publicado: "si", local: true, funnel: "no" });
  assert.deepEqual(estadoDeServe("", 8095), { publicado: "no", local: null, funnel: "no" });
  assert.deepEqual(estadoDeServe("{}", 8095), { publicado: "no", local: null, funnel: "no" });
  assert.deepEqual(estadoDeServe(SERVE(8097), 8095), { publicado: "no", local: null, funnel: "no" });
  assert.deepEqual(estadoDeServe("{roto", 8095), { publicado: "?", local: null, funnel: "?" });
});

test("serve: una regla del puerto hacia OTRO destino ⇒ local=false (estado alarma)", () => {
  assert.equal(estadoDeServe(SERVE(8095, "http://0.0.0.0:8095"), 8095).local, false);
  assert.equal(estadoDeServe(SERVE(8095, "http://127.0.0.1:9999"), 8095).local, false);
  assert.equal(estadoDeServe(JSON.stringify({ TCP: { 8095: { TCPForward: "10.0.0.5:22" } } }), 8095).local, false);
});

test("serve: CUALQUIER entrada con Funnel ⇒ funnel=si, aunque sea de otro puerto o esté anidada", () => {
  assert.equal(estadoDeServe(SERVE(8095, undefined, { AllowFunnel: { "mac-sint.tail0000.ts.net:443": true } }), 8095).funnel, "si");
  assert.equal(estadoDeServe(JSON.stringify({ AllowFunnel: { "x:8443": true } }), 8095).funnel, "si");
  assert.equal(estadoDeServe(JSON.stringify({ Foreground: { s1: { AllowFunnel: { "x:443": true } } } }), 8095).funnel, "si");
  assert.equal(estadoDeServe(JSON.stringify({ AllowFunnel: { "x:443": false } }), 8095).funnel, "no");
});

test("serve: una regla COLGANTE dentro de `Foreground` también cuenta como publicada (recibo 0255)", () => {
  assert.equal(estadoDeServe(JSON.stringify({ Foreground: { s1: JSON.parse(SERVE(8095)) } }), 8095).publicado, "si");
});

test("IP de la tailnet: v4 y v6 válidas pasan; una bandera, una lista o basura NO", () => {
  assert.equal(ipDeTailnet(" 100.64.0.2 "), "100.64.0.2");
  assert.equal(ipDeTailnet("fd7a:115c:a1e0::2"), "fd7a:115c:a1e0::2");
  for (const malo of ["-h", "--json", "100.64.0.2, 100.64.0.3", "100.64.0.256", "", null, undefined, "abc", "1.2.3"]) {
    assert.equal(ipDeTailnet(malo), null, String(malo));
  }
});

test("whois: el identificador ESTABLE y un nombre; sin identificador no hay nodo", () => {
  const w = JSON.stringify({ Node: { ID: 7, StableID: "nSint1", Name: "tel.tail0000.ts.net.", ComputedName: "tel" }, UserProfile: {} });
  assert.deepEqual(nodoDeWhois(w), { id: "nSint1", nombre: "tel" });
  assert.deepEqual(nodoDeWhois(JSON.stringify({ Node: { ID: 9, Name: "otro.tail0000.ts.net." } })), { id: "9", nombre: "otro" });
  assert.equal(nodoDeWhois(JSON.stringify({ Node: { Name: "x" } })), null);
  assert.equal(nodoDeWhois("{roto"), null);
  assert.equal(nodoDeWhois(JSON.stringify({ UserProfile: {} })), null);
});

test("quienEs: la ÚNICA invocación es `whois --json <ip>` con la IP validada; un fallo es null", () => {
  const llamadas = [];
  const quienEs = crearQuienEs((argv) => { llamadas.push(argv); return JSON.stringify({ Node: { StableID: "nX", ComputedName: "tel" } }); });
  assert.deepEqual(quienEs("100.64.0.2"), { id: "nX", nombre: "tel" });
  assert.deepEqual(llamadas, [["whois", "--json", "100.64.0.2"]]);
  assert.deepEqual(argumentosDeWhois("100.64.0.2"), ["whois", "--json", "100.64.0.2"]);
  // una IP inválida ni siquiera llega al ejecutor
  assert.equal(quienEs("--help"), null);
  assert.equal(llamadas.length, 1, "una «IP» que es una bandera no se le pasa a tailscale");
  assert.equal(crearQuienEs(() => { throw new Error("tailscale caído"); })("100.64.0.2"), null);
  assert.equal(crearQuienEs(() => "no es json")("100.64.0.2"), null);
});

test("plist: la plantilla trackeada se llena con la ruta de ESTE checkout, RunAtLoad + KeepAlive, y el envoltorio", () => {
  const x = plistDeTablero({ plantilla: PLANTILLA, raiz: "/Users/sint/fc", path: "/opt/sint/bin:/usr/bin", registro: "/Users/sint/fc/_audit/tablero.log" });
  assert.match(x, new RegExp(`<string>${ETIQUETA_LAUNCHD}</string>`));
  assert.match(x, /<string>\/bin\/bash<\/string>\s*<string>\/Users\/sint\/fc\/scripts\/tablero-siempre\.sh<\/string>/);
  assert.match(x, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(x, /<key>KeepAlive<\/key>\s*<true\/>/);
  assert.match(x, /<key>PATH<\/key><string>\/opt\/sint\/bin:\/usr\/bin<\/string>/);
  assert.match(x, /<key>StandardOutPath<\/key>\s*<string>\/Users\/sint\/fc\/_audit\/tablero\.log<\/string>/);
  assert.doesNotMatch(x, /@@[A-Z]+@@/, "quedó un marcador sin llenar");
  // Lo que el plist NO lleva: ni Funnel, ni un puerto público, ni una variable de prueba sin pedirla.
  assert.doesNotMatch(x, /funnel|0\.0\.0\.0|FC_DB/i);
});

test("plist: escapa XML, lleva SÓLO las variables de prueba de la lista cerrada, y niega rutas relativas", () => {
  const x = plistDeTablero({ plantilla: PLANTILLA, raiz: "/tmp/a&b", path: "/usr/bin", registro: "/tmp/a&b/l.log", entorno: { FC_DB: "/tmp/x.sqlite", PUERTO_TABLERO: "" } });
  assert.match(x, /\/tmp\/a&amp;b\/scripts/);
  assert.match(x, /<key>FC_DB<\/key><string>\/tmp\/x\.sqlite<\/string>/);
  assert.doesNotMatch(x, /PUERTO_TABLERO/, "una variable vacía no entra");
  assert.throws(() => plistDeTablero({ plantilla: PLANTILLA, raiz: "/tmp", path: "/usr/bin", registro: "/tmp/l", entorno: { NODE_OPTIONS: "--x" } }), /no admitida/);
  assert.throws(() => plistDeTablero({ plantilla: PLANTILLA, raiz: "fc", path: "/usr/bin", registro: "/tmp/l" }), /absoluta/);
  assert.throws(() => plistDeTablero({ plantilla: "<plist/>", raiz: "/fc", path: "/usr/bin", registro: "/tmp/l" }), /marcador|@@/);
  assert.deepEqual([...ENTORNO_DE_PRUEBA], ["FC_DB", "FC_RAIZ", "FC_TABLERO_DIR", "FC_TABLERO_LOG", "PUERTO_TABLERO"]);
});

test("registro: cuenta los intentos fallidos por clase, y nada más", () => {
  const t = [
    "2026-10-07T10:00:00Z  ✗ POST /codigo → 403 [codigo-incorrecto]",
    "2026-10-07T10:00:01Z  ✗ POST /codigo → 403 [ventana-cerrada]",
    "2026-10-07T10:00:02Z  ✗ GET / → 403 [identidad-ajena]",
    "2026-10-07T10:00:03Z  ✗ GET / → 403 [dispositivo-distinto]",
    "2026-10-07T10:00:04Z  · GET / → 200",
    "2026-10-07T10:00:05Z  ✗ GET / → 403 [sin-sesion]",
  ].join("\n");
  assert.deepEqual(fallosEnRegistro(t), { codigo: 2, forastero: 1, dispositivo: 1 });
  assert.deepEqual(fallosEnRegistro(""), { codigo: 0, forastero: 0, dispositivo: 0 });
});

test("el puerto reservado es el 8095 (§14-J-4)", () => {
  assert.equal(PUERTO_TABLERO, 8095);
});
