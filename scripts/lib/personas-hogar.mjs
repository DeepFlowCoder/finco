// @ts-check
// P1 · SPEC-app-local§hogar H3/H6/H7: jueces PUROS, sin estado ni efectos.
// La lista la administra el capitán por CLI en la Mac (armado operativo de P2).
// Nunca se deriva un rol de la sesión, formulario, query, entorno o paso del tiempo.
import { claseDeRuta, EXCEPCIONES_DE_SESION } from "./rutas-hogar.mjs";

/** The one person who administers; every other person reads or writes. Its id predates the list and keeps existing sessions. */
export const ID_ADMINISTRADOR = "titular";
/** An id names a folder of sessions on disk, so it is a closed shape: never a path, never an inherited property name. */
export const MAX_PERSONAS_HOGAR = 12;
const ID_PERSONA = /^[a-z][a-z0-9-]{0,31}$/;
export const esIdPersona = (v) => typeof v === "string" && ID_PERSONA.test(v) && !["constructor", "prototype"].includes(v);
/**
 * Ids a person never holds. The code already gives the first five to an author that is not a household person: the CFO
 * (`cfo-disco.mjs`), the shared book's recovery and a writer it cannot name (`libro-disco.mjs`), and the history's words for
 * an author off the list and for a row without one (`historial-cambios.mjs`); a person holding one would be named for writes
 * that are not theirs. `nueva` is what «Aparatos» sends to add a person (`acciones/personas.mjs`): a person holding it could
 * not be edited there.
 */
const IDS_RESERVADOS = Object.freeze(["cfo", "hogar", "desconocido", "otra", "sin-registro", "nueva"]);
export const ROLES_HOGAR = Object.freeze(["capitan", "lectura", "escritura"]);
const CAMPOS = Object.freeze(["login", "persona", "nombre", "rol"]);
const texto = (v) => typeof v === "string" && v.length > 0 && v === v.trim() && !/[\x00-\x1f\x7f]/.test(v);
const loginValido = (v) => texto(v) && v.length <= 254 && !/\s|,|:/.test(v);
const negar = (motivo) => ({ ok: false, codigo: 403, motivo });

/** Lista recibida como valor; errores cerrados, sin reflejar identidades. Vacía => nadie entra. */
export function validarPersonas(personas) {
  if (!Array.isArray(personas) || personas.length > MAX_PERSONAS_HOGAR) return ["lista-personas-invalida"];
  const logins = new Set(), ids = new Set();
  for (const p of personas) {
    if (!p || typeof p !== "object" || Array.isArray(p)
      || Object.keys(p).length !== CAMPOS.length || !CAMPOS.every((k) => Object.hasOwn(p, k))
      || !loginValido(p.login) || !esIdPersona(p.persona) || IDS_RESERVADOS.includes(p.persona)
      || !texto(p.nombre) || p.nombre.length > 80 || !ROLES_HOGAR.includes(p.rol)
      || (p.persona === ID_ADMINISTRADOR ? p.rol !== "capitan" : p.rol === "capitan")
      || logins.has(p.login) || ids.has(p.persona)) return ["lista-personas-invalida"];
    logins.add(p.login);
    ids.add(p.persona);
  }
  return [];
}

/** The id a new person gets: their name as a slug, never the administrator's, a reserved one or one already on the list. */
export function idParaPersonaNueva(nombre, personas) {
  const base = String(nombre ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28).replace(/-+$/, "");
  const raiz = /^[a-z]/.test(base) ? base : `persona${base ? `-${base}` : ""}`.slice(0, 28);
  const usados = new Set([ID_ADMINISTRADOR, ...IDS_RESERVADOS, ...personas.map((p) => p.persona)]);
  for (let i = 1; ; i++) {
    const id = i === 1 ? raiz : `${raiz}-${i}`;
    if (!usados.has(id) && esIdPersona(id)) return id;
  }
}

/** Login EXACTO ya autenticado por el proxy de P2; esta función no autentica cabeceras. */
export function personaDeLogin(login, personas) {
  if (validarPersonas(personas).length) return negar("lista-personas-invalida");
  if (!loginValido(login)) return negar("identidad-ausente");
  const p = personas.find((p) => p.login === login);
  return p ? { ok: true, persona: { ...p } } : negar("identidad-desconocida");
}

/** La matriz ratificada; sólo opera dentro de --hogar, jamás concede solo-mac. */
export function permiteClase(rol, clase) {
  if (!ROLES_HOGAR.includes(rol)) return false;
  if (clase === "lectura") return true;
  if (clase === "cotidiana") return rol === "escritura" || rol === "capitan";
  if (clase === "solo-capitan") return rol === "capitan";
  return false;
}

/**
 * Componer DESPUÉS del canal verificado, ANTES de leer datos/ejecutar el acto.
 * P2 debe además comprobar Host/Origin y sesión por nodo. `ok` sólo autoriza el rol;
 * `sesion` nombra la comprobación que falta, incluidas las excepciones acotadas.
 * Cada llamada recibe la lista VIGENTE: degradar/retirar invalida incluso una cookie viva.
 *
 * @param {{ login?: string, metodo?: string, ruta?: string, cuerpo?: unknown }} peticion
 */
export function juzgarPermisoHogar({ login, metodo, ruta, cuerpo } = {}, personas) {
  const identidad = personaDeLogin(login, personas);
  if (!identidad.ok) return identidad;
  const clase = claseDeRuta(metodo, ruta, cuerpo);
  if (clase === null) return negar("ruta-sin-clase");
  if (!permiteClase(identidad.persona.rol, clase)) return negar("rol-sin-permiso");
  const clave = `${metodo} ${ruta}`;
  return { ok: true, persona: identidad.persona, clase,
    sesion: Object.hasOwn(EXCEPCIONES_DE_SESION, clave) ? EXCEPCIONES_DE_SESION[clave] : "exigida" };
}
