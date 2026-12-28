// Where `claude` is installed, as the person's terminal sees it. Shared by the weekly agent (`agentes-disco.mjs`) and the
// chat (`asesor/consulta-cfo.mjs`): the finco window runs with a PATH of only the package and the system, so the bare
// name never resolves there and the lookup must name the installers' folders itself. Resolves ONLY `claude`.
import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join } from "node:path";

/** Where the installers of Claude put it besides the PATH (Homebrew on Apple silicon and on Intel). */
export const SITIOS_DE_CLAUDE = Object.freeze(["/opt/homebrew/bin", "/usr/local/bin"]);

const esEjecutable = (ruta) => {
  try { accessSync(ruta, constants.X_OK); return statSync(ruta).isFile(); } catch { return false; }
};

/**
 * The absolute path of `claude`: the PATH first, then the person's own install folders, then `sitios`. Relative PATH
 * entries are skipped (a relative one would resolve against the working folder). Null when there is none; the caller
 * reports that as «no encontrado», distinct from a client that runs but is signed out.
 * @param {{env?:object, home?:string, sitios?:readonly string[]}} [o]
 */
export function buscarClaude({ env = process.env, home = env.HOME || homedir(), sitios = SITIOS_DE_CLAUDE } = {}) {
  const dePath = (env.PATH ?? "").split(delimiter);
  const carpetas = [...dePath, join(home, ".local", "bin"), join(home, ".claude", "local"), join(home, ".npm-global", "bin"), ...sitios];
  for (const carpeta of carpetas) {
    if (!carpeta || !isAbsolute(carpeta)) continue;
    const ruta = join(carpeta, "claude");
    if (esEjecutable(ruta)) return ruta;
  }
  return null;
}
