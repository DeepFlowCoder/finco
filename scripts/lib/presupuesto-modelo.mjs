// presupuesto-modelo — el plan de salida de deudas, PR-1 (SPEC-finanzas§frontera·§horizontes;
// informe finanzas-plan-salir-de-deudas §3, §5, §7.3).
//
// QUÉ HACE, y QUÉ NO. De la composición VIVA del ledger (la MISMA de `categorizar`/la app local,
// recibida ya armada por `acciones/comun.componer`) saca:
//
//   1. la COMPOSICIÓN MENSUAL POR CUBETA — necesario · libre (discrecional) · mixto ·
//      sin categoría · costo de deuda, con la vivienda dentro de lo necesario y la mecánica y los
//      únicos (boda) APARTE — promediada sobre los últimos meses COMPLETOS, con el aviso de qué
//      meses vienen a medio ingerir;
//   2. la CAPACIDAD DE ABONO por nivel de ajuste (conservador 100 % · moderado 60 % · agresivo
//      30 %), marcada `ingreso-incompleto` mientras el ingreso del hogar no esté entero en el
//      registro (hoy no lo está: el del capitán no existe y el de la pareja no deriva su neto);
//   3. el TOPE MENSUAL de gasto libre y el RANGO DIARIO POR QUINCENA (±15 %, decisión D-F) —
//      una cifra exacta aumenta el gasto (SPEC-tablero§4), así que el diario siempre se dice
//      como rango.
//
// NO COMPONE la categorización (la recibe), NO simula la deuda (`simularPlanDeuda` es PR-2), NO
// decide el nivel ni el orden, NO persiste nada y NO modela el colchón ni los extraordinarios
// (eso es 2e, PR-2). Cada insumo ausente se DECLARA (`ingreso-incompleto`, `no-sobra`) y nada se
// rellena con un cero cómplice: la ausencia visible es estrictamente mejor que un número de
// nadie.
//
// PURO: sin `fs`, sin sqlite, sin red, sin reloj (todo entra por parámetro). Centavos enteros.
// LEAK-SAFE: los montos viajan dentro de las estructuras de retorno; el CLI decide qué imprimir.

import { netoMensualDeIngreso, planDeRegistro } from "./proyeccion-registro.mjs";
import { normalizarCompromisos, sumarMeses } from "./compromisos.mjs";
import { diasEnMes, diasEntre, ordenPayoff } from "./tarjetas.mjs";
import { ventanaDePagos } from "./ventana-de-pagos.mjs";
import { apartadosDelPlan } from "./apartados-modelo.mjs";
import { pisoDeCaja } from "./piso-caja.mjs";

/** Los tres niveles ratificados (D-A): conservador siempre visible; moderado y agresivo. */
export const NIVELES_DE_AJUSTE = Object.freeze([
  Object.freeze({ nombre: "conservador", pct: 100 }),
  Object.freeze({ nombre: "moderado", pct: 60 }),
  Object.freeze({ nombre: "agresivo", pct: 30 }),
]);

/** D-D: qué parte de lo mixto y de lo sin categoría se trata como necesario (50 % por defecto). */
export const PCT_MIXTO_NECESARIO_POR_DEFECTO = 50;
export const PCT_SINCAT_NECESARIO_POR_DEFECTO = 50;

/** D-F: el diario es un RANGO ±15 %, jamás una cifra exacta. */
export const MARGEN_DIARIO_PCT = 15;

/** Meses COMPLETOS que se promedian por default (la ventana de medición). */
export const MESES_MEDICION_POR_DEFECTO = 6;

const RE_MES = /^\d{4}-\d{2}$/;

/**
 * «Cerca del tope»: gastado ≥ este % del tope (la regla del prototipo que el capitán aprobó: verde por
 * debajo del 80 %, ámbar hasta el tope, rojo pasado). El MISMO umbral para el total y para cada límite.
 */
export const UMBRAL_CERCA_PCT = 80;

/**
 * La palabra de un gasto contra su tope (o su límite): dentro · cerca (desde `UMBRAL_CERCA_PCT`) ·
 * pasado. Vivía en `tablero-hogar-modelo`; sube acá porque el total de la quincena y el límite de
 * cada categoría deben decir su palabra con UNA sola función.
 */
export function estadoDeQuincena(gastado, tope) {
  if (!Number.isInteger(gastado) || !Number.isInteger(tope)) return { estado: null, pct: null };
  if (tope <= 0) return { estado: gastado > 0 ? "pasado" : "dentro", pct: null };
  const pct = Math.round((gastado / tope) * 1000) / 10;
  return { estado: gastado > tope ? "pasado" : pct >= UMBRAL_CERCA_PCT ? "cerca" : "dentro", pct };
}

/**
 * La CUBETA de una categoría, del eje `necesidad` de `taxonomy.json`. Es LA partición del
 * presupuesto: mecánica y únicos quedan FUERA del gasto recurrente (el primero es dinero que
 * cambia de bolsillo o paga deuda, el segundo un pico con fecha, no una renta). Un cargo en
 * categoría de ingreso (`lado contradicho`) no es gasto; un abono que no es ingreso (una
 * devolución/reembolso) tampoco.
 */
export function claseDeCategoria(tax, categoria) {
  const c = (tax?.categorias || []).find((x) => x?.id === categoria) ?? null;
  if (!c) return tax?.sin_categoria === categoria ? "sin-categoria" : "sin-categoria";
  if (c.tipo === "mecanica") return "mecanica";
  if (c.tipo === "ingreso") return "ingreso";
  if (c.recurrente === false) return "unico";
  return c.necesidad ?? "mixto";
}

/** Las cubetas de la taxonomía que SÍ llevan límite propio (SPEC-tablero§4). */
export const CUBETAS_CON_LIMITE = Object.freeze(["necesario", "mixto", "discrecional"]);

