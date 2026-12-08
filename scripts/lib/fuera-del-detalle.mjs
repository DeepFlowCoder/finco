// fuera-del-detalle — EL CAJÓN APARTE: el renglón que el pie NO totaliza, conservado con su
// procedencia y clasificado SÓLO cuando el documento lo declara (SPEC-F2§D1, recibos 0134/0136).
//
// POR QUÉ EXISTE, y por qué no alcanzaba con acotar el detalle.
// Hay documentos en los que el pie de totales no cierra el ARCHIVO: cierra UNA TABLA. Lo que el
// banco imprime después —en bbva, la sección de aclaraciones que viene tras `TOTAL CARGOS` /
// `TOTAL ABONOS`, con sus PROPIOS encabezados de columna— es otra tabla, y el pie no la cuenta.
// Nuestro lector sí la sumaba, y por eso el CUADRE salía `sobra` en los meses donde esa sección
// existe. `limiteDeDetalle` (`pdf-estado.mjs`) ya sabía acotar el alcance — pero acotar SOLO
// TIRA el renglón: lo omite con motivo y ahí se acaba. El recibo 0095 había decidido
// explícitamente CONSERVARLO, así que perderlo para ganar el cuadre sería cambiar un defecto por
// otro, y el nuevo sería del que no se queja.
//
// LA DECISIÓN CENTRAL SIGUE SIENDO LA MISMA, Y SE ENDURECIÓ: ACÁ NADIE ADIVINA.
// Este módulo no mira una fila y decide qué es. Lo único que puede clasificar un renglón es que
// **el documento lo declare**: el título de la sección donde el banco lo imprimió, y los nombres
// de las columnas de esa sección. Sin esa declaración la clasificación es `no-establecida`,
// NOMBRADA, jamás ausente ni por default. Un módulo que mirara la posición y dijera "esto es un
// abono" acertaría mientras el banco no mueva la columna, y fallaría en silencio el día que la
// mueva.
//
// LO QUE CAMBIÓ EN EL RECIBO 0136, y por qué NO es aflojar el guard.
// El informe `finanzas-bbva-mapa-columnas` midió la sección con SU propio mapa de columnas y
// estableció qué es ese renglón — con el documento diciéndolo, no con una inferencia nuestra:
//   · la tabla se titula `CARGOS NO RECONOCIDOS` y declara una columna `ESTATUS`, una `FOLIO DEL
//     REPORTE` y una `MONTO`. Una tabla de MOVIMIENTOS no tiene estatus ni folio de reporte:
//     esas columnas son las de un registro de ACLARACIÓN;
//   · el token que el lector del detalle tomaba por signo cae DENTRO de la columna del folio, a
//     3 pt de sus dígitos y a 52 pt del monto, y el propio banco declara en sus notas que el
//     folio son «dos numeraciones separadas por un guion». No era un signo: era el guion.
// Llamarlo ABONO fue entonces una coincidencia de ORDEN DE TOKEN, más estrecha todavía que la
// "coincidencia de posición" que el recibo 0134 sospechaba. El vocabulario de `clasificacion`
// gana su SEGUNDO valor —`registro-de-aclaracion`— y lo gana con la evidencia del documento al
// lado; el primero (`no-establecida`) sigue siendo el default fail-closed de todo lo demás.
//
// NINGUNA CLASIFICACIÓN DE ESTE MÓDULO CUENTA COMO MOVIMIENTO DEL PERIODO, y eso se DECLARA
// (`CLASIFICACIONES`), no se deja implícito en que el cajón viva en otra tabla. Para el registro
// de aclaración importa el doble: el banco lo REIMPRIME en cada corte mientras la aclaración se
// siga divulgando —medido: el mismo registro, idéntico, en tres estados consecutivos—, así que
// un consumidor que lo sumara por estado contaría UN hecho tantas veces como cortes lo impriman.
//
// LA MAGNITUD SALE DE LA COLUMNA QUE EL BANCO LLAMÓ `MONTO`, NO DE UNA COORDENADA. Hasta el
// recibo 0134 nacía de "la fila trae exactamente un importe": una regla que no miraba la tabla y
// que con dos importes tenía que negarse. Hoy, cuando el encabezado declara una columna `MONTO`,
// la magnitud es el importe que cae bajo ESA columna, y el `importe_via` lo dice. Dónde cae esa
// columna lo mide el documento en cada corrida (`columnasDeEncabezado`, `pdf-estado.mjs`): acá
// no hay ni una `x` escrita, y una `x` escrita sería la medición de hoy disfrazada de regla.
//
// EL SIGNO NO SE GUARDA. `importe_centavos` es una MAGNITUD, siempre ≥ 0. Un número con signo
// es una clasificación escrita como dato, y es exactamente lo que este módulo se niega a hacer.

/** El motivo por el que la fila quedó fuera del detalle cuadrable. Es el MISMO de `omitidas`. */
export const MOTIVO_FUERA_DEL_DETALLE = "fuera-del-detalle-cuadrable";

