// Falsador P2. HTTP/procesos se ejercitan sólo con servicios y personas falsos.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, chmodSync, rmSync, existsSync, symlinkSync, copyFileSync, renameSync, lstatSync, readlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, basename, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { request } from "node:http";
import { createServer } from "node:net";
import { once } from "node:events";

// Raíz de candados PROPIA de este archivo (recibo 0404): el servicio hijo la hereda por
// entorno y el candado tomado en la prueba lo ve; la raíz real queda intocable.
process.env.FC_CANDADOS_RAIZ = mkdtempSync(join(tmpdir(), "hogar-candados-"));
after(() => rmSync(process.env.FC_CANDADOS_RAIZ, { recursive: true, force: true }));
import { configuracionHogar, crearManejadorHogar } from "./hogar-receptor.mjs";
import { guardarPersonas, leerPersonas, abrirEnrolamiento, rutasDePersona, COOKIE_HOGAR, revocarHogar } from "./hogar-disco.mjs";
import { leerSesiones, escribirSesiones } from "./sesiones-disco.mjs";
import { CLASES_POR_RUTA } from "./rutas-hogar.mjs";
import { TOPE_DEL_CUERPO } from "./recepcion-pdf.mjs";
import { TOPE_DE_LA_CAJA } from "./caja-del-libro.mjs";
import { contextoDelHogar, iniciarLibro, simular, aplicar, leerLibro } from "./libro-disco.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { listarPuntos, verificarPunto } from "./restauracion-disco.mjs";
import { openLedger } from "./ledger.mjs";
import { crearStubs, perilla, NOMBRE_SINT, CUENTA_SINT } from "../../tests/herramientas/stubs-tablero.mjs";
import { sembrarHogar } from "../../tests/fixtures/tablero-hogar/sembrar.mjs";
import { listaDelPaquete } from "./instalador-lista.mjs";
import { buildManifest, MANIFEST_IN_FOLDER, MANIFEST_IN_PACKAGE } from "./app-code-manifest.mjs";
import { conciliarRegistro } from "./version-paquete-estado.mjs";
import { fileURLToPath, pathToFileURL } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)).replace(/\/$/, "");
const PAREJA = "pareja@ejemplo.invalid";
const personas = (rol = "lectura") => [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" },
  { login: PAREJA, persona: "pareja", nombre: "Pareja sintética", rol }];
const escribir = (f, t, modo = 0o600) => { mkdirSync(join(f, ".."), { recursive: true, mode: 0o700 }); writeFileSync(f, t, { mode: modo }); assert.equal(readFileSync(f, "utf8"), t); };
const json = (f, v) => escribir(f, JSON.stringify(v));
const CENTINELA = "DETALLE-CENTINELA-SINTETICO";

// La puerta escucha en el 8094 fijo y no tiene costura para otro puerto (docs/modo-hogar.md); en una Mac con la puerta
// real encendida ese puerto está tomado. Las pruebas que arrancan la puerta corren sobre una COPIA del árbol con el 8094
// cambiado por un puerto libre, y nada más. La copia lleva sólo lo que git sigue o no ignora: jamás data/.
async function puertoLibre() {
  const s = createServer(); s.listen(0, "127.0.0.1"); await once(s, "listening");
  const { port } = s.address(); s.close(); await once(s, "close");
  return port;
}
function arbolConPuerto(puerto) {
  const copia = mkdtempSync(join(tmpdir(), "fc-hogar-arbol-"));
  const lista = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(lista.status, 0, lista.stderr);
  for (const ruta of lista.stdout.split("\0")) {
    // `--cached` también nombra lo que se borró del árbol de trabajo y aún no se confirma.
    if (!ruta || !existsSync(join(RAIZ, ruta))) continue;
    const destino = join(copia, ruta);
    mkdirSync(dirname(destino), { recursive: true });
    // git tracks a link as the link (`.claude/skills`); copyFileSync would follow it and fail on the folder.
    if (lstatSync(join(RAIZ, ruta)).isSymbolicLink()) {
      symlinkSync(readlinkSync(join(RAIZ, ruta)), destino);
      continue;
    }
    copyFileSync(join(RAIZ, ruta), destino);
    if (!/\.(mjs|sh)$/.test(ruta)) continue;
    const texto = readFileSync(destino, "utf8");
    if (/\b8094\b/.test(texto)) writeFileSync(destino, texto.replace(/\b8094\b/g, String(puerto)));
  }
  return copia;
}
const PUERTO = await puertoLibre();
const COPIA = arbolConPuerto(PUERTO);
after(() => rmSync(COPIA, { recursive: true, force: true }));
const PROPIA = `http://127.0.0.1:${PUERTO}`;
const { COMANDO_DE_LA_PUERTA, aparatos, puertaDelHogar, nombreDeLaTailnet } = await import(pathToFileURL(join(COPIA, "scripts/lib/acciones/aparatos.mjs")).href);

async function fixture(t, { semilla = false } = {}) {
  const raiz = mkdtempSync(join(tmpdir(), "fc-hogar-"));
  const limpiezas = [];
  t.after(async () => {
    // Los stubs sobreviven hasta haber detenido TODOS sus procesos; borrarlos
    // primero dejaría que PATH encontrase un ejecutable real del anfitrión.
    for (const limpiar of limpiezas) await limpiar();
    rmSync(raiz, { recursive: true, force: true });
    assert.equal(existsSync(raiz), false);
  });
  const config = configuracionHogar({ hogar: true, raiz, "tailnet-host": NOMBRE_SINT });
  mkdirSync(config.datos, { mode: 0o700 });
  guardarPersonas(config.dir, personas());
  if (semilla) await sembrarHogar(config.rutas.db, { raiz: RAIZ });
  const ahora = new Date("2026-10-06T18:00:00Z");
  let nodo = { id: "nodo-sint", login: PAREJA };
  const quienEs = () => nodo;
  let despachos = 0, contexto;
  const manejador = crearManejadorHogar({ config, apagar() {}, quienEs, reloj: () => ahora,
    version() {}, despachar: (p) => { despachos++; contexto = p.ctx; return { codigo: 200, cuerpo: CENTINELA }; } });
  const cabeceras = { host: `${NOMBRE_SINT}:8094`, origin: `http://${NOMBRE_SINT}:8094`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const pedir = (extra = {}) => manejador({ metodo: "GET", ruta: "/gasto", remoto: "127.0.0.1", cabeceras, ...extra });
  const enrolar = async () => {
    abrirEnrolamiento(config.dir, "pareja", "CODIGO-SINTETICO", ahora);
    const r = await pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" } });
    assert.equal(r.codigo, 303);
    cabeceras.cookie = r.cabeceras["set-cookie"].split(";")[0];
    return cabeceras.cookie;
  };
  return { config, pedir, cabeceras, enrolar, ahora, limpiezas, nodo: (n) => { nodo = n; }, despachos: () => despachos, contexto: () => contexto };
}

test("H1/H4: banderas incompatibles, pares y rutas fuera del punto se niegan", () => {
  for (const extra of [{ app: true }, { tablero: true }, { html: "/tmp/x" }, { espera: 60 }, { montos: true }, { entrada: "/tmp/x" }, { db: "/tmp/x" }, { db: "/tmp/x", store: "/tmp/y" }, { "tailnet-host": "" }, { puerto: "NaN" }]) {
    assert.throws(() => configuracionHogar({ hogar: true, "tailnet-host": NOMBRE_SINT, ...extra }));
  }
});

test("H3–H5: canal, Host, Origin, identidad y cookie antes de cualquier detalle", async (t) => {
  const f = await fixture(t);
  for (const cambio of [
    { remoto: "100.64.0.2" }, { cabeceras: { ...f.cabeceras, host: "127.0.0.1:8094" } },
    { cabeceras: { ...f.cabeceras, origin: "null" } }, { cabeceras: { ...f.cabeceras, origin: "https://ajeno.invalid" } },
    { cabeceras: { ...f.cabeceras, "tailscale-user-login": undefined } }, { cabeceras: { ...f.cabeceras, "tailscale-user-login": "ajeno@ejemplo.invalid" } },
    { cabeceras: { ...f.cabeceras, cookie: "sesion=prestada; tablero_sesion=prestada" } },
  ]) { const r = await f.pedir(cambio); assert.equal(r.codigo, 403); assert.ok(!r.cuerpo.includes(CENTINELA)); }
  assert.equal(f.despachos(), 0);
  const cookie = await f.enrolar();
  assert.match(cookie, new RegExp(`^${COOKIE_HOGAR}=`));
  assert.equal((await f.pedir()).cuerpo, CENTINELA);
  assert.match(f.contexto().quien, /^pareja:d-[0-9a-f]+$/);
  assert.equal(f.contexto().via, "hogar");
  const ruta = rutasDePersona(f.config.dir, "pareja").sesiones;
  const texto = readFileSync(ruta, "utf8");
  assert.ok(!texto.includes(cookie.split("=")[1]));
  assert.ok(!existsSync(rutasDePersona(f.config.dir, "pareja").ventana));
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "CODIGO-SINTETICO" } })).codigo, 403);
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/salir", cabeceras: { ...f.cabeceras, origin: undefined } })).codigo, 403);
});

