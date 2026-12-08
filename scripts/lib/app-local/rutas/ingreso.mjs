import { RUTAS } from "../contrato.mjs";
import { ingreso as actoIngreso, BANDERAS_DE_INGRESO } from "../../acciones/ingreso.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";
import { rutasDeRegistro } from "./registro.mjs";

/** Lo tecleado, como vuelve a la página (y como viaja oculto al guardar): sólo texto. */
const tecleadoDe = (c) => Object.fromEntries(["etiqueta", "fuente", ...BANDERAS_DE_INGRESO].map((k) => [k, typeof c?.[k] === "string" ? c[k] : ""]));

function leerIngreso(ctx, hoy) {
  const est = actoIngreso.leer(rutasDeRegistro(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo leer tu registro", [hueco("registro-ilegible", est.detalle ?? est.motivo)], 500) };
}

const estado = (extra = {}) => base("ingreso", { tecleado: tecleadoDe({}), simulacion: null, ...extra });

function verIngreso(_ins, { ctx, hoy }) {
  const r = leerIngreso(ctx, hoy);
  return r.negativa ?? dibujar(estado());
}

function simularIngreso(_ins, { cuerpo, ctx, hoy }) {
  const r = leerIngreso(ctx, hoy);
  if (r.negativa) return r.negativa;
  const tecleado = tecleadoDe(cuerpo);
  const plan = actoIngreso.simular(r.est, tecleado);
  return plan.ok
    ? dibujar(estado({ tecleado, simulacion: { ok: true, token: plan.token, etiqueta: plan.pedido.etiqueta, campos: Object.keys(plan.pedido.valores), fuente: plan.pedido.fuente } }))
    : dibujar(estado({ tecleado, simulacion: { ok: false, errores: plan.errores } }), 400);
}

async function guardarIngreso(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerIngreso(ctx, hoy);
  if (r.negativa) return r.negativa;
  const tecleado = tecleadoDe(cuerpo);
  const plan = actoIngreso.simular(r.est, tecleado);
  if (!plan.ok) return dibujar(estado({ tecleado, simulacion: { ok: false, errores: plan.errores } }), 400);
  const acuse = await actoIngreso.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return dibujar(estado({ tecleado, huecos: [hueco(acuse.motivo)] }), acuse.motivo === "simulacion-caducada" ? 409 : 400);
  return dibujar(estado({ acuse: `✓ Guardaste el ingreso de ${plan.pedido.etiqueta}. Ya cuenta en tu puesta a punto.` }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_INGRESO = Object.freeze({
  [`GET ${RUTAS.registroIngreso}`]: verIngreso,
  [`POST ${RUTAS.registroIngresoSimular}`]: simularIngreso,
  [`POST ${RUTAS.registroIngresoGuardar}`]: guardarIngreso,
});
