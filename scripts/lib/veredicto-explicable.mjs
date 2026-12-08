// veredicto-explicable — SPEC-F2§B10: el veredicto `descuadre-explicable`.
//
// El residuo DIAGNOSTICADO (dirección + clase, §B5; localizado por oráculo, §B6) entra VISIBLE a
// §C1 en vez de bloquear todo el arco del 19-ago. NO es un perdón: es el descuadre con nombre,
// dirección y cota, a la vista, esperando su cura. Cuatro guardas CONJUNTIVAS; si alguna falla,
// el mes BLOQUEA (jamás se tipifica un descuadre mudo ni sobre una identidad rota).
//
// Núcleo PURO (estas funciones). El cableado —persistir el tipo junto a la aserción, que
// `evaluarAserciones` acepte el tipo estable, que `saldos`/checklist lo muestren, que §C1 lo
// ingiera— es integración sobre el ledger (la corre el titular en vivo). LEAK-SAFE: tipo/dirección/
// clase salen; el residual en centavos es INTERNO (se persiste, no se imprime sin --montos).

/**
 * SPEC-F1§A2 — QUÉ ECUACIÓN AFIRMA EL DOCUMENTO, según la convención de saldo de su perfil.
 *
 * Vocabulario CERRADO, el mismo que declara `convencionSaldo` (`pdf-estado.mjs`): no se estrena
 * una segunda forma de decir "esto es una tarjeta / esto es una cuenta". Cada entrada es la
 * ecuación en palabras (para el mensaje) y su RESIDUO (para la comprobación).
 *
 *  - `deuda` (tarjeta de crédito): `saldo_anterior − pagos + cargos + saldo_a_meses = saldo_cierre`.
 *  - `activo` (cuenta de captación): el extractor mapea `pagos ← DEPÓSITOS` y `cargos ← RETIROS`
 *    (`localizarTotalesSantanderDebito`), y el bloque imprime literalmente
 *    `SALDO INICIAL + DEPÓSITOS − RETIROS = SALDO FINAL`: los signos van AL REVÉS que en la deuda.
 *
 * Hasta el recibo 0121 había UNA sola ecuación —la de la tarjeta— aplicada a las dos. Sobre una
 * cuenta perfectamente consistente el residuo que medía era `−2 × (depósitos − retiros)`: verde
 * SÓLO si los depósitos igualaban a los retiros, o sea rojo estructural en todo mes con
 * movimiento. No bloqueaba de más por casualidad (el CLI ya rechazaba por el CUADRE), pero
 * emitía un motivo FALSO, y ese motivo se leyó como "el banco imprime totales inconsistentes".
 */
export const ECUACIONES = {
  deuda: {
    enPalabras: "saldo_anterior − pagos + cargos + saldo_a_meses = saldo_cierre",
    residuo: (t, aMeses) => t.saldo_anterior - t.pagos + t.cargos + aMeses - t.saldo_cierre,
  },
  activo: {
    enPalabras: "saldo_inicial + depósitos − retiros = saldo_final",
    residuo: (t) => t.saldo_anterior + t.pagos - t.cargos - t.saldo_cierre,
  },
};

/**
 * Guarda 1 — identidad interna del documento (la roca del recibo 0057): los totales impresos son
 * autoconsistentes, según LA ECUACIÓN DE SU CONVENCIÓN (arriba). Exacta por default (el residuo
 * vive en el cuadre movimientos↔totales, no acá).
 *
 * La convención es OBLIGATORIA y no tiene default: elegirle una al llamador es exactamente el
 * defecto que esta función tenía (asumía `deuda` para todo el mundo). Sin convención reconocida
 * se NIEGA con su propio motivo, no con el de una identidad rota.
 *
 * CUATRO fracasos, CUATRO motivos — no se comparten nombre a propósito (misma doctrina que
 * `localizarTotalesSantanderDebito`): "no sé qué ecuación aplicar", "el documento no entregó los
 * cuatro campos", "los cuatro campos no forman un bloque, así que no hay identidad que medir"
 * (§B11, recibo 0146) y "los cuatro campos están, forman bloque y NO cierran" son cosas distintas,
 * y sólo la última dice algo sobre el documento.
 *
 * SPEC-F2§D1 (recibo 0095) — `saldo_a_meses` es un componente de la DEUDA no-revolvente (BBVA);
 * sin él (null) la forma `deuda` degrada a la revolvente de siempre. En una cuenta de captación
 * ese término no existe: si aparece, se NIEGA nombrado en vez de ignorarlo en silencio.
 *
 * @param {object} totales  extraerTotales (saldo_anterior/pagos/cargos/saldo_cierre[/saldo_a_meses])
 * @param {{convencion:string, tolerancia?:number}} opciones  `convencion` = perfil.convencionSaldo
 * @returns {{verde:true, convencion:string} | {verde:false, motivo:string}}
 */
