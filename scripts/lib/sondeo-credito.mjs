// sondeo-credito — LAS CUATRO MEDICIONES del recibo 0146 §4, sobre `santander-crédito`. PURO.
//
// POR QUÉ EXISTE. El recibo 0146 cierra diciendo, con todas sus letras: «hasta que alguna de
// esas cuatro se mida, cualquier cambio a la captura de este perfil es ADIVINAR». Las cuatro son
// afirmaciones sobre documentos que la copia de trabajo de un agente no tiene, y el recibo 0131
// ya agotó lo que el canal leak-safe podía decir SIN un instrumento. Esto es el instrumento.
//
// LAS CUATRO, TEXTUALES (recibo 0146 §4):
//   (a) ¿cuántos renglones de PIE imprime cada estado? El propio código dice que un estado puede
//       traer más de un pie, y el alcance corta en el PRIMERO: si hay dos, las filas de la
//       segunda sección salen como `fuera-del-detalle-cuadrable` y `cargos` queda corto SIN UN
//       SOLO SÍNTOMA.
//   (b) de las filas fechadas con importe que la silueta NO captura, ¿cuántas tienen su importe
//       en la columna que el encabezado llama IMPORTE y un token después?
//   (c) ¿cuántas filas capturadas traen MÁS de dos tokens-fecha (dos renglones fusionados)?
//   (d) ¿hay filas fechadas ARRIBA del primer encabezado del detalle?
//
// ESTO MIDE, NO ARREGLA. No toca la captura, la segmentación, el perfil ni el cuadre: los
// consulta. `esMovimiento`, `limiteDeDetalle` e `inicioDeDetalle` salen del PERFIL, y el
// encabezado se lee con `encabezadoDeLaTabla`/`columnasDeEncabezado`, las mismas funciones con
// las que el cajón de §D1 lee el suyo. Un instrumento con su propia silueta mediría un lector
// que no existe, y su respuesta no diría nada sobre por qué el lector de verdad captura de menos.
//
// ── LEAK-SAFE POR CONSTRUCCIÓN, NO POR DISCIPLINA ───────────────────────────────────────────
// EL VOCABULARIO DE SALIDA ES CERRADO. Todo lo que este módulo puede devolver es de una de
// CINCO clases, y no hay una sexta:
//   1. un CONTEO (número entero);
//   2. una POSICIÓN — `pagina`, `fila`, o la `ref` `pNN:MM` que `extraerMovimientos` ya imprime;
//   3. una COORDENADA (`x`, `x2`) — geometría del papel, jamás su tinta;
//   4. una FORMA de token: la salida de `formaToken`/`firmaFila`, vocabulario cerrado que el
//      repo ya declara apto para diagnóstico leak-safe;
//   5. un LITERAL DE ESTE ARCHIVO o de `REDACCIONES_DE_PIE` — texto que escribimos nosotros,
//      no texto que leímos del documento.
// NINGUNA función de acá recibe un token y lo devuelve. No hay bandera, modo depuración ni
// camino de error que imprima un importe, una descripción, un folio, una fecha de fila, un
// nombre o un RFC: no porque se recuerde no hacerlo, sino porque el contenido no entra en
// ninguna de las cinco clases y por lo tanto nunca llega al censo. Lo que no se puede contestar
// sin exponer contenido NO SE CONTESTA: se devuelve el motivo (`sin-columna-importe`,
// `sin-encabezado-de-detalle`), que es un literal de acá.
// El control que lo falsa vive en `sondeo-credito.test.mjs` con CENTINELAS: una fixture con
// cadenas marcadas, y la afirmación de que ninguna aparece en la salida serializada.

import {
  agruparFilas, columnasDeEncabezado, columnaLlamada, caeEnLaColumna, encabezadoDeLaTabla,
  extraerMovimientos, extraerTotalesSantanderCredito, firmaFila, formaToken, parseFechaBBVA,
  renglonesDePie, columnaDeLaFila, estructuraDelDocumento, importesEnLaColumna,
  rejillasDelDocumento, detalleGeometricoSantanderCredito, limiteGeometricoSantanderCredito,
  filaEnRejilla, MIN_FECHADAS_EN_REJILLA,
  NOMBRE_COLUMNA_IMPORTE, verificarContraTotales,
} from "./pdf-estado.mjs";
import { encuentrosConLaTinta, palabrasEnCeldas, distanciaDeEjeAVertical } from "./rejilla.mjs";
import { horizontales, verticales } from "./pdf-rayas.mjs";

/**
 * El único perfil que este instrumento sabe sondear. Las cuatro preguntas son del recibo 0146 §4
 * y son sobre ESTE perfil: su pie, su silueta, su alcance. Correrlas sobre otro emisor devolvería
 * números con forma de respuesta sobre un lector que no es el que se está diagnosticando.
 * Ampliar la lista es una MEDICIÓN nueva, no una bandera — la misma doctrina que `sinTrazosOcr`.
 */
export const PERFIL_SONDEABLE = "santander-crédito";

/**
 * EL ENCABEZADO DEL DETALLE SE RECONOCE POR LAS TRES COLUMNAS QUE LO HACEN LO QUE ES, jamás por
 * `importe` sola. Es la doctrina de §H1 escrita para este documento: en hsbc el encabezado se
 * reconoce por `descripción`+`movimiento`+`monto` y NUNCA por `monto` suelto, porque esa palabra
 * aparece también en el bloque y en la tabla a meses — ahí sería el rótulo de OTRA columna. Acá
 * pasa lo mismo: la sección A MESES imprime su propio `IMPORTE`, y el resumen imprime etiquetas
 * con `FECHA`. Las tres juntas son lo que separa la tabla del detalle de todo lo demás.
 *
 * Se preguntan contra los NOMBRES de columna que devuelve `columnasDeEncabezado` —ya
 * normalizados por ella— y no contra el texto crudo del renglón: una segunda normalización acá
 * sería una segunda definición de "cómo se lee un encabezado", y la que se quede atrás
 * reconocería encabezados que el lector no ve.
 */
const COLUMNAS_DEL_ENCABEZADO = Object.freeze([/\bfecha\b/, /\bdescripcion\b/, /\bimporte\b/]);

/**
 * La columna de la que el lector saca el importe, nombrada por el banco. Se IMPORTA de
 * `pdf-estado.mjs`, que es donde el lector la consulta: dos definiciones del mismo nombre se
 * separan, y el instrumento acabaría preguntando por una columna que el lector no mira.
 */
export { NOMBRE_COLUMNA_IMPORTE };

/**
 * POR QUÉ LA SILUETA DICE QUE NO — las TRES preguntas que hace `esMovimientoSantanderCredito`.
 *
 * NO ES UNA COPIA DEL PREDICADO, Y LA DIFERENCIA IMPORTA: el VEREDICTO lo da siempre
 * `perfil.esMovimiento`, que sigue siendo la única autoridad. Esto sólo EXPLICA un «no», y para
 * explicarlo hay que volver a hacer las mismas tres preguntas — no hay otra forma de saber cuál
 * falló. Lo que impide que se separen es que la divergencia se hace VISIBLE: una fila que la
 * silueta rechaza y para la que acá no enciende ningún motivo sale contada como
 * `motivo-desconocido` en el censo, y hay un test que exige que ese contador sea CERO en todas
 * las fixtures. Un desacuerdo silencioso es exactamente lo que este repo no deja pasar.
 */
export const MOTIVOS_SILUETA = Object.freeze({
  POCOS_TOKENS: "pocos-tokens",
  ULTIMO_NO_ES_IMPORTE: "ultimo-no-es-importe",
  SIN_DESCRIPCION: "sin-descripcion",
  DESCONOCIDO: "motivo-desconocido",
});

/** Motivos por los que una pregunta NO se contesta. Decir «cero» sin poder mirar es el defecto. */
export const CIEGO = Object.freeze({
  SIN_ENCABEZADO: "sin-encabezado-de-detalle",
  SIN_COLUMNA_IMPORTE: "sin-columna-importe",
  COLUMNA_IMPORTE_AMBIGUA: "columna-importe-ambigua",
});

/** Perfil que no es el sondeable. Fail-closed NOMBRADO, jamás un censo con forma de respuesta. */
export const PERFIL_FUERA_DE_ALCANCE = "perfil-fuera-de-alcance";

/**
 * Cuántas filas fechadas hacen que una rejilla sea candidata a ser el DETALLE. Se IMPORTA la
 * misma constante que usa el lector (`MIN_FECHADAS_EN_REJILLA`) en vez de escribir un tres acá:
 * el instrumento tiene que contar lo que el lector cuenta, o su número no dice nada sobre él.
 */
const MIN_FECHADAS = MIN_FECHADAS_EN_REJILLA;

function bucket(n) {
  if (n >= 4) return "4+";
  return String(n);
}

/** Cubeta de la COLA: 1, 2 o «3+». Uno solo ya basta para que la silueta descarte la fila. */
function bucketCola(n) {
  return n >= 3 ? "3+" : String(n);
}

/** Suma en una cubeta que puede no existir todavía. Nunca produce `NaN` en silencio. */
function inc(obj, clave) {
  obj[clave] = (obj[clave] || 0) + 1;
}

/**
 * Los ENCABEZADOS de detalle de una página, con su columna IMPORTE cuando la declaran.
 *
 * El encabezado completo (que puede ser de varios renglones) lo arma `encabezadoDeLaTabla`, la
 * MISMA función con la que §D1 arma el suyo: sube renglón a renglón desde el encabezado hacia
 * arriba y se para ante el primero que FUNDE dos columnas ya declaradas. Acá no se escribe ni
 * un punto de banda.
 */
