// When the volume closes by itself: after 15 minutes without use, and when the Mac sleeps. This is the answer the person
// gave to «cierre» on the plan («A los 15 minutos sin usar finco y al dormir la Mac»); the sleep itself is caught by the
// chip helper (`vigilar-sueno`, which closes the volume BEFORE the Mac sleeps), and a gap in this loop's own ticks is the
// second net: a Mac that slept and woke has a clock that jumped, so the volume closes on waking if nothing closed it before.
import { realpathSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conCerrojo, estaMontado, rutasDelVolumen } from "./volumen-estado.mjs";
import { cerrarVolumen } from "./volumen-hogar.mjs";

export const INACTIVIDAD_MS = 15 * 60 * 1000;
export const VUELTA_MS = 15 * 1000;
/** A tick this much later than planned means the process was not running: the Mac slept. */
const SALTO_DE_SUENO_MS = 30 * 1000;

/** Why the volume should close now, or null. Pure. `ultimaVuelta` is null on the first tick. */
export function motivoDeCierre({ ahora, ultimoUso, ultimaVuelta, inactividadMs = INACTIVIDAD_MS, vueltaMs = VUELTA_MS }) {
  if (ultimaVuelta !== null && ahora - ultimaVuelta > vueltaMs + SALTO_DE_SUENO_MS) return "sueno";
  if (ahora - ultimoUso >= inactividadMs) return "inactividad";
  return null;
}

// A marker that cannot be read counts as «not used since forever»: the volume closes instead of staying open unwatched.
const ultimoUsoDe = (raiz) => { try { return statSync(rutasDelVolumen(raiz).uso).mtimeMs; } catch { return 0; } };

const vivo = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** Is the guardian whose pid is on file running, and is it ours (a reused pid is not)? */
function guardiaVivo(raiz) {
  let pid;
  try { pid = Number(readFileSync(rutasDelVolumen(raiz).guardia, "utf8")); } catch { return false; }
  if (!Number.isInteger(pid) || pid < 1 || !vivo(pid)) return false;
  const script = fileURLToPath(new URL("../volumen.mjs", import.meta.url));
  const cli = spawnSync("/bin/ps", ["-ww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }).stdout?.trim();
  const cwd = spawnSync("lsof", ["-a", "-d", "cwd", "-Fn", "-p", String(pid)], { encoding: "utf8" }).stdout?.split("\n").find(l => l.startsWith("n"))?.slice(1);
  return cwd === realpathSync(raiz) && cli === `${process.execPath} ${script} guardia`;
}

/** Starts the guardian if none runs. Detached: it outlives the window and ends by itself once the volume is closed. */
export function iniciarGuardia(raiz, options) {
  return conCerrojo(raiz, "guardia-arranque", () => launchGuardian(raiz, options));
}

function launchGuardian(raiz, { lanzar = (cmd, args, opciones) => spawn(cmd, args, opciones).unref(), esperar = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms), vivaAhora = guardiaVivo } = {}) {
  if (vivaAhora(raiz)) return { iniciada: false, vivo: true };
  lanzar(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "..", "volumen.mjs"), "guardia"], { cwd: raiz, detached: true, stdio: "ignore", env: { ...process.env, FC_HOGAR_RAIZ: raiz } });
  // The child publishes its pid only after the power observer acknowledges registration.
  for (let t = 0; t < 3000; t += 100) { esperar(100); if (vivaAhora(raiz)) return { iniciada: true, vivo: true }; }
  return { iniciada: true, vivo: false };
}

/**
 * The guardian's loop. Ends (returning why) once the volume is no longer mounted, whoever closed it. A close that is
 * refused because a program holds the volume is retried on the next tick, never forced.
 */
export async function vigilarVolumen({ raiz, ahora = Date.now, montado = estaMontado, cerrar = () => cerrarVolumen({ raiz }), esperar = (ms) => new Promise((r) => setTimeout(r, ms)), vueltaMs = VUELTA_MS, inactividadMs = INACTIVIDAD_MS, ready = true, closePending = () => false, log = console.log }) {
  if (ready) writeFileSync(rutasDelVolumen(raiz).guardia, `${process.pid}\n`, { mode: 0o600 });
  let ultimaVuelta = null;
  let pendiente = null;
  try {
    for (;;) {
      if (!montado(raiz)) return "cerrado";
      const t = ahora();
      // A close that was refused stays owed: the next tick tries it again whatever the clock says, because a Mac that
      // slept and woke has a fresh tick and a recent marker, and the volume would otherwise stay open for 15 minutes more.
      const motivo = (closePending() ? "sueno" : pendiente) ?? motivoDeCierre({ ahora: t, ultimoUso: ultimoUsoDe(raiz), ultimaVuelta, inactividadMs, vueltaMs });
      ultimaVuelta = t;
      if (motivo) {
        try { cerrar(); rmSync(rutasDelVolumen(raiz).sleepPending, { force: true }); log(`volumen: cerrado por ${motivo}`); pendiente = null; } catch (e) { pendiente = motivo; log(`volumen: no pude cerrar por ${motivo} [${e.codigo ?? "fallo"}]; el hogar sigue abierto y lo intento de nuevo`); }
      }
      await esperar(vueltaMs);
    }
  } finally { if (ready) rmSync(rutasDelVolumen(raiz).guardia, { force: true }); }
}
