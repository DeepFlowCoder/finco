// proyeccion-registro — el PUENTE entre el registro del ingreso y la proyección de caja.
//
// EL HUECO QUE CIERRA (SPEC-PL fase C). Hasta hoy la proyección recibía el ingreso del hogar
// como DOS PARÁMETROS PLANOS tecleados en cada corrida (`netoTitularCentavos`,
// `netoParejaCentavos`), y las constantes del titular vivían horneadas en el generador del
// HTML. El capitán registró el ingreso de su pareja —neto quincenal con sus dos días, fondo de
// ahorro, vales— y la proyección siguió pidiéndoselo a mano. Tenía el dato y no podía proyectar
// con él: visibilidad sin planificación.
//
// QUÉ HACE. Traduce filas del modelo (`ingreso`, `prestacion`) a los insumos que el motor YA
// toma: `extras` de `armarEntradas` y `reduccionVidaPorMes` de `proyectar`. NO estrena un
// segundo modelo de caja ni recalcula nada que otra función pura ya calcule — el monto sale de
// `montoDeIngreso`/`netoMensual`, el calendario de `calendarioDePago`, la semántica de flujo de
// `efectoDePrestacion`. Acá sólo se COMPONE.
//
// PURO: sin `fs`, sin sqlite, sin red. Centavos enteros.
//
// LEAK-SAFE: lo que sale en `notas`/`motivo` son etiquetas, meses, días del mes, clases de
// flujo, porcentajes de prorrateo y categorías de error. Ni un peso. Los montos viajan dentro
// de `extras[].centavos` y de `reduccionVidaPorMes`, que son insumos del motor, no mensajes.
//
// LA REGLA QUE MANDA (transversal de SPEC-PL): un insumo ausente se DECLARA ausente. Cada
// función de acá devuelve un rechazo NOMBRADO en vez de un 0, y el llamador imprime la nota.
// Un `?? 0` río abajo convertiría "no lo registré" en "gana cero" y la proyección seguiría
// corriendo sin que una sola línea lo dijera.

import {
  CAMPOS_INGRESO,
  RE_FECHA_ISO,
  calendarioDePago,
  efectoDePrestacion,
  montoDeIngreso,
  notaDeCalendario,
} from "./perfil-laboral.mjs";
import { DATOS_FISCALES_2026, aguinaldoNeto, factorIntegracion, netoMensual, proporcionAnual } from "./neto.mjs";

export const RE_PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Días que tiene un mes `YYYY-MM` (día 0 del mes siguiente, en UTC). */
export function diasEnMes(periodo) {
  if (!RE_PERIODO.test(String(periodo))) return null;
  const a = Number(String(periodo).slice(0, 4));
  const m = Number(String(periodo).slice(5, 7));
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

/**
 * PRORRATEO DEL PRIMER MES, derivado de `inicio` — el número que el capitán tecleaba de memoria.
 *
 * Fracción del mes de `inicio` que se trabajó, contando el propio día de entrada:
 * `(días del mes − día de inicio + 1) / días del mes`. Con `inicio = 2026-09-07` da
 * 24/30 = **0.80**, que es EXACTAMENTE el `--prorrateo 80` que se venía tecleando: la regla no
 * se inventa acá, se lee del dato que ya estaba declarado.
 *
 * ES UN MODELO, y se dice: la nómina real prorratea por su propia regla y el primer recibo la
 * calibra (SPEC-PL§N2). Lo que deja de ser modelo es el ORIGEN — el número sale del registro.
 *
 * `null` si la fecha no tiene forma o el día no existe en ese mes (31 de febrero).
 */
export function proporcionDelMesDeInicio(inicio) {
  if (!RE_FECHA_ISO.test(String(inicio ?? ""))) return null;
  const periodo = String(inicio).slice(0, 7);
  const dias = diasEnMes(periodo);
  const dia = Number(String(inicio).slice(8, 10));
  if (dias == null || dia < 1 || dia > dias) return null;
  return (dias - dia + 1) / dias;
}

/**
 * Reparte `total` en `n` partes enteras cuya suma es EXACTAMENTE `total`.
 *
 * El resto va a las PRIMERAS partes, y eso es una regla declarada, no una casualidad del
 * redondeo: `armarEntradas` afirma la invariante `Σ desglose == centavos` (SPEC-DP§P8), así que
 * un `Math.round(total/2)` por quincena rompería la tabla por un centavo en todo neto impar.
 */
export function repartir(total, n) {
  if (!Number.isInteger(total) || total < 0 || !Number.isInteger(n) || n < 1) return null;
  const base = Math.floor(total / n);
  const resto = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < resto ? 1 : 0));
}