const MOTIVO_DE_CUBETA = Object.freeze({
  deuda: "limite-en-deuda", mecanica: "limite-en-mecanica", ingreso: "limite-en-ingreso", unico: "limite-en-unico",
  "sin-categoria": "limite-en-sin-categoria",
});

/**
 * El motivo NOMBRADO de un límite sobre una categoría que no lo admite, o null si la admite. Sale de
 * `claseDeCategoria` (la MISMA cubeta que el desglose), no de una lista propia.
 */
export function errorDeLimiteEnCategoria(tax, categoria) {
  const id = String(categoria ?? "");
  if (id === (tax?.sin_categoria ?? "sin-categoria")) return "limite-en-sin-categoria";
  if (!(tax?.categorias || []).some((c) => c?.id === id)) return "categoria-desconocida";
  const k = claseDeCategoria(tax, id);
  return CUBETAS_CON_LIMITE.includes(k) ? null : MOTIVO_DE_CUBETA[k] ?? "categoria-desconocida";
}

/**
 * La composición MES A MES. Devuelve `porMes[AAAA-MM]` con los centavos de cada cubeta, el
 * conteo `n` de filas del mes y `porCategoria` (id de taxonomía → centavos de gasto; Σ de las
 * categorías de una cubeta = la cubeta, al centavo). Los abonos que no son ingreso (devoluciones) se ignoran para el
 * GASTO; los abonos que son ingreso se cuentan en `ingreso_visto` (sólo como señal, jamás como
 * el ingreso del hogar: ése sale del REGISTRO, no del ledger). La vivienda se anota dentro de lo
 * necesario y además en su propia llave, porque el diario la EXCLUYE.
 */
export function composicionPorMes({ filas = [], tax }) {
  const porMes = {};
  for (const f of filas) {
    const mes = String(f.fecha ?? "").slice(0, 7);
    if (!RE_MES.test(mes)) continue;
    const b = porMes[mes] ??= {
      mes, n: 0, ingreso_visto: 0, necesario: 0, discrecional: 0, mixto: 0, deuda: 0,
      "sin-categoria": 0, unico: 0, mecanica: 0, vivienda: 0, porDia: {},
      porDiaCubeta: {}, n_provisional: 0, porCategoria: {},
    };
    const k = claseDeCategoria(tax, f.categoria);
    const m = f.monto_centavos | 0;
    b.n++;
    if (f.provisional === true) b.n_provisional++;
    if (m > 0) { if (k === "ingreso") b.ingreso_visto += m; continue; } // abono no-ingreso: no es gasto
    const g = -m;
    if (k === "ingreso") continue; // cargo en categoría de ingreso: lado contradicho
    // Una categoría que la taxonomía no conoce cae en «sin categoría» CON ESA llave: jamás se
    // adivina a qué categoría pertenece (§4.1 del diseño; el desglose no inventa).
    const id = k === "sin-categoria" ? (tax?.sin_categoria ?? "sin-categoria") : f.categoria;
    b.porCategoria[id] = (b.porCategoria[id] ?? 0) + g;
    if (k === "mecanica") { b.mecanica += g; continue; }
    b[k] += g;
    if (f.categoria === "gasto.vivienda") b.vivienda += g;
    if (k === "discrecional" || k === "mixto" || k === "sin-categoria") {
      const d = Number(String(f.fecha).slice(8, 10));
      b.porDia[d] = (b.porDia[d] ?? 0) + g;
      const bd = b.porDiaCubeta[d] ??= { discrecional: 0, mixto: 0, "sin-categoria": 0 };
      bd[k] += g;
    }
  }
  return { porMes, meses: Object.keys(porMes).sort() };
}

/**
 * La ventana de meses COMPLETOS: los últimos `meses` con datos cuyo periodo es ANTERIOR al mes de
 * `hoy`. Un mes con menos de la MITAD de filas que la mediana se marca como «a medio ingerir»
 * (`flojos`): entra al promedio (no hay mejor dato) pero se DICE, porque baja la media.
 */
export function ventanaCompleta({ porMes, hoy, meses = MESES_MEDICION_POR_DEFECTO }) {
  const mesHoy = String(hoy ?? "").slice(0, 7);
  const completos = Object.keys(porMes).filter((m) => RE_MES.test(m) && m < mesHoy).sort();
  const ventana = completos.slice(-meses);
  const ultimoMes = ventana[ventana.length - 1] ?? null;
  const medianaN = [...ventana].map((m) => porMes[m].n).sort((a, b) => a - b)[Math.floor(ventana.length / 2)] ?? 0;
  const flojos = ventana.filter((m) => porMes[m].n < medianaN * 0.5);
  return { ventana, ultimoMes, flojos };
}

/** El promedio de cada cubeta sobre la ventana, redondeado al centavo. */
export function promedioDeVentana({ porMes, ventana }) {
  const prom = (k) => Math.round(ventana.reduce((a, m) => a + porMes[m][k], 0) / Math.max(1, ventana.length));
  return {
    necesario: prom("necesario"),
    discrecional: prom("discrecional"),
    mixto: prom("mixto"),
    deuda: prom("deuda"),
    "sin-categoria": prom("sin-categoria"),
    vivienda: prom("vivienda"),
    unico: prom("unico"),
    mecanica: prom("mecanica"),
  };
}

/**
 * EL HISTORIAL CON LAS BAJAS: a cada mes de la ventana le resta, por categoría, los centavos dados
 * (en su `porCategoria` y en su cubeta), ANTES de promediar. Un mes que tenía menos que la baja queda
 * en cero, jamás negativo: la baja no inventa gasto que no hubo. No muta `porMes`; sin bajas lo
 * devuelve TAL CUAL (el mismo objeto: `baja = 0` ≡ plan vigente). `bajas` = {categoría: centavos}.
 *
 * Vivía en `escenario.mjs` (recibo 0387, la variable `baja.<categoría>`); el PR 8 de
 * `SPEC-app-local§suscripciones` (D3 = b) la sube acá porque la comparten el escenario y el plan:
 * UNA función resta del historial, y quien la alimenta decide con qué (el escenario, con lo tecleado;
 * el plan, SÓLO con lo `cancelar-confirmada`).
 *
 * @returns {{porMes:object, bajas:Array<{categoria:string, cubeta:string, centavos:number, menos_al_mes_centavos:number}>}}
 */
