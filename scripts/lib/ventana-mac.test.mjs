// ventana-mac.test — lo que el CI de Linux SÍ puede decir de la ventana propia de finco.app: el
// instalador la cablea, declara la versión instalada, cae al lanzador de siempre y lo dice, y el
// `servidor` que genera entrega el enlace de entrada sólo por la salida estándar.
//
// Lo que sólo existe en una Mac —que la ventana abra, navegue, recuerde su marco, reabra el servidor
// y apague con ⌘Q— lo mide `tests/herramientas/falsar-ventana-mac.sh`. Acá `sips`, `iconutil` y
// `swiftc` son sustitutos que anotan cómo los llamó el instalador: prueban el CABLEADO, no la ventana.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { versionDelPaquete } from "./version-paquete.mjs";
import { pagina } from "./app-local/pantallas/marco.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SWIFT = join(RAIZ, "scripts", "ventana-mac");
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

const temporal = (p) => mkdtempSync(join(tmpdir(), p));

// El instalador se niega a instalar desde una carpeta que no está en una versión instalada (FIC-41): un
// checkout de desarrollo no lo está. Estas pruebas lo corren desde una copia sintética que sí lo está.
let COPIA = null;
function copiaInstalada() {
  if (COPIA) return COPIA;
  const dir = realpathSync(temporal("copia-uso-"));
  cpSync(join(RAIZ, "scripts"), join(dir, "scripts"), { recursive: true });
  mkdirSync(join(dir, "ops"));
  cpSync(join(RAIZ, "ops", "instalar-icono.sh"), join(dir, "ops", "instalar-icono.sh"));
  writeFileSync(join(dir, ".gitignore"), "data/\n");
  const env = { ...process.env, GIT_AUTHOR_NAME: "Fixture", GIT_AUTHOR_EMAIL: "f@example.invalid", GIT_COMMITTER_NAME: "Fixture", GIT_COMMITTER_EMAIL: "f@example.invalid" };
  const git = (...a) => execFileSync("git", ["-c", "commit.gpgsign=false", ...a], { cwd: dir, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main"); git("add", "."); git("commit", "-qm", "copia");
  mkdirSync(join(dir, "data"));
  registro(join(dir, "data"), "v1.0.4", git("rev-parse", "HEAD"));
  return (COPIA = { dir, instalador: join(dir, "ops", "instalar-icono.sh") });
}
// El registro de versión que ven todas las instalaciones de este archivo.
let DATOS_COMPARTIDOS = null;
const datosCompartidos = () => (DATOS_COMPARTIDOS ??= (() => { const d = temporal("datos-"); registro(d, "v1.0.4"); return d; })());
function registro(dir, version, commit = COMMIT) {
  writeFileSync(join(dir, "version-instalada.json"), JSON.stringify({
    formato: 1, fase: "instalada", actual: { commit, version }, anterior: null, servicios: [], instalada_en: "2026-11-25T12:00:00.000Z",
  }));
}

// ── la versión que declara el paquete ──────────────────────────────────────────────────────
test("el paquete declara la versión INSTALADA del registro, no un «1.0» fijo", () => {
  const datos = temporal("datos-");
  registro(datos, "v1.0.4");
  assert.deepEqual(versionDelPaquete(datos), { corta: "1.0.4", compilacion: "0123456", etiqueta: "v1.0.4" });
  registro(datos, "v2.1");
  assert.equal(versionDelPaquete(datos).corta, "2.1");
});

test("sin registro, o con código sin etiqueta, el paquete dice 0.0.0 y no inventa una versión", () => {
  assert.equal(versionDelPaquete(temporal("vacio-")).corta, "0.0.0");
  const datos = temporal("datos-");
  registro(datos, null);
  assert.deepEqual(versionDelPaquete(datos), { corta: "0.0.0", compilacion: "0123456", etiqueta: null });
});

test("un registro ilegible no frena la instalación: dice 0.0.0 y avisa por la salida de error", () => {
  const datos = temporal("datos-");
  writeFileSync(join(datos, "version-instalada.json"), "{no es json");
  const r = spawnSync("node", [join(RAIZ, "scripts", "lib", "version-paquete.mjs"), datos], { encoding: "utf8" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), "0.0.0 0");
  assert.match(r.stderr, /no se pudo leer/);
});

// ── el instalador, con sips/iconutil/swiftc de mentira ───────────────────────────────────────
function mentiras(swiftc) {
  const bin = temporal("bin-");
  const anota = join(bin, "llamadas.txt");
  const guion = (nombre, cuerpo) => { writeFileSync(join(bin, nombre), `#!/bin/sh\n${cuerpo}\n`); chmodSync(join(bin, nombre), 0o755); };
  // `sips -z L L entrada --out salida` y `iconutil -c icns carpeta -o salida`: sólo dejan un archivo.
  guion("sips", 'while [ $# -gt 0 ]; do [ "$1" = --out ] && out="$2"; shift; done; : > "$out"');
  guion("iconutil", 'while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; : > "$out"');
  if (swiftc === "ok") {
    guion("swiftc", `echo "$@" >> "${anota}"; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; printf '#!/bin/sh\\n' > "$out"`);
  } else if (swiftc === "falla") {
    guion("swiftc", `echo "$@" >> "${anota}"; while [ $# -gt 0 ]; do [ "$1" = -o ] && out="$2"; shift; done; printf 'a medias' > "$out"; echo "error: de mentira" >&2; exit 1`);
  }
  return { bin, anota };
}
// Instalar tarda ~20 s (genera el icono): una instalación por variante, compartida por las pruebas.
const instalaciones = new Map();
function instalar({ swiftc, datos, extra = {}, args = [] }) {
  const clave = `${swiftc}|${datos}|${JSON.stringify(extra)}|${args}`;
  if (!instalaciones.has(clave)) instalaciones.set(clave, instalarDeVerdad({ swiftc, datos, extra, args }));
  return instalaciones.get(clave);
}
function instalarDeVerdad({ swiftc, datos, extra, args }) {
  const { bin, anota } = mentiras(swiftc);
  const escritorio = temporal("escritorio-");
  const copia = copiaInstalada();
  const r = spawnSync("bash", [copia.instalador, ...args], {
    cwd: copia.dir, encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_ESCRITORIO: escritorio, FC_DATOS: datos, ...extra },
  });
  return { r, escritorio, app: join(escritorio, "finco.app"), anota };
}

test("con swiftc, instala la ventana: compila scripts/ventana-mac, trae servidor, apagar, ofertas, cambiar y reinstalar, y declara la versión", () => {
  const datos = datosCompartidos();
  const { r, app, anota } = instalar({ swiftc: "ok", datos });
  assert.equal(r.status, 0, r.stderr);
  const llamada = readFileSync(anota, "utf8");
  for (const f of readdirSync(SWIFT).filter((n) => n.endsWith(".swift"))) assert.match(llamada, new RegExp(`scripts/ventana-mac/${f}`), f);
  assert.match(llamada, /-o .*finco\.app\/Contents\/MacOS\/finanzas/);
  assert.deepEqual(readdirSync(join(app, "Contents", "MacOS")).sort(), ["apagar", "cambiar", "finanzas", "ofertas", "reinstalar", "servidor"]);
  const plist = readFileSync(join(app, "Contents", "Info.plist"), "utf8");
  assert.match(plist, /CFBundleShortVersionString<\/key><string>1\.0\.4</);
  assert.match(plist, /CFBundleVersion<\/key><string>0123456</);
  assert.match(r.stdout, /LISTO: .*\(versión 1\.0\.4\)/);
  assert.match(r.stdout, /⌘Q/);
});

test("`apagar` y `servidor` hornean la raíz de este repo y el PATH, y son shell válido", () => {
  const datos = datosCompartidos();
  const { app } = instalar({ swiftc: "ok", datos });
  const apagar = readFileSync(join(app, "Contents", "MacOS", "apagar"), "utf8");
  assert.match(apagar, /^GUION_APP=ops\/app\.sh$/m);
  for (const f of ["apagar", "servidor"]) {
    const texto = readFileSync(join(app, "Contents", "MacOS", f), "utf8");
    assert.match(texto, /^PATH=/m, `${f} hornea el PATH: el Finder no hereda el de la terminal`);
    assert.match(texto, /^DIR_NODE=/m);
    execFileSync("bash", ["-n", join(app, "Contents", "MacOS", f)]);
  }
});

// `cerrar` de ops/app.sh mata (TERM y luego KILL) lo que escuche en el puerto sin preguntar quién es;
// quien sí pregunta es `estado`. Un arranque fallido porque OTRO programa tiene el puerto termina en
// «Cerrar», que sale y corre `apagar`: ese programa no puede morir por eso.
function correApagar(estado) {
  const { app } = instalar({ swiftc: "ok", datos: datosCompartidos() });
  const raiz = temporal("raiz-falsa-");
  mkdirSync(join(raiz, "ops"));
  const bitacora = join(raiz, "llamadas.txt");
  writeFileSync(join(raiz, "ops", "app.sh"), `echo "$1" >> '${bitacora}'\nif [ "$1" = estado ]; then echo '${estado}'; fi\n`);
  const guion = join(raiz, "apagar.sh");
  writeFileSync(guion, readFileSync(join(app, "Contents", "MacOS", "apagar"), "utf8").replace(/^RAIZ=.*$/m, `RAIZ='${raiz}'`));
  const r = spawnSync("sh", [guion], { encoding: "utf8" });
  return { status: r.status, llamadas: existsSync(bitacora) ? readFileSync(bitacora, "utf8").trim().split("\n") : [] };
}

test("`apagar` corre `cerrar` sólo si `estado` dice que lo que escucha es finco", () => {
  assert.deepEqual(correApagar("ENCENDIDA: puerto 8096, PID 123"), { status: 0, llamadas: ["estado", "cerrar"] });
});

test("`apagar` NO corre `cerrar` si el puerto lo tiene otro programa, y sale 0", () => {
  assert.deepEqual(correApagar("OCUPADO POR OTRO: puerto 8096, PID 123"), { status: 0, llamadas: ["estado"] });
  assert.deepEqual(correApagar("apagada: nadie escucha en el puerto 8096"), { status: 0, llamadas: ["estado"] });
});

test("sin swiftc el instalador deja el lanzador de siempre y DICE que lo hace", () => {
  const datos = datosCompartidos();
  const { r, app } = instalar({ swiftc: "ninguno", datos, extra: { FC_SIN_SWIFTC: "1" } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /no encuentro swiftc: dejo el lanzador de siempre/);
  assert.match(r.stderr, /xcode-select --install/);
  assert.deepEqual(readdirSync(join(app, "Contents", "MacOS")), ["finanzas"]);
  assert.match(readFileSync(join(app, "Contents", "MacOS", "finanzas"), "utf8"), /nohup sh "\$RAIZ\/\$GUION_APP" abrir/);
  assert.match(r.stdout, /en el navegador/);
});

test("si swiftc falla, también cae al lanzador de siempre y lo dice", () => {
  const datos = datosCompartidos();
  const { r, app } = instalar({ swiftc: "falla", datos });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /no pude compilar la ventana/);
  assert.deepEqual(readdirSync(join(app, "Contents", "MacOS")), ["finanzas"]);
  assert.match(readFileSync(join(app, "Contents", "MacOS", "finanzas"), "utf8"), /avisar\(\)/, "el de navegador, no el binario roto");
});

// ── `reinstalar`: tras un cambio de versión, la ventana rehace SU paquete ────────────────────
// Un paquete propio (las demás pruebas comparten los suyos), que estas pruebas cambian en orden: primero lo que no
// lo toca, después lo que lo rehace.
let PROPIO = null;
const paquetePropio = () => (PROPIO ??= instalarDeVerdad({ swiftc: "ok", datos: datosCompartidos(), extra: {}, args: [] }));
function reinstalar(paquete, { swiftc = "ok", datos = datosCompartidos(), extra = {} } = {}) {
  const { bin } = mentiras(swiftc);
  const copia = copiaInstalada();
  // FC_ESCRITORIO apunta a otra carpeta: el destino es donde ESTÁ el paquete.
  return spawnSync("bash", [copia.instalador, "reinstalar", paquete], {
    cwd: copia.dir, encoding: "utf8",
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_ESCRITORIO: temporal("otro-escritorio-"), FC_DATOS: datos, ...extra },
  });
}
/** Todo lo que hay en el paquete, archivo por archivo, para ver que nada cambió. */
function foto(app) {
  const out = {};
  const recorrer = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true })) { const r = join(dir, e.name); if (e.isDirectory()) recorrer(r); else out[r.slice(app.length)] = readFileSync(r, "latin1"); } };
  recorrer(app);
  return out;
}

