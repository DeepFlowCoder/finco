// pagos-modelo — el CONSTRUCTOR PURO de la vista «Pagos y deuda» (SPEC-tablero§14-B).
//
// QUÉ HACE. Recibe los INSUMOS que la cáscara leyó (`pagos-disco.mjs`: filas del ledger,
// aserciones, verificaciones, declaraciones, cobertura) y emite el `ModeloPagos`
// (`pagos-contrato.mjs`). Es el ÚNICO sitio donde se DECIDE cada compuerta y donde se REDACTA cada
// hueco. La terminal y la pantalla leen el MISMO objeto: un solo juez, N superficies.
//
// QUÉ NO HACE — y es la regla del módulo: NO estrena un cálculo que ya existe. Las fechas salen de
// `cicloDeTarjeta`; lo que vence en cada corte y si cabe, de `planDeCortes` (el MISMO de
// `calendario-pagos --cortes`); el orden, de `ordenPayoff`/`compararOrdenes` (el MISMO de
// `estrategia-deuda`); la mensualidad del préstamo, de `normalizarCompromisos`; la simulación, de
// `simularPlanDeuda`; el costo del periodo, de `costosPorTarjetaPeriodo`; la confianza, de
// `confianzaDeSalida` + `estadoDeConfianza`, y la redacción del hueco, de `rastroDeFaltantes`. Lo
// único nuevo son dos piezas chicas que no existían en ningún lado: `tresNumeros` (vive en
// `tres-numeros.mjs`, porque la marca automática de la ingesta la comparte) y
// `cascadaDeSacrificio` (acá).
//
// PURO: ni `node:fs`, ni `ledger.mjs`, ni reloj (un test de sintaxis lo fija, transitivamente).
// `hoy` entra como argumento.
//
// PRIVACIDAD: el modelo CONTIENE montos reales (en `centavos` de cada Celda). Vive en memoria; lo
// que sale a la terminal pasa por `proyectarSinMontos` salvo `--montos`.

import { cicloDeTarjeta, ordenPayoff, compararOrdenes, tasaNumerica, diasEntre, proximoDiaDelMes } from "./tarjetas.mjs";
import {
  planDeCortes, horizonteDeCortes, unionTarjetasAserciones, diferidoPorEtiquetaDesdeUnion, deudasSinFecha,
  cortesDePrestamo, diaDePago, mensualidadDeCortesDesde, primasDeSeguros, MOTIVOS_DE_MONTO, MOTIVOS_DE_CUPO, MOTIVOS_DE_UNION, MOTIVOS_SIN_FECHA, FUENTES_DE_DIFERIDO,
} from "./cortes-de-pago.mjs";
import { indexar, estadoDeEntidad, confianzaDeSalida, estadoDeConfianza, resumen, CADUCA_DIAS, fechaDeEstado } from "./verificacion.mjs";
import { rastroDeFaltantes, GLOSA_DE_CONTADOR } from "./huecos-estado.mjs";
import { hitosDeDeuda } from "./hitos-deuda.mjs";
import { simularPlanDeuda } from "./abono-deuda.mjs";
import { normalizarCompromisos, sumarMeses, cruceConContrato } from "./compromisos.mjs";
import { costosPorTarjetaPeriodo } from "./costo-tarjetas.mjs";
import { declararCobertura } from "./cobertura-declarada.mjs";
import { claseDeGastoFijo } from "./gasto-fijo.mjs";
import { fechaDeGastoFijo } from "./apartados-anuales.mjs";
import { cierreEsDeArtefacto, claveDePerfil } from "./perfil-de-artefacto.mjs";
import { perfilesDeEstadoConMsi } from "./msi.mjs";
import { tresNumeros, MOTIVOS_TRES_NUMEROS } from "./tres-numeros.mjs";
import { VERSION_MODELO_PAGOS, celda, paso, destino, SUPUESTO_TOPE_CON_LIMITES, trazaConLimites, pasosRestados } from "./pagos-contrato.mjs";
import { construirModoAhorro, tramosDeTarjeta, MOTIVOS_DE_AHORRO, COLCHON_PREVIO_FRACCION } from "./plan-ahorro.mjs";
import {
  evaluarPagosHechos, efectoSobreCifra, efectosDePagos, referenciaDeDeuda as referenciaDeDeudaDe, referenciaDeAsercion,
  saldoDePrestamoTrasPagos, tarjetasTrasPagos, MOTIVOS_DE_PAGO_HECHO,
} from "./pago-hecho.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";

/** Los meses de la tendencia de una ficha. Un trimestre no muestra dirección; un año ya es otra vista. */
export const MESES_TENDENCIA = 6;
/** El comando de la precondición de una compuerta NO confiable: el plan de huecos (la puerta que existe). */
export const COMANDO_PLAN_DE_HUECOS = "node scripts/verificar.mjs listar --plan";

/**
 * Los motivos que NACEN acá (los demás vienen con su glosa de su módulo dueño). Vocabulario CERRADO:
 * una celda con un motivo que no esté en `GLOSARIO` sale sin glosa y `validarModeloPagos` la rechaza
 * — así un motivo nuevo no puede colarse mudo.
 */
export const MOTIVOS_DE_PAGOS = {
  "asercion-caducada": "el último estado de cuenta de esta tarjeta es más viejo que un ciclo: el número es de entonces, no de hoy",
  "compuerta-cerrada": "los campos de esta tarjeta no están verificados: su monto no se rinde fuera de su ficha",
  "sin-movimientos-del-periodo": "no hay movimientos ingeridos del estado de ese periodo: no se puede decir cuánto costó",
  "cargo-mixto-fuera-de-la-suma": "hay cargos que mezclan interés e IVA sin poder separarlos: quedan FUERA de la suma (es un piso)",
  "cascada-con-hueco-arriba": "un monto de arriba en la cascada no tiene número: desde ahí no se puede decir cuánto queda",
  "abono-no-declarado": "nadie declaró el abono mensual extra: sin ese supuesto no hay línea de tiempo",
  "sin-entidad": "aún no hay registro de reembolsos por cobrar: lo que tus movimientos categorizan como reembolso es lo que YA entró, no lo que falta",
  "sin-periodo-anterior": "no hay un periodo anterior medido con el que comparar",
  "sin-tasa": "la tarjeta no tiene tasa declarada: no se estima el interés",
  "saldo-sin-numero-en-el-modelo": "el modelo no tiene un número para este campo",
  "deuda-sin-saldo": "una deuda no tiene saldo numérico: un plan que no la mira no la salda",
  "sin-deuda": "no hay deuda viva que simular",
  "excepcion-ambigua": "más de una deuda marcada como prioritaria: no se elige un orden",
  "no-se-salda-en-el-horizonte": "con ese abono la deuda no termina dentro del horizonte simulado",
  "saldo-invalido": "el saldo del préstamo no es un número positivo",
  "plazo-invalido": "el plazo del préstamo no es un número de meses",
  "gasto-fijo-sin-dia": "tu registro no guarda día de pago para un gasto fijo",
  // SPEC-finanzas§documentos-6 (PR 5, migración 0042): la mensualidad del CONTRATO de un préstamo.
  "sin-mensualidad-de-contrato": "el modelo no guarda la mensualidad del contrato: no hay cruce que decir (complétala en Tu registro)",
  // D-G (a) de §documentos: el deducible del GMM, piso del previo del colchón.
  "sin-gmm": "no hay un seguro de gastos médicos mayores contratado en el modelo: el colchón sigue la regla de siempre",
  "gmm-sin-deducible": "el seguro de gastos médicos mayores no tiene deducible en el modelo: el colchón sigue la regla de siempre (complétalo en la Mac, al final de Tu registro, en «Para quien mantiene la app»)",
};

const GLOSARIO = {
  ...MOTIVOS_DE_CUPO, ...MOTIVOS_SIN_FECHA, ...MOTIVOS_DE_MONTO, ...MOTIVOS_DE_UNION,
  ...MOTIVOS_TRES_NUMEROS, ...GLOSA_DE_CONTADOR, ...MOTIVOS_DE_PAGOS, ...MOTIVOS_DE_AHORRO,
  ...MOTIVOS_DE_PAGO_HECHO,
};
/** La glosa de un motivo de celda, o `null` (y entonces el validador rechaza la celda). */
export function glosaDeMotivo(motivo) {
  return motivo == null ? null : GLOSARIO[motivo] ?? null;
}

// ── Las formas de una Celda, escritas UNA vez ───────────────────────────────────────────────
const conGlosa = (o) => celda({ ...o, glosa: glosaDeMotivo(o.motivo) });
const sinDato = (motivo, extra = {}) => conGlosa({ ...extra, centavos: null, estado: "sin-dato", motivo });
const medido = (centavos, extra = {}) => conGlosa({ fuente: "estado-de-cuenta", ...extra, centavos, estado: "medido" });
const declarado = (centavos, extra = {}) => conGlosa({ fuente: "declarado", ...extra, centavos, estado: "declarado" });
const derivado = (centavos, supuesto, extra = {}) => conGlosa({ fuente: "modelo", ...extra, centavos, estado: "derivado", supuesto });

/**
 * Un valor de una COLUMNA del modelo del hogar (`tarjeta.saldo`, `prestamo.monto`, `gasto_fijo.monto`):
 * `medido` si su campo está VERIFICADO (un documento lo confirmó y la marca sigue vigente),
 * `declarado` si no — es lo que el ledger guarda por mano de alguien. Fuente: `modelo`.
 */
function delModelo(centavos, campoEstado) {
  if (!Number.isInteger(centavos)) return sinDato("saldo-sin-numero-en-el-modelo", { fuente: "modelo" });
  return conGlosa({ centavos, estado: campoEstado?.verificado ? "medido" : "declarado", fuente: "modelo" });
}

