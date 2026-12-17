// disco-cifrado — does this Mac encrypt its disk (FileVault)? FINC-50, permisos-y-disco.
//
// `fdesetup status` answers for any user, with no administrator rights and no prompt. finco only reads it to tell the
// person; it never blocks, never turns FileVault on and never reads a key. A Mac without the command (or a refusal, or
// an answer this module does not know) is «desconocido», which the screen says plainly instead of guessing.
import { execFileSync } from "node:child_process";

export const ESTADOS_DE_DISCO = Object.freeze(["activado", "desactivado", "en-curso", "desconocido"]);

/**
 * The state `fdesetup status` printed, from its text. Pure.
 * @param {string} texto
 * @returns {"activado" | "desactivado" | "en-curso" | "desconocido"}
 */
export function estadoDeFdesetup(texto) {
  const t = String(texto);
  if (/\b(?:encryption|decryption) in progress\b/i.test(t)) return "en-curso";
  if (/^\s*FileVault is On\.?\s*$/im.test(t)) return "activado";
  if (/^\s*FileVault is Off\.?\s*$/im.test(t)) return "desactivado";
  return "desconocido";
}

const CADUCA_MS = 60_000;
/** @type {{en: number, estado: string} | null} */
let ultima = null;

/**
 * Reads the state, asking the system at most once a minute (the screen redraws on every save).
 * `ejecutar` is the injected `fdesetup` call: `() => string`, throwing when the command is missing or refuses.
 * @param {{ejecutar?: () => string, ahora?: () => number}} [dependencias]
 */
export function leerDisco({ ejecutar, ahora = Date.now } = {}) {
  if (!ejecutar && ultima && ahora() - ultima.en < CADUCA_MS) return { estado: ultima.estado };
  let estado = "desconocido";
  try {
    const salida = (ejecutar ?? (() => execFileSync("/usr/bin/fdesetup", ["status"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] })))();
    estado = estadoDeFdesetup(salida);
  } catch { /* no command, no answer: «desconocido» */ }
  if (!ejecutar) ultima = { en: ahora(), estado };
  return { estado };
}
