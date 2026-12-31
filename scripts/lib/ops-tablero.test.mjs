// Tests de la PUERTA PERMANENTE como servicio (SPEC-tablero§14-J, PR 2): `ops/tablero.sh`, el
// envoltorio `scripts/tablero-siempre.sh`, el modo `--tablero` del receptor y su plist.
//
// Dos clases de medición, como `ops-pagos.test.mjs`:
//   · por SINTAXIS sobre el CÓDIGO de los dos guiones (sin comentarios: la cabecera NOMBRA lo
//     prohibido para explicarlo) — lo que el CI vuelve a correr en cada PR;
//   · EN VIVO con DESCARTES primero en el PATH (`tests/herramientas/stubs-tablero.mjs`): un
//     `tailscale`, un `launchctl` y un `caffeinate` falsos, un HOME y un directorio de LaunchAgents
//     temporales, un ledger SINTÉTICO con un centinela y un puerto al azar. Ninguna prueba invoca el
//     tailscale real, carga un plist en el launchd real, escribe en ~/Library ni abre `data/`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { crearStubs, perilla, sembrarLedger, NOMBRE_SINT, CUENTA_SINT, CENTINELA, WHOIS_LENTO_S } from "../../tests/herramientas/stubs-tablero.mjs";
import { puertoDeDescarte } from "../../tests/herramientas/puerto-de-descarte.mjs";
import { PUERTO_TABLERO } from "./tablero-siempre.mjs";
import { leerSesiones, escribirSesiones } from "./sesiones-disco.mjs";
import { WHOIS_CADA_SEGUNDOS } from "./sesiones-telefono.mjs";
import { ARCHIVO_PUNTERO, DIR_GENERACIONES } from "./hogar-unidad.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(HERE, "..", "..");
const GUION = join(RAIZ, "ops", "tablero.sh");
const ENVOLTORIO = join(RAIZ, "scripts", "tablero-siempre.sh");
const sinComentarios = (t) => t.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const CODIGO = sinComentarios(readFileSync(GUION, "utf8"));
const CODIGO_ENV = sinComentarios(readFileSync(ENVOLTORIO, "utf8"));

/** Las INVOCACIONES de tailscale de un guion: lo que va en un `echo`/`decir` es texto, no una invocación. */
function invocaciones(codigo) {
  return codigo.split("\n").flatMap((l) => [...l.matchAll(/tailscale [^|;)]*/g)]
    .filter((m) => !/\b(echo|decir)\b/.test(l.slice(0, m.index))).map((m) => m[0].trim()));
}

// ─── SINTAXIS ─────────────────────────────────────────────────────────────────────────────

