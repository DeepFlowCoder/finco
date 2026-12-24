// compromisos — cuánto de cada mes ya está comprometido antes de gastar un peso, y en qué
// mes se libera. UNA sola vista sobre las tres fuentes: promociones a meses, préstamos y
// gastos fijos con horizonte.
//
// POR QUÉ ES UNO Y NO TRES PANELES: la pregunta que el titular tiene es "¿cuántos meses aguanto?".
// Tres números sueltos en tres pantallas no la contestan; el escalonado sí — de acá a tal mes
// pagás esto, y desde tal otro, esto menos.
//
// LEAK RULE: diagnósticos por CATEGORÍA y etiqueta, jamás un monto. Los montos viajan en la
// estructura de retorno; el CLI los imprime sólo con `--montos`.
//
// ─────────────────────────────────────────────────────────────────────────────
// DE DÓNDE SALE EL HORIZONTE DE CADA FUENTE, Y CUÁL ES SU PUNTO DÉBIL
//
//   MSI        `n de m` impreso en el estado           → EXACTO. Es un hecho del documento.
//   Préstamo   `plazo restante` + su fecha de          → DERIVADO. Depende de que el plazo
//              verificación (`verificacion.contadorHoy`)  esté verificado: sin fecha ancla no
//                                                          hay horizonte, y se dice.
//   Gasto fijo `evento.deadline` con la MISMA etiqueta → DECLARADO por el titular. Sin evento no
//                                                        hay horizonte: NO se asume "para
//                                                        siempre" ni "se acaba pronto".
//
// La regla que atraviesa las tres: **un compromiso sin horizonte no se descarta ni se
// inventa** — entra al piso mensual y se declara aparte. Descartarlo bajaría el compromiso
// (el titular creería que le sobra mes); inventarle un fin lo bajaría más adelante. Las dos
// fallan del lado peligroso, así que el número honesto es "esto es un PISO".

import { mesSiguiente } from "./cobertura.mjs";
import { contadorHoy, FUENTES_QUE_VERIFICAN } from "./verificacion.mjs";
import { normalizarEtiqueta } from "./identidad-entidad.mjs";
import { primaMensualizada } from "./seguros.mjs";
import { apartadosAnuales } from "./apartados-anuales.mjs";

/** `YYYY-MM` + n meses. */
export function sumarMeses(periodo, n) {
  let p = String(periodo).slice(0, 7);
  for (let i = 0; i < n; i++) p = mesSiguiente(p);
  return p;
}

/** Meses de `a` a `b`, ambos `YYYY-MM`. Negativo si `b` es anterior. */
export function mesesEntrePeriodos(a, b) {
  const [aa, am] = String(a).slice(0, 7).split("-").map(Number);
  const [ba, bm] = String(b).slice(0, 7).split("-").map(Number);
  return (ba - aa) * 12 + (bm - am);
}

/**
 * Pago mensual de un préstamo por amortización francesa (cuota fija).
 *
 * ESTO ES UN MODELO, NO UN DATO. El modelo del hogar guarda saldo, tasa y plazo restante,
 * pero NO la mensualidad, así que la única forma de ponerla en el calendario es calcularla.
 * Se declara como derivada en la salida por esa razón: si el recibo real difiere, lo que
 * está mal es alguno de los tres insumos, y hay que decirlo en vez de que el número
 * discrepe en silencio con el papel.
 *
 * Con tasa 0 —un préstamo SIN INTERESES, declarado así— la cuota es saldo/meses y se rotula
 * `sin-interes`. Sin tasa (o no numérica) cae al MISMO reparto, que es lo único defendible sin
 * ella, pero se rotula `lineal-sin-tasa`: «no cobra interés» y «no sabemos qué cobra» son hechos
 * distintos y el rótulo no los funde.
 */
