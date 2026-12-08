import { RUTAS } from "../contrato.mjs";
import { GLOSAS_DE_ACCION } from "../../acciones/comun.mjs";
import { aplicarCategorizacion } from "../../acciones/aplicar.mjs";
import { textoDeAplicado } from "../pantallas/aplicar.mjs";
import { horaLocal } from "../../fecha-local.mjs";
import { base, codigoDe, dibujar, hueco, rechazo } from "./comun.mjs";

/** Las rutas del hijo: las de la app (las mismas que usa `ops/categorias.sh`). */
const rutasDeAplicar = (ctx) => ({ db: ctx.rutas.db, local: ctx.rutas.local, store: ctx.rutas.store, taxonomy: ctx.rutas.taxonomia, aplicado: ctx.rutas.aplicado ?? null });

/**
 * El acuse del hijo como lo dibuja la página: conteos y porcentajes (el hijo no da ni un monto). Un
 * libro sin movimientos trae sólo `total: 0` y se dice con ceros: es un hecho, no un hueco.
 */
function acuseVista(a) {
  const n = (x) => (Number.isInteger(x) ? x : 0);
  return {
    total: n(a.total), categorizadas: n(a.categorizadas), sin_categoria: n(a.sin_categoria), cobertura: a.cobertura ?? null,
    por_dinero: { cargos: a.por_dinero?.cargos ?? null, abonos: a.por_dinero?.abonos ?? null },
    pendientes: n(a.pendientes), por_declarar: Object.values(a.por_declarar ?? {}).reduce((x, k) => x + k, 0),
    vivienda: a.vivienda ? { resueltos: a.vivienda.resueltos, ambiguos: a.vivienda.ambiguos, sinCombinacion: a.vivienda.sinCombinacion } : null,
    reglas: a.local?.presente ? a.local.reglas : null,
    muertas: a.local?.presente ? a.local.capturas.map((k, i) => (k === 0 ? i + 1 : null)).filter(Boolean) : [],
    overrides: { aplicados: n(a.overrides?.aplicados), no_encontrados: n(a.overrides?.no_encontrados) },
    registro_aplicado: a.registro_aplicado === true,
  };
}

/** Un rechazo del hijo: su motivo si la app lo sabe decir, o «categorizar se negó» con el motivo al lado. */
const huecoDelHijo = (r) => (GLOSAS_DE_ACCION[r.motivo] ? hueco(r.motivo) : hueco("categorizar-rechazo", r.motivo ?? null));

/** Lo pendiente de aplicar, con la última vez dicha en la hora LOCAL del capitán (la marca es UTC). */
const aplicadoVista = (a) => ({ ...a, aplicado_el: a.aplicado_en ? horaLocal(a.aplicado_en) : null });

function estadoDeAplicar(insumos, { simulacion = null, acuse = null, huecos = [] } = {}) {
  return base("aplicar", { aplicado: aplicadoVista(insumos.aplicado), simulacion, acuse, huecos });
}

function verAplicar(insumos) {
  return dibujar(estadoDeAplicar(insumos));
}

async function simularAplicar(insumos, { ctx, ejecutar }) {
  const plan = await aplicarCategorizacion.simular(rutasDeAplicar(ctx), ejecutar);
  const simulacion = plan.ok ? { ok: true, token: plan.token, acuse: acuseVista(plan.acuse) } : { ok: false, huecos: [huecoDelHijo(plan)] };
  return dibujar(estadoDeAplicar(insumos, { simulacion }), plan.ok ? 200 : 409);
}

/** GUARDAR: vuelve a probar sobre lo que hay AHORA, compara el token y escribe por el hijo. */
async function guardarAplicar(insumos, { cuerpo, ctx, ejecutar, releer }) {
  if (!cuerpo.token) return rechazo("Faltan datos", [hueco("peticion-incompleta")], 400);
  const plan = await aplicarCategorizacion.simular(rutasDeAplicar(ctx), ejecutar);
  if (!plan.ok) return dibujar(estadoDeAplicar(insumos, { simulacion: { ok: false, huecos: [huecoDelHijo(plan)] } }), 409);
  const hecho = await aplicarCategorizacion.aplicar(plan, { token: cuerpo.token }, ejecutar);
  if (!hecho.ok) {
    const h = huecoDelHijo(hecho);
    const c = codigoDe(h.clase);
    return dibujar(estadoDeAplicar(insumos, { huecos: [h] }), c === 200 ? 409 : c);
  }
  // Escrito: lo pendiente se relee del disco (el registro lo acaba de dejar el hijo).
  const despues = releer();
  if (!despues.ok) return rechazo("Se escribió, pero no se pudo releer", [hueco("insumos-invalidos", despues.motivo)], 500);
  return dibujar(estadoDeAplicar(despues.insumos, { acuse: textoDeAplicado(acuseVista(hecho.acuse)) }));
}

// ── EL TABLERO DEL HOGAR (pedido del capitán 2026-10-07) ───────────────────────────────────────

/** El ruteo de esta pantalla: «método ruta» → quien la atiende. */
export const RUTEO_APLICAR = Object.freeze({
  [`GET ${RUTAS.aplicar}`]: verAplicar,
  [`POST ${RUTAS.aplicarSimular}`]: simularAplicar,
  [`POST ${RUTAS.aplicarGuardar}`]: guardarAplicar,
});