function encabezadosDeLaPagina(filas) {
  const out = [];
  for (let i = 0; i < filas.length; i++) {
    const propias = columnasDeEncabezado(filas[i]);
    if (!COLUMNAS_DEL_ENCABEZADO.every((re) => propias.some((c) => re.test(c.nombre)))) continue;
    const columnas = columnasDeEncabezado(encabezadoDeLaTabla(filas, 0, i + 1));
    const col = columnaLlamada(columnas, NOMBRE_COLUMNA_IMPORTE);
    out.push({
      fila: i,
      // `null` (no la hay) y «hay dos y no se elige» son DOS cosas: `columnaLlamada` es
      // fail-closed ante la ambigüedad, y confundir los dos niveles es el error de siempre.
      importe: col ? { x: col.x, x2: col.x2 } : null,
      motivo: col ? null : (columnas.filter((c) => NOMBRE_COLUMNA_IMPORTE.test(c.nombre)).length > 1
        ? CIEGO.COLUMNA_IMPORTE_AMBIGUA : CIEGO.SIN_COLUMNA_IMPORTE),
    });
  }
  return out;
}

/** El encabezado que GOBIERNA una fila: el último declarado arriba de ella, en su misma página. */
function encabezadoQueGobierna(encabezados, idx) {
  let gana = null;
  for (const e of encabezados) { if (e.fila < idx) gana = e; else break; }
  return gana;
}

/**
 * SONDEAR UN ESTADO. PURA: entra el documento ya extraído, sale un censo de conteos.
 *
 * @param {Array<{numero:number, palabras:Array<object>}>} paginas
 * @param {object} perfil — el del emisor. Se le PREGUNTA (`esMovimiento`, `limiteDeDetalle`,
 *   `inicioDeDetalle`, `minTokens`); no se lo reemplaza ni se lo toca.
 * @returns {object} censo leak-safe (ver la cabecera: vocabulario CERRADO de cinco clases).
 */