export function pagoMensualPrestamo({ saldo_centavos, tasa_anual_pct, meses }) {
  if (!Number.isInteger(saldo_centavos) || saldo_centavos <= 0) return { ok: false, motivo: "saldo-invalido" };
  if (!Number.isInteger(meses) || meses <= 0) return { ok: false, motivo: "plazo-invalido" };
  const texto = String(tasa_anual_pct ?? "").replace(",", ".").replace(/[%\s]/g, "");
  const tasa = texto === "" ? NaN : Number(texto);
  if (tasa === 0) return { ok: true, centavos: Math.round(saldo_centavos / meses), modelo: "sin-interes" };
  if (!Number.isFinite(tasa) || tasa < 0) {
    return { ok: true, centavos: Math.round(saldo_centavos / meses), modelo: "lineal-sin-tasa" };
  }
  const i = tasa / 100 / 12;
  const cuota = (saldo_centavos * i) / (1 - Math.pow(1 + i, -meses));
  return { ok: true, centavos: Math.round(cuota), modelo: "frances", tasa_mensual: i };
}

/**
 * Cuánto puede diferir la mensualidad DERIVADA de la del contrato sin que se diga «distinta»: un
 * peso. JUICIO declarado (PR 5 de SPEC-finanzas§documentos): la derivada redondea la cuota al
 * centavo y un contrato puede imprimirla redondeada al peso; más que eso ya no es redondeo, es
 * otro insumo (saldo, tasa, plazo) o algo que el contrato cobra y el modelo no (IVA, seguro).
 */
export const TOLERANCIA_CRUCE_CONTRATO_CENTAVOS = 100;

/**
 * EL CRUCE de la mensualidad derivada contra la del CONTRATO (SPEC-finanzas§documentos-6; GO
 * 2026-10-08 «pago-contractual-donde» = (a)). DICE, nunca reemplaza: la derivada sigue siendo la
 * que entra a compromisos, ventanas y simulación. Vocabulario CERRADO de `estado`:
 *   · `sin-contrato`  — el modelo no guarda la mensualidad del contrato (no hay nada que cruzar);
 *   · `sin-derivada`  — no hay mensualidad derivada contra la cual cruzar;
 *   · `coincide`      — difieren a lo más `TOLERANCIA_CRUCE_CONTRATO_CENTAVOS`;
 *   · `distinta`      — difieren más: se dice «distinta del contrato», con la diferencia firmada
 *                       (derivada − contrato).
 */
export function cruceConContrato(derivadaCentavos, contratoCentavos) {
  if (!Number.isInteger(contratoCentavos) || contratoCentavos <= 0) return { estado: "sin-contrato", diferencia_centavos: null };
  if (!Number.isInteger(derivadaCentavos)) return { estado: "sin-derivada", diferencia_centavos: null };
  const d = derivadaCentavos - contratoCentavos;
  return { estado: Math.abs(d) <= TOLERANCIA_CRUCE_CONTRATO_CENTAVOS ? "coincide" : "distinta", diferencia_centavos: d };
}

export const DEADLINE_INDEFINIDO = "indefinido";

/**
 * Las tres fuentes → una lista de compromisos comparables.
 *
 * @param {object} [p]
 * @param {Array} [p.msi]        promociones ya leídas (`lib/msi.leerPromos`)
 * @param {Array} [p.prestamos]  filas de `prestamo` (etiqueta, monto_centavos, plazo, tasa)
 * @param {Array} [p.gastosFijos] filas de `gasto_fijo` (etiqueta, monto_centavos)
 * @param {Array} [p.seguros]     filas de `seguro` (prima por ocurrencia + periodicidad + vigencia)
 * @param {Array} [p.eventos]    filas de `evento` (etiqueta, deadline) — el horizonte del gasto fijo
 * @param {Map}   [p.verificadoEn]  `prestamo|<etiqueta>|plazo` → fecha ISO de verificación
 * @param {string} [p.periodo]   `YYYY-MM` del que se parte (el corte del último estado)
 * @param {string} [p.hoy]       ISO `YYYY-MM-DD`
 * @param {Array} [p.bodaPagos]  wedding payments
 */
