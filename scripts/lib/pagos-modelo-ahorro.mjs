// @ts-check
// pagos-modelo-ahorro — the savings mode of the payments model: the cells `construirModeloPagos`
// shows for the budget, the scenarios and the date that pays everything. Pure.

import { celda, paso, destino, SUPUESTO_TOPE_CON_LIMITES, trazaConLimites, pasosRestados } from "./pagos-contrato.mjs";
import { construirModoAhorro, tramosDeTarjeta, COLCHON_PREVIO_FRACCION } from "./plan-ahorro.mjs";
import { glosaDeMotivo, sinDato, declarado, derivado, supuestoCalculado } from "./pagos-modelo-celdas.mjs";

// El MODO AHORRO (PR-2 del plan de salida de deudas, SPEC-tablero§14-I).
const SUPUESTO_GASTO = "promedio de los meses completos, con tus categorías de hoy; lo mixto y lo sin categoría se parten con tu porcentaje (o el de por defecto)";
const SUPUESTO_TOPE = "el gasto libre promedio de los meses completos × el % de tu nivel; lo mixto y lo sin categoría se parten con tu porcentaje (o el de por defecto)";
const SUPUESTO_QUINCENA = "el tope del mes ÷ 2: la ventana es la quincena";
const SUPUESTO_DIARIO = "(el tope del mes − apartados) ÷ días del mes, como rango de ±15 %: nunca una cifra exacta";
const SUPUESTO_SEGUIMIENTO = "lo gastado en lo libre desde tu último pago, con tus categorías de hoy (lo provisional del export no entra al cuadre); el margen es el tope de la ventana − lo gastado − el apartado de la ventana, o el saldo de tus cuentas de gasto si es menor; el rango lo reparte entre los días que quedan, ±15 %";
const SUPUESTO_TOPE_VENTANA = "el tope del mes ÷ las veces que cobras al mes según tu calendario; sin calendario, ÷ 2";
const SUPUESTO_APARTADO_VENTANA = "los apartados del mes ÷ las veces que cobras al mes, redondeado hacia arriba al centavo";
const SUPUESTO_INGRESO_DEL_PLAN = "el neto mensual de cada ingreso de tu registro, sumado";
const SUPUESTO_LIBRE_MES = "el gasto libre de ese mes completo; lo mixto y lo sin categoría se parten con tu porcentaje (o el de por defecto)";
const SUPUESTO_A_DEUDA = "ingreso de tu registro − necesario − gasto libre conservado − apartados; incluye las mensualidades de préstamos, que el plan cobra aparte: lo mismo cada mes en los dos órdenes";
const SUPUESTO_ABONO_ORDEN = "lo que va a deuda cada mes menos las mensualidades programadas de ESTE orden: el abono que rueda";
const SUPUESTO_SIMULACION = "la simulación del plan: cada mes cobra el interés (tasa anual ÷ 12), paga lo programado y el abono rueda en el orden; las compras a meses sin intereses pagan su parcialidad; no modela pagos mínimos ni abonos extraordinarios";
const SUPUESTO_COSTO = "interés (o meses) del orden alternativo menos el del recomendado, al nivel elegido, con lo mismo a deuda cada mes";
const SUPUESTO_COMPROMISO = "el saldo del préstamo marcado ÷ su plazo restante: el abono fijo de compromiso del orden recomendado";
const SUPUESTO_COLCHON = "una fracción de lo necesario del mes: medio mes antes de acelerar, un mes en total";
const SUPUESTO_COLCHON_PREVIO_META = "medio mes de lo necesario, sin pasar del objetivo de tu meta del colchón";
const SUPUESTO_DEDUCIBLE_GMM = "el mayor deducible de tus seguros de gastos médicos mayores: un siniestro paga un deducible";
const SUPUESTO_COLCHON_FALTA = "el previo menos lo que ya apartaste en tu meta del colchón; sin meta, o sin avance medido, el previo entero";
const SUPUESTO_SALDAR = "el abono constante más chico que salda toda la deuda en esa fecha, en el orden declarado";

/** Dirección de una diferencia (alternativa − recomendado), sin cifra: «más», «menos», «igual». */
const direccion = (x) => (x > 0 ? "mas" : x < 0 ? "menos" : "igual");

