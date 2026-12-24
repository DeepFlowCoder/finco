// cortes-de-pago — QUÉ vence en CADA corte, con su FECHA, y si CABE en lo disponible
// de ese periodo (SPEC-finanzas§calendario-pagos, enmienda «por corte»).
//
// LA PREGUNTA QUE ESTO CONTESTA, y que ninguna superficie contestaba:
// «¿cuánto tengo que pagar el 1 de octubre, y me alcanza?». Hasta hoy el repo tenía las
// dos mitades separadas y ninguna las unía:
//   · `calendarioDePagos` (tarjetas.mjs) sabe CUÁNDO vence cada tarjeta — y del monto sólo
//     publica el SALDO, que es la deuda TOTAL, no lo que vence en ese corte.
//   · `proyeccion.mjs`, `compromisos.mjs` y `abono-deuda.mjs` razonan por MES
//     (`YYYY-MM`), y la granularidad intra-mes está declarada FUERA de su alcance.
// Un plan que sólo mira el total dice que podés con algo que no cabe en el mes que viene,
// y un plan que promedia el mes esconde el corte que no cabe adentro del que sí.
//
// ─────────────────────────────────────────────────────────────────────────────
// DEUDA TOTAL ≠ PAGO DEL CORTE, y la diferencia NO es cosmética.
//
// En una tarjeta con promociones a meses, parte del saldo está DIFERIDO: no se paga de
// golpe, va en parcialidades. Leer el saldo total como «lo que hay que pagar este corte»
// INFLA el mes — y lo infla en la dirección que asusta, que después se corrige a ojo, que
// es la forma de dejar de creerle al número. Por eso acá:
//
//   pago del corte = saldo total − diferido a meses
//
// y **el diferido no se supone jamás**. `tarjeta.msi` es TEXTO LIBRE en el modelo (no hay
// validador: lo dice `onboarding-mantenimiento.mjs`), así que no puede ser el juez de
// nada. Sin una MEDICIÓN del diferido, el pago del corte se NIEGA con motivo
// (`diferido-no-medido`) en vez de caer al saldo entero. Ésa es la distinción
// `ciego`/`vacía` de `cobertura-declarada.mjs` aplicada al monto: «no sé cuánto» no es
// «se paga todo», y un cero tampoco se inventa.
//
// EL DIFERIDO LLEVA SU FUENTE (`FUENTES_DE_DIFERIDO`, vocabulario CERRADO), igual que
// toda marca de este repo: `estado-de-cuenta` es lo que se midió del documento
// (`asercion_saldo.saldo_a_meses_centavos`, migración 0017) y `declarado` es la palabra
// del capitán. Un número sin procedencia no es una medición: se rechaza
// (`diferido-sin-fuente`).
//
// ─────────────────────────────────────────────────────────────────────────────
// UN CORTE QUE NO CABE TIENE QUE VERSE, y por eso el veredicto tiene TRES estados.
//
// `cabe` es `true` / `false` / `null`, nunca dos. `null` es «no se pudo decidir», y gana
// sobre las otras dos:
//   · si UN corte de la ventana no tiene monto medido, el exigido de esa ventana es
//     PARCIAL y declararla «cabe» sería afirmar sobre una suma incompleta
//     (`exigido-incompleto`). Media suma es la forma de no sumar.
//   · si nadie declaró lo disponible, no hay denominador (`sin-disponible-declarado`).
//     Acá NO se deriva: `disponible_centavos` entra DECLARADO. Derivarlo repartiendo el
//     neto del mes entre los cortes sería exactamente el PROMEDIO que este módulo existe
//     para no hacer.
//
// LO QUE NO TIENE FECHA NO SE DISUELVE: sale NOMBRADO. Un `prestamo` sin `dia_pago` (la
// columna es nullable, D4 de SPEC-tablero§14, migración 0040) no cae en ninguna ventana — y una
// ventana que dice «cabe» ignorando eso miente en la dirección tranquilizadora. `planDeCortes`
// lo declara en `alcance` y estampa cada ventana con `alcance_completo:false`, para que ningún
// verde salga liso. CON día, el préstamo sale de `alcance.sin_fecha` sólo porque ENTRA a sus
// ventanas: cada vencimiento es un corte con su mensualidad programada (`cortesDePrestamo`).
// Salir del «sin fecha» sin entrar a la suma sería el mismo verde liso por el otro lado.
//
// LEAK RULE (heredada de `tarjetas.mjs`): estas funciones devuelven la estructura CON
// montos; el CLI decide qué imprime. Los pesos son opt-in con `--montos`.
//
// PURO: `hoy`/`hasta` entran como `YYYY-MM-DD`. Acá no se lee el reloj, no se abre el
// ledger y no se decide ningún ORDEN de pago — el orden es de
// `SPEC-finanzas§estrategia-deuda` y su punto de entrada único sigue siendo `ordenPayoff`.

import { proximoDiaDelMes, diasEnMes } from "./tarjetas.mjs";
import { mesSiguiente, mesesEntre } from "./cobertura.mjs";
import { vencimientosDePrima } from "./seguros.mjs";
import { confianzaDeSalida, estadoDeConfianza } from "./verificacion.mjs";
import { COMPLETALO } from "./nombres-del-hogar.mjs";

