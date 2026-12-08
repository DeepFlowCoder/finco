// sesiones-telefono — EL JUEZ DE SESIÓN de la puerta permanente (SPEC-tablero§14-J-3). PURO.
//
// ═══ QUÉ ES Y QUÉ NO ES ═════════════════════════════════════════════════════════════════
//
// La puerta por minutos (§14-G) guardaba su sesión en la RAM del proceso: moría con él, y esa
// muerte ERA la defensa contra el teléfono perdido. La puerta permanente no muere, así que la
// sesión necesita defensas propias, y viven acá:
//   · el código ENROLA un dispositivo (`enrolar`): la ventana de 2 min es de un solo uso y se
//     cierra al tercer fallo — la app sigue viva;
//   · la sesión está ATADA AL NODO que la enroló (su IP de la tailnet y el nodo que `whois` dice);
//   · CADUCA por dos relojes (`caducidad`): 90 días desde el enrolamiento y 30 sin uso (D-B);
//   · se REVOCA (`revocar`): no se borra, se marca `revocada_en` + motivo, como `pago_hecho`.
//
// PURO: no toca disco, ni red, ni el reloj. El estado entra como VALOR (la lista de sesiones, la
// ventana, `ahora`) y sale como valor nuevo; quien lo persiste es `sesiones-disco.mjs`. Lo único
// que no es valor es `quienEs(ip)`, el resolvedor del nodo (`tailscale whois --json` en el
// receptor, PR 2): entra INYECTADO y sólo se llama cuando hace falta. El azar del token y del id
// tiene un default (`sortearToken`, `sortearId`) y se inyecta en la prueba.
//
// ═══ LO QUE JAMÁS SE GUARDA ═════════════════════════════════════════════════════════════
//
// El token en claro sólo existe en la cookie del teléfono; la sesión guarda su sha256
// (`hash_token`). El código de la ventana, igual: sólo su sha256 (`hash_codigo`). Toda comparación
// es de tiempo constante sobre los digests, y la búsqueda recorre TODAS las sesiones (no corta en
// la primera) para que el tiempo no diga cuántas hay ni en qué lugar está la buena.
//
// ═══ EL ORDEN DEL JUICIO ES LA DECISIÓN ═════════════════════════════════════════════════
//
// `juzgarSesion` pregunta, en este orden, y la primera que dice que no la corta:
//   1 · ¿trae un token que sea de alguna sesión?            no ⇒ `sin-sesion`
//   2 · ¿la revocaron?                                      sí ⇒ `sesion-revocada`
//   3 · ¿caducó (absoluta o sin uso)?                       sí ⇒ `sesion-caducada`
//   4 · ¿la petición dice desde qué IP de la tailnet viene? no ⇒ `nodo-desconocido`
//   5 · ¿es la IP de la sesión?                             no ⇒ `dispositivo-distinto` (se marca para revisar)
//   6 · si toca reconfirmar (una vez por hora): ¿`whois` resuelve?   no ⇒ `nodo-desconocido` (NO se revoca)
//                                               ¿es el mismo nodo?   no ⇒ `nodo-cambio` (se REVOCA)
// Lo revocado y lo caducado se dicen ANTES que el dispositivo: a una cookie muerta no se le
// pregunta de dónde viene. Una petición local (127.0.0.1) no trae `X-Forwarded-For` —el portero
// niega las marcas del proxy en un `Host` local— así que no enrola ni usa una sesión.
//
// ACLARACIÓN 2026-10-07 (firstmate, dentro del GO «vamos con tus recos»): el noveno motivo,
// `nodo-desconocido`, es el nodo que NO se pudo resolver. Al enrolar: 403, la ventana NO se
// consume y NO cuenta como fallo. Al reconfirmar: 403 a ESA petición, la sesión NO se revoca y
// `whois` se reintenta en la siguiente (un fallo transitorio no obliga a re-enrolar).

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// ── El contrato del juez: las constantes del modo (D-B y §14-J-3), declaradas UNA vez ──────────
export const VIDA_ABSOLUTA_DIAS = 90;      // desde el enrolamiento, pase lo que pase
export const VIDA_SIN_USO_DIAS = 30;       // desde la última petición aceptada
export const VENTANA_SEGUNDOS = 120;       // la ventana de enrolamiento: 2 minutos
export const MAX_FALLOS_VENTANA = 3;       // el tercer código errado CIERRA la ventana (no apaga)
export const WHOIS_CADA_SEGUNDOS = 3600;   // reconfirmar el nodo, como mucho una vez por hora
export const COOKIE_TELEFONO = "tablero_sesion";
export const VERSION_SESIONES = 1;

