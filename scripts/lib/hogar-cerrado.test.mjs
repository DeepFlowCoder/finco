// A closed household answers «cerrado». Intent: FINC-71, part cerrado-responde (the captain's ask: when the household
// is closed, everything that runs on its own says «cerrado», writes nothing and keeps no key). Every household here is
// invented, under a temporary root; the real code tree is only copied, never pointed at a real household.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { createServer as servidorTcp } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES, esFalloCerrado, exigirFueraDeHogarCerrado, hogarCerrado, raizHogar, rutaHogar } from "./hogar-unidad.mjs";
import { anotarPendiente, leerPendientes, retirarPendiente, salirSiCerrado, servirCerrado } from "./hogar-cerrado.mjs";
import { crearCarpetaPrivada, escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { guardarPersonas } from "./hogar-disco.mjs";
import { entornoConLaunchctlDeUtileria } from "../../tests/herramientas/launchctl-de-utileria.mjs";

const CODIGO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const ID = "11111111-2222-4333-8444-555555555555";

/** An installation whose pointer names `ID`; `estado` is what sits at the household folder: "montaje" (empty), "ausente" or "abierto". */
function instalacion(base, estado) {
  const raiz = mkdtempSync(join(base, "inst-"));
  mkdirSync(join(raiz, "data"), { recursive: true });
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  const dir = join(raiz, DIR_GENERACIONES, ID);
  if (estado === "montaje") mkdirSync(dir, { recursive: true });
  if (estado === "abierto") for (const c of ["data", "config", "output"]) mkdirSync(join(dir, c), { recursive: true });
  return { raiz, dir };
}
const arbol = (ruta) => readdirSync(ruta, { recursive: true }).sort();

let base;
before(() => { base = mkdtempSync(join(tmpdir(), "hogar-cerrado-")); });
after(() => rmSync(base, { recursive: true, force: true }));

test("an empty mount point is refused as hogar-cerrado and nothing is created; a missing folder stays hogar-incompleto", () => {
  const { raiz, dir } = instalacion(base, "montaje");
  const antes = arbol(raiz);
  assert.throws(() => raizHogar(raiz), (e) => e.codigo === "hogar-cerrado" && esFalloCerrado(e));
  assert.throws(() => rutaHogar("data/base_datos/ledger.sqlite", raiz), (e) => e.codigo === "hogar-cerrado");
  assert.deepEqual(arbol(raiz), antes, "reading must create nothing");
  assert.deepEqual(readdirSync(dir), []);
  assert.equal(hogarCerrado(raiz), true);

  const sinCarpeta = instalacion(base, "ausente");
  assert.throws(() => raizHogar(sinCarpeta.raiz), (e) => e.codigo === "hogar-incompleto");
  assert.equal(hogarCerrado(sinCarpeta.raiz), true, "a pointer to a folder that is missing is also a closed household");
});

test("a household that is open, partial or never closed is not closed: nothing changes for it", () => {
  const abierto = instalacion(base, "abierto");
  assert.equal(raizHogar(abierto.raiz), abierto.dir);
  assert.equal(hogarCerrado(abierto.raiz), false);

  const parcial = instalacion(base, "abierto");
  rmSync(join(parcial.dir, "output"), { recursive: true });
  assert.throws(() => raizHogar(parcial.raiz), (e) => e.codigo === "hogar-incompleto");
  assert.equal(hogarCerrado(parcial.raiz), false, "a damaged household is not a closed one");

  const antiguo = mkdtempSync(join(base, "antiguo-"));
  assert.equal(hogarCerrado(antiguo), false, "an install with no pointer is never closed");
  assert.equal(raizHogar(antiguo), antiguo);
});

test("the helpers that create household folders and files refuse under a closed household and leave the mount point empty", () => {
  const { raiz, dir } = instalacion(base, "montaje");
  assert.throws(() => crearCarpetaPrivada(join(dir, "data", "base_datos")), (e) => e.codigo === "hogar-cerrado");
  assert.throws(() => escribirArchivoPrivado(join(dir, "data", "reclasificaciones.json"), "{}"), (e) => e.codigo === "hogar-cerrado");
  assert.throws(() => exigirFueraDeHogarCerrado(join(dir, "data")), (e) => e.codigo === "hogar-cerrado");
  assert.deepEqual(readdirSync(dir), [], "nothing may land in clear under the mount point");
  // Outside the household the same helpers keep working, and so does a generation the pointer does not name.
  escribirArchivoPrivado(join(raiz, "data", "x.json"), "{}");
  const otra = join(raiz, DIR_GENERACIONES, "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", "data");
  crearCarpetaPrivada(otra);
  assert.ok(existsSync(otra));
});

test("a closed job says cerrado, leaves one marker with only its name and due date, and the marker is read back", () => {
  const { raiz, dir } = instalacion(base, "montaje");
  const dicho = [];
  let codigo;
  salirSiCerrado("cfo", { raiz, hoy: "2026-12-14", salir: (c) => { codigo = c; }, log: (t) => dicho.push(t) });
  salirSiCerrado("cfo", { raiz, hoy: "2026-12-14", salir: () => {}, log: () => {} });
  salirSiCerrado("avisos", { raiz, hoy: "2026-12-15", salir: () => {}, log: () => {} });
  assert.equal(codigo, 0, "a closed household is an expected outcome: success, so nothing retries");
  assert.match(dicho[0], /^cfo: cerrado/);
  assert.deepEqual(leerPendientes(raiz), [{ trabajo: "cfo", debido: "2026-12-14" }, { trabajo: "avisos", debido: "2026-12-15" }]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(raiz, "data", "trabajos-pendientes.json"), "utf8"))[0]).sort(), ["debido", "trabajo"]);
  assert.deepEqual(readdirSync(dir), [], "the marker is not written under the mount point");
  assert.equal(retirarPendiente(raiz, "cfo", "2026-12-14"), true);
  assert.deepEqual(leerPendientes(raiz), [{ trabajo: "avisos", debido: "2026-12-15" }]);

  const abierto = instalacion(base, "abierto");
  assert.equal(salirSiCerrado("cfo", { raiz: abierto.raiz, hoy: "2026-12-14", salir: () => assert.fail("must not exit"), log: () => assert.fail("must not speak") }), false);
  assert.deepEqual(leerPendientes(abierto.raiz), []);
  assert.throws(() => anotarPendiente(raiz, "cfo", "mañana"), /pendiente-invalido/);
  assert.throws(() => anotarPendiente(raiz, "ledger-de-alguien", "2026-12-14"), /pendiente-invalido/);
});

