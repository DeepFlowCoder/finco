// P2: personas y sesiones de acceso; jamás abre el libro. El juez del teléfono
// conserva los plazos, fallos, revocación y comparación de hashes.
import { retainedPath } from "./volumen-estado.mjs";
import { dirname, join } from "node:path";
import { mkdirSync, readdirSync } from "node:fs";
import { archivoSeguro } from "./version-restaurar.mjs";
import { validarPersonas, esIdPersona } from "./personas-hogar.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { leerBytesPrivados, escribirPrivado, leerSesiones, actualizarSesiones,
  leerVentana, escribirVentana, borrarVentana } from "./sesiones-disco.mjs";
import { abrirVentana, enrolar, juzgarSesion, leerCookie, revocar, revocarPorToken, reemplazarPorToken,
  VIDA_ABSOLUTA_DIAS, listarSesiones } from "./sesiones-telefono.mjs";

import { FILA_POR_OMISION } from "./instalaciones-hogar.mjs";

// Row 1's names: what every installation without a row of its own keeps (instalaciones-hogar.mjs).
export const COOKIE_HOGAR = FILA_POR_OMISION.cookie;
export const PUERTO_HOGAR = FILA_POR_OMISION.puertoHogar;
const error = (motivo) => Object.assign(new Error(motivo), { motivo });
export const cookieHogar = (token, esquema = "http", cookie = COOKIE_HOGAR) => `${cookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${token ? VIDA_ABSOLUTA_DIAS * 86400 : 0}${esquema === "https" ? "; Secure" : ""}`;

export function preparar(dir) {
  const s = archivoSeguro(dir, "");
  if (s && (!s.isDirectory() || (s.mode & 0o077))) throw error("hogar-directorio-inseguro");
  if (!s) mkdirSync(dir, { recursive: true, mode: 0o700 });
}
export function leerPersonas(dir) {
  const archivo = retainedPath(join(dir, "personas.json"));
  archivoSeguro(dirname(archivo), "personas.json");
  const b = leerBytesPrivados(archivo);
  let personas;
  try { personas = b === null ? [] : JSON.parse(b); } catch { throw error("lista-personas-invalida"); }
  if (validarPersonas(personas).length) throw error("lista-personas-invalida");
  return personas;
}
export function guardarPersonas(dir, personas) {
  if (validarPersonas(personas).length) throw error("lista-personas-invalida");
  const archivo = retainedPath(join(dir, "personas.json"));
  archivoSeguro(dirname(archivo), "personas.json");
  preparar(dirname(archivo));
  escribirPrivado(archivo, JSON.stringify(personas) + "\n");
  if (JSON.stringify(leerPersonas(dir)) !== JSON.stringify(personas)) throw error("personas-no-verificadas");
}

/**
 * Every person who has a folder of sessions here, read from the disk and not from the list: access outlives a list that
 * cannot be read, and revoking must reach a person who was taken off it. Only folder names shaped like an id count.
 */
export function personasConCarpeta(dir) {
  try { return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && esIdPersona(e.name)).map((e) => e.name).sort(); } catch { return []; }
}

