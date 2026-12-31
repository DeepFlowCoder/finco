// ops-app.test — `ops/app.sh` y el modo `--app` del receptor: lo que TIENE que correr en la forja
// (SPEC-app-local§6, §12; PR 2).
//
// DOS MITADES, como `ops-huecos.test.mjs`:
//   · by syntax, the decisions written in the script and the receiver (only the listener, TERM before KILL, no
//     tailnet, the entry that is never printed, the gatekeeper before the clock); and `estado` and `cerrar` live,
//     against another app's listener and against the server `abrir` started;
//   · EN VIVO pero SIN el guion: el receptor `--app` sobre un puerto efímero y un ledger sintético,
//     preguntado por HTTP con cabeceras a mano (Host, Origin, Cookie). Es lo que el CI puede medir:
//     el guion entero —`lsof`, `open`, el segundo `abrir`— lo mide en la Mac
//     `tests/herramientas/falsar-app-local.sh`.
//
// Ningún test lee `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, chmodSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { LIMITE_COLUMNAS, lineasQueExceden } from "./plan-verificacion.mjs";
import { RUTAS_DE_ENTRADA } from "./app-local/contrato.mjs";
import { destinoDeEntrada } from "./app-local/insumos.mjs";
import { TOPE_DEL_CUERPO } from "./recepcion-pdf.mjs";
import { sembrarLedger, CENTINELA } from "../../tests/fixtures/categorizacion/ledgers-sinteticos.mjs";
import { fuenteDeLaFamilia, fuenteDeLaParte } from "../../tests/herramientas/fuente-receptor.mjs";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUTA = join(RAIZ, "ops", "app.sh");
const GUION = readFileSync(RUTA, "utf8");
// EL CÓDIGO SIN LA PROSA: la cabecera nombra lo prohibido para explicar por qué no está.
const CODIGO = GUION.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const RECEPTOR = readFileSync(join(RAIZ, "scripts", "onboarding-formulario.mjs"), "utf8");
const RECEPTOR_CODIGO = RECEPTOR.split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
// The receiver and its `scripts/lib/receptor-*.mjs` parts: a rule about every terminal line reads them all.
const FAMILIA_CODIGO = fuenteDeLaFamilia().split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");

const lineasDeUso = (texto) => texto.split("\n").filter((l) => /^#\s+sh ops\/app\.sh /.test(l)).map((l) => l.replace(/^#\s+/, ""));
const bloque = (desde, hasta) => CODIGO.slice(CODIGO.indexOf(desde), CODIGO.indexOf(hasta, CODIGO.indexOf(desde) + desde.length));

// ─────────────────────────────────────────────────────────────────────────────────────────
// 1 · EL GUION
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§APP-SH-1 · el guion es bash válido y toda línea pegable cabe en la terminal del capitán", () => {
  execFileSync("bash", ["-n", RUTA], { encoding: "utf8" });
  const lineas = lineasDeUso(GUION);
  assert.deepEqual(lineas, ["sh ops/app.sh abrir", "sh ops/app.sh estado", "sh ops/app.sh cerrar"]);
  assert.deepEqual(lineasQueExceden(lineas), [], `ninguna puede pasar de ${LIMITE_COLUMNAS} columnas`);
});

test("§APP-SH-2 · SÓLO 127.0.0.1: el guion no publica nada en ninguna red (SPEC-app-local§6.1)", () => {
  for (const prohibido of [/tailscale/i, /\bserve\b/i, /funnel/i, /0\.0\.0\.0/, /\bshare\b/i]) {
    assert.doesNotMatch(CODIGO, prohibido);
  }
  assert.match(CODIGO, /campo puertoApp --raiz/, "the app's own port comes from its installation's row (8096 for row 1), never a literal");
  // La puerta por minutos se retiró: `ops/pagos.sh` no declara puerto ni publica en la tailnet.
  const pagos = readFileSync(join(RAIZ, "ops", "pagos.sh"), "utf8")
    .split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
  assert.doesNotMatch(pagos, /PUERTO_PAGOS|tailscale|\b8097\b/);
});