export function identidadInterna(totales, { convencion, tolerancia = 0 } = {}) {
  const ec = convencion != null ? ECUACIONES[convencion] : undefined;
  if (!ec) return { verde: false, motivo: "convencion-desconocida" };
  if (!totales) return { verde: false, motivo: "totales-incompletos" };
  // SPEC-F2§B10 (recibo 0130) — UN PERFIL PUEDE DECLARAR SU PROPIO BLOQUE, Y ENTONCES MANDA ESE.
  // Las cuatro claves de abajo son los operandos del CUADRE, y en algunos emisores salen de DOS
  // bloques distintos del documento (bbva: `cargos`/`pagos` del pie del detalle, los saldos del
  // resumen del periodo). Cuatro números que no forman un bloque NO son una identidad: la
  // ecuación de arriba mide entonces una coincidencia, verde cuando los dos bloques resultan
  // iguales y roja cuando no — y la roja sale como "el documento no cierra", que es una
  // afirmación FALSA sobre el banco. Medido sobre los 8 estados BBVA: la ecuación de los cuatro
  // cierra en 3 y el bloque que el propio documento imprime cierra en los OCHO.
  // La CLAVE presente es lo que declara el bloque; `null` es CIEGO (lo tiene y no se leyó), y
  // sin poder leerlo no se puede afirmar que el documento cierra ⇒ fail-closed.
  if ("resumen" in totales) {
    if (totales.resumen == null) return { verde: false, motivo: "resumen-no-legible" };
    const r = identidadDelResumen(totales.resumen, { tolerancia });
    return r.verde ? { verde: true, convencion } : r;
  }
  // SPEC-F2§B11 (recibo 0146) — EL TERCER CASO: operandos de DOS bloques y NINGÚN bloque de flujo
  // que juzgar. `resumen` cubre al emisor que IMPRIME su bloque (bbva §D1, hsbc §H1); acá el
  // documento no lo imprime —la portada de una tarjeta Santander lleva SALDOS, no un flujo con sus
  // componentes de cargo y sus pagos—, y sin embargo los cuatro operandos del cuadre salen de dos
  // sitios distintos: `cargos`/`pagos` del PIE del detalle y los saldos del RESUMEN del periodo.
  // La ecuación de arriba mide entonces lo mismo que medía en bbva antes de 0130: una
  // COINCIDENCIA. Su verde es casual y su rojo AFIRMA que el banco imprime totales inconsistentes
  // (el defecto del recibo 0121, y la acusación se emitió de verdad sobre tres estados reales).
  // No se mide, y NO MEDIR ES FAIL-CLOSED: sin identidad, §B10 no tipifica nada de este perfil ⇒
  // o el mes CUADRA EXACTO, o no entra. Estrechar, jamás aflojar.
  if (totales.operandos_de_dos_bloques === true) {
    return { verde: false, motivo: "operandos-de-dos-bloques" };
  }
  const { saldo_anterior, pagos, cargos, saldo_cierre } = totales;
  if ([saldo_anterior, pagos, cargos, saldo_cierre].some((v) => v == null || !Number.isFinite(v))) {
    return { verde: false, motivo: "totales-incompletos" };
  }
  const aMeses = Number.isFinite(totales.saldo_a_meses) ? totales.saldo_a_meses : 0;
  if (convencion === "activo" && Number.isFinite(totales.saldo_a_meses)) {
    return { verde: false, motivo: "saldo-a-meses-no-aplica-a-activo" };
  }
  if (Math.abs(ec.residuo(totales, aMeses)) > tolerancia) return { verde: false, motivo: "identidad-interna-rota" };
  return { verde: true, convencion };
}

