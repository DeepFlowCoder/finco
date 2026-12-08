// acciones/suscripciones — la PANTALLA «Suscripciones y comisiones» (`SPEC-app-local§suscripciones`,
// PR 6) sobre el acto de siempre (`acciones/recurrentes.mjs`, PR 5). Aquí no hay juez nuevo:
//
//   · lo que se cobra solo, su confianza y su evidencia los dice el DETECTOR (`recurrentes-modelo`)
//     y las comisiones su bloque (`comisiones-modelo`), tal cual;
//   · la decisión vigente y su ESTADO los deriva el acto (`ver`, sobre `estadoDeDecision`);
//   · «Si la cancelas…» y «Antes de guardar» son la MISMA simulación de «Plan» (`efectoEnElPlan`,
//     con `baja.<categoría>`, PR 4), por cargo y por lote;
//   · simular y aplicar SON los del acto: el token, la huella y `recurrente-cambio` no se copian.
//
// Lo único propio es la FORMA: juntar en un renglón por cargo lo que esos jueces ya dijeron, en
// centavos enteros (la vista redondea), con los nombres de comercio que sólo ve la Mac (recibo 0328).
//
// PURO salvo `leer` (el armado único, sólo lectura) y `aplicar` (escribe por el io que recibe).

import { recurrentes as acto, ver as verActo, efectoEnElPlan } from "./recurrentes.mjs";
import { variablesVigentes } from "../escenario.mjs";
import { cuerpoDeVariables, glosaDe as glosaDeEscenario } from "./escenario.mjs";
import { DIAS_DE_NUEVO } from "../gasto-modelo.mjs";
import { juliano } from "../gasto-observacion.mjs";

/** Las glosas propias de esta pantalla; las demás son las de «Plan». */
export const GLOSAS_DE_SUSCRIPCIONES = Object.freeze({
  "sin-plan": "tu plan vigente no se pudo leer del tablero: no hay fecha ni interés con qué comparar",
});
export const glosaDe = (motivo) => GLOSAS_DE_SUSCRIPCIONES[motivo] ?? glosaDeEscenario(motivo);

export const leer = (rutas, opciones) => acto.leer(rutas, opciones);
export const simular = (est, respuestas) => acto.simular(est, respuestas);
export const aplicar = (plan, opciones, io) => acto.aplicar(plan, opciones, io);

/** El último día observado de cada carpeta (`null`: ningún estado cargado). */
function hastaDe(intervalos, institucion) {
  const xs = intervalos.filter((v) => v.institucion === institucion).map((v) => v.hasta).sort();
  return xs.at(-1) ?? null;
}

/** El efecto de UN lote de bajas como lo dibuja la pantalla: el hecho y la diferencia contra el plan. */
function efectoDibujable(est, ef) {
  const vig = est.base?.vigente ?? null;
  const dif = ef.diferencia ?? null;
  const esc = ef.escenario ?? null;
  const deja = ef.bajas.length ? ef.bajas.reduce((a, b) => a + b.centavos, 0) : null;
  const suma = esc && Number.isInteger(esc.abono_centavos) && Number.isInteger(vig?.abono_centavos) ? esc.abono_centavos - vig.abono_centavos : null;
  return {
    deja_de_salir_centavos: deja,
    abono_suma_centavos: suma,
    // Lo que tu nivel ya suponía recortado: el factor de su cubeta, dicho, para no contarlo dos veces.
    ya_lo_pedia_centavos: deja !== null && suma !== null ? deja - suma : null,
    libre_antes: vig?.libre_en ?? null,
    libre_despues: esc?.libre_en ?? null,
    meses: dif?.meses ?? null, meses_direccion: dif?.meses_direccion ?? null,
    interes_centavos: dif?.interes_centavos ?? null, interes_direccion: dif?.interes_direccion ?? null,
    fuera: ef.fuera,
    motivo: ef.motivo ?? dif?.motivo ?? null,
  };
}

