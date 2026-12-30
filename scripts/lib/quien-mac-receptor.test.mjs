// tanda: rapida
// «¿Quién eres?» EN VIVO (recibo 0396): el receptor `--app` de verdad, sobre un libro SINTÉTICO, una
// `--raiz` de descarte con la lista de P1 sintética y un registro de escrituras temporal. Ningún dato
// real: la lista se escribe con `guardarPersonas` en el temporal, jamás en `data/`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { realpathSync, readFileSync, mkdtempSync, rmSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { request } from "node:http";
import { guardarPersonas } from "./hogar-disco.mjs";
import { entornoConLaunchctlDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";
import { RUTAS } from "./app-local/contrato.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RECEPTOR = join(RAIZ, "scripts", "onboarding-formulario.mjs");
const PERSONAS = [
  { login: "capitan@sintetico.example", persona: "titular", nombre: "Capitán Sintético", rol: "capitan" },
  { login: "pareja@sintetico.example", persona: "pareja", nombre: "Pareja Sintética", rol: "escritura" },
];

function pedir(puerto, { metodo = "GET", ruta = "/", cabeceras = {}, cuerpo = null } = {}) {
  return new Promise((ok, mal) => {
    const r = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto: Buffer.concat(trozos).toString("utf8") }));
    });
    r.on("error", mal);
    if (cuerpo !== null) r.write(cuerpo);
    r.end();
  });
}

