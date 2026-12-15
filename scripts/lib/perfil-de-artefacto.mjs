// perfil-de-artefacto — UNA sola resolución de perfil, DERIVADA DEL ARTEFACTO.
//
// EL DEFECTO QUE CURA (P1): el perfil se decidía por PROCESO, no por dato.
//   · ingesta-pdf:  args.institucion === "amex"  → comparación de string EXACTA.
//     La etiqueta real de un archivo es su carpeta ("amex/Amex2"), que NUNCA es
//     igual a "amex", así que caía en `generico`.
//   · regresion-estados:  el perfil era UN flag GLOBAL del árbol entero.
//   Dos códigos distintos con el MISMO bug: el resultado dependía de cómo se
//   escribió el comando, no de los bytes. Ese flag produjo tres diagnósticos
//   falsos y —peor— es fail-open: `generico` no declara totales, así que la
//   ingesta entra SIN aserción de saldo y sale con exit 0.
//
// LA CURA: el perfil sale del ARTEFACTO — de la FORMA de su ruta relativa bajo
// data/estados_cuenta/ (`claveDePerfil`, T1; antes era sólo el primer segmento).
// Una función, un lugar, TRES llamadores (ingesta-pdf, regresion-estados Y
// re-veredicto — este último se sumó después; el comentario decía "dos" y ese
// error de conteo ya indujo un tropiezo). `--perfil` queda SOLO como override
// explícito de un --file puntual.
//
// LEAK-SAFE: acá adentro sólo entran nombres de CARPETA. Ni contenido, ni montos.

import { PERFILES, perfilesDisponibles } from "./pdf-estado.mjs";

// ─────────────────────────────────────────────────────────────────────────────
// TRES derivaciones distintas sobre la MISMA ruta — NO son copias, contestan
// preguntas distintas. Que quede dicho en voz alta, o vuelven a fusionarse (ya
// pasó con perfiles.json vs PERFILES, y con el `=== "amex"` que apareció TRES
// veces). La regla del repo: si aparece una segunda copia de esta lógica, vuelve
// el bug. Por eso cada una vive en UN lugar y dice qué NO es:
//
//   · resolverCuenta({carpeta, archivo})  (resolver-cuenta.mjs) — IDENTIDAD: ¿de
//     qué CUENTA es? Usa carpeta + NOMBRE DE ARCHIVO + vocabulario del documento.
//     Separa las DOS cuentas débito de un mismo emisor; desde que `rutaDeArchivo`
//     conserva el discriminador, la CARPETA ya las separa y esta función la
//     reconoce en vez de volver a concatenarla. NO elige lector.
//   · claveDePerfil(institucion)          (acá)                — LECTOR: ¿con qué
//     PLANTILLA se lee? Usa SÓLO la forma de la ruta. Las dos cuentas de débito
//     comparten clave (mismo lector, mismo producto del mismo banco) aunque
//     resolverCuenta les dé identidad distinta. NO decide identidad de cuenta.
//   · cobertura (cobertura.mjs)                                — CONTEO: la unidad
//     (cuenta, periodo). Consume la identidad de resolverCuenta, no deriva la suya.
// ─────────────────────────────────────────────────────────────────────────────

// Emisores con UN SOLO LECTOR aunque su carpeta tenga sub-carpetas: el sub-segmento
// es otra CUENTA/tarjeta pero se lee con la MISMA plantilla. Hoy sólo amex — amex y
// amex/Amex2 comparten lector `amex` (§4 firmada, commit 469d8d6: el corte los
// distingue en el MODELO, no en el perfil ⇒ Amex2 NO obtiene clave propia; esto es
// CORRECTO, no un olvido — si en T5 se lee como falta, es esto).
const LECTOR_UNICO = new Set(["amex"]);

/**
 * PRIMER segmento de la ruta relativa = la INSTITUCIÓN (clave de bendición y de
 * cobertura). "amex/Amex2" → "amex"; "_cuentas/santander" → "_cuentas"; "" → "".
 * NO es la clave del lector — para eso, `claveDePerfil`. Tolera "/" o "\", vacíos
 * y espacios.
 */
