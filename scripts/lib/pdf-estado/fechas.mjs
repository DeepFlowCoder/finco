// pdf-estado/fechas — resolución de fechas de movimiento.

import { formaToken, normalizarTexto } from "./tokens.mjs";

function diasEnMes(anio, mes) {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/**
 * Días sueltos (`DD`) + periodo del estado → fechas ISO completas.
 *
 * PROBLEMA REAL: un estado con corte a mitad de mes abarca DOS meses, y la fila sólo trae
 * el día. No se adivina: se DERIVA del orden cronológico. Un descenso en el día marca el
 * cruce de mes. Cero descensos = mes ambiguo si no se declara `mesInicio` ⇒ FAIL-CLOSED.
 *
 * @param {number[]} dias
 * @param {string} periodo `YYYY-MM` (validado por custodia al ingreso)
 * @param {{mesInicio?: string}} opts `mesInicio` = `YYYY-MM` explícito para el primer bloque
 * @returns {{ok:boolean, fechas?:string[], motivo?:string, cruces?:number}}
 */
export function resolverFechas(dias, periodo, opts = {}) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(periodo || ""));
  if (!m) return { ok: false, motivo: "periodo-mal-formado" };
  const anioFin = Number(m[1]);
  const mesFin = Number(m[2]);
  if (dias.length === 0) return { ok: true, fechas: [], cruces: 0 };

  const descensos = [];
  for (let i = 1; i < dias.length; i++) if (dias[i] < dias[i - 1]) descensos.push(i);

  if (descensos.length > 1) {
    return { ok: false, motivo: "orden-no-monotono", cruces: descensos.length };
  }

  // Mes del PRIMER bloque.
  let anioIni = anioFin;
  let mesIni = mesFin;
  if (opts.mesInicio) {
    const mi = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(opts.mesInicio));
    if (!mi) return { ok: false, motivo: "mes-inicio-mal-formado" };
    anioIni = Number(mi[1]);
    mesIni = Number(mi[2]);
  } else if (descensos.length === 1) {
    // Hay cruce: el bloque previo es el mes anterior al del periodo.
    mesIni = mesFin - 1;
    if (mesIni === 0) { mesIni = 12; anioIni = anioFin - 1; }
  }
  // descensos === 0 y sin mesInicio ⇒ todo cae en el mes del periodo (caso normal de
  // estado que no cruza mes). No es ambiguo: el periodo lo declara custodia.

  const corte = descensos.length === 1 ? descensos[0] : dias.length;
  const fechas = [];
  for (let i = 0; i < dias.length; i++) {
    const enPrimerBloque = i < corte;
    const a = enPrimerBloque ? anioIni : anioFin;
    const mm = enPrimerBloque ? mesIni : mesFin;
    const d = dias[i];
    if (!Number.isInteger(d) || d < 1 || d > diasEnMes(a, mm)) {
      return { ok: false, motivo: "dia-invalido-para-el-mes" };
    }
    fechas.push(`${a}-${String(mm).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return { ok: true, fechas, cruces: descensos.length };
}

/**
 * Días sueltos + periodo + DÍA DE CORTE → fechas ISO. Regla INDEPENDIENTE DEL ORDEN.
 *
 * POR QUÉ existe: medido sobre un estado real, los movimientos vienen SECCIONADOS (bloques
 * independientes, cada uno ordenado por su cuenta ⇒ 3 descensos). La derivación cronológica
 * de `resolverFechas` no aplica a esa forma. Con el día de corte la asignación es por FILA,
 * no por secuencia: un estado con corte el día C abarca (mes-1, C+1) … (mes, C), así que
 * `dia > C` cae en el mes anterior y `dia <= C` en el mes del periodo.
 *
 * `periodo` = el mes en que CAE el corte (convención; custodia ya lo valida como YYYY-MM).
 * El día de corte no es un dato nuevo: es el mismo que pide `SPEC-finanzas§calendario-pagos`
 * y que ya vive en la columna `tarjeta.corte` del modelo de onboarding.
 */
export function resolverFechasPorCorte(dias, periodo, corte) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(periodo || ""));
  if (!m) return { ok: false, motivo: "periodo-mal-formado" };
  const c = Number(corte);
  if (!Number.isInteger(c) || c < 1 || c > 31) return { ok: false, motivo: "corte-invalido" };
  const anioFin = Number(m[1]);
  const mesFin = Number(m[2]);
  let mesIni = mesFin - 1;
  let anioIni = anioFin;
  if (mesIni === 0) { mesIni = 12; anioIni = anioFin - 1; }

  const fechas = [];
  let previos = 0;
  for (const d of dias) {
    if (!Number.isInteger(d) || d < 1 || d > 31) return { ok: false, motivo: "dia-fuera-de-rango" };
    const anterior = d > c;
    if (anterior) previos++;
    const a = anterior ? anioIni : anioFin;
    const mm = anterior ? mesIni : mesFin;
    if (d > diasEnMes(a, mm)) return { ok: false, motivo: "dia-invalido-para-el-mes" };
    fechas.push(`${a}-${String(mm).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return { ok: true, fechas, cruces: previos > 0 && previos < dias.length ? 1 : 0, en_mes_anterior: previos };
}

// ─── BBVA: fecha explícita DD-MMM-YYYY en el token (recibo 0094) ───
// A diferencia de Amex —donde el mes se INFIERE del día contra el corte— BBVA imprime día,
// mes Y año en un solo token compuesto `DD-MMM-YYYY`. `formaToken` lo clasifica TXT (no matchea
// RE_DD) y `esMovimientoGenerico` lo rechaza por construcción. El camino es AISLADO: el
// predicado del perfil `bbva` lee el token CRUDO, sin tocar el vocabulario global de formaToken.
export const MES_BBVA = { ENE: 1, FEB: 2, MAR: 3, ABR: 4, MAY: 5, JUN: 6, JUL: 7, AGO: 8, SEP: 9, OCT: 10, NOV: 11, DIC: 12 };

/** `DD-MMM-YYYY` → { dia, mes, anio } o null. NO es formaToken: es lectura del token crudo. */
export function parseFechaBBVA(token) {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/.exec(String(token || "").trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = MES_BBVA[m[2].toUpperCase()];
  const anio = Number(m[3]);
  if (!mes || !Number.isInteger(dia) || dia < 1 || !Number.isInteger(anio)) return null;
  return { dia, mes, anio };
}

/** Fechas ya explícitas → ISO, validando día-en-mes. Sin inferencia de mes ni de cruce. */
export function resolverFechasExplicitas(fechas) {
  const out = [];
  for (const f of fechas) {
    if (!f || !Number.isInteger(f.anio) || !Number.isInteger(f.mes) || f.mes < 1 || f.mes > 12) {
      return { ok: false, motivo: "fecha-no-legible" };
    }
    const d = f.dia;
    if (!Number.isInteger(d) || d < 1 || d > diasEnMes(f.anio, f.mes)) {
      return { ok: false, motivo: "dia-invalido-para-el-mes" };
    }
    out.push(`${f.anio}-${String(f.mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  }
  return { ok: true, fechas: out, cruces: 0 };
}

/**
 * PERFILES por emisor. El ESQUELETO (bbox → filas → validación) es compartido; lo específico
 * por banco es sólo dónde caen las columnas y cómo se llama cada total.
 *
 * `generico` reconoce la forma medida sobre un estado real: la fila arranca con el DÍA y
 * termina con el IMPORTE, con la descripción en medio.
 *
 * `signo`: convención de la columna de importe del ESTADO hacia el ledger.
 *   -1 ⇒ importe (+) en el estado = cargo/compra = ledger NEGATIVO (default tarjeta de crédito).
 * `etiquetasTotales`: null ⇒ el perfil NO declara el bloque de totales ⇒ la verificación
 *   contra totales queda NO-VERIFICABLE (exit 3), NUNCA un verde falso.
 * `convencionSaldo` (SPEC-F1§A2): 'deuda' | 'activo' — decide el signo de Δ de la aserción
 *   de saldo. Default 'deuda': los estados de hoy son tarjetas de crédito. Un perfil que
 *   declare `saldo_anterior` / `saldo_cierre` en `etiquetasTotales` persiste su aserción.
 */
// Forma de movimiento compartida: la fila arranca con DÍA y termina con IMPORTE, con TXT en
// medio. `amex` la HEREDA sin cambios — la sobre-captura de movimientos de amex (SPEC-F2§B3a,
// diagnóstico en vivo) es un hueco APARTE del modo tabla-resumen; se tipifica en su cláusula.
export function esMovimientoGenerico(tokens, minTokens = 3) {
  if (tokens.length < minTokens) return false;
  const formas = tokens.map(formaToken);
  if (formas[0] !== "DD") return false;
  if (formas[formas.length - 1] !== "IMPORTE") return false;
  return formas.slice(1, -1).includes("TXT");
}

/**
 * Implements: SPEC-F2§B8 — la fila-CRÉDITO SIN DÍA. Un crédito real (marcado `CR`) que el
 * documento imprime SIN día inicial y con el importe en el INTERIOR (el marcador CR cierra la
 * fila). `esMovimientoGenerico` la rechaza por DOBLE motivo (formas[0]≠DD y formas[last]≠IMPORTE)
 * y el canario de §B5 la marcaba `credito_no_capturado` — el crédito real perdido de 2026-06.
 * Silueta CALIBRADA contra el PDF real (leak-safe, §B5: jamás de memoria): `TXT TXT IMPORTE TXT TXT`,
 * un solo IMPORTE, `CR` presente, sin DD inicial. Discriminadores (predicado sobre FORMA, nunca
 * contenido):
 *   · lleva un token `CR` y NO es la fila de leyenda,
 *   · EXACTAMENTE un IMPORTE — dos ⇒ es un crédito FX (otra cura: §B5 Feb), no ésta,
 *   · NO arranca con DD — con día es un movimiento normal, ya capturado.
 * Predicado COMPARTIDO por la captura (`extraerMovimientos`) y el canario (`clasificarMarcadoresCR`):
 * si divergieran, el crédito muere en silencio en una de las dos vistas — la lección de §B5.
 */
export function esCreditoSinDia(tokens) {
  if (!tokens || tokens.length < 2) return false;
  const texto = normalizarTexto(tokens.join(" "));
  if (/cr *credito|abreviacion|significado/.test(texto)) return false; // leyenda, no un movimiento
  if (!tokens.some((t) => /^cr$/i.test(t))) return false;
  if (formaToken(tokens[0]) === "DD") return false;
  return tokens.filter((t) => formaToken(t) === "IMPORTE").length === 1;
}