test("si la ventana no compila, o no hay swiftc, `reinstalar` no toca el paquete: jamás lo cambia por el lanzador de navegador", () => {
  const { r, app } = paquetePropio();
  assert.equal(r.status, 0, r.stderr);
  const antes = foto(app);
  const falla = reinstalar(app, { swiftc: "falla" });
  assert.equal(falla.status, 1);
  assert.match(falla.stderr, /no pude compilar la ventana de scripts\/ventana-mac: no rehago .*finco\.app, se queda el que hay/);
  assert.deepEqual(foto(app), antes);
  const sin = reinstalar(app, { swiftc: "ninguno", extra: { FC_SIN_SWIFTC: "1" } });
  assert.equal(sin.status, 1);
  assert.match(sin.stderr, /no encuentro swiftc: no rehago/);
  assert.deepEqual(foto(app), antes);
  // Con la ventana compilada pero una carpeta que no deja cambiar el paquete, tampoco queda a medias.
  chmodSync(dirname(app), 0o555);
  try {
    const cerrada = reinstalar(app);
    assert.notEqual(cerrada.status, 0);
    assert.deepEqual(foto(app), antes);
  } finally { chmodSync(dirname(app), 0o755); }
});

test("`reinstalar` sólo rehace un finco.app nuestro, y lo rehace donde está con la versión que quedó instalada", () => {
  const { app, escritorio } = paquetePropio();
  const ajeno = join(temporal("ajeno-"), "finco.app");
  mkdirSync(join(ajeno, "Contents"), { recursive: true });
  writeFileSync(join(ajeno, "Contents", "Info.plist"), "<string>otra.app.cualquiera</string>");
  const otroNombre = join(temporal("renombrado-"), "Otro.app");
  cpSync(app, otroNombre, { recursive: true });
  for (const p of [ajeno, otroNombre, join(escritorio, "no-existe.app")]) {
    const antes = existsSync(p) ? foto(p) : null;
    const no = reinstalar(p);
    assert.equal(no.status, 1, p);
    assert.match(no.stderr, /no rehago .*: no es un finco\.app de este icono/);
    assert.deepEqual(existsSync(p) ? foto(p) : null, antes, "no lo tocó");
  }

  writeFileSync(join(app, "Contents", "Resources", "de-antes"), "x");
  const nueva = temporal("datos-");
  registro(nueva, "v1.1", "fedcba9876543210fedcba9876543210fedcba98");
  const si = reinstalar(app, { datos: nueva });
  assert.equal(si.status, 0, si.stderr);
  const plist = readFileSync(join(app, "Contents", "Info.plist"), "utf8");
  assert.match(plist, /CFBundleShortVersionString<\/key><string>1\.1</);
  assert.match(plist, /CFBundleVersion<\/key><string>fedcba9</);
  assert.ok(!existsSync(join(app, "Contents", "Resources", "de-antes")), "el paquete se rehízo entero, no se retocó");
  assert.deepEqual(readdirSync(join(app, "Contents", "MacOS")).sort(), ["apagar", "cambiar", "finanzas", "ofertas", "reinstalar", "servidor"]);
  assert.deepEqual(readdirSync(escritorio), ["finco.app"], "ni un paquete de más junto al rehecho");
});