/**
 * EL NETO MENSUAL de un ingreso registrado, o el motivo por el que no hay. **Jamás 0.**
 *
 * Las dos modalidades se resuelven por lo que DECLARAN, no por quién es la persona (era eso lo
 * que el código horneaba: "titular" = modelo, "pareja" = observado, como strings):
 *
 *  - `observado` → el neto declarado MANDA (doctrina de neto.mjs: el recibo gana al modelo).
 *  - `modelo`    → el neto se DERIVA del bruto con `netoMensual`, y su factor de integración
 *    sale de los tres insumos del propio registro. `factorIntegracion` no tiene defaults a
 *    propósito (son de la carta/ley del titular), así que si falta alguno esto NIEGA nombrando
 *    cuál: un factor inventado se propaga al neto, al aguinaldo y a la caja de 24 meses.
 */
export function netoMensualDeIngreso(fila, datos = DATOS_FISCALES_2026) {
  const f = fila || {};
  const m = montoDeIngreso(f);
  if (!m.ok) return { ok: false, motivo: m.motivo };
  if (m.modalidad === "observado") {
    return { ok: true, centavos: m.centavos, base: "neto-observado" };
  }
  const insumos = { aguinaldo_dias: f.aguinaldo_dias, dias_vacaciones: f.dias_vacaciones, prima_vacacional_pct: f.prima_vacacional_pct };
  const faltan = Object.entries(insumos).filter(([, v]) => !Number.isFinite(Number(v)) || v == null).map(([k]) => k);
  if (faltan.length) return { ok: false, motivo: "factor-sin-insumos", faltan };
  const factor = factorIntegracion({
    diasAguinaldo: Number(f.aguinaldo_dias),
    diasVacaciones: Number(f.dias_vacaciones),
    primaVacacionalPct: Number(f.prima_vacacional_pct),
  });
  const nm = netoMensual({ brutoCentavos: m.centavos, factor, datos });
  if (!nm.ok) return { ok: false, motivo: nm.motivo };
  return { ok: true, centavos: nm.netoCentavos, base: "neto-derivado-del-bruto", factor, desglose: nm };
}

/**
 * LAS ENTRADAS MENSUALES de un ingreso registrado, en la forma `extras` que `armarEntradas` ya
 * acepta (no cambia la firma del motor). Devuelve también las NOTAS que la salida debe imprimir.
 *
 * TRES DECISIONES, y ninguna se toma en silencio:
 *
 * 1. **El calendario declarado PARTE la entrada del mes.** Bajo `quincenal` el mes trae DOS
 *    renglones con sus días; bajo `mensual`, UNO. El TOTAL del mes es idéntico en los dos casos
 *    —el neto se declara AL MES en las dos superficies de captura— y el test lo afirma para que
 *    nadie "arregle" eso hacia una diferencia que no existe. Lo que la quincena cambia es lo
 *    que la vista MUESTRA y, en el primer mes, la CAJA (punto 2).
 *
 * 2. **Un día de pago que cae ANTES de `inicio` no paga.** Ahí sí cambia el dinero, y en la
 *    dirección conservadora: alguien que entra el día 26 y cobra el 25 NO cobra ese mes, y con
 *    el prorrateo tecleado a mano cobraba. Con dos días (15 y 30) el segundo sí cae, así que el
 *    MISMO `inicio` produce primeros meses distintos según la periodicidad declarada. Eso es la
 *    quincena proyectada como lo que es.
 *
 * 3. **Lo devengado y no cobrado NO se arrastra al mes siguiente.** Sería modelar devengo, y
 *    ésta es una proyección de CAJA sobre lo declarado. Queda como sesgo conservador DECLARADO
 *    (la nota lo dice), nunca como un silencio.
 *
 * Sin `inicio` no hay primer mes: el ingreso cuenta desde el primer período del horizonte, y la
 * nota lo declara. Sin `periodicidad_pago` no hay días: UNA entrada sin día al mes, con la
 * negativa de `notaDeCalendario` impresa — jamás se supone `mensual`.
 *
 * @param prorrateoPct override explícito 0..100; `null` ⇒ se deriva de `inicio`.
 */