/** Cota dura de ciclos por tarjeta. Un horizonte mayor es un dato corrupto, no un caso de uso. */
export const MAX_CICLOS = 36;

/**
 * De dónde sale el diferido a meses. CERRADO, y con la misma semántica que
 * `FUENTES_QUE_VERIFICAN` en `verificacion.mjs`: un DOCUMENTO mide, la palabra del
 * capitán DECLARA. Las dos se aceptan; las dos viajan dichas.
 */
export const FUENTES_DE_DIFERIDO = ["estado-de-cuenta", "declarado"];

/** Por qué un monto de corte se pudo o no se pudo decir. Vocabulario CERRADO. */
export const MOTIVOS_DE_MONTO = {
  "sin-msi-medido": "todo el saldo vence en este corte (diferido medido en cero)",
  "diferido-medido": "vence el saldo menos lo diferido a meses",
  "sin-deuda": "no hay nada que pagar (saldo en cero o a favor)",
  "parcialidad-declarada": "vence la parcialidad declarada para este ciclo",
  "sin-saldo-numerico": "el modelo no tiene un saldo numérico para esta tarjeta",
  "diferido-no-medido": "no se midió cuánto del saldo está diferido a meses",
  "diferido-sin-fuente": "el diferido llegó sin fuente declarada",
  "diferido-invalido": "el diferido no es un número de centavos válido",
  "diferido-excede-saldo": "el diferido es mayor que el saldo: la fila se contradice",
  "corte-futuro-sin-medir": "es un corte posterior al vigente: su monto todavía no existe",
  "mensualidad-programada": "vence la mensualidad que el saldo, el plazo y la tasa del préstamo programan",
  "prestamo-sin-mensualidad": "el préstamo no tiene mensualidad calculable (falta saldo, plazo o su contador)",
  // La PRIMA de una póliza (SPEC-finanzas§documentos-6, PR 5): un renglón con fecha que NO suma.
  "prima-de-poliza": "vence la prima que la póliza fija; es NECESARIO (como un gasto fijo): no suma a lo exigido",
  "prima-sin-verificar": "la prima o la periodicidad de esta póliza no están verificadas contra la póliza: su monto no se rinde (verificar marcar --fuente poliza)",
};

/** Por qué una ventana cabe, no cabe, o no se pudo decidir. Vocabulario CERRADO. */
export const MOTIVOS_DE_CUPO = {
  cabe: "lo exigido entra en lo disponible declarado",
  "no-cabe": "lo exigido supera lo disponible declarado",
  "exigido-incompleto": "algún corte de la ventana no tiene monto medido",
  "sin-disponible-declarado": "nadie declaró cuánto hay disponible en esta ventana",
};

/**
 * Por qué una deuda no aparece en ninguna ventana — y, desde el PR 5 de §documentos, por qué una
 * PRIMA no tiene fecha. Vocabulario CERRADO. Los de `seguro-*` NO vuelven parcial el alcance: la
 * prima es NECESARIO, no deuda (decisión del capitán 2026-10-08, «prima-en-lo-exigido» = (b)), y
 * salen en la lista «sin fecha» de la AGENDA y del calendario, jamás en `alcance.sin_fecha`.
 */
export const MOTIVOS_SIN_FECHA = {
  "prestamo-sin-dia-de-pago": `el préstamo no tiene día de pago en el modelo: ${COMPLETALO}`,
  "tarjeta-sin-dia-de-pago": `la tarjeta no tiene día de pago en el modelo: ${COMPLETALO}`,
  "seguro-sin-vigencia": "la póliza no tiene vigencia (desde y hasta) en el modelo: sus recibos no se pueden fechar (set-seguro --vigencia-desde/--vigencia-hasta)",
  "seguro-sin-periodicidad": "la póliza no dice cada cuándo se paga la prima: sus recibos no se pueden fechar (set-seguro --periodicidad-pago)",
  "seguro-sin-prima": "la póliza no tiene prima en el modelo: no hay recibo que fechar (set-seguro --prima -)",
};
/** El motivo de `vencimientosDePrima` → el de «sin fecha». */
const SIN_FECHA_DE_PRIMA = {
  "prima-invalida": "seguro-sin-prima", "sin-periodicidad": "seguro-sin-periodicidad",
  "sin-vigencia": "seguro-sin-vigencia", "vigencia-invertida": "seguro-sin-vigencia",
};

const glosa = (tabla) => (motivo) => tabla[motivo] ?? String(motivo);
/** Glosa de un motivo de monto. Un kebab sin glosa enseña a ignorar la línea. */
export const glosaDeMonto = glosa(MOTIVOS_DE_MONTO);
/** Glosa de un motivo de cupo. */
export const glosaDeCupo = glosa(MOTIVOS_DE_CUPO);
/** Glosa de un motivo de «sin fecha». */
export const glosaSinFecha = glosa(MOTIVOS_SIN_FECHA);

const esFecha = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));

/**
 * El DÍA DE PAGO de una fila, o null: un entero 1..31 (un 31 cae al último día real del mes,
 * `proximoDiaDelMes`). UNA definición para la tarjeta (`pago`), el préstamo y el gasto fijo
 * (`dia_pago`, D4): lo que no es un día no se redondea a uno.
 */
