// iphone-test-host — the Mac's side of the iPhone app's CI journey (.github/workflows/ios.yml, ios/FincoUITests), on
// the macOS runner and nowhere else. It runs finco's real phone door (`onboarding-formulario.mjs --hogar`, the command
// `scripts/hogar-siempre.sh` starts) on an invented household, and a stand-in for `tailscale serve` in front of it on
// the Mac's invented tailnet name, `maquina-sint.tail0000.ts.net:8094`. The workflow points that name at 127.0.0.2 in
// /etc/hosts, so the app reaches it over http exactly as it reaches a real Mac through Tailscale, and its Release
// exception for ts.net names is the one the journey exercises.
//
// What a stand-in replaces, and nothing else: the tailnet (the stand-in adds the login and the iPhone's tailnet
// address that `tailscale serve` adds, and the door's `tailscale whois` is the stub of stubs-tablero.mjs), the door's
// version guard (a git stub over an invented installed version) and the household (sembrar.mjs, invented end to end).
//
// The journey drives it through a control door on 127.0.0.1 (`--control-port`), GET only, JSON answers:
//   /ready                  the door, the stand-in and the invented statement are in place
//   /reset                  each case of the journey starts here: the door running, the stand-in forwarding, no
//                           invented page, nothing held or refused; a held request, and an answer to «Entrar» still on
//                           its way to be held, end unanswered, so an earlier case's never reaches the app: { reset }
//   /pair                   «Aparatos» opens a browser pairing for the captain: { url, code }, the QR's text and code
//   /devices                «Aparatos»' browser rows: { rows: [{ id, persona, estado, motivo, creada, emparejado }],
//                           days, months }, `emparejado` being a live row's «Emparejado» cell as the Mac's «Aparatos»
//                           draws it, `days` how far the door's clock runs from the simulator's, in whole days, and
//                           `months` the door's own short month words, January first
//   /revoke, /revoke?id=…   «Aparatos» revokes every live browser row, or the one row named: { revoked }
//   /gasto/pair             «Aparatos» opens a «Gasto» pairing for the captain: { url, code }, the QR's text and code
//   /gasto/keys             the «Gasto» keys «Aparatos» lists as live: { live }
//   /gasto/revoke           «Aparatos» revokes every live «Gasto» key: { revoked }
//   /door/stop, /door/start the door process itself; the stand-in answers 502 while it is down
//   /tailscale/pass | refuse | hang   the stand-in forwards, refuses connections (Tailscale off) or never answers
//   /switcher/mark, /switcher         the app switcher's pictures of the app, saved after the mark, each judged by
//                                     blank-cover.mjs: { found, covered, pictures: [{ picture, appearance, covered,
//                                     differing, box }] }, covered when every one is and one is light; the mark is the
//                                     newest picture's own file time, so only a picture iOS saves after it counts
//   /received               the PDFs that reached the household's statements tray, and how many «Mandar a la Mac» the
//                           door was sent: { pdfs, posts }
//   /entries                «Entrar» as the door answered it: { posted, held, delivered }, how many it answered, whether
//                           one answer waits at the stand-in, and how many held answers reached the app
//   /entries/hold           the door's answer to the next «Entrar» waits at the stand-in, the session already open
//   /entries/release        that answer goes on to the app: { delivered }
//   /signout/refuse | pass  the stand-in answers the door's «Salir» with a 502, or forwards it
//   /signout/hold           the app's next «Salir» waits at the stand-in, before the door sees it
//   /signout/release        it goes on to the door and its answer to the app: { delivered }
//   /signout                { refused, held }, how many «Salir» the stand-in refused, and whether one waits
//   /probe/hold             the next session check waits at the stand-in, before the door sees it
//   /probe/release          it goes on to the door and its answer to the app: { delivered }
//   /probe                  { probes, delivered, pages }, the app's session checks that reached the stand-in, the held
//                           ones whose answer reached the app, and the pages' own fetches of the same path, the manifest
//   /lab/on, /lab/off       the stand-in answers «Tus tarjetas» with an invented page (a dialog, a page that navigates by
//                           itself, a link to an invented address) and the session check with a redirect, so the
//                           journey sees those boundaries without changing a page of the household: { lab }. Turning
//                           it on starts its counts again.
//   /lab                    { redirected, followed }, the redirects the app received and the requests that followed one
//   /second/start           a second invented household on the same Mac, on row 2's names (door 8194, cookie
//                           `hogar_sesion_2`), with its own stand-in; /reset and /second/stop end it: { second, name }
//   /second/pair            «Aparatos» of that household opens a browser pairing: { url, code }, the QR naming door 8194
//   /second/gasto/pair      «Aparatos» of that household opens a «Gasto» pairing: { url, code }, the QR naming door 8194
//   /second/devices         that household's browser rows: { rows: [{ id, persona, estado, motivo, creada }] }
//   /second/stop            the second household's door and stand-in end, its folder goes: { second }
//   /page/end?pid=…         ends the app's page's web content process, which the test build names, as iOS ends a
//                           page: { ended }, that process id; it refuses, ending nothing, for any other process
//
// The Mac's clock here is in another time zone than the iPhone's in the journey, so «Aparatos» and the app write the
// same moment as two different times, and on the household's own day, whole days from the iPhone's (below).
//   node tests/herramientas/iphone-test-host.mjs --control-port 18094 --simulator <udid> --artifacts <folder>
import { LIBRO_DE_PRUEBA } from "./hogar-de-prueba.mjs";
// Before the door starts and before this process writes a time: both write the Mac's times in this zone.
process.env.TZ = "America/Mexico_City";

