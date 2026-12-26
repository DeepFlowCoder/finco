// aserciones — la integridad del pasado como mecanismo (SPEC-F1 Mejora A).
//
// El cuadre contra los totales que declara el documento ya no muere en la consola:
// se PERSISTE como aserción fechada (§A1) y se re-verifica en cada corrida (§A3).
// Funciones puras + queries de sólo lectura; ningún I/O de disco, ningún proceso.
// Leak-safe por construcción: instituciones, periodos, conteos, direcciones. Los
// VALORES (centavos) sólo viajan cuando el caller pide --montos.

import { upsertAsercion, leerAserciones, estadosConSaldoUltimo } from "./ledger.mjs";
import { identidadDelResumen, identidadInterna } from "./veredicto-explicable.mjs";
import { pesos } from "./pesos.mjs";

const CONVENCIONES = ["deuda", "activo"];

/**
 * Implements: SPEC-F1§A2 / PLAN-0087 §2 — el predicado ÚNICO "¿este documento produce una
 * aserción de saldo?". Lo llaman los DOS consumidores: el gate del CLI (ingesta-pdf.mjs, que
 * rechaza fail-closed cuando NO es posible) y `persistirAsercionDeIngesta` (que decide si escribe).
 * Una sola fuente por diseño: dos copias pueden divergir y devolver el bug de §B5 (el crédito —o
 * el estado— muere en silencio en una de las dos vistas).
 *
 * El predicado es "produce aserción" = `verificable && saldo_cierre != null`. JAMÁS "cuadra": NO
 * mira `ver.ok`. 4 de los 8 amex bendecidos NO cuadran por diseño (descuadre-explicable) y DEBEN
 * dar `posible:true` — un gate sobre el cuadre bloquearía historia legítima.
 *
 * @param {{verificable?:boolean, saldo_cierre?:number|null, motivo?:string}|null|undefined} totales
 * @returns {{posible:boolean, motivo?:string}} motivo leak-safe cuando NO es posible
 */
export function asercionSeriaPosible(totales) {
  if (!totales || !totales.verificable) return { posible: false, motivo: totales?.motivo || "sin-totales" };
  // saldo_cierre es la clave portante: sin ella NO hay aserción (no se deriva el cierre).
  if (totales.saldo_cierre == null) return { posible: false, motivo: "sin-saldo-cierre" };
  return { posible: true };
}

/**
 * Implements: SPEC-F1§A2 — al ingerir, el cuadre PERSISTE (o se DICE por qué no).
 *
 * Decide si el bloque de totales de un estado produce una aserción de saldo y, si sí,
 * la persiste con `fuente='documento'`. La aserción declara lo que el documento DICE
 * (`saldo_cierre`), JAMÁS lo que el parser calcula: derivar el cierre desde cargos/pagos
 * haría que la aserción y el ledger compartan bugs y el cuadre se vuelva tautología.
 *
 * @param db conexión sqlite (o null en dry-run — no se toca)
 * @param {{institucion, periodo, totales, convencion, origenSha, creadaEn, dryRun?}} o
 * @returns {{persistida:boolean, motivo?:string}} motivo leak-safe cuando NO persiste
 */
export function persistirAsercionDeIngesta(db, { institucion, periodo, totales, convencion, origenSha, creadaEn, veredicto = null, dryRun = false }) {
  if (dryRun) return { persistida: false, motivo: "dry-run" };           // dry-run no escribe NADA
  const r = payloadDeAsercionDeIngesta({ institucion, periodo, totales, convencion, origenSha, creadaEn, veredicto });
  if (!r.persistida) return { persistida: false, motivo: r.motivo };
  upsertAsercion(db, r.payload);
  return { persistida: true, tipificada: !!r.tipificada, alcance: r.alcance };
}