async function encender(args, env) {
  const puerto = await puertoDeDescarte();
  const hijo = spawn(process.execPath, [RECEPTOR, ...args, "--puerto", String(puerto)], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let salida = "";
  hijo.stdout.on("data", (t) => { salida += t; });
  hijo.stderr.on("data", (t) => { salida += t; });
  const arranco = await new Promise((ok) => {
    const fin = setTimeout(() => ok(false), 15000);
    hijo.stdout.on("data", () => { if (/ENCENDIDO/.test(salida)) { clearTimeout(fin); ok(true); } });
    hijo.on("exit", () => { clearTimeout(fin); ok(false); });
  });
  if (arranco) return { hijo, puerto, salida: () => salida };
  hijo.kill("SIGKILL");
  throw new Error(`el receptor no encendió en el puerto ${puerto}: ${salida}`);
}

const desesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const ocultos = (html, action) => {
  const m = [...html.matchAll(/<form method="post" action="([^"]+)">([\s\S]*?)<\/form>/g)].find(([, a]) => a === action);
  assert.ok(m, `falta el formulario ${action}`);
  return Object.fromEntries([...m[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map(([, k, v]) => [k, desesc(v)]));
};

test("QV · LIVE: the Mac asks who you are; the chosen partner signs `pareja:mac`, gets 403 on the irreversible, is named on screen, and hides and shows the amounts", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "quien-mac-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const db = join(tmp, "data", "ledger.sqlite"), store = join(tmp, "data", "sesiones.jsonl"), entrada = join(tmp, "e", "entrada");
  const registro = join(tmp, "invocaciones.log");
  mkdirSync(join(tmp, "data"), { recursive: true });
  // Tu registro reads launchd for «Lo que corre solo»: the receiver gets a stand-in launchctl, never this Mac's.
  const env = { FC_REGISTRO_ESCRITURA: registro, ...entornoConLaunchctlDeUtileria(tmp) };
  const s = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-prestamo", "--etiqueta", "presta-sint", "--monto", "77777.77", "--db", db, "--store", store], { encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(s.status, 0, s.stderr);
  const tarjeta = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "Azul sint", "--institucion", "bbva", "--saldo", "-", "--db", db, "--store", store], { encoding: "utf8", input: "100\n", env: { ...process.env, ...env } });
  assert.equal(tarjeta.status, 0, tarjeta.stderr);
  guardarPersonas(join(tmp, "data", "hogar"), PERSONAS);
  mkdirSync(dirname(entrada), { mode: 0o700 });
  const h = await encender(["--app", "--entrada", entrada, "--bitacora", join(tmp, "advisor"), "--db", db, "--store", store, "--raiz", tmp, "--local", join(tmp, "local.json"),
    "--reclasificaciones", join(tmp, "recl.json"), "--sesion", join(tmp, "ses.json"), "--estados", join(tmp, "estados")], env);
  t.after(() => h.hijo.kill("SIGKILL"));
  for (let i = 0; i < 50 && !existsSync(entrada); i++) await new Promise((ok) => setTimeout(ok, 100));
  const e = await pedir(h.puerto, { ruta: `/entrar?t=${readFileSync(entrada, "utf8").trim()}` });
  const cookie = String(e.cabeceras["set-cookie"] ?? "").split(";")[0];
  const propio = { cookie, origin: `http://127.0.0.1:${h.puerto}`, "content-type": "application/x-www-form-urlencoded" };
  const post = (ruta, cuerpo) => pedir(h.puerto, { metodo: "POST", ruta, cabeceras: propio, cuerpo: new URLSearchParams(cuerpo).toString() });

  // Sin persona: el tablero lleva a «¿Quién eres?» y un POST se niega sin tocar nada.
  const sinPersona = await pedir(h.puerto, { ruta: RUTAS.tablero, cabeceras: { cookie } });
  assert.equal(sinPersona.codigo, 303);
  assert.equal(sinPersona.cabeceras.location, `/quien?ruta=${encodeURIComponent(RUTAS.tablero)}`);
  assert.equal((await post(RUTAS.semanaSimular, { respuesta: "despues", porque: "sint" })).codigo, 403);
  const quien = await pedir(h.puerto, { ruta: sinPersona.cabeceras.location, cabeceras: { cookie } });
  assert.equal(quien.codigo, 200);
  assert.match(quien.texto, /Capitán Sintético[\s\S]*Pareja Sintética/);
  assert.doesNotMatch(quien.texto, /sintetico\.example/, "la elección no muestra logins");
  assert.equal((await post("/quien", { persona: "otra" })).codigo, 403);

  // Elige a la pareja: la cara la nombra y no ofrece apagar ni lo de la Mac.
  const elegir = await post("/quien", { persona: "pareja", ruta: RUTAS.tablero });
  assert.equal(elegir.codigo, 303);
  assert.equal(elegir.cabeceras.location, RUTAS.tablero);
  const portada = await pedir(h.puerto, { ruta: RUTAS.portada, cabeceras: { cookie } });
  assert.equal(portada.codigo, 200);
  assert.match(portada.texto, /Estás como: <b>Pareja Sintética<\/b>/);
  assert.match(portada.texto, /href="\/quien">Cambiar/);
  assert.doesNotMatch(portada.texto, new RegExp(`action="${RUTAS.apagar}"`));

  // FC-Entry 106: the partner at the Mac gets the eye, hides the amounts, reads the notice with its way back, and shows them
  // again.
  const tablero = await pedir(h.puerto, { ruta: RUTAS.tablero, cabeceras: { cookie } });
  assert.match(tablero.texto, new RegExp(`<form class="montos" method="post" action="${RUTAS.montos}"><input type="hidden" name="ocultar" value="1">`), "the partner's bar offers the eye");
  const ocultar = await post(RUTAS.montos, { ocultar: "1", volver: RUTAS.registro });
  assert.equal(ocultar.codigo, 303, ocultar.texto.slice(0, 400));
  assert.equal(ocultar.cabeceras.location, RUTAS.registro);
  const aviso = await pedir(h.puerto, { ruta: RUTAS.registro, cabeceras: { cookie } });
  assert.match(aviso.texto, /<h1>Los montos están ocultos<\/h1>/);
  assert.match(aviso.texto, /<section[^>]*data-montos-ocultos>[^]*?<input type="hidden" name="ocultar" value="0">[^]*?>Mostrar montos<\/button>/, "the notice keeps «Mostrar montos» for the partner");
  assert.equal((await post(RUTAS.montos, { ocultar: "0", volver: RUTAS.registro })).codigo, 303);
  assert.doesNotMatch((await pedir(h.puerto, { ruta: RUTAS.registro, cabeceras: { cookie } })).texto, /data-montos-ocultos/, "shown again");
  assert.doesNotMatch(portada.texto, /href="\/cfo"/);
  assert.equal((await pedir(h.puerto, { ruta: RUTAS.cfo, cabeceras: { cookie } })).codigo, 403);
  assert.equal((await post(RUTAS.cfoModel, { model: 'sonnet' })).codigo, 403);

  // PP5: el paso Estados queda como aviso; forjar cualquiera de sus POST sigue dando 403.
  const puesta = await pedir(h.puerto, { ruta: RUTAS.registro, cabeceras: { cookie } });
  assert.equal(puesta.codigo, 200);
  assert.doesNotMatch(puesta.texto, /href="\/estados(?:[?"])/);
  assert.doesNotMatch(puesta.texto, /type="file"/);
  // FIC-99: «Tus estados de cuenta» es lectura (su lista de la bandeja); la pareja la abre sin el selector ni la cuenta.
  const lista = await pedir(h.puerto, { ruta: `${RUTAS.estados}?cuenta=${"a".repeat(64)}&de=todo`, cabeceras: { cookie } });
  assert.equal(lista.codigo, 200);
  assert.doesNotMatch(lista.texto, /type="file"/);
  const recibir = await pedir(h.puerto, { metodo: "POST", ruta: `${RUTAS.estadosRecibirGuardar}?cuenta=${"a".repeat(64)}&de=todo`,
    cabeceras: { ...propio, "content-type": "multipart/form-data; boundary=pp5" },
    cuerpo: '--pp5\r\nContent-Disposition: form-data; name="pdf"; filename="sint.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n%%EOF\r\n--pp5--\r\n' });
  assert.equal(recibir.codigo, 403);
  for (const ruta of [RUTAS.estadosSimular, RUTAS.estadosGuardar, RUTAS.estadosOcrSimular, RUTAS.estadosOcrGuardar]) {
    assert.equal((await post(`${ruta}?cuenta=${"a".repeat(64)}&de=todo`, { lote: "a".repeat(64), token: "b".repeat(64) })).codigo, 403);
  }

  // Lo irreversible elegido como la pareja: 403 ANTES del acto, sin tocar el libro ni el registro.
  const antes = existsSync(registro) ? readFileSync(registro, "utf8") : "";
  const quitar = await post(RUTAS.registroBajaGuardar, { accion: "quitar", entidad: "prestamo", etiqueta: "presta-sint", token: "0".repeat(64) });
  assert.equal(quitar.codigo, 403);
  assert.match(quitar.texto, /rol-sin-permiso/);
  assert.doesNotMatch(quitar.texto, /77777/);
  assert.equal((await post(RUTAS.apagar, {})).codigo, 403, "la pareja no apaga la app");
  // «Lo que corre solo» is solo-mac: the partner is refused by role before the act, and the stand-in launchd's home gets no plist.
  for (const ruta of [RUTAS.agentesEncender, RUTAS.agentesApagar]) {
    const denied = await post(ruta, { agente: "cfo", confirmar: "1", visto: "0".repeat(16) });
    assert.equal(denied.codigo, 403, ruta);
    assert.match(denied.texto, /rol-sin-permiso/);
  }
  assert.equal(existsSync(join(env.HOME, "Library", "LaunchAgents")) ? readdirSync(join(env.HOME, "Library", "LaunchAgents")).length : 0, 0);
  assert.doesNotMatch((await pedir(h.puerto, { ruta: RUTAS.registro, cabeceras: { cookie } })).texto, /Lo que corre solo/, "the partner's page draws no switch");
  assert.equal(existsSync(registro) ? readFileSync(registro, "utf8") : "", antes);

  // Un acto cotidiano suyo: se guarda a SU nombre, aunque el formulario diga otra cosa, y el registro dice pareja:mac.
  const cuerpoSemana = { respuesta: "despues", porque: "Revisión sintética", quien: "titular" };
  const sim = await post(RUTAS.semanaSimular, cuerpoSemana);
  assert.equal(sim.codigo, 200, sim.texto.slice(0, 400));
  const guardado = await post(RUTAS.semanaGuardar, { ...cuerpoSemana, ...ocultos(sim.texto, RUTAS.semanaGuardar) });
  assert.equal(guardado.codigo, 200, guardado.texto.slice(0, 400));
  const filas = readFileSync(registro, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.via === "app-local");
  assert.ok(filas.length > 0, "el guardado deja su fila de A1");
  assert.ok(filas.every((r) => r.quien === "pareja" && r.dispositivo === "mac"), JSON.stringify(filas.map((r) => [r.quien, r.dispositivo])));

  // El historial dice quién hizo qué; cambiar a capitán es visible y vuelve todo.
  const historial = await pedir(h.puerto, { ruta: RUTAS.historial, cabeceras: { cookie } });
  assert.match(historial.texto, /Tu pareja/);
  assert.equal((await post("/quien", { persona: "titular" })).codigo, 303);
  const deCapitan = await pedir(h.puerto, { ruta: RUTAS.portada, cabeceras: { cookie } });
  assert.match(deCapitan.texto, /Estás como: <b>Capitán Sintético<\/b>/);
  assert.match(deCapitan.texto, new RegExp(`action="${RUTAS.apagar}"`));
  assert.doesNotMatch(h.salida(), /Pareja Sintética|Capitán Sintético|sintetico\.example/, "la terminal no nombra a nadie");
});

