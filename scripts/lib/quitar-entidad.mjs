// quitar-entidad — el PLAN de quitar una tarjeta del modelo del hogar (recibo 0252). PURO: no
// lee el store ni el ledger; recibe las sesiones y lo que el ledger tiene colgado de la tarjeta
// (`insumosDeQuitarTarjeta`, ledger.mjs) y decide.
//
// POR QUÉ HACE FALTA UN PLAN Y NO UN `DELETE`. El modelo es una MATERIALIZACIÓN del store
// (`estadoVigente` → `proyectarEntidades` → `persistirModelo`, que borra y re-inserta todo). Una
// fila borrada del ledger la resucita la próxima re-proyección; una línea borrada del store rompe
// la disciplina append-only. Quitar es OTRO EVENTO: una sesión de BAJA (`crearSesionDeBaja`) que
// `estadoVigente` aplica en orden. Antes de escribirla, este plan SIMULA la re-proyección con y
// sin la baja y exige que la ÚNICA diferencia sea la tarjeta pedida.
//
// DOS RETIROS NO SON LA MISMA COSA: `retirar` (entidad_retirada) deja la tarjeta en el modelo y
// sólo la esconde de las herramientas — reversible, para una tarjeta REAL que se canceló. Quitar
// la SACA del modelo: es para lo que nunca debió entrar (un registro de prueba). Por eso es más
// estricto: si algo del mundo real cuelga de ella (estados, aserciones, movimientos, una
// declaración del capitán), se NIEGA y lo nombra — eso es una tarjeta, no un residuo.
//
// LEAK-SAFE: etiquetas, nombres de campo, fuentes, ids de sesión y CONTEOS. Jamás un valor.

import { estadoVigente, crearSesionDeBaja } from "./onboarding-sesion.mjs";
import { proyectarEntidades, parseSlotEntidad } from "./onboarding-proyeccion.mjs";
import { etiquetasEquivalentes } from "./identidad-entidad.mjs";

// Las listas de la proyección que NO son la tarjeta: la baja no puede mover ni una de ellas.
const OTRAS_LISTAS = ["participantes", "prestamos", "metas", "cuentas", "gastosFijos", "eventos", "ingresos", "prestaciones"];

/** Glosa de cada negativa: qué significa y por dónde se sale. */
export const GLOSA_DE_QUITAR = {
  "etiqueta-requerida": "--etiqueta <nombre> — la etiqueta EXACTA de la tarjeta, como la imprime el modelo.",
  "etiqueta-inexistente": "no hay una tarjeta con esa etiqueta ni en el modelo ni en el store (¿mal escrita?).",
  "no-sale-del-store": "la tarjeta está en el ledger pero el store no la produce: este --store no es el que materializó ese ledger. Quitar por el store no la tocaría.",
  "modelo-desincronizado": "el store tiene cambios que el ledger todavía no materializó, y re-proyectar para quitar ésta los aplicaría también. Materialízalos primero (node scripts/onboarding-modelo.mjs) y repite.",
  "desfase-no-medido": "no se midió si el ledger es lo que el store proyecta; sin esa medición no se escribe.",
  "tiene-documentos-ligados": "hay estados de cuenta, aserciones o movimientos con la institución de esta tarjeta: no es un registro de prueba. Si se canceló, usa `retirar` (reversible).",
  "tiene-declaraciones": "hay declaraciones del capitán (diferido/parcialidad) sobre esta tarjeta: quitarla las dejaría hablando de nada.",
  "reloj-anterior-al-store": "la baja se fecharía antes de la última sesión del store y no apagaría lo que viene después. Revisa el reloj de la máquina.",
  "baja-tocaria-otras-entidades": "simulada, la baja cambia algo más que esta tarjeta. No se escribe: es un defecto, no una decisión.",
};

// Una lista de la proyección, en forma CANÓNICA (por etiqueta, claves ordenadas): compara los
// VALORES de cada entidad, no sólo sus nombres. Sólo se compara; nunca se imprime.
const canonica = (xs) => JSON.stringify((xs || [])
  .map((x) => Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))))
  .sort((a, b) => String(a.etiqueta).localeCompare(String(b.etiqueta))));

/**
 * @param {{etiqueta:string, sesiones:object[], ledger:ReturnType<import("./ledger.mjs").insumosDeQuitarTarjeta>,
 *   desfase:object[], generadoEn:string, hash?:string}} p
 *   `desfase` es `desfaseDelModelo(db, proyección de hoy)`: lo que re-proyectar movería HOY.
 *   `generadoEn` es la fecha con la que se va a ESCRIBIR la baja (ISO), y tiene que ser posterior
 *   a toda sesión del store.
 * @returns {{ok:false, motivo:string, detalle?:object} | {ok:true, etiquetas:string[], instituciones:string[],
 *   slots:{campos:string[], n:number, sesiones:string[]}, verificaciones:object[], retiradas:string[],
 *   snapshots:number, conteos:{antes:number, despues:number}, baja:object}}
 */