/**
 * SPEC-F2§D1/§H1 (migración 0030; decisión del capitán 2026-10-05, opción R1-c1) — EL TÉRMINO DE
 * ALCANCE que el documento declara entre sus DOS bloques.
 *
 * POR QUÉ EXISTE. En los emisores que imprimen un bloque de flujo propio (bbva §D1, hsbc §H1) los
 * operandos del CUADRE salen de dos sitios: `cargos`/`pagos` del PIE del detalle y los saldos del
 * RESUMEN del periodo. La aserción persiste los saldos del resumen y el ledger guarda las filas del
 * detalle, cuya suma ES el pie (el mes entró cuadrando exacto contra él). E1 compara entonces
 * `cierre` contra `anterior + Δ(filas) + a_meses`: cuatro operandos de DOS bloques, el defecto que
 * la guarda 1 de §B10 dejó de cometer en el recibo 0130 y que el verificador seguía cometiendo.
 *
 *   D = (Σ componentes de cargo del resumen − TOTAL CARGOS del pie)
 *     − (pagos y abonos del resumen − TOTAL ABONOS del pie)
 *
 * Con la identidad del resumen verde y su liga con la aserción (abajo), es ÁLGEBRA:
 * `cierre − anterior − a_meses − Δ(pie) = D`. Sumado al esperado de E1/E2, la ecuación pasa a
 * medir `Δ(filas) == Δ(pie)`: «las filas del libro siguen sumando lo que el pie declara».
 *
 * NO ES EL RESIDUO QUE PROHIBIÓ EL RECIBO 0224, y la diferencia es de construcción: aquél era una
 * FILA calculada para que la suma cerrara, así que E1/E2/E3 quedaban tautológicas. Acá ningún
 * número de las filas entra en D —sus cuatro operandos son impresos, de dos bloques—, así que una
 * fila editada, borrada o re-ingerida distinta vuelve a poner E1 en rojo.
 *
 * FAIL-CLOSED, y cada negativa con su motivo: sin la CLAVE `resumen` el perfil no declara bloque
 * (amex, santander, débito) ⇒ no hay término y E1/E2 quedan como siempre; `resumen: null` es CIEGO;
 * una identidad del resumen que no cierra, un pie incompleto o un bloque cuyos saldos no son los
 * que la aserción persiste NO producen término — un D sobre un bloque que no se pudo juzgar sería
 * un número que parece explicar y no explica. Sólo la convención `deuda`: es la única cuya ecuación
 * conoce el bloque CONDUSEF, y ningún perfil de cuenta declara uno.
 *
 * @param {object} totales  extraerTotales (con `resumen` en bbva/hsbc)
 * @param {string} convencion  perfil.convencionSaldo
 * @returns {{ok:true, alcance_centavos:number} | {ok:false, motivo:string}}
 */
export function alcanceDePieYResumen(totales, convencion) {
  if (!totales || !("resumen" in totales)) return { ok: false, motivo: "sin-bloque-de-resumen" };
  if (convencion !== "deuda") return { ok: false, motivo: "convencion-sin-bloque-de-flujo" };
  const res = totales.resumen;
  if (res == null) return { ok: false, motivo: "resumen-no-legible" };
  const ident = identidadDelResumen(res);
  if (!ident.verde) return { ok: false, motivo: ident.motivo };
  if (![totales.cargos, totales.pagos].every(Number.isFinite)) return { ok: false, motivo: "pie-incompleto" };
  // LA LIGA. D explica E1 sólo si los saldos que la aserción PERSISTE son los del bloque cuya
  // identidad se acaba de juzgar. En bbva salen de dos lecturas distintas de la misma página
  // (`extraerTotalesBBVA` y `leerResumenBBVA`); si discrepan, no se elige: no hay término.
  // `a_meses` ausente ⇒ 0, la misma lectura que hacen las ecuaciones de §A3.
  const cero = (v) => (Number.isFinite(v) ? v : 0);
  if (totales.saldo_anterior !== res.anterior || totales.saldo_cierre !== res.saldo_cierre
      || cero(totales.saldo_a_meses) !== cero(res.saldo_a_meses)) {
    return { ok: false, motivo: "resumen-no-liga-con-la-asercion" };
  }
  const suma = res.cargos.reduce((a, b) => a + b, 0);
  return { ok: true, alcance_centavos: (suma - totales.cargos) - (res.pagos - totales.pagos) };
}

/**
 * Migración 0030 — ¿la lectura de HOY reproduce la aserción GUARDADA? La pregunta del RELLENO del
 * término de alcance (`ingesta-pdf --rellenar-alcance`): un término sólo puede escribirse sobre la
 * aserción del MISMO documento leído de la MISMA forma, o explicaría un E1 que no es el suyo. Se
 * juzga la huella del archivo y los tres saldos que la aserción guarda; el cuadre exacto contra el
 * pie lo juzga el CLI, que es quien tiene la verificación. `a_meses` ausente y cero se leen igual,
 * como en las ecuaciones de §A3 (una aserción vieja guarda NULL donde la lectura de hoy lee 0):
 * ésa es la equivalencia del verificador, no una tolerancia.
 *
 * @param {object|null} asercion  la fila de `leerAserciones` para (institución, periodo)
 * @param {{totales:object, sha:string}} hoy  lo que el documento declara hoy y su huella
 * @returns {{ok:true} | {ok:false, motivo:string, glosa:string}}
 */
export function reproduccionDeAsercion(asercion, { totales, sha }) {
  const no = (motivo) => ({ ok: false, motivo, glosa: GLOSA_DE_REPRODUCCION[motivo] });
  if (!asercion) return no("sin-asercion");
  if (asercion.fuente !== "documento") return no("asercion-no-es-de-documento");
  if (asercion.origen_sha256 !== sha) return no("sha-distinto");
  const cero = (v) => (Number.isFinite(v) ? v : 0);
  if (asercion.saldo_anterior_centavos !== (totales?.saldo_anterior ?? null)) return no("anterior-no-se-reproduce");
  if (asercion.saldo_cierre_centavos !== totales?.saldo_cierre) return no("cierre-no-se-reproduce");
  if (cero(asercion.saldo_a_meses_centavos) !== cero(totales?.saldo_a_meses)) return no("a-meses-no-se-reproduce");
  return { ok: true };
}