export function entradasDeIngreso({ fila, periodos = [], prorrateoPct = null, datos = DATOS_FISCALES_2026 } = {}) {
  const f = fila || {};
  const etiqueta = f.etiqueta ?? "(sin etiqueta)";
  const n = netoMensualDeIngreso(f, datos);
  if (!n.ok) {
    const detalle = n.motivo === "factor-sin-insumos" ? ` (falta: ${n.faltan.join(", ")})` : "";
    return { ok: false, etiqueta, motivo: n.motivo, extras: [], notas: [`ingreso ${etiqueta}: NO se cuenta [${n.motivo}]${detalle} — decláralo con set-ingreso`] };
  }
  if (prorrateoPct != null && (!Number.isFinite(prorrateoPct) || prorrateoPct < 0 || prorrateoPct > 100)) {
    return { ok: false, etiqueta, motivo: "prorrateo-invalido", extras: [], notas: [`ingreso ${etiqueta}: prorrateo fuera de 0..100 — NO se cuenta`] };
  }

  const cal = calendarioDePago(f);
  const dias = cal.ok ? cal.dias : [null];
  const notas = [notaDeCalendario(f)];

  const inicio = f.inicio ?? null;
  const mesInicio = RE_FECHA_ISO.test(String(inicio ?? "")) ? String(inicio).slice(0, 7) : null;
  if (inicio != null && mesInicio == null) notas.push(`ingreso ${etiqueta}: inicio con forma inválida — se ignora (se cuenta desde el primer mes del horizonte)`);
  if (mesInicio == null) notas.push(`ingreso ${etiqueta}: inicio NO declarado — se cuenta desde el primer mes del horizonte, sin prorrateo de arranque`);

  // El prorrateo del primer mes: override explícito > derivado de `inicio` > 100% DECLARADO.
  // La ARITMÉTICA corre sobre la fracción cruda (`proporcion`); el porcentaje redondeado existe
  // sólo para IMPRIMIRLO. Al revés —redondear a 2 decimales y multiplicar— 5/30 se vuelve
  // 16.67% y el mes cobra $0.10 de más: un centavo inventado por la unidad de la etiqueta.
  let proporcion = 1;
  let prorrateo = 100;
  let origenProrrateo = "sin-primer-mes";
  if (mesInicio != null) {
    if (prorrateoPct != null) { proporcion = prorrateoPct / 100; prorrateo = prorrateoPct; origenProrrateo = "tecleado"; }
    else {
      const p = proporcionDelMesDeInicio(inicio);
      if (p == null) { origenProrrateo = "inicio-no-prorrateable"; }
      else { proporcion = p; prorrateo = Math.round(p * 10_000) / 100; origenProrrateo = "derivado-del-registro"; }
    }
  }

  const extras = [];
  let primerMesSinCobro = null;
  for (const p of periodos) {
    if (!RE_PERIODO.test(String(p))) continue;
    if (mesInicio != null && p < mesInicio) continue; // antes de entrar no hay entrada: jamás inventada
    const esPrimero = mesInicio != null && p === mesInicio;
    const diaInicio = esPrimero ? Number(String(inicio).slice(8, 10)) : null;
    // Los días que CAEN: en el primer mes, sólo los que no quedaron antes del ingreso.
    const caen = esPrimero && cal.ok ? dias.filter((d) => d >= diaInicio) : dias;
    if (caen.length === 0) { primerMesSinCobro = p; continue; }
    const total = esPrimero ? Math.round(n.centavos * proporcion) : n.centavos;
    const partes = repartir(total, caen.length);
    if (partes == null) return { ok: false, etiqueta, motivo: "reparto-invalido", extras: [], notas };
    caen.forEach((dia, i) => {
      if (partes[i] === 0 && total === 0) return;
      extras.push({
        mes: p,
        centavos: partes[i],
        etiqueta: etiquetaDeEntrada({ etiqueta, dias: caen, i, dia, esPrimero, prorrateo }),
        origen: `ingreso:${etiqueta}`,
      });
    });
  }

  if (origenProrrateo === "derivado-del-registro") {
    notas.push(`ingreso ${etiqueta}: primer mes al ${prorrateo}% — DERIVADO de inicio ${inicio} (no tecleado)`);
  } else if (origenProrrateo === "tecleado") {
    notas.push(`ingreso ${etiqueta}: primer mes al ${prorrateo}% — TECLEADO, ignora el inicio ${inicio} del registro`);
  } else if (origenProrrateo === "inicio-no-prorrateable") {
    notas.push(`ingreso ${etiqueta}: inicio ${inicio} no prorrateable — primer mes al 100% (DECLARADO)`);
  }
  if (primerMesSinCobro) {
    notas.push(`ingreso ${etiqueta}: en ${primerMesSinCobro} NINGÚN día de pago cae en/después del día ${String(inicio).slice(8, 10)} — ese mes NO cobra (lo devengado no se arrastra: sesgo conservador DECLARADO)`);
  }
  return { ok: true, etiqueta, extras, notas, base: n.base, prorrateo, origenProrrateo, entradasPorMes: cal.ok ? cal.entradasPorMes : 1 };
}

