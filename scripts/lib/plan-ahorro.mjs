// plan-ahorro — el MODO AHORRO del plan de salida de deudas, PR-2 (informe
// finanzas-plan-salir-de-deudas §3, §4, §7.3; SPEC-tablero§14-I). PURO.
//
// QUÉ HACE. Compone, para el `ModeloPagos`, las tres cosas que el plan pide y que ningún módulo
// unía:
//   1. EL PRESUPUESTO — el tope mensual de gasto libre y su diario como RANGO, al nivel elegido;
//   2. LOS ESCENARIOS — los tres niveles de ajuste × dos órdenes de pago, con el mes en que el
//      hogar queda libre, el interés total y los hitos (quién queda en cero cuándo);
//   3. LA RECOMENDACIÓN de orden (D-B) y lo que cuesta la alternativa, en intereses y en meses.
//
// QUÉ NO HACE — la regla del módulo: NO estrena un cálculo que ya existe. La composición del gasto,
// la capacidad por nivel y el diario son de `presupuesto-modelo` (PR-1); la mensualidad de cada
// préstamo, de `normalizarCompromisos` (vía `programadoDePrestamos`); el orden declarado, de
// `ordenPayoff`; la simulación, de `simularPlanDeuda`; el dial, de `tablaDeRepartos`; el abono que
// salda todo en una fecha, de `abonoParaSaldarTodoEn` con las deudas de `deudasDeOrdenPayoff` (las
// MISMAS de `abono-deuda --saldar-en`). Lo único nuevo es REORDENAR las filas que `ordenPayoff` ya
// emitió en el orden que el capitán decidió recomendar, y restar dos resultados.
//
// LAS DECISIONES DEL CAPITÁN (2026-10-06), y dónde vive cada una:
//   · D-A el nivel por defecto es MODERADO (conservar 60 % del gasto libre); el AGRESIVO (30 %) se
//     PROPONE desde el segundo mes si el primero cerró dentro del tope; el CONSERVADOR siempre se ve.
//     El nivel elegido es una DECLARACIÓN (`nivel-de-ajuste`); sin ella, el default se DICE.
//   · D-B el modelo RECOMIENDA un orden: abono FIJO de compromiso al préstamo marcado = su saldo ÷
//     su plazo; todo lo demás en avalancha a las tarjetas por tasa, luego los demás préstamos, y al
//     final el resto del marcado. La alternativa es el orden DECLARADO (el marcado primero,
//     `ordenPayoff`), y su costo se dice en intereses y en meses.
//   · D-C colchón: medio mes de necesario ANTES de acelerar y el resto en paralelo al 10 % del abono.
//     Se CUENTA (meses previos), no se simula: el motor recibe un abono constante y se declara así.
//   · D-D lo mixto y lo sin categoría cuentan 50 % necesario / 50 % libre (dos declaraciones).
//   · D-E los extraordinarios van a la primera deuda del orden, salvo lo que complete el colchón:
//     una REGLA escrita, no un número (el plan no proyecta extraordinarios).
//
// PURO: sin `fs`, sin sqlite, sin reloj (`hoy` entra por parámetro). Centavos enteros. Devuelve
// NÚMEROS CRUDOS; quien los vuelve `Celda` (con su estado, su supuesto y su glosa) es
// `pagos-modelo.mjs`, el único sitio que redacta el contrato.

import {
  ventanaCompleta, promedioDeVentana, necesarioYLibre, ingresoDelRegistro, reduccionDeVida,
  programadoDePrestamos, capacidadDeAbono, topeYDiario, seguimientoDelMes, ajusteDeLimitesPorNivel, limitesEnMes, NIVELES_DE_AJUSTE,
  PCT_MIXTO_NECESARIO_POR_DEFECTO, PCT_SINCAT_NECESARIO_POR_DEFECTO, MARGEN_DIARIO_PCT,
} from "./presupuesto-modelo.mjs";
import { simularPlanDeuda, tablaDeRepartos, abonoParaSaldarTodoEn, deudasDeOrdenPayoff } from "./abono-deuda.mjs";
import { normalizarCompromisos, sumarMeses, mesesEntrePeriodos } from "./compromisos.mjs";
import { diasEnMes } from "./tarjetas.mjs";
import { progresoDeHorizonte } from "./progreso-horizonte.mjs";
import { apartadosDelPlan, MOTIVO_APARTADOS } from "./apartados-modelo.mjs";
import { pisoDeCaja } from "./piso-caja.mjs";
import { targetDeMeta } from "./meta.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { deducibleDeGmm } from "./seguros.mjs";
import { COMPLETALO } from "./nombres-del-hogar.mjs";

/** D-A: el nivel por defecto (moderado) y el que se propone desde el segundo mes (agresivo). */
export const NIVEL_POR_DEFECTO = "moderado";
export const NIVEL_PROPUESTO = "agresivo";
/** D-C: el colchón previo (fracción de un mes de necesario) y el % del abono que lo completa en paralelo. */
export const COLCHON_PREVIO_FRACCION = 0.5;
export const COLCHON_MESES_OBJETIVO = 1;
export const COLCHON_PARALELO_PCT = 10;
/**
 * D6 = (a) (GO 2026-10-08, `SPEC-finanzas§asesor-A8.10`): la meta cuya etiqueta es ÉSTA es el
 * colchón. Su objetivo declarado GANA a `COLCHON_MESES_OBJETIVO`, y lo ya apartado (medido como lo
 * mide `progresoDeHorizonte`) descuenta los meses previos. Se coteja con `normalizarEtiqueta`
 * (mayúsculas y espacios no cuentan; los acentos sí: `colchón` es otra etiqueta).
 */
