// Intent: hardening of the response headers and of body handling: every response forbids embedding, and the
// phone door's CSV routes judge Host and identity before reading a body.
// Each test drives a real listening server and reads real HTTP responses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";
import { entornoConLaunchctlDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";
import { iniciarHogar } from "./hogar-receptor.mjs";
import { CSP_APP_LOCAL, RUTAS } from "./app-local/contrato.mjs";
import { hardenServer, HEADERS_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from "./server-hardening.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RECEPTOR = join(RAIZ, "scripts", "onboarding-formulario.mjs");
const MiB = 1024 * 1024;

function pedir(puerto, { metodo = "GET", ruta = "/", cabeceras = {}, cuerpo = null } = {}) {
  return new Promise((ok, mal) => {
    const r = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const t = []; res.on("data", (x) => t.push(x)); res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto: Buffer.concat(t).toString("utf8") }));
    });
    r.on("error", mal); if (cuerpo !== null) r.write(cuerpo); r.end();
  });
}

/** Raw bytes in, the first response line and headers out: for requests the HTTP client would refuse to send. */
function crudo(puerto, bytes) {
  return new Promise((ok) => {
    const s = connect(puerto, "127.0.0.1"); let t = "";
    s.on("data", (d) => { t += d; }); s.on("close", () => ok(t)); s.on("error", () => ok(t));
    s.write(bytes);
  });
}

function sinMarco(r, que) {
  assert.equal(r.cabeceras["x-frame-options"], "DENY", `${que}: X-Frame-Options`);
  assert.match(r.cabeceras["content-security-policy"], /(^|; )frame-ancestors 'none'(;|$)/, `${que}: CSP frame-ancestors`);
}
const sinMarcoCrudo = (texto, que) => {
  assert.match(texto, /^x-frame-options: DENY$/mi, `${que}: X-Frame-Options`);
  assert.match(texto, /^content-security-policy: .*frame-ancestors 'none'/mi, `${que}: CSP frame-ancestors`);
};

test("the app CSP forbids framing, beside everything it already forbade", () => {
  assert.match(CSP_APP_LOCAL, /(^|; )frame-ancestors 'none'(;|$)/);
  for (const d of ["default-src 'none'", "form-action 'self'", "base-uri 'none'", "img-src 'self'", "script-src 'self'"]) assert.ok(CSP_APP_LOCAL.includes(d), d);
});

