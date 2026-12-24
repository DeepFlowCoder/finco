// @ts-check
// sesiones-disco — el DISCO del juez de sesión (SPEC-tablero§14-J-3) y su armado ÚNICO. IMPURO.
//
// Dos archivos, los dos 0600 dentro de un directorio 0700, en `data/tablero/` (gitignored):
//   · `sesiones.json` — las sesiones del teléfono: SÓLO el hash del token, atado al nodo;
//   · `enrolar`       — la ventana de enrolamiento: SÓLO el hash del código, su vencimiento y los fallos.
// Las rutas entran EXPLÍCITAS (las fija el modo del receptor en el PR 2): este archivo no conoce
// `data/`, así que la prueba trabaja en un temporal sin poder tocar el del capitán.
//
// ═══ CÓMO SE ESCRIBE ════════════════════════════════════════════════════════════════════
//
// Un temporal del MISMO directorio, abierto con `O_CREAT|O_EXCL|O_NOFOLLOW` y modo 0600, y después
// `renameSync` encima: un lector ve el archivo viejo o el nuevo, jamás uno a medias, y `rename`
// reemplaza el NOMBRE (si alguien dejó un enlace ahí, se reemplaza el enlace, no se escribe a
// donde apunta). La lectura abre con `O_NOFOLLOW` (un enlace ⇒ se niega) y exige que el archivo
// sea un archivo regular sin permisos para el grupo ni para otros: un archivo de sesiones que
// cualquiera puede leer ya no es el de esta puerta.
//
// ═══ SIN ESTADO EN RAM ══════════════════════════════════════════════════════════════════
//
// Cada petición RELEE el archivo (la regla de «Los Huecos»): revocar desde la Mac surte efecto en
// la petición siguiente y reiniciar no pierde nada. Como la Mac (`ops/tablero.sh revocar`, PR 2)
// y el receptor escriben el mismo archivo desde dos procesos, toda escritura es
// LEER → DECIDIR → COMPROBAR LA HUELLA → ESCRIBIR (`actualizarSesiones`): si el archivo cambió
// en el medio, se vuelve a decidir sobre lo nuevo. Una `ultima_vez` jamás pisa una revocación.
// HUECO DECLARADO: entre comprobar la huella y el `rename` quedan microsegundos sin cerrojo.
//
// Un archivo de sesiones ILEGIBLE (JSON roto, fuera de contrato, permisos abiertos, un enlace)
// LANZA: no se usa ni se sobrescribe (reescribirlo borraría sus revocaciones). El receptor lo
// convierte en 500 sin un dato. Una VENTANA ilegible, en cambio, es «no hay ventana»: se puede
// volver a abrir desde la Mac y no guarda nada que perder.