export const ETIQUETA_META_COLCHON = "colchon";
/** De dónde sale el objetivo del colchón — vocabulario cerrado. */
export const FUENTES_DEL_COLCHON = Object.freeze(["meta", "regla"]);
/** Un diferido SIN tabla de promociones ni parcialidad declarada se supone en estos meses (declarado). */
export const MSI_PLAZO_SUPUESTO = 12;
/** Los horizontes del instrumento inverso (§P9): cuánto habría que abonar para quedar libre en N meses. */
export const HORIZONTES_SALDAR = Object.freeze([12, 18, 24, 36]);

/** Los dos órdenes que se comparan, cerrados. */
export const ORDENES_DE_PLAN = Object.freeze(["recomendado", "prioritario-primero"]);

/** Las reglas que el plan DECLARA en palabras (D-C, D-E) — texto, no números, y sin el código de su decisión: lo lee una persona. */
export const REGLAS_DEL_PLAN = Object.freeze({
  colchon: `colchón: ${COLCHON_PREVIO_FRACCION === 0.5 ? "medio mes" : `${COLCHON_PREVIO_FRACCION} mes`} de lo necesario ANTES de acelerar; el resto hasta ${COLCHON_MESES_OBJETIVO} mes, en paralelo con el ${COLCHON_PARALELO_PCT} % del abono`,
  extraordinarios: "todo ingreso extraordinario (aguinaldo, fondo de ahorro cuando se disponga, un reembolso cobrado) va a la PRIMERA deuda del orden el mes en que cae, salvo lo que complete el colchón; un reembolso cuenta el día que se cobra",
});

/**
 * D-G (a) de `SPEC-finanzas§documentos` (GO 2026-10-07): la regla DECLARADA del deducible, dicha con
 * su glosa en las reglas del plan cuando el modelo tiene un deducible de gastos médicos mayores. Se
 * suma al texto del colchón (con o sin meta): es un PISO del previo, no otra regla de quién manda.
 */
export const REGLA_DEDUCIBLE_GMM = "El colchón previo cubre al menos el deducible del seguro de gastos médicos mayores (el mayor, si hay más de uno): un siniestro no puede volver a la tarjeta";
export const REGLA_DEDUCIBLE_GMM_ACOTADA = `${REGLA_DEDUCIBLE_GMM}; el objetivo declarado en la meta «${ETIQUETA_META_COLCHON}» es MENOR que ese deducible, y la declaración gana: el previo se queda en el objetivo`;

/** D6: el texto de la regla cuando una meta `colchon` declara el objetivo (reemplaza a `REGLAS_DEL_PLAN.colchon`). */
export const REGLA_COLCHON_CON_META = `colchón: ${COLCHON_PREVIO_FRACCION === 0.5 ? "medio mes" : `${COLCHON_PREVIO_FRACCION} mes`} de lo necesario ANTES de acelerar (o el objetivo, si es menor), descontando lo ya apartado; el resto hasta el objetivo de la meta «${ETIQUETA_META_COLCHON}», en paralelo con el ${COLCHON_PARALELO_PCT} % del abono; lo que declara la meta gana a la regla`;

/**
 * Los motivos que NACEN acá, con su glosa. `pagos-modelo` los compone en su GLOSARIO: una celda con
 * un motivo sin glosa la rechaza el validador.
 */
export const MOTIVOS_DE_AHORRO = Object.freeze({
  "apartados-sin-medir": MOTIVO_APARTADOS,
  "ingreso-incompleto": "el ingreso del hogar no está entero en el registro: sin él no se sabe cuánto sobra para deuda (se completa en la Mac, en «Tu registro»)",
  "no-sobra": "con este nivel no sobra nada para deuda: el ingreso no alcanza a cubrir lo necesario, las mensualidades y el gasto libre conservado",
  "gasto-no-medido": "no se pudo componer tu gasto de los movimientos con la categorización viva: no hay tope que calcular",
  "sin-meses-completos": "tus movimientos no tienen ni un mes completo de gasto: no hay promedio del que sacar un tope",
  "sin-orden": "no hay un orden de pago declarable para simular",
  "escenario-no-simulado": "este escenario no se simuló: el motivo está en el nivel",
  "costo-sin-comparar": "uno de los dos órdenes no se pudo simular o no termina en el horizonte: no hay diferencia que decir",
  "primer-mes-sin-cerrar": "el primer mes del nivel elegido todavía no cierra (tus movimientos se alimentan con los estados del mes siguiente)",
  "marcada-sin-plazo": `el préstamo marcado no tiene plazo: sin él no hay abono fijo de compromiso (${COMPLETALO})`,
  "ventana-a-medio-ingerir": "algún mes del promedio viene a medio ingerir (pocas filas): el gasto saldría bajo y lo que sobra para deuda, alto; no se usa como disponible hasta completarlo con los estados de cuenta o declararlo a mano en la Mac, al final de «Tu registro»",
  // Las negativas del motor (`simularPlanDeuda`/`abonoParaSaldarTodoEn`), por si una llega a una celda.
  "tasa-invalida": "una deuda tiene una tasa que no es un número válido",
  "programado-invalido": "una mensualidad programada no es un número válido",
  "abono-invalido": "el abono a simular no es un número válido",
  "deuda-invalida": "una deuda no tiene etiqueta",
  "inicio-invalido": "el mes de inicio de la simulación no es AAAA-MM",
  "saldar-antes-del-inicio": "la fecha pedida es anterior al primer mes de pago",
  "no-cubre-en-el-horizonte": "ningún abono constante salda todo en esa fecha dentro del horizonte simulado",
  // D6: por qué el colchón sigue la REGLA escrita y no una meta (o por qué lo apartado no se midió).
  "sin-meta-colchon": `no hay una meta llamada «${ETIQUETA_META_COLCHON}»: el objetivo es la regla escrita (${COLCHON_MESES_OBJETIVO} mes de lo necesario) y los meses previos se cuentan como si no hubiera nada apartado: créala en la Mac, al final de «Tu registro», en «Para quien mantiene la app», para que cuente`,
  "meta-colchon-sin-objetivo": `la meta «${ETIQUETA_META_COLCHON}» no tiene objetivo: no hay declaración que gane, rige la regla escrita (${COLCHON_MESES_OBJETIVO} mes de lo necesario)`,
  "meta-colchon-cerrada": `la meta «${ETIQUETA_META_COLCHON}» está cerrada: ya no declara nada, rige la regla escrita (${COLCHON_MESES_OBJETIVO} mes de lo necesario)`,
  "metas-sin-leer": "las metas del libro no se pudieron leer: el colchón sigue la regla escrita, y se dice",
  "flujos-de-meta-ilegibles": "la meta del colchón no nombra cuenta y los movimientos categorizados no se pudieron leer: lo apartado no se mide",
});