// The jobs and self-audit find their household from the code tree they run in, so they run from a copy of the code.
const correr = (copia, guion, args = [], extra = {}) => spawnSync(process.execPath, [join(copia, "scripts", guion), ...args], { cwd: copia, encoding: "utf8", env: { ...process.env, ...extra } });

test("the notices, CFO and junta jobs exit 0 with «cerrado», no retry, one marker each and nothing under the mount point", () => {
  const copia = mkdtempSync(join(base, "codigo-"));
  cpSync(join(CODIGO, "scripts"), join(copia, "scripts"), { recursive: true });
  cpSync(join(CODIGO, "taxonomy.json"), join(copia, "taxonomy.json"));
  mkdirSync(join(copia, "data"), { recursive: true });
  writeFileSync(join(copia, ARCHIVO_PUNTERO), ID + "\n");
  const dir = join(copia, DIR_GENERACIONES, ID);
  mkdirSync(dir, { recursive: true });
  const trabajos = [["avisos.mjs", ["--notificar"], "avisos"], ["cfo.mjs", ["correr", "--notificar"], "cfo"], ["cfo-junta.mjs", ["correr", "--notificar"], "cfo-junta"]];
  for (const [guion, args, nombre] of trabajos) {
    const r = correr(copia, guion, [...args, "--hoy", "2026-12-14"]);
    assert.equal(r.status, 0, `${nombre}: ${r.stderr}`);
    assert.match(r.stdout, new RegExp(`^${nombre}: cerrado`), nombre);
  }
  assert.deepEqual(leerPendientes(copia), [{ trabajo: "avisos", debido: "2026-12-14" }, { trabajo: "cfo", debido: "2026-12-14" }, { trabajo: "cfo-junta", debido: "2026-12-14" }]);
  assert.deepEqual(readdirSync(dir), []);
  assert.deepEqual(readdirSync(join(copia, "data")), ["trabajos-pendientes.json"], "no key, ledger or log is created beside the marker");

  // self-audit: the ledger checks are skipped as «omitido: hogar cerrado», never ALARMA, and it creates nothing.
  const a = correr(copia, "self-audit.mjs");
  const lineas = a.stdout.split("\n");
  for (const parte of ["aserciones de saldo", "renglones fuera del detalle", "pagos marcados", "documentos sin leer", "borradores de formulario", "propuestas del asesor", "cajas PDF"]) {
    const l = lineas.find((x) => x.includes(parte));
    assert.ok(l, `${parte}: ${a.stdout}${a.stderr}`);
    assert.match(l, /omitido: hogar cerrado/, parte);
    assert.doesNotMatch(l, /ALARMA/, parte);
  }
  assert.deepEqual(readdirSync(dir), []);
});

