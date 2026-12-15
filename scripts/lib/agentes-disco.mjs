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
// at `TOPE_DE_LAUNCHCTL_MS` so a launchd that does not answer cannot hold the window for long.
// IMPURE (launchctl, plutil, the plist on disk); every dependency is injected so a test runs against a
// stand-in launchctl under a temporary HOME and never touches the real LaunchAgents.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";

export const IDS_DE_AGENTES = Object.freeze(["avisos", "cfo", "junta"]);
export const DIAS_DE_AVISO = Object.freeze({ min: 1, max: 14, porOmision: 3 });

// The code of THIS copy: the fallback for a template when the install folder cannot be read.
const RAIZ_DEL_CODIGO = fileURLToPath(new URL("../../", import.meta.url));
const SISTEMA = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const TOPE_DE_LAUNCHCTL_MS = 3000;
// `launchctl print` of a service launchd does not know (the same code `instalar-version.mjs` reads).
const SERVICIO_AUSENTE = 113;
const PAQUETE_BIN = /\/Contents\/Resources\/bin$/;

/**
 * One entry per agent: label in launchd, the script its plist runs and the template it is rendered from.
 * `pideClaude`: the job launches `claude`; `pideLectores`: it reads statements with the bundled pdftotext/tesseract.
 * Both bake a PATH, because launchd gives a job only /usr/bin:/bin:/usr/sbin:/sbin.
 */
const AGENTES = Object.freeze({
  avisos: { etiqueta: "com.finanzas-control.avisos", script: "avisos.mjs", plantilla: "com.finanzas-control.avisos.plist.plantilla", carpetaDeEntorno: "FC_LAUNCHAGENTS" },
  cfo: { etiqueta: "com.finanzas-control.cfo", script: "cfo.mjs", plantilla: "com.finanzas-control.cfo.plist.plantilla", pideLectores: true },
  junta: { etiqueta: "com.finanzas-control.cfo-junta", script: "cfo-junta.mjs", plantilla: "com.finanzas-control.cfo-junta.plist.plantilla", pideClaude: true },
});

const no = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
const xml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const sinXml = (s) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");

function correr(programa, args, env) {
  const r = spawnSync(programa, args, { encoding: "utf8", timeout: TOPE_DE_LAUNCHCTL_MS, env });
  // `status` null = the process never ended on its own (timeout, signal): launchd did not answer.
  if (r.error?.code === "ENOENT") return { ausente: true, codigo: null, salida: "" };
  return { ausente: false, codigo: r.status, salida: r.stdout ?? "" };
}

function esEjecutable(ruta) {
  try { accessSync(ruta, constants.X_OK); return statSync(ruta).isFile(); } catch { return false; }
}
function esArchivo(ruta) {
  try { return statSync(ruta).isFile(); } catch { return false; }
}
const buscarEn = (dirs, programa) => dirs.filter(Boolean).map((x) => join(x, programa)).find(esEjecutable) ?? null;
const dirsDelPath = (env) => (env.PATH ?? "").split(delimiter).filter(Boolean);
const unicos = (lista) => lista.filter((x, i) => x && lista.indexOf(x) === i);

/** The `bin` folder of the installed package (`.../Contents/Resources/bin`) when this process's PATH carries it with a node inside. */
const binDelPaquete = (env) => dirsDelPath(env).find((x) => PAQUETE_BIN.test(x) && esEjecutable(join(x, "node"))) ?? null;