export function institucionRaiz(institucion) {
  const segs = String(institucion || "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);
  return segs[0] || "";
}

/**
 * El BANCO de una ruta relativa: el segmento con el que `ops/dev/senalar-ocr.sh` encuentra la
 * carpeta (`find -iname "*<banco>*"`). Es `institucionRaiz` salvo por las cuentas de
 * captación (`_cuentas/<banco>`), cuyo primer segmento es `_cuentas` y no sirve para
 * encontrar nada: el banco es el SEGUNDO segmento (misma regla 1 de `claveDePerfil`, pero
 * SIN el sufijo `-débito` que ésta añade para nombrar al LECTOR — el banco nombra la CARPETA).
 *
 * NO es la clave del lector ni la identidad de cuenta: es la etiqueta de banco para el
 * atajo de señalar. `_cuentas/santander` → "santander", `santander/likeu` → "santander",
 * `hsbc` → "hsbc".
 */
export function bancoDeInstitucion(institucion) {
  const segs = String(institucion || "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);
  if (segs.length === 0) return "";
  const raiz = segs[0].toLowerCase();
  if (raiz === "_cuentas") return (segs[1] || "").toLowerCase();
  return raiz;
}

/**
 * claveDePerfil — de qué LECTOR (plantilla de perfil) es un artefacto, DERIVADO de
 * la FORMA de su ruta. NO consulta PERFILES: sólo dice qué clave le corresponde; si
 * ese perfil-lector aún no nace, es asunto de `resolverPerfil` (fallback B, C4).
 *
 * PRINCIPIO (firmado C4): la clave identifica al LECTOR, y el sufijo de tipo aparece
 * SÓLO cuando un emisor necesita MÁS DE UN lector. Hoy sólo santander lo necesita
 * (débito bajo `_cuentas/`, crédito bajo su propia carpeta = plantillas distintas)
 * ⇒ lleva sufijo. amex/bbva/hsbc tienen UN solo lector ⇒ sin sufijo. Por eso
 * `_cuentas/santander`→`santander-débito` y `bbva`→`bbva` NO son inconsistentes: el
 * sufijo no marca "tipo", marca "cuál de los varios lectores del emisor". El tipo
 * (deuda/activo) ya vive en `convencionSaldo` del perfil (guard 0086): meterlo
 * también en la clave sería una SEGUNDA copia del mismo hecho.
 *
 * ⚠ NO ESTABLE bajo cambio de cardinalidad: el día que un emisor de un segmento
 * necesite dos lectores (p.ej. si se abre una cuenta de débito en bbva), su clave
 * pasa de `bbva` a `bbva-débito` y hay que migrar los ya-cargados. No se resuelve
 * hoy — queda anotado para que no sorprenda.
 *
 * Reglas firmadas (1-3 acá; el fallback B vive en resolverPerfil):
 *  1. `_cuentas/<banco>[/<cuenta>]` → `<banco>-débito`  (cuenta de débito; SIEMPRE por el
 *     2º segmento). El 3er segmento es la CUENTA, y a propósito no participa: dos cuentas
 *     de débito del mismo banco son el mismo producto y se leen con la MISMA plantilla —
 *     lo que las distingue es su identidad (`resolverCuenta`), no su lector. Por eso
 *     separar las carpetas no movió ninguna clave de perfil ni pidió migración.
 *  2. `<banco>/<tarjeta>` → `<banco>-crédito`  (tarjeta de crédito). Excepción amex
 *     (LECTOR_UNICO): `amex/*` → `amex`, sin sufijo.
 *  3. `<banco>`           → `<banco>`          (un producto por carpeta ⇒ sin sufijo).
 *  (sin ruta derivable    → `generico`).
 *
 * @param {string} institucion ruta relativa bajo data/estados_cuenta/ (p.ej.
 *        "_cuentas/santander", "santander/likeu", "bbva", "amex/Amex2").
 * @returns {string} la clave del lector (o "generico" si la ruta no deriva ninguna).
 */
export function claveDePerfil(institucion) {
  const segs = String(institucion || "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);
  if (segs.length === 0) return "generico";
  const raiz = segs[0].toLowerCase();
  // Excepción amex PRIMERO (corta antes de la regla de 2 segmentos): un lector, con o
  // sin subcarpeta. (Orden de código ≠ numeración de reglas: amex es la excepción a la 2.)
  if (LECTOR_UNICO.has(raiz)) return raiz;
  // Regla 1 — cuenta de captación/débito: `_cuentas/<banco>`, resuelta por el 2º segmento.
  if (raiz === "_cuentas") {
    const banco = (segs[1] || "").toLowerCase();
    return banco ? `${banco}-débito` : "generico";
  }
  // Regla 2 — tarjeta de crédito: `<banco>/<tarjeta>` (≥2 segmentos, no _cuentas, no amex).
  if (segs.length >= 2) return `${raiz}-crédito`;
  // Regla 3 — un solo segmento: un producto por carpeta ⇒ la clave es el emisor, sin sufijo.
  return raiz;
}

/**
 * ¿El perfil declara un bloque de totales? Sin él NO hay aserción de saldo posible.
 *
 * La pregunta es "¿declara ALGUNA forma de totales?", no "¿declara una de estas tres?": la
 * lista blanca de `formaTotales` que vivía acá era una SEGUNDA copia del dispatch de
 * `extraerTotales`, y una forma nueva que se agregara allá y no acá quedaba no-asertiva —
 * rechazada por el gate con un motivo que no nombra la causa real. Sigue siendo fail-closed:
 * una forma declarada que `extraerTotales` no sepa despachar cae a `etiquetasTotales`,
 * devuelve `perfil-sin-etiquetas-de-totales` y el gate absoluto la rechaza igual.
 */
export function perfilEsAsertivo(perfil) {
  return !!perfil && (perfil.formaTotales != null || perfil.etiquetasTotales != null);
}

/**
 * Resuelve el perfil de un artefacto. NINGÚN otro lugar del sistema debería
 * decidir un perfil: si aparece una segunda copia de esta lógica, vuelve el bug.
 *
 * @param {object} p
 * @param {string} [p.institucion] etiqueta del artefacto = su ruta relativa bajo
 *        data/estados_cuenta/ (p.ej. "amex/Amex2"). Su FORMA decide (claveDePerfil).
 * @param {string} [p.override] `--perfil` explícito. SÓLO tiene sentido como
 *        override de un --file puntual; el llamador decide si lo permite. Gana.
 * @returns {{perfilId, perfil, via, institucion, asertivo, claveDerivada}}
 *   via ∈ "override" | "por-institucion" | "clave-sin-perfil" | "generico-resuelto"
 *     · "por-institucion"   la clave se derivó Y su perfil existe (hoy: amex).
 *     · "clave-sin-perfil"  la clave se derivó (p.ej. "santander-débito") pero su
 *       perfil-lector AÚN NO NACE (llega en su tanda) ⇒ cae a generico. FALLBACK B
 *       (C4): NO silencioso — el fail-open callado es lo que P1 mató. La decisión de
 *       rechazo cuelga de `asertivo`/política, NO de este `via` (diagnóstico).
 *     · "generico-resuelto" NO había clave que derivar (ruta vacía). Distinto de
 *       "clave-sin-perfil": ahí SÍ hubo clave.
 *   claveDerivada: la clave que la ruta derivó (dato; útil cuando cae a generico).
 *   asertivo: si el perfil declara totales (⇒ la ingesta puede afirmar el saldo).
 * @throws Error(codigo="perfil-desconocido") si un `override` apunta a un perfil
 *         inexistente (fail-closed). La clave DERIVADA ausente NO tira: cae a B.
 */
export function resolverPerfil({ institucion, override } = {}) {
  const raiz = institucionRaiz(institucion);
  const claveDerivada = claveDePerfil(institucion); // qué LECTOR dice la FORMA de la ruta
  let perfilId, via;
  if (override != null && String(override).trim() !== "") {
    perfilId = String(override).trim();
    via = "override";
  } else if (PERFILES[claveDerivada]) {
    perfilId = claveDerivada;
    via = claveDerivada === "generico" ? "generico-resuelto" : "por-institucion";
  } else {
    // FALLBACK B (firmado C4): clave derivada sin perfil ⇒ generico, pero `via` lo DICE.
    perfilId = "generico";
    via = "clave-sin-perfil";
  }
  const perfil = PERFILES[perfilId];
  if (!perfil) {
    // Sólo alcanzable por `override` a un perfil inexistente (generico siempre existe).
    const e = new Error(`perfil-desconocido: '${perfilId}' (disponibles: ${perfilesDisponibles().join(", ")})`);
    e.codigo = "perfil-desconocido";
    e.perfilId = perfilId;
    throw e;
  }
  return { perfilId, perfil, via, institucion: raiz, asertivo: perfilEsAsertivo(perfil), claveDerivada };
}

/**
 * SPEC-F2§B11 — la RESOLUCIÓN a la que un emisor se deja leer, cuando la deja declarada.
 *
 * POR QUÉ EXISTE, medido: `extraerPaginas` rasteriza a 300 dpi por default, y sobre las
 * tarjetas Santander esa lectura PIERDE FILAS DEL DETALLE — no algunas: el mes más movido
 * capturó 8 movimientos a 300 y 46 a 450, con el resto del cableado idéntico. Una lectura que
 * se come 4 de cada 5 filas no falla ruidosa: entrega un estado con menos movimientos que se
 * ve normal, y el descuadre resultante manda a buscar el error donde no está.
 *
 * POR QUÉ EN EL PERFIL Y NO EN EL DEFAULT GLOBAL: la escalera de dpi NO es monótona — medida
 * sobre el mismo estado, 600 devuelve lo mismo que 300 y peor que 450. O sea que "más
 * resolución es mejor" es falso, y el punto bueno es un hecho MEDIDO DE ESA FAMILIA de
 * documentos, igual que su `formaTotales`. Subir el default global cambiaría de rebote lo que
 * leen `_cuentas/santander` y `hsbc`, que no se midieron acá.
 *
 * `--dpi` explícito SIGUE GANANDO: esto es un default con procedencia, no un candado.
 * Los perfiles que no lo declaran se quedan con el default de `extraerPaginas` (300).
 *
 * NO TIRA: un `override` a un perfil inexistente ya tiene su error en `resolverPerfil`, y ese
 * es el que el llamador debe ver — no un fallo de esta consulta, que es sólo un default.
 *
 * @returns {number|null} el dpi declarado por el perfil del artefacto, o null.
 */
export function dpiOcrDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    return Number.isFinite(perfil?.dpiOcr) ? perfil.dpiOcr : null;
  } catch {
    return null;
  }
}

/**
 * Segunda lectura declarada para el caso estrecho `importe-del-pie-ilegible`.
 * Es null por default: no es un fallback general del OCR ni cambia de motor en silencio.
 *
 * @returns {{motor:string,dpi:number}|null}
 */
export function refuerzoPieOcrDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const r = perfil?.refuerzoPieOcr;
    return r && typeof r.motor === "string" && Number.isFinite(r.dpi)
      ? { motor: r.motor, dpi: r.dpi }
      : null;
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§H1 — las LECTURAS DE OCR que un emisor necesita, cuando su página no se deja leer
 * con una sola. Hermana de `dpiOcrDeArtefacto`, y por el mismo motivo: es un hecho MEDIDO de
 * esa familia de documentos, así que vive en el perfil, y se consulta por la ÚNICA resolución
 * de perfil del sistema en vez de que cada CLI arme su propia tabla emisor→configuración.
 *
 * POR QUÉ NO ES UN DEFAULT GLOBAL: leer dos veces cuesta el doble de tesseract, y para los
 * emisores que ya se leen bien con una lectura no compra nada. Un perfil que no lo declara
 * sigue haciendo UNA lectura, la de siempre.
 *
 * NO TIRA, igual que su hermana: un `override` a un perfil inexistente ya tiene su error en
 * `resolverPerfil`, y ése es el que el llamador debe ver.
 *
 * @returns {{fondo:object, regiones:Array}|null}
 */
export function lecturaOcrDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const l = perfil?.lecturaOcr;
    return l && l.fondo ? l : null;
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§H1 — ¿este emisor se lee CON su capa de trazos o SIN ella?
 *
 * Tercera hermana de `dpiOcrDeArtefacto` y `lecturaOcrDeArtefacto`, y por el mismo motivo
 * exacto: "a qué resolución", "con cuántas lecturas" y "con qué capas" son las tres respuestas
 * a una sola pregunta —CÓMO SE LEE ESTE EMISOR— y las tres son hechos MEDIDOS de esa familia
 * de documentos. Viven en el perfil y se consultan por la ÚNICA resolución de perfil del
 * sistema, para que ningún CLI arme su propia tabla emisor→configuración.
 *
 * LA LISTA ES CERRADA Y EL DEFAULT ES `false`: un perfil que no lo declara se lee como siempre,
 * con todas sus capas. El des-lineado NO es un respaldo cuando la lectura falla y no se activa
 * solo — es una PROPIEDAD DECLARADA del emisor, igual que su `formaTotales`.
 *
 * POR QUÉ NO ES UNA BANDERA DE CLI, dicho acá para que no se reabra: una bandera que sólo
 * puede coincidir con el perfil es un segundo nombre del mismo hecho, y una que pueda
 * discrepar es la puerta a des-linear emisores donde está MEDIDO que no sirve — `corriente
 * 2026-01` sigue `bloque-de-totales-no-formado` y `fiesta 2026-01` sigue con su pie no
 * reconocido, con y sin trazos. Ampliar esta lista es una medición nueva, no una bandera.
 *
 * NO TIRA, igual que sus hermanas.
 *
 * @returns {boolean}
 */
export function sinTrazosDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    return perfil?.sinTrazosOcr === true;
  } catch {
    return false;
  }
}