// Lo que el capitán LEE no es lo que el guion HACE: `estado` tiene que poder decir «⚠ FUNNEL
// ENCENDIDO». Se quita SÓLO el texto entre comillas de un `echo`; todo lo demás de la línea se juzga.
const sinTextos = (c) => c.split("\n").map((l) => l.replace(/\becho "[^"]*"/g, "echo")).join("\n");

test("sintaxis: JAMÁS funnel, 0.0.0.0, https ni share en el código de ops/tablero.sh y del envoltorio", () => {
  assert.match(CODIGO, /FUNNEL ENCENDIDO/, "estado dejó de alarmar Funnel: la exención de los echo sería vacía");
  for (const [nombre, c] of [["ops/tablero.sh", sinTextos(CODIGO)], ["scripts/tablero-siempre.sh", sinTextos(CODIGO_ENV)]]) {
    for (const p of [/funnel/i, /0\.0\.0\.0/, /\bshare\b/i, /--https/, /https:\/\//]) {
      assert.doesNotMatch(c, p, `${nombre} menciona ${p} fuera de un comentario`);
    }
  }
});

test("sintaxis: el ENVOLTORIO invoca tailscale en TRES formas, y la única que publica va a 127.0.0.1 por --http", () => {
  const formas = [
    /^tailscale status --json/,
    /^tailscale serve --http="\$PUERTO" "http:\/\/127\.0\.0\.1:\$PUERTO"/,
    /^tailscale serve status --json/,
  ];
  const usos = invocaciones(CODIGO_ENV);
  assert.ok(usos.length >= 3, `el envoltorio dejó de usar tailscale: la medición sería vacía (${usos})`);
  for (const u of usos) assert.ok(formas.some((f) => f.test(u)), `forma no admitida en el envoltorio: ${u}`);
  assert.equal(usos.filter((u) => /^tailscale serve --http=/.test(u)).length, 1, "una sola publicación");
  // The access is a foreground session this run ends by terminating it: no --bg, and nothing is ever removed by port.
  assert.ok(!usos.some((u) => /--bg|\boff\b/.test(u)), "the wrapper publishes without --bg and never removes a rule by port");
});

test("sintaxis: ops/tablero.sh NO publica ni quita reglas: dos formas, ninguna con --bg ni off (la regla del puerto compartido es del envoltorio)", () => {
  const formas = [/^tailscale status --json/, /^tailscale serve status --json/];
  const usos = invocaciones(CODIGO);
  assert.ok(usos.length >= 2, "ops/tablero.sh dejó de usar tailscale: la medición sería vacía");
  for (const u of usos) assert.ok(formas.some((f) => f.test(u)), `forma no admitida en ops/tablero.sh: ${u}`);
  assert.ok(!usos.some((u) => /--bg/.test(u)));
});

test("sintaxis: el envoltorio pone el trap ANTES de publicar, publica DESPUÉS de ver SU listener, y corre bajo caffeinate -s", () => {
  const trap = CODIGO_ENV.indexOf("trap cerrar_acceso EXIT");
  const term = CODIGO_ENV.indexOf("trap terminar INT TERM");
  const listo = CODIGO_ENV.indexOf('if [ "$LISTO" -ne 1 ]');
  const pub = CODIGO_ENV.indexOf('tailscale serve --http="$PUERTO" "http');
  const tn = CODIGO_ENV.indexOf("tablero-telefono.mjs tailnet");
  assert.ok(tn > 0 && tn < pub, "sin nombre y cuenta de la tailnet, no se publica nada");
  assert.ok(trap > 0 && term > 0 && trap < pub && term < pub, "publicar sin el trap puesto deja la regla colgante si algo falla");
  assert.ok(listo > 0 && listo < pub, "se publica sólo cuando el listener es el del receptor");
  // the listener is read only from a clean lsof answer: a partial one (exit 1 with a number, or a diagnostic) names nobody
  assert.match(CODIGO_ENV, /quien\(\) \{ escuchan \|\| true; \}/);
  // and that reading is the shared probe, whose answers have their own test in puerto-no-comprobado.test.mjs
  assert.match(CODIGO_ENV, /escuchan\(\) \{ puerto_escuchan "\$PUERTO"; \}/);
  assert.match(CODIGO_ENV, /if \[ "\$\(quien\)" = "\$NODO" \]; then LISTO=1/);
  assert.match(CODIGO_ENV, /caffeinate -s -w "\$NODO" &/);
  // closing the access is terminating the session this run started, never a removal by port
  const d = CODIGO_ENV.slice(CODIGO_ENV.indexOf("cerrar_acceso() {"), CODIGO_ENV.indexOf("terminar() {"));
  assert.match(d, /kill -TERM "\$SERVE"/);
  assert.doesNotMatch(d, /serve --http/);
  assert.match(CODIGO_ENV, /node "\$RAIZ\/scripts\/onboarding-formulario\.mjs" --tablero --puerto "\$PUERTO"/);
});

test("sintaxis: el puerto 8095 es RESERVADO — lo usan sólo ops/tablero.sh y su envoltorio, y es el del contrato", () => {
  assert.equal(PUERTO_TABLERO, 8095);
  assert.match(CODIGO, /PUERTO="\$\{PUERTO_TABLERO:-8095\}"/);
  assert.match(CODIGO_ENV, /PUERTO="\$\{PUERTO_TABLERO:-8095\}"/);
  // `ops/dev/` (las herramientas de desarrollador, recibo 0321) también se mide.
  const otros = [
    ...readdirSync(join(RAIZ, "ops")).filter((f) => f.endsWith(".sh") && f !== "tablero.sh"),
    ...readdirSync(join(RAIZ, "ops", "dev")).filter((f) => f.endsWith(".sh")).map((f) => `dev/${f}`),
  ];
  assert.ok(otros.length >= 5, "no se encontraron los otros guiones de ops/: la medición sería vacía");
  assert.ok(otros.some((f) => f.startsWith("dev/")), "no se encontraron los guiones de ops/dev/");
  for (const f of otros) {
    const c = readFileSync(join(RAIZ, "ops", f), "utf8");
    assert.doesNotMatch(c, /\b8095\b/, `ops/${f} usa el 8095, el puerto reservado de la puerta permanente`);
  }
});

test("sintaxis: `apagar` COMPRUEBA (nadie escucha y serve no nombra el puerto) y `estado` alarma colgante, otro y funnel", () => {
  const a = CODIGO.slice(CODIGO.indexOf("apagar() {"), CODIGO.indexOf("path_launchd() {"));
  assert.match(a, /launchctl bootout "\$DOMINIO\/\$ETIQUETA"/);
  assert.ok(a.indexOf("$(nuestros)") > a.indexOf("bootout") && a.indexOf("$(publicado)") > a.indexOf("bootout"), "se comprueba DESPUÉS del bootout");
  assert.match(a, /return "\$fallo"/);
  const n = CODIGO.slice(CODIGO.indexOf("nuestros() {"), CODIGO.indexOf("cargado() {"));
  assert.match(n, /\[ "\$\(cwd_de "\$pid"\)" = "\$RAIZ" \] \|\| continue/, "the process runs from this checkout's folder");
  assert.match(n, /\[ "\$\{exe##\*\/\}" = node \] \|\| continue/, "its executable is node");
  assert.doesNotMatch(n, /\*" \$RAIZ|\*"\/node/, "a fragment of the command line is not an identity");
  const e = CODIGO.slice(CODIGO.indexOf("  estado)"), CODIGO.indexOf("  sesiones)"));
  for (const alarma of ["regla COLGANTE", "OCUPADO POR OTRO", "FUNNEL ENCENDIDO", "NO apunta a 127.0.0.1"]) assert.ok(e.includes(alarma), alarma);
  assert.match(e, /exit "\$ALARMA"/);
});

test("sintaxis: ops/tablero.sh no lleva permisos de montos ni banderas con cifras, y su `uso` cabe en 40 columnas", () => {
  assert.doesNotMatch(CODIGO, /--montos|--monto(?![a-z-])/);
  const uso = CODIGO.slice(CODIGO.indexOf('echo "uso:"'));
  const lineas = uso.split("\n").filter((x) => x.includes("sh ops/tablero.sh"));
  assert.equal(lineas.length, 8, "los ocho actos de §14-J-PR");
  for (const l of lineas) {
    const cmd = l.replace(/^\s*echo "\s*/, "").replace(/"\s*$/, "");
    assert.ok(cmd.length <= 40, `${cmd} mide ${cmd.length}`);
  }
  for (const v of ["FC_DB", "FC_TABLERO", "FC_LAUNCHAGENTS", "PUERTO_TABLERO"]) assert.ok(!uso.includes(v), `${v} se documenta en uso`);
});

test("el receptor NIEGA lo que --tablero no tiene: reloj, montos del proceso, otra superficie, volcado, o ir sin tailnet", () => {
  const RC = join(RAIZ, "scripts", "onboarding-formulario.mjs");
  const tn = ["--tailnet-host", NOMBRE_SINT, "--tailnet-usuario", CUENTA_SINT];
  const casos = [
    [["--tablero"], "tablero-sin-tailnet"],
    [["--tablero", ...tn, "--espera", "600"], "bandera-sin-sentido"],
    [["--tablero", ...tn, "--montos"], "bandera-sin-sentido"],
    [["--tablero", "--pagos", ...tn], "dos-superficies"],
    [["--tablero", ...tn, "--html", "/dev/null"], "tablero-a-archivo"],
    [["--pagos", "--sesiones", "/dev/null"], "bandera-de-tablero"],
    [["--tablero", "--app", ...tn], "dos-superficies"],
  ];
  for (const [argv, motivo] of casos) {
    const r = spawnSync(process.execPath, [RC, ...argv], { encoding: "utf8", cwd: tmpdir(), timeout: 20000 });
    assert.equal(r.status, 2, `${argv.join(" ")} → ${r.status}\n${r.stderr}`);
    assert.match(r.stderr, new RegExp(`\\[${motivo}\\]`), argv.join(" "));
  }
});

// ─── EN VIVO, con descartes ──────────────────────────────────────────────────────────────

const tiene = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`]).status === 0;
const listeners = (p) => spawnSync("sh", ["-c", `lsof -nP -tiTCP:${p} -sTCP:LISTEN 2>/dev/null || true`], { encoding: "utf8" }).stdout.trim();
const direcciones = (p) => spawnSync("sh", ["-c", `lsof -nP -iTCP:${p} -sTCP:LISTEN 2>/dev/null || true`], { encoding: "utf8" }).stdout;
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
/** `curl -i`: el código HTTP y el texto entero (cabeceras + cuerpo) por la MISMA salida (ver ops-pagos.test.mjs). */
function curl(url, args = []) {
  const r = spawnSync("curl", ["-s", "-i", "-w", "\n%{http_code}", ...args, url], { encoding: "utf8" });
  const lineas = r.stdout.split("\n");
  return { codigo: Number(lineas.pop()), texto: lineas.join("\n") };
}

async function arnes() {
  assert.ok(tiene("lsof") && tiene("curl"), "falta lsof o curl");
  const dir = mkdtempSync(join(tmpdir(), "ops-tablero-"));
  const stubs = crearStubs(dir);
  for (const d of ["raiz", "home", "agentes"]) mkdirSync(join(dir, d));
  await sembrarLedger(join(dir, "ledger.sqlite"));
  const puerto = await puertoDeDescarte();
  const env = {
    ...process.env, PATH: `${stubs.bin}:${process.env.PATH}`, HOME: join(dir, "home"),
    FC_DB: join(dir, "ledger.sqlite"), FC_RAIZ: join(dir, "raiz"), FC_HOGAR_RAIZ: join(dir, "raiz"), FC_TABLERO_DIR: join(dir, "tablero"),
    FC_TABLERO_LOG: join(dir, "tablero.log"), FC_LAUNCHAGENTS: join(dir, "agentes"), PUERTO_TABLERO: String(puerto),
  };
  // EL GUARD DE LA FLOTA: antes de correr nada, `tailscale` y `launchctl` TIENEN que ser los descartes.
  for (const c of ["tailscale", "launchctl", "caffeinate"]) {
    const donde = spawnSync("sh", ["-c", `command -v ${c}`], { env, encoding: "utf8" }).stdout.trim();
    assert.equal(donde, join(stubs.bin, c), `${c} no es el descarte: no se corre nada`);
  }
  const leer = (f) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  return {
    dir, stubs, puerto, env,
    base: `http://127.0.0.1:${puerto}`,
    ts: () => leer(stubs.log),
    registro: () => leer(env.FC_TABLERO_LOG),
    sh: (...a) => spawnSync("bash", [GUION, ...a], { env, encoding: "utf8", cwd: dir }),
    limpiar() {
      spawnSync("bash", [GUION, "apagar"], { env, encoding: "utf8" });
      const q = listeners(puerto); if (q) spawnSync("kill", ["-9", ...q.split(/\s+/)]);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const TN = (a) => ["-H", `Host: ${NOMBRE_SINT}:${a.puerto}`, "-H", `Tailscale-User-Login: ${CUENTA_SINT}`];
const DESDE = (ip) => ["-H", `X-Forwarded-For: ${ip}`];
const ORIGEN = (a) => ["-H", `Origin: http://${NOMBRE_SINT}:${a.puerto}`];

/** `ops/tablero.sh enrolar` en segundo plano: devuelve el código impreso y cómo esperar su fin. */
async function abrirVentana(a) {
  const h = spawn("bash", [GUION, "enrolar"], { env: a.env });
  let out = "";
  h.stdout.on("data", (d) => { out += d; });
  h.stderr.on("data", (d) => { out += d; });
  const fin = new Promise((r) => h.on("exit", (c) => r(c)));
  for (let i = 0; i < 100 && !/ENROLAMIENTO:\s+[A-Z0-9]{4}-[A-Z0-9]{4}/.test(out); i++) await dormir(100);
  const codigo = (/ENROLAMIENTO:\s+([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(out) || [])[1] ?? null;
  return { codigo, fin, salida: () => out, matar: () => { if (h.exitCode === null) h.kill("SIGKILL"); } };
}

test("EN VIVO: /gasto?p=semana&banco=… llega al lector: el periodo y el banco vuelven en la página", async () => {
  const a = await arnes();
  let ventana = null;
  try {
    const i = a.sh("instalar");
    assert.equal(i.status, 0, i.stdout + i.stderr + a.registro());
    ventana = await abrirVentana(a);
    assert.ok(ventana.codigo, ventana.salida());
    const entra = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${ventana.codigo}`]);
    assert.equal(entra.codigo, 303, entra.texto);
    const token = (/set-cookie: tablero_sesion=([^;\r\n]+)/i.exec(entra.texto) || [])[1];
    const r = curl(`${a.base}/gasto?p=semana&banco=banco-prueba`, [...TN(a), ...DESDE("100.64.0.2"), "-H", `Cookie: tablero_sesion=${token}`]);
    assert.equal(r.codigo, 200, r.texto);
    assert.match(r.texto, /aria-current="page">Por semana</, "el periodo pedido es la pestaña activa");
    assert.match(r.texto, /banco=banco-prueba/, "el banco pedido viaja en los enlaces");
    assert.match(r.texto, /data-bloque="habitos"/);
  } finally { ventana?.matar(); a.limpiar(); }
});

// Con la Mac cargada `tailscale whois` rebasó un tope de 3 s, que negaba el código bueno al enrolar y
// la petición de cada hora al reconfirmar, las dos con `nodo-desconocido`.
test("EN VIVO: un whois lento pero válido enrola y reconfirma el nodo, no es nodo-desconocido", async () => {
  const a = await arnes();
  let ventana = null;
  const whois = () => a.ts().split("\n").filter((l) => l.startsWith("whois ")).length;
  try {
    const i = a.sh("instalar");
    assert.equal(i.status, 0, i.stdout + i.stderr + a.registro());
    ventana = await abrirVentana(a);
    assert.ok(ventana.codigo, ventana.salida());
    perilla(a.stubs, "whois-lento");
    let t0 = Date.now();
    const entra = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${ventana.codigo}`]);
    assert.equal(entra.codigo, 303, entra.texto);
    assert.ok(Date.now() - t0 >= WHOIS_LENTO_S * 1000, "whois no tardó: la prueba no llegaría al tope");
    const token = (/set-cookie: tablero_sesion=([^;\r\n]+)/i.exec(entra.texto) || [])[1];
    // Pasada la hora, la siguiente petición vuelve a preguntar a whois, igual de lento.
    const rutaSes = join(a.env.FC_TABLERO_DIR, "sesiones.json");
    const vencido = new Date(Date.now() - (WHOIS_CADA_SEGUNDOS + 60) * 1000).toISOString();
    escribirSesiones(rutaSes, leerSesiones(rutaSes).sesiones.map((s) => ({ ...s, whois_en: vencido })));
    const antes = whois();
    t0 = Date.now();
    const r = curl(`${a.base}/`, [...TN(a), ...DESDE("100.64.0.2"), "-H", `Cookie: tablero_sesion=${token}`]);
    assert.equal(r.codigo, 200, r.texto);
    assert.equal(whois(), antes + 1, "la petición no reconfirmó el nodo: la prueba sería vacía");
    assert.ok(Date.now() - t0 >= WHOIS_LENTO_S * 1000, "whois no tardó al reconfirmar");
    assert.notEqual(leerSesiones(rutaSes).sesiones[0].whois_en, vencido, "la reconfirmación no quedó en disco");
  } finally { ventana?.matar(); a.limpiar(); }
});

test("EN VIVO: con un tailscale que no dice Running, el envoltorio sale ≠ 0 sin publicar ni escuchar", async () => {
  const a = await arnes();
  try {
    perilla(a.stubs, "status-parado");
    const r = spawnSync("bash", [ENVOLTORIO], { env: a.env, encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /NO SE PUBLICA NADA/);
    assert.doesNotMatch(a.ts(), /serve --http=\d+ http/);
    assert.equal(listeners(a.puerto), "");
    // y `instalar` tampoco deja nada: ni plist ni carga en launchd
    const i = a.sh("instalar");
    assert.equal(i.status, 1);
    assert.deepEqual(readdirSync(a.env.FC_LAUNCHAGENTS), []);
    assert.ok(!existsSync(a.stubs.launchctlLog) || !readFileSync(a.stubs.launchctlLog, "utf8").includes("bootstrap"));
  } finally { a.limpiar(); }
});

test("EN VIVO: con el puerto reservado en manos de OTRO, el envoltorio no publica (no le pone la tailnet delante)", async () => {
  const a = await arnes();
  const otro = spawn(process.execPath, ["-e", `require("node:http").createServer((q,s)=>s.end("otro")).listen(${a.puerto},"127.0.0.1",()=>console.log("escuchando"))`]);
  try {
    // A fixed polling budget lost the race on a loaded machine: the child's own word is the signal.
    await new Promise((ok, mal) => {
      otro.once("error", mal);
      otro.once("exit", (c) => mal(new Error(`the child exited (${c}) before it was listening`)));
      otro.stdout.once("data", ok);
    });
    assert.notEqual(listeners(a.puerto), "", "the other process is not listening");
    const r = spawnSync("bash", [ENVOLTORIO], { env: a.env, encoding: "utf8" });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /lo tiene OTRO proceso/);
    assert.doesNotMatch(a.ts(), /serve --http=\d+ http/);
    const e = a.sh("estado");
    assert.equal(e.status, 1, "estado alarma: el puerto lo tiene otro");
    assert.match(e.stdout, /OCUPADO POR OTRO/);
  } finally { otro.kill("SIGKILL"); a.limpiar(); }
});

test("EN VIVO: instalar → la puerta permanente guard por guard → apagar COMPROBADO", async () => {
  const a = await arnes();
  let v1; let v2;
  const terminal = [];
  try {
    // ── instalar: el plist en el directorio de descarte, cargado por el launchctl de descarte
    const i = a.sh("instalar");
    terminal.push(i.stdout, i.stderr);
    assert.equal(i.status, 0, i.stdout + i.stderr + a.registro());
    assert.match(i.stdout, new RegExp(`http://${NOMBRE_SINT.replace(/\./g, "\\.")}:${a.puerto}/`));
    const plist = readFileSync(join(a.env.FC_LAUNCHAGENTS, "com.finanzas-control.tablero.plist"), "utf8");
    assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/);
    assert.match(plist, new RegExp(`${RAIZ.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/scripts/tablero-siempre\\.sh`));
    assert.match(readFileSync(a.stubs.launchctlLog, "utf8"), /^bootstrap gui\/\d+ /m);
    // ── escucha SÓLO en 127.0.0.1, y serve publica por --http hacia 127.0.0.1, bajo caffeinate -s
    const dirs = direcciones(a.puerto);
    assert.match(dirs, new RegExp(`127\\.0\\.0\\.1:${a.puerto} \\(LISTEN\\)`));
    assert.doesNotMatch(dirs, new RegExp(`\\*:${a.puerto}|0\\.0\\.0\\.0:${a.puerto}`));
    assert.ok(a.ts().includes(`serve --http=${a.puerto} http://127.0.0.1:${a.puerto}`), a.ts());
    // caffeinate arranca en segundo plano justo DESPUÉS de publicar: se le da un instante.
    for (let k = 0; k < 50 && !existsSync(a.stubs.caff); k++) await dormir(100);
    assert.match(readFileSync(a.stubs.caff, "utf8"), /^-s -w \d+$/m);
    // ── sin sesión: 403 y CERO bytes del centinela (también /pagos y /planear)
    for (const ruta of ["/", "/pagos", "/planear"]) {
      const r = curl(`${a.base}${ruta}`, [...TN(a), ...DESDE("100.64.0.2")]);
      assert.equal(r.codigo, 403);
      assert.match(r.texto, /no tiene sesión/, "el cuerpo no llegó: «sin centinela» sería vacuo");
      assert.ok(!r.texto.includes(CENTINELA));
    }
    // ── sin ventana, POST /codigo ⇒ 403 sin-ventana
    const sv = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", "codigo=ABCDEFGH"]);
    assert.equal(sv.codigo, 403);
    assert.match(sv.texto, /sin-ventana/);
    // ── con ventana, un whois que no resuelve ⇒ nodo-desconocido, y la ventana NO se consume
    v1 = await abrirVentana(a);
    assert.ok(v1.codigo, v1.salida());
    terminal.push(v1.salida());
    perilla(a.stubs, "whois-falla");
    const nd = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${v1.codigo}`]);
    assert.equal(nd.codigo, 403);
    assert.match(nd.texto, /nodo-desconocido/);
    assert.ok(existsSync(join(a.env.FC_TABLERO_DIR, "enrolar")), "nodo-desconocido consumió la ventana");
    perilla(a.stubs, "whois-falla", false);
    // ── el código bueno ⇒ 303 + cookie HttpOnly; SameSite=Strict, y la sesión en disco SÓLO como hash
    const entra = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${v1.codigo}`]);
    assert.equal(entra.codigo, 303, entra.texto);
    assert.match(entra.texto, /set-cookie: tablero_sesion=[^;]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+/i);
    const token = (/set-cookie: tablero_sesion=([^;\r\n]+)/i.exec(entra.texto) || [])[1];
    const cookie = ["-H", `Cookie: tablero_sesion=${token}`];
    assert.equal(await Promise.race([v1.fin, dormir(5000).then(() => "colgado")]), 0, v1.salida());
    assert.match(v1.salida(), /enrolado: telefono-nodo-100-64-0-2/);
    const rutaSes = join(a.env.FC_TABLERO_DIR, "sesiones.json");
    const enDisco = readFileSync(rutaSes, "utf8");
    assert.ok(!enDisco.includes(token), "el token quedó EN CLARO en disco");
    assert.match(enDisco, /"hash_token": "[0-9a-f]{64}"/);
    assert.equal(statSync(rutaSes).mode & 0o777, 0o600);
    // ── el mismo código otra vez ⇒ 403 (la ventana se consumió)
    const otraVez = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.3"), ...ORIGEN(a), "--data", `codigo=${v1.codigo}`]);
    assert.equal(otraVez.codigo, 403);
    // ── CONTROL POSITIVO: identidad + cookie desde SU IP ⇒ 200. La puerta ABRE en el tablero del
    // diseño (PR 6, D2: la compacta con su selector `?nivel=`, «Pagos y deuda» a un enlace) y el
    // centinela vive ahora en `/pagos`, con «salir» en las dos.
    const pag = curl(`${a.base}/`, [...TN(a), ...DESDE("100.64.0.2"), ...cookie]);
    assert.equal(pag.codigo, 200);
    assert.match(pag.texto, /data-tablero="compacto"/);
    assert.match(pag.texto, /href="\/\?nivel=agresivo"/);
    assert.match(pag.texto, /<a href="\/pagos">Pagos y deuda<\/a>/);
    assert.match(pag.texto, /action="\/salir"/);
    assert.match(pag.texto, /cache-control: no-store/i);
    assert.match(pag.texto, /content-security-policy: default-src 'none';[^\r\n]*frame-ancestors 'none'/i);
    const depag = curl(`${a.base}/pagos`, [...TN(a), ...DESDE("100.64.0.2"), ...cookie]);
    assert.equal(depag.codigo, 200);
    assert.ok(depag.texto.includes(`$${CENTINELA}`), "«Pagos y deuda» trae el centinela (montos del modo, D-C)");
    assert.match(depag.texto, /<a href="\/">← Tablero<\/a>/);
    assert.match(depag.texto, /action="\/salir"/);
    // ── la MISMA cookie desde OTRA IP de la tailnet ⇒ 403 dispositivo-distinto, sin centinela
    const otra = curl(`${a.base}/`, [...TN(a), ...DESDE("100.64.0.9"), ...cookie]);
    assert.equal(otra.codigo, 403);
    assert.match(otra.texto, /dispositivo-distinto/);
    assert.ok(!otra.texto.includes(CENTINELA));
    // ── /apagar no existe en la permanente: no apaga
    curl(`${a.base}/apagar`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), ...cookie, "-X", "POST"]);
    await dormir(300);
    assert.notEqual(listeners(a.puerto), "", "POST /apagar tumbó la puerta permanente");
    // ── sesiones (sin cifras) y revocar ⇒ la cookie deja de abrir en la petición siguiente
    const ses = a.sh("sesiones");
    terminal.push(ses.stdout);
    assert.match(ses.stdout, /1 · telefono-nodo-100-64-0-2 · .* · viva · ⚠ pidió desde OTRA IP/);
    const rev = a.sh("revocar", "1");
    terminal.push(rev.stdout, rev.stderr);
    assert.equal(rev.status, 0, rev.stderr);
    const tras = curl(`${a.base}/`, [...TN(a), ...DESDE("100.64.0.2"), ...cookie]);
    assert.equal(tras.codigo, 403);
    assert.match(tras.texto, /sesion-revocada/);
    // ── tres fallos ⇒ la ventana se cierra y el listener SIGUE vivo
    v2 = await abrirVentana(a);
    terminal.push(v2.salida());
    for (let k = 0; k < 3; k++) curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", "codigo=ZZZZZZZZ"]);
    assert.equal(await Promise.race([v2.fin, dormir(5000).then(() => "colgado")]), 1);
    assert.match(v2.salida(), /la ventana se CERRÓ/);
    assert.ok(!existsSync(join(a.env.FC_TABLERO_DIR, "enrolar")), "la ventana no se cerró tras tres fallos");
    await dormir(300);
    assert.notEqual(listeners(a.puerto), "", "tres fallos apagaron el listener");
    // ── estado: encendida, publicada, sin alarma, y los fallos desde la última mirada
    const est = a.sh("estado");
    terminal.push(est.stdout, est.stderr);
    assert.equal(est.status, 0, est.stdout);
    assert.match(est.stdout, /receptor: ENCENDIDO/);
    assert.match(est.stdout, /tailnet: PUBLICADA/);
    assert.match(est.stdout, /funnel: ninguna entrada/);
    assert.match(est.stdout, /desde la última mirada: 3 código\(s\) errado\(s\) · 0 forastero\(s\) · 1 de otro dispositivo/);
    assert.match(a.sh("estado").stdout, /desde la última mirada: 0 código/, "la mirada se anota");
    // ── apagar: nadie escucha, serve no nombra el puerto, y lo dice
    const ap = a.sh("apagar");
    terminal.push(ap.stdout, ap.stderr);
    assert.equal(ap.status, 0, ap.stdout + ap.stderr);
    assert.match(ap.stdout, /APAGADA: puerto \d+ cerrado y fuera de la tailnet/);
    assert.equal(listeners(a.puerto), "");
    assert.ok(!existsSync(a.stubs.pub), "la regla de serve quedó colgando");
    assert.doesNotMatch(a.ts(), /serve --http=\d+ off/, "the access closed with its session, not by a removal by port");
    assert.doesNotMatch(a.ts(), /funnel|https/i);
    // ── leak-safe: ni la terminal ni el registro llevan el centinela, el token ni la cuenta
    const todo = terminal.join("\n") + a.registro();
    assert.ok(a.registro().includes("→ 200"), "el registro no se escribió: la medición sería vacía");
    assert.ok(!todo.includes(CENTINELA) && !todo.includes("98,765"), "una cifra llegó a la terminal o al registro");
    assert.ok(!todo.includes(token), "el token llegó a la terminal o al registro");
    assert.ok(!a.registro().includes(CUENTA_SINT), "la cuenta de la tailnet llegó al registro");
    // ── y el estado de la puerta (su directorio) tampoco gana un byte del modelo
    for (const f of readdirSync(a.env.FC_TABLERO_DIR)) {
      assert.ok(!readFileSync(join(a.env.FC_TABLERO_DIR, f), "utf8").includes("98,765"), `data/tablero/${f} lleva una cifra`);
    }
  } finally {
    v1?.matar(); v2?.matar();
    a.limpiar();
  }
});