export function normalizarCompromisos({
  msi = [], prestamos = [], gastosFijos = [], eventos = [], seguros = [], bodaPagos = [], verificadoEn = new Map(), periodo, hoy,
} = {}) {
  const compromisos = [];
  const sinHorizonte = [];
  // PERMANENTE ≠ DESCONOCIDO, y confundirlos arruina la respuesta en las dos direcciones.
  // La renta no tiene fecha de fin y eso NO es un dato faltante: es el dato. Meterla en
  // `sinHorizonte` haría que el calendario se declare incompleto para siempre, y un aviso
  // que nunca se puede apagar deja de leerse. Al revés, tratar un horizonte desconocido
  // como permanente escondería que falta averiguarlo.
  const permanentes = [];

  // 1. MSI — el horizonte es un hecho impreso, no una inferencia.
  const vivas = msi.filter((p) => p.restantes > 0);
  if (vivas.length) {
    compromisos.push({
      origen: "msi",
      etiqueta: `${vivas.length} promoción(es)`,
      mensual_centavos: vivas.reduce((a, p) => a + p.mensualidad_centavos, 0),
      restantes: Math.max(...vivas.map((p) => p.restantes)),
      horizonte: "exacto",
      // cada promo puede apagarse en un mes distinto: se expanden para el escalonado
      partes: vivas.map((p) => ({ mensual_centavos: p.mensualidad_centavos, restantes: p.restantes })),
    });
  }

  // 2. Préstamos — horizonte derivado del contador y su fecha ancla.
  for (const pr of prestamos) {
    // El registro puede venir como string (sólo la fecha) o como {fecha, fuente}. La FUENTE
    // importa: `declarado` = lo dijo el titular de memoria. Ancla igual —hay una fecha— pero el
    // horizonte que sale de ahí NO puede presentarse con la misma cara que uno sacado del
    // contrato. Es la distinción que sostiene todo el módulo de verificación; un calendario
    // que la borre convierte un recuerdo en un hecho con sólo dibujarlo.
    const reg = verificadoEn.get(`prestamo|${pr.etiqueta}|plazo`) ?? null;
    const ancla = typeof reg === "string" ? reg : reg?.fecha ?? null;
    const fuente = typeof reg === "string" ? null : reg?.fuente ?? null;
    const firme = fuente == null ? true : FUENTES_QUE_VERIFICAN.has(fuente);
    const c = contadorHoy(Number(pr.plazo), ancla, hoy);
    const pago = pagoMensualPrestamo({
      saldo_centavos: pr.monto_centavos, tasa_anual_pct: pr.tasa,
      meses: c.ok ? c.restantes : Number(pr.plazo),
    });
    if (!pago.ok) { sinHorizonte.push({ origen: "prestamo", etiqueta: pr.etiqueta, motivo: pago.motivo }); continue; }
    if (!c.ok) {
      sinHorizonte.push({ origen: "prestamo", etiqueta: pr.etiqueta, motivo: c.motivo, mensual_centavos: pago.centavos, modelo: pago.modelo });
      continue;
    }
    compromisos.push({
      origen: "prestamo", etiqueta: pr.etiqueta, mensual_centavos: pago.centavos,
      restantes: c.restantes,
      horizonte: firme ? "derivado" : "derivado-de-declarado",
      fuente, modelo: pago.modelo,
      partes: [{ mensual_centavos: pago.centavos, restantes: c.restantes }],
    });
  }

  // 3. Gastos fijos — el horizonte lo declara un `evento` con LA MISMA etiqueta.
  // La etiqueta es la clave en las dos tablas (índice único en ambas), así que el cruce es
  // por nombre y no por un id que nadie escribe. Si no hay evento, no hay horizonte.
  //
  // IDENTIDAD (recibo 2026-09-21): el cruce compara por la clave NORMALIZADA, no por el string
  // crudo — un gasto fijo "terreno" y un evento "Terreno" SON la misma cosa. Y si DOS eventos
  // normalizan a la MISMA etiqueta (el duplicado que esto existe para no volver a crear), el
  // cruce NO elige uno: lo declara `evento-duplicado`, porque elegir un deadline de dos en
  // silencio es adivinar con la caja del mes como premio.
  const porEtiqueta = new Map();
  const eventosAmbiguos = new Set();
  for (const e of eventos) {
    if (!e.deadline) continue;
    const clave = normalizarEtiqueta(e.etiqueta);
    if (porEtiqueta.has(clave)) eventosAmbiguos.add(clave);
    else porEtiqueta.set(clave, e.deadline);
  }
  for (const g of gastosFijos) {
    if (g.periodicidad === "anual") {
      const a = apartadosAnuales({ gastosFijos: [g], hoy })[0];
      const base = { origen: "gasto_fijo", etiqueta: g.etiqueta, clase_flujo: g.clase_flujo ?? null, cuenta_destino: g.cuenta_destino ?? null };
      if (a.aportacion.centavos == null) sinHorizonte.push({ ...base, motivo: a.aportacion.motivo });
      else permanentes.push({ ...base, mensual_centavos: a.aportacion.centavos, horizonte: "anual", apartado: true, proximo_mes: a.plazo });
      continue;
    }
    // SPEC-FINANZAS§2 (2026-09-06) — QUÉ LE PASA AL DINERO viaja con el compromiso, a las tres
    // listas. Las dos clases comprometen la caja del mes por igual (las dos SALEN de la cuenta
    // corriente), así que la aritmética de acá no cambia ni una línea: lo que cambia es que un
    // consumidor puede distinguir el dinero que se CONSUME del que sólo cambia de bolsillo.
    // Sin esto, una aportación a un plan personal de retiro se imprime igual que la renta y su
    // ahorro se evapora del patrimonio en silencio. `clase_flujo` puede venir NULL: es el
    // estado real de las filas pre-0020, y `efectoDeGastoFijo` es quien lo dice por nombre.
    const clase = { clase_flujo: g.clase_flujo ?? null, cuenta_destino: g.cuenta_destino ?? null };
    if (!Number.isInteger(g.monto_centavos) || g.monto_centavos <= 0) {
      sinHorizonte.push({ origen: "gasto_fijo", etiqueta: g.etiqueta, motivo: "monto-invalido", ...clase });
      continue;
    }
    const clave = normalizarEtiqueta(g.etiqueta);
    if (eventosAmbiguos.has(clave)) {
      sinHorizonte.push({ origen: "gasto_fijo", etiqueta: g.etiqueta, motivo: "evento-duplicado", mensual_centavos: g.monto_centavos, ...clase });
      continue;
    }
    const dl = porEtiqueta.get(clave);
    if (!dl) {
      sinHorizonte.push({ origen: "gasto_fijo", etiqueta: g.etiqueta, motivo: "sin-evento-con-deadline", mensual_centavos: g.monto_centavos, ...clase });
      continue;
    }
    if (String(dl).trim().toLowerCase() === DEADLINE_INDEFINIDO) {
      permanentes.push({ origen: "gasto_fijo", etiqueta: g.etiqueta, mensual_centavos: g.monto_centavos, horizonte: "indefinido", ...clase });
      continue;
    }
    const restantes = mesesEntrePeriodos(periodo, dl);
    if (restantes <= 0) {
      sinHorizonte.push({ origen: "gasto_fijo", etiqueta: g.etiqueta, motivo: "deadline-ya-pasado", mensual_centavos: g.monto_centavos, ...clase });
      continue;
    }
    compromisos.push({
      origen: "gasto_fijo", etiqueta: g.etiqueta, mensual_centavos: g.monto_centavos,
      restantes, horizonte: "declarado", hasta: String(dl).slice(0, 7),
      partes: [{ mensual_centavos: g.monto_centavos, restantes }],
      ...clase,
    });
  }

  // 4. Seguros — la prima almacenada es POR OCURRENCIA; sólo el juez puro la mensualiza.
  // La vigencia es un hecho de la póliza, no un `evento` paralelo. Una ausencia declarada
  // (`no-contratado`/`cancelado`) no compromete caja y por eso no entra a ninguna lista.
  for (const s of seguros) {
    if (s.estado !== "contratado") continue;
    const prima = primaMensualizada(s);
    if (!prima.ok) {
      sinHorizonte.push({ origen: "seguro", etiqueta: s.etiqueta, motivo: prima.motivo });
      continue;
    }
    const restantes = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(String(s.vigencia_hasta ?? ""))
      ? mesesEntrePeriodos(periodo, s.vigencia_hasta)
      : null;
    if (!Number.isInteger(restantes)) {
      sinHorizonte.push({ origen: "seguro", etiqueta: s.etiqueta, motivo: "sin-vigencia", mensual_centavos: prima.centavos });
      continue;
    }
    if (restantes <= 0) continue; // la póliza ya no compromete meses futuros
    const reg = verificadoEn.get(`seguro|${s.etiqueta}|prima`) ?? null;
    const fuente = typeof reg === "string" ? null : reg?.fuente ?? null;
    compromisos.push({
      origen: "seguro", etiqueta: s.etiqueta, mensual_centavos: prima.centavos,
      restantes, hasta: String(s.vigencia_hasta).slice(0, 7), fuente,
      horizonte: fuente == null || FUENTES_QUE_VERIFICAN.has(fuente) ? "exacto" : "derivado-de-declarado",
      partes: [{ mensual_centavos: prima.centavos, restantes }],
    });
  }

  // 5. Boda — pagos ÚNICOS con fecha (foto de `boda_pago`). NO son mensualidades:
  // meterlos como "mensual" inflaría todos los meses previos. Se agregan por MES y el
  // escalonado los suma SÓLO en el mes en que caen (un pico, no una renta).
  //
  // ARRASTRE DE VENCIDOS: un pago con fecha en el mes ancla o antes sigue DEBIDO — se
  // arrastra al PRIMER mes del escalonado, marcado `atrasados`. Descartarlo haría
  // parecer que sobra mes, que es el error caro. `sinParsear` viaja para que el default
  // de fecha no se disfrace de dato (POBLADO ≠ REAL).
  const unicos = [];
  if (bodaPagos.length) {
    const porMes = new Map();
    for (const b of bodaPagos) {
      if (!Number.isInteger(b.restante_centavos) || b.restante_centavos <= 0) continue; // pagado: ya no compromete
      let mes = String(b.fecha_estimada).slice(0, 7);
      let atrasado = false;
      if (mesesEntrePeriodos(periodo, mes) <= 0) { mes = sumarMeses(periodo, 1); atrasado = true; }
      const e = porMes.get(mes) ?? { origen: "boda", periodo: mes, centavos: 0, n: 0, atrasados: 0, sinParsear: 0 };
      e.centavos += b.restante_centavos;
      e.n++;
      if (atrasado) e.atrasados++;
      if (b.regla_fecha === "sin-parsear") e.sinParsear++;
      porMes.set(mes, e);
    }
    unicos.push(...[...porMes.values()].sort((a, b) => (a.periodo < b.periodo ? -1 : 1)));
  }

  return { compromisos, sinHorizonte, permanentes, unicos, periodo, hoy };
}