/**
 * SPEC-finanzas§calendario-pagos (ENMIENDA 2026-10-06, D9) — QUÉ SIGNIFICA el `saldo_cierre`
 * que el perfil de este artefacto lee: `"pngi"` (el renglón «pago para no generar intereses»,
 * lo revolvente SIN el diferido) o `"total"` (el «saldo deudor total», la deuda entera).
 *
 * Hermana de `dpiOcrDeArtefacto` y compañía, pero NO contesta cómo se LEE el emisor: contesta qué
 * QUIERE DECIR lo leído. Es lo que `tresNumeros` necesita para derivar la deuda total y «para no
 * generar intereses» de una aserción sin sumarle el diferido dos veces (o ninguna).
 *
 * `null` cuando el perfil no lo declara (`generico`, el débito, una clave sin perfil): NO hay
 * default. Un cierre sin significado declarado no se normaliza — `tresNumeros` lo niega con
 * motivo (`perfil-sin-cierre-declarado`). Lista CERRADA con test (`tres-numeros.test.mjs`).
 *
 * NO TIRA, igual que sus hermanas.
 *
 * @returns {"pngi"|"total"|null}
 */
export function cierreEsDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    return perfil?.cierreEs === "pngi" || perfil?.cierreEs === "total" ? perfil.cierreEs : null;
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§B11-GEO — ¿a este emisor se le LEEN las rayas de su capa vectorial?
 *
 * CUARTA hermana de `dpiOcrDeArtefacto`, `lecturaOcrDeArtefacto` y `sinTrazosDeArtefacto`. Las
 * cuatro contestan la misma pregunta —CÓMO SE LEE ESTE EMISOR— y las cuatro son hechos declarados
 * de esa familia de documentos. Lista CERRADA, default `false`, y ampliarla es una MEDICIÓN.
 *
 * ── NO ES `sinTrazosOcr`, Y CONFUNDIRLAS SERÍA EL ERROR ─────────────────────────────────────
 * Aquélla QUITA los trazos antes de rasterizar, porque en hsbc la raya era TINTA QUE ESTORBA. Ésta
 * los LEE, porque una raya también puede ser un BORDE DE COLUMNA QUE INFORMA. Son los dos usos de
 * la misma señal y son INDEPENDIENTES: un emisor puede necesitar una, la otra, las dos o ninguna.
 * **Santander está en ésta y NO en aquélla**, y eso no es un descuido: que su rejilla informe está
 * razonado (el alcance no tenía tercera fuente y las rayas no pasan por el OCR), que su rejilla
 * estorbe no está MEDIDO todavía — lo mide el bloque (f) de `ops/dev/sondeo.sh` sobre los documentos
 * reales. Meterlo en `sinTrazosOcr` por analogía sería exactamente la conjetura que esa lista
 * cerrada existe para impedir.
 *
 * TAMPOCO EXIGE `--ocr`, y ahí sí se separan de veras: el des-lineado actúa sobre el RÁSTER y sin
 * rasterizador no querría decir nada (`sin-trazos-sin-ocr`). Las rayas se leen del ARCHIVO, así
 * que valen igual por el camino de la capa de texto. No hay guard análogo porque no hay defecto
 * análogo.
 *
 * NO TIRA, igual que sus hermanas.
 *
 * @returns {boolean}
 */