const DIA_MS = 86_400_000;

/** El vocabulario CERRADO del juez (§14-J-3 + la aclaración 2026-10-07). */
export const MOTIVOS_DE_SESION = Object.freeze({
  "sin-sesion": "este dispositivo no tiene sesión",
  "sin-ventana": "no hay una ventana de enrolamiento abierta: se abre en la Mac",
  "codigo-incorrecto": "el código no es el de la ventana abierta",
  "ventana-cerrada": "tres códigos errados: la ventana de enrolamiento se cerró",
  "dispositivo-distinto": "la sesión es de otro dispositivo: esta petición viene de otra IP de la tailnet",
  "nodo-cambio": "esa IP de la tailnet ya no es el dispositivo que se enroló: la sesión se revocó",
  "nodo-desconocido": "no se pudo saber qué dispositivo de la tailnet pregunta",
  "otro-nodo": "el código es de otro dispositivo de la tailnet: la ventana se cerró",
  "sesion-caducada": "la sesión caducó (90 días desde el enrolamiento o 30 sin uso)",
  "sesion-revocada": "la sesión se revocó",
});

/** Por qué se revoca una sesión. CERRADO. */
export const MOTIVOS_DE_REVOCACION = Object.freeze({
  salir: "el capitán salió desde el teléfono",
  revocar: "el capitán la revocó desde la Mac",
  "nodo-cambio": "su IP de la tailnet resolvió a otro nodo",
  reemplazada: "el mismo navegador se emparejó otra vez y la sesión nueva la reemplazó",
});

// ── Utilidades puras ─────────────────────────────────────────────────────────────────────

/** sha256 hex de un texto. */
export function hashDe(texto) {
  return createHash("sha256").update(String(texto)).digest("hex");
}

const RE_HASH = /^[0-9a-f]{64}$/;
/** Igualdad de tiempo constante entre dos sha256 hex. Algo que no es un hash no iguala nada. */
export function hashesIguales(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !RE_HASH.test(a) || !RE_HASH.test(b)) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

/** Lo tecleado, sin espacios ni guiones y en mayúsculas: el formato no es parte del secreto. */
export function normalizarCodigo(v) {
  return String(v ?? "").replace(/[\s-]/g, "").toUpperCase();
}

/** El valor de una cookie por nombre, o `null`. Se parte a mano: el formato es `a=b; c=d`. */
export function leerCookie(cabecera, nombre) {
  for (const parte of String(cabecera ?? "").split(";")) {
    const i = parte.indexOf("=");
    if (i > 0 && parte.slice(0, i).trim() === nombre) return parte.slice(i + 1).trim();
  }
  return null;
}

/** El token de la cookie: 32 bytes de azar. Default de `enrolar`; la prueba inyecta el suyo. */
export function sortearToken() {
  return randomBytes(32).toString("base64url");
}

/** El id de una sesión: NO es secreto (nombra la sesión en `sesiones`/`revocar`), sólo único. */
export function sortearId() {
  return randomBytes(6).toString("hex");
}

