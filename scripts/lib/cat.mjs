// cat — el Costo Anual Total de una tarjeta, y el SUPUESTO sin el cual no es un dato.
//
// SPEC-finanzas§CAT. PURO: sin `fs`, sin red, sin reloj.
//
// QUÉ ES, EN LOS TÉRMINOS DE ESTE SISTEMA
// ---------------------------------------
// El CAT es un PORCENTAJE, como `tasa`, y ahí se acaba el parecido:
//   · `tasa` es un precio SIMPLE —la tasa de interés anual ordinaria— y es lo que cobra el
//     interés mes a mes. Por eso `ordenPayoff` ordena la avalancha por ella.
//   · el CAT es una cifra COMPUESTA que el emisor PUBLICA: interés más comisiones y otros
//     cargos, anualizados, bajo un supuesto que elige el banco. No se deriva de los
//     movimientos y NO SE PUEDE RECALCULAR desde el ledger — ni con el ledger entero, porque
//     su fórmula incluye cargos que este sistema no modela y un supuesto que no es el uso
//     real de nadie.
//
// ¿ES VERIFICABLE EN EL MISMO SENTIDO QUE `tasa`? SÍ, y por la misma razón exacta: en este
// repo «verificado» significa QUE EL NÚMERO SALIÓ DE UN DOCUMENTO y no de la memoria de
// alguien (`FUENTES_QUE_VERIFICAN`). Un estado de cuenta que imprime el CAT lo verifica igual
// que imprime la tasa. Lo que NO significa, ni para uno ni para el otro, es que el sistema
// haya comprobado la cifra contra otra cosa: `tasa` tampoco se cruza contra los intereses
// cobrados. El CAT no es «menos verificable»; es IGUAL de verificable y MENOS derivable.
//
// LA DIFERENCIA REAL, Y ES LA QUE MANDA ACÁ
// -----------------------------------------
// **Un CAT sin su supuesto no es un dato: es una impresión.** El CAT mexicano se publica
// acotado —«sin IVA», «calculado al <fecha>», «para un saldo promedio de <supuesto>»— y esa
// letra chica es parte de la cifra, no una nota al pie. Dos tarjetas cuyos CAT se publicaron
// bajo supuestos distintos no son comparables, y compararlas es justo lo primero que alguien
// va a querer hacer con este campo.
//
// Por eso `catDeTarjeta` NIEGA CON MOTIVO en vez de devolver el número pelado, igual que
// `montoDeIngreso` (perfil-laboral) y `claseDeGastoFijo` (gasto-fijo). **Nunca leas
// `t.cat` a pelo.** Un consumidor que lo haga imprime un porcentaje sin decir bajo qué
// supuesto se publicó, que es la forma de mentir por omisión que este campo tiene de fábrica.

/** Los motivos por los que el CAT de una tarjeta NO se puede entregar. Vocabulario CERRADO. */
export const MOTIVOS_CAT = {
  ausente: "esta tarjeta no tiene CAT declarado",
  "sin-supuesto": "hay CAT pero no el supuesto bajo el que se publicó — un porcentaje sin su acotación no es comparable",
  "no-numerico": "el CAT declarado no tiene forma de porcentaje",
};

