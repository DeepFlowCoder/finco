import { RUTAS } from "../contrato.mjs";
import { escenario as actoEscenario, cuerpoDeVariables } from "../../acciones/escenario.mjs";
import { textoDeEscenario } from "../pantallas/escenario.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";

/** Las rutas del acto: las de la app (con la categorización viva, como `/tablero`) más la raíz. */
const rutasDeEscenario = (ctx) => ({ ...ctx.rutas, raiz: ctx.raiz ?? null });

function leerEscenarioDe(ctx, hoy) {
  const est = actoEscenario.leer(rutasDeEscenario(ctx), { hoy });
  return est.ok ? { est } : { negativa: rechazo("No se pudo armar el escenario", [hueco("escenario-ilegible", est.detalle ?? est.motivo)], 500) };
}

const estadoDeEscenario = (est, cuerpo, { simulacion = null, acuse = null, huecos = [] } = {}) => base("escenario", { ...actoEscenario.ver(est, cuerpo), simulacion, acuse, huecos });

/** La simulación como la dibuja la página: lo que se escribiría y lo que no, o por qué no se hizo nada. */
function simulacionDeEscenario(est, plan) {
  if (!plan.ok) return { ok: false, errores: plan.glosas?.length ? plan.glosas : [glosa(plan.motivo)], no_se_guarda: plan.no_se_guarda ?? [] };
  return {
    ok: true, token: plan.token, no_se_guarda: plan.no_se_guarda, antes: plan.antes, despues: plan.despues,
    declaraciones: plan.declaraciones.map((d) => ({ clase: d.clase, pct: d.pct, antes: d.antes, mes: d.mes })),
    usar: cuerpoDeVariables(est.base, plan.variables),
  };
}

/** `/escenario`: GET con los valores de tu plan; POST «Recalcular» con las variables en el cuerpo. */
function verEscenario(_ins, { metodo, cuerpo, ctx, hoy }) {
  const r = leerEscenarioDe(ctx, hoy);
  return r.negativa ?? dibujar(estadoDeEscenario(r.est, metodo === "POST" ? cuerpo : {}));
}

function simularEscenario(_ins, { cuerpo, ctx, hoy }) {
  const r = leerEscenarioDe(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoEscenario.simular(r.est, cuerpo);
  return dibujar(estadoDeEscenario(r.est, cuerpo, { simulacion: simulacionDeEscenario(r.est, plan) }), plan.ok ? 200 : codigoDe(plan.motivo));
}

/** GUARDAR: re-simula sobre lo que hay HOY, compara el token y escribe por el hijo. */
async function guardarEscenario(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = leerEscenarioDe(ctx, hoy);
  if (r.negativa) return r.negativa;
  const plan = actoEscenario.simular(r.est, cuerpo);
  if (!plan.ok) return dibujar(estadoDeEscenario(r.est, cuerpo, { simulacion: simulacionDeEscenario(r.est, plan) }), 409);
  const acuse = await actoEscenario.aplicar(plan, { token: cuerpo.token }, ejecutar);
  // Escrito o no, la página se relee del disco: lo que dice es lo que HAY.
  const despues = leerEscenarioDe(ctx, hoy);
  if (despues.negativa) return despues.negativa;
  if (!acuse.ok) {
    const c = codigoDe(acuse.motivo);
    const escritas = acuse.escritas?.length ? `quedó escrito: ${acuse.escritas.join(", ")}` : (acuse.codigo != null ? `código ${acuse.codigo}` : null);
    return dibujar(estadoDeEscenario(despues.est, cuerpo, { huecos: [hueco(acuse.motivo, escritas)] }), c === 200 ? 409 : c);
  }
  return dibujar(estadoDeEscenario(despues.est, cuerpo, { acuse: textoDeEscenario(acuse) }));
}

// ── «TU GASTO» (§5 de la hoja de ruta del asesor; rediseño D-GASTO 2026-11-11) ────────────────
//
// SÓLO LECTURA: relee el libro (`gasto-disco`, una apertura) y compone con `gasto-modelo`. El
// PERIODO y los FILTROS viajan en la URL del GET (`p`, `mes`, `sem`, `de`, `a`, `banco`, `cat`:
// filtros, no identidades — igual que `?nivel=` del tablero). El botón de cada recorte lleva a
// `/escenario` (POST «Recalcular», tampoco escribe). Sólo la Mac: el teléfono recibe la versión
// agregada sin comercios (recibo 0328 intacto, D-GASTO respuesta 3).

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_ESCENARIO = Object.freeze({
  [`GET ${RUTAS.escenario}`]: verEscenario,
  [`POST ${RUTAS.escenario}`]: verEscenario,
  [`POST ${RUTAS.escenarioSimular}`]: simularEscenario,
  [`POST ${RUTAS.escenarioGuardar}`]: guardarEscenario,
});