const SUPUESTO_PAGO_DEL_CORTE = "la deuda total de la tarjeta menos lo diferido a meses";
const SUPUESTO_SUMA_DE_CORTES = "Σ, por corte del mes, de la deuda total del modelo menos el diferido a meses, más la mensualidad programada de cada préstamo con día de pago que vence en el mes";
const SUPUESTO_CUPO = "lo exigido del mes contra lo disponible del mes (el declarado; sin declaración, el calculado por el plan)";
const SUPUESTO_QUEDA = "lo disponible del mes (el declarado; sin declaración, el calculado por el plan) menos lo que la cascada pagó arriba";
const SUPUESTO_AVALANCHA = "lo que queda, aplicado en el orden de la avalancha hasta cubrir «para no generar intereses» menos el mínimo";
const SUPUESTO_MINIMO = "interés simple de UN mes sobre (para no generar intereses − mínimo) a la tasa anual ÷ 12; sin IVA ni comisiones";
const SUPUESTO_INTERES_DE_UN_PAGO = "piso de UN mes: interés simple sobre lo que queda de «para no generar intereses» tras el pago, a la tasa anual ÷ 12, más 16 % de IVA; el banco cobra sobre el saldo diario promedio y las compras nuevas lo suben";
const SUPUESTO_MENSUALIDAD = "cuota fija (sistema francés) sobre el saldo, la tasa y el plazo restante — la misma de los compromisos";
const SUPUESTO_LINEA = "el abono extra (el declarado; sin declaración, el calculado por el plan), cada mes, en el orden de la avalancha, sobre los saldos y tasas del modelo";
/**
 * LO CALCULADO POR EL PLAN, cuando el capitán no declaró (SPEC-finanzas§calendario-pagos, ENMIENDA
 * 2026-10-07). El supuesto NOMBRA el nivel y de dónde salió: «por lo calculado» no es «declarado».
 */
export function supuestoCalculado(cap) {
  const nivel = `nivel ${cap.nombre} (${cap.pct} %${cap.fuente === "declarado" ? "" : ", por defecto"})`;
  return `calculado por el plan al ${nivel}, sin una cifra tuya: ingreso de tu registro − necesario − mensualidades de préstamos − gasto libre conservado − apartados; lo mismo cada mes (promedio de los meses completos). Si declaras cuánto tienes para deudas, tu cifra gana`;
}
const SUPUESTO_REINTEGRO = "; más las mensualidades de los préstamos con día de pago que vencen este mes: el cálculo ya las descontó y están en lo exigido (sin reintegrarlas se contarían dos veces)";

/**
 * EL REINTEGRO de lo calculado (D4, migración 0040): por mes, la Σ de las mensualidades de los
 * préstamos con día de pago cuyo vencimiento el plan de cortes LISTA en ese mes. Lo calculado
 * (`capacidadCalculada`) ya descontó TODA mensualidad programada; con día, la mensualidad entra a
 * lo exigido de su ventana, y sin reintegrarla a lo disponible se contaría dos veces. Lo DECLARADO
 * no se toca: es lo disponible para deuda, préstamos incluidos. Los MISMOS vencimientos que
 * `planDeCortes` (`cortesDePrestamo`), con su monto BRUTO (antes de lo ya pagado).
 */
export function reintegroDeMensualidades({ prestamos = [], hoy, hasta, mensualidadPorPrestamo = {} } = {}) {
  const out = {};
  for (const p of prestamos) {
    for (const c of cortesDePrestamo(p, { hoy, hasta, mensualidad: mensualidadPorPrestamo[p.etiqueta] ?? null })) {
      if (Number.isInteger(c.pago_bruto_centavos)) out[c.mes] = (out[c.mes] ?? 0) + c.pago_bruto_centavos;
    }
  }
  return out;
}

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
// «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): lo que queda tras los pagos marcados. Las cifras
// `medido` NO se tocan: el pago entra como celda HERMANA `pagado` (declarado) y esto es lo derivado.
const SUPUESTO_TRAS_PAGOS = "la cifra del estado (o del modelo) menos lo que marcaste como pagado y esa cifra todavía no trae";
const SUPUESTO_QUEDA_MES = "lo disponible del mes menos lo que ya salió por los pagos marcados (declarado)";
const SUPUESTO_QUEDA_CAPACIDAD = "lo que sobra para deuda al mes (calculado) menos lo ya pagado este mes (declarado; un préstamo, sólo por lo que excede su mensualidad)";
const SUPUESTO_PENDIENTE_NECESARIO = "el monto del gasto fijo menos lo pagado declarado este mes (piso 0)";
const SUPUESTO_PRESTAMO_TRAS_PAGOS = "el saldo del modelo menos lo que marcaste como pagado, menos un mes de interés por pago (tasa anual ÷ 12, simple)";

// ── Compuertas ─────────────────────────────────────────────────────────────────────────────

/**
 * La decisión de SPEC-tablero§3, TOMADA acá y viajando como dato. El juez es `estadoDeConfianza`
 * (el MISMO de la hoja, de «Los Huecos» y de `verificar listar`), la redacción `rastroDeFaltantes`.
 * La precondición de un `sin-datos` es `ninguna`: el plan de huecos ahí sería una PUERTA FALSA
 * (no tiene ni un hueco de esa entidad, porque no hay filas — recibo 0169).
 *
 * `estados` puede venir FILTRADO a una sola fila (una ficha, un préstamo): así la compuerta es
 * exacta por ENTIDAD y una tarjeta y un préstamo que se llamen igual no se prestan marcas.
 */
function compuerta(clave, estados, opts = {}) {
  const conf = confianzaDeSalida(clave, estados, opts);
  const estado = estadoDeConfianza(conf);
  return {
    clave,
    estado,
    n_evaluados: conf.n_evaluados,
    n_faltan: conf.n_faltan,
    faltan: conf.faltan,
    por_motivo: conf.por_motivo,
    desglose: rastroDeFaltantes(conf),
    precondicion: estado === "no-confiable"
      ? { tipo: "comando", texto: COMANDO_PLAN_DE_HUECOS }
      : { tipo: "ninguna", texto: null },
  };
}

// ── La cascada de sacrificio ───────────────────────────────────────────────────────────────

/**
 * QUÉ SE PAGA PRIMERO CON LO QUE HAY, en el orden de la opción aprobada: reclamar → necesario →
 * mínimos → avalancha → en-mínimo. NO es un orden propio: el tramo «avalancha» recorre las tarjetas
 * en el orden que `ordenPayoff` ya decidió, y sólo reparte lo que SOBRA después de las
 * mensualidades y los mínimos (`ventanasDeCortes` dice cuánto se exige; esto dice qué se cubre primero).
 *
 * «Reclamar» y «necesario» NO mueven `queda`: lo recuperable se nombra para que no se olvide, y lo
 * necesario (los gastos fijos) se nombra porque se paga primero, pero lo disponible ya lo descontó.
 *
 * FAIL-CLOSED HACIA ABAJO: en cuanto un monto de arriba no tiene número, todo lo que queda debajo
 * sale `sin-dato` (`cascada-con-hueco-arriba`). Un reparto que sigue sumando sobre un hueco es una
 * cifra inventada con cara de cálculo.
 *
 * @param {object} p
 * @param {object} p.disponible  Celda (declarada) de lo disponible del mes
 * @param {Array} p.reclamar     [{entidad, etiqueta, monto: Celda, fecha}]
 * @param {Array} p.necesarios   [{entidad, etiqueta, monto: Celda, fecha}]
 * @param {Array} p.mensualidades [{entidad:"prestamo", etiqueta, monto: Celda, fecha}] — los vencimientos del mes (D4)
 * @param {Array} p.tarjetas     [{etiqueta, fecha, minimo: Celda, objetivo: Celda}] YA en el orden de la avalancha
 */