import {
  closeSync, constants, fstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeSync, existsSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import {
  COOKIE_TELEFONO, VIDA_ABSOLUTA_DIAS, archivoDeSesiones, enrolar, juzgarSesion, leerCookie, reemplazarPorToken,
  revocarPorToken, validarArchivoSesiones, ventanaVigente,
} from "./sesiones-telefono.mjs";

export class ErrorDeSesiones extends Error {
  constructor(motivo) { super(`sesiones-disco: ${motivo}`); this.name = "ErrorDeSesiones"; this.motivo = motivo; }
}

const sha = (b) => createHash("sha256").update(b).digest("hex");

/** Lee los bytes de `ruta` sin seguir enlaces y exigiendo 0600 (o más cerrado). `null` si no existe. */
export function leerBytesPrivados(ruta) {
  let fd;
  try {
    fd = openSync(ruta, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch (e) {
    if (e?.code === "ENOENT") return null;
    if (e?.code === "ELOOP") throw new ErrorDeSesiones("es-un-enlace");
    throw e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new ErrorDeSesiones("no-es-un-archivo");
    if ((st.mode & 0o077) !== 0) throw new ErrorDeSesiones("permisos-abiertos");
    return readFileSync(fd);
  } finally {
    closeSync(fd);
  }
}

/** Escribe `texto` en `ruta`: directorio 0700, temporal 0600 exclusivo y sin seguir enlaces, rename. */
export function escribirPrivado(ruta, texto) {
  const dir = dirname(ruta);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${ruta}.tmp-${process.pid}`;
  try { unlinkSync(tmp); } catch { /* no había uno colgado */ }
  const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
  try { writeSync(fd, texto); } finally { closeSync(fd); }
  renameSync(tmp, ruta);
}

const textoDe = (valor) => `${JSON.stringify(valor, null, 2)}\n`;

// ── Las sesiones ─────────────────────────────────────────────────────────────────────────

/**
 * Lee `sesiones.json`. Ausente ⇒ ninguna sesión (`sha: null`). Ilegible ⇒ LANZA `ErrorDeSesiones`.
 * @returns {{sesiones:object[], sha:string|null}}
 */
export function leerSesiones(ruta) {
  const bytes = leerBytesPrivados(ruta);
  if (bytes === null) return { sesiones: [], sha: null };
  let valor;
  try { valor = JSON.parse(bytes.toString("utf8")); } catch { throw new ErrorDeSesiones("json-ilegible"); }
  const v = validarArchivoSesiones(valor);
  // tsc runs without strictNullChecks, so it does not narrow the union by `ok`.
  if (!v.ok) throw new ErrorDeSesiones(/** @type {{ ok: false, motivo: string }} */ (v).motivo);
  return { sesiones: v.sesiones, sha: sha(bytes) };
}

/** Escribe la lista entera (sin comprobar huella: para eso, `actualizarSesiones`). */
export function escribirSesiones(ruta, sesiones) {
  const v = validarArchivoSesiones(archivoDeSesiones(sesiones));
  if (!v.ok) throw new ErrorDeSesiones(`se-negó-a-escribir: ${/** @type {{ ok: false, motivo: string }} */ (v).motivo}`);
  escribirPrivado(ruta, textoDe(archivoDeSesiones(sesiones)));
}

/** La huella de lo que hay en disco ahora (`null` si no existe). Sin juzgar el contenido. */
function huellaActual(ruta) {
  const bytes = leerBytesPrivados(ruta);
  return bytes === null ? null : sha(bytes);
}

const INTENTOS = 3;
/**
 * LEER → DECIDIR → COMPROBAR LA HUELLA → ESCRIBIR. `decidir(sesiones)` es PURA y devuelve
 * `{sesiones, cambio, ...}`; si el archivo cambió mientras se decidía, se decide otra vez sobre
 * lo nuevo. Devuelve lo que `decidir` devolvió la vez que se escribió (o la última, sin cambio).
 */
export function actualizarSesiones(ruta, decidir) {
  for (let k = 0; k < INTENTOS; k++) {
    const leido = leerSesiones(ruta);
    const r = decidir(leido.sesiones);
    if (!r.cambio) return r;
    if (huellaActual(ruta) !== leido.sha) continue;
    escribirSesiones(ruta, r.sesiones);
    return r;
  }
  throw new ErrorDeSesiones("el-archivo-cambia-sin-parar");
}

// ── La ventana ───────────────────────────────────────────────────────────────────────────

/** La ventana de disco, o `null` (ausente o ilegible: no hay ventana). Un ENLACE sí lanza. */
export function leerVentana(ruta) {
  let bytes;
  try { bytes = leerBytesPrivados(ruta); } catch (e) {
    if (e instanceof ErrorDeSesiones && e.motivo === "es-un-enlace") throw e;
    return null;
  }
  if (bytes === null) return null;
  try { return JSON.parse(bytes.toString("utf8")); } catch { return null; }
}

export function escribirVentana(ruta, ventana) {
  escribirPrivado(ruta, textoDe(ventana));
}

/** Borra la ventana (cerrada o consumida). Ausente ya está borrada. */
export function borrarVentana(ruta) {
  try { unlinkSync(ruta); } catch (e) { if (e?.code !== "ENOENT") throw e; }
}

// ── El armado ÚNICO: el juez de la puerta permanente, para `manejarPagos` (`ctx.juez`) ──────

const MAX_AGE = VIDA_ABSOLUTA_DIAS * 86_400;
/** La cookie de la puerta permanente: `HttpOnly; SameSite=Strict; Path=/` y vida = la absoluta (§14-J-2 guard 6). */
export function cookieDeTelefono(token, esquema = "http") {
  return `${COOKIE_TELEFONO}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${MAX_AGE}${esquema === "https" ? "; Secure" : ""}`;
}
const ipDe = (cabeceras) => cabeceras?.["x-forwarded-for"] ?? null;

/**
 * EL JUEZ DE LA PUERTA PERMANENTE. Implementa la MISMA interfaz que el de la puerta por minutos
 * (`juezDePuerta`, `pagos-app.mjs`): `sesion` · `teclear` · `salir` · `hayVentana`.
 *
 * @param {object} [p]
 * @param {string} [p.rutaSesiones]   `data/tablero/sesiones.json` en el receptor
 * @param {string} [p.rutaVentana]    `data/tablero/enrolar` en el receptor
 * @param {(ip:string) => ({id:string, nombre?:string}|null)} [p.quienEs]  `tailscale whois --json` (PR 2), inyectable
 * @param {() => Date} [p.reloj]
 */
export function crearJuezPermanente({ rutaSesiones, rutaVentana, quienEs, reloj = () => new Date() } = {}) {
  if (!rutaSesiones || !rutaVentana) throw new TypeError("crearJuezPermanente: faltan las rutas");
  return {
    tipo: "permanente",
    apagable: false,   // `/apagar` se retira en la puerta permanente (§14-J-2 guard 5)

    /** @param {{ cabeceras?: Record<string, any> }} [peticion] */
    sesion({ cabeceras = {} } = {}) {
      const token = leerCookie(cabeceras.cookie, COOKIE_TELEFONO);
      // Sin cookie no hay nada que juzgar ni que escribir (y ni se lee el archivo).
      if (token === null || token === "") return { ok: false, motivo: "sin-sesion" };
      const ahora = reloj();
      const r = actualizarSesiones(rutaSesiones, (sesiones) =>
        juzgarSesion({ sesiones, token, ip: ipDe(cabeceras), quienEs, ahora }));
      return r.ok ? { ok: true, motivo: null } : { ok: false, motivo: r.motivo };
    },

    hayVentana() {
      return ventanaVigente(leerVentana(rutaVentana), reloj());
    },

    /** @param {{ cabeceras?: Record<string, any>, cuerpo?: { codigo?: string } | null, esquema?: string }} [peticion] */
    teclear({ cabeceras = {}, cuerpo = null, esquema = "http" } = {}) {
      const ahora = reloj();
      const ventana = leerVentana(rutaVentana);
      const { sesiones } = leerSesiones(rutaSesiones);
      const r = enrolar({ ventana, tecleado: cuerpo?.codigo, ip: ipDe(cabeceras), quienEs, sesiones, ahora });
      if (r.ok) {
        // La cookie que este navegador traía deja de existir en él: su sesión se revoca en el MISMO
        // acto que nace la nueva. Una cookie que abre no llega acá (`/codigo` con sesión es un 303);
        // llega la que esta petición no pudo usar, p. ej. la del mismo aparato desde su otra IP.
        const traia = leerCookie(cabeceras.cookie, COOKIE_TELEFONO);
        // La ventana se CONSUME ANTES de escribir la sesión: si algo cae en el medio, lo peor es
        // un enrolamiento perdido (se re-enrola), jamás un código que siga abriendo.
        borrarVentana(rutaVentana);
        actualizarSesiones(rutaSesiones, (actuales) => ({ sesiones: [...reemplazarPorToken({ sesiones: actuales,
          token: traia, nodo_id: /** @type {{ nodo_id: string }} */ (r.sesion).nodo_id, ahora }).sesiones, r.sesion], cambio: true }));
        return { ok: true, cookie: cookieDeTelefono(r.token, esquema) };
      }
      if (r.ventana === null) borrarVentana(rutaVentana);
      else if (r.ventana !== ventana) escribirVentana(rutaVentana, r.ventana);
      const rechazo = /** @type {{ motivo: string, quedan?: number }} */ (r);
      return { ok: false, motivo: rechazo.motivo, ...(Number.isInteger(rechazo.quedan) ? { quedan: rechazo.quedan } : {}) };
    },

    /** @param {{ cabeceras?: Record<string, any> }} [peticion] */
    salir({ cabeceras = {} } = {}) {
      const token = leerCookie(cabeceras.cookie, COOKIE_TELEFONO);
      if (token) {
        actualizarSesiones(rutaSesiones, (sesiones) => {
          const r = revocarPorToken({ sesiones, token, ahora: reloj() });
          return { ...r, cambio: r.revocadas > 0 };
        });
      }
      return { cookie: `${COOKIE_TELEFONO}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` };
    },
  };
}
