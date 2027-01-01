// volumen-terminal — the recovery code on the person's own terminal: shown there once and typed back there, never through
// a pipe, an argument or a variable. `scripts/volumen.mjs` and `scripts/hogar-nuevo.mjs` create a volume with these.
import { closeSync, openSync, writeSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { escribirEnPantalla } from "./pantalla.mjs";
import { falloVolumen } from "./volumen-llave.mjs";

/** One line typed on the controlling terminal, with echo off. */
export function leerDeLaTerminal(pregunta) {
  let fd;
  try { fd = openSync("/dev/tty", "r+"); } catch { throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí."); }
  try {
    writeSync(fd, pregunta);
    // The child owns echo restoration, including signals received while Node waits synchronously for the line.
    const script = `saved=$(/bin/stty -g) && [ -n "$saved" ] || exit 1
trap '/bin/stty "$saved" || exit 1' EXIT
trap 'exit 1' HUP INT TERM
/bin/stty -echo && IFS= read -r code || exit 1
printf '%s' "$code"`;
    const r = spawnSync("/bin/bash", ["-c", script], { stdio: [fd, "pipe", fd], maxBuffer: 4096 });
    if (r.status !== 0) throw falloVolumen("volumen-sin-terminal", "No pude leer el código sin mostrarlo en tu terminal.");
    try { return r.stdout.toString(); } finally { r.stdout.fill(0); }
  } finally { writeSync(fd, "\n"); closeSync(fd); }
}

export function mostrarCodigo(texto) {
  const r = escribirEnPantalla(`\nTu código de recuperación (guárdalo donde no se pierda; no vuelve a mostrarse):\n\n    ${texto}\n`);
  if (!r.ok) throw falloVolumen("volumen-sin-terminal", "Esto se hace desde tu terminal: el código sólo se muestra y se teclea ahí.");
}

export const PREGUNTA_DEL_CODIGO = "Teclea el código para confirmar que lo guardaste: ";