export function cascadaDeSacrificio({ disponible, pagados = [], reclamar = [], necesarios = [], mensualidades = [], tarjetas = [] } = {}) {
  let queda = Number.isInteger(disponible?.centavos) ? disponible.centavos : null;
  let hueco = queda == null ? (disponible?.motivo ?? "sin-disponible-declarado") : null;
  const celdaQueda = () => (queda == null ? sinDato(hueco) : derivado(queda, SUPUESTO_QUEDA));
  const consumir = (monto) => {
    if (queda == null) return;
    if (!Number.isInteger(monto?.centavos)) { queda = null; hueco = "cascada-con-hueco-arriba"; return; }
    queda -= monto.centavos;
  };

  const pasos = [];
  // LO QUE YA SALIÓ se consume antes que lo pendiente (SPEC-finanzas§pago-hecho): son los pagos
  // marcados de este mes que salen de lo disponible, en el orden de su fecha.
  pasos.push({ paso: "pagado", items: pagados.map((it) => { consumir(it.monto); return { ...it, queda: celdaQueda() }; }) });
  pasos.push({ paso: "reclamar", items: reclamar.map((it) => ({ ...it, queda: celdaQueda() })) });
  // Lo necesario se NOMBRA (se paga antes que cualquier tarjeta) pero NO sale de lo disponible: el
  // declarado se define «ya descontados fijos y vida» y el calculado ya restó lo necesario medido.
  // Restarlo acá era la doble resta (SPEC-finanzas§pago-hecho, renglón gasto_fijo; §14-H, D4).
  pasos.push({ paso: "necesario", items: necesarios.map((it) => ({ ...it, queda: celdaQueda() })) });
  // D4: la mensualidad de un préstamo con día de pago está en lo exigido; se cubre antes que los
  // mínimos (es un cargo fijo de contrato) y su dinero no puede ir a la avalancha.
  pasos.push({ paso: "mensualidades", items: mensualidades.map((it) => { consumir(it.monto); return { ...it, queda: celdaQueda() }; }) });
  pasos.push({
    paso: "minimos",
    items: tarjetas.map((t) => {
      consumir(t.minimo);
      return { entidad: "tarjeta", etiqueta: t.etiqueta, fecha: t.fecha ?? null, monto: t.minimo, queda: celdaQueda() };
    }),
  });
  const avalancha = [];
  const enMinimo = [];
  for (const t of tarjetas) {
    const base = { entidad: "tarjeta", etiqueta: t.etiqueta, fecha: t.fecha ?? null };
    const motivoFalta = !Number.isInteger(t.objetivo?.centavos) ? (t.objetivo?.motivo ?? "cascada-con-hueco-arriba")
      : !Number.isInteger(t.minimo?.centavos) ? (t.minimo?.motivo ?? "minimo-no-declarado")
        : queda == null ? "cascada-con-hueco-arriba" : null;
    if (motivoFalta) {
      queda = null;
      hueco = "cascada-con-hueco-arriba";
      avalancha.push({ ...base, monto: sinDato(motivoFalta), queda: celdaQueda() });
      continue;
    }
    const extra = Math.max(0, t.objetivo.centavos - t.minimo.centavos);
    const asignado = Math.min(Math.max(queda, 0), extra);
    queda -= asignado;
    const item = { ...base, monto: derivado(asignado, SUPUESTO_AVALANCHA), queda: celdaQueda() };
    if (asignado > 0) avalancha.push(item); else enMinimo.push(item);
  }
  pasos.push({ paso: "avalancha", items: avalancha });
  pasos.push({ paso: "en-minimo", items: enMinimo });
  return pasos;
}

// ── El constructor ─────────────────────────────────────────────────────────────────────────

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;
const claveFila = (tipo, etiqueta) => `${tipo}|${etiqueta}`;

/**
 * @param {object} insumos  lo que armó `insumosDePagos` (o un fixture sintético con la misma forma)
 * @param {{hoy:string, ventanaDias?:number}} opts
 * @returns el `ModeloPagos` (sin validar: el llamador corre `validarModeloPagos`)
 */
