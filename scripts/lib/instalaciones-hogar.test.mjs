// Intent: one Mac holds one finco installation per household and no file, port, launchd label or
// cookie name of one belongs to the other. Row 1 keeps today's names (paired phones, the «Gasto» shortcut and the iPhone app
// name them); the literals below are typed on purpose and are the only place that pins them.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { request as httpRequest } from "node:http";
import { fileURLToPath } from "node:url";
import { FILAS_DE_HOGAR, instalacionDe, nombreWebDe, registrarInstalacion, rutaDeLaLista } from "./instalaciones-hogar.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { conNombreWeb } from "./identidad-instalable.mjs";
import { aparatos, puertaDelHogar } from "./acciones/aparatos.mjs";
import { REGISTRO_DE_SALIDAS, filasDeSalidas } from "./app-local/salidas-de-la-mac.mjs";
import { juzgar, cabeceraDeSesion } from "./app-local/portero.mjs";
import { paginaAparatos } from "./app-local/pantallas/aparatos.mjs";
import { RUTEO_APARATOS } from "./app-local/rutas/aparatos.mjs";
import { RUTAS } from "./app-local/contrato.mjs";
import { crearQR, qrComoSvg } from "./qr.mjs";
import { diasDelAviso } from "./volumen-repetir.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const TMP = mkdtempSync(join(tmpdir(), "instalaciones-"));
process.env.FC_CANDADOS_RAIZ = join(TMP, "candados");
after(() => rmSync(TMP, { recursive: true, force: true }));

const A = join(TMP, "casa");
const B = join(TMP, "padres");
const LISTA = join(TMP, "mac", "instalaciones.json");
process.env.FC_LISTA_INSTALACIONES = LISTA;
const HOST = "mac-sint.tail0000.ts.net";
const CUENTA = "capitan@ejemplo.invalid";
for (const d of [A, B]) mkdirSync(d, { mode: 0o700 });
registrarInstalacion(LISTA, { carpeta: A, nombre: "Casa", fila: 1 });
registrarInstalacion(LISTA, { carpeta: B, nombre: "Padres", fila: 2 });

const vacio = join(TMP, "sin-lista", "instalaciones.json");
const SIN_ENTRADA = join(TMP, "sin-entrada");

test("row 1 keeps every name exactly as before the table existed", () => {
  const fila = FILAS_DE_HOGAR[0];
  assert.equal(fila.fila, 1);
  assert.equal(fila.puertoHogar, 8094);
  assert.equal(fila.puertoApp, 8096);
  assert.equal(fila.cookie, "hogar_sesion");
  assert.equal(fila.cookieApp, "sesion");
  assert.deepEqual({ ...fila.etiquetas }, {
    hogar: "com.finanzas-control.hogar", avisos: "com.finanzas-control.avisos", cfo: "com.finanzas-control.cfo",
    "cfo-junta": "com.finanzas-control.cfo-junta", "self-audit": "com.finanzas-control.self-audit", tablero: "com.finanzas-control.tablero" });
  assert.equal(fila.ventana, "finco.log");
  assert.equal(fila.nombreWeb, "finco");
  // The labels the tracked launchd templates carry are the ones row 1 names.
  for (const [servicio, plantilla] of [["avisos", "avisos"], ["cfo", "cfo"], ["cfo-junta", "cfo-junta"], ["self-audit", "self-audit"]]) {
    assert.match(readFileSync(join(RAIZ, "ops", `com.finanzas-control.${plantilla}.plist.plantilla`), "utf8"), new RegExp(`<string>${fila.etiquetas[servicio]}</string>`));
  }
});

test("an installation with no entry in the Mac's list, or no list at all, is row 1", () => {
  assert.equal(instalacionDe(SIN_ENTRADA, { ruta: vacio }).puertoHogar, 8094);
  assert.equal(instalacionDe(A).puertoApp, 8096);
});

test("row 2 is 8194 and 8196 with its own cookie, labels and window log, and nothing in common with row 1", () => {
  const dos = instalacionDe(B);
  assert.equal(dos.puertoHogar, 8194);
  assert.equal(dos.puertoApp, 8196);
  assert.equal(dos.cookie, "hogar_sesion_2");
  assert.equal(dos.cookieApp, "sesion_2");
  assert.equal(dos.etiquetas.hogar, "com.finanzas-control.2.hogar");
  assert.equal(dos.ventana, "finco-2.log");
  assert.deepEqual(compartidos(instalacionDe(A), dos), []);
});

/** Every name of two rows that is the same on both. The falsifier below proves this can see a clash. */
function compartidos(a, b) {
  const nombres = (x) => Object.entries({ puertoHogar: x.puertoHogar, puertoApp: x.puertoApp, cookie: x.cookie, cookieApp: x.cookieApp, ventana: x.ventana,
    ...Object.fromEntries(Object.entries(x.etiquetas).map(([k, v]) => [`etiqueta-${k}`, v])) });
  const delOtro = new Set(nombres(b).map(([, v]) => v));
  return nombres(a).filter(([, v]) => delOtro.has(v)).map(([k]) => k);
}

test("falsifier: a row 2 that reuses any of row 1's names is seen by the comparison", () => {
  const uno = instalacionDe(A);
  for (const campo of ["puertoHogar", "puertoApp", "cookie", "cookieApp", "ventana"]) {
    assert.deepEqual(compartidos(uno, { ...instalacionDe(B), [campo]: uno[campo] }), [campo]);
  }
  assert.deepEqual(compartidos(uno, { ...instalacionDe(B), etiquetas: { ...instalacionDe(B).etiquetas, cfo: uno.etiquetas.cfo } }), ["etiqueta-cfo"]);
});

test("the list: closed shape, a known row used once, no nested or relative folder, 0600 and outside every household", () => {
  const otra = join(TMP, "otra-lista", "instalaciones.json");
  const nueva = (carpeta, fila, nombre = "X") => () => registrarInstalacion(otra, { carpeta, nombre, fila });
  registrarInstalacion(otra, { carpeta: join(TMP, "uno"), nombre: "Uno", fila: 1 });
  assert.throws(nueva(join(TMP, "dos"), 1), { motivo: "fila-repetida" });
  assert.throws(nueva(join(TMP, "dos"), 3), { motivo: "fila-desconocida" });
  assert.throws(nueva(join(TMP, "uno", "dentro"), 2), { motivo: "carpeta-repetida-o-anidada" });
  assert.throws(nueva("relativa/dos", 2), { motivo: "carpeta-invalida" });
  assert.throws(nueva(join(TMP, "dos"), 2, ""), { motivo: "nombre-invalido" });
  assert.equal(statSync(otra).mode & 0o777, 0o600);
  assert.equal(statSync(join(TMP, "otra-lista")).mode & 0o777, 0o700);
  assert.equal(JSON.parse(readFileSync(LISTA, "utf8")).every((e) => Object.keys(e).sort().join() === "carpeta,fila,nombre"), true);
});

test("the list is custody-checked: a household folder may not hold it, and its folder must be private", () => {
  const lista = join(TMP, "custodia", "instalaciones.json");
  const hogar = join(TMP, "custodia");
  assert.throws(() => registrarInstalacion(lista, { carpeta: hogar, nombre: "Dentro", fila: 1 }), { motivo: "lista-dentro-de-un-hogar" });
  const abierta = join(TMP, "abierta");
  mkdirSync(abierta, { mode: 0o755 });
  chmodSync(abierta, 0o755);
  writeFileSync(join(abierta, "instalaciones.json"), "[]", { mode: 0o600 });
  assert.throws(() => instalacionDe(SIN_ENTRADA, { ruta: join(abierta, "instalaciones.json") }), { motivo: "lista-insegura" });
});

test("an installation is its physical folder: a link to a registered folder is that household, never a second one", () => {
  const alias = join(TMP, "alias-de-casa");
  symlinkSync(A, alias);
  assert.equal(instalacionDe(alias).nombre, "Casa");
  const otra = join(TMP, "alias-lista", "instalaciones.json");
  registrarInstalacion(otra, { carpeta: A, nombre: "Casa", fila: 1 });
  assert.throws(() => registrarInstalacion(otra, { carpeta: alias, nombre: "Otra", fila: 2 }), { motivo: "carpeta-repetida-o-anidada" });
});