// A free port for the closed door. The door binds 127.0.0.1 only.
const puertoLibre = () => new Promise((ok) => { const s = servidorTcp(); s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const pedir = (puerto, ruta = "/", cabeceras = {}) => new Promise((ok, mal) => {
  const r = request({ host: "127.0.0.1", port: puerto, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
    const t = []; res.on("data", (c) => t.push(c)); res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, texto: Buffer.concat(t).toString("utf8") }));
  });
  r.on("error", mal); r.end();
});
async function encender(args) {
  const puerto = await puertoLibre();
  const hijo = spawn(process.execPath, [join(CODIGO, "scripts", "onboarding-formulario.mjs"), ...args, "--puerto", String(puerto)], { stdio: ["ignore", "pipe", "pipe"] });
  let salida = "";
  hijo.stdout.on("data", (t) => { salida += t; }); hijo.stderr.on("data", (t) => { salida += t; });
  for (let i = 0; i < 100 && !/cerrado;/.test(salida); i++) await new Promise((ok) => setTimeout(ok, 100));
  return { hijo, puerto, salida: () => salida };
}

test("the tablero door and the app start while closed and serve only the «cerrado» page, with no household data", async (t) => {
  const { raiz, dir } = instalacion(base, "montaje");
  for (const modo of [["--tablero"], ["--app"]]) {
    const h = await encender([...modo, "--raiz", raiz]);
    t.after(() => h.hijo.kill("SIGKILL"));
    assert.match(h.salida(), /cerrado;/, `${modo} must start: ${h.salida()}`);
    for (const ruta of ["/", "/registro", "/tablero?x=1"]) {
      const r = await pedir(h.puerto, ruta, { cookie: "no-importa" });
      assert.equal(r.codigo, 503, ruta);
      assert.match(r.texto, /tu hogar está cerrado/);
      assert.doesNotMatch(r.texto, /<script|<a |http/);
      assert.ok(r.texto.length < 600, "the page carries no household data");
    }
    h.hijo.kill("SIGTERM");
  }
  assert.deepEqual(readdirSync(dir), []);
});

