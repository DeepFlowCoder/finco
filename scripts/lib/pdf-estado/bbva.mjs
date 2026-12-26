// pdf-estado/bbva — perfil de BBVA.

import { parseFechaBBVA } from "./fechas.mjs";
import { agruparFilas } from "./paginas.mjs";
import { formaToken, normalizarTexto, parseImporteACentavos } from "./tokens.mjs";
import { identidadDelResumen } from "../veredicto-explicable.mjs";

/**
 * SPEC-F2§D1 / recibo 0094 — la fila de movimiento BBVA. La fecha es un token compuesto
 * `DD-MMM-YYYY` en la PRIMERA posición (leído con `parseFechaBBVA`, camino aislado), y el
 * importe cierra la fila. El signo (+ cargo / − abono) es un token SEPARADO justo antes del
 * importe, así que la firma por forma es `TXT|IMPORTE` y `esMovimientoGenerico` (que exige
 * formas[0] === "DD") la rechaza por construcción.
 */
function esMovimientoBBVA(tokens, minTokens = 4) {
  if (tokens.length < minTokens) return false;
  if (!parseFechaBBVA(tokens[0])) return false;
  return formaToken(tokens[tokens.length - 1]) === "IMPORTE";
}
  // SPEC-F2§D1 / recibo 0094 — tarjeta de crédito BBVA. La fila de detalle trae DOS fechas
  // explícitas `DD-MMM-YYYY` (operación y cargo) antes de la descripción, y el signo (+ cargo /
  // − abono) como token separado antes del importe. La fecha NO se infiere: día, mes y año son
  // dato del documento (`leerFecha`), y el mes deja de ser inferencia contra el corte.
export const BBVA = {
    id: "bbva",
    signo: -1,
    minTokens: 4,
    corte: null, // la fecha trae mes y año: el corte no participa en resolver el mes
    convencionSaldo: "deuda",
    // D9 — el cierre de bbva es el «SALDO DEUDOR TOTAL» (`extraerTotalesBBVA` y el bloque de
    // §D1), o sea la DEUDA TOTAL: saldo regular + saldo a meses. MEDIDO en el código el
    // 2026-10-06 y DISTINTO de lo que dijo el plan de «Pagos y deuda» (que lo agrupó con amex y
    // hsbc): declararlo `pngi` le sumaría el diferido DOS veces a la ficha.
    cierreEs: "total",
    esMovimiento(tokens) { return esMovimientoBBVA(tokens, this.minTokens); },
    // SPEC-F2§D1 — el detalle CUADRABLE acaba donde el documento imprime su pie. Después del pie
    // viene la sección de aclaraciones, con columnas propias, que el pie NO totaliza. Ver
    // `limiteDetalleBBVA`; lo que queda fuera se conserva en el cajón (`fuera-del-detalle.mjs`).
    limiteDeDetalle(paginas) { return limiteDetalleBBVA(paginas); },
    // Fecha leída del token crudo (día, mes Y año — todo dato del documento).
    leerFecha(tokens) { return parseFechaBBVA(tokens[0]); },
    // El signo vive en el token previo al importe: '+' = cargo, '−' = abono. El importe en sí
    // es siempre positivo; acá se devuelve el valor CON el signo del estado (cargo +, abono −),
    // y el esqueleto aplica `signo: -1` para pasarlo a la convención del ledger.
    leerCentavos(tokens) {
      const c = parseImporteACentavos(tokens[tokens.length - 1]);
      if (c === null) return null;
      return tokens[tokens.length - 2] === "-" ? -c : c;
    },
    // [fecha-op][fecha-cargo][desc…][+|-][importe] ⇒ la descripción es el medio, sin las dos
    // fechas ni el signo.
    leerDescripcion(tokens) {
      return tokens.slice(2, -2).filter((t) => formaToken(t) !== "IMPORTE").join(" ").trim();
    },
    // El pie TOTAL CARGOS totaliza compras, no las comisiones de administración que BBVA
    // imprime como filas del bloque del periodo. Se clasifican y cuentan con nombre; no se
    // borran en silencio. El default conserva la convención previa: `leerCentavos` devuelve
    // cargo positivo / abono negativo y la firma −1 los lleva al signo canónico del ledger.
    composicionMovimientos: [
      { clase: "comision", ancla: /administracion tarj titular|adm tar tit/, accion: "excluir" },
      { clase: "transaccion-comun", ancla: null, accion: "incluir", firma: -1 },
    ],
    // formaTotales "bbva": la página 2 es de DOS columnas y `agruparFilas` las fusiona por y —
    // una etiqueta de la columna izquierda arrastra el importe de la columna derecha en la misma
    // banda. Por eso el extractor toma el PRIMER importe de la fila, no el último.
    formaTotales: "bbva",
};