export function construirModeloPagos(insumos = {}, { hoy, ventanaDias = 7 } = {}) {
  if (!RE_FECHA.test(String(hoy || ""))) throw new Error("pagos-modelo: hoy debe ser YYYY-MM-DD");
  const tarjetas = insumos.tarjetas ?? [];
  const prestamos = insumos.prestamos ?? [];
  const gastosFijos = insumos.gastos_fijos ?? [];
  const eventos = insumos.eventos ?? [];
  const decl = insumos.declaraciones ?? {};
  const mes = hoy.slice(0, 7);

  // ── confianza: el MISMO estado por campo que imprime la terminal ──
  const idx = indexar(insumos.verificaciones ?? []);
  const estados = {
    tarjeta: estadoDeEntidad("tarjeta", tarjetas, idx, hoy),
    prestamo: estadoDeEntidad("prestamo", prestamos, idx, hoy),
  };
  const estadosGasto = estadoDeEntidad("gasto_fijo", gastosFijos, idx, hoy);
  // SPEC-finanzas§documentos-6 (PR 5): las pólizas — su compuerta (`compromisos:seguros`) es POR póliza.
  const seguros = insumos.seguros ?? [];
  const estadosSeguro = estadoDeEntidad("seguro", seguros, idx, hoy);
  const estadoDe = (entidad, etiqueta) => (entidad === "gasto_fijo" ? estadosGasto : estados[entidad] ?? [])
    .find((e) => e.etiqueta === etiqueta) ?? null;
  const campoDe = (entidad, etiqueta, campo) => estadoDe(entidad, etiqueta)?.campos.find((c) => c.campo === campo) ?? null;
  const resumenGlobal = resumen([...estados.tarjeta, ...estados.prestamo]);

  // ── la UNIÓN tarjeta ↔ estados de cuenta (la misma de calendario-pagos) ──
  const shasVigentes = new Set(insumos.shas_vigentes ?? []);
  const union = unionTarjetasAserciones(tarjetas, insumos.aserciones ?? [], { estadoVigente: (sha) => shasVigentes.has(sha) });

  // ── «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): el estado de cada marca, DERIVADO contra la evidencia,
  // y el efecto de cada una sobre la deuda del MODELO (la regla de la resta). Todo sale de
  // `pago-hecho.mjs`: acá no se decide si un pago cuenta, sólo se vuelve cada número una Celda. ──
  const verifs = insumos.verificaciones ?? [];
  const evaluaciones = evaluarPagosHechos({
    marcas: insumos.pagos_hechos ?? [], tarjetas, evidencia: insumos.evidencia_pagos ?? {}, prestamos, gastosFijos,
  });
  const referenciaDeDeuda = referenciaDeDeudaDe(verifs);
  const restaDeuda = (ev) => ev.entidad !== "gasto_fijo" && efectoSobreCifra(ev, referenciaDeDeuda(ev)).efecto === "resta";
  const marcasDe = (entidad, etiqueta) => evaluaciones.filter((ev) => ev.entidad === entidad && normalizarEtiqueta(ev.etiqueta) === normalizarEtiqueta(etiqueta));
  // La deuda del modelo TRAS los pagos que todavía no trae: es de donde arrancan la simulación y el
  // modo ahorro (§pago-hecho-5). El ORDEN y sus etiquetas siguen saliendo de las filas originales.
  const pagadoModeloDe = (etq) => marcasDe("tarjeta", etq).filter(restaDeuda).reduce((a, ev) => a + ev.centavos, 0);
  const tarjetasTras = tarjetasTrasPagos(tarjetas, Object.fromEntries(tarjetas.map((t) => [t.etiqueta, pagadoModeloDe(t.etiqueta)])));
  const prestamoTrasDe = (p) => saldoDePrestamoTrasPagos(p.monto_centavos, p.tasa, marcasDe("prestamo", p.etiqueta).filter(restaDeuda));
  const prestamosTras = prestamos.map((p) => {
    const r = prestamoTrasDe(p);
    return Number.isInteger(r.centavos) && r.centavos !== p.monto_centavos ? { ...p, monto_centavos: r.centavos } : p;
  });
  const hayTras = tarjetasTras.some((t, i) => t !== tarjetas[i]) || prestamosTras.some((p, i) => p !== prestamos[i]);

  // ── lo que vence y si cabe: `planDeCortes`, con los MISMOS insumos que `calendario-pagos --cortes` ──
  const diferidoPorEtiqueta = { ...diferidoPorEtiquetaDesdeUnion(union) };
  for (const [etq, d] of Object.entries(decl.diferido_por_etiqueta ?? {})) {
    if (FUENTES_DE_DIFERIDO.includes(d?.fuente)) diferidoPorEtiqueta[etq] = d; // la palabra del capitán gana, dicha
  }
  // La parcialidad declarada (D2) entra igual que en `calendario-pagos --cortes`: sin ella, los dos
  // dirían dos montos distintos para el mismo corte siguiente.
  const parcialidadPorEtiqueta = decl.parcialidad_por_etiqueta ?? {};
  const celdaDeCorte = (c) => (c.pago_centavos == null
    ? sinDato(c.motivo, { periodo: c.mes })
    : derivado(c.pago_centavos, c.entidad === "prestamo" ? SUPUESTO_MENSUALIDAD : SUPUESTO_PAGO_DEL_CORTE, { periodo: c.mes }));

  // ── el orden (el MISMO de estrategia-deuda) ──
  const ordenAv = ordenPayoff(tarjetas, prestamos, "avalancha");
  const posAv = new Map(ordenAv.ok ? ordenAv.filas.map((f) => [claveFila(f.tipo, f.etiqueta), f.posicion]) : []);

  // ── capa 3: las fichas ──
  const costos = costosPorTarjetaPeriodo(tarjetas, insumos.movimientos_costo ?? []);
  const msiConLector = new Set(perfilesDeEstadoConMsi());
  // Las promos a meses se asignan a una tarjeta SÓLO si es la ÚNICA que declara esa carpeta: con dos,
  // la tabla no es de nadie (la regla de la unión, fail-closed).
  const declaranCarpeta = (inst) => tarjetas.filter((x) => String(x.institucion ?? "").trim().toLowerCase() === String(inst ?? "").trim().toLowerCase()).length;
  const msiPorInst = insumos.msi_por_institucion ?? {};
  const fichas = tarjetas.map((t) => fichaDeTarjeta(t, {
    hoy, union: union.get(t.etiqueta), estados, campoDe, posAv, costos, msiConLector,
    msiLeido: msiPorInst[String(t.institucion ?? "").trim()] ?? null, carpetaCompartida: declaranCarpeta(t.institucion) > 1,
    marcas: marcasDe("tarjeta", t.etiqueta), pagadoModelo: pagadoModeloDe(t.etiqueta),
  }));
  const fichaPor = new Map(fichas.map((f) => [f.etiqueta, f]));

  // ── el MODO AHORRO, ANTES del veredicto: lo que sobra para deuda al mes es su número ──
  const verificadoEn = new Map((insumos.verificaciones ?? []).map((v) => [`${v.entidad}|${v.etiqueta}|${v.campo}`, { fecha: v.verificado_en, fuente: v.fuente }]));
  // La simulación arranca de la deuda TRAS los pagos marcados (§pago-hecho-5): un orden aparte sólo
  // si algún pago movió una cifra; el ORDEN que se dibuja sigue siendo el de las filas originales.
  const ordenSim = hayTras ? ordenPayoff(tarjetasTras, prestamosTras, "avalancha") : ordenAv;
  const ahorro = modoAhorroDe({ hoy, insumos, tarjetas: tarjetasTras, prestamos, decl, fichaPor, ordenAv: ordenSim, verificadoEn });
  const cap = ahorro.capacidad;

  // ── lo que vence y si cabe: `planDeCortes`, con los MISMOS insumos que `calendario-pagos --cortes` ──
  // SALVO lo disponible (SPEC-finanzas§calendario-pagos, ENMIENDA 2026-10-07): un mes SIN declaración
  // toma lo que el plan CALCULA que sobra para deuda al nivel elegido, y se dice `calculado`. La
  // declaración GANA siempre. `calendario-pagos --cortes` sigue sólo con lo declarado.
  const hasta = horizonteDeCortes(hoy);
  const rComp = normalizarCompromisos({ prestamos, verificadoEn, periodo: mes, hoy });
  const mensualidadPorPrestamo = Object.fromEntries(rComp.compromisos.filter((c) => c.origen === "prestamo").map((c) => [c.etiqueta, c.mensual_centavos ?? null]));
  // La mensualidad que vence en cada vencimiento de un préstamo CON día (D4): la MISMA de los
  // compromisos; uno sin horizonte conserva su mensualidad y no corta sus vencimientos.
  const mensualidadDeCortes = mensualidadDeCortesDesde(rComp);
  const reintegroPorMes = reintegroDeMensualidades({ prestamos, hoy, hasta, mensualidadPorPrestamo: mensualidadDeCortes });
  const { disponiblePorMes, origenDisponible } = disponibleDelModelo({ declarados: decl.disponible_por_mes ?? {}, cap, desde: mes, hasta: String(hasta).slice(0, 7), reintegroPorMes });
  // Lo que los pagos marcados mueven: el corte pendiente y lo que sale de lo disponible de cada mes.
  // La REGLA vive en `efectosDePagos`; la RESTA, en `planDeCortes` — la misma de
  // `calendario-pagos --cortes`, así que los dos siguen dando el mismo `cabe`.
  const efectos = efectosDePagos({ evaluaciones, referenciaDeDeuda, origenPorMes: origenDisponible, mensualidadPorPrestamo, hoy });
  const plan = planDeCortes({
    tarjetas, prestamos, hoy, hasta, diferidoPorEtiqueta, parcialidadPorEtiqueta, disponiblePorMes,
    pagadoCortePorEtiqueta: efectos.pagadoCortePorEtiqueta, pagadoPorMes: efectos.pagadoPorMes,
    mensualidadPorPrestamo: mensualidadDeCortes, pagadoVencimientoPorPrestamo: efectos.pagadoVencimientoPorPrestamo,
  });
  // Las primas del MISMO horizonte que el plan de cortes: con fecha, gateadas por póliza, sin sumar.
  const rPrimas = primasDeSeguros({ seguros, hoy, hasta, estados: estadosSeguro });
  const celdaDisponible = (m) => (origenDisponible[m] === "declarado" ? declarado(disponiblePorMes[m], { periodo: m })
    : origenDisponible[m] === "calculado" ? derivado(disponiblePorMes[m], supuestoCalculado(cap) + ((reintegroPorMes[m] ?? 0) > 0 ? SUPUESTO_REINTEGRO : ""), { periodo: m })
      : sinDato(cap.motivo && cap.motivo !== "no-sobra" ? cap.motivo : "sin-disponible-declarado", { periodo: m }));

  // ── capa 1: el veredicto del mes, y la cascada ──
  const ventana = plan.ok ? plan.ventanas.find((v) => v.mes === mes) ?? null : null;
  // La compuerta del veredicto juzga las TARJETAS del mes (DEPENDENCIAS["pagos:veredicto"]); la
  // mensualidad de un préstamo viaja como celda `derivado` con su supuesto.
  const etiquetasDelMes = ventana ? [...new Set(ventana.cortes.filter((c) => c.entidad === "tarjeta").map((c) => c.etiqueta))] : [];
  const disponible = celdaDisponible(mes);
  const medidos = ventana ? ventana.n_cortes - ventana.n_ciegos : 0;
  const veredicto = {
    mes,
    compuerta: compuerta("pagos:veredicto", estados, { soloEtiquetas: etiquetasDelMes }),
    cabe: ventana?.cabe ?? null,
    motivo: ventana?.motivo ?? "exigido-incompleto",
    exigido: ventana?.exigido_centavos != null
      ? derivado(ventana.exigido_centavos, SUPUESTO_SUMA_DE_CORTES, { periodo: mes })
      : sinDato("exigido-incompleto", { periodo: mes }),
    // La cota «al menos esto» cuando la suma está incompleta y algo se midió; nula si no aplica.
    exigido_parcial: ventana && ventana.n_ciegos > 0 && medidos > 0
      ? derivado(ventana.exigido_parcial_centavos, `suma PARCIAL: ${medidos} de ${ventana.n_cortes} cortes con monto — lo exigido es AL MENOS esto`, { periodo: mes })
      : null,
    n_cortes: ventana?.n_cortes ?? 0,
    n_ciegos: ventana?.n_ciegos ?? 0,
    disponible,
    // Lo que YA SALIÓ este mes por los pagos marcados (declarado) y lo que QUEDA: el veredicto se
    // juzga sobre lo que queda contra lo exigido ya pendiente (§pago-hecho-5).
    pagado: declarado(ventana?.pagado_centavos ?? efectos.pagadoPorMes[mes] ?? 0, { periodo: mes }),
    queda: Number.isInteger(ventana?.queda_centavos) ? derivado(ventana.queda_centavos, SUPUESTO_QUEDA_MES, { periodo: mes })
      : sinDato(disponible.motivo ?? "sin-disponible-declarado", { periodo: mes }),
    // Las marcas que son una PREGUNTA para el capitán, NOMBRADAS arriba del veredicto: no se esconden.
    alertas: evaluaciones.filter((ev) => ev.alerta).map((ev) => ({
      id: ev.id, entidad: ev.entidad, etiqueta: ev.etiqueta, fecha: ev.fecha, estado: ev.estado, por: ev.por, motivo: ev.motivo, glosa: ev.glosa,
    })),
    // De dónde salió lo disponible: `declarado` · `calculado` (el plan, sin declaración) · null.
    // El veredicto lo DICE («por lo calculado»): un cupo calculado no pesa como la palabra del capitán.
    disponible_origen: origenDisponible[mes] ?? null,
    nivel_calculado: { nombre: cap.nombre, pct: cap.pct, fuente: cap.fuente },
    faltante: ventana?.cabe == null ? sinDato(ventana?.motivo ?? "exigido-incompleto", { periodo: mes }) : derivado(ventana.faltante_centavos, SUPUESTO_CUPO, { periodo: mes }),
    holgura: ventana?.cabe == null ? sinDato(ventana?.motivo ?? "exigido-incompleto", { periodo: mes }) : derivado(ventana.holgura_centavos, SUPUESTO_CUPO, { periodo: mes }),
    alcance_completo: plan.ok ? plan.alcance.completo : false,
    sin_fecha: plan.ok ? plan.alcance.sin_fecha.map((d) => ({ ...d, glosa: glosaDeMotivo(d.motivo) })) : [],
    // Los meses del MISMO horizonte que `calendario-pagos --cortes`, con su veredicto y sus fechas:
    // es lo que la prueba de identidad cruza contra ese CLI (un solo juez).
    meses: plan.ok ? plan.ventanas.map((v) => ({
      mes: v.mes, cabe: v.cabe, motivo: v.motivo, n_cortes: v.n_cortes, n_ciegos: v.n_ciegos,
      disponible_origen: origenDisponible[v.mes] ?? null,
      pagado: declarado(v.pagado_centavos ?? 0, { periodo: v.mes }),
      cortes: v.cortes.map((c) => ({
        fecha: c.fecha, entidad: c.entidad, etiqueta: c.etiqueta, ciclo: c.ciclo, vigente: c.vigente, monto: celdaDeCorte(c),
        pagado: declarado(c.pagado_centavos ?? 0, { periodo: v.mes }),
      })),
      // LAS PRIMAS del mes (SPEC-finanzas§documentos-6): con su fecha y FUERA de `cortes` — no suman
      // a lo exigido (la prima es NECESARIO; GO 2026-10-08 «prima-en-lo-exigido» = (b)). Las MISMAS
      // de `calendario-pagos --cortes` (`primasDeSeguros`): es lo que cruza la prueba de identidad.
      primas: rPrimas.primas.filter((x) => x.mes === v.mes).map((x) => ({ fecha: x.fecha, entidad: "seguro", etiqueta: x.etiqueta, compuerta: x.compuerta, monto: celdaDePrima(x) })),
    })) : [],
    cascada: [],
  };

  // ── los préstamos y los necesarios ──
  // Lo pagado del mes que SALE de «por pagar»: el efecto lo decide la regla de la resta — una marca
  // cuya deuda no puede recibirla (`sin-fecha`, `sin-carril`) tampoco cubre la mensualidad (regla 4,
  // TODO O NADA); un gasto fijo no tiene deuda (`sin-deuda`) y sí sale de «por pagar».
  const CUBRE = new Set(["resta", "ya-incluido", "sin-deuda"]);
  const pagadoDelMes = (entidad, etq) => marcasDe(entidad, etq)
    .filter((ev) => ev.mes === mes && CUBRE.has(efectos.porMarca.get(ev)?.deuda.efecto))
    .reduce((a, ev) => a + ev.centavos, 0);
  const compromisoDe = (etq) => rComp.compromisos.find((c) => c.origen === "prestamo" && c.etiqueta === etq)
    ?? rComp.sinHorizonte.find((c) => c.origen === "prestamo" && c.etiqueta === etq) ?? null;
  const prestamosM = prestamos.map((p) => {
    const c = compromisoDe(p.etiqueta);
    const mensualidad = !c ? sinDato("plazo-invalido")
      : Number.isInteger(c.mensual_centavos) ? derivado(c.mensual_centavos, SUPUESTO_MENSUALIDAD, { motivo: c.motivo ?? null })
        : sinDato(c.motivo);
    const pagadoMes = pagadoDelMes("prestamo", p.etiqueta);
    const tras = prestamoTrasDe(p);
    const total = delModelo(p.monto_centavos, campoDe("prestamo", p.etiqueta, "monto"));
    // EL CRUCE contra el CONTRATO (§documentos-6, migración 0042): se DICE, jamás reemplaza a la
    // derivada. La MISMA función que `calendario-pagos --cortes`.
    const cruce = cruceConContrato(mensualidad.centavos, p.pago_mensual_centavos);
    return {
      entidad: "prestamo",
      etiqueta: p.etiqueta,
      // «ya lo pagué» del mes (declarado) y si cubre la mensualidad: sale de «por pagar».
      pagado_del_mes: declarado(pagadoMes, { periodo: mes }),
      cubierta_del_mes: Number.isInteger(mensualidad.centavos) && pagadoMes > 0 ? pagadoMes >= mensualidad.centavos : null,
      // D-P3 (b): el saldo tras los pagos que el modelo todavía no trae, menos un mes de interés.
      total_tras_pagos: total.centavos == null ? total
        : tras.motivo == null ? derivado(total.centavos, SUPUESTO_PRESTAMO_TRAS_PAGOS)
          : derivado(tras.centavos, SUPUESTO_PRESTAMO_TRAS_PAGOS, { motivo: tras.motivo }),
      prioritaria: p.prioritaria === 1 || p.prioritaria === true,
      tasa_pct: tasaNumerica(p.tasa),
      posicion_avalancha: posAv.get(claveFila("prestamo", p.etiqueta)) ?? null,
      compuerta: compuerta("pagos:plan", { tarjeta: [], prestamo: estados.prestamo.filter((e) => e.etiqueta === p.etiqueta) }),
      total,
      mensualidad,
      mensualidad_contrato: Number.isInteger(p.pago_mensual_centavos)
        ? delModelo(p.pago_mensual_centavos, campoDe("prestamo", p.etiqueta, "pago_mensual"))
        : sinDato("sin-mensualidad-de-contrato"),
      cruce_contrato: cruce.estado,
      restantes: Number.isInteger(c?.restantes) ? c.restantes : null,
      // D4 (migración 0040): con día de pago, el préstamo entra a las ventanas del veredicto.
      dia_pago: diaDePago(p.dia_pago),
      sin_fecha: diaDePago(p.dia_pago) == null,
      sin_fecha_motivo: diaDePago(p.dia_pago) == null ? "prestamo-sin-dia-de-pago" : null,
    };
  });
  const necesarios = gastosFijos.map((g) => {
    const clase = claseDeGastoFijo(g);
    const monto = delModelo(g.monto_centavos, campoDe("gasto_fijo", g.etiqueta, "monto"));
    const pagadoMes = pagadoDelMes("gasto_fijo", g.etiqueta);
    return {
      entidad: "gasto_fijo",
      etiqueta: g.etiqueta,
      clase_flujo: clase.ok ? clase.clase : null,
      clase_motivo: clase.ok ? null : clase.motivo,
      monto,
      // Pagar un gasto fijo NO mueve lo disponible (ya lo descontó): sólo sale de «por pagar».
      pagado_del_mes: declarado(pagadoMes, { periodo: mes }),
      pendiente: monto.centavos == null ? monto : derivado(Math.max(0, monto.centavos - pagadoMes), SUPUESTO_PENDIENTE_NECESARIO, { periodo: mes }),
      // D4 (migración 0040): el próximo día de pago (≥ hoy) si el gasto fijo lo declara.
      fecha: fechaDeNecesario(g, hoy),
      sin_fecha_motivo: fechaDeNecesario(g, hoy) == null ? "gasto-fijo-sin-dia" : null,
    };
  });

  // ── reembolsos: SIN la entidad de §reembolsos no hay número de lo que falta cobrar. El agregado
  // del ledger (`ingreso.reembolso`) mide lo YA cobrado, no lo pendiente: no se usa (hoja de ruta
  // del asesor, §4). Hasta que la entidad exista, se DICE `sin-entidad`.
  const reembolsos = {
    estado: "sin-entidad",
    recuperable: sinDato("sin-entidad"),
    n: null,
    plazo: null,
    plazo_motivo: "sin-evento-ligado",
  };

  // La cascada del mes: lo que vence en ESTE mes, en el orden de la avalancha (sin posición, al final).
  const tarjetasDelMes = (ventana?.cortes ?? []).filter((c) => c.entidad === "tarjeta")
    .map((c) => ({
      etiqueta: c.etiqueta,
      fecha: c.fecha,
      // El mínimo PENDIENTE: lo marcado que la deuda del modelo no trae ya cubrió parte (piso 0).
      minimo: minimoPendiente(fichaPor.get(c.etiqueta)?.tres_numeros.minimo ?? sinDato("minimo-no-declarado"), c.pagado_centavos ?? 0),
      objetivo: celdaDeCorte(c),
      pos: posAv.get(claveFila("tarjeta", c.etiqueta)) ?? Infinity,
    }))
    .sort((a, b) => a.pos - b.pos || a.fecha.localeCompare(b.fecha) || a.etiqueta.localeCompare(b.etiqueta));
  veredicto.cascada = cascadaDeSacrificio({
    disponible,
    pagados: evaluaciones
      .filter((ev) => ev.mes === mes && (efectos.porMarca.get(ev)?.sale_de_disponible ?? 0) > 0)
      .map((ev) => ({ entidad: ev.entidad, etiqueta: ev.etiqueta, fecha: ev.fecha, monto: declarado(efectos.porMarca.get(ev).sale_de_disponible, { periodo: mes }) })),
    reclamar: [],
    necesarios: necesarios.map((n) => ({ entidad: n.entidad, etiqueta: n.etiqueta, fecha: n.fecha, monto: n.pendiente })),
    // D4: la mensualidad de cada préstamo con día que vence ESTE mes (lo pendiente tras lo pagado).
    mensualidades: (ventana?.cortes ?? []).filter((c) => c.entidad === "prestamo")
      .map((c) => ({ entidad: "prestamo", etiqueta: c.etiqueta, fecha: c.fecha, monto: celdaDeCorte(c) })),
    tarjetas: tarjetasDelMes,
  });

  // ── capa 2: la agenda ──
  const agenda = agendaDe({ hoy, ventanaDias, tarjetas, eventos, gastosFijos, prestamos, plan, fichaPor, estados, celdaDeCorte, seguros, estadosSeguro });

  // ── capa 4: el plan ──
  const planM = planDe({ hoy, tarjetas, prestamos, estados, decl, rComp, fichas, ordenAv: ordenSim, cap });
  const { capacidad: _crudo, ...ahorroM } = ahorro;
  Object.assign(planM, ahorroM);
  // EL RIESGO DECLARADO (SPEC-finanzas§documentos-6, PR 5): un seguro de vida o de gastos médicos
  // mayores que el hogar declaró NO tener (`no-contratado`/`cancelado`) sale en el plan como nota,
  // SIN cifra, con la puerta para cambiarlo. El plan no se recalcula por él: se dice.
  planM.presupuesto.riesgos_declarados = seguros
    .filter((x) => (x.tipo === "vida" || x.tipo === "gmm") && (x.estado === "no-contratado" || x.estado === "cancelado"))
    .map((x) => ({
      tipo: x.tipo, estado: x.estado,
      glosa: `${x.tipo === "vida" ? "sin seguro de vida" : "sin seguro de gastos médicos mayores"} ${x.estado === "cancelado" ? "(cancelado)" : "declarado"}: un siniestro vuelve a la tarjeta (regístralo en la Mac, al final de Tu registro, en «Para quien mantiene la app»)`,
    }));
  // EL PRESUPUESTO DEL MES: junto a lo que sobra para deuda (lo CALCULADO, que ya descontó las
  // mensualidades), lo ya pagado este mes (declarado) y lo que queda (§pago-hecho-5). Contra lo
  // calculado, un préstamo pagado sólo cuenta por lo que excede su mensualidad.
  const efCalc = efectosDePagos({ evaluaciones, referenciaDeDeuda, origenPorMes: { [mes]: "calculado" }, mensualidadPorPrestamo });
  const pagadoCap = efCalc.pagadoPorMes[mes] ?? 0;
  const aDeuda = planM.presupuesto.capacidad.a_deuda;
  planM.presupuesto.capacidad.pagado = declarado(pagadoCap, { periodo: mes });
  planM.presupuesto.capacidad.queda = aDeuda.centavos == null ? aDeuda : derivado(aDeuda.centavos - pagadoCap, SUPUESTO_QUEDA_CAPACIDAD, { periodo: mes });

  return {
    version: VERSION_MODELO_PAGOS,
    hoy,
    cobertura: coberturaDe(insumos.cobertura),
    confianza_global: { verificados: resumenGlobal.verificados, total: resumenGlobal.total, por_motivo: resumenGlobal.por_motivo },
    veredicto,
    agenda,
    fichas,
    prestamos: prestamosM,
    necesarios,
    reembolsos,
    plan: planM,
    // «ya lo pagué» (SPEC-finanzas§pago-hecho): cada marca con su estado DERIVADO, su efecto sobre
    // la deuda del modelo y lo que salió de lo disponible. El monto es la palabra del capitán.
    pagos_hechos: evaluaciones.map((ev) => {
      const ef = efectos.porMarca.get(ev);
      return {
        id: ev.id, entidad: ev.entidad, etiqueta: ev.etiqueta, fecha: ev.fecha, mes: ev.mes, vencimiento: ev.vencimiento,
        tipo: ev.tipo, declarado_en: ev.declarado_en, retirado_en: ev.retirado_en, retiro_motivo: ev.retiro_motivo,
        estado: ev.estado, por: ev.por, aplica: ev.aplica, alerta: ev.alerta, motivo: ev.motivo, glosa: ev.glosa, glosa_motivo: ev.glosa_motivo,
        cubierta_periodo: ev.cubierta?.periodo ?? null,
        monto: declarado(ev.centavos, { periodo: ev.mes }),
        efecto: ef.deuda.efecto, efecto_motivo: ef.deuda.motivo, efecto_glosa: ef.deuda.motivo == null ? null : glosaDeMotivo(ef.deuda.motivo),
        sale_de_disponible: declarado(ef.sale_de_disponible, { periodo: ev.mes }),
        // §pago-hecho-6 (recibo 0402): el préstamo que la liquidó (refinanciamiento), o null.
        traspaso_de: ev.traspaso_de ?? null,
      };
    }),
  };
}

