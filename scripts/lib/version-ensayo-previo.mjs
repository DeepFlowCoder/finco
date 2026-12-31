// Two checks that a finco.app must pass BEFORE the household counts it as installed (STRATEGY.md «Local, and only
// approved versions»):
//   - `ensayarVersionNueva`: before the package is swapped, the NEW version migrates a COPY of the ledger and starts its
//     own server on that copy. Whatever fails, the live household and the installed app are untouched.
//   - `abrirHogarConPaquete`: after the swap, the new version starts on the REAL household and shows «Tu registro»;
//     only then does the engine write the installed record.
// Both run the package's own programs (`servidor`, `apagar`), the way the window launches them. Only 127.0.0.1 is
// touched, and the HTTP client comes from the caller so this file carries no network code.
import { execFile, spawn } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearCarpetaPrivada } from "./permisos-hogar.mjs";
import { entornoDeEnsayo } from "./entorno-de-ensayo.mjs";
import { falloVersion } from "./version-restaurar.mjs";
import { ARCHIVOS_RESTAURABLES } from "./archivos-restaurables.mjs";

const LIBRO = ARCHIVOS_RESTAURABLES[0];
const RE_ENLACE = /http:\/\/127\.0\.0\.1:\d+\/entrar\?[^\s"']*t=[A-Za-z0-9_-]+/;
const ESPERA_ENLACE_MS = 120_000;
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
// «¿Quién eres?» (app-local/quien-mac.mjs): where the Mac asks it, every page without a chosen person is a 303 to
// /quien, so the check answers as the captain with that page's own form. The route and fields are written out because
// this engine is the INSTALLED version while the server it asks is the NEW one: they are a contract between versions.
const RUTA_QUIEN = "/quien";
const ELEGIR_CAPITAN = { persona: "titular", ruta: "/registro" };

// Applies the new package's own migrations with the new package's own `migrate`, as its first write would.
// It runs with the package's code folder as its working directory, so the import stays a literal path.
const GUION_MIGRAR = `const libro = process.argv[1];
const { openLedger, migrate } = await import("./scripts/lib/ledger.mjs");
const db = openLedger(libro);
try { migrate(db, "./db/migrations"); } finally { db.close(); }`;

const correr = (bin, args, opciones) => new Promise((ok, no) => {
  execFile(bin, args, { ...opciones, timeout: 5 * 60 * 1000, maxBuffer: 1024 * 1024 }, (e) => (e ? no(e) : ok()));
});

/** The environment the package's programs get: the caller's, without the test runner's marker. */
function entornoDe(extra) {
  const { NODE_TEST_CONTEXT: _marca, ...resto } = process.env;
  return { ...resto, ...extra };
}

// The rehearsal draws its port below 32768, outside the ports Linux (32768-60999) and macOS (49152-65535) give outgoing
// connections by default. On Linux, a port that is the local end of one, open or in TIME_WAIT, makes the server's listen
// fail with EADDRINUSE, and the listener-only lsof check below does not see it: a healthy version would be refused.
const PUERTOS_DE_ENSAYO = { desde: 20000, hasta: 32768 };

async function puertoLibre() {
  for (let i = 0; i < 40; i++) {
    const p = PUERTOS_DE_ENSAYO.desde + Math.floor(Math.random() * (PUERTOS_DE_ENSAYO.hasta - PUERTOS_DE_ENSAYO.desde));
    const ocupado = await new Promise((ok) => execFile("lsof", ["-nP", `-iTCP:${p}`, "-sTCP:LISTEN", "-t"], (e, salida) => ok(!e && String(salida).trim() !== "")));
    if (!ocupado) return p;
  }
  throw falloVersion("version-ensayo-arranque");
}

/**
 * Starts the package's server on `carpeta` and asks it for «Tu registro» with the entry link it printed.
 * Stops the server in the end, whatever happened. Throws `falloVersion(codigoDeFallo)`; never shows the link.
 */
async function encenderYMirar({ app, carpeta, puerto, fetchFn, codigoDeFallo, tmp, ensayo = false }) {
  const res = join(app, "Contents/Resources/programas");
  const extra = { FINCO_CARPETA: carpeta, FC_LOG: join(tmp, "finco.log"), TMPDIR: tmp };
  if (puerto) extra.PUERTO_APP = String(puerto);
  // The rehearsal copy is a folder the Mac's list does not know: once row 1 belongs to the real household the copy would be refused its
  // row. It gets a list of its own (absent: row 1's names on the rehearsal port); the real household keeps the Mac's list.
  // It also reads no plist and asks launchd nothing: with no entry it reads as row 1 and would look at the real first household's services.
  if (ensayo) {
    const { consultasDeTailscale, ...aislado } = entornoDeEnsayo(tmp);
    Object.assign(extra, aislado, { FC_LISTA_INSTALACIONES: join(tmp, "lista-de-ensayo", "instalaciones.json") });
  }
  const env = entornoDe(extra);
  const salida = join(tmp, "servidor.out");
  const fd = openSync(salida, "w");
  let hijo, salio = null;
  try {
    hijo = spawn(join(res, "servidor"), [], { env, stdio: ["ignore", fd, fd] });
    hijo.on("error", () => { salio = -1; });
    hijo.on("exit", (c) => { salio = c ?? -1; });
  } finally { closeSync(fd); }
  try {
    const leer = () => RE_ENLACE.exec(readFileSync(salida, "utf8"))?.[0] ?? null;
    let enlace = leer();
    for (let t = 0; !enlace && t < ESPERA_ENLACE_MS; t += 250) {
      // A program that already exited prints nothing more: one last read, then it is a failure.
      if (salio !== null) { enlace = leer(); break; }
      await dormir(250);
      enlace = leer();
    }
    if (!enlace) throw falloVersion(codigoDeFallo);
    try {
      const entrada = await fetchFn(enlace, { redirect: "manual", signal: AbortSignal.timeout(30000) });
      const cookie = (entrada.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
      if (!cookie) throw new Error("sin-cookie");
      const origen = new URL(enlace).origin;
      const pedir = (ruta, { headers = {}, ...init } = {}) => fetchFn(`${origen}${ruta}`, { ...init, headers: { cookie, ...headers }, redirect: "manual", signal: AbortSignal.timeout(30000) });
      let registro = await pedir("/registro");
      if (registro.status === 303 && new URL(registro.headers.get("location") ?? "", origen).pathname === RUTA_QUIEN) {
        const eleccion = await pedir(RUTA_QUIEN, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(ELEGIR_CAPITAN).toString() });
        if (eleccion.status !== 303) throw new Error("quien-no-elige");
        registro = await pedir("/registro");
      }
      if (registro.status !== 200) throw new Error("registro-no-abre");
      // Only the installed package is called finco.app, as `ofertas` demands; the staged one in a rehearsal is not.
      // The window offers going back through this program: a version whose copy of it does not run has no way back.
      if (!puerto) await correr(join(res, "ofertas"), [], { env });
    } catch { throw falloVersion(codigoDeFallo); }
  } finally {
    // `apagar` closes only a listener that is finco's own; the hard kill covers a server that never got that far.
    try { await correr(join(res, "apagar"), [], { env }); } catch { /* nothing was listening */ }
    if (hijo && salio === null) { try { hijo.kill("SIGTERM"); } catch { /* already gone */ } }
  }
}

/**
 * Rehearses the new `app` on a private copy of the ledger at `libro`: migrate it with the new code, start the new
 * server on it and open «Tu registro». The copy never leaves a private temporary folder and is always removed.
 * `trabajo` is the folder the copy of the ledger and the server's TMPDIR live in: the volume when it is active, the system's temporary folder otherwise.
 * `puerto` fixes the port the rehearsal server listens on (by default a free one drawn from `PUERTOS_DE_ENSAYO`).
 * @throws falloVersion("version-ensayo-migracion") when the migration fails, `version-ensayo-arranque` when it does not start.
 */
export async function ensayarVersionNueva({ app, libro, fetchFn, puerto = null, trabajo = tmpdir() }) {
  const tmp = mkdtempSync(join(trabajo, "finco-ensayo-previo-"));
  chmodSync(tmp, 0o700);
  try {
    const carpeta = join(tmp, "hogar");
    const copia = join(carpeta, "data", LIBRO);
    crearCarpetaPrivada(join(copia, ".."));
    // The app is closed and its lock is ours: a plain copy of the ledger, with its journal if a cut left one, is consistent.
    for (const sufijo of ["", "-wal", "-shm"]) {
      if (existsSync(libro + sufijo)) { copyFileSync(libro + sufijo, copia + sufijo); chmodSync(copia + sufijo, 0o600); }
    }
    // The package's ledger confinement admits its own tree and TMPDIR: the copy lives in `trabajo`, so the migration needs it as TMPDIR, like the server.
    const nodo = join(app, "Contents/Resources/bin/node");
    try { await correr(nodo, ["--input-type=module", "-e", GUION_MIGRAR, copia], { env: entornoDe({ TMPDIR: tmp }), cwd: join(app, "Contents/Resources/codigo") }); }
    catch { throw falloVersion("version-ensayo-migracion"); }
    await encenderYMirar({ app, carpeta, puerto: puerto ?? await puertoLibre(), fetchFn, codigoDeFallo: "version-ensayo-arranque", tmp, ensayo: true });
  } finally { rmSync(tmp, { recursive: true, force: true }); }
}

/**
 * Starts the new `app` on the real household `carpeta` and opens «Tu registro»: the proof that it opened the ledger.
 * @throws falloVersion("version-no-abrio-hogar")
 */
export async function abrirHogarConPaquete({ app, carpeta, fetchFn, trabajo = tmpdir() }) {
  const tmp = mkdtempSync(join(trabajo, "finco-abrir-"));
  chmodSync(tmp, 0o700);
  try { await encenderYMirar({ app, carpeta, puerto: null, fetchFn, codigoDeFallo: "version-no-abrio-hogar", tmp }); }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}
