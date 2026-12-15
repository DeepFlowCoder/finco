// «Lo que corre solo» (Tu registro), the disk side: turn the three launchd agents on and off from the app — the
// notices (`avisos`), the rules CFO (`cfo`) and the weekly meeting (`junta`).
//
// It does the SAME as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, with their guards: refuse a
// second install (a loaded job or a plist on disk), write the plist exclusively with mode 0600 and read
// it back, lint it, bootstrap it and confirm launchd now has it; turning off boots it out and removes the
// plist. The plist is rendered from the template the folder carries and points at THAT folder and at
// the node this app runs on, so the job never outlives the package that started it.
//
// The state is read from launchd the way `canary-cargado.mjs` reads it (`launchctl print`): only exit 0 is
// «on» and only exit 113 (service not found) is «off»; a launchctl that is missing, times out or fails any other
// way is `desconocido` (⊘) — silence is not health, and nothing is written or deleted on a state nobody read.
// A change never deletes the working job first: the replacement is written and linted beside it, and when it
// does not load the old plist is put back and loaded again.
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
import { fileURLToPath } from "node:url";
import { PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";

export const IDS_DE_AGENTES = Object.freeze(["avisos", "cfo", "junta"]);
export const DIAS_DE_AVISO = Object.freeze({ min: 1, max: 14, porOmision: 3 });

// The code of THIS copy: the fallback for a template when the install folder cannot be read.
const CODE_ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const LAUNCHCTL_TIMEOUT_MS = 3000;
// `launchctl print` of a service launchd does not know (the same code `instalar-version.mjs` reads).
const SERVICE_NOT_FOUND = 113;
// The installed app bundle: `finco.app/Contents/Resources/bin`. A folder that merely ends like it is not the package.
const PACKAGE_BIN = /\.app\/Contents\/Resources\/bin$/;
const PACKAGE_NODE = /\.app\/Contents\/Resources\/bin\/node$/;

/**
 * One entry per agent: label in launchd, the script its plist runs and the template it is rendered from.
 * `pideClaude`: the job launches `claude`; `pideLectores`: it reads statements with the bundled pdftotext/tesseract.
 * Both bake a PATH, because launchd gives a job only /usr/bin:/bin:/usr/sbin:/sbin.
 */
const AGENTS = Object.freeze({
  avisos: { etiqueta: "com.finanzas-control.avisos", script: "avisos.mjs", plantilla: "com.finanzas-control.avisos.plist.plantilla", carpetaDeEntorno: "FC_LAUNCHAGENTS" },
  cfo: { etiqueta: "com.finanzas-control.cfo", script: "cfo.mjs", plantilla: "com.finanzas-control.cfo.plist.plantilla", pideLectores: true },
  junta: { etiqueta: "com.finanzas-control.cfo-junta", script: "cfo-junta.mjs", plantilla: "com.finanzas-control.cfo-junta.plist.plantilla", pideClaude: true },
});

const refuse = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
const escapeXml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const unescapeXml = (s) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");

function run(programa, args, env) {
  const r = spawnSync(programa, args, { encoding: "utf8", timeout: LAUNCHCTL_TIMEOUT_MS, env });
  // `status` null = the process never ended on its own (timeout, signal): launchd did not answer.
  if (r.error?.code === "ENOENT") return { ausente: true, codigo: null, salida: "" };
  return { ausente: false, codigo: r.status, salida: r.stdout ?? "" };
}

function isExecutable(ruta) {
  try { accessSync(ruta, constants.X_OK); return statSync(ruta).isFile(); } catch { return false; }
}
function isFile(ruta) {
  try { return statSync(ruta).isFile(); } catch { return false; }
}
const searchIn = (dirs, programa) => dirs.filter(Boolean).map((x) => join(x, programa)).find(isExecutable) ?? null;
const pathDirs = (env) => (env.PATH ?? "").split(delimiter).filter(Boolean);
const unique = (lista) => lista.filter((x, i) => x && lista.indexOf(x) === i);

/** The `bin` folder of the installed package (`.../Contents/Resources/bin`) when this process's PATH carries it with a node inside. */
const packageBin = (env) => pathDirs(env).find((x) => PACKAGE_BIN.test(x) && isExecutable(join(x, "node"))) ?? null;

function dependencies(deps = {}) {
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const carpeta = deps.carpeta ?? (env.FINCO_CARPETA || join(home, "finco"));
  const paquete = packageBin(env);
  return {
    // The job must run on a node that belongs to finco: the package's, or one a test injected. A node of some
    // other install (a receiver opened from `ops/`) would leave the job without its runtime once that is removed.
    nodeDelPaquete: deps.node !== undefined || Boolean(paquete) || PACKAGE_NODE.test(process.execPath),
    launchctl: (args) => run("launchctl", args, env),
    plutil: (archivo) => run("plutil", ["-lint", archivo], env),
    uid: process.getuid?.() ?? 0,
    // The package's own node when the app was opened from it: the job must not outlive a node someone else installed.
    node: paquete ? join(paquete, "node") : process.execPath,
    paquete,
    // Where the installers of Claude put it besides the PATH; a test empties it so this Mac's own `claude` never answers.
    sitiosDeClaude: ["/opt/homebrew/bin", "/usr/local/bin"],
    env, home, carpeta,
    launchAgents: join(home, "Library", "LaunchAgents"),
    ...deps,
  };
}

const domain = (d) => `gui/${d.uid}`;
const fileOf = (a, d) => join(a.carpetaDeEntorno && d.env[a.carpetaDeEntorno] ? d.env[a.carpetaDeEntorno] : d.launchAgents, `${a.etiqueta}.plist`);

/** Read from launchd: `{estado: «cargado» | «no-cargado» | «desconocido», salida}`. */
function loaded(a, d) {
  const r = d.launchctl(["print", `${domain(d)}/${a.etiqueta}`]);
  if (r.ausente || r.codigo === null || r.codigo === undefined) return { estado: "desconocido", salida: "" };
  if (r.codigo === 0) return { estado: "cargado", salida: r.salida ?? "" };
  return { estado: r.codigo === SERVICE_NOT_FOUND ? "no-cargado" : "desconocido", salida: "" };
}

const realFolder = (ruta) => { try { return realpathSync(ruta); } catch { return null; } };
const scriptPattern = (a) => a.script.replace(".", "\\.");

/** What the installed plist says: the folder it runs from and, for avisos, its days. `null` fields when it cannot be read. */
function readPlist(a, d) {
  const archivo = fileOf(a, d);
  if (!isFile(archivo)) return { hay: false, carpeta: null, dias: null };
  let texto;
  try { texto = readFileSync(archivo, "utf8"); } catch { return { hay: true, carpeta: null, dias: null }; }
  const m = new RegExp(`<string>([^<]+)/scripts/${scriptPattern(a)}</string>`).exec(texto);
  const dias = /<string>--dias<\/string><string>(\d{1,2})<\/string>/.exec(texto);
  return { hay: true, carpeta: m ? unescapeXml(m[1]) : null, dias: dias ? Number(dias[1]) : null };
}

/** The folder launchd itself reports for a loaded job (its `print` lists the program arguments one per line). */
function folderFromOutput(a, salida) {
  const m = new RegExp(`^\\s*(/.+)/scripts/${scriptPattern(a)}\\s*$`, "m").exec(salida);
  return m ? m[1] : null;
}

/** The weekday, hour and minute a template fires at, so the confirmation can say «cada cuánto» from the template itself. */
function scheduleOf(a, carpeta) {
  const leer = (raiz) => readFileSync(join(raiz, "ops", a.plantilla), "utf8");
  let t;
  try { t = leer(carpeta); } catch { t = leer(CODE_ROOT); }
  const n = (k) => { const m = new RegExp(`<key>${k}</key><integer>(\\d+)</integer>`).exec(t); return m ? Number(m[1]) : null; };
  return { diaDeSemana: n("Weekday"), hora: n("Hour"), minuto: n("Minute") };
}

/** One agent as the screen shows it. */
function readOne(id, d) {
  const a = AGENTS[id];
  const launchd = loaded(a, d);
  const plist = readPlist(a, d);
  const mia = realFolder(d.carpeta);
  // A loaded job tells its own folder; the file on disk is the fallback, and a leftover file is all there is.
  const dicha = (launchd.estado === "cargado" ? folderFromOutput(a, launchd.salida) : null) ?? plist.carpeta;
  const instalada = dicha ? realFolder(dicha) ?? dicha : null;
  const estado = launchd.estado === "desconocido" ? "desconocido" : launchd.estado === "cargado" ? "encendido" : "apagado";
  return {
    id, estado,
    // «resto»: a plist file nobody loaded. It is inert, and the install guard still refuses to write over it.
    resto: estado === "apagado" && plist.hay,
    carpeta: estado === "desconocido" ? null : instalada,
    // Loaded but the folder cannot be read is NOT «ours»: the app offers the change and says it could not read it.
    deOtraCarpeta: estado === "encendido" && instalada !== mia,
    carpetaIlegible: estado !== "desconocido" && (estado === "encendido" || plist.hay) && !instalada,
    dias: id === "avisos" ? plist.dias : null,
  };
}

/** The state of the three agents, and the folder an install from here would use. */
export function leer(deps) {
  const d = dependencies(deps);
  return { agentes: IDS_DE_AGENTES.map((id) => readOne(id, d)), carpeta: d.carpeta };
}

/**
 * What an agent does, for the confirmation: how often (from the template of the folder it would run from) and,
 * for the meeting, which consultations it asks Claude for.
 */
export function describir(id, deps, { apagar: seApaga = false } = {}) {
  const a = AGENTS[id];
  const d = dependencies(deps);
  // Turning off describes what is installed (its folder's schedule, a leftover file as such); turning on, what would be installed.
  const instalado = seApaga ? readOne(id, d) : null;
  const { diaDeSemana, hora, minuto } = scheduleOf(a, instalado?.carpeta ?? realFolder(d.carpeta) ?? d.carpeta);
  const base = { id, diaDeSemana, hora, minuto, suelto: instalado?.resto === true };
  if (id !== "junta") return { ...base, totalesAClaude: null };
  return { ...base, totalesAClaude: PASOS_DE_LA_JUNTA.map((p) => p.para), sobresPorJunta: TOPE_MAX_POR_CORRIDA, sobresAlMes: TOPE_SOBRES_POR_MES };
}

/**
 * What the screen saw when it asked for confirmation: agent, action, state, installed folder and days, the days that would be
 * set, and the folder and node an install would use. A confirm that carries a different token is stale (launchd or the folder changed in between)
 * and is asked again instead of acting.
 */
export function visto(id, accion, deps, { dias } = {}) {
  const d = dependencies(deps);
  const x = readOne(id, d);
  const pedidos = requestedDays(id, dias, accion === "cambiar", x);
  return createHash("sha256").update(JSON.stringify([id, accion, x.estado, x.resto, x.carpeta, x.dias, pedidos, d.node, realFolder(d.carpeta) ?? d.carpeta])).digest("hex").slice(0, 16);
}

/** The days a turn-on would set: the ones asked for, else the installed ones when changing, else the default. NaN when invalid. */
function requestedDays(id, dias, cambiar, antes) {
  if (id !== "avisos") return null;
  return dias === undefined || dias === "" ? (cambiar && antes.dias) || DIAS_DE_AVISO.porOmision : Number(dias);
}

/** The PATH a job gets: its node's folder, the package's `bin`, where Claude or the statement readers live, then the system's. */
function agentPath(a, d, claude) {
  const lectores = a.pideLectores ? ["pdftotext", "tesseract"].map((p) => searchIn(pathDirs(d.env), p) ?? searchIn(d.paquete ? [d.paquete] : [], p)).filter(Boolean) : [];
  return unique([d.paquete, dirname(d.node), claude ? dirname(claude) : null, ...lectores.map((x) => dirname(x)), ...SYSTEM_DIRS]).join(delimiter);
}

/** `claude` as the person's terminal and the Finder-opened app see it: the PATH, then where its installers put it. */
const findClaude = (d) => searchIn([...pathDirs(d.env), join(d.home, ".local", "bin"), join(d.home, ".claude", "local"), join(d.home, ".npm-global", "bin"), ...d.sitiosDeClaude], "claude");

/** Boot the job out and confirm launchd no longer has it. A state nobody could read is NOT a success. */
function unload(a, d) {
  const antes = loaded(a, d).estado;
  if (antes === "desconocido") return false;
  if (antes === "cargado") d.launchctl(["bootout", `${domain(d)}/${a.etiqueta}`]);
  return loaded(a, d).estado === "no-cargado";
}

/** Put a plist back byte for byte and load it: «repuesto», «no-repuesto» or «incierto» (launchd did not say). */
function restore(a, d, bytes) {
  const archivo = fileOf(a, d);
  try { writeFileSync(archivo, bytes, { mode: 0o600 }); } catch { return "no-repuesto"; }
  d.launchctl(["bootstrap", domain(d), archivo]);
  const estado = loaded(a, d).estado;
  return estado === "cargado" ? "repuesto" : estado === "desconocido" ? "incierto" : "no-repuesto";
}

/** The refusal to give after a change that went wrong: the base reason when the old job is back, else what happened to it. */
const afterFailure = (repuesto, base) => refuse(repuesto === "repuesto" ? base : repuesto === "incierto" ? "restauracion-incierta" : "no-restaurado");

/**
 * Turn an agent on. `cambiar` replaces one that is already installed from another folder (or whose folder cannot
 * be read); every guard runs BEFORE the old job is touched, the replacement is linted beside it, and a replacement
 * that does not load puts the old job back. `{ok:true}` or `{ok:false, motivo}`.
 */
export function encender(id, { dias, cambiar = false } = {}, deps) {
  const a = AGENTS[id];
  if (!a) return refuse("agente-desconocido");
  const d = dependencies(deps);
  const antes = readOne(id, d);
  if (antes.estado === "desconocido") return refuse("launchd-no-responde");
  const diasPuestos = requestedDays(id, dias, cambiar, antes);
  if (id === "avisos" && (!Number.isInteger(diasPuestos) || diasPuestos < DIAS_DE_AVISO.min || diasPuestos > DIAS_DE_AVISO.max)) return refuse("dias-invalidos");
  // «Cambiar» was asked for an installation that is no longer there (another window turned it off): never a fresh install.
  if (cambiar && !(antes.estado === "encendido" && antes.deOtraCarpeta)) return refuse("cambio");
  const instalado = antes.estado === "encendido" || antes.resto;
  if (instalado && !cambiar) return refuse("ya-existe");
  if (!isAbsolute(d.carpeta)) return refuse("carpeta-relativa");
  const carpeta = realFolder(d.carpeta);
  if (!carpeta || !isFile(join(carpeta, "scripts", a.script)) || !isFile(join(carpeta, "ops", a.plantilla))) return refuse("carpeta-sin-codigo", { carpeta: d.carpeta });
  if (!isExecutable(d.node)) return refuse("sin-node");
  if (!d.nodeDelPaquete) return refuse("node-ajeno");
  // Without `claude` the meeting would die every Monday where nobody sees it.
  const claude = a.pideClaude ? findClaude(d) : null;
  if (a.pideClaude && !claude) return refuse("sin-claude");

  let texto = readFileSync(join(carpeta, "ops", a.plantilla), "utf8")
    .replaceAll("@@RAIZ@@", escapeXml(carpeta)).replaceAll("@@NODE@@", escapeXml(d.node));
  if (id === "avisos") texto = texto.replaceAll("@@DIAS@@", String(diasPuestos));
  if (a.pideClaude || a.pideLectores) texto = texto.replaceAll("@@PATH@@", escapeXml(agentPath(a, d, claude)));

  const archivo = fileOf(a, d);
  // Its own candidate name: another instance or the terminal installing at once never shares, or deletes, this file.
  const nuevo = `${archivo}.${process.pid}.${randomBytes(4).toString("hex")}.nuevo`;
  try {
    mkdirSync(dirname(archivo), { recursive: true });
    writeFileSync(nuevo, texto, { mode: 0o600, flag: "wx" });
  } catch { return refuse("no-se-escribio"); }
  const descartar = (motivo) => { rmSync(nuevo, { force: true }); return refuse(motivo); };
  if (readFileSync(nuevo, "utf8") !== texto) return descartar("plist-no-verificado");
  if (d.plutil(nuevo).codigo !== 0) return descartar("plist-invalido");

  let viejo = null;
  if (instalado) {
    try { viejo = readFileSync(archivo); } catch { return descartar("no-se-escribio"); }
    if (!unload(a, d)) {
      // Half done: if launchd lost the old job, bring it back before saying no.
      const perdido = loaded(a, d).estado === "no-cargado";
      const r = perdido ? restore(a, d, viejo) : "repuesto";
      rmSync(nuevo, { force: true });
      return afterFailure(r, "no-se-descargo");
    }
    // The file must still be the one that was read: a different one is somebody else's job, not ours to replace.
    let ahora = null;
    try { ahora = readFileSync(archivo); } catch { /* gone: nothing to protect */ }
    if (ahora !== null && !ahora.equals(viejo)) { rmSync(nuevo, { force: true }); return afterFailure(restore(a, d, viejo), "cambio"); }
    try { renameSync(nuevo, archivo); } catch {
      rmSync(nuevo, { force: true });
      return afterFailure(restore(a, d, viejo), "no-se-escribio");
    }
  } else {
    // A new install never overwrites: `link` fails when the file exists, unlike `rename`.
    try { linkSync(nuevo, archivo); } catch (e) { return descartar(e.code === "EEXIST" ? "ya-existe" : "no-se-escribio"); }
    rmSync(nuevo, { force: true });
  }
  d.launchctl(["bootstrap", domain(d), archivo]);
  const despues = loaded(a, d);
  if (despues.estado === "cargado") {
    // The job launchd now has must be the one asked for; another install that won the race is not ours to call done.
    const suya = folderFromOutput(a, despues.salida);
    if (suya && (realFolder(suya) ?? suya) !== carpeta) return refuse("ya-existe");
    return { ok: true };
  }
  // launchd did not answer: the new plist is the one on disk and may well be loaded, so keep it and say so.
  if (despues.estado === "desconocido") return refuse("estado-incierto");
  rmSync(archivo, { force: true });
  return viejo === null ? refuse("no-cargo") : afterFailure(restore(a, d, viejo), "no-cargo-repuesto");
}

/** Turn an agent off: boot it out, confirm it is gone and remove its plist. Also clears a plist nobody loaded. */
export function apagar(id, deps) {
  const a = AGENTS[id];
  if (!a) return refuse("agente-desconocido");
  const d = dependencies(deps);
  if (loaded(a, d).estado === "desconocido") return refuse("launchd-no-responde");
  if (!unload(a, d)) return refuse("no-se-descargo");
  const archivo = fileOf(a, d);
  rmSync(archivo, { force: true });
  return isFile(archivo) ? refuse("no-se-descargo") : { ok: true };
}