function etiquetaDeEntrada({ etiqueta, dias, i, dia, esPrimero, prorrateo }) {
  const cola = esPrimero && prorrateo !== 100 ? ` ×${prorrateo}%` : "";
  if (dia == null) return `neto ${etiqueta}${cola}`;
  if (dias.length === 1) return `neto ${etiqueta} (día ${dia})${cola}`;
  return `neto ${etiqueta} q${i + 1} (día ${dia})${cola}`;
}

/** Prefijo de las etiquetas de aguinaldo. `abonosDeAguinaldo` las cruza contra este mismo mapa. */
export const PREFIJO_AGUINALDO = "aguinaldo-";

/**
 * LOS AGUINALDOS de un ingreso registrado, uno por cada diciembre del horizonte.
 *
 * Dos caminos, y el que manda es el que tenga DOCUMENTO detrás:
 *
 *  - `netoDeclaradoCentavos` (el override `--aguinaldo-*`, o el neto que el dueño leyó del
 *    recibo de ella): entra tal cual. Cero infraestructura, como se decidió en la 6ª sesión.
 *  - derivado: pide `bruto_centavos` (que NO se borra al pasar a `observado`, migración 0018) y
 *    `aguinaldo_dias`. Los `aguinaldo_dias` dejan de estar implícitos: la regla "1 bruto
 *    mensual" es un aguinaldo de 30 días, y quien tiene 15 cobraría el DOBLE de lo suyo.
 *    El primer año se prorratea con `proporcionAnual(inicio)`.
 *
 * Sin ninguno de los dos NO devuelve nada y lo DICE: "aguinaldo <etiqueta>: no contado".
 */
export function aguinaldosDeIngreso({ fila, periodos = [], netoDeclaradoCentavos = null, datos = DATOS_FISCALES_2026 } = {}) {
  const f = fila || {};
  const etiqueta = f.etiqueta ?? "(sin etiqueta)";
  const diciembres = periodos.filter((p) => /^\d{4}-12$/.test(String(p)));
  const extras = [], notas = [];
  const marcar = (mes, centavos, sufijo) => extras.push({ mes, centavos, etiqueta: `${PREFIJO_AGUINALDO}${etiqueta}${sufijo}`, origen: `aguinaldo:${etiqueta}` });

  if (netoDeclaradoCentavos != null) {
    if (!Number.isInteger(netoDeclaradoCentavos) || netoDeclaradoCentavos < 0) {
      return { ok: false, etiqueta, extras: [], notas: [`aguinaldo ${etiqueta}: monto declarado inválido — no contado`], motivo: "aguinaldo-declarado-invalido" };
    }
    if (netoDeclaradoCentavos === 0) return { ok: true, etiqueta, extras: [], notas: [`aguinaldo ${etiqueta}: no contado (sesgo conservador DECLARADO)`] };
    for (const p of diciembres) marcar(p, netoDeclaradoCentavos, "");
    notas.push(`aguinaldo ${etiqueta}: NETO declarado, entra en ${diciembres.length} diciembre(s) del horizonte`);
    return { ok: true, etiqueta, extras, notas };
  }

  const bruto = f.bruto_centavos;
  if (!Number.isInteger(bruto) || bruto <= 0) {
    return { ok: true, etiqueta, extras: [], notas: [`aguinaldo ${etiqueta}: no contado — el registro no declara bruto (sesgo conservador DECLARADO)`] };
  }
  const dias = Number(f.aguinaldo_dias);
  if (!Number.isFinite(dias) || f.aguinaldo_dias == null || dias <= 0) {
    return { ok: true, etiqueta, extras: [], notas: [`aguinaldo ${etiqueta}: no contado — el registro no declara aguinaldo_dias (la regla "1 bruto mensual" NO se asume: 15 días cobrarían el doble)`] };
  }
  const anioPrimero = RE_FECHA_ISO.test(String(f.inicio ?? "")) ? String(f.inicio).slice(0, 4) : null;
  const proporcion1 = anioPrimero ? proporcionAnual(f.inicio) : null;
  for (const p of diciembres) {
    const esPrimerAnio = anioPrimero != null && p.slice(0, 4) === anioPrimero;
    const proporcion = esPrimerAnio ? proporcion1 : 1;
    const ag = aguinaldoNeto({ brutoMensualCentavos: bruto, proporcion, diasAguinaldo: dias, datos });
    if (!ag.ok) { notas.push(`aguinaldo ${etiqueta} ${p}: no contado [${ag.motivo}]`); continue; }
    marcar(p, ag.netoCentavos, esPrimerAnio ? ` ×${Math.round(proporcion * 100)}%` : "");
  }
  notas.push(`aguinaldo ${etiqueta}: DERIVADO del registro (${dias} día(s)${anioPrimero ? `, primer año prorrateado desde ${f.inicio}` : ", sin inicio: NINGÚN diciembre se prorratea"})`);
  if (!anioPrimero) notas.push(`aguinaldo ${etiqueta}: inicio NO declarado — el aguinaldo del primer año podría estar SOBREstimado`);
  return { ok: true, etiqueta, extras, notas };
}