/** «Si la cancelas…»: la MISMA simulación del lote, con sólo ESE cargo marcado «Cancelar». */
function efectoDeUno(est, it) {
  if (!it.suma || it.estado === "cancelar-confirmada") return null;
  const ef = efectoEnElPlan(est, { items: [{ ...it, decision: "cancelar", estado: "sin-decidir" }] });
  if (ef.fuera) return null;
  const e = efectoDibujable(est, ef);
  return { deja_de_salir_centavos: e.deja_de_salir_centavos, libre_antes: e.libre_antes, libre_despues: e.libre_despues, meses: e.meses, meses_direccion: e.meses_direccion, interes_centavos: e.interes_centavos, interes_direccion: e.interes_direccion, motivo: e.motivo };
}

const costoDibujable = (c) => (c ? { al_mes_centavos: c.al_mes_centavos, al_anio_centavos: c.al_anio_centavos, aproximado: Boolean(c.aproximado), a_tu_ritmo: Boolean(c.a_tu_ritmo) } : null);

/**
 * Un renglón por cargo: lo del acto (`ver`) junto con lo que el detector o las comisiones dijeron de
 * ese mismo grupo (nombre, origen, evidencia, avisos, cómo se evita).
 */
function renglones(est, vista) {
  const sus = new Map([...est.deteccion.recurrentes, ...est.deteccion.ya_no_cobran].map((r) => [r.id, r]));
  const com = new Map(est.comisiones.grupos.map((g) => [g.id, g]));
  return vista.items.filter((it) => it.ancla).map((it) => {
    const r = it.tipo === "suscripcion" ? sus.get(it.id) : null;
    const g = it.tipo === "comision" ? com.get(it.id) : null;
    const cp = r?.importe?.cambio_de_precio ?? (g?.ritmo?.importe?.cambio_de_precio ?? null);
    const primero = it.cobros[0]?.fecha ?? null;
    const base = {
      tipo: it.tipo, ancla: it.ancla,
      nombre: r?.comercio ?? null,
      institucion: it.institucion ?? null, categoria: it.categoria ?? null,
      origen: r?.origen ?? null, regla: r?.regla ?? null,
      clase: g?.clase ?? null,
      confianza: it.confianza, ciclo: it.ciclo ?? null, vida: it.vida ?? null,
      proximo: r?.vida?.proximo ?? g?.ritmo?.vida?.proximo ?? null,
      costo: costoDibujable(it.costo),
      suma: it.suma,
      decision: it.decision, estado: it.estado, cobros_despues: it.cobros_despues, confirma_hasta: it.confirma_hasta ?? null,
      cobros_n: it.cobros.length, desde: primero,
      ultimo: { fecha: it.cobros.at(-1).fecha, importe_centavos: it.cobros.at(-1).importe_centavos },
      ritmo: g ? g.ritmo.dicho : null,
      avisos: {
        subio: cp && cp.direccion === "subio" ? { antes_centavos: cp.antes_centavos, ahora_centavos: cp.ahora_centavos, desde: cp.desde } : null,
        tambien_en: r?.tambien_en ?? [],
        // «Nueva»: la regla de las fugas de «Tu gasto» (su primer cobro cae en los últimos
        // `DIAS_DE_NUEVO` días), sobre la racha entera: sin un corte, la racha llega al cobro más viejo.
        nueva: Boolean(r && r.corte === null && primero && juliano(est.hoy) - juliano(primero) <= DIAS_DE_NUEVO),
      },
      evidencia: (r ?? g).evidencia,
      etiqueta: r?.etiqueta ?? null,
      como_se_evita: g ? { texto: g.como_se_evita.texto, lleva_a: [...g.como_se_evita.lleva_a] } : null,
    };
    return { ...base, efecto: efectoDeUno(est, it) };
  });
}

/**
 * EL ESTADO DE LA PÁGINA. `simulacion` es un plan del acto ya simulado (o `null`); la pantalla dibuja
 * la vista DESPUÉS de esas decisiones (lo marcado queda marcado) y su efecto en «Antes de guardar».
 */