export function rayasDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    return perfil?.rayasDeTabla === true;
  } catch {
    return false;
  }
}

/**
 * SPEC-F2§B11 — la SEGMENTACIÓN del fondo de la lectura OCR, cuando un PRODUCTO la necesita
 * distinta de la del perfil. QUINTA hermana de `dpiOcrDeArtefacto`, `lecturaOcrDeArtefacto`,
 * `sinTrazosDeArtefacto` y `rayasDeArtefacto`: las cinco contestan la misma pregunta —CÓMO SE
 * LEE ESTE EMISOR— y las cinco son hechos MEDIDOS de esa familia de documentos.
 *
 * POR QUÉ POR PRODUCTO Y NO POR PERFIL: `santander-crédito` es UN perfil para TRES plásticos
 * (recibo 0117), y la segmentación que lee el detalle no es la misma para los tres — medido:
 * el detalle de `likeu` no imprime `DD-MMM-YYYY` legible con el `psm` default (6) y sí con
 * `psm 11` (0120/0131), y `unique rewards` pierde la ETIQUETA del pie en 2 de 7 con el default
 * y la lee en 7 de 7 con `psm 11` (0208). Un `psm` a nivel de perfil se lo cambiaría a los
 * tres a la vez, que es exactamente lo que la medición no autoriza. La tabla vive en el perfil
 * (`psmOcrPorProducto`) porque es un hecho de ESA familia de documentos, y es CERRADA: un
 * producto que no está en ella se lee con la lectura de siempre. Ampliarla es una MEDICIÓN,
 * no una bandera.
 *
 * CON REGIONES NO APLICA: si el perfil declara `lecturaOcr`, el fondo ya trae su propia
 * segmentación declarada y ésa manda — dos fuentes del mismo fondo podrían discrepar.
 *
 * NO TIRA, igual que sus hermanas: un `override` a un perfil inexistente ya tiene su error en
 * `resolverPerfil`. Un producto ausente de la tabla devuelve `null`, que es «la de siempre».
 *
 * @returns {string|null} el `psm` declarado para el producto del artefacto, o null.
 */
