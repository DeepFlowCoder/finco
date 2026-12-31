// The bounded thread is private to the process. Model history and the display frozen for each turn
// are separate: local debt names must never go back to Claude (FC-Entries 079 and 108).

import { randomBytes } from "node:crypto";

export const MAX_VUELTAS = 6;
/** Tope del hilo entero (preguntas + respuestas + la pregunta nueva): pasar de aquí abre un hilo nuevo. */
export const MAX_CARACTERES_DEL_HILO = 8000;
/** Una hora (3 600 000 ms) sin uso. */
export const VIDA_SIN_USO_MS = 3_600_000;
/** Cuántos hilos caben a la vez: el menos usado se va primero (tocar un hilo lo pasa al final del Map). */
export const MAX_HILOS = 20;

const ID = /^[0-9a-f]{32}$/;
const esIdDeHilo = (x) => typeof x === "string" && ID.test(x);

/** PURA: los caracteres que pesa un hilo (lo que volvería a salir por stdin). */
export const pesoDelHilo = (vueltas) => vueltas.reduce((n, v) => n + v.pregunta.length + v.respuesta.length, 0);

/** PURA: ¿cabe `pregunta` como vuelta nueva de este hilo? */
export const cabeOtraVuelta = (vueltas, pregunta) =>
  vueltas.length < MAX_VUELTAS && pesoDelHilo(vueltas) + pregunta.length <= MAX_CARACTERES_DEL_HILO;

/** Un almacén en memoria; `ahora` e `id` se inyectan sólo para las pruebas. */
export function crearAlmacenDeHilos({ ahora = () => Date.now(), id = () => randomBytes(16).toString("hex") } = {}) {
  const hilos = new Map();
  const purgar = () => { for (const [k, h] of hilos) if (ahora() - h.uso > VIDA_SIN_USO_MS) hilos.delete(k); };
  return {
    /** Las vueltas del hilo (copia) y lo toca; `null` si no existe, caducó o el id no es de 128 bits. */
    leer(clave, { display = false } = {}) {
      purgar();
      const h = esIdDeHilo(clave) ? hilos.get(clave) : null;
      if (!h) return null;
      h.uso = ahora();
      hilos.delete(clave); hilos.set(clave, h);
      return h.vueltas.map(({ screenAnswer, ...turn }) => display && screenAnswer !== undefined
        ? { ...turn, respuesta: screenAnswer } : turn);
    },
    /** Abre un hilo vacío con id nuevo. */
    abrir(aliases = null) {
      purgar();
      while (hilos.size >= MAX_HILOS) hilos.delete(hilos.keys().next().value);
      const clave = id();
      hilos.set(clave, { vueltas: [], uso: ahora(), aliases });
      return clave;
    },
    // A follow-up combines prior pseudonyms with fresh tool output; both must describe the same debts.
    matchesAliases(key, current) {
      const pinned = hilos.get(key)?.aliases;
      return Boolean(pinned && current && pinned.size === current.size && [...pinned].every(([alias, name]) => current.get(alias) === name));
    },
    /** `junta` (su fecha) marca la vuelta que vino de la junta guardada (FC-Entry 081): sólo la pantalla la lee; no sale por stdin. */
    agregar(clave, vuelta, screenAnswer) {
      const h = hilos.get(clave);
      if (!h) return false;
      h.vueltas.push({ pregunta: vuelta.pregunta, respuesta: vuelta.respuesta, screenAnswer, ...(vuelta.junta ? { junta: vuelta.junta } : {}), ...(vuelta.destinos?.length ? { destinos: vuelta.destinos } : {}) });
      h.uso = ahora();
      hilos.delete(clave); hilos.set(clave, h);
      return true;
    },
    borrar(clave) { return hilos.delete(clave); },
    get tamano() { purgar(); return hilos.size; },
  };
}

/** El del proceso de la app. */
export const HILOS = crearAlmacenDeHilos();