// The bug it guards: the phone's «Por decidir» board drew the process clock's day while its door ran on a fixed one.
test("the door hands the app its own clock: a page's «hoy» and «ahora» are the door's, not the process clock's", async (t) => {
  const f = await fixture(t);
  await f.enrolar();
  assert.equal((await f.pedir()).cuerpo, CENTINELA);
  assert.equal(f.contexto().hoy, "2026-10-06");
  assert.equal(f.contexto().ahora.toISOString(), "2026-10-06T18:00:00.000Z");
});

test("H5: nodo/login/persona, whois fallido, caducidad y revocación inmediata", async (t) => {
  const f = await fixture(t);
  await f.enrolar();
  assert.equal((await f.pedir({ cabeceras: { ...f.cabeceras, "tailscale-user-login": CUENTA_SINT } })).codigo, 403);
  assert.equal((await f.pedir({ cabeceras: { ...f.cabeceras, "x-forwarded-for": "100.64.0.3" } })).motivo, "dispositivo-distinto");
  f.nodo(null);
  assert.equal((await f.pedir()).motivo, "nodo-desconocido");
  f.nodo({ id: "nodo-sint", login: CUENTA_SINT });
  assert.equal((await f.pedir()).motivo, "nodo-desconocido");
  f.nodo({ id: "nodo-sint", login: PAREJA });
  assert.equal((await f.pedir()).codigo, 200);
  const ruta = rutasDePersona(f.config.dir, "pareja").sesiones;
  const copia = leerSesiones(ruta).sesiones;
  escribirSesiones(ruta, copia.map((s) => ({ ...s, ultima_vez: "2026-01-01T00:00:00Z" })));
  assert.equal((await f.pedir()).motivo, "sesion-caducada");
  escribirSesiones(ruta, copia.map((s) => ({ ...s, vence: "2026-01-01T00:00:00Z" })));
  assert.equal((await f.pedir()).motivo, "sesion-caducada");
  escribirSesiones(ruta, copia);
  f.nodo({ id: "otro-nodo", login: PAREJA });
  assert.equal((await f.pedir()).motivo, "nodo-cambio");
  assert.equal((await f.pedir()).motivo, "sesion-revocada");
  await f.enrolar();
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/salir" })).codigo, 303);
  assert.equal((await f.pedir()).motivo, "sesion-revocada");
});

test("H5/H6: tres fallos sólo cierran ventana, dos aparatos separados y candado de revocación", async (t) => {
  const f = await fixture(t);
  abrirEnrolamiento(f.config.dir, "pareja", "BUENO", f.ahora);
  for (let i = 0; i < 3; i++) assert.equal((await f.pedir({ metodo: "POST", ruta: "/entrar", cuerpo: { codigo: "MALO" } })).codigo, 403);
  const uno = await f.enrolar();
  // El segundo aparato es otro navegador: no trae la cookie del primero.
  delete f.cabeceras.cookie;
  const dos = await f.enrolar();
  assert.notEqual(uno, dos);
  const ruta = rutasDePersona(f.config.dir, "pareja").sesiones;
  const ss = leerSesiones(ruta).sesiones;
  assert.equal(ss.length, 2);
  revocarHogar(f.config.dir, "pareja", ss[1].id, f.ahora);
  assert.equal((await f.pedir()).motivo, "sesion-revocada");
  f.cabeceras.cookie = uno;
  assert.equal((await f.pedir()).codigo, 200);
  const c = tomarCandados([ruta], { quien: "titular", dispositivo: "mac" });
  try { assert.equal((await f.pedir()).motivo, "sesiones-no-disponibles"); } finally { c.liberar(); }
  assert.equal((await f.pedir()).codigo, 200);
});

test("H6–H8: cada ruta reservada forjada da 403 y cero despacho; roles se releen", async (t) => {
  const f = await fixture(t);
  await f.enrolar();
  guardarPersonas(f.config.dir, personas("escritura"));
  const antes = f.despachos();
  const huella = readFileSync(join(f.config.dir, "personas.json"), "utf8");
  for (const [clave, clase] of Object.entries(CLASES_POR_RUTA)) {
    if (!["solo-capitan", "solo-mac"].includes(clase)) continue;
    const [metodo, ruta] = clave.split(" ");
    const r = await f.pedir({ metodo, ruta, cuerpo: { accion: "quitar", quien: "titular", rol: "capitan" } });
    assert.equal(r.codigo, 403, clave);
    assert.ok(!r.cuerpo.includes(CENTINELA));
  }
  assert.equal(f.despachos(), antes);
  assert.equal(readFileSync(join(f.config.dir, "personas.json"), "utf8"), huella);
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/registro/baja/simular", cuerpo: { accion: "retirar" } })).codigo, 200);
  guardarPersonas(f.config.dir, personas());
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/registro/baja/simular", cuerpo: { accion: "retirar" } })).codigo, 403);
  guardarPersonas(f.config.dir, [personas()[0]]);
  assert.equal((await f.pedir()).codigo, 403);
  guardarPersonas(f.config.dir, personas());
  chmodSync(join(f.config.dir, "personas.json"), 0o644);
  assert.equal((await f.pedir()).codigo, 403);
});

test("H9–H11: antes de guardar se verifica punto diario; una versión no aprobada niega", async (t) => {
  const f = await fixture(t, { semilla: true });
  await f.enrolar();
  guardarPersonas(f.config.dir, personas("escritura"));
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/pagos/guardar" })).codigo, 200);
  const puntos = listarPuntos({ raizDatos: f.config.datos });
  assert.equal(puntos.length, 1);
  verificarPunto({ raizDatos: f.config.datos, id: puntos[0].id });
  assert.equal((await f.pedir({ metodo: "POST", ruta: "/pagos/guardar" })).codigo, 200);
  assert.equal(listarPuntos({ raizDatos: f.config.datos }).length, 1);
  const bloqueado = crearManejadorHogar({ config: f.config, apagar() {}, quienEs: () => ({ id: "nodo-sint", login: PAREJA }), reloj: () => f.ahora });
  assert.equal((await bloqueado({ metodo: "POST", ruta: "/pagos/guardar", cuerpo: {}, cabeceras: f.cabeceras, remoto: "127.0.0.1" })).codigo, 409);
});