/** El interés simple de UN mes sobre `base` centavos a la tasa anual `tasa` (en %), al centavo; la base nunca baja de 0. */
const interesDeUnMes = (base, tasa) => Math.round(Math.max(0, base) * (tasa / 100 / 12));

/**
 * Lo que cuesta de interés, UN mes, pagar `pago` de lo que evita intereses (SPEC-finanzas, FINC-106 idea 1):
 * la fórmula de `quedarse_en_minimo` sobre lo que queda tras el pago, más 16 % de IVA. Es un PISO (el banco cobra
 * sobre el saldo diario promedio y las compras nuevas lo suben) y sin dato no es cero: dice el motivo. Pagar todo lo
 * que evita intereses SÍ cuesta 0 y no necesita tasa. `pngi` es la celda de lo que queda por pagar; `pago`, la celda
 * del pago o su monto en centavos.
 */
export function interesDeUnPago({ pngi, tasa, pago }) {
  const centavosPago = Number.isInteger(pago) ? pago : pago?.centavos;
  if (!Number.isInteger(pngi?.centavos)) return sinDato(pngi?.motivo ?? "saldo-sin-numero-en-el-modelo", { periodo: pngi?.periodo ?? null });
  if (!Number.isInteger(centavosPago)) return sinDato(pago?.motivo ?? "saldo-sin-numero-en-el-modelo", { periodo: pngi.periodo ?? null });
  const resta = Math.max(0, pngi.centavos - centavosPago);
  if (resta > 0 && tasa == null) return sinDato("sin-tasa", { periodo: pngi.periodo ?? null });
  const interes = resta === 0 ? 0 : interesDeUnMes(resta, tasa);
  return derivado(Math.round(interes * 116 / 100), SUPUESTO_INTERES_DE_UN_PAGO, { periodo: pngi.periodo ?? null });
}

