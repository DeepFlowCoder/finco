// The bridge's four taps from «Tus tarjetas» (FC-Entry 153). Each runs under this household's write lock (its route ends in
// «Guardar»), asks the parents' installation at most once through its own command, and answers on the cards with what was
// done in words, or with the closed reason in words when nothing was.
import { RUTAS } from "../contrato.mjs";
import { mandar, confirmarPago, noEsPago, actualizar } from "../../acciones/puente.mjs";
import { personaDePeticion } from "../hogar-de-tarjetas.mjs";
import { opcionesDelPuente, acuseDelPuente } from "../puente-tarjetas.mjs";
import { dibujarTarjetas } from "./tarjetas.mjs";

/** One tap: only the administrator, the person linked in both households; a second administrator of this household is not. */
function tocar(acto, toque) {
  return async (insumos, { cuerpo = {}, ctx, hoy }) => {
    if (personaDePeticion(ctx) !== "titular") return dibujarTarjetas(ctx, hoy, { insumos, acuse: acuseDelPuente(toque, { ok: false, motivo: "solo-quien-administra" }) }, 403);
    const ahora = (ctx.ahora instanceof Date ? ctx.ahora : new Date()).toISOString();
    const r = await acto({ ...opcionesDelPuente(ctx, insumos, hoy), ahora }, cuerpo);
    return dibujarTarjetas(ctx, hoy, { insumos, acuse: acuseDelPuente(toque, r) }, r.ok ? 200 : 409);
  };
}

export const RUTEO_PUENTE = Object.freeze({
  [`POST ${RUTAS.puenteMandarGuardar}`]: tocar(mandar, "mandar"),
  [`POST ${RUTAS.puentePagoGuardar}`]: tocar(confirmarPago, "pago"),
  [`POST ${RUTAS.puenteNoEsPagoGuardar}`]: tocar(noEsPago, "noEsPago"),
  [`POST ${RUTAS.puenteParteGuardar}`]: tocar(actualizar, "parte"),
});