export function planDeQuitarTarjeta({ etiqueta, sesiones = [], ledger, desfase, generadoEn, hash = "quitar" }) {
  const pedida = String(etiqueta ?? "").trim();
  if (pedida === "") return { ok: false, motivo: "etiqueta-requerida" };
  // La baja sólo apaga lo ANTERIOR a ella (`estadoVigente` ordena por `generado_en`). Fechada
  // antes de la última sesión del store no apagaría lo de después: se niega por su nombre en vez
  // de dejar que la simulación lo diga con el motivo de otro defecto.
  const ultima = sesiones.map((s) => String(s.generado_en)).sort().at(-1);
  if (typeof generadoEn !== "string" || (ultima != null && generadoEn <= ultima)) {
    return { ok: false, motivo: "reloj-anterior-al-store" };
  }
  const equiv = (e) => etiquetasEquivalentes(e, pedida);

  const antes = proyectarEntidades(estadoVigente(sesiones));
  const delStore = antes.tarjetas.filter((t) => equiv(t.etiqueta)).map((t) => t.etiqueta);
  const enLedger = ledger.mias.map((t) => t.etiqueta);
  if (delStore.length === 0 && enLedger.length === 0) {
    return { ok: false, motivo: "etiqueta-inexistente", detalle: { tarjetas: [...ledger.tarjetas].sort() } };
  }
  if (delStore.length === 0) return { ok: false, motivo: "no-sale-del-store", detalle: { etiquetas: enLedger } };
  // Re-proyectar aplica TODO lo pendiente del store, no sólo la baja. Si el ledger ya no es lo
  // que el store proyecta, quitar movería otras entidades además de ésta: se niega y se NOMBRA
  // qué está pendiente. Sin la medición no hay vía libre (fail-closed).
  if (!Array.isArray(desfase)) return { ok: false, motivo: "desfase-no-medido" };
  if (desfase.length) return { ok: false, motivo: "modelo-desincronizado", detalle: { desfase } };

  const { documentos } = ledger;
  if (documentos.estados + documentos.aserciones + documentos.transacciones > 0) {
    return { ok: false, motivo: "tiene-documentos-ligados", detalle: { instituciones: ledger.instituciones, ...documentos } };
  }
  if (ledger.declaraciones > 0) return { ok: false, motivo: "tiene-declaraciones", detalle: { declaraciones: ledger.declaraciones } };

  // La baja se SIMULA: la re-proyección con ella tiene que ser la de hoy menos ESTA tarjeta, y
  // nada más. Es la prueba de que el evento que se va a escribir hace lo que dice.
  const baja = crearSesionDeBaja(hash, [{ entidad: "tarjeta", etiqueta: delStore[0] }], generadoEn);
  const despues = proyectarEntidades(estadoVigente([...sesiones, baja]));
  const esperado = antes.tarjetas.filter((t) => !equiv(t.etiqueta));
  const intactas = OTRAS_LISTAS.every((k) => canonica(antes[k]) === canonica(despues[k]))
    && canonica([antes.perfil]) === canonica([despues.perfil]);
  if (canonica(despues.tarjetas) !== canonica(esperado) || !intactas) {
    return { ok: false, motivo: "baja-tocaria-otras-entidades" };
  }

  // Qué slots del store deja de leer la baja, y de qué sesiones venían (la historia que queda).
  const campos = new Set();
  const deSesiones = new Set();
  let n = 0;
  for (const s of sesiones) {
    if (s.revocada) continue;
    for (const slot of Object.keys(s.respuestas || {})) {
      const p = parseSlotEntidad(slot);
      if (p && p.entidad === "tarjeta" && equiv(p.etiqueta)) { campos.add(p.campo); deSesiones.add(s.sesion_id); n++; }
    }
  }

  return {
    ok: true,
    etiquetas: [...new Set([...delStore, ...enLedger])],
    instituciones: ledger.instituciones,
    slots: { campos: [...campos].sort(), n, sesiones: [...deSesiones] },
    verificaciones: ledger.verificaciones,
    retiradas: ledger.retiradas,
    snapshots: ledger.snapshots,
    conteos: { antes: antes.tarjetas.length, despues: despues.tarjetas.length },
    baja,
  };
}