/**
 * EL MONTO MENSUAL de una prestación, derivado de su `cadencia`. **Jamás mensualiza a ojo.**
 *
 * `quincenal` es el que importa hoy: el fondo de ahorro del capitán se descuenta POR QUINCENA,
 * así que su monto mensual es **DOS veces** el declarado. Leerlo como mensual lo parte a la
 * mitad — y a diferencia del ingreso (donde las dos superficies preguntan "¿cuánto es al mes?"),
 * acá el monto es POR OCURRENCIA y la cadencia es la que dice cuántas hay.
 *
 * `anual` y un mes puntual `YYYY-MM` NO se reparten entre 12: un anual sin mes declarado no se
 * puede colocar, y repartirlo inventaría un flujo mensual que no existe. Se NIEGAN con nombre.
 *
 * Sin `monto_centavos` NIEGA aunque haya porcentajes: un `pct_propia` es un % de una base que el
 * registro no declara, y elegirle una base (¿el bruto? ¿el neto? ¿el sueldo base?) sería
 * inventar el número que se está preguntando.
 */
export const VECES_POR_MES = { mensual: 1, quincenal: 2 };
export function mensualizarPrestacion(fila) {
  const p = fila || {};
  const cadencia = p.cadencia == null || String(p.cadencia).trim() === "" ? null : String(p.cadencia).trim();
  if (cadencia == null) return { ok: false, motivo: "cadencia-no-declarada" };
  if (!Number.isInteger(p.monto_centavos) || p.monto_centavos < 0) {
    const hayPct = Number.isFinite(Number(p.pct_propia)) && p.pct_propia != null;
    return { ok: false, motivo: hayPct ? "monto-no-declarado-solo-porcentajes" : "monto-no-declarado" };
  }
  if (cadencia in VECES_POR_MES) {
    const veces = VECES_POR_MES[cadencia];
    return { ok: true, forma: "por-mes", cadencia, veces, centavos: p.monto_centavos * veces };
  }
  if (cadencia === "anual") return { ok: false, motivo: "cadencia-anual-sin-mes" };
  if (RE_PERIODO.test(cadencia)) return { ok: true, forma: "un-mes", cadencia, veces: 1, centavos: p.monto_centavos, mes: cadencia };
  return { ok: false, motivo: "cadencia-invalida" };
}

/**
 * EL EFECTO EN CAJA de una prestación registrada: extras de entrada, reducción de vida, o nada
 * (con su motivo). La CLASE la decide `efectoDePrestacion` (SPEC-PL§E2) — acá sólo se coloca en
 * meses y montos.
 *
 * EL ANTI-DOBLE-CONTEO ES EL PUNTO (SPEC-PL§C4). Sólo suma a entradas un `fondo_ahorro` que
 * declara `base_neto = neto-ya-descuenta-aporte`: ahí el neto que la persona declaró es el
 * DEPOSITADO, y el aporte es dinero del hogar que ese mes fue a una cuenta que cuenta como caja
 * — omitirlo subestima. Con `neto-incluye-aporte` no se suma NADA (sumarlo sería el doble
 * conteo), y sin `base_neto` no se cuenta y se dice por qué. Las dos direcciones se afirman.
 *
 * Una transferencia interna que NO es fondo de ahorro acumula en su cuenta y NO entra a caja:
 * ésa es la clase tal como §E2 la definió. El aporte PATRONAL nunca entra por acá (no tiene
 * monto propio declarado) y queda como lo que §C4 dice: declarado, no contado.
 */
