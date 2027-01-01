import { RUTAS } from "../contrato.mjs";
import { fijarMontosOcultos } from "../../acciones/montos.mjs";
import { destinoDeVuelta } from "../montos-ocultos.mjs";
import { hueco, rechazo } from "./comun.mjs";
import { inicioDelHogar } from "./libro.mjs";

// «Ocultar montos»: the control of the top bar. It answers 303 to the page the person was on. `conocidas` is injected
// by the dispatcher because the list of routes is built from the table this one joins.
function cambiar(_ins, { cuerpo, ctx, conocidas }) {
  if (cuerpo?.ocultar !== "1" && cuerpo?.ocultar !== "0") return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!fijarMontosOcultos(ctx, cuerpo.ocultar === "1")) {
    const sinLugar = ctx.via === "hogar" || typeof ctx.rutas?.ocultarMontos !== "string";
    return rechazo("No se pudo cambiar", [hueco(sinLugar ? "montos-sin-lugar" : "montos-no-guardado")], 409);
  }
  return { codigo: 303, tipo: "text/html; charset=utf-8", cuerpo: "", cabeceras: { location: destinoDeVuelta(cuerpo.volver, conocidas, inicioDelHogar(ctx)) } };
}

export const RUTEO_MONTOS = Object.freeze({ [`POST ${RUTAS.montos}`]: cambiar });