/**
 * Capa 4, segunda mitad: el presupuesto, los escenarios (niveles × órdenes), la recomendación de
 * orden y el abono que salda todo en una fecha. QUIEN CALCULA es `plan-ahorro.mjs` (compone PR-1 y
 * el motor de deuda); acá sólo se vuelve cada número una `Celda` con su supuesto y su motivo.
 */
export function modoAhorroDe({ hoy, insumos, tarjetas, prestamos, decl, fichaPor, ordenAv, verificadoEn }) {
  const pres = insumos.presupuesto ?? {};
  const tramosPor = new Map(tarjetas.map((t) => {
    const f = fichaPor.get(t.etiqueta);
    const declarado = decl.diferido_por_etiqueta?.[t.etiqueta]?.centavos;
    const promos = f?.msi?.estado === "medido"
      ? f.msi.promos.map((p) => ({ saldo_centavos: p.saldo.centavos, mensualidad_centavos: p.mensualidad.centavos, restantes: p.restantes }))
      : null;
    return [t.etiqueta, tramosDeTarjeta({
      etiqueta: t.etiqueta,
      totalCentavos: t.saldo_centavos,
      // La palabra del capitán gana sobre lo medido, como en `planDeCortes` (dicha en la ficha).
      diferidoCentavos: Number.isInteger(declarado) ? declarado : f?.diferido?.centavos ?? null,
      promos,
      parcialidadDeclarada: decl.parcialidad_por_etiqueta?.[t.etiqueta] ?? null,
    })];
  }));
  const a = construirModoAhorro({
    hoy, ordenAv, tramosPor, prestamos, verificadoEn, decl,
    // D3 = b (PR 8 de §suscripciones): el plan lee la ventana CON las bajas confirmadas restadas;
    // sin esa clave (sin confirmadas), la composición cruda de siempre.
    gastoPorMes: pres.gasto_por_mes_plan ?? pres.gasto_por_mes ?? null, motivoGasto: pres.motivo ?? null,
    ingresos: pres.ingresos ?? [], prestaciones: pres.prestaciones ?? [], participantes: pres.participantes ?? [],
    // D6: las metas (y lo que mide su avance) para el colchón. Sin la clave, no hay metas: la regla.
    horizonte: insumos.horizonte ? { ...insumos.horizonte, verificaciones: insumos.verificaciones ?? [] } : null,
    // D-G: el deducible del GMM es piso del previo del colchón (de la regla; una meta lo acota).
    seguros: insumos.seguros ?? [], gastosFijos: insumos.gastos_fijos ?? [],
    cuentas: insumos.cuentas ?? [], verificaciones: insumos.verificaciones ?? [], tax: pres.tax ?? null,
  });

  const deriv = (c, supuesto, motivo, extra = {}) => (Number.isInteger(c) ? derivado(c, supuesto, extra) : sinDato(motivo ?? "escenario-no-simulado", extra));
  const p = a.presupuesto;
  const motivoP = p.motivo ?? "gasto-no-medido";
  const necesario = deriv(p.gasto?.necesario_centavos, SUPUESTO_GASTO, motivoP);
  const gastoLibre = deriv(p.gasto?.libre_centavos, SUPUESTO_GASTO, motivoP);
  // LA CUENTA, PASO A PASO (v5, recibo 0390): los operandos son las MISMAS celdas que el modelo ya
  // trae, y cada uno dice a dónde lleva (los movimientos de la ventana, tu registro, tu presupuesto).
  const aGastoDeVentana = p.ventana?.desde ? destino("gasto", { desde: p.ventana.desde, hasta: p.ventana.hasta }) : null;
  const ingresoDelPlan = Number.isInteger(a.ingreso?.total_centavos) ? derivado(a.ingreso.total_centavos, SUPUESTO_INGRESO_DEL_PLAN) : null;
  const trazaDeNivel = (pct) => ({ pasos: [paso("base", "gasto-libre-promedio", { celda: gastoLibre, a: aGastoDeVentana }), paso("por", "nivel", { pct })] });
  // Con límites propios (SPEC-tablero§4) el tope y lo necesario de un nivel dicen su parte de Σ(límite − propuesta), lo necesario en renglones de la cuenta de deuda; sin ellos, las celdas de siempre.
  const topeDeNivel = (n) => (n.ajusteLimites ? derivado(n.topeMensual, SUPUESTO_TOPE_CON_LIMITES, { traza: trazaConLimites({ derivado, base: derivado(n.topeMensual - n.ajusteLimites, SUPUESTO_TOPE, { traza: trazaDeNivel(n.pct) }), clave: "tope-del-nivel", parte: "limites-propios", ajuste: n.ajusteLimites }) }) : derivado(n.topeMensual, SUPUESTO_TOPE, { traza: trazaDeNivel(n.pct) }));
  const pasosDeNecesario = (n) => (n?.ajusteNecesario ? pasosRestados(trazaConLimites({ derivado, base: necesario, clave: "necesario-medido", parte: "limites-en-lo-necesario", ajuste: n.ajusteNecesario, a: aGastoDeVentana })) : [paso("menos", "necesario", { celda: necesario, a: aGastoDeVentana })]);
  const trazaDeADeuda = (tope, n) => ({
    pasos: [
      paso("base", "ingreso", { celda: ingresoDelPlan, a: destino("registro") }),
      ...pasosDeNecesario(n),
      paso("menos", "libre-conservado", { celda: tope, a: destino("presupuesto") }),
      paso("menos", "apartados", { celda: p.apartados.total, a: destino("presupuesto") }),
    ],
  });
  const presupuesto = /** @type {Record<string, any>} */ ({
    motivo: p.motivo,
    ventana: p.ventana, ...(Object.keys(decl.limite_por_categoria ?? {}).length ? { limites: decl.limite_por_categoria } : {}),
    parametros: a.parametros,
    necesario, gasto_libre: gastoLibre,
    dias: p.dias, margen_pct: p.margen_pct,
    apartados: p.apartados, piso_caja: p.piso_caja,
    niveles: p.niveles.map((n) => ({
      nombre: n.nombre, pct: n.pct, elegido: n.elegido,
      tope: topeDeNivel(n),
      tope_quincena: derivado(n.topeQuincena, SUPUESTO_QUINCENA),
      diario: { minimo: deriv(n.minimo, SUPUESTO_DIARIO, "apartados-sin-medir"), maximo: deriv(n.maximo, SUPUESTO_DIARIO, "apartados-sin-medir") },
    })),
    ultimo_mes: p.ultimo_mes
      ? { mes: p.ultimo_mes.mes, libre: derivado(p.ultimo_mes.libre_centavos, SUPUESTO_LIBRE_MES, { periodo: p.ultimo_mes.mes }), dentro_del_tope: p.ultimo_mes.dentro_del_tope }
      : null,
    propuesta: p.propuesta,
    // D6: con meta `colchon` su objetivo es la palabra del capitán (`declarado`); sin ella, la regla
    // (`derivado`) y `fuente`/`motivo` lo DICEN. `apartado` es la celda de `progresoDeHorizonte`,
    // intacta (trae su glosa); sin meta que medir, un hueco con el motivo de la regla.
    colchon: a.colchon
      ? {
        // La cuenta del previo sólo cuando ES la fracción de lo necesario (ni el deducible lo subió ni la meta lo acotó).
        previo: derivado(a.colchon.previo_centavos, a.colchon.fuente === "meta" ? SUPUESTO_COLCHON_PREVIO_META : SUPUESTO_COLCHON, {
          traza: Number.isInteger(necesario.centavos) && a.colchon.previo_centavos === Math.round(necesario.centavos * COLCHON_PREVIO_FRACCION)
            ? { pasos: [paso("base", "necesario", { celda: necesario, a: aGastoDeVentana }), paso("por", "fraccion-de-mes", { pct: COLCHON_PREVIO_FRACCION * 100 })] } : null,
        }),
        objetivo: a.colchon.fuente === "meta" ? declarado(a.colchon.objetivo_centavos) : derivado(a.colchon.objetivo_centavos, SUPUESTO_COLCHON),
        paralelo_pct: a.colchon.paralelo_pct,
        por_nivel: a.colchon.por_nivel,
        fuente: a.colchon.fuente,
        meta: a.colchon.meta,
        motivo: a.colchon.motivo,
        glosa: glosaDeMotivo(a.colchon.motivo),
        apartado: a.colchon.apartado ?? sinDato(a.colchon.motivo_apartado),
        falta_previo: derivado(a.colchon.falta_previo_centavos, SUPUESTO_COLCHON_FALTA),
        // D-G (a) de §documentos: el deducible del GMM, piso del previo de la regla. Sin él, el hueco
        // nombrado (`sin-gmm`, `gmm-sin-deducible`) y la regla de siempre.
        deducible_gmm: Number.isInteger(a.colchon.deducible_gmm_centavos)
          ? derivado(a.colchon.deducible_gmm_centavos, SUPUESTO_DEDUCIBLE_GMM)
          : sinDato(a.colchon.motivo_deducible ?? "sin-gmm"),
        deducible_sube_previo: a.colchon.deducible_sube_previo,
        deducible_acotado_por_meta: a.colchon.deducible_acotado_por_meta,
      }
      : null,
    reglas: a.reglas,
    ingreso: a.ingreso,
    seguimiento: p.seguimiento
      ? {
        mes: p.seguimiento.mes,
        dia: p.seguimiento.dia,
        quincena: p.seguimiento.quincena,
        desde: p.seguimiento.desde,
        hasta: p.seguimiento.hasta,
        ventana: p.seguimiento.ventana,
        dias_restantes: p.seguimiento.diasRestantes,
        provisional: p.seguimiento.provisional,
        n_provisional: p.seguimiento.n_provisional,
        n_filas: p.seguimiento.n_filas,
        gastado_mes: derivado(p.seguimiento.gastadoMes, SUPUESTO_SEGUIMIENTO, { periodo: p.seguimiento.mes }),
        gastado_quincena: derivado(p.seguimiento.gastadoQuincena, SUPUESTO_SEGUIMIENTO, { periodo: p.seguimiento.mes }),
        por_dia: Object.entries(p.seguimiento.porDia).map(([dia, centavos]) => ({
          dia: Number(dia), gasto: derivado(centavos, SUPUESTO_SEGUIMIENTO, { periodo: p.seguimiento.mes }),
        })),
        niveles: p.seguimiento.rangos.map((r) => {
          const s = p.seguimiento;
          // El tope de ESTA quincena al nivel, el MISMO del que sale `disponible` (aditivo: el Tablero
          // del hogar dibuja «gastado contra su tope» sin restar nada en la cara).
          const topeVentana = derivado(r.topeQuincena, SUPUESTO_TOPE_VENTANA, { periodo: s.mes });
          const apartado = deriv(r.apartadoQuincena, SUPUESTO_APARTADO_VENTANA, r.motivo, { periodo: s.mes });
          const gastado = derivado(s.gastadoQuincena, SUPUESTO_SEGUIMIENTO, { periodo: s.mes });
          // La cuenta de lo disponible (v5): o manda el saldo de tus cuentas de gasto, o tope − gastado − apartado.
          const traza = !Number.isInteger(r.disponible) ? null
            : r.mandaLaCaja ? { pasos: [paso("base", "saldo-de-gasto", { celda: p.piso_caja.saldo, a: destino("registro") })] }
              : {
                pasos: [
                  paso("base", "tope-ventana", { celda: topeVentana, a: destino("presupuesto") }),
                  paso("menos", "gastado-ventana", { celda: gastado, a: destino("gasto", { desde: (s.ventana?.desde ?? s.mes).slice(0, 7), hasta: s.mes }) }),
                  paso("menos", "apartado-ventana", { celda: apartado, a: destino("presupuesto") }),
                ],
              };
          return {
          nombre: r.nombre, pct: r.pct, elegido: r.elegido,
          tope_quincena: topeVentana,
          apartado,
          antes_de_caja: deriv(r.disponibleSinCaja, SUPUESTO_SEGUIMIENTO, r.motivo),
          manda_la_caja: r.mandaLaCaja ?? false,
          disponible: deriv(r.disponible, SUPUESTO_SEGUIMIENTO, r.motivo, { periodo: s.mes, traza }),
          minimo: deriv(r.minimo, SUPUESTO_SEGUIMIENTO, r.motivo, { periodo: p.seguimiento.mes }),
          maximo: deriv(r.maximo, SUPUESTO_SEGUIMIENTO, r.motivo, { periodo: p.seguimiento.mes }),
          };
        }),
      }
      : null,
  });

  const escenarios = a.escenarios.map((e) => [e, p.niveles.find((x) => x.nombre === e.nombre)]).map(([e, n]) => ({
    nombre: e.nombre, pct: e.pct, elegido: e.elegido, motivo: e.motivo, por_lo_que_se_sabe: e.por_lo_que_se_sabe,
    tope: deriv(e.tope_centavos, SUPUESTO_TOPE, e.motivo),
    a_deuda: Number.isInteger(e.a_deuda_centavos)
      ? derivado(e.a_deuda_centavos, SUPUESTO_A_DEUDA, { traza: trazaDeADeuda(n?.ajusteLimites ? topeDeNivel(n) : deriv(e.tope_centavos, SUPUESTO_TOPE, e.motivo), n) })
      : sinDato(e.motivo ?? "escenario-no-simulado"),
    ordenes: e.ordenes.map((o) => ({
      clave: o.clave, motivo: o.motivo, libre_en: o.libre_en, meses: o.meses, hitos: o.hitos,
      abono: deriv(o.abono_centavos, SUPUESTO_ABONO_ORDEN, o.motivo),
      interes: deriv(o.interes_centavos, SUPUESTO_SIMULACION, o.motivo),
      calendario: (o.calendario ?? []).map((c) => ({ mes: c.mes, saldo_total: derivado(c.saldo_total_centavos, SUPUESTO_SIMULACION, { periodo: c.mes }) })),
    })),
  }));

  const r = a.recomendacion;
  const ca = r.costo_alternativa;
  const recomendacion = {
    orden: r.orden, alternativa: r.alternativa, nivel: r.nivel, marcada: r.marcada, otros_prestamos: r.otros_prestamos,
    compromiso: r.compromiso
      ? { etiqueta: r.compromiso.etiqueta, plazo: r.compromiso.plazo, monto: deriv(r.compromiso.centavos, SUPUESTO_COMPROMISO, r.compromiso.motivo) }
      : null,
    costo_alternativa: {
      motivo: ca.motivo,
      interes: deriv(Number.isInteger(ca.interes_centavos) ? Math.abs(ca.interes_centavos) : null, SUPUESTO_COSTO, ca.motivo),
      interes_direccion: Number.isInteger(ca.interes_centavos) ? direccion(ca.interes_centavos) : null,
      meses: Number.isInteger(ca.meses) ? Math.abs(ca.meses) : null,
      meses_direccion: Number.isInteger(ca.meses) ? direccion(ca.meses) : null,
    },
    dial: r.dial.map((d) => ({ pct: d.pct, saldado_marcada: d.saldado_marcada, libre_en: d.libre_en, interes: deriv(d.interes_centavos, SUPUESTO_SIMULACION, "no-se-salda-en-el-horizonte") })),
  };

  const saldar_en = a.saldar_en.map((x) => ({
    meses: x.meses, mes: x.mes, ya_cubierto: x.ya_cubierto, mes_real: x.mes_real, motivo: x.motivo,
    abono: deriv(x.abono_centavos, SUPUESTO_SALDAR, x.motivo),
    interes: deriv(x.interes_centavos, SUPUESTO_SALDAR, x.motivo),
  }));

  // LO QUE SOBRA PARA DEUDA AL MES, al nivel elegido, como el plan lo calcula (aunque haya una
  // declaración: así `ops/pagos.sh declarar` puede mostrarlo antes de preguntar si se fija a mano).
  const k = a.capacidad_calculada;
  presupuesto.capacidad = {
    nivel: { nombre: k.nombre, pct: k.pct, fuente: k.fuente },
    a_deuda: Number.isInteger(k.centavos) ? derivado(k.centavos, supuestoCalculado(k), { motivo: k.motivo }) : sinDato(k.motivo ?? "gasto-no-medido"),
  };

  return { presupuesto, escenarios, recomendacion, saldar_en, capacidad: k };
}