// Stubs nuevos viven ANTES de todo binario real y también llegan al plist.
function stubsDelHogar(dir) {
  const stubs = crearStubs(dir);
  const ejecutar = (n, texto) => { escribir(join(stubs.bin, n), texto, 0o755); chmodSync(join(stubs.bin, n), 0o755); };
  for (const n of ["security", "op"]) ejecutar(n, "#!/bin/sh\necho credential-stub-invoked >&2\nexit 99\n");
  // whois refleja a la propietaria para su IP, sin cambiar el stub común del 8095.
  const ts = readFileSync(join(stubs.bin, "tailscale"), "utf8");
  escribir(join(stubs.bin, "tailscale"), ts.replace('ip="$3"', `ip="$3"\n    cuenta="${CUENTA_SINT}"; [ "$ip" = 100.64.0.2 ] && cuenta="${PAREJA}"`).replace(`"UserProfile":{"LoginName":"${CUENTA_SINT}"}`, '"UserProfile":{"LoginName":"%s"}').replace('"$id" "$id" "$id"', '"$id" "$id" "$id" "$cuenta"'), 0o755);
  return { stubs, ejecutar };
}

// `semilla: false` leaves the household without its finances' ledger, so a test can start a shared book in it.
async function servicio(t, { semilla = true } = {}) {
  const f = await fixture(t, { semilla });
  const { stubs, ejecutar } = stubsDelHogar(join(f.config.raiz, "stubs"));
  // El wrapper de git sólo modela lecturas locales del guard V3.
  const sha = "a".repeat(40);
  ejecutar("git", `#!/bin/sh\ncase "$1" in\ncat-file) echo tag;;\nrev-parse) echo ${sha};;\nstatus) exit 0;;\n*) exit 99;;\nesac\n`);
  json(join(f.config.datos, "version-instalada.json"), { formato: 1, fase: "instalada", actual: { version: "v2.0", commit: sha } });
  const env = { ...process.env, PATH: `${stubs.bin}:${process.env.PATH}`, HOME: join(f.config.raiz, "home"), FC_RAIZ: f.config.raiz,
    FC_HOGAR_DIR: f.config.dir, FC_HOGAR_LOG: join(f.config.raiz, "hogar.log"), FC_LAUNCHAGENTS: join(f.config.raiz, "agentes"), FC_REGISTRO_ESCRITURA: join(f.config.datos, "invocaciones-escritura.log") };
  const ops = (...a) => spawnSync("bash", ["ops/hogar.sh", ...a], { cwd: COPIA, env, encoding: "utf8", timeout: 45000 });
  f.limpiezas.push(() => ops("apagar"));
  const cli = (args, input) => spawnSync(process.execPath, ["scripts/hogar.mjs", ...args, "--dir", f.config.dir], { cwd: COPIA, env, input, encoding: "utf8" });
  const cabeceras = { ...f.cabeceras, host: `${NOMBRE_SINT}:${PUERTO}`, origin: `http://${NOMBRE_SINT}:${PUERTO}` };
  const http = (ruta, { metodo = "GET", cuerpo, cabeceras: estas = cabeceras } = {}) => new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: ruta, method: metodo, headers: { "content-type": "application/x-www-form-urlencoded", ...estas } }, (s) => {
      let cuerpo = ""; s.on("data", (b) => { cuerpo += b; }); s.on("end", () => ok({ codigo: s.statusCode, cuerpo, cabeceras: s.headers }));
    });
    r.on("error", no); r.end(metodo === "POST" && cuerpo ? new URLSearchParams(cuerpo).toString() : "");
  });
  return { ...f, cabeceras, stubs, env, ops, cli, http };
}

test("H14: launchd falso, centinela, todas las rutas reservadas, autor, candado, apagado y desinstalación", async (t) => {
  const f = await servicio(t);
  const r = f.ops("instalar");
  assert.equal(r.status, 0, r.stdout + r.stderr + (existsSync(f.env.FC_HOGAR_LOG) ? readFileSync(f.env.FC_HOGAR_LOG, "utf8") : ""));
  assert.equal((await f.http("/gasto")).codigo, 403);
  const alta = f.cli(["enrolar", "pareja"]);
  assert.equal(alta.status, 0);
  const codigo = /CÓDIGO DE ENROLAMIENTO:\s+([A-Z0-9-]+)/.exec(alta.stdout)[1];
  const entrada = await f.http("/entrar", { metodo: "POST", cuerpo: { codigo } });
  assert.equal(entrada.codigo, 303);
  assert.match(entrada.cabeceras["set-cookie"][0], /HttpOnly; SameSite=Strict/);
  f.cabeceras.cookie = entrada.cabeceras["set-cookie"][0].split(";")[0];
  const gasto = await f.http("/gasto?p=mes&mes=2026-09");
  assert.equal(gasto.codigo, 200);
  assert.ok(gasto.cuerpo.includes("Tu gasto"));
  for (const h of ["cache-control", "referrer-policy", "x-content-type-options", "content-security-policy"]) assert.ok(gasto.cabeceras[h]);
  assert.equal(f.cli(["rol", "pareja", "escritura"]).status, 0);
  const recursos = Object.values(f.config.rutas).filter((r) => r && existsSync(r)).map((r) => [r, readFileSync(r)]);
  for (const [clave, clase] of Object.entries(CLASES_POR_RUTA)) {
    if (!["solo-capitan", "solo-mac"].includes(clase)) continue;
    const [metodo, ruta] = clave.split(" ");
    assert.equal((await f.http(ruta, { metodo, cuerpo: { accion: "quitar" } })).codigo, 403, clave);
  }
  for (const [ruta, bytes] of recursos) assert.ok(readFileSync(ruta).equals(bytes), "una ruta reservada cambió un recurso");
  // Mismo acto y CLI hijo que la app de la Mac, autor del receptor.
  const sim = await f.http("/tablero/nivel/simular", { metodo: "POST", cuerpo: { nivel: "moderado" } });
  assert.equal(sim.codigo, 200);
  const token = /name="token" value="([^"]+)"/.exec(sim.cuerpo)[1];
  const guardar = () => f.http("/tablero/nivel/guardar", { metodo: "POST", cuerpo: { nivel: "moderado", token, quien: "titular:mac" } });
  const c = tomarCandados([f.config.rutas.db], { quien: "titular", dispositivo: "mac" });
  try { assert.equal((await guardar()).codigo, 409); } finally { c.liberar(); }
  const guardado = await guardar();
  assert.equal(guardado.codigo, 200);
  const log = readFileSync(f.env.FC_REGISTRO_ESCRITURA, "utf8").trim().split("\n").map(JSON.parse);
  assert.ok(log.length >= 2);
  assert.ok(log.every((r) => r.quien === "pareja" && r.via === "hogar" && /^d-[0-9a-f]+$/.test(r.dispositivo)));
  assert.equal((await guardar()).codigo, 409); // huella caducada
  const db = openLedger(f.config.rutas.db);
  db.prepare("INSERT INTO _migraciones VALUES (?, ?)").run("9999_futuro.sql", "sintetico"); db.close();
  assert.equal((await guardar()).codigo, 409);
  assert.equal((await f.http("/historial")).codigo, 200);
  assert.equal(f.ops("estado").status, 0);
  assert.ok(readFileSync(f.stubs.caff, "utf8").includes("-s -w"));
  assert.equal(f.ops("apagar").status, 0);
  await assert.rejects(() => f.http("/gasto"), { code: "ECONNREFUSED" });
  assert.equal(existsSync(f.stubs.pub), false);
  assert.equal(f.ops("desinstalar").status, 0);
  assert.equal(existsSync(join(f.env.FC_LAUNCHAGENTS, "com.finanzas-control.hogar.plist")), false);
  assert.ok(leerSesiones(rutasDePersona(f.config.dir, "pareja").sesiones).sesiones.every((s) => s.revocada_en));
  assert.doesNotMatch(readFileSync(f.env.FC_HOGAR_LOG, "utf8"), /CENTINELA|@ejemplo|CODIGO|cuenta|\btoken\b/);
});

