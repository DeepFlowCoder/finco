// tarjetas — calendario de corte/pago y orden de payoff
// (SPEC-finanzas§calendario-pagos + SPEC-finanzas§estrategia-deuda).
//
// Funciones PURAS: `hoy` entra como string `YYYY-MM-DD`, nunca se lee el reloj acá.
// Eso las hace testeables sin congelar el tiempo y reproducibles año tras año.
//
// EL SISTEMA SEÑALA; EL TITULAR DECIDE (§1). Acá NO se paga nada, no se mueve dinero,
// no se recomienda un monto: se ordenan vencimientos y se comparan dos estrategias
// declaradas. La ejecución es del titular.
//
// LEAK RULE: estas funciones devuelven la estructura CON montos (el CLI decide qué
// mostrar). El CLI reporta días, etiquetas, posiciones y PORCENTAJES por default;
// los pesos son opt-in con --montos, a la terminal del titular.

/** Días del mes, respetando bisiestos. */
export function diasEnMes(anio, mes) {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

const iso = (a, m, d) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

/**
 * Próxima ocurrencia de un DÍA DEL MES en o después de `desde`.
 * Un día 31 en un mes de 30 se ancla al último día real (no se salta el mes):
 * el banco cobra igual, así que saltarlo sería perder el vencimiento.
 */
export function proximoDiaDelMes(dia, desde) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(desde || ""));
  if (!m) return null;
  const d = Number(dia);
  if (!Number.isInteger(d) || d < 1 || d > 31) return null;
  let [a, mes, hoyD] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const enEsteMes = Math.min(d, diasEnMes(a, mes));
  if (enEsteMes >= hoyD) return iso(a, mes, enEsteMes);
  mes += 1;
  if (mes === 13) { mes = 1; a += 1; }
  return iso(a, mes, Math.min(d, diasEnMes(a, mes)));
}

/** Días calendario entre dos fechas ISO (b − a). */
export function diasEntre(a, b) {
  const p = (s) => Date.UTC(...String(s).split("-").map((x, i) => (i === 1 ? Number(x) - 1 : Number(x))));
  return Math.round((p(b) - p(a)) / 86400000);
}

/**
 * % de línea usada. Devuelve null si no hay límite (no se inventa un denominador).
 *
 * SIGNO: un saldo <= 0 es 0% de uso, no `abs(saldo)/limite`. Acá había un `Math.abs`
 * que le calculaba utilización a una tarjeta con SALDO A FAVOR — reportaba que estabas
 * usando línea de crédito en una tarjeta donde el banco te debe a vos. El `abs` no
 * arreglaba un caso: tapaba una anomalía de signo y la hacía indistinguible de deuda.
 */
export function utilizacion(t) {
  if (!Number.isFinite(t?.saldo_centavos) || !Number.isFinite(t?.limite_centavos) || t.limite_centavos <= 0) return null;
  if (t.saldo_centavos <= 0) return 0;
  return (t.saldo_centavos / t.limite_centavos) * 100;
}

/** Tasa declarada (texto en el modelo) → número, o null. Acepta "36", "36%", "36.5 %". */
export function tasaNumerica(tasa) {
  if (tasa == null) return null;
  const m = /(-?\d+(?:\.\d+)?)/.exec(String(tasa).replace(",", "."));
  return m ? Number(m[1]) : null;
}

/** Última vez que cayó `dia` ESTRICTAMENTE antes de `fecha`. Null si no se puede. */
export function ultimoDiaDelMesAntesDe(dia, fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fecha || ""));
  const d = Number(dia);
  if (!m || !Number.isInteger(d) || d < 1 || d > 31) return null;
  let [a, mes, hastaD] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const enEsteMes = Math.min(d, diasEnMes(a, mes));
  if (enEsteMes < hastaD) return iso(a, mes, enEsteMes);
  mes -= 1;
  if (mes === 0) { mes = 12; a -= 1; }
  return iso(a, mes, Math.min(d, diasEnMes(a, mes)));
}