test("el `reinstalar` horneado rehace SU paquete y calla; si no puede, dice sólo dónde quedó el detalle", () => {
  const { app } = paquetePropio();
  const guion = join(app, "Contents", "MacOS", "reinstalar");
  execFileSync("bash", ["-n", guion]);
  const tmp = temporal("tmpdir-");
  const log = join(tmp, "finanzas-reinstalar.log");
  const corre = (swiftc, datos) => {
    // El PATH horneado es el de la instalación: se le antepone el de los sustitutos.
    writeFileSync(guion, readFileSync(guion, "utf8").replace(/^PATH=.*$/m, `PATH='${mentiras(swiftc).bin}:${process.env.PATH}'`));
    return spawnSync("sh", [guion], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp, FC_DATOS: datos } });
  };
  const datos = temporal("datos-");
  registro(datos, "v1.2");

  const falla = corre("falla", datos);
  assert.equal(falla.status, 1);
  assert.equal(falla.stdout, `El detalle está en: ${log}\n`, "lo único que la ventana muestra: dónde está el detalle");
  assert.match(readFileSync(log, "utf8"), /no pude compilar la ventana.*no rehago/);
  assert.match(readFileSync(join(app, "Contents", "Info.plist"), "utf8"), /CFBundleShortVersionString<\/key><string>1\.1</);

  const bien = corre("ok", datos);
  assert.equal(bien.status, 0, readFileSync(log, "utf8"));
  assert.equal(bien.stdout, "");
  assert.match(readFileSync(log, "utf8"), /LISTO: .*finco\.app \(versión 1\.2\)/);
  assert.match(readFileSync(join(app, "Contents", "Info.plist"), "utf8"), /CFBundleShortVersionString<\/key><string>1\.2</);
});

