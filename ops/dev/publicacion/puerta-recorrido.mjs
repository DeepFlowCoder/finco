#!/usr/bin/env node
// puerta-recorrido — does publishing this version require the household journey on the installed dmg to be green?
// FINC-132, the captain's answer «puerta»: from the first version AFTER v1.9 a red journey stops the publication; v1.9 and
// the ones before it publish as before. A version this cannot read is required: a gate that fails open guards nothing.
//
// Usage: node ops/dev/publicacion/puerta-recorrido.mjs vX.Y   → prints `true` or `false`
import { compararVersiones } from "../../../scripts/lib/version.mjs";

/** The last version that publishes without the journey. */
export const ULTIMA_SIN_EXIGIRLO = "v1.9";

/** @param {string} version `vX.Y` or `vX.Y.Z` */
export function exigeRecorrido(version) {
  try { return compararVersiones(version, ULTIMA_SIN_EXIGIRLO) > 0; } catch { return true; }
}

if (import.meta.main) {
  if (process.argv.length !== 3) { console.error("uso: puerta-recorrido vX.Y"); process.exit(2); }
  console.log(String(exigeRecorrido(process.argv[2])));
}
