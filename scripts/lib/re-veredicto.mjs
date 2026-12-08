// re-veredicto — SPEC-F2§B10 (fork A1 live): re-etiqueta el veredicto de un mes YA ingerido SIN
// re-ingerir. Cuando cambia la LÓGICA de veredicto (A1: gate exacto) pero el EXTRACT es idéntico al
// bendecido, el mes pasa de `ok`↔`descuadre-explicable` sin tocar movimientos ni saldos.
//
// Núcleo PURO acá (decisión + evaluación de regresión). La extracción, el candado y el upsert los
// orquesta el CLI (scripts/re-veredicto.mjs), que corre el titular en su Mac (escribe ⇒ el puente aborta).
//
// CONTRATO (firmado por el dueño, 2026-08-12) — tres guardas conjuntivas, EN ORDEN:
//   (a) REGRESIÓN §B1 VERDE: el extract fresco == el bendecido. Si NO hay bendecido ⇒ `sin-bendecir`;
//       si DIVERGE ⇒ `extract-cambio`. Un extract que cambió NO es un re-veredicto: es una RE-INGESTA
//       (movimientos nuevos) y va por su propio camino (--reingerir, diferido). Fail-closed.
//   (b) CANDADO: mes congelado ⇒ RECHAZA. Responde en código la pregunta del dueño: el candado NO
//       permite la transición explicable→OK — exige descongelar EXPLÍCITO primero (F1§C1).
//   (c) el veredicto recomputado no puede ser `bloquea` (identidad rota / descuadre mudo): no se
//       persiste una etiqueta que el propio §B10 rechaza.

import { comparar } from "./regresion-estados.mjs";

/**
 * Guarda (a) — evalúa la regresión del archivo: extract fresco vs bendecido. LEAK-SAFE (la
 * comparación de §B1 sólo devuelve conteos/ordinales/nombres de campo).
 * @param {object} extractoFresco  construirExtracto(...) del re-extraído AHORA
 * @param {object|null} bendecido  el extract bendecido parseado (o null si no existe el archivo)
 * @returns {{verde:boolean, motivo?:string, cmp?:object}}
 */
export function evaluarRegresion(extractoFresco, bendecido) {
  if (bendecido == null) return { verde: false, motivo: "sin-bendecir" }; // ciego ≠ verde (§B1)
  const cmp = comparar(bendecido, extractoFresco);
  if (!cmp.ok) return { verde: false, motivo: "extract-cambio", cmp }; // eso es RE-INGESTA, no re-veredicto
  return { verde: true, cmp };
}

/**
 * La decisión de re-veredicto. Tres guardas conjuntivas en orden (candado → regresión → veredicto).
 * @param {{congelado:boolean, regresion:{verde:boolean,motivo?:string}, veredicto:{veredicto:string}}} o
 * @returns {{accion:'upsert'|'rechaza', motivo?:string, veredicto?:object}}
 */
export function decidirReVeredicto({ congelado, regresion, veredicto } = {}) {
  if (congelado) return { accion: "rechaza", motivo: "mes-congelado" };
  if (!regresion || !regresion.verde) return { accion: "rechaza", motivo: `regresion-${regresion?.motivo || "no-verde"}` };
  if (!veredicto || veredicto.veredicto === "bloquea") return { accion: "rechaza", motivo: `veredicto-${veredicto?.motivo || "bloquea"}` };
  return { accion: "upsert", veredicto };
}