export function diaDePago(v) {
  if (v == null || String(v).trim() === "") return null;
  const dia = Number(v);
  return Number.isInteger(dia) && dia >= 1 && dia <= 31 ? dia : null;
}

/**
 * Todas las veces que cae `dia` del mes dentro de `[desde, hasta]`, inclusive.
 *
 * COMPONE `proximoDiaDelMes` (la ÚNICA definición de «cuándo cae ese día», con su anclaje
 * de un 31 al último día real del mes) y avanza por MES, no sumando 30 días: sumar días
 * corre la fecha y un ciclo de 31 se vuelve uno de 30 al tercer mes.
 *
 * Existe porque el capitán necesita MÁS DE UN CICLO: cuando una tarjeta parte su pago
 * entre este corte y el siguiente, el segundo vencimiento es un hecho del calendario aunque
 * su monto todavía no exista.
 */
export function ocurrenciasDeDiaDelMes(dia, desde, hasta) {
  if (!esFecha(desde) || !esFecha(hasta) || desde > hasta) return [];
  const primera = proximoDiaDelMes(dia, desde);
  if (!primera) return [];
  const out = [];
  let mes = primera.slice(0, 7);
  for (let i = 0; i < MAX_CICLOS; i++) {
    const f = proximoDiaDelMes(dia, `${mes}-01`);
    if (!f || f > hasta) break;
    if (f >= desde) out.push(f);
    mes = mesSiguiente(mes);
  }
  return out;
}

/**
 * HORIZONTE DEFAULT de la vista por corte: hasta el final del mes SUBSIGUIENTE. Dos meses no
 * alcanzan cuando una tarjeta parte su pago entre este corte y el próximo: el segundo
 * vencimiento caería justo afuera y la vista diría «no hay nada después». Vive acá (y no en el
 * CLI) porque lo comparten `calendario-pagos --cortes` y el constructor de «Pagos y deuda», y dos
 * horizontes distintos son dos listas de cortes distintas sobre el mismo calendario.
 */
