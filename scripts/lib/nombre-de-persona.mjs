// nombre-de-persona — CÓMO SE LLAMA en pantalla cada persona del hogar (FIC-149, parte arranque-vacio). PURO.
//
// El código guarda a la gente con un id interno (`titular`, `pareja`: contrato de archivos y bitácoras que no
// se renombra). Lo que se MUESTRA es el nombre que cada quien escribió al registrarse, que llega en `personas`
// (`[{persona, nombre}]`, lo lee `nombre-de-persona-disco.mjs` en la frontera); sin él, una palabra neutra.
// Jamás un nombre horneado en el código. Las vistas puras reciben la lista, no la buscan: no leen disco ni libro.

export const NEUTRO_DE_PERSONA = Object.freeze({ titular: "Titular", pareja: "Pareja" });

/** El nombre que esa persona escribió al registrarse, o `null` si no hay (o el id no es de una persona). */
export function nombreRegistrado(persona, personas = []) {
  if (!Object.hasOwn(NEUTRO_DE_PERSONA, persona)) return null;
  const nombre = personas.find((p) => p.persona === persona)?.nombre;
  return typeof nombre === "string" && nombre.trim() ? nombre.trim() : null;
}

/** El nombre de una persona (`titular`, `pareja`); sin nombre registrado, el neutro. `null` si el id no es de una persona. */
export function nombreDePersona(persona, personas = []) {
  return nombreRegistrado(persona, personas) ?? NEUTRO_DE_PERSONA[persona] ?? null;
}