test("EN VIVO: una regla que ya nombra el puerto compartido no se pisa ni se quita, sea de quien sea; la que publicó esta misma corrida sí se quita al salir", async () => {
  const a = await arnes();
  try {
    writeFileSync(a.stubs.pub, String(a.puerto));
    writeFileSync(a.stubs.destino, `http://127.0.0.1:${a.puerto}`);
    // The rule points at this very port, so nothing tells the owner: the wrapper refuses and touches nothing.
    const previa = spawnSync("bash", [ENVOLTORIO], { env: a.env, encoding: "utf8", timeout: 30000 });
    assert.notEqual(previa.status, 0);
    assert.match(previa.stderr, /no consta de quién es la regla/);
    assert.doesNotMatch(a.ts(), /serve --http=\d+ (http|off)/);
    assert.ok(existsSync(a.stubs.pub), "the rule stays");
    rmSync(a.stubs.pub, { force: true });
    rmSync(a.stubs.destino, { force: true });
    // With no rule the wrapper publishes, and ending its own access session closes exactly that rule when launchd stops it.
    let salida = "";
    const env = spawn("bash", [ENVOLTORIO], { env: a.env });
    env.stdout.on("data", (d) => { salida += d; });
    for (let i = 0; i < 100 && !/publicado en la tailnet/.test(salida); i++) await dormir(100);
    assert.ok(existsSync(a.stubs.pub) && /publicado en la tailnet/.test(salida), "this run published");
    env.kill("SIGTERM");
    await new Promise((r) => env.on("exit", r));
    assert.ok(!existsSync(a.stubs.pub), "the rule this run published goes with it");
  } finally { a.limpiar(); }
});

