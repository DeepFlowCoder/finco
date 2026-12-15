import { RUTAS } from "../contrato.mjs";
import { actividad as actoActividad } from "../../acciones/actividad.mjs";
import { limites as actoLimites } from "../../acciones/limites.mjs";
import { fileURLToPath } from "node:url";
import { base, dibujar, glosa, saludDe } from "./comun.mjs";
import { rutaHogar } from "../../hogar-unidad.mjs";

const BLOQUES_DE_ACTIVIDAD = ["actividad"];

export async function manejarActividad(_ins, { metodo, ruta, cuerpo, ctx, hoy, ejecutar }) {
  // FIC-101: la frescura se lee al dibujar (tras el acto, la carga la cambia); sólo lectura.
  const salud = () => saludDe(ctx, hoy, BLOQUES_DE_ACTIVIDAD);
  if (metodo === "GET") return dibujar(base("actividad", { csv: "", salud: salud() }));
  const csv = cuerpo.csv ?? "";
  const entrada = { db: ctx.rutas.db, hoy, allowlist: ctx.rutas.actividadAllowlist ?? rutaHogar("config/oraculo-cuentas.json", fileURLToPath(new URL("../../../../", import.meta.url))) };
  const plan = await actoActividad.simular(entrada, { csv }, ejecutar);
  const negativa = (a) => dibujar(base("actividad", { csv, salud: salud(), huecos: [{ clase: a.motivo, glosa: a.motivo === "simulacion-caducada" ? glosa(a.motivo) : "No se pudo cargar el export. Comprueba su cabecera y que las tarjetas se reconozcan con sus estados ya cargados." }] }), a.motivo === "simulacion-caducada" ? 409 : 400);
  if (!plan.ok) return negativa(plan);
  if ([RUTAS.actividadSimular, RUTAS.actividadCsvSimular].includes(ruta)) return dibujar(base("actividad", { csv, salud: salud(), simulacion: { ok: true, token: plan.token, acuse: plan.acuse } }));
  const r = await actoActividad.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!r.ok) return negativa(r);
  // Con un límite que rija este mes, el resultado dice cómo van (pieza 2 del plan del presupuesto).
  const avisos = actoLimites.avisos({ ...ctx.rutas, raiz: ctx.raiz ?? null }, { hoy });
  return dibujar(base("actividad", { csv: "", salud: salud(), acuse: `✓ Actividad cargada: ${r.filas} movimientos de ${r.tarjetas} tarjetas. El tablero ya puede usar esta foto provisional.`, ...(avisos ? { avisos_de_limite: avisos } : {}) }));
}

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_ACTIVIDAD = Object.freeze({
  // GET /actividad redirige; los POST antiguos conservan cuerpo, token y acto.
  [`POST ${RUTAS.actividadCsvSimular}`]: manejarActividad,
  [`POST ${RUTAS.actividadCsvGuardar}`]: manejarActividad,
  [`POST ${RUTAS.actividadSimular}`]: manejarActividad,
  [`POST ${RUTAS.actividadGuardar}`]: manejarActividad,
});
