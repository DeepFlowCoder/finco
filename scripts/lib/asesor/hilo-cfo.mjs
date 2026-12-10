// El HILO de la conversación con el CFO en «Tu semana» (`SPEC-finanzas§asesor-A9`, FC-Entry 079).
//
// Vive SÓLO en la memoria del proceso de la app: un Map de id aleatorio de 128 bits → vueltas. Este
// archivo no importa nada que toque el disco, y por eso cerrar la app (o reiniciarla) lo borra. Las
// respuestas se guardan COMO LAS DIO EL MODELO, con seudónimos: los nombres reales se ponen al dibujar,
// así que lo que sale de nuevo por stdin nunca los lleva.

import { randomBytes } from "node:crypto";

export const MAX_VUELTAS = 6;
/** Tope del hilo entero (preguntas + respuestas + la pregunta nueva): pasar de aquí abre un hilo nuevo. */
export const MAX_CARACTERES_DEL_HILO = 8000;
/** Una hora (3 600 000 ms) sin uso. */
export const VIDA_SIN_USO_MS = 3_600_000;
/** Cuántos hilos caben a la vez: el menos usado se va primero (tocar un hilo lo pasa al final del Map). */
export const MAX_HILOS = 20;

const ID = /^[0-9a-f]{32}$/;
export const esIdDeHilo = (x) => typeof x === "string" && ID.test(x);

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
    leer(clave) {
      purgar();
      const h = esIdDeHilo(clave) ? hilos.get(clave) : null;
      if (!h) return null;
      h.uso = ahora();
      hilos.delete(clave); hilos.set(clave, h);
      return h.vueltas.map((v) => ({ ...v }));
    },
    /** Abre un hilo vacío con id nuevo. */
    abrir() {
      purgar();
      while (hilos.size >= MAX_HILOS) hilos.delete(hilos.keys().next().value);
      const clave = id();
      hilos.set(clave, { vueltas: [], uso: ahora() });
      return clave;
    },
    /** `junta` (su fecha) marca la vuelta que vino de la junta guardada (FC-Entry 081): sólo la pantalla la lee; no sale por stdin. */
    agregar(clave, vuelta) {
      const h = hilos.get(clave);
      if (!h) return false;
      h.vueltas.push({ pregunta: vuelta.pregunta, respuesta: vuelta.respuesta, ...(vuelta.junta ? { junta: vuelta.junta } : {}) });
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