export function psmOcrDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const tabla = perfil?.psmOcrPorProducto;
    if (!tabla) return null;
    const segs = String(institucion || "").split(/[\\/]+/).map((s) => s.trim()).filter(Boolean);
    const producto = (segs[segs.length - 1] || "").toLowerCase();
    const psm = tabla[producto];
    return psm != null ? String(psm) : null;
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§B11-refuerzo — la SEGUNDA lectura OCR con la que un emisor intenta cerrar un descuadre
 * del detalle. SEXTA hermana de `dpiOcrDeArtefacto`, `lecturaOcrDeArtefacto`, `sinTrazosDeArtefacto`,
 * `rayasDeArtefacto` y `psmOcrDeArtefacto`: las seis contestan la misma pregunta —CÓMO SE LEE ESTE
 * EMISOR— y las seis son hechos MEDIDOS de esa familia de documentos.
 *
 * POR QUÉ EN EL PERFIL Y NO EN UNA BANDERA: el refuerzo es `{ motor, dpi }`, un hecho de ESA
 * familia (Vision 600 cierra 8 descuadres de `santander-crédito` y REGRESA débito por pérdida de
 * regiones), así que vive donde viven las otras cinco respuestas. Una bandera que sólo puede
 * coincidir con el perfil es un segundo nombre del mismo hecho; una que pueda discrepar es la
 * puerta a correr Vision sobre un emisor donde está medido que no sirve. **NO TIRA**, igual que
 * sus hermanas: un `override` a un perfil inexistente ya tiene su error en `resolverPerfil`.
 *
 * LA LISTA ES CERRADA y el default es `null` (sin refuerzo): un perfil que no lo declara sigue
 * con UNA lectura, la de siempre. El disparo y la compuerta (sólo ante descuadre, sólo si cuadra)
 * NO viven acá: viven en `lib/reforzar-lectura.mjs` (PURO) y en `ingesta-pdf.mjs`.
 *
 * @returns {{motor:string, dpi:number}|null} el refuerzo declarado por el perfil del artefacto,
 *   o null si no lo declara (o no trae motor/dpi válidos).
 */
export function refuerzoDetalleOcrDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const r = perfil?.refuerzoDetalleOcr;
    if (!r || !r.motor) return null;
    // `dpi` ES OPCIONAL, y su ausencia significa "el default del rasterizador" (recibo 0215).
    // Nació obligatorio porque el único miembro era `santander-crédito`, que declara 600; para
    // `santander-débito` está MEDIDO que 600 REGRESA (el bloque no se forma) y que el default
    // CUADRA, así que la declaración tiene que poder no decir dpi.
    //
    // PERO UN `dpi` PRESENTE Y NO FINITO SE RECHAZA, no cae al default: un `dpi: "600"` tecleado
    // como cadena leería a una resolución que nadie declaró, EN SILENCIO. Es la distinción
    // ciego/vacío de siempre — "no lo dice" y "lo dice mal" no son lo mismo.
    if ("dpi" in r && !Number.isFinite(r.dpi)) return null;
    return { motor: String(r.motor), dpi: Number.isFinite(r.dpi) ? r.dpi : null };
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§B11-COLUMNA — la RELECTURA DE LA COLUMNA DE IMPORTES: el tercer intento, después de la
 * producción y del refuerzo de página completa. SÉPTIMA hermana de `dpiOcrDeArtefacto` …
 * `refuerzoDetalleOcrDeArtefacto`, y la única que no declara un motor ni un dpi: relee con los del
 * REFUERZO, porque lo que cura es una VENTANA distinta sobre la MISMA lectura, no otra lectura. Por
 * eso un perfil que la declara sin refuerzo no tiene base desde la cual releer y devuelve `null`.
 *
 * LA LISTA ES CERRADA (hoy `santander-crédito`, con test) y NO TIRA, igual que sus hermanas. Un
 * `renglones` o `celdas` que no sea un entero positivo devuelve `null`: un tramo de tamaño inventado
 * leería con una ventana que nadie midió (el tope corto ES parte de la cura).
 *
 * @returns {{renglones:number, celdas:number, motor:string, dpi:number|null}|null}
 */
