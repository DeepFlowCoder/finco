// onboarding-guia — validación de la guía de entrevista (SPEC-onboarding§guia).
//
// La guía (onboarding/guia.json, trackeada) define las preguntas del asesor y el `slot`
// del modelo que cada una llena — es el schema que el intake determinista completará.
// Funciones puras → node-testables. Sin red (pasa la auditoría de §privacy-onboarding§1b).
// LEAK-SAFE: errores = categorías, nunca el valor.

// Tipos de RESPUESTA escalar. `dia` (1-31) y `entidad` (v2) se agregan; `entidad` lleva subcampos.
const TIPOS = new Set(["texto", "numero", "monto", "fecha", "dia", "lista", "booleano", "seleccion", "entidad"]);
// Tipos válidos para un subcampo de entidad (no puede anidar otra entidad).
const TIPOS_SUBCAMPO = new Set(["texto", "numero", "monto", "fecha", "dia", "seleccion"]);

/**
 * Valida la forma de la guía. Fail-closed. Leak-safe. v2: una pregunta `tipo:"entidad"` debe
 * declarar `entidad` (nombre) + `subcampos[]` tipados (etiqueta = clave; gramática
 * `entidad[<etiqueta>].<campo> = valor`).
 * @returns {{ok:boolean, errores:string[]}}
 */
export function validarGuia(guia) {
  const errores = [];
  if (!guia || !Array.isArray(guia.areas) || guia.areas.length === 0) {
    return { ok: false, errores: ["areas-ausentes"] };
  }
  const idsPregunta = new Set();
  const slots = new Set();
  for (const area of guia.areas) {
    if (!area || typeof area.id !== "string" || area.id.trim() === "") errores.push("area-id-ausente");
    if (!area || typeof area.titulo !== "string" || area.titulo.trim() === "") errores.push("area-titulo-ausente");
    if (!area || !Array.isArray(area.preguntas) || area.preguntas.length === 0) {
      errores.push("area-sin-preguntas");
      continue;
    }
    for (const p of area.preguntas) {
      if (!p || typeof p.id !== "string" || p.id.trim() === "") { errores.push("pregunta-id-ausente"); continue; }
      if (idsPregunta.has(p.id)) errores.push("pregunta-id-duplicado");
      idsPregunta.add(p.id);
      if (typeof p.texto !== "string" || p.texto.trim() === "") errores.push("pregunta-texto-ausente");
      if (typeof p.slot !== "string" || p.slot.trim() === "") errores.push("pregunta-slot-ausente");
      else slots.add(p.slot);
      if (!TIPOS.has(p.tipo)) errores.push("pregunta-tipo-invalido");
      if (typeof p.requerido !== "boolean") errores.push("pregunta-requerido-no-booleano");
      if (p.tipo === "entidad") {
        if (typeof p.entidad !== "string" || p.entidad.trim() === "") errores.push("entidad-nombre-ausente");
        if (!Array.isArray(p.subcampos) || p.subcampos.length === 0) errores.push("entidad-sin-subcampos");
        else for (const sc of p.subcampos) {
          if (!sc || typeof sc.campo !== "string" || sc.campo.trim() === "") errores.push("subcampo-nombre-ausente");
          if (!sc || !TIPOS_SUBCAMPO.has(sc.tipo)) errores.push("subcampo-tipo-invalido");
          if (!sc || typeof sc.requerido !== "boolean") errores.push("subcampo-requerido-no-booleano");
        }
      }
    }
  }
  return { ok: errores.length === 0, errores: [...new Set(errores)] };
}

/**
 * Descriptores de entidad de la guía v2: `entidad → {subcampos:{campo→{tipo,requerido}}, pregunta}`.
 * El intake y la proyección los usan para tipar los slots keyed `entidad[etiqueta].campo`.
 * @returns {Object<string,{subcampos:Object, requeridos:string[]}>}
 */
export function entidadesDeGuia(guia) {
  const out = {};
  for (const area of guia.areas || []) {
    for (const p of area.preguntas || []) {
      if (p.tipo !== "entidad" || typeof p.entidad !== "string") continue;
      const subcampos = {};
      const requeridos = [];
      for (const sc of p.subcampos || []) {
        subcampos[sc.campo] = { tipo: sc.tipo, requerido: !!sc.requerido };
        if (sc.requerido) requeridos.push(sc.campo);
      }
      out[p.entidad] = { subcampos, requeridos, pregunta: p.id };
    }
  }
  return out;
}

/**
 * Aplana la guía a la lista de slots (el schema que el intake llena).
 * @returns {Array<{slot,tipo,requerido,area,pregunta}>}
 */
export function slotsDeGuia(guia) {
  const out = [];
  for (const area of guia.areas || []) {
    for (const p of area.preguntas || []) {
      out.push({ slot: p.slot, tipo: p.tipo, requerido: !!p.requerido, area: area.id, pregunta: p.id });
    }
  }
  return out;
}

/** Slots obligatorios (los que el intake debe capturar o §fallback-manual completar). */
export function slotsObligatorios(guia) {
  return slotsDeGuia(guia).filter((s) => s.requerido).map((s) => s.slot);
}
