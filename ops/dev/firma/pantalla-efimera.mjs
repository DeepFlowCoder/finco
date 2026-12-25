// pantalla-efimera — shows a secret on the maintainer's terminal and takes it back off: it is drawn in the terminal's alternate
// screen, which keeps no scrollback, and after the maintainer presses Enter the screen and the scrollback are cleared.
//
// Like scripts/lib/pantalla.mjs it writes to /dev/tty and never to stdout or stderr, and with no terminal it writes nothing.
// Sequences: 1049 switches to the alternate screen and back, 2J clears the screen and 3J the scrollback (a terminal that has no
// alternate screen still loses the secret to 3J).
import { closeSync, openSync, readSync, writeSync } from "node:fs";
import { DESTINO } from "../../../scripts/lib/pantalla.mjs";

export const ENTRAR = "\x1b[?1049h\x1b[2J\x1b[H";
export const SALIR = "\x1b[2J\x1b[H\x1b[?1049l\x1b[3J";

/** The real terminal: `escribir(texto)` and `esperarEnter()` over one descriptor of /dev/tty, or null without a terminal. */
export function abrirTerminal(abrir = () => openSync(DESTINO, "r+")) {
  let fd;
  try { fd = abrir(); } catch { return null; }
  return {
    escribir: (t) => writeSync(fd, t),
    esperarEnter() { const b = Buffer.alloc(1); while (readSync(fd, b, 0, 1, null) === 1 && b[0] !== 0x0a); },
    cerrar: () => closeSync(fd),
  };
}

/** @returns {{ok: boolean, motivo?: string}} `sin-terminal` when there is no terminal to show it on. */
export function mostrarYBorrar(secreto, aviso, terminal = abrirTerminal()) {
  if (!terminal) return { ok: false, motivo: "sin-terminal" };
  try {
    terminal.escribir(`${ENTRAR}${secreto}\n${aviso}\n`);
    try { terminal.esperarEnter(); } finally { terminal.escribir(SALIR); }
  } finally { terminal.cerrar?.(); }
  return { ok: true };
}