test("--app: every kind of response forbids framing (200, 204, 303, 403, 404 and Node's own 400)", async (t) => {
  const tmp = mkdtempSync(join(tmpdir(), "fc-marcos-app-"));
  const entrada = join(tmp, "e", "entrada");
  mkdirSync(join(tmp, "e"), { mode: 0o700 }); mkdirSync(join(tmp, "data"), { recursive: true });
  guardarPersonas(join(tmp, "data", "hogar"), [{ login: "capitan@sintetico.example", persona: "titular", nombre: "Capitán Sintético", rol: "capitan" }]);
  const puerto = await puertoDeDescarte();
  const env = { ...process.env, FC_REGISTRO_ESCRITURA: join(tmp, "inv.log"), ...entornoConLaunchctlDeUtileria(tmp) };
  const db = join(tmp, "data", "ledger.sqlite"), store = join(tmp, "data", "sesiones.jsonl");
  const sembrado = spawnSync(process.execPath, [join(RAIZ, "scripts", "onboarding-mantenimiento.mjs"), "set-tarjeta", "--etiqueta", "tarjeta-sint", "--institucion", "bbva", "--saldo", "-", "--db", db, "--store", store], { input: "100\n", encoding: "utf8", env });
  assert.equal(sembrado.status, 0, sembrado.stderr);
  const hijo = spawn(process.execPath, [RECEPTOR, "--app", "--entrada", entrada, "--db", join(tmp, "data", "ledger.sqlite"), "--store", join(tmp, "data", "sesiones.jsonl"),
    "--raiz", tmp, "--local", join(tmp, "local.json"), "--reclasificaciones", join(tmp, "recl.json"), "--sesion", join(tmp, "ses.json"), "--estados", join(tmp, "estados"), "--puerto", String(puerto)],
  { stdio: ["ignore", "pipe", "pipe"], env });
  t.after(() => { hijo.kill("SIGKILL"); rmSync(tmp, { recursive: true, force: true }); });
  let salida = ""; hijo.stdout.on("data", (x) => { salida += x; }); hijo.stderr.on("data", (x) => { salida += x; });
  for (let i = 0; i < 150 && !/ENCENDIDO/.test(salida); i++) await new Promise((r) => setTimeout(r, 100));
  assert.match(salida, /ENCENDIDO/, salida);
  for (let i = 0; i < 50 && !existsSync(entrada); i++) await new Promise((r) => setTimeout(r, 100));
  const token = readFileSync(entrada, "utf8").trim();

  const mala = await pedir(puerto, { ruta: "/tablero", cabeceras: { host: "otro.invalid" } });
  assert.equal(mala.codigo, 403); sinMarco(mala, "403 wrong Host");
  const sinSesion = await pedir(puerto, { ruta: "/tablero" });
  assert.equal(sinSesion.codigo, 403); sinMarco(sinSesion, "403 no session");
  const entrar = await pedir(puerto, { ruta: `${RUTAS.entrar ?? "/entrar"}?t=${token}` });
  assert.equal(entrar.codigo, 303); sinMarco(entrar, "303 entry");
  const cookie = String(entrar.cabeceras["set-cookie"]).split(";")[0];
  const favicon = await pedir(puerto, { ruta: "/favicon.ico", cabeceras: { cookie } });
  assert.equal(favicon.codigo, 204); sinMarco(favicon, "204 favicon");
  const nada = await pedir(puerto, { ruta: "/no-existe-esta-ruta", cabeceras: { cookie } });
  assert.equal(nada.codigo, 404); sinMarco(nada, "404");
  const pantalla = await pedir(puerto, { ruta: RUTAS.tablero, cabeceras: { cookie } });
  assert.ok([200, 303].includes(pantalla.codigo), String(pantalla.codigo)); sinMarco(pantalla, `${pantalla.codigo} page`);
  const registro = await pedir(puerto, { ruta: RUTAS.portada, cabeceras: { cookie } });
  sinMarco(registro, `${registro.codigo} portada`);
  const malformada = await crudo(puerto, "GET / HTTP/1.1\r\nHost: x\r\nBad Header Line\r\n\r\n");
  assert.match(malformada, /^HTTP\/1\.1 400 /); sinMarcoCrudo(malformada, "400 malformed");
});