import { spawn, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, createWriteStream } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { once } from "node:events";
import { pathToFileURL } from "node:url";

import { parseArgsCLI } from "../../scripts/lib/cli-args.mjs";
import { judgeCover } from "./blank-cover.mjs";
import { hoyLocal } from "../../scripts/lib/fecha-local.mjs";
import { nombreCortoDelMes } from "../../scripts/lib/fecha-palabras.mjs";

const BANDERAS = new Set(["control-port", "simulator", "artifacts"]);
const APP = "io.github.deepflowcoder.finco";
// The stand-in listens where the workflow's /etc/hosts line sends the tailnet name; the door keeps 127.0.0.1.
const STAND_IN = "127.0.0.2";
// The iPhone's address in the tailnet, as `tailscale serve` reports it in X-Forwarded-For.
const IPHONE_IP = "100.64.0.1";
const STATEMENT = "estado-inventado.pdf";
const HOP_BY_HOP = new Set(["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);
// Where the session check's redirect points in the lab: the paired door itself, which App Transport Security lets the
// app reach, so only the app's refusal to follow a redirect keeps the count at zero.
const REDIRECT_TARGET = "/__prueba/destino-de-la-redireccion";
// The invented page of the lab. Its outside addresses are reserved .example names, which the workflow points at a
// loopback address nothing listens on.
const LAB_PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Página inventada</title></head>
<body style="font: 20px -apple-system, sans-serif; padding: 24px">
<h1>Página inventada de la prueba</h1>
<p><button onclick="document.getElementById('respuesta').textContent = confirm('Pregunta inventada') ? 'Respuesta: sí' : 'Respuesta: no'">Preguntar</button></p>
<p id="respuesta">Sin respuesta</p>
<p><button onclick="setTimeout(function () { location.href = 'https://automatico-inventado.example/' }, 200); document.getElementById('sola').textContent = 'Navegación pedida'">Navegar sola</button></p>
<p id="sola">Sin navegación</p>
<p><a href="https://enlace-inventado.example/">Enlace externo inventado</a></p>
</body></html>
`;

// hogar-de-prueba appends `--db <its temp ledger>` to argv, so that nothing in this process reaches the tree's
// household; that pair is its own, never a flag of this command line.
const own = process.argv.slice(2);
if (own.at(-2) === "--db" && own.at(-1) === LIBRO_DE_PRUEBA) own.splice(-2, 2);
const args = parseArgsCLI("iphone-test-host", own, new Set(), BANDERAS);
const controlPort = Number(args["control-port"]);
if (!Number.isInteger(controlPort) || controlPort < 1024 || controlPort > 65535 || controlPort === 8094 || !args.simulator || !args.artifacts) {
  console.error("iphone-test-host: --control-port <1024-65535, not the door's>, --simulator <udid> and --artifacts <folder> are required");
  process.exit(2);
}
const artifacts = args.artifacts;
mkdirSync(artifacts, { recursive: true });

// The invented household, in a private temporary folder that goes when this process ends. The write log and the
// write locks are read from the environment when their modules load, so both point inside it before those imports,
// for this process and for the door it starts.
const base = mkdtempSync(join(tmpdir(), "finco-iphone-host-"));
process.env.FC_REGISTRO_ESCRITURA = join(base, "invocaciones-escritura.log");
process.env.FC_CANDADOS_RAIZ = join(base, "candados");
mkdirSync(process.env.FC_CANDADOS_RAIZ, { mode: 0o700 });

const { configuracionHogar } = await import("../../scripts/lib/hogar-receptor.mjs");
const { guardarPersonas, sesionesDeHogar } = await import("../../scripts/lib/hogar-disco.mjs");
const { aparatos } = await import("../../scripts/lib/acciones/aparatos.mjs");
const { llavesDeHogar } = await import("../../scripts/lib/atajo-disco.mjs");
const { IPHONE_APP } = await import("../../scripts/lib/app-local/contrato-aparatos.mjs");
const { RUTAS } = await import("../../scripts/lib/app-local/contrato.mjs");
const { paginaAparatos } = await import("../../scripts/lib/app-local/pantallas/aparatos.mjs");
const { crearStubs, NOMBRE_SINT, CUENTA_SINT, RAIZ } = await import("./stubs-tablero.mjs");
const { sembrarHogar, HOY } = await import("../fixtures/tablero-hogar/sembrar.mjs");
const PORT = IPHONE_APP.ports[0];
const MONTHS = Array.from({ length: 12 }, (_, i) => nombreCortoDelMes(`2026-${String(i + 1).padStart(2, "0")}`));

// The invented household's data ends on its own day, HOY, and «Tus tarjetas» brings the board's headline, the phone's
// only way to the board and its «Mandar estado», on a day that data covers. This process and the door it starts run
// on that day, moved by whole days before either writes a time, so both read one clock and the journey's minutes,
// read on the iPhone's clock, still match the door's.
process.env.FC_RELOJ_DIAS = String((Date.parse(`${HOY}T00:00:00Z`) - Date.parse(`${hoyLocal()}T00:00:00Z`)) / 86_400_000);
await import("./reloj-corrido.mjs");

const config = configuracionHogar({ hogar: true, raiz: base, "tailnet-host": NOMBRE_SINT });
mkdirSync(config.datos, { mode: 0o700 });
// A household that has loaded statements has this folder; «Tus estados de cuenta» measures its free space there.
mkdirSync(config.rutas.estados, { recursive: true, mode: 0o700 });
guardarPersonas(config.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
await sembrarHogar(config.rutas.db, { raiz: RAIZ });
// performance.now() counts from this process's start and is not moved by the household's clock above.
console.log(`iphone-test-host: the invented household was ready ${(performance.now() / 1000).toFixed(1)} s after the host started`);
const SHA = "a".repeat(40);
// The door's version guard reads the installed version from the household's own data folder.
writeFileSync(join(config.local, "version-instalada.json"),
  JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v2.0", commit: SHA } }), { mode: 0o600 });
const stubs = crearStubs(join(base, "stubs"));
const stub = (name, text) => { writeFileSync(join(stubs.bin, name), text, { mode: 0o755 }); chmodSync(join(stubs.bin, name), 0o755); };
// The door's version guard reads only these; anything else would be a git the journey did not model.
stub("git", `#!/bin/sh\ncase "$1" in\ncat-file) echo tag;;\nrev-parse) echo ${SHA};;\nstatus) exit 0;;\n*) exit 99;;\nesac\n`);
// No credential store of the runner is ever reached from the household's door.
for (const name of ["security", "op"]) stub(name, "#!/bin/sh\necho credential-stub-invoked >&2\nexit 99\n");
const doorEnv = { ...process.env, PATH: `${stubs.bin}:${process.env.PATH}`, HOME: join(base, "home"),
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${pathToFileURL(join(RAIZ, "tests", "herramientas", "reloj-corrido.mjs")).href}`.trim() };
mkdirSync(doorEnv.HOME, { mode: 0o700 });
const doorLog = createWriteStream(join(artifacts, "door.log"), { flags: "a" });

// «Aparatos» as the Mac's window runs it, told that the door is on and the tailnet's name.
const pairingDeps = {
  puerta: async () => ({ estado: "encendida", programa: null, host: NOMBRE_SINT }),
  nombreTailnet: async () => ({ nombre: NOMBRE_SINT, motivo: null }),
};

let door = null;
// The whole start, household and door, took 6 to 29 s on the runs that passed; the door alone once did not start in
// 30 s, on a runner whose simulator boot took nearly twice as long as the run before and with nothing in the door
// changed. The bound stays under the journey's 120 s wait on the control door, so a door that never starts reaches the
// journey as this host's error, not as that wait's timeout.
const DOOR_START_MS = 90_000;

async function startDoor() {
  if (door) return;
  const since = performance.now();
  const child = spawn(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), "--hogar", "--tailnet-host", NOMBRE_SINT,
    "--hogar-dir", config.dir, "--raiz", base], { cwd: RAIZ, env: doorEnv, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(doorLog, { end: false });
  child.stderr.pipe(doorLog, { end: false });
  const ready = new Promise((resolve, reject) => {
    let seen = "";
    const timer = setTimeout(() => reject(new Error(`the door did not start in ${DOOR_START_MS / 1000} s; see door.log`)), DOOR_START_MS);
    const listening = (chunk) => {
      seen += chunk;
      if (!seen.includes("receptor encendido")) return;
      child.stdout.off("data", listening);
      clearTimeout(timer);
      console.log(`iphone-test-host: the door started in ${((performance.now() - since) / 1000).toFixed(1)} s`);
      resolve();
    };
    child.stdout.on("data", listening);
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`the door ended with ${code}; see door.log`)); });
  });
  door = child;
  child.once("exit", () => { if (door === child) door = null; });
  await ready;
}

async function stopDoor() {
  const child = door;
  if (!child) return;
  const ended = once(child, "exit");
  child.kill("SIGTERM");
  await ended;
}

// The stand-in for `tailscale serve --http=<door port>`: it forwards to the door keeping the Host the app used, drops any
// identity a caller wrote itself and adds the one the tailnet vouches for. A door that is down is a 502, as with serve.
// One per household door: the first household's, and the second's while the journey has it on.
const makeStandIn = (PORT) => {
  let mode = "pass";
  let server = null;
  const sockets = new Set();
  const held = new Set();
  const counts = { posted: 0, delivered: 0, followed: 0, redirected: 0, refused: 0, probes: 0, probesDelivered: 0, pageManifests: 0, uploads: 0 };
  const switches = { lab: false, refuseSignOut: false, holdEntry: false, holdProbe: false, holdSignOut: false };
  // The answer to «Entrar», and the session check and «Salir» the journey holds, until it releases them.
  let heldEntry = null;
  let heldProbe = null;
  let heldSignOut = null;
  // Each /reset starts a new one: an answer to «Entrar» still on its way from the door when a case ended is not held.
  let generation = 0;
  const gateway = (res) => {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("502 Bad Gateway\n");
  };
  // Whether an answer reached the app whole: its last byte left, and the app had not gone before that.
  const reached = (res) => new Promise((resolve) => {
    if (res.writableFinished) return resolve(true);
    res.once("finish", () => resolve(true));
    res.once("close", () => resolve(res.writableFinished));
  });
  const pass = (req, res, path, { hold = false } = {}) => {
    const since = generation;
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (!HOP_BY_HOP.has(name) && !/^(tailscale-|x-forwarded-)/i.test(name)) headers[name] = value;
    }
    headers["tailscale-user-login"] = CUENTA_SINT;
    headers["x-forwarded-for"] = IPHONE_IP;
    const out = request({ host: "127.0.0.1", port: PORT, method: req.method, path: req.url, headers }, (answer) => {
      if (req.method === "POST" && path === IPHONE_APP.entryPath) counts.posted++;
      const back = Object.fromEntries(Object.entries(answer.headers).filter(([name]) => !HOP_BY_HOP.has(name)));
      if (!hold) {
        res.writeHead(answer.statusCode, back);
        return answer.pipe(res);
      }
      // The door has answered and opened its session; the app gets that answer only on release.
      const body = [];
      answer.on("data", (chunk) => body.push(chunk));
      answer.on("end", () => {
        if (since !== generation) return res.destroy();
        heldEntry = { res, status: answer.statusCode, headers: back, body: Buffer.concat(body) };
      });
    });
    out.on("error", () => {
      if (res.headersSent) return res.destroy();
      gateway(res);
    });
    req.pipe(out);
  };
  const forward = (req, res) => {
    if (mode === "hang") { held.add(res); req.resume(); return; }
    const path = req.url.split("?")[0];
    // The session check's path is the door's manifest, which every door page links and WebKit fetches for it: only
    // the app's own request, which CFNetwork sends without WebKit's user agent, is a session check.
    const check = req.method === "GET" && path === IPHONE_APP.probe && !/AppleWebKit/.test(req.headers["user-agent"] ?? "");
    if (check) counts.probes++;
    else if (req.method === "GET" && path === IPHONE_APP.probe) counts.pageManifests++;
    if (req.method === "POST" && path === RUTAS.estadosRecibirGuardar) counts.uploads++;
    if (path === REDIRECT_TARGET) {
      counts.followed++;
      req.resume();
      res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
      return res.end("{}");
    }
    if (switches.lab && check) {
      req.resume();
      res.writeHead(302, { location: `http://${NOMBRE_SINT}:${PORT}${REDIRECT_TARGET}` });
      res.end();
      reached(res).then((whole) => { if (whole) counts.redirected++; });
      return;
    }
    if (switches.lab && req.method === "GET" && path === IPHONE_APP.home) {
      req.resume();
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      return res.end(LAB_PAGE);
    }
    if (switches.refuseSignOut && req.method === "POST" && path === IPHONE_APP.signOut) {
      counts.refused++;
      req.resume();
      return gateway(res);
    }
    if (switches.holdSignOut && req.method === "POST" && path === IPHONE_APP.signOut) {
      switches.holdSignOut = false;
      heldSignOut = { req, res, path };
      return;
    }
    if (switches.holdEntry && req.method === "POST" && path === IPHONE_APP.entryPath) {
      switches.holdEntry = false;
      return pass(req, res, path, { hold: true });
    }
    if (switches.holdProbe && check) {
      switches.holdProbe = false;
      heldProbe = { req, res, path };
      return;
    }
    pass(req, res, path);
  };
  const releaseEntry = async () => {
    const answer = heldEntry;
    if (!answer) throw new Error("no answer to «Entrar» is held");
    heldEntry = null;
    if (answer.res.destroyed) return { delivered: false };
    answer.res.writeHead(answer.status, answer.headers);
    answer.res.end(answer.body);
    const whole = await reached(answer.res);
    if (whole) counts.delivered++;
    return { delivered: whole };
  };
  const releaseProbe = async () => {
    const check = heldProbe;
    if (!check) throw new Error("no session check is held");
    heldProbe = null;
    if (check.res.destroyed) return { delivered: false };
    pass(check.req, check.res, check.path);
    const whole = await reached(check.res);
    if (whole) counts.probesDelivered++;
    return { delivered: whole };
  };
  // An app that went before its «Salir» was answered never reaches the door with it: the session stays open there.
  const releaseSignOut = async () => {
    const out = heldSignOut;
    if (!out) throw new Error("no «Salir» is held");
    heldSignOut = null;
    if (out.res.destroyed) return { delivered: false };
    pass(out.req, out.res, out.path);
    return { delivered: await reached(out.res) };
  };
  const listen = async () => {
    if (server) return;
    server = createServer(forward);
    server.on("connection", (socket) => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); });
    server.listen(PORT, STAND_IN);
    await once(server, "listening");
  };
  const close = async () => {
    if (!server) return;
    const closing = server;
    server = null;
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => closing.close(resolve));
  };
  const release = () => { for (const res of held) res.destroy(); held.clear(); };
  const reset = async () => {
    generation++;
    for (const name of Object.keys(switches)) switches[name] = false;
    for (const kept of [heldEntry, heldProbe, heldSignOut]) kept?.res.destroy();
    heldEntry = heldProbe = heldSignOut = null;
    release();
    mode = "pass";
    await listen();
  };
  return {
    listen,
    close,
    counts,
    switches,
    releaseEntry,
    releaseProbe,
    releaseSignOut,
    reset,
    entryHeld: () => heldEntry !== null,
    signOutHeld: () => heldSignOut !== null,
    async set(next) {
      release();
      mode = next;
      if (next === "refuse") await close(); else await listen();
      return { mode };
    },
  };
};
const tailscale = makeStandIn(PORT);

