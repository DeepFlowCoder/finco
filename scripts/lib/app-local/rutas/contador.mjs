// «Paquete para tu contador» (FC-Entry 100): the page where the person picks a year and a person and sees what the
// package would carry, in counts. Saving is the window's: its link runs `node scripts/datos.mjs contador`.
import { RUTAS } from "../contrato.mjs";
import { contador as actoContador } from "../../acciones/contador.mjs";
import { base, dibujar } from "./comun.mjs";

const pedido = (consulta, k) => (typeof consulta?.[k] === "string" && consulta[k].trim() !== "" ? consulta[k].trim() : null);

function verContador(_ins, { consulta, ctx, hoy }) {
  const r = ctx.rutas;
  const contador = actoContador.ver({
    db: r.db, raiz: ctx.raiz, hoy, anio: pedido(consulta, "anio"), persona: pedido(consulta, "persona"), porDefecto: ctx.persona?.nombre ?? null,
    categorizacion: r.taxonomia ? { taxonomyPath: r.taxonomia, localPath: r.local, storePath: r.store } : {},
  });
  return dibujar(base("contador", { contador }));
}

/** The routing of this page: «method route» → who serves it. */
export const RUTEO_CONTADOR = Object.freeze({ [`GET ${RUTAS.registroContador}`]: verContador });
