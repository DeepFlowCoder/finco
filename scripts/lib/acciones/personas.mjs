// «Aparatos» · people of the household: the captain adds themselves and their partner, changes a name or a
// Tailscale login, and lets the partner write or only read, from the Mac. Only the Mac reaches it (`solo-mac`).
// It writes through `personas-disco.mjs`, the same functions as `ops/hogar.sh persona|rol`: the judge of the phone
// door (`personas-hogar.mjs`) reads the list on every request and is not touched here.
import { guardarPersona, fijarRol } from "../personas-disco.mjs";
import { PERSONAS_HOGAR } from "../personas-hogar.mjs";

// A form value arrives with the spaces a person typed around it; the list keeps the value without them.
const limpio = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
const MOTIVOS = new Set(["cuenta-repetida", "lista-personas-invalida", "persona-desconocida", "rol-invalido"]);
const motivoDe = (e) => (MOTIVOS.has(e?.motivo) ? (e.motivo === "lista-personas-invalida" ? "persona-invalida" : e.motivo) : "lista-ilegible");

/** `{ok:true, rol, revocado}` or `{ok:false, motivo}`; the login is kept exactly as Tailscale names it. */
function agregar({ dir, persona, nombre, login }) {
  if (!PERSONAS_HOGAR.includes(persona)) return { ok: false, motivo: "persona-desconocida" };
  const n = limpio(nombre), l = typeof login === "string" ? login.trim() : "";
  if (!n || !l) return { ok: false, motivo: "persona-invalida" };
  try { return { ok: true, ...guardarPersona(dir, persona, { login: l, nombre: n }) }; } catch (e) { return { ok: false, motivo: motivoDe(e) }; }
}

/** The partner reads only (`lectura`) or also writes (`escritura`); it applies from their next request. */
function cambiarRol({ dir, persona, rol }) {
  try { return { ok: true, ...fijarRol(dir, persona, rol) }; } catch (e) { return { ok: false, motivo: motivoDe(e) === "rol-invalido" ? "persona-desconocida" : motivoDe(e) }; }
}

export const personas = Object.freeze({ agregar, cambiarRol });