// Intent: the captain chose «cerrar solo el acceso que finco abrió en esa sesión»: the board's Serve access is the foreground session of
// one process this run started, so a crash, a stop or an unlock closes it without removing anything by port.
test("EN VIVO: si el receptor CAE (kill -9) la corrida termina y su sesión de serve se cierra sola, sin quitar nada por puerto", async () => {
  const a = await arnes();
  const env = spawn("bash", [ENVOLTORIO], { env: a.env });
  let out = "";
  env.stdout.on("data", (d) => { out += d; });
  env.stderr.on("data", (d) => { out += d; });
  const fin = new Promise((r) => env.on("exit", (c) => r(c)));
  try {
    for (let i = 0; i < 100 && !/publicado en la tailnet/.test(out); i++) await dormir(100);
    assert.ok(existsSync(a.stubs.pub) && /publicado en la tailnet/.test(out), `no llegó a publicar:\n${out}`);
    spawnSync("kill", ["-9", listeners(a.puerto)]);
    assert.notEqual(await Promise.race([fin, dormir(8000).then(() => "colgado")]), "colgado");
    for (let i = 0; i < 50 && existsSync(a.stubs.pub); i++) await dormir(100);
    assert.ok(!existsSync(a.stubs.pub), "the access session of the run that ended is closed with it");
    assert.doesNotMatch(a.ts(), /serve --http=\d+ off/);
  } finally {
    if (env.exitCode === null) env.kill("SIGKILL");
    a.limpiar();
  }
});

