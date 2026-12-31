// The bridge's four taps from «Tus tarjetas» (FC-Entry 152). Each runs under this household's write lock (its route ends in
// «Guardar»), asks the parents' installation at most once through its own command, and answers on the cards with what was
// done in words, or with the closed reason in words when nothing was.
import { RUTAS } from "../contrato.mjs";
import { mandar, confirmarPago, noEsPago, actualizar } from "../../acciones/puente.mjs";
import { palabrasDelPuente } from "../../puente-contrato.mjs";
import { personaDePeticion } from "../hogar-de-tarjetas.mjs";
import { opcionesDelPuente } from "../puente-tarjetas.mjs";
import { pesos } from "../../pesos.mjs";
import { dibujarTarjetas } from "./tarjetas.mjs";

const monto = (c) => pesos(c, { formato: "pago" });
const contado = (r) => (r.estado === "anotado" ? r.parte : r.centavos);

const ACUSES = Object.freeze({
  mandar: (r) => `Lo mandé al hogar de tus padres${r.hermano ? ` a nombre de ${r.hermano}` : ""}: tu parte es ${monto(r.parte)} de ${monto(r.centavos)}, y es lo que cuenta en tu gasto.`,
  pago: (r) => `Confirmado: es el pago de ${r.nombre} por ${monto(r.centavos)}. Queda como «Pago de un familiar» y no cuenta como ingreso.`,
  noEsPago: (r) => `Anotado aquí: no es un pago de ${r.nombre}. No se mandó nada al hogar de tus padres.`,
  parte: (r) => `Actualizado: en tu gasto ahora cuenta ${monto(contado(r))}.`,
});

/** One tap: only the administrator, the person linked in both households; a second administrator of this household is not. */
function tocar(acto, acuse) {
  return async (insumos, { cuerpo = {}, ctx, hoy }) => {
    if (personaDePeticion(ctx) !== "titular") return dibujarTarjetas(ctx, hoy, { insumos, acuse: palabrasDelPuente("solo-quien-administra") }, 403);
    const ahora = (ctx.ahora instanceof Date ? ctx.ahora : new Date()).toISOString();
    const r = await acto({ ...opcionesDelPuente(ctx, insumos), ahora }, cuerpo);
    return dibujarTarjetas(ctx, hoy, { insumos, acuse: r.ok ? acuse(r) : palabrasDelPuente(r.motivo) }, r.ok ? 200 : 409);
  };
}

export const RUTEO_PUENTE = Object.freeze({
  [`POST ${RUTAS.puenteMandarGuardar}`]: tocar(mandar, ACUSES.mandar),
  [`POST ${RUTAS.puentePagoGuardar}`]: tocar(confirmarPago, ACUSES.pago),
  [`POST ${RUTAS.puenteNoEsPagoGuardar}`]: tocar(noEsPago, ACUSES.noEsPago),
  [`POST ${RUTAS.puenteParteGuardar}`]: tocar(actualizar, ACUSES.parte),
});