export function sondearEstado(paginas, { perfil } = {}) {
  if (!perfil || perfil.id !== PERFIL_SONDEABLE) {
    return { ok: false, motivo: PERFIL_FUERA_DE_ALCANCE, sondeable: PERFIL_SONDEABLE };
  }
  const pgs = paginas || [];

  // ── ALCANCE: exactamente las dos preguntas que hace `extraerMovimientos`, hechas al PERFIL.
  // No se re-derivan: el límite es el que el lector va a usar, o el sondeo describiría otro
  // documento que el que se ingiere.
  const limite = typeof perfil.limiteDeDetalle === "function" ? perfil.limiteDeDetalle(pgs) : null;
  const inicio = typeof perfil.inicioDeDetalle === "function" ? perfil.inicioDeDetalle(pgs) : null;
  const fueraDeAlcance = (pagina, idx) => limite != null
    && (pagina > limite.pagina || (pagina === limite.pagina && idx >= limite.fila));
  const antesDelAlcance = (pagina, idx) => inicio != null
    && (pagina < inicio.pagina || (pagina === inicio.pagina && idx <= inicio.fila));

  // ── (a) LOS RENGLONES DE PIE ───────────────────────────────────────────────────────────────
  const pies = renglonesDePie(pgs);
  const porCampo = { cargos: 0, pagos: 0 };
  for (const p of pies) porCampo[p.campo] = (porCampo[p.campo] || 0) + 1;
  const primero = pies.length ? { pagina: pies[0].pagina, fila: pies[0].fila } : null;
  // El SEGUNDO pie no es «el renglón número 2»: es el primero de un campo YA visto. Un pie son
  // DOS renglones (cargos y abonos); contar renglones sueltos diría «dos pies» sobre un pie
  // normal. Lo que acusa a un estado de traer más de un pie es que una etiqueta se REPITA.
  let segundo = null;
  const vistos = new Set();
  for (const p of pies) {
    if (vistos.has(p.campo)) { segundo = { pagina: p.pagina, fila: p.fila }; break; }
    vistos.add(p.campo);
  }
  const antesDelSegundo = (pagina, idx) => segundo != null
    && (pagina < segundo.pagina || (pagina === segundo.pagina && idx < segundo.fila));

  const censo = {
    ok: true,
    perfil: perfil.id,
    paginas: pgs.length,
    filas_visuales: 0,
    pie: {
      total: pies.length,
      por_campo: porCampo,
      // Sólo POSICIONES y literales de `REDACCIONES_DE_PIE`.
      renglones: pies.map((p) => ({ ref: `p${p.pagina}:${p.fila + 1}`, campo: p.campo, redaccion: p.redaccion })),
      // QUÉ CONCLUYÓ EL LOCALIZADOR sobre estos renglones — y se le PREGUNTA a él, no se
      // re-deriva. Armar acá un segundo emparejamiento «cargos y abonos compartiendo columna»
      // sería una segunda definición de cuándo hay bloque: la primera versión de esta función
      // comparaba el borde IZQUIERDO de los importes y el localizador compara el DERECHO, así
      // que decía «no hay par» sobre un pie que el localizador forma sin problema. De la
      // respuesta sólo se toman el VEREDICTO y su motivo; los importes ni se tocan.
      bloque: null,
      primero: primero ? `p${primero.pagina}:${primero.fila + 1}` : null,
      segundo: segundo ? `p${segundo.pagina}:${segundo.fila + 1}` : null,
      candidatas_tras_el_primero: 0,
      candidatas_entre_pies: 0,
      // La respuesta CORTA de (a): ¿este estado trae más de un pie?
      mas_de_un_pie: segundo != null,
      // CONTRA QUÉ PIE SE MIDIÓ. Desde §B11-EST el alcance del perfil tiene DOS fuentes, y
      // `candidatas_tras_el_primero` se cuenta contra la que el perfil eligió — que puede NO ser
      // el renglón que `renglones` enumera. Sin este rótulo el instrumento rinde un número bajo
      // una etiqueta que dice `literal=—`: la misma clase de motivo falso que el recibo 0121.
      alcance_segun: null,
    },
    no_capturadas: {
      en_alcance: 0,
      fuera_de_alcance: 0,
      motivos: { [MOTIVOS_SILUETA.POCOS_TOKENS]: 0, [MOTIVOS_SILUETA.ULTIMO_NO_ES_IMPORTE]: 0,
        [MOTIVOS_SILUETA.SIN_DESCRIPCION]: 0, [MOTIVOS_SILUETA.DESCONOCIDO]: 0 },
      con_importe_en_columna: 0,
      con_importe_en_columna_y_cola: 0,
      cola: { 1: 0, 2: 0, "3+": 0 },
      ciegas: { [CIEGO.SIN_ENCABEZADO]: 0, [CIEGO.SIN_COLUMNA_IMPORTE]: 0, [CIEGO.COLUMNA_IMPORTE_AMBIGUA]: 0 },
      firmas: {},
      refs: [],
    },
    capturadas: {
      total: 0,
      por_tokens_fecha: { 1: 0, 2: 0, 3: 0, "4+": 0 },
      fusionadas: 0,
      refs_fusionadas: [],
      con_varios_importes: 0,
      importes_que_el_lector_descarta: 0,
    },
    antes_del_encabezado: {
      primer_encabezado: null,
      fechadas: 0,
      fechadas_con_importe: 0,
      capturables: 0,
      refs: [],
    },
    encabezados: [],
    // ── (e) LA ESTRUCTURA INFERIDA — la medición de COMPROBACIÓN de §B11-EST ────────────────
    // Las cuatro de arriba preguntan por qué el lector captura de menos. Ésta pregunta si el
    // arreglo MUERDE: dónde halló la tabla la inferencia, si coincide con lo que el literal
    // decía, y en cuántas filas la COLUMNA y el ORDEN DE TOKENS señalan importes distintos —
    // que es el número que contesta «las 16 filas con más de un importe, ¿perdían el bueno?».
    //
    // LEAK-SAFE POR EL MISMO CAMINO QUE TODO LO DEMÁS, y con un cuidado extra: la comparación
    // columna-vs-orden se hace por POSICIÓN DEL TOKEN, jamás por su valor. Acá no se llama a
    // `leerCentavos` ni a `parseImporteACentavos`: no hace falta saber CUÁNTO dice cada importe
    // para saber que son DOS IMPORTES DISTINTOS, y no pedirlo es lo que mantiene la promesa de
    // la cabecera («el censo no tiene dónde ponerlos»).
    estructura: {
      paginas_con_tabla: 0,
      tablas: 0,
      tablas_con_pie: 0,
      tablas_con_encabezado: 0,
      tablas_con_columna_importe: 0,
      encabezado_motivos: {},
      pagina_motivos: {},
      pie_inferido: null,
      encabezado_inferido: null,
      // La respuesta CORTA de (e): ¿quién halló el pie?
      pie_solo_literal: false,
      pie_solo_inferido: false,
      pie_coinciden: false,
      pie_discrepan: false,
      // …y qué cambia en la LECTURA de las filas capturadas.
      capturadas_con_columna: 0,
      capturadas_con_columna_declarada: 0,
      capturadas_sin_columna: 0,
      columna_y_orden_discrepan: 0,
      refs_discrepan: [],
    },
    // ── (f) LA GEOMETRÍA — ¿la raya ESTORBA o INFORMA? (SPEC-F2§B11-GEO) ────────────────────
    // Las cinco de arriba preguntan por el TEXTO. Ésta pregunta por la única capa del documento
    // que NO pasa por el OCR, y contesta las dos mitades de la línea de investigación:
    //   · ESTORBA — `palabras_cruzadas` y `palabras_pegadas`. Es el mal de hsbc, cuya cura fue
    //     QUITAR la capa (`sinTrazosOcr`). Santander NO está en esa lista y no entra sin este
    //     número: heredarlo porque el mecanismo se parece es la conjetura que la lista prohíbe.
    //   · INFORMA — `rejillas`, `palabras_en_celda` contra `palabras_que_cruzan_columna`, y
    //     `ejes_con_raya` (cuántas de las columnas que el TEXTO infiere tienen debajo una raya
    //     de verdad). Si las palabras caben en las celdas, la rejilla delimita el contenido.
    //
    // `mirada:false` es CEGUERA, no un cero: quiere decir que a estas páginas no se les adjuntó
    // la capa vectorial (el perfil no la pide, o no se pudo leer). Un cero ahí diría «este
    // documento no dibuja nada», que es otra afirmación y puede ser falsa.
    geometria: {
      mirada: false,
      paginas_con_rayas: 0,
      rayas: 0,
      horizontales: 0,
      verticales: 0,
      rejillas: 0,
      rejillas_con_fechadas: 0,
      columnas_por_rejilla: {},
      palabras: 0,
      palabras_cruzadas: 0,
      palabras_pegadas: 0,
      horizontal_mas_cercana: { "0-2": 0, "2-6": 0, "6+": 0, sin_horizontal: 0 },
      palabras_en_rejilla: 0,
      palabras_en_celda: 0,
      palabras_que_cruzan_columna: 0,
      ejes_del_texto: 0,
      eje_a_vertical: { "0-2": 0, "2-8": 0, "8+": 0, ninguna: 0 },
      pie_geometrico: null,
      // La respuesta CORTA de (f): ¿la geometría aporta un alcance que las otras dos no daban?
      alcance_solo_geometrico: false,
      // …Y SU CONTROL NEGATIVO, que es el que le da derecho a hablar donde las otras callan: donde
      // el banco SÍ imprime su etiqueta, ¿la tabla dibujada acaba en el MISMO renglón? Es el mismo
      // control que (e) le hace a la estructura del texto (`pie_coinciden`). Sin él, «la geometría
      // aporta en N estados» no se distingue de «la geometría inventa en N estados».
      pie_geometrico_coincide: false,
      pie_geometrico_discrepa: false,
      // ── (g) LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA — el denominador que NO depende del OCR ──
      // Las seis de arriba describen la lectura. Ésta pone el piso que la lectura no puede
      // dañar: cuántas filas con FORMA de fecha hay DENTRO de la tabla que el documento DIBUJA,
      // contra cuántas de ésas captura la silueta. Es el discriminante del recibo 0208 (Parte C):
      // si las fechas de la banda superan largo a las capturadas, la pérdida está en la
      // segmentación o en la fecha (la fila no llega a formarse); si son parejas, las filas SÍ
      // se forman y lo que falla es el importe. `fechadas_con_importe` separa las dos mitades
      // de la brecha: una fechada SIN importe legible es una pérdida de importe aunque la
      // silueta no la capture.
      // LEAK-SAFE por el mismo vocabulario: conteos y posiciones. Ningún token viaja.
      detalle: {
        mirada: false,
        rejillas: 0,
        filas: 0,
        fechadas: 0,
        fechadas_con_importe: 0,
        capturadas: 0,
        no_capturadas: 0,
        refs_no_capturadas: [],
      },
    },
    // ── EL CUADRE — la pregunta que todo lo de arriba existe para contestar ──────────────────
    //
    // Las seis mediciones dicen POR QUÉ el lector captura lo que captura. Ésta dice si eso ALCANZA:
    // si la Σ de lo capturado da contra los totales que el propio documento imprime. Sin ella, un
    // cambio al alcance o a la captura se juzga por sus conteos —«ahora captura más»— y el conteo
    // no es el juez. El juez es el CUADRE, y hasta hoy había que re-ingerir para verlo.
    //
    // LEAK-SAFE POR LA MISMA REGLA, Y CON LA MISMA LÍNEA: salen el VEREDICTO (`ok`), la DIRECCIÓN
    // (`cuadra`|`sobra`|`falta`, vocabulario cerrado de `verificarContraTotales`) y un CONTEO de
    // filas. **`delta_centavos` NO SALE**: es un importe, y un importe no entra en ninguna de las
    // cinco clases de esta salida. Es la misma frontera que `ingesta-pdf`, donde el delta es
    // opt-in por `--montos`; acá no hay bandera que lo encienda.
    cuadre: { verificable: false, motivo: null, ok: null, direccion: null, filas: null },
    cruce: { candidatas_sondeo: 0, candidatas_extractor: null, coincide: null },
    // SPEC-F2§B11-RAYA — cuántas filas el PERFIL repara porque el motor le pegó la raya vertical
    // de la tabla al importe. Un CONTEO, como todo acá.
    cierres_sobre_raya: 0,
    // SPEC-F2§B11-PARTIDA — cuántas filas partidas en dos bandas el PERFIL reúne. Un CONTEO.
    filas_reunidas: 0,
  };

  // ── LA FILA COMO LA LEE EL PERFIL ──────────────────────────────────────────────────────────
  // `extraerMovimientos` le pasa cada banda al hook `repararCierre` ANTES de preguntar nada, así
  // que el sondeo hace lo MISMO, con el MISMO hook: si no, el cruce de candidatas se rompería en
  // todo documento donde la reparación muerde, y este instrumento describiría otro documento que
  // el que se ingiere. Se le pide al perfil; acá no hay una segunda definición de la reparación.
  const comoLaLee = (fila, pg) => {
    const c = typeof perfil.repararCierre === "function" ? perfil.repararCierre(fila, pg) : null;
    return c?.ok === true ? c.palabras : fila;
  };

  // ── el primer encabezado del DOCUMENTO: el piso de la pregunta (d) ─────────────────────────
  // Y ANTES de la raya, la REUNIÓN de la fila partida (§B11-PARTIDA), en el MISMO orden que el
  // extractor y con el MISMO hook: sobre las bandas CRUDAS de la página, que es lo que él le pasa.
  const porPagina = pgs.map((pg) => ({
    numero: pg.numero,
    filas: agruparFilas(pg.palabras).map((f, idx, crudas) => {
      const r = typeof perfil.reunirPartidas === "function" ? perfil.reunirPartidas(crudas, idx, null, pg) : null;
      const base = r?.ok === true ? r.palabras : f;
      if (base !== f) censo.filas_reunidas += 1;
      const leida = comoLaLee(base, pg);
      if (leida !== base) censo.cierres_sobre_raya += 1;
      return leida;
    }),
  }));
  for (const pg of porPagina) {
    const encs = encabezadosDeLaPagina(pg.filas);
    for (const e of encs) {
      censo.encabezados.push({
        ref: `p${pg.numero}:${e.fila + 1}`,
        columna_importe: e.importe, motivo: e.motivo,
      });
    }
    pg.encabezados = encs;
  }
  const primerEnc = censo.encabezados.length ? censo.encabezados[0] : null;
  // «El documento no declara encabezado» y «esta FILA no tiene encabezado que la gobierne» son
  // dos hechos distintos y se cuentan en sitios distintos: el primero lo dice
  // `primer_encabezado: null` (y con él, que (d) no se contestó); el segundo suma en `ciegas`,
  // una vez por fila. Sumarlo también acá contaba dos veces el mismo documento.
  censo.antes_del_encabezado.primer_encabezado = primerEnc ? primerEnc.ref : null;
  // El corte de (d), en las MISMAS coordenadas `{pagina, fila}` con que viajan el límite y el
  // inicio del alcance: lo que se compara tiene que ser comparable con lo que ya existe.
  const pgConEnc = porPagina.find((p) => p.encabezados.length);
  const corteEnc = pgConEnc ? { pagina: pgConEnc.numero, fila: pgConEnc.encabezados[0].fila } : null;
  const arribaDelPrimerEncabezado = (pagina, idx) => corteEnc != null
    && (pagina < corteEnc.pagina || (pagina === corteEnc.pagina && idx < corteEnc.fila));

  // ── (a) QUÉ CONCLUYÓ EL LOCALIZADOR — se le pregunta al extractor de totales, con su propia
  // definición de bloque. De la respuesta salen SÓLO el veredicto, el motivo (kebab de un
  // vocabulario cerrado), `faltantes` (nombres de campo) y `redacciones` (literales de
  // `REDACCIONES_DE_PIE`). Los importes no se leen ni se copian: el censo no tiene dónde
  // ponerlos, que es la garantía de la cabecera.
  try {
    const t = extraerTotalesSantanderCredito(pgs);
    censo.pie.bloque = {
      verificable: !!t.verificable,
      motivo: t.verificable ? null : (t.motivo || null),
      faltantes: t.faltantes || null,
      redacciones: t.redacciones || null,
    };
  } catch { censo.pie.bloque = { verificable: false, motivo: "extractor-de-totales-fallo", faltantes: null, redacciones: null }; }

  // ── (e) LA ESTRUCTURA INFERIDA — se le pregunta al LECTOR, no se re-deriva ─────────────────
  // Misma disciplina que con la silueta y el alcance: el instrumento no estrena una inferencia
  // propia. Si un día ésta y la del lector se separaran, el sondeo estaría midiendo una tabla
  // que nadie lee.
  const est = estructuraDelDocumento(pgs);
  const E = censo.estructura;
  E.pie_inferido = est.pie ? `p${est.pie.pagina}:${est.pie.fila + 1}` : null;
  E.encabezado_inferido = est.encabezado ? `p${est.encabezado.pagina}:${est.encabezado.fila + 1}` : null;
  for (const p of est.paginas) {
    if (!p.ok) { inc(E.pagina_motivos, p.motivo); continue; }
    E.paginas_con_tabla += 1;
    for (const t of p.tablas) {
      E.tablas += 1;
      if (t.pie) E.tablas_con_pie += 1;
      if (t.encabezado) {
        E.tablas_con_encabezado += 1;
        if (columnaLlamada(t.encabezado.columnas, NOMBRE_COLUMNA_IMPORTE)) E.tablas_con_columna_importe += 1;
      } else if (t.encabezado_motivo) inc(E.encabezado_motivos, t.encabezado_motivo);
    }
  }
  // QUIÉN HALLÓ EL PIE. Los cuatro casos son distintos y llevan nombres distintos: que los dos
  // coincidan es el control de que la inferencia no inventa, y que SÓLO el inferido lo halle es
  // exactamente el estado que hasta hoy quedaba con el alcance ABIERTO.
  const literalRef = censo.pie.primero;
  E.pie_coinciden = !!(literalRef && E.pie_inferido && literalRef === E.pie_inferido);
  E.pie_discrepan = !!(literalRef && E.pie_inferido && literalRef !== E.pie_inferido);
  E.pie_solo_literal = !!(literalRef && !E.pie_inferido);
  E.pie_solo_inferido = !!(!literalRef && E.pie_inferido);
  // Contra qué renglón midió (a). El alcance es el del PERFIL —el mismo que usa la ingesta—, así
  // que lo único honesto es decir de cuál de las dos fuentes salió.
  const limiteRef = limite ? `p${limite.pagina}:${limite.fila + 1}` : null;
  censo.pie.alcance_segun = limiteRef == null ? "sin-alcance"
    : limiteRef === literalRef ? "literal"
      : limiteRef === E.pie_inferido ? "inferido" : "otro";

  // ── (f) LA GEOMETRÍA — se le pregunta a las MISMAS funciones que usa el lector ─────────────
  // Misma disciplina que con la silueta, el alcance y la estructura: el instrumento no estrena
  // una segunda derivación. `rejillasDelDocumento` y `limiteGeometricoSantanderCredito` son las
  // que el perfil consulta; medir con otras describiría un lector que no existe.
  const G = censo.geometria;
  const geo = rejillasDelDocumento(pgs);
  if (geo.miradas > 0) {
    G.mirada = true;
    for (const pg of pgs) {
      if (!Array.isArray(pg.rayas)) continue;
      if (pg.rayas.length) G.paginas_con_rayas += 1;
      G.rayas += pg.rayas.length;
      G.horizontales += horizontales(pg.rayas).length;
      G.verticales += verticales(pg.rayas).length;
      // Contra una VERTICAL la respuesta es exacta; contra una HORIZONTAL se rinden DISTANCIAS en
      // cubetas y ningún veredicto. Ver la cabecera de `rejilla.mjs`: acá no hay nada estimado.
      const enc = encuentrosConLaTinta(pg.rayas, pg.palabras || []);
      G.palabras += enc.palabras;
      G.palabras_cruzadas += enc.cruzadas;
      G.palabras_pegadas += enc.pegadas;
      for (const [k, n] of Object.entries(enc.horizontal)) G.horizontal_mas_cercana[k] += n;
      // Cuántos de los EJES que el texto infiere tienen debajo una raya de verdad. Se le
      // preguntan a `estructuraDePagina`, no se re-derivan: son las columnas del lector.
      const ep = est.paginas.find((p) => p.ok && p.pagina === pg.numero);
      if (ep) {
        G.ejes_del_texto += 1;
        for (const [k, n] of Object.entries(distanciaDeEjeAVertical([ep.columna.x2], pg.rayas))) G.eje_a_vertical[k] += n;
      }
    }
    for (const r of geo.rejillas) {
      G.rejillas += 1;
      if (r.fechadas >= MIN_FECHADAS) G.rejillas_con_fechadas += 1;
      inc(G.columnas_por_rejilla, bucket(r.rejilla.columnas.length));
      const pg = pgs.find((p) => p.numero === r.pagina);
      const c = palabrasEnCeldas(r.rejilla, pg?.palabras || []);
      G.palabras_en_rejilla += c.dentro;
      G.palabras_en_celda += c.en_celda;
      G.palabras_que_cruzan_columna += c.cruzan_columna;
    }
    const lg = limiteGeometricoSantanderCredito(pgs);
    G.pie_geometrico = lg ? `p${lg.pagina}:${lg.fila + 1}` : null;
    // LA RESPUESTA CORTA: hoy el alcance tiene tres fuentes en orden (redacción · estructura ·
    // geometría) y ésta sólo se consulta cuando las dos primeras callan. Que aporte se mide
    // EXACTAMENTE así: hay pie geométrico y no hay ninguno de los otros dos.
    G.alcance_solo_geometrico = !!lg && !literalRef && !E.pie_inferido;
    G.pie_geometrico_coincide = !!(literalRef && G.pie_geometrico && literalRef === G.pie_geometrico);
    G.pie_geometrico_discrepa = !!(literalRef && G.pie_geometrico && literalRef !== G.pie_geometrico);

    // ── (g) LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA — contar dentro de la tabla DIBUJADA ─────
    // La selección de la banda se le pide a `detalleGeometricoSantanderCredito`, la MISMA
    // definición que corta el alcance — una segunda sería el censo contando fechas en una tabla
    // que el lector no lee. La pertenencia de una fila se le pregunta a `filaEnRejilla`, la misma
    // con la que `rejillasDelDocumento` cuenta `fechadas`. El veredicto de captura lo da el
    // PERFIL (`esMovimiento`), como en todo este instrumento.
    const D = G.detalle;
    D.mirada = true;
    const banda = detalleGeometricoSantanderCredito(pgs);
    D.rejillas = banda.rejillas.length;
    for (const r of banda.rejillas) {
      const pgDeLaRejilla = pgs.find((p) => p.numero === r.pagina);
      r.filas.forEach((filaVisual, idx) => {
        if (!filaEnRejilla(filaVisual, r.rejilla)) return;
        const fila = comoLaLee(filaVisual, pgDeLaRejilla);
        D.filas += 1;
        const fechada = fila.some((w) => parseFechaBBVA(w.texto) != null);
        if (!fechada) return;
        D.fechadas += 1;
        const tokens = fila.map((w) => w.texto);
        if (tokens.some((t) => formaToken(t) === "IMPORTE")) D.fechadas_con_importe += 1;
        if (perfil.esMovimiento(tokens)) { D.capturadas += 1; return; }
        D.no_capturadas += 1;
        D.refs_no_capturadas.push(`p${r.pagina}:${idx + 1}`);
      });
    }
  }

  // ── el recorrido ───────────────────────────────────────────────────────────────────────────
  for (const pg of porPagina) {
    censo.filas_visuales += pg.filas.length;
    pg.filas.forEach((fila, idx) => {
      const tokens = fila.map((w) => w.texto);
      const fechas = tokens.filter((t) => parseFechaBBVA(t)).length;
      const importes = tokens.filter((t) => formaToken(t) === "IMPORTE").length;
      const fechada = parseFechaBBVA(tokens[0]) != null;
      const captura = perfil.esMovimiento(tokens);
      const ref = `p${pg.numero}:${idx + 1}`;

      if (captura) censo.cruce.candidatas_sondeo += 1;
      // SPEC-F2§B11-FNL — el extractor cuenta como candidata (omitida `fecha-no-legible`) la fila
      // del detalle con forma de movimiento salvo la fecha, sólo DENTRO del alcance. El cruce exige
      // el MISMO predicado y el MISMO alcance; sin esta línea diría CRUCE ROTO sobre un documento sano.
      else if (typeof perfil.filaConFechaIlegible === "function" && perfil.filaConFechaIlegible(tokens)
        && !fueraDeAlcance(pg.numero, idx) && !antesDelAlcance(pg.numero, idx)) censo.cruce.candidatas_sondeo += 1;

      // (d) — filas fechadas ARRIBA del primer encabezado del detalle. Se cuentan aunque la
      // silueta no las capture: la pregunta es del DOCUMENTO, no del lector. Y las que SÍ
      // capturaría se cuentan aparte, porque ésas son las que entrarían al cuadre por
      // sobre-captura — el caso exacto que a hsbc le exigió un `inicioDeDetalle`.
      if (fechada && arribaDelPrimerEncabezado(pg.numero, idx)) {
        censo.antes_del_encabezado.fechadas += 1;
        if (importes) censo.antes_del_encabezado.fechadas_con_importe += 1;
        if (captura) {
          censo.antes_del_encabezado.capturables += 1;
          censo.antes_del_encabezado.refs.push(ref);
        }
      }

      // (a) — lo que el alcance SACA por cortar en el primer pie.
      if (captura && fueraDeAlcance(pg.numero, idx)) {
        censo.pie.candidatas_tras_el_primero += 1;
        // EL NÚMERO QUE IMPORTA: las que caen ANTES del segundo pie. Ésas son filas del detalle
        // de OTRA sección que el segundo pie sí totaliza, y que salen como
        // `fuera-del-detalle-cuadrable` sin que nada diga que a `cargos` le faltan.
        if (antesDelSegundo(pg.numero, idx)) censo.pie.candidatas_entre_pies += 1;
      }

      // (c) — de las CAPTURADAS y en alcance: cuántos tokens-fecha traen.
      if (captura && !fueraDeAlcance(pg.numero, idx) && !antesDelAlcance(pg.numero, idx)) {
        censo.capturadas.total += 1;
        inc(censo.capturadas.por_tokens_fecha, bucket(fechas));
        // MÁS DE DOS tokens-fecha = dos renglones visuales que `agruparFilas` juntó. El lector
        // lee UN importe por fila (el último), así que el otro se pierde EN SILENCIO: la fila
        // está entera, sólo le falta un movimiento. No da ningún síntoma salvo el cuadre.
        if (fechas > 2) { censo.capturadas.fusionadas += 1; censo.capturadas.refs_fusionadas.push(ref); }
        if (importes > 1) {
          censo.capturadas.con_varios_importes += 1;
          censo.capturadas.importes_que_el_lector_descarta += importes - 1;
        }
        // (e) — LA COLUMNA CONTRA EL ORDEN, por POSICIÓN y nunca por valor. Se comparan los
        // ÍNDICES: el último token con forma de importe frente al único que cae bajo la columna.
        // Distintos ⇒ el lector viejo leía OTRO importe que el que la tabla alinea, y ése es el
        // número que este bloque existe para dar.
        const c = columnaDeLaFila(est, pg.numero, idx);
        if (!c) { E.capturadas_sin_columna += 1; return; }
        E.capturadas_con_columna += 1;
        if (c.autoridad === "declarada") E.capturadas_con_columna_declarada += 1;
        const bajoColumna = importesEnLaColumna(fila, c);
        if (bajoColumna.length !== 1) return;
        const ultimoImporte = [...fila].reverse().find((w) => formaToken(w.texto) === "IMPORTE");
        if (ultimoImporte !== bajoColumna[0]) {
          E.columna_y_orden_discrepan += 1;
          E.refs_discrepan.push(ref);
        }
        return;
      }

      // (b) — filas FECHADAS CON IMPORTE que la silueta NO captura.
      if (captura || !fechada || !importes) return;
      const enAlcance = !fueraDeAlcance(pg.numero, idx) && !antesDelAlcance(pg.numero, idx);
      if (!enAlcance) { censo.no_capturadas.fuera_de_alcance += 1; return; }
      censo.no_capturadas.en_alcance += 1;
      censo.no_capturadas.refs.push(ref);
      const f = firmaFila(tokens);
      censo.no_capturadas.firmas[f] = (censo.no_capturadas.firmas[f] || 0) + 1;

      // POR QUÉ dice que no. El veredicto ya lo dio el perfil; esto sólo lo explica, y si no
      // puede explicarlo lo DICE (`motivo-desconocido`), que es lo que haría visible que el
      // predicado y estas tres preguntas se separaron.
      let explicado = false;
      if (tokens.length < (perfil.minTokens ?? 0)) {
        censo.no_capturadas.motivos[MOTIVOS_SILUETA.POCOS_TOKENS] += 1; explicado = true;
      }
      const ultimoEsImporte = formaToken(tokens[tokens.length - 1]) === "IMPORTE";
      if (!ultimoEsImporte) {
        censo.no_capturadas.motivos[MOTIVOS_SILUETA.ULTIMO_NO_ES_IMPORTE] += 1; explicado = true;
      }
      const hayDescripcion = tokens.slice(1, -1)
        .some((t) => formaToken(t) === "TXT" && !parseFechaBBVA(t));
      if (!hayDescripcion) {
        censo.no_capturadas.motivos[MOTIVOS_SILUETA.SIN_DESCRIPCION] += 1; explicado = true;
      }
      if (!explicado) censo.no_capturadas.motivos[MOTIVOS_SILUETA.DESCONOCIDO] += 1;

      // ¿Y SU IMPORTE ESTÁ DONDE EL BANCO DIJO? La segunda mitad de (b). Quien contesta es el
      // ENCABEZADO que gobierna esta fila — el nombre es la autoridad, y dónde cae esa palabra
      // lo dice el documento en esta misma corrida. Sin encabezado, o sin columna que se llame
      // así, NO se contesta: se cuenta como CIEGA. «Cero en la columna» y «no había columna que
      // mirar» son dos cosas distintas, y confundirlas es el error de siempre.
      const enc = encabezadoQueGobierna(pg.encabezados, idx);
      if (!enc) { censo.no_capturadas.ciegas[CIEGO.SIN_ENCABEZADO] += 1; return; }
      if (!enc.importe) { censo.no_capturadas.ciegas[enc.motivo] += 1; return; }
      const enColumna = fila
        .map((w, k) => ({ w, k }))
        .filter(({ w }) => formaToken(w.texto) === "IMPORTE" && caeEnLaColumna(enc.importe, w));
      if (!enColumna.length) return;
      censo.no_capturadas.con_importe_en_columna += 1;
      // «Y UN TOKEN DESPUÉS»: cuántos tokens quedan a la derecha del último importe que cae en
      // la columna IMPORTE. Uno solo ya basta para que `formaToken(último) !== "IMPORTE"` y la
      // silueta descarte la fila entera — que es la hipótesis que esta medición discrimina.
      const cola = tokens.length - 1 - enColumna[enColumna.length - 1].k;
      if (cola > 0) {
        censo.no_capturadas.con_importe_en_columna_y_cola += 1;
        inc(censo.no_capturadas.cola, bucketCola(cola));
      }
    });
  }

  // ── EL CRUCE contra el extractor de verdad ────────────────────────────────────────────────
  // `extraerMovimientos` cuenta `meta.candidatas` con el MISMO predicado y el MISMO alcance. Si
  // los dos conteos no coinciden, este instrumento está mirando otro documento que el que se
  // ingiere, y lo DICE en vez de rendir sus cuatro números como si nada.
  try {
    const r = extraerMovimientos(pgs, { periodo: "1970-01", perfil });
    censo.cruce.candidatas_extractor = r?.meta?.candidatas ?? null;
    // SPEC-F2§B11-SIGNO — el signo de la celda, tal como lo leyó el extractor de verdad: conteos,
    // motivos y cuántos renglones sin ancla tomaron su dirección del sello. Leak-safe por forma.
    if (r?.meta?.signos) {
      const sg = r.meta.signos;
      censo.signos = { mas: sg["+"], menos: sg["-"], sin_signo: { ...sg.sin_signo },
        decidieron: (sg.decidieron || []).length,
        contradicen: (r.errores || []).filter((e) => e.motivo === "signo-contradice-ancla").length };
    }
    // EL CUADRE SE LE PREGUNTA AL JUEZ DE SIEMPRE, con las filas que el extractor de verdad
    // devuelve y los totales que el localizador de verdad lee: no se re-suma nada acá. Un segundo
    // cuadre sería un segundo juez, y el que se quede atrás diría que un mes entra cuando no.
    if (Array.isArray(r?.filas)) {
      const v = verificarContraTotales(r.filas, extraerTotalesSantanderCredito(pgs), perfil.tolerancia_centavos ?? 0);
      censo.cuadre = v.verificable
        ? { verificable: true, motivo: null, ok: !!v.ok, direccion: v.direccion, filas: v.n }
        : { verificable: false, motivo: v.motivo || null, ok: null, direccion: null, filas: r.filas.length };
    }
  } catch { censo.cruce.candidatas_extractor = null; }
  censo.cruce.coincide = censo.cruce.candidatas_extractor == null
    ? null
    : censo.cruce.candidatas_extractor === censo.cruce.candidatas_sondeo;
  return censo;
}