// FIC-83: el multipart y su techo existen sólo en POST /estados/recibir; en todo lo demás, 65,536 bytes y 415.
test("FIC-83: recibir PDF por la puerta real del hogar: multipart sólo ahí, techo propio y corte sobre él", async (t) => {
  const f = await servicio(t);
  assert.equal(f.ops("instalar").status, 0);
  const alta = f.cli(["enrolar", "titular"]);
  assert.equal(alta.status, 0, alta.stdout + alta.stderr);
  const codigo = /CÓDIGO DE ENROLAMIENTO:\s+([A-Z0-9-]+)/.exec(alta.stdout)[1];
  const capitan = { ...f.cabeceras, "tailscale-user-login": CUENTA_SINT, "x-forwarded-for": "100.64.0.1" };
  const entrada = await f.http("/entrar", { metodo: "POST", cuerpo: { codigo }, cabeceras: capitan });
  assert.equal(entrada.codigo, 303, entrada.cuerpo);
  capitan.cookie = entrada.cabeceras["set-cookie"][0].split(";")[0];
  const crudo = (ruta, tipo, cuerpo) => new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: ruta, method: "POST", headers: { ...capitan, "content-type": tipo, "content-length": cuerpo.length } }, (s) => {
      let texto = ""; s.on("data", (b) => { texto += b; }); s.on("end", () => ok({ codigo: s.statusCode, cuerpo: texto }));
    });
    r.on("error", no); r.end(cuerpo);
  });
  mkdirSync(f.config.rutas.estados, { recursive: true, mode: 0o700 });
  const bandeja = join(f.config.rutas.estados, "_bandeja");
  const FRONTERA = "----frontera-fic83";
  const tipo = `multipart/form-data; boundary=${FRONTERA}`;
  const forma = (bytes) => Buffer.concat([Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="pdf"; filename="2026-01.pdf"\r\n\r\n`), bytes, Buffer.from(`\r\n--${FRONTERA}--\r\n`)]);
  // Un estado real pesa cientos de KB: sobre los 65,536 bytes que conserva toda otra ruta.
  const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n${"%relleno de estado real\n".repeat(4000)}trailer<<>>\n%%EOF\n`);
  assert.ok(pdf.length > 65536 + 1024);
  // Multipart en cualquier otra ruta: 415, sin llegar al acto.
  assert.equal((await crudo("/tablero/nivel/simular", tipo, forma(Buffer.from("%PDF-1.4\n%%EOF\n")))).codigo, 415);
  assert.equal(existsSync(bandeja), false);
  // Un cuerpo urlencoded de más de 65,536 bytes se corta fuera de recibir.
  await assert.rejects(() => crudo("/tablero/nivel/simular", "application/x-www-form-urlencoded", Buffer.alloc(65537, "a")), { code: /ECONNRESET|EPIPE/ });
  // Recibir: el capitán manda un PDF de más de 65,536 bytes y queda en la bandeja.
  const r = await crudo("/estados/recibir", tipo, forma(pdf));
  assert.equal(r.codigo, 200, r.cuerpo.slice(0, 300));
  assert.deepEqual(readdirSync(bandeja).filter((n) => n.endsWith(".pdf")), ["2026-01.pdf"]);
  // Pasado el techo del lote, la conexión se corta y no queda nada nuevo.
  await assert.rejects(() => crudo("/estados/recibir", tipo, Buffer.alloc(TOPE_DEL_CUERPO + 1024 * 1024, "a")), { code: /ECONNRESET|EPIPE/ });
  assert.deepEqual(readdirSync(bandeja).filter((n) => n.endsWith(".pdf")), ["2026-01.pdf"]);
  // Sin sesión: 403 ANTES de que el cuerpo termine (no se acumula nada) y con la bandeja intacta.
  const { cookie, ...sinSesion } = capitan;
  const antesDelFin = await new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: "/estados/recibir", method: "POST", headers: { ...sinSesion, "content-type": tipo, "content-length": 5_000_000 } }, (s) => { ok(s.statusCode); r.destroy(); });
    r.on("error", (e) => (e.code === "ECONNRESET" ? null : no(e)));
    r.write(Buffer.alloc(70_000, "a"));
    setTimeout(() => no(new Error("el receptor siguió esperando el cuerpo de quien no tiene sesión")), 5000).unref();
  });
  assert.equal(antesDelFin, 403);
  assert.deepEqual(readdirSync(bandeja).filter((n) => n.endsWith(".pdf")), ["2026-01.pdf"]);
  // Un POST vacío sin sesión recibe UNA respuesta y el receptor sigue contestando.
  const vacio = await new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: "/estados/recibir", method: "POST", headers: { ...sinSesion, "content-type": tipo, "content-length": 0 } }, (s) => { s.resume(); s.on("end", () => ok(s.statusCode)); });
    r.on("error", no); r.end();
  });
  assert.equal(vacio, 403);
  assert.equal((await crudo("/estados/recibir", "application/x-www-form-urlencoded", Buffer.from("a=b"))).codigo, 415);
  // Y recibir exige multipart.
  assert.equal((await crudo("/estados/recibir", "application/x-www-form-urlencoded", Buffer.from("a=b"))).codigo, 415);
});