/**
 * Ciclo vigente de una tarjeta respecto de `hoy`.
 *
 * LA PRÓXIMA FECHA DE PAGO ES, SIMPLEMENTE, LA PRÓXIMA VEZ QUE CAIGA EL DÍA DE PAGO.
 * No hay más regla que esa. La versión anterior tenía una corrección extra —"si el día
 * de pago es menor o igual al de corte, pertenece al mes siguiente"— y esa corrección
 * ATRASABA un vencimiento un mes entero justo en el patrón mexicano más común
 * (corte 19 → pago 10). MEDIDO: corte 19 / pago 10 / hoy 2026-08-08 devolvía
 * "pago: 2026-09-10, faltan 33 días" cuando el pago real era el 2026-08-10, en 2 días.
 * Un calendario que dice "no vence nada" 48 horas antes de un vencimiento es peor que
 * no tener calendario, porque se le cree.
 *
 * De dónde salía el error: confundir DOS preguntas distintas. "¿Qué corte paga esta
 * fecha?" (el corte anterior, no el próximo) y "¿cuándo es el próximo pago?" (la
 * próxima vez que caiga el día). La primera se responde ahora en `corteQuePaga`, que
 * es donde esa relación sí importa — no adentro de la fecha de vencimiento.
 */
export function cicloDeTarjeta(t, hoy) {
  const proximoCorte = proximoDiaDelMes(t.corte, hoy);
  if (!proximoCorte) return null;
  const proximoPago = proximoDiaDelMes(t.pago, hoy);
  return {
    etiqueta: t.etiqueta,
    corte: Number(t.corte),
    pago: Number(t.pago),
    proximoCorte,
    proximoPago,
    // El corte que ESE pago liquida: el último que cayó antes de la fecha límite.
    corteQuePaga: proximoPago ? ultimoDiaDelMesAntesDe(t.corte, proximoPago) : null,
    diasACorte: diasEntre(hoy, proximoCorte),
    diasAPago: proximoPago ? diasEntre(hoy, proximoPago) : null,
    utilizacion_pct: utilizacion(t),
    saldo_centavos: t.saldo_centavos ?? null,
  };
}