// ---- the second household -----------------------------------------------------------------------------------------
// A second invented household on the same invented Mac: its own folder, people, ledger, session cookie and door, on the
// row 2 names of `FILAS_DE_HOGAR` (door 8194, cookie `hogar_sesion_2`), with a stand-in of its own in front of it. It
// exists only between /second/start and /second/stop (or the next /reset), so every other case of the journey runs as
// it did with one household.
const SECOND_HOUSEHOLD_NAME = "Hogar de los padres";
let second = null;

async function startSecond() {
  if (second) return;
  const { registrarInstalacion } = await import("../../scripts/lib/instalaciones-hogar.mjs");
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), "finco-iphone-host2-")));
  const listFolder = mkdtempSync(join(tmpdir(), "finco-iphone-list-"));
  const list = join(realpathSync.native(listFolder), "instalaciones.json");
  process.env.FC_LISTA_INSTALACIONES = list;
  registrarInstalacion(list, { carpeta: folder, nombre: SECOND_HOUSEHOLD_NAME, fila: 2 });
  const config2 = configuracionHogar({ hogar: true, raiz: folder, "tailnet-host": NOMBRE_SINT });
  if (config2.puerto !== IPHONE_APP.ports[1]) throw new Error(`the second household's door is ${config2.puerto}, not row 2's`);
  mkdirSync(config2.datos, { recursive: true, mode: 0o700 });
  mkdirSync(config2.rutas.estados, { recursive: true, mode: 0o700 });
  guardarPersonas(config2.dir, [{ login: CUENTA_SINT, persona: "titular", nombre: "Capitán sintético", rol: "capitan" }]);
  await sembrarHogar(config2.rutas.db, { raiz: RAIZ });
  writeFileSync(join(config2.local, "version-instalada.json"),
    JSON.stringify({ formato: 1, fase: "instalada", actual: { version: "v2.0", commit: SHA } }), { mode: 0o600 });
  const home = join(folder, "home");
  mkdirSync(home, { mode: 0o700 });
  const child = spawn(process.execPath, [join(RAIZ, "scripts", "onboarding-formulario.mjs"), "--hogar", "--tailnet-host", NOMBRE_SINT,
    "--hogar-dir", config2.dir, "--raiz", folder], { cwd: RAIZ, env: { ...doorEnv, HOME: home, FC_LISTA_INSTALACIONES: list },
    stdio: ["ignore", "pipe", "pipe"] });
  const log = createWriteStream(join(artifacts, "door-2.log"), { flags: "a" });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  const standIn = makeStandIn(IPHONE_APP.ports[1]);
  second = { folder, listFolder, config: config2, child, standIn };
  await new Promise((resolve, reject) => {
    let seen = "";
    const timer = setTimeout(() => reject(new Error(`the second door did not start in ${DOOR_START_MS / 1000} s; see door-2.log`)), DOOR_START_MS);
    const listening = (chunk) => {
      seen += chunk;
      if (!seen.includes("receptor encendido")) return;
      child.stdout.off("data", listening);
      clearTimeout(timer);
      resolve();
    };
    child.stdout.on("data", listening);
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`the second door ended with ${code}; see door-2.log`)); });
  });
  await standIn.listen();
}