test("row 1 is reserved once the list gives it to a folder: another folder is refused, not handed row 1's services", () => {
  assert.throws(() => instalacionDe(SIN_ENTRADA, { ruta: LISTA }), { motivo: "fila-reservada" });
  const soloDos = join(TMP, "solo-dos", "instalaciones.json");
  registrarInstalacion(soloDos, { carpeta: B, nombre: "Padres", fila: 2 });
  assert.equal(instalacionDe(SIN_ENTRADA, { ruta: soloDos }).fila, 1, "an old installation nobody listed keeps row 1 while no folder owns it");
});

test("under the test runner no list means no list: the Mac's own list never reaches a test", () => {
  assert.equal(rutaDeLaLista({ NODE_TEST_CONTEXT: "child-v8" }, "/casa-sintetica"), null);
  assert.equal(instalacionDe(SIN_ENTRADA, { ruta: null }).fila, 1);
  assert.equal(rutaDeLaLista({}, "/casa-sintetica"), "/casa-sintetica/Library/Application Support/finco/instalaciones.json");
});

test("two registrations at once cannot take the same row: one wins and the other is refused", async () => {
  for (let vuelta = 0; vuelta < 10; vuelta++) {
    const lista = join(TMP, `carrera-${vuelta}`, "instalaciones.json");
    registrarInstalacion(lista, { carpeta: join(TMP, `carrera-${vuelta}-uno`), nombre: "Uno", fila: 1 });
    const registrar = (carpeta) => new Promise((ok) => {
      const hijo = spawn("node", ["scripts/instalacion.mjs", "registrar", "--raiz", carpeta, "--nombre", "Dos", "--fila", "2"], { cwd: RAIZ, env: { ...process.env, FC_LISTA_INSTALACIONES: lista } });
      let err = "";
      hijo.stderr.on("data", (t) => { err += t; });
      hijo.on("close", (codigo) => ok({ codigo, err: err.trim() }));
    });
    const [x, y] = await Promise.all([registrar(join(TMP, `carrera-${vuelta}-dos`)), registrar(join(TMP, `carrera-${vuelta}-tres`))]);
    assert.deepEqual([x.codigo, y.codigo].sort(), [0, 1], `${x.err} / ${y.err}`);
    assert.equal([x, y].find((r) => r.codigo === 1).err, "fila-repetida");
    assert.equal(JSON.parse(readFileSync(lista, "utf8")).length, 2);
  }
});

test("a damaged or readable-by-others list stops the installation instead of guessing row 1", () => {
  const rota = join(TMP, "rota", "instalaciones.json");
  mkdirSync(join(TMP, "rota"));
  writeFileSync(rota, "{no es json", { mode: 0o600 });
  assert.throws(() => instalacionDe(B, { ruta: rota }), { motivo: "lista-ilegible" });
  const ancha = join(TMP, "rota", "ancha.json");
  writeFileSync(ancha, "[]", { mode: 0o600 });
  chmodSync(ancha, 0o644);
  assert.throws(() => instalacionDe(B, { ruta: ancha }), { motivo: "lista-insegura" });
  assert.throws(() => rutaDeLaLista({ FC_LISTA_INSTALACIONES: "relativa.json" }), { motivo: "lista-ruta-relativa" });
  process.env.FC_LISTA_INSTALACIONES = rota;
  try { assert.throws(() => configuracionHogar({ hogar: true, "tailnet-host": HOST, raiz: B }), { motivo: "hogar-lista-de-instalaciones-invalida" }); }
  finally { process.env.FC_LISTA_INSTALACIONES = LISTA; }
});

function configuracionDe(raiz, extra = {}) {
  const c = configuracionHogar({ hogar: true, "tailnet-host": HOST, raiz, ...extra });
  mkdirSync(c.datos, { recursive: true, mode: 0o700 });
  return c;
}

test("two installations on one machine: the door accepts only its own row's port and they share no file", () => {
  const casa = configuracionDe(A), padres = configuracionDe(B);
  assert.equal(casa.puerto, 8094);
  assert.equal(padres.puerto, 8194);
  assert.throws(() => configuracionHogar({ hogar: true, "tailnet-host": HOST, raiz: B, puerto: 8094 }), { motivo: "hogar-canal-invalido" });
  assert.throws(() => configuracionHogar({ hogar: true, "tailnet-host": HOST, raiz: A, puerto: 8194 }), { motivo: "hogar-canal-invalido" });
  // Every private resource is declared and must belong to its own root BEFORE the two are compared; only then is a common path a fault.
  const rutas = (c) => {
    // `taxonomia` is the code tree's own file, common to every installation by design.
    const privadas = [c.raiz, c.datos, c.local, c.dir, ...Object.entries(c.rutas).filter(([k, r]) => k !== "taxonomia" && typeof r === "string").map(([, r]) => r)];
    for (const r of privadas) assert.ok(r === c.raiz || r.startsWith(c.raiz + sep), `${r} escapes the root ${c.raiz}`);
    return privadas;
  };
  for (const x of rutas(casa)) for (const y of rutas(padres)) {
    assert.ok(x !== y && !x.startsWith(y + sep) && !y.startsWith(x + sep), `${x} and ${y} overlap`);
  }
});

// A door built on a household's own folder, driven through the real request handler.
const personas = [{ login: CUENTA, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }];
const ahora = new Date("2026-10-06T18:00:00Z");
const puerta = (config) => {
  guardarPersonas(config.dir, personas);
  let despachos = 0;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: CUENTA }), reloj: () => ahora, version() {},
    despachar: () => { despachos++; return { codigo: 200, cuerpo: "pagina" }; } });
  const cabeceras = { host: `${HOST}:${config.puerto}`, origin: `http://${HOST}:${config.puerto}`, "tailscale-user-login": CUENTA, "x-forwarded-for": "100.64.0.2" };
  const pedir = (extra = {}) => manejador({ metodo: "GET", ruta: "/gasto", remoto: "127.0.0.1", cabeceras, ...extra });
  return { cabeceras, pedir, despachos: () => despachos,
    async entrar() {
      abrirEnrolamiento(config.dir, "titular", "CODIGO-SINTETICO", ahora);
      const r = await pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" } });
      assert.equal(r.codigo, 303);
      return r.cabeceras["set-cookie"].split(";")[0];
    } };
};

test("each door judges only its own cookie name: row 2's session, sent under row 1's name, opens nothing", async () => {
  const casa = puerta(configuracionDe(A)), padres = puerta(configuracionDe(B));
  const cookieCasa = await casa.entrar(), cookiePadres = await padres.entrar();
  assert.match(cookieCasa, /^hogar_sesion=/);
  assert.match(cookiePadres, /^hogar_sesion_2=/);
  assert.equal((await padres.pedir({ cabeceras: { ...padres.cabeceras, cookie: cookiePadres } })).codigo, 200);
  const prestada = `hogar_sesion=${cookiePadres.split("=")[1]}`;
  assert.equal((await padres.pedir({ cabeceras: { ...padres.cabeceras, cookie: prestada } })).codigo, 403);
  assert.equal((await casa.pedir({ cabeceras: { ...casa.cabeceras, cookie: cookieCasa } })).codigo, 200);
  assert.equal((await casa.pedir({ cabeceras: { ...casa.cabeceras, cookie: `hogar_sesion_2=${cookiePadres.split("=")[1]}` } })).codigo, 403);
});

test("the launchd plist of the door carries the installation's own label", () => {
  const plist = (raiz) => spawnSync("node", ["scripts/hogar.mjs", "plist", "--dir", join(raiz, "data", "hogar"), "--datos", join(raiz, "data"), "--raiz", RAIZ,
    "--registro", join(raiz, "hogar.log"), "--path", "/usr/bin"], { cwd: RAIZ, encoding: "utf8", env: { ...process.env, FC_LISTA_INSTALACIONES: LISTA } });
  const casa = plist(A), padres = plist(B);
  assert.equal(casa.status, 0, casa.stderr);
  assert.equal(padres.status, 0, padres.stderr);
  assert.match(casa.stdout, /<string>com\.finanzas-control\.hogar<\/string>/);
  assert.match(padres.stdout, /<string>com\.finanzas-control\.2\.hogar<\/string>/);
  assert.doesNotMatch(padres.stdout, /<string>com\.finanzas-control\.hogar<\/string>/);
});