export function efectoEnCajaDePrestacion({ fila, periodos = [] } = {}) {
  const p = fila || {};
  const et = p.etiqueta ?? "(sin etiqueta)";
  const efecto = efectoDePrestacion(p);
  const notas = [efecto.nota];
  const vacio = { ok: true, etiqueta: et, extras: [], reduccionPorMes: {}, notas, efecto: efecto.efecto };
  if (!efecto.contada) return vacio;

  const esFondoQueSuma = p.tipo === "fondo_ahorro" && p.base_neto === "neto-ya-descuenta-aporte";
  if (efecto.efecto === "acumula-en-cuenta" && !esFondoQueSuma) {
    notas.push(`prestación ${et}: acumula en cuenta y NO entra a la caja del mes (clase transferencia-interna) — no es un descuento ni una entrada`);
    return vacio;
  }

  const m = mensualizarPrestacion(p);
  if (!m.ok) {
    notas.push(`prestación ${et}: NO se cuenta en la caja [${m.motivo}] — el efecto declarado queda sin monto colocable`);
    return { ...vacio, motivo: m.motivo };
  }

  const mesesActivos = periodos.filter((per) => RE_PERIODO.test(String(per)) && (m.forma !== "un-mes" || per === m.mes));
  if (efecto.efecto === "baja-la-vida") {
    const desde = p.desde ?? null;
    if (!RE_PERIODO.test(String(desde ?? ""))) {
      notas.push(`prestación ${et}: reduce-vida sin mes \`desde\` con forma — NO se resta (jamás desde un mes inventado)`);
      return { ...vacio, motivo: "desde-invalido" };
    }
    const reduccionPorMes = {};
    for (const per of mesesActivos) if (per >= desde) reduccionPorMes[per] = (reduccionPorMes[per] || 0) + m.centavos;
    const meses = Object.keys(reduccionPorMes).sort();
    notas.push(meses.length
      ? `prestación ${et}: baja la vida efectiva en ${meses.length} mes(es) del horizonte, desde ${desde} (cadencia ${m.cadencia} ⇒ ×${m.veces} al mes) — NO la restes a mano`
      : `prestación ${et}: reduce-vida desde ${desde}, FUERA del horizonte proyectado — no cambia ningún mes`);
    return { ok: true, etiqueta: et, extras: [], reduccionPorMes, notas, efecto: efecto.efecto };
  }

  // suma-a-entradas (entrada-real) y el fondo de §C4 que sí suma.
  const sufijo = esFondoQueSuma ? " (transf. interna)" : "";
  const extras = mesesActivos.map((per) => ({ mes: per, centavos: m.centavos, etiqueta: `${et}${sufijo}`, origen: `prestacion:${et}` }));
  notas.push(esFondoQueSuma
    ? `prestación ${et}: el neto declarado YA descuenta el aporte ⇒ el aporte propio SUMA a entradas (cadencia ${m.cadencia} ⇒ ×${m.veces} al mes) — sin él el hogar queda subestimado`
    : `prestación ${et}: suma a entradas en ${extras.length} mes(es) (cadencia ${m.cadencia} ⇒ ×${m.veces} al mes)`);
  return { ok: true, etiqueta: et, extras, reduccionPorMes: {}, notas, efecto: efecto.efecto };
}

/**
 * EL PLAN COMPLETO: todo el registro traducido a los insumos del motor de caja.
 *
 * Devuelve `extras` (para `armarEntradas`), `reduccionVidaPorMes` (para `proyectar`),
 * `pctPorEtiqueta` (para `abonosDeAguinaldo`) y las `notas` que la salida DEBE imprimir. Nada
 * se omite en silencio: un ingreso que no se pudo contar y una prestación que no cambió nada
 * traen su línea, que es la única forma de que un hueco se pueda cerrar.
 *
 * `overrides` es lo que el operador teclea y GANA sobre el registro, por etiqueta:
 * `{ <etiqueta>: { netoCentavos?, brutoCentavos?, prorrateoPct?, aguinaldoNetoCentavos? } }`.
 * Un override se ANOTA (`≠ declarado`), nunca se aplica callado — dos fuentes del mismo número
 * conviviendo sin decirlo es doble conteo en espera.
 */