/**
 * El booleano de siempre, encima de `identidadInterna`. UNA sola decisión, dos formas de pedirla:
 * quien sólo quiere saber si cierra usa ésta; quien tiene que DECIR por qué no, usa la de arriba.
 */
export function identidadInternaVerde(totales, opciones) {
  return identidadInterna(totales, opciones).verde;
}

/**
 * SPEC-F2§B10 (recibo 0130) — la identidad de un BLOQUE DE FLUJO declarado por el propio
 * documento. Genérica a propósito: es la forma CONDUSEF que ya describen §D1 (bbva) y §H1
 * (hsbc), no una ecuación de un emisor.
 *
 *   apertura + Σcomponentes − pagos = saldo_regular        (el periodo)
 *   saldo_regular + saldo_a_meses  = saldo_cierre          (el corte)
 *
 * DOS ecuaciones, DOS motivos: "el periodo no cierra" y "los dos saldos no suman el total" son
 * roturas distintas y sólo la primera dice algo del flujo. `saldo_a_meses` ausente ⇒ 0 y la
 * segunda degrada a la forma revolvente (misma doctrina que `ECUACIONES.deuda`).
 *
 * Σ SOBRE UNA LISTA, no sobre campos con nombre: los componentes de cargo se leen posicionalmente
 * (ver `leerResumenBBVA`) justamente para que un renglón nuevo del banco no rompa la identidad.
 */
export function identidadDelResumen(resumen, { tolerancia = 0 } = {}) {
  if (!resumen || !Array.isArray(resumen.cargos)) return { verde: false, motivo: "resumen-incompleto" };
  const campos = [resumen.anterior, resumen.pagos, resumen.saldo_regular, resumen.saldo_cierre, ...resumen.cargos];
  if (campos.some((v) => v == null || !Number.isFinite(v))) return { verde: false, motivo: "resumen-incompleto" };
  const suma = resumen.cargos.reduce((a, b) => a + b, 0);
  const aMeses = Number.isFinite(resumen.saldo_a_meses) ? resumen.saldo_a_meses : 0;
  if (Math.abs(resumen.anterior + suma - resumen.pagos - resumen.saldo_regular) > tolerancia) {
    return { verde: false, motivo: "identidad-interna-rota" };
  }
  if (Math.abs(resumen.saldo_regular + aMeses - resumen.saldo_cierre) > tolerancia) {
    return { verde: false, motivo: "saldos-del-bloque-no-suman" };
  }
  return { verde: true };
}

