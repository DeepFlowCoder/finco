// What the household's closed mode only recorded: the jobs that came due while it was closed. Once the volume opens they
// run, one after the other, and each marker is retired only when its job ended well, so a job that failed is still
// pending for the next opening. Each job runs ONCE however many days it was due: a notice or a meeting repeated per
// missed day would only repeat the same news.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { TRABAJOS, pendientesDe, retirarPendientes } from "./hogar-cerrado.mjs";
import { hogarCerrado } from "./hogar-unidad.mjs";

/** The command each job runs as when launchd starts it (`ops/com.finanzas-control.*.plist.plantilla`), without its schedule. */
const COMANDOS = Object.freeze({
  avisos: ["scripts/avisos.mjs", "--notificar"],
  cfo: ["scripts/cfo.mjs", "correr", "--notificar"],
  "cfo-junta": ["scripts/cfo-junta.mjs", "correr", "--notificar"],
});

function correrPorDefecto(raiz, trabajo) {
  const [script, ...args] = COMANDOS[trabajo];
  return spawnSync(process.execPath, [join(raiz, script), ...args], { cwd: raiz, stdio: "ignore", timeout: 30 * 60 * 1000 }).status ?? 1;
}

/** Runs every pending job once. Returns `{omitido}` while the household is closed, otherwise what ran and how it ended. */
export function repetirPendientes({ raiz, correr = correrPorDefecto, log = console.log }) {
  if (hogarCerrado(raiz)) return { omitido: "cerrado", corridos: [] };
  const marcas = pendientesDe(raiz);
  const corridos = [];
  for (const trabajo of TRABAJOS.filter((t) => marcas.some((m) => m.trabajo === t))) {
    const estado = correr(raiz, trabajo);
    const propias = marcas.filter((m) => m.trabajo === trabajo);
    if (estado === 0) retirarPendientes(raiz, propias);
    corridos.push({ trabajo, estado, marcas: propias.length });
    log(`${trabajo}: ${estado === 0 ? "repetido" : `no terminó bien (${estado}); queda pendiente`}`);
  }
  return { omitido: null, corridos };
}