export function relecturaColumnaDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const c = perfil?.relecturaColumnaOcr;
    if (!c) return null;
    const refuerzo = refuerzoDetalleOcrDeArtefacto({ institucion, override });
    if (!refuerzo) return null;
    if (!Number.isInteger(c.renglones) || c.renglones < 1 || !Number.isInteger(c.celdas) || c.celdas < 1) return null;
    return { renglones: c.renglones, celdas: c.celdas, motor: refuerzo.motor, dpi: refuerzo.dpi };
  } catch {
    return null;
  }
}

/**
 * SPEC-F2§B11-FRANJA — la RELECTURA DE LA FRANJA FECHAS + DESCRIPCIÓN: rellena las celdas que el
 * refuerzo de página completa dejó vacías. OCTAVA hermana, y como la columna no declara motor ni dpi:
 * relee con los del REFUERZO (otra ventana sobre la MISMA lectura), así que sin refuerzo devuelve
 * `null`. `celdas` son las celdas INICIALES de la rejilla (la columna declara las finales).
 *
 * LA LISTA ES CERRADA (hoy `santander-crédito`, con test) y NO TIRA. Un `renglones` o `celdas` que no
 * sea un entero positivo devuelve `null`: un tramo de tamaño inventado leería con una ventana que
 * nadie midió.
 *
 * @returns {{renglones:number, celdas:number, motor:string, dpi:number|null}|null}
 */