export const GLOSA_DE_REPRODUCCION = {
  "sin-asercion": "este mes no tiene aserción persistida",
  "asercion-no-es-de-documento": "la aserción no la declaró un documento (fuente distinta de `documento`)",
  "sha-distinto": "la aserción guardada es de OTRO archivo (otra huella)",
  "anterior-no-se-reproduce": "el saldo anterior que el documento declara hoy no es el que la aserción guarda",
  "cierre-no-se-reproduce": "el saldo de cierre que el documento declara hoy no es el que la aserción guarda",
  "a-meses-no-se-reproduce": "el saldo a meses que el documento declara hoy no es el que la aserción guarda",
};

/**
 * El PREDICADO y el PAYLOAD de la aserción de ingesta, SIN escribir. Existe para que la ingesta
 * manual pueda persistir ingesta+aserción+aprendizaje en UNA transacción (`insertarIngestaManualCompleta`)
 * sin duplicar la construcción del payload: dos copias del mismo objeto se separan, y la que se
 * queda atrás es la que un día persiste la aserción con un campo distinto.
 *
 * `persistirAsercionDeIngesta` es ahora una capa fina encima de esto.
 */
export function payloadDeAsercionDeIngesta({ institucion, periodo, totales, convencion, origenSha, creadaEn, veredicto = null }) {
  // El predicado "¿produce aserción?" vive en UNA sola función (PLAN-0087 §2), compartida con el
  // gate del CLI (ingesta-pdf.mjs). Si el gate lo computara aparte, gate y persister podrían
  // divergir y el estado entraría sin aserción en silencio — el modo de falla de §B5.
  const seria = asercionSeriaPosible(totales);
  if (!seria.posible) return { persistida: false, motivo: seria.motivo, payload: null };
  const conv = convencion || "deuda";
  if (!CONVENCIONES.includes(conv)) throw new Error(`aserciones: convencion inválida: ${conv}`);
  // SPEC-F2§B10 — si el veredicto de ingesta es `descuadre-explicable`, su tipo/dirección/residual
  // viajan con la aserción; si es `ok` (o ausente), las columnas quedan NULL.
  const tipificada = veredicto && veredicto.veredicto === "descuadre-explicable";
  // SPEC-F2§D1/§H1 (0030) — el término de alcance viaja con la aserción cuando el documento lo
  // declara; NULL en todo otro caso, y E1/E2 degradan a la forma de siempre.
  const alcance = alcanceDePieYResumen(totales, conv);
  return {
    persistida: true,
    tipificada: !!tipificada,
    alcance: alcance.ok ? { declarado: true } : { declarado: false, motivo: alcance.motivo },
    payload: {
      institucion,
      periodo,
      convencion: conv,
      // saldo_anterior ausente ⇒ NULL, no se inventa.
      saldo_anterior_centavos: totales.saldo_anterior ?? null,
      saldo_cierre_centavos: totales.saldo_cierre,
      // SPEC-F2§D1 — the non-revolving component (deferred debt) travels with the assertion; null for
      // issuers without it (amex) and for a BBVA month whose own figures do not prove it zero (FC-Entry 112).
      saldo_a_meses_centavos: totales.saldo_a_meses ?? null,
      origen_sha256: origenSha,
      fuente: "documento",
      creada_en: creadaEn,
      veredicto_tipo: tipificada ? "descuadre-explicable" : null,
      veredicto_direccion: tipificada ? veredicto.direccion : null,
      residual_centavos: tipificada ? veredicto.residual_centavos : null,
      alcance_pie_resumen_centavos: alcance.ok ? alcance.alcance_centavos : null,
    },
  };
}

// ─── SPEC-F1§A3 — re-evaluar TODO el histórico en cada corrida ───
// Patrón Beancount: no hay "ya la revisé"; el pasado entero se defiende en cada corrida.
// Prohibido abs(): el signo vive según la convención (abs() tapa la contradicción).

/** `YYYY-MM` → el mes inmediatamente anterior, o null si mal formado. */
export function mesAnterior(periodo) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(periodo || ""));
  if (!m) return null;
  let y = Number(m[1]);
  let mo = Number(m[2]) - 1;
  if (mo === 0) { mo = 12; y -= 1; }
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/**
 * Δ del periodo según la convención. deuda: un cargo (monto NEGATIVO en el ledger) SUBE lo
 * que debés ⇒ Δ = −Σ. activo: un depósito (monto POSITIVO) SUBE lo que tenés ⇒ Δ = +Σ.
 * La convención DECIDE el signo — no un abs().
 */
export function deltaSaldo(convencion, sumaCentavos) {
  return convencion === "activo" ? sumaCentavos : -sumaCentavos;
}

const noEval = (motivo) => ({ estado: "no-evaluable", motivo });

/**
 * SPEC-F1§A3 — E3, la ecuación ENTRE DOCUMENTOS: `anterior[P] + a_meses[P−1] == cierre[P−1]`. Es
 * la única de las tres cuyo juez es OTRO documento, y por eso vive aparte: la usan el verificador
 * (`evaluarAserciones`) y la compuerta de ingesta (`encadenamientoAlIngerir`). Dos copias de la
 * misma ecuación se separan, y la que se queda atrás es la que un día acepta al ingerir lo que
 * `verificar saldos` pinta rojo al día siguiente.
 *
 * @param {number|null} anterior  el saldo anterior que ESTE documento imprime
 * @param {object|null} prev      la aserción del mes previo (o null)
 */
