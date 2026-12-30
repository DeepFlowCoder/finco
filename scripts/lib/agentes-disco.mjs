// «Lo que corre solo» (Tu registro), the disk side: turn the three launchd agents on and off — the notices (`avisos`),
// the rules CFO (`cfo`) and the weekly meeting (`junta`).
//
// ONE operation for the app and the terminal: `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh` run
// `scripts/agentes.mjs`, which calls the functions below, so the guards, the confirmation token, the lock, the switch from
// another folder and the recovery are the same wherever the captain turns an agent on. Its guards: refuse a second install
// (a loaded job or a plist on disk), write the plist exclusively with mode 0600 and read it back, lint it, bootstrap it and
// confirm launchd now has it; turning off boots it out, confirms it is gone and removes the plist. The plist is rendered from
// the template the folder carries and points at THAT folder and at a node that belongs to finco (the package's, or the one the
// terminal command runs on); without one the app refuses to turn a job on. Removing the package does not remove its jobs:
// they are turned off first. Nothing here runs at install or import time: an agent turns on only by an explicit call.
//
// The state is read from launchd the way `canary-cargado.mjs` reads it (`launchctl print`): only exit 0 is
// «on» and only exit 113 (service not found) is «off»; a launchctl that is missing, times out or fails any other
// way is `desconocido` (⊘) — silence is not health, and nothing is written or deleted on a state nobody read.
// A change never deletes the working job first: the replacement is written and linted beside it, and when it
// does not load the old plist is put back (byte for byte) and loaded again. Every refusal says only what was
// observed: a restore that failed, or that launchd did not confirm, is reported as such (⊘), never as «as it was».
// A job whose loaded folder and saved plist folder differ, or of which either could not be read, is not moved: the switch is
// refused (the first case shows both folders) and only turning off is offered. What launchd reports (the loaded folder) and what
// the saved plist says (its folder, days, schedule) are kept apart: a matching folder does not prove the loaded process uses the
// saved days or schedule, so those are told as «according to its saved file». Turning off a loaded job whose file is not at the path
// being checked only unloads it (`soloDescargado`): it never claims it no longer runs by itself, and deletes nothing there.
//
// ASYNCHRONOUS on purpose: every launchctl and plutil call runs without blocking the event loop (each capped at
// `LAUNCHCTL_TIMEOUT_MS`), so a launchd that does not answer cannot freeze the other screens of the app. One change per agent
// at a time, across processes, through the project's write lock (`candado-escritura.mjs`) taken on the launchd SERVICE
// (`/gui/<uid>/<label>`), not on a plist path, so another HOME or LaunchAgents folder names the same lock: a second change is refused as
// «ocupado», and a lock a killed process left behind is never taken over here — `sh ops/candados.sh limpiar` retires it with the
// captain's yes. IMPURE (launchctl, plutil, the plist on disk); every dependency is injected so a test runs against a
// stand-in launchctl under a temporary HOME and never touches the real LaunchAgents.
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { accessSync, constants, linkSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";
import { tomarCandados, liberarAlSalir } from "./candado-escritura.mjs";
import { autorDeEscritura } from "./escritura-real.mjs";
import { instalacionDe } from "./instalaciones-hogar.mjs";
import { daysOfPlist, folderOfPlist, rootString, scheduleOfPlist } from "./agentes-plist.mjs";

export const IDS_DE_AGENTES = Object.freeze(["avisos", "cfo", "junta"]);
export const DIAS_DE_AVISO = Object.freeze({ min: 1, max: 14, porOmision: 3 });

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const LAUNCHCTL_TIMEOUT_MS = 3000;
// `launchctl print` of a service launchd does not know (the same code the retired git engine read).
const SERVICE_NOT_FOUND = 113;
// The installed app bundle: `finco.app/Contents/Resources/bin`. A folder that merely ends like it is not the package.
const PACKAGE_BIN = /\.app\/Contents\/Resources\/bin$/;
// The identity `ops/dev/empaquetar.sh` writes into the bundle's Info.plist: any other app's `bin` is not finco's.
const FINCO_BUNDLE_ID = "local.finco.instalable";
const PACKAGE_NODE = /\.app\/Contents\/Resources\/bin\/node$/;

/**
 * One entry per agent: label in launchd, the script its plist runs and the template it is rendered from.
 * `needsClaude`: the job launches `claude`; `needsReaders`: it reads statements with the bundled pdftotext/tesseract.
 * Both bake a PATH, because launchd gives a job only /usr/bin:/bin:/usr/sbin:/sbin.
 */
const AGENTS = Object.freeze({
  avisos: { label: "com.finanzas-control.avisos", script: "avisos.mjs", template: "com.finanzas-control.avisos.plist.plantilla", folderEnv: "FC_LAUNCHAGENTS" },
  cfo: { label: "com.finanzas-control.cfo", script: "cfo.mjs", template: "com.finanzas-control.cfo.plist.plantilla", needsReaders: true },
  junta: { label: "com.finanzas-control.cfo-junta", script: "cfo-junta.mjs", template: "com.finanzas-control.cfo-junta.plist.plantilla", needsClaude: true },
});

/**
 * The agent as THIS installation runs it: the launchd label comes from the household row the installation folder owns (the Mac's list),
 * so a second household's jobs never share a label, a plist file or a lock with the first's. The templates carry row 1's label.
 */
const agenteDe = (id, d) => (AGENTS[id] ? { ...AGENTS[id], label: d.instalacion.etiquetas[id === "junta" ? "cfo-junta" : id] } : undefined);

const refuse = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
const escapeXml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");

function run(program, args, env) {
  return new Promise((resolve) => {
    execFile(program, args, { encoding: "utf8", timeout: LAUNCHCTL_TIMEOUT_MS, killSignal: "SIGKILL", env, maxBuffer: 1 << 20 }, (error, stdout) => {
      if (error?.code === "ENOENT") return resolve({ ausente: true, codigo: null, salida: "" });
      // No numeric exit code = the process never ended on its own (timeout, signal): launchd did not answer.
      if (error && typeof error.code !== "number") return resolve({ ausente: false, codigo: null, salida: "" });
      resolve({ ausente: false, codigo: error ? error.code : 0, salida: stdout ?? "" });
    });
  });
}

function isExecutable(path) {
  try { accessSync(path, constants.X_OK); return statSync(path).isFile(); } catch { return false; }
}
function isFile(path) {
  try { return statSync(path).isFile(); } catch { return false; }
}
const searchIn = (dirs, program) => dirs.filter(Boolean).map((x) => join(x, program)).find(isExecutable) ?? null;
const pathDirs = (env) => (env.PATH ?? "").split(delimiter).filter(Boolean);
const unique = (list) => list.filter((x, i) => x && list.indexOf(x) === i);

/** Whether `bin` (`X.app/Contents/Resources/bin`) belongs to the finco bundle, by the identity in its Info.plist. */
function isFincoBin(bin) {
  try { return rootString(readFileSync(join(bin, "..", "..", "Info.plist"), "utf8"), "CFBundleIdentifier") === FINCO_BUNDLE_ID; } catch { return false; }
}

/** The `bin` folder of the finco package when this process's PATH carries it with a node inside. */
const packageBin = (env) => pathDirs(env).find((x) => PACKAGE_BIN.test(x) && isExecutable(join(x, "node")) && isFincoBin(x)) ?? null;

/**
 * The rehearsal of a new version (`version-ensayo-previo.mjs`) opens «Tu registro» on a private copy that the Mac's list does not know, so
 * it reads as row 1: its launchd labels are the real first household's. It must neither read nor change those services, so it says
 * that launchd knows none and refuses anything else.
 */
const launchctlDeEnsayo = async (args) => ({ ausente: false, codigo: args[0] === "print" ? SERVICE_NOT_FOUND : 1, salida: "" });

function dependencies(deps = {}) {
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const carpeta = deps.carpeta ?? (env.FINCO_CARPETA || join(home, "finco"));
  const pkgBin = packageBin(env);
  return {
    // The job must run on a node that belongs to finco: the package's, or one a test injected. A node of some
    // other install (a receiver opened from `ops/`) would leave the job without its runtime once that is removed.
    nodeIsPackage: deps.node !== undefined || Boolean(pkgBin) || (PACKAGE_NODE.test(process.execPath) && isFincoBin(dirname(process.execPath))),
    launchctl: env.FC_ENSAYO_DE_VERSION === "1" ? launchctlDeEnsayo : (args) => run("launchctl", args, env),
    plutil: (file) => run("plutil", ["-lint", file], env),
    uid: process.getuid?.() ?? 0,
    // The package's own node when the app was opened from it: the job must not outlive a node someone else installed.
    node: pkgBin ? join(pkgBin, "node") : process.execPath,
    pkgBin,
    // Where the installers of Claude put it besides the PATH; a test empties it so this Mac's own `claude` never answers.
    sitiosDeClaude: ["/opt/homebrew/bin", "/usr/local/bin"],
    // Removal of the plist, injectable so a test can make it fail.
    remove: (file) => rmSync(file, { force: true }),
    env, home, carpeta,
    // An unreadable list of installations stops the act: guessing row 1 for a second household would take the first one's label.
    instalacion: deps.instalacion ?? instalacionDe(carpeta),
    launchAgents: join(home, "Library", "LaunchAgents"),
    ...deps,
  };
}

const domain = (d) => `gui/${d.uid}`;
const fileOf = (a, d) => join(a.folderEnv && d.env[a.folderEnv] ? d.env[a.folderEnv] : d.launchAgents, `${a.label}.plist`);

/** Read from launchd: `{estado: «cargado» | «no-cargado» | «desconocido», salida}`. */
async function loaded(a, d) {
  const r = await d.launchctl(["print", `${domain(d)}/${a.label}`]);
  if (r.ausente || r.codigo === null || r.codigo === undefined) return { estado: "desconocido", salida: "" };
  if (r.codigo === 0) return { estado: "cargado", salida: r.salida ?? "" };
  return { estado: r.codigo === SERVICE_NOT_FOUND ? "no-cargado" : "desconocido", salida: "" };
}

const realFolder = (path) => { try { return realpathSync(path); } catch { return null; } };
const scriptPattern = (a) => a.script.replace(".", "\\.");

/** What the installed plist says: the folder it runs from and, for avisos, its days. `null` fields when it cannot be read. */
function readPlist(a, state) {
  if (state.estado === "ausente") return { exists: false, carpeta: null, dias: null };
  if (state.estado === "ilegible") return { exists: true, carpeta: null, dias: null };
  const text = state.bytes.toString("utf8");
  return { exists: true, carpeta: folderOfPlist(text, a.script), dias: daysOfPlist(text) };
}

/** The folder launchd itself reports for a loaded job (its `print` lists the program arguments one per line). */
function folderFromOutput(a, salida) {
  const m = new RegExp(`^\\s*(/.+)/scripts/${scriptPattern(a)}\\s*$`, "m").exec(salida);
  return m ? m[1] : null;
}

/** The plist file as found: «presente» with its bytes, «ausente» (no such file) or «ilegible» (anything else went wrong). */
function readState(file) {
  try {
    // Only a plain, single-name file is read: opening a FIFO or a device could wait forever, outside the launchctl timeout,
    // and a symlink or a second hard link is a name another process can retarget between the check and the replacement.
    const st = lstatSync(file);
    if (!st.isFile() || st.nlink > 1) return { estado: "ilegible", bytes: null };
    return { estado: "presente", bytes: readFileSync(file) };
  } catch (e) { return { estado: e.code === "ENOENT" ? "ausente" : "ilegible", bytes: null }; }
}
function readBytes(path) { try { return readFileSync(path); } catch { return null; } }

/** One agent as the screen shows it; `state` is the plist as already read, so one read serves state, folder, days and bytes. */
async function readOne(id, d, state = readState(fileOf(agenteDe(id, d), d))) {
  const a = agenteDe(id, d);
  const launchd = await loaded(a, d);
  const plist = readPlist(a, state);
  const mine = realFolder(d.carpeta);
  const real = (path) => (path ? realFolder(path) ?? path : null);
  // A loaded job tells its own folder; the file on disk is the fallback, and a leftover file is all there is.
  const active = launchd.estado === "cargado" ? folderFromOutput(a, launchd.salida) : null;
  const launchdFolder = real(active);
  const installedFolder = real(active ?? plist.carpeta);
  const savedFolder = real(plist.carpeta);
  const estado = launchd.estado === "desconocido" ? "desconocido" : launchd.estado === "cargado" ? "encendido" : "apagado";
  const both = estado === "encendido" && Boolean(active) && Boolean(savedFolder);
  const divergen = both && launchdFolder !== savedFolder;
  return {
    id, estado,
    // «resto»: a plist file nobody loaded. It is inert, and the install guard still refuses to write over it.
    resto: estado === "apagado" && plist.exists,
    archivo: plist.exists,
    carpeta: estado === "desconocido" ? null : installedFolder,
    // The two origins stay apart: what launchd itself reported for the loaded job, and what the saved plist names. When they
    // differ, which one is true is for the person to look at: the switch is refused (turning off still works).
    carpetaLaunchd: estado === "encendido" ? launchdFolder : null,
    carpetaArchivo: savedFolder,
    divergen,
    // Loaded, but the folder launchd runs it from or the one the saved plist names could not be read: «they match» was never
    // observed, so the switch is refused just as it is when they differ.
    sinIdentificar: estado === "encendido" && !both,
    // Loaded from a folder other than this one (or one that cannot be read): the switch is offered only when `puedeCambiar`.
    deOtraCarpeta: estado === "encendido" && installedFolder !== mine,
    carpetaIlegible: estado !== "desconocido" && (estado === "encendido" || plist.exists) && !installedFolder,
    // Always the SAVED plist's days: launchd's own are not read, so the screens call them what they are.
    dias: id === "avisos" ? plist.dias : null,
    // A switch is possible only from a loaded job that runs from another folder and is the saved one: the screen and the
    // terminal offer it from this very read, so an action that can no longer work is never offered.
    puedeCambiar: estado === "encendido" && both && !divergen && installedFolder !== mine,
  };
}

/** What launchd says of ONE agent's own label and nothing else (no plist, folder or template read): «encendido», «apagado» or «desconocido». */
export async function estadoDeLaEtiqueta(id, deps) {
  const d = dependencies(deps);
  const { estado } = await loaded(agenteDe(id, d), d);
  return estado === "cargado" ? "encendido" : estado === "no-cargado" ? "apagado" : "desconocido";
}

/** The state of the three agents, and the folder an install from here would use. */
export async function leer(deps) {
  const d = dependencies(deps);
  return { agentes: await Promise.all(IDS_DE_AGENTES.map((id) => readOne(id, d))), carpeta: d.carpeta };
}

/**
 * What the confirmation shows and the token of what it was drawn from, out of ONE read of launchd, the plist and the template.
 * `text` is the template that would be installed (turning on) or the installed plist (turning off): the same bytes are hashed
 * into the token and, when the confirm arrives, rendered, so the shown schedule is the applied one.
 */
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function inspect(id, accion, d, { dias } = {}) {
  const a = agenteDe(id, d);
  const installed = readState(fileOf(a, d));
  const x = await readOne(id, d, installed);
  const turningOff = accion === "apagar";
  const requested = requestedDays(id, dias, accion === "cambiar", x);
  const real = realFolder(d.carpeta);
  const folder = real ?? d.carpeta;
  // Turning off describes what is INSTALLED (its own plist, or nothing when only a leftover is there); turning on, the template
  // of the folder it would run from. Never the template of some other copy.
  const bytes = turningOff ? (x.resto ? null : installed.bytes) : readBytes(join(folder, "ops", a.template));
  const text = bytes === null ? null : bytes.toString("utf8");
  // The schedule of a file launchd is not known to be running is the file's, not the job's: stated only when they match.
  const schedule = turningOff && x.estado === "encendido" && (x.divergen || x.sinIdentificar) ? scheduleOfPlist(null) : scheduleOfPlist(text);
  const token = createHash("sha256")
    .update(JSON.stringify([id, accion, x.estado, x.resto, x.carpeta, x.carpetaArchivo, x.divergen, x.sinIdentificar, x.puedeCambiar, x.dias, requested, d.node, folder,
      text === null ? null : sha(bytes), installed.estado, installed.bytes ? sha(installed.bytes) : null]))
    .digest("hex").slice(0, 16);
  return { a, x, requested, real, folder, installed, bytes, text, schedule, token };
}

/**
 * What an agent does, for the confirmation: how often and, for the meeting, which consultations it asks Claude for; plus the
 * token of the state it was read from. A confirm that carries a different token is stale (launchd, the folder or the template
 * changed in between) and is asked again instead of acting.
 */
export async function preguntar(id, accion, deps, { dias } = {}) {
  const d = dependencies(deps);
  const { x, schedule, token, folder, requested, installed } = await inspect(id, accion, d, { dias });
  // Everything the confirmation says comes from this one read: the folders, the days, the schedule and the state it was asked in.
  // `horarioDeArchivo`: turning off a loaded job states what its saved plist says; launchd's own schedule is not read.
  const base = {
    id, ...schedule, suelto: accion === "apagar" && x.resto, carpetasDistintas: x.divergen, carpetaSinIdentificar: x.sinIdentificar, puedeCambiar: x.puedeCambiar,
    horarioDeArchivo: accion === "apagar" && x.estado === "encendido",
    estadoVisto: x.estado, restoVisto: x.resto, carpetaActual: x.carpeta, carpetaLaunchd: x.carpetaLaunchd, carpetaArchivo: x.carpetaArchivo, carpetaIlegible: x.carpetaIlegible,
    carpetaDestino: folder, dias: requested,
  };
  const info = id !== "junta" ? { ...base, totalesAClaude: null }
    : { ...base, totalesAClaude: PASOS_DE_LA_JUNTA.map((p) => p.para), sobresPorJunta: TOPE_MAX_POR_CORRIDA, sobresAlMes: TOPE_SOBRES_POR_MES };
  return { info, visto: token };
}

/** The days a turn-on would set: the ones asked for, else the installed ones when changing, else the default. NaN when invalid. */
function requestedDays(id, dias, cambiar, prior) {
  if (id !== "avisos") return null;
  return dias === undefined || dias === "" ? (cambiar && prior.puedeCambiar && prior.dias) || DIAS_DE_AVISO.porOmision : Number(dias);
}

/** The PATH a job gets: its node's folder, the package's `bin`, where Claude or the statement readers live, then the system's. */
function agentPath(a, d, claude) {
  const readers = a.needsReaders ? ["pdftotext", "tesseract"].map((p) => searchIn(pathDirs(d.env), p) ?? searchIn(d.pkgBin ? [d.pkgBin] : [], p)).filter(Boolean) : [];
  return unique([d.pkgBin, dirname(d.node), claude ? dirname(claude) : null, ...readers.map((x) => dirname(x)), ...SYSTEM_DIRS]).join(delimiter);
}

/** `claude` as the person's terminal and the Finder-opened app see it: the PATH, then where its installers put it. */
const findClaude = (d) => searchIn([...pathDirs(d.env), join(d.home, ".local", "bin"), join(d.home, ".claude", "local"), join(d.home, ".npm-global", "bin"), ...d.sitiosDeClaude], "claude");

/** Boot the job out: «descargado», «sigue» (still loaded) or «incierto» (launchd did not say, before or after). */
async function unload(a, d) {
  const prior = (await loaded(a, d)).estado;
  if (prior === "desconocido") return "incierto";
  if (prior === "cargado") await d.launchctl(["bootout", `${domain(d)}/${a.label}`]);
  const later = (await loaded(a, d)).estado;
  return later === "no-cargado" ? "descargado" : later === "cargado" ? "sigue" : "incierto";
}

/**
 * Whether the plist on disk is still `bytes`: «igual», «otro» (another install wrote it), «ausente» (gone) or «ilegible»
 * (unreadable). Only «otro» is someone else's write; the others are what could not be confirmed.
 */
function fileIs(file, bytes) {
  const now = readState(file);
  return now.estado !== "presente" ? now.estado : now.bytes.equals(bytes) ? "igual" : "otro";
}

/**
 * One change per agent at a time across finco processes (the app's windows and the terminal): the check of the file and the change
 * that follows it are two operations, and another one between them would be overwritten or undone. It is the project's write lock on
 * the launchd service itself (`gui/<uid>/<label>`), not on a file or a HOME: `HOME` and `FC_LAUNCHAGENTS` can name other plist paths
 * for what launchd treats as one service. A lock held by a live process is «ocupado»; one whose owner is gone is NEVER taken over
 * here (only a SIGKILL leaves one): `sh ops/candados.sh limpiar` shows it and retires it with the captain's yes.
 */
async function withLock(id, a, d, work) {
  let candado;
  // Never created on disk: the lock only needs a stable name, and its key is the hash of this one.
  const resource = join("/", "gui", String(d.uid), a.label);
  try { candado = tomarCandados([resource], autorDeEscritura({ via: d.via, acto: `agentes.${id}` })); }
  catch (e) { return refuse(e.codigo === "escritura-en-curso" ? (e.huerfano ? "candado-huerfano" : "ocupado") : "no-se-escribio"); }
  const disarm = liberarAlSalir(candado);
  try { return await work(); } finally { disarm(); candado.liberar(); }
}

/**
 * Put a plist back byte for byte and load it: «repuesto» only when launchd now holds a job from the folder that plist
 * names, «no-repuesto» when it holds none or another one, «incierto» when it did not say or the folder cannot be told, «ajeno»
 * when a different file is there (never overwritten). The caller has confirmed the file is gone or is already these bytes.
 */
async function restore(a, d, bytes) {
  const file = fileOf(a, d);
  const expected = folderOfPlist(bytes.toString("utf8"), a.script);
  try { writeFileSync(file, bytes, { mode: 0o600, flag: "wx" }); } catch (e) {
    if (e.code !== "EEXIST") return "no-repuesto";
    const there = fileIs(file, bytes);
    if (there !== "igual") return there === "otro" ? "ajeno" : "incierto";
  }
  await d.launchctl(["bootstrap", domain(d), file]);
  const now = await loaded(a, d);
  if (now.estado === "no-cargado") return "no-repuesto";
  if (now.estado === "desconocido") return "incierto";
  const actual = folderFromOutput(a, now.salida);
  if (!actual || !expected) return "incierto";
  return (realFolder(actual) ?? actual) === (realFolder(expected) ?? expected) ? "repuesto" : "no-repuesto";
}

/** The refusal to give after a change that went wrong: the base reason when the old job is back, else what happened to it. */
const afterFailure = (restored, base) => refuse(restored === "repuesto" ? base : restored === "incierto" ? "restauracion-incierta" : restored === "ajeno" ? "archivo-ajeno" : "no-restaurado");

/** The refusal for a file that is not the one read: another install's write, or not readable so nothing can be confirmed. */
const fileRefusal = (there) => refuse(there === "otro" ? "archivo-ajeno" : "archivo-ilegible");

/**
 * Turn an agent on. `cambiar` replaces one that is loaded from another folder and whose saved plist names that same folder;
 * every guard runs BEFORE the old job is touched, the replacement is linted beside it, and a replacement
 * that does not load puts the old job back. `visto`, when given, is the token the confirmation carried: it is checked against
 * the same read the plist is rendered from. `{ok:true}` or `{ok:false, motivo}`.
 */
export async function encender(id, opciones = {}, deps) {
  if (!AGENTS[id]) return refuse("agente-desconocido");
  const d = dependencies(deps);
  const a = agenteDe(id, d);
  return withLock(id, a, d, () => turnOn(id, a, d, opciones));
}

const daysAreInvalid = (id, days) => id === "avisos" && (!Number.isInteger(days) || days < DIAS_DE_AVISO.min || days > DIAS_DE_AVISO.max);

/** The guards of a turn-on that need no launchd, then the plist text rendered from the template: `{ok, text, carpeta}` or a refusal. */
function render(id, a, d, seen, { preview = false } = {}) {
  if (!isAbsolute(d.carpeta)) return refuse("carpeta-relativa");
  const carpeta = seen.real;
  if (!carpeta || !isFile(join(carpeta, "scripts", a.script)) || seen.text === null) return refuse("carpeta-sin-codigo", { carpeta: d.carpeta });
  // A preview only shows the text: the guards of an install (a runtime that belongs to finco, `claude` for the meeting) are for
  // installing, so the template can be inspected without them.
  if (!preview && !isExecutable(d.node)) return refuse("sin-node");
  if (!preview && !d.nodeIsPackage) return refuse("node-ajeno");
  // Without `claude` the meeting would die every Monday where nobody sees it.
  const claude = a.needsClaude ? findClaude(d) : null;
  if (!preview && a.needsClaude && !claude) return refuse("sin-claude");
  let text = seen.text.replaceAll(AGENTS[id].label, a.label).replaceAll("@@RAIZ@@", escapeXml(carpeta)).replaceAll("@@NODE@@", escapeXml(d.node));
  if (id === "avisos") text = text.replaceAll("@@DIAS@@", String(seen.requested));
  if (a.needsClaude || a.needsReaders) text = text.replaceAll("@@PATH@@", escapeXml(agentPath(a, d, claude)));
  return { ok: true, text, carpeta };
}

/** The plist an install from here would write, without writing, loading or asking launchd anything (`scripts/agentes.mjs plist`). */
export async function mostrar(id, { dias } = {}, deps) {
  if (!AGENTS[id]) return refuse("agente-desconocido");
  const d = dependencies(deps);
  const a = agenteDe(id, d);
  // Only the template and the days: nothing is asked of launchd.
  const real = realFolder(d.carpeta);
  const bytes = readBytes(join(real ?? d.carpeta, "ops", a.template));
  const seen = { real, text: bytes === null ? null : bytes.toString("utf8"), requested: requestedDays(id, dias, false, { dias: null }) };
  return daysAreInvalid(id, seen.requested) ? refuse("dias-invalidos") : render(id, a, d, seen, { preview: true });
}

async function turnOn(id, a, d, { dias, cambiar = false, visto } = {}) {
  const seen = await inspect(id, cambiar ? "cambiar" : "encender", d, { dias });
  const before = seen.x;
  if (before.estado === "desconocido") return refuse("launchd-no-responde");
  if (visto !== undefined && visto !== seen.token) return refuse("cambio");
  if (daysAreInvalid(id, seen.requested)) return refuse("dias-invalidos");
  // «Cambiar» was asked for an installation that is no longer there (another window turned it off): never a fresh install.
  if (cambiar && before.divergen) return refuse("carpetas-distintas");
  if (cambiar && before.sinIdentificar) return refuse("carpeta-sin-identificar");
  if (cambiar && !before.puedeCambiar) return refuse("cambio");
  const installed = before.estado === "encendido" || before.resto;
  if (installed && !cambiar) return refuse("ya-existe");
  const rendered = render(id, a, d, seen);
  if (!rendered.ok) return rendered;
  const { text, carpeta } = rendered;

  const file = fileOf(a, d);
  // Its own candidate name: another instance or the terminal installing at once never shares, or deletes, this file.
  const candidate = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.nuevo`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(candidate, text, { mode: 0o600, flag: "wx" });
  } catch { return refuse("no-se-escribio"); }
  const discard = (motivo) => { rmSync(candidate, { force: true }); return refuse(motivo); };
  if (readFileSync(candidate, "utf8") !== text) return discard("plist-no-verificado");
  if ((await d.plutil(candidate)).codigo !== 0) return discard("plist-invalido");

  let previous = null;
  if (installed) {
    // The bytes the confirmation was drawn from (they are in its token): the file replaced is that one and no other.
    previous = seen.installed.bytes;
    if (previous === null) return discard("no-se-escribio");
    const unloaded = await unload(a, d);
    // Still loaded: nothing was lost. Not told: it may or may not be, and the page says so.
    if (unloaded !== "descargado") {
      rmSync(candidate, { force: true });
      return afterFailure(unloaded === "sigue" ? "repuesto" : "incierto", "no-se-descargo");
    }
    // Nothing is replaced, restored or loaded unless the file is still the one that was read: a different one is another
    // install's, and one that cannot be read at all (gone) is not confirmed either.
    const there = fileIs(file, previous);
    if (there !== "igual") { rmSync(candidate, { force: true }); return fileRefusal(there); }
    try { renameSync(candidate, file); } catch {
      rmSync(candidate, { force: true });
      return afterFailure(await restore(a, d, previous), "no-se-escribio");
    }
  } else {
    // A new install never overwrites: `link` fails when the file exists, unlike `rename`.
    try { linkSync(candidate, file); } catch (e) { return discard(e.code === "EEXIST" ? "ya-existe" : "no-se-escribio"); }
    rmSync(candidate, { force: true });
  }
  await d.launchctl(["bootstrap", domain(d), file]);
  const after = await loaded(a, d);
  if (after.estado === "cargado") {
    // The job launchd now has must be the one asked for; another install that won the race is not ours to call done.
    const actual = folderFromOutput(a, after.salida);
    if (!actual) return refuse("estado-incierto");
    if ((realFolder(actual) ?? actual) !== carpeta) return refuse("ya-existe");
    return { ok: true };
  }
  // launchd did not answer: the new plist is the one on disk and may well be loaded, so keep it and say so.
  if (after.estado === "desconocido") return refuse("estado-incierto");
  // Remove only the plist this call wrote; anything else at that path is not ours to delete, nor to write over.
  const ours = fileIs(file, Buffer.from(text));
  if (ours !== "igual") return previous === null ? fileRefusal(ours) : ours === "otro" ? refuse("archivo-ajeno") : refuse("restauracion-incierta");
  rmSync(file, { force: true });
  return previous === null ? refuse("no-cargo") : afterFailure(await restore(a, d, previous), "no-cargo-repuesto");
}

/**
 * Turn an agent off: boot it out, confirm it is gone and remove its plist. Also clears a plist nobody loaded.
 * `visto`, when given, is the confirmation's token; the plist removed is the one it was drawn from, byte for byte.
 */
export async function apagar(id, deps, { visto } = {}) {
  if (!AGENTS[id]) return refuse("agente-desconocido");
  const d = dependencies(deps);
  const a = agenteDe(id, d);
  return withLock(id, a, d, () => turnOff(id, a, d, visto));
}

async function turnOff(id, a, d, visto) {
  const seen = await inspect(id, "apagar", d);
  if (seen.x.estado === "desconocido") return refuse("launchd-no-responde");
  if (visto !== undefined && visto !== seen.token) return refuse("cambio");
  const file = fileOf(a, d);
  const { estado, bytes } = seen.installed;
  // Before anything is touched: a file that cannot be read cannot be shown, confirmed or removed.
  if (estado === "ilegible") return refuse("archivo-no-leido");
  const unloaded = await unload(a, d);
  if (unloaded === "incierto") return refuse("estado-incierto");
  if (unloaded === "sigue") return refuse("no-se-descargo");
  // Absent before: whatever is there now is not what was shown, unless it is still absent; an error reading it proves neither.
  const there = estado === "ausente" ? (() => { const now = readState(file).estado; return now === "presente" ? "otro" : now; })() : fileIs(file, bytes);
  // Nothing at the path this install uses. A job launchd had loaded was unloaded, but the file it was started from may be elsewhere
  // (a `FC_LAUNCHAGENTS` that moved since): say only that, and delete nothing at a path nobody confirmed.
  if (there === "ausente") return seen.x.estado === "encendido" ? { ok: true, soloDescargado: true, archivo: file } : { ok: true };
  if (there !== "igual") return fileRefusal(there);
  try { d.remove(file); } catch { /* what is left is judged by reading it again */ }
  // The agent is unloaded by now: these say what the file did, not what the job does.
  const left = readState(file).estado;
  return left === "ausente" ? (seen.x.estado === "encendido" ? { ok: true, persistenciaSinComprobar: true, archivo: file } : { ok: true }) : refuse(left === "ilegible" ? "borrado-sin-comprobar" : "borrado-sigue");
}