/**
 * EL AGREGADO. La señal no es cuántas FILAS: es EN CUÁNTOS ESTADOS aparece cada condición —
 * la misma doctrina que `msi --inspeccionar` («una tabla la imprime el banco todos los meses;
 * el ruido de OCR no»). Un estado con 40 filas raras y diecisiete limpios es un accidente de ese
 * documento; una condición que sale en los diecisiete es la forma del emisor.
 */
export function agregarSondeos(censos) {
  const buenos = (censos || []).filter((c) => c && c.ok);
  const cuenta = (pred) => buenos.filter(pred).length;
  const suma = (f) => buenos.reduce((a, c) => a + (f(c) || 0), 0);
  return {
    estados: (censos || []).length,
    sondeados: buenos.length,
    no_sondeados: (censos || []).length - buenos.length,
    a: {
      estados_con_mas_de_un_pie: cuenta((c) => c.pie.mas_de_un_pie),
      renglones_de_pie: suma((c) => c.pie.total),
      bloque_formado: cuenta((c) => c.pie.bloque?.verificable),
      candidatas_entre_pies: suma((c) => c.pie.candidatas_entre_pies),
      candidatas_tras_el_primero: suma((c) => c.pie.candidatas_tras_el_primero),
      estados_sin_pie: cuenta((c) => c.pie.total === 0),
    },
    b: {
      estados_con_no_capturadas: cuenta((c) => c.no_capturadas.en_alcance > 0),
      no_capturadas: suma((c) => c.no_capturadas.en_alcance),
      con_importe_en_columna: suma((c) => c.no_capturadas.con_importe_en_columna),
      con_importe_en_columna_y_cola: suma((c) => c.no_capturadas.con_importe_en_columna_y_cola),
      estados_ciegos: cuenta((c) => Object.values(c.no_capturadas.ciegas).some((n) => n > 0)),
      motivo_desconocido: suma((c) => c.no_capturadas.motivos[MOTIVOS_SILUETA.DESCONOCIDO]),
      cierres_sobre_raya: suma((c) => c.cierres_sobre_raya),
      filas_reunidas: suma((c) => c.filas_reunidas),
    },
    c: {
      estados_con_fusionadas: cuenta((c) => c.capturadas.fusionadas > 0),
      fusionadas: suma((c) => c.capturadas.fusionadas),
      capturadas: suma((c) => c.capturadas.total),
      importes_que_el_lector_descarta: suma((c) => c.capturadas.importes_que_el_lector_descarta),
    },
    d: {
      estados_con_fechadas_arriba: cuenta((c) => c.antes_del_encabezado.fechadas > 0),
      fechadas_arriba: suma((c) => c.antes_del_encabezado.fechadas),
      capturables_arriba: suma((c) => c.antes_del_encabezado.capturables),
      estados_sin_encabezado: cuenta((c) => c.antes_del_encabezado.primer_encabezado === null),
    },
    // (e) — LA MEDICIÓN DE COMPROBACIÓN. La señal vuelve a ser EN CUÁNTOS ESTADOS, no en cuántas
    // filas: un estado donde la estructura halla el pie que el literal no ve es un accidente; los
    // diecisiete es la forma del emisor, y es lo que dice si este arreglo sirvió.
    e: {
      estados_con_tabla: cuenta((c) => c.estructura?.tablas > 0),
      estados_pie_solo_inferido: cuenta((c) => c.estructura?.pie_solo_inferido),
      estados_pie_coinciden: cuenta((c) => c.estructura?.pie_coinciden),
      estados_pie_discrepan: cuenta((c) => c.estructura?.pie_discrepan),
      estados_pie_solo_literal: cuenta((c) => c.estructura?.pie_solo_literal),
      estados_sin_pie_por_ninguno: cuenta((c) => !c.pie.primero && !c.estructura?.pie_inferido),
      estados_con_encabezado_inferido: cuenta((c) => c.estructura?.encabezado_inferido),
      tablas_con_columna_importe: suma((c) => c.estructura?.tablas_con_columna_importe),
      filas_columna_distinta_del_ultimo: suma((c) => c.estructura?.columna_y_orden_discrepan),
      filas_sin_columna: suma((c) => c.estructura?.capturadas_sin_columna),
    },
    // (f) — LA GEOMETRÍA. La señal vuelve a ser EN CUÁNTOS ESTADOS: una rejilla en un documento
    // es un recuadro; en los diecisiete es la forma del emisor. `estados_ciegos` se cuenta aparte
    // porque «no se miró la capa vectorial» no es «este documento no dibuja».
    f: {
      estados_mirados: cuenta((c) => c.geometria?.mirada),
      estados_ciegos: cuenta((c) => !c.geometria?.mirada),
      estados_con_rayas: cuenta((c) => c.geometria?.rayas > 0),
      estados_con_rejilla: cuenta((c) => c.geometria?.rejillas > 0),
      estados_con_rejilla_de_detalle: cuenta((c) => c.geometria?.rejillas_con_fechadas > 0),
      estados_con_pie_geometrico: cuenta((c) => c.geometria?.pie_geometrico),
      estados_alcance_solo_geometrico: cuenta((c) => c.geometria?.alcance_solo_geometrico),
      estados_pie_geometrico_coincide: cuenta((c) => c.geometria?.pie_geometrico_coincide),
      estados_pie_geometrico_discrepa: cuenta((c) => c.geometria?.pie_geometrico_discrepa),
      rayas: suma((c) => c.geometria?.rayas),
      horizontales: suma((c) => c.geometria?.horizontales),
      verticales: suma((c) => c.geometria?.verticales),
      rejillas: suma((c) => c.geometria?.rejillas),
      palabras: suma((c) => c.geometria?.palabras),
      palabras_cruzadas: suma((c) => c.geometria?.palabras_cruzadas),
      palabras_pegadas: suma((c) => c.geometria?.palabras_pegadas),
      h_0_2: suma((c) => c.geometria?.horizontal_mas_cercana["0-2"]),
      h_2_6: suma((c) => c.geometria?.horizontal_mas_cercana["2-6"]),
      palabras_en_rejilla: suma((c) => c.geometria?.palabras_en_rejilla),
      palabras_en_celda: suma((c) => c.geometria?.palabras_en_celda),
      palabras_que_cruzan_columna: suma((c) => c.geometria?.palabras_que_cruzan_columna),
      ejes_del_texto: suma((c) => c.geometria?.ejes_del_texto),
      eje_cerca_de_vertical: suma((c) => (c.geometria?.eje_a_vertical["0-2"] || 0) + (c.geometria?.eje_a_vertical["2-8"] || 0)),

    },
    // (g) — LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA. La señal vuelve a ser EN CUÁNTOS ESTADOS:
    // una brecha en un documento es un accidente; en los diecisiete es la forma del emisor, y su
    // TAMAÑO (fechadas contra capturadas) es lo que discrimina la clase de la pérdida.
    g: {
      estados_mirados: cuenta((c) => c.geometria?.detalle?.mirada),
      estados_con_banda: cuenta((c) => (c.geometria?.detalle?.rejillas || 0) > 0),
      estados_con_brecha: cuenta((c) => (c.geometria?.detalle?.no_capturadas || 0) > 0),
      filas: suma((c) => c.geometria?.detalle?.filas),
      fechadas: suma((c) => c.geometria?.detalle?.fechadas),
      fechadas_con_importe: suma((c) => c.geometria?.detalle?.fechadas_con_importe),
      capturadas: suma((c) => c.geometria?.detalle?.capturadas),
      no_capturadas: suma((c) => c.geometria?.detalle?.no_capturadas),
    },
    // EL CUADRE. Es el único número de este censo que no describe el documento sino el RESULTADO,
    // y por eso es el que dice si un cambio sirvió: más filas capturadas con el mismo descuadre no
    // es una mejora, y el conteo solo no lo distingue.
    cuadre: {
      cuadran: cuenta((c) => c.cuadre?.verificable && c.cuadre.ok),
      descuadran: cuenta((c) => c.cuadre?.verificable && !c.cuadre.ok),
      sobra: cuenta((c) => c.cuadre?.verificable && !c.cuadre.ok && c.cuadre.direccion === "sobra"),
      falta: cuenta((c) => c.cuadre?.verificable && !c.cuadre.ok && c.cuadre.direccion === "falta"),
      no_verificables: cuenta((c) => c.cuadre && !c.cuadre.verificable),
    },
    cruce_discrepante: cuenta((c) => c.cruce.coincide === false),
    cruce_ciego: cuenta((c) => c.cruce.coincide === null),
  };
}