export function ecuacionE3(anterior, prev) {
  if (anterior == null) return noEval("sin-saldo-anterior");
  if (!prev) return noEval("hueco-mes-anterior");
  const aMesesPrev = Number.isFinite(prev.saldo_a_meses_centavos) ? prev.saldo_a_meses_centavos : 0;
  return comparar(anterior + aMesesPrev, prev.saldo_cierre_centavos);
}
function comparar(observado, esperado) {
  const delta = observado - esperado; // observado − esperado
  if (delta === 0) return { estado: "cuadra" };
  return { estado: "rota", direccion: delta > 0 ? "sobra" : "falta", delta_centavos: delta };
}

// SPEC-F2§B10 — una ecuación de Δ (E1 interna, E2 encadenada) con veredicto `descuadre-explicable`
// persistido NO re-queja mientras su residual sea ESTABLE: rota cuyo delta coincide con el residual
// almacenado ⇒ `tipificado`; residual que ya no coincide (el extract cambió) ⇒ sigue rota. Aplica a
// E1 y E2 (ambas llevan Δ; con E3 cuadrando, E2.delta ≡ E1.delta ≡ residual). E3 no lleva Δ.
function tipificar(E, a) {
  if (E.estado === "rota" && a.veredicto_tipo === "descuadre-explicable" && E.delta_centavos === a.residual_centavos) {
    return { estado: "tipificado", tipo: "descuadre-explicable", direccion: a.veredicto_direccion, delta_centavos: E.delta_centavos };
  }
  return E;
}

/**
 * Evalúa cada aserción con sus tres ecuaciones. Cada una tiene TRES estados, nunca dos:
 * `cuadra` · `rota` · `no-evaluable` (con motivo). no-evaluable NO es verde.
 *
 * @param {Array} aserciones filas de leerAserciones
 * @param {Array} movimientos filas de movimientosPorEstado ({institucion, periodo, suma_centavos, n})
 * @returns {Array} una fila por aserción: {institucion, periodo, convencion, fuente, E1, E2, E3}
 */
export function evaluarAserciones(aserciones, movimientos) {
  const asePorClave = new Map();
  for (const a of aserciones) asePorClave.set(`${a.institucion}|${a.periodo}`, a);
  const movPorClave = new Map();
  for (const m of movimientos) movPorClave.set(`${m.institucion}|${m.periodo}`, m);

  const filas = [];
  for (const a of aserciones) {
    const mov = movPorClave.get(`${a.institucion}|${a.periodo}`) || { suma_centavos: 0, n: 0 };
    const delta = deltaSaldo(a.convencion, mov.suma_centavos);
    const anterior = a.saldo_anterior_centavos;
    const cierre = a.saldo_cierre_centavos;
    const prev = asePorClave.get(`${a.institucion}|${mesAnterior(a.periodo)}`) || null;
    // SPEC-F2§D1 — componente NO-revolvente (deuda a meses). La identidad revolvente sólo cubre
    // el saldo regular; el cierre del documento es regular + a_meses. Las tres ecuaciones lo
    // suman/encadenan; null (emisor sin deuda a meses) ⇒ 0 ⇒ degradan a la forma de siempre.
    const aMeses = Number.isFinite(a.saldo_a_meses_centavos) ? a.saldo_a_meses_centavos : 0;
    const aMesesPrev = prev && Number.isFinite(prev.saldo_a_meses_centavos) ? prev.saldo_a_meses_centavos : 0;
    // SPEC-F2§D1/§H1 (migración 0030) — el término de alcance pie↔resumen que el DOCUMENTO declara
    // (`alcanceDePieYResumen`). Δ sale de las filas, que suman el PIE; los saldos salen del
    // RESUMEN; D es la diferencia de alcance entre esos dos bloques impresos. Va en E1 y en E2
    // porque las dos llevan el Δ de ESTE mes; E3 no lleva Δ y no se toca. NULL (perfil sin bloque
    // de resumen, o aserción sin rellenar) ⇒ 0 ⇒ la forma de siempre.
    const alcance = Number.isFinite(a.alcance_pie_resumen_centavos) ? a.alcance_pie_resumen_centavos : 0;

    // E1 (interna): cierre == anterior + Δ + a_meses + D, si hay anterior y transacciones.
    let E1;
    if (mov.n === 0) E1 = noEval("sin-transacciones");
    else if (anterior == null) E1 = noEval("sin-saldo-anterior");
    else E1 = comparar(cierre, anterior + delta + aMeses + alcance);

    E1 = tipificar(E1, a); // SPEC-F2§B10 — E1 rota + residual estable ⇒ tipificado

    // E2 (encadenada): cierre[P] == cierre[P−1] + Δ(P) + (a_meses[P] − a_meses[P−1]) + D(P).
    let E2;
    if (!prev) E2 = noEval("hueco-mes-anterior");
    else if (mov.n === 0) E2 = noEval("sin-transacciones");
    else E2 = comparar(cierre, prev.saldo_cierre_centavos + delta + (aMeses - aMesesPrev) + alcance);
    E2 = tipificar(E2, a); // SPEC-F2§B10 — E2 encadenada también acepta el tipo estable (salida real 9ª sesión)

    // E3 (consistencia entre documentos): anterior[P] + a_meses[P−1] == cierre[P−1]. UNA sola
    // definición (`ecuacionE3`), la MISMA que juzga al ingerir (`encadenamientoAlIngerir`).
    const E3 = ecuacionE3(anterior, prev);

    filas.push({
      institucion: a.institucion, periodo: a.periodo, convencion: a.convencion, fuente: a.fuente,
      // Si E1/E2 se evaluaron CON el término (leak-safe: un booleano, jamás su valor).
      alcance_declarado: Number.isFinite(a.alcance_pie_resumen_centavos),
      E1, E2, E3,
    });
  }
  return filas;
}

