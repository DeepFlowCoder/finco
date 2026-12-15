// «Lo que corre solo» (Tu registro), the disk side: turn the three launchd agents on and off from the app — the
// notices (`avisos`), the rules CFO (`cfo`) and the weekly meeting (`junta`).
//
// It does the SAME as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, with their guards: refuse a
// second install (a loaded job or a plist on disk), write the plist exclusively with mode 0600 and read
// it back, lint it, bootstrap it and confirm launchd now has it; turning off boots it out and removes the
// plist. The plist is rendered from the template the folder carries and points at THAT folder and at
// the node of the finco package (identified by its bundle identity); without one the app refuses to turn a
// job on. Removing the package does not remove its jobs: they are turned off from the app first.
//
// The state is read from launchd the way `canary-cargado.mjs` reads it (`launchctl print`): only exit 0 is
// «on» and only exit 113 (service not found) is «off»; a launchctl that is missing, times out or fails any other
// way is `desconocido` (⊘) — silence is not health, and nothing is written or deleted on a state nobody read.
// A change never deletes the working job first: the replacement is written and linted beside it, and when it
// does not load the old plist is put back (byte for byte) and loaded again. Every refusal says only what was
// observed: a restore that failed, or that launchd did not confirm, is reported as such (⊘), never as «as it was».
//
// SYNCHRONOUS on purpose: the screen that shows the state is rendered synchronously and a single thread
// already serializes two clicks, so no install can see another one half done. Each launchctl call is capped
// at `LAUNCHCTL_TIMEOUT_MS` so a launchd that does not answer cannot hold the window for long.
// IMPURE (launchctl, plutil, the plist on disk); every dependency is injected so a test runs against a
// stand-in launchctl under a temporary HOME and never touches the real LaunchAgents.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { accessSync, constants, linkSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";

export const IDS_DE_AGENTES = Object.freeze(["avisos", "cfo", "junta"]);
export const DIAS_DE_AVISO = Object.freeze({ min: 1, max: 14, porOmision: 3 });

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const LAUNCHCTL_TIMEOUT_MS = 3000;
// `launchctl print` of a service launchd does not know (the same code `instalar-version.mjs` reads).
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

const refuse = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
const escapeXml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const unescapeXml = (s) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");

