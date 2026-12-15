// «Lo que corre solo» (Tu registro), the disk side: turn the three launchd agents on and off from the app — the
// notices (`avisos`), the rules CFO (`cfo`) and the weekly meeting (`junta`).
//
// It does the SAME as `ops/avisos.sh`, `ops/cfo.sh` and `ops/cfo-junta.sh`, with their guards: refuse a
// second install (a loaded job or a plist on disk), write the plist exclusively with mode 0600 and read
// it back, lint it, bootstrap it and confirm launchd now has it; turning off boots it out and removes the
// plist. The plist is rendered from the template the folder carries and points at THAT folder and at
// the node this app runs on, so the job never outlives the package that started it.
//
// The state is read from launchd the way `canary-cargado.mjs` reads it (`launchctl print`): a launchctl
// that is missing or does not answer is `desconocido` (⊘), never «off» — silence is not health.
//
// SYNCHRONOUS on purpose: the screen that shows the state is rendered synchronously and a single thread
// already serializes two clicks, so no install can see another one half done.
// IMPURE (launchctl, plutil, the plist on disk); every dependency is injected so a test runs against a
// stand-in launchctl under a temporary HOME and never touches the real LaunchAgents.
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PASOS_DE_LA_JUNTA } from "./asesor/junta.mjs";
import { TOPE_MAX_POR_CORRIDA, TOPE_SOBRES_POR_MES } from "./asesor/bitacora.mjs";

export const IDS_DE_AGENTES = Object.freeze(["avisos", "cfo", "junta"]);
export const DIAS_DE_AVISO = Object.freeze({ min: 1, max: 14, porOmision: 3 });

// The code of THIS copy: its templates describe what each agent does, whichever folder it installs from.
const RAIZ_DEL_CODIGO = fileURLToPath(new URL("../../", import.meta.url));
const SISTEMA = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const TOPE_DE_LAUNCHCTL_MS = 10000;

/** One entry per agent: label in launchd, the script its plist runs and the template it is rendered from. */
const AGENTES = Object.freeze({
  avisos: { etiqueta: "com.finanzas-control.avisos", script: "avisos.mjs", plantilla: "com.finanzas-control.avisos.plist.plantilla" },
  cfo: { etiqueta: "com.finanzas-control.cfo", script: "cfo.mjs", plantilla: "com.finanzas-control.cfo.plist.plantilla" },
  junta: { etiqueta: "com.finanzas-control.cfo-junta", script: "cfo-junta.mjs", plantilla: "com.finanzas-control.cfo-junta.plist.plantilla", pideClaude: true },
});

const no = (motivo, extra = {}) => ({ ok: false, motivo, ...extra });
const xml = (s) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const sinXml = (s) => s.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&quot;", '"').replaceAll("&apos;", "'").replaceAll("&amp;", "&");

function correr(programa, args, env) {
  const r = spawnSync(programa, args, { encoding: "utf8", timeout: TOPE_DE_LAUNCHCTL_MS, env });
  // `status` null = the process never ended on its own (timeout, signal): launchd did not answer.
  if (r.error?.code === "ENOENT") return { ausente: true, codigo: null };
  return { ausente: false, codigo: r.status };
}

function dependencias(deps = {}) {
  const home = deps.home ?? homedir();
  const env = deps.env ?? process.env;
  const carpeta = deps.carpeta ?? (env.FINCO_CARPETA || join(home, "finco"));
  return {
    launchctl: (args) => correr("launchctl", args, env),
    plutil: (archivo) => correr("plutil", ["-lint", archivo], env),
    uid: process.getuid?.() ?? 0,
    node: process.execPath,
    env, home, carpeta,
    launchAgents: join(home, "Library", "LaunchAgents"),
    ...deps,
  };
}

const dominio = (d) => `gui/${d.uid}`;
const archivoDe = (a, d) => join(d.launchAgents, `${a.etiqueta}.plist`);

/** Read from launchd: «cargado», «no-cargado» or «desconocido» (launchctl missing or not answering). */
function cargado(a, d) {
  const r = d.launchctl(["print", `${dominio(d)}/${a.etiqueta}`]);
  if (r.ausente || r.codigo === null || r.codigo === undefined) return "desconocido";
  return r.codigo === 0 ? "cargado" : "no-cargado";
}

function esEjecutable(ruta) {
  try { accessSync(ruta, constants.X_OK); return statSync(ruta).isFile(); } catch { return false; }
}
const buscar = (programa, d) => (d.env.PATH ?? "").split(delimiter).filter(Boolean).map((x) => join(x, programa)).find(esEjecutable) ?? null;

const carpetaReal = (ruta) => { try { return realpathSync(ruta); } catch { return null; } };

/** What the installed plist says: the folder it runs from and, for avisos, its days. `null` fields when it cannot be read. */
function leerPlist(a, d) {
  const archivo = archivoDe(a, d);
  if (!existsSync(archivo)) return { hay: false, carpeta: null, dias: null };
  let texto;
  try { texto = readFileSync(archivo, "utf8"); } catch { return { hay: true, carpeta: null, dias: null }; }
  const m = new RegExp(`<string>([^<]+)/scripts/${a.script.replace(".", "\\.")}</string>`).exec(texto);
  const dias = /<string>--dias<\/string><string>(\d{1,2})<\/string>/.exec(texto);
  return { hay: true, carpeta: m ? sinXml(m[1]) : null, dias: dias ? Number(dias[1]) : null };
}