/** Importe con el signo donde BBVA lo imprime: los abonos salen `-$1,234.56` (signo ANTES del
 * `$`), que `parseImporteACentavos` no cubre. Devuelve el valor CON su signo; null si no es monto. */
function parseImporteBBVA(raw) {
  const s = String(raw || "").trim();
  if (/^-\$/.test(s)) {
    const c = parseImporteACentavos(s.slice(1)); // quita el '-', queda "$1,234.56"
    return c === null ? null : -c;
  }
  return parseImporteACentavos(s);
}

/**
 * SPEC-F2§D1 — totales del estado BBVA. La página 2 es de DOS columnas y `agruparFilas` las
 * fusiona por banda y: una etiqueta de la columna izquierda (p. ej. "Adeudo del periodo
 * anterior") arrastra el importe de la columna derecha en la MISMA fila visual. Por eso el
 * importe se toma como el PRIMERO de la fila (la columna izquierda, la de la etiqueta del
 * resumen), no el último. Claves = las del CUADRE (cargos/pagos) + la aserción de saldo.
 *
 * `pagos` sale del pie "TOTAL ABONOS" (página final del detalle), NO de "Pagos y abonos" de la
 * página 2: medido sobre los 8 estados, "Pagos y abonos" subestima los créditos en 2 meses
 * (2026-04 y 2026-05), mientras "TOTAL ABONOS" cuadra. El documento imprime ese total negativo
 * ⇒ `negar` lo devuelve positivo, que es lo que `verificarContraTotales` espera para `pagos`.
 */
/**
 * EL PIE DEL DETALLE DE BBVA, UNA SOLA VEZ. Lo consultan DOS preguntas distintas:
 *   · ¿QUÉ DICE? → `extraerTotalesBBVA`, que lee sus importes y alimenta al juez del CUADRE.
 *   · ¿DÓNDE ESTÁ? → `limiteDetalleBBVA`, que fija hasta dónde llega el detalle cuadrable.
 * Van juntas a propósito: es la misma lección que `bandaDelBloqueHSBC` ↔ su extractor y que
 * `limiteDetalleSantanderCredito` ↔ `REDACCIONES_DE_PIE`. Dos listas del mismo hecho se separan,
 * y la que se queda atrás manda a leer con el alcance equivocado.
 */
const ANCLAS_PIE_BBVA = { cargos: /total cargos/, pagos: /total abonos/ };

/**
 * SPEC-F2§D1 — ¿DÓNDE cierra BBVA su tabla de movimientos? (hook `limiteDeDetalle`).
 *
 * MEDIDO sobre los ocho estados reales (informe `finanzas-bbva-porque-no-cuadran`, 8/8 y
 * falsado simulando la cura): en tres de ellos el documento imprime, DESPUÉS del pie, una
 * sección de aclaraciones con sus PROPIOS encabezados de columna, y el pie NO la totaliza. Sin
 * límite, `extraerMovimientos` seguía recorriendo páginas después del pie y sumaba al CUADRE un
 * renglón que el banco no cuenta: los tres meses salían `sobra` y los cinco sin esa sección
 * cuadraban. Con el límite, esos tres cuadran EXACTO y los cinco no se mueven ni una fila.
 *
 * Es una corrección de ALCANCE, no de umbral: `verificarContraTotales` y
 * `perfil.tolerancia_centavos` quedan intactos, y el veredicto sigue siendo igualdad exacta.
 *
 * EL LÍMITE LO DECLARA EL DOCUMENTO —dónde imprimió su pie—, jamás una constante nuestra. Se
 * toma el PRIMER renglón que diga el pie (en los estados medidos, `TOTAL CARGOS`, que precede a
 * `TOTAL ABONOS`): el pie es el cierre de la tabla, así que el detalle acaba donde EMPIEZA.
 *
 * Y las filas de más NO desaparecen: `extraerMovimientos` las OMITE con motivo y las CAPTURA en
 * el cajón aparte (`fuera-del-detalle.mjs`), sin clasificarlas.
 */
