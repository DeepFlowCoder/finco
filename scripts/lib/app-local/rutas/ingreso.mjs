import { RUTAS } from "../contrato.mjs";
import { ingreso as actoIngreso, BANDERAS_DE_INGRESO } from "../../acciones/ingreso.mjs";
import { base, dibujar, hueco, rechazo } from "./comun.mjs";
import { rutasDeRegistro } from "./registro.mjs";
import { dibujarTablero } from "./tablero.mjs";

/** Lo tecleado, como vuelve a la página (y como viaja oculto al guardar): sólo texto. */
const tecleadoDe = (c) => Object.fromEntries(["etiqueta", "fuente", ...BANDERAS_DE_INGRESO].map((k) => [k, typeof c?.[k] === "string" ? c[k] : ""]));

function leerIngreso(ctx, hoy) {
  const est = actoIngreso.leer(rutasDeRegistro(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo leer tu registro", [hueco("registro-ilegible", est.detalle ?? est.motivo)], 500) };
}

/** `inicio` when the form was opened from the board's guided start: it travels hidden so saving returns there. */
const origenDe = (c) => (c?.desde === "inicio" ? "inicio" : "");

const estado = (extra = {}) => base("ingreso", { tecleado: tecleadoDe({}), simulacion: null, desde: "", ...extra });

function verIngreso(_ins, { ctx, hoy, consulta }) {
  const r = leerIngreso(ctx, hoy);
  return r.negativa ?? dibujar(estado({ desde: origenDe(consulta) }));
}

function simularIngreso(_ins, { cuerpo, ctx, hoy }) {
  const r = leerIngreso(ctx, hoy);
  if (r.negativa) return r.negativa;
  const tecleado = tecleadoDe(cuerpo);
  const plan = actoIngreso.simular(r.est, tecleado);
  return plan.ok
    ? dibujar(estado({ tecleado, desde: origenDe(cuerpo), simulacion: { ok: true, token: plan.token, etiqueta: plan.pedido.etiqueta, campos: Object.keys(plan.pedido.valores), fuente: plan.pedido.fuente } }))
    : dibujar(estado({ tecleado, desde: origenDe(cuerpo), simulacion: { ok: false, errores: plan.errores } }), 400);
}

async function guardarIngreso(_ins, { cuerpo, ctx, hoy, ejecutar, releer }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  if (!ctx.rutas.sesiones) return rechazo("No se puede guardar", [hueco("registro-sin-store")], 500);
  const r = leerIngreso(ctx, hoy);
  if (r.negativa) return r.negativa;
  const tecleado = tecleadoDe(cuerpo);
  const plan = actoIngreso.simular(r.est, tecleado);
  if (!plan.ok) return dibujar(estado({ tecleado, desde: origenDe(cuerpo), simulacion: { ok: false, errores: plan.errores } }), 400);
  const acuse = await actoIngreso.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!acuse.ok) return dibujar(estado({ tecleado, desde: origenDe(cuerpo), huecos: [hueco(acuse.motivo)] }), acuse.motivo === "simulacion-caducada" ? 409 : 400);
  if (origenDe(cuerpo) === "inicio") {
    const despues = releer();
    if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
    return dibujarTablero(ctx, hoy, { acuse: `✓ Guardaste el ingreso de ${plan.pedido.etiqueta}. Sigue con tus tarjetas, cuentas y préstamos.`, insumos: despues.insumos });
  }
  return dibujar(estado({ acuse: `✓ Guardaste el ingreso de ${plan.pedido.etiqueta}. Ya cuenta en tu puesta a punto.` }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_INGRESO = Object.freeze({
  [`GET ${RUTAS.registroIngreso}`]: verIngreso,
  [`POST ${RUTAS.registroIngresoSimular}`]: simularIngreso,
  [`POST ${RUTAS.registroIngresoGuardar}`]: guardarIngreso,
});