/**
 * SPEC-F2§B10 (recibo 0130) — ¿el PIE DEL DETALLE mide lo mismo que el RESUMEN DEL PERIODO?
 *
 * POR QUÉ IMPORTA, y por qué es una guarda y no un adorno. `descuadre-explicable` tipifica un
 * residuo LOCALIZADO: la clase sale de `diagnosticoDelReporte`, que compara Σdetalle contra
 * `cargos`/`pagos` — o sea contra el PIE. Si el pie y el resumen no miden el mismo alcance, esa
 * comparación no localiza nada CONTRA EL PIE. Tipificar ahí sería bendecir un descuadre que no se
 * diagnosticó, que es exactamente lo que §B10 dice que NO es.
 *
 * Y POR QUÉ NO CONCUERDAN — ya no es una incógnita, y el motivo lo DICE (la pregunta 1 que el
 * recibo 0130 dejó abierta del lado del pie). El pie (`TOTAL CARGOS`) totaliza SU TABLA ENTERA,
 * así que cuenta COMPLETA la compra nueva a meses del periodo; el bloque del periodo sólo cuenta
 * la PARCIALIDAD del mes, bajo su componente de capital a meses. Los dos miden alcances distintos
 * A PROPÓSITO: es contabilidad de diferimiento, no un banco que imprime totales inconsistentes.
 * MEDIDO 8 de 8 sobre los estados de bbva: la divergencia pie↔bloque del lado de los cargos iguala
 * EXACTAMENTE la Σ de los renglones «a N msi / a N meses» capturados, y es CERO en los meses sin
 * compra nueva a meses (bicondicional, no coincidencia).
 *
 * La guarda sigue siendo CORRECTA como freno y era IMPRECISA sólo como diagnóstico: el residuo
 * está localizado y el documento lo nombra, pero mientras nadie modele el diferimiento la
 * comparación contra el pie no sirve para tipificar. Por eso acá no se afloja NADA — ni la
 * tolerancia, ni el alcance—: lo único que cambió es lo que el motivo DICE.
 *
 * ⚠ EL ALCANCE DE ESTA EXPLICACIÓN, Y POR QUÉ LA GLOSA YA NO DICTAMINA (recibo 0206). Todo lo de
 * arriba describe la divergencia PIE↔BLOQUE, y nada más. La glosa cerraba afirmando «no daño de
 * lectura ni un documento inconsistente», que es un VEREDICTO SOBRE EL DOCUMENTO — y el
 * sub-chequeo no puede emitirlo: lo único que sabe es que, con alcances distintos, NO PUDO
 * LOCALIZAR el residuo contra el pie. «No lo pude ubicar» y «no lo hay» son la distinción
 * `ciego`/`vacía` de siempre, fundidas en una frase.
 *
 * NO ES TEÓRICO, Y ESTÁ MEDIDO (los 8 estados de bbva, 2026-09-24). ESTA GUARDA NO RECHAZA
 * NINGÚN MES: la divergencia pie↔bloque existe en CUATRO (2025-12, 2026-01, 2026-05, 2026-06) y
 * los cuatro entran `ok`, porque el gate a `ok` corre ANTES. A 2c sólo llega un mes que YA falló
 * el cuadre — hoy uno solo, 2026-04 —, y su residuo es OTRO y es INDEPENDIENTE: su detalle de
 * cargos excede el PIE (el lado pagos cuadra al centavo contra el pie), o sea en la dirección que
 * el diferimiento NO puede producir — el diferimiento deja al BLOQUE por debajo del pie, jamás al
 * pie por debajo del detalle. Tampoco lo iguala ningún subconjunto de los componentes del bloque,
 * y la extracción sale limpia (cero duplicados, cero omitidas, cero perdidas, cero fuera-de-detalle).
 * Ese residuo sigue SIN diagnosticar.
 *
 * O SEA QUE LA FRASE EXCULPATORIA SE LEÍA SOBRE EL MES EQUIVOCADO: absolvía al documento en la
 * única corrida donde el descuadre no está explicado. Dos lectores la creyeron y uno se la pasó
 * al capitán como hecho. Misma familia que 0121 (motivo falso), 0130 y 0133 (motivo verdadero y
 * vacío); acá el motivo era verdadero y decía DE MÁS.
 *
 * ESTA GUARDA NO PUEDE AFLOJAR NADA, y es por ÁLGEBRA, no por calibración. La condición vieja
 * era `residuo(cargos) == residuo(pagos)` (los dos lados de la ecuación de cuatro campos, que se
 * restan); la nueva es `residuo(cargos) == 0 ∧ residuo(pagos) == 0`. La nueva IMPLICA la vieja,
 * así que el conjunto de meses que pueden tipificarse sólo puede ENCOGER. De paso cierra el
 * hueco de los dos errores que se cancelan — el mismo que el recibo 0126 cerró en el árbitro.
 *
 * @returns {{concuerda:boolean, lados:string[]}}  `lados` = los que NO concuerdan.
 */
export function concordanciaConElPie(resumen, totales, { tolerancia = 0 } = {}) {
  if (!resumen || !totales) return { concuerda: false, lados: ["cargos", "pagos"] };
  const suma = resumen.cargos.reduce((a, b) => a + b, 0);
  const lados = [];
  if (!Number.isFinite(totales.cargos) || Math.abs(totales.cargos - suma) > tolerancia) lados.push("cargos");
  if (!Number.isFinite(totales.pagos) || Math.abs(totales.pagos - resumen.pagos) > tolerancia) lados.push("pagos");
  return { concuerda: lados.length === 0, lados };
}