// ── el `servidor` generado: el enlace de entrada sólo por la salida estándar ───────────────
test("`servidor` entrega la entrada por la salida estándar (con echo del shell) y NO la deja en el log", () => {
  const datos = datosCompartidos();
  const { app } = instalar({ swiftc: "ok", datos });
  const texto = readFileSync(join(app, "Contents", "MacOS", "servidor"), "utf8");
  // Un repo de mentira cuyo `ops/app.sh abrir` hace lo que el real: pasa el enlace a $FC_ABRIR y avisa por stderr.
  const falso = temporal("repo-falso-");
  mkdirSync(join(falso, "ops"));
  writeFileSync(join(falso, "ops", "app.sh"),
    '#!/bin/sh\n"$FC_ABRIR" "http://127.0.0.1:8096/entrar?t=SECRETO123abcDEF456ghiJKL&ruta=/tablero"\n'
    + 'echo "linea del servidor: GET /entrar?t=SECRETO123abcDEF456ghiJKL" >&2\n[ -z "$FALLA" ] || exit 1\n');
  const log = join(temporal("log-"), "servidor.log");
  const ajustado = texto.replace(/^RAIZ=.*$/m, `RAIZ=${falso}`).replace(/^DIR_NODE=.*$/m, `DIR_NODE=${dirname(process.execPath)}`);
  const guion = join(falso, "servidor");
  writeFileSync(guion, ajustado);
  const corre = (extra) => spawnSync("sh", [guion], { encoding: "utf8", env: { ...process.env, FC_LOG: log, FC_ABRIR: "no-lo-uses", ...extra } });

  const bien = corre({});
  assert.equal(bien.status, 0, bien.stderr);
  assert.match(bien.stdout, /^http:\/\/127\.0\.0\.1:8096\/entrar\?t=SECRETO123abcDEF456ghiJKL&ruta=\/tablero$/m,
    "FC_ABRIR=echo, no el que traía el entorno");
  assert.match(readFileSync(log, "utf8"), /linea del servidor/, "el log recibe la salida de error de la app");

  const mal = corre({ FALLA: "1" });
  assert.equal(mal.status, 1);
  assert.doesNotMatch(mal.stdout.split("\n").filter((l) => !l.startsWith("http://127.0.0.1")).join("\n"), /SECRETO123/,
    "lo que se añade al aviso de fallo lleva el token enmascarado");
  assert.match(mal.stdout, /t=…/);
  assert.match(mal.stdout, /El detalle está en: /);
});