test("«Tu registro» of a receiver opened on one installation acts on that installation even when FINCO_CARPETA names another", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "agentes-raiz-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const propia = join(tmp, "propia"), otra = join(tmp, "otra");
  const db = join(propia, "data", "ledger.sqlite"), store = join(propia, "data", "sesiones.jsonl"), entrada = join(tmp, "e", "entrada");
  for (const d of [join(propia, "data"), join(propia, "scripts"), otra]) mkdirSync(d, { recursive: true });
  const env = { FC_REGISTRO_ESCRITURA: join(tmp, "invocaciones.log"), FINCO_CARPETA: otra, ...entornoConLaunchctlDeUtileria(tmp) };
  const s = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-prestamo", "--etiqueta", "presta-sint", "--monto", "77777.77", "--db", db, "--store", store], { encoding: "utf8", env: { ...process.env, ...env } });
  assert.equal(s.status, 0, s.stderr);
  mkdirSync(dirname(entrada), { mode: 0o700 });
  const h = await encender(["--app", "--entrada", entrada, "--bitacora", join(tmp, "advisor"), "--db", db, "--store", store, "--raiz", propia, "--local", join(propia, "local.json"),
    "--reclasificaciones", join(propia, "recl.json"), "--sesion", join(propia, "ses.json"), "--estados", join(propia, "estados")], env);
  t.after(() => h.hijo.kill("SIGKILL"));
  for (let i = 0; i < 50 && !existsSync(entrada); i++) await new Promise((ok) => setTimeout(ok, 100));
  const e = await pedir(h.puerto, { ruta: `/entrar?t=${readFileSync(entrada, "utf8").trim()}` });
  const cookie = String(e.cabeceras["set-cookie"] ?? "").split(";")[0];
  const propio = { cookie, origin: `http://127.0.0.1:${h.puerto}`, "content-type": "application/x-www-form-urlencoded" };
  const r = await pedir(h.puerto, { metodo: "POST", ruta: RUTAS.agentesEncender, cabeceras: propio, cuerpo: new URLSearchParams({ agente: "cfo" }).toString() });
  assert.equal(r.codigo, 200);
  const destino = /Correrá desde <code>([^<]+)<\/code>/.exec(r.texto)?.[1];
  assert.equal(destino && realpathSync(destino), realpathSync(propia), "the switch would run the agent from the installation that opened the receiver");
});
