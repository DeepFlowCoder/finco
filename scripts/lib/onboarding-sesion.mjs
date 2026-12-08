// onboarding-sesion — sesiones de entrevista versionadas, append-only (SPEC-onboarding§sesion).
//
// Cada corrida del intake = una SESIÓN INMUTABLE (`sesion_id` = timestamp + hash del
// transcript). El estado vigente del hogar se DERIVA de la última sesión por slot; las previas
// nunca se sobrescriben (misma disciplina que los snapshots de §reconciliación). Idempotencia:
// re-correr sobre el MISMO transcript no crea sesión nueva (clave = hash).
//
// Funciones PURAS (sin red, sin I/O — el store lo maneja el CLI). LEAK-SAFE: las funciones
// devuelven estructura con respuestas (para el store gitignored); los conteos/ids son lo que
// el CLI reporta, nunca los valores.

import { parseSlotEntidad } from "./onboarding-proyeccion.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";

/** Construye el record de sesión inmutable. `respuestas` son sensibles → store gitignored. */
export function crearSesion(hash, respuestas, generadoEn, participante = null) {
  return {
    sesion_id: `${generadoEn}#${String(hash).slice(0, 12)}`,
    hash,
    generado_en: generadoEn,
    participante,        // quién condujo/aportó esta sesión (§consentimiento futuro)
    revocada: false,     // §consentimiento: una sesión revocada deja de derivar estado
    respuestas,
  };
}

/** ¿Ya existe una sesión con ese hash del transcript? (idempotencia). */
export function esDuplicada(hash, sesiones) {
  const h = String(hash);
  return (sesiones || []).some((s) => s.hash === h);
}

/**
 * Deriva el estado vigente: por slot, el valor de la última sesión (cronológica) NO revocada
 * que lo contiene. Append-only: no muta las sesiones.
 * @returns {Object} slot → valor vigente
 */
export function estadoVigente(sesiones) {
  const orden = [...(sesiones || [])].filter((s) => !s.revocada).sort((a, b) => String(a.generado_en).localeCompare(String(b.generado_en)));
  const vigente = {};
  for (const s of orden) {
    // La BAJA va antes que las respuestas de la MISMA sesión: lo que una sesión declara
    // sobrevive a lo que ella misma quita. Y sólo apaga lo ANTERIOR: un `set-*` posterior con
    // la misma etiqueta vuelve a crear la entidad, que es lo que significa re-darla de alta.
    for (const q of s.quitar || []) {
      const e = entidadQuitada(q);
      for (const slot of Object.keys(vigente)) {
        const p = parseSlotEntidad(slot);
        if (p && p.entidad === e.entidad && etiquetasEquivalentes(p.etiqueta, e.etiqueta)) delete vigente[slot];
      }
    }
    for (const [slot, valor] of Object.entries(s.respuestas || {})) vigente[slot] = valor;
  }
  return vigente;
}

/**
 * QUITAR una entidad del modelo sin reescribir el store (recibo 0252). El store es
 * APPEND-ONLY y el modelo se re-proyecta entero desde él, así que borrar la fila del ledger no
 * sirve —la próxima re-proyección la resucita— y borrar las líneas del store rompe la
 * disciplina que lo vuelve auditable. La baja es OTRO EVENTO: una sesión con `quitar`, que
 * `estadoVigente` aplica en su orden cronológico. La entidad deja de existir en el modelo y su
 * historia sigue en el store, legible.
 *
 * Una entrada de `quitar` mal formada LANZA: ignorarla dejaría la entidad viva diciendo que se
 * quitó, y aplicarla a medias sería adivinar qué quiso decir. La escribe un solo carril
 * (`onboarding-mantenimiento quitar-tarjeta`), que la valida con esta misma función.
 * @returns {{entidad:string, etiqueta:string}}
 */
export function entidadQuitada(q) {
  const entidad = q && typeof q.entidad === "string" ? q.entidad.trim() : "";
  const etiqueta = q && typeof q.etiqueta === "string" ? q.etiqueta.trim() : "";
  if (!/^[a-z_]+$/.test(entidad) || etiqueta === "") {
    throw new Error("estadoVigente: una baja (`quitar`) necesita entidad y etiqueta (fail-closed: no se adivina qué quitar)");
  }
  return { entidad, etiqueta };
}

/** El record de una BAJA: una sesión manual sin respuestas, con la entidad que se quita. */
export function crearSesionDeBaja(hash, quitar, generadoEn) {
  const lista = (quitar || []).map(entidadQuitada);
  if (lista.length === 0) throw new Error("crearSesionDeBaja: nada que quitar");
  return { ...crearSesion(hash, {}, generadoEn, null), manual: true, quitar: lista };
}
