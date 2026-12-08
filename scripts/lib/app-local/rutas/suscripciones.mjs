import { RUTAS } from "../contrato.mjs";
import { suscripciones as actoSuscripciones } from "../../acciones/suscripciones.mjs";
import { textoDeDecisiones } from "../pantallas/suscripciones.mjs";
import { base, codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";

/** Las rutas del acto: las de la app más la raíz (los dos stores, con su ruta o la de `data/`). */
const rutasDeSuscripciones = (ctx) => ({ ...ctx.rutas, raiz: ctx.raiz ?? null });

function leerSuscripcionesDe(ctx, hoy) {
  const est = actoSuscripciones.leer(rutasDeSuscripciones(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudieron leer tus suscripciones", [hueco(est.motivo, est.detalle ?? null)], 500) };
}

const estadoDeSuscripciones = (est, { plan = null, acuse = null, huecos = [] } = {}) => base("suscripciones", { ...actoSuscripciones.ver(est, { plan }), acuse, huecos });

/** Lo contestado en «Ver qué pasaría»: un radio por cargo y la casilla de olvidar una huérfana. */
function respuestasDeSuscripciones(cuerpo) {
  const respuestas = [];
  for (const [k, v] of Object.entries(cuerpo ?? {})) {
    const m = /^([dq])\.([0-9a-f]{16,})$/i.exec(k);
    if (!m) continue;
    if (m[1] === "d") respuestas.push({ ancla: m[2], decision: String(v) });
    else if (v === "1") respuestas.push({ ancla: m[2], decision: null });
  }
  return respuestas;
}

/** Lo simulado, como viaja oculto al formulario de guardar: el estado deseado de cada ancla aceptada. */
function respuestasGuardadasDeSuscripciones(cuerpo) {
  const respuestas = [];
  for (const [k, v] of Object.entries(cuerpo ?? {})) {
    const m = /^e\.([0-9a-f]{16,})$/i.exec(k);
    if (m) respuestas.push({ ancla: m[1], decision: v === "" ? null : String(v) });
  }
  return respuestas;
}

function verSuscripciones(_ins, { ctx, hoy }) {
  const r = leerSuscripcionesDe(ctx, hoy);
  return r.negativa ?? dibujar(estadoDeSuscripciones(r.est));
}

function simularSuscripciones(_ins, { cuerpo, ctx, hoy }) {
  const r = leerSuscripcionesDe(ctx, hoy);
  if (r.negativa) return r.negativa;
  const respuestas = respuestasDeSuscripciones(cuerpo);
  const plan = actoSuscripciones.simular(r.est, respuestas);
  if (!plan.ok) return dibujar(estadoDeSuscripciones(r.est, { huecos: [hueco(plan.motivo)] }), codigoDe(plan.motivo) === 200 ? 409 : codigoDe(plan.motivo));
  if (!plan.aceptadas.length) return dibujar(estadoDeSuscripciones(r.est, { huecos: [hueco("sin-respuestas")] }));
  return dibujar(estadoDeSuscripciones(r.est, { plan }));
}

function guardarSuscripciones(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.token) return rechazo("Falta la simulación", [hueco("peticion-incompleta")], 400);
  const r = leerSuscripcionesDe(ctx, hoy);
  if (r.negativa) return r.negativa;
  const negar = (motivo) => dibujar(estadoDeSuscripciones(r.est, { huecos: [hueco(motivo)] }), codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  const respuestas = respuestasGuardadasDeSuscripciones(cuerpo);
  if (!respuestas.length) return dibujar(estadoDeSuscripciones(r.est, { huecos: [hueco("sin-respuestas")] }), 400);
  const plan = actoSuscripciones.simular(r.est, respuestas);
  if (!plan.ok) return negar(plan.motivo);
  // Lo que viajó ya rige (otra pestaña lo guardó): lo que viste ya no es lo que hay.
  if (!plan.aceptadas.length) return negar("simulacion-caducada");
  const acuse = actoSuscripciones.aplicar(plan, { token: cuerpo.token });
  if (!acuse.ok) return negar(acuse.motivo);
  // Escrito: la página se relee del disco y dice lo que HAY.
  const despues = leerSuscripcionesDe(ctx, hoy);
  if (despues.negativa) return despues.negativa;
  return dibujar(estadoDeSuscripciones(despues.est, { acuse: textoDeDecisiones(plan.aceptadas.length) }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_SUSCRIPCIONES = Object.freeze({
  [`GET ${RUTAS.suscripciones}`]: verSuscripciones,
  [`POST ${RUTAS.suscripcionesSimular}`]: simularSuscripciones,
  [`POST ${RUTAS.suscripcionesGuardar}`]: guardarSuscripciones,
});
