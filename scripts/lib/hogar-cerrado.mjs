// hogar-cerrado — what runs on its own does when the household is closed (its volume is not mounted).
//
// A job that finds the household closed says «cerrado», writes nothing under the household and keeps no key. It leaves
// ONE marker with the job's name and the date it was due, so the next opening runs what was due. The marker sits in
// the installation's own `data/` (`esRetenido`), never under the mount point: a write there would land in clear and be
// hidden when the volume is mounted. It holds no figure, no household path and no name.
//
// The page the doors serve while closed is here too: it names the state and nothing else.
import { readFileSync, renameSync } from "node:fs";
import { join, resolve } from "node:path";
import { escribirArchivoPrivado } from "./permisos-hogar.mjs";
import { hogarCerrado } from "./hogar-unidad.mjs";
export { rutaHogar } from "./hogar-unidad.mjs";
import { hoyLocal } from "./fecha-local.mjs";
import { conCerrojo } from "./volumen-estado.mjs";
import { instalacionDe } from "./instalaciones-hogar.mjs";
import { hardenServer, NO_FRAMING_DIRECTIVE } from "./server-hardening.mjs";

/** The jobs that run without the captain and may be due while the household is closed. */
export const REPLAY_DEFERRED = 75;
export const TRABAJOS = Object.freeze(["avisos", "cfo", "cfo-junta"]);
const ARCHIVO_PENDIENTES = "trabajos-pendientes.json";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const rutaPendientes = (raiz) => join(resolve(raiz), "data", ARCHIVO_PENDIENTES);

/** Every marker, oldest first. A file that cannot be read or does not have the shape is no marker at all. */
function leerPendientes(raiz) {
  let lista;
  try { lista = JSON.parse(readFileSync(rutaPendientes(raiz), "utf8")); } catch { return []; }
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((p) => p && TRABAJOS.includes(p.trabajo) && FECHA.test(p.debido ?? ""))
    .map(({ trabajo, debido }) => ({ trabajo, debido }))
    .sort((a, b) => a.debido.localeCompare(b.debido) || a.trabajo.localeCompare(b.trabajo));
}

function guardar(raiz, lista) {
  const destino = rutaPendientes(raiz);
  const tmp = `${destino}.tmp-${process.pid}`;
  escribirArchivoPrivado(tmp, JSON.stringify(lista) + "\n");
  renameSync(tmp, destino); // one rename: a reader sees the old list or the new one, never half
}

/** Leaves the marker for `trabajo` due on `debido`; the same pair twice is one marker. Only those two fields are kept. */
function anotarPendiente(raiz, trabajo, debido) {
  if (!TRABAJOS.includes(trabajo) || !FECHA.test(debido)) throw new Error("pendiente-invalido");
  // Read, change, write under one lock: two jobs closed at once would otherwise each write a list without the other's marker.
  return conCerrojo(raiz, "pendientes", () => {
    const lista = leerPendientes(raiz);
    if (lista.some((p) => p.trabajo === trabajo && p.debido === debido)) return false;
    guardar(raiz, [...lista, { trabajo, debido }]);
    return true;
  });
}

/** The markers waiting for the household to open, oldest first (what `repetirPendientes` replays). */
export const pendientesDe = leerPendientes;

/** Removes the given `{trabajo, debido}` markers once their job ran; a marker left meanwhile by someone else stays. */
export function retirarPendientes(raiz, pares) {
  const sobran = new Set(pares.map((p) => `${p.trabajo}\u0000${p.debido}`));
  conCerrojo(raiz, "pendientes", () => guardar(raiz, leerPendientes(raiz).filter((p) => !sobran.has(`${p.trabajo}\u0000${p.debido}`))));
}

/**
 * The first line of every autonomous job: if the household is closed, say so, leave the marker and end with success
 * (a closed household is an expected state, so the scheduler has nothing to retry). Returns false when it is open and
 * the job goes on. `salir` and `log` are injectable so a test needs no process of its own.
 */
export function salirSiCerrado(trabajo, { raiz, hoy = hoyLocal(), salir = (c) => process.exit(c), log = console.log } = {}) {
  if (!hogarCerrado(raiz)) return false;
  let marca = "con marca para la próxima apertura";
  try { anotarPendiente(raiz, trabajo, hoy); } catch { marca = "sin poder dejar la marca"; }
  log(`${trabajo}: cerrado — el hogar está cerrado; no hice nada, ${marca}.`);
  salir(process.env.FC_REPLAY === "1" ? REPLAY_DEFERRED : 0);
  return true;
}

