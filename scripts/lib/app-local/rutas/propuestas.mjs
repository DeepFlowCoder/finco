import { RUTAS } from "../contrato.mjs";
import { propuestas } from "../../acciones/propuestas.mjs";
import { base, codigoDe, dibujar, glosa, hueco, ordenarConteo, rechazo } from "./comun.mjs";

/** Una propuesta tal como la dibuja la pantalla: tipo, categoría, texto y su simulación (o null). */
function propuestaVista(est, p, simulacion) {
  const { insumos } = est;
  const texto = p.tipo === "ampliar" ? insumos.reglasLocales[p.regla].texto : p.regla.texto;
  const base = { id: p.id, tipo: p.tipo, categoria: p.categoria, texto, filas: p.filas.length };
  if (p.tipo === "ampliar") {
    base.institucion = p.institucion;
    base.regla = p.regla + 1;
    base.sugerencia = p.sugerencia ?? null;
  } else {
    base.instituciones = p.regla.instituciones;
  }
  base.simulacion = simulacion;
  return base;
}

function estadoDePropuestas(insumos, { simulacion = null, acuse = null, huecos = [] } = {}) {
  const est = propuestas.ver(insumos);
  return {
    est,
    estado: base("propuestas", {
      acuse, huecos,
      propuestas: est.propuestas.map((p) => propuestaVista(est, p, simulacion && simulacion.id === p.id ? simulacion : null)),
    }),
  };
}

function verPropuestas(insumos) {
  return dibujar(estadoDePropuestas(insumos).estado);
}

/** La simulación de una propuesta, como la dibuja su panel (o sus huecos, si se negó). */
function simulacionDePropuesta(plan) {
  if (!plan.ok) return { ok: false, huecos: [hueco(plan.motivo, (plan.errores ?? []).join(", ") || plan.detalle || null)] };
  const e = plan.efecto;
  return {
    ok: true, token: plan.token, numero: plan.numero, propuesta: plan.propuesta,
    efecto: { ganadas: e.ganadas, perdidas: e.perdidas, robadas: ordenarConteo(e.robadas) },
    huecos: plan.huecos.map((h) => ({ clase: h.clase, glosa: glosa(h.exige === "segundo-si" ? "falta-segundo-si" : h.clase) })),
  };
}

function simularPropuesta(insumos, { cuerpo }) {
  const { propuesta } = cuerpo;
  if (!propuesta) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const { est, estado } = estadoDePropuestas(insumos);
  const p = est.propuestas.find((x) => x.id === propuesta);
  if (!p) return dibujar(estadoDePropuestas(insumos, { huecos: [hueco("propuesta-cambio")] }).estado, 409);
  const plan = propuestas.simular(est, { propuesta });
  return dibujar(estadoDePropuestas(insumos, { simulacion: { id: propuesta, ...simulacionDePropuesta(plan) } }).estado);
}

function guardarPropuesta(insumos, { cuerpo, releer }) {
  const { propuesta, token } = cuerpo;
  if (!propuesta || !token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const { est } = estadoDePropuestas(insumos);
  const plan = propuestas.simular(est, { propuesta });
  const negar = (motivo) => dibujar(estadoDePropuestas(insumos, { huecos: [hueco(motivo)] }).estado, codigoDe(motivo) === 200 ? 409 : codigoDe(motivo));
  if (!plan.ok) return negar(plan.motivo);
  const acuse = propuestas.aplicar(plan, { token, segundoSi: cuerpo.segundo_si === "1" });
  if (!acuse.ok) return negar(acuse.motivo);
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  const texto = `✓ regla #${plan.numero} → ${plan.regla.categoria} · ${plan.efecto.ganadas} movimiento(s)`;
  return dibujar(estadoDePropuestas(despues.insumos, { acuse: texto }).estado);
}

// ── PROPUESTAS DEL ASESOR ──────────────────────────────────────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_PROPUESTAS = Object.freeze({
  [`GET ${RUTAS.propuestas}`]: verPropuestas,
  [`POST ${RUTAS.propuestasSimular}`]: simularPropuesta,
  [`POST ${RUTAS.propuestasGuardar}`]: guardarPropuesta,
});