export function historialConBajas({ porMes, tax, hoy, bajas = {} }) {
  const pedidas = Object.entries(bajas).filter(([, c]) => c > 0);
  if (!pedidas.length) return { porMes, bajas: [] };
  const { ventana } = ventanaCompleta({ porMes, hoy });
  const nuevo = { ...porMes };
  const quitado = new Map(pedidas.map(([k]) => [k, 0]));
  for (const m of ventana) {
    const b = nuevo[m] = { ...porMes[m], porCategoria: { ...porMes[m].porCategoria } };
    for (const [categoria, c] of pedidas) {
      const q = Math.min(c, b.porCategoria[categoria] ?? 0);
      if (!q) continue;
      b.porCategoria[categoria] -= q;
      b[claseDeCategoria(tax, categoria)] -= q;
      quitado.set(categoria, quitado.get(categoria) + q);
    }
  }
  return {
    porMes: nuevo,
    bajas: pedidas.map(([categoria, centavos]) => ({
      categoria, cubeta: claseDeCategoria(tax, categoria), centavos,
      menos_al_mes_centavos: Math.round(quitado.get(categoria) / Math.max(1, ventana.length)),
    })),
  };
}

/**
 * NECESARIO y LIBRE del mes, con las fracciones declaradas (D-D): lo mixto y lo sin categoría se
 * parten `pct` % necesario / el resto libre; lo discrecional es libre entero; el costo de deuda
 * es necesario (se paga sí o sí). Los vales (`reduccionVida`) bajan lo necesario, no suman al
 * ingreso. El gasto recurrente es el DENOMINADOR de toda proporción, y viaja declarado.
 */
export function necesarioYLibre({ GASTO, pctMixtoNec = PCT_MIXTO_NECESARIO_POR_DEFECTO, pctSincatNec = PCT_SINCAT_NECESARIO_POR_DEFECTO, reduccionVida = 0 }) {
  const necesarioTotal = Math.round(
    GASTO.necesario + GASTO.mixto * pctMixtoNec / 100 + GASTO["sin-categoria"] * pctSincatNec / 100 + GASTO.deuda,
  ) - reduccionVida;
  const libreActual = Math.round(
    GASTO.discrecional + GASTO.mixto * (100 - pctMixtoNec) / 100 + GASTO["sin-categoria"] * (100 - pctSincatNec) / 100,
  );
  return { necesarioTotal, libreActual };
}

/**
 * El INGRESO recurrente del hogar, del REGISTRO (no del ledger: la nómina puede no entrar a las
 * cuentas ingeridas). Por cada fila de `ingreso`, `netoMensualDeIngreso` deriva el neto o NIEGA
 * nombrando qué falta; y por cada `participante` SIN fila de ingreso se declara una ausencia. Un
 * ingreso que no se puede derivar NO es cero: `completo` cae a false y la capacidad se marca.
 */
export function ingresoDelRegistro({ ingresos = [], participantes = [] }) {
  const filas = [];
  const vistos = new Set();
  for (const f of ingresos) {
    const n = netoMensualDeIngreso(f);
    vistos.add(String(f?.etiqueta ?? "").toLowerCase());
    filas.push({
      etiqueta: f?.etiqueta ?? null,
      centavos: n.ok ? n.centavos : null,
      base: n.ok ? n.base : null,
      motivo: n.ok ? null : n.motivo,
      faltan: n.ok ? null : (n.faltan ?? null),
    });
  }
  for (const p of participantes) {
    if (vistos.has(String(p?.nombre ?? "").toLowerCase())) continue;
    filas.push({ etiqueta: p?.nombre ?? null, centavos: null, base: null, motivo: "sin-fila-de-ingreso", faltan: null });
  }
  const total = filas.reduce((a, f) => a + (f.centavos ?? 0), 0);
  const completo = filas.length > 0 && filas.every((f) => f.centavos != null);
  return { total, completo, filas };
}

/**
 * Los vales (prestaciones `reduce-vida`) que bajan lo necesario. `planDeRegistro` los coloca por
 * mes; acá se toma la reducción del primer mes del horizonte, que es la del mes típico. Los
 * `periodos` son el horizonte sobre el que `planDeRegistro` proyecta (24 meses alcanzan para que
 * un `desde` del registro caiga adentro).
 */
export function reduccionDeVida({ ingresos = [], prestaciones = [], hoy }) {
  const periodos = [];
  for (let k = 1; k <= 24; k++) periodos.push(sumarMeses(String(hoy ?? "").slice(0, 7), k));
  const planReg = planDeRegistro({ ingresos, prestaciones, periodos });
  return { centavos: Object.values(planReg.reduccionVidaPorMes)[0] ?? 0, planReg };
}

/**
 * Las mensualidades de PRÉSTAMOS, de `normalizarCompromisos` (la MISMA fuente que el comprometido:
 * el pago se deriva de saldo, tasa y plazo, nunca se re-deriva acá). Devuelve, por préstamo, su
 * `mensual` y `restantes`, y el `programadoNoDescontado` = Σ de las mensualidades — lo que sale
 * del ingreso ANTES del gasto libre. La distinción «ya descontado del neto» es una pregunta del
 * capitán que PR-1 no hace (sin stdin): hoy todo préstamo cuenta como no descontado, y como el
 * ingreso está incompleto ese supuesto no produce ningún número rellenado.
 */