/**
 * Los porcentajes de D-D y el nivel elegido (D-A), desde las declaraciones vigentes. Sin declaración
 * vale el DEFAULT y se dice (`fuente: "por-defecto"`), jamás se presenta como palabra del capitán.
 */
export function parametrosDelPlan(decl = {}) {
  const de = (d, porDefecto) => (d && Number.isInteger(d.pct)
    ? { pct: d.pct, fuente: "declarado", desde: d.desde ?? null, declarado_en: d.declarado_en ?? null }
    : { pct: porDefecto, fuente: "por-defecto", desde: null, declarado_en: null });
  const moderado = NIVELES_DE_AJUSTE.find((n) => n.nombre === NIVEL_POR_DEFECTO).pct;
  const nivel = de(decl.nivel_de_ajuste, moderado);
  return {
    nivel: { ...nivel, nombre: NIVELES_DE_AJUSTE.find((n) => n.pct === nivel.pct)?.nombre ?? "otro" },
    pct_mixto_necesario: de(decl.pct_mixto_necesario, PCT_MIXTO_NECESARIO_POR_DEFECTO),
    pct_sincat_necesario: de(decl.pct_sincat_necesario, PCT_SINCAT_NECESARIO_POR_DEFECTO),
  };
}

/** Los niveles que se muestran: los tres ratificados SIEMPRE (el conservador siempre visible), más el elegido si es «otro». */
export function nivelesVisibles(parametros) {
  const lista = NIVELES_DE_AJUSTE.map((n) => ({ ...n }));
  if (!lista.some((n) => n.pct === parametros.nivel.pct)) lista.push({ nombre: "otro", pct: parametros.nivel.pct });
  return lista.map((n) => ({ ...n, elegido: n.pct === parametros.nivel.pct }));
}

/** Gasto libre de UN mes con los porcentajes de D-D (la misma partición de `necesarioYLibre`). */
function libreDelMes(b, p) {
  return necesarioYLibre({
    GASTO: { necesario: b.necesario, discrecional: b.discrecional, mixto: b.mixto, deuda: b.deuda, "sin-categoria": b["sin-categoria"] },
    pctMixtoNec: p.pct_mixto_necesario.pct, pctSincatNec: p.pct_sincat_necesario.pct,
  }).libreActual;
}

/**
 * LOS TRAMOS de cada tarjeta para el motor: lo REVOLVENTE (total − diferido) a su tasa, y el
 * DIFERIDO a 0 % con su pago programado. De dónde sale el diferido, en orden:
 *   1. la celda `diferido` de la ficha (medida del estado o declarada), y si además hay tabla de
 *      promociones, de ahí la mensualidad y los meses;
 *   2. sin esa celda, la TABLA DE PROMOCIONES leída del estado (Σ saldo pendiente de las vivas);
 *   3. sin ninguna, NO se inventa: la tarjeta entera se simula como revolvente (conservador) y el
 *      escenario queda «por lo que se sabe».
 * La parcialidad: Σ mensualidades de las promos vivas · o la parcialidad DECLARADA · o el SUPUESTO
 * `diferido ÷ MSI_PLAZO_SUPUESTO` (dicho como supuesto, jamás como dato).
 */
export function tramosDeTarjeta({ etiqueta, totalCentavos, diferidoCentavos = null, promos = null, parcialidadDeclarada = null }) {
  const vivas = Array.isArray(promos) ? promos.filter((p) => p.restantes > 0) : null;
  let diferido = Number.isInteger(diferidoCentavos) ? diferidoCentavos : null;
  let fuenteDiferido = diferido == null ? null : "ficha";
  if (diferido == null && vivas) { diferido = vivas.reduce((a, p) => a + p.saldo_centavos, 0); fuenteDiferido = "tabla-de-promociones"; }
  if (!Number.isInteger(totalCentavos)) return { ok: false, motivo: "deuda-sin-saldo" };
  if (diferido == null || diferido < 0 || diferido > totalCentavos) {
    return { ok: true, ciego: true, revolvente: totalCentavos, msi: null, fuenteDiferido: null };
  }
  let msi = null;
  if (diferido > 0) {
    if (vivas && vivas.length) {
      msi = { saldo: diferido, programado: vivas.reduce((a, p) => a + p.mensualidad_centavos, 0), restantes: Math.max(...vivas.map((p) => p.restantes)), supuesto: false, origen: "tabla-de-promociones" };
    } else if (Number.isInteger(parcialidadDeclarada) && parcialidadDeclarada > 0) {
      msi = { saldo: diferido, programado: parcialidadDeclarada, restantes: Math.ceil(diferido / parcialidadDeclarada), supuesto: false, origen: "parcialidad-declarada" };
    } else {
      msi = { saldo: diferido, programado: Math.round(diferido / MSI_PLAZO_SUPUESTO), restantes: MSI_PLAZO_SUPUESTO, supuesto: true, origen: "supuesto" };
    }
  }
  return { ok: true, ciego: false, revolvente: totalCentavos - diferido, msi, fuenteDiferido, etiqueta };
}

