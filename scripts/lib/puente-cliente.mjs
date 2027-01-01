// puente-cliente — how this household asks the other installation of the same Mac, the shared book of the
// administrator's parents, through that installation's own command (scripts/puente.mjs, FC-Entry 153). This side never
// opens the other folder's files: it finds the folder in the Mac's list of installations and runs the other code there.
// A household «Crear otro hogar» is still making (`hogares-mac.mjs`) is no other installation yet: the bridge waits for the
// whole household, not for its program, which its folder may already hold while its volume and kind are still being made.
//
// The child gets a clean environment of four variables. Anything else of this process (FC_HOGAR_RAIZ, FC_RAIZ, a test's
// NODE_TEST_CONTEXT, a token) would point the other code at this household or leak into it.
// The answer is one line of JSON on a pipe, judged by the closed contract (puente-contrato.mjs) before anyone reads it.
// The child runs without blocking: the app's door keeps serving the household's phones while the other side answers.

import { execFile } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { FILAS_DE_HOGAR, carpetaDeFila, instalacionDe, rutaDeLaLista } from "./instalaciones-hogar.mjs";
import { estaPorCrear } from "./hogares-mac.mjs";
import { leerPersonas } from "./hogar-disco.mjs";
import { ID_ADMINISTRADOR } from "./personas-hogar.mjs";
import { ESPERA_MS, MAX_RESPUESTA_BYTES, VERSION_PUENTE, entradaInvalida, respuestaLeida } from "./puente-contrato.mjs";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The only variables the other installation's command receives. */
const ENTORNO_DEL_PUENTE = Object.freeze(["PATH", "HOME", "LANG", "TZ"]);

const entornoDelPuente = (env = process.env) =>
  Object.fromEntries(ENTORNO_DEL_PUENTE.filter((k) => typeof env[k] === "string").map((k) => [k, env[k]]));

const negativa = (motivo) => ({ ok: false, motivo });

/**
 * The other installation's folder: the row of the Mac's list that is not this one's and is no longer being made. `null` when
 * the list names none (or cannot be read: a damaged list is never guessed past).
 */
function otraInstalacion({ raiz = RAIZ, ruta = rutaDeLaLista() } = {}) {
  if (!ruta) return null;
  try {
    const propia = instalacionDe(raiz, { ruta }).fila;
    for (const { fila } of FILAS_DE_HOGAR) {
      if (fila === propia) continue;
      const carpeta = carpetaDeFila(fila, { ruta });
      if (carpeta && !estaPorCrear(carpeta)) return carpeta;
    }
    return null;
  } catch { return null; }
}

/**
 * Runs the other side's command and answers `{error, stdout}`: `error` only when there is no answer to read (it could not
 * start, it ran out of time or wrote past the cap). A refusal exits non-zero and still carries its line on stdout.
 */
function correrHijo(archivo, args, { input, ...opciones }) {
  return new Promise((resolver) => {
    const hijo = execFile(archivo, args, opciones, (e, stdout) => resolver({ error: e && (typeof e.code !== "number" || e.killed || e.signal) ? e : null, stdout }));
    // A child that exits before reading its input closes the pipe; that write error is not this process's crash.
    hijo.stdin.on("error", () => {});
    hijo.stdin.end(input);
  });
}

/**
 * Asks the other installation one act (`estado`, `gasto` or `pago`) with the closed fields of `campos`. Resolves to the
 * answer the contract accepts, or `{ok:false, motivo}`: «sin-otro-hogar» with no other installation, «sin-respuesta»
 * when it did not answer in time or answered nothing, or the other side's own closed reason.
 * `ejecutar(archivo, args, opciones, correr)` runs it; it receives the runner it stands in for, so a test can record
 * what was asked and still run the other side's real command.
 */
export async function preguntarAlOtroHogar(acto, campos, { cuenta, raiz = RAIZ, ruta = rutaDeLaLista(), env = process.env, ejecutar = correrHijo } = {}) {
  const otra = otraInstalacion({ raiz, ruta });
  if (!otra) return negativa("sin-otro-hogar");
  const entrada = { version: VERSION_PUENTE, cuenta, ...campos };
  const mal = entradaInvalida(acto, entrada);
  if (mal) return negativa(mal);
  const r = await ejecutar(process.execPath, [join(otra, "scripts", "puente.mjs"), acto], {
    cwd: otra, env: entornoDelPuente(env), input: JSON.stringify(entrada), encoding: "utf8",
    timeout: ESPERA_MS, killSignal: "SIGKILL", maxBuffer: MAX_RESPUESTA_BYTES,
  }, correrHijo);
  if (r.error) return negativa("sin-respuesta");
  const linea = String(r.stdout ?? "").trim();
  if (!linea || linea.includes("\n")) return negativa("sin-respuesta");
  let respuesta;
  try { respuesta = JSON.parse(linea); } catch { return negativa("sin-respuesta"); }
  return respuestaLeida(acto, respuesta);
}

/** The other side's answers that mean «there is no bridge on this Mac»: nothing about it is shown. */
const SIN_PUENTE = new Set(["sin-otro-hogar", "hogar-sin-libro"]);

/**
 * The administrator's account in this household's list (`hogarDir` holds personas.json), or null when it has none.
 */
function cuentaDelAdministrador(hogarDir) {
  try { return leerPersonas(hogarDir).find((p) => p.persona === ID_ADMINISTRADOR)?.login ?? null; } catch { return null; }
}

/**
 * The administrator's account when this Mac holds a bridge to ask: an administrator with an account here and another
 * installation in the Mac's list. Null otherwise, decided without starting anything.
 */
export function cuentaDelPuente({ hogarDir, raiz = RAIZ, ruta = rutaDeLaLista() } = {}) {
  const cuenta = hogarDir ? cuentaDelAdministrador(hogarDir) : null;
  return cuenta && otraInstalacion({ raiz, ruta }) ? cuenta : null;
}

/**
 * The shared book's «estado» for this household's administrator, read now and kept nowhere: `{ok:true, vista}`, or
 * `{ok:false, motivo}` when the bridge exists and could not be read (the parents' household closed, no answer), or null
 * when this Mac holds no bridge (no other installation, it is not a shared book, or this household has no administrator).
 * `para` is the one account a page serves, when it serves one (the phone's board door): the book is read only when that
 * account is the administrator's, so a page for anyone else never runs the other installation.
 */
export async function leerVistaDelPuente({ hogarDir, para, ...opciones } = {}) {
  // The account first, so a page for anyone else looks at no other folder. The question itself finds the other installation,
  // once, and answers «sin-otro-hogar» before anything runs when there is none.
  const cuenta = hogarDir ? cuentaDelAdministrador(hogarDir) : null;
  if (!cuenta || (para !== undefined && para !== cuenta)) return null;
  const r = await preguntarAlOtroHogar("estado", {}, { ...opciones, cuenta });
  if (r.ok) return { ok: true, vista: r, cuenta };
  return SIN_PUENTE.has(r.motivo) ? null : { ok: false, motivo: r.motivo, cuenta };
}