export function programadoDePrestamos({ prestamos = [], gastosFijos = [], eventos = [], bodaPagos = [], verificadoEn = new Map(), periodo, hoy }) {
  const r = normalizarCompromisos({ msi: [], prestamos, gastosFijos, eventos, bodaPagos, verificadoEn, periodo, hoy });
  const prestamosV = prestamos.map((p) => {
    const c = r.compromisos.find((x) => x.origen === "prestamo" && x.etiqueta === p.etiqueta) ?? null;
    const sh = r.sinHorizonte.find((x) => x.origen === "prestamo" && x.etiqueta === p.etiqueta) ?? null;
    return {
      etiqueta: p.etiqueta,
      prioritaria: p.prioritaria === 1,
      mensual: c?.mensual_centavos ?? sh?.mensual_centavos ?? null,
      restantes: c?.restantes ?? null,
      horizonteMotivo: sh?.motivo ?? null,
    };
  });
  const programadoNoDescontado = prestamosV.filter((p) => p.mensual != null).reduce((a, p) => a + p.mensual, 0);
  return { prestamosV, programadoNoDescontado, compromisos: r };
}

/**
 * LA CAPACIDAD POR NIVEL (lo que sobra al mes para deuda):
 * `abono = ingreso − necesario − programado − tope`, con `tope = libre × nivel %`.
 *
 * Sin ingreso COMPLETO, cada nivel sale `{abono: null, motivo: "ingreso-incompleto"}`: nada se
 * rellena. El TOPE sí se calcula (no depende del ingreso: es el límite de gasto libre medido).
 * Con ingreso y abono ≤ 0, `motivo: "no-sobra"` y el abono se reporta como está (un piso, jamás
 * una cifra acotada a cero en silencio).
 */
export function capacidadDeAbono({ ingresoTotal, ingresoCompleto, necesarioTotal, libreActual, programadoNoDescontado = 0, apartadosCentavos = 0, niveles = NIVELES_DE_AJUSTE, ajusteDeLimites = {} }) {
  return niveles.map(({ nombre, pct }) => {
    // Los LÍMITES propios (`ajusteDeLimitesPorNivel`): su parte libre ajusta el tope y su parte
    // necesaria lo necesario, así que el abono cambia en Σ(propuesta − límite). Sin límites el
    // ajuste es 0 y la cuenta es la de siempre.
    const aj = ajusteDeLimites[nombre] ?? { libre: 0, necesario: 0 };
    const tope = Math.round(libreActual * pct / 100) + aj.libre;
    if (!ingresoCompleto) return { nombre, nivel: pct, tope, abono: null, motivo: "ingreso-incompleto" };
    if (!Number.isInteger(apartadosCentavos)) return { nombre, nivel: pct, tope, abono: null, motivo: "apartados-sin-medir" };
    const abono = ingresoTotal - (necesarioTotal + aj.necesario) - programadoNoDescontado - tope - apartadosCentavos;
    return { nombre, nivel: pct, tope, abono, motivo: abono <= 0 ? "no-sobra" : null };
  });
}

/**
 * El TOPE mensual y su RANGO DIARIO (D-F): el tope de la quincena es la mitad del mensual, y el
 * diario es `tope ÷ días del mes`, dicho como rango `± margenPct`. El diario NUNCA sale como
 * cifra exacta: una cifra exacta aumenta el gasto (SPEC-tablero§4).
 */
export function topeYDiario({ tope, dias, apartadosCentavos = 0, margenPct = MARGEN_DIARIO_PCT }) {
  const topeQuincena = Math.round(tope / 2);
  if (!Number.isInteger(apartadosCentavos)) return { topeMensual: tope, topeQuincena, diario: null, minimo: null, maximo: null };
  const diario = Math.round((tope - apartadosCentavos) / Math.max(1, dias));
  const factor = margenPct / 100;
  const a = Math.round(diario * (1 - factor)), b = Math.round(diario * (1 + factor));
  return { topeMensual: tope, topeQuincena, diario, minimo: Math.min(a, b), maximo: Math.max(a, b) };
}

/**
 * El RECÁLCULO del diario dentro de una quincena (D-F, §5): `(tope de la quincena − gastado en
 * ella) ÷ días que quedan`, como rango ±15 %. Un día que se pasa baja los siguientes; uno corto
 * sube el colchón, no el tope; al cambiar de quincena se parte de cero (lo no gastado no se
 * arrastra como permiso — sesgo conservador declarado). `gastadoQuincena` sale de la composición
 * por día del último mes completo (el ledger es mensual: el seguimiento VIVO es el PR-5).
 */
export function rangoDiarioDeQuincena({ topeQuincena, gastadoQuincena = 0, apartadoQuincena = 0, saldoCajaCentavos = null, diasRestantes, margenPct = MARGEN_DIARIO_PCT }) {
  if (!Number.isInteger(apartadoQuincena)) return { disponible: null, centro: null, minimo: null, maximo: null, motivo: "apartados-sin-medir" };
  const disponibleSinCaja = topeQuincena - gastadoQuincena - apartadoQuincena;
  const mandaLaCaja = Number.isInteger(saldoCajaCentavos) && saldoCajaCentavos < disponibleSinCaja;
  const disponible = mandaLaCaja ? saldoCajaCentavos : disponibleSinCaja;
  const centro = Math.round(disponible / Math.max(1, diasRestantes));
  const factor = margenPct / 100;
  const a = Math.round(centro * (1 - factor)), b = Math.round(centro * (1 + factor));
  return { disponible, disponibleSinCaja, mandaLaCaja, centro, minimo: Math.min(a, b), maximo: Math.max(a, b) };
}

/**
 * El seguimiento VIVO (D-R2 enmienda D-F). Usa el promedio histórico para cada TOPE; suma lo
 * gastado desde el último pago, incluso en el mes anterior. La serie por día sigue siendo mensual.
 * El día de hoy cuenta entre los días restantes: el rango responde cuánto se puede gastar HOY y
 * en cada día que falta de esta quincena.
 */