async function stopSecond() {
  const home = second;
  if (!home) return;
  second = null;
  await home.standIn.close();
  const ended = once(home.child, "exit");
  home.child.kill("SIGTERM");
  await ended;
  delete process.env.FC_LISTA_INSTALACIONES;
  rmSync(home.folder, { recursive: true, force: true });
  rmSync(home.listFolder, { recursive: true, force: true });
}

const secondRows = () => sesionesDeHogar(second.config.dir, new Date())
  .map(({ id, persona, estado, motivo, creada }) => ({ id, persona, estado, motivo, creada }));

function simctl(...rest) {
  return execFileSync("xcrun", ["simctl", ...rest], { encoding: "utf8", timeout: 60_000 }).trim();
}

// The Files app's «On My iPhone» is the File Provider's local storage group of the Files app.
function placeStatement() {
  const find = () => simctl("get_app_container", args.simulator, "com.apple.DocumentsApp", "groups").split("\n")
    .map((line) => line.split("\t")).find(([group]) => group === "group.com.apple.FileProvider.LocalStorage")?.[1];
  let group = find();
  if (!group) {
    // The group exists once Files has run on this simulator.
    simctl("launch", args.simulator, "com.apple.DocumentsApp");
    simctl("terminate", args.simulator, "com.apple.DocumentsApp");
    group = find();
  }
  if (!group) throw new Error("the Files app's local storage was not found on the simulator");
  const folder = join(group, "File Provider Storage");
  mkdirSync(folder, { recursive: true });
  const pdf = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
    + "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
  writeFileSync(join(folder, STATEMENT), pdf);
}