const deudaTarjeta = (etiqueta, saldo, tasa) => ({ etiqueta, tipo: "tarjeta", saldoCentavos: saldo, tasaAnualPct: tasa, programadoCentavos: 0, programadoRestantes: null });
const deudaMsi = (etiqueta, m) => ({ etiqueta: `${etiqueta} · MSI 0%`, tipo: "msi", saldoCentavos: m.saldo, tasaAnualPct: 0, programadoCentavos: m.programado, programadoRestantes: m.restantes });

/**
 * LAS DEUDAS DE CADA ORDEN, desde las filas de `ordenPayoff` (que ya excluyó lo saldado y ya ordenó
 * por tasa con la marcada primero). Los tramos MSI van SIEMPRE al final: a 0 % no cuestan, y sus
 * parcialidades se pagan solas.
 *
 *  · `prioritario-primero` — el orden DECLARADO tal cual. La marcada va primero y SIN programado: el
 *    abono que rueda la enfrenta entera, así que su mensualidad viaja dentro del abono (si viajara
 *    como programado, al saldarla esa cuota se evaporaría del plan en vez de rodar).
 *  · `recomendado` (D-B) — las TARJETAS en su orden de avalancha, luego los demás préstamos, y al
 *    final la marcada con un pago FIJO de compromiso = su saldo ÷ su plazo restante, que corre hasta
 *    saldarla. Sin plazo, el compromiso no se puede calcular: va al final sin pago fijo, y se dice.
 *
 * Los préstamos NO marcados llevan su mensualidad de `normalizarCompromisos` en los DOS órdenes (es
 * comprometido, no discrecional).
 */
export function deudasDeLosOrdenes({ filas, tramosPor, prestamosV }) {
  const progPor = new Map(prestamosV.map((p) => [p.etiqueta, p]));
  const tarjetas = [];
  const msi = [];
  const prestamos = [];
  let marcada = null;
  const declarado = [];
  for (const f of filas) {
    if (f.tipo === "tarjeta") {
      const t = tramosPor.get(f.etiqueta);
      if (t.revolvente > 0) { const d = deudaTarjeta(f.etiqueta, t.revolvente, f.tasa); tarjetas.push(d); declarado.push(d); }
      if (t.msi) msi.push(deudaMsi(f.etiqueta, t.msi));
      continue;
    }
    const p = progPor.get(f.etiqueta) ?? null;
    if (f.prioritaria) {
      marcada = { fila: f, prog: p };
      declarado.push({ etiqueta: f.etiqueta, tipo: "prestamo", saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa, programadoCentavos: 0, programadoRestantes: null });
      continue;
    }
    const d = { etiqueta: f.etiqueta, tipo: "prestamo", saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa, programadoCentavos: p?.mensual ?? 0, programadoRestantes: p?.restantes ?? null };
    prestamos.push(d);
    declarado.push(d);
  }
  let compromiso = null;
  const recomendado = [...tarjetas, ...prestamos];
  if (marcada) {
    const plazo = Number.isInteger(marcada.prog?.restantes) && marcada.prog.restantes > 0 ? marcada.prog.restantes
      : Number.isInteger(Number(marcada.fila.plazo)) && Number(marcada.fila.plazo) > 0 ? Number(marcada.fila.plazo) : null;
    compromiso = plazo
      ? { etiqueta: marcada.fila.etiqueta, centavos: Math.round(marcada.fila.saldo_centavos / plazo), plazo, motivo: null }
      : { etiqueta: marcada.fila.etiqueta, centavos: null, plazo: null, motivo: "marcada-sin-plazo" };
    recomendado.push({
      etiqueta: marcada.fila.etiqueta, tipo: "prestamo", saldoCentavos: marcada.fila.saldo_centavos, tasaAnualPct: marcada.fila.tasa,
      programadoCentavos: compromiso.centavos ?? 0, programadoRestantes: null,
    });
  }
  return {
    recomendado: [...recomendado, ...msi],
    "prioritario-primero": [...declarado, ...msi],
    compromiso,
    marcada: marcada ? marcada.fila.etiqueta : null,
    otrosPrestamos: prestamos.map((d) => d.etiqueta),
  };
}

/**
 * LO QUE SOBRA PARA DEUDA AL MES, al nivel ELEGIDO, tal como el plan lo CALCULA: la capacidad de
 * PR-1 (`ingreso − necesario − mensualidades de préstamos − gasto libre conservado`). Es el número
 * que reemplaza, cuando el capitán NO declaró nada, a lo disponible del mes y al abono extra
 * (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-07: sólo dentro del `ModeloPagos`).
 *
 * Devuelve `{nombre, pct, fuente, centavos, motivo}`. `centavos: null` es «el plan no lo puede
 * calcular», con su motivo: sin gasto medido (`gasto-no-medido`/`sin-meses-completos`), sin ingreso
 * entero (`ingreso-incompleto`) o con un mes del promedio a medio ingerir
 * (`ventana-a-medio-ingerir`: el gasto saldría bajo y lo que sobra, ALTO — la dirección que
 * tranquiliza, así que no se usa). `no-sobra` SÍ lleva su número (≤ 0): un piso dicho, jamás
 * acotado a cero en silencio.
 */
export function capacidadCalculada({ parametros, capacidad, niveles, presupuesto }) {
  const i = niveles.findIndex((n) => n.elegido);
  const base = { nombre: parametros.nivel.nombre, pct: parametros.nivel.pct, fuente: parametros.nivel.fuente };
  const c = capacidad?.[i] ?? null;
  if (!c) return { ...base, centavos: null, motivo: presupuesto.motivo ?? "gasto-no-medido" };
  if (c.motivo === "ingreso-incompleto" || !Number.isInteger(c.abono)) return { ...base, centavos: null, motivo: c.motivo ?? "ingreso-incompleto" };
  if (presupuesto.ventana?.a_medio_ingerir?.length) return { ...base, centavos: null, motivo: "ventana-a-medio-ingerir" };
  return { ...base, centavos: c.abono, motivo: c.motivo ?? null };
}