/** `ahora` como milisegundos. Sin reloj válido no se juzga nada: es un error del llamador. */
function instante(ahora) {
  const ms = ahora instanceof Date ? ahora.getTime() : typeof ahora === "number" ? ahora : NaN;
  if (!Number.isFinite(ms)) throw new TypeError("sesiones-telefono: `ahora` tiene que ser un Date o milisegundos");
  return ms;
}
const iso = (ms) => new Date(ms).toISOString();
/** Una fecha guardada, como ms; `NaN` si no se puede leer (y lo ilegible caduca: fail-closed). */
const leerIso = (s) => (typeof s === "string" ? Date.parse(s) : NaN);
const presente = (v) => v !== undefined && v !== null && String(v).trim() !== "";

/** Un nodo resuelto sirve sólo si dice QUÉ nodo es. */
function nodoValido(n) {
  return n != null && typeof n === "object" && presente(n.id);
}

// ── La ventana de enrolamiento ───────────────────────────────────────────────────────────

/**
 * Abre una ventana para `codigo` (lo sortea quien la abre, con `sortearCodigo` de la puerta). Lo
 * que vuelve es lo que se guarda: el HASH del código, nunca el código. Con `nodo_id` la ventana es de
 * UN nodo: sólo ése la canjea (`enrolar`); cualquier otro la cierra con `otro-nodo`.
 */
export function abrirVentana({ codigo, ahora, nodo_id = null } = {}) {
  const ms = instante(ahora);
  const c = normalizarCodigo(codigo);
  if (c === "") throw new TypeError("sesiones-telefono: una ventana necesita un código");
  if (nodo_id !== null && !presente(nodo_id)) throw new TypeError("sesiones-telefono: el nodo de una ventana no puede estar vacío");
  return { version: VERSION_SESIONES, hash_codigo: hashDe(c), abierta: iso(ms), vence: iso(ms + VENTANA_SEGUNDOS * 1000), fallos: 0,
    ...(nodo_id === null ? {} : { nodo_id: String(nodo_id) }) };
}

/** ¿Hay una ventana que todavía acepte un código? Ilegible, vencida o con 3 fallos: no. */
export function ventanaVigente(ventana, ahora) {
  const ms = instante(ahora);
  if (ventana == null || typeof ventana !== "object" || !RE_HASH.test(String(ventana.hash_codigo))) return false;
  if (!Number.isInteger(ventana.fallos) || ventana.fallos < 0 || ventana.fallos >= MAX_FALLOS_VENTANA) return false;
  const vence = leerIso(ventana.vence);
  return Number.isFinite(vence) && ms < vence;
}

// ── La caducidad ─────────────────────────────────────────────────────────────────────────

/**
 * Los DOS relojes de una sesión (D-B). `cual` dice cuál la mató primero: `absoluta`, `sin-uso`, o
 * `ilegible` si una fecha guardada no se puede leer (fail-closed: caduca).
 * @returns {{caducada:boolean, cual:null|"absoluta"|"sin-uso"|"ilegible", vence_absoluta:string|null, vence_sin_uso:string|null}}
 */
export function caducidad(sesion, ahora) {
  const ms = instante(ahora);
  const vence = leerIso(sesion?.vence);
  const ultima = leerIso(sesion?.ultima_vez);
  if (!Number.isFinite(vence) || !Number.isFinite(ultima)) {
    return { caducada: true, cual: "ilegible", vence_absoluta: null, vence_sin_uso: null };
  }
  const venceSinUso = ultima + VIDA_SIN_USO_DIAS * DIA_MS;
  const cual = ms >= vence ? "absoluta" : ms >= venceSinUso ? "sin-uso" : null;
  return { caducada: cual !== null, cual, vence_absoluta: iso(vence), vence_sin_uso: iso(venceSinUso) };
}

// ── Buscar una sesión por su token ───────────────────────────────────────────────────────

/** El índice de la sesión cuyo `hash_token` es el del token, o -1. Recorre TODAS (tiempo parejo). */
function indiceDeToken(sesiones, token) {
  if (!presente(token)) return -1;
  const h = hashDe(token);
  let hallado = -1;
  sesiones.forEach((s, i) => { if (hashesIguales(s?.hash_token, h) && hallado < 0) hallado = i; });
  return hallado;
}

