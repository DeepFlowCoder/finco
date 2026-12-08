// acciones/presupuesto — «TU PRESUPUESTO» desde la app (mock aprobado por el capitán 2026-11-15):
// el acto de MIRAR. `leer` abre el libro en SÓLO LECTURA por el armado único (`escenario-disco`, la
// MISMA apertura de «Armar escenario»: el tope de acá y el de allá cuentan lo mismo) y `ver` compone
// el estado con los jueces del plan (`presupuesto-modelo`, PURO). Este acto no escribe: los límites
// por categoría se ponen y se retiran con `acciones/limites.mjs`, que lee y dibuja con este mismo
// `ver`. Fijar el nivel sigue siendo del tablero.
//
// EL JUEZ ES EL MISMO QUE EL PLAN: el tope del mes sale de `planVigente` (el `ModeloPagos`), la
// capacidad por nivel de `capacidadDeAbono` y la referencia por categoría de `presupuestoPorCategoria`
// (el tope del nivel DESGLOSADO: la propuesta de finco, que los límites propios del hogar mueven
// sólo donde se pusieron). Nada se recalcula a mano.
//
// CERO ESTADO EN RAM: cada petición relee. Nada de acá imprime.

import { leerEscenario } from "../escenario-disco.mjs";
import {
  ventanaCompleta, promedioDeVentana, necesarioYLibre, capacidadDeAbono, presupuestoPorCategoria, ajusteDeLimitesPorNivel, limitesEnMes, errorDeLimiteEnCategoria, NIVELES_DE_AJUSTE,
  PCT_MIXTO_NECESARIO_POR_DEFECTO, PCT_SINCAT_NECESARIO_POR_DEFECTO,
} from "../presupuesto-modelo.mjs";
import { proyeccionAEsteRitmo } from "../gasto-modelo.mjs";
import { estadoDeQuincena } from "../tablero-hogar-modelo.mjs";
import { glosaDeMotivo } from "../pagos-modelo.mjs";
import { declararCobertura, pctEntero } from "../cobertura-declarada.mjs";
import { glosaDe as glosaDeEscenario } from "./escenario.mjs";
import { negativa } from "./comun.mjs";

/** Las glosas propias del acto (las demás salen del plan o del escenario). */
export const GLOSAS_DE_PRESUPUESTO = Object.freeze({
  "ingreso-incompleto": "el registro de ingresos no está completo: el abono por nivel no se calcula (el tope sí, que no depende del ingreso)",
  "no-sobra": "a este nivel no sobra nada para deuda después de lo necesario y lo programado",
  "apartados-sin-medir": "los apartados del plan no se midieron: el abono no se calcula",
  "gasto-no-medido": "sin gasto medido no hay tope: cargar estados o revisar la categorización",
  "sin-nivel": "tu plan no tiene nivel declarado: fíjalo desde el tablero",
  "sin-meses-completos": "todavía no hay meses completos de gasto medido para armar la referencia",
  "sin-raiz": "sin la carpeta de estados no se mide la cobertura: los porcentajes de ingesta quedan ciegos",
  "sin-directorio-de-estados": "la carpeta de estados no está donde se esperaba: no sé hasta dónde llegan tus estados hasta que esté ahí",
  "sin-documentos": "todavía no hay estados de cuenta en tu carpeta ni cuentas registradas: no hay meses que medir",
  "sin-categorias": "sin taxonomía no hay referencia por categoría: la categorización no compuso",
});

/** La glosa de un motivo: la propia, la del plan o la del escenario. Nunca vacía. */
export function glosaDe(motivo) {
  if (motivo == null) return null;
  return GLOSAS_DE_PRESUPUESTO[motivo] ?? glosaDeMotivo(motivo) ?? glosaDeEscenario(motivo) ?? `no se pudo calcular (${motivo})`;
}

/**
 * El estado del acto, leído UNA vez y en sólo lectura. `rutas` = {db, raiz?, taxonomia?, local?,
 * store?}: con las rutas de la categorización viva de la app, la referencia compone como en el tablero.
 */
export function leer(rutas, { hoy } = {}) {
  const categorizacion = rutas.taxonomia ? { taxonomyPath: rutas.taxonomia, localPath: rutas.local, storePath: rutas.store } : null;
  let r;
  try {
    r = leerEscenario({ dbPath: rutas.db, raiz: rutas.raiz ?? null, hoy, categorizacion, quien: "app-local /presupuesto" });
  } catch (e) {
    return negativa("modelo-ilegible", { detalle: e?.codigo ?? e?.code ?? "modelo-ilegible" });
  }
  if (!r.ok) return negativa("modelo-ilegible", { detalle: r.motivo });
  return { ok: true, hoy, rutas, modelo: r.modelo, insumos: r.insumos, filas: r.filas, tax: r.tax, base: r.base };
}