/** Lo que el plan paga cada mes fuera del abono que rueda: las mensualidades PROGRAMADAS de préstamos. */
const programadoDePrestamosEn = (deudas) => deudas.filter((d) => d.tipo === "prestamo").reduce((a, d) => a + (d.programadoCentavos || 0), 0);

/** Un escenario simulado: mes libre, meses, interés, hitos y (si se pide) el calendario. */
function simular(deudas, abono, inicioMes, { conCalendario = false } = {}) {
  const s = simularPlanDeuda({ deudas, abonoMensualCentavos: abono, inicioMes });
  if (!s.ok) return { ok: false, motivo: s.motivo };
  const hitos = new Map();
  for (const d of s.porDeuda) if (d.saldadoMes) (hitos.get(d.saldadoMes) ?? hitos.set(d.saldadoMes, []).get(d.saldadoMes)).push(d.etiqueta);
  return {
    ok: true,
    libre_en: s.saldadoMes,
    meses: s.saldadoMes ? s.meses : null,
    interes_centavos: s.saldadoMes ? s.interesTotalCentavos : null,
    motivo: s.saldadoMes ? null : "no-se-salda-en-el-horizonte",
    hitos: [...hitos].map(([mes, etiquetas]) => ({ mes, etiquetas })),
    calendario: conCalendario ? s.calendario.map((c) => ({ mes: c.mes, saldo_total_centavos: c.saldoTotalCentavos })) : [],
    sin_tasa: s.sinTasa,
  };
}

/**
 * EL COLCHÓN DEL PLAN (D-C, y D6 = (a) desde el 2026-10-08). Una sola regla de quién manda:
 *   · si existe una meta `colchon` (`ETIQUETA_META_COLCHON`) que no está `cerrada` y tiene objetivo
 *     (`targetDeMeta`, que NIEGA), SU OBJETIVO GANA a `COLCHON_MESES_OBJETIVO` — el patrón de FC-037
 *     §9: la declaración gana. El previo sigue siendo la fracción de D-C de lo necesario, acotada al
 *     objetivo (no se puede pedir más antes de acelerar que el total);
 *   · lo YA APARTADO es el avance de esa meta tal como lo mide `progresoDeHorizonte` (el saldo de su
 *     cuenta en cascada por `orden`, o sus flujos si no nombra cuenta) — la MISMA función, no un
 *     número nuevo — y descuenta los meses previos: `⌈max(0, previo − apartado) ÷ abono⌉`;
 *   · sin meta (o sin objetivo, o cerrada) rige la regla de siempre, y el resultado lo DICE
 *     (`fuente: "regla"` + `motivo`). Los meses previos se cuentan entonces como antes: como si no
 *     hubiera nada apartado. Si la meta existe pero su avance no se puede medir, también: la celda
 *     de `apartado` lleva el motivo.
 *
 * D-G (a) de `SPEC-finanzas§documentos` (PR 5): con un deducible de gastos médicos mayores en el
 * modelo (`deducibleGmm`, de `deducibleDeGmm`), el PREVIO DE LA REGLA es al menos ese deducible —
 * y el objetivo de la regla, al menos el previo (el total no puede ser menor que lo que se pide
 * antes de acelerar). CÓMO CONVIVE CON D6: el deducible es piso de la REGLA; bajo una meta
 * `colchon` su objetivo declarado GANA (FC-037 §9) y ACOTA ese previo, como ya acotaba la fracción.
 * Un objetivo menor que el deducible no se pisa: se DICE (`deducible_acotado_por_meta`), y las
 * reglas del plan lo glosan. Sin deducible, la regla de hoy, intacta.
 *
 * Devuelve números crudos más la Celda de `apartado` (la de `progresoDeHorizonte`, intacta, o
 * `null` con `motivo_apartado`); quien la vuelve contrato es `pagos-modelo.mjs`.
 *
 * `fraccionPrevio` y `paraleloPct` son las dos cifras de D-C; por defecto, las de la regla. Sólo
 * «Armar escenario» (`escenario.mjs`) las mueve, para contar el colchón de un escenario con ESTE
 * mismo juez y no con una copia (recibo 0331).
 */