/**
 * R3-2 (diagnóstico de saldos rotos, 2026-10-05; GO del capitán 2026-10-06) — E3 AL INGERIR, para
 * el perfil cuyo saldo del resumen NO lo juzga nadie al ingerir.
 *
 * EL HUECO. En `santander-crédito` los cuatro operandos del cuadre salen de DOS bloques sin un
 * bloque de flujo impreso (`operandos_de_dos_bloques`, recibo 0146): el CUADRE mide las filas
 * contra el PIE y §B10 no tiene identidad que juzgar. El saldo anterior y el de cierre del resumen
 * viajan a la aserción TAL COMO SE LEYERON. Medido (fiesta 2026-07): la lectura de producción leyó
 * mal tres dígitos del «adeudo del periodo anterior», el mes CUADRÓ, entró, y la rotura salió
 * después en `verificar saldos` como un descuadre más (E1 falta · E3 sobra · E2 cuadra). Es la
 * misma ceguera que dejó pasar el signo del #110, con dígitos.
 *
 * EL JUEZ ES OTRO DOCUMENTO: la aserción del mes previo, por la MISMA `ecuacionE3` del
 * verificador. Si el mal leído fuera el cierre previo, el rechazo también es correcto: alguien
 * tiene que mirar el papel. No es una tolerancia ni una heurística: es la ecuación que `saldos`
 * ya exige, adelantada al único momento en que todavía no se escribió nada.
 *
 * ALCANCE CERRADO y por el MISMO juez que §B10: aplica sólo donde `identidadInterna` contesta
 * `operandos-de-dos-bloques` (el tercer caso de 0146). bbva/hsbc tienen su bloque de flujo (la
 * identidad del resumen ata su anterior); amex y el débito juzgan un bloque; para ellos no aplica
 * y la ingesta queda byte por byte como estaba.
 *
 * Fail-closed hacia LO QUE YA HABÍA, no hacia el rechazo: sin aserción previa, con el estado
 * previo RETIRADO (su aserción sobrevive al retiro y describe un documento que ya no está), o sin
 * saldo anterior impreso, E3 es `no-evaluable` y la ingesta procede como siempre. Lo que este
 * guard no ve (un mes ingerido antes que su previo) lo sigue nombrando `verificar saldos`.
 *
 * @param {{aserciones:Array, institucion:string, periodo:string, totales:object, convencion:string,
 *          estadoVigente:(sha:string)=>boolean}} o
 * @returns {{aplica:false, motivo:string} | {aplica:true, periodo_previo:string|null, E3:object}}
 */
export function encadenamientoAlIngerir({ aserciones, institucion, periodo, totales, convencion, estadoVigente }) {
  // Sin el predicado de vigencia, tratar todo previo como retirado APAGARÍA el guard en silencio.
  if (typeof estadoVigente !== "function") throw new Error("encadenamientoAlIngerir: estadoVigente(sha) es obligatorio");
  const ident = identidadInterna(totales, { convencion });
  if (ident.verde || ident.motivo !== "operandos-de-dos-bloques") return { aplica: false, motivo: "el-resumen-tiene-juez-propio" };
  const pp = mesAnterior(periodo);
  const prev = (aserciones || []).find((x) => x.institucion === institucion && x.periodo === pp) || null;
  if (prev && !estadoVigente(prev.origen_sha256)) {
    return { aplica: true, periodo_previo: pp, E3: noEval("mes-previo-retirado") };
  }
  return { aplica: true, periodo_previo: pp, E3: ecuacionE3(totales.saldo_anterior ?? null, prev) };
}

/** `YYYY-MM` → el mes inmediatamente siguiente, o null si mal formado. */
export function mesSiguiente(periodo) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(periodo || ""));
  if (!m) return null;
  let y = Number(m[1]);
  let mo = Number(m[2]) + 1;
  if (mo === 13) { mo = 1; y += 1; }
  return `${y}-${String(mo).padStart(2, "0")}`;
}