function addDias(fechaIso, n) {
  const [a, m, d] = fechaIso.split("-").map(Number);
  const t = new Date(Date.UTC(a, m - 1, d + n));
  return iso(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}

/** Calendario ordenado por urgencia de PAGO. `alertaDias` marca lo inminente. */
export function calendarioDePagos(tarjetas, hoy, { alertaDias = 7 } = {}) {
  const filas = tarjetas.map((t) => cicloDeTarjeta(t, hoy)).filter(Boolean)
    .map((c) => ({ ...c, alerta: c.diasAPago != null && c.diasAPago <= alertaDias }));
  filas.sort((a, b) => (a.diasAPago ?? 9e9) - (b.diasAPago ?? 9e9) || a.etiqueta.localeCompare(b.etiqueta));
  return { hoy, alertaDias, filas, n_alerta: filas.filter((f) => f.alerta).length };
}

/**
 * EXCEPCIÓN PRIORITARIA DEL ORDEN DE PAYOFF — la deuda MARCADA va PRIMERA.
 *
 * GO del capitán 2026-09-20 (textual: «la regla del préstamo familiar es que es
 * prioridad y quiero pagarlo en el menor tiempo posible»). La excepción está POR
 * ENCIMA del método: gane avalancha o bola de nieve, la deuda con PERSONAS sale
 * primero — no por su número, sino por ser deuda con personas.
 *
 * ENMIENDA DE MARCA CONCRETA: la excepción NO se deduce del tipo. Antes esta
 * función devolvía true para TODA fila `prestamo`, o sea priorizaba la CATEGORÍA
 * entera (incluido un préstamo comercial con tasa baja) y no la deuda concreta del
 * capitán. Hoy `prioritaria` es un hecho del DATO (columna `prestamo.prioritaria`,
 * marcada a propósito con `set-prestamo --prioritaria si`), y esta función sólo dice
 * si UNA fila concreta la lleva. Quién la tiene y si es ambigua lo resuelve
 * `ordenPayoff` sobre el conjunto.
 *
 * PUNTO DE ENTRADA ÚNICO: si la regla cambia, cambia ACÁ y en
 * SPEC-finanzas§estrategia-deuda, en ningún otro lado. Vive como función separada
 * para que la excepción sea legible y no se lea como un bug de ordenación.
 *
 * @param {{prioritaria?:boolean}} fila  fila normalizada del orden (tarjeta | prestamo)
 * @returns {boolean}
 */
export function excepcionPrioritaria(fila) {
  return fila?.prioritaria === true;
}

/**
 * Orden de payoff.
 *
 * POLÍTICA DECLARADA (SPEC-finanzas§estrategia-deuda, enmienda 2026-09-20 + enmienda de
 * marca concreta; GO del capitán, textual: «avalancha»): TODAS las deudas —tarjetas Y
 * préstamos— compiten por tasa entre sí, y por ENCIMA de ese orden la deuda MARCADA
 * como prioritaria va PRIMERA (`excepcionPrioritaria`: deuda con personas, no un número,
 * y marcada a propósito, no deducida del tipo).
 *
 * - `avalancha`   → tasa más alta primero (minimiza intereses pagados)
 * - `bola-de-nieve` → saldo más chico primero (maximiza hitos cerrados)
 * - `utilizacion` → % de línea usada, de mayor a menor
 *
 * Los tres métodos ordenan el MISMO universo (todas las deudas vivas), y la
 * excepción prioritaria se aplica sobre el resultado de cualquiera de ellos.
 * Devuelve AMBOS órdenes para comparar. El sistema señala; el titular decide.
 */
export function ordenPayoff(tarjetas, prestamos = [], metodo = "avalancha") {
  // SIGNO PRESERVADO. Antes acá había un `Math.abs`, y convertía un SALDO A FAVOR
  // (negativo: el banco te debe a vos) en deuda del mismo tamaño. La tarjeta entraba al
  // orden de payoff y el sistema recomendaba pagar algo que no se debe. Un `abs` sobre
  // un saldo no normaliza: destruye la única señal que distingue deber de que te deban.
  const norm = (t, tipo) => ({
    etiqueta: t.etiqueta, tipo,
    // SIGNO PRESERVADO y SIN COERCIÓN A CERO: un saldo no numérico NO es "saldo cero"
    // (SPEC-finanzas§signo-del-saldo). Acá había un `?? 0` que convertía una deuda SIN
    // saldo declarado en "ya la pagaste" y la sacaba del orden con motivo falso.
    saldo_centavos: tipo === "tarjeta" ? t.saldo_centavos : t.monto_centavos,
    tasa: tasaNumerica(t.tasa),
    utilizacion_pct: tipo === "tarjeta" ? utilizacion(t) : null,
    plazo: tipo === "prestamo" ? (t.plazo ?? null) : undefined,
    // LA MARCA ES UN HECHO DEL DATO, no del tipo: sólo un préstamo puede llevarla
    // (deuda con personas), y sólo cuando el capitán la marcó a propósito (0/1 en la
    // columna). Una tarjeta jamás la lleva.
    prioritaria: tipo === "prestamo" ? t.prioritaria === 1 : false,
  });

  // EXCLUSIÓN 1 — saldo cero NO es deuda. Ordenarla es peor que ignorarla: la bola de
  // nieve la corona #1 ("el saldo más chico primero") y recomienda pagar lo ya pagado.
  // EXCLUSIÓN 2 — saldo A FAVOR tampoco es deuda, y lleva motivo PROPIO: "ya la pagaste"
  // y "te deben dinero" son hechos distintos y el pie del tablero tiene que decir cuál.
  // EXCLUSIÓN 3 — saldo NO NUMÉRICO no es ninguna de las dos cosas: no se sabe si hay
  // deuda, así que NO se ordena y NO se rotula de saldada. Viaja en `sin_dato`, aparte.
  const todas = [...tarjetas.map((t) => norm(t, "tarjeta")), ...prestamos.map((p) => norm(p, "prestamo"))];
  const sinDato = todas.filter((f) => !Number.isFinite(f.saldo_centavos))
    .map((f) => ({ etiqueta: f.etiqueta, tipo: f.tipo, motivo: "sin-dato" }));
  const excluidas = todas.filter((f) => Number.isFinite(f.saldo_centavos) && f.saldo_centavos <= 0)
    .map((f) => ({
      etiqueta: f.etiqueta, tipo: f.tipo,
      motivo: f.saldo_centavos < 0 ? "saldo-a-favor" : "sin-saldo",
    }));
  const vivas = todas.filter((f) => Number.isFinite(f.saldo_centavos) && f.saldo_centavos > 0);

  // MÉTODO — ordena TODAS las deudas vivas juntas (enmienda 2026-09-20: el préstamo
  // ya no vive en una cola fija; compite por tasa como el resto, ver abajo).
  let orden;
  if (metodo === "bola-de-nieve") {
    orden = [...vivas].sort((a, b) => a.saldo_centavos - b.saldo_centavos || a.etiqueta.localeCompare(b.etiqueta));
  } else if (metodo === "utilizacion") {
    // Tercer orden: % de línea usada, de mayor a menor. No lo miran ni la avalancha ni
    // la bola de nieve, y es el único de los tres que descansa SÓLO en saldo y límite —
    // por eso puede ser confiable cuando las tasas no lo son.
    orden = [...vivas].sort((a, b) => (b.utilizacion_pct ?? -1) - (a.utilizacion_pct ?? -1) || a.etiqueta.localeCompare(b.etiqueta));
  } else if (metodo === "avalancha") {
    // tasa desconocida al final: no se le inventa una posición ventajosa
    orden = [...vivas].sort((a, b) => (b.tasa ?? -Infinity) - (a.tasa ?? -Infinity) || a.etiqueta.localeCompare(b.etiqueta));
  } else {
    return { ok: false, motivo: "metodo-desconocido" };
  }

  // EXCEPCIÓN PRIORITARIA por ENCIMA del método (GO del capitán 2026-09-20, enmienda de
  // marca concreta): la deuda MARCADA va PRIMERA, gane el método que gane. La marca se
  // resuelve sobre TODAS las deudas —es un hecho del dato, no del saldo— y la partición
  // del orden es ESTABLE: dentro de cada tramo se conserva lo que el método decidió.
  //
  // LOS DOS CASOS DEGENERADOS hablan, no callan:
  //   · CERO marcadas  ⇒ no se aplica la excepción a nadie, y `excepcion` lo dice.
  //   · MÁS de una     ⇒ contradicción del capitán: `ok:false` NOMBRADO, no se elige.
  const marcadas = todas.filter((f) => excepcionPrioritaria(f));
  if (marcadas.length > 1) {
    return { ok: false, motivo: "excepcion-ambigua", etiquetas: marcadas.map((f) => f.etiqueta), metodo };
  }
  const prioritaria = marcadas[0] ?? null;
  const tierExcepcion = prioritaria ? orden.filter((f) => f.etiqueta === prioritaria.etiqueta) : [];
  const tierResto = prioritaria ? orden.filter((f) => f.etiqueta !== prioritaria.etiqueta) : orden;
  const excepcion = prioritaria
    ? (tierExcepcion.length
        ? { aplicada: true, etiqueta: prioritaria.etiqueta, motivo: "aplicada" }
        : { aplicada: false, etiqueta: prioritaria.etiqueta, motivo: "marcada-excluida" })
    : { aplicada: false, etiqueta: null, motivo: "ninguna-marcada" };

  // GRUPO DE TASA — rank denso POR TRAMO, con OFFSET entre tramos para que los números
  // no colisionen (el tamGrupo de abajo cuenta por número). Dos deudas con la MISMA tasa
  // DENTRO del mismo tramo caen en el mismo grupo y la avalancha es INDIFERENTE entre
  // ellas. La excepción rompe la indiferencia ENTRE tramos: un préstamo y una tarjeta con
  // la misma tasa NO son intercambiables, así que no comparten grupo.
  const grupoDe = new Map();
  let offset = 0;
  for (const tier of [tierExcepcion, tierResto]) {
    const tasas = [...new Set(tier.map((f) => f.tasa))].sort((a, b) => (b ?? -Infinity) - (a ?? -Infinity));
    for (const f of tier) grupoDe.set(f, offset + tasas.indexOf(f.tasa) + 1);
    offset += tasas.length;
  }
  const filas = [...tierExcepcion, ...tierResto].map((f, i) => ({ ...f, posicion: i + 1, grupo_tasa: grupoDe.get(f) }));

  const tamGrupo = {};
  filas.forEach((f) => { if (f.grupo_tasa != null) tamGrupo[f.grupo_tasa] = (tamGrupo[f.grupo_tasa] || 0) + 1; });
  return {
    ok: true, metodo, filas, excluidas, sin_dato: sinDato,
    excepcion,
    empatadas: filas.filter((f) => f.grupo_tasa != null && tamGrupo[f.grupo_tasa] > 1).length,
    grupos_de_tasa: Object.keys(tamGrupo).length,
    politica: "avalancha sobre TODAS las deudas; la deuda MARCADA como prioritaria va PRIMERA por excepción declarada (SPEC-finanzas§estrategia-deuda, enmienda de marca concreta)",
    sin_tasa: filas.filter((f) => f.tasa == null).length,
  };
}

/**
 * Los dos métodos lado a lado.
 *
 * `n_difieren` cuenta TODO cambio de posición; `n_difieren_real` cuenta sólo los que
 * cruzan un GRUPO DE TASA. Un cambio dentro del mismo grupo NO es un desacuerdo entre
 * estrategias — es ruido de desempate, y presentarlo como decisión es inflar la elección.
 */
export function compararOrdenes(tarjetas, prestamos = []) {
  const av = ordenPayoff(tarjetas, prestamos, "avalancha");
  // La ambigüedad de la marca NO depende del método: si la avalancha la detecta, los tres
  // la tienen. Se propaga tal cual (ok:false + motivo + etiquetas) para que la superficie
  // la DIGA y no la resuelva por orden alfabético ni por ningún criterio inventado.
  if (!av.ok) return av;
  const bn = ordenPayoff(tarjetas, prestamos, "bola-de-nieve");
  const ut = ordenPayoff(tarjetas, prestamos, "utilizacion");
  const posUt = new Map(ut.filas.map((f) => [f.etiqueta, f.posicion]));
  const posBn = new Map(bn.filas.map((f) => [f.etiqueta, f.posicion]));
  // Grupo de tasa que ocupa CADA POSICIÓN en la avalancha. La pregunta correcta no es
  // "¿cambió de lugar?" sino "¿el lugar al que la manda la bola de nieve pertenece a otro
  // grupo de tasa?". Comparar el grupo de la deuda contra sí misma nunca da distinto.
  const grupoAvEnPos = av.filas.map((f) => f.grupo_tasa);
  const filas = av.filas.map((f) => {
    const pbn = posBn.get(f.etiqueta) ?? null;
    const grupoEnBn = pbn ? grupoAvEnPos[pbn - 1] : null;
    return {
      etiqueta: f.etiqueta, tipo: f.tipo, tasa: f.tasa,
      saldo_centavos: f.saldo_centavos, utilizacion_pct: f.utilizacion_pct,
      grupo_tasa: f.grupo_tasa,
      prioritaria: f.prioritaria,
      pos_avalancha: f.posicion, pos_bola_de_nieve: pbn, pos_utilizacion: posUt.get(f.etiqueta) ?? null,
      difiere: pbn !== f.posicion,
      // sólo es desacuerdo REAL si el movimiento la saca de su grupo de tasa
      difiere_real: pbn !== f.posicion && grupoEnBn !== f.grupo_tasa,
    };
  });
  return {
    ok: true,
    excepcion: av.excepcion,
    filas, excluidas: av.excluidas, sin_dato: av.sin_dato,
    coinciden: filas.every((f) => !f.difiere),
    n_difieren: filas.filter((f) => f.difiere).length,
    n_difieren_real: filas.filter((f) => f.difiere_real).length,
    empatadas: av.empatadas,
    grupos_de_tasa: av.grupos_de_tasa,
    sin_tasa: av.sin_tasa,
  };
}

/**
 * CUÁNTO DEBÉS EN TOTAL.
 *
 * Devuelve TRES números en vez de uno, a propósito:
 *
 *   - `deuda_centavos`      — la suma de lo que debés. Sólo saldos > 0.
 *   - `a_favor_centavos`    — lo que te deben a vos (saldos < 0), como positivo y APARTE.
 *   - `neto_centavos`       — deuda − a favor.
 *
 * Netear las dos cosas en un solo número haría que tu deuda dependa de un activo, y una
 * devolución de $X se leería igual que haber pagado $X de capital. No son lo mismo: una
 * la podés gastar, la otra ya no la debés. Es la misma razón por la que los asientos
 * `mecanica.*` se cuentan aparte del gasto en vez de mezclarse.
 *
 * `sin_dato` cuenta las deudas cuyo saldo no es un número finito. NUNCA se asumen cero:
 * si hay una sola, el total está INCOMPLETO y quien lo muestre tiene que decirlo. Un
 * total que se calla lo que no sabe es peor que no tener total.
 */
export function totalDeuda(tarjetas = [], prestamos = []) {
  const crudos = [
    ...tarjetas.map((t) => ({ etiqueta: t.etiqueta, tipo: "tarjeta", v: t.saldo_centavos })),
    ...prestamos.map((p) => ({ etiqueta: p.etiqueta, tipo: "prestamo", v: p.monto_centavos })),
  ];
  const sinDato = crudos.filter((x) => !Number.isFinite(x.v));
  const conDato = crudos.filter((x) => Number.isFinite(x.v));

  const deuda = conDato.filter((x) => x.v > 0);
  const aFavor = conDato.filter((x) => x.v < 0);
  const suma = (xs) => xs.reduce((a, x) => a + x.v, 0);
  const deuda_centavos = suma(deuda);
  // `|| 0` normaliza el -0 que produce negar una suma vacía. `-0 === 0` es true, pero
  // Object.is(-0, 0) es false, así que un -0 se filtra a JSON y a los tests como "-0".
  const a_favor_centavos = -suma(aFavor) || 0;

  return {
    deuda_centavos,
    a_favor_centavos,
    neto_centavos: deuda_centavos - a_favor_centavos,
    n_deudas: deuda.length,
    n_a_favor: aFavor.length,
    n_en_cero: conDato.filter((x) => x.v === 0).length,
    // el total es completo sólo si TODA deuda del modelo aportó un número
    completo: sinDato.length === 0,
    sin_dato: sinDato.map((x) => ({ etiqueta: x.etiqueta, tipo: x.tipo })),
    por_tipo: {
      tarjeta: suma(deuda.filter((x) => x.tipo === "tarjeta")),
      prestamo: suma(deuda.filter((x) => x.tipo === "prestamo")),
    },
  };
}