// ── EL VOCABULARIO CERRADO DE `clasificacion` ────────────────────────────────────────────────
// Dos valores, y los dos con el mismo contrato: sólo se escribe lo que está acá. Un valor que no
// figure en `CLASIFICACIONES` NO se escribe (`capturaFueraDelDetalle` cae a `no-establecida`):
// la columna `clasificacion` del ledger no tiene CHECK a propósito (un "constraint failed" de
// sqlite no puede nombrar qué sí se puede escribir), así que el cierre del vocabulario vive acá.

/** No se pudo establecer qué es el renglón. El DEFAULT fail-closed, nombrado y no por ausencia. */
export const CLASIFICACION_NO_ESTABLECIDA = "no-establecida";

/** Un renglón de la tabla de ACLARACIONES: un registro de divulgación, no un movimiento. */
export const CLASIFICACION_REGISTRO_DE_ACLARACION = "registro-de-aclaracion";

/**
 * Qué DECLARA cada valor del vocabulario. `cuenta_como_movimiento` es la propiedad portante y
 * hoy es `false` en los dos: el cajón no alimenta sumas. Se escribe igual, porque la garantía
 * "no se cuenta" tiene que poder LEERSE desde la fila y no depender de que quien la lea sepa en
 * qué tabla vive.
 *
 * `reimpreso_por_corte` es la otra mitad, y es la que impide contar un hecho tres veces: `true`
 * dice que el documento vuelve a imprimir el MISMO registro en los cortes siguientes. `null` en
 * `no-establecida` porque ahí no se sabe — ausencia de dato, no un "no".
 */
export const CLASIFICACIONES = Object.freeze({
  [CLASIFICACION_NO_ESTABLECIDA]: Object.freeze({
    cuenta_como_movimiento: false,
    reimpreso_por_corte: null,
  }),
  [CLASIFICACION_REGISTRO_DE_ACLARACION]: Object.freeze({
    cuenta_como_movimiento: false,
    reimpreso_por_corte: true,
  }),
});

/** Por qué no está establecida: el renglón no se lee con el mapa de columnas del detalle. */
export const MOTIVO_SIN_CLASIFICAR = "mapa-de-columnas-de-otra-tabla";

/** La EVIDENCIA de un registro de aclaración: el encabezado que el propio banco imprimió. */
export const EVIDENCIA_SECCION_DE_ACLARACIONES = "encabezado-cargos-no-reconocidos";

/**
 * Las secciones que el documento DECLARA y que por tanto se pueden clasificar. Lista CERRADA.
 *
 * Cada entrada exige DOS cosas del documento, y las dos son palabras impresas por el banco:
 * el TÍTULO de la tabla y los NOMBRES de sus columnas. Exigir las columnas además del título no
 * es celo: el título dice de qué habla la sección, y las columnas dicen qué clase de tabla es.
 * `ESTATUS` y `FOLIO DEL REPORTE` no existen en una tabla de movimientos — son exactamente lo
 * que distingue un registro de aclaración de un renglón de dinero.
 *
 * `titulo` y `nombre` se comparan contra texto YA NORMALIZADO (minúsculas, sin acentos, espacios
 * colapsados). Lo normaliza quien lee el documento (`pdf-estado.mjs`), por la misma razón por la
 * que `importes` llega ya parseado: acá no se estrena una segunda definición de nada.
 */
export const SECCIONES_CLASIFICABLES = Object.freeze([
  Object.freeze({
    clasificacion: CLASIFICACION_REGISTRO_DE_ACLARACION,
    evidencia: EVIDENCIA_SECCION_DE_ACLARACIONES,
    titulo: /cargos no reconocidos/,
    columnas: Object.freeze([/\bestatus\b/, /\bfolio\b/, /\bmonto\b/]),
  }),
]);

/** La columna de la que sale la magnitud, nombrada por el banco. Una sola lista, usada por los
 *  dos lados: el que la busca en el encabezado y el que exige que la sección la declare. */
export const NOMBRE_COLUMNA_MONTO = /\bmonto\b/;

// ── POR QUÉ NO HAY MAGNITUD (o de dónde salió la que hay) ────────────────────────────────────

/** Sin columna `MONTO` declarada: la fila trae varios importes y elegir exige el mapa que no hay. */
export const IMPORTE_AMBIGUO = "varios-importes-sin-mapa-de-columnas";

/** Sin columna `MONTO` declarada: la fila no trae ningún importe legible. */
export const IMPORTE_AUSENTE = "sin-importe-legible";

/** CON columna `MONTO` declarada: bajo ella caen DOS o más importes. No se elige. */
export const IMPORTE_MONTO_AMBIGUO = "varios-importes-en-la-columna-monto";

/** CON columna `MONTO` declarada: bajo ella no cae ningún importe legible. */
export const IMPORTE_MONTO_AUSENTE = "columna-monto-sin-importe-legible";

/** La magnitud salió de la columna que el encabezado llamó `MONTO`. */
export const VIA_COLUMNA_MONTO = "columna-monto";

/** La magnitud salió de que la fila traía UN solo importe: nadie declaró columnas. Más débil. */
export const VIA_IMPORTE_UNICO = "importe-unico";