// --hogar needs an approved version; the real check asks git, so the test puts a git that answers it first in PATH
// (what hogar.test.mjs does), with an invented household that never leaves a temp folder.
test("--hogar: Host, identity and role are judged before a CSV body is read, and every response forbids framing", async (t) => {
  const libre = await new Promise((ok) => { const s = createServer(); s.on("error", () => ok(false)); s.listen(8094, "127.0.0.1", () => s.close(() => ok(true))); });
  if (!libre) return t.skip("port 8094 is taken on this machine");
  const tmp = mkdtempSync(join(tmpdir(), "fc-marcos-hogar-"));
  const commit = "a".repeat(40);
  mkdirSync(join(tmp, "bin")); mkdirSync(join(tmp, "data"), { mode: 0o700 });
  writeFileSync(join(tmp, "bin", "git"), `#!/bin/sh\ncase "$*" in\n  *cat-file*) echo tag;;\n  *rev-parse*) echo ${commit};;\n  *status*) ;;\nesac\n`);
  chmodSync(join(tmp, "bin", "git"), 0o755);
  writeFileSync(join(tmp, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v9.9", commit } }), { mode: 0o600 });
  guardarPersonas(join(tmp, "data", "hogar"), [{ login: "capitan@sintetico.example", persona: "titular", nombre: "Capitán Sintético", rol: "capitan" }]);
  const pathAntes = process.env.PATH;
  process.env.PATH = `${join(tmp, "bin")}:${pathAntes}`;
  let servidor;
  const log = console.log; console.log = () => {};
  iniciarHogar({ args: { hogar: true, "tailnet-host": "maquina-sint.tail0000.ts.net", raiz: tmp }, crearServidor: (h) => (servidor = createServer(h)) }).catch(() => {});
  t.after(() => { console.log = log; process.env.PATH = pathAntes; servidor?.closeAllConnections(); servidor?.close(); rmSync(tmp, { recursive: true, force: true }); });
  for (let i = 0; i < 50 && !servidor?.listening; i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(servidor?.listening, "the door must listen");
  const nombre = "maquina-sint.tail0000.ts.net:8094";

  // A held body: the headers and all but the last byte arrive, then the sender waits. A verdict that comes
  // before the last byte proves the body was not what the judgment waited for.
  const retenido = (cabeceras, ruta) => new Promise((ok) => {
    const s = connect(8094, "127.0.0.1"); let t = "";
    s.on("data", (d) => { t += d; setTimeout(() => { s.destroy(); ok(t); }, 100); }); s.on("error", () => {});
    s.write(`POST ${ruta} HTTP/1.1\r\n${Object.entries(cabeceras).map(([k, v]) => `${k}: ${v}`).join("\r\n")}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: ${3 * MiB}\r\n\r\n`);
    s.write(Buffer.alloc(3 * MiB - 1, 0x61));
    setTimeout(() => { s.destroy(); ok(t); }, 1500); // a verdict answers sooner; this only ends a run that gets none
  });
  for (const ruta of [RUTAS.actividadCsvSimular, RUTAS.actividadCsvGuardar, RUTAS.actividadSimular, RUTAS.actividadGuardar]) {
    const hostMalo = await retenido({ Host: "otro.invalid" }, ruta);
    assert.match(hostMalo, /^HTTP\/1\.1 403 /, `${ruta}: wrong Host answers before the last byte`);
    const sinIdentidad = await retenido({ Host: nombre, Origin: `http://${nombre}` }, ruta);
    assert.match(sinIdentidad, /^HTTP\/1\.1 403 /, `${ruta}: no identity answers before the last byte`);
    sinMarcoCrudo(hostMalo, `${ruta} wrong Host`); sinMarcoCrudo(sinIdentidad, `${ruta} no identity`);
  }
  const r404 = await pedir(8094, { ruta: "/no-existe", cabeceras: { host: nombre, "tailscale-user-login": "capitan@sintetico.example" } });
  sinMarco(r404, `${r404.codigo} unknown route`);
  const malformada = await crudo(8094, "GET / HTTP/1.1\r\nHost: x\r\nBad Header Line\r\n\r\n");
  assert.match(malformada, /^HTTP\/1\.1 400 /); sinMarcoCrudo(malformada, "400 malformed");
});

test("a connection that never finishes its headers or body is closed with 408 by the time limits", async (t) => {
  assert.ok(HEADERS_TIMEOUT_MS <= 10_000 && REQUEST_TIMEOUT_MS <= 120_000);
  const servidor = hardenServer(createServer((req, res) => { req.resume(); req.on("end", () => res.end("ok")); }), { headersMs: 300, requestMs: 600, checkEveryMs: 50 });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const { port } = servidor.address();
  const lentoDeCabeceras = await new Promise((ok) => { const s = connect(port, "127.0.0.1"); let x = ""; s.on("data", (d) => { x += d; }); s.on("close", () => ok(x)); s.write("GET / HTTP/1.1\r\nHost: x\r\n"); });
  assert.match(lentoDeCabeceras, /^HTTP\/1\.1 408 /); sinMarcoCrudo(lentoDeCabeceras, "408 slow headers");
  const lentoDeCuerpo = await new Promise((ok) => { const s = connect(port, "127.0.0.1"); let x = ""; s.on("data", (d) => { x += d; }); s.on("close", () => ok(x)); s.write("POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\nabc"); });
  assert.match(lentoDeCuerpo, /^HTTP\/1\.1 408 /); sinMarcoCrudo(lentoDeCuerpo, "408 slow body");
});