test("§APP-SH-3 · `quien` mira SÓLO el listener; `cerrar` va TERM → KILL → COMPRUEBA y sale ≠ 0 si sigue tomado", () => {
  const quien = CODIGO.match(/^quien\(\)\s*\{.*$/m);
  assert.ok(quien);
  assert.match(quien[0], /puerto_quien "\$PUERTO"/);
  // the listener-only search lives once, in the shared probe
  assert.match(readFileSync(join(RAIZ, "scripts", "lib", "puerto-escucha.sh"), "utf8"), /-sTCP:LISTEN/);
  assert.doesNotMatch(CODIGO, /lsof\s+-ti\s+tcp:/i);
  const cerrar = bloque("cerrar() {", "limpiar() {");
  const term = cerrar.indexOf('kill "$pid"');
  const forzado = cerrar.indexOf("kill -KILL");
  assert.ok(term > 0 && forzado > term, "TERM primero (el receptor cancela sus hijos), KILL último recurso");
  const chequeo = cerrar.lastIndexOf('if [ -n "$(quien)" ]');
  assert.ok(chequeo > forzado);
  assert.match(cerrar.slice(chequeo), /NO SE APAGÓ[\s\S]*return 1/);
});

test("a listener owned by another app is reported as such and survives a close request", async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const run = action => spawnSync("bash", [RUTA, action], { encoding: "utf8", env: { ...process.env, PUERTO_APP: String(server.address().port) } });
    assert.match(run("estado").stdout, /OCUPADO POR OTRO/);
    assert.equal(run("cerrar").status, 1);
    assert.match(run("estado").stdout, /OCUPADO POR OTRO/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

// Bug: on Linux `ps -o comm=` prints the main thread's name, which Node renames node-MainThread, so the
// server `abrir` started read as another app's, `cerrar` left it running and the slow suite never ended.
// Intent: macOS runs `sh ops/app.sh abrir` as Bash in POSIX mode; the documented command must open, report and close the same way.
const correrComoPropio = async (modo) => {
  const d = mkdtempSync(join(tmpdir(), "app-sh-propio-"));
  const tmp = join(d, "tmp");
  mkdirSync(tmp);
  const puerto = await puertoLibre();
  const enlace = join(d, "enlace.txt");
  const abridor = join(d, "abrir.sh");
  writeFileSync(abridor, `#!/bin/sh\necho "$1" > "${enlace}"\n`, { mode: 0o755 });
  const env = {
    ...process.env, TMPDIR: tmp, PUERTO_APP: String(puerto), FC_ABRIR: abridor, FC_DB: join(tmp, "l.sqlite"),
    FC_SESIONES: join(d, "s.jsonl"), FC_LOCAL: join(d, "local.json"), FC_STORE: join(d, "recl.json"), FC_SESION: join(d, "ses.json"),
    FC_RAIZ: d, FC_BITACORA: join(d, "asesor"), FC_REGISTRO_ESCRITURA: join(d, "registro.log"),
    FC_CANDADOS_RAIZ: join(d, "candados"), FC_HOGAR_RAIZ: tmp,
  };
  const run = action => spawnSync("bash", [...modo, RUTA, action], { cwd: RAIZ, encoding: "utf8", env });
  // Its own process group, so the cleanup reaches the server even when `cerrar` refuses it: an orphan server holds the
  // test file open until the job's time limit.
  const abrir = spawn("bash", [...modo, RUTA, "abrir"], { cwd: RAIZ, env, detached: true, stdio: "ignore" });
  const ended = new Promise(resolve => abrir.on("exit", () => resolve("ended")));
  try {
    assert.ok(await hasta(() => existsSync(enlace), { ms: 30000 }), "abrir never handed the entry link to the browser");
    const estado = run("estado").stdout;
    assert.match(estado, new RegExp(`^ENCENDIDA: puerto ${puerto}, PID \\d+$`, "m"));
    const cerrar = run("cerrar");
    assert.equal(cerrar.status, 0, cerrar.stderr);
    assert.match(cerrar.stdout, new RegExp(`^APAGADO: puerto ${puerto} cerrado\\.$`, "m"));
    assert.equal(await Promise.race([ended, esperar(10000).then(() => "still running")]), "ended", "abrir's server outlived cerrar");
  } finally {
    try { process.kill(-abrir.pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
    rmSync(d, { recursive: true, force: true });
  }
};

test("the server abrir started reads as finco's own: estado says ENCENDIDA and cerrar stops it", () => correrComoPropio([]));
test("the same journey holds when abrir, estado and cerrar run in POSIX mode like macOS sh", () => correrComoPropio(["--posix"]));

test("§APP-SH-5 · dos `abrir` no levantan dos servidores: la app viva recibe SIGUSR2 (entrada nueva) y nada más", () => {
  const abrir = bloque("  abrir)", "  estado)");
  const reuso = abrir.indexOf("ya estaba encendida");
  const salida = abrir.indexOf("exit 0", reuso);
  assert.ok(reuso > 0 && salida > reuso);
  assert.doesNotMatch(abrir.slice(abrir.indexOf("if esNuestro"), salida), /node\s+"\$CLI"/, "eso sería el segundo servidor");
  assert.match(abrir.slice(abrir.indexOf("if esNuestro"), salida), /kill -USR2 /);
  // El único `kill` de `abrir` es la señal que pide una entrada: no mata a nadie.
  assert.deepEqual(abrir.match(/kill[^\n]*/g), ['kill -USR2 "$pid"']);
  assert.match(abrir, /lo tiene OTRO proceso[\s\S]*exit 1/, "el puerto de un tercero se niega, no se mata");
});

test("§APP-SH-6 · la ENTRADA no se imprime: sólo viaja al navegador, y el archivo se borra antes de abrirlo", () => {
  const entrar = bloque("entrarConLaEntrada() {", "esperarYEntrar() {");
  const lee = entrar.indexOf('t="$(cat "$ENTRADA")"');
  const borra = entrar.indexOf('rm -f "$ENTRADA"');
  const abre = entrar.indexOf('"$ABRIR" "http://127.0.0.1:$PUERTO/entrar?t=$t&ruta=${RUTA_INICIAL//#/%23}"');
  assert.ok(lee > 0 && borra > lee && abre > borra, "leer, BORRAR y recién entonces abrir");
  for (const l of CODIGO.split("\n").filter((x) => /\becho\b|printf/.test(x))) {
    assert.doesNotMatch(l, /\$t\b|\$\{t\}|entrar\?t=|cat "\$ENTRADA"/, `una línea que imprime la entrada: ${l.trim()}`);
  }
  assert.match(CODIGO, /chmod 700 "\$DIR_ENTRADA"/, "el directorio de la entrada es del capitán y de nadie más");
});

test("§APP-SH-7 · las variables del falsador no se documentan en el uso, y el guion pasa las CUATRO rutas al receptor", () => {
  for (const l of lineasDeUso(GUION)) assert.doesNotMatch(l, /FC_|PUERTO_APP/);
  const node = CODIGO.slice(CODIGO.indexOf('node "$CLI" --app'));
  for (const b of ["--puerto", "--entrada", "--db", "--local", "--reclasificaciones", "--sesion"]) assert.ok(node.includes(b), b);
  assert.doesNotMatch(CODIGO, /--montos|montos=1/, "D2: no hay permiso de montos que pedir; la cookie es el permiso");
});

test("§APP-SH-8 · la app ABRE en el tablero del hogar (recibo 0303) —o en Tu registro si el libro está vacío—: el guion pide `/tablero` por defecto y el receptor sólo redirige a la lista cerrada", () => {
  assert.match(CODIGO, /^RUTA_INICIAL="\$\{FC_RUTA_INICIAL:-\/tablero\}"$/m);
  const permitidas = [...(CODIGO.match(/^\[ "\$RUTA_INICIAL" = .*$/m)?.[0] ?? "").matchAll(/= "([^"]+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(permitidas, [...RUTAS_DE_ENTRADA].sort(), "el guion y el receptor admiten las MISMAS rutas");
  const entrar = RECEPTOR_CODIGO.slice(RECEPTOR_CODIGO.indexOf("function entrarAppLocal"), RECEPTOR_CODIGO.indexOf("function rechazarEnLaPuerta"));
  assert.match(entrar, /function entrarAppLocal\(res, destino = RUTA_DE_ENTRADA\)/);
  assert.match(entrar, /location: destinoDeEntrada\(destino, RUTAS_APP_LOCAL\.db\),/);
  assert.equal(destinoDeEntrada("/inventada", "/no/hay/libro.sqlite"), "/tablero", "un destino desconocido cae al tablero");
  assert.equal(destinoDeEntrada("/registro#confirmar-un-dato", "/no/hay/libro.sqlite"), "/registro#confirmar-un-dato");
});

test("§APP-SH-9 · `abrir` le pasa al receptor las rutas de descarte, y el registro de lo aplicado va junto a TUS reglas (D9)", () => {
  const d = mkdtempSync(join(tmpdir(), "app-sh-args-"));
  try {
    const bin = join(d, "bin");
    mkdirSync(bin);
    const args = join(d, "args.txt");
    writeFileSync(join(bin, "node"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${args}"\n`, { mode: 0o755 });
    const r = spawnSync("bash", [RUTA, "abrir"], {
      cwd: RAIZ, encoding: "utf8", timeout: 20000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: d, PUERTO_APP: "1", FC_ABRIR: "true",
        FC_DB: join(d, "l.sqlite"), FC_SESIONES: join(d, "s.jsonl"), FC_LOCAL: join(d, "reglas", "local.json"),
        FC_STORE: join(d, "recl.json"), FC_SESION: join(d, "ses.json"), FC_ESTADOS: join(d, "estados"), FC_RAIZ: join(d, "raiz") },
    });
    assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
    const a = readFileSync(args, "utf8").split("\n");
    const valor = (b) => a[a.indexOf(b) + 1];
    assert.ok(a.includes("--app"));
    assert.equal(valor("--reclasificaciones"), join(d, "recl.json"));
    assert.equal(valor("--aplicado"), join(d, "reglas", "categorizacion-aplicado.json"));
    // La raíz de descarte del recorte (recibo 0338): con FC_RAIZ viaja; sin ella, el receptor usa el repo.
    assert.equal(valor("--raiz"), join(d, "raiz"));
    assert.match(CODIGO, /^\[ -n "\$\{FC_RAIZ:-\}" \] && RAIZ_EXTRA=\(--raiz "\$FC_RAIZ"\)$/m);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 2 · EL RECEPTOR `--app`, por sintaxis
// ─────────────────────────────────────────────────────────────────────────────────────────

test("§APP-RX-1 · el portero corre ANTES del reloj y del despacho, y un `!ok` corta la petición", () => {
  const rama = RECEPTOR_CODIGO.slice(RECEPTOR_CODIGO.indexOf("if (MODO_APP_LOCAL) {\n    const consulta"));
  const guard = rama.indexOf("juzgarAppLocal(");
  const corte = rama.search(/if \(!veredicto\.ok\) return rechazarEnLaPuerta\(/);
  const reloj = rama.indexOf("reiniciarReloj()");
  const despacho = rama.indexOf("despacharAppLocal(");
  assert.ok(guard > 0 && corte > guard && reloj > corte && despacho > reloj, "portero → corte → reloj → despacho");
  assert.match(rama, /despacharAppLocal\(req, res, ruta, consulta, veredicto\.sesion\);\n  \}/, "la app local sale sin tocar nada más");
});

test("§APP-RX-2 · la ENTRADA y la SESIÓN jamás pasan por la terminal", () => {
  // Se juzga lo que se INTERPOLA o se pasa como argumento, no la prosa que la terminal le dice al
  // capitán («sin la cookie que deja…» es una frase, no la cookie).
  const PUERTA = /ENTRADA|\btoken\b|\bsesion\b|SESIONES|cookie|consulta|cuerpo|headers/;
  for (const l of FAMILIA_CODIGO.split("\n").filter((x) => /console\.(log|error)/.test(x))) {
    for (const [, dentro] of l.matchAll(/\$\{([^}]*)\}/g)) assert.doesNotMatch(dentro, PUERTA, `interpola algo de la puerta: ${l.trim()}`);
    assert.doesNotMatch(l, /console\.(log|error)\(\s*(ENTRADA|token|sesion|SESIONES|cookie)/, l.trim());
  }
  const acunar = RECEPTOR_CODIGO.slice(RECEPTOR_CODIGO.indexOf("function acunarEntrada"), RECEPTOR_CODIGO.indexOf("function entrarAppLocal"));
  assert.doesNotMatch(acunar, /console\./);
  assert.match(acunar, /mode: 0o600/);
});

test("§APP-RX-3 · `--app --html` se niega, y la app no se mezcla con las superficies de huecos", () => {
  assert.match(RECEPTOR_CODIGO, /if \(MODO_APP_LOCAL && args\.html\)/);
  assert.match(RECEPTOR_CODIGO, /if \(MODO_APP_LOCAL && MODO_PUERTA\)/,
    "ni con la puerta de pagos, que sí se publica en la tailnet");
  assert.match(RECEPTOR_CODIGO, /if \(args\.verificar === true \|\| args\["huecos-app"\] === true\) \{/, "las superficies de huecos retiradas se niegan por nombre (recibo 0319)");
  assert.match(RECEPTOR_CODIGO, /if \(!MODO_APP_LOCAL && \["entrada", "local", "reclasificaciones", "sesion"[^\]]*\]\.some/,
    "sus banderas son suyas: en otra superficie se niegan, no se ignoran");
  assert.match(RECEPTOR_CODIGO, /const TECHO_SEGUNDOS_APP_LOCAL = 14400;/, "D7: 4 h de techo");
  assert.match(RECEPTOR_CODIGO, /const TECHO_DEL_MODO = MODO_PAGOS \? TECHO_PAGOS : MODO_APP_LOCAL \? TECHO_SEGUNDOS_APP_LOCAL : TECHO_SEGUNDOS;/);
  // No sugiere la tailnet: la rama de la app sale del banner antes de las líneas de `tailscale serve`.
  const banner = fuenteDeLaParte("encendido").slice(fuenteDeLaParte("encendido").indexOf("export function anunciarEncendido("));
  const app = banner.indexOf("if (MODO_APP_LOCAL) {");
  const sale = banner.indexOf("return;", app);
  assert.ok(app > 0 && sale > app && sale < banner.indexOf("tailscale serve"));
});

function receptor(args) {
  return spawnSync(process.execPath, ["scripts/onboarding-formulario.mjs", ...args], { cwd: RAIZ, encoding: "utf8", timeout: 20000 });
}

test("§APP-RX-4 · se niega ANTES de escuchar, nombrado: --html, sin --entrada, directorio abierto, con otra superficie", () => {
  const d = mkdtempSync(join(tmpdir(), "app-rx-"));
  try {
    const html = join(d, "volcado.html");
    let r = receptor(["--app", "--html", html, "--entrada", join(d, "e")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[app-local-a-archivo\]/);
    assert.equal(existsSync(html), false, "se volcó la página");
    r = receptor(["--app"]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[app-sin-entrada\]/);
    r = receptor(["--app", "--huecos-app", "--entrada", join(d, "e")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[superficie-retirada\]/);
    assert.match(r.stderr, /sh ops\/huecos\.sh abrir/, "y dice a dónde se fue");
    r = receptor(["--app", "--pagos", "--entrada", join(d, "e")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[dos-superficies\]/);
    r = receptor(["--etiqueta", "Sint", "--entrada", join(d, "e")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[bandera-de-app\]/);
    r = receptor(["--etiqueta", "Sint", "--aplicado", join(d, "a.json")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[bandera-de-app\]/, "el registro de lo aplicado es de la app: en otra superficie se niega");
    assert.equal(existsSync(join(d, "a.json")), false);
    const abierto = join(d, "abierto");
    mkdirSync(abierto);
    chmodSync(abierto, 0o755);
    // La ficha de «Tu registro» escribe por `set-*`: el par --db/--store viaja junto (recibo 0312).
    r = receptor(["--app", "--entrada", join(d, "e"), "--db", join(d, "nada.sqlite")]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\[db-sin-store\]/);
    r = receptor(["--app", "--entrada", join(abierto, "e"), "--db", join(d, "nada.sqlite"), "--store", join(d, "s.jsonl")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[entrada-directorio-abierto\]/);
    r = receptor(["--app", "--entrada", join(d, "no-existe", "e")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[entrada-sin-directorio\]/);
    // Insumos: sin ledger se dice ACÁ, antes de escuchar.
    r = receptor(["--app", "--entrada", join(d, "e"), "--db", join(d, "nada.sqlite"), "--store", join(d, "s.jsonl"), "--local", join(d, "l.json"), "--reclasificaciones", join(d, "r.json"), "--sesion", join(d, "s.json")]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /\[sin-ledger\]/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// ─────────────────────────────────────────────────────────────────────────────────────────
// 3 · EN VIVO: el receptor `--app` sobre un puerto efímero (sin el guion)
// ─────────────────────────────────────────────────────────────────────────────────────────

function puertoLibre() {
  return new Promise((resolver, rechazar) => {
    const s = createServer();
    s.unref();
    s.on("error", rechazar);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolver(port)); });
  });
}

/** Una petición con cabeceras a mano (Host, Origin, Cookie), como no la dejaría armar un navegador. */
function pedir(puerto, { metodo = "GET", ruta = "/", cabeceras = {}, cuerpo = null } = {}) {
  return new Promise((resolver, rechazar) => {
    const req = request({ host: "127.0.0.1", port: puerto, method: metodo, path: ruta, headers: { host: `127.0.0.1:${puerto}`, ...cabeceras } }, (res) => {
      const trozos = [];
      res.on("data", (t) => trozos.push(t));
      res.on("end", () => resolver({ codigo: res.statusCode, cabeceras: res.headers, cuerpo: Buffer.concat(trozos).toString("utf8") }));
    });
    req.on("error", rechazar);
    if (cuerpo) req.write(cuerpo);
    req.end();
  });
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
async function hasta(cond, { ms = 15000, paso = 50 } = {}) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) { if (await cond()) return true; await esperar(paso); }
  return false;
}

test("§APP-VIVO · el portero por HTTP: 403 sin cookie (cero bytes del modelo), entrada de UN uso, Host y Origin ajenos 403, el botón apaga y libera el puerto", async () => {
  const d = mkdtempSync(join(tmpdir(), "app-vivo-"));
  const dirEntrada = join(d, "entrada");
  mkdirSync(dirEntrada, { mode: 0o700 });
  chmodSync(dirEntrada, 0o700);
  const db = join(d, "l.sqlite");
  await sembrarLedger("grupos", db, { raiz: RAIZ });
  const puerto = await puertoLibre();
  const entrada = join(dirEntrada, "e");
  const hijo = spawn(process.execPath, ["scripts/onboarding-formulario.mjs", "--app", "--puerto", String(puerto), "--entrada", entrada,
    "--db", db, "--store", join(d, "sesiones.jsonl"), "--local", join(d, "local.json"), "--reclasificaciones", join(d, "recl.json"), "--sesion", join(d, "ses.json"),
    // La raíz de los estados es de descarte: la recepción de PDF (I4) jamás mira el `data/` del repo.
    "--raiz", d], { cwd: RAIZ });
  let terminal = "";
  hijo.stdout.on("data", (t) => { terminal += t; });
  hijo.stderr.on("data", (t) => { terminal += t; });
  const salio = new Promise((r) => hijo.on("exit", (code) => r(code)));
  try {
    assert.ok(await hasta(() => existsSync(entrada)), `no dejó la entrada:\n${terminal}`);
    assert.equal(statSync(entrada).mode & 0o777, 0o600);
    const t = readFileSync(entrada, "utf8").trim();
    assert.match(t, /^[0-9a-f]{64}$/);
    assert.ok(!terminal.includes(t), "la entrada salió por la terminal");

    // Sin cookie: 403 en la portada, y ni un byte del modelo.
    const sin = await pedir(puerto);
    assert.equal(sin.codigo, 403);
    for (const s of [CENTINELA, "QZX", "1,500.00", "PLATAFX"]) assert.ok(!sin.cuerpo.includes(s), s);
    // La entrada: con Host ajeno no se consume; con el propio, 303 + cookie; la segunda vez, 403.
    assert.equal((await pedir(puerto, { ruta: `/entrar?t=${t}`, cabeceras: { host: `evil.example:${puerto}` } })).codigo, 403);
    const entrar = await pedir(puerto, { ruta: `/entrar?t=${t}` });
    assert.equal(entrar.codigo, 303);
    assert.equal(entrar.cabeceras.location, "/tablero", "la app abre en el tablero del hogar (recibo 0303)");
    const setCookie = String(entrar.cabeceras["set-cookie"]);
    assert.match(setCookie, /^sesion=[0-9a-f]{64}; HttpOnly; SameSite=Strict; Path=\/$/);
    assert.equal((await pedir(puerto, { ruta: `/entrar?t=${t}` })).codigo, 403, "la entrada se pudo usar dos veces");
    const cookie = setCookie.split(";")[0];

    // Con la cookie: la página (con sus montos, D2) y las cabeceras de siempre.
    const grupos = await pedir(puerto, { ruta: "/grupos", cabeceras: { cookie } });
    assert.equal(grupos.codigo, 200);
    assert.ok(grupos.cuerpo.includes("$1,500.00"), "control positivo: con la cookie la pantalla sí trae el monto");
    assert.equal(grupos.cabeceras["cache-control"], "no-store");
    assert.equal(grupos.cabeceras["referrer-policy"], "same-origin");
    assert.equal(grupos.cabeceras["x-content-type-options"], "nosniff");
    // La CSP de ESTE modo gana `img-src 'self'` (D4, §6.5: el recorte del PDF) y `script-src
    // 'self'` (D-GASTO 2026-11-11: el JS acotado de «Tu gasto»), y nada más.
    assert.equal(grupos.cabeceras["content-security-policy"], "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; manifest-src 'self'; script-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
    assert.equal(grupos.cabeceras["x-frame-options"], "DENY");
    // El recorte también está detrás del portero: sin la cookie, 403 `sin-sesion` y cero bytes de un PNG.
    const recorteSin = await pedir(puerto, { ruta: `/recorte?institucion=x&periodo=2026-01&sha=${"a".repeat(64)}&ref=p1:1` });
    assert.equal(recorteSin.codigo, 403);
    assert.match(recorteSin.cuerpo, /sin-sesion/);
    assert.notEqual(recorteSin.cabeceras["content-type"], "image/png");
    // Con la cookie, una ruta inventada se niega NOMBRADA (400), sin leer un documento.
    const recorteFuera = await pedir(puerto, { ruta: `/recorte?institucion=inventada&periodo=2026-01&sha=${"a".repeat(64)}&ref=p1:1&archivo=/etc/hosts`, cabeceras: { cookie } });
    assert.equal(recorteFuera.codigo, 400);
    assert.match(recorteFuera.cuerpo, /archivo-fuera-de-la-carpeta/);
    // La ruta RETIRADA `/graficas` (recibo 0318) lleva al tablero por el receptor real, con las cabeceras
    // de siempre; sin la cookie, el portero la niega como a todas.
    const viejas = await pedir(puerto, { ruta: "/graficas", cabeceras: { cookie } });
    assert.equal(viejas.codigo, 303);
    assert.equal(viejas.cabeceras.location, "/tablero");
    assert.equal(viejas.cabeceras["x-content-type-options"], "nosniff");
    assert.equal((await pedir(puerto, { ruta: "/graficas" })).codigo, 403);
    // Host ajeno CON cookie, Origin foráneo CON cookie, y un cuerpo que no es formulario: 403/403/415.
    assert.equal((await pedir(puerto, { ruta: "/grupos", cabeceras: { cookie, host: `evil.example:${puerto}` } })).codigo, 403);
    const csrf = await pedir(puerto, { metodo: "POST", ruta: "/apagar", cabeceras: { cookie, origin: "https://evil.example" } });
    assert.equal(csrf.codigo, 403, "un POST cruzado apagó la app");
    assert.equal((await pedir(puerto, { metodo: "POST", ruta: "/grupos/simular", cabeceras: { cookie, "content-type": "application/json" }, cuerpo: "{}" })).codigo, 415);
    // I4 (recibo 0392): sólo la recepción de PDF y la caja del libro compartido son multipart. Otro cuerpo ⇒ 415; un multipart
    // roto ⇒ 400 nombrado; pasado el techo del lote ⇒ 413 dicho, sin guardar ni un byte (ninguno toca disco).
    assert.equal((await pedir(puerto, { metodo: "POST", ruta: "/estados/recibir", cabeceras: { cookie, "content-type": "application/x-www-form-urlencoded" }, cuerpo: "pdf=x" })).codigo, 415);
    assert.equal((await pedir(puerto, { metodo: "POST", ruta: "/grupos/simular", cabeceras: { cookie, "content-type": "multipart/form-data; boundary=x" }, cuerpo: "--x--" })).codigo, 415, "multipart sólo en la recepción");
    const roto = await pedir(puerto, { metodo: "POST", ruta: "/estados/recibir", cabeceras: { cookie, "content-type": "multipart/form-data; boundary=x" }, cuerpo: "basura" });
    assert.equal(roto.codigo, 400);
    assert.match(roto.cuerpo, /data-hueco="multipart-ilegible"/);
    const enorme = await pedir(puerto, { metodo: "POST", ruta: "/estados/recibir", cabeceras: { cookie, "content-type": "multipart/form-data; boundary=x" }, cuerpo: Buffer.alloc(TOPE_DEL_CUERPO + 1024 * 1024) });
    assert.equal(enorme.codigo, 413);
    assert.match(enorme.cuerpo, /data-hueco="lote-muy-grande"/);
    // La terminal: método · ruta · código y motivos, ni un centinela.
    for (const s of [CENTINELA, "QZX", "1,500.00", t, cookie.split("=")[1]]) assert.ok(!terminal.includes(s), `la terminal mostró «${s.slice(0, 12)}…»`);
    // El botón de apagar (con cookie y sin Origin ajeno) contesta y DESPUÉS apaga; el puerto queda libre.
    const apagar = await pedir(puerto, { metodo: "POST", ruta: "/apagar", cabeceras: { cookie, origin: `http://127.0.0.1:${puerto}` } });
    assert.equal(apagar.codigo, 200);
    assert.equal(await Promise.race([salio, esperar(10000).then(() => "colgado")]), 0);
    await assert.rejects(pedir(puerto), /ECONNREFUSED/, "alguien sigue escuchando");
    assert.equal(existsSync(entrada), false, "la entrada sobrevivió al apagado");
    assert.deepEqual(readdirSync(d).sort(), ["entrada", "l.sqlite"], "la app escribió algo sin un acto confirmado");
  } finally {
    hijo.kill("SIGKILL");
    rmSync(d, { recursive: true, force: true });
  }
});