// The plan of the shared book's phone page: its message box sends the line and one receipt photo or PDF as one multipart form.
test("a shared book's message box crosses the real door as multipart with its own cap, and without a session it is refused before its body", async (t) => {
  const f = await servicio(t, { semilla: false });
  const ctx = contextoDelHogar(f.config.raiz), mac = { persona: "titular", via: "mac" };
  iniciarLibro(ctx, mac);
  const alta = { acto: "persona-anadir", nombre: "Capitán sintético", persona_hogar: `titular:${CUENTA_SINT}` };
  assert.ok(aplicar(ctx, mac, alta, simular(ctx, mac, alta).token).ok);
  assert.equal(f.ops("instalar").status, 0);
  const enrolado = f.cli(["enrolar", "titular"]);
  const codigo = /CÓDIGO DE ENROLAMIENTO:\s+([A-Z0-9-]+)/.exec(enrolado.stdout)[1];
  const capitan = { ...f.cabeceras, "tailscale-user-login": CUENTA_SINT, "x-forwarded-for": "100.64.0.1" };
  const entrada = await f.http("/entrar", { metodo: "POST", cuerpo: { codigo }, cabeceras: capitan });
  assert.equal(entrada.codigo, 303, entrada.cuerpo);
  capitan.cookie = entrada.cabeceras["set-cookie"][0].split(";")[0];
  const crudo = (tipo, cuerpo, cabeceras = capitan) => new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: "/libro/anotar", method: "POST", headers: { ...cabeceras, "content-type": tipo, "content-length": cuerpo.length } }, (s) => {
      let texto = ""; s.on("data", (b) => { texto += b; }); s.on("end", () => ok({ codigo: s.statusCode, cuerpo: texto, cabeceras: s.headers }));
    });
    r.on("error", no); r.end(cuerpo);
  });
  const FRONTERA = "----frontera-caja-del-libro";
  const tipo = `multipart/form-data; boundary=${FRONTERA}`;
  const forma = (texto, recibo) => Buffer.concat([Buffer.from(`--${FRONTERA}\r\nContent-Disposition: form-data; name="recibo"; filename="luz.pdf"\r\n\r\n`), recibo,
    Buffer.from(`\r\n--${FRONTERA}\r\nContent-Disposition: form-data; name="texto"\r\n\r\n${texto}\r\n--${FRONTERA}--\r\n`)]);
  // A photographed receipt weighs hundreds of KB: past the 65,536 bytes every other route keeps.
  const pdf = Buffer.from(`%PDF-1.4\n1 0 obj<<>>endobj\n${"%relleno de un recibo\n".repeat(8000)}trailer<<>>\n%%EOF\n`);
  assert.ok(pdf.length > 65536 + 1024);
  const r = await crudo(tipo, forma("1200 luz", pdf));
  assert.equal(r.codigo, 303, r.cuerpo.slice(0, 300));
  const recibos = join(ctx.dirDatos, "libro", "recibos");
  assert.equal(readdirSync(recibos).filter((n) => n.endsWith(".pdf")).length, 1);
  assert.deepEqual(leerLibro(ctx, mac).gastos.map((g) => [g.concepto, g.centavos, g.prueba]), [["Luz", 120000, "con-recibo"]]);
  // Past the box's cap the connection is cut and nothing new is kept.
  await assert.rejects(() => crudo(tipo, Buffer.alloc(TOPE_DE_LA_CAJA + 1024 * 1024, "a")), { code: /ECONNRESET|EPIPE/ });
  assert.equal(leerLibro(ctx, mac).gastos.length, 1);
  // Without a session: 403 BEFORE the body ends, with nothing kept.
  const { cookie, ...sinSesion } = capitan;
  const antesDelFin = await new Promise((ok, no) => {
    const q = request({ host: "127.0.0.1", port: PUERTO, path: "/libro/anotar", method: "POST", headers: { ...sinSesion, "content-type": tipo, "content-length": 5_000_000 } }, (s) => { ok(s.statusCode); q.destroy(); });
    q.on("error", (e) => (e.code === "ECONNRESET" ? null : no(e)));
    q.write(Buffer.alloc(70_000, "a"));
    setTimeout(() => no(new Error("the door kept waiting for the body of someone with no session")), 5000).unref();
  });
  assert.equal(antesDelFin, 403);
  assert.equal(leerLibro(ctx, mac).gastos.length, 1);
  // And the box takes only its form.
  assert.equal((await crudo("application/x-www-form-urlencoded", Buffer.from("texto=1200+luz"))).codigo, 415);
});

test("FIC-86: la línea que la pareja escribe en el navegador deja el punto diario antes de anotar; sin versión aprobada, 409 y nada escrito", async (t) => {
  const f = await servicio(t);
  const r = f.ops("instalar");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(f.cli(["rol", "pareja", "escritura"]).status, 0);
  const alta = f.cli(["enrolar", "pareja"]);
  assert.equal(alta.status, 0, alta.stdout + alta.stderr);
  const codigo = /CÓDIGO DE ENROLAMIENTO:\s+([A-Z0-9-]+)/.exec(alta.stdout)[1];
  const entrada = await f.http("/entrar", { metodo: "POST", cuerpo: { codigo } });
  assert.equal(entrada.codigo, 303, entrada.cuerpo);
  f.cabeceras.cookie = entrada.cabeceras["set-cookie"][0].split(";")[0];
  const anotaciones = join(f.config.datos, "gastos-anotados.json");
  const diarios = () => listarPuntos({ raizDatos: f.config.datos }).filter((p) => p.ok && p.motivo === "diario");
  assert.equal(diarios().length, 0);
  const linea = await f.http("/anotar/linea", { metodo: "POST", cuerpo: { texto: "80 café efectivo" } });
  assert.equal(linea.codigo, 200, linea.cuerpo.slice(0, 300));
  assert.equal(existsSync(anotaciones), true);
  const [punto] = diarios();
  assert.ok(punto, "la línea de la pareja deja el punto diario");
  assert.equal(verificarPunto({ raizDatos: f.config.datos, id: punto.id }).archivos.find((a) => a.ruta === "gastos-anotados.json").sha256, null,
    "el punto se tomó antes de anotar");
  const antes = readFileSync(anotaciones);
  // La Mac pasa a otra versión que la que aprobó el capitán: la puerta sigue arriba, pero ya no escribe.
  json(join(f.config.datos, "version-instalada.json"), { formato: 1, fase: "instalada", actual: { version: "v2.0", commit: "b".repeat(40) } });
  const negada = await f.http("/anotar/linea", { metodo: "POST", cuerpo: { texto: "230 tacos efectivo" } });
  assert.equal(negada.codigo, 409);
  assert.ok(readFileSync(anotaciones).equals(antes), "la línea negada no escribió");
});

test("H14: puerto de un centinela ajeno no se publica ni se mata", async (t) => {
  const f = await servicio(t);
  const servidor = createServer(); servidor.listen(PUERTO, "127.0.0.1"); await once(servidor, "listening");
  try {
    const r = f.ops("instalar");
    assert.notEqual(r.status, 0);
    // El mensaje nombra al programa que ocupa el puerto (FIC-38): aquí, este mismo proceso de prueba.
    assert.match(r.stdout + r.stderr, new RegExp(`lo ocupa ${basename(process.execPath)} \\(proceso \\d+\\)`), r.stdout + r.stderr);
    assert.equal(existsSync(f.stubs.pub), false);
    assert.notEqual(f.ops("apagar").status, 0);
    assert.ok(servidor.listening);
  } finally { servidor.close(); }
});

const hasta = async (cumple, ms = 15000) => {
  for (const fin = Date.now() + ms; !(await cumple());) {
    if (Date.now() > fin) throw new Error("la condición no se cumplió a tiempo");
    await new Promise((r) => setTimeout(r, 100));
  }
};
const contesta = (f) => f.http("/gasto").then(() => true, () => false);
const registro = (f) => readFileSync(f.env.FC_HOGAR_LOG, "utf8");

// Lo que dejaba la puerta apagada para siempre: el `serve off` del trap falla cuando el envoltorio se
// detiene, y launchd sigue cargado con la publicación sin nadie detrás.
async function reglaResidual(f) {
  assert.equal(f.ops("instalar").status, 0);
  const pid = Number(readFileSync(join(f.stubs.launchd, "com.finanzas-control.hogar.pid"), "utf8"));
  perilla(f.stubs, "off-falla");
  process.kill(pid, "SIGTERM");
  await hasta(() => /alarma al retirar Serve/.test(registro(f)));
  perilla(f.stubs, "off-falla", false);
  assert.equal(await contesta(f), false);
  assert.equal(readFileSync(f.stubs.destino, "utf8"), PROPIA);
}
const relanzar = (f) => spawnSync(join(f.stubs.bin, "launchctl"), ["kickstart", `gui/${process.getuid()}/com.finanzas-control.hogar`], { env: f.env, encoding: "utf8" });
const envoltorio = (f) => spawnSync("bash", ["scripts/hogar-siempre.sh"], { cwd: COPIA, env: f.env, encoding: "utf8", timeout: 30000 });

test("H14: la regla propia que el trap no pudo retirar no deja la puerta apagada; launchd la vuelve a encender", async (t) => {
  const f = await servicio(t);
  await reglaResidual(f);
  assert.equal(relanzar(f).status, 0);
  // El receptor escucha antes de que el envoltorio publique: sana es lo que `estado` juzga, no un listener.
  await hasta(() => f.ops("estado").status === 0);
  assert.match(registro(f), /regla residual retirada/);
  assert.equal(await contesta(f), true);
  assert.equal(readFileSync(f.stubs.pub, "utf8").trim(), String(PUERTO));
  assert.equal(readFileSync(f.stubs.destino, "utf8"), PROPIA);
});