export function rutasDePersona(dir, persona) {
  if (!esIdPersona(persona)) throw error("persona-desconocida");
  archivoSeguro(dir, `${persona}/sesiones.json`);
  archivoSeguro(dir, `${persona}/enrolar`);
  return { sesiones: join(dir, persona, "sesiones.json"), ventana: join(dir, persona, "enrolar") };
}
// CLI y receptor toman el MISMO candado: consumir código o tocar ultima_vez no
// puede pisar la revocación hecha por otro proceso.
export function conSesiones(dir, persona, f) {
  preparar(dir);
  const rutas = rutasDePersona(dir, persona);
  preparar(join(dir, persona));
  const c = tomarCandados(Object.values(rutas), { quien: "titular", dispositivo: "mac", via: "hogar", acto: "sesion" });
  try { return f(rutas); } finally { c.liberar(); }
}
export function abrirEnrolamiento(dir, persona, codigo, ahora = new Date()) {
  if (!leerPersonas(dir).some((p) => p.persona === persona)) throw error("persona-desconocida");
  return conSesiones(dir, persona, ({ sesiones, ventana }) => {
    leerSesiones(sesiones);
    const v = abrirVentana({ codigo, ahora });
    escribirVentana(ventana, v);
    if (leerVentana(ventana)?.hash_codigo !== v.hash_codigo) throw error("ventana-no-verificada");
    return v;
  });
}
export function sesionesDeHogar(dir, ahora = new Date()) {
  return personasConCarpeta(dir).flatMap((persona) => listarSesiones(leerSesiones(rutasDePersona(dir, persona).sesiones).sesiones, ahora)
    .map((s) => ({ ...s, persona })));
}
export function revocarHogar(dir, persona, cual, ahora = new Date()) {
  return conSesiones(dir, persona, ({ sesiones, ventana }) => {
    if (cual === "todo") borrarVentana(ventana);
    const r = actualizarSesiones(sesiones, (actuales) => {
      const r = revocar({ sesiones: actuales, cual, motivo: "revocar", ahora });
      return { ...r, cambio: r.revocadas > 0 };
    });
    if (leerSesiones(sesiones).sesiones.some((s) => (cual === "todo" || s.id === cual) && !s.revocada_en)) throw error("revocacion-no-verificada");
    return r.revocadas;
  });
}

export function crearJuezHogar({ dir, quienEs, reloj = () => new Date(), cookie = COOKIE_HOGAR }) {
  return ({ persona, cabeceras, codigo, entrar = false, salir = false }) => conSesiones(dir, persona.persona, ({ sesiones, ventana }) => {
    const ahora = reloj();
    const token = leerCookie(cabeceras.cookie, cookie);
    // whois se reconfirma SIEMPRE en esta superficie que escribe. Además del
    // nodo, su propietario debe ser el login autenticado de la petición.
    const resolver = (ip) => {
      const n = quienEs(ip);
      return n?.login === persona.login ? n : null;
    };
    if (entrar) {
      const v = leerVentana(ventana);
      const r = enrolar({ ventana: v, tecleado: codigo, ip: cabeceras["x-forwarded-for"], quienEs: resolver,
        sesiones: leerSesiones(sesiones).sesiones, ahora });
      if (r.ventana === null) borrarVentana(ventana);
      else if (r.ventana !== v) escribirVentana(ventana, r.ventana);
      if (!r.ok) return { ok: false, motivo: r.motivo };
      // La cookie que este navegador traía deja de existir en él: su sesión se revoca en el MISMO acto que nace la nueva.
      actualizarSesiones(sesiones, (actuales) => ({ sesiones: [...reemplazarPorToken({ sesiones: actuales, token,
        nodo_id: r.sesion.nodo_id, ahora }).sesiones, r.sesion], cambio: true }));
      return { ok: true, cookie: cookieHogar(r.token, "http", cookie), id: r.sesion.id };
    }
    if (!token) return { ok: false, motivo: "sin-sesion" };
    const r = actualizarSesiones(sesiones, (actuales) => {
      // Forzar la reconfirmación sin cambiar la regla ni el archivo del 8095.
      const j = juzgarSesion({ sesiones: actuales.map((s) => ({ ...s, whois_en: null })), token,
        ip: cabeceras["x-forwarded-for"], quienEs: resolver, ahora });
      return { ...j, sesiones: j.cambio ? j.sesiones.map((s) => s.whois_en === null
        ? { ...s, whois_en: actuales.find((a) => a.id === s.id).whois_en } : s) : actuales };
    });
    if (!r.ok) return { ok: false, motivo: r.motivo };
    if (salir) {
      actualizarSesiones(sesiones, (actuales) => {
        const r = revocarPorToken({ sesiones: actuales, token, ahora });
        return { ...r, cambio: r.revocadas > 0 };
      });
    }
    // El identificador aleatorio de sesión es el dispositivo de A1 (slug),
    // nunca el nombre de nodo enviado por el cliente.
    return { ok: true, id: r.sesion.id, nodo_id: r.sesion.nodo_id, ...(salir ? { cookie: cookieHogar("", "http", cookie) } : {}) };
  });
}