export function relecturaFranjaDeArtefacto({ institucion, override } = {}) {
  try {
    const { perfil } = resolverPerfil({ institucion, override });
    const c = perfil?.relecturaFranjaOcr;
    if (!c) return null;
    const refuerzo = refuerzoDetalleOcrDeArtefacto({ institucion, override });
    if (!refuerzo) return null;
    if (!Number.isInteger(c.renglones) || c.renglones < 1 || !Number.isInteger(c.celdas) || c.celdas < 1) return null;
    return { renglones: c.renglones, celdas: c.celdas, motor: refuerzo.motor, dpi: refuerzo.dpi };
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SEAM — decidido por el titular (2026-08-14): "rechazo", CON salida de emergencia.
//
// Un perfil resuelto NO asertivo (perfilEsAsertivo === false: hsbc,
// santander, o un override a generico) no declara totales ⇒ extraerTotales da
// verificable:false ⇒ la ingesta entraría SIN aserción de saldo. Las dos
// políticas posibles y por qué gana "rechazo":
//
//   "declarado" → se ingiere con AVISO. Falla en SILENCIO y diferido: entran
//                 meses sin aserción, nada se queja, y migrate() es forward-only.
//                 Su costo SUBE con cada documento que llega (el corpus creció 25
//                 en un día), y el aviso vive dentro de una lista de 7 ⚠ — una
//                 advertencia entre advertencias no es un control.
//   "rechazo"   → fail-CLOSED: NO se ingiere sin un perfil que declare totales.
//                 Falla RUIDOSO y al instante (te bloquea, lo ves). Su costo BAJA
//                 con cada perfil que se escriba. Costo HOY, medido: bloquea 8
//                 PDFs de bbva y nada más (42/47 en disco son imágenes, no
//                 ingeribles con ninguna política; Amex2 resuelve a `amex`, que sí
//                 es asertivo). Los dos modos no fallan igual — se elige el que
//                 falla ruidoso, hacia un costo que decrece.
//
// La salida de emergencia (ingesta-pdf --sin-asercion --motivo "…") deja ingerir
// un mes sin red DE FORMA EXPLÍCITA y con huella append-only auditable. Flipear
// esta política a "declarado" es UN cambio de una línea, a propósito.
// ─────────────────────────────────────────────────────────────────────────────
export function politicaDeGenericoResuelto() {
  return "rechazo"; // "rechazo" (fail-closed, con --sin-asercion) | "declarado" (status quo)
}

/**
 * La HUELLA append-only de una ingesta bajo --sin-asercion: una excepción
 * explícita a la política "rechazo", auditable después. Misma FORMA que
 * `entradaBendicion` (JSONL + \n) — el rail append-only ya usado por el repo, sin
 * tocar el esquema. LEAK-SAFE: fecha, institución, periodo, sha, perfil, motivo.
 * NUNCA un monto. El `motivo` es lo que hace auditable la excepción, por eso el
 * llamador lo exige no-vacío antes de proceder.
 */
export function entradaSinAsercion({ fecha, institucion, periodo, sha, perfil, motivo }) {
  return `${JSON.stringify({ fecha, institucion, periodo, origen_sha256: sha ?? null, perfil, motivo })}\n`;
}

/** Cita un token para un comando de shell sólo si lo necesita: entre comillas simples, que no interpretan nada (`$`, comilla invertida, `\`). */
export function citarShell(s) {
  const v = String(s ?? "");
  return v === "" || /[^\w./@:+-]/.test(v) ? `'${v.replaceAll("'", "'\\''")}'` : v;
}

/**
 * El comando de ingesta EJECUTABLE TAL CUAL para un artefacto (P4). Incluye
 * SIEMPRE --institucion y --perfil DERIVADOS de la carpeta, para que ningún
 * comando emitido pueda caer en `generico` por OMISIÓN. El perfil se resuelve
 * por la MISMA función que la ingesta real: lo que el checklist te dice correr
 * es exactamente lo que la ingesta va a hacer.
 *
 * P4 HONESTO: si el perfil resuelto NO es asertivo y la política es "rechazo",
 * este comando saldrá RECHAZADO por diseño. No se entrega pulido y mudo: se avisa
 * en la MISMA línea (como comentario `#`, así el comando sigue siendo pegable tal
 * cual) y se nombra la salida de emergencia deliberada. Un comando que falla en la
 * cara sin avisar es peor UX que uno que avisa antes.
 *
 * @param {{ruta:string, institucion:string, periodo?:string|null}} p
 * @returns {string} una línea de comando lista para pegar (con aviso si aplica).
 */
export function comandoIngesta({ ruta, institucion, periodo } = {}) {
  const { perfilId, asertivo } = resolverPerfil({ institucion });
  const partes = [
    "node scripts/ingesta-pdf.mjs",
    `--file ${citarShell(ruta)}`,
    `--institucion ${citarShell(institucion)}`,
    `--perfil ${perfilId}`,
  ];
  if (periodo) partes.push(`--periodo ${periodo}`);
  let cmd = partes.join(" ");
  if (!asertivo && politicaDeGenericoResuelto() === "rechazo") {
    cmd += `  # perfil '${perfilId}' sin totales ⇒ RECHAZADO; para forzar con huella: --sin-asercion --motivo "por qué"`;
  }
  return cmd;
}
