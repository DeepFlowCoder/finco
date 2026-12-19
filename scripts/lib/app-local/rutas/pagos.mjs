import { RUTAS } from "../contrato.mjs";
import { montoDelModelo } from "../../pago-hecho.mjs";
import { pagosHechos } from "../../acciones/pagos-hechos.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";

/** Las rutas del acto: las de la app más la RAÍZ de la cobertura y del presupuesto (la de `ctx`, como `/tablero`). */
export const rutasDePagos = (ctx) => ({ ...ctx.rutas, raiz: ctx.raiz ?? null });

/** Los montos que el modelo YA prevé para cada tipo de la deuda (`montoDelModelo`, jamás recalculados); `null` es «sin dato», no cero. */
function montosDe(modelo, x) {
  return Object.fromEntries(x.tipos.filter((t) => t !== "otro").map((t) => {
    const r = montoDelModelo(modelo, { entidad: x.entidad, etiqueta: x.etiqueta, tipo: t });
    return [t, r.ok ? r.centavos : null];
  }));
}

function estadoDePagos(est, { simulacion = null, acuse = null, huecos = [] } = {}) {
  const v = est.modelo.veredicto;
  return base("pagos", {
    acuse, huecos, hoy: est.hoy, simulacion,
    veredicto: {
      mes: v.mes, cabe: v.cabe, motivo: v.motivo,
      disponible_centavos: v.disponible.centavos ?? null, disponible_origen: v.disponible_origen ?? null, pagado_centavos: v.pagado.centavos ?? null, queda_centavos: v.queda.centavos ?? null,
    },
    por_pagar: est.porPagar.map((x) => ({ ...x, montos: montosDe(est.modelo, x) })),
    marcas: est.marcas.map((x) => ({
      id: x.id, entidad: x.entidad, etiqueta: x.etiqueta, fecha: x.fecha, tipo: x.tipo, estado: x.estado, por: x.por,
      glosa: x.glosa, efecto_glosa: x.efecto_glosa ?? null, monto_centavos: x.monto.centavos,
    })),
  });
}

/** La simulación como la dibuja la página (o sus huecos, si se negó). */
function simulacionDePago(plan) {
  if (!plan.ok) return { ok: false, huecos: [hueco(plan.motivo, (plan.errores ?? []).join(", ") || plan.detalle || null)] };
  return { ok: true, accion: plan.accion, id: plan.id ?? null, motivo: plan.motivo ?? null, token: plan.token, marca: plan.marca, antes: plan.antes, despues: plan.despues, estado: plan.estado ?? null };
}

function verPagosHechos(_ins, { ctx, hoy, acuse = null, huecos = [], codigo = 200 }) {
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [hueco(est.motivo, est.detalle ?? null)], 500);
  return dibujar(estadoDePagos(est, { acuse, huecos }), codigo);
}

const pedidoDe = (c) => ({ entidad: c.entidad, etiqueta: c.etiqueta, tipo: c.tipo, fecha: c.fecha || null, monto: c.monto ?? null });

function simularPagoHecho(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.tipo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [hueco(est.motivo, est.detalle ?? null)], 500);
  const plan = pagosHechos.simular(est, pedidoDe(cuerpo));
  return dibujar(estadoDePagos(est, { simulacion: simulacionDePago(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

function simularRetiroPago(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.id || !cuerpo.motivo) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [hueco(est.motivo, est.detalle ?? null)], 500);
  const plan = pagosHechos.simularRetiro(est, { id: cuerpo.id, motivo: cuerpo.motivo });
  return dibujar(estadoDePagos(est, { simulacion: simulacionDePago(plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR (marcar o retirar): re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarPago(cuerpo, { ctx, hoy, ejecutar }, retirar) {
  if (!cuerpo.token || (retirar ? !cuerpo.id || !cuerpo.motivo : !cuerpo.entidad || !cuerpo.etiqueta || !cuerpo.tipo)) {
    return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  }
  const est = pagosHechos.ver(rutasDePagos(ctx), { hoy });
  if (!est.ok) return rechazo("No se pudo leer el modelo de pagos", [hueco(est.motivo, est.detalle ?? null)], 500);
  const negar = (motivo, detalle = null) => dibujar(estadoDePagos(est, { huecos: [hueco(motivo, detalle)] }), codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  const plan = retirar ? pagosHechos.simularRetiro(est, { id: cuerpo.id, motivo: cuerpo.motivo }) : pagosHechos.simular(est, pedidoDe(cuerpo));
  if (!plan.ok) return negar(plan.motivo, (plan.errores ?? []).join(", ") || plan.detalle || null);
  const acuse = await pagosHechos.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return negar(acuse.motivo, (acuse.errores ?? []).join(", ") || null);
  const a = acuse.acuse;
  const texto = retirar
    ? `✓ marca #${a.id} retirada (${a.motivo}): se conserva como historia y no mueve ninguna cifra`
    : `✓ marcado: pago #${a.id} · ${a.entidad} ${a.etiqueta} · el ${a.fecha} · estado ${a.estado}${a.por ? ` (${a.por})` : ""}${a.aplica ? "" : " — no resta nada: el documento ya decide esa cifra"}`;
  return verPagosHechos(null, { ctx, hoy, acuse: texto });
}

// ── ALTAS PR 3 · «TU REGISTRO» Y LA FICHA (recibo 0312) ──────────────────────────────────────────
//
// El MISMO acto que la terminal (`acciones/registro.mjs`) y la MISMA puerta de escritura (los CLI
// hijos `set-*` y `verificar marcar`). La lista es un GET sin identidad; abrir una ficha, simularla y
// guardarla son POST con la identidad EN EL CUERPO (qué cosa, qué nombre). Simular no escribe;
// guardar vuelve a leer TODO, vuelve a simular el MISMO pedido y compara el token del formulario.
// Lo que se decide (qué cambia, qué papel vale, qué se niega) lo contesta el acto; acá sólo se
// traduce el formulario al pedido y el plan a la página.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_PAGOS = Object.freeze({
  [`GET ${RUTAS.pagos}`]: verPagosHechos,
  [`POST ${RUTAS.pagosSimular}`]: simularPagoHecho,
  [`POST ${RUTAS.pagosGuardar}`]: (_ins, o) => guardarPago(o.cuerpo, o, false),
  [`POST ${RUTAS.pagosRetirarSimular}`]: simularRetiroPago,
  [`POST ${RUTAS.pagosRetirarGuardar}`]: (_ins, o) => guardarPago(o.cuerpo, o, true),
});