/**
 * El veredicto de ingesta de §B10. Guardas conjuntivas, EN ORDEN (la 1 primero):
 *   1. identidad interna verde EN SU CONVENCIÓN (sin ella, nada se tipifica).
 *   2. si el cuadre movimientos↔totales YA cuadra ⇒ `ok` (no hay nada que tipificar).
 *   2b. convención `activo` ⇒ BLOQUEA nombrado: §B10 no tipifica una cuenta (ver abajo).
 *   2c. perfil con bloque propio: el PIE tiene que medir lo mismo que su resumen; si no
 *       concuerdan ⇒ BLOQUEA (contabilidad de diferimiento, no daño de lectura).
 *   2d. ese MISMO perfil (hoy: bbva) NO tipifica: §B10 no tiene vocabulario de clases para
 *       su descuadre, así que un descuadre que pase 2c BLOQUEA nombrado (ver abajo).
 *   3. diagnóstico presente: dirección (`sobra`|`falta`) + clase nombrada por el reporte explicable.
 *      Un descuadre MUDO (sin clase) o incoherente (dirección del diagnóstico ≠ la del cuadre) bloquea.
 *
 * POR QUÉ 2b, y por qué va DESPUÉS del `ok` (recibo 0121). Arreglar el signo de la guarda 1 la
 * vuelve VERDE para una cuenta consistente, y sin 2b esos meses caerían a la guarda 3 y podrían
 * entrar como `descuadre-explicable` — o sea, el arreglo de un mensaje AFLOJARÍA un guard. `clase`
 * la deriva `diagnosticoDelReporte` del sub-chequeo de composición, que compara Σcargos-detalle vs
 * `nuevos_cargos` y Σpagos vs `pagos` del resumen: la composición de una TARJETA. Para una cuenta
 * de captación §B10 nunca se calibró, y `descuadre-explicable` existe para un residuo
 * DIAGNOSTICADO y acotado, no para "no leímos bien unas filas del detalle" (que es lo que el
 * reporte del 2026-09-07 midió en los cuatro meses de captación: el bloque impreso cierra al
 * centavo y lo que está mal es la columna de monto de unas pocas filas).
 * Va DESPUÉS del gate a `ok` porque una cuenta que CUADRA exacto sigue entrando verde: es como
 * entraron los meses de débito que ya están en el ledger, y 2b no les cambia nada.
 *
 * POR QUÉ 2d, y por qué va DENTRO del bloque de 2c (decisión del dueño, 2026-09-11; recibo
 * 0135). 2b excluye a la cuenta porque §B10 se calibró sobre la composición de una TARJETA; su
 * hermana 2d excluye al perfil con bloque propio (hoy: bbva) por la MISMA razón — §B10 se
 * calibró sobre la composición de AMEX, y bbva no declara tabla de composición de movimientos:
 * la `clase` que emitiría la guarda 3 no nombra NINGUNA clase, es la dirección del residuo
 * redicha. Va DESPUÉS del gate a `ok` (un mes que cuadra exacto sigue verde liso) y DESPUÉS de
 * 2c (un mes cuyo pie no concuerda con su resumen conserva su motivo, que es el más específico).
 * Sobre los ocho meses de bbva no se mueve ninguno: siete verde liso, 2026-04 fuera.
 *
 * @param {object} totales      extraerTotales (saldo_anterior/pagos/cargos/saldo_cierre)
 * @param {object} verif        verificarContraTotales ({verificable, ok, direccion, delta_centavos})
 * @param {object} diagnostico  {direccion, clase} del reporte explicable (§B3b/§B5)
 * @param {string} convencion   perfil.convencionSaldo ('deuda'|'activo'); sin ella se BLOQUEA
 * @returns {object}  { veredicto: 'ok'|'descuadre-explicable'|'bloquea', motivo?, direccion?, clase?, residual_centavos? }
 */