export function planDeRegistro({ ingresos = [], prestaciones = [], periodos = [], overrides = {}, datos = DATOS_FISCALES_2026 } = {}) {
  const extras = [], notas = [], sinContar = [];
  // `clase`/`duena` viajan junto al extra para que un consumidor pueda EXCLUIR las filas de un
  // ingreso que el operador pisó a mano. Sin eso, un valor tecleado se SUMARÍA al declarado y la
  // misma persona entraría dos veces — el doble conteo que §C4 persigue, por la puerta de al lado.
  const conOrigen = (lista) => lista.map((e) => {
    const [clase, ...resto] = String(e.origen ?? ":").split(":");
    return { ...e, clase, duena: resto.join(":") };
  });
  const reduccionVidaPorMes = {};
  const pctPorEtiqueta = {};
  const contados = { ingresos: 0, prestaciones: 0 };

  if (!ingresos.length) notas.push("perfil laboral: NO registrado — la proyección no tiene de dónde sacar el ingreso del hogar (corre ops/perfil.sh ingreso)");

  for (const fila of ingresos) {
    const et = fila?.etiqueta ?? "(sin etiqueta)";
    const ov = overrides[et] || {};
    const filaEfectiva = { ...fila };
    if (Number.isInteger(ov.netoCentavos)) {
      filaEfectiva.modalidad = "observado";
      filaEfectiva.neto_centavos = ov.netoCentavos;
      notas.push(`ingreso ${et}: neto TECLEADO ≠ declarado — manda el tecleado (el registro queda intacto)`);
    }
    if (Number.isInteger(ov.brutoCentavos)) {
      filaEfectiva.modalidad = "modelo";
      filaEfectiva.bruto_centavos = ov.brutoCentavos;
      notas.push(`ingreso ${et}: bruto TECLEADO ≠ declarado — manda el tecleado (el registro queda intacto)`);
    }
    const ent = entradasDeIngreso({ fila: filaEfectiva, periodos, prorrateoPct: ov.prorrateoPct ?? null, datos });
    notas.push(...ent.notas);
    if (!ent.ok) { sinContar.push({ etiqueta: et, motivo: ent.motivo }); continue; }
    extras.push(...conOrigen(ent.extras));
    contados.ingresos += 1;

    const ag = aguinaldosDeIngreso({ fila: filaEfectiva, periodos, netoDeclaradoCentavos: ov.aguinaldoNetoCentavos ?? null, datos });
    notas.push(...ag.notas);
    if (ag.ok) extras.push(...conOrigen(ag.extras));

    const pct = Number(fila?.pct_destinado_aguinaldo);
    if (fila?.pct_destinado_aguinaldo != null && Number.isFinite(pct) && pct > 0) pctPorEtiqueta[et] = pct;
  }

  for (const fila of prestaciones) {
    const r = efectoEnCajaDePrestacion({ fila, periodos });
    notas.push(...r.notas);
    extras.push(...conOrigen(r.extras));
    for (const [mes, c] of Object.entries(r.reduccionPorMes)) reduccionVidaPorMes[mes] = (reduccionVidaPorMes[mes] || 0) + c;
    if (r.extras.length || Object.keys(r.reduccionPorMes).length) contados.prestaciones += 1;
  }

  return { ok: true, extras, reduccionVidaPorMes, pctPorEtiqueta, notas, sinContar, contados };
}

/**
 * LA LEYENDA DE §C5, junto al campo `vida`: la derivación se MUESTRA, y con ella la orden de no
 * volver a restar a mano. La instrucción vieja ("ajustá el campo cuando sepas el monto") invita
 * exactamente al doble descuento: ajustar el campo Y declarar los vales.
 *
 * LEAK-SAFE por default (meses y conteos). Con `montos` —sólo a la terminal del capitán o al
 * HTML local— la línea imprime la aritmética entera.
 */