/**
 * Lo que SALE de la cuenta de diario todos los meses y sin embargo NO se gasta: los gastos
 * fijos declarados `transferencia-interna`, que acumulan en una `cuenta` del modelo (un plan
 * personal de retiro, un ahorro programado).
 *
 * Existe para que ninguna salida tenga que re-derivarlo recorriendo las TRES listas por su
 * cuenta —y para que el olvido de una de ellas no esconda justo el dinero que no se consume.
 * Es una LECTURA, no una resta: el compromiso sigue arriba, en su tabla, porque la caja del
 * mes lo siente igual. Lo que agrega es el destino: ese dinero sigue siendo patrimonio suyo.
 *
 * LEAK-SAFE: etiquetas, clases y cuentas. Los montos viajan en las filas que ya venían.
 */
export function acumulanEnCuenta(r = {}) {
  return [...(r.compromisos || []), ...(r.permanentes || []), ...(r.sinHorizonte || [])]
    .filter((c) => c.origen === "gasto_fijo" && c.clase_flujo === "transferencia-interna");
}

/**
 * Total comprometido de UN mes concreto: mensualidades vivas + piso + únicos de ese mes.
 * Es la misma cuenta que hace `escalones` para su serie — exportada para que otros
 * consumidores (escenarios de préstamo) no la re-implementen y diverjan en silencio.
 * Un mes anterior o igual al ancla devuelve null: el escalonado empieza en ancla+1.
 */