const lista = (sesiones) => (Array.isArray(sesiones) ? sesiones : []);
const reemplazar = (sesiones, i, s) => sesiones.map((x, j) => (j === i ? s : x));

// ── Enrolar ──────────────────────────────────────────────────────────────────────────────

/**
 * `POST /codigo` de la puerta permanente: compara el código con la ventana, resuelve el nodo y,
 * si todo dice que sí, CONSUME la ventana y crea la sesión.
 *
 * Lo que vuelve es el estado NUEVO; `ventana: null` quiere decir «ya no hay ventana» (quien
 * persiste borra el archivo). El token en claro sale UNA vez, en `token`, para la cookie.
 *
 * @param {object} p
 * @param {object|null} p.ventana     la de disco (`abrirVentana`), o null
 * @param {string} p.tecleado         lo que vino en el formulario
 * @param {string|null} p.ip          `X-Forwarded-For` (la IP tailnet que Serve pone)
 * @param {(ip:string) => ({id:string, nombre?:string}|null)} [p.quienEs]  el resolvedor del nodo
 * @param {object[]} p.sesiones
 * @param {Date|number} p.ahora
 * @returns {{ok:true, motivo:null, ventana:null, sesiones:object[], sesion:object, token:string}
 *          | {ok:false, motivo:string, ventana:object|null, sesiones:object[], quedan?:number}}
 */
export function enrolar({ ventana, tecleado, ip, quienEs, sesiones, ahora, token = sortearToken(), id = sortearId() } = {}) {
  const ms = instante(ahora);
  const actuales = lista(sesiones);
  // Sin ventana vigente no hay nada que consumir NI que contar: no es un fallo.
  if (!ventanaVigente(ventana, ms)) return { ok: false, motivo: "sin-ventana", ventana: null, sesiones: actuales };

  if (!hashesIguales(hashDe(normalizarCodigo(tecleado)), ventana.hash_codigo)) {
    const fallos = ventana.fallos + 1;
    if (fallos >= MAX_FALLOS_VENTANA) return { ok: false, motivo: "ventana-cerrada", ventana: null, sesiones: actuales };
    return { ok: false, motivo: "codigo-incorrecto", ventana: { ...ventana, fallos }, sesiones: actuales, quedan: MAX_FALLOS_VENTANA - fallos };
  }

  // El código es bueno; falta saber QUÉ aparato lo tecleó. Sin eso no se ata nada, y la ventana
  // queda como estaba (ni consumida ni con un fallo más): aclaración 2026-10-07.
  const nodo = presente(ip) && typeof quienEs === "function" ? quienEs(String(ip).trim()) : null;
  if (!nodoValido(nodo)) return { ok: false, motivo: "nodo-desconocido", ventana, sesiones: actuales };
  // Una ventana de UN nodo se cierra al primer código bueno que otro nodo presenta: ese código ya no es de nadie.
  if (ventana.nodo_id !== undefined && String(nodo.id) !== ventana.nodo_id) return { ok: false, motivo: "otro-nodo", ventana: null, sesiones: actuales };

  const sesion = {
    id,
    hash_token: hashDe(token),
    nodo_id: String(nodo.id),
    nodo_nombre: presente(nodo.nombre) ? String(nodo.nombre) : null,
    ip: String(ip).trim(),
    creada: iso(ms),
    ultima_vez: iso(ms),
    vence: iso(ms + VIDA_ABSOLUTA_DIAS * DIA_MS),
    whois_en: iso(ms),
    revocada_en: null,
    revocada_motivo: null,
    revisar_en: null,
  };
  return { ok: true, motivo: null, ventana: null, sesiones: [...actuales, sesion], sesion, token };
}

// ── Juzgar una petición ──────────────────────────────────────────────────────────────────

