import { RUTAS } from "../contrato.mjs";
import { semana as actoSemana } from "../../acciones/semana.mjs";
import { BITACORA_PROPUESTAS_DEFAULT } from "../../acciones/propuestas-asesor.mjs";
import { base, dibujar, glosa, hueco, rechazo } from "./comun.mjs";

// La última junta del CFO se dibuja en TODA respuesta de esta pantalla, también tras guardar o deshacer.
const juntaDe = (ctx, hoy) => actoSemana.juntaGuardada(ctx.rutas, { bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, hoy });

// La revisión también es un acto; GET no guarda la referencia semanal.
function manejarSemana(_ins, { metodo, ruta, cuerpo, ctx, hoy }) {
  const est = actoSemana.ver(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora: ctx.ahora ?? new Date() });
  if (!est.ok) return rechazo("No se pudo leer tu semana", [{ clase: est.motivo, glosa: "⊘ No se pudo componer la revisión; no se guardó nada." }], 500);
  const estado = (extra = {}) => base("semana", { semana: est, junta: juntaDe(ctx, hoy), ...extra });
  if (metodo === "GET") return dibujar(estado());
  if (ruta === RUTAS.semanaDeshacerGuardar) return deshacer(est, { cuerpo, ctx, hoy, estado, ahora: ctx.ahora ?? new Date() });
  const plan = actoSemana.simular(est, cuerpo);
  const negar = (motivo) => dibujar(estado({ huecos: [{ clase: motivo, glosa: motivo === "simulacion-caducada" ? glosa(motivo) : "La respuesta necesita hecho, después o no y una sola línea de por qué; vuelve a revisar." }] }), motivo === "simulacion-caducada" ? 409 : 400);
  if (!plan.ok) return negar(plan.motivo);
  if (ruta === RUTAS.semanaSimular) return dibujar(estado({ simulacion: { ok: true, token: plan.token, pedido: plan.pedido } }));
  const r = actoSemana.aplicar(plan, { token: cuerpo.token });
  if (!r.ok) return negar(r.motivo);
  const nueva = actoSemana.ver(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora: ctx.ahora ?? new Date() });
  if (!nueva.ok) return rechazo("La revisión se guardó", [{ clase: "semana-ilegible", glosa: "Se guardó pero no se pudo volver a leer: abre Tu semana otra vez." }], 500);
  return dibujar(base("semana", { semana: nueva, junta: juntaDe(ctx, hoy), acuse: "✓ Revisión y respuesta guardadas en tu bitácora local." }));
}

// «Deshacer» un acto del CFO: la puerta es la del CFO (retirar el estado o quitar la regla) y se niega sin cambios.
function deshacer(est, { cuerpo, ctx, hoy, estado, ahora }) {
  const n = /^[1-9]\d{0,8}$/.test(String(cuerpo.n ?? "")) ? Number(cuerpo.n) : null;
  const r = n === null ? { ok: false } : actoSemana.deshacer(est.rutas, { n, quien: ctx.quien ?? "titular:mac", hoy });
  if (!r.ok) return dibujar(estado({ huecos: [hueco("cfo-no-deshecho")] }));
  const nueva = actoSemana.ver(ctx.rutas, { hoy, raiz: ctx.raiz ?? null, bitacora: ctx.bitacora ?? BITACORA_PROPUESTAS_DEFAULT, ahora });
  if (!nueva.ok) return rechazo("Se deshizo", [{ clase: "semana-ilegible", glosa: "Se deshizo, pero no se pudo volver a leer: abre Tu semana otra vez." }], 500);
  return dibujar(base("semana", { semana: nueva, junta: juntaDe(ctx, hoy), acuse: "✓ Deshecho. Tu CFO no volverá a hacer ese acto por su cuenta." }));
}

// ── EL RUTEO ─────────────────────────────────────────────────────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_SEMANA = Object.freeze({
  [`GET ${RUTAS.semana}`]: manejarSemana,
  [`POST ${RUTAS.semanaSimular}`]: manejarSemana,
  [`POST ${RUTAS.semanaGuardar}`]: manejarSemana,
  [`POST ${RUTAS.semanaDeshacerGuardar}`]: manejarSemana,
});