export function totalDelMes({ compromisos = [], sinHorizonte = [], permanentes = [], unicos = [], periodo }, mes) {
  const k = mesesEntrePeriodos(periodo, mes);
  if (k <= 0) return null;
  const partes = compromisos.flatMap((c) =>
    (c.partes || [{ mensual_centavos: c.mensual_centavos, restantes: c.restantes }]));
  const suma = (xs) => xs.filter((s) => Number.isInteger(s.mensual_centavos))
    .reduce((a, s) => a + s.mensual_centavos, 0);
  const piso = suma(permanentes) + suma(sinHorizonte);
  const vivas = partes.filter((p) => p.restantes >= k).reduce((a, p) => a + p.mensual_centavos, 0);
  const u = unicos.find((x) => x.periodo === String(mes).slice(0, 7));
  return { centavos: vivas + piso + (u ? u.centavos : 0), unico: u ?? null };
}

// Implements: SPEC-DP§P8 — el mismo total, DESGLOSADO por etiqueta (el pivot muestra la
// aritmética, no solo el total). Fuente ÚNICA y DERIVADA: las etiquetas salen del modelo
// normalizado (mensuales vivas + permanentes + sin-horizonte + boda del mes), jamás hardcodeadas
// (regla §P4 — un permanente nuevo aparece solo). INVARIANTE afirmado por test: Σ del desglose ==
// totalDelMes(...).centavos, mes a mes. Un mes ≤ ancla devuelve null igual que totalDelMes.
export function desgloseDelMes({ compromisos = [], sinHorizonte = [], permanentes = [], unicos = [], periodo }, mes) {
  const k = mesesEntrePeriodos(periodo, mes);
  if (k <= 0) return null;
  const filas = [];
  for (const c of compromisos) {
    const partes = c.partes || [{ mensual_centavos: c.mensual_centavos, restantes: c.restantes }];
    const vivo = partes.filter((p) => p.restantes >= k && Number.isInteger(p.mensual_centavos))
      .reduce((a, p) => a + p.mensual_centavos, 0);
    if (vivo > 0) filas.push({ etiqueta: c.etiqueta, centavos: vivo, origen: c.origen });
  }
  for (const p of permanentes) if (Number.isInteger(p.mensual_centavos) && p.mensual_centavos > 0) {
    filas.push({ etiqueta: p.etiqueta, centavos: p.mensual_centavos, origen: p.origen || "permanente" });
  }
  for (const s of sinHorizonte) if (Number.isInteger(s.mensual_centavos) && s.mensual_centavos > 0) {
    filas.push({ etiqueta: s.etiqueta, centavos: s.mensual_centavos, origen: s.origen || "sin-horizonte" });
  }
  const u = unicos.find((x) => x.periodo === String(mes).slice(0, 7));
  if (u && u.centavos > 0) filas.push({ etiqueta: `boda (${u.n} pago(s))`, centavos: u.centavos, origen: "boda" });
  return filas;
}