/**
 * ¿Esta petición tiene sesión? El orden está en la cabecera del archivo.
 *
 * `cambio: true` quiere decir que `sesiones` (la lista nueva) difiere de la que entró y hay que
 * persistirla: la `ultima_vez` de una petición aceptada, la marca `revisar_en` de un
 * `dispositivo-distinto`, la revocación de un `nodo-cambio`, la `whois_en` reconfirmada.
 *
 * @returns {{ok:boolean, motivo:string|null, sesion:object|null, sesiones:object[], cambio:boolean, cual?:string}}
 */
export function juzgarSesion({ sesiones, token, ip, quienEs, ahora } = {}) {
  const ms = instante(ahora);
  const actuales = lista(sesiones);
  const no = (motivo, extra = {}) => ({ ok: false, motivo, sesion: null, sesiones: actuales, cambio: false, ...extra });

  const i = indiceDeToken(actuales, token);
  if (i < 0) return no("sin-sesion");
  const s = actuales[i];
  if (s.revocada_en != null) return no("sesion-revocada", { sesion: s });
  const cad = caducidad(s, ms);
  if (cad.caducada) return no("sesion-caducada", { sesion: s, cual: cad.cual });

  if (!presente(ip)) return no("nodo-desconocido", { sesion: s });
  const laIp = String(ip).trim();
  if (laIp !== s.ip) {
    // Se MARCA para revisar (la ve `sesiones` en la Mac), no se revoca: el que pregunta desde otra
    // IP no es necesariamente el que tiene el teléfono.
    const marcada = { ...s, revisar_en: iso(ms) };
    return { ok: false, motivo: "dispositivo-distinto", sesion: marcada, sesiones: reemplazar(actuales, i, marcada), cambio: true };
  }

  let vigente = s;
  const ultimoWhois = leerIso(s.whois_en);
  if (!Number.isFinite(ultimoWhois) || ms - ultimoWhois >= WHOIS_CADA_SEGUNDOS * 1000) {
    const nodo = typeof quienEs === "function" ? quienEs(laIp) : null;
    // Sin respuesta, se niega ESTA petición y se reintenta en la siguiente (aclaración 2026-10-07).
    if (!nodoValido(nodo)) return no("nodo-desconocido", { sesion: s });
    if (String(nodo.id) !== s.nodo_id) {
      const revocada = { ...s, revocada_en: iso(ms), revocada_motivo: "nodo-cambio" };
      return { ok: false, motivo: "nodo-cambio", sesion: revocada, sesiones: reemplazar(actuales, i, revocada), cambio: true };
    }
    vigente = { ...vigente, whois_en: iso(ms) };
  }
  const usada = { ...vigente, ultima_vez: iso(ms) };
  return { ok: true, motivo: null, sesion: usada, sesiones: reemplazar(actuales, i, usada), cambio: true };
}

// ── Revocar ──────────────────────────────────────────────────────────────────────────────

/**
 * Revoca por `id`, o todas con `cual: "todo"`. Lo ya revocado no se toca (conserva su motivo y su
 * fecha). La sesión NO se borra: queda con `revocada_en` y `revocada_motivo`.
 * @returns {{sesiones:object[], revocadas:number}}
 */
export function revocar({ sesiones, cual, motivo, ahora } = {}) {
  const ms = instante(ahora);
  if (!Object.hasOwn(MOTIVOS_DE_REVOCACION, motivo)) throw new TypeError(`sesiones-telefono: motivo de revocación desconocido: ${motivo}`);
  if (!presente(cual)) throw new TypeError("sesiones-telefono: revocar necesita un id o \"todo\"");
  let revocadas = 0;
  const nuevas = lista(sesiones).map((s) => {
    if (s.revocada_en != null || (cual !== "todo" && s.id !== cual)) return s;
    revocadas += 1;
    return { ...s, revocada_en: iso(ms), revocada_motivo: motivo };
  });
  return { sesiones: nuevas, revocadas };
}

