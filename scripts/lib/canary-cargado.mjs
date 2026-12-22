// canary-cargado — ¿está CARGADO en launchd el canary periódico de self-audit?
//
// SPEC-finanzas§self-audit manda "periódico": un plist trackeado que launchd corre a diario.
// La instalación en ~/Library es una ACCIÓN del capitán (boundary del repo: el repo entrega el
// template + doc). El hueco que esto cierra: un plist que vive en el repo pero nunca se instaló
// produce UN MES DE SILENCIO que se lee como un mes de salud — nadie corre, nadie avisa, y el
// log (gitignored) ni se escribe. Este módulo da el VEREDICTO sobre el estado observado para que
// `self-audit` no confunda silencio con salud: si launchd existe y el job NO está cargado, es
// ALARMA. Sin launchd (no-macOS, worktree ajeno) es OMITIDO — y omitido ≠ verde.
//
// PURA: decide sobre hechos que el llamador observa; el `launchctl print` (I/O) vive en el CLI.

export const LABEL_CANARY = "com.finanzas-control.self-audit";

/**
 * Veredicto sobre si el canary periódico está cargado en launchd.
 * @param {{launchctlDisponible: boolean, cargado: boolean}} obs  hechos observados por el CLI
 * @returns {{estado: "ok"|"alarma"|"omitido", rompe: boolean}}
 *   - ok: launchd existe y el job está cargado → no rompe.
 *   - alarma: launchd existe y el job NO está cargado → rompe (el silencio no es salud).
 *   - omitido: no hay launchd que preguntar (no-macOS) → no rompe, pero NO es verde.
 */
export function veredictoCanaryCargado({ launchctlDisponible, cargado }) {
  if (!launchctlDisponible) return { estado: "omitido", rompe: false };
  if (cargado) return { estado: "ok", rompe: false };
  return { estado: "alarma", rompe: true };
}

export const RUTA_FLUJO_CANARY = ".github/workflows/canary.yml";
export const RUTA_FLUJO_SUITE = ".github/workflows/suite.yml";

/**
 * The system packages a workflow installs with `apt-get install`, flags left out, sorted. A line continued
 * with a backslash counts as one; a shell operator or a comment ends the list.
 * @param {string | null} texto  the workflow's YAML, or null when the file does not exist.
 * @returns {string[]}
 */
function paquetesDeSistema(texto) {
  if (texto == null) return [];
  const paquetes = new Set();
  for (const [, resto] of texto.replace(/\\\n\s*/g, " ").matchAll(/\bapt-get\s+install\b([^\n;&|#]*)/g)) {
    for (const palabra of resto.trim().split(/\s+/)) if (palabra && !palabra.startsWith("-")) paquetes.add(palabra);
  }
  return [...paquetes].sort();
}

/**
 * Facts about the GitHub Actions flow that replaces the launchd job where there is no development
 * folder. Reads the YAML with regexes because the repo has no YAML parser (zero dependencies).
 * The canary re-runs the `green` tests receipts cite, which are suite tests, so it needs every system
 * package the suite installs: `paquetesQueFaltan` names the ones `suite.yml` installs and the canary does not.
 * @param {string | null} texto  the contents of `canary.yml`, or null when the file does not exist.
 * @param {string | null} [textoSuite]  the contents of `suite.yml`, or null when the file does not exist.
 * @returns {{existe: boolean, programado: boolean, manual: boolean, node26: boolean, sinSecretos: boolean, paquetesQueFaltan: string[]}}
 */
export function hechosDelFlujoCanary(texto, textoSuite = null) {
  const instalados = new Set(paquetesDeSistema(texto));
  const paquetesQueFaltan = paquetesDeSistema(textoSuite).filter((p) => !instalados.has(p));
  if (texto == null) return { existe: false, programado: false, manual: false, node26: false, sinSecretos: false, paquetesQueFaltan };
  return {
    existe: true,
    programado: /^ {2}schedule:/m.test(texto),
    manual: /^ {2}workflow_dispatch:/m.test(texto),
    node26: /node-version:\s*['"]?26['"]?\s*$/m.test(texto),
    sinSecretos: !/\bsecrets\./.test(texto),
    paquetesQueFaltan,
  };
}

/**
 * Verdict on the flow: the periodic run lives in GitHub Actions, with a schedule, manual dispatch,
 * Node 26 pinned, no secrets and the suite's system packages. Used only where there is no development
 * folder (the public copy), where launchd has nothing to load.
 * @param {ReturnType<typeof hechosDelFlujoCanary>} hechos
 * @returns {{estado: "ok"|"alarma", rompe: boolean, faltan: string[]}}
 */
export function veredictoFlujoCanary(hechos) {
  const faltan = [];
  if (!hechos.existe) faltan.push("archivo");
  if (!hechos.programado) faltan.push("horario");
  if (!hechos.manual) faltan.push("workflow_dispatch");
  if (!hechos.node26) faltan.push("node-26");
  if (!hechos.sinSecretos) faltan.push("sin-secretos");
  if (hechos.paquetesQueFaltan.length > 0) faltan.push("suite-packages");
  return faltan.length === 0 ? { estado: "ok", rompe: false, faltan } : { estado: "alarma", rompe: true, faltan };
}
