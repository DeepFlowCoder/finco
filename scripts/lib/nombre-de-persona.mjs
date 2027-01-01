// nombre-de-persona — CÓMO SE LLAMA en pantalla cada persona del hogar (FIC-149, parte arranque-vacio). PURO.
//
// The code keeps people under an internal id (`titular`, `pareja`, and the id each other person of a household of up to
// 12 got from «Aparatos» or `ops/hogar.sh`: a contract of files and logs that is never renamed). What a screen SHOWS is
// the name each person wrote when registering, which arrives in `personas` (`[{persona, nombre}]`, read at the boundary
// by `nombre-de-persona-disco.mjs`); without it, a neutral word. Never a name baked into the code. Pure views receive
// the list and never look it up: they read neither disk nor ledger.

export const NEUTRO_DE_PERSONA = Object.freeze({ titular: "Titular", pareja: "Pareja" });

/** The name that person wrote when registering, or `null` when there is none (or the id is not on the list). */
export function nombreRegistrado(persona, personas = []) {
  if (typeof persona !== "string") return null;
  const nombre = personas.find((p) => p.persona === persona)?.nombre;
  return typeof nombre === "string" && nombre.trim() ? nombre.trim() : null;
}

/** A person's name; without a registered one, the neutral word of `titular` or `pareja`. `null` when the id has neither. */
export function nombreDePersona(persona, personas = []) {
  return nombreRegistrado(persona, personas) ?? (Object.hasOwn(NEUTRO_DE_PERSONA, persona) ? NEUTRO_DE_PERSONA[persona] : null);
}
