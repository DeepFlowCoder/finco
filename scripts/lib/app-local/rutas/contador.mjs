// «Paquete para tu contador» (FC-Entry 100): the page where the person picks a year and a person and sees what the
// package would carry, in counts. Saving is the window's: its link runs `node scripts/datos.mjs contador`.
import { RUTAS } from "../contrato.mjs";
import { vistaPreviaDelPaquete } from "../../paquete-contador-disco.mjs";
import { base, dibujar } from "./comun.mjs";

const pedido = (consulta, k) => (typeof consulta?.[k] === "string" && consulta[k].trim() !== "" ? consulta[k].trim() : null);

/** Why nothing can be saved for this choice, or null when the save link can be offered. */
function motivoDe(v) {
  if (!v.ok) return v.motivo;
  if (!v.personas.length) return "sin-personas";
  if (!v.anios.length) return "sin-movimientos";
  if (v.anioPedido !== null && v.anio === null) return "anio-desconocido";
  if (v.personaPedida !== null && v.persona === null) return "persona-desconocida";
  return v.resumen?.cuentas ? null : "sin-cuentas";
}

function verContador(_ins, { consulta, ctx, hoy }) {
  const r = ctx.rutas;
  const v = vistaPreviaDelPaquete({
    db: r.db, raiz: ctx.raiz, hoy, anio: pedido(consulta, "anio"), persona: pedido(consulta, "persona"), porDefecto: ctx.persona?.nombre ?? null,
    categorizacion: r.taxonomia ? { taxonomyPath: r.taxonomia, localPath: r.local, storePath: r.store } : {},
  });
  const contador = v.ok
    ? { motivo: motivoDe(v), personas: v.personas, anios: v.anios, anio: v.anio, persona: v.persona, resumen: v.resumen }
    : { motivo: motivoDe(v), personas: [], anios: [], anio: null, persona: null, resumen: null };
  return dibujar(base("contador", { contador }));
}

/** The routing of this page: «method route» → who serves it. */
export const RUTEO_CONTADOR = Object.freeze({ [`GET ${RUTAS.registroContador}`]: verContador });