export function colchonDelPlan({
  necesarioCentavos, escenarios = [], horizonte = null, hoy, deducibleGmm = null,
  fraccionPrevio = COLCHON_PREVIO_FRACCION, paraleloPct = COLCHON_PARALELO_PCT,
}) {
  const previoFraccion = Math.round(necesarioCentavos * fraccionPrevio);
  const deducible = Number.isInteger(deducibleGmm?.centavos) && deducibleGmm.centavos >= 0 ? deducibleGmm.centavos : null;
  const previoRegla = deducible == null ? previoFraccion : Math.max(previoFraccion, deducible);
  const objetivoRegla = Math.max(Math.round(necesarioCentavos * COLCHON_MESES_OBJETIVO), previoRegla);
  const metas = horizonte ? horizonte.metas : [];
  const meta = Array.isArray(metas) ? metas.find((m) => normalizarEtiqueta(m.etiqueta ?? "") === ETIQUETA_META_COLCHON) ?? null : null;
  const t = meta ? targetDeMeta(meta) : null;
  let motivo = null;
  if (!Array.isArray(metas)) motivo = "metas-sin-leer";
  else if (!meta) motivo = "sin-meta-colchon";
  else if (meta.estado === "cerrada") motivo = "meta-colchon-cerrada";
  else if (!t.ok) motivo = "meta-colchon-sin-objetivo";
  const fuente = motivo ? "regla" : "meta";
  const objetivo = fuente === "meta" ? t.centavos : objetivoRegla;
  const previo = fuente === "meta" ? Math.min(previoRegla, objetivo) : previoRegla;

  // Lo apartado: sólo cuando la meta manda. Se mide sobre TODAS las metas (la cascada de una cuenta
  // compartida necesita a sus vecinas) y se toma el avance de la del colchón.
  let apartado = null;
  let motivoApartado = motivo;
  if (fuente === "meta") {
    const sinCuenta = meta.cuenta == null || String(meta.cuenta).trim() === "";
    if (sinCuenta && !Array.isArray(horizonte.filas)) motivoApartado = "flujos-de-meta-ilegibles";
    else {
      const r = progresoDeHorizonte({
        metas, cuentas: horizonte.cuentas ?? [], verificaciones: horizonte.verificaciones ?? [], filas: horizonte.filas ?? [], hoy,
      });
      apartado = r.find((x) => x.etiqueta === meta.etiqueta).avance;
      motivoApartado = null;
    }
  }
  const medido = apartado && Number.isInteger(apartado.centavos) ? Math.max(0, apartado.centavos) : 0;
  const falta = Math.max(0, previo - medido);
  return {
    fuente, meta: fuente === "meta" ? meta.etiqueta : null, motivo,
    // D-G: el deducible del GMM (o por qué no hay), si subió el previo, y si la meta lo acotó.
    deducible_gmm_centavos: deducible,
    motivo_deducible: deducible == null ? (deducibleGmm?.motivo ?? "sin-gmm") : null,
    deducible_sube_previo: deducible != null && deducible > previoFraccion,
    deducible_acotado_por_meta: deducible != null && fuente === "meta" && objetivo < deducible,
    previo_centavos: previo,
    objetivo_centavos: objetivo,
    apartado, motivo_apartado: apartado ? null : motivoApartado,
    falta_previo_centavos: falta,
    paralelo_pct: paraleloPct,
    por_nivel: escenarios.map((e) => {
      const x = e.ordenes.find((o) => o.clave === "recomendado")?.abono_centavos;
      return { nombre: e.nombre, meses_previos: Number.isInteger(x) && x > 0 ? Math.ceil(falta / x) : null };
    }),
  };
}

/**
 * EL MODO AHORRO ENTERO. Recibe lo que el constructor ya tiene (filas del orden, fichas, préstamos,
 * declaraciones) y lo que la cáscara leyó para el presupuesto (`gastoPorMes`, ingresos,
 * prestaciones, participantes), y devuelve números crudos. Cada ausencia sale NOMBRADA.
 *
 * @param {object} [p]
 * @param {string} [p.hoy]          ISO `YYYY-MM-DD`
 * @param {Map} [p.verificadoEn]    `prestamo|<etiqueta>|plazo` → fecha ISO de verificación
 * @param {any} [p.decl]            las declaraciones del hogar
 * @param {object} [p.ordenAv]      `ordenPayoff(tarjetas, prestamos, "avalancha")`
 * @param {Map}    [p.tramosPor]      etiqueta de tarjeta → `tramosDeTarjeta(...)`
 * @param {Array}  [p.prestamos]      filas de `prestamo` (etiqueta, monto_centavos, plazo, tasa, prioritaria)
 * @param {object|null} [p.gastoPorMes]  `composicionPorMes(...).porMes`, o null si no se pudo componer
 * @param {string|null} [p.motivoGasto]  por qué `gastoPorMes` es null
 * @param {object|null} [p.horizonte]    D6: `{metas, cuentas, verificaciones, filas}` para `colchonDelPlan`
 * @param {Array} [p.ingresos]
 * @param {Array} [p.prestaciones]
 * @param {Array} [p.participantes]
 * @param {Array} [p.gastosFijos]
 * @param {Array} [p.cuentas]
 * @param {Array} [p.verificaciones]
 * @param {any} [p.tax]
 * @param {Array}  [p.seguros]        D-G: filas de `seguro`; el deducible del GMM es piso del colchón
 *        (`filas: null` = el ledger categorizado no se pudo leer). Ausente = sin metas: la regla.
 */