export function limiteDetalleBBVA(paginas) {
  const anclas = Object.values(ANCLAS_PIE_BBVA);
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    for (let i = 0; i < filas.length; i++) {
      const t = normalizarTexto(filas[i].map((w) => w.texto).join(" "));
      if (anclas.some((re) => re.test(t))) return { pagina: pg.numero, fila: i };
    }
  }
  return null;
}

export function extraerTotalesBBVA(paginas) {
  const claves = {
    cargos: { re: ANCLAS_PIE_BBVA.cargos, negar: false },
    pagos: { re: ANCLAS_PIE_BBVA.pagos, negar: true },
    saldo_anterior: { re: /adeudo del periodo anterior/, negar: false },
    saldo_cierre: { re: /saldo deudor total/, negar: false },
    // SPEC-F2§D1 — the non-revolving component BBVA prints on its own line: "saldo cargo a meses".
    // "saldo deudor total" = regular balance + this component; without it the internal identity
    // (and E1) breaks (surplus) in every month with deferred debt (receipt 0095 §5). A month
    // without deferred debt does not print the line: then `diferidoProbadoPorElResumen` decides.
    saldo_a_meses: { re: /saldo cargo a meses/, negar: false },
  };
  const encontrados = {};
  for (const pg of paginas) {
    for (const fila of agruparFilas(pg.palabras)) {
      const tokens = fila.map((w) => w.texto);
      const texto = tokens.join(" ").toLowerCase();
      for (const [clave, cfg] of Object.entries(claves)) {
        if (encontrados[clave] != null) continue;
        if (!cfg.re.test(texto)) continue;
        for (const t of tokens) { // PRIMER importe de la fila (columna izquierda del resumen)
          const c = parseImporteBBVA(t);
          if (c !== null) { encontrados[clave] = cfg.negar ? -c : c; break; }
        }
      }
    }
  }
  const faltantes = Object.keys(claves).filter((k) => k !== "saldo_a_meses" && encontrados[k] == null);
  if (faltantes.length) return { verificable: false, motivo: "totales-incompletos", faltantes };
  // saldo_a_meses is OPTIONAL (a month without deferred debt does not print it): its absence is
  // not an incomplete total. Printed, it is read; absent, the flow block may still measure it.
  //
  // SPEC-F2§D1/§B10 (recibo 0130) — `resumen` VIAJA APARTE, y la clave está SIEMPRE presente. Los
  // cuatro campos de arriba salen de DOS bloques distintos del documento (`cargos`/`pagos` del
  // PIE DEL DETALLE, los saldos del RESUMEN DEL PERIODO), así que no forman una ecuación: son
  // los operandos del CUADRE, no los de una identidad. La identidad vive en el bloque de flujo
  // que el propio estado imprime, y se lee acá.
  //   · `resumen: {…}`  ⇒ se leyó.
  //   · `resumen: null` ⇒ este perfil TIENE bloque de flujo y NO se pudo leer (ciego), con su
  //     motivo en `resumen_motivo`. NO es lo mismo que "no hay bloque": la ausencia de la CLAVE
  //     es lo que significa eso, y es lo que devuelven los demás perfiles (misma distinción
  //     `ciego`/`vacia` de `cobertura-declarada.mjs`).
  const res = leerResumenBBVA(paginas);
  return {
    verificable: true, ...encontrados,
    saldo_a_meses: encontrados.saldo_a_meses ?? diferidoProbadoPorElResumen(res, encontrados.saldo_cierre),
    resumen: res.ok ? res : null,
    resumen_motivo: res.ok ? null : res.motivo,
  };
}

/**
 * FC-Entry 112 — the deferred balance of a BBVA statement that prints no «saldo cargo a meses» line.
 *
 * The flow block states «saldo cargos» + «saldo cargo a meses» = «saldo deudor total». With the line
 * absent, a block that closes (`identidadDelResumen`, whose second equation then reads «saldo cargos» =
 * «saldo deudor total») measures the deferred balance at zero from two printed figures: 0 is a reading,
 * not a default.
 * Anything short of that keeps it null, which the payments judge reads as unknown, never zero: the block
 * unread, not closing, the two balances apart (deferred debt whose line went unread), or its total not
 * the one the assertion keeps (two readings of one page that disagree choose nothing).
 *
 * @param {{ok:boolean, saldo_regular?:number, saldo_a_meses?:number|null, saldo_cierre?:number}} resumen  `leerResumenBBVA`
 * @param {number} saldoCierre  the «saldo deudor total» the totals read, the one the assertion persists
 * @returns {0|null}
 */