/**
 * ¿Qué es este renglón, según lo que el DOCUMENTO declaró? PURA.
 *
 * `seccion` es lo que el lector leyó del propio estado: el título de la tabla y los nombres de
 * sus columnas, ya normalizados. `null` (o una sección que no case) ⇒ `no-establecida` con su
 * motivo. Fail-closed en las dos direcciones: falta el título, o falta alguna de las columnas
 * que esa sección tiene que declarar.
 *
 * @param {{titulo:string, columnas:Array<{nombre:string}>}|null} seccion
 * @returns {{clasificacion:string, clasificacion_motivo:string}}
 */
export function clasificarPorSeccion(seccion) {
  const sinClasificar = {
    clasificacion: CLASIFICACION_NO_ESTABLECIDA,
    clasificacion_motivo: MOTIVO_SIN_CLASIFICAR,
  };
  if (!seccion || typeof seccion.titulo !== "string") return sinClasificar;
  const nombres = (seccion.columnas || []).map((c) => String(c?.nombre ?? ""));
  for (const decl of SECCIONES_CLASIFICABLES) {
    if (!decl.titulo.test(seccion.titulo)) continue;
    // El título solo NO alcanza: la tabla tiene que declarar las columnas que la hacen lo que es.
    if (!decl.columnas.every((re) => nombres.some((n) => re.test(n)))) continue;
    // Fail-closed contra una entrada mal escrita en la lista de arriba: lo que no está en el
    // vocabulario no se escribe. Sin esto, un typo ahí mete un valor nuevo en el ledger sin que
    // nada se queje — el vocabulario dejaría de estar cerrado por el camino de atrás.
    if (!Object.hasOwn(CLASIFICACIONES, decl.clasificacion)) continue;
    return { clasificacion: decl.clasificacion, clasificacion_motivo: decl.evidencia };
  }
  return sinClasificar;
}

/**
 * Una fila fuera del detalle → su entrada del cajón. PURA.
 *
 * `importes` son los centavos ya parseados de la fila, en orden de impresión, tal como los
 * devuelve el vocabulario de tokens de quien llama (`formaToken` + `parseImporteACentavos`).
 * Se reciben YA parseados para no estrenar acá una segunda definición de qué es un importe:
 * la que manda es la del extractor, y dos definiciones del mismo hecho se separan.
 *
 * `montos` son los importes que caen bajo la columna que el ENCABEZADO llamó `MONTO`, con la
 * misma convención. Y la distinción es la de siempre —`ciego` no es `vacía`—:
 *   · `null`  ⇒ el documento no declaró esa columna. NO SE PUDO MIRAR. Cae a la regla vieja
 *               (un solo importe en la fila), que es más débil y por eso se NOMBRA.
 *   · `[]`    ⇒ la columna existe y bajo ella no hay importe. SE MIRÓ. Se niega con motivo.
 * Con la columna declarada NO se cae a la regla vieja: el banco dijo dónde está el monto, y
 * preferirle "el único importe de la fila" es volver a adivinar teniendo la respuesta delante.
 *
 * @param {{ref:string, pagina:number, y0:number|null, y1:number|null, tokens:string[],
 *          importes:Array<number|null>, seccion:object|null, montos:Array<number|null>|null}} e
 * @returns {{ref, pagina, y0, y1, texto, importe_centavos, importe_motivo, importe_via, motivo,
 *            clasificacion, clasificacion_motivo}}
 */
export function capturaFueraDelDetalle({
  ref, pagina, y0 = null, y1 = null, tokens = [], importes = [], seccion = null, montos = null,
} = {}) {
  const declarada = Array.isArray(montos);
  const candidatos = (declarada ? montos : importes).filter((c) => Number.isFinite(c));
  let importe_centavos = null;
  let importe_motivo = null;
  let importe_via = null;
  if (candidatos.length === 1) {
    importe_centavos = Math.abs(candidatos[0]);
    importe_via = declarada ? VIA_COLUMNA_MONTO : VIA_IMPORTE_UNICO;
  } else if (candidatos.length === 0) {
    importe_motivo = declarada ? IMPORTE_MONTO_AUSENTE : IMPORTE_AUSENTE;
  } else {
    importe_motivo = declarada ? IMPORTE_MONTO_AMBIGUO : IMPORTE_AMBIGUO;
  }
  const { clasificacion, clasificacion_motivo } = clasificarPorSeccion(seccion);
  return {
    ref,
    pagina,
    y0,
    y1,
    // La fila COMO SE IMPRIMIÓ. No es la `descripcion` de un movimiento: es el renglón entero,
    // sin quitarle la fecha ni el importe ni el token que el detalle tomaría por signo. Es lo
    // que permitió volver a leerlo el día que se supo con qué columnas leerlo — y es lo que lo
    // seguirá permitiendo con el próximo emisor que imprima algo después de su pie.
    texto: tokens.join(" ").trim(),
    importe_centavos,
    importe_motivo,
    importe_via,
    motivo: MOTIVO_FUERA_DEL_DETALLE,
    clasificacion,
    clasificacion_motivo,
  };
}
