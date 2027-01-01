// «Lo que sale de esta Mac»: the readings the panel needs, taken from the switches the app already uses (launchd's agents,
// the advisor's log, the saved version offer, the two doors to the phones and the device list). It writes nothing and opens nothing.
// Both listener probes and the Serve query accept the same command runner; the synthetic panel never asks the real network.
// The readings are what the saved files and the local programs say: nothing here proves a byte reached the network.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { leerBitacora } from "../asesor/bitacora-disco.mjs";
import { join } from "node:path";
import { PUERTO_TABLERO, RUTAS_TABLERO, estadoDeServe, esReceptorDelTablero, estadoDeUnaPuerta } from "../tablero-siempre.mjs";
import { leerSesiones } from "../sesiones-disco.mjs";
import { aparatos, puertaDelHogar } from "./aparatos.mjs";
import { estadoDeLaEtiqueta } from "../agentes-disco.mjs";
import { FILAS_DE_HOGAR, instalacionDe, carpetaDeFila } from "../instalaciones-hogar.mjs";
import { novedades } from "./novedades.mjs";

const correr = promisify(execFile);

/** The advisor's log lines, `null` when the log cannot be read, and `null` when this window was not told where the log is (it never falls back to the code tree's). */
function bitacoraDe(ctx) {
  if (typeof ctx.bitacora !== "string") return null;
  try {
    const b = leerBitacora({ dir: ctx.bitacora });
    if (!b.existe) return [];
    return b.ok ? b.lineas : null;
  } catch { return null; }
}

/**
 * The saved offer as `{estado, leida_en}`. `leerOferta` answers `null` for a missing, damaged or stale file alike, so `null` here
 * means «no usable check», never «nothing happened»; what each state says about the network is decided by the registry's row.
 */
function ofertaDe(ctx) {
  if (typeof ctx.raiz !== "string") return null;
  const o = novedades.oferta({ raiz: ctx.raiz });
  return o ? { estado: o.estado, leida_en: o.leida_en } : null;
}

const SERVE_SIN_LEER = Object.freeze({ publicado: "?", local: null, funnel: "?" });

/** `tailscale serve status --json`, asked once, read for each door's port as `ops/tablero.sh` and `ops/hogar.sh` read it. */
async function servePorPuerto(deps) {
  try {
    const { stdout } = await (deps.correr ?? correr)("tailscale", ["serve", "status", "--json"], { timeout: 4000 });
    return { [PUERTO_TABLERO]: estadoDeServe(stdout, PUERTO_TABLERO), ...Object.fromEntries(FILAS_DE_HOGAR.map((f) => [f.puertoHogar, estadoDeServe(stdout, f.puertoHogar)])) };
  } catch { return { [PUERTO_TABLERO]: SERVE_SIN_LEER, ...Object.fromEntries(FILAS_DE_HOGAR.map((f) => [f.puertoHogar, SERVE_SIN_LEER])) }; }
}

/** Whether our board receiver listens on its port: `si`, `no`, `otro` (another program) or `?` (could not ask); never kills anything. */
async function escuchaElTablero(deps) {
  const ejecutar = deps.correr ?? correr;
  let pids;
  try {
    const { stdout } = await ejecutar("lsof", ["-nP", "-t", `-iTCP:${PUERTO_TABLERO}`, "-sTCP:LISTEN"], { timeout: 3000 });
    pids = stdout.split("\n").filter((x) => /^\d+$/.test(x));
  } catch (e) { return e.code === 1 && !e.stdout?.trim() && !e.stderr?.trim() ? "no" : "?"; }
  if (!pids.length) return "no";
  try {
    const comandos = await Promise.all(pids.map(async (p) => (await ejecutar("ps", ["-o", "command=", "-p", p], { timeout: 3000 })).stdout.trim()));
    return comandos.some(esReceptorDelTablero) ? "si" : "otro";
  } catch { return "?"; }
}

const ESCUCHA_DEL_HOGAR = { encendida: "si", apagada: "no", ocupada: "otro" };