/** The `HH:MM` and weekday a template fires at, so the confirmation can say «cada cuánto» from the template itself. */
function horarioDe(a) {
  const t = readFileSync(join(RAIZ_DEL_CODIGO, "ops", a.plantilla), "utf8");
  const n = (k) => { const m = new RegExp(`<key>${k}</key><integer>(\\d+)</integer>`).exec(t); return m ? Number(m[1]) : null; };
  return { diaDeSemana: n("Weekday"), hora: n("Hour"), minuto: n("Minute") };
}

/** One agent as the screen shows it. */
function leerUno(id, d) {
  const a = AGENTES[id];
  const launchd = cargado(a, d);
  const plist = leerPlist(a, d);
  const mia = carpetaReal(d.carpeta);
  const instalada = plist.carpeta ? carpetaReal(plist.carpeta) ?? plist.carpeta : null;
  const estado = launchd === "desconocido" ? "desconocido" : launchd === "cargado" ? "encendido" : "apagado";
  return {
    id, estado,
    // «resto»: a plist file nobody loaded. It is inert, and the install guard still refuses to write over it.
    resto: estado === "apagado" && plist.hay,
    carpeta: estado === "encendido" ? instalada : null,
    // Loaded but the plist cannot tell its folder is NOT «ours»: the app offers the change and says it could not read it.
    deOtraCarpeta: estado === "encendido" && instalada !== mia,
    carpetaIlegible: estado === "encendido" && !plist.carpeta,
    dias: id === "avisos" ? plist.dias : null,
  };
}

/** The state of the three agents, and the folder an install from here would use. */
export function leer(deps) {
  const d = dependencias(deps);
  return { agentes: IDS_DE_AGENTES.map((id) => leerUno(id, d)), carpeta: d.carpeta };
}

/** What each agent does, for the confirmation: how often, and what totals leave the Mac (only the meeting sends any). */
export function describir(id) {
  const a = AGENTES[id];
  const { diaDeSemana, hora, minuto } = horarioDe(a);
  const base = { id, diaDeSemana, hora, minuto };
  if (id !== "junta") return { ...base, totalesAClaude: null };
  return { ...base, totalesAClaude: PASOS_DE_LA_JUNTA.map((p) => p.para), sobresPorJunta: TOPE_MAX_POR_CORRIDA, sobresAlMes: TOPE_SOBRES_POR_MES };
}

function pathDeLaJunta(node, claude) {
  const salida = [];
  for (const dir of [dirname(node), dirname(claude), ...SISTEMA]) if (!salida.includes(dir)) salida.push(dir);
  return salida.join(delimiter);
}

function desinstalar(a, d) {
  if (cargado(a, d) === "cargado") d.launchctl(["bootout", `${dominio(d)}/${a.etiqueta}`]);
  if (cargado(a, d) !== "no-cargado") return no("no-se-descargo");
  const archivo = archivoDe(a, d);
  rmSync(archivo, { force: true });
  return existsSync(archivo) ? no("no-se-descargo") : { ok: true };
}

/**
 * Turn an agent on. `cambiar` replaces one that is already installed (from another folder, or whose
 * folder cannot be read); every guard runs BEFORE the old job is touched, so a refusal leaves it as it was.
 * `{ok:true}` or `{ok:false, motivo}`.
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
  if (!carpeta || !existsSync(join(carpeta, "scripts", a.script)) || !existsSync(join(carpeta, "ops", a.plantilla))) return no("carpeta-sin-codigo", { carpeta: d.carpeta });
  if (!esEjecutable(d.node)) return no("sin-node");
  // Without `claude` on the PATH the meeting would die every Monday where nobody sees it.
  const claude = a.pideClaude ? buscar("claude", d) : null;
  if (a.pideClaude && !claude) return no("sin-claude");

  if (instalado) {
    const r = desinstalar(a, d);
    if (!r.ok) return r;
  }
  let texto = readFileSync(join(carpeta, "ops", a.plantilla), "utf8")
    .replaceAll("@@RAIZ@@", xml(carpeta)).replaceAll("@@NODE@@", xml(d.node));
  if (id === "avisos") texto = texto.replaceAll("@@DIAS@@", String(diasPuestos));
  if (a.pideClaude) texto = texto.replaceAll("@@PATH@@", xml(pathDeLaJunta(d.node, claude)));
  const archivo = archivoDe(a, d);
  mkdirSync(dirname(archivo), { recursive: true });
  const deshacer = (motivo) => { rmSync(archivo, { force: true }); return no(motivo); };
  try { writeFileSync(archivo, texto, { mode: 0o600, flag: "wx" }); } catch { return no("ya-existe"); }
  if (readFileSync(archivo, "utf8") !== texto) return deshacer("plist-no-verificado");
  if (d.plutil(archivo).codigo !== 0) return deshacer("plist-invalido");
  if (d.launchctl(["bootstrap", dominio(d), archivo]).codigo !== 0) return deshacer("no-cargo");
  if (cargado(a, d) !== "cargado") return deshacer("no-cargo");
  return { ok: true };
}

/** Turn an agent off: boot it out, confirm it is gone and remove its plist. Also clears a plist nobody loaded. */
export function apagar(id, deps) {
  const a = AGENTES[id];
  if (!a) return no("agente-desconocido");
  const d = dependencias(deps);
  if (cargado(a, d) === "desconocido") return no("launchd-no-responde");
  return desinstalar(a, d);
}