/**
 * R3-1 (diagnóstico de saldos rotos, 2026-10-05; GO del capitán 2026-10-06) — LA FIRMA DE UNA
 * LECTURA, nombrada. PURA. No cambia ningún estado ni el exit: una rota sigue rota. Lo que agrega
 * es decir QUÉ forma tiene, porque la forma la dicta el álgebra y hoy se leía como «otro
 * descuadre» (el mismo hueco que el #110 declaró para el signo).
 *
 * Con las tres ecuaciones, los residuos cumplen E2 = E1 + E3 (también con el término de alcance:
 * va en E1 y en E2 y se cancela). De ahí salen dos firmas que una edición del libro no produce:
 *
 *   `anterior-sospechado` (mes P): E2 cuadra ∧ E1 rota ∧ E3 rota ∧ E1 = −E3. La cadena de filas
 *       encadena con el cierre previo y lo único que no encaja es el anterior que ESTE documento
 *       imprime: el anterior se leyó mal (fiesta 2026-07, medido en el diagnóstico §4).
 *   `cierre-sospechado` (mes P): E1 rota ∧ E2 rota ∧ E1 = E2 (⇒ E3 de P cuadra) ∧ el E3 del mes
 *       SIGUIENTE rota con el residuo OPUESTO. Los dos documentos que rodean al cierre de P
 *       coinciden contra él: el cierre se leyó mal.
 *   `eco-del-cierre` (mes P+1 del anterior): sus E2/E3 rotas son el MISMO residuo que acusa al
 *       cierre de P — se dice para que no se persiga como un descuadre propio.
 *
 * Sólo `rota` participa: un `tipificado` ya tiene su nombre y un `no-evaluable` no tiene residuo.
 * Fail-closed hacia el SILENCIO: sin la forma exacta (al centavo) no se nombra nada y la línea
 * sale como siempre. Es SOSPECHA, no veredicto: la cura es mirar el papel.
 *
 * @param {Array} filas  evaluarAserciones
 * @returns {Map<string, Array<{firma:string, periodo_relacionado?:string}>>} clave `institucion|periodo`
 */
export function firmasDeLectura(filas) {
  const clave = (i, p) => `${i}|${p}`;
  const porClave = new Map(filas.map((f) => [clave(f.institucion, f.periodo), f]));
  const out = new Map();
  const poner = (k, v) => { if (!out.has(k)) out.set(k, []); out.get(k).push(v); };
  const rota = (e) => e && e.estado === "rota";
  for (const f of filas) {
    const { E1, E2, E3 } = f;
    // `E2 cuadra` es EQUIVALENTE hoy a `E1 = −E3` (E2 = E1 + E3, y con E3 evaluable E2 también lo
    // es) — MEDIDO: sabotearlo no pone rojo ni un test. Se escribe igual porque es la firma tal
    // como el diagnóstico la enuncia: «la cadena de filas sí encadena».
    if (E2.estado === "cuadra" && rota(E1) && rota(E3) && E1.delta_centavos === -E3.delta_centavos) {
      poner(clave(f.institucion, f.periodo), { firma: "anterior-sospechado" });
    }
    const sig = porClave.get(clave(f.institucion, mesSiguiente(f.periodo)));
    if (rota(E1) && rota(E2) && E1.delta_centavos === E2.delta_centavos
        && sig && rota(sig.E3) && sig.E3.delta_centavos === -E1.delta_centavos) {
      poner(clave(f.institucion, f.periodo), { firma: "cierre-sospechado", periodo_relacionado: sig.periodo });
      poner(clave(sig.institucion, sig.periodo), { firma: "eco-del-cierre", periodo_relacionado: f.periodo });
    }
  }
  return out;
}

/** Lo que cada firma DICE, y la puerta. Leak-safe: periodos y palabras, jamás un monto. */
export function lineasDeFirma(f, { periodo }) {
  if (f.firma === "anterior-sospechado") {
    return [
      "firma: el anterior impreso no encadena con el cierre previo y la cadena de filas sí — sospecha de LECTURA DEL ANTERIOR de este mes (E2 cuadra · E1 = −E3).",
      `  contra el papel: retirar ${periodo} y \`sh ops/dev/corregir.sh manual <emisor> ${periodo}\` (causa sin-asercion · saldo_anterior).`,
    ];
  }
  if (f.firma === "cierre-sospechado") {
    return [
      `firma: el cierre impreso no encadena con las filas (E1 = E2) y ${f.periodo_relacionado} lo acusa con el residuo opuesto en su E3 — sospecha de LECTURA DEL CIERRE de este mes.`,
      `  contra el papel: retirar ${periodo} y \`sh ops/dev/corregir.sh manual <emisor> ${periodo}\` (causa sin-asercion · saldo_cierre).`,
    ];
  }
  if (f.firma === "eco-del-cierre") {
    return [`firma: E2/E3 rotas por el MISMO residuo que acusa el cierre de ${f.periodo_relacionado} — eco de esa sospecha, no un descuadre propio.`];
  }
  return [`firma: ${f.firma}`];
}

/**
 * Resumen + exit. exit: 4 si ≥1 rota · 0 si ≥1 evaluable y CERO rotas · 3 si NADA evaluable
 * (cero aserciones, o todas las ecuaciones no-evaluables: una sonda que no comparó nada NO
 * confirma nada — el fail-open que esta spec existe para matar).
 */
