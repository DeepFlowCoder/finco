import { RUTAS } from "../contrato.mjs";
import { refinanciar as actoRefinanciar } from "../../acciones/refinanciar.mjs";
import { textoDeRefinanciamiento } from "../pantallas/refinanciar.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";
import { rutasDeRegistro } from "./registro.mjs";

/** El formulario → el pedido del acto: los datos del préstamo, la fecha y las tarjetas marcadas. */
export function pedidoDeRefinanciar(c = {}) {
  const prestamo = Object.fromEntries(["etiqueta", "institucion", "monto", "tasa", "plazo", "dia_pago", "pago_mensual", "contrato_fecha"].map((k) => [k, c[k] ?? ""]));
  const tarjetas = Object.keys(c).filter((k) => /^tarjeta\.\d{1,3}$/.test(k)).sort((a, b) => Number(a.slice(8)) - Number(b.slice(8)))
    .map((k) => ({ etiqueta: c[k], monto: c[`monto.${k.slice(8)}`] ?? "" }));
  return { prestamo, fecha: c.fecha ?? "", tarjetas };
}

function leerRefinanciar(ctx, hoy) {
  const est = actoRefinanciar.leer(rutasDeRegistro(ctx), { hoy });
  if (!est.ok) return { negativa: rechazo("No se pudo leer tu registro", [hueco("registro-ilegible", est.detalle ?? est.motivo)], 500) };
  return { est, v: actoRefinanciar.ver(est) };
}

/** La simulación como la dibuja la página: el plan, o cada error con su glosa (la del acto). */
function simulacionDeRefinanciar(plan) {
  if (!plan.ok) {
    const errores = (plan.errores?.length ? plan.errores : [plan.motivo]).map((cat, i) => ({ cat, glosa: plan.glosas?.[i] ?? glosa(cat) }));
    return { ok: false, huecos: [hueco(plan.motivo)], errores: errores.map((x) => ({ ...x, glosa: x.glosa.length >= 8 ? x.glosa : `la puerta lo negó: ${x.glosa}` })) };
  }
  if (plan.accion === "refinanciar.deshacer") return { ok: true, huecos: [], token: plan.token, etiqueta: plan.etiqueta, vivo: plan.vivo, tarjetas: plan.tarjetas, antes: plan.antes, despues: plan.despues };
  return {
    ok: true, huecos: [], token: plan.token, etiqueta: plan.etiqueta, fecha: plan.fecha, liquidaciones: plan.liquidaciones,
    liquidado_centavos: plan.liquidado_centavos, resto_centavos: plan.resto_centavos, prestamo_centavos: plan.prestamo_centavos, con_contrato: plan.con_contrato,
    antes: plan.antes, despues: plan.despues, libre_antes: plan.registro_antes.libre_en, libre_despues: plan.registro_despues.libre_en,
  };
}

const estadoDeRefinanciar = (v, extra = {}) => base("refinanciar", { hoy: v.hoy, tarjetas: v.tarjetas, refinanciamientos: v.refinanciamientos, formulario: null, simulacion: null, deshacer: null, ...extra });

function verRefinanciar(_ins, { ctx, hoy }) {
  const r = leerRefinanciar(ctx, hoy);
  return r.negativa ?? dibujar(estadoDeRefinanciar(r.v));
}

function simularRefinanciar(_ins, { cuerpo, ctx, hoy }) {
  const r = leerRefinanciar(ctx, hoy);
  if (r.negativa) return r.negativa;
  const pedido = pedidoDeRefinanciar(cuerpo);
  const plan = actoRefinanciar.simular(r.est, pedido);
  return dibujar(estadoDeRefinanciar(r.v, { formulario: pedido, simulacion: simulacionDeRefinanciar(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por los hijos. */
async function guardarRefinanciar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerRefinanciar(ctx, hoy);
  if (r.negativa) return r.negativa;
  const pedido = pedidoDeRefinanciar(cuerpo);
  const plan = actoRefinanciar.simular(r.est, pedido);
  if (!plan.ok) return dibujar(estadoDeRefinanciar(r.v, { formulario: pedido, simulacion: simulacionDeRefinanciar(plan) }), 409);
  const acuse = await actoRefinanciar.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok && !acuse.escrito) {
    return dibujar(estadoDeRefinanciar(r.v, { formulario: pedido, huecos: [hueco(acuse.motivo, (acuse.errores ?? []).join(", ") || null)] }), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  }
  const despues = leerRefinanciar(ctx, hoy);
  if (despues.negativa) return despues.negativa;
  // Escrito a medias (el préstamo sí, alguna marca no): la página lo dice y ofrece deshacer abajo.
  if (!acuse.ok) return dibujar(estadoDeRefinanciar(despues.v, { huecos: [hueco(acuse.motivo, (acuse.fallidas ?? []).map((f) => f.etiqueta).join(", ") || null)] }), 409);
  return dibujar(estadoDeRefinanciar(despues.v, { acuse: textoDeRefinanciamiento(plan) }));
}

function simularDeshacerRefinanciar(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.prestamo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRefinanciar(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoRefinanciar.simularDeshacer(r.est, { prestamo: cuerpo.prestamo });
  return dibujar(estadoDeRefinanciar(r.v, { deshacer: simulacionDeRefinanciar(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

async function guardarDeshacerRefinanciar(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token || !cuerpo.prestamo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerRefinanciar(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoRefinanciar.simularDeshacer(r.est, { prestamo: cuerpo.prestamo });
  if (!plan.ok) return dibujar(estadoDeRefinanciar(r.v, { deshacer: simulacionDeRefinanciar(plan) }), 409);
  const acuse = await actoRefinanciar.aplicarDeshacer(plan, { token: cuerpo.token }, ejecutar);
  const despues = leerRefinanciar(ctx, hoy);
  if (despues.negativa) return despues.negativa;
  if (!acuse.ok) return dibujar(estadoDeRefinanciar(despues.v, { huecos: [hueco(acuse.motivo, (acuse.fallidas ?? []).map((f) => f.etiqueta).join(", ") || null)] }), codigoDe(acuse.motivo) === 200 ? 409 : codigoDe(acuse.motivo));
  return dibujar(estadoDeRefinanciar(despues.v, { acuse: textoDeRefinanciamiento(plan) }));
}

// ── ALTAS PR 5 · DAR DE BAJA DESDE LA FICHA (recibo 0314) ────────────────────────────────────────
//
// El MISMO acto que la terminal llamaría (`acciones/baja.mjs`) y la MISMA puerta de escritura (el CLI
// hijo `retirar` · `reactivar` · `quitar-tarjeta --confirmar`). Simular no escribe; guardar vuelve a
// leer TODO, vuelve a simular la MISMA baja y compara el token. Quitar exige el segundo «sí».

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_REFINANCIAR = Object.freeze({
  [`GET ${RUTAS.refinanciar}`]: verRefinanciar,
  [`POST ${RUTAS.refinanciarSimular}`]: simularRefinanciar,
  [`POST ${RUTAS.refinanciarGuardar}`]: guardarRefinanciar,
  [`POST ${RUTAS.refinanciarDeshacerSimular}`]: simularDeshacerRefinanciar,
  [`POST ${RUTAS.refinanciarDeshacerGuardar}`]: guardarDeshacerRefinanciar,
});