export function seguimientoDelMes({
  porMes, hoy, ingresos = [], apartadosCentavos = 0, pisoCaja = null, niveles = NIVELES_DE_AJUSTE,
  pctMixtoNec = PCT_MIXTO_NECESARIO_POR_DEFECTO,
  pctSincatNec = PCT_SINCAT_NECESARIO_POR_DEFECTO,
  ajusteDeLimites = {},
} = {}) {
  const mes = String(hoy ?? "").slice(0, 7);
  const dia = Number(String(hoy ?? "").slice(8, 10));
  const b = porMes?.[mes] ?? null;
  if (!b || !Number.isInteger(dia)) return null;

  const libreDeDia = (x = {}) => Math.round(
    (x.discrecional ?? 0)
      + (x.mixto ?? 0) * (100 - pctMixtoNec) / 100
      + (x["sin-categoria"] ?? 0) * (100 - pctSincatNec) / 100,
  );
  const dias = diasEnMes(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)));
  const porDia = {};
  for (let d = 1; d <= Math.min(dia, dias); d++) porDia[d] = libreDeDia(b.porDiaCubeta?.[d]);
  const gastadoMes = Object.values(porDia).reduce((a, n) => a + n, 0);
  const ventana = ventanaDePagos({ ingresos, hoy });
  const desde = Number(ventana.desde.slice(8, 10));
  const hasta = Number(ventana.hasta.slice(8, 10));
  let gastadoQuincena = 0;
  for (const [m, bm] of Object.entries(porMes)) {
    for (const [d, cubeta] of Object.entries(bm.porDiaCubeta ?? {})) {
      const fecha = `${m}-${String(d).padStart(2, "0")}`;
      if (fecha >= ventana.desde && fecha <= hoy) gastadoQuincena += libreDeDia(cubeta);
    }
  }
  const diasRestantes = diasEntre(hoy, ventana.hasta) + 1;
  const apartadoQuincena = Number.isInteger(apartadosCentavos) ? Math.ceil(apartadosCentavos / ventana.pagos_por_mes) : null;

  const v = ventanaCompleta({ porMes, hoy });
  let libres = null;
  if (v.ventana.length) {
    const gasto = promedioDeVentana({ porMes, ventana: v.ventana });
    libres = necesarioYLibre({ GASTO: gasto, pctMixtoNec, pctSincatNec }).libreActual;
  }
  const rangos = libres == null ? [] : niveles.map(({ nombre, pct, elegido = false }) => {
    const topeMensual = Math.round(libres * pct / 100) + (ajusteDeLimites[nombre]?.libre ?? 0);
    const topeQuincena = Math.round(topeMensual / ventana.pagos_por_mes);
    return {
      nombre, pct, elegido, topeMensual, topeQuincena,
      apartadoQuincena,
      ...rangoDiarioDeQuincena({ topeQuincena, gastadoQuincena, apartadoQuincena, diasRestantes, saldoCajaCentavos: pisoCaja?.saldo?.centavos ?? null }),
    };
  });
  return {
    mes, dia, dias, quincena: dia <= 15 ? 1 : 2, desde, hasta, diasRestantes, ventana,
    porDia, gastadoMes, gastadoQuincena, rangos,
    provisional: (b.n_provisional ?? 0) > 0,
    n_provisional: b.n_provisional ?? 0,
    n_filas: b.n ?? 0,
  };
}

/**
 * Cuánto de cada cubeta del presupuesto cuenta como LIBRE (y por tanto se recorta con el nivel).
 * Lo necesario y la deuda no se recortan; mecánica, únicos e ingreso quedan FUERA del panel.
 */
const PCT_LIBRE_DE_CUBETA = Object.freeze({
  discrecional: () => 100,
  mixto: (p) => 100 - p.pctMixtoNec,
  "sin-categoria": (p) => 100 - p.pctSincatNec,
  necesario: () => 0,
  deuda: () => 0,
});

/** Puntos de diferencia entre lo sin categoría del mes y de la ventana a partir de los cuales
 * las referencias dejan de ser comparables (el mismo umbral que `UMBRAL_CERCA_PCT`). */
export const UMBRAL_SINCAT_PUNTOS = 10;

/**
 * Reparte el entero `total` en proporción a `pesos` (BigInt ≥ 0) por MAYOR RESIDUO: Σ de lo
 * repartido = `total` POR CONSTRUCCIÓN. El empate se rompe por `claves` (determinista).
 */
function repartirPorMayorResiduo(total, pesos, claves) {
  const suma = pesos.reduce((a, w) => a + w, 0n);
  if (suma === 0n) {
    if (total !== 0) throw new Error("repartirPorMayorResiduo: tope sin parte libre que lo explique");
    return pesos.map(() => 0);
  }
  const T = BigInt(total);
  const base = pesos.map((w) => (T * w) / suma);
  let falta = Number(T - base.reduce((a, b) => a + b, 0n));
  const orden = pesos
    .map((w, i) => ({ i, residuo: (T * w) % suma }))
    .sort((a, b) => (a.residuo === b.residuo ? (claves[a.i] < claves[b.i] ? -1 : 1) : a.residuo > b.residuo ? -1 : 1));
  const out = base.map(Number);
  for (const { i } of orden) { if (falta <= 0) break; out[i]++; falta--; }
  return out;
}

/**
 * El límite que RIGE en `mes` (`YYYY-MM`) según una entrada de `limite_por_categoria`
 * (`declaracionesVigentes`): el vigente si ya regía en ese mes, si no el anterior de mayor mes que
 * no sea posterior, y `null` si en ese mes todavía no había límite o estaba retirado (`centavos:
 * null`, FC-Entry 057). Un entero es un límite sin fecha (rige en todo mes). Un límite rige DESDE su
 * mes: jamás juzga un mes de antes.
 */