function diferidoProbadoPorElResumen(resumen, saldoCierre) {
  if (!resumen?.ok || resumen.saldo_a_meses != null) return null;
  if (!identidadDelResumen(resumen).verde || resumen.saldo_cierre !== saldoCierre) return null;
  return 0;
}

// Las frases del bloque de flujo, como SECUENCIAS DE PALABRAS y no como regex sobre la fila
// entera. Dos razones medidas: (1) la fila viene FUSIONADA con la columna derecha, así que un
// `/saldo cargo a meses/` sobre el texto completo matchea aunque la frase esté en la otra
// columna y devuelve la x del renglón, no la de la etiqueta; (2) `saldo cargos` y
// `saldo cargo a meses` sólo se distinguen por el token exacto (`cargos` ≠ `cargo`), y un
// substring los confunde.
const FRASES_RESUMEN_BBVA = {
  anterior: ["adeudo", "del", "periodo", "anterior"],
  pagos: ["pagos", "y", "abonos"],
  saldo_regular: ["saldo", "cargos"],
  saldo_a_meses: ["saldo", "cargo", "a", "meses"],
  saldo_cierre: ["saldo", "deudor", "total"],
};

/** Índice del token donde ARRANCA la secuencia de palabras, o −1. Compara token a token, ya
 *  normalizado y sin puntuación (`total:` ⇒ `total`, `(capital)` ⇒ `capital`). */
function indiceDeFrase(fila, palabras) {
  const toks = fila.map((w) => normalizarTexto(w.texto).replace(/[^a-z0-9]/g, ""));
  for (let i = 0; i + palabras.length <= toks.length; i++) {
    if (palabras.every((p, k) => toks[i + k] === p)) return i;
  }
  return -1;
}

const esImporteBBVA = (texto) => parseImporteBBVA(texto) !== null;

/** El primer importe de la fila que está A LA DERECHA de `x` (inclusive). */
function importeDesde(fila, x) {
  return fila.find((w) => w.x >= x && esImporteBBVA(w.texto)) || null;
}

/** Filas del bloque (desde `desde`) donde arranca la frase, con su valor. Sirve para exigir
 *  UNA sola: dos renglones que dicen lo mismo en la misma página no eligen ganador. */
function renglonesDeFrase(filas, palabras, desde) {
  const out = [];
  for (let i = desde; i < filas.length; i++) {
    const j = indiceDeFrase(filas[i], palabras);
    if (j < 0) continue;
    const imp = importeDesde(filas[i], filas[i][j].x);
    if (imp) out.push({ i, valor: parseImporteBBVA(imp.texto) });
  }
  return out;
}

/**
 * SPEC-F2§D1 (recibo 0130) — EL BLOQUE DE FLUJO DE BBVA: `RESUMEN DE CARGOS Y ABONOS DEL
 * PERIODO`, más los tres saldos que lo cierran.
 *
 * POR QUÉ EXISTE. La guarda 1 de §B10 pregunta "¿los totales que el documento imprime cierran
 * entre sí?" y hasta acá se lo preguntaba a los cuatro campos de `extraerTotalesBBVA` — que NO
 * son un bloque: `cargos`/`pagos` salen del PIE DEL DETALLE y los saldos del RESUMEN. Medido
 * sobre los 8 estados reales: la ecuación de esos cuatro cierra en 3 y falla en 5, mientras el
 * bloque que el propio documento imprime cierra en los OCHO. O sea, la guarda acusaba al banco
 * de imprimir totales inconsistentes y era FALSO — el mismo defecto que el recibo 0121 cerró
 * para la convención, ahora en los OPERANDOS. Es la misma frontera que §B11 en
 * santander-crédito y §H1 en hsbc: el bloque que totaliza el detalle y el que narra el periodo
 * son DOS, y no se mezclan.
 *
 * LOS COMPONENTES DE CARGO NO SE LEEN POR ETIQUETA, y es deliberado: son TODO lo que el
 * documento pone entre la apertura (`adeudo del periodo anterior`) y el cierre (`pagos y
 * abonos`), en la columna izquierda, un importe por renglón. Una lista de etiquetas
 * (`intereses`, `comisiones`, `iva`, `anualidad`…) se queda corta el día que BBVA agrega un
 * renglón, y ese día la identidad falla y vuelve a acusar al banco. Lo que SÍ se exige es que
 * ningún renglón del bloque traiga DOS importes en esa columna: ahí no se elige, se niega.
 *
 * EL CORTE DE COLUMNA SE DERIVA DEL DOCUMENTO, jamás es una constante (misma regla que
 * `columnasSantanderDebito`): la página es de dos columnas, `agruparFilas` las fusiona, y la
 * derecha arranca en el primer token de TEXTO que aparece después del valor del ancla.
 *
 * @returns {{ok:true, forma:'bbva', anterior, cargos:number[], pagos, saldo_regular,
 *            saldo_a_meses:number|null, saldo_cierre} | {ok:false, motivo:string}}
 */