// ---- the app switcher's picture -------------------------------------------------------------------------------

let switcherMark = 0;
let switcherCount = 0;

// This process's clock runs on the household's day and a file's time on the real one, so a picture is told new only
// by another file's time.
const snapshotsFolder = () => join(simctl("get_app_container", args.simulator, APP, "data"), "Library", "SplashBoard", "Snapshots");

function filesAfter(folder, after, found = []) {
  if (!existsSync(folder)) return found;
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) { filesAfter(path, after, found); continue; }
    const time = statSync(path).mtimeMs;
    if (time > after) found.push({ path, time });
  }
  return found;
}

// iOS may save the app's picture in the dark appearance too, beside the light one the workflow sets: in the first CI
// run the newest picture was black edge to edge. Every picture saved after the mark is judged, until both appearances
// are there or 20 seconds have passed, and the cover must be in a light one. iOS may write a file again at the same
// path, so each picture is read once into a private BMP, and the PNG kept is made from those very pixels.
async function switcherPicture() {
  const folder = snapshotsFolder();
  const deadline = Date.now() + 20_000;
  const judged = new Map(), count = switcherCount + 1;
  for (;;) {
    for (const { path, time } of filesAfter(folder, switcherMark).sort((a, b) => a.time - b.time)) {
      if (judged.has(`${time} ${path}`)) continue;
      const bmp = join(base, `switcher-${count}-${judged.size + 1}.bmp`);
      execFileSync("sips", ["-s", "format", "bmp", path, "--out", bmp], { stdio: "ignore", timeout: 30_000 });
      judged.set(`${time} ${path}`, { bmp, ...judgeCover(readFileSync(bmp)) });
    }
    const appearances = new Set([...judged.values()].map((verdict) => verdict.appearance));
    if ((appearances.has("light") && appearances.has("dark")) || Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (judged.size === 0) return { found: false };
  switcherCount = count;
  // The first light picture keeps the name the workflow requires; any other one is kept beside it.
  const verdicts = [...judged.values()].sort((a, b) => (a.appearance === "light" ? 0 : 1) - (b.appearance === "light" ? 0 : 1));
  const pictures = verdicts.map(({ bmp, ...verdict }, index) => {
    const picture = index === 0 ? `switcher-${count}.png` : `switcher-${count}-${index + 1}.png`;
    execFileSync("sips", ["-s", "format", "png", bmp, "--out", join(artifacts, picture)], { stdio: "ignore", timeout: 30_000 });
    return { picture, ...verdict };
  });
  const covered = pictures.every((verdict) => verdict.covered) && pictures.some((verdict) => verdict.appearance === "light");
  return { found: true, covered, pictures };
}

// The app's test build names the process its page runs in; it is ended only once it is known to be a web content
// process of this simulator: its program a WebContent, its parent that simulator's launchd_sim, which runs with the
// simulator's folder, named by its udid, among its arguments. Safari's pages and another simulator's are web content
// processes too, so anything not shown to be the one named ends nothing. Each fact is read on its own, by process id,
// so a path with spaces, as the simulator runtime's has, cannot shift a column; `comm` is the program's path on macOS.
function endPageProcess(query) {
  const named = query.get("pid") ?? "";
  if (!/^[1-9]\d*$/.test(named)) throw new Error(`not a process id: ${JSON.stringify(named)}`);
  const pid = Number(named);
  const read = (field, of) => execFileSync("ps", ["-o", `${field}=`, "-p", String(of)], { encoding: "utf8", timeout: 30_000 }).trim();
  if (!basename(read("comm", pid)).includes("WebContent")) throw new Error(`process ${pid} is not a web content process`);
  const parent = Number(read("ppid", pid));
  if (basename(read("comm", parent)) !== "launchd_sim") throw new Error(`process ${pid} does not run under a simulator`);
  if (!read("args", parent).includes(args.simulator)) throw new Error(`process ${pid} runs under another simulator`);
  process.kill(pid, "SIGKILL");
  return { ended: pid };
}

// ---- the control door -------------------------------------------------------------------------------------------

// The «Emparejado» cell of each live browser row, read from «Aparatos» as the Mac's window draws it: only a live row
// carries its id, in its «Revocar» form.
async function emparejadoEnAparatos() {
  const estado = await aparatos.ver({ dir: config.dir, deps: { ...pairingDeps, cuentaPropia: async () => null } });
  const cells = new Map();
  for (const [, row] of paginaAparatos({ aparatos: estado }).matchAll(/<tr>(<td[\s\S]*?)<\/tr>/g)) {
    const id = /name="id" value="([^"]+)"/.exec(row)?.[1];
    const cell = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)][2]?.[1];
    if (id && cell) cells.set(id, cell);
  }
  return cells;
}

