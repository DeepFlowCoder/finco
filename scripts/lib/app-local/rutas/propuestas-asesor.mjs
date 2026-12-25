import { RUTAS } from "../contrato.mjs";
import { propuestas } from "../../acciones/propuestas.mjs";
import { propuestasAsesor, BITACORA_PROPUESTAS_DEFAULT } from "../../acciones/propuestas-asesor.mjs";
import { base, codigoDe, dibujar, glosa, hueco, rechazo } from "./comun.mjs";

const cifrasDePropuesta = (cuerpo) => Object.fromEntries(Object.entries(cuerpo).filter(([k]) => k.startsWith("cifra.")).map(([k, v]) => [k.slice(6), v]));
const entradaAsesor = (ctx, hoy, cuerpo) => ({
  bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, rutas: ctx.rutas, hoy, ahora: ctx.ahora ?? new Date(),
  id: cuerpo.propuesta, cifras: cifrasDePropuesta(cuerpo),
});
function estadoDePropuestasAsesor(ctx, { selected = null, simulacion = null, acuse = null, huecos = [] } = {}) {
  const v = propuestasAsesor.ver({ bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora: ctx.ahora ?? new Date() });
  const rows = selected === null ? v.propuestas : v.propuestas.filter(p => p.id === selected);
  if (selected !== null && !rows.length) huecos = [hueco("propuesta-inexistente")];
  const propuestas = rows.map((p) => (p.ok ? p : { ...p, glosa: glosa(p.motivo) === p.motivo ? glosa("propuesta-ilegible") : glosa(p.motivo) }));
  return base("asesor-propuestas", { propuestas, junta: selected === null ? v.junta : null, simulacion, acuse, huecos });
}
function verPropuestasAsesor(_ins, { ctx }) { return dibujar(estadoDePropuestasAsesor(ctx)); }
function simularPropuestaAsesor(_ins, { cuerpo, ctx, hoy }) {
  if (!cuerpo.propuesta) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = propuestasAsesor.simular(entradaAsesor(ctx, hoy, cuerpo));
  const simulacion = plan.ok
    ? { ok: true, id: cuerpo.propuesta, token: plan.token, cifras: plan.cifras }
    : { ok: false, id: cuerpo.propuesta, motivo: plan.motivo, glosa: glosa(plan.motivo) };
  return dibujar(estadoDePropuestasAsesor(ctx, { simulacion }), plan.ok ? 200 : codigoDe(plan.motivo));
}
async function aplicarPropuestaAsesor(_ins, { cuerpo, ctx, hoy, ejecutar }) {
  if (!cuerpo.propuesta || !cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const r = await propuestasAsesor.aplicar(entradaAsesor(ctx, hoy, cuerpo), { token: cuerpo.token }, ejecutar);
  if (!r.ok) return dibujar(estadoDePropuestasAsesor(ctx, { huecos: [hueco(r.motivo)] }), codigoDe(r.motivo) === 200 ? 409 : codigoDe(r.motivo));
  return dibujar(estadoDePropuestasAsesor(ctx, { acuse: `✓ ${cuerpo.propuesta} aplicada por la puerta de siempre.` }));
}

// ── LO TECLEADO DE UNA REGLA O DE LA VIVIENDA (PR 3, recibo 0335) ───────────────────────────────────
//
// El formulario trae TEXTO; la acción recibe la ENTRADA que la terminal le daría. La traducción vive
// acá y es mecánica: los montos los lee la acción (`montosDeTexto`, `importesDeTexto`, las MISMAS
// funciones que el CLI) y las carpetas son las de débito del libro (`carpetasDeDebito`, la de
// `--debito`) o las que se marcaron, en orden. Lo tecleado vuelve a la página tal cual, para que una
// simulación negada no borre lo escrito.

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_PROPUESTAS_ASESOR = Object.freeze({
  [`GET ${RUTAS.asesorPropuestas}`]: verPropuestasAsesor,
  [`POST ${RUTAS.asesorPropuestas}`]: (_inputs, { cuerpo, ctx }) => dibujar(estadoDePropuestasAsesor(ctx, { selected: cuerpo.propuesta ?? "" })),
  [`POST ${RUTAS.asesorPropuestasSimular}`]: simularPropuestaAsesor,
  [`POST ${RUTAS.asesorPropuestasAplicar}`]: aplicarPropuestaAsesor,
});
