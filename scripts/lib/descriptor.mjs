// descriptor — qué parte del texto de un movimiento NOMBRA algo y qué parte es el FORMATO del banco.
//
// POR QUÉ EXISTE (P2 de la categorización, recibo de la sesión de grupos). Dos herramientas miran el
// residuo para decir «estos movimientos son la misma cosa»: `proponer` (un token que se comería lo
// que falta) y la sesión de grupos (`grupos-residuo.mjs`, la cabeza del descriptor). Las dos se
// equivocaban por el mismo lado: tomaban el FORMATO del banco por un NOMBRE. Medido sobre una copia
// del ledger del capitán (2026-10-06):
//
//  · EL SPEI QUE EL OCR LEYÓ MAL. La palabra `SPEI` llega como `SPEl`, `SPE|`, `SPEIl`, `SPEl|`,
//    `SPE]` y `SPEI|` (7 formas en las dos cuentas de débito). Fuera de `spei`, cualquier sonda que
//    separe «palabras del banco» de «lo demás» se queda con `spel` como si fuera alguien — y así se
//    leyó, con el capitán delante: no hay tal persona.
//  · EL PREFIJO DE FECHA DE AMEX. 868 de los 1 016 movimientos de las dos amex arrancan con
//    `de <mes>` (el resto de la fecha que su lector deja en la descripción). Con eso delante, ningún
//    comercio de amex ENCABEZA su descriptor, y `proponer` los rotula a todos «probablemente
//    ubicación» — o propone `de mayo` como regla.
//  · LA CÁSCARA DE LA TRANSFERENCIA. `pago transferencia spei hora <hh:mm:ss>` es el 41% del dinero
//    de cargos sin categoría y no nombra a NADIE: el banco no imprime al beneficiario. Una regla de
//    texto sacada de ahí metería todas las transferencias de la cuenta en una sola categoría.
//  · LA PASARELA DE PAGO DELANTE DEL COMERCIO. `paypal *<comercio>` y `mercadopago *<comercio>`
//    nombran a la pasarela, no al comercio; sin saltarla, la cabeza del grupo es la pasarela y un
//    grupo mezcla comercios distintos (informe de clasificación §2.3). Se salta igual que el formato
//    (`INTERMEDIARIOS_DE_PAGO`, cerrada), y tampoco se usa en el juez: `categorizar()` sigue leyendo
//    el texto crudo.
//
// LA CORRECCIÓN DEL OCR ES CERRADA, NO UN MAPA GENERAL (la doctrina de AGENTS.md «Un glifo confundido
// NO se adivina»): sólo una palabra ENTERA que es `spe` + uno o dos glifos que el OCR confunde con la
// `I` vuelve a ser `spei`. No toca ninguna otra palabra, y NO se usa en el juez de la taxonomía
// (`categorizar.mjs` sigue leyendo el texto crudo): esto decide cómo se AGRUPA y qué se PROPONE, no
// qué categoría tiene un movimiento.
//
// PURO. No ve montos.

/** Los meses con su nombre completo (el prefijo de amex los imprime así; `setiembre` es variante). */
export const MESES = Object.freeze([
  "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
  "septiembre", "setiembre", "octubre", "noviembre", "diciembre",
]);

// `spe` + 1..2 glifos de la `I` (i · l · 1 · | · ] · !) + puntuación final. Medidas: spei, spel,
// spe|, speil, spel|, spe], spei|. Cualquier otra palabra queda como estaba.
const RE_SPEI_OCR = /^spe[il1|\]!]{1,2}([.,;:]*)$/i;

/** Devuelve el texto con cada variante OCR de `SPEI` (palabra entera) escrita `spei`. */
export function normalizarSpei(texto) {
  return String(texto ?? "").split(/(\s+)/).map((t) => {
    const m = RE_SPEI_OCR.exec(t);
    return m ? `spei${m[1]}` : t;
  }).join("");
}

const RE_PREFIJO_FECHA = new RegExp(`^\\s*de\\s+(?:${MESES.join("|")})(?=\\s|$)\\s*`, "i");

/** Quita el `de <mes>` del ARRANQUE (el resto de la fecha que deja el lector de amex). */
export function quitarPrefijoDeFecha(texto) {
  return String(texto ?? "").replace(RE_PREFIJO_FECHA, "");
}

