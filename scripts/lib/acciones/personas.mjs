// «Aparatos» · people of the household: the captain adds themselves and their partner, changes a name or a
// Tailscale login, and lets the partner write or only read, from the Mac. Only the Mac reaches it (`solo-mac`).
// It writes through `personas-disco.mjs`, the same functions as `ops/hogar.sh persona|rol`: the judge of the phone
// door (`personas-hogar.mjs`) reads the list on every request and is not touched here.
import { guardarPersona, fijarRol } from "../personas-disco.mjs";
import { leerPersonas } from "../hogar-disco.mjs";
import { esIdPersona, idParaPersonaNueva } from "../personas-hogar.mjs";

// A form value arrives with the spaces a person typed around it; the list keeps the value without them.
const limpio = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const MOTIVOS = new Set(["cuenta-repetida", "lista-personas-invalida", "persona-desconocida", "rol-invalido"]);
const motivoDe = (e) => (MOTIVOS.has(e?.motivo) ? (e.motivo === "lista-personas-invalida" ? "persona-invalida" : e.motivo) : "lista-ilegible");

/**
 * `{ok:true, persona, rol, revocado}` or `{ok:false, motivo}`; the login is kept exactly as Tailscale names it.
 * `persona: "nueva"` adds someone: the id is made here from their name, never typed by the form.
 */
function agregar({ dir, persona, nombre, login }) {
  const n = limpio(nombre), l = typeof login === "string" ? login.trim() : "";
  if (persona !== "nueva" && !esIdPersona(persona)) return { ok: false, motivo: "persona-desconocida" };
  if (!n || !l) return { ok: false, motivo: "persona-invalida" };
  try {
    const id = persona === "nueva" ? idParaPersonaNueva(n, leerPersonas(dir)) : persona;
    return { ok: true, persona: id, ...guardarPersona(dir, id, { login: l, nombre: n }) };
  } catch (e) { return { ok: false, motivo: motivoDe(e) }; }
}

/** A person other than the administrator reads only (`lectura`) or also writes (`escritura`); it applies from their next request. */
function cambiarRol({ dir, persona, rol }) {
  try { return { ok: true, ...fijarRol(dir, persona, rol) }; } catch (e) { return { ok: false, motivo: motivoDe(e) === "rol-invalido" ? "persona-desconocida" : motivoDe(e) }; }
}

export const personas = Object.freeze({ agregar, cambiarRol });