for (const [caso, cuerpo] of [["another process takes the door's port after the receiver left", "echo 999999; exit 0"], ["the port cannot be probed when the receiver leaves", "exit 2"],
  ["lsof exits 1 with a diagnostic, the way macOS reports a failed search as well as an empty one", "echo 'lsof: WARNING: can not search the sockets' >&2; exit 1"]]) {
  test(`H14: if ${caso}, the wrapper's trap keeps the Serve rule`, async (t) => {
    const f = await servicio(t);
    assert.equal(f.ops("instalar").status, 0);
    const pid = Number(readFileSync(join(f.stubs.launchd, "com.finanzas-control.hogar.pid"), "utf8"));
    // The stand-in answers like lsof until the flag file exists; then it answers as the case says (a foreign listener, or a failed probe).
    const real = spawnSync("sh", ["-c", "command -v lsof"], { encoding: "utf8" }).stdout.trim();
    const marca = join(f.stubs.bin, "otro-escucha");
    writeFileSync(join(f.stubs.bin, "lsof"), `#!/bin/sh\n[ -f '${marca}' ] && { ${cuerpo}; }\nexec '${real}' "$@"\n`, { mode: 0o755 });
    try {
      writeFileSync(marca, "");
      process.kill(pid, "SIGTERM");
      await hasta(() => /no se retira/.test(registro(f)));
      assert.equal(readFileSync(f.stubs.destino, "utf8"), PROPIA, "the rule was not removed");
      assert.ok(existsSync(f.stubs.pub), "Serve still publishes the port");
    } finally { rmSync(marca, { force: true }); }
  });
}