/** The page a door serves while the household is closed: no household data, no script, no link, no style. */
function paginaCerrado(pantalla = "finco") {
  const t = String(pantalla).replace(/[^\p{L}\p{N} ]/gu, "");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<title>${t}: hogar cerrado</title></head><body>`
    + `<h1>${t}: tu hogar está cerrado</h1>`
    + `<p>Ábrelo desde la ventana de finco en tu Mac. Mientras esté cerrado no se lee ni se guarda nada, `
    + `y los avisos y las juntas que toquen en ese rato se hacen cuando lo abras.</p></body></html>`;
}

const CABECERAS_CERRADO = Object.freeze({
  "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "retry-after": "10", "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff", "content-security-policy": `default-src 'none'; ${NO_FRAMING_DIRECTIVE}`,
});

/**
 * A door that starts while the household is closed: it listens, answers every request with the «cerrado» page (503,
 * no household data, nothing read from the request) and ends with 1 once the household opens, so the supervisor that
 * relaunched it before (launchd, every 10 s) now relaunches it into the real door. SIGTERM/SIGINT end it with 0.
 * Resolves with the exit code; `abierto` and `cadaMs` are injectable for tests.
 */
function servirCerrado({ crearServidor, puerto, raiz, pantalla = "finco", cadaMs = 5000, abierto = () => !hogarCerrado(raiz), log = console.log }) {
  return new Promise((terminar) => {
    const servidor = crearServidor((req, res) => {
      res.writeHead(503, CABECERAS_CERRADO);
      res.end(req.method === "HEAD" ? undefined : paginaCerrado(pantalla));
      log("hogar: 503 [cerrado]");
    });
    hardenServer(servidor);
    let reloj;
    const fin = (codigo) => { clearInterval(reloj); servidor.close(() => terminar(codigo)); servidor.closeAllConnections(); };
    reloj = setInterval(() => { if (abierto()) fin(1); }, cadaMs);
    servidor.on("error", () => { clearInterval(reloj); terminar(1); });
    for (const s of ["SIGTERM", "SIGINT"]) process.once(s, () => fin(0));
    servidor.listen(puerto, "127.0.0.1", () => log("hogar: cerrado; sólo contesto la página de «cerrado»"));
  });
}

/**
 * Entry guard for the three listening surfaces (`--hogar`, `--tablero`, `--app`): when the household is closed it
 * serves the «cerrado» page and then exits with the code of `servirCerrado`; otherwise it returns and startup goes on.
 */
export async function servirSiCerrado(args, { crearServidor, raizPorDefecto, puertoTablero, puertoApp, salir = (c) => process.exit(c), ...inyectable }) {
  if (args.hogar !== true && args.tablero !== true && args.app !== true) return;
  const raiz = resolve(args.raiz ?? raizPorDefecto);
  if (!hogarCerrado(raiz)) return;
  const instalacion = instalacionDe(raiz);
  const modo = args.hogar === true ? { puerto: instalacion.puertoHogar, pantalla: "finco" }
    : args.tablero === true ? { puerto: Number(args.puerto ?? puertoTablero), pantalla: "finco" }
      : { puerto: Number(args.puerto ?? instalacion.puertoApp), pantalla: "Tu registro" };
  salir(await servirCerrado({ crearServidor, raiz, ...modo, ...inyectable }));
}

/**
 * Answers 503 «cerrado» when the household is closed and returns true. It never records use: only a request that passed
 * its door's own judge is a sign of life (`reiniciarReloj`, the phone door's authorized responses), so a rejected or
 * foreign request cannot keep the volume open.
 */
export function responderSiCerrado(raiz, res, ruta, cabeceras, log = console.log) {
  if (!hogarCerrado(raiz)) return false;
  log("hogar: 503 [cerrado]");
  res.writeHead(503, { ...cabeceras, ...CABECERAS_CERRADO });
  res.end(paginaCerrado(ruta === "/registro" ? "Tu registro" : "finco"));
  return true;
}