export function resumirSaldos(filas) {
  let evaluables = 0, rotas = 0, cuadran = 0, noEvaluables = 0, tipificados = 0;
  for (const f of filas) {
    for (const k of ["E1", "E2", "E3"]) {
      const e = f[k];
      if (e.estado === "no-evaluable") { noEvaluables++; continue; }
      // SPEC-F2§B10 — `tipificado` es visible pero NO rota (no dispara exit 4) NI verde liso.
      if (e.estado === "tipificado") { tipificados++; continue; }
      evaluables++;
      if (e.estado === "rota") rotas++; else cuadran++;
    }
  }
  // exit 4 si ≥1 rota; 0 si algo se confirmó (evaluable o tipificado); 3 si NADA (fail-open muerto).
  const exit = rotas > 0 ? 4 : (evaluables + tipificados) > 0 ? 0 : 3;
  return { evaluables, rotas, cuadran, noEvaluables, tipificados, exit };
}

/**
 * Líneas de salida leak-safe. Default: institución, periodo, ecuación, estado y —en rotas—
 * la dirección (sobra/falta). Con `montos`: además el delta en pesos. JAMÁS filas ni saldos.
 */
export function lineasSaldos(filas, resumen, { montos = false } = {}) {
  const out = [];
  const firmas = firmasDeLectura(filas);
  for (const f of filas) {
    // SPEC-F2§D1/§H1 (0030) — un E1/E2 evaluado con el término de alcance mide otra cosa que uno
    // sin él (las filas contra el PIE, no contra el resumen): se DICE en el renglón del mes.
    out.push(`  ${f.institucion} ${f.periodo} (${f.convencion}, ${f.fuente}${f.alcance_declarado ? ", alcance pie↔resumen declarado" : ""})`);
    for (const k of ["E1", "E2", "E3"]) {
      const e = f[k];
      let linea = `      ${k}: ${e.estado}`;
      if (e.estado === "no-evaluable") linea += ` [${e.motivo}]`;
      else if (e.estado === "rota") linea += ` (${e.direccion}${montos ? ` · ${pesos(e.delta_centavos)}` : ""})`;
      // SPEC-F2§B10 — el mes tipificado se VE con su tipo y dirección (leak-safe; residual solo con --montos).
      else if (e.estado === "tipificado") linea += ` [${e.tipo}: ${e.direccion}${montos ? ` · ${pesos(e.delta_centavos)}` : ""}]`;
      out.push(linea);
    }
    // R3-1 — la forma de la rota, nombrada (sospecha de lectura); el estado y el exit no cambian.
    for (const fi of firmas.get(`${f.institucion}|${f.periodo}`) || []) {
      for (const l of lineasDeFirma(fi, { periodo: f.periodo })) out.push(`      ⚠ ${l}`);
    }
  }
  const nFirmas = [...firmas.values()].reduce((a, v) => a + v.filter((x) => x.firma !== "eco-del-cierre").length, 0);
  if (nFirmas) out.push(`  ${nFirmas} rota(s) con firma de LECTURA (sospecha del anterior o del cierre impreso): ver ⚠ arriba.`);
  const tip = resumen.tipificados ? ` · ${resumen.tipificados} tipificados` : "";
  out.push(`  resumen: ${resumen.cuadran} cuadran · ${resumen.rotas} rotas${tip} · ${resumen.noEvaluables} no-evaluables`);
  return out;
}

// ─── SPEC-F1§A4 — backfill: el pasado ya ingerido, sin inventar nada ───

const dedupeClave = (arr) => {
  const s = new Set(); const o = [];
  for (const e of arr) {
    const k = `${e.institucion}|${e.periodo}`;
    if (!s.has(k)) { s.add(k); o.push({ institucion: e.institucion, periodo: e.periodo }); }
  }
  return o;
};

/**
 * Clasifica los estados para el backfill SIN escribir (lo consume el escritor y —en vivo—
 * el checklist/§A3). Un estado SIN aserción es `derivable` sii su transacción de mayor
 * ordinal trae `saldo_centavos` no NULL; si no, `no-derivable` (la cura real es re-ingerir
 * con un perfil con totales — eso es F2). Los que YA tienen aserción se listan aparte.
 */
export function clasificarParaBackfill(db, { institucion = null } = {}) {
  const existentes = new Set(leerAserciones(db).map((a) => `${a.institucion}|${a.periodo}`));
  const derivables = [], noDerivables = [], yaTenian = [];
  for (const e of estadosConSaldoUltimo(db)) {
    if (institucion && e.institucion !== institucion) continue;
    const clave = `${e.institucion}|${e.periodo}`;
    if (existentes.has(clave)) { yaTenian.push(e); continue; }
    if (e.n > 0 && e.saldo_ultima != null) derivables.push(e);
    else noDerivables.push(e);
  }
  return { derivables, noDerivables, yaTenian };
}