test("ops/hogar.sh asks launchd, the listener and Serve about its own row's label and door port", () => {
  const bin = join(TMP, "bin"), registro = join(TMP, "llamadas.log");
  mkdirSync(bin, { recursive: true });
  for (const [nombre, salida] of [["lsof", "exit 1"], ["launchctl", "exit 113"], ["tailscale", "echo '{}'"]]) {
    writeFileSync(join(bin, nombre), `#!/bin/sh\necho "${nombre} $*" >> '${registro}'\n${salida}\n`, { mode: 0o755 });
  }
  const estado = (raiz) => {
    rmSync(registro, { force: true });
    spawnSync("bash", [join(RAIZ, "ops", "hogar.sh"), "estado"], { cwd: RAIZ, encoding: "utf8", timeout: 60000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_RAIZ: raiz, FC_LISTA_INSTALACIONES: LISTA, HOME: TMP } });
    return readFileSync(registro, "utf8");
  };
  const casa = estado(A), padres = estado(B);
  assert.match(casa, /lsof -nP -tiTCP:8094 -sTCP:LISTEN/);
  assert.match(casa, /launchctl print gui\/\d+\/com\.finanzas-control\.hogar$/m);
  assert.match(padres, /lsof -nP -tiTCP:8194 -sTCP:LISTEN/);
  assert.match(padres, /launchctl print gui\/\d+\/com\.finanzas-control\.2\.hogar$/m);
  assert.doesNotMatch(padres, /8094|com\.finanzas-control\.hogar\b/);
});

