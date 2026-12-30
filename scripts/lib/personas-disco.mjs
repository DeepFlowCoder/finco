// The household's list of people, written only from the Mac. `ops/hogar.sh persona|rol|retirar-persona` and the
// «Aparatos» screen call these same functions, so the terminal and the app keep one rule for roles and revocation.
import { join } from "node:path";
import { retainedPath } from "./volumen-estado.mjs";
import { tomarCandados } from "./candado-escritura.mjs";
import { leerPersonas, guardarPersonas } from "./hogar-disco.mjs";
import { revocarTodoHogar } from "./atajo-disco.mjs";
import { validarPersonas, esIdPersona, ID_ADMINISTRADOR } from "./personas-hogar.mjs";

const error = (motivo) => Object.assign(new Error(motivo), { motivo });

function conLista(dir, f) {
  const c = tomarCandados([retainedPath(join(dir, "personas.json"))], { quien: "titular", dispositivo: "mac" });
  try { return f(leerPersonas(dir)); } finally { c.liberar(); }
}

/**
 * Adds a person or changes their name or Tailscale login. A person added for the first time starts as the captain
 * (`titular`, the one administrator) or reading only; the same login keeps its role. A different login is another person: every
 * browser and shortcut key of the old one is revoked, after the new list is known to be valid, so a refused change
 * revokes nothing.
 */
export function guardarPersona(dir, persona, { login, nombre }) {
  if (!esIdPersona(persona)) throw error("persona-desconocida");
  return conLista(dir, (lista) => {
    const previa = lista.find((x) => x.persona === persona);
    const rol = previa?.login === login ? previa.rol : persona === ID_ADMINISTRADOR ? "capitan" : "lectura";
    const nueva = [...lista.filter((x) => x.persona !== persona), { login, persona, nombre, rol }];
    // An administrator-less list would pass `validarPersonas` but leave nobody to change people or roles.
    if (!nueva.some((x) => x.persona === ID_ADMINISTRADOR) || validarPersonas(nueva).length) throw error(lista.some((x) => x.persona !== persona && x.login === login) ? "cuenta-repetida" : "lista-personas-invalida");
    if (previa && previa.login !== login) revocarTodoHogar(dir, persona);
    guardarPersonas(dir, nueva);
    return { rol, revocado: Boolean(previa && previa.login !== login) };
  });
}

/** Only a non-administrator's role changes: the administrator is always `capitan`. It applies from the next request. */
export function fijarRol(dir, persona, rol) {
  if (persona === ID_ADMINISTRADOR || !esIdPersona(persona) || !["lectura", "escritura"].includes(rol)) throw error("rol-invalido");
  return conLista(dir, (lista) => {
    if (!lista.some((p) => p.persona === persona)) throw error("persona-desconocida");
    guardarPersonas(dir, lista.map((p) => (p.persona === persona ? { ...p, rol } : p)));
    return { rol };
  });
}

/** Takes a person off the list and revokes every browser and shortcut key they had. The administrator leaves last. */
export function retirarPersona(dir, persona) {
  if (!esIdPersona(persona)) throw error("persona-desconocida");
  return conLista(dir, (lista) => {
    if (!lista.some((p) => p.persona === persona)) throw error("persona-desconocida");
    if (persona === ID_ADMINISTRADOR && lista.length > 1) throw error("administrador-con-integrantes");
    revocarTodoHogar(dir, persona);
    guardarPersonas(dir, lista.filter((p) => p.persona !== persona));
  });
}