/** The last use of each phone of the board door, from its own sessions file; `null` when it cannot be read. */
function usoDelTablero(ctx) {
  if (typeof ctx.raiz !== "string") return null;
  try { return leerSesiones(join(ctx.raiz, RUTAS_TABLERO.sesiones)).sesiones.map((x) => x.ultima_vez); } catch { return null; }
}

/**
 * One door's state by its row: the household open here reads its own door through the act «Aparatos» uses; the other rows are read
 * from the port alone (listener and Serve), because one household never opens another's folder.
 */
async function estadoDeLaPuerta(fila, propia, escuchaPropia, serve, deps) {
  let escucha = escuchaPropia;
  if (fila.fila !== propia.fila) {
    try {
      const carpeta = carpetaDeFila(fila.fila);
      escucha = ESCUCHA_DEL_HOGAR[(await puertaDelHogar(deps.correr, fila.puertoHogar, carpeta)).estado] ?? "?";
    } catch { escucha = "?"; }
  }
  return estadoDeUnaPuerta(escucha, serve[fila.puertoHogar]);
}

/**
 * The junta's state in each OTHER row's installation, read through that row's own label (launchd only): the panel's «nothing leaves by itself»
 * must not rest on this household's junta alone. `desconocido` when it cannot be read, so the guarantee is not given blind.
 */
async function juntasAjenas(ctx, propia, sinLista) {
  if (!ctx.agentes) return undefined;
  const otras = FILAS_DE_HOGAR.filter((f) => f.fila !== propia.fila);
  return Promise.all(otras.map(async (fila) => {
    if (sinLista) return "desconocido";
    try { return await estadoDeLaEtiqueta("junta", { ...ctx.agentes, instalacion: fila }); } catch { return "desconocido"; }
  }));
}

/** `agentes` is the list «Lo que corre solo» already read, so launchd is asked once per page. */
export async function leerFuentesDeSalidas(ctx, agentes) {
  const deps = ctx.aparatos ?? {};
  let escuchaHogar = "?", dispositivos = null, propia = FILAS_DE_HOGAR[0], sinLista = false;
  // A damaged list of installations leaves both doors «desconocida»: guessing row 1 would read another household's door as this one's.
  try { if (typeof ctx.raiz === "string") propia = instalacionDe(ctx.raiz); } catch { sinLista = true; }
  try {
    const v = await aparatos.puertaYDispositivos({ dir: aparatos.dirDelHogar(ctx), deps: aparatos.depsDeAparatos(ctx) });
    escuchaHogar = ESCUCHA_DEL_HOGAR[v.puerta?.estado] ?? "?";
    dispositivos = v.lista === "ok" ? v.dispositivos : null;
  } catch { /* the row says it could not be read */ }
  let serve = { [PUERTO_TABLERO]: SERVE_SIN_LEER, ...Object.fromEntries(FILAS_DE_HOGAR.map((f) => [f.puertoHogar, SERVE_SIN_LEER])) }, escuchaTablero = "?";
  try { [serve, escuchaTablero] = await Promise.all([servePorPuerto(deps), escuchaElTablero(deps)]); } catch { /* same */ }
  const ajenas = await juntasAjenas(ctx, propia, sinLista);
  return { agentes: agentes ?? null, ...(ajenas ? { juntasAjenas: ajenas } : {}), bitacora: bitacoraDe(ctx), oferta: ofertaDe(ctx),
    fila: sinLista ? null : propia.fila, puerta: sinLista ? "desconocida" : await estadoDeLaPuerta(FILAS_DE_HOGAR[0], propia, escuchaHogar, serve, deps), puerta2: sinLista ? "desconocida" : await estadoDeLaPuerta(FILAS_DE_HOGAR[1], propia, escuchaHogar, serve, deps), tablero: estadoDeUnaPuerta(escuchaTablero, serve[PUERTO_TABLERO]), tableroUso: sinLista ? null : usoDelTablero(ctx), dispositivos: sinLista ? null : dispositivos };
}