const browserRows = () => sesionesDeHogar(config.dir, new Date())
  .map(({ id, persona, estado, motivo, creada }) => ({ id, persona, estado, motivo, creada }));

const ROUTES = {
  "/ready": () => ({ ready: true }),
  "/reset": async () => { await stopSecond(); await startDoor(); await tailscale.reset(); return { reset: true }; },
  "/second/start": async () => { await startSecond(); return { second: "started", name: SECOND_HOUSEHOLD_NAME }; },
  "/second/pair": async () => {
    if (!second) throw new Error("the second household is not started");
    const r = await aparatos.emparejar({ dir: second.config.dir, raiz: second.folder, persona: "titular",
      deps: aparatos.depsDeAparatos({ raiz: second.folder, aparatos: pairingDeps }) });
    if (!r.ok) throw new Error(`«Aparatos» of the second household did not pair: ${r.motivo}`);
    return { url: r.emparejamiento.url, code: r.emparejamiento.codigo };
  },
  "/second/gasto/pair": async () => {
    if (!second) throw new Error("the second household is not started");
    const r = await aparatos.emparejarAtajo({ dir: second.config.dir, raiz: second.folder, persona: "titular",
      deps: aparatos.depsDeAparatos({ raiz: second.folder, aparatos: pairingDeps }) });
    if (!r.ok) throw new Error(`«Aparatos» of the second household did not open the «Gasto» pairing: ${r.motivo}`);
    return { url: r.emparejamiento.url, code: r.emparejamiento.codigo };
  },
  "/second/devices": () => {
    if (!second) throw new Error("the second household is not started");
    return { rows: secondRows() };
  },
  "/second/stop": async () => { await stopSecond(); return { second: "stopped" }; },
  "/pair": async () => {
    const r = await aparatos.emparejar({ dir: config.dir, raiz: base, persona: "titular", deps: pairingDeps });
    if (!r.ok) throw new Error(`«Aparatos» did not pair: ${r.motivo}`);
    return { url: r.emparejamiento.url, code: r.emparejamiento.codigo };
  },
  "/devices": async () => {
    const emparejado = await emparejadoEnAparatos();
    return { rows: browserRows().map((row) => ({ ...row, emparejado: emparejado.get(row.id) ?? null })),
      days: Number(process.env.FC_RELOJ_DIAS), months: MONTHS };
  },
  "/revoke": (query) => {
    const named = query.get("id");
    const live = browserRows().filter((row) => row.estado === "viva" && (named === null || row.id === named));
    if (named !== null && live.length !== 1) throw new Error(`no live browser row ${named}`);
    for (const row of live) {
      const r = aparatos.revocar({ dir: config.dir, persona: row.persona, id: row.id });
      if (!r.ok) throw new Error(`«Aparatos» did not revoke: ${r.motivo}`);
    }
    return { revoked: live.length };
  },
  "/gasto/pair": async () => {
    const r = await aparatos.emparejarAtajo({ dir: config.dir, raiz: base, persona: "titular", deps: pairingDeps });
    if (!r.ok) throw new Error(`«Aparatos» did not open the «Gasto» pairing: ${r.motivo}`);
    return { url: r.emparejamiento.url, code: r.emparejamiento.codigo };
  },
  "/gasto/keys": () => ({ live: llavesDeHogar(config.dir, new Date()).filter((key) => key.estado === "viva").length }),
  "/gasto/revoke": () => {
    const live = llavesDeHogar(config.dir, new Date()).filter((key) => key.estado === "viva");
    for (const key of live) {
      const r = aparatos.revocar({ dir: config.dir, persona: key.persona, id: key.id, tipo: "atajo" });
      if (!r.ok) throw new Error(`«Aparatos» did not revoke the «Gasto» key: ${r.motivo}`);
    }
    return { revoked: live.length };
  },
  "/door/stop": async () => { await stopDoor(); return { door: "stopped" }; },
  "/door/start": async () => { await startDoor(); return { door: "started" }; },
  "/tailscale/pass": () => tailscale.set("pass"),
  "/tailscale/refuse": () => tailscale.set("refuse"),
  "/tailscale/hang": () => tailscale.set("hang"),
  "/switcher/mark": () => { switcherMark = Math.max(0, ...filesAfter(snapshotsFolder(), 0).map((file) => file.time)); return { marked: true }; },
  "/switcher": () => switcherPicture(),
  "/entries": () => ({ posted: tailscale.counts.posted, held: tailscale.entryHeld(), delivered: tailscale.counts.delivered }),
  "/entries/hold": () => { tailscale.switches.holdEntry = true; return { hold: true }; },
  "/entries/release": () => tailscale.releaseEntry(),
  "/signout/refuse": () => { tailscale.switches.refuseSignOut = true; return { signOut: "refused" }; },
  "/signout/pass": () => { tailscale.switches.refuseSignOut = false; return { signOut: "forwarded" }; },
  "/signout/hold": () => { tailscale.switches.holdSignOut = true; return { hold: true }; },
  "/signout/release": () => tailscale.releaseSignOut(),
  "/signout": () => ({ refused: tailscale.counts.refused, held: tailscale.signOutHeld() }),
  "/probe/hold": () => { tailscale.switches.holdProbe = true; return { hold: true }; },
  "/probe/release": () => tailscale.releaseProbe(),
  "/probe": () => ({ probes: tailscale.counts.probes, delivered: tailscale.counts.probesDelivered, pages: tailscale.counts.pageManifests }),
  "/lab/on": () => {
    tailscale.switches.lab = true;
    tailscale.counts.followed = 0;
    tailscale.counts.redirected = 0;
    return { lab: true };
  },
  "/lab/off": () => { tailscale.switches.lab = false; return { lab: false }; },
  "/lab": () => ({ redirected: tailscale.counts.redirected, followed: tailscale.counts.followed }),
  "/received": () => {
    const tray = join(config.rutas.estados, "_bandeja");
    return { pdfs: existsSync(tray) ? readdirSync(tray).filter((name) => name.endsWith(".pdf")) : [], posts: tailscale.counts.uploads };
  },
  "/page/end": (query) => endPageProcess(query),
};

const control = createServer(async (req, res) => {
  const asked = new URL(req.url, "http://control.invalid");
  const route = req.method === "GET" ? ROUTES[asked.pathname] : undefined;
  let status = 200, body;
  try {
    body = route ? await route(asked.searchParams) : (status = 404, { error: "no such route" });
  } catch (error) {
    status = 500;
    body = { error: String(error.message ?? error) };
  }
  console.log(`control ${req.url} ${status} ${JSON.stringify(body)}`);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", connection: "close" });
  res.end(JSON.stringify(body));
});

let ending = false;
async function end(code) {
  if (ending) return;
  ending = true;
  control.close();
  await tailscale.close();
  await stopSecond();
  await stopDoor();
  rmSync(base, { recursive: true, force: true });
  process.exit(code);
}
process.on("SIGTERM", () => end(0));
process.on("SIGINT", () => end(0));

try {
  await startDoor();
  await tailscale.listen();
  placeStatement();
  control.listen(controlPort, "127.0.0.1");
  await once(control, "listening");
  console.log(`iphone-test-host: door, stand-in and control on 127.0.0.1:${controlPort} are up`);
} catch (error) {
  console.error(`iphone-test-host: ${error.message}`);
  await end(1);
}