export function limiteEnMes(entrada, mes) {
  if (Number.isInteger(entrada)) return entrada;
  if (!entrada || typeof entrada !== "object") return null;
  const rige = entrada.desde == null || entrada.desde <= mes ? entrada : (entrada.anteriores ?? []).filter((a) => a.desde <= mes).at(-1);
  return Number.isInteger(rige?.centavos) ? rige.centavos : null;
}

/** `{categoría: centavos}` de los límites que rigen en `mes` (ver `limiteEnMes`). */
export function limitesEnMes(limites, mes) {
  const out = {};
  for (const [id, entrada] of Object.entries(limites ?? {})) {
    const c = limiteEnMes(entrada, mes);
    if (c != null) out[id] = c;
  }
  return out;
}

/**
 * EL PRESUPUESTO POR CATEGORÍA. finco PROPONE una cifra por categoría y el hogar la acepta o pone
 * la suya. La PROPUESTA es la referencia del nivel, desglosada (D1 = a del 2026-10-08, que el GO
 * del capitán «Ustedes ponen cada límite» amplía): cada categoría con su promedio de la ventana,
 * la parte libre recortada al nivel. Las partes libres de las propuestas suman EXACTAMENTE el tope
 * de `capacidadDeAbono` (reparto por mayor residuo): el juez del nivel sigue siendo uno, dibujado
 * por partes.
 *
 * EL LÍMITE (`limites`: id de taxonomía → la entrada de `limite_por_categoria` o centavos, la
 * palabra vigente del hogar): lo que RIGE de una categoría es su límite si lo declaró y, si no, la
 * propuesta. Sólo una categoría con límite propio dice su palabra (`estado`: dentro · cerca ·
 * pasado, la misma `estadoDeQuincena` que el total); las demás no avisan. `ajuste_limites` =
 * Σ(límite − propuesta) es lo ÚNICO que el límite mueve del plan: lo que va a deuda cambia en
 * exactamente −`ajuste_limites`, al centavo. Cada diferencia se reparte entre lo necesario y lo
 * libre de su categoría en la proporción de su propuesta (FC-Entry 057): `ajuste_libre` mueve el
 * tope (`tope_ajustado = tope + ajuste_libre`, el que usan el tope libre, el rango diario y el de
 * la quincena) y `ajuste_necesario` lo necesario. Un límite sobre una categoría que ya no lo admite
 * (la taxonomía cambió) NO se aplica y se dice en `limites_sin_efecto`. Sin límites todo sale como
 * antes.
 *
 * El MES COMPARADO se juzga con los límites que regían EN ÉL (`limiteEnMes`): la palabra de una
 * fila es contra ese límite, `limite_del_mes` aparece sólo cuando no es el de hoy (`null`: en ese
 * mes no regía ninguno; con `limite: null`, el límite de ese mes ya se retiró), `limite_desde` sólo
 * con un límite hoy, y `tope_del_mes` es el tope con esos límites, el juez de lo libre de ese mes.
 *
 * «Sin categoría» es un renglón PROPIO, siempre presente, y JAMÁS se reparte entre las demás
 * (sería inventar a qué categoría pertenece cada peso) ni lleva límite. Su proporción del gasto se
 * declara en el mes Y en la ventana: si difieren más de `UMBRAL_SINCAT_PUNTOS`, las referencias se
 * midieron con otra proporción y hay que decirlo (`difieren`).
 *
 * El MES COMPARADO es el mes en curso si tiene filas (provisionales incluidas, y se dice), si no el
 * último mes cerrado, rotulado como tal y marcado si viene a medio ingerir.
 *
 * Negativas NOMBRADAS, jamás un panel de ceros: `gasto-no-medido` · `sin-nivel` · `sin-meses-completos`.
 * `direccion` es una palabra de lectura (`encima`/`dentro`) contra la propuesta; el juicio con
 * semáforo vive en el total libre y en las categorías con límite propio.
 */