/** `12.5`, `"12.5"`, `"12.5%"`, `"12,5 %"` → 12.5. Cualquier otra cosa → null. */
export function catNumerico(v) {
  if (v == null) return null;
  const limpio = String(v).replace(",", ".").replace(/\s|%/g, "");
  // La cadena VACÍA se rechaza antes de llegar a `Number`, que la convierte en 0 —un valor
  // finito— y devolvería «el CAT es cero» sobre un campo sin llenar. Es el mismo error que
  // `?? 0` sobre un ingreso no declarado, escrito con otra sintaxis.
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/**
 * El CAT de una tarjeta, o la NEGATIVA con su motivo.
 *
 * Devuelve `{ ok: true, cat, supuesto }` o `{ ok: false, motivo, glosa }`.
 *
 * FAIL-CLOSED EN LOS DOS SENTIDOS, y el segundo es el que importa: un CAT presente SIN
 * supuesto se NIEGA. Devolverlo «porque el número está» sería exactamente el comportamiento
 * que vuelve al campo peligroso — el consumidor lo imprime, alguien compara dos tarjetas, y
 * nadie se entera de que una está calculada sin IVA y la otra no.
 */
export function catDeTarjeta(t = {}) {
  const crudo = t?.cat;
  if (crudo == null || String(crudo).trim() === "") return negar("ausente");
  const n = catNumerico(crudo);
  if (n == null) return negar("no-numerico");
  const supuesto = t?.cat_supuesto;
  if (supuesto == null || String(supuesto).trim() === "") return negar("sin-supuesto");
  return { ok: true, cat: n, supuesto: String(supuesto).trim() };
}

const negar = (motivo) => ({ ok: false, motivo, glosa: MOTIVOS_CAT[motivo] });

/**
 * EL PAR SE ESCRIBE JUNTO — la regla, UNA sola vez, para las DOS puertas que escriben.
 *
 * La usan `validarTarjeta` (el guard de la proyección) y `set-tarjeta` (el guard del CLI,
 * sobre la fila RESULTANTE). Escrita dos veces, la que se quedara atrás dejaría entrar un CAT
 * sin supuesto por su puerta — y fue exactamente lo que pasó mientras esto no existía: la lib
 * rechazaba y el CLI escribía, medido el 2026-09-16.
 *
 * Sólo muerde en una dirección: CAT sin supuesto se RECHAZA; supuesto sin CAT se acepta. Un
 * supuesto huérfano es inútil pero no engaña a nadie, y rechazarlo obligaría a teclear los dos
 * en el mismo comando cuando `set-*` tiene que poder editar de a un campo.
 *
 * `fila` en espacio de CAMPO: `{cat, cat_supuesto}`.
 */
export function erroresDeCat(fila = {}) {
  const hay = (v) => v != null && String(v).trim() !== "";
  return hay(fila.cat) && !hay(fila.cat_supuesto) ? ["cat-sin-supuesto"] : [];
}

/**
 * La fila de CAT que quedaría después de este comando: lo que ya estaba en el modelo más lo
 * que el comando escribe. Hermana de `filaResultante`, y existe por lo mismo — `set-*` es
 * INCREMENTAL, y juzgar sólo las banderas de hoy deja escribir el par incoherente en dos pasos
 * (`--cat` hoy, `--cat-supuesto` nunca).
 *
 * Las claves de `args` son las BANDERAS tal como llegan del CLI (`cat`, `cat-supuesto`).
 */
export function catResultante(args = {}, previa = {}) {
  const tomar = (dado, previo) => (dado != null && String(dado).trim() !== ""
    ? String(dado).trim()
    : (previo == null || String(previo).trim() === "" ? null : previo));
  return {
    cat: tomar(args.cat, previa.cat),
    cat_supuesto: tomar(args["cat-supuesto"], previa.cat_supuesto),
  };
}

/**
 * La NOTA que toda salida que rinda un CAT tiene que imprimir — incluida la negativa.
 * Hermana de `efectoDeGastoFijo` y `efectoDePrestacion`: la derivación viaja con el número,
 * así que imprimir el uno sin el otro pide un esfuerzo deliberado.
 *
 * NO LLEVA EL NÚMERO. La glosa describe el supuesto, que es texto del banco; el porcentaje
 * lo imprime quien lo tenga permitido y por su cuenta. Así esta función se puede usar en
 * superficies leak-safe sin filtrar la cifra.
 */
export function notaDeCat(t = {}) {
  const r = catDeTarjeta(t);
  if (!r.ok) return `CAT no disponible: ${r.glosa}`;
  return `CAT publicado por el emisor bajo su propio supuesto (${r.supuesto}); NO se recalcula desde los movimientos`;
}

/**
 * ¿Pueden compararse los CAT de estas tarjetas?
 *
 * Sólo si TODAS lo tienen y TODAS declaran EL MISMO supuesto, literalmente. No se normaliza
 * el texto más allá de espacios y mayúsculas: «sin IVA» y «más IVA» difieren en una palabra
 * y en el resultado, y cualquier normalización más agresiva termina declarando iguales dos
 * supuestos que no lo son. Ante la duda, NO comparable — es la dirección barata del error.
 */
export function catComparable(tarjetas = []) {
  const leidas = tarjetas.map((t) => ({ etiqueta: t?.etiqueta ?? null, r: catDeTarjeta(t) }));
  const sinCat = leidas.filter((x) => !x.r.ok);
  if (sinCat.length) {
    return { ok: false, motivo: "falta-cat", etiquetas: sinCat.map((x) => x.etiqueta), n: sinCat.length };
  }
  const supuestos = new Set(leidas.map((x) => x.r.supuesto.toLowerCase().replace(/\s+/g, " ").trim()));
  if (supuestos.size > 1) return { ok: false, motivo: "supuestos-distintos", n: supuestos.size };
  return { ok: true, n: leidas.length };
}