/** Un porcentaje ENTERO que no redondea hacia la conclusión cómoda (misma regla que 0116). */
function pct(parte, total) {
  if (!total) return null;
  if (parte === total) return 100;
  return Math.min(99, Math.round((parte / total) * 100));
}

const TOP_FIRMAS = 6;

/**
 * LAS LÍNEAS DE UN ESTADO. PURA, y es la razón de que el render viva acá y no en el CLI: la
 * garantía leak-safe se falsa sobre ESTAS cadenas, con centinelas, sin correr un proceso.
 *
 * `etiqueta` es lo único que entra de afuera, y el CLI le pasa el PERIODO (`YYYY-MM`), jamás la
 * ruta ni el nombre del archivo: un mes es el mes del documento, no la fecha de una fila.
 */
export function lineasDeSondeo(censo, etiqueta = "?") {
  if (!censo || !censo.ok) {
    return [`${etiqueta}  NO SONDEADO — [${censo?.motivo || "sin-censo"}]` +
      (censo?.sondeable ? `  (este instrumento sólo sondea '${censo.sondeable}')` : "")];
  }
  const L = [];
  const p = censo.pie;
  L.push(`${etiqueta}  paginas=${censo.paginas}  filas=${censo.filas_visuales}  capturadas=${censo.capturadas.total}`);
  L.push(`   (a) pie: renglones=${p.total} (cargos=${p.por_campo.cargos || 0} abonos=${p.por_campo.pagos || 0})` +
    `  primero=${p.primero ?? "—"}` +
    `  bloque=${p.bloque ? (p.bloque.verificable ? "formado" : `NO [${p.bloque.motivo}]`) : "?"}` +
    (p.bloque?.faltantes?.length ? ` faltan=${p.bloque.faltantes.join(",")}` : "") +
    (p.bloque?.redacciones?.length ? ` redaccion=${p.bloque.redacciones.join("/")}` : ""));
  if (p.mas_de_un_pie) {
    L.push(`       ⚠ MÁS DE UN PIE — el segundo en ${p.segundo}. El alcance corta en el primero:` +
      ` ${p.candidatas_entre_pies} fila(s) del detalle quedan entre los dos y salen como`);
    L.push("         fuera-del-detalle-cuadrable, sin que nada diga que a `cargos` le faltan.");
  } else if (p.total === 0) {
    L.push("       (sin pie: el alcance queda ABIERTO y la sección A MESES entra al cuadre)");
  }
  L.push(`       candidatas después del pie que usa el alcance=${p.candidatas_tras_el_primero}` +
    `  (alcance según: ${p.alcance_segun ?? "?"})`);
  const nc = censo.no_capturadas;
  L.push(`   (b) fechadas con importe que la silueta NO captura, en alcance=${nc.en_alcance}` +
    `  (fuera de alcance=${nc.fuera_de_alcance})`);
  if (nc.en_alcance) {
    L.push(`       por qué: ${Object.entries(nc.motivos).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(" · ") || "—"}`);
    L.push(`       importe bajo la columna IMPORTE=${nc.con_importe_en_columna}` +
      `  ·  …Y CON ≥1 TOKEN DESPUÉS=${nc.con_importe_en_columna_y_cola}` +
      `  (cola 1=${nc.cola[1]} 2=${nc.cola[2]} 3+=${nc.cola["3+"]})`);
    const firmas = Object.entries(nc.firmas).sort((a, b) => b[1] - a[1]).slice(0, TOP_FIRMAS);
    if (firmas.length) L.push(`       firmas: ${firmas.map(([f, n]) => `${f}×${n}`).join("  ")}`);
    L.push(`       refs: ${nc.refs.slice(0, 12).join(" ")}${nc.refs.length > 12 ? ` …(+${nc.refs.length - 12})` : ""}`);
  }
  const ciegas = Object.entries(nc.ciegas).filter(([, n]) => n);
  if (ciegas.length) {
    L.push(`       ⚠ NO CONTESTADAS: ${ciegas.map(([k, n]) => `${k}=${n}`).join(" · ")}` +
      "  — no se pudo mirar la columna, que NO es «no estaba ahí».");
  }
  const cap = censo.capturadas;
  L.push(`   (c) capturadas por tokens-fecha: ${Object.entries(cap.por_tokens_fecha).map(([k, n]) => `${k}=${n}`).join(" ")}` +
    `  ·  FUSIONADAS (>2)=${cap.fusionadas}`);
  if (cap.fusionadas) {
    L.push(`       ⚠ ${cap.fusionadas} fila(s) son dos renglones visuales juntos: ${cap.refs_fusionadas.slice(0, 12).join(" ")}`);
  }
  L.push(`       con más de un importe=${cap.con_varios_importes}` +
    `  ·  importes que el lector DESCARTA (lee el último)=${cap.importes_que_el_lector_descarta}`);
  const ae = censo.antes_del_encabezado;
  L.push(`   (d) primer encabezado del detalle=${ae.primer_encabezado ?? "—"}` +
    `  ·  fechadas ARRIBA=${ae.fechadas} (con importe=${ae.fechadas_con_importe}, que la silueta capturaría=${ae.capturables})`);
  if (ae.capturables) {
    L.push(`       ⚠ ${ae.capturables} entrarían al cuadre por SOBRE-CAPTURA: ${ae.refs.slice(0, 12).join(" ")}`);
    L.push("         es el caso que a hsbc le exigió un `inicioDeDetalle`. Este perfil no lo declara.");
  }
  if (ae.primer_encabezado === null) {
    L.push("       ⚠ NO SE HALLÓ ENCABEZADO de detalle (fecha+descripción+importe): (d) no se contesta.");
  }
  L.push(`       encabezados=${censo.encabezados.length}` +
    `  ·  con columna IMPORTE=${censo.encabezados.filter((e) => e.columna_importe).length}`);
  const E = censo.estructura;
  if (E) {
    const quien = E.pie_coinciden ? "literal e inferido COINCIDEN"
      : E.pie_solo_inferido ? "SÓLO la estructura (el literal no lo ve)"
        : E.pie_solo_literal ? "sólo el literal (la estructura no halló tabla)"
          : E.pie_discrepan ? "DISCREPAN" : "ninguno de los dos";
    L.push(`   (e) estructura inferida: tablas=${E.tablas}` +
      `  con pie=${E.tablas_con_pie}  con encabezado=${E.tablas_con_encabezado}` +
      `  con columna IMPORTE=${E.tablas_con_columna_importe}`);
    L.push(`       pie: literal=${censo.pie.primero ?? "—"}  inferido=${E.pie_inferido ?? "—"}  ⇒ ${quien}`);
    L.push(`       encabezado inferido=${E.encabezado_inferido ?? "—"}` +
      `  ·  capturadas con columna=${E.capturadas_con_columna} (declarada=${E.capturadas_con_columna_declarada})` +
      `  sin columna=${E.capturadas_sin_columna}`);
    L.push(`       COLUMNA ≠ ÚLTIMO TOKEN en ${E.columna_y_orden_discrepan} fila(s)` +
      (E.refs_discrepan.length ? `: ${E.refs_discrepan.slice(0, 12).join(" ")}` : "") +
      "  — ahí el lector viejo leía otro importe.");
    const pm = Object.entries(E.pagina_motivos).filter(([, n]) => n);
    if (pm.length) L.push(`       páginas SIN tabla: ${pm.map(([k, n]) => `${k}=${n}`).join(" · ")}`);
    const em = Object.entries(E.encabezado_motivos).filter(([, n]) => n);
    if (em.length) L.push(`       tablas SIN encabezado: ${em.map(([k, n]) => `${k}=${n}`).join(" · ")}`);
  }
  const G = censo.geometria;
  if (G && !G.mirada) {
    L.push("   (f) geometría: ⚠ NO SE MIRÓ la capa vectorial — que NO es «este documento no dibuja».");
  } else if (G) {
    L.push(`   (f) geometría: rayas=${G.rayas} (horiz=${G.horizontales} vert=${G.verticales})` +
      ` en ${G.paginas_con_rayas} de ${censo.paginas} página(s)  ·  rejillas=${G.rejillas}` +
      ` (con ≥${MIN_FECHADAS} filas fechadas: ${G.rejillas_con_fechadas})`);
    const H = G.horizontal_mas_cercana;
    L.push(`       ¿ESTORBA? (vertical, EXACTO) palabras CRUZADAS=${G.palabras_cruzadas}` +
      `  ·  PEGADAS (≤1pt)=${G.palabras_pegadas}  de ${G.palabras}` +
      (G.palabras ? `  ⇒ ${pct(G.palabras_cruzadas + G.palabras_pegadas, G.palabras)}%` : ""));
    L.push(`                 (horizontal más cercana, en pt desde el tope de la tinta:` +
      ` ≤2=${H["0-2"]}  2-6=${H["2-6"]}  >6=${H["6+"]}  ninguna=${H.sin_horizontal})`);
    L.push(`       ¿INFORMA?  dentro de una rejilla=${G.palabras_en_rejilla}` +
      `  ·  EN una celda=${G.palabras_en_celda}  ·  cruzando una columna=${G.palabras_que_cruzan_columna}` +
      ``);
    const V = G.eje_a_vertical;
    L.push(`                 (de ${G.ejes_del_texto} eje(s) del texto, distancia en pt a la vertical que lo cierra:` +
      ` ≤2=${V["0-2"]}  2-8=${V["2-8"]}  >8=${V["8+"]}  ninguna=${V.ninguna})`);
    const cols = Object.entries(G.columnas_por_rejilla).filter(([, n]) => n);
    if (cols.length) L.push(`       columnas por rejilla: ${cols.map(([k, n]) => `${k}=${n}`).join(" ")}`);
    L.push(`       pie geométrico=${G.pie_geometrico ?? "—"}` +
      (G.alcance_solo_geometrico ? "  ⇐ ALCANCE QUE SÓLO DA LA GEOMETRÍA (literal y estructura callan)" : "") +
      (G.pie_geometrico_coincide ? "  ⇐ COINCIDE con el literal (control: no inventa)" : "") +
      (G.pie_geometrico_discrepa ? "  ⚠ DISCREPA del literal — manda el literal; esto es un HALLAZGO" : ""));
    if (!G.rayas) L.push("       ⚠ CERO rayas: o no dibuja su tabla, o la dibuja donde esto no mira (`Do` sin abrir).");
    // ── (g) LA BANDA DEL DETALLE SEGÚN LA GEOMETRÍA — el denominador que el OCR no puede dañar ──
    const D = G.detalle;
    if (D && D.mirada) {
      L.push(`   (g) banda del detalle según la GEOMETRÍA: rejillas=${D.rejillas}  ·  filas=${D.filas}` +
        `  ·  con fecha=${D.fechadas} (con importe=${D.fechadas_con_importe})` +
        `  ·  la silueta captura=${D.capturadas}`);
      if (!D.rejillas) {
        L.push("       ⚠ SIN BANDA: la geometría no acotó el detalle — (g) NO se contesta, que no es «no hay filas».");
      } else if (D.no_capturadas) {
        L.push(`       fechadas que NO entran a la Σ=${D.no_capturadas}: ${D.refs_no_capturadas.slice(0, 12).join(" ")}` +
          `${D.refs_no_capturadas.length > 12 ? ` …(+${D.refs_no_capturadas.length - 12})` : ""}`);
        L.push("       si las fechas de la banda superan largo a las capturadas, la pérdida es de segmentación/fecha;");
        L.push("       si son parejas, las filas SÍ se forman y lo que falla es el importe.");
      }
    }
  }
  if (censo.cierres_sobre_raya) {
    L.push(`   filas con la RAYA de la tabla pegada al importe, reparadas por el perfil=${censo.cierres_sobre_raya}`);
  }
  if (censo.filas_reunidas) {
    L.push(`   filas PARTIDAS en dos bandas, reunidas por el perfil=${censo.filas_reunidas}`);
  }
  if (censo.signos) {
    const g = censo.signos;
    const sin = Object.entries(g.sin_signo).map(([k, n]) => `${k}:${n}`).join(" ");
    L.push(`   SIGNO de la celda: + ${g.mas} · − ${g.menos}${sin ? ` · sin signo ${sin}` : ""} · decidieron ${g.decidieron}` +
      (g.contradicen ? ` · ⚠ CONTRADICEN al ancla ${g.contradicen}` : ""));
  }
  const C = censo.cuadre;
  if (C) {
    L.push(`   CUADRE: ${C.verificable ? (C.ok ? "CUADRA" : `NO — ${C.direccion}`) : `no verificable [${C.motivo ?? "?"}]`}` +
      `  ·  filas en la Σ=${C.filas ?? "—"}`);
  }
  if (censo.cruce.coincide === false) {
    L.push(`   ⚠ CRUCE ROTO — el extractor cuenta ${censo.cruce.candidatas_extractor} candidatas y este sondeo ${censo.cruce.candidatas_sondeo}.`);
    L.push("     Este instrumento está mirando otro documento que el que se ingiere: NO uses estos números.");
  } else if (censo.cruce.coincide === null) {
    L.push("   ⚠ CRUCE CIEGO — el extractor no pudo contar candidatas; los números de arriba no están confirmados.");
  }
  return L;
}

