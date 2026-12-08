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
