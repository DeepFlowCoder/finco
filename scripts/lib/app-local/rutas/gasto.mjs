import { RUTAS } from "../contrato.mjs";
import { gasto as actoGasto } from "../../acciones/gasto.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";

function verGasto(_ins, { consulta, ctx, hoy }) {
  const est = actoGasto.leer({ ...ctx.rutas, raiz: ctx.raiz ?? null }, { hoy, entrada: consulta ?? {} });
  if (!est.ok) return rechazo("No se pudo leer tu gasto", [hueco("gasto-ilegible", est.detalle ?? est.motivo)], 500);
  return dibujar(base("gasto", actoGasto.ver(est)));
}

// ── «SUSCRIPCIONES Y COMISIONES» (`SPEC-app-local§suscripciones`, PR 6) ─────────────────────────
//
// La MISMA forma de acto que las etiquetas, sobre el acto de PR 5 (`acciones/recurrentes`, envuelto
// por `acciones/suscripciones` para la pantalla): VER relee el libro (una apertura, sólo lectura) y
// los dos stores; SIMULAR no escribe y trae el efecto en el plan; GUARDAR vuelve a leer TODO, vuelve a
// simular el MISMO estado deseado y deja que el token y la huella digan si lo visto es lo que quedó.
// Cada cargo se contesta con tres radios `d.<ancla>`; una decisión huérfana se olvida con `q.<ancla>`.
// Ni una decisión se juzga acá: qué entra, qué niega el lote y qué cuesta lo dicen el acto y su juez.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_GASTO = Object.freeze({
  [`GET ${RUTAS.gasto}`]: verGasto,
});