export function leyendaDeVida({ vidaMensualCentavos, reduccionVidaPorMes = {}, montos = false } = {}) {
  const meses = Object.keys(reduccionVidaPorMes).filter((m) => reduccionVidaPorMes[m] > 0).sort();
  if (!meses.length) return "vida: sin prestaciones reduce-vida registradas — la vida declarada corre entera todos los meses.";
  const pesos = (c) => `$${(c / 100).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cab = `vida efectiva: ${meses.length} mes(es) bajan por prestaciones reduce-vida (desde ${meses[0]}) — NO restes esto a mano, ya se resta solo.`;
  if (!montos) return cab;
  const primero = meses[0];
  const red = reduccionVidaPorMes[primero];
  return `${cab} ${primero}: vida ${pesos(vidaMensualCentavos)} − ${pesos(red)} = ${pesos(vidaMensualCentavos - red)}.`;
}

/**
 * SPEC-PL§C1 — el objeto `ingreso` que el HTML hornea, ARMADO DESDE EL REGISTRO. El camino
 * hardcodeado (`INICIO_TRABAJO = "2026-09-07"`, `factorIntegracion({30,12,25})`) MUERE: dos
 * fuentes del mismo aguinaldo son doble conteo en espera.
 *
 * Registro ausente o incompleto ⇒ **no revienta**: devuelve `ausente: true` con su motivo para
 * que el HTML se genere igual y DECLARE "perfil laboral: no registrado". Hoy el hardcode es un
 * default silencioso; la ausencia visible es estrictamente mejor que un número de otra persona.
 */
export function armarIngresoHorneado({ ingresos = [], etiqueta = null, datos = DATOS_FISCALES_2026 } = {}) {
  const base = { datosFiscales: datos, factor: null, inicioTrabajo: null, proporcionAguinaldo1erAnio: null, aguinaldoDias: null };
  const candidatas = etiqueta != null ? ingresos.filter((i) => i?.etiqueta === etiqueta) : ingresos.filter((i) => i?.modalidad === "modelo");
  const fila = candidatas[0] ?? null;
  if (!fila) {
    // Se distinguen los dos silencios, porque piden cosas distintas: no hay NINGÚN ingreso vs.
    // hay ingresos pero ninguno de modalidad `modelo` (los `observado` traen su neto y no
    // necesitan factor de integración — no les falta nada). Un solo mensaje para ambos mandaría
    // al capitán a registrar algo que ya registró.
    const hayObservados = ingresos.length > 0;
    return { ...base, ausente: true, etiqueta: etiqueta ?? null, motivo: hayObservados ? "sin-ingreso-modelo" : "ingreso-no-registrado",
      nota: hayObservados
        ? `perfil laboral: ningún ingreso de modalidad \`modelo\` — los ${ingresos.length} registrado(s) traen su neto observado, así que no hay bruto que convertir (nada que corregir)`
        : `perfil laboral${etiqueta ? ` ${etiqueta}` : ""}: NO registrado — el HTML no tiene de dónde derivar tu neto ni tu aguinaldo (corre ops/perfil.sh ingreso)` };
  }
  const faltan = [];
  for (const campo of ["aguinaldo_dias", "dias_vacaciones", "prima_vacacional_pct"]) {
    if (fila[campo] == null || !Number.isFinite(Number(fila[campo]))) faltan.push(campo);
  }
  if (!RE_FECHA_ISO.test(String(fila.inicio ?? ""))) faltan.push("inicio");
  if (faltan.length) {
    return { ...base, ausente: true, etiqueta: fila.etiqueta ?? null, motivo: "perfil-incompleto", faltan,
      nota: `perfil laboral ${fila.etiqueta}: incompleto — falta ${faltan.join(", ")}; sin eso el neto y el aguinaldo NO se derivan (${faltan.map((c) => `--${CAMPOS_INGRESO[c]?.bandera ?? c}`).join(" ")})` };
  }
  return {
    datosFiscales: datos,
    factor: factorIntegracion({
      diasAguinaldo: Number(fila.aguinaldo_dias),
      diasVacaciones: Number(fila.dias_vacaciones),
      primaVacacionalPct: Number(fila.prima_vacacional_pct),
    }),
    inicioTrabajo: fila.inicio,
    proporcionAguinaldo1erAnio: proporcionAnual(fila.inicio),
    aguinaldoDias: Number(fila.aguinaldo_dias),
    ausente: false,
    etiqueta: fila.etiqueta ?? null,
    nota: `perfil laboral ${fila.etiqueta}: DECLARADO en el registro (inicio ${fila.inicio}, aguinaldo ${fila.aguinaldo_dias} día(s)) — el HTML ya no hornea constantes`,
  };
}