/** El mínimo que QUEDA de pagar tras lo marcado (piso 0). Sin número, la celda de siempre. */
function minimoPendiente(minimo, pagado) {
  if (!Number.isInteger(minimo?.centavos) || !(pagado > 0)) return minimo;
  return derivado(Math.max(0, minimo.centavos - pagado), SUPUESTO_TRAS_PAGOS, { periodo: minimo.periodo ?? null });
}

/** La ficha de UNA tarjeta: ciclo, los tres números, diferido, tendencia, costo. */
function fichaDeTarjeta(t, { hoy, union: u, estados, campoDe, posAv, costos, msiConLector, msiLeido = null, carpetaCompartida = false, marcas = [], pagadoModelo = 0 }) {
  const ciclo = cicloDeTarjeta(t, hoy);
  const enCurso = ciclo?.corteQuePaga != null ? ciclo.corteQuePaga <= hoy : null;
  const deudaModelo = delModelo(t.saldo_centavos, campoDe("tarjeta", t.etiqueta, "saldo"));
  // El MÍNIMO es una columna del modelo (D3, migración 0032), así que se juzga como la deuda del
  // modelo: `medido` si `tarjeta.pago_minimo` está VERIFICADO y vigente (35 días), `declarado` si
  // no. Sin número, el motivo es el de `tresNumeros` (`minimo-no-declarado`), jamás estimado.
  const minimoDe = (x) => (x.centavos == null ? sinDato(x.motivo)
    : delModelo(x.centavos, campoDe("tarjeta", t.etiqueta, "pago_minimo")));

  // Sin la unión no hay aserción que leer: los números del documento salen `sin-dato` con el
  // motivo de la unión (`institucion-ambigua`, `sin-institucion`, `sin-asercion`), jamás estimados.
  // El mínimo NO sale de la aserción (D3): su motivo es el suyo.
  let tres, diferido, tendencia, costo, perfilClave = null;
  if (!u?.ok) {
    const motivo = u?.motivo ?? "sin-institucion";
    const tn = tresNumeros({ minimo_centavos: t.pago_minimo_centavos ?? null });
    tres = { minimo: minimoDe(tn.minimo), pngi: sinDato(motivo), total: sinDato(motivo) };
    diferido = sinDato(motivo);
    tendencia = { periodos: [], cierres: [], delta: sinDato(motivo) };
    costo = { periodo: null, interes: sinDato(motivo), iva: sinDato(motivo), quedarse_en_minimo: sinDato(motivo) };
  } else {
    perfilClave = claveDePerfil(u.ultima.institucion);
    const cierreEs = cierreEsDeArtefacto({ institucion: u.ultima.institucion });
    // `vigencia`: el número de HOY lleva su vigencia (un estado más viejo que un ciclo de
    // `tarjeta.saldo` ya no es la deuda de hoy, y se DICE); un punto de la SERIE no — es el número
    // de SU periodo, y rotularlo «caducado» sería ruido sobre un hecho histórico.
    const celdasDe = (a, { vigencia }) => {
      const tn = tresNumeros({ saldo_cierre: a.saldo_cierre_centavos, saldo_a_meses: a.saldo_a_meses_centavos, cierreEs, minimo_centavos: t.pago_minimo_centavos ?? null });
      const fecha = fechaDeEstado(a.periodo);
      const vigente = !vigencia ? null : fecha ? diasEntre(fecha, hoy) <= CADUCA_DIAS["tarjeta.saldo"] : false;
      const deDoc = (x) => (x.centavos == null ? sinDato(x.motivo, { periodo: a.periodo })
        : medido(x.centavos, { periodo: a.periodo, vigente, motivo: vigente === false ? "asercion-caducada" : null }));
      return { tn, deDoc };
    };
    const ult = celdasDe(u.ultima, { vigencia: true });
    tres = {
      minimo: minimoDe(ult.tn.minimo),
      pngi: ult.deDoc(ult.tn.pngi),
      total: ult.deDoc(ult.tn.total),
    };
    diferido = ult.deDoc(ult.tn.diferido);

    const serie = u.serie.slice(-MESES_TENDENCIA);
    const cierres = serie.map((a) => { const x = celdasDe(a, { vigencia: false }); return x.deDoc(x.tn.total); });
    const [prev, ultimo] = cierres.slice(-2);
    tendencia = {
      periodos: serie.map((a) => a.periodo),
      cierres,
      delta: cierres.length < 2 ? sinDato("sin-periodo-anterior")
        : ultimo.centavos == null ? sinDato(ultimo.motivo)
          : prev.centavos == null ? sinDato(prev.motivo)
            : medido(ultimo.centavos - prev.centavos, { periodo: serie[serie.length - 1].periodo }),
    };

    const periodo = u.ultima.periodo;
    const fila = costos.filas.find((f) => f.tarjeta === t.etiqueta && f.periodo === periodo) ?? null;
    const mixto = fila?.n_mixtos > 0 ? "cargo-mixto-fuera-de-la-suma" : null;
    const tasa = tasaNumerica(t.tasa);
    const quedarse = tres.minimo.centavos == null ? sinDato(tres.minimo.motivo)
      : tres.pngi.centavos == null ? sinDato(tres.pngi.motivo)
        : tasa == null ? sinDato("sin-tasa")
          : derivado(interesDeUnMes(tres.pngi.centavos - tres.minimo.centavos, tasa), SUPUESTO_MINIMO, { periodo });
    costo = {
      periodo,
      interes: fila ? medido(fila.intereses_centavos, { periodo, motivo: mixto }) : sinDato("sin-movimientos-del-periodo", { periodo }),
      iva: fila ? medido(fila.iva_centavos, { periodo, motivo: mixto }) : sinDato("sin-movimientos-del-periodo", { periodo }),
      quedarse_en_minimo: quedarse,
    };
  }

  // Compras a meses por tarjeta (P13): el lector existe sólo para `amex` y lee el PDF en la cáscara
  // (`msiDesdeDisco`, adelantado por el PR-2 del plan de salida). Sin lector se DICE `sin-lector`;
  // con lector y sin lectura, `sin-dato` con su motivo; con dos tarjetas en la MISMA carpeta, la
  // tabla no es de ninguna (`institucion-ambigua`). Leída, viajan los números de cada promo —jamás
  // su descripción— como celdas MEDIDAS del estado de ese periodo.
  const conLector = msiConLector.has(claveDePerfil(t.institucion ?? "")) || (perfilClave && msiConLector.has(perfilClave));
  const msi = !conLector ? { estado: "sin-lector", motivo: null, periodo: null, promos: [] }
    : carpetaCompartida ? { estado: "sin-dato", motivo: "institucion-ambigua", periodo: null, promos: [] }
      : msiLeido?.ok ? {
        estado: "medido", motivo: null, periodo: msiLeido.periodo,
        promos: msiLeido.promos.map((p) => ({
          saldo: medido(p.saldo_centavos, { periodo: msiLeido.periodo }),
          mensualidad: medido(p.mensualidad_centavos, { periodo: msiLeido.periodo }),
          plazo: p.plazo, parcialidad: p.parcialidad, restantes: p.restantes,
        })),
      }
        : { estado: "sin-dato", motivo: msiLeido?.motivo ?? null, periodo: msiLeido?.periodo ?? null, promos: [] };

  // «YA LO PAGUÉ» (§pago-hecho-5): lo pagado que los tres números del ESTADO todavía no traen (la
  // regla de la resta contra la aserción de su periodo), y los tres TRAS esos pagos — derivados,
  // junto a los `medido`, que no se tocan. Sin unión no hay aserción a la que restarle: se dice.
  const pagado = !u?.ok ? sinDato(u?.motivo ?? "sin-institucion")
    : declarado(marcas.filter((ev) => efectoSobreCifra(ev, referenciaDeAsercion(u.ultima.periodo)).efecto === "resta").reduce((a, ev) => a + ev.centavos, 0), { periodo: u.ultima.periodo });
  const tras = (c, { piso }) => (c.centavos == null ? c : pagado.centavos == null ? sinDato(pagado.motivo, { periodo: c.periodo })
    : derivado(piso ? Math.max(0, c.centavos - pagado.centavos) : c.centavos - pagado.centavos, SUPUESTO_TRAS_PAGOS, { periodo: c.periodo, vigente: c.vigente, motivo: c.motivo }));
  const tras_pagos = { minimo: tras(tres.minimo, { piso: true }), pngi: tras(tres.pngi, { piso: true }), total: tras(tres.total, { piso: false }) };
  // El interés BAJO cada botón de «Ya lo pagué»: sobre lo que queda tras los pagos ya marcados. Sin marcas, el del mínimo es
  // `quedarse_en_minimo` con su IVA. `base` viaja para que «Otro monto» use la MISMA cuenta con el monto que se teclee.
  const tasaPct = tasaNumerica(t.tasa);
  costo.por_pago = {
    base: { pngi: tras_pagos.pngi, tasa_pct: tasaPct },
    minimo: interesDeUnPago({ pngi: tras_pagos.pngi, tasa: tasaPct, pago: tres.minimo }),
    pngi: interesDeUnPago({ pngi: tras_pagos.pngi, tasa: tasaPct, pago: tres.pngi }),
  };

  return {
    entidad: "tarjeta",
    etiqueta: t.etiqueta,
    persona: t.persona ?? null,
    posicion_avalancha: posAv.get(claveFila("tarjeta", t.etiqueta)) ?? null,
    compuerta: compuerta("pagos:ficha", { tarjeta: estados.tarjeta.filter((e) => e.etiqueta === t.etiqueta), prestamo: [] }),
    ciclo: ciclo
      ? { corte: ciclo.corte, pago: ciclo.pago, proximoCorte: ciclo.proximoCorte, proximoPago: ciclo.proximoPago, corteQuePaga: ciclo.corteQuePaga, diasACorte: ciclo.diasACorte, diasAPago: ciclo.diasAPago, en_curso: enCurso }
      : { corte: null, pago: null, proximoCorte: null, proximoPago: null, corteQuePaga: null, diasACorte: null, diasAPago: null, en_curso: null },
    union: u?.ok ? { ok: true, motivo: null, periodo: u.ultima.periodo } : { ok: false, motivo: u?.motivo ?? "sin-institucion", periodo: null },
    tres_numeros: tres,
    pagado,
    tras_pagos,
    diferido,
    // La deuda que el MODELO guarda (D9: la total) al lado de la que el ESTADO declara: si difieren,
    // se dice — el veredicto suma la del modelo y la ficha muestra la del documento.
    deuda_modelo: deudaModelo,
    deuda_modelo_tras_pagos: deudaModelo.centavos == null || !(pagadoModelo > 0) ? deudaModelo
      : derivado(deudaModelo.centavos - pagadoModelo, SUPUESTO_TRAS_PAGOS),
    concuerda: Number.isInteger(deudaModelo.centavos) && Number.isInteger(tres.total.centavos) ? deudaModelo.centavos === tres.total.centavos : null,
    msi,
    tendencia,
    costo,
  };
}

