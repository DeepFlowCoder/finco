// app-local/rutas/presupuesto — «Tu presupuesto»: mirar y los LÍMITES por categoría (FC-Entry 056 y
// 057; pieza 2 del plan del presupuesto).
//
// El MISMO acto que la terminal (`acciones/limites.mjs`) y la MISMA puerta de escritura (`set-declaracion
// --clase limite-categoria`, el monto por STDIN). Simular no escribe; guardar vuelve a leer TODO,
// vuelve a simular el MISMO pedido (op, categoría y monto del formulario) y compara el token: si el
// libro cambió en el medio, 409 `simulacion-caducada` y nada escrito.

import { RUTAS } from "../contrato.mjs";
import { presupuesto as actoPresupuesto } from "../../acciones/presupuesto.mjs";
import { limites as actoLimites } from "../../acciones/limites.mjs";
import { asentarPreparados } from "../../acciones/preparados.mjs";
import { textoDeLimites } from "../pantallas/presupuesto.mjs";
import { nombreDeCategoria } from "../pantallas/marco.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";

const rutasDe = (ctx) => ({ ...ctx.rutas, raiz: ctx.raiz ?? null });
const OPS = new Set(["poner", "propuesta", "todas"]);

/** El pedido del formulario: sólo lo que el acto lee, como texto. */
const pedidoDe = (cuerpo) => ({ op: String(cuerpo.op ?? ""), categoria: String(cuerpo.categoria ?? ""), monto: String(cuerpo.monto ?? "") });

/** La página con lo que traiga el acto: su simulación, su acuse o sus huecos. */
function dibujarPresupuesto(est, { simulacion = null, acuse = null, huecos = [] } = {}, codigo = 200) {
  return dibujar(base("presupuesto", { ...actoPresupuesto.ver(est), ...(simulacion ? { simulacion } : {}), acuse, huecos }), codigo);
}

/** La negativa que no es del pedido (el modelo no se pudo armar) va también arriba, como hueco. */
const huecosDe = (plan) => (plan.ok || plan.motivo === "limite-rechazado" ? [] : [hueco(plan.motivo, plan.detalle ?? null)]);

/** La simulación como la dibuja la página: el plan, o cada error con su glosa (la del acto). */
function simulacionDe(plan, pedido) {
  if (!plan.ok) return { ok: false, pedido, errores: plan.glosas?.length ? plan.glosas : [glosa(plan.motivo)] };
  return {
    ok: true, op: plan.op, token: plan.token, pedido,
    declaraciones: plan.declaraciones.map((d) => ({ sujeto: d.sujeto, mes: d.mes, centavos: d.centavos })),
    antes: plan.antes, despues: plan.despues,
  };
}

function leerLimites(ctx, hoy) {
  const est = actoLimites.leer(rutasDe(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo leer tu presupuesto", [hueco("modelo-ilegible", est.detalle ?? est.motivo)], 500) };
}

/** `/presupuesto`: el tope, la capacidad y las referencias por categoría, con los jueces del plan. */
function verPresupuesto(_ins, { ctx, hoy }) {
  const est = actoPresupuesto.leer(rutasDe(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer tu presupuesto", [hueco("modelo-ilegible", est.detalle ?? est.motivo)], 500);
  return dibujarPresupuesto(est);
}

function simularLimites(_ins, { cuerpo, ctx, hoy }) {
  const pedido = pedidoDe(cuerpo);
  if (!OPS.has(pedido.op)) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerLimites(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoLimites.simular(r.est, pedido);
  return dibujarPresupuesto(r.est, { simulacion: simulacionDe(plan, pedido), huecos: huecosDe(plan) }, plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarLimites(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  const pedido = pedidoDe(cuerpo);
  if (!cuerpo.token || !OPS.has(pedido.op)) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerLimites(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoLimites.simular(r.est, pedido);
  if (!plan.ok) return dibujarPresupuesto(r.est, { simulacion: simulacionDe(plan, pedido), huecos: huecosDe(plan) }, 409);
  const acuse = await actoLimites.aplicar(plan, { token: cuerpo.token }, ejecutar);
  // Guardado o no, la página se relee del disco: lo que dice es lo que quedó escrito.
  const despues = actoPresupuesto.leer(rutasDe(ctx), { hoy });
  if (!despues.ok) return rechazo("No se pudo leer tu presupuesto", [hueco("modelo-ilegible", despues.detalle ?? despues.motivo)], 500);
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    const detalle = acuse.escritas?.length ? `ya quedó escrito: ${acuse.escritas.map(nombreDeCategoria).join(", ")}` : acuse.codigo != null ? `código ${acuse.codigo}` : null;
    return dibujarPresupuesto(despues, { huecos: [hueco(acuse.motivo, detalle)] }, c === 200 ? 409 : c);
  }
  // A draft of «Preparó tu CFO» for this very cap is done now, whether it was saved from the draft or by hand.
  asentarPreparados(ctx, "tope-de-categoria", pedido);
  return dibujarPresupuesto(despues, { acuse: textoDeLimites(acuse) });
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_PRESUPUESTO = Object.freeze({
  [`GET ${RUTAS.presupuesto}`]: verPresupuesto,
  [`POST ${RUTAS.presupuestoLimitesSimular}`]: simularLimites,
  [`POST ${RUTAS.presupuestoLimitesGuardar}`]: guardarLimites,
});