function run(program, args, env) {
  const r = spawnSync(program, args, { encoding: "utf8", timeout: LAUNCHCTL_TIMEOUT_MS, env });
  // `status` null = the process never ended on its own (timeout, signal): launchd did not answer.
  if (r.error?.code === "ENOENT") return { ausente: true, codigo: null, salida: "" };
  return { ausente: false, codigo: r.status, salida: r.stdout ?? "" };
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

/**
 * The string value of `wanted` in the ROOT dictionary of an XML plist, or `null`. Nested dictionaries, arrays and comments never
 * answer for the root key (the same text as the value of another key, or deeper down, is not the bundle's identity).
 */
function rootStringKey(xml, wanted) {
  const text = xml.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  let depth = 0, key = null;
  for (const m of text.matchAll(/<(\/?)(dict|array)\s*>|<key>([^<]*)<\/key>|<string>([^<]*)<\/string>|<(?:integer|real|date|data)>[^<]*<\/(?:integer|real|date|data)>|<(?:true|false)\s*\/>/g)) {
    if (m[2]) { depth += m[1] ? -1 : 1; key = null; continue; }
    if (depth !== 1) continue;
    if (m[3] !== undefined) { key = m[3]; continue; }
    if (m[4] !== undefined && key === wanted) return m[4];
    key = null;
  }
  return null;
}

/** Whether `bin` (`X.app/Contents/Resources/bin`) belongs to the finco bundle, by the identity in its Info.plist. */
function isFincoBin(bin) {
  try { return rootStringKey(readFileSync(join(bin, "..", "..", "Info.plist"), "utf8"), "CFBundleIdentifier") === FINCO_BUNDLE_ID; } catch { return false; }
}

/** The `bin` folder of the finco package when this process's PATH carries it with a node inside. */
const packageBin = (env) => pathDirs(env).find((x) => PACKAGE_BIN.test(x) && isExecutable(join(x, "node")) && isFincoBin(x)) ?? null;

function dependencies(deps = {}) {
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const carpeta = deps.carpeta ?? (env.FINCO_CARPETA || join(home, "finco"));
  const pkgBin = packageBin(env);
  return {
    // The job must run on a node that belongs to finco: the package's, or one a test injected. A node of some
    // other install (a receiver opened from `ops/`) would leave the job without its runtime once that is removed.
    nodeIsPackage: deps.node !== undefined || Boolean(pkgBin) || (PACKAGE_NODE.test(process.execPath) && isFincoBin(dirname(process.execPath))),
    launchctl: (args) => run("launchctl", args, env),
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
    launchAgents: join(home, "Library", "LaunchAgents"),
    ...deps,
  };
}

const domain = (d) => `gui/${d.uid}`;
const fileOf = (a, d) => join(a.folderEnv && d.env[a.folderEnv] ? d.env[a.folderEnv] : d.launchAgents, `${a.label}.plist`);

/** Read from launchd: `{estado: «cargado» | «no-cargado» | «desconocido», salida}`. */
function loaded(a, d) {
  const r = d.launchctl(["print", `${domain(d)}/${a.label}`]);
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
  const dias = /<string>--dias<\/string><string>(\d{1,2})<\/string>/.exec(text);
  return { exists: true, carpeta: folderOfText(a, text), dias: dias ? Number(dias[1]) : null };
}

/** The folder launchd itself reports for a loaded job (its `print` lists the program arguments one per line). */
function folderFromOutput(a, salida) {
  const m = new RegExp(`^\\s*(/.+)/scripts/${scriptPattern(a)}\\s*$`, "m").exec(salida);
  return m ? m[1] : null;
}

/**
 * The weekday, hour and minute a plist or template fires at, and whether that is the one shape the screen can state: a single
 * `StartCalendarInterval` dictionary holding only an hour and a minute in range and, optionally, a weekday 0–6, and no other
 * trigger. Any other shape (a day of the month, an array of intervals, a fixed interval) is `horarioVerificado: false` with
 * `null`s, so nothing is made up.
 */
function scheduleFromText(t) {
  const none = { diaDeSemana: null, hora: null, minuto: null, horarioVerificado: false };
  const text = t ?? "";
  if (/<key>(StartInterval|WatchPaths|QueueDirectories|StartOnMount)<\/key>/.test(text)) return none;
  if (text.split("<key>StartCalendarInterval</key>").length !== 2) return none;
  const m = /<key>StartCalendarInterval<\/key>\s*<dict>([\s\S]*?)<\/dict>/.exec(text);
  if (!m) return none;
  const pair = /<key>(\w+)<\/key>\s*<integer>(\d+)<\/integer>/g;
  const pairs = [...m[1].matchAll(pair)];
  const keys = pairs.map((x) => x[1]);
  if (m[1].replace(pair, "").trim() !== "" || new Set(keys).size !== keys.length || keys.some((k) => !["Hour", "Minute", "Weekday"].includes(k))) return none;
  const v = Object.fromEntries(pairs.map((x) => [x[1], Number(x[2])]));
  if (!(v.Hour <= 23 && v.Minute <= 59) || (v.Weekday !== undefined && v.Weekday > 6)) return none;
  return { diaDeSemana: v.Weekday ?? null, hora: v.Hour, minuto: v.Minute, horarioVerificado: true };
}
/** The plist file as found: «presente» with its bytes, «ausente» (no such file) or «ilegible» (anything else went wrong). */
function readState(file) {
  try {
    // Only a regular file is read: opening a FIFO or a device could wait forever, outside the launchctl timeout.
    if (!statSync(file).isFile()) return { estado: "ilegible", bytes: null };
    return { estado: "presente", bytes: readFileSync(file) };
  } catch (e) { return { estado: e.code === "ENOENT" ? "ausente" : "ilegible", bytes: null }; }
}
function readBytes(path) { try { return readFileSync(path); } catch { return null; } }

/** The folder a plist text runs from, the way `readPlist` reads it. */
const folderOfText = (a, text) => {
  const m = new RegExp(`<string>([^<]+)/scripts/${scriptPattern(a)}</string>`).exec(text);
  return m ? unescapeXml(m[1]) : null;
};

/** One agent as the screen shows it; `state` is the plist as already read, so one read serves state, folder, days and bytes. */
function readOne(id, d, state = readState(fileOf(AGENTS[id], d))) {
  const a = AGENTS[id];
  const launchd = loaded(a, d);
  const plist = readPlist(a, state);
  const mine = realFolder(d.carpeta);
  // A loaded job tells its own folder; the file on disk is the fallback, and a leftover file is all there is.
  const reported = (launchd.estado === "cargado" ? folderFromOutput(a, launchd.salida) : null) ?? plist.carpeta;
  const installedFolder = reported ? realFolder(reported) ?? reported : null;
  const estado = launchd.estado === "desconocido" ? "desconocido" : launchd.estado === "cargado" ? "encendido" : "apagado";
  return {
    id, estado,
    // «resto»: a plist file nobody loaded. It is inert, and the install guard still refuses to write over it.
    resto: estado === "apagado" && plist.exists,
    carpeta: estado === "desconocido" ? null : installedFolder,
    // Loaded but the folder cannot be read is NOT «ours»: the app offers the change and says it could not read it.
    deOtraCarpeta: estado === "encendido" && installedFolder !== mine,
    carpetaIlegible: estado !== "desconocido" && (estado === "encendido" || plist.exists) && !installedFolder,
    dias: id === "avisos" ? plist.dias : null,
  };
}

/** The state of the three agents, and the folder an install from here would use. */
export function leer(deps) {
  const d = dependencies(deps);
  return { agentes: IDS_DE_AGENTES.map((id) => readOne(id, d)), carpeta: d.carpeta };
}

/**
 * What the confirmation shows and the token of what it was drawn from, out of ONE read of launchd, the plist and the template.
 * `text` is the template that would be installed (turning on) or the installed plist (turning off): the same bytes are hashed
 * into the token and, when the confirm arrives, rendered, so the shown schedule is the applied one.
 */
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function inspect(id, accion, d, { dias } = {}) {
  const a = AGENTS[id];
  const installed = readState(fileOf(a, d));
  const x = readOne(id, d, installed);
  const turningOff = accion === "apagar";
  const requested = requestedDays(id, dias, accion === "cambiar", x);
  const real = realFolder(d.carpeta);
  const folder = real ?? d.carpeta;
  // Turning off describes what is INSTALLED (its own plist, or nothing when only a leftover is there); turning on, the template
  // of the folder it would run from. Never the template of some other copy.
  const bytes = turningOff ? (x.resto ? null : installed.bytes) : readBytes(join(folder, "ops", a.template));
  const text = bytes === null ? null : bytes.toString("utf8");
  const schedule = scheduleFromText(text);
  const token = createHash("sha256")
    .update(JSON.stringify([id, accion, x.estado, x.resto, x.carpeta, x.dias, requested, d.node, folder,
      text === null ? null : sha(bytes), installed.estado, installed.bytes ? sha(installed.bytes) : null]))
    .digest("hex").slice(0, 16);
  return { a, x, requested, real, folder, installed, bytes, text, schedule, token };
}

/**
 * What an agent does, for the confirmation: how often and, for the meeting, which consultations it asks Claude for; plus the
 * token of the state it was read from. A confirm that carries a different token is stale (launchd, the folder or the template
 * changed in between) and is asked again instead of acting.
 */
export function preguntar(id, accion, deps, { dias } = {}) {
  const d = dependencies(deps);
  const { x, schedule, token } = inspect(id, accion, d, { dias });
  const base = { id, ...schedule, suelto: accion === "apagar" && x.resto };
  const info = id !== "junta" ? { ...base, totalesAClaude: null }
    : { ...base, totalesAClaude: PASOS_DE_LA_JUNTA.map((p) => p.para), sobresPorJunta: TOPE_MAX_POR_CORRIDA, sobresAlMes: TOPE_SOBRES_POR_MES };
  return { info, visto: token };
}

/** The days a turn-on would set: the ones asked for, else the installed ones when changing, else the default. NaN when invalid. */
function requestedDays(id, dias, cambiar, prior) {
  if (id !== "avisos") return null;
  return dias === undefined || dias === "" ? (cambiar && prior.dias) || DIAS_DE_AVISO.porOmision : Number(dias);
}

/** The PATH a job gets: its node's folder, the package's `bin`, where Claude or the statement readers live, then the system's. */
function agentPath(a, d, claude) {
  const readers = a.needsReaders ? ["pdftotext", "tesseract"].map((p) => searchIn(pathDirs(d.env), p) ?? searchIn(d.pkgBin ? [d.pkgBin] : [], p)).filter(Boolean) : [];
  return unique([d.pkgBin, dirname(d.node), claude ? dirname(claude) : null, ...readers.map((x) => dirname(x)), ...SYSTEM_DIRS]).join(delimiter);
}

/** `claude` as the person's terminal and the Finder-opened app see it: the PATH, then where its installers put it. */
const findClaude = (d) => searchIn([...pathDirs(d.env), join(d.home, ".local", "bin"), join(d.home, ".claude", "local"), join(d.home, ".npm-global", "bin"), ...d.sitiosDeClaude], "claude");

/** Boot the job out: «descargado», «sigue» (still loaded) or «incierto» (launchd did not say, before or after). */
function unload(a, d) {
  const prior = loaded(a, d).estado;
  if (prior === "desconocido") return "incierto";
  if (prior === "cargado") d.launchctl(["bootout", `${domain(d)}/${a.label}`]);
  const later = loaded(a, d).estado;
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

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/**
 * One change per agent at a time across finco processes: the check of the file and the change that follows it are two operations,
 * and another finco window between them would be overwritten or undone. The lock is a directory next to the plist (`mkdir` is
 * atomic) holding its owner's pid; one whose owner is gone is taken over once.
 */
function withLock(file, work) {
  const lock = `${file}.lock`;
  try { mkdirSync(dirname(file), { recursive: true }); } catch { return refuse("no-se-escribio"); }
  for (let attempt = 0; attempt < 2; attempt++) {
    try { mkdirSync(lock); } catch (e) {
      if (e.code !== "EEXIST") return refuse("no-se-escribio");
      const pid = Number(readBytes(join(lock, "pid"))?.toString());
      if (attempt === 0 && Number.isInteger(pid) && pid > 0 && !alive(pid)) { rmSync(lock, { recursive: true, force: true }); continue; }
      return refuse("ocupado");
    }
    try { writeFileSync(join(lock, "pid"), String(process.pid)); return work(); } finally { rmSync(lock, { recursive: true, force: true }); }
  }
  return refuse("ocupado");
}

/**
 * Put a plist back byte for byte and load it: «repuesto» only when launchd now holds a job from the folder that plist
 * names, «no-repuesto» when it holds none or another one, «incierto» when it did not say or the folder cannot be told, «ajeno»
 * when a different file is there (never overwritten). The caller has confirmed the file is gone or is already these bytes.
 */
function restore(a, d, bytes) {
  const file = fileOf(a, d);
  const expected = folderOfText(a, bytes.toString("utf8"));
  try { writeFileSync(file, bytes, { mode: 0o600, flag: "wx" }); } catch (e) {
    if (e.code !== "EEXIST") return "no-repuesto";
    const there = fileIs(file, bytes);
    if (there !== "igual") return there === "otro" ? "ajeno" : "incierto";
  }
  d.launchctl(["bootstrap", domain(d), file]);
  const now = loaded(a, d);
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
 * Turn an agent on. `cambiar` replaces one that is already installed from another folder (or whose folder cannot
 * be read); every guard runs BEFORE the old job is touched, the replacement is linted beside it, and a replacement
 * that does not load puts the old job back. `visto`, when given, is the token the confirmation carried: it is checked against
 * the same read the plist is rendered from. `{ok:true}` or `{ok:false, motivo}`.
 */
export function encender(id, opciones = {}, deps) {
  const a = AGENTS[id];
  if (!a) return refuse("agente-desconocido");
  const d = dependencies(deps);
  return withLock(fileOf(a, d), () => turnOn(id, a, d, opciones));
}

function turnOn(id, a, d, { dias, cambiar = false, visto } = {}) {
  const seen = inspect(id, cambiar ? "cambiar" : "encender", d, { dias });
  const before = seen.x;
  if (before.estado === "desconocido") return refuse("launchd-no-responde");
  if (visto !== undefined && visto !== seen.token) return refuse("cambio");
  const daysSet = seen.requested;
  if (id === "avisos" && (!Number.isInteger(daysSet) || daysSet < DIAS_DE_AVISO.min || daysSet > DIAS_DE_AVISO.max)) return refuse("dias-invalidos");
  // «Cambiar» was asked for an installation that is no longer there (another window turned it off): never a fresh install.
  if (cambiar && !(before.estado === "encendido" && before.deOtraCarpeta)) return refuse("cambio");
  const installed = before.estado === "encendido" || before.resto;
  if (installed && !cambiar) return refuse("ya-existe");
  if (!isAbsolute(d.carpeta)) return refuse("carpeta-relativa");
  const carpeta = seen.real;
  if (!carpeta || !isFile(join(carpeta, "scripts", a.script)) || seen.text === null) return refuse("carpeta-sin-codigo", { carpeta: d.carpeta });
  if (!isExecutable(d.node)) return refuse("sin-node");
  if (!d.nodeIsPackage) return refuse("node-ajeno");
  // Without `claude` the meeting would die every Monday where nobody sees it.
  const claude = a.needsClaude ? findClaude(d) : null;
  if (a.needsClaude && !claude) return refuse("sin-claude");

  let text = seen.text.replaceAll("@@RAIZ@@", escapeXml(carpeta)).replaceAll("@@NODE@@", escapeXml(d.node));
  if (id === "avisos") text = text.replaceAll("@@DIAS@@", String(daysSet));
  if (a.needsClaude || a.needsReaders) text = text.replaceAll("@@PATH@@", escapeXml(agentPath(a, d, claude)));

  const file = fileOf(a, d);
  // Its own candidate name: another instance or the terminal installing at once never shares, or deletes, this file.
  const candidate = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.nuevo`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(candidate, text, { mode: 0o600, flag: "wx" });
  } catch { return refuse("no-se-escribio"); }
  const discard = (motivo) => { rmSync(candidate, { force: true }); return refuse(motivo); };
  if (readFileSync(candidate, "utf8") !== text) return discard("plist-no-verificado");
  if (d.plutil(candidate).codigo !== 0) return discard("plist-invalido");

  let previous = null;
  if (installed) {
    // The bytes the confirmation was drawn from (they are in its token): the file replaced is that one and no other.
    previous = seen.installed.bytes;
    if (previous === null) return discard("no-se-escribio");
    const unloaded = unload(a, d);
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
      return afterFailure(restore(a, d, previous), "no-se-escribio");
    }
  } else {
    // A new install never overwrites: `link` fails when the file exists, unlike `rename`.
    try { linkSync(candidate, file); } catch (e) { return discard(e.code === "EEXIST" ? "ya-existe" : "no-se-escribio"); }
    rmSync(candidate, { force: true });
  }
  d.launchctl(["bootstrap", domain(d), file]);
  const after = loaded(a, d);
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
  return previous === null ? refuse("no-cargo") : afterFailure(restore(a, d, previous), "no-cargo-repuesto");
}

/**
 * Turn an agent off: boot it out, confirm it is gone and remove its plist. Also clears a plist nobody loaded.
 * `visto`, when given, is the confirmation's token; the plist removed is the one it was drawn from, byte for byte.
 */
export function apagar(id, deps, { visto } = {}) {
  const a = AGENTS[id];
  if (!a) return refuse("agente-desconocido");
  const d = dependencies(deps);
  return withLock(fileOf(a, d), () => turnOff(id, a, d, visto));
}

function turnOff(id, a, d, visto) {
  const seen = inspect(id, "apagar", d);
  if (seen.x.estado === "desconocido") return refuse("launchd-no-responde");
  if (visto !== undefined && visto !== seen.token) return refuse("cambio");
  const file = fileOf(a, d);
  const { estado, bytes } = seen.installed;
  // Before anything is touched: a file that cannot be read cannot be shown, confirmed or removed.
  if (estado === "ilegible") return refuse("archivo-no-leido");
  const unloaded = unload(a, d);
  if (unloaded === "incierto") return refuse("estado-incierto");
  if (unloaded === "sigue") return refuse("no-se-descargo");
  // Absent before: whatever is there now is not what was shown, unless it is still absent; an error reading it proves neither.
  const there = estado === "ausente" ? (() => { const now = readState(file).estado; return now === "presente" ? "otro" : now; })() : fileIs(file, bytes);
  // Gone already: what this asks for holds. Anything but the bytes that were shown is not ours to remove.
  if (there === "ausente") return { ok: true };
  if (there !== "igual") return fileRefusal(there);
  try { d.remove(file); } catch { /* what is left is judged by reading it again */ }
  // The agent is unloaded by now: these say what the file did, not what the job does.
  const left = readState(file).estado;
  return left === "ausente" ? { ok: true } : refuse(left === "ilegible" ? "borrado-sin-comprobar" : "borrado-sigue");
}