/** Las líneas del AGREGADO. Mismas cinco clases de salida. */
export function lineasDeAgregado(agg) {
  const L = [];
  L.push(`AGREGADO — ${agg.sondeados}/${agg.estados} estado(s) sondeado(s)` +
    (agg.no_sondeados ? `, ${agg.no_sondeados} fuera de alcance` : ""));
  L.push(`  (a) estados con MÁS DE UN PIE: ${agg.a.estados_con_mas_de_un_pie}/${agg.sondeados}` +
    `  ·  renglones de pie=${agg.a.renglones_de_pie}  sin pie=${agg.a.estados_sin_pie}` +
    `  ·  bloque formado por el localizador=${agg.a.bloque_formado}/${agg.sondeados}`);
  L.push(`      filas del detalle atrapadas ENTRE dos pies: ${agg.a.candidatas_entre_pies}` +
    `  (tras el primer pie, en total: ${agg.a.candidatas_tras_el_primero})`);
  L.push(`  (b) estados con fechadas-con-importe NO capturadas: ${agg.b.estados_con_no_capturadas}/${agg.sondeados}` +
    `  ·  filas=${agg.b.no_capturadas}`);
  L.push(`      de ésas, con el importe bajo la columna IMPORTE: ${agg.b.con_importe_en_columna}` +
    `  ·  Y CON UN TOKEN DESPUÉS: ${agg.b.con_importe_en_columna_y_cola}`);
  if (agg.b.cierres_sobre_raya) L.push(`      filas con la RAYA de la tabla pegada al importe, reparadas por el perfil: ${agg.b.cierres_sobre_raya}`);
  if (agg.b.filas_reunidas) L.push(`      filas PARTIDAS en dos bandas, reunidas por el perfil: ${agg.b.filas_reunidas}`);
  if (agg.b.estados_ciegos) L.push(`      ⚠ ${agg.b.estados_ciegos} estado(s) con filas que NO se pudieron contestar (sin columna que mirar)`);
  if (agg.b.motivo_desconocido) L.push(`      ⚠ ${agg.b.motivo_desconocido} rechazo(s) que este instrumento NO supo explicar: el predicado y estas preguntas se separaron.`);
  L.push(`  (c) estados con filas FUSIONADAS (>2 tokens-fecha): ${agg.c.estados_con_fusionadas}/${agg.sondeados}` +
    `  ·  filas=${agg.c.fusionadas} de ${agg.c.capturadas} capturadas`);
  L.push(`      importes que el lector descarta por leer sólo el último: ${agg.c.importes_que_el_lector_descarta}`);
  L.push(`  (d) estados con filas fechadas ARRIBA del primer encabezado: ${agg.d.estados_con_fechadas_arriba}/${agg.sondeados}` +
    `  ·  filas=${agg.d.fechadas_arriba}  ·  que la silueta capturaría=${agg.d.capturables_arriba}`);
  if (agg.d.estados_sin_encabezado) L.push(`      ⚠ ${agg.d.estados_sin_encabezado} estado(s) sin encabezado hallado: ahí (d) NO se contestó`);
  if (agg.e) {
    L.push(`  (e) estados donde la ESTRUCTURA halla una tabla: ${agg.e.estados_con_tabla}/${agg.sondeados}` +
      `  ·  con encabezado inferido: ${agg.e.estados_con_encabezado_inferido}/${agg.sondeados}` +
      `  ·  tablas con columna IMPORTE: ${agg.e.tablas_con_columna_importe}`);
    L.push(`      el PIE lo halla: sólo la estructura=${agg.e.estados_pie_solo_inferido}` +
      `  ·  los dos y coinciden=${agg.e.estados_pie_coinciden}` +
      `  ·  DISCREPAN=${agg.e.estados_pie_discrepan}` +
      `  ·  sólo el literal=${agg.e.estados_pie_solo_literal}` +
      `  ·  ninguno=${agg.e.estados_sin_pie_por_ninguno}`);
    L.push(`      filas donde la COLUMNA señala otro importe que el ÚLTIMO TOKEN: ${agg.e.filas_columna_distinta_del_ultimo}` +
      `  (filas capturadas sin columna que mirar: ${agg.e.filas_sin_columna})`);
    if (agg.e.estados_pie_discrepan) {
      L.push("      ⚠ DISCREPAN: el banco imprimió su etiqueta en un renglón y la tabla se corta en otro.");
      L.push("        Manda el LITERAL (es la palabra del banco); esto es un HALLAZGO que hay que mirar.");
    }
  }
  if (agg.f) {
    L.push(`  (f) estados con RAYAS: ${agg.f.estados_con_rayas}/${agg.sondeados}` +
      `  ·  con REJILLA: ${agg.f.estados_con_rejilla}/${agg.sondeados}` +
      `  ·  con rejilla de DETALLE: ${agg.f.estados_con_rejilla_de_detalle}/${agg.sondeados}` +
      `  (rayas=${agg.f.rayas}: horiz=${agg.f.horizontales} vert=${agg.f.verticales})`);
    L.push(`      ¿LA RAYA ESTORBA? (vertical, EXACTO) CRUZADAS=${agg.f.palabras_cruzadas}` +
      `  ·  PEGADAS=${agg.f.palabras_pegadas}  de ${agg.f.palabras}` +
      (agg.f.palabras ? `  ⇒ ${pct(agg.f.palabras_cruzadas + agg.f.palabras_pegadas, agg.f.palabras)}%` : "") +
      `   ·  horizontal a ≤2pt del tope: ${agg.f.h_0_2}  ·  a 2-6pt: ${agg.f.h_2_6}`);
    L.push(`      ¿LA RAYA INFORMA? palabras EN una celda=${agg.f.palabras_en_celda}` +
      `  ·  cruzando una columna=${agg.f.palabras_que_cruzan_columna}  de ${agg.f.palabras_en_rejilla} dentro de rejilla` +
      `  ·  ejes del texto con una vertical a ≤8pt=${agg.f.eje_cerca_de_vertical}/${agg.f.ejes_del_texto}`);
    L.push(`      el alcance lo da SÓLO la geometría en: ${agg.f.estados_alcance_solo_geometrico}/${agg.sondeados}` +
      `  (pie geométrico hallado en ${agg.f.estados_con_pie_geometrico})`);
    L.push(`      control — donde el LITERAL habla, la tabla dibujada acaba en el mismo renglón:` +
      ` COINCIDEN ${agg.f.estados_pie_geometrico_coincide}  ·  DISCREPAN ${agg.f.estados_pie_geometrico_discrepa}`);
    if (agg.f.estados_pie_geometrico_discrepa) {
      L.push("      ⚠ DISCREPAN: manda el LITERAL (es la palabra del banco); esto es un HALLAZGO que hay que mirar.");
    }
    if (agg.f.estados_ciegos) {
      L.push(`      ⚠ ${agg.f.estados_ciegos} estado(s) SIN capa vectorial leída: ahí (f) NO se contestó.`);
    }
    // LA MITAD VERTICAL ES EXACTA Y LA HORIZONTAL SE RINDE COMO DISTANCIA, no como veredicto:
    // una palabra de este repo no guarda el alto de su tinta, así que «la raya de abajo la toca»
    // no se puede afirmar — se dice a cuántos puntos pasa y quien lee sabe qué cuerpo tiene el
    // documento. Ver la cabecera de `rejilla.mjs`.
    // LAS DOS MITADES SE LEEN JUNTAS Y POR SEPARADO, y por eso se dicen acá: son decisiones
    // distintas. «Estorba» decide si santander entra en `sinTrazosOcr` (hoy NO está, y esa lista
    // es cerrada porque cada entrada es un hecho medido). «Informa» decide si la rejilla puede
    // dar además la COLUMNA y el RENGLÓN, que es un acto aparte del alcance.
    L.push("      (estorba ⇒ candidato a des-linear, como hsbc · informa ⇒ candidato a dar columna y renglón)");
  }
  if (agg.g) {
    L.push(`  (g) estados con banda geométrica de detalle: ${agg.g.estados_con_banda}/${agg.g.estados_mirados}` +
      `  ·  con fechadas que la silueta NO captura: ${agg.g.estados_con_brecha}/${agg.g.estados_mirados}`);
    L.push(`      fechadas en la banda=${agg.g.fechadas} (con importe=${agg.g.fechadas_con_importe})` +
      `  ·  capturadas=${agg.g.capturadas}  ·  NO capturadas=${agg.g.no_capturadas}`);
    if (agg.g.estados_mirados > agg.g.estados_con_banda) {
      L.push(`      ⚠ ${agg.g.estados_mirados - agg.g.estados_con_banda} estado(s) SIN banda geométrica: ahí (g) NO se contestó.`);
    }
  }
  if (agg.cuadre) {
    L.push(`  CUADRE: CUADRAN ${agg.cuadre.cuadran}/${agg.sondeados}` +
      `  ·  descuadran ${agg.cuadre.descuadran} (sobra=${agg.cuadre.sobra} falta=${agg.cuadre.falta})` +
      `  ·  no verificables ${agg.cuadre.no_verificables}`);
    L.push("      es el JUEZ, y el único número de arriba que dice si un cambio SIRVIÓ: capturar más");
    L.push("      filas con el mismo descuadre no es una mejora, y el conteo solo no los distingue.");
  }
  if (agg.cruce_discrepante) L.push(`  ⚠ ${agg.cruce_discrepante} estado(s) con el CRUCE ROTO contra el extractor: sus números NO valen.`);
  if (agg.cruce_ciego) L.push(`  ⚠ ${agg.cruce_ciego} estado(s) con el cruce CIEGO.`);
  return L;
}