export function ver(est, { plan = null } = {}) {
  const vista = plan?.ok ? plan.vista : verActo(est);
  const items = renglones(est, vista);
  // «Se cobra solo»: Segura + Probable activos, más lo cancelado que todavía no se confirma (el acto
  // ya dice qué `suma`); lo cancelado y confirmado sale de la suma y se dice debajo.
  const suman = items.filter((it) => it.suma && it.estado !== "cancelar-confirmada");
  const se_cobra = {
    al_mes_centavos: suman.reduce((a, it) => a + it.costo.al_mes_centavos, 0),
    al_anio_centavos: suman.reduce((a, it) => a + it.costo.al_anio_centavos, 0),
    suscripciones: suman.filter((it) => it.tipo === "suscripcion").length,
    comisiones: suman.filter((it) => it.tipo === "comision").length,
    aproximado: suman.some((it) => it.costo.aproximado),
    fuera: {
      posibles: items.filter((it) => it.confianza === "posible").length + est.comisiones.posibles.length,
      ya_no_cobran: items.filter((it) => it.vida === "ya-no-cobra").length,
      confirmadas: items.filter((it) => it.estado === "cancelar-confirmada").length,
    },
  };
  // D4 = a: lo de tus padres y lo atribuido a tu hermano va con su etiqueta y un subtotal propio, y
  // suma a todo (filtrar no reduce la deuda, recibo 0346).
  const etiquetadas = [["padres", (e) => e?.beneficiario === "padres"], ["hermano", (e) => e?.atribucion === "hermano"]]
    .map(([etiqueta, es]) => {
      const xs = suman.filter((it) => es(it.etiqueta));
      return { etiqueta, n: xs.length, al_mes_centavos: xs.reduce((a, it) => a + it.costo.al_mes_centavos, 0) };
    }).filter((x) => x.n > 0);
  // La banda de confianza: una carpeta que no llega a hoy y tiene cobros esperados en su hueco.
  const instituciones = [...new Set(items.map((it) => it.institucion).filter(Boolean))].sort();
  const carpetas = instituciones.map((institucion) => ({ institucion, hasta: hastaDe(est.intervalos, institucion) }));
  const banda = carpetas.map((c) => ({ ...c, esperados: items.filter((it) => it.institucion === c.institucion && it.vida === "sin-confirmar").length }))
    .filter((b) => b.esperados > 0);
  const ctx = est.comisiones.contexto;
  const suscripciones = {
    hoy: est.hoy, banda, se_cobra, etiquetadas,
    contexto: ctx ? { intereses_centavos: ctx.intereses_centavos, iva_centavos: ctx.iva_centavos, n_meses_medidos: ctx.n_meses_medidos ?? 0 } : null,
    items,
    debiles: est.deteccion.debiles,
    comisiones_posibles: est.comisiones.posibles.map((p) => ({ fecha: p.fecha, institucion: p.institucion, categoria: p.categoria, clase: p.clase, importe_centavos: p.importe_centavos })),
    huerfanas: vista.huerfanas,
    carpetas,
  };
  let simulacion = null;
  if (plan?.ok) {
    const efecto = efectoDibujable(est, plan.efecto);
    const bajas = Object.fromEntries(plan.efecto.bajas.map((b) => [b.categoria, b.centavos]));
    simulacion = {
      token: plan.token,
      conteos: Object.fromEntries(["conservar", "cancelar", "revisar", "quitar"].map((k) => [k, plan.aceptadas.filter((a) => (a.decision ?? "quitar") === k).length])),
      invalidas: plan.veredictos.filter((v) => !v.ok).length,
      deseadas: plan.aceptadas.map((a) => ({ ancla: a.ancla, decision: a.decision })),
      efecto: {
        ...efecto,
        // «Verlo en Plan →»: las variables de tu plan con esas bajas, para `/escenario` (no se guardan).
        plan: plan.efecto.escenario && est.base?.vigente ? cuerpoDeVariables(est.base, { ...variablesVigentes(est.base), bajas }) : null,
      },
    };
  }
  const motivos = new Set([...items.map((it) => it.efecto?.motivo), simulacion?.efecto.motivo].filter(Boolean));
  return { hoy: est.hoy, suscripciones, simulacion, glosas: Object.fromEntries([...motivos].map((m) => [m, glosaDe(m)])) };
}

export const suscripciones = Object.freeze({ leer, ver, simular, aplicar });