// Implements: SPEC-DP§P4 — el aviso anti-doble-conteo de `vida` que hoy pone el asesor a mano.
// El modelo YA cuenta la renta y sus pares como PISO permanente del comprometido; si el dueño
// las vuelve a meter en `--vida`, las paga dos veces en la proyección. No es guard duro (el
// doble conteo no es computable desde un número declarado): es guard de LECTURA. Fuente ÚNICA:
// las etiquetas salen de lo que `normalizarCompromisos` marcó `permanentes` (indefinido) —
// jamás hardcodeadas, así un permanente nuevo aparece solo. Leak-safe: sólo etiquetas.
export function etiquetasComprometidasEnVida({ permanentes = [] } = {}) {
  return permanentes
    .filter((p) => p && typeof p.etiqueta === "string" && p.etiqueta.trim() !== "")
    .map((p) => p.etiqueta);
}

/**
 * El aviso EXACTO a imprimir junto al sugerido (CLI y HTML). Sin etiquetas no hay riesgo de
 * doble conteo declarable, así que no se imprime nada (no inventar una alarma vacía). La
 * leyenda fija es la misma en los dos lados: un solo string, no puede derivar.
 * @returns {string[]} líneas (vacío si no hay permanentes)
 */
export function avisoAntiDobleConteo(etiquetas = []) {
  if (!Array.isArray(etiquetas) || etiquetas.length === 0) return [];
  return [`vida NO debe incluir estos — ya están en comprometido: ${etiquetas.join(", ")}`];
}