/**
 * ESCRIBE las aserciones derivables con `fuente='backfill'`, `saldo_anterior=NULL`. NO toca
 * las existentes (documento o backfill previo): idempotente, sólo llena huecos. Los
 * no-derivables NO se escriben — una marca DERIVADA no puede quedar vieja; un cero
 * almacenado "para no tener huecos" es el error catalogado (existe, es falso, no se queja).
 * `convencion` es obligatoria: el backfill no adivina si un saldo histórico es deuda o activo.
 */
export function backfillAserciones(db, { convencion, institucion = null, creadaEn }) {
  if (!CONVENCIONES.includes(convencion)) throw new Error(`backfill: --convencion obligatoria (deuda|activo), no '${convencion}'`);
  const { derivables, noDerivables, yaTenian } = clasificarParaBackfill(db, { institucion });
  const seen = new Set();
  const derivadas = [];
  for (const e of derivables) {
    const clave = `${e.institucion}|${e.periodo}`;
    if (seen.has(clave)) continue;
    seen.add(clave);
    upsertAsercion(db, {
      institucion: e.institucion, periodo: e.periodo, convencion,
      saldo_anterior_centavos: null, saldo_cierre_centavos: e.saldo_ultima,
      origen_sha256: e.origen_sha256, fuente: "backfill", creada_en: creadaEn,
    });
    derivadas.push({ institucion: e.institucion, periodo: e.periodo });
  }
  return { derivadas, noDerivables: dedupeClave(noDerivables), yaTenian: dedupeClave(yaTenian) };
}

// ─── SPEC-F1§A5 — el veredicto del chequeo omitible del self-audit ───

/**
 * Clasifica el resultado de correr `verificar.mjs saldos` desde el self-audit.
 * `omitido ≠ verde`: sin ledger, se OMITE explícito (no se cuenta como pass). exit 3
 * (sin aserciones) es aviso, no rojo — un repo recién clonado no puede estar en rojo
 * perpetuo. exit 4 (rotas) SÍ rompe el audit. Cualquier otro exit = error inconcluyente ⇒ rompe.
 * @param {{existe:boolean, exit?:number}} o
 * @returns {{estado:"omitido"|"pass"|"aviso"|"rotas"|"error", rompe:boolean}}
 */
export function veredictoSaldos({ existe, exit }) {
  if (!existe) return { estado: "omitido", rompe: false };
  if (exit === 0) return { estado: "pass", rompe: false };
  if (exit === 4) return { estado: "rotas", rompe: true };
  if (exit === 3) return { estado: "aviso", rompe: false };
  return { estado: "error", rompe: true };
}

// ─── SPEC-F1§C2 — la precondición de congelar, DERIVADA con la MISMA lib, jamás declarada ───

/**
 * ¿Se puede congelar (I, P) HOY? Fail-closed: el mes tiene aserción, ≥1 de sus ecuaciones es
 * evaluable y NINGUNA está rota. Se DERIVA de evaluarAserciones (coherencia con §A3) — no hay
 * un flag "verde" almacenado que pueda quedar viejo. `no-evaluable` NO es verde NI para congelar.
 * @returns {{ok:boolean, motivo?:"sin-asercion"|"asercion-rota"|"nada-evaluable"}}
 */
export function precondicionCongelar(aserciones, movimientos, institucion, periodo) {
  const a = aserciones.find((x) => x.institucion === institucion && x.periodo === periodo);
  if (!a) return { ok: false, motivo: "sin-asercion" };
  // SPEC-F2§C3 (enmienda 2026-08-12) — un mes tipificado (`descuadre-explicable`) NO se congela: el
  // candado bloquearía su transición explicable→OK (la cura exige re-veredicto sobre el mes, que el
  // candado impide). Su protección es de DETECCIÓN (guarda 4: residual estable ⇒ ROJO), suficiente
  // mientras espera cura; el candado es de PREVENCIÓN, reservado a meses OK. La oferta de congelarlo
  // en `saldos` era el bug (número que existe y engaña, versión UX). mesesCongelables hereda esto.
  if (a.veredicto_tipo != null) return { ok: false, motivo: "tipificado-espera-cura" };
  const fila = evaluarAserciones(aserciones, movimientos).find((f) => f.institucion === institucion && f.periodo === periodo);
  let rotas = 0, cuadran = 0;
  for (const k of ["E1", "E2", "E3"]) {
    if (fila[k].estado === "rota") rotas++;
    else if (fila[k].estado === "cuadra") cuadran++;
  }
  if (rotas > 0) return { ok: false, motivo: "asercion-rota" };
  if (cuadran === 0) return { ok: false, motivo: "nada-evaluable" }; // todo no-evaluable: nadie comparó nada
  return { ok: true };
}

/** Meses congelables HOY: verde derivado y NO congelado ya. Sólo INFORMA (saldos jamás congela). */
export function mesesCongelables(aserciones, movimientos, estaCongelado) {
  const out = [];
  for (const a of aserciones) {
    if (estaCongelado(a.institucion, a.periodo)) continue;
    if (precondicionCongelar(aserciones, movimientos, a.institucion, a.periodo).ok) {
      out.push({ institucion: a.institucion, periodo: a.periodo });
    }
  }
  return out;
}
