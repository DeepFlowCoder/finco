// caja-chica — exención deliberada de tracking (SPEC-finanzas§caja-chica).
//
// Un monto mensual de caja chica que el titular decide NO trackear ni presupuestar. Se
// registra como DECISIÓN EXPLÍCITA (fail-open por diseño), no como hueco: el
// surfacing lo muestra como ESTADO ("exento por decisión explícita"), no como
// ausencia. Funciones puras → node-testables.
//
// FRONTERA DURA (el punto de la cláusula, HORNEADA en test): el fail-open aplica
// SÓLO a presupuesto/tracking — **NUNCA a privacidad**. `aplicaExencion('privacidad')`
// devuelve false SIEMPRE. La caja chica NO es un bypass del gate §1: cualquier dato
// que se trackee sigue pasando el recognizer de PII. Si alguien debilita esta
// frontera, el test `FRONTERA DURA` falla.
//
// PRIVACIDAD: el MONTO real vive en un store gitignored bajo `data/` — nunca
// trackeado (igual que los targets de presupuesto). Fixtures/tests usan montos
// SINTÉTICOS.

import { parseAmountToCentavos } from "./ingesta.mjs";

// Contextos donde la exención SÍ aplica (fail-open deliberado).
const CONTEXTOS_EXENTABLES = new Set(["presupuesto", "tracking"]);

/**
 * Frontera dura de la cláusula. `privacidad` NUNCA es exentable (la caja chica no
 * es un bypass del gate §1). Cualquier otro contexto no-exentable → false.
 */
export function aplicaExencion(contexto) {
  if (contexto === "privacidad") return false; // NUNCA — frontera dura
  return CONTEXTOS_EXENTABLES.has(contexto);
}

/** Parsea un monto en MXN a centavos (reusa el parser del ledger). */
export function parseMontoMXN(raw) {
  return parseAmountToCentavos(raw);
}

/** Valida la config de caja chica. Requerido: `monto_centavos` entero > 0. Leak-safe. */
export function validarCajaChica(c) {
  const errores = [];
  if (!c || !Number.isInteger(c.monto_centavos)) errores.push("monto-ausente-o-no-entero");
  else if (c.monto_centavos <= 0) errores.push("monto-no-positivo");
  return { ok: errores.length === 0, errores };
}

/** Construye la config (inmutable). `declarado_en` lo estampa el llamador. */
export function declararCajaChica({ monto_centavos, nota }, declaradoEn) {
  const c = { monto_centavos, periodicidad: "mensual", nota: nota && nota !== "" ? nota : null, declarado_en: declaradoEn };
  const v = validarCajaChica(c);
  if (!v.ok) throw new Error(`caja-chica-invalida: [${v.errores.join(",")}]`);
  return c;
}

/**
 * Estado para surfacing. Muestra la exención como ESTADO explícito, no como
 * ausencia — la distinción es el punto de la cláusula.
 * @returns {{declarada:boolean, estado:string, monto_centavos?:number}}
 */
export function estadoCajaChica(config) {
  if (!config) return { declarada: false, estado: "no-declarada" };
  return {
    declarada: true,
    estado: "exento-por-decision-explicita",
    monto_centavos: config.monto_centavos,
    periodicidad: config.periodicidad ?? "mensual",
    declarado_en: config.declarado_en ?? null,
    nota: config.nota ?? null,
  };
}