export function presupuestoPorCategoria({
  porMes, tax, hoy, nivelPct, meses = MESES_MEDICION_POR_DEFECTO,
  pctMixtoNec = PCT_MIXTO_NECESARIO_POR_DEFECTO, pctSincatNec = PCT_SINCAT_NECESARIO_POR_DEFECTO,
  limites = {},
} = {}) {
  if (!porMes || !Array.isArray(tax?.categorias)) return { ok: false, motivo: "gasto-no-medido" };
  if (!Number.isFinite(nivelPct) || nivelPct < 0 || nivelPct > 100) return { ok: false, motivo: "sin-nivel" };
  const v = ventanaCompleta({ porMes, hoy, meses });
  if (!v.ventana.length) return { ok: false, motivo: "sin-meses-completos" };

  // El TOPE sale del MISMO juez que el plan (`capacidadDeAbono`), no de una suma propia.
  const GASTO = promedioDeVentana({ porMes, ventana: v.ventana });
  const { libreActual } = necesarioYLibre({ GASTO, pctMixtoNec, pctSincatNec });
  const [{ tope }] = capacidadDeAbono({
    ingresoTotal: 0, ingresoCompleto: false, necesarioTotal: 0, libreActual,
    niveles: [{ nombre: "nivel", pct: nivelPct }],
  });

  const mesHoy = String(hoy ?? "").slice(0, 7);
  const enCurso = (porMes[mesHoy]?.n ?? 0) > 0;
  const mes = enCurso ? mesHoy : v.ultimoMes;
  const bm = porMes[mes];
  const comparado = {
    mes, tipo: enCurso ? "en-curso" : "ultimo-cerrado",
    provisional: (bm.n_provisional ?? 0) > 0, n_provisional: bm.n_provisional ?? 0, n_filas: bm.n ?? 0,
    a_medio_ingerir: !enCurso && v.flojos.includes(mes),
  };

  const sinCat = tax.sin_categoria ?? "sin-categoria";
  const ids = new Set([sinCat]);
  for (const m of [...v.ventana, mes]) for (const id of Object.keys(porMes[m]?.porCategoria ?? {})) ids.add(id);
  // Los límites: un entero ≥ 0 sobre una categoría que HOY los admite, el de hoy y el que regía en el
  // mes comparado (`null`: ninguno, o retirado, y rige la propuesta). Una categoría con límite entra
  // al desglose aunque no tenga historial (su propuesta es 0).
  const limiteDe = new Map();
  const limites_sin_efecto = [];
  const centavos = (c) => (Number.isInteger(c) && c >= 0 ? c : null);
  for (const [id, x] of Object.entries(limites ?? {})) {
    const hoyL = centavos(limiteEnMes(x, mesHoy)), delMes = centavos(limiteEnMes(x, mes));
    if (hoyL == null && delMes == null) continue;
    if (errorDeLimiteEnCategoria(tax, id)) { limites_sin_efecto.push(id); continue; }
    limiteDe.set(id, { hoy: hoyL, desde: Number.isInteger(x) ? null : x.desde ?? null, delMes });
    ids.add(id);
  }
  const W = v.ventana.length;
  const params = { pctMixtoNec, pctSincatNec };
  const base = [...ids]
    .map((categoria) => ({ categoria, cubeta: claseDeCategoria(tax, categoria) }))
    .filter((r) => PCT_LIBRE_DE_CUBETA[r.cubeta])
    .sort((a, b) => (a.categoria < b.categoria ? -1 : 1))
    .map((r) => {
      const S = v.ventana.reduce((a, m) => a + (porMes[m].porCategoria?.[r.categoria] ?? 0), 0);
      const pctLibre = PCT_LIBRE_DE_CUBETA[r.cubeta](params);
      return { ...r, S, pctLibre, peso: BigInt(S) * BigInt(Math.round(pctLibre * 100)) };
    });
  const libres = repartirPorMayorResiduo(tope, base.map((r) => r.peso), base.map((r) => r.categoria));
  const filas = base.map((r, i) => {
    const parte_necesaria = Math.round((r.S * (100 - r.pctLibre)) / (100 * W));
    const referencia = parte_necesaria + libres[i];
    const gastado = bm.porCategoria?.[r.categoria] ?? 0;
    const l = limiteDe.get(r.categoria);
    const limite = l?.hoy ?? null;
    const delMes = l?.delMes ?? null;
    const palabra = delMes == null ? { estado: null, pct: null } : estadoDeQuincena(gastado, delMes);
    return {
      categoria: r.categoria, cubeta: r.cubeta,
      promedio: Math.round(r.S / W), pct_libre: r.pctLibre,
      parte_necesaria, referencia_libre: libres[i], referencia, gastado,
      direccion: gastado > referencia ? "encima" : "dentro",
      propuesta: referencia, limite, rige: limite ?? referencia,
      fuente: limite == null ? "propuesta" : "limite",
      estado: palabra.estado, pct_del_limite: palabra.pct,
      ...(limite != null ? { limite_desde: l.desde } : {}),
      ...(l && delMes !== limite ? { limite_del_mes: delMes } : {}),
    };
  });
  // Un límite REEMPLAZA la propuesta y se reparte entre lo necesario y lo libre en la proporción de
  // ella (sin propuesta, la de su cubeta), así que la diferencia también: su parte libre mueve el
  // tope y su parte necesaria lo necesario. Un límite ≥ 0 nunca deja negativa ninguna de las dos.
  const ajustes = (limiteDeFila) => filas.reduce((a, f) => {
    const L = limiteDeFila(f);
    if (L == null) return a;
    const libre = (f.propuesta > 0 ? Math.round(L * f.referencia_libre / f.propuesta) : Math.round(L * f.pct_libre / 100)) - f.referencia_libre;
    return { libre: a.libre + libre, necesario: a.necesario + (L - f.propuesta - libre) };
  }, { libre: 0, necesario: 0 });
  const deHoy = ajustes((f) => f.limite);
  const delMesComparado = ajustes((f) => ("limite_del_mes" in f ? f.limite_del_mes : f.limite));

  const recurrente = (b) => b.necesario + b.discrecional + b.mixto + b.deuda + b["sin-categoria"];
  const pct = (a, d) => (d > 0 ? Number(((a / d) * 100).toFixed(1)) : null);
  const pctMes = pct(bm["sin-categoria"], recurrente(bm));
  const pctVentana = pct(GASTO["sin-categoria"], recurrente(GASTO));
  const porReferencia = (a, b) => b.referencia - a.referencia || (a.categoria < b.categoria ? -1 : 1);
  return {
    ok: true, nivel: nivelPct, tope, comparado,
    ajuste_limites: deHoy.libre + deHoy.necesario, ajuste_libre: deHoy.libre, ajuste_necesario: deHoy.necesario,
    tope_ajustado: tope + deHoy.libre, tope_del_mes: tope + delMesComparado.libre, limites_sin_efecto,
    ventana: { meses: v.ventana, a_medio_ingerir: v.flojos },
    pctMixtoNec, pctSincatNec,
    libres: filas.filter((f) => f.cubeta === "discrecional" || f.cubeta === "mixto").sort(porReferencia),
    sin_categoria: {
      ...filas.find((f) => f.categoria === sinCat),
      proporcion: {
        mes: pctMes, ventana: pctVentana,
        difieren: pctMes != null && pctVentana != null && Math.abs(pctMes - pctVentana) > UMBRAL_SINCAT_PUNTOS,
      },
    },
    no_recorta: filas.filter((f) => f.cubeta === "necesario" || f.cubeta === "deuda").sort(porReferencia),
    suma_libre: libres.reduce((a, n) => a + n, 0),
  };
}