export function construirModoAhorro({
  hoy, ordenAv, tramosPor = new Map(), prestamos = [], verificadoEn = new Map(), decl = {},
  gastoPorMes = null, motivoGasto = null, ingresos = [], prestaciones = [], participantes = [],
  horizonte = null, seguros = [], gastosFijos = [], cuentas = [], verificaciones = [], tax = null,
} = {}) {
  const mesHoy = hoy.slice(0, 7);
  const inicioMes = sumarMeses(mesHoy, 1);
  const parametros = parametrosDelPlan(decl);
  const niveles = nivelesVisibles(parametros);
  const hayDeuda = !ordenAv?.ok || ordenAv.filas.length > 0 || ordenAv.sin_dato.length > 0;
  const apartados = apartadosDelPlan({ horizonte, gastosFijos, hoy, hayDeuda });
  const pisoCaja = pisoDeCaja({ cuentas, verificaciones, metas: horizonte?.metas === null ? null : horizonte?.metas ?? [], hoy });
  const programado = programadoDePrestamos({ prestamos, verificadoEn, periodo: mesHoy, hoy });

  // ── el presupuesto (PR-1, compuesto) ──
  const presupuesto = { parametros, motivo: null, ventana: null, gasto: null, niveles: [], ultimo_mes: null, propuesta: null, seguimiento: null, dias: diasEnMes(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7))), margen_pct: MARGEN_DIARIO_PCT };
  let capacidad = null;
  let ingreso = ingresoDelRegistro({ ingresos, participantes });
  if (!gastoPorMes) presupuesto.motivo = motivoGasto ?? "gasto-no-medido";
  else {
    // Los LÍMITES propios (SPEC-tablero§4): por nivel, Σ(límite − propuesta) repartida entre lo libre
    // y lo necesario, de la MISMA función que dibuja el desglose. Sin límites (o sin taxonomía con la
    // que juzgarlos) el ajuste es {} y todo lo de abajo sale como antes.
    const ajusteEn = (limites, de = niveles) => ajusteDeLimitesPorNivel({
      porMes: gastoPorMes, tax, hoy, niveles: de, pctMixtoNec: parametros.pct_mixto_necesario.pct, pctSincatNec: parametros.pct_sincat_necesario.pct, limites,
    });
    const ajusteDeLimites = ajusteEn(decl.limite_por_categoria);
    presupuesto.seguimiento = seguimientoDelMes({
      porMes: gastoPorMes, hoy, ingresos, niveles, apartadosCentavos: apartados.total.centavos, pisoCaja,
      pctMixtoNec: parametros.pct_mixto_necesario.pct,
      pctSincatNec: parametros.pct_sincat_necesario.pct,
      ajusteDeLimites,
    });
    const v = ventanaCompleta({ porMes: gastoPorMes, hoy });
    presupuesto.ventana = { n: v.ventana.length, desde: v.ventana[0] ?? null, hasta: v.ultimoMes, a_medio_ingerir: v.flojos };
    if (!v.ventana.length) presupuesto.motivo = "sin-meses-completos";
    else {
      const GASTO = promedioDeVentana({ porMes: gastoPorMes, ventana: v.ventana });
      const reduccion = reduccionDeVida({ ingresos, prestaciones, hoy });
      const { necesarioTotal, libreActual } = necesarioYLibre({
        GASTO, pctMixtoNec: parametros.pct_mixto_necesario.pct, pctSincatNec: parametros.pct_sincat_necesario.pct, reduccionVida: reduccion.centavos,
      });
      presupuesto.gasto = { necesario_centavos: necesarioTotal, libre_centavos: libreActual };
      capacidad = capacidadDeAbono({
        ingresoTotal: ingreso.total, ingresoCompleto: ingreso.completo, necesarioTotal, libreActual,
        programadoNoDescontado: programado.programadoNoDescontado, niveles, apartadosCentavos: apartados.total.centavos, ajusteDeLimites,
      });
      presupuesto.niveles = capacidad.map((c, i) => ({
        nombre: c.nombre, pct: c.nivel, elegido: niveles[i].elegido,
        ajusteLimites: ajusteDeLimites[c.nombre]?.libre ?? 0, ajusteNecesario: ajusteDeLimites[c.nombre]?.necesario ?? 0,
        ...topeYDiario({ tope: c.tope, dias: presupuesto.dias, apartadosCentavos: apartados.total.centavos }),
      }));
      // El último mes COMPLETO contra el tope del nivel elegido: se compara hacia atrás porque el
      // ledger es mensual (lo del mes en curso llega con el estado del mes siguiente). Un mes pasado
      // se juzga con los límites que regían EN ÉL: un límite rige desde su mes y no cambia el juicio
      // de un mes anterior.
      const elegido = presupuesto.niveles.find((n) => n.elegido);
      const topeEnMes = (mes) => elegido.topeMensual - elegido.ajusteLimites
        + (ajusteEn(limitesEnMes(decl.limite_por_categoria, mes), niveles.filter((n) => n.elegido))[elegido.nombre]?.libre ?? 0);
      if (v.ultimoMes) {
        const libre = libreDelMes(gastoPorMes[v.ultimoMes], parametros);
        presupuesto.ultimo_mes = { mes: v.ultimoMes, libre_centavos: libre, dentro_del_tope: libre <= topeEnMes(v.ultimoMes) };
      }
      // D-A: el agresivo se PROPONE desde el segundo mes si el primero cerró dentro del tope.
      const agresivo = NIVELES_DE_AJUSTE.find((n) => n.nombre === NIVEL_PROPUESTO).pct;
      if (parametros.nivel.pct <= agresivo) presupuesto.propuesta = { estado: "no-aplica", nivel: null, primer_mes: null, motivo: null };
      else if (parametros.nivel.fuente !== "declarado") presupuesto.propuesta = { estado: "pendiente", nivel: NIVEL_PROPUESTO, primer_mes: null, motivo: "nivel-no-declarado" };
      else {
        const primer = parametros.nivel.desde;
        const b = primer && primer < mesHoy ? gastoPorMes[primer] : null;
        if (!b) presupuesto.propuesta = { estado: "pendiente", nivel: NIVEL_PROPUESTO, primer_mes: primer, motivo: "primer-mes-sin-cerrar" };
        else {
          const dentro = libreDelMes(b, parametros) <= topeEnMes(primer);
          presupuesto.propuesta = { estado: dentro ? "propuesto" : "no-propuesto", nivel: NIVEL_PROPUESTO, primer_mes: primer, motivo: null };
        }
      }
    }
  }

  // ── los escenarios: niveles × órdenes ──
  const ordenOk = ordenAv?.ok && ordenAv.sin_dato.length === 0;
  const ordenes = ordenOk ? deudasDeLosOrdenes({ filas: ordenAv.filas, tramosPor, prestamosV: programado.prestamosV }) : null;
  const porLoQueSeSabe = [...tramosPor.values()].some((t) => t.ciego);
  const escenarios = niveles.map((n, i) => {
    const c = capacidad?.[i] ?? null;
    const base = {
      nombre: n.nombre, pct: n.pct, elegido: n.elegido,
      tope_centavos: c ? c.tope : null,
      // Lo que va a deuda cada mes = lo que sobra ANTES de las mensualidades de préstamos (que el
      // motor cobra como programado) — así los dos órdenes gastan lo MISMO por mes.
      a_deuda_centavos: c && c.abono != null ? c.abono + programado.programadoNoDescontado : null,
      motivo: !gastoPorMes || !capacidad ? (presupuesto.motivo ?? "gasto-no-medido") : c.motivo ?? (!ordenOk ? (ordenAv?.ok ? "deuda-sin-saldo" : "sin-orden") : null),
      por_lo_que_se_sabe: porLoQueSeSabe,
      ordenes: [],
    };
    if (base.motivo) return base;
    base.ordenes = ORDENES_DE_PLAN.map((clave) => {
      const deudas = ordenes[clave];
      const abono = base.a_deuda_centavos - programadoDePrestamosEn(deudas);
      if (!deudas.length) return { clave, abono_centavos: null, motivo: "sin-deuda", libre_en: null, meses: null, interes_centavos: null, hitos: [], calendario: [] };
      if (abono < 0) return { clave, abono_centavos: abono, motivo: "no-sobra", libre_en: null, meses: null, interes_centavos: null, hitos: [], calendario: [] };
      const s = simular(deudas, abono, inicioMes, { conCalendario: clave === "recomendado" });
      if (!s.ok) return { clave, abono_centavos: abono, motivo: s.motivo, libre_en: null, meses: null, interes_centavos: null, hitos: [], calendario: [] };
      return { clave, abono_centavos: abono, ...s };
    });
    return base;
  });

  // ── la recomendación (D-B) y lo que cuesta la alternativa, al nivel ELEGIDO ──
  const elegido = escenarios.find((e) => e.elegido);
  const rec = elegido?.ordenes.find((o) => o.clave === "recomendado") ?? null;
  const alt = elegido?.ordenes.find((o) => o.clave === "prioritario-primero") ?? null;
  const comparable = rec?.libre_en && alt?.libre_en;
  const recomendacion = {
    orden: "recomendado",
    alternativa: "prioritario-primero",
    nivel: elegido?.nombre ?? null,
    marcada: ordenes?.marcada ?? null,
    compromiso: ordenes?.compromiso ?? null,
    otros_prestamos: ordenes?.otrosPrestamos ?? [],
    costo_alternativa: comparable
      ? {
        interes_centavos: alt.interes_centavos - rec.interes_centavos,
        meses: mesesEntrePeriodos(rec.libre_en, alt.libre_en),
        motivo: null,
      }
      : { interes_centavos: null, meses: null, motivo: elegido?.motivo ?? (rec?.motivo || alt?.motivo ? "costo-sin-comparar" : "escenario-no-simulado") },
    // El DIAL (SPEC-DP§P10) entre la marcada y el resto, con el abono del orden declarado: la
    // recomendación es un punto de un espectro, y el espectro se enseña entero.
    dial: [],
  };
  if (ordenes?.marcada && alt?.abono_centavos > 0) {
    const t = tablaDeRepartos({ deudas: ordenes["prioritario-primero"], abonoMensualCentavos: alt.abono_centavos, etiquetaMarcada: ordenes.marcada, inicioMes });
    if (t.ok) recomendacion.dial = t.filas.map((f) => ({ pct: f.fraccionPct, saldado_marcada: f.saldadoMesMarcada, libre_en: f.saldadoTodoMes, interes_centavos: f.interesTotalCentavos }));
  }

  // ── el instrumento inverso (§P9): las MISMAS deudas de `abono-deuda --saldar-en` ──
  const saldarEn = [];
  if (ordenAv?.ok && ordenAv.sin_dato.length === 0) {
    const r = normalizarCompromisos({ prestamos, verificadoEn, periodo: mesHoy, hoy });
    const progMap = new Map(r.compromisos.filter((x) => x.origen === "prestamo").map((x) => [x.etiqueta, { centavos: x.mensual_centavos, restantes: x.restantes }]));
    const deudas = deudasDeOrdenPayoff(ordenAv.filas, progMap);
    for (const k of HORIZONTES_SALDAR) {
      const mes = sumarMeses(mesHoy, k);
      const x = deudas.length ? abonoParaSaldarTodoEn({ deudas, inicioMes, saldarMes: mes }) : { ok: false, motivo: "sin-deuda" };
      saldarEn.push(x.ok
        ? { meses: k, mes, abono_centavos: x.abonoCentavos, ya_cubierto: x.yaCubierto, mes_real: x.mesRealSaldado, interes_centavos: x.plan.interesTotalCentavos, motivo: null }
        : { meses: k, mes, abono_centavos: null, ya_cubierto: false, mes_real: null, interes_centavos: null, motivo: x.motivo });
    }
  }

  // ── D-C + D6: el colchón — su objetivo (la meta `colchon` gana a la regla) y cuántos meses de
  //    abono tomaría juntar lo que falta del previo, por nivel (se CUENTA, no se simula) ──
  const colchon = presupuesto.gasto
    ? colchonDelPlan({ necesarioCentavos: presupuesto.gasto.necesario_centavos, escenarios, horizonte, hoy, deducibleGmm: deducibleDeGmm(seguros) })
    : null;
  const reglaColchon = colchon?.fuente === "meta" ? REGLA_COLCHON_CON_META : REGLAS_DEL_PLAN.colchon;
  const reglaDeducible = colchon?.deducible_gmm_centavos == null ? null
    : colchon.deducible_acotado_por_meta ? REGLA_DEDUCIBLE_GMM_ACOTADA : REGLA_DEDUCIBLE_GMM;

  return {
    parametros, presupuesto: { ...presupuesto, apartados, piso_caja: pisoCaja }, escenarios, recomendacion, saldar_en: saldarEn, colchon,
    capacidad_calculada: capacidadCalculada({ parametros, capacidad, niveles, presupuesto }),
    // `total_centavos` (v5 del contrato): el operando «ingreso» de la cuenta de lo que va a deuda; null si incompleto.
    ingreso: { completo: ingreso.completo, total_centavos: ingreso.completo ? ingreso.total : null, n_filas: ingreso.filas.length, motivos: [...new Set(ingreso.filas.map((f) => f.motivo).filter(Boolean))] },
    reglas: reglaDeducible || colchon?.fuente === "meta" ? { ...REGLAS_DEL_PLAN, colchon: reglaDeducible ? `${reglaColchon}. ${reglaDeducible}` : reglaColchon } : REGLAS_DEL_PLAN,
    inicio_mes: inicioMes,
  };
}