export function veredictoIngesta({ totales, verif, diagnostico, convencion, perfil = null } = {}) {
  const ident = identidadInterna(totales, { convencion });
  if (!ident.verde) return { veredicto: "bloquea", motivo: ident.motivo };
  if (!verif || !verif.verificable) return { veredicto: "bloquea", motivo: "cuadre-no-verificable" };
  // SPEC-F2§B10 fork A1 (recibo 0078): el gate a `ok` es EXACTO (delta 0), NO por tolerancia. Un
  // residuo dentro de tolerancia pero ≠0 —el Feb de §B5 Q1: crédito FX mal firmado, ≤50¢ que la
  // tolerancia de verificarContraTotales tapaba— YA no pasa como `ok` liso: cae al diagnóstico y
  // tipifica. Preserva el delator E1-exacto (§B5 Q1): la aserción guarda el tipo y la guarda 4
  // (residual estable) lo vigila; un `verif.ok` por tolerancia dejaría a E1 gritando `rota` sin tipo.
  if (verif.direccion === "cuadra" || verif.delta_centavos === 0) return { veredicto: "ok" };
  if (convencion === "activo") return { veredicto: "bloquea", motivo: "tipificacion-sin-calibrar-para-activo" };
  // 2c (recibo 0130) — el perfil declara su bloque de flujo ⇒ el PIE tiene que medir lo mismo,
  // o el diagnóstico de la guarda 3 no localiza el residuo. Va DESPUÉS del gate a `ok` por el
  // mismo motivo que 2b: un mes que CUADRA EXACTO sigue entrando verde — es como entraron los
  // meses de bbva que ya están en el ledger, y esta guarda no les cambia nada.
  if ("resumen" in totales) {
    const c = concordanciaConElPie(totales.resumen, totales);
    if (!c.concuerda) return { veredicto: "bloquea", motivo: "pie-y-resumen-no-concuerdan", lados: c.lados };
    // 2d (decisión del dueño, 2026-09-11; recibo 0135) — hermana de 2b, y la ÚLTIMA puerta de
    // este bloque: un perfil con bloque propio que pasa 2c NO llega a tipificar. §B10 se calibró
    // sobre la composición de AMEX; para un perfil con bloque de flujo propio la `clase` que
    // emitiría la guarda 3 no está calibrada, y `descuadre-explicable` existe para un residuo
    // DIAGNOSTICADO y acotado. Se queda FUERA hasta que se sepa qué es.
    //
    // EL MOTIVO NOMBRA AL PERFIL QUE LO DISPARÓ, y ya no a `bbva` escrito a mano: desde que
    // `hsbc` declara su bloque CONDUSEF (§H1) hay DOS perfiles que entran por acá, y un motivo
    // que dijera «para-bbva` sobre un estado de HSBC sería la misma clase de motivo FALSO que
    // el recibo 0121 encontró en la guarda 1. Sin perfil declarado se nombra la CONDICIÓN, que
    // es lo único que se sabe con certeza.
    return { veredicto: "bloquea", motivo: `tipificacion-sin-calibrar-para-${perfil || "un-perfil-con-bloque-propio"}` };
  }
  if (!diagnostico || !diagnostico.clase || !diagnostico.direccion) return { veredicto: "bloquea", motivo: "diagnostico-ausente" };
  if (diagnostico.direccion !== verif.direccion) return { veredicto: "bloquea", motivo: "direccion-inconsistente" };
  return {
    veredicto: "descuadre-explicable",
    direccion: verif.direccion,
    clase: diagnostico.clase,
    residual_centavos: verif.delta_centavos,
  };
}

/**
 * SPEC-F2§B10 — deriva el `diagnostico` {dirección, clase} del reporte explicable YA existente del
 * dry-run (§B3b/§B5): la dirección la da `verificarContraTotales`; la clase, qué lado(s) del
 * sub-chequeo de composición están fuera. Un descuadre que el sub-chequeo NO explica (o un perfil
 * sin composición ⇒ sin `sub`) es MUDO ⇒ null ⇒ §B10 bloquea (no se tipifica a ciegas).
 * @param {object} ver  verificarContraTotales
 * @param {object} sub  subChequeoComposicion ({cargosDetalle_vs_nuevosCargos, pagosDetalle_vs_pagosResumen})
 * @returns {{direccion, clase}|null}
 */
