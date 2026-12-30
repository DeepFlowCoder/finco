// What the household's closed mode only recorded: the jobs that came due while it was closed. Once the volume opens they
// run, one after the other, and each marker is retired only when its job ended well, so a job that failed is still
// pending for the next opening. Each job runs ONCE however many days it was due: a notice or a meeting repeated per
// missed day would only repeat the same news.
import { realpathSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { REPLAY_DEFERRED, TRABAJOS, pendientesDe, retirarPendientes } from "./hogar-cerrado.mjs";
import { hogarCerrado } from "./hogar-unidad.mjs";
import { daysOfPlist } from "./agentes-plist.mjs";
import { instalacionDe } from "./instalaciones-hogar.mjs";
import { conCerrojo } from "./volumen-estado.mjs";

/** The scripts that run are this code's own, never the ones under a root a variable named. */
const CODIGO = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * The days the person set for the notice agent, read from the plist THIS installation installed (its row's label, not row
 * 1's); `null` leaves the script's own default, also when the list of installations cannot be read.
 */
export function diasDelAviso(env = process.env, raiz = CODIGO) {
  const carpeta = env.FC_LAUNCHAGENTS || join(homedir(), "Library", "LaunchAgents");
  try { return daysOfPlist(readFileSync(join(carpeta, `${instalacionDe(raiz).etiquetas.avisos}.plist`), "utf8")); } catch { return null; }
}

/** The command each job runs as when launchd starts it (`ops/com.finanzas-control.*.plist.plantilla`), without its schedule. */
const COMANDOS = Object.freeze({
  avisos: ["scripts/avisos.mjs", "--notificar"],
  cfo: ["scripts/cfo.mjs", "correr", "--notificar"],
  "cfo-junta": ["scripts/cfo-junta.mjs", "correr", "--notificar"],
});

function correrPorDefecto(raiz, trabajo) {
  // A scheduled job owns this installation's ledger, advisor and notification settings. A foreign root cannot replay it.
  if (realpathSync(raiz) !== realpathSync(CODIGO)) return REPLAY_DEFERRED;
  const [script, ...args] = COMANDOS[trabajo];
  const dias = trabajo === "avisos" ? diasDelAviso(process.env, raiz) : null;
  return spawnSync(process.execPath, [join(CODIGO, script), ...(dias ? ["--dias", String(dias)] : []), ...args], { cwd: raiz, stdio: "ignore", timeout: 30 * 60 * 1000, env: { ...process.env, FC_REPLAY: "1" } }).status ?? 1;
}

/**
 * Runs every pending job once. Returns `{omitido}` while the household is closed, otherwise what ran and how it ended.
 * Two replays never overlap (the second finds the lock taken and ends), so a marker is consumed by one of them. A job
 * that ended well but found the household closed again did nothing and left its own marker: its markers stay.
 */
export function repetirPendientes({ raiz, correr = correrPorDefecto, log = console.log, cerrado = hogarCerrado }) {
  if (cerrado(raiz)) return { omitido: "cerrado", corridos: [] };
  try {
    return conCerrojo(raiz, "repetir", () => {
      const marcas = pendientesDe(raiz);
      const corridos = [];
      for (const trabajo of TRABAJOS.filter((t) => marcas.some((m) => m.trabajo === t))) {
        const estado = correr(raiz, trabajo);
        const propias = marcas.filter((m) => m.trabajo === trabajo);
        const hecho = estado === 0;
        if (hecho) retirarPendientes(raiz, propias);
        corridos.push({ trabajo, estado, marcas: propias.length, hecho });
        log(`${trabajo}: ${hecho ? "repetido" : estado === REPLAY_DEFERRED ? "pospuesto; queda pendiente" : `no terminó bien (${estado}); queda pendiente`}`);
      }
      return { omitido: null, corridos };
    }, { esperaMs: 0 });
  } catch (e) {
    if (e.codigo === "volumen-ocupado-por-otro-acto") return { omitido: "ya-corre", corridos: [] };
    throw e;
  }
}