/**
 * Σ(límite − propuesta) por NIVEL, repartida (`{nombre: {libre, necesario}}`), de
 * `presupuestoPorCategoria`: la propuesta cambia con el nivel, y por tanto lo que el límite mueve.
 * `{}` sin límites vigentes, sin taxonomía, o cuando el desglose no se puede armar (sin límite no hay
 * ajuste que inventar) y un nivel sin ajuste no lleva llave: el plan sin límites sale como siempre.
 */
export function ajusteDeLimitesPorNivel({ porMes, tax, hoy, niveles = NIVELES_DE_AJUSTE, meses = MESES_MEDICION_POR_DEFECTO, pctMixtoNec, pctSincatNec, limites } = {}) {
  if (!porMes || !tax || !limites || !Object.keys(limites).length) return {};
  const out = {};
  for (const n of niveles) {
    const pc = presupuestoPorCategoria({ porMes, tax, hoy, meses, nivelPct: n.pct, pctMixtoNec, pctSincatNec, limites });
    if (pc.ok && (pc.ajuste_libre !== 0 || pc.ajuste_necesario !== 0)) out[n.nombre] = { libre: pc.ajuste_libre, necesario: pc.ajuste_necesario };
  }
  return out;
}

/**
 * EL ARMADO ENTERO, para el CLI: composición + ingreso + capacidad + diario, de una vez. Recibe
 * lo ya LEÍDO (filas compuestas, taxonomía, entidades del modelo y verificaciones) y devuelve el
 * modelo del presupuesto. Es lo único impuro que NO es: todo lo de abajo es composición de las
 * funciones puras de arriba.
 *
 * `bajas` ({categoría: centavos}, D3 = b de `SPEC-app-local§suscripciones`): la reducción por
 * categoría de las cancelaciones CONFIRMADAS, restada del historial de la ventana con
 * `historialConBajas` ANTES de promediar — el factor lo pone la cubeta de cada categoría, ni un
 * centavo más. Quien llama la alimenta SÓLO con lo `cancelar-confirmada`; sin bajas el `porMes`
 * es el MISMO objeto y el modelo, idéntico. El `porMes` devuelto es el YA ajustado (el que el
 * plan usó), junto con la lista `bajas` aplicada.
 */
export function construirPresupuesto({
  filas = [], tax, hoy,
  ingresos = [], prestaciones = [], participantes = [],
  horizonte = null, cuentas = [], verificaciones = [],
  prestamos = [], tarjetas = [], gastosFijos = [], eventos = [], bodaPagos = [], verificadoEn = new Map(),
  meses = MESES_MEDICION_POR_DEFECTO,
  niveles = NIVELES_DE_AJUSTE,
  pctMixtoNec = PCT_MIXTO_NECESARIO_POR_DEFECTO, pctSincatNec = PCT_SINCAT_NECESARIO_POR_DEFECTO,
  bajas = {}, limites = {},
} = {}) {
  const { porMes: porMesCrudo, meses: mesesConDatos } = composicionPorMes({ filas, tax });
  const hb = historialConBajas({ porMes: porMesCrudo, tax, hoy, bajas });
  const porMes = hb.porMes;
  const { ventana, ultimoMes, flojos } = ventanaCompleta({ porMes, hoy, meses });
  const GASTO = promedioDeVentana({ porMes, ventana });
  const gastoRecurrente = GASTO.necesario + GASTO.discrecional + GASTO.mixto + GASTO.deuda + GASTO["sin-categoria"];
  const reduccion = reduccionDeVida({ ingresos, prestaciones, hoy });
  const { necesarioTotal, libreActual } = necesarioYLibre({ GASTO, pctMixtoNec, pctSincatNec, reduccionVida: reduccion.centavos });
  const ingreso = ingresoDelRegistro({ ingresos, participantes });
  const orden = ordenPayoff(tarjetas, prestamos, "avalancha");
  const hayDeuda = !orden.ok || orden.filas.length > 0 || orden.sin_dato.length > 0;
  const apartados = apartadosDelPlan({ horizonte, gastosFijos, hoy, hayDeuda });
  const pisoCaja = pisoDeCaja({ cuentas, verificaciones, metas: horizonte?.metas === null ? null : horizonte?.metas ?? [], hoy });
  const programado = programadoDePrestamos({ prestamos, gastosFijos, eventos, bodaPagos, verificadoEn, periodo: String(hoy ?? "").slice(0, 7), hoy });
  // `limites` (`limite_por_categoria`, o {categoría: centavos}): Σ(límite − propuesta) por nivel,
  // repartida, mueve el tope y lo necesario y, con ellos, lo que va a deuda. Vacío = el de siempre.
  const ajusteDeLimites = ajusteDeLimitesPorNivel({ porMes, tax, hoy, niveles, meses, pctMixtoNec, pctSincatNec, limites });
  const capacidad = capacidadDeAbono({
    ingresoTotal: ingreso.total, ingresoCompleto: ingreso.completo,
    necesarioTotal, libreActual, programadoNoDescontado: programado.programadoNoDescontado, apartadosCentavos: apartados.total.centavos, niveles, ajusteDeLimites,
  });
  const dias = diasEnMes(Number(String(hoy ?? "").slice(0, 4)), Number(String(hoy ?? "").slice(5, 7)));
  const diario = capacidad.map((c) => ({ ...c, ...topeYDiario({ tope: c.tope, dias, apartadosCentavos: apartados.total.centavos }) }));
  const seguimiento = seguimientoDelMes({ porMes, hoy, ingresos, apartadosCentavos: apartados.total.centavos, niveles, pctMixtoNec, pctSincatNec, pisoCaja, ajusteDeLimites });
  return {
    hoy,
    porMes, mesesConDatos, ventana, ultimoMes, flojos,
    GASTO, gastoRecurrente, reduccion, necesarioTotal, libreActual,
    ingreso, programado, capacidad, diario, dias, apartados, pisoCaja,
    pctMixtoNec, pctSincatNec, seguimiento,
    bajas: hb.bajas, ajusteDeLimites,
  };
}
