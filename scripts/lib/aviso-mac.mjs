// aviso-mac — the one place a macOS notification leaves finco, titled with the household it is about.
import { execFileSync } from "node:child_process";
import { textoDeAvisoSeguro } from "./avisos.mjs";
import { tituloDeAviso } from "./hogares-mac.mjs";

// The text and the title travel as osascript arguments, never inside the AppleScript: a household's name is the person's
// own words, and an argument cannot become code.
const GUION_DEL_AVISO = "on run argv\ndisplay notification (item 1 of argv) with title (item 2 of argv)\nend run";

/** Shows `texto`, one of the fixed notice texts, as a notification of the household at `raiz`; throws before osascript for any other text. */
export function avisarEnLaMac(texto, raiz) {
  execFileSync("osascript", ["-e", GUION_DEL_AVISO, textoDeAvisoSeguro(texto), tituloDeAviso(raiz)], { stdio: "ignore", timeout: 10000 });
}