export function leerResumenBBVA(paginas) {
  for (const pg of paginas) {
    const filas = agruparFilas(pg.palabras);
    let iAncla = -1, jAncla = -1;
    for (let i = 0; i < filas.length && iAncla < 0; i++) {
      const j = indiceDeFrase(filas[i], FRASES_RESUMEN_BBVA.anterior);
      if (j >= 0) { iAncla = i; jAncla = j; }
    }
    if (iAncla < 0) continue; // el ancla vive en UNA página; en las demás no hay bloque que leer

    const impAncla = importeDesde(filas[iAncla], filas[iAncla][jAncla].x);
    if (!impAncla) return { ok: false, motivo: "resumen-sin-valor-de-apertura" };

    // El corte de columna, DERIVADO: el primer token de texto a la derecha del valor del ancla.
    // Sin columna derecha el bloque es de una sola columna y no hay nada que recortar.
    const primeroDerecha = filas[iAncla].find(
      (w) => w.x > impAncla.x && !esImporteBBVA(w.texto) && formaToken(w.texto) === "TXT",
    );
    const xCorte = primeroDerecha ? primeroDerecha.x : Infinity;

    const pagos = renglonesDeFrase(filas, FRASES_RESUMEN_BBVA.pagos, iAncla + 1);
    if (!pagos.length) return { ok: false, motivo: "resumen-sin-cierre-de-bloque" };
    if (pagos.length > 1) return { ok: false, motivo: "resumen-cierre-ambiguo" };
    const iPagos = pagos[0].i;

    const cargos = [];
    for (let i = iAncla + 1; i < iPagos; i++) {
      const imps = filas[i].filter((w) => w.x < xCorte && esImporteBBVA(w.texto));
      if (imps.length > 1) return { ok: false, motivo: "resumen-renglon-ambiguo" };
      if (imps.length === 1) cargos.push(parseImporteBBVA(imps[0].texto));
    }

    // Los tres saldos que CIERRAN el bloque. `saldo_a_meses` es OPCIONAL (un mes sin deuda a
    // meses no lo imprime) — la misma doctrina que arriba; los otros dos son obligatorios,
    // porque sin ellos no hay contra qué cerrar y adivinarlo sería inventar la comprobación.
    const saldos = {};
    for (const clave of ["saldo_regular", "saldo_a_meses", "saldo_cierre"]) {
      const hits = renglonesDeFrase(filas, FRASES_RESUMEN_BBVA[clave], iAncla);
      if (hits.length > 1) return { ok: false, motivo: `resumen-${clave.replace(/_/g, "-")}-ambiguo` };
      if (hits.length === 1) saldos[clave] = hits[0].valor;
    }
    if (saldos.saldo_regular == null) return { ok: false, motivo: "resumen-sin-saldo-regular" };
    if (saldos.saldo_cierre == null) return { ok: false, motivo: "resumen-sin-saldo-cierre" };

    return {
      ok: true, forma: "bbva",
      anterior: parseImporteBBVA(impAncla.texto),
      cargos,
      pagos: pagos[0].valor,
      saldo_regular: saldos.saldo_regular,
      saldo_a_meses: saldos.saldo_a_meses ?? null,
      saldo_cierre: saldos.saldo_cierre,
    };
  }
  return { ok: false, motivo: "resumen-sin-apertura" };
}
