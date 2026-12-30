// FINC-379, part instalacion-por-hogar: one Mac holds one finco installation per household and no file, port, launchd label or
// cookie name of one belongs to the other. Row 1 keeps today's names (paired phones, the «Gasto» shortcut and the iPhone app
// name them); the literals below are typed on purpose and are the only place that pins them.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { FILAS_DE_HOGAR, instalacionDe, nombreWebDe, registrarInstalacion, rutaDeLaLista } from "./instalaciones-hogar.mjs";
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, abrirEnrolamiento } from "./hogar-disco.mjs";
import { conNombreWeb } from "./identidad-instalable.mjs";
import { aparatos } from "./acciones/aparatos.mjs";
import { REGISTRO_DE_SALIDAS, filasDeSalidas } from "./app-local/salidas-de-la-mac.mjs";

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
  assert.equal(instalacionDe(SIN_ENTRADA, { ruta: LISTA }).cookie, "hogar_sesion");
  assert.equal(instalacionDe(A).puertoApp, 8096);
});

test("row 2 is 8194 and 8196 with its own cookie, labels and window log, and nothing in common with row 1", () => {
  const dos = instalacionDe(B);
  assert.equal(dos.puertoHogar, 8194);
  assert.equal(dos.puertoApp, 8196);
  assert.equal(dos.cookie, "hogar_sesion_2");
  assert.equal(dos.etiquetas.hogar, "com.finanzas-control.2.hogar");
  assert.equal(dos.ventana, "finco-2.log");
  assert.deepEqual(compartidos(instalacionDe(A), dos), []);
});

/** Every name of two rows that is the same on both. The falsifier below proves this can see a clash. */
function compartidos(a, b) {
  const nombres = (x) => Object.entries({ puertoHogar: x.puertoHogar, puertoApp: x.puertoApp, cookie: x.cookie, ventana: x.ventana,
    ...Object.fromEntries(Object.entries(x.etiquetas).map(([k, v]) => [`etiqueta-${k}`, v])) });
  const delOtro = new Set(nombres(b).map(([, v]) => v));
  return nombres(a).filter(([, v]) => delOtro.has(v)).map(([k]) => k);
}

test("falsifier: a row 2 that reuses any of row 1's names is seen by the comparison", () => {
  const uno = instalacionDe(A);
  for (const campo of ["puertoHogar", "puertoApp", "cookie", "ventana"]) {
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
  assert.equal(statSync0600(otra), true);
  assert.equal(LISTA.startsWith(A + sep) || LISTA.startsWith(B + sep), false);
  assert.equal(JSON.parse(readFileSync(LISTA, "utf8")).every((e) => Object.keys(e).sort().join() === "carpeta,fila,nombre"), true);
});
const statSync0600 = (f) => (spawnSync("stat", ["-c", "%a", f], { encoding: "utf8" }).stdout.trim() === "600");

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
  const rutas = (c) => [c.raiz, c.datos, c.local, c.dir, ...Object.values(c.rutas).filter((r) => typeof r === "string" && r.startsWith(c.raiz))];
  for (const x of rutas(casa)) for (const y of rutas(padres)) {
    assert.ok(x !== y && !x.startsWith(y + sep) && !y.startsWith(x + sep), `${x} and ${y} overlap`);
  }
});

test("each door judges only its own cookie name: row 2's session, sent under row 1's name, opens nothing", async () => {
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
  const deps = { puerta: async () => ({ estado: "encendida", host: HOST }), puertoHogar: instalacionDe(B).puertoHogar, ahora: () => new Date("2026-10-06T18:00:00Z"), sortear: () => "ABCD-EFGH-JKLM" };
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