test("H14: «Aparatos» nombra instalar, y eso la enciende con la regla propia sobrante, cargada o descargada", async (t) => {
  const f = await servicio(t);
  const [programa, ...argumentos] = COMANDO_DE_LA_PUERTA.split(" ");
  const encender = () => {
    const r = spawnSync(programa === "sh" ? "bash" : programa, argumentos, { cwd: COPIA, env: f.env, encoding: "utf8", timeout: 45000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  await reglaResidual(f);
  encender();
  assert.equal(await contesta(f), true);
  assert.equal(f.ops("estado").status, 0);
  // Un `apagar` que tampoco logra retirarla deja launchd descargado y la regla publicada.
  perilla(f.stubs, "off-falla");
  assert.notEqual(f.ops("apagar").status, 0);
  perilla(f.stubs, "off-falla", false);
  assert.equal(readFileSync(f.stubs.destino, "utf8"), PROPIA);
  encender();
  assert.equal(await contesta(f), true);
  assert.equal(f.ops("estado").status, 0);
});

test("H14: una regla que no es la propia, o que no se deja retirar, no se pisa y la puerta no publica", async (t) => {
  const f = await servicio(t);
  const regla = (destino) => { writeFileSync(f.stubs.pub, `${PUERTO}\n`); writeFileSync(f.stubs.destino, destino); };
  for (const [preparar, motivo] of [
    [() => regla("http://127.0.0.1:9999"), /publicación previa o canal inseguro/],
    [() => { regla(PROPIA); perilla(f.stubs, "funnel"); }, /publicación previa o canal inseguro/],
    [() => { regla(PROPIA); perilla(f.stubs, "off-falla"); }, /alarma al retirar la regla residual/],
  ]) {
    preparar();
    const destino = readFileSync(f.stubs.destino, "utf8");
    const r = envoltorio(f);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, motivo);
    assert.equal(readFileSync(f.stubs.destino, "utf8"), destino);
    assert.equal(await contesta(f), false);
    for (const p of ["funnel", "off-falla"]) perilla(f.stubs, p, false);
  }
});

// FIC-128 (aparatos-sin-terminal): lo que «Aparatos» hace al encender es `sh ops/hogar.sh instalar`, con los descartes de
// launchd y tailscale; nada de esto toca el launchd ni el Tailscale reales.
const encenderDesdeAparatos = (f, deps = {}) => aparatos.encender({ raiz: f.config.raiz, dir: f.config.dir,
  deps: { entornoDeInstalar: f.env, nombreTailnet: ({ env } = {}) => nombreDeLaTailnet({ env }), ...deps } });
const bootouts = (f) => (readFileSync(f.stubs.launchctlLog, "utf8").match(/^bootout /gm) ?? []).length;

test("FIC-128: con la puerta cargada sin receptor y Tailscale caído, instalar se niega ANTES de descargarla y launchd sigue cargado", async (t) => {
  const f = await servicio(t);
  await reglaResidual(f);
  const antes = bootouts(f);
  perilla(f.stubs, "status-falla");
  const r = f.ops("instalar");
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /Tailscale no está conectado en esta Mac: ábrelo y conéctalo/);
  assert.equal(bootouts(f), antes, "no se descargó: launchd la sigue reintentando cuando vuelva Tailscale");
  assert.equal(existsSync(join(f.stubs.launchd, "com.finanzas-control.hogar.plist")), true);
  perilla(f.stubs, "status-falla", false);
  assert.equal(f.ops("instalar").status, 0);
  assert.equal(await contesta(f), true);
});

test("FIC-128: «Aparatos» enciende la puerta con el mismo instalar; el nombre sale de su receptor y con Tailscale caído sigue habiendo QR", async (t) => {
  const f = await servicio(t);
  assert.deepEqual(await puertaDelHogar(), { estado: "apagada", programa: null });
  // Tailscale caído: no se corre instalar, ni siquiera se toca launchd.
  perilla(f.stubs, "status-falla");
  assert.deepEqual(await encenderDesdeAparatos(f), { ok: false, motivo: "tailscale-caido" });
  assert.equal(existsSync(f.stubs.launchctlLog), false, "launchctl no se invocó");
  perilla(f.stubs, "status-falla", false);
  assert.deepEqual(await encenderDesdeAparatos(f), { ok: true });
  assert.equal(await contesta(f), true);
  assert.equal(f.ops("estado").status, 0);
  assert.deepEqual(await puertaDelHogar(), { estado: "encendida", programa: null, host: NOMBRE_SINT });
  // Ya encendida no se repite; y con Tailscale caído el emparejamiento sigue con el nombre del receptor.
  perilla(f.stubs, "status-falla");
  assert.deepEqual(await encenderDesdeAparatos(f), { ok: true });
  const sinTailscale = { entornoDeInstalar: f.env, nombreTailnet: ({ env } = {}) => nombreDeLaTailnet({ env }), ahora: () => f.ahora };
  const sin = await aparatos.emparejarAtajo({ dir: f.config.dir, raiz: f.config.raiz, persona: "titular", deps: { ...sinTailscale, puerta: async () => ({ ...(await puertaDelHogar()) }) } });
  assert.equal(sin.ok, true);
  assert.equal(sin.emparejamiento.entrada, `http://${NOMBRE_SINT}:${PUERTO}/atajo/emparejar`);
  assert.match(sin.emparejamiento.svg, /^<svg /);
});

test("FIC-128: cada negativa de instalar se nombra: puerto ocupado, versión no aprobada, regla de Serve ajena o con Funnel, Serve ilegible", async (t) => {
  const f = await servicio(t);
  const apagada = async () => ({ estado: "apagada", programa: null });
  const intenta = () => encenderDesdeAparatos(f, { puerta: apagada });
  const servidor = createServer(); servidor.listen(PUERTO, "127.0.0.1"); await once(servidor, "listening");
  try {
    assert.deepEqual(await intenta(), { ok: false, motivo: "puerto-ocupado", programa: basename(process.execPath) });
    assert.ok(servidor.listening, "el programa ajeno sigue ahí");
  } finally { servidor.close(); await once(servidor, "close"); }
  assert.deepEqual(await encenderDesdeAparatos(f, { puerta: async () => ({ estado: "ocupada", programa: "Dropbox" }) }), { ok: false, motivo: "puerto-ocupado", programa: "Dropbox" });

  const regla = (destino) => { writeFileSync(f.stubs.pub, `${PUERTO}\n`); writeFileSync(f.stubs.destino, destino); };
  regla("http://127.0.0.1:9999");
  assert.deepEqual(await intenta(), { ok: false, motivo: "serve-ajeno" });
  assert.equal(readFileSync(f.stubs.destino, "utf8"), "http://127.0.0.1:9999", "la regla ajena no se pisa");
  rmSync(f.stubs.pub); rmSync(f.stubs.destino);
  perilla(f.stubs, "funnel");
  assert.deepEqual(await intenta(), { ok: false, motivo: "serve-ajeno" });
  perilla(f.stubs, "funnel", false);
  perilla(f.stubs, "serve-status-falla");
  assert.deepEqual(await intenta(), { ok: false, motivo: "serve-ilegible" });
  perilla(f.stubs, "serve-status-falla", false);

  const version = join(f.config.datos, "version-instalada.json");
  const guardada = readFileSync(version, "utf8");
  rmSync(version);
  assert.deepEqual(await intenta(), { ok: false, motivo: "version-no-aprobada" });
  assert.equal(existsSync(f.stubs.launchctlLog) ? bootouts(f) : 0, 0);
  escribir(version, guardada);
  assert.deepEqual(await encenderDesdeAparatos(f), { ok: true });
});

test("H3/H7/H11: CLI privada, alta en lectura y versión incompleta no abre la puerta", async (t) => {
  const f = await servicio(t);
  assert.equal(f.cli(["retirar-persona", "pareja"]).status, 0);
  assert.equal(f.cli(["persona", "pareja"], JSON.stringify({ login: PAREJA, nombre: "Persona sintética" })).status, 0);
  assert.equal(leerPersonas(f.config.dir).find((p) => p.persona === "pareja").rol, "lectura");
  assert.notEqual(f.cli(["persona", "pareja"], JSON.stringify({ login: PAREJA, nombre: "Persona sintética", rol: "capitan" })).status, 0);
  const archivo = join(f.config.dir, "personas.json"), copia = join(f.config.dir, "copia.json");
  escribir(copia, readFileSync(archivo, "utf8"));
  rmSync(archivo); assert.equal(existsSync(archivo), false);
  symlinkSync(copia, archivo); assert.throws(() => leerPersonas(f.config.dir));
  rmSync(archivo); assert.equal(existsSync(archivo), false);
  escribir(archivo, readFileSync(copia, "utf8"));
  assert.equal(leerPersonas(f.config.dir).length, 2);
  const v = join(f.config.datos, "version-instalada.json");
  for (const e of [null, {}, { formato: 1, fase: "instalando", actual: { version: "v2.0", commit: "a".repeat(40) } },
    { formato: 1, fase: "instalada", actual: { version: null, commit: "a".repeat(40) } },
    { formato: 1, fase: "instalada", actual: { version: "v2.0", commit: "b".repeat(40) } }]) {
    json(v, e);
    assert.notEqual(f.ops("instalar").status, 0);
    assert.equal(existsSync(f.stubs.pub), false);
  }
});

test("el modo hogar no vuelca archivos ni acepta otra superficie, reloj o puerto", async (t) => {
  const f = await fixture(t);
  for (const args of [["--html", join(f.config.raiz, "prohibido.html")], ["--app"], ["--tablero"], ["--plantilla", join(f.config.raiz, "prohibido.md")], ["--espera", "60"], ["--puerto", "8096"]]) {
    const r = spawnSync(process.execPath, ["scripts/onboarding-formulario.mjs", "--hogar", "--tailnet-host", NOMBRE_SINT, ...args], { cwd: RAIZ, encoding: "utf8" });
    assert.equal(r.status, 2);
  }
  assert.equal(existsSync(join(f.config.raiz, "prohibido.html")), false);
  assert.equal(existsSync(join(f.config.raiz, "prohibido.md")), false);
  const codigo = ["ops/hogar.sh", "scripts/hogar-siempre.sh"].map((f) => readFileSync(join(RAIZ, f), "utf8").split("\n").filter((l) => !l.trim().startsWith("#")).join("\n")).join("\n");
  assert.doesNotMatch(codigo, /\bfunnel\b|--https|0\.0\.0\.0|\bshare\b/);
  assert.match(readFileSync(join(RAIZ, "ops/com.finanzas-control.hogar.plist.plantilla"), "utf8"), /SuccessfulExit<\/key><false\/>/);
});

// FIC-227: the folder finco.app copies its code to (`~/finco`) has no git, and the door has to start there
// without loosening its version guard. The folder is built the way the app builds it: the package's code
// (instalador-lista) and its code manifest in a finco.app, copied by the real instalador/preparar.sh, the
// registry reconciled with the package as the window does when it opens, and the package's PATH (preparar.sh): its
// bin first, with the git stub (instalador/git.sh, exit 128) and the Tailscale finder (instalador/tailscale.sh). No
// tailscale is on that PATH: the stand-in is «installed» in an Applications folder of the fixture and reached only
// through FC_TAILSCALE_CANDIDATES, which also crosses to the stand-in launchd, so this Mac's Tailscale is never run.
async function servicioDeLaApp(t) {
  const base = mkdtempSync(join(tmpdir(), "fc-hogar-app-"));
  const limpiezas = [];
  t.after(async () => {
    for (const limpiar of limpiezas) await limpiar();
    rmSync(base, { recursive: true, force: true });
  });
  const res = join(base, "finco.app", "Contents", "Resources"), codigo = join(res, "codigo"), uso = join(base, "finco");
  const lista = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: RAIZ, encoding: "utf8" });
  assert.equal(lista.status, 0, lista.stderr);
  // From the port-shifted copy, so the door listens where this test can reach it.
  for (const ruta of listaDelPaquete(lista.stdout.split("\0").filter(Boolean)).filter((r) => existsSync(join(COPIA, r)))) {
    mkdirSync(dirname(join(codigo, ruta)), { recursive: true });
    copyFileSync(join(COPIA, ruta), join(codigo, ruta));
  }
  const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: RAIZ, encoding: "utf8" }).stdout.trim();
  writeFileSync(join(res, "version"), `v2.0-${commit.slice(0, 7)}\n`);
  writeFileSync(join(res, "commit"), `${commit}\n`);
  writeFileSync(join(res, MANIFEST_IN_PACKAGE), JSON.stringify(buildManifest({ codeDir: codigo, commit, tag: "v2.0" })));
  for (const f of ["preparar.sh", "fonts.conf"]) copyFileSync(join(RAIZ, "instalador", f), join(res, f));
  mkdirSync(join(res, "bin"));
  // The real package ships its own node, which preparar.sh uses to say which household of the Mac the folder is.
  symlinkSync(process.execPath, join(res, "bin", "node"));
  for (const [programa, guion] of [["git", "git.sh"], ["tailscale", "tailscale.sh"]]) {
    copyFileSync(join(RAIZ, "instalador", guion), join(res, "bin", programa));
    chmodSync(join(res, "bin", programa), 0o755);
  }
  const preparar = spawnSync("sh", ["-c", `PAQUETE="$1"; . "$PAQUETE/Contents/Resources/preparar.sh"; preparar_uso`, "sh", join(base, "finco.app")],
    { env: { PATH: "/usr/bin:/bin", HOME: base, FINCO_CARPETA: uso }, encoding: "utf8" });
  assert.equal(preparar.status, 0, preparar.stderr);
  assert.equal(conciliarRegistro({ raiz: uso, paquete: join(base, "finco.app") }).estado, "listo");
  const config = configuracionHogar({ hogar: true, raiz: uso, "tailnet-host": NOMBRE_SINT });
  guardarPersonas(config.dir, personas());
  await sembrarHogar(config.rutas.db, { raiz: uso });
  const { stubs } = stubsDelHogar(join(base, "stubs"));
  const tailscale = join(base, "Applications", "Tailscale.app", "Contents", "MacOS", "Tailscale");
  mkdirSync(dirname(tailscale), { recursive: true });
  renameSync(join(stubs.bin, "tailscale"), tailscale);
  const env = { ...process.env, PATH: `${join(res, "bin")}:${stubs.bin}:${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: join(base, "home"),
    FC_TAILSCALE_CANDIDATES: `${join(base, "opt", "homebrew", "bin", "tailscale")}:${tailscale}`,
    FC_HOGAR_LOG: join(base, "hogar.log"), FC_LAUNCHAGENTS: join(base, "agentes"), FC_REGISTRO_ESCRITURA: join(config.datos, "invocaciones-escritura.log") };
  const ops = (...a) => spawnSync("bash", ["ops/hogar.sh", ...a], { cwd: uso, env, encoding: "utf8", timeout: 45000 });
  limpiezas.push(() => ops("apagar"));
  const cli = (args) => spawnSync(process.execPath, ["scripts/hogar.mjs", ...args, "--dir", config.dir], { cwd: uso, env, encoding: "utf8" });
  const cabeceras = { host: `${NOMBRE_SINT}:${PUERTO}`, origin: `http://${NOMBRE_SINT}:${PUERTO}`, "tailscale-user-login": PAREJA, "x-forwarded-for": "100.64.0.2" };
  const http = (ruta, cuerpo) => new Promise((ok, no) => {
    const r = request({ host: "127.0.0.1", port: PUERTO, path: ruta, method: cuerpo ? "POST" : "GET", headers: { "content-type": "application/x-www-form-urlencoded", ...cabeceras } }, (s) => {
      let texto = ""; s.on("data", (b) => { texto += b; }); s.on("end", () => ok({ codigo: s.statusCode, cuerpo: texto, cabeceras: s.headers }));
    });
    r.on("error", no); r.end(cuerpo ? new URLSearchParams(cuerpo).toString() : "");
  });
  return { uso, config, stubs, env, ops, cli, cabeceras, http };
}