test("one browser holds both households' sessions: row 2 signing in again leaves row 1's session working, and row 1's pairing still points at 8094", async () => {
  const casa = puerta(configuracionDe(A)), padres = puerta(configuracionDe(B));
  // Cookies are scoped by host, not by port: one jar serves both doors, so a shared cookie name would let row 2's session replace row 1's.
  const jar = new Map();
  const guardar = (cookie) => { const [nombre, valor] = cookie.split("="); jar.set(nombre, valor); };
  const enviar = () => [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
  guardar(await casa.entrar());
  assert.equal((await casa.pedir({ cabeceras: { ...casa.cabeceras, cookie: enviar() } })).codigo, 200);
  guardar(await padres.entrar());
  guardar(await padres.entrar());
  assert.equal((await casa.pedir({ cabeceras: { ...casa.cabeceras, cookie: enviar() } })).codigo, 200, "row 2's sessions leave row 1's phone signed in");
  assert.equal((await padres.pedir({ cabeceras: { ...padres.cabeceras, cookie: enviar() } })).codigo, 200);
  const deps = { ...aparatos.depsDeAparatos({ raiz: A }), puerta: async () => ({ estado: "encendida", host: HOST }), ahora: () => new Date("2026-10-06T18:00:00Z"), sortear: () => "ABCD-EFGH-JKLM" };
  const r = await aparatos.emparejar({ dir: configuracionDe(A).dir, raiz: A, persona: "titular", deps });
  assert.equal(r.emparejamiento.entrada, `http://${HOST}:8094/entrar`, "the address already printed on row 1's paired phones does not change");
});

test("the phone sees the household's own name: row 1 stays «finco», row 2 says which household it is", () => {
  const manifiesto = { codigo: 200, tipo: "application/manifest+json; charset=utf-8", cuerpo: JSON.stringify({ name: "finco", short_name: "finco" }) };
  const pagina = { codigo: 200, tipo: "text/html; charset=utf-8", cuerpo: `<meta name="application-name" content="finco"><meta name="apple-mobile-web-app-title" content="finco">` };
  assert.deepEqual(conNombreWeb(manifiesto, nombreWebDe(instalacionDe(A))), manifiesto);
  assert.equal(nombreWebDe(instalacionDe(B)), "finco 2 · Padres");
  assert.deepEqual(JSON.parse(conNombreWeb(manifiesto, nombreWebDe(instalacionDe(B))).cuerpo), { name: "finco 2 · Padres", short_name: "finco 2 · Padres" });
  assert.equal(conNombreWeb(pagina, nombreWebDe(instalacionDe(B))).cuerpo, `<meta name="application-name" content="finco 2 · Padres"><meta name="apple-mobile-web-app-title" content="finco 2 · Padres">`);
  assert.equal(conNombreWeb(pagina, nombreWebDe(instalacionDe(A))).cuerpo, pagina.cuerpo);
});

test("«Aparatos» pairs a phone against its own door: the QR address carries row 2's port", async () => {
  const config = configuracionDe(B);
  guardarPersonas(config.dir, [{ login: CUENTA, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  // The port comes from the dependency set Aparatos builds for the installation's own root, not from the test.
  const deps = { ...aparatos.depsDeAparatos({ raiz: B }), puerta: async () => ({ estado: "encendida", host: HOST }), ahora: () => new Date("2026-10-06T18:00:00Z"), sortear: () => "ABCD-EFGH-JKLM" };
  const r = await aparatos.emparejar({ dir: config.dir, raiz: B, persona: "titular", deps });
  assert.equal(r.ok, true);
  assert.equal(r.emparejamiento.entrada, `http://${HOST}:8194/entrar`);
});

test("the outputs registry names the second door, and a household reads the last phone use only of its own door", () => {
  const ids = REGISTRO_DE_SALIDAS.map((s) => s.id);
  assert.deepEqual(ids.filter((i) => i.startsWith("puerta-del-hogar")), ["puerta-del-hogar", "puerta-del-hogar-2"]);
  const base = { agentes: [], bitacora: [], oferta: null, puerta: "apagada", puerta2: "encendida", tablero: "apagada", tableroUso: [], fila: 1,
    dispositivos: [{ ultima_vez: "2026-10-04T09:00:00Z" }] };
  const fila = (f, id) => filasDeSalidas(f, REGISTRO_DE_SALIDAS).find((x) => x.id === id);
  assert.equal(fila(base, "puerta-del-hogar-2").estado, "disponible");
  assert.equal(fila(base, "puerta-del-hogar").estado, "apagada");
  assert.equal(fila(base, "puerta-del-hogar").ultima.legible, true);
  assert.equal(fila(base, "puerta-del-hogar-2").ultima.legible, false);
  assert.equal(fila({ ...base, fila: 2 }, "puerta-del-hogar-2").ultima.legible, true);
  assert.equal(fila({ ...base, fila: 2 }, "puerta-del-hogar").ultima.legible, false);
});

test("the local app's session cookie is per row: each window judges only its own name", () => {
  const token = "ab".repeat(32);
  const sesiones = new Set([token]);
  const pedir = (cookie, cookieApp) => juzgar({ metodo: "GET", ruta: "/", host: "127.0.0.1:8196", cookie }, { puerto: 8196, sesiones, ahora: 1, cookieApp });
  assert.equal(cabeceraDeSesion(token, instalacionDe(B).cookieApp).split("=")[0], "sesion_2");
  assert.equal(pedir(`sesion_2=${token}`, instalacionDe(B).cookieApp).ok, true);
  assert.equal(pedir(`sesion=${token}`, instalacionDe(B).cookieApp).motivo, "sin-sesion", "row 1's cookie name opens nothing on row 2");
  assert.equal(pedir(`sesion_2=${token}`, instalacionDe(A).cookieApp).motivo, "sin-sesion", "and the other way round");
});

test("the household's name reaches a page only after the door authorized it, and a special name lands as plain text", async () => {
  const config = configuracionDe(B);
  const ahora = new Date("2026-10-06T18:00:00Z");
  guardarPersonas(config.dir, [{ login: CUENTA, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  const meta = `<html><head><meta name="application-name" content="finco"><meta name="apple-mobile-web-app-title" content="finco"></head><body>x</body></html>`;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: CUENTA }), reloj: () => ahora, version() {},
    despachar: () => ({ codigo: 200, cuerpo: meta }) });
  const cabeceras = { host: `${HOST}:8194`, origin: `http://${HOST}:8194`, "tailscale-user-login": CUENTA, "x-forwarded-for": "100.64.0.2" };
  const entrada = await manejador({ metodo: "GET", ruta: "/entrar", remoto: "127.0.0.1", cabeceras });
  assert.equal(entrada.codigo, 200);
  assert.doesNotMatch(entrada.cuerpo, /Padres/, "the entry page is the same for every household");
  const rechazo = await manejador({ metodo: "GET", ruta: "/gasto", remoto: "127.0.0.1", cabeceras: { ...cabeceras, "tailscale-user-login": "otra@ejemplo.invalid" } });
  assert.doesNotMatch(String(rechazo.cuerpo), /Padres/, "a refusal does not name the household");
  abrirEnrolamiento(config.dir, "titular", "CODIGO-SINTETICO", ahora);
  const sesion = await manejador({ metodo: "POST", ruta: "/entrar", remoto: "127.0.0.1", cabeceras, cuerpo: { codigo: "CODIGO-SINTETICO" } });
  const dentro = await manejador({ metodo: "GET", ruta: "/gasto", remoto: "127.0.0.1", cabeceras: { ...cabeceras, cookie: sesion.cabeceras["set-cookie"].split(";")[0] } });
  assert.match(dentro.cuerpo, /content="finco 2 · Padres"/);
  const literal = conNombreWeb({ codigo: 200, tipo: "text/html", cuerpo: meta }, "finco 2 · a$&b$'c$`d");
  assert.equal(literal.cuerpo, `<html><head><meta name="application-name" content="finco 2 · a$&amp;b$'c$\`d"><meta name="apple-mobile-web-app-title" content="finco 2 · a$&amp;b$'c$\`d"></head><body>x</body></html>`);
});

const ordenDe = (pid) => spawnSync("ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout.trim();
/** Ends the process whose id a test recorded in `archivo`: TERM, a wait, then KILL, and only while the id still names a command that matches `patron`. */
async function terminarPropio(archivo, patron) {
  let pid;
  try { pid = Number(readFileSync(archivo, "utf8").trim()); } catch { return; }
  if (!Number.isInteger(pid) || pid <= 1 || !patron.test(ordenDe(pid))) return;
  try { process.kill(pid, "SIGTERM"); } catch { return; }
  for (let i = 0; i < 50 && patron.test(ordenDe(pid)); i++) await new Promise((r) => setTimeout(r, 100));
  if (patron.test(ordenDe(pid))) try { process.kill(pid, "SIGKILL"); } catch { /* ya salió */ }
}

/** A folder of stubs that log each call, so a wrapper's calls can be read back. */
function aparatosFalsos(nombre, programas) {
  const bin = join(TMP, `bin-${nombre}`), registro = join(TMP, `llamadas-${nombre}.log`);
  mkdirSync(bin, { recursive: true });
  for (const [programa, cuerpo] of Object.entries(programas)) writeFileSync(join(bin, programa), `#!/bin/sh\necho "${programa} $*" >> '${registro}'\n${cuerpo}\n`, { mode: 0o755 });
  return { bin, registro, leer: () => { try { return readFileSync(registro, "utf8"); } catch { return ""; } } };
}
const SERVE_DE_DOS_PUERTAS = JSON.stringify({ TCP: { 8094: { HTTP: true }, 8194: { HTTP: true } },
  Web: { "mac-sint.tail0000.ts.net:8094": { Handlers: { "/": { Proxy: "http://127.0.0.1:8094" } } }, "mac-sint.tail0000.ts.net:8194": { Handlers: { "/": { Proxy: "http://127.0.0.1:8194" } } } } });

/** Stand-ins for launchctl, Serve, lsof and ps that keep their state in files, so a sequence of commands shows what each one changed. */
function maquinaConDosPuertas(t, { comando = `node ${RAIZ}scripts/onboarding-formulario.mjs --hogar --puerto 0`, instalable = false } = {}) {
  const estado = mkdtempSync(join(TMP, "maquina-"));
  for (const d of ["launchd", "serve", "escucha", "cwd"]) mkdirSync(join(estado, d));
  const bin = join(estado, "bin");
  mkdirSync(bin);
  const programa = (nombre, cuerpo) => writeFileSync(join(bin, nombre), `#!/bin/sh\nE='${estado}'\n${cuerpo}\n`, { mode: 0o755 });
  programa("launchctl", `l="\${2##*/}"\ncase "$1" in print) [ -f "$E/launchd/$l" ] || exit 113 ;; bootout) [ -f "$E/launchd/$l" ] || exit 113; rm -f "$E/launchd/$l"
  if [ -f "$E/pid-$l" ]; then p="$(cat "$E/pid-$l")"; kill -TERM "$p" 2>/dev/null; for _ in $(seq 100); do s="$(command -p ps -o stat= -p "$p")"; case "$s" in ""|Z*) break ;; esac; sleep 0.1; done; fi ;; bootstrap) b="\${3##*/}"; b="\${b%.plist}"; : > "$E/pedido-$b"; [ -f "$E/lanza-$b" ] && { : > "$E/launchd/$b"; sh "$E/lanza-$b"; } ;; *) exit 0 ;; esac`);
  programa("tailscale", `echo "$*" >> "$E/tailscale.log"
case "$*" in
"serve --bg --http="*) puerto="\${3#--http=}"; echo "$4" > "$E/serve/$puerto" ;;
"status --json") echo '{"BackendState":"Running","Self":{"DNSName":"${HOST}.","UserID":1},"User":{"1":{"LoginName":"${CUENTA}"}}}' ;;
"serve status --json") node -e 'const fs=require("fs");const p=fs.readdirSync(process.argv[1]);const o={TCP:{},Web:{}};for(const n of p){o.TCP[n]={HTTP:true};o.Web["mac-sint.tail0000.ts.net:"+n]={Handlers:{"/":{Proxy:fs.readFileSync(process.argv[1]+"/"+n,"utf8").trim()||"http://127.0.0.1:"+n}}}}console.log(JSON.stringify(o))' "$E/serve" ;;
"serve --http="*" off") puerto="\${1#--http=}"; puerto="\${2#--http=}"; rm -f "$E/serve/$puerto" ;;
*) exit 0 ;; esac`);
  // lsof answers as on the Mac: by port for the listener and by process for its working folder, so nothing leans on /proc.
  programa("lsof", `anterior=""
for a in "$@"; do case "$a" in -tiTCP:*) puerto="\${a#-tiTCP:}" ;; esac; [ "$anterior" = -p ] && pid="$a"; anterior="$a"; done
case "$*" in *"-d cwd"*) [ -f "$E/cwd/$pid" ] || exit 1; echo "n$(cat "$E/cwd/$pid")"; exit 0 ;; esac
[ -f "$E/escucha/$puerto" ] || exit 1
pid="$(cat "$E/escucha/$puerto")"; estado="$(command -p ps -o stat= -p "$pid" | cut -c1)"; [ -n "$estado" ] && [ "$estado" != Z ] && echo "$pid"`);
  if (instalable) {
    programa("caffeinate", "exit 0");
    // Only the local reads of the version guard (tag, HEAD, clean tree), as in hogar.test.mjs.
    programa("git", `case "$1" in cat-file) echo tag ;; rev-parse) echo ${"a".repeat(40)} ;; status) exit 0 ;; *) exit 99 ;; esac`);
  }
  programa("ps", `case "$*" in *comm=*) echo node ;; *) echo "${comando}" ;; esac`);
  // The receiver of a door: a process that answers 200 to a request that carries the household's session and 403 to any other.
  // With `real` (a household's folder) the receiver is the door's own request handler behind real HTTP (tests/herramientas/puerta-real.mjs);
  // `publicar: false` models a door whose Serve rule is already gone.
  const abrir = async (fila, etiqueta, { cwd = process.cwd(), real = null, publicar = true } = {}) => {
    const guion = "const h=require('http');const s=h.createServer((q,r)=>{const ok=(q.headers.cookie||'').includes(process.argv[1]);r.statusCode=ok?200:403;r.end(ok?process.argv[2]:'no')});s.listen(0,'127.0.0.1',()=>console.log(s.address().port))";
    const hijo = real
      ? spawn(process.execPath, [join(RAIZ, "tests/herramientas/puerta-real.mjs"), real, HOST, CUENTA], { cwd, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, FC_LISTA_INSTALACIONES: LISTA } })
      : spawn(process.execPath, ["-e", guion, `${fila.cookie}=sesion-viva`, `hogar-${fila.fila}`], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    t.after(() => hijo.kill("SIGKILL"));
    hijo.puerto = await new Promise((ok) => hijo.stdout.once("data", (d) => ok(Number(String(d).trim()))));
    writeFileSync(join(estado, "launchd", etiqueta), "");
    if (publicar) writeFileSync(join(estado, "serve", String(fila.puertoHogar)), "");
    writeFileSync(join(estado, "escucha", String(fila.puertoHogar)), String(hijo.pid));
    writeFileSync(join(estado, "cwd", String(hijo.pid)), realpathSync(cwd));
    return hijo;
  };
  // The door as launchd would run it: the product's own wrapper (scripts/hogar-siempre.sh) is started when the script loads the job and
  // sent TERM when the job is unloaded. Only the receiver is a stand-in (the door's real request handler on an ephemeral port, put where lsof
  // says the row's port is listened), so the Serve rule exists only if the wrapper asked Tailscale for it and goes only if it asked to remove it.
  const servicioReal = (fila, raiz) => {
    const sim = join(estado, "bin-servicio");
    mkdirSync(sim, { recursive: true });
    writeFileSync(join(sim, "node"), `#!/bin/sh
case "$1" in */scripts/onboarding-formulario.mjs)
  echo "$$" > '${estado}/escucha/${fila.puertoHogar}'; pwd -P > "${estado}/cwd/$$"
  exec '${process.execPath}' '${join(RAIZ, "tests/herramientas/puerta-real.mjs")}' '${raiz}' '${HOST}' '${CUENTA}' > '${estado}/puerta-puerto' ;;
*) exec '${process.execPath}' "$@" ;; esac
`, { mode: 0o755 });
    writeFileSync(join(estado, `lanza-${fila.etiquetas.hogar}`), `cd '${RAIZ}' && PATH='${sim}':'${bin}':"$PATH" FC_RAIZ='${raiz}' FC_HOGAR_DIR='${configuracionDe(raiz).dir}' FC_LISTA_INSTALACIONES='${LISTA}' HOME='${TMP}' nohup bash scripts/hogar-siempre.sh </dev/null >'${estado}/servicio.log' 2>&1 &
echo $! > '${estado}/pid-${fila.etiquetas.hogar}'
`);
    // If the journey fails before its normal switch-off, the wrapper gets its TERM and collects its receiver; a recorded id is signalled
    // only while it still names the process this test started.
    t.after(async () => {
      await terminarPropio(join(estado, `pid-${fila.etiquetas.hogar}`), /hogar-siempre\.sh/);
      await terminarPropio(join(estado, "escucha", String(fila.puertoHogar)), /puerta-real\.mjs/);
    });
    return async () => {
      for (let i = 0; i < 300; i++) {
        try { const puerto = Number(readFileSync(join(estado, "puerta-puerto"), "utf8").trim()); if (puerto) return { puerto, pid: Number(readFileSync(join(estado, "escucha", String(fila.puertoHogar)), "utf8")) }; } catch {}
        await new Promise((r) => setTimeout(r, 50));
      }
      assert.fail(`the service never listened: ${readFileSync(join(estado, "servicio.log"), "utf8")}`);
    };
  };
  const responde = async (hijo, fila) => {
    try { return (await fetch(`http://127.0.0.1:${hijo.puerto}/`, { headers: { cookie: `${fila.cookie}=sesion-viva` }, signal: AbortSignal.timeout(2000) })).status; } catch { return null; }
  };
  const hay = (carpeta, nombre) => { try { readFileSync(join(estado, carpeta, nombre)); return true; } catch { return false; } };
  // A stopped child stays a zombie until the event loop reaps it, and `kill -0` still answers for a zombie.
  const vivo = (hijo) => { const e = spawnSync("ps", ["-o", "stat=", "-p", String(hijo.pid)], { encoding: "utf8" }).stdout.trim(); return e !== "" && !e.startsWith("Z"); };
  const entorno = (raiz) => ({ ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_RAIZ: raiz, FC_LISTA_INSTALACIONES: LISTA, HOME: TMP,
    FC_HOGAR_LOG: join(estado, "hogar.log"), FC_LAUNCHAGENTS: join(estado, "agentes") });
  const correr = (raiz, ...args) => spawnSync("bash", [join(RAIZ, "ops", "hogar.sh"), ...args], { cwd: RAIZ, encoding: "utf8", timeout: 60000, env: entorno(raiz) });
  /** `ops/hogar.sh` started without waiting for it: the door's job only exists once the script asks launchd for it (`pedido-<label>`). */
  const iniciar = (raiz, ...args) => {
    const hijo = spawn("bash", [join(RAIZ, "ops", "hogar.sh"), ...args], { cwd: RAIZ, env: entorno(raiz), stdio: ["ignore", "pipe", "pipe"] });
    let salida = "";
    for (const c of [hijo.stdout, hijo.stderr]) c.on("data", (d) => { salida += d; });
    const termina = new Promise((ok) => hijo.on("close", (codigo) => ok({ codigo, salida })));
    t.after(() => hijo.kill("SIGKILL"));
    return { termina, pedido: async (etiqueta) => {
      for (let i = 0; i < 300 && !hay("", `pedido-${etiqueta}`); i++) await new Promise((r) => setTimeout(r, 50));
      assert.equal(hay("", `pedido-${etiqueta}`), true, "the script never asked launchd to load the job");
    } };
  };
  return { estado, abrir, servicioReal, hay, vivo, responde, correr, iniciar, registroDelServicio: () => { try { return readFileSync(join(estado, "servicio.log"), "utf8"); } catch { return ""; } }, llamadas: () => { try { return readFileSync(join(estado, "tailscale.log"), "utf8"); } catch { return ""; } } };
}

test("residual cleanup: switching off the second household's door (first run raises the alarm) unloads, unpublishes and stops its own while the first keeps answering its own session", async (t) => {
  const m = maquinaConDosPuertas(t);
  const casa = instalacionDe(A), padres = instalacionDe(B);
  const hijoCasa = await m.abrir(casa, casa.etiquetas.hogar, { cwd: A }), hijoPadres = await m.abrir(padres, padres.etiquetas.hogar, { cwd: RAIZ.replace(/\/$/, "") });
  assert.equal(await m.responde(hijoCasa, casa), 200);
  assert.equal(await m.responde(hijoPadres, padres), 200);
  assert.equal(await m.responde(hijoCasa, padres), 403, "the first door does not know the second's session");
  const r = m.correr(B, "apagar");
  // Stopping the receiver leaves its Serve rule behind: the wrapper removes it and still says so with a non-zero exit.
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /regla residual/);
  assert.equal(m.hay("launchd", padres.etiquetas.hogar), false, "the second door's job is unloaded");
  assert.equal(m.hay("serve", "8194"), false, "the second door is no longer published");
  assert.equal(m.vivo(hijoPadres), false, "the second door's receiver is stopped");
  assert.equal(m.hay("launchd", casa.etiquetas.hogar), true, "the first door's job stays loaded");
  assert.equal(m.hay("serve", "8094"), true, "the first door stays published");
  assert.equal(await m.responde(hijoCasa, casa), 200, "the first door still answers its own session after the second one went off");
  const otra = m.correr(B, "apagar");
  assert.equal(otra.status, 0, otra.stdout + otra.stderr);
  assert.match(otra.stdout, /apagado comprobado/, "a door that is already off is confirmed off, not an alarm");
});

test("a receiver that carries this checkout's command but runs from another folder is not the door's own", async (t) => {
  const m = maquinaConDosPuertas(t);
  const padres = instalacionDe(B);
  const otraCopia = await m.abrir(padres, padres.etiquetas.hogar, { cwd: tmpdir() });
  const r = m.correr(B, "apagar");
  assert.equal(r.status, 1);
  assert.equal(m.vivo(otraCopia), true, "a process whose folder is not this checkout's never receives the stop");
});

test("a listener whose command only contains this checkout's receiver command is not stopped, even from this checkout's folder", async (t) => {
  const m = maquinaConDosPuertas(t, { comando: `strace -f node ${RAIZ}scripts/onboarding-formulario.mjs --hogar --puerto 0` });
  const padres = instalacionDe(B);
  const envuelto = await m.abrir(padres, padres.etiquetas.hogar, { cwd: RAIZ.replace(/\/$/, "") });
  const r = m.correr(B, "apagar");
  assert.equal(r.status, 1);
  assert.equal(m.vivo(envuelto), true, "a command that merely contains ours never receives the stop");
});

test("a Serve rule that sends the port somewhere else is not removed even when nobody listens on it", (t) => {
  const m = maquinaConDosPuertas(t);
  writeFileSync(join(m.estado, "serve", "8194"), "http://127.0.0.1:9999");
  const r = m.correr(B, "apagar");
  assert.equal(r.status, 1);
  assert.equal(m.hay("serve", "8194"), true, "the rule stays: it is not this door's");
  assert.match(r.stdout, /no es de esta puerta/);
});

for (const [caso, lsof] of [["exits 2", "exit 2"], ["exits 1 with a diagnostic, as macOS does for a failed search", "echo 'lsof: WARNING: can not search the sockets' >&2; exit 1"]]) {
  test(`a door whose listener cannot be probed keeps its Serve rule: lsof that ${caso} is not an empty port`, (t) => {
    const m = maquinaConDosPuertas(t);
    writeFileSync(join(m.estado, "serve", "8194"), "");
    writeFileSync(join(m.estado, "bin", "lsof"), `#!/bin/sh\n${lsof}\n`, { mode: 0o755 });
    const r = m.correr(B, "apagar");
    assert.equal(r.status, 1);
    assert.equal(m.hay("serve", "8194"), true, "with no answer from lsof the rule is not removed");
  });
}

test("switching off a door whose port is held by a foreign program leaves the program and its Serve rule alone", async (t) => {
  const m = maquinaConDosPuertas(t, { comando: "python3 /otro/servidor.py" });
  const padres = instalacionDe(B);
  const ajeno = await m.abrir(padres, padres.etiquetas.hogar);
  const r = m.correr(B, "apagar");
  assert.equal(r.status, 1);
  assert.equal(m.vivo(ajeno), true, "a program that is not ours is never stopped");
  assert.equal(m.hay("serve", "8194"), true, "its Serve rule is not removed while somebody else listens");
});

test("with a damaged list a door that is already running can still be revoked and its sessions read, but nothing is switched", async () => {
  const rota = join(TMP, "rota-ops", "instalaciones.json");
  mkdirSync(join(TMP, "rota-ops"), { mode: 0o700 });
  writeFileSync(rota, "{no es json", { mode: 0o600 });
  const f = aparatosFalsos("rota", { lsof: "exit 1", launchctl: "exit 113", tailscale: "echo '{}'" });
  const correr = (...args) => spawnSync("bash", [join(RAIZ, "ops", "hogar.sh"), ...args], { cwd: RAIZ, encoding: "utf8", timeout: 60000,
    env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, FC_RAIZ: B, FC_LISTA_INSTALACIONES: rota, HOME: TMP } });
  const sesiones = correr("sesiones");
  assert.doesNotMatch(sesiones.stdout + sesiones.stderr, /lista de instalaciones/, "sessions are read from this installation's own folder");
  const casa = puerta(configuracionDe(A)), padres = puerta(configuracionDe(B));
  const cookieCasa = await casa.entrar(), cookiePadres = await padres.entrar();
  assert.equal((await padres.pedir({ cabeceras: { ...padres.cabeceras, cookie: cookiePadres } })).codigo, 200);
  const revocar = correr("revocar", "todo");
  assert.equal(revocar.status, 0, revocar.stdout + revocar.stderr);
  assert.equal((await padres.pedir({ cabeceras: { ...padres.cabeceras, cookie: cookiePadres } })).codigo, 403, "the revoked phone is rejected by the door of its own household");
  assert.equal((await casa.pedir({ cabeceras: { ...casa.cabeceras, cookie: cookieCasa } })).codigo, 200, "the other household's session goes on");
  const apagar = correr("apagar");
  assert.equal(apagar.status, 1);
  assert.match(apagar.stdout, /lista de instalaciones/);
  assert.equal(f.leer(), "", "no launchd, listener or Serve call was made without a row");
});

test("the board door is one per Mac: a receiver of another checkout is not ours to report, stop or unpublish, but this checkout's previous relative command is", () => {
  const SERVE = `case "$*" in "serve status --json") echo '{"TCP":{"8095":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8095":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8095"}}}}}' ;; *) exit 0 ;; esac`;
  const correr = (nombre, ps, cwd, sub, exe = "node") => {
    const f = aparatosFalsos(nombre, { lsof: `case "$*" in *-Fn*) echo "n${cwd}" ;; *) echo 999999 ;; esac`, ps: `case "$*" in *comm=*) echo ${exe} ;; *) echo "${ps}" ;; esac`, launchctl: "exit 113", tailscale: SERVE });
    const datos = join(TMP, `tablero-${nombre}`);
    mkdirSync(datos, { recursive: true });
    const r = spawnSync("bash", [join(RAIZ, "ops", "tablero.sh"), sub], { cwd: RAIZ, encoding: "utf8", timeout: 60000,
      env: { ...process.env, PATH: `${f.bin}:${process.env.PATH}`, FC_LISTA_INSTALACIONES: vacio, FC_LAUNCHAGENTS: join(TMP, `agentes-${nombre}`),
        FC_TABLERO_DIR: join(datos, "tablero"), FC_TABLERO_LOG: join(datos, "tablero.log"), HOME: TMP } });
    return { r, f };
  };
  const otro = correr("tablero-otro", "node /otra/carpeta/scripts/onboarding-formulario.mjs --tablero --puerto 8095", "/otra/carpeta", "estado");
  assert.match(otro.r.stdout, /OCUPADO POR OTRO/);
  assert.doesNotMatch(otro.r.stdout, /ENCENDIDO|COLGANTE/);
  const apagar = correr("tablero-otro-apagar", "node /otra/carpeta/scripts/onboarding-formulario.mjs --tablero --puerto 8095", "/otra/carpeta", "apagar");
  assert.equal(apagar.r.status, 1);
  assert.doesNotMatch(apagar.f.leer(), /serve --http=8095 off/, "the other installation's Serve rule stays");
  const calleOtra = (nombre) => aparatosFalsos(nombre, { lsof: "exit 1", ps: "exit 1", launchctl: "exit 113",
    tailscale: `case "$*" in "serve status --json") echo '{"TCP":{"8095":{"HTTP":true}},"Web":{"mac-sint.tail0000.ts.net:8095":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:9999"}}}}}' ;; *) exit 0 ;; esac` });
  const sinOyente = calleOtra("tablero-serve-otro-destino");
  const datosSerie = join(TMP, "tablero-serve-otro-destino-datos");
  mkdirSync(datosSerie, { recursive: true });
  const apagadoOtro = spawnSync("bash", [join(RAIZ, "ops", "tablero.sh"), "apagar"], { cwd: RAIZ, encoding: "utf8", timeout: 60000,
    env: { ...process.env, PATH: `${sinOyente.bin}:${process.env.PATH}`, FC_LISTA_INSTALACIONES: vacio, FC_LAUNCHAGENTS: join(TMP, "agentes-serve-otro"),
      FC_TABLERO_DIR: join(datosSerie, "tablero"), FC_TABLERO_LOG: join(datosSerie, "tablero.log"), HOME: TMP } });
  assert.doesNotMatch(sinOyente.leer(), /serve --http=8095 off/, "a rule that sends the board port somewhere else is not removed, even with nobody listening");
  assert.notEqual(apagadoOtro.status, 0);
  const relativo = correr("tablero-relativo", "node scripts/onboarding-formulario.mjs --tablero --puerto 8095", RAIZ.replace(/\/$/, ""), "estado");
  assert.doesNotMatch(relativo.r.stdout, /OCUPADO POR OTRO/, "the receiver the previous version started from this checkout is ours");
  const otroVolumen = correr("tablero-otro-volumen", `node /Volumes/otro${RAIZ.replace(/\/$/, "")}/scripts/onboarding-formulario.mjs --tablero --puerto 8095`, "/otra/carpeta", "estado");
  assert.match(otroVolumen.r.stdout, /OCUPADO POR OTRO/, "a copy on another volume whose path ends like this checkout's is not this checkout");
  const absolutoOtraCarpeta = correr("tablero-absoluto-otro-cwd", `node ${RAIZ.replace(/\/$/, "")}/scripts/onboarding-formulario.mjs --tablero --puerto 8095`, "/otra/carpeta", "estado");
  assert.match(absolutoOtraCarpeta.r.stdout, /OCUPADO POR OTRO/, "the absolute command counts only when the process also runs from this checkout");
  const otroPrograma = correr("tablero-otro-programa", `node ${RAIZ.replace(/\/$/, "")}/scripts/onboarding-formulario.mjs --tablero --puerto 8095`, RAIZ.replace(/\/$/, ""), "estado", "ruby");
  assert.match(otroPrograma.r.stdout, /OCUPADO POR OTRO/, "this checkout's script name and folder are not enough: the program must be node");
  const envuelto = correr("tablero-envuelto", `strace -f node ${RAIZ.replace(/\/$/, "")}/scripts/onboarding-formulario.mjs --tablero --puerto 8095`, RAIZ.replace(/\/$/, ""), "estado");
  assert.match(envuelto.r.stdout, /OCUPADO POR OTRO/, "a command that merely contains ours is not the process we started");
  const ajeno = correr("tablero-relativo-ajeno", "node scripts/onboarding-formulario.mjs --tablero --puerto 8095", "/otra/carpeta", "estado");
  assert.match(ajeno.r.stdout, /OCUPADO POR OTRO/, "the same relative command from another folder is not ours");
});

test("«Aparatos» takes a listener for the door's receiver only when it runs this copy's own script", async () => {
  const corre = (comando) => async (programa) => ({ stdout: programa === "lsof" ? "4242\n" : `${comando}\n` });
  const propio = await puertaDelHogar(corre(`node ${RAIZ}scripts/onboarding-formulario.mjs --hogar --tailnet-host ${HOST}`), 8194);
  assert.equal(propio.estado, "encendida");
  const deOtraCopia = await puertaDelHogar(corre(`node /otra/carpeta/scripts/onboarding-formulario.mjs --hogar --tailnet-host ${HOST}`), 8194);
  assert.equal(deOtraCopia.estado, "ocupada", "another installation's receiver carries the same flag");
});

test("the Mac's list may not lie inside an installation, even when the list is empty or the installation is the filesystem root", () => {
  const dentro = join(TMP, "casa", "lista-dentro", "instalaciones.json");
  mkdirSync(join(TMP, "casa", "lista-dentro"), { recursive: true, mode: 0o700 });
  writeFileSync(dentro, "[]", { mode: 0o600 });
  assert.throws(() => instalacionDe(A, { ruta: dentro }), { motivo: "lista-dentro-de-un-hogar" });
  mkdirSync(join(TMP, "vacia"), { mode: 0o700 });
  writeFileSync(join(TMP, "vacia", "instalaciones.json"), "[]", { mode: 0o600 });
  assert.throws(() => instalacionDe("/", { ruta: join(TMP, "vacia", "instalaciones.json") }), { motivo: "lista-dentro-de-un-hogar" });
});

test("a list that cannot be read leaves «Aparatos» with the door unknown, and the confirmation names the row's own port", async () => {
  const rota = join(TMP, "rota-aparatos", "instalaciones.json");
  mkdirSync(join(TMP, "rota-aparatos"), { mode: 0o700 });
  writeFileSync(rota, "{no es json", { mode: 0o600 });
  const config = configuracionDe(B);
  process.env.FC_LISTA_INSTALACIONES = rota;
  try {
    const deps = aparatos.depsDeAparatos({ raiz: B });
    assert.equal((await deps.puerta()).estado, "desconocida");
    guardarPersonas(config.dir, [{ login: CUENTA, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
    const v = await aparatos.ver({ dir: config.dir, deps });
    assert.equal(v.lista, "ok", "the people and their paired phones are still listed");
  } finally { process.env.FC_LISTA_INSTALACIONES = LISTA; }
  const base = { puerta: { estado: "apagada", programa: null }, comando: "", personas: [], lista: "ok", cuentaPropia: null, dispositivos: [], emparejamiento: null };
  const html = (puertoHogar) => String(paginaAparatos({ aparatos: { ...base, puertoHogar, confirmar: { tipo: "encender" } } }));
  assert.match(html(8194), /en el puerto 8194,/);
  assert.match(html(8094), /en el puerto 8094,/);
});

test("the panel: the other row's door is not managed from this window, and another household's junta counts before «nothing leaves»", () => {
  const base = { agentes: [{ id: "junta", estado: "apagado" }], bitacora: [], oferta: null, puerta: "apagada", puerta2: "apagada", tablero: "apagada", tableroUso: [], fila: 1, dispositivos: [] };
  const fila = (f, id) => filasDeSalidas(f, REGISTRO_DE_SALIDAS).find((x) => x.id === id);
  assert.equal(fila(base, "puerta-del-hogar").cambio.ruta, "/aparatos");
  assert.notEqual(fila(base, "puerta-del-hogar-2").cambio.ruta, "/aparatos");
  assert.match(fila(base, "puerta-del-hogar-2").cambio.texto, /otro hogar de esta Mac/);
  assert.equal(fila({ ...base, fila: 2 }, "puerta-del-hogar-2").cambio.ruta, "/aparatos");
  assert.equal(fila({ ...base, juntasAjenas: ["apagado"] }, "asesor").estado, "a-peticion");
  assert.equal(fila({ ...base, juntasAjenas: ["encendido"] }, "asesor").estado, "encendida");
  assert.equal(fila({ ...base, juntasAjenas: ["desconocido"] }, "asesor").estado, "desconocida");
});

test("the replay of a postponed notice reads the days from the plist its own installation installed", () => {
  const agentes = mkdtempSync(join(TMP, "agentes-"));
  const plist = (dias) => `<?xml version="1.0"?><plist version="1.0"><dict><key>ProgramArguments</key><array><string>/x/node</string><string>/x/scripts/avisos.mjs</string><string>--dias</string><string>${dias}</string></array></dict></plist>`;
  writeFileSync(join(agentes, "com.finanzas-control.avisos.plist"), plist(5));
  writeFileSync(join(agentes, "com.finanzas-control.2.avisos.plist"), plist(9));
  assert.equal(diasDelAviso({ FC_LAUNCHAGENTS: agentes }, A), 5);
  assert.equal(diasDelAviso({ FC_LAUNCHAGENTS: agentes }, B), 9);
});

// Intent: the captain chose to keep the three two-household journeys in the automatic tests (review of the two-installation change).
// Observer: a person with one browser holding both households' cookies. Resources: two invented households, two door processes on
// ephemeral ports, the stateful launchctl/Serve/lsof stand-ins above; no Tailscale, launchd or account of the Mac. Cost: a few seconds.
// Limit: whois is a fixed synthetic node and the ports are ephemeral; cookies, sessions, enrolment and the household's name are the door's own.
/** One request to a door as the Tailscale proxy delivers it: loopback peer, the household's own host and port in the headers. */
const pedirPuerta = (hijo, fila, { metodo = "GET", ruta, cookies = "", cuerpo = null }) => new Promise((ok, mal) => {
  const datos = cuerpo === null ? null : new URLSearchParams(cuerpo).toString();
  const req = httpRequest({ host: "127.0.0.1", port: hijo.puerto, method: metodo, path: ruta, headers: {
    host: `${HOST}:${fila.puertoHogar}`, origin: `http://${HOST}:${fila.puertoHogar}`, "tailscale-user-login": CUENTA, "x-forwarded-for": "100.64.0.2",
    ...(cookies ? { cookie: cookies } : {}), ...(datos === null ? {} : { "content-type": "application/x-www-form-urlencoded", "content-length": Buffer.byteLength(datos) }) } }, (res) => {
    const trozos = [];
    res.on("data", (c) => trozos.push(c));
    res.on("end", () => ok({ codigo: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos).toString("utf8") }));
  });
  req.on("error", mal);
  req.end(datos);
});
const MANIFIESTO = "/manifest.webmanifest";

/** The window's own route: the page «Aparatos» answers an «emparejar» request with, QR and entry address included. */
const paginaDeEmparejar = async (raiz) => {
  const ctx = { raiz, aparatos: { puerta: async () => ({ estado: "encendida", host: HOST }), sortear: () => "ABCD-EFGH-JKLM" } };
  const r = await RUTEO_APARATOS[`POST ${RUTAS.aparatosEmparejar}`](null, { ctx, cuerpo: { persona: "titular", confirmar: "1" } });
  assert.equal(r.codigo, 200, r.cuerpo);
  const entrada = /<code>(http:\/\/[^<]+)<\/code>/.exec(r.cuerpo)?.[1];
  return { pagina: r.cuerpo, entrada: entrada ? new URL(entrada) : null };
};

// Intent: the captain chose to keep the three two-household journeys in the automatic tests (review of the two-installation change):
// installing the second household and switching it off normally while the first one's phone, already paired, goes on; the QR read from
// the served «Aparatos» page; and the name each household's authorized page and manifest carry.
test("journey: with the first household's phone already paired, installing the second door and switching it off normally leaves the first's session, name and publication alone", async (t) => {
  const m = maquinaConDosPuertas(t, { instalable: true });
  const casa = instalacionDe(A), padres = instalacionDe(B);
  for (const r of [A, B]) guardarPersonas(configuracionDe(r).dir, personas);
  mkdirSync(join(B, "data"), { recursive: true, mode: 0o700 });
  writeFileSync(join(B, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v2.0", commit: "a".repeat(40) } }), { mode: 0o600 });
  const jar = new Map();
  const guardar = (r) => { for (const c of [].concat(r.cabeceras["set-cookie"] ?? [])) { const [n, v] = c.split(";")[0].split("="); jar.set(n, v); } };
  const galleta = () => [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
  const nombre = async (hijo, fila) => JSON.parse((await pedirPuerta(hijo, fila, { ruta: MANIFIESTO, cookies: galleta() })).cuerpo).name;
  // The QR of the window's «Aparatos» page names the household's own door; its link opens a generic entry page, and the code authorizes.
  const emparejar = async (fila, hijo, raiz) => {
    const { pagina, entrada } = await paginaDeEmparejar(raiz);
    assert.match(pagina, /<div class="ap-qr"><svg/, "the page serves the QR");
    assert.ok(entrada, "the page names the entry address next to the QR");
    assert.equal(entrada.port, String(fila.puertoHogar), "the entry address names the household's own door");
    // The code the QR carries, typed from the invented code, and the address of this household's own door; the served modules must be that matrix.
    const esperada = new URL(`http://${HOST}:${fila.puertoHogar}/entrar?codigo=abcd-efgh-jklm`);
    const modulos = (svg) => /<path d="([^"]*)"/.exec(svg)?.[1];
    const servida = modulos(/<div class="ap-qr">(<svg.*?<\/svg>)/s.exec(pagina)?.[1]);
    assert.ok(servida && servida.length > 100, "the page serves a QR matrix");
    assert.equal(servida, modulos(qrComoSvg(crearQR(esperada.href))), "the QR encodes the household's own door and the code");
    const deOtraFila = new URL(esperada.href); deOtraFila.port = String(FILAS_DE_HOGAR.find((f) => f.fila !== fila.fila).puertoHogar);
    assert.notEqual(servida, modulos(qrComoSvg(crearQR(deOtraFila.href))), "control: another row's address gives another matrix");
    const scan = await pedirPuerta(hijo, fila, { ruta: esperada.pathname + esperada.search });
    assert.equal(scan.codigo, 200, "the link the QR carries opens the entry page");
    assert.doesNotMatch(scan.cuerpo, /Padres|finco 2/, "the entry page is the same for every household");
    assert.equal((await pedirPuerta(hijo, fila, { ruta: MANIFIESTO })).codigo, 403, "before authorizing, the phone gets no manifest");
    const dentro = await pedirPuerta(hijo, fila, { metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "ABCD-EFGH-JKLM" } });
    assert.equal(dentro.codigo, 303, dentro.cuerpo);
    guardar(dentro);
  };
  const puertaCasa = await m.abrir(casa, casa.etiquetas.hogar, { cwd: A, real: A });
  await emparejar(casa, puertaCasa, A);
  assert.equal(await nombre(puertaCasa, casa), "finco");
  const cookieDeCasa = jar.get(casa.cookie);
  // Install the second door through the product's own script; launchd's stand-in starts the product's own wrapper, which publishes it.
  const esperarServicio = m.servicioReal(padres, B);
  const instalacion = m.iniciar(B, "instalar");
  await instalacion.pedido(padres.etiquetas.hogar);
  const puertaPadres = await esperarServicio();
  const instalada = await instalacion.termina;
  assert.equal(instalada.codigo, 0, instalada.salida + m.registroDelServicio());
  assert.match(instalada.salida, /hogar: instalado/);
  assert.match(m.llamadas(), new RegExp(`serve --bg --http=${padres.puertoHogar} http://127.0.0.1:${padres.puertoHogar}\\n`), "the wrapper itself published the second door");
  assert.equal(m.hay("serve", String(padres.puertoHogar)), true);
  assert.equal(jar.get(casa.cookie), cookieDeCasa);
  assert.equal(await nombre(puertaCasa, casa), "finco", "the first phone's original cookie still opens the first household after B was installed");
  assert.equal(m.hay("serve", String(casa.puertoHogar)), true, "installing the second door left the first one published");
  await emparejar(padres, puertaPadres, B);
  assert.deepEqual([...jar.keys()].sort(), [casa.cookie, padres.cookie].sort(), "one browser holds two differently named session cookies");
  assert.equal(await nombre(puertaPadres, padres), "finco 2 · Padres");
  // The normal switch-off: launchd's stand-in sends TERM and the wrapper takes its own Serve rule down.
  const r = m.correr(B, "apagar");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /apagado comprobado/);
  assert.equal(m.vivo(puertaPadres), false);
  assert.equal(m.hay("launchd", padres.etiquetas.hogar), false);
  assert.equal(m.hay("serve", String(padres.puertoHogar)), false, "stopping the job took the second door's own rule down");
  assert.match(m.llamadas(), new RegExp(`serve --http=${padres.puertoHogar} off\\n`), "the wrapper itself asked Tailscale to remove it");
  assert.doesNotMatch(m.llamadas(), new RegExp(`serve --http=${casa.puertoHogar} off`), "nothing asked to remove the first door's rule");
  assert.equal(m.hay("launchd", casa.etiquetas.hogar), true, "the first door's job stays loaded");
  assert.equal(m.hay("serve", String(casa.puertoHogar)), true, "the first door stays published");
  assert.equal(jar.get(casa.cookie), cookieDeCasa);
  assert.equal(await nombre(puertaCasa, casa), "finco", "the first phone's original cookie, never paired again, still opens the first household");
  await assert.rejects(pedirPuerta(puertaPadres, padres, { ruta: MANIFIESTO, cookies: galleta() }), "the second door no longer answers");
});

test("the authorized page of each household carries its own name and the entry page carries none", async (t) => {
  const m = maquinaConDosPuertas(t);
  const padres = instalacionDe(B);
  guardarPersonas(configuracionDe(B).dir, personas);
  const puerta = await m.abrir(padres, padres.etiquetas.hogar, { cwd: RAIZ.replace(/\/$/, ""), real: B, publicar: false });
  const { entrada } = await paginaDeEmparejar(B);
  const dentro = await pedirPuerta(puerta, padres, { metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "ABCD-EFGH-JKLM" } });
  assert.equal(dentro.codigo, 303);
  const galleta = [].concat(dentro.cabeceras["set-cookie"]).map((c) => c.split(";")[0]).join("; ");
  const entradaSinSesion = await pedirPuerta(puerta, padres, { ruta: entrada.pathname });
  assert.doesNotMatch(entradaSinSesion.cuerpo, /Padres|finco 2/);
  const autorizada = await pedirPuerta(puerta, padres, { ruta: "/", cookies: galleta });
  assert.match(autorizada.cuerpo, /finco 2 · Padres/, "the authorized HTML carries the household's name");
});

// Intent: a loaded service is unloaded only when its port is checked as free; a listener whose folder, program or command cannot be read
// keeps the service loaded (review of the two-installation change).
test("ops/hogar.sh instalar keeps a loaded service loaded when the port has a listener it cannot identify", async (t) => {
  const m = maquinaConDosPuertas(t, { instalable: true });
  const padres = instalacionDe(B);
  guardarPersonas(configuracionDe(B).dir, personas);
  mkdirSync(join(B, "data"), { recursive: true, mode: 0o700 });
  writeFileSync(join(B, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v2.0", commit: "a".repeat(40) } }), { mode: 0o600 });
  const desconocido = spawn("sleep", ["300"], { stdio: "ignore" });
  t.after(() => desconocido.kill("SIGKILL"));
  writeFileSync(join(m.estado, "launchd", padres.etiquetas.hogar), "");
  writeFileSync(join(m.estado, "escucha", String(padres.puertoHogar)), String(desconocido.pid));
  const r = m.correr(B, "instalar");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /no pude identificar como esta puerta/);
  assert.equal(m.hay("launchd", padres.etiquetas.hogar), true, "the loaded service stays loaded");
});

// Intent: the door's wrapper takes the second installation's own door port from its row (review of the two-installation change).
test("scripts/hogar-siempre.sh of the second installation probes and refuses its own door port, not the first row's", (t) => {
  const m = maquinaConDosPuertas(t, { instalable: true });
  const padres = instalacionDe(B);
  guardarPersonas(configuracionDe(B).dir, personas);
  mkdirSync(join(B, "data"), { recursive: true, mode: 0o700 });
  writeFileSync(join(B, "data", "version-instalada.json"), JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v2.0", commit: "a".repeat(40) } }), { mode: 0o600 });
  const otro = spawn("sleep", ["300"], { stdio: "ignore" });
  t.after(() => otro.kill("SIGKILL"));
  writeFileSync(join(m.estado, "escucha", String(padres.puertoHogar)), String(otro.pid));
  const r = spawnSync("bash", [join(RAIZ, "scripts", "hogar-siempre.sh")], { cwd: RAIZ, encoding: "utf8", timeout: 30000,
    env: { ...process.env, PATH: `${join(m.estado, "bin")}:${process.env.PATH}`, FC_RAIZ: B, FC_HOGAR_DIR: configuracionDe(B).dir, FC_LISTA_INSTALACIONES: LISTA, HOME: TMP } });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /puerto ocupado; no se publica/);
});