// Intent: the captain chose «cerrar solo el acceso que finco abrió en esa sesión»; the unlock path ends the receiver on purpose, so the
// run must close its own access and the next start publish again for a phone that is already paired.
// Limit: the supervisor is this test (launchd restarts the wrapper) and Tailscale is the stand-in of the suite; no real launchd or Serve.
test("EN VIVO: un teléfono ya emparejado ve «cerrado» (503) y, al desbloquear el hogar, la corrida cierra su sesión de serve, se relanza y la misma cookie entra", async () => {
  const a = await arnes();
  const raiz = a.env.FC_RAIZ;
  let ventana = null, actual = null;
  const lanzar = () => {
    const proceso = spawn("bash", [ENVOLTORIO], { env: a.env });
    let salida = "";
    for (const c of [proceso.stdout, proceso.stderr]) c.on("data", (d) => { salida += d; });
    const corrida = { proceso, salida: () => salida, fin: new Promise((r) => proceso.on("exit", (codigo) => r(codigo))) };
    actual = corrida;
    return corrida;
  };
  const publicada = async (c) => {
    for (let i = 0; i < 100 && !/publicado en la tailnet/.test(c.salida()); i++) await dormir(100);
    assert.ok(existsSync(a.stubs.pub) && /publicado en la tailnet/.test(c.salida()), `no llegó a publicar:\n${c.salida()}`);
  };
  const pedir = (token) => curl(`${a.base}/`, [...TN(a), ...DESDE("100.64.0.2"), "-H", `Cookie: tablero_sesion=${token}`]);
  try {
    const primera = lanzar();
    await publicada(primera);
    ventana = await abrirVentana(a);
    assert.ok(ventana.codigo, ventana.salida());
    const entra = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${ventana.codigo}`]);
    assert.equal(entra.codigo, 303, entra.texto);
    const token = (/set-cookie: tablero_sesion=([^;\r\n]+)/i.exec(entra.texto) || [])[1];
    assert.equal(pedir(token).codigo, 200, "the paired phone enters while the household is open");
    primera.proceso.kill("SIGTERM");
    await primera.fin;
    // The household closes (its volume is no longer mounted) and the board starts again: it answers «cerrado» to the paired phone.
    const id = "11111111-2222-4333-8444-555555555555";
    writeFileSync(join(raiz, ARCHIVO_PUNTERO), `${id}\n`);
    mkdirSync(join(raiz, DIR_GENERACIONES, id), { recursive: true });
    const cerrada = lanzar();
    await publicada(cerrada);
    const antes = pedir(token);
    assert.equal(antes.codigo, 503, antes.texto);
    assert.match(antes.texto, /hogar cerrado/);
    // Unlocking ends the closed receiver on purpose: the run ends its own access session and does not remove anything by port.
    for (const d of ["data", "config", "output"]) mkdirSync(join(raiz, DIR_GENERACIONES, id, d), { recursive: true });
    assert.equal(await Promise.race([cerrada.fin, dormir(20000).then(() => "colgado")]), 1, cerrada.salida());
    assert.ok(!existsSync(a.stubs.pub), "the first run's access session ended with it");
    assert.doesNotMatch(a.ts(), /serve --http=\d+ off/);
    // The supervisor starts it again: the board answers the same cookie, with no new pairing.
    const segunda = lanzar();
    await publicada(segunda);
    const despues = pedir(token);
    assert.equal(despues.codigo, 200, despues.texto);
    assert.doesNotMatch(despues.texto, /hogar cerrado/);
  } finally {
    ventana?.matar();
    // A graceful stop: its own children (receiver and access session) end with it and no pipe stays open behind the run.
    if (actual?.proceso.exitCode === null) { actual.proceso.kill("SIGTERM"); await actual.fin; }
    a.limpiar();
  }
});

test("EN VIVO: si otra sesión sustituye la publicación por una idéntica hacia el mismo receptor, al cerrar esta corrida la sustituta se conserva", async () => {
  const a = await arnes();
  const env = spawn("bash", [ENVOLTORIO], { env: a.env });
  let out = "";
  env.stdout.on("data", (d) => { out += d; });
  try {
    for (let i = 0; i < 100 && !/publicado en la tailnet/.test(out); i++) await dormir(100);
    assert.ok(existsSync(a.stubs.pub) && /publicado en la tailnet/.test(out), `no llegó a publicar:\n${out}`);
    // Another holder's identical access takes this one's place: same port, same destination, a different owner.
    writeFileSync(`${a.stubs.pub}.dueno`, "otra-sesion");
    env.kill("SIGTERM");
    await new Promise((r) => env.on("exit", r));
    assert.ok(existsSync(a.stubs.pub), "an access this run did not open is not closed by this run's end");
    assert.doesNotMatch(a.ts(), /serve --http=\d+ off/);
  } finally {
    if (env.exitCode === null) env.kill("SIGKILL");
    a.limpiar();
  }
});

test("EN VIVO: estado ALARMA ante una regla COLGANTE y ante Funnel; un trap que no despublica hace que apagar salga ≠ 0", async () => {
  const a = await arnes();
  try {
    writeFileSync(a.stubs.pub, String(a.puerto));
    writeFileSync(a.stubs.destino, `http://127.0.0.1:${a.puerto}`);
    const c = a.sh("estado");
    assert.equal(c.status, 1);
    assert.match(c.stdout, /regla COLGANTE/);
    perilla(a.stubs, "funnel");
    const f = a.sh("estado");
    assert.equal(f.status, 1);
    assert.match(f.stdout, /FUNNEL ENCENDIDO/);
    perilla(a.stubs, "funnel", false);
    writeFileSync(a.stubs.destino, `http://10.0.0.5:${a.puerto}`);
    assert.match(a.sh("estado").stdout, /NO apunta a 127\.0\.0\.1/);
    // a rule that sends the port elsewhere is not this door's: apagar leaves it and says so
    const ajena = a.sh("apagar");
    assert.equal(ajena.status, 1);
    assert.match(ajena.stderr, /no consta de quién es la regla/);
    // Serve does not say which installation published a rule on the shared port: even one that points at this receiver is kept and reported
    writeFileSync(a.stubs.destino, `http://127.0.0.1:${a.puerto}`);
    const sinDueno = a.sh("apagar");
    assert.equal(sinDueno.status, 1);
    assert.match(sinDueno.stderr, /no consta de quién es la regla/);
    assert.doesNotMatch(a.ts(), /serve --http=\d+ off/, "apagar never removes a rule it cannot attribute");
    assert.ok(existsSync(a.stubs.pub), "the rule stays");
    // y si serve ni contesta, «no sé» no es «no está»
    perilla(a.stubs, "serve-status-falla");
    const ns = a.sh("apagar");
    assert.equal(ns.status, 1);
    assert.match(ns.stderr, /NO SE PUDO COMPROBAR/);
  } finally { a.limpiar(); }
});

test("EN VIVO: desinstalar apaga, quita el plist y revoca TODO (las sesiones no se borran)", async () => {
  const a = await arnes();
  let v;
  try {
    const i = a.sh("instalar");
    assert.equal(i.status, 0, i.stdout + i.stderr + a.registro());
    v = await abrirVentana(a);
    const entra = curl(`${a.base}/codigo`, [...TN(a), ...DESDE("100.64.0.2"), ...ORIGEN(a), "--data", `codigo=${v.codigo}`]);
    assert.equal(entra.codigo, 303);
    await v.fin;
    const d = a.sh("desinstalar");
    assert.equal(d.status, 0, d.stdout + d.stderr);
    assert.deepEqual(readdirSync(a.env.FC_LAUNCHAGENTS), []);
    assert.equal(listeners(a.puerto), "");
    assert.ok(!existsSync(a.stubs.pub));
    const s = JSON.parse(readFileSync(join(a.env.FC_TABLERO_DIR, "sesiones.json"), "utf8")).sesiones;
    assert.equal(s.length, 1, "la sesión se BORRÓ: se retira, no se borra");
    assert.equal(s[0].revocada_motivo, "revocar");
  } finally { v?.matar(); a.limpiar(); }
});