/** `POST /salir`: revoca la sesión de ESTE token (motivo `salir`). Sin sesión, no cambia nada. */
export function revocarPorToken({ sesiones, token, ahora } = {}) {
  const actuales = lista(sesiones);
  const i = indiceDeToken(actuales, token);
  if (i < 0) return { sesiones: actuales, revocadas: 0 };
  return revocar({ sesiones: actuales, cual: actuales[i].id, motivo: "salir", ahora });
}

/**
 * Emparejar desde un navegador que ya tenía sesión: el navegador cambia su cookie por la nueva y la
 * vieja quedaría huérfana pero viva hasta caducar, así que se revoca (motivo `reemplazada`). Sólo la
 * de ESTE token y sólo si es del mismo nodo: en un iPhone, Safari y la app de la pantalla de inicio
 * guardan cookies aparte, y cada una es la sesión de un navegador que sigue en uso.
 * @returns {{sesiones:object[], revocadas:number}}
 */
export function reemplazarPorToken({ sesiones, token, nodo_id, ahora } = {}) {
  const actuales = lista(sesiones);
  const i = indiceDeToken(actuales, token);
  if (i < 0 || actuales[i].nodo_id !== nodo_id) return { sesiones: actuales, revocadas: 0 };
  return revocar({ sesiones: actuales, cual: actuales[i].id, motivo: "reemplazada", ahora });
}

// ── Para mirarlas desde la Mac (sin cifras: fechas, nombre del nodo y estado) ────────────────

/** `viva` · `caducada` · `revocada`. */
export function estadoDeSesion(sesion, ahora) {
  if (sesion?.revocada_en != null) return "revocada";
  return caducidad(sesion, ahora).caducada ? "caducada" : "viva";
}

/** Las filas de `sh ops/tablero.sh sesiones` (PR 2): `n · dispositivo · creada · última vez · vence`. */
export function listarSesiones(sesiones, ahora) {
  return lista(sesiones).map((s, k) => ({
    n: k + 1, id: s.id, dispositivo: s.nodo_nombre ?? s.nodo_id, creada: s.creada, ultima_vez: s.ultima_vez,
    vence: s.vence, estado: estadoDeSesion(s, ahora), motivo: s.revocada_motivo ?? null, revisar: s.revisar_en != null,
  }));
}

// ── El archivo: lo que se acepta leer ────────────────────────────────────────────────────

const CAMPOS_DE_SESION = ["id", "hash_token", "nodo_id", "nodo_nombre", "ip", "creada", "ultima_vez", "vence",
  "whois_en", "revocada_en", "revocada_motivo", "revisar_en"];

/**
 * Valida el contenido de `sesiones.json`. Un archivo que no cumple NO se usa ni se sobrescribe
 * (quien lee lanza): reescribirlo borraría las revocaciones que tuviera.
 * Una sesión con un campo que no es del contrato (p. ej. un `token` en claro) se rechaza.
 * @returns {{ok:true, sesiones:object[]} | {ok:false, motivo:string}}
 */
export function validarArchivoSesiones(valor) {
  if (valor == null || typeof valor !== "object" || valor.version !== VERSION_SESIONES || !Array.isArray(valor.sesiones)) {
    return { ok: false, motivo: "archivo-de-sesiones-invalido" };
  }
  const ids = new Set();
  for (const s of valor.sesiones) {
    if (s == null || typeof s !== "object") return { ok: false, motivo: "sesion-invalida" };
    if (Object.keys(s).some((k) => !CAMPOS_DE_SESION.includes(k))) return { ok: false, motivo: "campo-fuera-de-contrato" };
    if (!presente(s.id) || ids.has(s.id) || !RE_HASH.test(String(s.hash_token)) || !presente(s.nodo_id) || !presente(s.ip)) {
      return { ok: false, motivo: "sesion-invalida" };
    }
    ids.add(s.id);
  }
  return { ok: true, sesiones: valor.sesiones };
}

/** El contenido de `sesiones.json` para una lista. */
export function archivoDeSesiones(sesiones) {
  return { version: VERSION_SESIONES, sesiones: lista(sesiones) };
}