test("the phone door (--hogar) starts while closed instead of refusing, on its fixed port", async (t) => {
  const libre = await new Promise((ok) => { const s = servidorTcp(); s.on("error", () => ok(false)); s.listen(8094, "127.0.0.1", () => s.close(() => ok(true))); });
  if (!libre) return t.skip("port 8094 is taken on this machine");
  const { raiz } = instalacion(base, "montaje");
  const hijo = spawn(process.execPath, [join(CODIGO, "scripts", "onboarding-formulario.mjs"), "--hogar", "--raiz", raiz, "--tailnet-host", "sintetico.tail0000.ts.net"], { stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => hijo.kill("SIGKILL"));
  let salida = ""; hijo.stdout.on("data", (c) => { salida += c; }); hijo.stderr.on("data", (c) => { salida += c; });
  for (let i = 0; i < 100 && !/cerrado;/.test(salida); i++) await new Promise((ok) => setTimeout(ok, 100));
  assert.match(salida, /cerrado;/, salida);
  assert.equal((await pedir(8094, "/")).codigo, 503);
  assert.equal(hijo.exitCode, null, "the door stays up, so its supervisor has nothing to relaunch");
});

test("a closed door ends with 1 once the household opens, so its supervisor relaunches the real door; a signal ends it with 0", async () => {
  let abierta = false;
  const puerto = await puertoLibre();
  const fin = servirCerrado({ crearServidor: createServer, puerto, raiz: "no-se-lee", cadaMs: 20, abierto: () => abierta, log: () => {} });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.equal((await pedir(puerto)).codigo, 503);
  abierta = true;
  assert.equal(await fin, 1);
});

test("the running app answers «Tu registro» as closed when the household closes mid-session", async (t) => {
  const raiz = mkdtempSync(join(base, "app-"));
  const datos = join(raiz, "data");
  mkdirSync(join(datos, "base_datos"), { recursive: true });
  guardarPersonas(join(datos, "hogar"), [{ login: "capitan@sintetico.example", persona: "titular", nombre: "Capitán Sintético", rol: "capitan" }]);
  const dirEntrada = join(raiz, "e"); mkdirSync(dirEntrada, { mode: 0o700 });
  const entrada = join(dirEntrada, "entrada");
  const puerto = await puertoLibre();
  const db = join(datos, "base_datos", "ledger.sqlite"), store = join(datos, "sesiones.jsonl");
  // The app needs a ledger with the household model before it opens its port (as quien-mac-receptor.test.mjs does).
  const entorno = { ...process.env, FC_REGISTRO_ESCRITURA: join(raiz, "inv.log"), ...entornoConLaunchctlDeUtileria(raiz) };
  const semilla = spawnSync(process.execPath, [join(CODIGO, "scripts", "onboarding-mantenimiento.mjs"), "set-prestamo", "--etiqueta", "presta-sint", "--monto", "7777.77",
    "--db", join(datos, "base_datos", "ledger.sqlite"), "--store", join(datos, "sesiones.jsonl")], { encoding: "utf8", env: entorno });
  assert.equal(semilla.status, 0, semilla.stderr);
  const hijo = spawn(process.execPath, [join(CODIGO, "scripts", "onboarding-formulario.mjs"), "--app", "--puerto", String(puerto), "--entrada", entrada, "--db", db, "--store", store, "--raiz", raiz,
    "--local", join(raiz, "local.json"), "--reclasificaciones", join(raiz, "recl.json"), "--sesion", join(raiz, "ses.json"), "--estados", join(raiz, "estados")],
  { stdio: ["ignore", "pipe", "pipe"], env: entorno });
  t.after(() => hijo.kill("SIGKILL"));
  for (let i = 0; i < 100 && !existsSync(entrada); i++) await new Promise((ok) => setTimeout(ok, 100));
  const e = await pedir(puerto, `/entrar?t=${readFileSync(entrada, "utf8").trim()}`);
  const cookie = String(e.cabeceras["set-cookie"] ?? "").split(";")[0];
  assert.ok(cookie, "the app entered");
  // The volume unmounts: the pointer names a household whose folder is an empty mount point.
  writeFileSync(join(raiz, ARCHIVO_PUNTERO), ID + "\n");
  mkdirSync(join(raiz, DIR_GENERACIONES, ID), { recursive: true });
  const r = await pedir(puerto, "/registro", { cookie });
  assert.equal(r.codigo, 503);
  assert.match(r.texto, /Tu registro: tu hogar está cerrado/);
  assert.deepEqual(readdirSync(join(raiz, DIR_GENERACIONES, ID)), []);
});