/** El texto sobre el que se agrupa y se proponen reglas: SPEI normalizado y sin prefijo de fecha. */
export function textoParaAgrupar(descripcion) {
  return quitarPrefijoDeFecha(normalizarSpei(descripcion));
}

/**
 * Palabras del FORMATO del banco: nunca nombran un comercio ni una persona, así que nunca son la
 * cabeza de un grupo ni, solas, una regla. Lista CERRADA y genérica (sin nombres de nadie); las de
 * menos de tres letras no hace falta listarlas: nunca son cabeza. `hora` y `codi` están MEDIDAS: son
 * la palabra que sigue a `spei` en 101 de las transferencias de salida de las cuentas de débito.
 */
export const VOCABULARIO_DE_FORMATO = new Set([
  ...MESES,
  "pago", "pagos", "transferencia", "transferencias", "transf", "spei", "hora", "codi",
  "abono", "abonos", "cargo", "cargos", "compra", "deposito", "depósito", "retiro", "retiros",
  "domiciliacion", "domiciliación", "recibido", "recibida", "enviado", "enviada", "envio", "envío",
  "tarjeta", "credito", "crédito", "debito", "débito", "cuenta", "cuentas",
  "ref", "referencia", "concepto", "rastreo", "clave", "folio", "operacion", "operación",
  "internet", "linea", "línea", "movil", "móvil", "electronica", "electrónica",
  "interbancaria", "interbancario", "mxn", "usd", "iva", "isr", "msi", "meses", "intereses",
  "comision", "comisión", "por", "para", "con", "del", "las", "los", "sin", "favor",
  "beneficiario", "ordenante",
]);

/**
 * INTERMEDIARIOS DE PAGO: el nombre de una pasarela no NOMBRA al comercio que cobró, igual que
 * `pago` o `spei` no nombran a nadie. Van DELANTE del comercio en el descriptor de la tarjeta
 * (`PAYPAL *<comercio>`, `MERCADOPAGO *<comercio>`), así que si no se saltan, la cabeza del grupo
 * es la pasarela y UN grupo mezcla a todos los comercios que pasan por ella (medido en el informe
 * de clasificación: 10 grupos, ~29 comercios). Nombres PÚBLICOS de pasarelas, no datos del capitán.
 * Lista CERRADA: una pasarela nueva entra acá con su medición, no por analogía.
 */
export const INTERMEDIARIOS_DE_PAGO = new Set([
  "paypal", "mercadopago", "clip", "openpay", "payu", "netpay", "conekta", "stripe",
]);

/** ¿La palabra (ya normalizada) es el nombre de una pasarela de pago? */
export function esIntermediarioDePago(w) {
  return INTERMEDIARIOS_DE_PAGO.has(String(w ?? "").toLowerCase());
}

/** ¿La palabra (ya normalizada) es del formato del banco (palabra de formato O pasarela de pago)? */
export function esPalabraDeFormato(w) {
  const s = String(w ?? "").toLowerCase();
  return VOCABULARIO_DE_FORMATO.has(s) || INTERMEDIARIOS_DE_PAGO.has(s);
}

/**
 * Lo que viene DESPUÉS de estas frases es el beneficiario que el banco imprimió. Lista CERRADA con
 * la única forma medida (`… spei transferencia a <beneficiario>`): sin ella, la palabra de formato
 * que va entre `transf` y `spei` sería la cabeza de todas esas transferencias, y un solo grupo
 * mezclaría a todas las personas.
 */
export const MARCADORES_DE_BENEFICIARIO = Object.freeze(["transferencia a "]);

/**
 * ¿El texto lleva la FORMA de una mecánica (una regla de `mecanica.*` o la forma que su par exige,
 * p. ej. `domiciliacion`)? Devuelve el id de esa categoría, o null. Una fila así que quedó sin
 * categoría está esperando ESTRUCTURA (un par) o una declaración, no una regla de comercio:
 * `proponer-reglas` la deja fuera de su residuo («excluir traspasos»).
 */
export function formaDeTraspaso(descripcion, tax) {
  const d = String(descripcion ?? "").toLowerCase();
  for (const c of tax?.categorias || []) {
    if (c.tipo !== "mecanica") continue;
    const formas = [...(c.reglas || []), ...(c.por_par?.reglas || [])];
    if (formas.some((r) => d.includes(String(r).toLowerCase()))) return c.id;
  }
  return null;
}