/**
 * ESCALONADO: tramos de meses con el mismo total mensual, y qué se libera en cada frontera.
 *
 * Se eligió esto y no una fila por mes porque un préstamo a 30 meses produce 30 renglones
 * idénticos y el ojo se pierde justo donde está la respuesta. Lo que el titular necesita ver es
 * "de acá a tal mes pagás esto; desde tal otro, esto menos".
 *
 * `piso_centavos` = lo que se paga TODOS los meses del tramo POR LOS COMPROMISOS SIN
 * HORIZONTE. Se suma aparte y nunca se le pone fecha de fin.
 */
export function escalones({ compromisos = [], sinHorizonte = [], permanentes = [], unicos = [], periodo }) {
  const partes = compromisos.flatMap((c) =>
    (c.partes || [{ mensual_centavos: c.mensual_centavos, restantes: c.restantes }])
      .map((p) => ({ ...p, origen: c.origen, etiqueta: c.etiqueta })));
  const suma = (xs) => xs.filter((s) => Number.isInteger(s.mensual_centavos))
    .reduce((a, s) => a + s.mensual_centavos, 0);
  const pisoPermanente = suma(permanentes);
  const pisoDesconocido = suma(sinHorizonte);
  const piso = pisoPermanente + pisoDesconocido;

  // Los ÚNICOS (boda) suman SÓLO en su mes — un pico, no una renta — y pueden extender
  // el horizonte: si el último pago único cae después del último compromiso mensual,
  // `ultimo_mes` es el del pago. Un único en el pasado no llega acá: `normalizar` ya lo
  // arrastró al primer mes del escalonado.
  const maxU = unicos.reduce((a, u) => Math.max(a, mesesEntrePeriodos(periodo, u.periodo)), 0);
  const maxR = Math.max(partes.reduce((a, p) => Math.max(a, p.restantes), 0), maxU);
  const base = {
    piso_centavos: piso,
    piso_permanente_centavos: pisoPermanente,
    piso_desconocido_centavos: pisoDesconocido,
    // `incompleto` mira SÓLO lo desconocido. Un gasto declarado permanente no es un hueco:
    // si contara, el aviso quedaría prendido para siempre y nadie volvería a leerlo.
    incompleto: sinHorizonte.length > 0,
  };
  if (maxR === 0) {
    return { ...base, tramos: [], horizonte_meses: 0, ultimo_mes: null };
  }

  // total mes a mes, y después se colapsan los meses consecutivos con el mismo total
  const serie = [];
  for (let k = 1; k <= maxR; k++) {
    const per = sumarMeses(periodo, k);
    const vivas = partes.filter((p) => p.restantes >= k);
    const u = unicos.find((x) => x.periodo === per) ?? null;
    serie.push({
      periodo: per,
      centavos: vivas.reduce((a, p) => a + p.mensual_centavos, 0) + piso + (u ? u.centavos : 0),
      n: vivas.length,
      libera: partes.filter((p) => p.restantes === k),
      unico: u,
    });
  }
  const tramos = [];
  for (const m of serie) {
    const ult = tramos[tramos.length - 1];
    // Un mes con pago único NO se colapsa aunque el total empate con el vecino: el pico
    // de la boda tiene que verse como pico, no fundirse en un tramo "plano" por casualidad.
    if (ult && ult.centavos === m.centavos && !m.unico && !ult.unico) {
      ult.hasta = m.periodo; ult.meses += 1; ult.libera_al_final = m.libera;
    } else {
      tramos.push({ desde: m.periodo, hasta: m.periodo, meses: 1, centavos: m.centavos, n: m.n, libera_al_final: m.libera, unico: m.unico });
    }
  }
  // `ultimo_mes` es cuándo se apaga lo último que sabemos FECHAR — no "cuándo dejo de
  // deber". Con piso permanente nunca se deja de deber, y con algo desconocido no se sabe.
  return { ...base, tramos, horizonte_meses: maxR, ultimo_mes: sumarMeses(periodo, maxR) };
}