/** `YYYY-MM-DD` + n días. */
function sumarDiasISO(fecha, n) {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * La celda de una PRIMA (SPEC-finanzas§documentos-6): la prima por ocurrencia, `medido` porque su
 * compuerta (`compromisos:seguros`) sólo abre con prima y periodicidad verificadas contra la póliza,
 * con el motivo que DICE que no suma. Sin compuerta, el hueco nombrado.
 */
function celdaDePrima(x) {
  return Number.isInteger(x.prima_centavos)
    ? conGlosa({ centavos: x.prima_centavos, estado: "medido", fuente: "modelo", periodo: x.mes, motivo: x.motivo })
    : sinDato(x.motivo, { periodo: x.mes });
}

/** El próximo día de pago (≥ hoy) de un gasto fijo que lo declara (D4), o null. */
function fechaDeNecesario(g, hoy) {
  return fechaDeGastoFijo(g, hoy);
}

/** Capa 2: lo que vence en los próximos `ventanaDias` días, por FECHA (un hecho del calendario, no una estrategia). */
function agendaDe({ hoy, ventanaDias, tarjetas, eventos, gastosFijos, prestamos, plan, fichaPor, estados, celdaDeCorte, seguros = [], estadosSeguro = [] }) {
  const vigentePor = new Map(plan.ok ? plan.cortes.filter((c) => c.vigente && c.entidad === "tarjeta").map((c) => [c.etiqueta, c]) : []);
  const out = [];
  let proximo = null;
  for (const t of tarjetas) {
    const c = cicloDeTarjeta(t, hoy);
    if (!c) continue;
    if (c.proximoPago && (proximo == null || c.proximoPago < proximo)) proximo = c.proximoPago;
    const persona = t.persona ?? null;
    if (c.diasAPago != null && c.diasAPago <= ventanaDias) {
      // El monto llega YA GATEADO por la ficha: fuera de ella, un monto sin verificar no se rinde.
      const corte = vigentePor.get(t.etiqueta);
      const ficha = fichaPor.get(t.etiqueta);
      const monto = ficha?.compuerta.estado !== "confiable" ? sinDato("compuerta-cerrada")
        : corte && corte.fecha === c.proximoPago ? celdaDeCorte(corte) : sinDato("corte-futuro-sin-medir");
      out.push({ clase: "limite", fecha: c.proximoPago, dias: c.diasAPago, entidad: "tarjeta", etiqueta: t.etiqueta, persona, monto });
    }
    if (c.diasACorte <= ventanaDias) {
      out.push({ clase: "corte", fecha: c.proximoCorte, dias: c.diasACorte, entidad: "tarjeta", etiqueta: t.etiqueta, persona, monto: null });
    }
  }
  // D4 (migración 0040): un préstamo con día vence en su fecha con su mensualidad (la del plan de
  // cortes, ya con lo pagado), y un gasto fijo con día es lo NECESARIO de esa fecha.
  for (const c of plan.ok ? plan.cortes.filter((x) => x.entidad === "prestamo") : []) {
    const dias = diasEntre(hoy, c.fecha);
    if (dias >= 0 && dias <= ventanaDias) out.push({ clase: "limite", fecha: c.fecha, dias, entidad: "prestamo", etiqueta: c.etiqueta, persona: null, monto: celdaDeCorte(c) });
  }
  for (const g of gastosFijos) {
    const fecha = fechaDeNecesario(g, hoy);
    if (fecha == null) continue;
    const dias = diasEntre(hoy, fecha);
    if (dias >= 0 && dias <= ventanaDias) out.push({ clase: "necesario", fecha, dias, entidad: "gasto_fijo", etiqueta: g.etiqueta, persona: null, monto: null });
  }
  // SPEC-finanzas§documentos-6 (PR 5): la PRIMA de una póliza es NECESARIO con su fecha y su monto
  // (callado sin `compromisos:seguros` confiable); como el gasto fijo con día, NO suma a lo exigido.
  const rPrimas = primasDeSeguros({ seguros, hoy, hasta: sumarDiasISO(hoy, ventanaDias), estados: estadosSeguro });
  for (const x of rPrimas.primas) {
    out.push({ clase: "necesario", fecha: x.fecha, dias: diasEntre(hoy, x.fecha), entidad: "seguro", etiqueta: x.etiqueta, persona: null, monto: celdaDePrima(x) });
  }
  for (const e of eventos) {
    if (!RE_FECHA.test(String(e.deadline ?? ""))) continue;
    const dias = diasEntre(hoy, e.deadline);
    if (dias >= 0 && dias <= ventanaDias) out.push({ clase: "evento", fecha: e.deadline, dias, entidad: "evento", etiqueta: e.etiqueta, persona: null, monto: null });
  }
  const ORDEN_CLASE = ["limite", "corte", "necesario", "evento", "liberacion"];
  out.sort((a, b) => a.fecha.localeCompare(b.fecha) || ORDEN_CLASE.indexOf(a.clase) - ORDEN_CLASE.indexOf(b.clase) || a.etiqueta.localeCompare(b.etiqueta));
  const porFecha = new Map();
  for (const e of out) if (e.clase === "limite") porFecha.set(e.fecha, (porFecha.get(e.fecha) ?? 0) + 1);
  const sinFecha = [
    ...deudasSinFecha({ tarjetas, prestamos }),
    ...gastosFijos.filter((g) => fechaDeNecesario(g, hoy) == null).map((g) => ({ entidad: "gasto_fijo", etiqueta: g.etiqueta, motivo: "gasto-fijo-sin-dia" })),
    // Una póliza que no se puede fechar (`seguro-sin-vigencia`…): nombrada acá, NO en el alcance.
    ...rPrimas.sin_fecha,
  ].map((d) => ({ ...d, glosa: glosaDeMotivo(d.motivo) }));
  return {
    ventana_dias: ventanaDias,
    compuerta: compuerta("pagos:agenda", estados),
    eventos: out,
    encimados: [...porFecha].filter(([, n]) => n >= 2).map(([fecha, n]) => ({ fecha, n })),
    proximo,
    sin_fecha: sinFecha,
  };
}

/**
 * LO DISPONIBLE DE CADA MES del horizonte, para el `ModeloPagos` (ENMIENDA 2026-10-07): el declarado
 * tal cual; un mes SIN declaración toma `cap.centavos` (lo que el plan calcula que sobra al mes, al
 * nivel elegido) si el plan lo pudo calcular. Devuelve el mapa que recibe `planDeCortes` y, por mes,
 * su ORIGEN (`declarado` · `calculado`); un mes sin ninguno queda AFUERA (hueco, jamás un cero).
 */
export function disponibleDelModelo({ declarados = {}, cap = null, desde, hasta, reintegroPorMes = {} }) {
  const disponiblePorMes = {};
  const origenDisponible = {};
  for (const [m, c] of Object.entries(declarados)) {
    if (Number.isInteger(c)) { disponiblePorMes[m] = c; origenDisponible[m] = "declarado"; }
  }
  if (Number.isInteger(cap?.centavos) && /^\d{4}-\d{2}$/.test(String(desde)) && /^\d{4}-\d{2}$/.test(String(hasta))) {
    for (let m = desde; m <= hasta; m = sumarMeses(m, 1)) {
      if (origenDisponible[m]) continue;
      disponiblePorMes[m] = cap.centavos + (Number.isInteger(reintegroPorMes[m]) ? reintegroPorMes[m] : 0);
      origenDisponible[m] = "calculado";
    }
  }
  return { disponiblePorMes, origenDisponible };
}

/**
 * EL ABONO EXTRA de la línea de tiempo: el declarado GANA; sin él, lo calculado por el plan (sólo si
 * sobra algo: con `no-sobra` no hay abono que simular y se dice); sin ninguno, el hueco NOMBRADO con
 * la razón del plan (`ingreso-incompleto`, `ventana-a-medio-ingerir`, …) o `abono-no-declarado`.
 */
export function abonoDelModelo({ declarado: abono, cap = null }) {
  if (Number.isInteger(abono) && abono >= 0) return { celda: declarado(abono), origen: "declarado" };
  if (Number.isInteger(cap?.centavos) && cap.centavos > 0) return { celda: derivado(cap.centavos, supuestoCalculado(cap)), origen: "calculado" };
  if (Number.isInteger(cap?.centavos)) return { celda: sinDato("no-sobra"), origen: null };
  return { celda: sinDato(cap?.motivo ?? "abono-no-declarado"), origen: null };
}

/** Capa 4: el orden de §estrategia-deuda tal como lo emite el motor, sus hitos y la línea de tiempo. */
function planDe({ hoy, tarjetas, prestamos, estados, decl, rComp, fichas, ordenAv: o, cap }) {
  const c = compararOrdenes(tarjetas, prestamos);
  const orden = c.ok
    ? {
      ok: true, motivo: null, glosa: null,
      excepcion: c.excepcion,
      filas: c.filas.map((f) => ({
        entidad: f.tipo, etiqueta: f.etiqueta, tasa: f.tasa, grupo_tasa: f.grupo_tasa, prioritaria: f.prioritaria,
        pos_avalancha: f.pos_avalancha, pos_bola_de_nieve: f.pos_bola_de_nieve, pos_utilizacion: f.pos_utilizacion,
        utilizacion_pct: f.utilizacion_pct, difiere_real: f.difiere_real,
        saldo: delModelo(f.saldo_centavos, f.tipo === "tarjeta"
          ? estados.tarjeta.find((e) => e.etiqueta === f.etiqueta)?.campos.find((x) => x.campo === "saldo")
          : estados.prestamo.find((e) => e.etiqueta === f.etiqueta)?.campos.find((x) => x.campo === "monto")),
      })),
      excluidas: c.excluidas, sin_dato: c.sin_dato,
      coinciden: c.coinciden, n_difieren_real: c.n_difieren_real, empatadas: c.empatadas, sin_tasa: c.sin_tasa,
    }
    : { ok: false, motivo: c.motivo, glosa: glosaDeMotivo(c.motivo), etiquetas: c.etiquetas ?? [], filas: [], excluidas: [], sin_dato: [] };
  const hitos = hitosDeDeuda(tarjetas, prestamos);
  const enAlcance = c.ok ? c.filas.map((f) => f.etiqueta) : [];
  const comp = compuerta("pagos:plan", estados, { soloEtiquetas: enAlcance });

  // ── la línea de tiempo: SÓLO con el supuesto a la vista. La declaración GANA; sin ella, lo que el
  // plan calcula que sobra para deuda al nivel elegido, dicho `calculado` (ENMIENDA 2026-10-07). ──
  const { celda: supuestoAbono, origen: origenAbono } = abonoDelModelo({ declarado: decl.abono_extra_mensual, cap });
  const ciego = fichas.some((f) => f.diferido.centavos == null) || (c.ok && (c.sin_dato.length > 0 || c.sin_tasa > 0));
  const horizonte = {
    compuerta: comp,
    supuestos: [{ clave: "abono-mensual-extra", valor: supuestoAbono, origen: origenAbono }],
    calendario: [],
    libre_en: null,
    por_lo_que_se_sabe: ciego,
    motivo: null,
  };
  if (supuestoAbono.centavos == null) horizonte.motivo = supuestoAbono.motivo ?? "abono-no-declarado";
  else if (!o.ok) horizonte.motivo = o.motivo;
  else if (o.sin_dato.length) horizonte.motivo = "deuda-sin-saldo";
  else {
    const programado = new Map(rComp.compromisos.filter((x) => x.origen === "prestamo").map((x) => [x.etiqueta, x]));
    const deudas = o.filas.map((f) => {
      const p = f.tipo === "prestamo" ? programado.get(f.etiqueta) : null;
      return {
        etiqueta: f.etiqueta, tipo: f.tipo, saldoCentavos: f.saldo_centavos, tasaAnualPct: f.tasa,
        programadoCentavos: p?.mensual_centavos ?? 0, programadoRestantes: p?.restantes ?? null,
      };
    });
    const sim = simularPlanDeuda({ deudas, abonoMensualCentavos: supuestoAbono.centavos, inicioMes: sumarMeses(hoy.slice(0, 7), 1) });
    if (!sim.ok) horizonte.motivo = sim.motivo;
    else {
      const saldadas = new Map();
      for (const d of sim.porDeuda) if (d.saldadoMes) (saldadas.get(d.saldadoMes) ?? saldadas.set(d.saldadoMes, []).get(d.saldadoMes)).push(d.etiqueta);
      horizonte.calendario = sim.calendario.map((m) => ({
        mes: m.mes, saldo_total: derivado(m.saldoTotalCentavos, SUPUESTO_LINEA, { periodo: m.mes }), hitos: saldadas.get(m.mes) ?? [],
      }));
      horizonte.libre_en = sim.saldadoMes;
      horizonte.motivo = sim.saldadoMes ? null : "no-se-salda-en-el-horizonte";
    }
  }
  return { compuerta: comp, orden, hitos, horizonte: { ...horizonte, glosa: glosaDeMotivo(horizonte.motivo) } };
}

/** La cobertura declarada (cobertura-declarada.mjs), compacta y sin una cifra de dinero. */
function coberturaDe(ins) {
  const d = declararCobertura({ cobertura: ins?.cobertura ?? null, hasta: ins?.hasta ?? null, legibilidadMedida: ins?.legibilidadMedida ?? false });
  return {
    nivel: d.nivel, motivo: d.motivo, frase: d.frase,
    cargados: d.cargados, en_disco: d.enDisco, faltan: d.faltan, exigibles: d.exigibles,
    pct: d.pct, n_cuentas: d.nCuentas, meses: d.meses, comando: d.comando,
  };
}

// ── El MODO AHORRO (PR-2 del plan de salida de deudas, SPEC-tablero§14-I) ───────────────────

/** Dirección de una diferencia (alternativa − recomendado), sin cifra: «más», «menos», «igual». */
const direccion = (x) => (x > 0 ? "mas" : x < 0 ? "menos" : "igual");

/**
 * Capa 4, segunda mitad: el presupuesto, los escenarios (niveles × órdenes), la recomendación de
 * orden y el abono que salda todo en una fecha. QUIEN CALCULA es `plan-ahorro.mjs` (compone PR-1 y
 * el motor de deuda); acá sólo se vuelve cada número una `Celda` con su supuesto y su motivo.
 */
function modoAhorroDe({ hoy, insumos, tarjetas, prestamos, decl, fichaPor, ordenAv, verificadoEn }) {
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
  const presupuesto = {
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
  };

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