function dependencias(deps = {}) {
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const carpeta = deps.carpeta ?? (env.FINCO_CARPETA || join(home, "finco"));
  const paquete = binDelPaquete(env);
  return {
    launchctl: (args) => correr("launchctl", args, env),
    plutil: (archivo) => correr("plutil", ["-lint", archivo], env),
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

const dominio = (d) => `gui/${d.uid}`;
const archivoDe = (a, d) => join(a.carpetaDeEntorno && d.env[a.carpetaDeEntorno] ? d.env[a.carpetaDeEntorno] : d.launchAgents, `${a.etiqueta}.plist`);

/** Read from launchd: `{estado: «cargado» | «no-cargado» | «desconocido», salida}`. */
function cargado(a, d) {
  const r = d.launchctl(["print", `${dominio(d)}/${a.etiqueta}`]);
  if (r.ausente || r.codigo === null || r.codigo === undefined) return { estado: "desconocido", salida: "" };
  if (r.codigo === 0) return { estado: "cargado", salida: r.salida ?? "" };
  return { estado: r.codigo === SERVICIO_AUSENTE ? "no-cargado" : "desconocido", salida: "" };
}

const carpetaReal = (ruta) => { try { return realpathSync(ruta); } catch { return null; } };
const patronDeScript = (a) => a.script.replace(".", "\\.");

/** What the installed plist says: the folder it runs from and, for avisos, its days. `null` fields when it cannot be read. */
function leerPlist(a, d) {
  const archivo = archivoDe(a, d);
  if (!esArchivo(archivo)) return { hay: false, carpeta: null, dias: null };
  let texto;
  try { texto = readFileSync(archivo, "utf8"); } catch { return { hay: true, carpeta: null, dias: null }; }
  const m = new RegExp(`<string>([^<]+)/scripts/${patronDeScript(a)}</string>`).exec(texto);
  const dias = /<string>--dias<\/string><string>(\d{1,2})<\/string>/.exec(texto);
  return { hay: true, carpeta: m ? sinXml(m[1]) : null, dias: dias ? Number(dias[1]) : null };
}

/** The folder launchd itself reports for a loaded job (its `print` lists the program arguments one per line). */
function carpetaDeLaSalida(a, salida) {
  const m = new RegExp(`^\\s*(/.+)/scripts/${patronDeScript(a)}\\s*$`, "m").exec(salida);
  return m ? m[1] : null;
}

/** The weekday, hour and minute a template fires at, so the confirmation can say «cada cuánto» from the template itself. */
function horarioDe(a, carpeta) {
  const leer = (raiz) => readFileSync(join(raiz, "ops", a.plantilla), "utf8");
  let t;
  try { t = leer(carpeta); } catch { t = leer(RAIZ_DEL_CODIGO); }
  const n = (k) => { const m = new RegExp(`<key>${k}</key><integer>(\\d+)</integer>`).exec(t); return m ? Number(m[1]) : null; };
  return { diaDeSemana: n("Weekday"), hora: n("Hour"), minuto: n("Minute") };
}

/** One agent as the screen shows it. */
function leerUno(id, d) {
  const a = AGENTES[id];
  const launchd = cargado(a, d);
  const plist = leerPlist(a, d);
  const mia = carpetaReal(d.carpeta);
  // A loaded job tells its own folder; the file on disk is the fallback, and a leftover file is all there is.
  const dicha = (launchd.estado === "cargado" ? carpetaDeLaSalida(a, launchd.salida) : null) ?? plist.carpeta;
  const instalada = dicha ? carpetaReal(dicha) ?? dicha : null;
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
  const d = dependencias(deps);
  return { agentes: IDS_DE_AGENTES.map((id) => leerUno(id, d)), carpeta: d.carpeta };
}

/**
 * What an agent does, for the confirmation: how often (from the template of the folder it would run from) and,
 * for the meeting, which consultations it asks Claude for.
 */
export function describir(id, deps) {
  const a = AGENTES[id];
  const d = dependencias(deps);
  const { diaDeSemana, hora, minuto } = horarioDe(a, carpetaReal(d.carpeta) ?? d.carpeta);
  const base = { id, diaDeSemana, hora, minuto };
  if (id !== "junta") return { ...base, totalesAClaude: null };
  return { ...base, totalesAClaude: PASOS_DE_LA_JUNTA.map((p) => p.para), sobresPorJunta: TOPE_MAX_POR_CORRIDA, sobresAlMes: TOPE_SOBRES_POR_MES };
}

/**
 * What the screen saw when it asked for confirmation: agent, action, state, installed folder, days and the folder an
 * install would use. A confirm that carries a different token is stale (launchd or the folder changed in between)
 * and is asked again instead of acting.
 */
export function visto(id, accion, deps) {
  const d = dependencias(deps);
  const x = leerUno(id, d);
  return createHash("sha256").update(JSON.stringify([id, accion, x.estado, x.resto, x.carpeta, x.dias, carpetaReal(d.carpeta) ?? d.carpeta])).digest("hex").slice(0, 16);
}

/** The PATH a job gets: its node's folder, the package's `bin`, where Claude or the statement readers live, then the system's. */
function pathDelAgente(a, d, claude) {
  const lectores = a.pideLectores ? ["pdftotext", "tesseract"].map((p) => buscarEn(dirsDelPath(d.env), p) ?? buscarEn(d.paquete ? [d.paquete] : [], p)).filter(Boolean) : [];
  return unicos([d.paquete, dirname(d.node), claude ? dirname(claude) : null, ...lectores.map((x) => dirname(x)), ...SISTEMA]).join(delimiter);
}

/** `claude` as the person's terminal and the Finder-opened app see it: the PATH, then where its installers put it. */
const buscarClaude = (d) => buscarEn([...dirsDelPath(d.env), join(d.home, ".local", "bin"), join(d.home, ".claude", "local"), join(d.home, ".npm-global", "bin"), ...d.sitiosDeClaude], "claude");

/** Boot the job out and confirm launchd no longer has it. A state nobody could read is NOT a success. */
function descargar(a, d) {
  const antes = cargado(a, d).estado;
  if (antes === "desconocido") return false;
  if (antes === "cargado") d.launchctl(["bootout", `${dominio(d)}/${a.etiqueta}`]);
  return cargado(a, d).estado === "no-cargado";
}

/** Put a plist back as it was and load it; `true` when launchd has it again. */
function reponer(a, d, texto) {
  const archivo = archivoDe(a, d);
  try { writeFileSync(archivo, texto, { mode: 0o600 }); } catch { return false; }
  d.launchctl(["bootstrap", dominio(d), archivo]);
  return cargado(a, d).estado === "cargado";
}

/**
 * Turn an agent on. `cambiar` replaces one that is already installed from another folder (or whose folder cannot
 * be read); every guard runs BEFORE the old job is touched, the replacement is linted beside it, and a replacement
 * that does not load puts the old job back. `{ok:true}` or `{ok:false, motivo}`.
 */
export function encender(id, { dias, cambiar = false } = {}, deps) {
  const a = AGENTES[id];
  if (!a) return no("agente-desconocido");
  const d = dependencias(deps);
  const antes = leerUno(id, d);
  if (antes.estado === "desconocido") return no("launchd-no-responde");
  let diasPuestos = null;
  if (id === "avisos") {
    diasPuestos = dias === undefined || dias === "" ? (cambiar && antes.dias) || DIAS_DE_AVISO.porOmision : Number(dias);
    if (!Number.isInteger(diasPuestos) || diasPuestos < DIAS_DE_AVISO.min || diasPuestos > DIAS_DE_AVISO.max) return no("dias-invalidos");
  }
  const instalado = antes.estado === "encendido" || antes.resto;
  if (instalado && !(cambiar && antes.estado === "encendido" && antes.deOtraCarpeta)) return no("ya-existe");
  if (!isAbsolute(d.carpeta)) return no("carpeta-relativa");
  const carpeta = carpetaReal(d.carpeta);
  if (!carpeta || !esArchivo(join(carpeta, "scripts", a.script)) || !esArchivo(join(carpeta, "ops", a.plantilla))) return no("carpeta-sin-codigo", { carpeta: d.carpeta });
  if (!esEjecutable(d.node)) return no("sin-node");
  // Without `claude` the meeting would die every Monday where nobody sees it.
  const claude = a.pideClaude ? buscarClaude(d) : null;
  if (a.pideClaude && !claude) return no("sin-claude");

  let texto = readFileSync(join(carpeta, "ops", a.plantilla), "utf8")
    .replaceAll("@@RAIZ@@", xml(carpeta)).replaceAll("@@NODE@@", xml(d.node));
  if (id === "avisos") texto = texto.replaceAll("@@DIAS@@", String(diasPuestos));
  if (a.pideClaude || a.pideLectores) texto = texto.replaceAll("@@PATH@@", xml(pathDelAgente(a, d, claude)));

  const archivo = archivoDe(a, d);
  const nuevo = `${archivo}.nuevo`;
  try {
    mkdirSync(dirname(archivo), { recursive: true });
    // A candidate left by an interrupted run is never launchd's: only `archivo` is.
    rmSync(nuevo, { force: true });
    writeFileSync(nuevo, texto, { mode: 0o600, flag: "wx" });
  } catch { return no("no-se-escribio"); }
  const descartar = (motivo) => { rmSync(nuevo, { force: true }); return no(motivo); };
  if (readFileSync(nuevo, "utf8") !== texto) return descartar("plist-no-verificado");
  if (d.plutil(nuevo).codigo !== 0) return descartar("plist-invalido");

  let viejo = null;
  if (instalado) {
    try { viejo = readFileSync(archivo, "utf8"); } catch { return descartar("no-se-escribio"); }
    if (!descargar(a, d)) {
      // Half done: if launchd lost the old job, bring it back before saying no.
      if (cargado(a, d).estado === "no-cargado") reponer(a, d, viejo);
      return descartar("no-se-descargo");
    }
  }
  try { renameSync(nuevo, archivo); } catch {
    if (viejo !== null) reponer(a, d, viejo);
    return descartar("no-se-escribio");
  }
  d.launchctl(["bootstrap", dominio(d), archivo]);
  const despues = cargado(a, d).estado;
  if (despues === "cargado") return { ok: true };
  // launchd did not answer: the new plist is the one on disk and may well be loaded, so keep it and say so.
  if (despues === "desconocido") return no("estado-incierto");
  rmSync(archivo, { force: true });
  const repuesto = viejo !== null && reponer(a, d, viejo);
  return no("no-cargo", { restaurado: repuesto });
}

/** Turn an agent off: boot it out, confirm it is gone and remove its plist. Also clears a plist nobody loaded. */
export function apagar(id, deps) {
  const a = AGENTES[id];
  if (!a) return no("agente-desconocido");
  const d = dependencias(deps);
  if (cargado(a, d).estado === "desconocido") return no("launchd-no-responde");
  if (!descargar(a, d)) return no("no-se-descargo");
  const archivo = archivoDe(a, d);
  rmSync(archivo, { force: true });
  return esArchivo(archivo) ? no("no-se-descargo") : { ok: true };
}