/** El estado de la página: lo que el plan vigente dice, compuesto con los jueces de siempre. PURO. */
export function ver(est) {
  const b = est.base;
  const v = b.vigente;
  const pres = est.insumos.presupuesto ?? {};
  const porMes = b.porMes ?? null;
  const motivoGasto = porMes ? null : (pres.motivo ?? "gasto-no-medido");
  const pctMixto = v.pct_mixto ?? PCT_MIXTO_NECESARIO_POR_DEFECTO;
  const pctSincat = v.pct_sincat ?? PCT_SINCAT_NECESARIO_POR_DEFECTO;
  const apartados = b.apartados?.total?.centavos ?? null;
  const limites = b.limites ?? {};
  const nLimites = Object.keys(limitesEnMes(limites, est.hoy.slice(0, 7))).length;

  // LA CAPACIDAD POR NIVEL (el MISMO juez que el plan; el abono exige ingreso completo y apartados medidos).
  let capacidad = { ok: false, motivo: motivoGasto ?? "sin-meses-completos" };
  if (porMes) {
    const { ventana } = ventanaCompleta({ porMes, hoy: est.hoy });
    if (ventana.length) {
      const GASTO = promedioDeVentana({ porMes, ventana });
      const { necesarioTotal, libreActual } = necesarioYLibre({ GASTO, pctMixtoNec: pctMixto, pctSincatNec: pctSincat, reduccionVida: b.reduccion });
      capacidad = {
        ok: true,
        niveles: capacidadDeAbono({
          ingresoTotal: b.ingreso.total, ingresoCompleto: b.ingreso.completo,
          necesarioTotal, libreActual,
          programadoNoDescontado: b.programado.programadoNoDescontado,
          apartadosCentavos: apartados ?? 0,
          ajusteDeLimites: ajusteDeLimitesPorNivel({ porMes, tax: est.tax, hoy: est.hoy, niveles: NIVELES_DE_AJUSTE, pctMixtoNec: pctMixto, pctSincatNec: pctSincat, limites }),
        }).map((n) => ({ nombre: n.nombre, nivel: n.nivel, tope_centavos: n.tope, abono_centavos: n.abono, motivo: n.motivo })),
      };
    }
  }

  // LO GASTADO CONTRA SU REFERENCIA, POR CATEGORÍA (la referencia es la propuesta de finco: el
  // promedio de la ventana recortado al nivel, el tope del nivel desglosado; donde el hogar puso su
  // límite rige el límite, SPEC-tablero§4).
  let porCategoria = { ok: false, motivo: motivoGasto ?? "sin-categorias" };
  if (porMes && est.tax && Number.isFinite(v.nivel.pct)) {
    const pc = presupuestoPorCategoria({ porMes, tax: est.tax, hoy: est.hoy, nivelPct: v.nivel.pct, pctMixtoNec: pctMixto, pctSincatNec: pctSincat, limites });
    // Sólo con límite propio (hoy o en el mes comparado) la fila lleva su propuesta, su límite y su
    // palabra. `admite_limite` lo dice el MISMO juez del hijo que lo guardaría: la página no lo decide.
    const admite = (f) => ({ admite_limite: !errorDeLimiteEnCategoria(est.tax, f.categoria) });
    const conLimite = (f) => (f.limite == null && !("limite_del_mes" in f) ? {} : {
      propuesta_centavos: f.propuesta, limite_centavos: f.limite, ...("limite_desde" in f ? { limite_desde: f.limite_desde } : {}),
      ...("limite_del_mes" in f ? { limite_del_mes_centavos: f.limite_del_mes } : {}),
      estado: f.estado, pct_del_limite: f.pct_del_limite,
    });
    porCategoria = pc.ok
      ? {
        ok: true,
        comparado: pc.comparado,
        libres: pc.libres.map((f) => ({ categoria: f.categoria, cubeta: f.cubeta, gastado_centavos: f.gastado, referencia_centavos: f.referencia, direccion: f.direccion, ...admite(f), ...conLimite(f) })),
        sin_categoria: {
          categoria: pc.sin_categoria.categoria, cubeta: pc.sin_categoria.cubeta,
          gastado_centavos: pc.sin_categoria.gastado, referencia_centavos: pc.sin_categoria.referencia, direccion: pc.sin_categoria.direccion,
          proporcion: pc.sin_categoria.proporcion,
        },
        no_recorta: pc.no_recorta.map((f) => ({ categoria: f.categoria, cubeta: f.cubeta, gastado_centavos: f.gastado, referencia_centavos: f.referencia, direccion: f.direccion, ...admite(f), ...conLimite(f) })),
      }
      : { ok: false, motivo: pc.motivo };
  } else if (porMes && est.tax && !Number.isFinite(v.nivel.pct)) {
    porCategoria = { ok: false, motivo: "sin-nivel" };
  }

  // El insumo trae el MAPA de cobertura entero; la página dice un porcentaje entero, el MISMO de la
  // tira (`declararCobertura` + `pctEntero`). Sin meses exigibles no hay porcentaje: lo dice su motivo.
  const cob = est.insumos.cobertura ?? null;
  const decl = cob ? declararCobertura({ cobertura: cob.cobertura, hasta: cob.hasta }) : null;
  const motivoCobertura = cob ? (cob.motivo ?? decl.motivo) : "sin-raiz";
  const motivos = new Set([motivoGasto, capacidad.motivo, porCategoria.motivo, v.motivo, motivoCobertura,
    ...(capacidad.niveles ?? []).map((n) => n.motivo)].filter(Boolean));

  // «LLEVAS GASTADO» Y LA PROYECCIÓN «A ESTE RITMO» (mock aprobado 2026-11-15): el gasto libre del
  // MES EN CURSO contra su tope (necesario y deuda no entran al tope: van aparte, como en la
  // referencia), y a este ritmo en qué cerraría. Sólo cuando el comparado ES el mes en curso; el
  // juez de días es el MISMO `proyeccionAEsteRitmo` de «Tu gasto» (un solo juez, y calla donde los
  // datos no la sostienen: día 1–2, sin gasto, sin tope para el porcentaje).
  let proyeccion = null;
  if (porCategoria.ok && porCategoria.comparado.tipo === "en-curso") {
    const gastado = [...porCategoria.libres, porCategoria.sin_categoria].reduce((a, f) => a + f.gastado_centavos, 0);
    const base = { hoy: est.hoy, periodo: { tipo: "mes", mes: porCategoria.comparado.mes }, parcial: true, total_centavos: gastado, n: porCategoria.comparado.n_filas };
    const ritmo = proyeccionAEsteRitmo(base);
    const topeOk = Number.isInteger(v.tope_centavos) && v.tope_centavos > 0;
    proyeccion = {
      mes: porCategoria.comparado.mes,
      gastado_centavos: gastado,
      pct_tope: topeOk ? Math.round((gastado / v.tope_centavos) * 100) : null,
      // Sólo la cara del resumen: el MISMO juez del tablero, con ventana mensual en la vista.
      estado: estadoDeQuincena(gastado, v.tope_centavos).estado,
      proyectado_centavos: ritmo?.proyectado_centavos ?? null,
      transcurridos: ritmo?.transcurridos ?? null,
      dias_mes: ritmo?.dias_mes ?? null,
    };
  }

  return {
    hoy: est.hoy,
    presupuesto: {
      nivel: { nombre: v.nivel.nombre ?? null, pct: v.nivel.pct ?? null, fuente: v.nivel.fuente },
      tope: { ok: Number.isInteger(v.tope_centavos), centavos: v.tope_centavos ?? null, motivo: Number.isInteger(v.tope_centavos) ? null : (v.motivo ?? "sin-nivel") },
      proyeccion,
      diario: v.diario ?? { minimo: null, maximo: null, tope_quincena: null },
      a_deuda: { ok: Number.isInteger(v.a_deuda_centavos), centavos: v.a_deuda_centavos ?? null, libre_en: v.libre_en ?? null, motivo: Number.isInteger(v.a_deuda_centavos) ? null : v.motivo },
      capacidad,
      por_categoria: porCategoria,
      cobertura: {
        pct: pctEntero(decl),
        hasta: cob?.hasta ?? null,
        motivo: motivoCobertura,
      },
      apartados_centavos: apartados,
      // Sólo con límites propios que rigen hoy: los textos de la página dicen que el tope ya los lleva.
      ...(nLimites ? { limites: { n: nLimites } } : {}),
    },
    glosas: Object.fromEntries([...motivos].map((m) => [m, glosaDe(m)])),
  };
}

export const presupuesto = Object.freeze({ leer, ver });