export function diagnosticoDelReporte(ver, sub) {
  // A1 (recibo 0078): gate EXACTO, no por tolerancia — un descuadre ≤tolerancia pero ≠0 SÍ tiene
  // diagnóstico (Feb: cargos-sobra+pagos-falta compensados). Sólo el cuadre EXACTO (delta 0) ⇒ null.
  if (!ver || !ver.verificable || ver.direccion === "cuadra" || ver.delta_centavos === 0) return null;
  if (!sub) return null; // sin sub-chequeo ⇒ descuadre MUDO
  const off = (v) => v && v !== "cuadra" && v !== "sin-total";
  const lados = [];
  if (off(sub.cargosDetalle_vs_nuevosCargos)) lados.push(`cargos-${sub.cargosDetalle_vs_nuevosCargos}`);
  if (off(sub.pagosDetalle_vs_pagosResumen)) lados.push(`pagos-${sub.pagosDetalle_vs_pagosResumen}`);
  if (lados.length === 0) return null; // el sub-chequeo no lo explica ⇒ MUDO
  return { direccion: ver.direccion, clase: lados.join("+") };
}

// ─── CÓMO SE LEE UN RECHAZO (recibo 0121) ────────────────────────────────────────────────────
// El rechazo por descuadre traía DOS tokens entre corchetes en la MISMA línea:
//
//   RECHAZADO — [descuadre-contra-totales] la suma de N movimiento(s) NO cuadra … · §B10 no
//   tipifica [identidad-interna-rota]
//
// El motivo es el PRIMERO. El segundo sólo dice "además, esto no se puede ingerir tipificado" —
// y para una cuenta salía SIEMPRE. Se leyó como el diagnóstico, y con eso se le dijo al capitán
// que su banco imprimía totales inconsistentes. Era falso.
//
// REGLA DE REDACCIÓN, y es la que fija el test: en una línea de RECHAZADO hay EXACTAMENTE UN
// token entre corchetes y ES el motivo. Lo de §B10 baja a su propia línea, indentada, sin
// corchetes, diciendo con todas sus letras que no es el motivo. No cambia ningún veredicto.

/** Motivo → qué significa EN PALABRAS. Un motivo sin glosa se imprime solo (no se inventa una). */
export const GLOSAS_DE_MOTIVO = {
  "convencion-desconocida": "el perfil no declara su convención de saldo, así que no hay ecuación que comprobar",
  "totales-incompletos": "el documento no entregó los cuatro campos del bloque de totales",
  "pie-con-redaccion-no-reconocida": "el documento SÍ imprime su pie de totales, con una redacción que el ancla de este perfil no reconoce: el --file y el --perfil son los correctos",
  "importe-del-pie-ilegible": "el documento SÍ imprime el renglón del pie con una redacción que el ancla reconoce, y su IMPORTE no se pudo leer (un dígito leído como letra no se adivina): el --file y el --perfil son los correctos, y lo que falló es la LECTURA, no el ancla",
  "identidad-interna-rota": "los totales que el propio documento imprime no cierran entre sí",
  "saldos-del-bloque-no-suman": "el saldo regular y el saldo a meses no suman el saldo total que el documento declara",
  "resumen-no-legible": "este perfil declara un bloque de flujo propio y no se pudo leer, así que no hay con qué comprobar que el documento cierra",
  "operandos-de-dos-bloques": "los cuatro operandos del cuadre salen de DOS bloques que el documento imprime por separado (el pie del detalle y el resumen del periodo) y este emisor no imprime un bloque de flujo que los una, así que su ecuación no es una identidad: verde sería una coincidencia y rojo una acusación falsa contra el banco. No se mide, y sin identidad no se tipifica: o el mes cuadra EXACTO, o no entra",
  "pie-y-resumen-no-concuerdan": "el pie totaliza LA TABLA del detalle y el bloque del periodo cuenta además cosas que no son filas de ella (intereses, IVA, comisiones) y sólo la parcialidad de la compra a meses que el pie cuenta completa: esa diferencia de ALCANCES es contabilidad de diferimiento. Lo que este motivo sabe acaba ahí — que con alcances distintos el sub-chequeo NO PUDO LOCALIZAR el residuo contra el pie. NO dictamina sobre el documento: no dice que esté sano, y no descarta ni daño de lectura ni un total inconsistente. El descuadre que nombra el rechazo sigue SIN explicar: quien lea esto sabe que le FALTA información, no que tenga un veredicto",
  "saldo-a-meses-no-aplica-a-activo": "una cuenta no tiene componente a meses; ese campo no pertenece a su ecuación",
  "cuadre-no-verificable": "no hay bloque de totales usable contra el cual cuadrar el detalle",
  "tipificacion-sin-calibrar-para-activo": "en una cuenta, la cadena de saldo localiza el residuo: se cura por la doble lectura (§DL, sh ops/dev/corregir.sh ver <emisor> <mes>) o por el carril manual (sh ops/dev/corregir.sh manual <emisor> <mes>); no se tipifica",
  "tipificacion-sin-calibrar-para-bbva": "§B10 se calibró sobre la composición de amex; bbva no declara tabla de composición de movimientos, así que la clase de su descuadre no nombraría ninguna clase: se queda fuera hasta que se sepa qué es",
  "diagnostico-ausente": "el descuadre es MUDO: el sub-chequeo de composición no lo explica",
  "direccion-inconsistente": "la dirección del diagnóstico no coincide con la del cuadre",
};