test("FIC-227: in the app's folder, with no git, the door starts and writes on the tagged version; an edited code file stops it", async (t) => {
  const f = await servicioDeLaApp(t);
  assert.equal(existsSync(join(f.uso, ".git")), false);
  const instalar = f.ops("instalar");
  assert.equal(instalar.status, 0, instalar.stdout + instalar.stderr + (existsSync(f.env.FC_HOGAR_LOG) ? readFileSync(f.env.FC_HOGAR_LOG, "utf8") : ""));
  assert.match(f.cli(["comprobar", "--datos", f.config.datos]).stdout, /Versión aprobada y personas válidas/);
  const alta = f.cli(["enrolar", "pareja"]);
  const codigo = /CÓDIGO DE ENROLAMIENTO:\s+([A-Z0-9-]+)/.exec(alta.stdout)[1];
  const entrada = await f.http("/entrar", { codigo });
  assert.equal(entrada.codigo, 303);
  f.cabeceras.cookie = entrada.cabeceras["set-cookie"][0].split(";")[0];
  assert.equal(f.cli(["rol", "pareja", "escritura"]).status, 0);
  // Each write asks for a level the household is not on yet (the seeded one is «moderado»).
  const guardar = async (nivel) => {
    const sim = await f.http("/tablero/nivel/simular", { nivel });
    assert.equal(sim.codigo, 200);
    const token = /name="token" value="([^"]+)"/.exec(sim.cuerpo)[1];
    return (await f.http("/tablero/nivel/guardar", { nivel, token, quien: "titular:mac" })).codigo;
  };
  assert.equal(await guardar("conservador"), 200);

  const receptor = join(f.uso, "scripts/lib/hogar-receptor.mjs");
  writeFileSync(receptor, `${readFileSync(receptor, "utf8")}\n`);
  const negada = f.cli(["comprobar", "--datos", f.config.datos]);
  assert.equal(negada.status, 2);
  assert.match(negada.stderr, /hogar-version-difiere/);
  assert.equal(await guardar("agresivo"), 409, "a write through the running door is refused too");
  assert.notEqual(f.ops("estado").status, 0);
});

test("FIC-227: in the app's folder the door still refuses a package without a code manifest, or one not built from the tag", async (t) => {
  const f = await servicioDeLaApp(t);
  const manifiesto = join(f.uso, MANIFEST_IN_FOLDER), texto = readFileSync(manifiesto, "utf8");
  rmSync(manifiesto);
  const sinManifiesto = f.ops("instalar");
  assert.notEqual(sinManifiesto.status, 0);
  assert.match(sinManifiesto.stdout, /la versión instalada no está aprobada o esta carpeta cambió; no se instala/);
  writeFileSync(manifiesto, JSON.stringify({ ...JSON.parse(texto), tag: null }));
  assert.match(f.ops("instalar").stdout, /la versión instalada no está aprobada o esta carpeta cambió; no se instala/);
  assert.equal(existsSync(join(f.env.FC_LAUNCHAGENTS, "com.finanzas-control.hogar.plist")), false);
});

// FIC-228: finco.app runs with the package's PATH, where Tailscale is not, so «Aparatos» never turned the door on from
// the app installed with the .dmg. It has to find the person's Tailscale where Tailscale installs it, and name it
// missing, not disconnected, when it is not there.
test("FIC-228: from the app's folder, with the package's PATH, «Aparatos» finds Tailscale where it is installed and turns the door on", async (t) => {
  const f = await servicioDeLaApp(t);
  const { aparatos: acto, nombreDeLaTailnet: nombre } = await import(pathToFileURL(join(f.uso, "scripts/lib/acciones/aparatos.mjs")).href);
  const encender = () => acto.encender({ raiz: f.uso, dir: f.config.dir, deps: { entornoDeInstalar: f.env, nombreTailnet: ({ env } = {}) => nombre({ env }) } });
  const instalado = f.env.FC_TAILSCALE_CANDIDATES;
  f.env.FC_TAILSCALE_CANDIDATES = join(f.uso, "sin-tailscale", "tailscale");
  assert.deepEqual(await encender(), { ok: false, motivo: "tailscale-sin-programa" });
  assert.equal(existsSync(f.stubs.launchctlLog), false, "launchd is not touched");

  f.env.FC_TAILSCALE_CANDIDATES = instalado;
  assert.deepEqual(await encender(), { ok: true });
  assert.equal(f.ops("estado").status, 0);
  const llamadas = readFileSync(f.stubs.log, "utf8");
  assert.match(llamadas, /^status --json$/m, "«Aparatos» asked Tailscale for this Mac's name");
  assert.match(llamadas, new RegExp(`^serve --bg --http=${PUERTO} http://127\\.0\\.0\\.1:${PUERTO}$`, "m"), "the door's service published itself through the same Tailscale");
});
