// The act behind «Paquete para tu contador» (FC-Entry 100): what the page shows for a year and a person, in counts, and
// why nothing can be saved when it cannot. It only reads; saving is the window's, through `datos contador`.
import { vistaPreviaDelPaquete } from "../paquete-contador-disco.mjs";

/** Why nothing can be saved for this choice, or null when the save link can be offered. */
function motivoDe(v) {
  if (!v.ok) return v.motivo;
  if (!v.personas.length) return "sin-personas";
  if (!v.anios.length) return "sin-movimientos";
  if (v.anioPedido !== null && v.anio === null) return "anio-desconocido";
  if (v.personaPedida !== null && v.persona === null) return "persona-desconocida";
  return v.resumen?.cuentas ? null : "sin-cuentas";
}

/** The page's state for the requested year and person (null asks for the defaults). */
function ver({ db, raiz, hoy, anio = null, persona = null, porDefecto = null, categorizacion = {} }) {
  const v = vistaPreviaDelPaquete({ db, raiz, hoy, anio, persona, porDefecto, categorizacion });
  return v.ok
    ? { motivo: motivoDe(v), personas: v.personas, anios: v.anios, anio: v.anio, persona: v.persona, resumen: v.resumen }
    : { motivo: motivoDe(v), personas: [], anios: [], anio: null, persona: null, resumen: null };
}

export const contador = Object.freeze({ ver });