export function horizonteDeCortes(hoy) {
  if (!esFecha(hoy)) return null;
  const mes = mesSiguiente(mesSiguiente(hoy.slice(0, 7)));
  const [a, m] = mes.split("-").map(Number);
  return `${mes}-${String(diasEnMes(a, m)).padStart(2, "0")}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// LA UNIÓN tarjeta ↔ estados de cuenta, hecha UNA vez.
//
// Lo que se MIDIÓ de un documento (el diferido a meses, el cierre, la serie de cierres) llega a
// una tarjeta del modelo por UN solo camino: `tarjeta.institucion` (la carpeta que el capitán
// declaró) contra `asercion_saldo.institucion` (la carpeta del documento). Antes ese join vivía
// dentro de `calendario-pagos.mjs`: exacto por string, sin mirar si DOS tarjetas declaraban la
// misma carpeta (las dos recibían el diferido del mismo estado) ni si el estado de la aserción
// seguía en el ledger. Hoy lo consumen el calendario Y el constructor de «Pagos y deuda», y dos
// joins del mismo hecho terminan diciendo dos diferidos.
//
// FAIL-CLOSED en los tres bordes, con motivo NOMBRADO (jamás un número de otra tarjeta):
//   · `sin-institucion`     — la tarjeta no declaró su carpeta;
//   · `institucion-ambigua` — dos o más tarjetas VIVAS declaran la misma carpeta. No se elige: la
//                             misma regla que `observacionDeSaldoDesdeEstado` y `costosPorTarjetaPeriodo`;
//   · `sin-asercion`        — ningún estado VIGENTE de esa carpeta trae aserción. Un estado
//                             retirado no es una medición aunque su aserción sobreviva al retiro.
// ─────────────────────────────────────────────────────────────────────────────

/** La clave con la que se compara una carpeta: sin caso, sin espacios ni barras de más. */
export function claveDeInstitucion(s) {
  return String(s ?? "").trim().replace(/\\/g, "/").replace(/\/+/g, "/").replace(/\/$/, "").toLowerCase();
}

/** Por qué una tarjeta no se pudo unir a sus estados. Vocabulario CERRADO. */
export const MOTIVOS_DE_UNION = {
  "sin-institucion": "la tarjeta no declara su carpeta (tarjeta.institucion): no hay a qué estado atarla",
  "institucion-ambigua": "dos o más tarjetas declaran la misma carpeta: no se adivina de cuál es cada estado",
  "sin-asercion": "ningún estado vigente de esa carpeta trae una aserción de saldo",
};

/**
 * @param {Array<{etiqueta:string, institucion?:string|null}>} tarjetas  las VIVAS (leerTarjetas)
 * @param {Array} aserciones  `leerAserciones`
 * @param {{estadoVigente:(sha:string)=>boolean}} opts  OBLIGATORIO
 * @returns {Map<string, {ok:boolean, motivo:string|null, institucion:string|null, ultima:object|null, serie:object[]}>}
 */
export function unionTarjetasAserciones(tarjetas = [], aserciones = [], { estadoVigente } = {}) {
  if (typeof estadoVigente !== "function") {
    throw new Error("unionTarjetasAserciones: estadoVigente(sha) es obligatorio — un estado retirado no es una medición");
  }
  const porClave = new Map();
  for (const t of tarjetas) {
    const k = claveDeInstitucion(t?.institucion);
    if (k) porClave.set(k, (porClave.get(k) ?? 0) + 1);
  }
  const seriePorClave = new Map();
  for (const a of aserciones) {
    if (!estadoVigente(a.origen_sha256)) continue;
    const k = claveDeInstitucion(a.institucion);
    if (!seriePorClave.has(k)) seriePorClave.set(k, []);
    seriePorClave.get(k).push(a);
  }
  for (const serie of seriePorClave.values()) serie.sort((x, y) => String(x.periodo).localeCompare(String(y.periodo)));

  const out = new Map();
  for (const t of tarjetas) {
    const k = claveDeInstitucion(t?.institucion);
    const base = { institucion: t?.institucion ?? null, ultima: null, serie: [] };
    if (!k) { out.set(t.etiqueta, { ...base, ok: false, motivo: "sin-institucion" }); continue; }
    if (porClave.get(k) > 1) { out.set(t.etiqueta, { ...base, ok: false, motivo: "institucion-ambigua" }); continue; }
    const serie = seriePorClave.get(k) ?? [];
    if (!serie.length) { out.set(t.etiqueta, { ...base, ok: false, motivo: "sin-asercion" }); continue; }
    out.set(t.etiqueta, { ...base, ok: true, motivo: null, ultima: serie[serie.length - 1], serie });
  }
  return out;
}

/**
 * El diferido MEDIDO por tarjeta, a partir de la unión: `saldo_a_meses_centavos` de la aserción
 * MÁS RECIENTE de su carpeta, con fuente `estado-de-cuenta`. Un NULL ahí NO es cero —el perfil
 * no lee a-meses o el mes no lo imprimió—: la tarjeta queda fuera del mapa y su pago de corte se
 * NIEGA (`diferido-no-medido`), nunca cae al saldo entero.
 */
export function diferidoPorEtiquetaDesdeUnion(union) {
  const out = {};
  for (const [etiqueta, u] of union) {
    if (u.ok && Number.isFinite(u.ultima?.saldo_a_meses_centavos)) {
      out[etiqueta] = { centavos: u.ultima.saldo_a_meses_centavos, fuente: "estado-de-cuenta" };
    }
  }
  return out;
}

/**
 * Separa la deuda TOTAL de lo que vence en el corte VIGENTE de una tarjeta.
 *
 * FAIL-CLOSED EN LAS CUATRO DIRECCIONES, y ninguna cae al saldo entero:
 *   · saldo no numérico ⇒ no hay ni total (SPEC-finanzas§signo-del-saldo: un saldo sin
 *     dato NO es cero, y acá tampoco es «se paga todo»);
 *   · saldo ≤ 0 ⇒ no hay nada que pagar, y el SIGNO se conserva en el total (un saldo a
 *     favor es plata que el banco te debe, no deuda del mismo tamaño);
 *   · diferido ausente ⇒ el pago del corte se NIEGA. Es la negativa que sostiene todo el
 *     módulo: sin medir el diferido, «lo que vence» y «lo que debés» son indistinguibles;
 *   · diferido > saldo ⇒ se NIEGA en vez de acotar en cero. Acotar diría que el corte sale
 *     gratis, que es el error en la dirección tranquilizadora (misma decisión que
 *     `reduccion-vida-excede-vida` en `proyeccion.mjs`).
 *
 * @param {{etiqueta?:string, saldo_centavos?:number}} t
 * @param {{centavos:number, fuente:string}|null} diferido
 */
export function pagoDelCorte(t, diferido = null) {
  const saldo = t?.saldo_centavos;
  const base = {
    etiqueta: t?.etiqueta ?? null,
    deuda_total_centavos: null,
    diferido_centavos: null,
    diferido_fuente: null,
    pago_corte_centavos: null,
  };
  if (!Number.isFinite(saldo)) return { ...base, ok: false, motivo: "sin-saldo-numerico" };
  if (saldo <= 0) {
    return { ...base, deuda_total_centavos: saldo, pago_corte_centavos: 0, ok: true, motivo: "sin-deuda" };
  }
  const conTotal = { ...base, deuda_total_centavos: saldo };
  if (diferido == null) return { ...conTotal, ok: false, motivo: "diferido-no-medido" };
  if (!FUENTES_DE_DIFERIDO.includes(diferido.fuente)) {
    return { ...conTotal, ok: false, motivo: "diferido-sin-fuente" };
  }
  const d = diferido.centavos;
  if (!Number.isFinite(d) || d < 0) return { ...conTotal, ok: false, motivo: "diferido-invalido" };
  const conDiferido = { ...conTotal, diferido_centavos: d, diferido_fuente: diferido.fuente };
  if (d > saldo) return { ...conDiferido, ok: false, motivo: "diferido-excede-saldo" };
  return {
    ...conDiferido,
    pago_corte_centavos: saldo - d,
    ok: true,
    motivo: d === 0 ? "sin-msi-medido" : "diferido-medido",
  };
}

/**
 * Los vencimientos de UNA tarjeta dentro de `[hoy, hasta]`, con su monto cuando se puede.
 *
 * EL PRIMER CICLO ES EL ÚNICO CON MONTO DERIVABLE, y eso es un hecho, no una limitación
 * perezosa: el saldo del modelo es el de HOY, así que sólo describe el corte vigente. Para
 * los ciclos siguientes el monto depende de lo que todavía no se gastó, y el único pedazo
 * conocible es la PARCIALIDAD ya comprometida — que entra DECLARADA
 * (`parcialidad_centavos`) o no entra. Inventar «el mismo monto otra vez» sería repetir
 * hoy en noviembre.
 */
export function cortesDeTarjeta(t, { hoy, hasta, diferido = null, parcialidad = null, pagado = 0 } = {}) {
  const dia = diaDePago(t?.pago);
  if (dia == null) return [];
  const fechas = ocurrenciasDeDiaDelMes(dia, hoy, hasta);
  const vigente = pagoDelCorte(t, diferido);
  // «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho): lo marcado que la deuda del modelo todavía no trae
  // baja el corte VIGENTE — todo pago marcado es de hoy o antes, así que cae en un vencimiento ≤ el
  // vigente. Pendiente = max(0, corte − pagado): pagar de más no vuelve negativo lo que se debe
  // pagar. El corte bruto viaja al lado, dicho.
  const pagadoC = Number.isInteger(pagado) && pagado > 0 ? pagado : 0;
  return fechas.map((fecha, i) => {
    const comun = {
      fecha,
      mes: fecha.slice(0, 7),
      entidad: "tarjeta",
      etiqueta: t.etiqueta,
      ciclo: i + 1,
      vigente: i === 0,
      deuda_total_centavos: vigente.deuda_total_centavos,
      diferido_centavos: vigente.diferido_centavos,
      diferido_fuente: vigente.diferido_fuente,
    };
    if (i === 0) {
      const bruto = vigente.pago_corte_centavos;
      return {
        ...comun, pago_bruto_centavos: bruto, pagado_centavos: pagadoC,
        pago_centavos: bruto == null ? null : Math.max(0, bruto - pagadoC), ok: vigente.ok, motivo: vigente.motivo,
      };
    }
    if (Number.isFinite(parcialidad) && parcialidad >= 0) {
      return { ...comun, pago_centavos: parcialidad, ok: true, motivo: "parcialidad-declarada" };
    }
    return { ...comun, pago_centavos: null, ok: false, motivo: "corte-futuro-sin-medir" };
  });
}

/**
 * Los vencimientos de UN préstamo con día de pago dentro de `[hoy, hasta]` (D4, migración 0040).
 *
 * A DIFERENCIA DE LA TARJETA, todos los ciclos llevan monto: la mensualidad de un préstamo está
 * PROGRAMADA (saldo, plazo y tasa la fijan; `normalizarCompromisos` la calcula UNA vez y entra
 * acá por `mensualidad`), no depende de lo que todavía no se gastó. Los vencimientos se cortan
 * en `restantes`: después del último pago no vence nada. Sin mensualidad calculable el
 * vencimiento EXISTE igual (es un hecho del calendario) y su monto se NIEGA
 * (`prestamo-sin-mensualidad`): la ventana queda `exigido-incompleto`, jamás un cero.
 *
 * «YA LO PAGUÉ» (SPEC-finanzas§pago-hecho-2: con día, el préstamo pasa a la regla de la
 * tarjeta): `pagadoPorFecha` (fecha del vencimiento → centavos) baja el vencimiento al que el
 * pago se atribuyó, con piso 0. Lo arma `efectosDePagos`; acá sólo se resta.
 *
 * @param {{etiqueta:string, dia_pago?:number|null}} p
 * @param {{hoy?:string, hasta?:string, mensualidad?:{centavos:number|null, restantes:number|null}|null, pagadoPorFecha?:Record<string,number>}} [opts]
 */
export function cortesDePrestamo(p, { hoy, hasta, mensualidad = null, pagadoPorFecha = {} } = {}) {
  const dia = diaDePago(p?.dia_pago);
  if (dia == null) return [];
  let fechas = ocurrenciasDeDiaDelMes(dia, hoy, hasta);
  const restantes = mensualidad?.restantes;
  if (Number.isInteger(restantes) && restantes >= 0) fechas = fechas.slice(0, restantes);
  const bruto = Number.isInteger(mensualidad?.centavos) && mensualidad.centavos >= 0 ? mensualidad.centavos : null;
  return fechas.map((fecha, i) => {
    const pagado = Number.isInteger(pagadoPorFecha[fecha]) && pagadoPorFecha[fecha] > 0 ? pagadoPorFecha[fecha] : 0;
    return {
      fecha,
      mes: fecha.slice(0, 7),
      entidad: "prestamo",
      etiqueta: p.etiqueta,
      ciclo: i + 1,
      vigente: i === 0,
      pago_bruto_centavos: bruto,
      pagado_centavos: pagado,
      pago_centavos: bruto == null ? null : Math.max(0, bruto - pagado),
      ok: bruto != null,
      motivo: bruto == null ? "prestamo-sin-mensualidad" : "mensualidad-programada",
    };
  });
}

/**
 * `{etiqueta: {centavos, restantes}}` para `planDeCortes`, desde la salida de
 * `normalizarCompromisos` (compromisos.mjs): la MISMA mensualidad que los compromisos, y la de un
 * préstamo sin horizonte (su contador no se pudo anclar) conserva su monto sin cortar sus
 * vencimientos. UNA traducción para el `ModeloPagos` y `calendario-pagos --cortes`.
 */
export function mensualidadDeCortesDesde(rComp) {
  const out = {};
  for (const c of [...(rComp?.compromisos ?? []), ...(rComp?.sinHorizonte ?? [])]) {
    if (c.origen !== "prestamo") continue;
    out[c.etiqueta] = {
      centavos: Number.isInteger(c.mensual_centavos) ? c.mensual_centavos : null,
      restantes: Number.isInteger(c.restantes) ? c.restantes : null,
    };
  }
  return out;
}

/**
 * Deudas que el modelo NO puede poner en ninguna fecha. Se NOMBRAN, no se omiten.
 *
 * FAIL-CLOSED HACIA LO DECLARADO (la decisión de `rastroDeRetirada`, no la de
 * `marcaDeHueco`): acá el hueco EXISTE y callarlo hace que una ventana verde se lea como
 * completa. La cura no es adivinarles una fecha: es decir qué dato haría falta.
 */
export function deudasSinFecha({ tarjetas = [], prestamos = [] } = {}) {
  const out = [];
  for (const t of tarjetas) {
    if (diaDePago(t?.pago) == null) {
      out.push({ entidad: "tarjeta", etiqueta: t?.etiqueta ?? null, motivo: "tarjeta-sin-dia-de-pago" });
    }
  }
  // Un préstamo SIN `dia_pago` (D4: la columna es nullable) no recibe uno inventado: sale
  // nombrado, con su motivo, y el alcance del plan queda PARCIAL mientras exista. Con día entra
  // a sus ventanas (`cortesDePrestamo`) y deja de estar acá.
  for (const p of prestamos) {
    if (diaDePago(p?.dia_pago) == null) {
      out.push({ entidad: "prestamo", etiqueta: p?.etiqueta ?? null, motivo: "prestamo-sin-dia-de-pago" });
    }
  }
  return out;
}

/**
 * LAS PRIMAS de los seguros contratados que vencen en `[hoy, hasta]`, con su FECHA
 * (SPEC-finanzas§documentos-6, PR 5). Las fechas las da `vencimientosDePrima` (el único dueño).
 *
 * UNA PRIMA ES NECESARIO, NO DEUDA, y por eso NO entra a `planDeCortes` ni a lo exigido de ninguna
 * ventana (decisión del capitán 2026-10-08, «prima-en-lo-exigido» = (b)). Su razón, textual:
 * «usualmente pago la prima con tarjeta de crédito» — pagada así, lo exigido ya la ve como deuda de
 * esa tarjeta, y sumarla aparte la contaría dos veces. Pagada de otra forma, es un fijo más, y lo
 * disponible ya descuenta los fijos (FC-039). Las dos superficies (`calendario-pagos --cortes` y la
 * agenda del `ModeloPagos`) la DIBUJAN con su fecha y no la suman.
 *
 * GATEADA por `compromisos:seguros` (prima + periodicidad verificadas contra la póliza), POR
 * póliza: sin compuerta confiable el renglón existe con su fecha y su monto se calla
 * (`prima-sin-verificar`). Lo que no se puede fechar sale NOMBRADO en `sin_fecha` (`seguro-*`).
 *
 * @param {object} [p]
 * @param {Array} [p.seguros]  filas de `seguro` (leerSeguros)
 * @param {string} [p.hoy]
 * @param {string} [p.hasta]
 * @param {Array} [p.estados]  `estadoDeEntidad("seguro", seguros, idx, hoy)`
 */
export function primasDeSeguros({ seguros = [], hoy, hasta, estados = [] } = {}) {
  const primas = [];
  const sinFecha = [];
  if (!esFecha(hoy) || !esFecha(hasta) || hasta < hoy) return { primas, sin_fecha: sinFecha };
  for (const s of seguros) {
    // Una AUSENCIA declarada (`no-contratado`/`cancelado`) no tiene recibo: no está ni sin fecha.
    if (s?.estado !== "contratado") continue;
    const v = vencimientosDePrima(s);
    if (!v.ok) {
      sinFecha.push({ entidad: "seguro", etiqueta: s.etiqueta, motivo: SIN_FECHA_DE_PRIMA[v.motivo] ?? "seguro-sin-vigencia" });
      continue;
    }
    const compuerta = estadoDeConfianza(confianzaDeSalida("compromisos:seguros", { seguro: estados.filter((e) => e.etiqueta === s.etiqueta) }));
    const confiable = compuerta === "confiable";
    for (const x of v.vencimientos) {
      if (x.fecha < hoy || x.fecha > hasta) continue;
      primas.push({
        fecha: x.fecha,
        mes: x.fecha.slice(0, 7),
        entidad: "seguro",
        etiqueta: s.etiqueta,
        compuerta,
        prima_centavos: confiable ? x.centavos : null,
        motivo: confiable ? "prima-de-poliza" : "prima-sin-verificar",
      });
    }
  }
  primas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.etiqueta.localeCompare(b.etiqueta));
  return { primas, sin_fecha: sinFecha };
}

/**
 * Agrupa los cortes en VENTANAS (por default, el mes calendario del vencimiento) y dicta
 * el veredicto de cupo de cada una.
 *
 * `disponiblePorMes` entra DECLARADO: `{ "AAAA-MM": centavos }`. Un mes sin entrada no cae
 * a cero — cae a `sin-disponible-declarado`, que es un tercer estado, no un cero mudo.
 */
export function ventanasDeCortes(cortes, { desde, hasta, disponiblePorMes = {}, pagadoPorMes = {} } = {}) {
  const meses = mesesEntre(String(desde || "").slice(0, 7), String(hasta || "").slice(0, 7));
  const porMes = new Map(meses.map((m) => [m, []]));
  const huerfanos = [];
  for (const c of cortes) {
    if (porMes.has(c.mes)) porMes.get(c.mes).push(c);
    else huerfanos.push(c);
  }
  const ventanas = meses.map((mes) => {
    const dentro = porMes.get(mes).slice().sort((a, b) => a.fecha.localeCompare(b.fecha) || a.etiqueta.localeCompare(b.etiqueta));
    const ciegos = dentro.filter((c) => c.pago_centavos == null);
    const exigido = dentro.reduce((s, c) => s + (c.pago_centavos ?? 0), 0);
    const disp = disponiblePorMes[mes];
    const hayDisp = Number.isFinite(disp);
    // LO QUE YA SALIÓ ESTE MES (SPEC-finanzas§pago-hecho): sale de lo disponible y el veredicto se
    // juzga sobre lo que QUEDA, contra lo exigido ya PENDIENTE. Pagar con lo que hay no cambia si
    // cabe: baja los dos lados (E − P ≤ D − P ⟺ E ≤ D) — por eso se resta de los dos, una vez.
    const pagado = Number.isInteger(pagadoPorMes[mes]) && pagadoPorMes[mes] > 0 ? pagadoPorMes[mes] : 0;
    const queda = hayDisp ? disp - pagado : null;
    let cabe = null, motivo, faltante = null, holgura = null;
    if (ciegos.length) motivo = "exigido-incompleto";
    else if (!hayDisp) motivo = "sin-disponible-declarado";
    else {
      cabe = exigido <= queda;
      motivo = cabe ? "cabe" : "no-cabe";
      faltante = cabe ? 0 : exigido - queda;
      holgura = cabe ? queda - exigido : 0;
    }
    return {
      mes,
      cortes: dentro,
      n_cortes: dentro.length,
      // PARCIAL cuando hay ciegos: una suma que no cubre su propia lista no es el total.
      exigido_centavos: ciegos.length ? null : exigido,
      exigido_parcial_centavos: ciegos.length ? exigido : null,
      n_ciegos: ciegos.length,
      ciegos: ciegos.map((c) => ({ entidad: c.entidad, etiqueta: c.etiqueta, fecha: c.fecha, motivo: c.motivo })),
      disponible_centavos: hayDisp ? disp : null,
      pagado_centavos: pagado,
      queda_centavos: queda,
      cabe,
      motivo,
      faltante_centavos: faltante,
      holgura_centavos: holgura,
    };
  });
  return { ventanas, huerfanos };
}

/**
 * El plan por corte, completo. COMPONE: las fechas salen de `proximoDiaDelMes`
 * (`tarjetas.mjs`), la separación total/corte de `pagoDelCorte`, el cupo de
 * `ventanasDeCortes`. Acá no se calcula nada nuevo y no se decide ningún ORDEN.
 *
 * `diferidoPorEtiqueta`:   `{ etiqueta: {centavos, fuente} }`
 * `parcialidadPorEtiqueta`: `{ etiqueta: centavos }` — ciclos posteriores al vigente.
 * `disponiblePorMes`:      `{ "AAAA-MM": centavos }` — DECLARADO, jamás derivado.
 * `pagadoCortePorEtiqueta`: `{ etiqueta: centavos }` — lo marcado «ya lo pagué» que la deuda del
 *                          modelo todavía no trae: baja el corte VIGENTE de esa tarjeta.
 * `pagadoPorMes`:          `{ "AAAA-MM": centavos }` — lo marcado que salió de lo disponible de
 *                          ese mes. Los dos los arma `efectosDePagos` (pago-hecho.mjs): la REGLA
 *                          de qué se resta vive allá; la RESTA vive acá, una vez.
 * `mensualidadPorPrestamo`: `{ etiqueta: {centavos, restantes} }` — la mensualidad PROGRAMADA de
 *                          cada préstamo (`normalizarCompromisos`); sólo la leen los que tienen
 *                          `dia_pago` (D4). Sin entrada, sus vencimientos salen sin monto.
 * `pagadoVencimientoPorPrestamo`: `{ etiqueta: { "AAAA-MM-DD": centavos } }` — lo marcado de un
 *                          préstamo con día, por el vencimiento al que se atribuyó (`efectosDePagos`).
 *
 * @param {{ tarjetas?: any[], prestamos?: any[], hoy?: string, hasta?: string, diferidoPorEtiqueta?: Record<string, any>,
 *   parcialidadPorEtiqueta?: Record<string, any>, disponiblePorMes?: Record<string, any>, pagadoCortePorEtiqueta?: Record<string, number>,
 *   pagadoPorMes?: Record<string, number>, mensualidadPorPrestamo?: Record<string, any>,
 *   pagadoVencimientoPorPrestamo?: Record<string, Record<string, number>> }} [p]
 */
export function planDeCortes({
  tarjetas = [], prestamos = [], hoy, hasta,
  diferidoPorEtiqueta = {}, parcialidadPorEtiqueta = {}, disponiblePorMes = {},
  pagadoCortePorEtiqueta = {}, pagadoPorMes = {},
  mensualidadPorPrestamo = {}, pagadoVencimientoPorPrestamo = {},
} = {}) {
  if (!esFecha(hoy) || !esFecha(hasta) || hasta < hoy) {
    return { ok: false, motivo: "rango-invalido", hoy, hasta, cortes: [], ventanas: [], huerfanos: [], alcance: null, resumen: null };
  }
  const cortes = [
    ...tarjetas.flatMap((t) => cortesDeTarjeta(t, {
      hoy, hasta,
      diferido: diferidoPorEtiqueta[t.etiqueta] ?? null,
      parcialidad: parcialidadPorEtiqueta[t.etiqueta] ?? null,
      pagado: pagadoCortePorEtiqueta[t.etiqueta] ?? 0,
    })),
    ...prestamos.flatMap((p) => cortesDePrestamo(p, {
      hoy, hasta,
      mensualidad: mensualidadPorPrestamo[p.etiqueta] ?? null,
      pagadoPorFecha: pagadoVencimientoPorPrestamo[p.etiqueta] ?? {},
    })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.etiqueta.localeCompare(b.etiqueta) || a.entidad.localeCompare(b.entidad));

  const sinFecha = deudasSinFecha({ tarjetas, prestamos });
  const { ventanas, huerfanos } = ventanasDeCortes(cortes, { desde: hoy, hasta, disponiblePorMes, pagadoPorMes });

  // EL ALCANCE SE ESTAMPA EN CADA VENTANA, no sólo en el resumen: el veredicto y la razón
  // por la que puede ser incompleto se leen juntos o no se leen. Un `cabe:true` suelto al
  // lado de una deuda sin fecha es un verde liso sobre una suma que no la incluye.
  const alcance = { completo: sinFecha.length === 0, sin_fecha: sinFecha, n_sin_fecha: sinFecha.length };
  for (const v of ventanas) v.alcance_completo = alcance.completo;

  // LA DEUDA TOTAL SE CUENTA POR TARJETA, NO POR CORTE: una tarjeta con dos vencimientos
  // en el horizonte aparece dos veces en `cortes` y su saldo sigue siendo uno. Los números del
  // resumen son DE TARJETAS (así se rotulan): un vencimiento de préstamo pesa en su ventana, no
  // en la deuda total de tarjetas ni en «a pagar en el corte vigente».
  const vigentes = cortes.filter((c) => c.vigente && c.entidad === "tarjeta");
  const sinTotal = vigentes.filter((c) => c.deuda_total_centavos == null);
  const sinPago = vigentes.filter((c) => c.pago_centavos == null);
  const resumen = {
    n_cortes: cortes.length,
    n_ventanas: ventanas.length,
    n_no_caben: ventanas.filter((v) => v.cabe === false).length,
    n_sin_veredicto: ventanas.filter((v) => v.cabe === null).length,
    n_tarjetas_con_fecha: vigentes.length,
    n_prestamos_con_fecha: new Set(cortes.filter((c) => c.entidad === "prestamo").map((c) => c.etiqueta)).size,
    // Los dos números que la doctrina obliga a separar, cada uno con su denominador:
    // una cifra que calla cuántas filas no pudo sumar se lee como si las tuviera todas.
    deuda_total_centavos: sinTotal.length ? null : vigentes.reduce((s, c) => s + c.deuda_total_centavos, 0),
    n_sin_deuda_total: sinTotal.length,
    exigido_vigente_centavos: sinPago.length ? null : vigentes.reduce((s, c) => s + c.pago_centavos, 0),
    // Lo marcado como pagado que bajó los cortes vigentes (declarado, SPEC-finanzas§pago-hecho).
    pagado_vigente_centavos: vigentes.reduce((s, c) => s + (c.pagado_centavos ?? 0), 0),
    n_sin_pago_de_corte: sinPago.length,
    diferido_centavos: vigentes.reduce((s, c) => s + (c.diferido_centavos ?? 0), 0),
    n_sin_diferido_medido: vigentes.filter((c) => c.diferido_centavos == null).length,
    n_sin_fecha: sinFecha.length,
    n_huerfanos: huerfanos.length,
  };
  return { ok: true, motivo: null, hoy, hasta, cortes, ventanas, huerfanos, alcance, resumen };
}