/**
 * La glosa de la FAMILIA `tipificacion-sin-calibrar-para-<perfil>`. Existe porque el motivo
 * lleva el nombre del perfil adentro (ver 2d) y un mapa estático no puede enumerarlos: un
 * perfil nuevo con bloque propio emitiría un motivo SIN glosa, y un kebab suelto enseña a
 * ignorar la línea. Las entradas específicas del mapa (bbva, activo) ganan sobre ésta.
 */
const GLOSA_TIPIFICACION_POR_PERFIL =
  "§B10 se calibró sobre la composición de amex; este perfil declara su propio bloque de flujo y §B10 no tiene calibrada la clase de su descuadre: se queda fuera hasta que se sepa qué es";

export function glosaDeMotivo(motivo) {
  if (GLOSAS_DE_MOTIVO[motivo]) return GLOSAS_DE_MOTIVO[motivo];
  if (/^tipificacion-sin-calibrar-para-./.test(String(motivo || ""))) return GLOSA_TIPIFICACION_POR_PERFIL;
  return null;
}

/**
 * Las líneas del RECHAZO por descuadre contra totales. PURA: devuelve texto, no imprime.
 *
 * @param {{programa:string, n:number, direccion:string, delta?:string, motivoB10?:string}} o
 *        `delta` ya viene FORMATEADO por el llamador (sólo con --montos); acá no se formatea plata.
 * @returns {string[]}  línea 0 = el motivo, con su ÚNICO token entre corchetes; línea 1 = la nota.
 */
export function lineasDeRechazoPorDescuadre({ programa, n, direccion, delta, motivoB10 } = {}) {
  const lineas = [
    `${programa}: RECHAZADO — [descuadre-contra-totales] la suma de ${n} movimiento(s) NO cuadra con los totales que declara el propio estado (dirección=${direccion})${delta ? ` delta=${delta}` : ""}`,
  ];
  if (motivoB10) {
    const glosa = glosaDeMotivo(motivoB10);
    lineas.push(`  nota — esto NO es el motivo del rechazo: §B10 tampoco lo tipifica como descuadre-explicable, por ${motivoB10}${glosa ? ` (${glosa})` : ""}.`);
  }
  return lineas;
}

/**
 * Guarda 3/4 — re-verificación del mes YA tipificado. F1 re-evalúa todo el histórico en cada
 * corrida; un mes `descuadre-explicable` NO debe re-quejarse mientras su residual sea ESTABLE.
 * Pero si el residual ALMACENADO ya no coincide con el actual (el extract cambió) ⇒ ROJO — §B1
 * vigila los bytes, esta guarda vigila la semántica.
 * @param {object} almacenado  {tipo:'descuadre-explicable', direccion, residual_centavos}
 * @param {number} residualActual  el delta actual de verificarContraTotales
 */
export function reVerificarTipificado(almacenado, residualActual) {
  if (!almacenado || almacenado.tipo !== "descuadre-explicable") return { estado: "no-tipificado" };
  if (almacenado.residual_centavos === residualActual) return { estado: "tipificado-estable", direccion: almacenado.direccion };
  return { estado: "rota", motivo: "residual-cambio" }; // el extract cambió bajo un tipo persistido
}