test("`servidor` no pone el token en ninguna línea de comando: FC_ABRIR es el `echo` del shell, no un programa", () => {
  const cuerpo = readFileSync(join(SWIFT, "servidor.sh"), "utf8").split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.match(cuerpo, /^export FC_ABRIR=echo$/m);
  assert.doesNotMatch(cuerpo, /\/bin\/echo|\bopen\b|curl/);
});

test("`quitar` retira el bundle con ventana", () => {
  const datos = datosCompartidos();
  const { escritorio, app } = instalar({ swiftc: "ok", datos });
  assert.ok(existsSync(app));
  const { bin } = mentiras("ninguno");
  const copia = copiaInstalada();
  const q = spawnSync("bash", [copia.instalador, "quitar"], { cwd: copia.dir, encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FC_ESCRITORIO: escritorio } });
  assert.equal(q.status, 0, q.stderr);
  assert.match(q.stdout, /QUITADO: .*finco\.app/);
  assert.deepEqual(readdirSync(escritorio), []);
});

// ── los cuatro destinos del menú son los de la barra de la app (FIC-48 pregunta 4 = juntar) ───────────────────────────────
test("⌘1 a ⌘4 llevan a los MISMOS cuatro destinos, en el mismo orden, que la barra de arriba de la app", () => {
  const html = pagina({ titulo: "t", encabezado: "e", cuerpo: "c" });
  const barra = [...html.matchAll(/<a [^>]*href="(\/[a-z]+)"[^>]*>\s*(?:<svg[\s\S]*?<\/svg>)?\s*<span[^>]*>([^<]+)</g)]
    .slice(0, 4).map((m) => [m[2], m[1]]);
  assert.equal(barra.length, 4);
  const swift = readFileSync(join(SWIFT, "Destino.swift"), "utf8");
  const declarados = [...swift.matchAll(/\("([^"]+)", "(\/[a-z]+)"\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(declarados, barra);
});

test("«Novedades» es la ruta que sirve la app", async () => {
  const { RUTAS } = await import("./app-local/contrato.mjs");
  assert.match(readFileSync(join(SWIFT, "Destino.swift"), "utf8"), new RegExp(`static let novedades = "${RUTAS.novedades}"`));
});
