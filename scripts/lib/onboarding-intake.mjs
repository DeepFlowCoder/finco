// onboarding-intake — intake guiado determinista v2 (SPEC-onboarding§intake, §captura texto).
//
// Fase 1 SIN LLM: toma un transcript ESTRUCTURADO (`slot = valor`, una línea por respuesta;
// # comentario) y lo valida contra la guía. v2 agrega: (a) validación por TIPO de respuesta
// (monto/día/fecha/selección…); (b) slots de ENTIDAD keyed `entidad[etiqueta].campo`;
// (c) slot-repetido = RECHAZO (antes last-wins silencioso); (d) `slot =` vacío = TOMBSTONE de
// slot opcional; (e) los 7 slots escalares tarjeta.* v1 → `slot-deprecado` (no se aceptan).
//
// PRIVACIDAD: función PURA, sin red — corre VERDE bajo `conRedEnvenenada`. No importa red.
// LEAK-SAFE: faltantes/desconocidos/deprecados/repetidos = SLOT-IDS; invalidos = {slot, motivo};
// NUNCA el valor.

import { createHash } from "node:crypto";
import { slotsDeGuia, entidadesDeGuia } from "./onboarding-guia.mjs";
import { parseSlotEntidad, SLOTS_DEPRECADOS } from "./onboarding-proyeccion.mjs";
import { parseAmountToCentavos } from "./ingesta.mjs";

const RE_FECHA = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const VALIDADORES = {
  monto: (v) => parseAmountToCentavos(v) != null,
  dia: (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 31; },
  fecha: (v) => RE_FECHA.test(v),
  numero: (v) => Number.isInteger(Number(v)),
  seleccion: (v, ctx) => ctx.participantes.has(v) || v === "mancomunada",
  texto: (v) => String(v).trim() !== "",
  lista: () => true,
};

/**
 * Parsea el transcript a `{slots, repetidos, tombstones}`. Detecta slots repetidos (antes
 * last-wins silencioso) y `slot =` vacío (tombstone). Ignora comentarios/blancos.
 * @returns {{slots:Object, repetidos:string[], tombstones:string[]}}
 */
export function parseTranscript(texto) {
  const slots = {};
  const vistos = new Set();
  const repetidos = new Set();
  const tombstones = new Set();
  for (const raw of String(texto).split(/\r?\n/)) {
    const l = raw.trim();
    if (l === "" || l.startsWith("#")) continue;
    const i = l.indexOf("=");
    if (i < 0) continue;
    const slot = l.slice(0, i).trim();
    if (!slot) continue;
    const valor = l.slice(i + 1).trim();
    if (vistos.has(slot)) repetidos.add(slot);
    vistos.add(slot);
    if (valor === "") tombstones.add(slot);
    slots[slot] = valor;
  }
  return { slots, repetidos: [...repetidos], tombstones: [...tombstones] };
}

/** Hash del transcript (clave de idempotencia de la sesión). */
export function sesionHash(texto) {
  return createHash("sha256").update(String(texto)).digest("hex");
}

/**
 * Valida el transcript contra la guía v2. Fail-closed. Leak-safe.
 * @returns {{ok, respuestas, faltantes, desconocidos, deprecados, repetidos, invalidos, tombstones, hash}}
 */
export function intake(texto, guia) {
  const { slots, repetidos, tombstones } = parseTranscript(texto);
  const entidades = entidadesDeGuia(guia);
  const escalares = new Map(
    slotsDeGuia(guia).filter((s) => s.tipo !== "entidad").map((s) => [s.slot, s]),
  );

  // Contexto para `seleccion`: etiquetas de participante declaradas en ESTE transcript.
  const participantes = new Set();
  for (const slot of Object.keys(slots)) {
    const pe = parseSlotEntidad(slot);
    if (pe && pe.entidad === "participante") participantes.add(pe.etiqueta);
  }
  const ctx = { participantes };

  const respuestas = {};
  const desconocidos = [];
  const deprecados = [];
  const invalidos = [];

  const valida = (tipo, valor) => (VALIDADORES[tipo] ? VALIDADORES[tipo](valor, ctx) : true);

  for (const [slot, valor] of Object.entries(slots)) {
    if (SLOTS_DEPRECADOS.has(slot)) { deprecados.push(slot); continue; }
    const esTombstone = tombstones.includes(slot);
    // Slot escalar de la guía.
    if (escalares.has(slot)) {
      const def = escalares.get(slot);
      if (esTombstone) { if (!def.requerido) respuestas[slot] = ""; else invalidos.push({ slot, motivo: "requerido-vacio" }); continue; }
      if (!valida(def.tipo, valor)) { invalidos.push({ slot, motivo: `${def.tipo}-invalido` }); continue; }
      respuestas[slot] = valor;
      continue;
    }
    // Slot de entidad keyed.
    const pe = parseSlotEntidad(slot);
    if (pe && entidades[pe.entidad] && entidades[pe.entidad].subcampos[pe.campo]) {
      const scDef = entidades[pe.entidad].subcampos[pe.campo];
      if (esTombstone) { if (!scDef.requerido) respuestas[slot] = ""; else invalidos.push({ slot, motivo: "requerido-vacio" }); continue; }
      if (!valida(scDef.tipo, valor)) { invalidos.push({ slot, motivo: `${scDef.tipo}-invalido` }); continue; }
      respuestas[slot] = valor;
      continue;
    }
    desconocidos.push(slot);
  }

  // Faltantes: escalares requeridos ausentes + subcampos requeridos de cada instancia presente.
  const faltantes = [];
  for (const [slot, def] of escalares) {
    if (def.requerido && (respuestas[slot] == null || respuestas[slot] === "")) faltantes.push(slot);
  }
  const instancias = {};
  for (const slot of Object.keys(respuestas)) {
    const pe = parseSlotEntidad(slot);
    if (pe && entidades[pe.entidad]) (instancias[pe.entidad] = instancias[pe.entidad] || new Set()).add(pe.etiqueta);
  }
  for (const [ent, etiquetas] of Object.entries(instancias)) {
    for (const et of etiquetas) {
      for (const campo of entidades[ent].requeridos) {
        const s = `${ent}[${et}].${campo}`;
        if (respuestas[s] == null || respuestas[s] === "") faltantes.push(s);
      }
    }
  }

  const ok =
    faltantes.length === 0 && desconocidos.length === 0 && deprecados.length === 0 &&
    repetidos.length === 0 && invalidos.length === 0;
  return { ok, respuestas, faltantes, desconocidos, deprecados, repetidos, invalidos, tombstones, hash: sesionHash(texto) };
}
